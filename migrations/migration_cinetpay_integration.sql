-- ============================================================
-- MIGRATION : Support CinetPay Direct API v1 (tokens & checkout URL)
-- À exécuter dans Supabase SQL Editor
-- ============================================================

ALTER TABLE drop_point_recharges
  ADD COLUMN IF NOT EXISTS notify_token   TEXT,
  ADD COLUMN IF NOT EXISTS payment_token  TEXT,
  ADD COLUMN IF NOT EXISTS payment_url    TEXT;

CREATE INDEX IF NOT EXISTS idx_dp_recharges_ref_code ON drop_point_recharges(reference_code);
CREATE INDEX IF NOT EXISTS idx_dp_recharges_agg_ref  ON drop_point_recharges(aggregator_ref);

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS notify_token   TEXT,
  ADD COLUMN IF NOT EXISTS payment_token  TEXT,
  ADD COLUMN IF NOT EXISTS payment_url    TEXT;
