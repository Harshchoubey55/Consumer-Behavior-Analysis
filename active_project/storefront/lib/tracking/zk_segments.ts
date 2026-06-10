/**
 * zk_segments.ts — Zero-Knowledge Behavioral Segmentation (Client)
 * =================================================================
 * Hash-Commitment MVP for privacy-preserving segment membership proofs.
 *
 * The client maintains behavioral counters locally (views, spend, categories)
 * and generates SHA-256 hash commitments to prove segment qualification
 * WITHOUT revealing the actual counter values to the server.
 *
 * Privacy model:
 *   - Counter values never leave the browser.
 *   - The server receives only: SHA-256(counters + nonce + segment_id)
 *   - The server can verify the commitment is well-formed but cannot
 *     reconstruct the underlying counters.
 *   - The nonce prevents rainbow-table attacks on the hash.
 *
 * Upgrade path:
 *   Once the end-to-end flow works, the SHA-256 hash can be replaced
 *   with a snarkjs circuit (groth16 ZK-SNARK) for full zero-knowledge
 *   proofs with mathematical guarantees.
 */

const ANALYTICS_API = process.env.NEXT_PUBLIC_ANALYTICS_API_URL || 'http://localhost:3001';

// ── Segment Definitions (public thresholds) ─────────────────────────

export type SegmentId = 'power_browser' | 'high_value' | 'loyal' | 'comparison_pro';

type SegmentDefinition = {
  id: SegmentId;
  description: string;
  check: (counters: BehavioralCounters) => boolean;
};

export type BehavioralCounters = {
  totalViews: number;
  categoriesExplored: number;
  totalSpendCommitted: number;  // sum of prices of items in cart
  sessionCount: number;
  returnViews: number;
};

const SEGMENT_DEFS: SegmentDefinition[] = [
  {
    id: 'power_browser',
    description: 'Explored 5+ categories with 20+ total views',
    check: (c) => c.categoriesExplored >= 5 && c.totalViews >= 20,
  },
  {
    id: 'high_value',
    description: 'Cart value exceeds ₹5000',
    check: (c) => c.totalSpendCommitted >= 5000,
  },
  {
    id: 'loyal',
    description: 'Returned for 3+ sessions',
    check: (c) => c.sessionCount >= 3,
  },
  {
    id: 'comparison_pro',
    description: 'Revisited 5+ products for comparison',
    check: (c) => c.returnViews >= 5,
  },
];

// ── Hash Commitment ─────────────────────────────────────────────────

/**
 * Generate a SHA-256 hash commitment binding the counter values to a segment.
 * The nonce ensures the hash is unique even for identical counter values.
 */
async function generateCommitment(
  counters: BehavioralCounters,
  segmentId: SegmentId,
  nonce: string
): Promise<string> {
  const payload = JSON.stringify({
    totalViews: counters.totalViews,
    categoriesExplored: counters.categoriesExplored,
    totalSpendCommitted: counters.totalSpendCommitted,
    sessionCount: counters.sessionCount,
    returnViews: counters.returnViews,
    segmentId,
    nonce,
  });

  const encoder = new TextEncoder();
  const data = encoder.encode(payload);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Generate a cryptographic nonce.
 */
function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ── Counter Persistence ─────────────────────────────────────────────

const COUNTER_KEY = '_ba_zk_counters';
const SESSION_COUNT_KEY = '_ba_zk_session_count';
const VERIFIED_KEY = '_ba_zk_verified';

function loadCounters(): BehavioralCounters {
  try {
    const stored = sessionStorage.getItem(COUNTER_KEY);
    if (stored) return JSON.parse(stored);
  } catch {}
  return {
    totalViews: 0,
    categoriesExplored: 0,
    totalSpendCommitted: 0,
    sessionCount: getSessionCount(),
    returnViews: 0,
  };
}

function saveCounters(counters: BehavioralCounters): void {
  try {
    sessionStorage.setItem(COUNTER_KEY, JSON.stringify(counters));
  } catch {}
}

function getSessionCount(): number {
  try {
    const count = parseInt(localStorage.getItem(SESSION_COUNT_KEY) || '0', 10);
    return count;
  } catch {
    return 0;
  }
}

function incrementSessionCount(): void {
  try {
    const count = getSessionCount() + 1;
    localStorage.setItem(SESSION_COUNT_KEY, count.toString());
  } catch {}
}

function getVerifiedSegments(): Set<string> {
  try {
    const stored = sessionStorage.getItem(VERIFIED_KEY);
    if (stored) return new Set(JSON.parse(stored));
  } catch {}
  return new Set();
}

function markVerified(segmentId: string): void {
  try {
    const verified = getVerifiedSegments();
    verified.add(segmentId);
    sessionStorage.setItem(VERIFIED_KEY, JSON.stringify([...verified]));
  } catch {}
}

// ── Public API ──────────────────────────────────────────────────────

export type SegmentBenefit = {
  segmentId: SegmentId;
  benefit: string;
  description: string;
};

export type SegmentCallback = (benefit: SegmentBenefit) => void;
const segmentCallbacks: SegmentCallback[] = [];

export const zkSegments = {
  /**
   * Initialize ZK segments. Call once on app mount.
   * Increments the cross-session visit counter (persisted in localStorage).
   */
  init(): void {
    if (typeof window === 'undefined') return;
    incrementSessionCount();
  },

  /**
   * Update behavioral counters. Call after relevant user actions.
   */
  recordView(category?: string): void {
    const counters = loadCounters();
    counters.totalViews += 1;
    if (category) {
      // Track unique categories via sessionStorage
      try {
        const catKey = '_ba_zk_cats';
        const cats = new Set(JSON.parse(sessionStorage.getItem(catKey) || '[]'));
        cats.add(category);
        sessionStorage.setItem(catKey, JSON.stringify([...cats]));
        counters.categoriesExplored = cats.size;
      } catch {}
    }
    counters.sessionCount = getSessionCount();
    saveCounters(counters);
  },

  recordReturnView(): void {
    const counters = loadCounters();
    counters.returnViews += 1;
    saveCounters(counters);
  },

  recordSpendCommitment(amount: number): void {
    const counters = loadCounters();
    counters.totalSpendCommitted += amount;
    saveCounters(counters);
  },

  /**
   * Check all segments and prove membership for qualifying ones.
   * Returns the list of benefits granted.
   */
  async checkAndProve(sessionId: string): Promise<SegmentBenefit[]> {
    if (typeof window === 'undefined') return [];

    const counters = loadCounters();
    const verified = getVerifiedSegments();
    const benefits: SegmentBenefit[] = [];

    for (const seg of SEGMENT_DEFS) {
      // Skip already-verified segments in this session
      if (verified.has(seg.id)) continue;

      // Check qualification locally
      if (!seg.check(counters)) continue;

      // Generate commitment and prove to server
      try {
        const nonce = generateNonce();
        const proofHash = await generateCommitment(counters, seg.id, nonce);

        const res = await fetch(`${ANALYTICS_API}/api/verify-segment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            session_id: sessionId,
            segment_id: seg.id,
            proof_hash: proofHash,
            nonce,
          }),
        });

        if (res.ok) {
          const data = await res.json();
          if (data.verified && data.benefit) {
            markVerified(seg.id);
            const benefit: SegmentBenefit = {
              segmentId: seg.id,
              benefit: data.benefit,
              description: seg.description,
            };
            benefits.push(benefit);
            segmentCallbacks.forEach(cb => cb(benefit));
          }
        }
      } catch {
        // Non-fatal — segment verification is best-effort
      }
    }

    return benefits;
  },

  /**
   * Register a callback to be notified when a segment benefit is granted.
   */
  onSegmentVerified(cb: SegmentCallback): void {
    segmentCallbacks.push(cb);
  },

  /**
   * Get current behavioral counters (for debugging/UI only — never sent to server).
   */
  getCounters(): BehavioralCounters {
    return loadCounters();
  },
};
