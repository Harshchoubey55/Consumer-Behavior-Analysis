/**
 * local_model.ts — Intent Vector Calculator
 * ==========================================
 * Computes a real-time 5-dimensional Intent Vector in the browser.
 *
 * The vector captures the user's CURRENT behavioral state as a fluid
 * spectrum rather than a rigid archetype label. It updates continuously
 * as the user scrolls, clicks, and navigates — not on a 15-minute cron.
 *
 * Dimensions:
 *   [0] urgency           — How rushed is the user? (fast scrolls, few views, direct nav)
 *   [1] discovery          — How exploratory? (many views, broad categories, deep scrolls)
 *   [2] price_sensitivity  — How price-conscious? (viewing cheap items, comparing prices)
 *   [3] decisiveness       — How decisive? (short session, few views before cart add)
 *   [4] comparison_depth   — How much comparison? (return views, same-category browsing)
 *
 * Each dimension is a [0, 1] float, smoothed with an exponential moving
 * average so the vector evolves gradually — no jarring jumps.
 *
 * This replaces the FedAvg logistic regression. No gradients are exchanged.
 * The vector is passed directly to the /api/score endpoint for real-time
 * intervention selection via Thompson Sampling.
 *
 * Implementation: Pure TypeScript. Zero dependencies.
 */

// ── Intent Vector dimension indices ─────────────────────────────────────────
export const INTENT_DIMS = [
  'urgency',
  'discovery',
  'price_sensitivity',
  'decisiveness',
  'comparison_depth',
] as const;

export const N_DIMS = INTENT_DIMS.length;

// EMA smoothing factor — lower = smoother (0.3 means 30% new signal, 70% old)
const EMA_ALPHA = 0.3;

// ── Types ───────────────────────────────────────────────────────────────────

export type IntentVector = [number, number, number, number, number];

export type SessionSignals = {
  // Timing
  sessionDurationS: number;
  timeSinceLastEventMs: number;
  timeOnCurrentPageMs: number;
  // Scroll
  scrollDepthPct: number;
  scrollVelocityAvg: number;
  // Navigation
  totalProductViews: number;
  uniqueCategoriesViewed: number;
  returnViewCount: number;
  sameCategoryViews: number;
  searchCount: number;
  // Price
  pricesViewed: number[];
  currentProductPrice: number | null;
  // Cart
  cartAdds: number;
  // Engagement
  microHesitations: number;
  isFromSearch: boolean;
};

// ── Math helpers ────────────────────────────────────────────────────────────

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function ema(oldVal: number, newVal: number, alpha: number = EMA_ALPHA): number {
  return oldVal + alpha * (newVal - oldVal);
}

// ── Dimension calculators ───────────────────────────────────────────────────
// Each function takes raw session signals and returns a [0, 1] score.

function computeUrgency(s: SessionSignals): number {
  // High urgency = fast scrolling + few product views + short dwell times
  const scrollSpeed = clamp01(s.scrollVelocityAvg / 800);            // fast scroll → 1
  const fewViews = clamp01(1 - s.totalProductViews / 8);             // fewer views → 1
  const shortDwell = clamp01(1 - s.timeOnCurrentPageMs / 30000);     // short dwell → 1
  const directNav = s.isFromSearch ? 0.7 : 0.3;                     // search = more directed
  const shortSession = clamp01(1 - s.sessionDurationS / 300);       // short session → 1

  return clamp01(
    scrollSpeed * 0.25 +
    fewViews * 0.2 +
    shortDwell * 0.25 +
    directNav * 0.15 +
    shortSession * 0.15
  );
}

function computeDiscovery(s: SessionSignals): number {
  // High discovery = many product views, diverse categories, deep scrolls
  const manyViews = clamp01(s.totalProductViews / 10);               // many views → 1
  const broadCategories = clamp01(s.uniqueCategoriesViewed / 5);     // diverse → 1
  const deepScroll = clamp01(s.scrollDepthPct / 100);                // deep scroll → 1
  const longSession = clamp01(s.sessionDurationS / 600);            // long session → 1
  const searchUsage = clamp01(s.searchCount / 3);                    // searches → 1

  return clamp01(
    manyViews * 0.25 +
    broadCategories * 0.25 +
    deepScroll * 0.2 +
    longSession * 0.15 +
    searchUsage * 0.15
  );
}

function computePriceSensitivity(s: SessionSignals): number {
  if (s.pricesViewed.length === 0 || s.currentProductPrice === null) return 0.5;

  const sorted = [...s.pricesViewed].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const min = sorted[0];

  // How close is current product to the cheapest they've seen?
  const priceRange = (sorted[sorted.length - 1] - min) || 1;
  const closenessToMin = clamp01(1 - (s.currentProductPrice - min) / priceRange);

  // Is the current product below median?
  const belowMedian = s.currentProductPrice < median ? 0.7 : 0.3;

  // Many price comparisons = more price-sensitive behavior
  const comparisonCount = clamp01(s.pricesViewed.length / 8);

  return clamp01(
    closenessToMin * 0.4 +
    belowMedian * 0.3 +
    comparisonCount * 0.3
  );
}

function computeDecisiveness(s: SessionSignals): number {
  // High decisiveness = quick cart adds, few views, low hesitation
  const quickCartAdd = s.cartAdds > 0
    ? clamp01(1 - s.totalProductViews / (s.cartAdds * 5))  // fewer views per cart add → 1
    : 0.2;
  const lowHesitation = clamp01(1 - s.microHesitations / 5);         // few hesitations → 1
  const shortSession = clamp01(1 - s.sessionDurationS / 300);       // short session → 1
  const fewReturns = clamp01(1 - s.returnViewCount / 5);             // few return views → 1

  return clamp01(
    quickCartAdd * 0.35 +
    lowHesitation * 0.25 +
    shortSession * 0.2 +
    fewReturns * 0.2
  );
}

function computeComparisonDepth(s: SessionSignals): number {
  // High comparison = return views, same-category browsing, many views
  const returnViews = clamp01(s.returnViewCount / 4);                // many returns → 1
  const sameCatViews = clamp01(s.sameCategoryViews / 5);             // same category → 1
  const manyViews = clamp01(s.totalProductViews / 8);                // many views → 1
  const longDwell = clamp01(s.timeOnCurrentPageMs / 30000);          // long dwell → 1

  return clamp01(
    returnViews * 0.3 +
    sameCatViews * 0.3 +
    manyViews * 0.2 +
    longDwell * 0.2
  );
}

// ── Intent Vector Calculator class ──────────────────────────────────────────

class IntentVectorCalculator {
  private vector: IntentVector = [0.5, 0.5, 0.5, 0.5, 0.5]; // start neutral
  private updateCount: number = 0;

  /**
   * Recalculate the intent vector from current session signals.
   * Uses EMA smoothing so the vector evolves gradually.
   */
  update(signals: SessionSignals): IntentVector {
    const rawUrgency = computeUrgency(signals);
    const rawDiscovery = computeDiscovery(signals);
    const rawPriceSens = computePriceSensitivity(signals);
    const rawDecisive = computeDecisiveness(signals);
    const rawComparison = computeComparisonDepth(signals);

    // Use higher alpha for first few updates to converge faster from neutral
    const alpha = this.updateCount < 3 ? 0.6 : EMA_ALPHA;

    this.vector = [
      ema(this.vector[0], rawUrgency, alpha),
      ema(this.vector[1], rawDiscovery, alpha),
      ema(this.vector[2], rawPriceSens, alpha),
      ema(this.vector[3], rawDecisive, alpha),
      ema(this.vector[4], rawComparison, alpha),
    ];

    this.updateCount++;
    return this.getVector();
  }

  /**
   * Get the current intent vector (rounded to 4 decimal places).
   */
  getVector(): IntentVector {
    return this.vector.map(v =>
      Math.round(v * 10000) / 10000
    ) as IntentVector;
  }

  /**
   * Get the dominant intent dimension name and score.
   */
  getDominantIntent(): { dimension: string; score: number } {
    let maxIdx = 0;
    let maxVal = this.vector[0];
    for (let i = 1; i < N_DIMS; i++) {
      if (this.vector[i] > maxVal) {
        maxVal = this.vector[i];
        maxIdx = i;
      }
    }
    return { dimension: INTENT_DIMS[maxIdx], score: maxVal };
  }

  /**
   * Reset the vector (e.g., on new session).
   */
  reset(): void {
    this.vector = [0.5, 0.5, 0.5, 0.5, 0.5];
    this.updateCount = 0;
  }

  getUpdateCount(): number {
    return this.updateCount;
  }
}

// ── Singleton export ──────────────────────────────────────────────────────────
export const intentCalculator = new IntentVectorCalculator();
