-- ============================================================================
-- CEDEM · Asistencia que se registra una vez (015)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

alter table public.ronda_consejos
  add column if not exists asistencia_en timestamptz;
