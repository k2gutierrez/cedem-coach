-- ============================================================================
-- CEDEM · Participantes de una sesión (020)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

alter table public.sesiones
  add column if not exists participantes jsonb;
