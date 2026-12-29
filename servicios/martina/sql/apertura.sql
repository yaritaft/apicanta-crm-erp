-- Apertura de Julieta a todo el equipo (Juan, 29/12: «el 1 de enero abramos Julieta para todos … y estemos atentos a todos
-- los feedback que vamos recibiendo»). Sólo la usa el servicio de Julieta. Idempotente.

-- A quién ya le dio la bienvenida: la fila se reserva antes de mandar, así nadie la recibe dos veces aunque se reinicie.
create table if not exists public.martina_bienvenidas (
  email        text primary key,
  "slackId"    text not null,
  nombre       text,
  estado       text not null default 'mandando' check (estado in ('mandando', 'enviada', 'dudosa')),
  "creadoEn"   timestamptz not null default now(),
  "enviadaEn"  timestamptz
);
alter table public.martina_bienvenidas enable row level security;
revoke all on public.martina_bienvenidas from anon, authenticated;

-- Todo lo que el equipo dice de cómo funciona Julieta.
create table if not exists public.martina_feedback (
  id           bigserial primary key,
  tipo         text not null check (tipo in ('falla', 'idea', 'bien')),
  texto        text not null,
  pidio        text,                                  -- qué le pidieron
  esperaba     text,                                  -- qué esperaban que hiciera
  quien        text,
  email        text,
  origen       text not null default 'privado',       -- privado | canal | #canal | error
  capturas     int not null default 0,
  estado       text not null default 'nuevo' check (estado in ('nuevo', 'resuelto')),
  nota         text,
  "creadoEn"   timestamptz not null default now(),
  "resueltoEn" timestamptz
);
create index if not exists martina_feedback_estado on public.martina_feedback (estado, "creadoEn" desc);
alter table public.martina_feedback enable row level security;
revoke all on public.martina_feedback from anon, authenticated;
revoke all on sequence public.martina_feedback_id_seq from anon, authenticated;
