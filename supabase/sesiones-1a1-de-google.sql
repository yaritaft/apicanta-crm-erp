-- ==================================================================
-- Las sesiones 1 a 1 con Lili que se agendan por Google Calendar llegan solas a la ficha (Liliana y Juan, 21/12).
--
-- Lili da sus 1 a 1 con una página de citas de Google (calendar.app.google/…): el alumno elige el horario y Google le crea
-- el evento «Sesiones personalizadas 1:1 (Nombre)» en su calendario, con el mail del alumno de invitado. Hasta ahora eso no
-- llegaba a la app y Lili las anotaba a mano en Bonos. Su calendario ya está conectado («Conectar mi calendario», 10/12):
-- la pasada de Google (lib/google-correo-servidor.ts, cada 15 minutos) guarda cada evento en `google_eventos`, cancelados
-- incluidos. Ahora, cuando entra o cambia un evento 1 a 1 en el calendario de alguien de Customer Success:
--   - se anota en la ficha del alumno (por el mail del invitado; si no hay, por el nombre del título si es uno solo), con el
--     día, con «Lili» y `sesionId` = 'gcal:' || id del evento;
--   - si Lili ya la había anotado a mano ese día, se usa ésa (no se duplica);
--   - si se reprograma, se mueve; si se cancela y nadie le escribió notas ni grabación, se saca;
--   - si no hay alumno con ese mail ni ese nombre, Lili recibe un aviso para anotarla a mano.
-- Las de Calendly no pasan por acá (ya llegan por sesiones-1a1-y-avisos-de-resell.sql): un evento que Calendly le puso en el
-- calendario a alguien lleva el link de Calendly en la descripción y se saltea.
-- Desconectar el calendario borra sus eventos de `google_eventos`, pero no saca nada de las fichas (no hay disparador de borrado).
--
-- Aditivo y se puede volver a correr. Deshacer: al final del archivo.
-- ==================================================================

do $$ begin
  if to_regclass('public.google_eventos') is null or to_regclass('public.seguimiento_alumnos') is null then
    raise exception 'Esta no es la base del ERP (apicanta-erp): falta google_eventos o seguimiento_alumnos.';
  end if;
  if to_regprocedure('public.es_sesion_uno_a_uno(text,text)') is null or to_regprocedure('public.mails_de_servicio()') is null then
    raise exception 'Primero hay que correr sesiones-1a1-y-avisos-de-resell.sql.';
  end if;
end $$;

begin;

/* Nombre comparable: sin tildes, sin mayúsculas, un solo espacio. */
create or replace function public.nombre_comparable(p text)
returns text
language sql
immutable
as $$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')), 'áéíóúüñàèìòù', 'aeiouunaeiou'), '\s+', ' ', 'g'));
$$;

/* Si un evento del calendario de una persona es un 1 a 1 de Customer Success agendado por Google (no por Calendly). */
create or replace function public.es_1a1_de_google(e public.google_eventos)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select e.calendario = 'persona'
     and lower(coalesce(e.cuenta, '')) in (select m from public.mails_de_servicio() m)
     and public.es_sesion_uno_a_uno(null, e.titulo)
     and coalesce(e.descripcion, '') !~* 'calendly\.com'
     and coalesce(e."todoElDia", false) = false;
$$;

create or replace function public.anotar_sesion_1a1_de_google(e public.google_eventos, p_avisar boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sid text := 'gcal:' || e.id;
  v_cancelada boolean := coalesce(e.estado, '') = 'cancelled';
  v_dia text := to_char(e.inicio at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD');
  v_con text; v_mail text; v_nombre_ev text;
  v_alumno text; v_lead text; v_nombre text;
  v_antes jsonb; v_lista jsonb; v_previa jsonb; v_nueva jsonb;
begin
  select split_part(btrim(q.nombre), ' ', 1) into v_con from public.equipo q where lower(btrim(q.email)) = lower(e.cuenta) limit 1;
  v_con := case when coalesce(v_con, '') = '' or lower(v_con) like 'lili%' then 'Lili' else v_con end;

  -- El alumno: el que ya tiene esta sesión (una cancelación puede llegar sin invitados); si no, por el mail del invitado;
  -- si no, por el nombre del título («Sesiones personalizadas 1:1 (Cecilia Sosa)») cuando hay un solo alumno con ese nombre.
  select s."alumnoId" into v_alumno from public.seguimiento_alumnos s
  where s."sesionesUnoAUno" @> jsonb_build_array(jsonb_build_object('sesionId', v_sid)) limit 1;
  v_mail := (select lower(btrim(x->>'email')) from jsonb_array_elements(case when jsonb_typeof(e.invitados) = 'array' then e.invitados else '[]'::jsonb end) x
             where btrim(coalesce(x->>'email', '')) like '%@%' and lower(btrim(x->>'email')) <> lower(e.cuenta)
               and lower(btrim(x->>'email')) not like '%@apicanta.com' limit 1);
  v_nombre_ev := btrim(regexp_replace(coalesce(substring(coalesce(e.titulo, '') from '\(([^()]*)\)\s*$'), ''), '\s+', ' ', 'g'));
  if v_alumno is null and v_mail is not null then
    select a.id into v_alumno from public.alumnos a where lower(btrim(a.email)) = v_mail
    order by (a.estado = 'activo') desc, a.inicio desc nulls last limit 1;
  end if;
  if v_alumno is null and v_nombre_ev <> '' then
    select min(a.id) into v_alumno from public.alumnos a
    where public.nombre_comparable(a.nombre) = public.nombre_comparable(v_nombre_ev)
    having count(*) = 1;
  end if;

  if v_alumno is not null then
    select a."leadId", a.nombre into v_lead, v_nombre from public.alumnos a where a.id = v_alumno;
    insert into public.seguimiento_alumnos (id, "alumnoId") values ('seg_' || v_alumno, v_alumno) on conflict do nothing;
    select "sesionesUnoAUno" into v_antes from public.seguimiento_alumnos where "alumnoId" = v_alumno limit 1 for update;
    v_antes := coalesce(v_antes, '[]'::jsonb);
    v_lista := v_antes;

    -- La de este evento; si no, una con Lili que ella anotó a mano ese mismo día.
    select x into v_previa from jsonb_array_elements(v_lista) x where x->>'sesionId' = v_sid limit 1;
    if v_previa is null and not v_cancelada then
      select x into v_previa from jsonb_array_elements(v_lista) x
      where coalesce(x->>'sesionId', '') = '' and x->>'fecha' = v_dia
        and lower(btrim(coalesce(x->>'con', ''))) like lower(left(v_con, 4)) || '%' limit 1;
    end if;

    if v_cancelada then
      if v_previa is not null and btrim(coalesce(v_previa->>'notas', '')) = '' and btrim(coalesce(v_previa->>'grabacion', '')) = '' then
        select coalesce(jsonb_agg(x), '[]'::jsonb) into v_lista from jsonb_array_elements(v_antes) x where x->>'id' <> v_previa->>'id';
      end if;
    elsif e.inicio is not null then
      v_nueva := coalesce(v_previa, jsonb_build_object(
          'id', 'ses1a1_g' || left(md5(v_sid), 16), 'notas', '', 'grabacion', '',
          'creadoEn', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'creadoPor', 'Google Calendar'))
        || jsonb_build_object('fecha', v_dia, 'sesionId', v_sid,
          'con', case when v_previa is null or btrim(coalesce(v_previa->>'con', '')) = '' then v_con else v_previa->>'con' end);
      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_lista from jsonb_array_elements(v_antes) x where x->>'id' <> coalesce(v_previa->>'id', '');
      v_lista := v_lista || jsonb_build_array(v_nueva);
    end if;

    if v_lista is distinct from v_antes then
      perform set_config('apicanta.sesiones_1a1', 'on', true);
      update public.seguimiento_alumnos set "sesionesUnoAUno" = v_lista, "actualizadoEn" = now() where "alumnoId" = v_alumno;
      perform set_config('apicanta.sesiones_1a1', 'off', true);
    end if;
    return;
  end if;

  -- Sin alumno: que Lili lo sepa y la anote a mano (sólo de lo que todavía no pasó, una vez por evento y horario).
  if not p_avisar or v_cancelada or e.inicio is null or e.inicio < now() then return; end if;
  insert into public.avisos (id, para, tipo, titulo, cuerpo, de, persona)
  values ('av_1a1g_' || left(md5(v_sid), 16) || '_' || to_char(e.inicio at time zone 'UTC', 'YYYYMMDDHH24MI'), lower(e.cuenta), 'sesion-1a1',
    'Sesión 1 a 1 sin ficha: ' || coalesce(nullif(v_nombre_ev, ''), v_mail, 'un alumno'),
    'Agendó con vos el ' || public.dia_y_hora_ar(e.inicio) || ' (hora de Argentina) por Google Calendar, pero no encontramos un alumno con '
      || case when v_mail is not null then 'el mail ' || v_mail else 'ese nombre' end || '. Anotala a mano en su ficha → Servicio → Bonos.',
    'Google Calendar', nullif(v_nombre_ev, ''))
  on conflict (id) do nothing;
end;
$$;
revoke all on function public.anotar_sesion_1a1_de_google(public.google_eventos, boolean) from public, anon, authenticated;

create or replace function public.google_evento_1a1_a_ficha()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.inicio is not distinct from old.inicio and new.estado is not distinct from old.estado
     and new.titulo is not distinct from old.titulo and new.invitados is not distinct from old.invitados then
    return new;
  end if;
  -- Un 1 a 1 de Google; o uno que ya está en una ficha y se canceló (Google puede mandarlo cancelado sin título).
  if not public.es_1a1_de_google(new) then
    if not (coalesce(new.estado, '') = 'cancelled' and new.calendario = 'persona' and exists (
      select 1 from public.seguimiento_alumnos s where s."sesionesUnoAUno" @> jsonb_build_array(jsonb_build_object('sesionId', 'gcal:' || new.id)))) then
      return new;
    end if;
  end if;
  begin
    perform public.anotar_sesion_1a1_de_google(new, true);
  exception when others then
    -- Nunca frena guardar el evento.
    raise warning 'google_evento_1a1_a_ficha (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.google_evento_1a1_a_ficha() from public, anon, authenticated;

drop trigger if exists google_eventos_1a1_a_ficha on public.google_eventos;
create trigger google_eventos_1a1_a_ficha after insert or update on public.google_eventos
  for each row when (new.calendario = 'persona')
  execute function public.google_evento_1a1_a_ficha();

/* La guarda (sesiones-1a1-y-avisos-de-resell.sql), ahora también para las de Google: una pestaña vieja que guarda la ficha
   sin una sesión de Google que sigue agendada no la borra. Igual que antes para las de Calendly. */
create or replace function public.seguimiento_alumnos_1a1_guarda()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v jsonb;
  v_lista jsonb;
begin
  if coalesce(current_setting('apicanta.sesiones_1a1', true), '') = 'on' then return new; end if;
  if new."sesionesUnoAUno" is not distinct from old."sesionesUnoAUno" then return new; end if;
  v_lista := coalesce(new."sesionesUnoAUno", '[]'::jsonb);
  for v in select e from jsonb_array_elements(coalesce(old."sesionesUnoAUno", '[]'::jsonb)) e where coalesce(e->>'sesionId', '') <> '' loop
    if exists (select 1 from jsonb_array_elements(v_lista) n where n->>'id' = v->>'id') then
      -- La misma, quizás de una pestaña vieja que no sabía de qué llamada era.
      select coalesce(jsonb_agg(case when n->>'id' = v->>'id' and coalesce(n->>'sesionId', '') = '' then n || jsonb_build_object('sesionId', v->>'sesionId') else n end), '[]'::jsonb)
        into v_lista from jsonb_array_elements(v_lista) n;
    elsif not exists (select 1 from jsonb_array_elements(v_lista) n where n->>'sesionId' = v->>'sesionId')
       and (exists (select 1 from public.sesiones x where x.id = v->>'sesionId' and x.estado <> 'cancelada')
            or (v->>'sesionId' like 'gcal:%' and exists (select 1 from public.google_eventos g
                where g.id = substr(v->>'sesionId', 6) and coalesce(g.estado, '') <> 'cancelled'))) then
      v_lista := v_lista || jsonb_build_array(v);
    end if;
  end loop;
  new."sesionesUnoAUno" := v_lista;
  return new;
end;
$$;
revoke all on function public.seguimiento_alumnos_1a1_guarda() from public, anon, authenticated;

-- ---------- Relleno: los 1 a 1 que ya están en el calendario (sin avisos) ----------
do $$
declare e public.google_eventos;
begin
  for e in select * from public.google_eventos g where public.es_1a1_de_google(g) and coalesce(g.estado, '') <> 'cancelled' order by g.inicio loop
    perform public.anotar_sesion_1a1_de_google(e, false);
  end loop;
end $$;

commit;

-- ---------- Deshacer ----------
-- drop trigger if exists google_eventos_1a1_a_ficha on public.google_eventos;
-- drop function if exists public.google_evento_1a1_a_ficha();
-- drop function if exists public.anotar_sesion_1a1_de_google(public.google_eventos, boolean);
-- drop function if exists public.es_1a1_de_google(public.google_eventos);
-- (la guarda vuelve a la de sesiones-1a1-y-avisos-de-resell.sql corriendo ese bloque; las sesiones que se anotaron quedan:
--  update seguimiento_alumnos set "sesionesUnoAUno" = (select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements("sesionesUnoAUno") x
--  where coalesce(x->>'sesionId','') not like 'gcal:%') where "sesionesUnoAUno" @> '[{"creadoPor":"Google Calendar"}]';
--  ojo: eso no devuelve las que se adoptaron de una anotada a mano.)
