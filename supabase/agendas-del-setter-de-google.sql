-- ==================================================================
-- Las llamadas que el setter agenda por Google Calendar entran solas a la Agenda (Daniel, 29/12).
--
-- «Tengo un par de leads que he agendado manualmente por el mismo google calendar (no pasan por calendly), pero desde mi panel
-- no tengo la opción de marcarlos como que tuvieron setting, a pesar de que sí aparecen los leads en el CRM.»
--
-- La raíz: `sesiones` (la Agenda, el CRM y «Sumar agendas») sólo se llenaba con Calendly. La reagenda que el setter arma en su
-- calendario con el lead y el closer no existía para la app: no la podía marcar, el closer no la tenía en su día y la venta
-- salía sin setter. Pero el calendario del setter ya está conectado («Conectar mi calendario», 10/12) y la pasada de Google
-- (lib/google-correo-servidor.ts, cada 15 minutos) guarda sus eventos en `google_eventos`, cancelados incluidos. Ahora:
--
--   1. Un evento que organizó un setter activo, con un closer del equipo y alguien de afuera, entra a `sesiones` con ese closer,
--      esa persona y el setter ya puesto (la agendó él). Si se mueve, se mueve; si cambia el closer, cambia; si se cancela, se
--      cancela. Lo que el closer ya cargó no se toca: si después de cargada la llamada el mismo evento pasa a otra fecha, es
--      una llamada nueva.
--   2. Si esa persona ya tiene una llamada de venta ese mismo día, o la venta de ese día ya está cargada en otra llamada suya,
--      no se duplica: queda marcada ésa.
--   3. La persona se reconoce por el mail del invitado (el del contacto, sus otros mails, el del lead o el de una llamada
--      anterior). Con otro mail no se adivina, porque hay nombres iguales: al setter le llega un aviso y en Mi panel elige
--      quién es (agendas_de_google_sin_persona / atar_agenda_de_google). El mail queda en la ficha para la próxima.
--   4. La venta de esa persona que ya estaba cargada sin setter lo toma, salvo que ya se haya liquidado (venta_ya_liquidada: mira
--      la fecha de corte, no el mes entero). «La setteé yo» usa ahora el mismo criterio.
--   5. No trae UTMs ni canal: el embudo lo hereda de la llamada anterior de esa persona (lib/embudo-de-llamada.ts) y no suma
--      una agenda más a un webinar.
--
-- Sólo entran las de hace 2 días en adelante: cargar para atrás les abriría a los closers llamadas viejas «sin cargar». Las de
-- Calendly no pasan por acá (su evento lleva el link de Calendly en la descripción).
--
-- Hace falta haber corrido setter-marca-agendas.sql, comision-setter-marcada.sql y calendarios-personales.sql.
-- Aditivo y se puede volver a correr. Deshacer: al final del archivo.
-- ==================================================================

do $$ begin
  if to_regclass('public.google_eventos') is null or to_regclass('public.google_calendarios') is null or to_regclass('public.sesiones') is null then
    raise exception 'Esta no es la base del ERP (apicanta-erp): falta google_eventos, google_calendarios o sesiones.';
  end if;
  if to_regprocedure('public.setter_de_agendas(text,text,timestamptz)') is null or to_regprocedure('public.mes_de_cobro_cerrado(timestamptz)') is null
     or to_regprocedure('public.miembro_de_nombre(text)') is null or to_regprocedure('public.mi_miembro_id()') is null then
    raise exception 'Primero hay que correr setter-marca-agendas.sql.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'liquidaciones' and column_name = 'corte') then
    raise exception 'Primero hay que correr liquidacion-corte.sql.';
  end if;
end $$;

begin;

create index if not exists sesiones_google_evento on public.sesiones ((extra ->> 'googleEvento')) where extra ? 'googleEvento';

/* ¿Esa venta ya entró en una liquidación cerrada? Una liquidación puede cerrar antes de fin de mes («Cuenta hasta el día», liquidaciones.corte):
   lo de después del corte se paga en la que sigue («Resto de diciembre»), así que todavía puede tomar su setter. Antes se miraba el mes
   entero: con diciembre cerrado al 28, una venta del 29 quedaba sin setter aunque él marcara la agenda. */
create or replace function public.venta_ya_liquidada(p_fecha timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.liquidaciones l
    where l.id = 'liq_' || to_char(p_fecha at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM') and l.estado = 'cerrada'
      and (coalesce(l.corte, '') = '' or to_char(p_fecha at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') <= l.corte));
$$;
revoke all on function public.venta_ya_liquidada(timestamptz) from public, anon, authenticated;

/* Marcar a mano (setter-marca-agendas.sql), con el corte de la liquidación: lo demás, igual. */
create or replace function public.marcar_agenda_de_setter(p_sesion text, p_mia boolean)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  yo     text := public.mi_miembro_id();
  mio    record;
  s      record;
  otro   text;
  closer text;
  n      integer := 0;
begin
  select e.id, e.nombre, e.rol, e.activo into mio from public.equipo e where e.id = yo;
  if mio.id is null or mio.rol <> 'setter' or not coalesce(mio.activo, true) then
    raise exception 'Sólo un setter marca sus agendas.' using errcode = '42501';
  end if;
  select * into s from public.sesiones where id = p_sesion for update;
  if s.id is null then
    raise exception 'No encontré esa agenda.' using errcode = 'P0002';
  end if;

  -- Sólo esta función cambia la marca (ver sesiones_setter_por_marca): la llave se abre para cada update y se cierra.
  if p_mia then
    if s."setterId" is not null and s."setterId" <> yo then
      select nombre into otro from public.equipo where id = s."setterId";
      raise exception 'Esa agenda ya la marcó %.', coalesce(otro, 'otro setter') using errcode = 'P0001';
    end if;
    if s."setterId" is null then
      perform set_config('apicanta.marca_setter', '1', true);
      update public.sesiones set "setterId" = yo, "setterMarcadoEn" = now() where id = s.id;
      perform set_config('apicanta.marca_setter', '', true);
      -- El closer de la agenda se entera (una vez por agenda y setter).
      select lower(btrim(e.email)) into closer from public.equipo e
        where e.id = public.miembro_de_nombre(s.anfitrion) and coalesce(e.email, '') like '%@%';
      if closer is not null then
        insert into public.avisos (id, para, tipo, titulo, cuerpo, de, "deEmail", "contactoId", persona)
        values ('avi_set_' || substr(md5(s.id || ':' || yo), 1, 20), closer, 'setter',
          mio.nombre || ' setteó a ' || coalesce(nullif(btrim(s.invitado), ''), 'una de tus agendas'),
          'Marcó la agenda como suya: si le vendés, la venta queda con ' || mio.nombre || ' de setter sin que lo elijas. Si no corresponde, avisale al director.',
          mio.nombre, lower(coalesce(auth.jwt() ->> 'email', '')), coalesce(s."contactoId", s."leadId"), nullif(btrim(s.invitado), ''))
        on conflict (id) do nothing;
      end if;
    end if;
    -- La venta que ya estaba cargada sin setter lo toma ahora.
    update public.ventas v set "setterId" = yo
     where v."setterId" is null and coalesce(v.estado, '') <> 'cancelada'
       and (v."sesionId" = s.id or (coalesce(v."contactoId", '') <> '' and v."contactoId" in (s."contactoId", s."leadId")))
       and public.setter_de_agendas(v."sesionId", v."contactoId", v.fecha) = yo
       and not public.venta_ya_liquidada(v.fecha);
    get diagnostics n = row_count;
  else
    if s."setterId" is distinct from yo then
      return jsonb_build_object('marcada', false, 'ventas', 0);
    end if;
    perform set_config('apicanta.marca_setter', '1', true);
    update public.sesiones set "setterId" = null, "setterMarcadoEn" = null where id = s.id;
    perform set_config('apicanta.marca_setter', '', true);
    delete from public.avisos where id = 'avi_set_' || substr(md5(s.id || ':' || yo), 1, 20) and "leidoEn" is null;
    -- Lo que esa marca le había dado (y ninguna otra agenda suya sostiene).
    update public.ventas v set "setterId" = null
     where v."setterId" = yo and coalesce(v.estado, '') <> 'cancelada'
       and (v."sesionId" = s.id or (coalesce(v."contactoId", '') <> '' and v."contactoId" in (s."contactoId", s."leadId")))
       and public.setter_de_agendas(v."sesionId", v."contactoId", v.fecha) is null
       and not public.venta_ya_liquidada(v.fecha);
    get diagnostics n = row_count;
  end if;
  return jsonb_build_object('marcada', p_mia, 'ventas', n);
end;
$$;
revoke all on function public.marcar_agenda_de_setter(text, boolean) from public, anon;
grant execute on function public.marcar_agenda_de_setter(text, boolean) to authenticated;

/* Quién del equipo es un mail: el de Equipo, o la cuenta de Google con la que conectó su calendario (Valentín entra a la app con
   valentin@ y su Google es valentinabadia@). */
create or replace function public.miembro_de_mail(p_mail text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select e.id from public.equipo e
  where coalesce(btrim(p_mail), '') <> '' and coalesce(btrim(e.email), '') <> ''
    and (lower(btrim(e.email)) = lower(btrim(p_mail))
      or lower(btrim(e.email)) in (select lower(btrim(g.email)) from public.google_calendarios g where lower(btrim(g.cuenta)) = lower(btrim(p_mail))))
  order by coalesce(e.activo, true) desc, e.id limit 1;
$$;
revoke all on function public.miembro_de_mail(text) from public, anon, authenticated;

/* Los invitados de un evento, en minúsculas y sin repetir. */
create or replace function public.mails_del_evento(e public.google_eventos)
returns setof text
language sql
stable
set search_path = public
as $$
  select distinct lower(btrim(x ->> 'email'))
  from jsonb_array_elements(case when jsonb_typeof(e.invitados) = 'array' then e.invitados else '[]'::jsonb end) x
  where btrim(coalesce(x ->> 'email', '')) like '%@%' and lower(btrim(x ->> 'email')) not like '%calendar.google.com';
$$;
revoke all on function public.mails_del_evento(public.google_eventos) from public, anon, authenticated;

/* Los de afuera del equipo. */
create or replace function public.invitados_de_afuera(e public.google_eventos)
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  select m from public.mails_del_evento(e) m
  where m not like '%@apicanta.com' and public.miembro_de_mail(m) is null
    and not exists (select 1 from public.usuarios_permitidos u where lower(btrim(u.email)) = m);
$$;
revoke all on function public.invitados_de_afuera(public.google_eventos) from public, anon, authenticated;

/* El closer invitado. Si hay más de uno, el que no dijo que no. */
create or replace function public.closer_del_evento(e public.google_eventos)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.id
  from jsonb_array_elements(case when jsonb_typeof(e.invitados) = 'array' then e.invitados else '[]'::jsonb end) x
  join public.equipo m on m.id = public.miembro_de_mail(x ->> 'email')
  where m.rol in ('closer', 'director') and coalesce(m.activo, true)
  order by (coalesce(x ->> 'respuesta', '') = 'no va'), (m.rol = 'closer') desc, m.id limit 1;
$$;
/* El setter que organizó el evento, si es una llamada de venta agendada por él en Google: en SU calendario (la copia de los demás
   puede haber quedado vieja), con un closer y con alguien de afuera. */
create or replace function public.setter_del_evento(e public.google_eventos)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.id from public.equipo m
  where e.calendario = 'persona' and coalesce(e."todoElDia", false) = false and e.inicio is not null
    and lower(btrim(coalesce(e.organizador, ''))) = lower(btrim(coalesce(e.cuenta, '')))
    and m.id = public.miembro_de_mail(e.cuenta) and m.rol = 'setter' and coalesce(m.activo, true)
    and coalesce(e.descripcion, '') !~* 'calendly\.com'
    and coalesce(e.titulo, '') !~* '(testimonio|auditor|resell|uno a uno|(^|[^0-9])1\s*(a|:|-)\s*1([^0-9]|$))'
    and public.closer_del_evento(e) is not null
    and exists (select 1 from public.invitados_de_afuera(e));
$$;

revoke all on function public.closer_del_evento(public.google_eventos) from public, anon, authenticated;
revoke all on function public.setter_del_evento(public.google_eventos) from public, anon, authenticated;

/* El nombre que el setter le puso: «Ana Pérez HACKEAR AI - REAGENDA» → «Ana Pérez». */
create or replace function public.nombre_del_evento(p_titulo text)
returns text
language sql
immutable
as $$
  select btrim(regexp_replace(regexp_replace(coalesce(p_titulo, ''), '\s*[-–|(]*\s*\m(hackear|reagenda|llamada|asesoramiento)\M.*$', '', 'i'), '\s+', ' ', 'g'));
$$;

/* La persona de un mail: contactoId y leadId. Primero el contacto (o uno de sus otros mails), después el lead, después una llamada
   anterior con ese mail. */
create or replace function public.persona_de_mail(p_mail text, out contacto text, out lead text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_mail text := lower(btrim(coalesce(p_mail, '')));
begin
  if v_mail = '' then return; end if;
  select c.id into contacto from public.contactos c where lower(btrim(c.email)) = v_mail
  order by (select max(s.inicia) from public.sesiones s where s."contactoId" = c.id) desc nulls last, c."creadoEn" desc limit 1;
  if contacto is null then
    select c.id into contacto from public.contactos c where c.extra @> jsonb_build_object('emails', jsonb_build_array(v_mail)) limit 1;
  end if;
  if contacto is null then
    select l."contactoId", l.id into contacto, lead from public.leads l where lower(btrim(l.email)) = v_mail
    order by l."actualizadoEn" desc nulls last limit 1;
  end if;
  if contacto is null and lead is null then
    select s."contactoId", s."leadId" into contacto, lead from public.sesiones s where lower(btrim(s.email)) = v_mail
      and coalesce(s."contactoId", s."leadId") is not null order by s.inicia desc limit 1;
  end if;
  if lead is null and contacto is not null then
    select l.id into lead from public.leads l where l."contactoId" = contacto order by l."actualizadoEn" desc nulls last limit 1;
  end if;
end;
$$;
revoke all on function public.persona_de_mail(text) from public, anon, authenticated;

/* Anota (o actualiza) la llamada de un evento. `p_lead`: la persona que eligió el setter, cuando el mail no alcanza.
   Devuelve el id de la llamada, o null si no se pudo decir de quién es. */
create or replace function public.anotar_agenda_de_google(e public.google_eventos, p_lead text default null, p_avisar boolean default true)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_evento text := regexp_replace(e.id, '^.*:', '');
  v_cancelado boolean := coalesce(e.estado, '') = 'cancelled';
  v_setter text; v_closer text; v_anfitrion text; v_mail text; v_nombre text; v_mail_closer text; v_nombre_setter text;
  v_contacto text; v_lead text; v_id text; v_min int;
  v_dia date := (e.inicio at time zone 'America/Argentina/Buenos_Aires')::date;
  s public.sesiones;
begin
  -- La llamada de este evento, si ya entró (la última: un evento que se movió después de cargado abre otra).
  select * into s from public.sesiones x where x.extra ->> 'googleEvento' = v_evento order by x.inicia desc limit 1 for update;

  if v_cancelado then
    if s.id is not null and s.estado = 'agendada' and s."estadoLlamada" is null and s.id like 'gcal\_%'
       and not exists (select 1 from public.ventas v where v."sesionId" = s.id) then
      update public.sesiones set estado = 'cancelada', "canceladaEn" = now(), "motivoCancelacion" = 'Se canceló en Google Calendar' where id = s.id;
    end if;
    return s.id;
  end if;

  v_setter := public.setter_del_evento(e);
  if v_setter is null then return s.id; end if;
  v_closer := public.closer_del_evento(e);
  v_min := greatest(1, coalesce(round(extract(epoch from (e.fin - e.inicio)) / 60)::int, 60));
  -- El nombre del closer como ya figura en la Agenda («Valentín Abadía»): los filtros agrupan por ese texto.
  select x.anfitrion into v_anfitrion from (
    select a.anfitrion, max(a."creadoEn") u from public.sesiones a where coalesce(a.anfitrion, '') <> '' group by a.anfitrion) x
  where public.miembro_de_nombre(x.anfitrion) = v_closer order by x.u desc limit 1;
  select coalesce(v_anfitrion, m.nombre), lower(btrim(m.email)) into v_anfitrion, v_mail_closer from public.equipo m where m.id = v_closer;

  if s.id is not null then
    -- Sin cargar todavía: sigue al calendario (salvo lo que alguien cambió a mano en la app).
    if s.id like 'gcal\_%' and s."estadoLlamada" is null and s.estado in ('agendada', 'cancelada')
       and not exists (select 1 from public.ventas v where v."sesionId" = s.id) then
      update public.sesiones set
        inicia = case when s.extra ? 'inicioManual' then s.inicia else e.inicio end, "duracionMin" = v_min,
        anfitrion = case when s.extra ? 'pasada' then s.anfitrion else v_anfitrion end,
        enlace = coalesce(nullif(e.reunion, ''), s.enlace),
        estado = case when s."motivoCancelacion" = 'Se canceló en Google Calendar' then 'agendada' else s.estado end,
        "canceladaEn" = case when s."motivoCancelacion" = 'Se canceló en Google Calendar' then null else s."canceladaEn" end,
        "motivoCancelacion" = case when s."motivoCancelacion" = 'Se canceló en Google Calendar' then null else s."motivoCancelacion" end
      where id = s.id;
      return s.id;
    end if;
    -- Ya cargada y el evento no pasó a otro día: no hay nada que hacer.
    if v_dia <= (s.inicia at time zone 'America/Argentina/Buenos_Aires')::date or s.extra ->> 'googleEventoDia' = v_dia::text then return s.id; end if;
    v_contacto := s."contactoId"; v_lead := s."leadId";
  end if;

  if e.inicio < now() - interval '2 days' and p_lead is null then return null; end if;

  -- De quién es.
  if p_lead is not null then
    select l.id, coalesce(l."contactoId", c.id) into v_lead, v_contacto from public.leads l left join public.contactos c on c.id = l.id where l.id = p_lead;
    if v_lead is null then
      select c.id into v_contacto from public.contactos c where c.id = p_lead;
      if v_contacto is not null then select l.id into v_lead from public.leads l where l."contactoId" = v_contacto order by l."actualizadoEn" desc nulls last limit 1; end if;
    end if;
  end if;
  for v_mail in select m from public.invitados_de_afuera(e) m order by m loop
    exit when v_contacto is not null or v_lead is not null;
    select p.contacto, p.lead into v_contacto, v_lead from public.persona_de_mail(v_mail) p;
  end loop;
  v_mail := coalesce(v_mail, (select m from public.invitados_de_afuera(e) m order by m limit 1));
  select m.nombre into v_nombre_setter from public.equipo m where m.id = v_setter;

  if v_contacto is null and v_lead is null then
    if p_avisar and e.inicio > now() then
      insert into public.avisos (id, para, tipo, titulo, cuerpo, de)
      select 'avi_gsp_' || substr(md5(v_evento), 1, 20), lower(btrim(m.email)), 'setter-sin-persona',
        'Decinos quién es ' || coalesce(nullif(public.nombre_del_evento(e.titulo), ''), v_mail),
        'La agendaste por Google Calendar con ' || v_mail || ', y nadie del CRM tiene ese mail. Entrá a Mi panel → Sumar agendas y elegí a la persona.',
        'Google Calendar'
      from public.equipo m where m.id = v_setter and coalesce(m.email, '') like '%@%'
      on conflict (id) do nothing;
    end if;
    return null;
  end if;

  select coalesce(
    (select nullif(btrim(c.nombre), '') from public.contactos c where c.id = v_contacto),
    (select nullif(btrim(l.nombre), '') from public.leads l where l.id = v_lead),
    nullif(public.nombre_del_evento(e.titulo), ''), v_mail) into v_nombre;

  -- ¿Ya está en la app? La llamada de venta de ese día, o la llamada donde el closer ya cargó la venta de ese día.
  select x.id into v_id from public.sesiones x
  where (x."contactoId" = v_contacto or x."leadId" = v_lead) and x.estado <> 'cancelada'
    and x.tipo ~* 'asesoramiento' and x.tipo !~* 'pr[oó]ximos pasos'
    and ((x.inicia at time zone 'America/Argentina/Buenos_Aires')::date = v_dia
      or exists (select 1 from public.ventas v where v."sesionId" = x.id and coalesce(v.estado, '') <> 'cancelada'
        and (v.fecha at time zone 'America/Argentina/Buenos_Aires')::date = v_dia))
  order by ((x.inicia at time zone 'America/Argentina/Buenos_Aires')::date = v_dia) desc, x.inicia desc limit 1;

  if v_id is not null then
    perform set_config('apicanta.marca_setter', '1', true);
    update public.sesiones set
      "setterMarcadoEn" = case when "setterId" is null then now() else "setterMarcadoEn" end,
      "setterId" = coalesce("setterId", v_setter),
      extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('googleEvento', v_evento, 'googleEventoDia', v_dia::text)
    where id = v_id;
    perform set_config('apicanta.marca_setter', '', true);
  else
    v_id := 'gcal_' || v_evento || case when s.id is null then '' else '_' || to_char(e.inicio at time zone 'UTC', 'YYYYMMDDHH24MI') end;
    insert into public.sesiones (id, titulo, tipo, "leadId", "contactoId", invitado, email, inicia, "duracionMin", estado, enlace, origen, "creadoEn", anfitrion, "setterId", "setterMarcadoEn", extra)
    values (v_id, 'Llamada de Asesoramiento - Reagenda del setter', 'Llamada de Asesoramiento - Reagenda del setter', v_lead, v_contacto, v_nombre, v_mail,
      e.inicio, v_min, 'agendada', nullif(e.reunion, ''), 'google', now(), v_anfitrion, v_setter, now(), jsonb_build_object('googleEvento', v_evento))
    on conflict (id) do nothing;
    -- El closer se entera: hasta hoy sólo le llegaba la invitación de Google.
    if p_avisar and v_mail_closer like '%@%' then
      insert into public.avisos (id, para, tipo, titulo, cuerpo, de, "contactoId", persona)
      values ('avi_set_' || substr(md5(v_id || ':' || v_setter), 1, 20), v_mail_closer, 'setter',
        coalesce(v_nombre_setter, 'El setter') || ' te agendó a ' || v_nombre,
        'Es el ' || to_char(e.inicio at time zone 'America/Argentina/Buenos_Aires', 'DD/MM "a las" HH24:MI') || ' (hora de Argentina). La agendó por Google Calendar y ya está en tu Agenda: cargá ahí cómo salió.',
        v_nombre_setter, coalesce(v_contacto, v_lead), v_nombre)
      on conflict (id) do nothing;
    end if;
  end if;

  -- La venta que ya estaba cargada sin setter lo toma ahora (como en marcar_agenda_de_setter).
  update public.ventas v set "setterId" = v_setter
   where v."setterId" is null and coalesce(v.estado, '') <> 'cancelada'
     and (v."sesionId" = v_id or (coalesce(v."contactoId", '') <> '' and v."contactoId" in (v_contacto, v_lead)))
     and public.setter_de_agendas(v."sesionId", v."contactoId", v.fecha) = v_setter
     and not public.venta_ya_liquidada(v.fecha);
  delete from public.avisos where id = 'avi_gsp_' || substr(md5(v_evento), 1, 20) and "leidoEn" is null;
  return v_id;
end;
$$;
revoke all on function public.anotar_agenda_de_google(public.google_eventos, text, boolean) from public, anon, authenticated;

create or replace function public.google_evento_a_agenda()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.inicio is not distinct from old.inicio and new.fin is not distinct from old.fin and new.estado is not distinct from old.estado
     and new.titulo is not distinct from old.titulo and new.invitados is not distinct from old.invitados then
    return new;
  end if;
  -- El de un setter; o uno que ya está en la Agenda y se canceló (Google lo puede mandar sin título ni invitados).
  begin
    if coalesce(new.estado, '') = 'cancelled' then
      if public.miembro_de_mail(new.cuenta) in (select id from public.equipo where rol = 'setter') then
        perform public.anotar_agenda_de_google(new, null, true);
      end if;
    elsif public.setter_del_evento(new) is not null then
      perform public.anotar_agenda_de_google(new, null, true);
    end if;
  exception when others then
    -- Nunca frena guardar el evento.
    raise warning 'google_evento_a_agenda (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.google_evento_a_agenda() from public, anon, authenticated;

drop trigger if exists google_eventos_a_agenda on public.google_eventos;
create trigger google_eventos_a_agenda after insert or update on public.google_eventos
  for each row when (new.calendario = 'persona')
  execute function public.google_evento_a_agenda();

/* ---------- Mi panel → «Sumar agendas»: las que no se supo de quién son ---------- */

create or replace function public.agendas_de_google_sin_persona()
returns table (evento text, nombre text, email text, inicia timestamptz, closer text)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, coalesce(nullif(public.nombre_del_evento(g.titulo), ''), m.mail), m.mail, g.inicio, c.nombre
  from public.google_eventos g
  cross join lateral (select min(x) mail from public.invitados_de_afuera(g) x) m
  left join public.equipo c on c.id = public.closer_del_evento(g)
  where g.calendario = 'persona' and coalesce(g.estado, '') <> 'cancelled' and g.inicio >= now() - interval '2 days'
    and public.miembro_de_mail(g.cuenta) = public.mi_miembro_id()
    and public.setter_del_evento(g) = public.mi_miembro_id()
    and not exists (select 1 from public.sesiones s where s.extra ->> 'googleEvento' = regexp_replace(g.id, '^.*:', ''))
  order by g.inicio;
$$;
revoke all on function public.agendas_de_google_sin_persona() from public, anon;
grant execute on function public.agendas_de_google_sin_persona() to authenticated;

create or replace function public.atar_agenda_de_google(p_evento text, p_persona text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  yo text := public.mi_miembro_id();
  e public.google_eventos;
  v_id text; v_mail text;
  s public.sesiones;
begin
  if not exists (select 1 from public.equipo m where m.id = yo and m.rol = 'setter' and coalesce(m.activo, true)) then
    raise exception 'Sólo un setter suma sus agendas.' using errcode = '42501';
  end if;
  select * into e from public.google_eventos g where g.id = p_evento;
  if e.id is null or public.setter_del_evento(e) is distinct from yo or coalesce(e.estado, '') = 'cancelled' then
    raise exception 'Esa agenda ya no está en tu calendario.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.leads l where l.id = p_persona) and not exists (select 1 from public.contactos c where c.id = p_persona) then
    raise exception 'No encontré a esa persona en el CRM.' using errcode = 'P0002';
  end if;
  v_id := public.anotar_agenda_de_google(e, p_persona, true);
  select * into s from public.sesiones where id = v_id;
  if s.id is null then raise exception 'No se pudo sumar esa agenda.' using errcode = 'P0001'; end if;
  -- El mail nuevo queda en su ficha: la próxima se reconoce sola.
  select min(m) into v_mail from public.invitados_de_afuera(e) m;
  update public.contactos c set extra = coalesce(c.extra, '{}'::jsonb) || jsonb_build_object('emails',
      (case when jsonb_typeof(c.extra -> 'emails') = 'array' then c.extra -> 'emails' else '[]'::jsonb end) || jsonb_build_array(v_mail))
   where c.id = s."contactoId" and v_mail is not null and lower(btrim(coalesce(c.email, ''))) <> v_mail
     and not coalesce(c.extra @> jsonb_build_object('emails', jsonb_build_array(v_mail)), false);
  return jsonb_build_object('sesion', to_jsonb(s),
    'ventas', (select count(*) from public.ventas v where v."setterId" = yo and coalesce(v.estado, '') <> 'cancelada'
      and (v."sesionId" = s.id or v."contactoId" in (s."contactoId", s."leadId"))));
end;
$$;
revoke all on function public.atar_agenda_de_google(text, text) from public, anon;
grant execute on function public.atar_agenda_de_google(text, text) to authenticated;

-- ---------- Relleno: las de hoy en adelante que ya están en el calendario ----------
do $$
declare e public.google_eventos;
begin
  for e in select * from public.google_eventos g where g.calendario = 'persona' and coalesce(g.estado, '') <> 'cancelled'
    and g.inicio >= date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires'
    and public.setter_del_evento(g) is not null order by g.inicio
  loop
    perform public.anotar_agenda_de_google(e, null, true);
  end loop;
end $$;

commit;

-- ---------- Deshacer ----------
-- drop trigger if exists google_eventos_a_agenda on public.google_eventos;
-- drop function if exists public.google_evento_a_agenda();
-- drop function if exists public.atar_agenda_de_google(text, text);
-- drop function if exists public.agendas_de_google_sin_persona();
-- drop function if exists public.anotar_agenda_de_google(public.google_eventos, text, boolean);
-- (las llamadas que entraron quedan, con origen = 'google': select id, invitado, inicia from sesiones where origen = 'google';)
