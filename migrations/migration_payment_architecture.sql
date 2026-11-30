-- ============================================================
-- MIGRATION : Architecture de paiement Moncolis
-- À exécuter dans Supabase SQL Editor
-- ============================================================

-- ── 1. TABLE wallets ────────────────────────────────────────
-- Chaque agence, vendeur et Moncolis a un wallet interne.
-- L'argent s'accumule ici à chaque livraison confirmée.
-- Le vrai virement Mobile Money n'est déclenché qu'au payout.

CREATE TABLE IF NOT EXISTS wallets (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type      TEXT NOT NULL CHECK (owner_type IN ('agency', 'vendor', 'moncolis')),
  owner_id        UUID NOT NULL,          -- FK vers profiles.id ou agencies.id
  balance_usd     DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  balance_fc      DECIMAL(14,0) NOT NULL DEFAULT 0,
  pending_usd     DECIMAL(12,2) NOT NULL DEFAULT 0.00, -- En cours de confirmation
  total_earned_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00, -- Cumulatif historique
  total_paid_out_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00, -- Total versé
  currency        TEXT NOT NULL DEFAULT 'USD',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_type, owner_id)
);

-- ── 2. TABLE transactions ────────────────────────────────────
-- Chaque mouvement financier est enregistré ici.
-- Une livraison DELIVERED génère automatiquement 3 transactions :
--   CREDIT_VENDOR   : part marchandise → wallet vendeur
--   COMMISSION      : commission Mon Colis → wallet moncolis
--   CREDIT_AGENCY   : frais net livraison → wallet agence

CREATE TYPE IF NOT EXISTS transaction_type AS ENUM (
  'CREDIT_VENDOR',      -- Versement automatique au vendeur (OTP validé)
  'CREDIT_AGENCY',      -- Part nette livraison à l'agence
  'COMMISSION',         -- Commission Mon Colis prélevée
  'PREPAYMENT',         -- Vendeur prépaye les frais de livraison (via agrégateur)
  'PAYOUT_VENDOR',      -- Virement réel → Mobile Money vendeur
  'PAYOUT_AGENCY',      -- Virement réel → Mobile Money agence
  'REFUND',             -- Remboursement (colis perdu/cassé)
  'ADJUSTMENT'          -- Correction manuelle Super Admin
);

CREATE TYPE IF NOT EXISTS transaction_status AS ENUM (
  'PENDING',    -- En attente (ex: agrégateur pas encore confirmé)
  'SUCCESS',    -- Confirmé et crédité
  'FAILED',     -- Échoué (paiement rejeté par agrégateur)
  'REFUNDED',   -- Remboursé
  'CANCELLED'   -- Annulé avant traitement
);

CREATE TABLE IF NOT EXISTS transactions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type                transaction_type NOT NULL,
  status              transaction_status NOT NULL DEFAULT 'SUCCESS',
  amount_usd          DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  amount_fc           DECIMAL(14,0) NOT NULL DEFAULT 0,
  exchange_rate       DECIMAL(10,2) NOT NULL DEFAULT 2400,

  -- Qui envoie / qui reçoit
  from_type           TEXT,   -- 'vendor', 'agency', 'client', 'moncolis'
  from_id             UUID,   -- FK owner_id
  to_type             TEXT,   -- 'vendor', 'agency', 'moncolis'
  to_id               UUID,   -- FK owner_id

  -- Référence au colis
  package_id          UUID REFERENCES packages(id) ON DELETE SET NULL,
  package_code        TEXT,   -- Copie du tracking_code pour lisibilité

  -- Paiement via agrégateur (rempli uniquement pour PREPAYMENT et PAYOUT_*)
  aggregator_name     TEXT,   -- 'cinetpay' | 'flutterwave' | 'mtn_momo' | 'pawapay'
  aggregator_ref      TEXT,   -- Référence unique de l'agrégateur
  aggregator_status   TEXT,   -- Statut brut retourné par l'agrégateur
  webhook_verified    BOOLEAN NOT NULL DEFAULT FALSE,

  -- Payout : détail du virement
  payout_method       TEXT,   -- 'mtn_momo' | 'airtel_money' | 'bank_transfer'
  payout_number       TEXT,   -- Numéro Mobile Money destinataire (masqué)
  payout_at           TIMESTAMPTZ,

  -- Méta
  notes               TEXT,
  created_by          UUID,   -- Super Admin si ADJUSTMENT
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── 3. TABLE payout_requests ─────────────────────────────────
-- Vendeur ou agence demande un virement vers son Mobile Money.
-- Le Super Admin valide (ou l'agrégateur le fait automatiquement).

CREATE TABLE IF NOT EXISTS payout_requests (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type      TEXT NOT NULL CHECK (owner_type IN ('agency', 'vendor')),
  owner_id        UUID NOT NULL,
  amount_usd      DECIMAL(12,2) NOT NULL,
  amount_fc       DECIMAL(14,0) NOT NULL DEFAULT 0,
  payout_method   TEXT NOT NULL DEFAULT 'mtn_momo',
  payout_number   TEXT NOT NULL,          -- Numéro Mobile Money
  payout_name     TEXT,                   -- Nom du titulaire
  status          TEXT NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'PROCESSING', 'PAID', 'REJECTED')),
  transaction_id  UUID REFERENCES transactions(id) ON DELETE SET NULL,
  rejection_reason TEXT,
  requested_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at    TIMESTAMPTZ,
  processed_by    UUID        -- Super Admin qui a validé
);

-- ── 4. TABLE commission_config ───────────────────────────────
-- Taux de commission configurable par agence (et global).

CREATE TABLE IF NOT EXISTS commission_config (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id       UUID REFERENCES agencies(id) ON DELETE CASCADE,
  -- Si agency_id IS NULL → taux global par défaut
  commission_rate DECIMAL(5,4) NOT NULL DEFAULT 0.1500,  -- 15.00%
  effective_from  DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(agency_id, effective_from)
);

-- Taux global par défaut (Mon Colis)
INSERT INTO commission_config (agency_id, commission_rate)
VALUES (NULL, 0.1500)
ON CONFLICT DO NOTHING;

-- ── 5. INDEX ────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_transactions_package_id ON transactions(package_id);
CREATE INDEX IF NOT EXISTS idx_transactions_to_id      ON transactions(to_id, to_type);
CREATE INDEX IF NOT EXISTS idx_transactions_from_id    ON transactions(from_id, from_type);
CREATE INDEX IF NOT EXISTS idx_transactions_status     ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallets_owner          ON wallets(owner_type, owner_id);
CREATE INDEX IF NOT EXISTS idx_payout_requests_owner  ON payout_requests(owner_type, owner_id, status);

-- ── 6. TRIGGER : updated_at automatique ─────────────────────
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_wallets_updated_at ON wallets;
CREATE TRIGGER trg_wallets_updated_at
  BEFORE UPDATE ON wallets
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_transactions_updated_at ON transactions;
CREATE TRIGGER trg_transactions_updated_at
  BEFORE UPDATE ON transactions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ── 7. RLS (Row Level Security) ──────────────────────────────
ALTER TABLE wallets           ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE payout_requests   ENABLE ROW LEVEL SECURITY;
ALTER TABLE commission_config ENABLE ROW LEVEL SECURITY;

-- Toutes les lectures/écritures passent par supabaseAdmin (service_role) → pas de RLS bloquante
-- Les règles ci-dessous permettent au service_role de tout faire
CREATE POLICY "Service role full access wallets"
  ON wallets FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Service role full access transactions"
  ON transactions FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Service role full access payout_requests"
  ON payout_requests FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Service role full access commission_config"
  ON commission_config FOR ALL TO service_role USING (true) WITH CHECK (true);
