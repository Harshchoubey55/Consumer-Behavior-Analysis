"""
phenotype_classifier.py
========================
Intent-Based Behavioral Clustering (v3.0)

Replaces the rigid archetype-based phenotyping (v2.0) with adaptive
clustering on real-time intent vectors collected from the client side.

Instead of assigning static labels like "COMPARISON_SHOPPER" from
session-aggregate features every 15 minutes, this agent now clusters
the 5-dimensional intent vectors that the storefront calculates in
real-time: [urgency, discovery, price_sensitivity, decisiveness,
comparison_depth].

The result is fluid "intent clusters" that shift as user behavior
evolves — not a rigid demographic box.

Research grounding:
  Shiv & Fedorikhin (1999): cognitive load affects decision style
  Iyengar & Lepper (2000): choice overload reduces conversion
  Ariely (2003): predictably irrational decision patterns cluster

The research question:
  "Do distinct, statistically separable behavioral intent clusters emerge
   from unsupervised clustering of real-time intent vectors, and do
   conversion rates differ significantly across them?"

Output tables:
  - phenotype_profiles   (one row per cluster per run)
  - session_phenotypes   (one row per session, assigned cluster)
  - user_behavioral_drift (cross-session drift detection)
"""

import logging
import uuid
import warnings
from typing import Any, Dict, List, Optional, Tuple
import numpy as np
from scipy import stats

warnings.filterwarnings("ignore")
log = logging.getLogger(__name__)

try:
    from sklearn.cluster import KMeans
    from sklearn.preprocessing import StandardScaler
    from sklearn.metrics import silhouette_score
    HAS_SKLEARN = True
except ImportError:
    HAS_SKLEARN = False
    log.warning("scikit-learn not available — PhenotypeAgent will be skipped.")

from agent_base import BaseAgent, InsufficientDataError


# ── Intent Vector dimensions ────────────────────────────────────────────────
# These match the 5D vector computed in the storefront's local_model.ts

INTENT_VECTOR_DIMS = [
    "urgency",
    "discovery",
    "price_sensitivity",
    "decisiveness",
    "comparison_depth",
]

FEATURE_DISPLAY_NAMES = {
    "urgency":           "urgency",
    "discovery":         "exploration breadth",
    "price_sensitivity": "price consciousness",
    "decisiveness":      "decisiveness",
    "comparison_depth":  "comparison depth",
}


# ── Dynamic phenotype naming ─────────────────────────────────────────────────

def _name_phenotype_dynamically(centroid: np.ndarray, feature_names: List[str]) -> Tuple[str, str]:
    """
    Assign a name to a cluster based on which intent vector dimension has
    the highest centroid value. Returns (human_name, archetype_code).

    This replaces the old session-feature-based naming with intent-driven labels.
    """
    signals = {
        "urgency":           ("Urgent Buyer",       "URGENT_BUYER",       1),
        "discovery":         ("Explorer",           "EXPLORER",           1),
        "price_sensitivity": ("Price-Conscious",    "PRICE_CONSCIOUS",    1),
        "decisiveness":      ("Decisive Shopper",   "DECISIVE_SHOPPER",   1),
        "comparison_depth":  ("Comparison Shopper", "COMPARISON_SHOPPER", 1),
    }

    best_signal_strength = -float("inf")
    best_name = "Unknown Archetype"
    best_code = "UNKNOWN"

    for i, feat in enumerate(feature_names):
        if feat not in signals:
            continue
        human, code, direction = signals[feat]
        # Signal strength = centroid value × direction
        strength = centroid[i] * direction
        if strength > best_signal_strength:
            best_signal_strength = strength
            best_name = human
            best_code = code

    return best_name, best_code


# ── K selection via silhouette ───────────────────────────────────────────────

def _select_k(X_scaled: np.ndarray, k_range: range = range(2, 7)) -> Tuple[int, float]:
    """
    Run K-Means for each K in k_range, pick K with highest silhouette score.
    Returns (best_k, best_silhouette).
    """
    best_k = k_range.start
    best_score = -1.0

    for k in k_range:
        if len(X_scaled) < k * 2:
            break  # not enough samples for this K
        km = KMeans(n_clusters=k, random_state=42, n_init=10)
        labels = km.fit_predict(X_scaled)
        if len(set(labels)) < 2:
            continue
        score = silhouette_score(X_scaled, labels)
        log.info(f"  K={k} → silhouette={score:.4f}")
        if score > best_score:
            best_score = score
            best_k = k

    return best_k, best_score


# ── Main phenotype pipeline ───────────────────────────────────────────────────

class PhenotypeAgent(BaseAgent):
    """
    Intent-Based Behavioral Clustering via K-Means.

    Inputs:  session_risk_log (intent vectors), sessions (conversion labels)
    Outputs: phenotype_profiles, session_phenotypes, user_behavioral_drift
    """
    name = "PhenotypeAgent"
    description = (
        "Clusters user sessions by real-time intent vectors (urgency, discovery, "
        "price_sensitivity, decisiveness, comparison_depth) using K-Means. "
        "Validates cluster separation with one-way ANOVA on conversion rates. "
        "Tracks cross-session behavioral drift."
    )
    version = "3.0"
    dependencies = ["ContextAnalysisAgent", "UserFeatureAgent"]

    def run(self, conn) -> Tuple[int, Dict]:
        if not HAS_SKLEARN:
            raise InsufficientDataError("scikit-learn not installed — phenotype clustering unavailable.")

        run_id = str(uuid.uuid4())
        log.info(f"[PhenotypeAgent] Starting intent-based clustering | sub-run-id={run_id}")

        # ── 1. Load intent vectors from session_risk_log ─────────────────
        with conn.cursor() as cur:
            cur.execute("""
                SELECT
                    srl.session_id,
                    srl.intent_vector,
                    COALESCE(s.converted, FALSE) AS converted,
                    COALESCE(s.user_id, s.session_id) AS user_id
                FROM (
                    -- Get the latest intent vector per session
                    SELECT DISTINCT ON (session_id)
                        session_id, intent_vector
                    FROM session_risk_log
                    WHERE intent_vector IS NOT NULL
                    ORDER BY session_id, scored_at DESC
                ) srl
                LEFT JOIN sessions s ON s.session_id = srl.session_id
                WHERE srl.intent_vector IS NOT NULL
            """)
            rows = cur.fetchall()

        if len(rows) < 10:
            raise InsufficientDataError(
                f"Only {len(rows)} sessions with intent vectors. "
                "Need ≥10 for meaningful clustering. Collect more user data first."
            )

        session_ids = [r["session_id"] for r in rows]
        user_ids    = [r["user_id"] for r in rows]
        converted   = np.array([bool(r["converted"]) for r in rows])

        # Parse intent vectors — they're stored as float[] in Postgres
        X = np.array([
            [float(v) for v in (r["intent_vector"] or [0.5]*5)]
            for r in rows
        ])

        # Validate dimensions
        if X.shape[1] != len(INTENT_VECTOR_DIMS):
            log.warning(
                f"[PhenotypeAgent] Expected {len(INTENT_VECTOR_DIMS)} dims, "
                f"got {X.shape[1]}. Padding/truncating."
            )
            if X.shape[1] < len(INTENT_VECTOR_DIMS):
                pad = np.full((X.shape[0], len(INTENT_VECTOR_DIMS) - X.shape[1]), 0.5)
                X = np.hstack([X, pad])
            else:
                X = X[:, :len(INTENT_VECTOR_DIMS)]

        # ── 2. Standardize ────────────────────────────────────────────────
        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(X)

        # ── 3. Select K via silhouette ─────────────────────────────────────
        log.info("[PhenotypeAgent] Selecting optimal K via silhouette score...")
        k_max = min(6, len(rows) // 5)
        best_k, best_silhouette = _select_k(X_scaled, range(2, max(3, k_max + 1)))
        log.info(f"[PhenotypeAgent] Best K={best_k} (silhouette={best_silhouette:.4f})")

        # ── 4. Final clustering ────────────────────────────────────────────
        km = KMeans(n_clusters=best_k, random_state=42, n_init=20)
        labels = km.fit_predict(X_scaled)
        centroids = scaler.inverse_transform(km.cluster_centers_)

        # ── 5. ANOVA: do conversion rates differ across clusters? ──────────
        conv_groups = [converted[labels == k].astype(float) for k in range(best_k)
                       if (labels == k).sum() >= 2]
        if len(conv_groups) >= 2:
            f_stat, p_val = stats.f_oneway(*conv_groups)
            anova_significant = p_val < 0.05
        else:
            f_stat, p_val = 0.0, 1.0
            anova_significant = False

        log.info(f"[PhenotypeAgent] ANOVA: F={f_stat:.3f}, p={p_val:.4f} "
                 f"({'significant ✓' if anova_significant else 'not significant'})")

        # ── 6. Name phenotypes dynamically ────────────────────────────────
        phenotype_names = []
        phenotype_codes = []
        seen_codes: Dict[str, int] = {}

        for k in range(best_k):
            name, code = _name_phenotype_dynamically(centroids[k], INTENT_VECTOR_DIMS)
            # Deduplicate if same code appears for multiple clusters
            if code in seen_codes:
                seen_codes[code] += 1
                code = f"{code}_{seen_codes[code]}"
                name = f"{name} (Variant {seen_codes[code]})"
            else:
                seen_codes[code] = 1
            phenotype_names.append(name)
            phenotype_codes.append(code)

        # ── 7. Write phenotype_profiles ────────────────────────────────────
        with conn.cursor() as cur:
            for k in range(best_k):
                mask = labels == k
                n_k = int(mask.sum())
                conv_rate_k = float(converted[mask].mean()) if n_k > 0 else 0.0
                c = centroids[k]

                # Map intent vector dims to the existing DB columns
                cur.execute("""
                    INSERT INTO phenotype_profiles (
                        run_id, cluster_k, phenotype_index, phenotype_name, archetype_code,
                        sample_size, conversion_rate,
                        avg_prior_views, avg_cart_adds, avg_searches,
                        avg_session_dur_s, avg_price_vs_median, avg_scroll_depth, avg_same_cat_views,
                        anova_f_stat, anova_p_value, anova_significant, silhouette_score
                    ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                    ON CONFLICT (run_id, phenotype_index) DO UPDATE SET
                        phenotype_name  = EXCLUDED.phenotype_name,
                        sample_size     = EXCLUDED.sample_size,
                        conversion_rate = EXCLUDED.conversion_rate,
                        generated_at    = NOW()
                """, (
                    run_id, best_k, k, phenotype_names[k], phenotype_codes[k],
                    n_k, round(conv_rate_k, 6),
                    round(float(c[0]), 4),  # urgency → avg_prior_views (repurposed column)
                    round(float(c[3]), 4),  # decisiveness → avg_cart_adds (repurposed)
                    round(float(c[4]), 4),  # comparison_depth → avg_searches (repurposed)
                    round(float(c[1]), 4),  # discovery → avg_session_dur_s (repurposed)
                    round(float(c[2]), 4),  # price_sensitivity → avg_price_vs_median (repurposed)
                    0.0,  # not applicable — intent vectors don't have scroll_depth directly
                    0.0,  # not applicable
                    round(float(f_stat), 6), round(float(p_val), 8), anova_significant,
                    round(float(best_silhouette), 6),
                ))

        # ── 8. Write session_phenotypes ────────────────────────────────────
        distances = km.transform(X_scaled)
        dist_to_assigned = distances[np.arange(len(labels)), labels]
        max_dist = dist_to_assigned.max() or 1.0
        confidences = 1.0 - (dist_to_assigned / max_dist)

        with conn.cursor() as cur:
            for i, (sid, label) in enumerate(zip(session_ids, labels)):
                cur.execute("""
                    INSERT INTO session_phenotypes
                        (session_id, run_id, phenotype_index, phenotype_name, archetype_code, confidence)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (session_id) DO UPDATE SET
                        run_id         = EXCLUDED.run_id,
                        phenotype_index= EXCLUDED.phenotype_index,
                        phenotype_name = EXCLUDED.phenotype_name,
                        archetype_code = EXCLUDED.archetype_code,
                        confidence     = EXCLUDED.confidence,
                        assigned_at    = NOW()
                """, (
                    sid, run_id, int(labels[i]),
                    phenotype_names[int(labels[i])],
                    phenotype_codes[int(labels[i])],
                    round(float(confidences[i]), 6),
                ))
        conn.commit()

        # ── 9. Cross-session behavioral drift ─────────────────────────────
        _compute_behavioral_drift(conn, session_ids, user_ids, labels, phenotype_names, phenotype_codes)

        log.info(f"[PhenotypeAgent] Done. K={best_k}, sessions={len(session_ids)}, "
                 f"ANOVA p={p_val:.4f}")
        return len(session_ids), {
            "best_k": best_k,
            "silhouette": round(float(best_silhouette), 4),
            "anova_p": round(float(p_val), 6),
            "anova_significant": anova_significant,
            "phenotypes": {phenotype_names[k]: int((labels == k).sum()) for k in range(best_k)},
        }

    def check_health(self, conn) -> Dict[str, Any]:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS n FROM session_phenotypes")
            n = cur.fetchone()["n"]
            cur.execute("SELECT COUNT(DISTINCT archetype_code) AS k FROM session_phenotypes")
            k = cur.fetchone()["k"]
        return {"session_phenotypes": n, "distinct_archetypes": k}


def _compute_behavioral_drift(
    conn,
    session_ids: List[str],
    user_ids: List[str],
    labels: np.ndarray,
    phenotype_names: List[str],
    phenotype_codes: List[str],
):
    """
    For each user with multiple sessions, detect behavioral drift:
    did their intent cluster assignment change across sessions?
    """
    with conn.cursor() as cur:
        cur.execute("""
            SELECT session_id, user_id, started_at
            FROM sessions
            WHERE session_id = ANY(%s)
            ORDER BY COALESCE(user_id, session_id), started_at
        """, (session_ids,))
        session_rows = cur.fetchall()

    from collections import defaultdict
    user_sessions: Dict[str, list] = defaultdict(list)
    sid_to_label = {sid: labels[i] for i, sid in enumerate(session_ids)}

    for row in session_rows:
        sid = row["session_id"]
        uid = row["user_id"] or sid
        if sid in sid_to_label:
            user_sessions[uid].append((sid, row["started_at"], sid_to_label[sid]))

    drifts = []
    for uid, sess in user_sessions.items():
        if len(sess) < 2:
            continue
        for idx, (sid, ts, label) in enumerate(sess):
            prev_label = sess[idx - 1][2] if idx > 0 else None
            drift = prev_label is not None and prev_label != label
            drift_type = (
                f"{phenotype_codes[prev_label]}→{phenotype_codes[label]}"
                if drift and prev_label is not None else None
            )
            drifts.append((
                uid, sid, idx + 1,
                phenotype_names[label], phenotype_codes[label],
                phenotype_names[prev_label] if prev_label is not None else None,
                drift, drift_type
            ))

    if drifts:
        with conn.cursor() as cur:
            for uid, sid, idx, pname, pcode, prev_pname, drift, dtype in drifts:
                cur.execute("""
                    INSERT INTO user_behavioral_drift
                        (user_id, session_id, session_index, phenotype_name, archetype_code,
                         prev_phenotype, drift_detected, drift_type)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
                    ON CONFLICT DO NOTHING
                """, (uid, sid, idx, pname, pcode, prev_pname, drift, dtype))
        conn.commit()

    drift_count = sum(1 for *_, d, _ in drifts if d)
    log.info(f"[PhenotypeAgent] Drift tracking: {drift_count} drifts across {len(user_sessions)} multi-session users.")
