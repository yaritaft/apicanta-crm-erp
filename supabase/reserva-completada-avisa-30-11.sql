-- ==================================================================
-- Quien completa la reserva deja de ser «Reserva» solo, y Servicio se entera
-- (Liliana, 30/11/2026)
--
--   «Esto pasa porque es alumno "reserva": no puedo cambiar el estado, ya que
--    esto se hace cuando cargan el pago. No está reconocido el pago.»
--   «No me llegó la notificación para avisarme el pago y mandarle el mensaje
--    de bienvenida.»
--
-- Qué pasaba: Fabiola Tapara reservó en diciembre de 2025 y el 30/11/26 pagó
-- lo que le faltaba. Completar la reserva no es una venta nueva (es la misma,
-- que pasa a valer el programa), y el aviso a Servicio salía sólo con una venta
-- NUEVA: no salió. Y su Follow Up seguía diciendo «Reserva», que le gana a los
-- pagos: la ficha decía «Alumno · Reserva» con todo pago. El 19/11 había pasado
-- lo mismo con Cristian Lopez.
--
-- Qué hace: un disparador en `pagos` (la base, no la pantalla: da igual quién lo
-- cargue y desde dónde). Con el PRIMER pago del programa de una venta que hasta
-- ahí sólo tenía la reserva:
--   · si su Follow Up dice «Reserva», pasa a «Onboarding» (y queda en su historial);
--   · le avisa a Servicio («X completó la reserva»), una vez por venta y persona.
-- Nada más: no toca la plata, las fechas ni los accesos. No cuenta la carga
-- inicial (la reserva y la cuota en el mismo asistente: ésa ya avisa como venta
-- nueva) ni una planilla vieja. Si algo falla, el pago se guarda igual.
--
-- Hace falta avisos.sql, sesiones-1a1-y-avisos-de-resell.sql (mails_de_servicio)
-- y customer-success.sql. Se puede volver a correr.
-- Para deshacerlo: drop trigger pagos_completan_la_reserva on public.pagos;
--   drop function public.reserva_completada(); (el arreglo: respaldo.reserva_completada_3011)
-- ==================================================================

do $$ begin
  if to_regclass('public.avisos') is null or to_regclass('public.pagos') is null or to_regclass('public.seguimiento_alumnos') is null then
    raise exception 'Faltan avisos.sql o customer-success.sql (o esta no es la base del ERP).';
  end if;
  if to_regprocedure('public.mails_de_servicio()') is null then
    raise exception 'Falta sesiones-1a1-y-avisos-de-resell.sql (mails_de_servicio).';
  end if;
end $$;

-- «Reserva», «RESERVA», «reserva pagada»…: igual que followUpDeReserva (lib/reservas.ts).
create or replace function public.es_follow_up_de_reserva(f text)
returns boolean language sql immutable as $$ select coalesce(lower(btrim(f)) like 'reserva%', false) $$;
revoke all on function public.es_follow_up_de_reserva(text) from public, anon;
grant execute on function public.es_follow_up_de_reserva(text) to authenticated, service_role;

-- Cuánto tiempo entre la reserva y el pago para que no sea la misma carga.
create or replace function public.reserva_completada()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v record;
  a record;
  v_falta numeric;
  v_quien text;
  v_de_reserva boolean := false;
  v_persona text;
begin
  begin
    if coalesce(new.monto, 0) <= 0.009 then return new; end if;
    if coalesce(new."creadoEn", now()) < now() - interval '3 days' then return new; end if;
    select * into c from public.cuotas where id = new."cuotaId";
    if c.id is null or coalesce(c."esReserva", false) then return new; end if;
    select * into v from public.ventas where id = c."ventaId";
    if v.id is null or coalesce(v.estado, '') <> 'activa' then return new; end if;

    -- Hasta ahora sólo tenía la reserva, y la reserva no se cargó recién (con la venta).
    if not exists (
      select 1 from public.pagos p join public.cuotas r on r.id = p."cuotaId"
      where r."ventaId" = v.id and r."esReserva" and p.monto > 0.009 and p.id <> new.id
        and coalesce(p."creadoEn", p.fecha) < coalesce(new."creadoEn", now()) - interval '10 minutes'
    ) then return new; end if;
    if exists (
      select 1 from public.pagos p join public.cuotas o on o.id = p."cuotaId"
      where o."ventaId" = v.id and not coalesce(o."esReserva", false) and p.monto > 0.009 and p.id <> new.id
        and coalesce(p."creadoEn", p.fecha) < coalesce(new."creadoEn", now()) - interval '10 minutes'
    ) then return new; end if;

    v_persona := coalesce(nullif(btrim(v."contactoNombre"), ''), 'un alumno');
    for a in select al.id, al.nombre from public.alumnos al where al."ventaId" = v.id loop
      v_persona := coalesce(nullif(btrim(a.nombre), ''), v_persona);
      update public.seguimiento_alumnos s
        set "followUp" = 'Onboarding', "actualizadoEn" = now(), "actualizadoPor" = 'Apicanta (completó la reserva)'
        where s."alumnoId" = a.id and public.es_follow_up_de_reserva(s."followUp");
      if found then
        v_de_reserva := true;
        insert into public.actividad (id, entidad, "entidadId", titulo, accion, detalle, actor, fecha)
        values ('act_reserva_' || v.id || '_' || a.id, 'alumno', a.id, a.nombre, 'actualizo', 'Follow-up: Onboarding (completó la reserva).', 'Apicanta', now())
        on conflict (id) do nothing;
      end if;
    end loop;

    select coalesce(sum(greatest(q.monto - coalesce((select sum(p.monto) from public.pagos p where p."cuotaId" = q.id), 0), 0)), 0)
      into v_falta from public.cuotas q where q."ventaId" = v.id and q.estado <> 'cancelada';
    select nullif(btrim(q.nombre), '') into v_quien from public.equipo q where lower(btrim(q.email)) = lower(btrim(coalesce(new."cargadoPor", ''))) limit 1;

    insert into public.avisos (id, para, tipo, titulo, cuerpo, de, "contactoId", persona)
    select 'av_reserva_' || v.id || '_' || left(md5(m), 10), m, 'reserva-completada',
      v_persona || ' completó la reserva',
      coalesce((select p.nombre from public.productos p where p.id = v."productoId"), 'Su programa')
        || ' · entró el pago de US$ ' || trim(to_char(new.monto, 'FM999G999G990D00'))
        || case when v_falta > 0.009 then ' (le faltan US$ ' || trim(to_char(v_falta, 'FM999G999G990D00')) || ')' else ' y ya está todo pago' end
        || case when v_quien is not null then ' · lo cargó ' || v_quien else '' end || '. '
        || case when v_de_reserva then 'Su Follow Up pasó de Reserva a Onboarding. ' else '' end
        || 'Mandale la bienvenida al programa.',
      'Apicanta', v."contactoId", v_persona
    from public.mails_de_servicio() m
    on conflict (id) do nothing;
  exception when others then
    raise warning 'reserva_completada (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.reserva_completada() from public, anon, authenticated;

drop trigger if exists pagos_completan_la_reserva on public.pagos;
create trigger pagos_completan_la_reserva after insert on public.pagos
  for each row execute function public.reserva_completada();

-- ---------- El que ya había quedado así ----------
-- La reserva figura completada en su venta y el Follow Up sigue en «Reserva» (Cristian Lopez, 19/11).
create schema if not exists respaldo;
create table if not exists respaldo.reserva_completada_3011 as
  select s.*, now() as "respaldadoEn" from public.seguimiento_alumnos s
  join public.alumnos a on a.id = s."alumnoId"
  join public.ventas v on v.id = a."ventaId"
  where public.es_follow_up_de_reserva(s."followUp") and v.estado = 'activa' and v.extra ? 'reservaCompletada';

insert into public.actividad (id, entidad, "entidadId", titulo, accion, detalle, actor, fecha)
select 'act_reserva_' || v.id || '_' || a.id, 'alumno', a.id, a.nombre, 'actualizo', 'Follow-up: Onboarding (completó la reserva).', 'Apicanta', now()
from public.seguimiento_alumnos s join public.alumnos a on a.id = s."alumnoId" join public.ventas v on v.id = a."ventaId"
where public.es_follow_up_de_reserva(s."followUp") and v.estado = 'activa' and v.extra ? 'reservaCompletada'
on conflict (id) do nothing;

insert into public.avisos (id, para, tipo, titulo, cuerpo, de, "contactoId", persona)
select 'av_reserva_' || v.id || '_' || left(md5(m), 10), m, 'reserva-completada', a.nombre || ' completó la reserva',
  coalesce((select p.nombre from public.productos p where p.id = v."productoId"), 'Su programa')
    || '. Había quedado en Reserva en el Follow Up: pasó a Onboarding. Fijate si le falta la bienvenida al programa.',
  'Apicanta', v."contactoId", a.nombre
from public.seguimiento_alumnos s join public.alumnos a on a.id = s."alumnoId" join public.ventas v on v.id = a."ventaId" cross join public.mails_de_servicio() m
where public.es_follow_up_de_reserva(s."followUp") and v.estado = 'activa' and v.extra ? 'reservaCompletada'
on conflict (id) do nothing;

update public.seguimiento_alumnos s
set "followUp" = 'Onboarding', "actualizadoEn" = now(), "actualizadoPor" = 'Apicanta (completó la reserva)'
from public.alumnos a, public.ventas v
where a.id = s."alumnoId" and v.id = a."ventaId"
  and public.es_follow_up_de_reserva(s."followUp") and v.estado = 'activa' and v.extra ? 'reservaCompletada';
