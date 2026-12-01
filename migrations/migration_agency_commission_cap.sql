-- ============================================================
-- MIGRATION : Plafond de commission agence (50 $ USD par défaut)
-- Quand commission_debt_usd >= commission_cap_usd, l'agence
-- est bloquée pour les nouvelles commandes jusqu'au virement CinetPay.
-- À exécuter dans Supabase SQL Editor
-- ============================================================

ALTER TABLE agencies
  ADD COLUMN IF NOT EXISTS commission_debt_usd DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS commission_cap_usd  DECIMAL(12,2) NOT NULL DEFAULT 50.00;

CREATE TABLE IF NOT EXISTS agency_commission_payments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id        UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  amount_usd       DECIMAL(12,2) NOT NULL CHECK (amount_usd > 0),
  currency         TEXT NOT NULL DEFAULT 'CDF',
  amount_paid      DECIMAL(14,2) NOT NULL DEFAULT 0,
  reference_code   TEXT NOT NULL UNIQUE,
  aggregator_name  TEXT DEFAULT 'cinetpay',
  aggregator_ref   TEXT,
  notify_token     TEXT,
  payment_token    TEXT,
  payment_url      TEXT,
  status           TEXT NOT NULL DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  rejection_reason TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ag_comm_pay_agency ON agency_commission_payments(agency_id, status);
CREATE INDEX IF NOT EXISTS idx_ag_comm_pay_ref    ON agency_commission_payments(reference_code);

ALTER TABLE agency_commission_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access agency_commission_payments" ON agency_commission_payments;
CREATE POLICY "Service role full access agency_commission_payments"
  ON agency_commission_payments FOR ALL TO service_role USING (true) WITH CHECK (true);
