-- ============================================================================
-- CEDEM · Encuesta de relevancia (012)
-- Pegar en Supabase → SQL Editor → Run. Idempotente.
-- ============================================================================

create table if not exists public.rondas (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  periodo     text not null,
  abre_en     timestamptz not null default now(),
  cierra_en   timestamptz not null,
  estado      text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  creado_por  uuid references public.coaches (id) on delete set null,
  creado_en   timestamptz not null default now(),
  cerrado_por uuid references public.coaches (id) on delete set null,
  cerrado_en  timestamptz
);

create table if not exists public.ronda_consejos (
  id           uuid primary key default gen_random_uuid(),
  ronda_id     uuid not null references public.rondas (id) on delete cascade,
  clave        text not null,
  nombre       text not null,
  coach_email  text not null,
  coach_nombre text,
  alumnos      jsonb not null default '[]'::jsonb,
  token        text not null unique,
  unique (ronda_id, clave)
);

create table if not exists public.relevancia_respuestas (
  id              uuid primary key default gen_random_uuid(),
  ronda_id        uuid not null references public.rondas (id) on delete cascade,
  consejo_id      uuid not null references public.ronda_consejos (id) on delete cascade,
  evaluador_email text not null,
  rol             text not null check (rol in ('alumno', 'coach')),
  votos           jsonb not null default '{}'::jsonb,
  asistencia      jsonb not null default '{}'::jsonb,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),
  unique (consejo_id, evaluador_email)
);

create table if not exists public.relevancia_resultados (
  id                    uuid primary key default gen_random_uuid(),
  ronda_id              uuid not null references public.rondas (id) on delete cascade,
  consejo_id            uuid not null references public.ronda_consejos (id) on delete cascade,
  alumno_email          text not null,
  nombre                text not null,
  promedio_companeros   numeric(5,2),
  nota_coach            numeric(5,2),
  final                 numeric(5,2),
  ausente               boolean not null default false,
  actualizado_en        timestamptz not null default now(),
  unique (consejo_id, alumno_email)
);

create index if not exists rondas_estado_idx on public.rondas (estado, cierra_en);

alter table public.rondas enable row level security;
alter table public.ronda_consejos enable row level security;
alter table public.relevancia_respuestas enable row level security;
alter table public.relevancia_resultados enable row level security;

revoke all on public.rondas from anon, authenticated;
revoke all on public.ronda_consejos from anon, authenticated;
revoke all on public.relevancia_respuestas from anon, authenticated;
revoke all on public.relevancia_resultados from anon, authenticated;
