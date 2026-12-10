-- Todo lo que se escribe en los canales de Slack donde está Julieta (Juan, 10/12: «que guarde todos los chats de Slack
-- para que tenga contexto de todos los canales»; ej. el closer pasó la venta a #llamadas-de-venta pero no la cargó en el ERP).
-- Los mensajes PRIVADOS (DM) nunca se guardan acá. Sólo la usa el servicio de Julieta (clave de servicio), que sigue la
-- regla de siempre: cada uno ve lo de los canales en los que está. Idempotente.
create table if not exists public.slack_canales (
  id          text primary key,                -- C0AB3U1U1JT
  nombre      text not null,                   -- llamadas-de-venta
  privado     boolean not null default false,
  miembros    text[] not null default '{}',     -- slack ids
  "leidoHasta" text,                            -- ts del último mensaje traído (para seguir de ahí)
  "actualizadoEn" timestamptz not null default now()
);
create table if not exists public.slack_mensajes (
  canal       text not null references public.slack_canales(id) on delete cascade,
  ts          text not null,                   -- id del mensaje en Slack (también es la hora)
  hilo        text,                            -- ts del mensaje padre si es respuesta en un hilo
  usuario     text,                            -- slack id
  autor       text,                            -- nombre legible al guardarlo
  texto       text not null default '',
  archivos    jsonb not null default '[]',
  respuestas  int not null default 0,
  editado     boolean not null default false,
  borrado     boolean not null default false,
  fecha       timestamptz not null,            -- = ts como hora
  "guardadoEn" timestamptz not null default now(),
  primary key (canal, ts)
);
create index if not exists slack_mensajes_fecha on public.slack_mensajes (fecha desc);
create index if not exists slack_mensajes_canal_fecha on public.slack_mensajes (canal, fecha desc);
create index if not exists slack_mensajes_texto on public.slack_mensajes using gin (to_tsvector('spanish', texto));
alter table public.slack_canales enable row level security;
alter table public.slack_mensajes enable row level security;
revoke all on public.slack_canales, public.slack_mensajes from anon, authenticated;
