-- Copia de seguridad semanal (pedido de Yari, 09/12): una cuenta de la base SÓLO para la copia.
-- Puede leer todo (para copiarlo entero, por eso salta la seguridad por filas) pero no puede cambiar ni borrar nada:
-- sólo SELECT, más anotar el resultado de cada copia en la tabla respaldos.
-- La clave no está acá: se genera aparte y vive sólo en el servidor de la copia.

create table if not exists public.respaldos (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('base', 'drive')),
  "empezoEn" timestamptz not null,
  "terminoEn" timestamptz not null default now(),
  ok boolean not null,
  resumen text not null,
  detalle jsonb,
  "avisadoEn" timestamptz
);
alter table public.respaldos enable row level security;
-- Sin políticas: la app no la lee con la sesión de nadie; Martina la lee con la clave del servidor para avisar.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'respaldo_lector') then
    create role respaldo_lector login bypassrls nosuperuser nocreatedb nocreaterole noinherit noreplication;
  end if;
end $$;
alter role respaldo_lector set statement_timeout = '30min';

grant usage on schema public to respaldo_lector;
grant select on all tables in schema public to respaldo_lector;
grant select on all sequences in schema public to respaldo_lector;
alter default privileges in schema public grant select on tables to respaldo_lector;
alter default privileges in schema public grant select on sequences to respaldo_lector;
grant insert on public.respaldos to respaldo_lector;
