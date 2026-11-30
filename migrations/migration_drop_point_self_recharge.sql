-- ============================================================
-- MIGRATION : Recharge autonome des Points Relais (Mobile Money)
-- & Tarification des crédits par le Super Admin
-- À exécuter dans Supabase SQL Editor
-- ============================================================

-- ── 1. Colonnes de tarification des crédits dans system_settings ──
ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS credit_price_usd     DECIMAL(10,4) NOT NULL DEFAULT 0.5000,
  ADD COLUMN IF NOT EXISTS credit_price_fc      DECIMAL(12,2) NOT NULL DEFAULT 1200.00,
  ADD COLUMN IF NOT EXISTS min_recharge_usd     DECIMAL(10,2) NOT NULL DEFAULT 10.00,
  ADD COLUMN IF NOT EXISTS min_recharge_fc      DECIMAL(12,0) NOT NULL DEFAULT 20000,
  ADD COLUMN IF NOT EXISTS credits_per_package  INTEGER       NOT NULL DEFAULT 1;

-- S'assurer que la ligne 'global' existe avec les valeurs par défaut
INSERT INTO system_settings (id, exchange_rate, credit_price_usd, credit_price_fc, min_recharge_usd, min_recharge_fc, credits_per_package)
VALUES ('global', 2400, 0.5000, 1200.00, 10.00, 20000, 1)
ON CONFLICT (id) DO NOTHING;

-- ── 2. TABLE drop_point_recharges ─────────────────────────────
-- Enregistre chaque demande de recharge initiée par un agent de Point Relais
-- via Mobile Money (M-Pesa, Airtel Money, Orange Money, MTN MoMo).
CREATE TABLE IF NOT EXISTS drop_point_recharges (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  drop_point_id   TEXT NOT NULL,              -- FK vers drop_points(id) de type TEXT
  agent_id        UUID,
  agent_name      TEXT,
  currency        TEXT NOT NULL CHECK (currency IN ('USD', 'FC')),
  amount_paid     DECIMAL(14,2) NOT NULL,
  unit_price      DECIMAL(12,4) NOT NULL,
  credits_granted INTEGER NOT NULL CHECK (credits_granted > 0),
  payment_method  TEXT NOT NULL CHECK (payment_method IN ('mpesa', 'airtel_money', 'orange_money', 'mtn_momo')),
  phone_number    TEXT NOT NULL,
  reference_code  TEXT NOT NULL UNIQUE,
  aggregator_name TEXT,
  aggregator_ref  TEXT,
  status          TEXT NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  rejection_reason TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at    TIMESTAMPTZ,
  confirmed_by    UUID
);

CREATE INDEX IF NOT EXISTS idx_dp_recharges_dp_id      ON drop_point_recharges(drop_point_id);
CREATE INDEX IF NOT EXISTS idx_dp_recharges_status     ON drop_point_recharges(status);
CREATE INDEX IF NOT EXISTS idx_dp_recharges_created_at ON drop_point_recharges(created_at DESC);

ALTER TABLE drop_point_recharges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access drop_point_recharges" ON drop_point_recharges;
CREATE POLICY "Service role full access drop_point_recharges"
  ON drop_point_recharges FOR ALL TO service_role USING (true) WITH CHECK (true);
