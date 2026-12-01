-- ============================================================================
-- CEDEM · Cierre por Consejo, sin fechas límite (013)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

-- La ronda ya no exige fecha de cierre: se cierra a mano.
alter table public.rondas alter column cierra_en drop not null;

-- Cada Consejo se cierra por separado.
alter table public.ronda_consejos
  add column if not exists cerrada_en timestamptz,
  add column if not exists cerrada_por uuid references public.coaches (id) on delete set null;

create index if not exists ronda_consejos_cierre_idx on public.ronda_consejos (ronda_id, cerrada_en);
