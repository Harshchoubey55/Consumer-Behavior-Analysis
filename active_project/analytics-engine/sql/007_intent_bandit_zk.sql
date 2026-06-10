-- ============================================================================
-- 007_intent_bandit_zk.sql
-- Schema migrations for the architectural overhaul:
--   Phase 2.1: Intent Vectors (add intent_vector column to session_risk_log)
--   Phase 2.2: Thompson Sampling Contextual Bandits (bandit_arms table)
--   Phase 2.3: Zero-Knowledge Segments (segment_verifications table)
-- ============================================================================

-- ── Phase 2.1: Intent Vector storage ────────────────────────────────────────
-- The storefront now sends a 5D intent vector [urgency, discovery,
-- price_sensitivity, decisiveness, comparison_depth] with every score request.
-- Store it in session_risk_log for offline clustering by PhenotypeAgent.

ALTER TABLE session_risk_log
  ADD COLUMN IF NOT EXISTS intent_vector FLOAT[] DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_risk_log_intent
  ON session_risk_log(session_id)
  WHERE intent_vector IS NOT NULL;


-- ── Phase 2.2: Thompson Sampling Contextual Bandits ─────────────────────────
-- Replaces fixed-probability A/B/C with adaptive arm selection.
-- Each (context_bucket, arm_name) pair maintains Beta(α, β) parameters.

CREATE TABLE IF NOT EXISTS bandit_arms (
  context_bucket  TEXT NOT NULL,
  arm_name        TEXT NOT NULL,
  alpha           FLOAT NOT NULL DEFAULT 1.0,   -- Beta prior: successes + 1
  beta            FLOAT NOT NULL DEFAULT 1.0,   -- Beta prior: failures + 1
  pulls           INTEGER NOT NULL DEFAULT 0,
  conversions     INTEGER NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (context_bucket, arm_name)
);

-- Seed default arms so cold-start has uniform priors
INSERT INTO bandit_arms (context_bucket, arm_name, alpha, beta)
VALUES
  ('default', 'NONE',           1.0, 1.0),
  ('default', 'COMPARE_MATRIX', 1.0, 1.0),
  ('default', 'PRICE_REFRAME',  1.0, 1.0)
ON CONFLICT (context_bucket, arm_name) DO NOTHING;

-- Add context_bucket and intent_vector columns to intervention_logs
ALTER TABLE intervention_logs
  ADD COLUMN IF NOT EXISTS context_bucket TEXT DEFAULT NULL;

ALTER TABLE intervention_logs
  ADD COLUMN IF NOT EXISTS intent_vector FLOAT[] DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_intervention_bucket
  ON intervention_logs(context_bucket);


-- ── Phase 2.3: Zero-Knowledge Behavioral Segments ───────────────────────────
-- Hash-commitment MVP for privacy-preserving segment verification.
-- The client proves segment membership via hash commitments without
-- revealing raw behavioral counters.

CREATE TABLE IF NOT EXISTS segment_verifications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      TEXT NOT NULL,
  segment_id      TEXT NOT NULL,        -- e.g. 'power_browser', 'high_value', 'loyal'
  proof_hash      TEXT NOT NULL,        -- SHA-256 hash commitment
  commitment_data JSONB DEFAULT NULL,   -- { nonce, threshold, ... } for verification
  verified        BOOLEAN DEFAULT FALSE,
  benefit_granted TEXT DEFAULT NULL,    -- e.g. 'DISCOUNT_15', 'FREE_SHIPPING'
  verified_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_segment_session  ON segment_verifications(session_id);
CREATE INDEX IF NOT EXISTS idx_segment_id       ON segment_verifications(segment_id);
CREATE INDEX IF NOT EXISTS idx_segment_verified ON segment_verifications(verified);
