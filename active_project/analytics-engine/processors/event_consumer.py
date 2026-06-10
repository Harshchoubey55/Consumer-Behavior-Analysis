"""
event_consumer.py
=================
Redis Streams consumer for real-time event ingestion (Phase 1.1).

Reads events from the ``events:ingestion`` stream using a consumer group,
batches them for efficient bulk INSERT into ``raw_events`` and
``decision_contexts``, and publishes a trigger message on the
``pipeline:trigger`` Redis channel so the analytics pipeline can react
immediately.

Design constraints
------------------
- Batch size cap: 500 events (keeps Postgres round-trip predictable).
- Flush interval: 2 s (latency SLA for near-real-time dashboards).
- Idempotent writes: ON CONFLICT … DO NOTHING on both tables.
- Connection resilience: exponential backoff on Redis / Postgres errors.
"""

import json
import os
import sys
import socket
import time
import logging
from datetime import datetime, timezone

import psycopg2
import psycopg2.extras
import redis

# ── Logging (matches pipeline.py style) ──────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)]
)
log = logging.getLogger(__name__)

# ── Configuration ────────────────────────────────────────────────────
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/analytics_db"
)
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")

STREAM_KEY = "events:ingestion"
GROUP_NAME = "analytics-consumers"
CONSUMER_NAME = socket.gethostname()
TRIGGER_CHANNEL = "pipeline:trigger"

BATCH_SIZE = 500          # max events per flush
FLUSH_INTERVAL_S = 2.0    # max seconds before force-flush

# Exponential backoff parameters
_BACKOFF_BASE_S = 1.0
_BACKOFF_MAX_S = 60.0
_BACKOFF_FACTOR = 2.0

# ── SQL templates ────────────────────────────────────────────────────
_RAW_EVENTS_INSERT = """
    INSERT INTO raw_events (
        event_id, event_type, session_id, user_id,
        page_url, page_type, referrer,
        product_id, product_title, product_price,
        category, quantity, search_query, checkout_step,
        properties, client_ts, server_ts,
        ip_hash, user_agent, device_type
    ) VALUES %s
    ON CONFLICT (event_id) DO NOTHING
"""

_DECISION_CTX_INSERT = """
    INSERT INTO decision_contexts (
        event_id, session_id, event_type, product_id, product_price,
        prior_product_views, prior_cart_adds, prior_searches, session_duration_so_far_s,
        prices_seen_before, median_price_seen, min_price_seen, max_price_seen,
        price_rank_in_session, price_vs_median_pct,
        is_most_expensive_seen, is_cheapest_seen,
        time_on_page_before_ms, scroll_depth_pct,
        is_from_search, is_return_view,
        same_category_views_before,
        device_type, hour_of_day, day_of_week,
        client_ts
    ) VALUES %s
    ON CONFLICT DO NOTHING
"""

# Column keys matching the INSERT order above
_RAW_EVENT_COLS = [
    "event_id", "event_type", "session_id", "user_id",
    "page_url", "page_type", "referrer",
    "product_id", "product_title", "product_price",
    "category", "quantity", "search_query", "checkout_step",
    "properties", "client_ts", "server_ts",
    "ip_hash", "user_agent", "device_type",
]

_DECISION_CTX_COLS = [
    "event_id", "session_id", "event_type", "product_id", "product_price",
    "prior_product_views", "prior_cart_adds", "prior_searches", "session_duration_so_far_s",
    "prices_seen_before", "median_price_seen", "min_price_seen", "max_price_seen",
    "price_rank_in_session", "price_vs_median_pct",
    "is_most_expensive_seen", "is_cheapest_seen",
    "time_on_page_before_ms", "scroll_depth_pct",
    "is_from_search", "is_return_view",
    "same_category_views_before",
    "device_type", "hour_of_day", "day_of_week",
    "client_ts",
]


def _get_redis():
    """Create a new Redis connection from REDIS_URL."""
    return redis.Redis.from_url(REDIS_URL, decode_responses=True)


def _get_pg_conn():
    """Create a new Postgres connection with RealDictCursor."""
    return psycopg2.connect(DATABASE_URL, cursor_factory=psycopg2.extras.RealDictCursor)


def _ensure_consumer_group(r):
    """Create the consumer group on the stream if it doesn't already exist."""
    try:
        r.xgroup_create(STREAM_KEY, GROUP_NAME, id="0", mkstream=True)
        log.info("Created consumer group '%s' on stream '%s'.", GROUP_NAME, STREAM_KEY)
    except redis.exceptions.ResponseError as e:
        if "BUSYGROUP" in str(e):
            log.debug("Consumer group '%s' already exists.", GROUP_NAME)
        else:
            raise


def _parse_entry(entry_id, entry_data):
    """
    Parse a single stream entry into (event_tuple, context_tuple | None, entry_id).

    The ``payload`` field is a JSON string containing ``event`` and optionally
    ``context`` dicts.
    """
    raw_payload = entry_data.get("payload", "{}")
    payload = json.loads(raw_payload)

    event = payload.get("event", {})
    context = payload.get("context")  # None if not product_view/add_to_cart

    # Convert the properties field to JSON string if it's a dict
    if isinstance(event.get("properties"), dict):
        event["properties"] = json.dumps(event["properties"])

    event_tuple = tuple(event.get(col) for col in _RAW_EVENT_COLS)

    context_tuple = None
    if context:
        context_tuple = tuple(context.get(col) for col in _DECISION_CTX_COLS)

    return event_tuple, context_tuple, entry_id


def _flush_batch(pg_conn, event_tuples, context_tuples, entry_ids, r):
    """
    Bulk INSERT events and contexts into Postgres, ACK in Redis, and
    publish a pipeline trigger.
    """
    if not event_tuples:
        return

    batch_size = len(event_tuples)
    has_purchases = False
    has_session_ends = False

    # Detect trigger-worthy events by inspecting the event_type column (index 1)
    for et in event_tuples:
        event_type = et[1]
        if event_type == "purchase":
            has_purchases = True
        if event_type == "session_end":
            has_session_ends = True

    try:
        with pg_conn.cursor() as cur:
            psycopg2.extras.execute_values(cur, _RAW_EVENTS_INSERT, event_tuples)

            if context_tuples:
                psycopg2.extras.execute_values(cur, _DECISION_CTX_INSERT, context_tuples)

        pg_conn.commit()
    except Exception:
        pg_conn.rollback()
        raise

    # ACK all processed messages
    if entry_ids:
        r.xack(STREAM_KEY, GROUP_NAME, *entry_ids)

    # Publish a pipeline trigger so service-mode can react
    trigger = json.dumps({
        "batch_size": batch_size,
        "has_purchases": has_purchases,
        "has_session_ends": has_session_ends,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    r.publish(TRIGGER_CHANNEL, trigger)

    log.info(
        "Flushed batch: %d events, %d contexts | purchases=%s session_ends=%s",
        batch_size, len(context_tuples), has_purchases, has_session_ends,
    )


# ── Main consumer loop ──────────────────────────────────────────────

def run_consumer():
    """
    Entry-point for the Redis Streams consumer.

    Connects to Redis and Postgres, creates the consumer group if needed,
    then enters an infinite read-batch-flush loop with exponential backoff
    on connection errors.
    """
    backoff = _BACKOFF_BASE_S

    while True:
        r = None
        pg_conn = None
        try:
            r = _get_redis()
            pg_conn = _get_pg_conn()
            _ensure_consumer_group(r)
            log.info(
                "Event consumer started (consumer=%s, group=%s, stream=%s).",
                CONSUMER_NAME, GROUP_NAME, STREAM_KEY,
            )
            backoff = _BACKOFF_BASE_S  # reset on successful connect

            # Accumulation buffers
            event_tuples = []
            context_tuples = []
            entry_ids = []
            last_flush = time.monotonic()

            while True:
                # Calculate remaining time before a forced flush
                elapsed = time.monotonic() - last_flush
                block_ms = max(100, int((FLUSH_INTERVAL_S - elapsed) * 1000))

                # XREADGROUP: fetch up to (BATCH_SIZE - buffered) entries
                remaining_capacity = BATCH_SIZE - len(event_tuples)
                if remaining_capacity <= 0:
                    # Buffer full — flush immediately
                    _flush_batch(pg_conn, event_tuples, context_tuples, entry_ids, r)
                    event_tuples, context_tuples, entry_ids = [], [], []
                    last_flush = time.monotonic()
                    continue

                results = r.xreadgroup(
                    GROUP_NAME, CONSUMER_NAME,
                    {STREAM_KEY: ">"},
                    count=remaining_capacity,
                    block=block_ms,
                )

                if results:
                    # results = [(stream_name, [(entry_id, {fields}), ...])]
                    for _stream, entries in results:
                        for entry_id, entry_data in entries:
                            try:
                                ev, ctx, eid = _parse_entry(entry_id, entry_data)
                                event_tuples.append(ev)
                                if ctx is not None:
                                    context_tuples.append(ctx)
                                entry_ids.append(eid)
                            except (json.JSONDecodeError, KeyError) as exc:
                                log.warning(
                                    "Skipping malformed entry %s: %s", entry_id, exc
                                )
                                # ACK bad messages so they don't block the group
                                r.xack(STREAM_KEY, GROUP_NAME, entry_id)

                # Time-based flush check
                if (time.monotonic() - last_flush) >= FLUSH_INTERVAL_S and event_tuples:
                    _flush_batch(pg_conn, event_tuples, context_tuples, entry_ids, r)
                    event_tuples, context_tuples, entry_ids = [], [], []
                    last_flush = time.monotonic()

                # Size-based flush check
                if len(event_tuples) >= BATCH_SIZE:
                    _flush_batch(pg_conn, event_tuples, context_tuples, entry_ids, r)
                    event_tuples, context_tuples, entry_ids = [], [], []
                    last_flush = time.monotonic()

        except (redis.exceptions.ConnectionError, redis.exceptions.TimeoutError) as e:
            log.error("Redis connection error: %s — retrying in %.1fs", e, backoff)
        except psycopg2.OperationalError as e:
            log.error("Postgres connection error: %s — retrying in %.1fs", e, backoff)
        except KeyboardInterrupt:
            log.info("Consumer interrupted — shutting down.")
            break
        except Exception as e:
            log.error("Unexpected error in consumer loop: %s — retrying in %.1fs", e, backoff, exc_info=True)
        finally:
            # Clean up connections before retry
            if pg_conn is not None:
                try:
                    pg_conn.close()
                except Exception:
                    pass

        time.sleep(backoff)
        backoff = min(backoff * _BACKOFF_FACTOR, _BACKOFF_MAX_S)


if __name__ == "__main__":
    run_consumer()
