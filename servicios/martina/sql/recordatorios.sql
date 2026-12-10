-- Recordatorios programados de Julieta (Juan, 10/12). Manu le pidió «recordatorios diarios de seguimiento» de una tarea y ella
-- contestó que no tenía reloj: sí lo tiene (corre en el servidor). Cada fila es un recordatorio: a quién, qué, cuándo toca
-- el próximo, si se repite (todos los días o días hábiles) y hasta cuándo. Si está atado a una tarea y la tarea se completa,
-- deja de sonar solo.
-- Privado: lo escribe y lo lee sólo el servidor de Julieta (service_role). Aditivo.

create table if not exists public.martina_recordatorios (
  id             bigserial primary key,
  para           text not null,          -- id de Slack
  "paraNombre"   text,
  texto          text not null,
  proximo        timestamptz not null,
  repetir        text not null default 'no' check (repetir in ('no', 'diario', 'habiles')),
  hasta          date,
  "tareaId"      text,
  "creadoPor"    text,
  activo         boolean not null default true,
  enviados       int not null default 0,
  "ultimoEnvio"  timestamptz,
  "creadoEn"     timestamptz not null default now()
);
create index if not exists martina_recordatorios_toca on public.martina_recordatorios (proximo) where activo;

alter table public.martina_recordatorios enable row level security;
revoke all on public.martina_recordatorios from anon, authenticated;
