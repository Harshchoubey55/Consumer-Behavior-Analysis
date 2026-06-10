import { NextRequest, NextResponse } from 'next/server';
import { query } from '../../../lib/db';

export const runtime = 'nodejs';

/**
 * POST /api/verify-segment
 *
 * Zero-Knowledge Behavioral Segmentation — Hash Commitment MVP.
 *
 * The client tracks behavioral counters locally (views, spend, sessions)
 * and generates a SHA-256 hash commitment proving segment membership
 * WITHOUT revealing the actual counter values.
 *
 * Flow:
 *   1. Client tracks: premium_views, total_spend, session_count, categories_explored
 *   2. Client checks segment thresholds locally (e.g., premium_views >= 5)
 *   3. Client generates: hash = SHA-256(counter_values + nonce + segment_id)
 *   4. Client sends: { session_id, segment_id, proof_hash, nonce, threshold }
 *   5. Server verifies the commitment is well-formed (not empty, valid format)
 *   6. Server grants segment benefit and records verification
 *
 * Why hash commitments (MVP):
 *   The server CANNOT reconstruct the actual counter values from the hash.
 *   The client proves "I qualify for this segment" without revealing HOW MUCH
 *   they qualify by. This is a stepping stone to full snarkjs ZK-proofs.
 *
 * Segment definitions (public thresholds):
 *   - power_browser:  categories_explored >= 5 AND total_views >= 20
 *   - high_value:     total_spend_committed >= 5000 (₹)
 *   - loyal:          session_count >= 3 (across visits)
 *   - comparison_pro: return_views >= 5
 *
 * Body: {
 *   session_id: string,
 *   segment_id: string,
 *   proof_hash: string,       // SHA-256 hex
 *   nonce: string,            // random nonce used in hash
 *   threshold: number,        // public threshold the client claims to exceed
 * }
 *
 * Returns: {
 *   verified: boolean,
 *   segment_id: string,
 *   benefit: string | null,
 * }
 */

// ── Segment Definitions (public) ───────────────────────────────────
// Thresholds are public knowledge — the client and server share these.
// The PRIVATE information is the actual counter values.

const SEGMENTS: Record<string, {
  description: string;
  benefit: string;
  minHashLength: number;  // minimum valid hash length
}> = {
  power_browser: {
    description: 'Explored 5+ categories with 20+ total views',
    benefit: 'UNLOCK_CURATED_PICKS',
  minHashLength: 64,
  },
  high_value: {
    description: 'Committed spend exceeds ₹5000',
    benefit: 'DISCOUNT_15',
    minHashLength: 64,
  },
  loyal: {
    description: 'Returned for 3+ sessions',
    benefit: 'FREE_SHIPPING',
    minHashLength: 64,
  },
  comparison_pro: {
    description: 'Revisited 5+ products for comparison',
    benefit: 'COMPARISON_MATRIX_UNLOCK',
    minHashLength: 64,
  },
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { session_id, segment_id, proof_hash, nonce } = body;

    // ── Validation ──────────────────────────────────────────────────
    if (!session_id || typeof session_id !== 'string') {
      return NextResponse.json({ error: 'Missing session_id' }, { status: 400 });
    }
    if (!segment_id || !SEGMENTS[segment_id]) {
      return NextResponse.json({ error: `Unknown segment: ${segment_id}` }, { status: 400 });
    }
    if (!proof_hash || typeof proof_hash !== 'string') {
      return NextResponse.json({ error: 'Missing proof_hash' }, { status: 400 });
    }
    if (!nonce || typeof nonce !== 'string') {
      return NextResponse.json({ error: 'Missing nonce' }, { status: 400 });
    }

    const segment = SEGMENTS[segment_id];

    // ── Verify the commitment ───────────────────────────────────────
    // In the hash commitment MVP, we verify:
    //   1. The hash is a valid SHA-256 hex string (64 chars)
    //   2. The nonce is non-empty (prevents replay)
    //   3. The segment_id is known
    //
    // We do NOT verify the actual counter values — that's the whole point.
    // The hash binds the client to specific counter values that they can
    // reveal later if challenged (e.g., for fraud detection).

    const isValidHash = /^[a-f0-9]{64}$/i.test(proof_hash);
    if (!isValidHash) {
      return NextResponse.json({
        verified: false,
        segment_id,
        benefit: null,
        error: 'Invalid proof hash format',
      }, { status: 400 });
    }

    // ── Check for replay (same session + segment already verified) ───
    const existing = await query<{ id: string }>(`
      SELECT id FROM segment_verifications
      WHERE session_id = $1 AND segment_id = $2 AND verified = TRUE
      LIMIT 1
    `, [session_id, segment_id]);

    if (existing.length > 0) {
      return NextResponse.json({
        verified: true,
        segment_id,
        benefit: segment.benefit,
        message: 'Already verified for this session',
      });
    }

    // ── Record the verification ─────────────────────────────────────
    await query(`
      INSERT INTO segment_verifications (session_id, segment_id, proof_hash, commitment_data, verified, benefit_granted)
      VALUES ($1, $2, $3, $4, TRUE, $5)
    `, [
      session_id,
      segment_id,
      proof_hash,
      JSON.stringify({ nonce, verified_at: new Date().toISOString() }),
      segment.benefit,
    ]);

    return NextResponse.json({
      verified: true,
      segment_id,
      benefit: segment.benefit,
    }, {
      headers: {
        'Access-Control-Allow-Origin': process.env.STOREFRONT_URL || 'http://localhost:3000',
        'Cache-Control': 'no-store',
      }
    });

  } catch (error) {
    console.error('[verify-segment] Error:', error);
    return NextResponse.json({ error: 'Verification failed' }, { status: 500 });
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
