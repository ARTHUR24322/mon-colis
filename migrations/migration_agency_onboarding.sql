-- Migration : Onboarding obligatoire des agences après approbation Super Admin
-- Exécuter dans Supabase -> SQL Editor

ALTER TABLE public.agencies
  ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS onboarding_step INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS onboarding_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS commercial_name TEXT,
  ADD COLUMN IF NOT EXISTS legal_name TEXT,
  ADD COLUMN IF NOT EXISTS legal_form TEXT,
  ADD COLUMN IF NOT EXISTS rccm_number TEXT,
  ADD COLUMN IF NOT EXISTS id_nat_number TEXT,
  ADD COLUMN IF NOT EXISTS nif_number TEXT,
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS has_insurance BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS insurance_ceiling_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS insurance_ceiling_currency TEXT DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS qr_otp_committed BOOLEAN DEFAULT false;

-- Index pour filtrer rapidement les agences opérationnelles et visibles côté vendeurs
CREATE INDEX IF NOT EXISTS idx_agencies_status_onboarding
  ON public.agencies (status, onboarding_completed);
