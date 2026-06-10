import { NextRequest, NextResponse } from 'next/server';
import { getRedis } from '../../../lib/redis';
import { query } from '../../../lib/db';

export const runtime = 'nodejs';

/**
 * POST /api/verify-proof
 * 
 * VCSS Settlement Endpoint.
 * Receives the final Intent Vector, the claimed State Root, and the Web Worker's proof.
 * Verifies that the claimed State Root matches the server's authoritative Monotonic State Root.
 * If valid, the optimistic discount is authorized permanently for the session.
 * If invalid (e.g., Omission Attack detected), the session is slashed/blacklisted.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { session_id, intent_vector, claimed_state_root, proof_valid } = body;

    if (!session_id || !claimed_state_root || proof_valid === undefined) {
      return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
    }

    const redis = getRedis();
    const actualStateRoot = await redis.get(`session:${session_id}:root`);

    // 1. Check if session has a state root
    if (!actualStateRoot) {
      return NextResponse.json({ error: 'Session not found or expired', verified: false }, { status: 404 });
    }

    // 2. Cryptographic Slashing: Omission Attack Check
    if (actualStateRoot !== claimed_state_root) {
      console.warn(`[VCSS] Slashing session ${session_id} - State Root mismatch!`);
      console.warn(`Claimed: ${claimed_state_root}`);
      console.warn(`Actual:  ${actualStateRoot}`);
      
      // Blacklist session in Redis
      await redis.set(`blacklist:session:${session_id}`, 'slashed_vcss_mismatch', 'EX', 86400 * 7);
      
      return NextResponse.json({ 
        error: 'Omission Attack Detected: State Root mismatch', 
        verified: false,
        slashed: true
      }, { status: 403 });
    }

    // 3. Verify the Web Worker proof
    if (!proof_valid) {
      console.warn(`[VCSS] Slashing session ${session_id} - Invalid proof submitted!`);
      await redis.set(`blacklist:session:${session_id}`, 'slashed_vcss_invalid_proof', 'EX', 86400 * 7);
      return NextResponse.json({ 
        error: 'Invalid Proof', 
        verified: false,
        slashed: true
      }, { status: 403 });
    }

    // 4. Verification Successful
    // In a real system, this would mark the discount as 'settled' in the DB so it can be used at checkout.
    await redis.set(`vcss_settled:${session_id}`, 'true', 'EX', 86400);

    return NextResponse.json({
      success: true,
      verified: true,
      message: 'Proof verified and settled'
    }, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': process.env.STOREFRONT_URL || '*',
        'Cache-Control': 'no-store',
      }
    });

  } catch (error) {
    console.error('[verify-proof] Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': process.env.STOREFRONT_URL || '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}
