-- Los cambios que Martina propone en los documentos del Drive (pedido de Juan, 08/12).
--
-- El circuito: Martina encuentra dónde dice algo (cerebro), propone «cambiar X por Y» en cada documento, lo publica
-- en el canal privado de Slack de los cambios y alguien de martina_aprueban lo aprueba con un botón. Recién ahí el
-- ERP (cron /api/cron/aplicar-cambios, con el permiso de edición de la cuenta de Google de la empresa) lo escribe en
-- el documento, y Martina avisa en el mismo mensaje cómo salió. Nada se escribe sin aprobación.
--
-- · martina_cambios: cada propuesta y su estado.
-- · martina_aprueban: los correos que pueden aprobar (Juan decidió: Yari, Manu y él). Se cargan aparte, a mano:
--   el repo es público y acá no va ninguno.
-- Sólo el servidor (Martina y el ERP, con la clave de servicio) lee y escribe estas tablas.
-- Idempotente: se puede correr de nuevo.

create table if not exists public.martina_aprueban (
  email   text primary key,
  "desde" timestamptz not null default now(),
  constraint martina_aprueban_email check (email = lower(btrim(email)) and email like '%@%')
);
alter table public.martina_aprueban enable row level security;
revoke all on public.martina_aprueban from anon, authenticated;

create table if not exists public.martina_cambios (
  id             text primary key,
  "documentoId"  text not null,                  -- wiki_documentos.id
  "driveId"      text not null,
  "driveMime"    text not null,
  titulo         text not null,
  enlace         text,
  buscar         text not null,
  reemplazar     text not null,
  motivo         text,
  veces          int not null default 0,          -- cuántas veces aparece según el texto que tiene la app
  "propuestoPor" text,                            -- correo de quien lo pidió
  estado         text not null default 'propuesto'
                   check (estado in ('propuesto', 'aprobado', 'aplicando', 'aplicado', 'descartado', 'error')),
  "decididoPor"  text,
  "decididoEn"   timestamptz,
  "aplicadoEn"   timestamptz,
  resultado      text,                            -- «se cambió 3 veces» o el error
  "slackCanal"   text,
  "slackTs"      text,
  "slackAvisado" boolean not null default false,  -- Martina ya puso el resultado en el mensaje
  "creadoEn"     timestamptz not null default now(),
  constraint martina_cambios_distinto check (buscar <> reemplazar and length(buscar) > 0)
);
create index if not exists martina_cambios_estado on public.martina_cambios (estado, "creadoEn");
alter table public.martina_cambios enable row level security;
revoke all on public.martina_cambios from anon, authenticated;
