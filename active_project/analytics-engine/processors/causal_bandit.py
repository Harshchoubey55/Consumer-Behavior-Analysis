"""
causal_bandit.py — Thompson Sampling Contextual Bandits
=======================================================
Replaces the fixed-probability A/B/C randomization (v1) with an adaptive
Thompson Sampling bandit that learns which intervention works best for
each context bucket.

How it works:
  1. The score API (Node.js) reads Beta(α, β) parameters from bandit_arms,
     samples θ ~ Beta(α, β) for each arm, and selects the highest.
  2. This Python agent does the REWARD BACKFILL: when session outcomes
     are known, it updates α (on conversion) or β (on bounce) for the
     arm that was assigned in that context.

Arms (unchanged from v1):
  NONE           — control (no intervention)
  COMPARE_MATRIX — product comparison modal
  PRICE_REFRAME  — value framing toast

Context Buckets:
  Derived from the intent vector's dominant dimension + risk tier.
  Format: "{dominant_intent}_{risk_tier}"
  Example: "urgency_critical", "discovery_low", "default_medium"

Pipeline integration:
  - InterventionAgent calls run_intervention_pipeline(conn)
  - Step 1: Backfill rewards (session outcome → intervention_logs)
  - Step 2: Update Beta parameters in bandit_arms table
  - Step 3: Log per-bucket arm performance

Trade-off note:
  Thompson Sampling makes propensity scores non-stationary, which
  complicates IPW estimation. We log the actual sampling propensity
  at assignment time (in intervention_logs.propensity) so causal
  inference remains valid post-hoc.
"""

import logging
from datetime import datetime
from typing import Dict, List, Optional

logger = logging.getLogger(__name__)

# ── Arm configuration ───────────────────────────────────────────────
ARM_NAMES = ['NONE', 'COMPARE_MATRIX', 'PRICE_REFRAME']

INTENT_DIMS = ['urgency', 'discovery', 'price_sensitivity', 'decisiveness', 'comparison_depth']


# ── Reward Backfill ──────────────────────────────────────────────────

def backfill_rewards(conn) -> int:
    """
    Link intervention assignments to session outcomes.

    For every intervention_log where outcome_updated = FALSE,
    look up whether that session eventually converted (from sessions table).
    Update the outcome accordingly.
    """
    logger.info("Backfilling intervention rewards from session outcomes...")

    with conn.cursor() as cur:
        cur.execute("""
            UPDATE intervention_logs il
            SET
                outcome = CASE WHEN s.converted THEN 1 ELSE 0 END,
                outcome_updated = TRUE
            FROM sessions s
            WHERE il.session_id = s.session_id
              AND il.outcome_updated = FALSE
        """)
        updated = cur.rowcount

    conn.commit()
    logger.info(f"Reward backfill complete: {updated} intervention logs updated.")
    return updated


# ── Thompson Sampling Beta Parameter Updates ─────────────────────────

def update_bandit_arms(conn) -> int:
    """
    Recalculate Beta(α, β) for each (context_bucket, arm) pair
    from all outcome-resolved intervention logs.

    α = 1 + total_conversions  (prior + successes)
    β = 1 + total_failures     (prior + failures)

    We rebuild from scratch each run (not incremental) to prevent
    drift from stale state. With a Beta(1,1) prior, this gives
    accurate posteriors at any sample size.
    """
    logger.info("Updating Thompson Sampling bandit arm parameters...")

    with conn.cursor() as cur:
        # Compute per-bucket, per-arm stats from all resolved logs
        cur.execute("""
            SELECT
                COALESCE(context_bucket, 'default') AS context_bucket,
                assigned_arm,
                COUNT(*) AS pulls,
                SUM(CASE WHEN outcome = 1 THEN 1 ELSE 0 END) AS conversions
            FROM intervention_logs
            WHERE outcome_updated = TRUE
            GROUP BY COALESCE(context_bucket, 'default'), assigned_arm
        """)
        rows = cur.fetchall()

    if not rows:
        logger.info("No resolved intervention data yet. Bandit arms unchanged.")
        return 0

    updated = 0
    with conn.cursor() as cur:
        for row in rows:
            bucket = row["context_bucket"]
            arm = row["assigned_arm"]
            pulls = int(row["pulls"])
            conversions = int(row["conversions"])
            failures = pulls - conversions

            # Beta(α, β) = Beta(1 + conversions, 1 + failures)
            alpha = 1.0 + conversions
            beta = 1.0 + failures

            cur.execute("""
                INSERT INTO bandit_arms (context_bucket, arm_name, alpha, beta, pulls, conversions, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, NOW())
                ON CONFLICT (context_bucket, arm_name) DO UPDATE SET
                    alpha       = EXCLUDED.alpha,
                    beta        = EXCLUDED.beta,
                    pulls       = EXCLUDED.pulls,
                    conversions = EXCLUDED.conversions,
                    updated_at  = NOW()
            """, (bucket, arm, alpha, beta, pulls, conversions))
            updated += 1

    conn.commit()
    logger.info(f"Bandit arms updated: {updated} (context_bucket, arm) pairs.")
    return updated


# ── Arm Summary Stats ────────────────────────────────────────────────

def get_arm_summary(conn) -> List[Dict]:
    """
    Compute per-arm statistics for the dashboard.
    Includes both global stats and per-context-bucket breakdown.
    """
    with conn.cursor() as cur:
        # Global stats
        cur.execute("""
            SELECT
                assigned_arm AS arm_name,
                COUNT(*) AS pulls,
                SUM(CASE WHEN outcome = 1 THEN 1 ELSE 0 END) AS conversions,
                ROUND(AVG(outcome::numeric) * 100, 2) AS empirical_conversion_rate
            FROM intervention_logs
            WHERE outcome_updated = TRUE
            GROUP BY assigned_arm
            ORDER BY pulls DESC
        """)
        rows = cur.fetchall()

    return [dict(r) for r in rows]


def get_contextual_arm_summary(conn) -> List[Dict]:
    """
    Compute per-context-bucket, per-arm stats with Beta parameters.
    Used by the dashboard to show Thompson Sampling convergence.
    """
    with conn.cursor() as cur:
        cur.execute("""
            SELECT
                context_bucket,
                arm_name,
                alpha,
                beta,
                pulls,
                conversions,
                CASE WHEN pulls > 0
                    THEN ROUND((conversions::numeric / pulls) * 100, 2)
                    ELSE 0
                END AS empirical_rate,
                ROUND((alpha / (alpha + beta))::numeric * 100, 2) AS expected_rate
            FROM bandit_arms
            ORDER BY context_bucket, arm_name
        """)
        rows = cur.fetchall()

    return [dict(r) for r in rows]


# ── Pipeline Entry Point ─────────────────────────────────────────────

def run_intervention_pipeline(conn):
    """
    Intervention pipeline stage:

    1. Backfill rewards (link session outcomes to prior interventions)
    2. Update Thompson Sampling Beta parameters
    3. Log arm summary stats
    """
    logger.info("=" * 50)
    logger.info("Intervention Pipeline — Thompson Sampling Update")
    logger.info("=" * 50)

    # Step 1: Backfill rewards
    updated = backfill_rewards(conn)

    # Step 2: Update bandit arms
    arms_updated = update_bandit_arms(conn)

    # Step 3: Log summary
    summary = get_arm_summary(conn)
    if summary:
        logger.info("Global arm performance:")
        for arm in summary:
            logger.info(
                f"  {arm['arm_name']:20s} | "
                f"pulls={arm['pulls']:4d} | "
                f"conversions={arm['conversions']:3d} | "
                f"rate={arm['empirical_conversion_rate']}%"
            )
    else:
        logger.info("No intervention data yet. Awaiting storefront traffic.")

    # Step 4: Log contextual breakdown
    ctx_summary = get_contextual_arm_summary(conn)
    if ctx_summary:
        logger.info("Contextual arm parameters (Thompson Sampling):")
        for row in ctx_summary[:15]:  # top 15 to avoid log spam
            logger.info(
                f"  [{row['context_bucket']:25s}] {row['arm_name']:20s} | "
                f"α={row['alpha']:.1f} β={row['beta']:.1f} | "
                f"pulls={row['pulls']:3d} | "
                f"expected={row['expected_rate']}%"
            )

    logger.info("Intervention pipeline complete.")
    return summary
