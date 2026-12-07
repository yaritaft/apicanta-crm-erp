-- ==================================================================
-- Mensajes automáticos a los grupos de Telegram (Lili, 03/12).
--
-- Lili mandaba a mano, cada semana y a horario, los recordatorios a los
-- grupos de alumnos (lunes el reporte, martes el simulacro, miércoles la
-- sala de IA, jueves la de seguimiento, y en cada clase «en 15 minutos
-- arrancamos» y «estamos en vivo»). Un día se le pasó uno. LA RAÍZ: el
-- recordatorio dependía de que una persona se acordara, y si no salía
-- nadie se enteraba. Ahora:
--   · `telegram_programados`: cada mensaje con su texto, a qué grupos va,
--     qué días y a qué hora de Argentina. Lo editan quienes editan alumnos
--     (Servicio → Mensajes automáticos).
--   · `telegram_programados_envios`: una fila por mensaje, día y grupo. La
--     clave (`id`) es esa combinación: aunque dos pasadas corran a la vez,
--     el mismo mensaje no sale dos veces al mismo grupo el mismo día. La
--     escribe sólo el servidor (lib/telegram-programados-servidor.ts, cada
--     minuto desde vercel.json); la ven quienes ven alumnos.
--   · Si un mensaje no sale (Telegram lo rechaza o la pasada no corrió),
--     llega un aviso a la campanita de Customer Success y de los dueños.
-- Aditivo y se puede volver a correr; para deshacerlo:
--   drop table public.telegram_programados_envios; drop table public.telegram_programados;
-- ==================================================================

do $$ begin
  if to_regclass('public.telegram_grupos') is null then
    raise exception 'Esta no es la base del ERP (apicanta-erp): falta la tabla telegram_grupos.';
  end if;
end $$;

create table if not exists public.telegram_programados (
  id               text primary key,
  nombre           text not null default '',
  texto            text not null,
  -- Los chatId de telegram_grupos.
  grupos           text[] not null default '{}',
  -- 0 = domingo … 6 = sábado.
  dias             smallint[] not null default '{}',
  -- Hora de Argentina, «HH:MM».
  hora             text not null,
  activo           boolean not null default true,
  -- Días puntuales en que no sale (un feriado), «aaaa-mm-dd».
  saltear          text[] not null default '{}',
  orden            integer not null default 0,
  "creadoEn"       timestamptz not null default now(),
  "creadoPor"      text,
  "actualizadoEn"  timestamptz not null default now(),
  "actualizadoPor" text,
  constraint telegram_programados_texto check (length(btrim(texto)) > 0),
  constraint telegram_programados_hora check (hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  constraint telegram_programados_dias check (dias <@ array[0,1,2,3,4,5,6]::smallint[])
);

alter table public.telegram_programados enable row level security;
drop policy if exists telegram_programados_ver on public.telegram_programados;
create policy telegram_programados_ver on public.telegram_programados for select to authenticated using ((select public.ve('alumnos')));
drop policy if exists telegram_programados_cargar on public.telegram_programados;
create policy telegram_programados_cargar on public.telegram_programados for insert to authenticated with check ((select public.edita('alumnos')));
drop policy if exists telegram_programados_editar on public.telegram_programados;
create policy telegram_programados_editar on public.telegram_programados for update to authenticated
  using ((select public.edita('alumnos'))) with check ((select public.edita('alumnos')));
drop policy if exists telegram_programados_borrar on public.telegram_programados;
create policy telegram_programados_borrar on public.telegram_programados for delete to authenticated using ((select public.edita('alumnos')));
revoke all on public.telegram_programados from anon;
grant select, insert, update, delete on public.telegram_programados to authenticated;

create or replace function public.telegram_programado_tocado()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new."actualizadoEn" := now();
  return new;
end;
$$;
drop trigger if exists telegram_programados_tocado on public.telegram_programados;
create trigger telegram_programados_tocado before update on public.telegram_programados
  for each row execute function public.telegram_programado_tocado();

create table if not exists public.telegram_programados_envios (
  -- «<programadoId>|<aaaa-mm-dd>|<chatId>»
  id               text primary key,
  "programadoId"   text not null,
  fecha            date not null,
  "chatId"         text not null,
  -- Cuándo tenía que salir.
  "debiaSalir"     timestamptz not null,
  -- enviando | enviado | error | no_salio
  estado           text not null,
  intentos         integer not null default 1,
  error            text,
  "enviadoEn"      timestamptz,
  "mensajeId"      bigint,
  -- El texto tal como salió (con los links ya puestos).
  texto            text,
  "actualizadoEn"  timestamptz not null default now(),
  constraint telegram_programados_envios_estado check (estado in ('enviando', 'enviado', 'error', 'no_salio'))
);
create index if not exists telegram_programados_envios_fecha on public.telegram_programados_envios (fecha desc);
create index if not exists telegram_programados_envios_programado on public.telegram_programados_envios ("programadoId", fecha desc);

alter table public.telegram_programados_envios enable row level security;
drop policy if exists telegram_programados_envios_ver on public.telegram_programados_envios;
create policy telegram_programados_envios_ver on public.telegram_programados_envios for select to authenticated using ((select public.ve('alumnos')));
revoke all on public.telegram_programados_envios from anon;
grant select on public.telegram_programados_envios to authenticated;

-- ---------- Los recordatorios que Lili mandaba a mano (03/12) ----------
-- Por la mañana a las 10; las clases son a las 18 (lib/bienvenida-alumno.ts). Los grupos, por su chatId de telegram_grupos:
-- Novedades -1004338558206 · Hackear AI -1003990857017 · Hackear Biz -1004439139014. `on conflict do nothing`: si Lili ya los
-- editó, volver a correr esto no los pisa.
insert into public.telegram_programados (id, nombre, texto, grupos, dias, hora, orden, "creadoPor") values
  ('tgp_lun_reporte', 'Lunes: completar el reporte semanal',
   E'📝 ¡Buen día! Hoy es lunes: no te olvides de completar tu reporte semanal.\nEntrá con tu código (el mismo de siempre): {link_reporte}\n¡Nos ayuda a acompañarte mejor! 🙌',
   array['-1004338558206', '-1004439139014'], array[1]::smallint[], '10:00', 10, 'Lili (pedido del 03/12)'),
  ('tgp_mar_simulacro', 'Martes: sala de simulacro e inscripción',
   E'🎤 ¡Buen día! Hoy a las 18 h (Argentina) es la sala de simulacros de entrevista.\nSi querés participar, anotate con tu código: {link_simulacro}\nLink de la sala: {zoom_martes}',
   array['-1004338558206'], array[2]::smallint[], '10:00', 20, 'Lili (pedido del 03/12)'),
  ('tgp_mie_ia', 'Miércoles: sala exclusiva de IA',
   E'🤖 ¡Buen día! Hoy a las 18 h (Argentina) es la sala exclusiva de IA. ¡Traé tus consultas!\nLink de la sala: {zoom_miercoles}',
   array['-1003990857017'], array[3]::smallint[], '10:00', 30, 'Lili (pedido del 03/12)'),
  ('tgp_jue_sala', 'Jueves: sala de seguimiento y consultas',
   E'📌 ¡Buen día! Hoy a las 18 h (Argentina) es la sala de seguimiento y consultas.\nSi no podés venir, dejá tu consulta con tu código y te la respondemos en la clase: {link_consultas}\nLink de la sala: {zoom_jueves}',
   array['-1004338558206', '-1004439139014'], array[4]::smallint[], '10:00', 40, 'Lili (pedido del 03/12)'),
  ('tgp_mar_15', 'Martes: en 15 minutos empieza',
   E'⏰ En 15 minutos iniciamos la clase. ¡Te esperamos!\n{zoom_martes}',
   array['-1004338558206'], array[2]::smallint[], '17:45', 50, 'Lili (pedido del 03/12)'),
  ('tgp_mie_15', 'Miércoles: en 15 minutos empieza',
   E'⏰ En 15 minutos iniciamos la clase. ¡Te esperamos!\n{zoom_miercoles}',
   array['-1003990857017'], array[3]::smallint[], '17:45', 60, 'Lili (pedido del 03/12)'),
  ('tgp_jue_15', 'Jueves: en 15 minutos empieza',
   E'⏰ En 15 minutos iniciamos la clase. ¡Te esperamos!\n{zoom_jueves}',
   array['-1004338558206', '-1004439139014'], array[4]::smallint[], '17:45', 70, 'Lili (pedido del 03/12)'),
  ('tgp_mar_vivo', 'Martes: estamos en vivo',
   E'🔴 ¡Estamos en vivo! Sumate: {zoom_martes}',
   array['-1004338558206'], array[2]::smallint[], '18:00', 80, 'Lili (pedido del 03/12)'),
  ('tgp_mie_vivo', 'Miércoles: estamos en vivo',
   E'🔴 ¡Estamos en vivo! Sumate: {zoom_miercoles}',
   array['-1003990857017'], array[3]::smallint[], '18:00', 90, 'Lili (pedido del 03/12)'),
  ('tgp_jue_vivo', 'Jueves: estamos en vivo',
   E'🔴 ¡Estamos en vivo! Sumate: {zoom_jueves}',
   array['-1004338558206', '-1004439139014'], array[4]::smallint[], '18:00', 100, 'Lili (pedido del 03/12)')
on conflict (id) do nothing;

-- ---------- Varias horas por mensaje (Juan Cruz, 04/12) ----------
-- `horas`: todas las horas a las que sale. `hora` queda como la primera (la mantiene el disparador): así la app de antes, que
-- sólo conoce `hora`, sigue andando, y un mensaje cargado con sólo `hora` sale a esa hora.
alter table public.telegram_programados add column if not exists horas text[] not null default '{}';

create or replace function public.telegram_programado_horas()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(cardinality(new.horas), 0) = 0 then
    new.horas := array[new.hora];
  elsif tg_op = 'UPDATE' and new.hora is distinct from old.hora and new.horas is not distinct from old.horas then
    new.horas := array[new.hora];  -- la app de antes cambia sólo `hora`
  end if;
  new.horas := array(select distinct h from unnest(new.horas) as h order by h);
  new.hora := new.horas[1];
  return new;
end;
$$;
drop trigger if exists telegram_programados_horas on public.telegram_programados;
create trigger telegram_programados_horas before insert or update on public.telegram_programados
  for each row execute function public.telegram_programado_horas();

update public.telegram_programados set horas = array[hora] where cardinality(horas) = 0;
alter table public.telegram_programados drop constraint if exists telegram_programados_horas;
alter table public.telegram_programados add constraint telegram_programados_horas check (
  cardinality(horas) between 1 and 24
  and array_to_string(horas, ',') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9])*$');

-- ---------- Fechas puntuales (Lili, 07/12) ----------
-- Las salas de Hackear AI del miércoles 9 y 16/12 pasaban al viernes 11 y 18 y no había cómo: sólo existían mensajes de todas las
-- semanas. `fechas`: si tiene alguna, el mensaje sale sólo esos días («aaaa-mm-dd») y `dias` no cuenta; vacío, como siempre.
alter table public.telegram_programados add column if not exists fechas text[] not null default '{}';
alter table public.telegram_programados drop constraint if exists telegram_programados_fechas;
alter table public.telegram_programados add constraint telegram_programados_fechas check (
  cardinality(fechas) = 0 or array_to_string(fechas, ',') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(,[0-9]{4}-[0-9]{2}-[0-9]{2})*$');

-- ---------- Diagnóstico ----------
select id, horas, dias, fechas, array_length(grupos, 1) as grupos, activo from public.telegram_programados order by orden;
