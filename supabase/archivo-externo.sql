-- ==================================================================
-- Archivo de herramientas que se dan de baja (Manuel, 05/12/2026)
--
--   «Estamos por dar de baja Airtable definitivamente. ¿Podrás hacer la
--    descarga masiva de toda la información para que no nos quede nada
--    pendiente?»
--
-- Lo que se usa de una herramienta vieja ya vive en sus tablas de la app
-- (alumnos, llamadas, testimonios…). Pero un import nunca trae todo: las
-- columnas que la app no tiene, las tablas que nadie migró y lo que una vista
-- filtrada dejó afuera se perdían el día que se cerraba la cuenta. Esto guarda
-- la copia ENTERA, fila por fila y tal cual estaba, para buscarla y bajarla
-- desde Ajustes → Datos → Archivo, aunque la herramienta ya no exista.
--
-- Una fila por fila del archivo. La fila 0 de cada tabla lleva los nombres de
-- las columnas (jsonb no guarda el orden de las claves): `datos` es la lista
-- de valores en ese orden. `enApp` dice dónde quedó esa fila en la app
-- ({tipo, id, nombre}) o null si no está.
--
-- Lo ven los dueños; lo escribe sólo el servidor (se carga con
-- scripts/archivar-externo.py). Se puede volver a correr.
-- Para deshacerlo: drop table public.archivo_externo;
-- ==================================================================

create table if not exists public.archivo_externo (
  id text primary key,                 -- «<fuente>:<tabla>:<fila>»
  fuente text not null,                -- 'airtable'
  base text not null default '',       -- 'CRM Apicanta'
  tabla text not null,                 -- '☎️ Booking Calls'
  fila int not null,                   -- 0 = encabezados
  datos jsonb not null,                -- lista de valores (o de nombres de columna en la fila 0)
  "enApp" jsonb,                       -- {tipo, id, nombre} o null
  "guardadoEn" timestamptz not null default now(),
  "guardadoPor" text not null default ''
);
create index if not exists archivo_externo_tabla_idx on public.archivo_externo (fuente, tabla, fila);

alter table public.archivo_externo enable row level security;
drop policy if exists archivo_externo_ver on public.archivo_externo;
create policy archivo_externo_ver on public.archivo_externo for select to authenticated using ((select public.es_dueno()));
revoke all on public.archivo_externo from public, anon, authenticated;
grant select on public.archivo_externo to authenticated;
grant select, insert, update, delete on public.archivo_externo to service_role;
