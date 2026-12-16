-- ==================================================================
-- Avisos a Customer Success cuando una llamada de resell se cancela, se reprograma o se borra (Lili, 16/12).
--
-- Lili: «me pasó con Julián Rentería que se canceló la reunión y no recibí ninguna notificación. Yo seguía esperando el resultado
-- de esa llamada, pero el alumno había desistido» · «Manuela canceló una reunión pero luego la reprogramó… tengo que revisar uno por
-- uno para detectar quién desapareció del listado».
--
-- La raíz: una agenda cancelada sale sola del listado de resells (no cuenta para la liquidación) y una reprogramada se une con la
-- nueva y la vieja se borra (unir_resells_repetidos / registrarResell). Ninguno de los tres caminos —el webhook de Calendly, el cron
-- de cada 30 minutos y la app— le avisaba a nadie. Ahora lo dice la base, en la fila misma, así da igual por dónde entre el cambio:
--
--   · Se canceló y no tiene otra llamada → «Se canceló la llamada de X»: cuándo era, con quién, quién la canceló y el motivo
--     (o que no dejó motivo). Es el caso de Julián.
--   · Se canceló y ya tiene otra (o la reprogramó por Calendly) → «X reprogramó su llamada»: del día viejo al nuevo. Es Manuela.
--   · Canceló y después volvió a agendar → el mismo aviso de reprogramación, con el día nuevo.
--   · Alguien la borró en la app → «Se borró la llamada de X», con quién la borró.
-- Un aviso por llamada (id fijo): si dos caminos ven el mismo cambio, llega uno solo. Nunca frena la escritura de la agenda.
--
-- Y un arreglo que salió del caso de Manuela: al unir la agenda cancelada con la nueva, la nueva heredaba «No se presentó» de la
-- vieja (la llamada del 22/12, que todavía no pasó, ya figuraba cerrada). «No se presentó» es de la llamada que no se hizo: queda en
-- las notas («Antes: No se presentó») y la nueva arranca sin resultado. Lo mismo en la app (lib/resells.ts, registrarResell).
--
-- Aditivo y se puede volver a correr. Deshacer: al final.
-- ==================================================================

-- ---------- Ayudas ----------

/* Un texto de estados de resell («Seguimiento, No se presentó») sin «No se presentó». Mismo criterio que resellNoSePresento
   (lib/resell-estado.ts). */
create or replace function public.estado_resell_sin_no_show(p text)
returns text
language sql
immutable
as $$
  select coalesce(string_agg(btrim(x), ', ' order by o), '')
  from unnest(string_to_array(coalesce(p, ''), ',')) with ordinality u(x, o)
  where btrim(x) <> '' and translate(lower(btrim(x)), 'áéíóúü', 'aeiouu') <> 'no se presento';
$$;

/* El nombre de pila del closer («Valentín Abadía» → «Valentín»; los importados traen «Martin,Mariano»). */
create or replace function public.closer_corto(p text)
returns text
language sql
immutable
as $$
  select coalesce(nullif(split_part(btrim(split_part(coalesce(p, ''), ',', 1)), ' ', 1), ''), 'el closer');
$$;

/* El mail de quien hizo el cambio desde la app (vacío si fue Calendly, el cron o SQL): a esa persona no se le avisa lo suyo. */
create or replace function public.mail_de_quien_escribe()
returns text
language sql
stable
as $$
  select lower(btrim(coalesce(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'email', '')));
$$;

/* El aviso a Customer Success (mails_de_servicio, como el de «cerró la llamada»), atado a la ficha de la persona. */
create or replace function public.avisar_resell_a_servicio(r public.resells, p_tipo text, p_clave text, p_titulo text, p_cuerpo text, p_de text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alumno text; v_lead text; v_nombre text;
  v_yo text := public.mail_de_quien_escribe();
begin
  select a.id, a."leadId", a.nombre into v_alumno, v_lead, v_nombre from public.alumnos a
  where (r."alumnoId" is not null and a.id = r."alumnoId")
     or (btrim(coalesce(r.email, '')) <> '' and lower(btrim(a.email)) = lower(btrim(r.email)))
  order by (a.id = r."alumnoId") desc nulls last, (a.estado = 'activo') desc, a.inicio desc nulls last
  limit 1;

  insert into public.avisos (id, para, tipo, titulo, cuerpo, de, "contactoId", persona)
  select p_clave || '_' || left(md5(m), 10), m, p_tipo, p_titulo, p_cuerpo, p_de,
         coalesce(r."contactoId", v_lead, v_alumno), coalesce(nullif(btrim(v_nombre), ''), nullif(btrim(r.nombre), ''))
  from public.mails_de_servicio() m
  where m <> v_yo
  on conflict (id) do nothing;
end;
$$;
revoke all on function public.avisar_resell_a_servicio(public.resells, text, text, text, text, text) from public, anon, authenticated;

/* La próxima llamada viva de la misma persona (mismo mail), desde el día de la que se cayó: si existe, no desistió, reprogramó. */
create or replace function public.resell_que_la_reemplaza(r public.resells)
returns public.resells
language sql
stable
security definer
set search_path = public
as $$
  select b.* from public.resells b
  where b.id <> r.id and not b.cancelada
    and btrim(coalesce(r.email, '')) <> '' and lower(btrim(b.email)) = lower(btrim(r.email))
    and b."fechaHora" >= r."fechaHora" - interval '1 day'
    and b."fechaHora" >= now() - interval '2 hours'
  order by b."fechaHora"
  limit 1;
$$;
revoke all on function public.resell_que_la_reemplaza(public.resells) from public, anon, authenticated;

create or replace function public.texto_reprogramada(p_nombre text, p_antes timestamptz, n public.resells)
returns text
language sql
stable
as $$
  select 'Pasó del ' || public.dia_y_hora_ar(p_antes) || ' al ' || public.dia_y_hora_ar(n."fechaHora")
      || ' (hora de Argentina), con ' || public.closer_corto(n.closer) || '. Sigue en pie: no hay que gestionar nada.';
$$;

-- ---------- 1. Se canceló ----------

create or replace function public.avisar_resell_cancelado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ses public.sesiones%rowtype;
  v_otra public.resells%rowtype;
  v_motivo text; v_quien text; v_nombre text := coalesce(nullif(btrim(new.nombre), ''), 'Un alumno');
begin
  if not new.cancelada or old.cancelada then return new; end if;
  -- Una de hace días que se marca ahora (una corrección): no es una novedad.
  if new."fechaHora" < now() - interval '1 day' then return new; end if;
  begin
    if new."sesionId" is not null then select * into v_ses from public.sesiones where id = new."sesionId"; end if;
    v_motivo := btrim(coalesce(v_ses."motivoCancelacion", ''));
    v_otra := public.resell_que_la_reemplaza(new);

    if v_otra.id is not null then
      perform public.avisar_resell_a_servicio(v_otra, 'resell-reprogramado', 'av_rs_reprog_' || v_otra.id,
        v_nombre || ' reprogramó su llamada', public.texto_reprogramada(v_nombre, new."fechaHora", v_otra), 'Calendly');
    elsif v_motivo = 'Reprogramada' then
      -- La reprogramó por Calendly y la nueva todavía no entró: avisa el alta de la nueva (avisar_resell_reagendado), con el día.
      null;
    else
      v_quien := case
        when v_ses.extra ->> 'canceloElInvitado' = 'true' then 'La canceló ' || split_part(v_nombre, ' ', 1) || ' desde Calendly'
        when coalesce(v_ses.extra ->> 'canceladaPor', '') <> '' then 'La canceló ' || (v_ses.extra ->> 'canceladaPor')
        when new.origen = 'calendly' then 'Se canceló en Calendly'
        else 'La cancelaron en la app' end;
      perform public.avisar_resell_a_servicio(new, 'resell-cancelado', 'av_rs_cancel_' || new.id,
        'Se canceló la llamada de ' || v_nombre,
        'Era el ' || public.dia_y_hora_ar(new."fechaHora") || ' (hora de Argentina) con ' || public.closer_corto(new.closer) || '. '
          || v_quien || case when v_motivo <> '' then '. Motivo: «' || v_motivo || '».' else ' y no dejó motivo.' end
          || ' No tiene otra llamada agendada: fijate si desistió o si hay que reagendarla.',
        'Calendly');
    end if;
  exception when others then
    raise warning 'avisar_resell_cancelado (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.avisar_resell_cancelado() from public, anon, authenticated;

drop trigger if exists resells_avisar_cancelado on public.resells;
create trigger resells_avisar_cancelado after update of cancelada on public.resells
  for each row execute function public.avisar_resell_cancelado();

-- ---------- 2. Volvió a agendar (o la reprogramó por Calendly) ----------

create or replace function public.avisar_resell_reagendado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_antes timestamptz; v_reprogramo boolean := false; v_nombre text := coalesce(nullif(btrim(new.nombre), ''), 'Un alumno');
begin
  if new.cancelada or new."fechaHora" < now() then return new; end if;
  begin
    -- La reprogramación de Calendly dice de qué llamada viene.
    if new."sesionId" is not null then
      select v.inicia into v_antes from public.sesiones n join public.sesiones v on v.id = n."reprogramadaDe"
      where n.id = new."sesionId";
      v_reprogramo := v_antes is not null;
    end if;
    -- Si no, una agenda cancelada de la misma persona que esta viene a reemplazar (la que unir_resells_repetidos va a unir).
    if v_antes is null then
      select a."fechaHora" into v_antes from public.resells a
      where a.id <> new.id and a.cancelada
        and btrim(coalesce(new.email, '')) <> '' and lower(btrim(a.email)) = lower(btrim(new.email))
        and a."fechaHora" >= now() - interval '30 days'
        and new."fechaHora" >= a."fechaHora" - interval '1 day'
      order by a."fechaHora" desc
      limit 1;
    end if;
    if v_antes is null then return new; end if;

    perform public.avisar_resell_a_servicio(new, 'resell-reprogramado', 'av_rs_reprog_' || new.id,
      v_nombre || case when v_reprogramo then ' reprogramó su llamada' else ' volvió a agendar su llamada' end,
      public.texto_reprogramada(v_nombre, v_antes, new), 'Calendly');
  exception when others then
    raise warning 'avisar_resell_reagendado (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.avisar_resell_reagendado() from public, anon, authenticated;

drop trigger if exists resells_avisar_reagendado on public.resells;
create trigger resells_avisar_reagendado after insert on public.resells
  for each row execute function public.avisar_resell_reagendado();

-- ---------- 3. Se borró ----------

create or replace function public.avisar_resell_borrado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_yo text := public.mail_de_quien_escribe();
  v_quien text;
begin
  -- Una cancelada que se une con la nueva, o una vieja: no es una novedad (de la cancelación ya se avisó).
  if old.cancelada or old."fechaHora" < now() - interval '1 day' then return old; end if;
  begin
    -- Reemplazada por otra de la misma persona (la reprogramación de registrarResell): avisa el alta de la nueva.
    if (public.resell_que_la_reemplaza(old)).id is not null then return old; end if;
    select coalesce(nullif(btrim(u.nombre), ''), v_yo) into v_quien from public.usuarios_permitidos u where lower(btrim(u.email)) = v_yo limit 1;
    v_quien := coalesce(nullif(btrim(v_quien), ''), nullif(v_yo, ''));
    perform public.avisar_resell_a_servicio(old, 'resell-borrado', 'av_rs_borrado_' || old.id,
      'Se borró la llamada de ' || coalesce(nullif(btrim(old.nombre), ''), 'un alumno'),
      'Era el ' || public.dia_y_hora_ar(old."fechaHora") || ' (hora de Argentina) con ' || public.closer_corto(old.closer) || '. '
        || case when v_quien is not null then 'La borró ' || v_quien || ' en la app.' else 'Se borró de la agenda.' end
        || ' No tiene otra llamada agendada.',
      coalesce(v_quien, 'La app'));
  exception when others then
    raise warning 'avisar_resell_borrado (%): %', old.id, sqlerrm;
  end;
  return old;
end;
$$;
revoke all on function public.avisar_resell_borrado() from public, anon, authenticated;

drop trigger if exists resells_avisar_borrado on public.resells;
create trigger resells_avisar_borrado after delete on public.resells
  for each row execute function public.avisar_resell_borrado();

-- ---------- 4. Al unir una cancelada con la nueva, «No se presentó» no pasa ----------

create or replace function public.unir_resells_repetidos()
returns integer
language plpgsql security definer
set search_path = public
as $$
declare
  unidos integer := 0;
  par record;
  v public.resells%rowtype;
  n public.resells%rowtype;
  notas_nuevas text;
  estado_viejo text;
begin
  -- Una agenda «vieja» es una cancelada (la fila o su llamada de Calendly); la «viva», la que no está cancelada, de la misma
  -- persona (mismo mail), el mismo día o hasta 30 días después.
  for par in
    select distinct on (a.id) a.id as viejo, b.id as nuevo
    from public.resells a
    left join public.sesiones sa on sa.id = a."sesionId"
    join public.resells b on lower(b.email) = lower(a.email) and b.id <> a.id
    left join public.sesiones sb on sb.id = b."sesionId"
    where a.email <> ''
      and (a.cancelada or coalesce(sa.estado, '') = 'cancelada')
      and not b.cancelada and coalesce(sb.estado, '') <> 'cancelada'
      and b."fechaHora" >= a."fechaHora" - interval '1 day'
      and b."fechaHora" <= a."fechaHora" + interval '30 days'
    order by a.id, b."fechaHora"
  loop
    select * into v from public.resells where id = par.viejo;
    select * into n from public.resells where id = par.nuevo;
    if v.id is null or n.id is null then continue; end if;

    -- «No se presentó» es de la llamada que no se hizo: la nueva no lo hereda (16/12, Manuela Sanchez).
    estado_viejo := public.estado_resell_sin_no_show(v.estado);

    notas_nuevas := coalesce(n.notas, '');
    if coalesce(v.notas, '') <> '' and position(v.notas in notas_nuevas) = 0 then
      notas_nuevas := case when notas_nuevas = '' then v.notas else notas_nuevas || E'\n' || v.notas end;
    end if;
    if coalesce(v.estado, '') <> '' and v.estado <> coalesce(n.estado, '')
       and (coalesce(n.estado, '') <> '' or estado_viejo <> v.estado) then
      notas_nuevas := case when notas_nuevas = '' then 'Antes: ' || v.estado else notas_nuevas || E'\n' || 'Antes: ' || v.estado end;
    end if;

    update public.resells set
      estado = case when coalesce(n.estado, '') = '' then estado_viejo else n.estado end,
      "cashCollect" = coalesce(n."cashCollect", v."cashCollect"),
      "casoDeExito" = n."casoDeExito" or v."casoDeExito",
      grabacion = case when coalesce(n.grabacion, '') = '' then coalesce(v.grabacion, '') else n.grabacion end,
      testimonio = case when coalesce(n.testimonio, '') = '' then coalesce(v.testimonio, '') else n.testimonio end,
      "linkTestimonio" = case when coalesce(n."linkTestimonio", '') = '' then coalesce(v."linkTestimonio", '') else n."linkTestimonio" end,
      "linkPitch" = case when coalesce(n."linkPitch", '') = '' then coalesce(v."linkPitch", '') else n."linkPitch" end,
      notas = notas_nuevas,
      "actualizadoEn" = now()
    where id = n.id;
    delete from public.resells where id = v.id;
    unidos := unidos + 1;
  end loop;
  return unidos;
end;
$$;
revoke all on function public.unir_resells_repetidos() from public, anon, authenticated;
grant execute on function public.unir_resells_repetidos() to service_role;

-- ---------- 5. Lo que ya quedó mal: llamadas que todavía no pasaron con un «No se presentó» heredado ----------
-- (Manuela Sanchez, 22/12: «No se presentó» venía de la del 09/12, que canceló.) Respaldo antes de tocar.

create schema if not exists respaldo;
create table if not exists respaldo.resells_1612 as
  select * from public.resells
  where not cancelada and "fechaHora" > now()
    and public.estado_resell_sin_no_show(estado) <> coalesce(estado, '');

update public.resells r set
  estado = public.estado_resell_sin_no_show(r.estado),
  notas = case when coalesce(r.notas, '') = '' then 'Antes: ' || r.estado else r.notas || E'\n' || 'Antes: ' || r.estado end,
  "actualizadoEn" = now()
where r.id in (select id from respaldo.resells_1612)
  and r.estado = (select b.estado from respaldo.resells_1612 b where b.id = r.id);

-- Para chequear
select id, nombre, "fechaHora", estado, notas from public.resells where id in (select id from respaldo.resells_1612);

-- Para deshacer:
--   drop trigger if exists resells_avisar_cancelado on public.resells;
--   drop trigger if exists resells_avisar_reagendado on public.resells;
--   drop trigger if exists resells_avisar_borrado on public.resells;
--   update public.resells r set estado = b.estado, notas = b.notas from respaldo.resells_1612 b where b.id = r.id;
--   (unir_resells_repetidos: volver a correr la de supabase/resells-grabacion-y-repetidos.sql)
