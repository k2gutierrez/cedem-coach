-- ============================================================================
-- CEDEM · Asistentes de una sesión (019)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

alter table public.sesiones
  add column if not exists asistentes jsonb;
