-- ============================================================================
-- CEDEM · Rondas por periodo y rondas de prueba (016)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

alter table public.rondas
  add column if not exists prueba boolean not null default false;

-- Las rondas que ya existen se crearon para probar.
update public.rondas set prueba = true where nombre in ('Consejo prueba', 'Noviembre 2026', 'Diciembre 2026');

create index if not exists rondas_periodo_idx on public.rondas (periodo) where prueba = false;
