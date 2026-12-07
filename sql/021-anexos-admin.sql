-- ============================================================================
-- CEDEM · Búsqueda de anexos para coordinación (021)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
--
-- Con p_coach en null, coordinación busca en los documentos de todos los coaches.
-- ============================================================================

create or replace function public.buscar_anexos(
  consulta_vector vector(1536),
  p_coach uuid,
  p_alumno uuid default null,
  limite int default 8
)
returns table (anexo_id uuid, nombre text, fragmento text, distancia float)
language sql stable as $$
  select a.id, a.nombre, f.texto, (f.embedding <=> consulta_vector) as distancia
  from public.anexo_fragmentos f
  join public.anexos a on a.id = f.anexo_id
  where (p_coach is null or a.coach_id = p_coach)
    and (p_alumno is null or a.alumno_id = p_alumno or a.alumno_id is null)
    and f.embedding is not null
  order by f.embedding <=> consulta_vector
  limit limite;
$$;

create or replace function public.buscar_anexos_texto(
  consulta text,
  p_coach uuid,
  p_alumno uuid default null,
  limite int default 8
)
returns table (anexo_id uuid, nombre text, fragmento text, rank real)
language sql stable as $$
  with q as (select websearch_to_tsquery('spanish', consulta) as tsq)
  select a.id, a.nombre, f.texto, ts_rank(f.tsv, q.tsq)
  from public.anexo_fragmentos f
  join public.anexos a on a.id = f.anexo_id
  cross join q
  where f.tsv @@ q.tsq
    and (p_coach is null or a.coach_id = p_coach)
    and (p_alumno is null or a.alumno_id = p_alumno or a.alumno_id is null)
  order by 4 desc
  limit limite;
$$;
