-- =====================================================================
-- Moncolis — Durcissement RLS (Remédiation Audit de Sécurité VULN-01)
-- À exécuter dans le SQL Editor de Supabase
-- =====================================================================
-- Supprime les politiques trop permissives permettant l'écriture anonyme
-- sur `system_settings` et `vendors`, et restreint toutes les écritures
-- au rôle serveur privilégié `service_role`.
-- =====================================================================

SET lock_timeout = '8s';
SET statement_timeout = '30s';

DO $$
BEGIN
  -- 1. Durcir system_settings : lecture publique autorisée, écriture réservée à service_role
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'system_settings') THEN
    DROP POLICY IF EXISTS "system_settings_public_update" ON public.system_settings;
    DROP POLICY IF EXISTS "system_settings_service_role_write" ON public.system_settings;

    CREATE POLICY "system_settings_service_role_write"
      ON public.system_settings
      FOR ALL
      USING (auth.role() = 'service_role')
      WITH CHECK (auth.role() = 'service_role');

    RAISE NOTICE '✅ Policy system_settings durcie (écriture réservée à service_role)';
  END IF;

  -- 2. Durcir vendors : écriture réservée à service_role uniquement
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'vendors') THEN
    DROP POLICY IF EXISTS "vendors_write_policy" ON public.vendors;
    DROP POLICY IF EXISTS "vendors_service_role_write" ON public.vendors;

    CREATE POLICY "vendors_service_role_write"
      ON public.vendors
      FOR ALL
      USING (auth.role() = 'service_role')
      WITH CHECK (auth.role() = 'service_role');

    RAISE NOTICE '✅ Policy vendors durcie (écriture réservée à service_role)';
  END IF;
END $$;
