import { NextRequest, NextResponse } from 'next/server';
import { pushEventBatch, getRedis } from '../../../lib/redis';
import { v4 as uuidv4 } from 'uuid';
import * as crypto from 'crypto';

const VCSS_SECRET_KEY = process.env.VCSS_SECRET_KEY || 'default_insecure_vcss_secret_key_for_dev_only';

function signPayload(payload: string): string {
  return crypto.createHmac('sha256', VCSS_SECRET_KEY).update(payload).digest('hex');
}

function hashPayload(payload: string): string {
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export const runtime = 'nodejs';

type EventPayload = {
  event_type: string;
  session_id: string;
  user_id?: string;
  page_url?: string;
  page_type?: string;
  referrer?: string;
  product_id?: string;
  product_title?: string;
  product_price?: number;
  category?: string;
  quantity?: number;
  search_query?: string;
  checkout_step?: number;
  properties?: Record<string, unknown>;
  client_ts?: string;
  device_type?: string;
  intent_vector?: number[];
};

const VALID_EVENT_TYPES = new Set([
  'page_view', 'product_view', 'add_to_cart', 'remove_from_cart',
  'search', 'checkout_step', 'purchase', 'category_click',
  'session_start', 'session_end', 'click'
]);

const VALID_PAGE_TYPES = new Set([
  'home', 'plp', 'pdp', 'cart', 'checkout', 'search', 'other'
]);

function hashIp(ip: string): string {
  const hash = require('crypto').createHash('sha256').update(ip + (process.env.IP_SALT || 'salt')).digest('hex');
  return hash.substring(0, 16);
}

export async function POST(req: NextRequest) {
  try {
    const body: EventPayload | EventPayload[] = await req.json();
    const events = Array.isArray(body) ? body : [body];

    if (events.length === 0) {
      return NextResponse.json({ error: 'No events provided' }, { status: 400 });
    }

    if (events.length > 50) {
      return NextResponse.json({ error: 'Max 50 events per batch' }, { status: 400 });
    }

    const ip = req.headers.get('x-forwarded-for')?.split(',')[0] || 
               req.headers.get('x-real-ip') || 'unknown';
    const userAgent = req.headers.get('user-agent') || '';
    const ipHash = hashIp(ip);

    const streamPayloads: Record<string, unknown>[] = [];
    const inserted: string[] = [];
    const errors: string[] = [];
    const signatures: Array<{event_id: string, signature: string, state_root: string}> = [];
    
    // Process State Roots: assume batch belongs to a single session
    const sessionId = events[0].session_id.substring(0, 128);
    const redis = getRedis();
    let stateRoot = await redis.get(`session:${sessionId}:root`) || '0000000000000000000000000000000000000000000000000000000000000000';

    for (const event of events) {
      // ── Validation ──────────────────────────────────────────────
      if (!event.event_type || !VALID_EVENT_TYPES.has(event.event_type)) {
        errors.push(`Invalid event_type: ${event.event_type}`);
        continue;
      }
      if (!event.session_id || typeof event.session_id !== 'string') {
        errors.push('Missing session_id');
        continue;
      }

      const eventId = uuidv4();
      const clientTs = event.client_ts 
        ? new Date(event.client_ts).toISOString() 
        : new Date().toISOString();

      // ── Device detection ────────────────────────────────────────
      let deviceType = event.device_type || 'desktop';
      if (!event.device_type) {
        if (/mobile|android|iphone|ipad/i.test(userAgent)) {
          deviceType = /ipad|tablet/i.test(userAgent) ? 'tablet' : 'mobile';
        }
      }

      // ── Build the raw_events record ─────────────────────────────
      const eventRecord: Record<string, unknown> = {
        event_id: eventId,
        event_type: event.event_type,
        session_id: event.session_id.substring(0, 128),
        user_id: event.user_id || null,
        page_url: event.page_url || null,
        page_type: VALID_PAGE_TYPES.has(event.page_type || '') ? event.page_type : 'other',
        referrer: event.referrer || null,
        product_id: event.product_id || null,
        product_title: event.product_title || null,
        product_price: event.product_price || null,
        category: event.category || null,
        quantity: event.quantity || null,
        search_query: event.search_query || null,
        checkout_step: event.checkout_step || null,
        properties: event.properties ? JSON.stringify(event.properties) : null,
        client_ts: clientTs,
        server_ts: new Date().toISOString(),
        ip_hash: ipHash,
        user_agent: userAgent.substring(0, 500),
        device_type: deviceType,
      };

      // ── Build decision context if applicable ────────────────────
      let contextRecord: Record<string, unknown> | null = null;
      if (
        (event.event_type === 'product_view' || event.event_type === 'add_to_cart') &&
        event.product_id &&
        event.properties &&
        typeof event.properties === 'object'
      ) {
        const ctx = event.properties as Record<string, unknown>;
        contextRecord = {
          event_id: eventId,
          session_id: event.session_id.substring(0, 128),
          event_type: event.event_type,
          product_id: event.product_id,
          product_price: event.product_price || null,
          prior_product_views: Number(ctx.prior_product_views ?? 0),
          prior_cart_adds: Number(ctx.prior_cart_adds ?? 0),
          prior_searches: Number(ctx.prior_searches ?? 0),
          session_duration_so_far_s: Number(ctx.session_duration_so_far_s ?? 0),
          prices_seen_before: Array.isArray(ctx.prices_seen_before) ? ctx.prices_seen_before : [],
          median_price_seen: ctx.median_price_seen || null,
          min_price_seen: ctx.min_price_seen || null,
          max_price_seen: ctx.max_price_seen || null,
          price_rank_in_session: Number(ctx.price_rank_in_session ?? 1),
          price_vs_median_pct: ctx.price_vs_median_pct !== undefined ? Number(ctx.price_vs_median_pct) : null,
          is_most_expensive_seen: Boolean(ctx.is_most_expensive_seen),
          is_cheapest_seen: Boolean(ctx.is_cheapest_seen),
          time_on_page_before_ms: Number(ctx.time_on_page_before_ms ?? 0),
          scroll_depth_pct: Number(ctx.scroll_depth_pct ?? 0),
          is_from_search: Boolean(ctx.is_from_search),
          is_return_view: Boolean(ctx.is_return_view),
          same_category_views_before: Number(ctx.same_category_views_before ?? 0),
          device_type: deviceType,
          hour_of_day: new Date(clientTs).getHours(),
          day_of_week: new Date(clientTs).getDay(),
          client_ts: clientTs,
        };
      }

      // ── VCSS Cryptographic Attestation ──────────────────────────
      const eventPayloadString = JSON.stringify({ event: eventRecord, context: contextRecord });
      const nextRoot = hashPayload(stateRoot + eventPayloadString);
      
      // Sign the transition: "I attest that Event X resulted in State Root Y"
      const signaturePayload = `${eventId}:${nextRoot}`;
      const signature = signPayload(signaturePayload);

      stateRoot = nextRoot;

      signatures.push({
        event_id: eventId,
        signature,
        state_root: stateRoot
      });

      // ── Push to Redis stream ────────────────────────────────────
      streamPayloads.push({ event: eventRecord, context: contextRecord });
      inserted.push(eventId);
    }

    // Batch push all validated events to Redis in a single pipeline
    if (streamPayloads.length > 0) {
      await pushEventBatch(streamPayloads);
      await redis.set(`session:${sessionId}:root`, stateRoot, 'EX', 86400); // 24hr expiry
    }

    return NextResponse.json({
      success: true,
      inserted: inserted.length,
      signatures,
      errors: errors.length > 0 ? errors : undefined,
    }, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': process.env.STOREFRONT_URL || 'http://localhost:3000',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      }
    });

  } catch (error) {
    console.error('[events] Ingestion error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': process.env.STOREFRONT_URL || 'http://localhost:3000',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}
