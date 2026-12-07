-- ============================================================================
-- CEDEM · Hallazgos agrupados por persona (023)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

alter table public.hallazgos
  add column if not exists persona text;
