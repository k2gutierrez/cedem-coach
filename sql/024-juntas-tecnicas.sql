-- ============================================================================
-- CEDEM · Juntas técnicas (024)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

create table if not exists public.juntas_tecnicas (
  id             uuid primary key default gen_random_uuid(),
  coach_id       uuid not null references public.coaches (id) on delete cascade,
  fecha          date not null,
  titulo         text not null,
  alumnos        jsonb not null default '[]'::jsonb,   -- [{id, nombre}]
  formato        text,
  nombre_archivo text,
  archivo_url    text,
  texto          text not null default '',
  caracteres     integer not null default 0,
  creado_por     uuid references public.coaches (id) on delete set null,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  monday_item    text,
  monday_asset   text,
  monday_estado  text not null default 'pendiente' check (monday_estado in ('pendiente', 'enviado', 'error')),
  monday_error   text,
  unique (coach_id, fecha, titulo)
);

create index if not exists juntas_coach_idx on public.juntas_tecnicas (coach_id, fecha desc);

create table if not exists public.junta_fragmentos (
  id         uuid primary key default gen_random_uuid(),
  junta_id   uuid not null references public.juntas_tecnicas (id) on delete cascade,
  orden      integer not null default 0,
  texto      text not null,
  embedding  vector(1536),
  tsv        tsvector generated always as (to_tsvector('spanish', texto)) stored
);

create index if not exists junta_fragmentos_junta_idx on public.junta_fragmentos (junta_id);
create index if not exists junta_fragmentos_hnsw_idx
  on public.junta_fragmentos using hnsw (embedding vector_cosine_ops);
create index if not exists junta_fragmentos_tsv_idx on public.junta_fragmentos using gin (tsv);

alter table public.juntas_tecnicas enable row level security;
alter table public.junta_fragmentos enable row level security;
revoke all on public.juntas_tecnicas from anon, authenticated;
revoke all on public.junta_fragmentos from anon, authenticated;

-- Búsqueda por significado. p_coach null = coordinación, busca en todas.
create or replace function public.buscar_juntas(
  consulta_vector vector(1536),
  p_coach uuid,
  limite int default 6
)
returns table (junta_id uuid, fecha date, titulo text, fragmento text, distancia float)
language sql stable as $$
  select j.id, j.fecha, j.titulo, f.texto, (f.embedding <=> consulta_vector) as distancia
  from public.junta_fragmentos f
  join public.juntas_tecnicas j on j.id = f.junta_id
  where (p_coach is null or j.coach_id = p_coach)
    and f.embedding is not null
  order by f.embedding <=> consulta_vector
  limit limite;
$$;

create or replace function public.buscar_juntas_texto(
  consulta text,
  p_coach uuid,
  limite int default 6
)
returns table (junta_id uuid, fecha date, titulo text, fragmento text, rank real)
language sql stable as $$
  with q as (select websearch_to_tsquery('spanish', consulta) as tsq)
  select j.id, j.fecha, j.titulo, f.texto, ts_rank(f.tsv, q.tsq)
  from public.junta_fragmentos f
  join public.juntas_tecnicas j on j.id = f.junta_id
  cross join q
  where f.tsv @@ q.tsq
    and (p_coach is null or j.coach_id = p_coach)
  order by 5 desc
  limit limite;
$$;
