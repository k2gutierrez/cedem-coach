-- ============================================================================
-- CEDEM · Minuta con conclusiones y seguimiento (018)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

alter table public.sesiones  add column if not exists conclusiones text;
alter table public.hallazgos add column if not exists seguimiento  text;
