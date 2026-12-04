-- ============================================================================
-- CEDEM · Documentos y notas por alumno y por Consejo (017)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

create table if not exists public.anexos (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.coaches (id) on delete cascade,
  alumno_id    uuid references public.alumnos (id) on delete cascade,
  sesion_id    uuid references public.sesiones (id) on delete cascade,
  nombre       text not null,
  origen       text not null default 'archivo' check (origen in ('archivo', 'nota')),
  archivo_url  text,
  texto        text not null,
  caracteres   integer not null default 0,
  creado_por   uuid references public.coaches (id) on delete set null,
  creado_en    timestamptz not null default now()
);

create index if not exists anexos_alumno_idx on public.anexos (alumno_id, creado_en desc);
create index if not exists anexos_coach_idx on public.anexos (coach_id, creado_en desc);
create index if not exists anexos_sesion_idx on public.anexos (sesion_id);

create table if not exists public.anexo_fragmentos (
  id         uuid primary key default gen_random_uuid(),
  anexo_id   uuid not null references public.anexos (id) on delete cascade,
  orden      integer not null default 0,
  texto      text not null,
  embedding  vector(1536),
  tsv        tsvector generated always as (to_tsvector('spanish', texto)) stored
);

create index if not exists anexo_fragmentos_anexo_idx on public.anexo_fragmentos (anexo_id);
create index if not exists anexo_fragmentos_hnsw_idx
  on public.anexo_fragmentos using hnsw (embedding vector_cosine_ops);
create index if not exists anexo_fragmentos_tsv_idx on public.anexo_fragmentos using gin (tsv);

alter table public.anexos enable row level security;
alter table public.anexo_fragmentos enable row level security;
revoke all on public.anexos from anon, authenticated;
revoke all on public.anexo_fragmentos from anon, authenticated;

-- Búsqueda por significado dentro de los documentos del coach (y de un alumno).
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
  where a.coach_id = p_coach
    and (p_alumno is null or a.alumno_id = p_alumno or a.alumno_id is null)
    and f.embedding is not null
  order by f.embedding <=> consulta_vector
  limit limite;
$$;

-- Búsqueda por palabras, para cuando falla la de significado.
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
    and a.coach_id = p_coach
    and (p_alumno is null or a.alumno_id = p_alumno or a.alumno_id is null)
  order by 4 desc
  limit limite;
$$;
