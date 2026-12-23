-- El historial del Follow Up de cada alumno — Apicanta ERP (Liliana, 21/12). Aditivo: suma una tabla, dos disparadores y una función.
--
-- «Las modificaciones que voy realizando en el campo Follow Up cada vez que me comunico con un alumno no quedan registradas como
-- comentarios individuales de cada seguimiento… el campo se actualiza y muestra el último estado seleccionado, pero no queda
-- registrado el anterior.»
--
-- La raíz: `seguimiento_alumnos."followUp"` es un solo casillero y cada cambio pisaba el anterior. Ahora cada cambio es una fila de
-- `seguimiento_historial` (cómo estaba, cómo quedó, quién, cuándo, qué se le recomendó y el comentario).
--   1) La app escribe el paso al registrar un seguimiento o cambiar el Follow Up (src/lib/store.ts), ANTES de guardar el cambio.
--   2) Un disparador en seguimiento_alumnos anota cualquier cambio del Follow Up que la app no haya anotado (un import, el servidor,
--      un SQL a mano, una pantalla que se escriba mañana). Así ningún cambio queda sin historia, venga de donde venga.
--   3) Si el paso de la app llega DESPUÉS que el cambio (dos pestañas, un reintento), el disparador de la tabla nueva borra el que
--      anotó la base para ese mismo cambio: no queda dos veces.
--   4) Relleno: los «Follow-up: …» del historial de actividad desde el 22/10 (quién y cuándo), menos los que se deshicieron enseguida.
--
-- Además, `guardar_listas_de_servicio()`: quien edita el seguimiento (Servicio) puede cambiar las listas de opciones de Servicio
-- (Follow Up, recomendaciones…) sin permiso de Ajustes. Antes cada opción nueva tenía que pasar por alguien con Ajustes.
--
-- Idempotente: se puede correr de nuevo sin duplicar nada.

do $$ begin
  if to_regclass('public.seguimiento_alumnos') is null or to_regclass('public.actividad') is null or to_regclass('public.ajustes') is null then
    raise exception 'Esta no es la base del ERP (apicanta-erp): falta seguimiento_alumnos, actividad o ajustes.';
  end if;
  if to_regprocedure('public.edita(text)') is null or to_regprocedure('public.ve(text)') is null then
    raise exception 'Primero hay que correr tipos-cuenta.sql: falta ve()/edita().';
  end if;
end $$;

begin;

create table if not exists public.seguimiento_historial (
  id               text primary key,
  -- Sin clave foránea a alumnos a propósito: si se unen dos fichas o se borra una, la historia no se pierde.
  "alumnoId"       text not null,
  en               timestamptz not null default now(),
  autor            text not null default '',
  "followUpAntes"  text,
  "followUp"       text,
  recomendaciones  text[] not null default '{}',
  comentario       text not null default '',
  -- El mensaje del chat de la ficha con el comentario y sus archivos, si se escribió ahí.
  "comentarioId"   text,
  origen           text not null default 'app' check (origen in ('app', 'base', 'actividad'))
);
create index if not exists seguimiento_historial_alumno on public.seguimiento_historial ("alumnoId", en desc);

-- Como el seguimiento: lo ve quien ve el seguimiento y lo escribe quien lo edita.
alter table public.seguimiento_historial enable row level security;
drop policy if exists ver_seguimiento_historial on public.seguimiento_historial;
create policy ver_seguimiento_historial on public.seguimiento_historial
  for select to authenticated using ((select public.ve('seguimiento_alumnos')));
drop policy if exists crear_seguimiento_historial on public.seguimiento_historial;
create policy crear_seguimiento_historial on public.seguimiento_historial
  for insert to authenticated with check ((select public.edita('seguimiento_alumnos')));
drop policy if exists editar_seguimiento_historial on public.seguimiento_historial;
create policy editar_seguimiento_historial on public.seguimiento_historial
  for update to authenticated using ((select public.edita('seguimiento_alumnos'))) with check ((select public.edita('seguimiento_alumnos')));
drop policy if exists borrar_seguimiento_historial on public.seguimiento_historial;
create policy borrar_seguimiento_historial on public.seguimiento_historial
  for delete to authenticated using ((select public.edita('seguimiento_alumnos')));

-- ---------- 2) Cualquier cambio del Follow Up deja su paso ----------
-- Quién: la persona logueada (su nombre del equipo), o, si lo cambió el servidor, «Automático».
create or replace function public.anotar_cambio_de_follow_up()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_antes text := case when tg_op = 'UPDATE' then old."followUp" else null end;
  v_mail  text := nullif(lower(coalesce(auth.jwt() ->> 'email', '')), '');
  v_autor text;
begin
  if coalesce(btrim(new."followUp"), '') = coalesce(btrim(v_antes), '') then
    return new;
  end if;
  -- La app ya lo anotó (con sus recomendaciones y comentario) justo antes de guardar el cambio.
  if exists (
    select 1 from public.seguimiento_historial h
    where h."alumnoId" = new."alumnoId" and h.origen = 'app'
      and coalesce(btrim(h."followUp"), '') = coalesce(btrim(new."followUp"), '')
      and coalesce(btrim(h."followUpAntes"), '') = coalesce(btrim(v_antes), '')
      and h.en > now() - interval '10 minutes'
  ) then
    return new;
  end if;
  if v_mail is not null then
    select nullif(btrim(u.nombre), '') into v_autor from public.usuarios_permitidos u where lower(u.email) = v_mail limit 1;
    v_autor := coalesce(v_autor, v_mail);
  else
    v_autor := 'Automático';
  end if;
  insert into public.seguimiento_historial (id, "alumnoId", en, autor, "followUpAntes", "followUp", origen)
  values ('sh_b_' || replace(gen_random_uuid()::text, '-', ''), new."alumnoId", now(), v_autor, v_antes, new."followUp", 'base');
  return new;
end $$;

drop trigger if exists seguimiento_anota_follow_up on public.seguimiento_alumnos;
create trigger seguimiento_anota_follow_up
  after insert or update of "followUp" on public.seguimiento_alumnos
  for each row execute function public.anotar_cambio_de_follow_up();

-- ---------- 3) El paso de la app llegó después del cambio: no queda dos veces ----------
create or replace function public.sin_paso_repetido_de_follow_up()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.origen = 'app' and coalesce(btrim(new."followUp"), '') <> coalesce(btrim(new."followUpAntes"), '') then
    delete from public.seguimiento_historial h
    where h.origen = 'base' and h."alumnoId" = new."alumnoId"
      and coalesce(btrim(h."followUp"), '') = coalesce(btrim(new."followUp"), '')
      and coalesce(btrim(h."followUpAntes"), '') = coalesce(btrim(new."followUpAntes"), '')
      and h.en between new.en - interval '10 minutes' and new.en + interval '10 minutes';
  end if;
  return new;
end $$;

drop trigger if exists seguimiento_historial_sin_repetir on public.seguimiento_historial;
create trigger seguimiento_historial_sin_repetir
  after insert on public.seguimiento_historial
  for each row execute function public.sin_paso_repetido_de_follow_up();

-- ---------- 4) Relleno: lo que ya quedó en el historial de actividad ----------
-- Cada «Follow-up: X.» de un alumno (lo escribe la app desde el 22/10), salvo los que se deshicieron en los 3 minutos siguientes.
-- Cómo estaba = el anterior de ese mismo alumno. El id sale del de la actividad: correrlo de nuevo no duplica.
with cambios as (
  select a.id, a."entidadId" as alumno, a.fecha, coalesce(nullif(btrim(a.actor), ''), nullif(btrim(a."creadoPor"), ''), '') as autor,
         substring(a.detalle from '^Follow-up: (.+?)\.(?:\s|$)') as valor
  from public.actividad a
  where a.entidad = 'alumno' and a.detalle like 'Follow-up: %'
),
validos as (
  select c.* from cambios c
  where c.valor is not null
    and not exists (
      select 1 from public.actividad d
      where d.entidad = 'alumno' and d."entidadId" = c.alumno
        and d.detalle like 'Se deshizo el último cambio del seguimiento%'
        and d.fecha > c.fecha and d.fecha < c.fecha + interval '3 minutes'
    )
),
encadenados as (
  select v.*, lag(v.valor) over (partition by v.alumno order by v.fecha) as antes from validos v
)
insert into public.seguimiento_historial (id, "alumnoId", en, autor, "followUpAntes", "followUp", origen)
select 'sh_act_' || e.id, e.alumno, e.fecha, e.autor, e.antes, e.valor, 'actividad'
from encadenados e
where e.antes is distinct from e.valor
on conflict (id) do nothing;

-- ---------- Las listas de Servicio las cambia Servicio ----------
create or replace function public.guardar_listas_de_servicio(p_listas jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not ((select public.edita('seguimiento_alumnos')) or (select public.edita('ajustes'))) then
    raise exception 'No tenés permiso para cambiar las listas de Servicio.' using errcode = '42501';
  end if;
  if p_listas is null or jsonb_typeof(p_listas) <> 'object' then
    raise exception 'Las listas tienen que venir como un objeto.' using errcode = '22023';
  end if;
  update public.ajustes set seguimiento = jsonb_set(coalesce(seguimiento, '{}'::jsonb), '{listas}', p_listas, true) where id = 1;
end $$;

revoke all on function public.guardar_listas_de_servicio(jsonb) from public, anon;
grant execute on function public.guardar_listas_de_servicio(jsonb) to authenticated;

commit;
