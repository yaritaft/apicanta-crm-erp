-- Se corre una vez como postgres en el servidor de la copia: las cuentas y una plantilla que imita lo de Supabase
-- que las tablas de public usan (extensiones, auth.uid(), los roles de las políticas), para que la copia se restaure entera.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'respaldo') then create role respaldo login createdb; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
select 'create database plantilla_supabase owner respaldo' where not exists (select 1 from pg_database where datname = 'plantilla_supabase')\gexec
\c plantilla_supabase
create schema if not exists extensions;
create extension if not exists vector schema extensions;
create extension if not exists pg_trgm schema extensions;
create extension if not exists pgcrypto schema extensions;
create extension if not exists "uuid-ossp" schema extensions;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $f$ select null::uuid $f$;
create or replace function auth.role() returns text language sql stable as $f$ select null::text $f$;
create or replace function auth.email() returns text language sql stable as $f$ select null::text $f$;
create or replace function auth.jwt() returns jsonb language sql stable as $f$ select null::jsonb $f$;
alter database plantilla_supabase set search_path = public, extensions;
update pg_database set datistemplate = true where datname = 'plantilla_supabase';
-- La cuenta respaldo restaura sin ser dueña de estos esquemas: tiene que poder usarlos.
grant usage on schema auth, extensions to public;
grant select on auth.users to public;
grant execute on all functions in schema auth to public;
