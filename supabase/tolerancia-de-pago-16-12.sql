-- ==================================================================
-- Tolerancia de pago de 30 días con 4 avisos y baja automática
-- (Liliana y Santi, 16/12/2026). La regla, explicada: src/lib/tolerancia-de-pago.ts.
--
--   «Se definió un plazo de tolerancia de 30 días. Fecha de vencimiento: primer
--    aviso. 10 días de atraso: segundo aviso y recordatorio de regularización.
--    20 días: tercer aviso, se acerca el límite. 30 días: cuarto aviso
--    notificando del outboarding y se realice la baja automáticamente.
--    Las primeras 3 alertas al closer responsable del cobro de la cuota, y la
--    4ta además a Santi, Aldi y a mí.»
--
-- Reemplaza avisar_cuotas_por_cobrar (avisos-cuotas.sql, Mariano 28/10), que
-- corre el cron /api/cron/cuotas-a-cobrar todos los días a las 9 de Argentina.
-- Sigue avisando al closer el día antes, el día (aviso 1 de 4) y el día después,
-- y ahora además:
--   · aviso 2 (10 a 19 días) y aviso 3 (20 a 29 días) al closer de la cuota;
--   · aviso 4 (30 días) al closer + director, Finanzas y Customer Success
--     (mails_de_baja_por_atraso, por tipo de cuenta: no por nombre), y la cuota
--     queda marcada «Pido la baja por falta de pago» por la app
--     (seguimientoCobro.automatica = true). De ahí sigue lo de siempre
--     (baja-por-falta-de-pago.sql y lib/bajas-falta-de-pago-servidor.ts): la
--     pasada de cada hora le saca los accesos de la app y lo pasa a Outboarding.
--   · cuotas que llegaron a 30 días ANTES de que existiera la regla (antes del
--     17/12): no se dan de baja solas. Un aviso «Revisar» a los mismos cuatro,
--     una sola vez, para decidirlo a mano.
-- Los avisos 2 a 4 no salen si el alumno ya está afuera (Outboarding o baja) o
-- si alguien ya pidió la baja. Cada aviso sale una vez por cuota (id fijo): la
-- función se puede correr varias veces por día, y si un día no corrió, al otro
-- manda el que corresponde (un 2.º atrasado se manda mientras siga en 10–19).
--
-- Hace falta: avisos.sql, sesiones-1a1-y-avisos-de-resell.sql (mails_de_servicio),
-- baja-por-falta-de-pago.sql, outboarding-es-baja-27-11.sql (es_outboarding).
-- Se puede volver a correr. Para volver atrás: correr de nuevo avisos-cuotas.sql.
-- ==================================================================

do $$ begin
  if to_regclass('public.avisos') is null or to_regclass('public.cuotas') is null then
    raise exception 'Falta avisos.sql (o esta no es la base del ERP).';
  end if;
  if to_regprocedure('public.mails_de_servicio()') is null or to_regprocedure('public.es_outboarding(text)') is null then
    raise exception 'Faltan sesiones-1a1-y-avisos-de-resell.sql u outboarding-es-baja-27-11.sql.';
  end if;
end $$;

/* «la cuota 3» / «la reserva». */
create or replace function public.tol_cuota(p_reserva boolean, p_numero int)
returns text language sql immutable as $$
  select case when coalesce(p_reserva, false) then 'la reserva' else 'la cuota ' || coalesce(p_numero, 0) end
$$;

/* «US$ 1.000» o «US$ 950,50», como en la app. */
create or replace function public.tol_monto(p_moneda text, p_monto numeric)
returns text language sql immutable as $$
  select case coalesce(nullif(p_moneda, ''), 'USD') when 'USD' then 'US$ ' else p_moneda || ' ' end
    || regexp_replace(translate(to_char(round(p_monto, 2), 'FM999,999,990.00'), ',.', '.,'), ',00$', '')
$$;

/* Quiénes se enteran de la baja por atraso además del closer (Lili: «Santi, Aldi y a mí»): el director, quien edita Finanzas sin
   ser dueño ni la cuenta compartida, y Customer Success. Por tipo de cuenta y puesto, para que siga andando si cambia la persona. */
create or replace function public.mails_de_baja_por_atraso()
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  select distinct lower(btrim(x.m)) from (
    select u.email as m from public.usuarios_permitidos u
    left join public.tipos_cuenta t on t.id = u.rol
    where u.rol in ('director', 'customer_success')
       or (coalesce(t.areas ->> 'finanzas', '') = 'editar' and u.rol not in ('dueno', 'equipo'))
    union all
    select m from public.mails_de_servicio() m
  ) x
  where btrim(coalesce(x.m, '')) like '%@%';
$$;
revoke all on function public.mails_de_baja_por_atraso() from public, anon, authenticated;

create or replace function public.avisar_cuotas_por_cobrar(p_hoy date default null)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare
  hoy date := coalesce(p_hoy, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
  -- Desde este día la baja de los 30 días es automática (como BAJA_AUTOMATICA_DESDE en lib/tolerancia-de-pago.ts).
  desde constant date := date '2026-12-17';
  n integer := 0;
  k integer := 0;
  r record;
  v_ahora text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  create temp table if not exists _tol (
    id text, "ventaId" text, numero int, "esReserva" boolean, monto numeric, cobrado numeric, "contactoId" text, nombre text,
    moneda text, producto text, dia date, dias int, closer text, marca text, afuera boolean, quien text
  ) on commit drop;
  truncate _tol;

  insert into _tol
  select c.id, c."ventaId", c.numero, coalesce(c."esReserva", false), c.monto,
         coalesce((select sum(pg.monto) from pagos pg where pg."cuotaId" = c.id), 0),
         v."contactoId", coalesce(nullif(btrim(v."contactoNombre"), ''), 'un cliente'), coalesce(nullif(v.moneda, ''), 'USD'),
         coalesce(p.nombre, 'la venta'),
         (c.vence at time zone 'America/Argentina/Buenos_Aires')::date,
         hoy - (c.vence at time zone 'America/Argentina/Buenos_Aires')::date,
         case when coalesce(eq.activo, true) and coalesce(eq.email, '') like '%@%' then lower(btrim(eq.email)) end,
         c."seguimientoCobro" ->> 'estado',
         -- El alumno ya está afuera (Outboarding o baja): de eso se ocupa outboarding-con-deuda.sql.
         exists (select 1 from alumnos a left join seguimiento_alumnos s on s."alumnoId" = a.id
                 where (a."ventaId" = v.id or (v."contactoId" is not null and a."leadId" = v."contactoId"))
                   and (a.estado = 'baja' or public.es_outboarding(s."followUp"))),
         split_part(btrim(coalesce(eq.nombre, '')), ' ', 1)
  from cuotas c
  join ventas v on v.id = c."ventaId"
  left join equipo eq on eq.id = coalesce(c."closerId", v."closerId")
  left join productos p on p.id = v."productoId"
  where c.estado = 'pendiente' and coalesce(v.estado, '') = 'activa' and c.vence is not null;
  delete from _tol where monto - cobrado <= 0.009 or dias < -1;

  -- ---------- El día antes, el día (aviso 1 de 4) y el día después, al closer (como desde el 28/10) ----------
  with nuevos as (
    insert into avisos (id, para, tipo, titulo, cuerpo, de, "deEmail", "contactoId", persona)
    select 'avi_cuo_' || substr(md5(t.id || ':' || c.cuando || ':' || t.dia), 1, 20), t.closer, 'cuota',
      case c.cuando
        when 'manana' then 'Mañana vence ' || public.tol_cuota(t."esReserva", t.numero) || ' de ' || t.nombre
        when 'hoy' then 'Aviso 1 de 4: hoy vence ' || public.tol_cuota(t."esReserva", t.numero) || ' de ' || t.nombre
        else 'Ayer venció ' || public.tol_cuota(t."esReserva", t.numero) || ' de ' || t.nombre || ' y no está cobrada'
      end,
      public.tol_monto(t.moneda, t.monto - t.cobrado) || ' · ' || t.producto || '. '
        || case when c.cuando = 'manana' then 'Cuando entre, cargalo con «Registrar pago» en su ficha.'
           else 'Tiene 30 días de tolerancia: si no paga hasta el ' || to_char(t.dia + 30, 'DD/MM') || ' se le da de baja automáticamente. Cuando entre, cargalo con «Registrar pago» en su ficha.' end,
      'Apicanta', null, t."contactoId", t.nombre
    from _tol t
    join (values ('manana', -1), ('hoy', 0), ('ayer', 1)) as c(cuando, d) on t.dias = c.d
    where t.closer is not null
    on conflict (id) do nothing
    returning 1
  ) select count(*) into k from nuevos;
  n := n + k;

  -- ---------- Avisos 2 (10 días) y 3 (20 días), al closer ----------
  with nuevos as (
    insert into avisos (id, para, tipo, titulo, cuerpo, de, "deEmail", "contactoId", persona)
    select 'avi_tol_' || substr(md5(t.id || ':aviso' || e.aviso), 1, 20), t.closer, 'cuota',
      'Aviso ' || e.aviso || ' de 4: ' || t.nombre || ' lleva ' || t.dias || ' días sin pagar',
      initcap(left(public.tol_cuota(t."esReserva", t.numero), 1)) || substr(public.tol_cuota(t."esReserva", t.numero), 2)
        || ' · ' || public.tol_monto(t.moneda, t.monto - t.cobrado) || ' · ' || t.producto || ', vencía el ' || to_char(t.dia, 'DD/MM') || '. '
        || case e.aviso
             when 2 then 'Recordale que regularice el pago: '
             else 'Se acerca el límite de tolerancia: ' end
        || 'si no paga hasta el ' || to_char(t.dia + 30, 'DD/MM') || ' se le da de baja automáticamente y pierde los accesos.',
      'Apicanta', null, t."contactoId", t.nombre
    from _tol t
    join (values (2, 10, 19), (3, 20, 29)) as e(aviso, d1, d2) on t.dias between e.d1 and e.d2
    where t.closer is not null and not t.afuera and t.marca is distinct from 'baja'
    on conflict (id) do nothing
    returning 1
  ) select count(*) into k from nuevos;
  n := n + k;

  -- ---------- Aviso 4 (30 días) y la baja automática ----------
  for r in
    select distinct on (t."ventaId") t.* from _tol t
    where t.dias >= 30 and t.dia + 30 >= desde and not t.afuera and t.marca is distinct from 'baja'
    order by t."ventaId", t.dia
  loop
    -- Mismo id que el aviso del disparador de baja-por-falta-de-pago.sql: Lili recibe éste y no uno repetido.
    insert into avisos (id, para, tipo, titulo, cuerpo, de, "contactoId", persona)
    select 'av_bajafp_' || r."ventaId" || '_' || left(md5(m.para), 10), m.para, 'baja-falta-de-pago',
      'Aviso 4 de 4: baja de ' || r.nombre || ' por 30 días sin pagar',
      'No pagó ' || public.tol_cuota(r."esReserva", r.numero) || ' de ' || r.producto || ' (' || public.tol_monto(r.moneda, r.monto - r.cobrado)
        || ', vencía el ' || to_char(r.dia, 'DD/MM') || coalesce(', closer ' || nullif(r.quien, ''), '') || ') y pasó la tolerancia de 30 días. '
        || case when exists (select 1 from alumnos a join accesos_alumno x on x."alumnoId" = a.id
                             where (a."ventaId" = r."ventaId" or (r."contactoId" is not null and a."leadId" = r."contactoId"))
                               and x.estado in ('pendiente', 'dado', 'entro'))
             then 'La app pidió la baja por falta de pago: en la próxima pasada (cada hora) le sacamos los accesos de la app y pasa a Outboarding. '
             else 'La app pidió la baja por falta de pago. Sus accesos no los dio la app (alumno de antes): Servicio hace el outboarding a mano. ' end
        || 'Si ya pagó, carguen el pago y reanuden sus accesos desde su ficha → Accesos.',
      'Apicanta', r."contactoId", r.nombre
    from (select r.closer as para union select x from public.mails_de_baja_por_atraso() x) m
    where m.para is not null
    on conflict (id) do nothing;
    get diagnostics k = row_count;
    n := n + k;

    -- La marca, en todas las cuotas de la venta que pasaron los 30 días. El disparador cuotas_avisan_baja corre igual (y no repite).
    update cuotas c set "seguimientoCobro" = jsonb_build_object(
        'estado', 'baja', 'por', 'Apicanta', 'en', v_ahora, 'automatica', true),
      "notasCobro" = coalesce(c."notasCobro", '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'id', 'nc_auto_' || left(md5(c.id || ':baja30'), 12), 'por', 'Apicanta', 'en', v_ahora,
        'texto', 'Baja automática: pasó los 30 días de tolerancia sin pagar. Le avisamos al closer, a Dirección, Finanzas y Servicio.'))
    from _tol t
    where t.id = c.id and t."ventaId" = r."ventaId" and t.dias >= 30 and t.dia + 30 >= desde;
  end loop;

  -- ---------- Lo que pasó los 30 días antes de la regla: revisar a mano, una sola vez ----------
  with nuevos as (
    insert into avisos (id, para, tipo, titulo, cuerpo, de, "contactoId", persona)
    select 'av_revatr_' || t.id || '_' || left(md5(m.para), 10), m.para, 'cuota',
      'Revisar: ' || t.nombre || ' lleva ' || t.dias || ' días sin pagar',
      initcap(left(public.tol_cuota(t."esReserva", t.numero), 1)) || substr(public.tol_cuota(t."esReserva", t.numero), 2)
        || ' de ' || t.producto || ' (' || public.tol_monto(t.moneda, t.monto - t.cobrado) || ', vencía el ' || to_char(t.dia, 'DD/MM')
        || coalesce(', closer ' || nullif(t.quien, ''), '') || '). Pasó los 30 días de tolerancia antes de que empezara la baja automática, '
        || 'así que no se dio de baja sola. Decidan: si no va a pagar, el closer marca «Pido la baja por falta de pago» en Mi panel → Cuotas vencidas; si ya pagó, carguen el pago.',
      'Apicanta', t."contactoId", t.nombre
    from _tol t
    cross join lateral (select t.closer as para union select x from public.mails_de_baja_por_atraso() x) m
    where t.dias >= 30 and t.dia + 30 < desde and not t.afuera and t.marca is distinct from 'baja' and m.para is not null
    on conflict (id) do nothing
    returning 1
  ) select count(*) into k from nuevos;
  n := n + k;

  return n;
end;
$$;
revoke all on function public.avisar_cuotas_por_cobrar(date) from public, anon, authenticated;
