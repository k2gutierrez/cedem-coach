-- ============================================================================
-- CEDEM · Temas abiertos y riesgos de la minuta (022)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

alter table public.sesiones
  add column if not exists temas_abiertos jsonb,
  add column if not exists riesgos        jsonb;
