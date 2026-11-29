-- =====================================================================
-- Moncolis — API Développeurs & E-commerce (/moncolidev & /api/v1)
-- À exécuter dans le SQL Editor de Supabase
-- =====================================================================

SET lock_timeout = '8s';
SET statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS public.developer_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_name TEXT NOT NULL,
  website_url TEXT,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  platform_type TEXT NOT NULL DEFAULT 'custom',
  monthly_volume TEXT DEFAULT '< 100',
  environment TEXT NOT NULL DEFAULT 'test' CHECK (environment IN ('test', 'live')),
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  webhook_url TEXT,
  webhook_secret TEXT,
  vendor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PENDING', 'ACTIVE', 'REVOKED', 'SUSPENDED')),
  requests_count BIGINT NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_developer_api_keys_hash ON public.developer_api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_developer_api_keys_email ON public.developer_api_keys(contact_email);
CREATE INDEX IF NOT EXISTS idx_developer_api_keys_vendor ON public.developer_api_keys(vendor_id);

-- Sécurité RLS stricte : accès réservé uniquement au backend (service_role)
ALTER TABLE public.developer_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "developer_api_keys_service_role_all" ON public.developer_api_keys;
CREATE POLICY "developer_api_keys_service_role_all"
  ON public.developer_api_keys
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- Colonnes optionnelles sur packages pour tracer les commandes e-commerce externes
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'packages') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'packages' AND column_name = 'external_order_id') THEN
      ALTER TABLE public.packages ADD COLUMN external_order_id TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'packages' AND column_name = 'api_key_id') THEN
      ALTER TABLE public.packages ADD COLUMN api_key_id UUID REFERENCES public.developer_api_keys(id) ON DELETE SET NULL;
    END IF;
  END IF;
END $$;
