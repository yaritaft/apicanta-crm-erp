-- =====================================================================
-- Los meses de servicio son de la VENTA, no del programa (Liliana, 22/12).
--
-- Rafael Landa terminó sus 3 meses de Hackear AI el 15/12 y el 22/12
-- Dante le vendió más mentoría por US$ 500. La venta no tenía dónde decir
-- por cuántos meses: la ficha le puso los del programa (3) y el contrato
-- iba a salir con «3 (tres) meses» escrito en la plantilla.
--
-- LA RAÍZ: la «Duración» de la ficha salía sólo del programa
-- (meses_de_programa: Principals 12, Hackear Biz 6, el resto 3). Ahora:
--   - meses_de_la_venta(venta): los meses que eligió el closer al cargar
--     la venta (ventas.extra.meses, 1 a 36) o null si no eligió (valen los
--     del programa: las ventas de siempre no cambian);
--   - ficha_del_ciclo_nuevo (supabase/renovacion-deja-la-ficha-26-11.sql)
--     usa esos meses cuando la compra pasa a ser el servicio del alumno;
--   - si después se corrigen los meses de una venta que ya es el servicio
--     del alumno, la ficha se corrige sola y queda anotado en su actividad.
-- La app hace la misma cuenta: lib/meses-de-la-venta.ts.
--
-- Se puede volver a correr.
-- =====================================================================

create or replace function public.meses_de_la_venta(p_venta text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when jsonb_typeof(v.extra -> 'meses') = 'number'
               and (v.extra ->> 'meses') ~ '^\d+$'
               and (v.extra ->> 'meses')::int between 1 and 36
              then (v.extra ->> 'meses')::int end
    from ventas v where v.id = p_venta;
$$;

revoke all on function public.meses_de_la_venta(text) from public, anon;
grant execute on function public.meses_de_la_venta(text) to authenticated, service_role;

/* La de renovacion-deja-la-ficha-26-11.sql con un solo cambio: los meses de la venta mandan sobre los del programa. */
create or replace function public.ficha_del_ciclo_nuevo(p_alumno text, p_venta text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s seguimiento_alumnos;
  v_programa text;
  v_meses integer;
  v_programas jsonb;
  v_ya boolean;
  v_plan text;
  v_contrato text;
  v_estado_contrato text;
  v_partes text[] := '{}';
begin
  if not exists (select 1 from ventas v where v.id = p_venta) then return null; end if;
  select public.programa_de_producto(v."productoId") into v_programa from ventas v where v.id = p_venta;
  select * into s from seguimiento_alumnos where "alumnoId" = p_alumno for update;
  if s.id is null or s."cicloDeVenta" is not distinct from p_venta then return null; end if;

  v_programas := case when jsonb_typeof(s.programas) = 'array' then s.programas else '[]'::jsonb end;
  v_meses := s."duracionMeses";
  v_contrato := s."contratoFirmado";
  v_estado_contrato := s."estadoContrato";
  if v_programa is not null then
    v_meses := coalesce(public.meses_de_la_venta(p_venta), public.meses_de_programa(v_programa));
    select exists (select 1 from jsonb_array_elements_text(v_programas) x where public.familia_de_programa(x) = public.familia_de_programa(v_programa)) into v_ya;
    if not v_ya then v_programas := jsonb_build_array(v_programa) || v_programas; end if;
    v_partes := array_append(v_partes, 'su ficha de Servicio queda en ' || v_programa || ', ' || v_meses || case when v_meses = 1 then ' mes' else ' meses' end
      || case when s."duracionMeses" is not null and s."duracionMeses" <> v_meses then ' (antes ' || s."duracionMeses" || ')' else '' end);
    /* El contrato firmado que figura es el de la compra anterior, salvo que el de ésta ya esté firmado (se mandó antes de cargar la venta). */
    if public.contrato_de_la_compra_firmado(p_alumno, p_venta) then
      v_contrato := 'Firmado';
      v_estado_contrato := 'Firmado en PandaDoc';
    else
      if btrim(coalesce(s."contratoFirmado", '')) = 'Firmado' then
        v_partes := array_append(v_partes, 'el contrato de esta compra queda pendiente de firma (el firmado'
          || case when btrim(coalesce(s."estadoContrato", '')) <> '' then ', «' || btrim(s."estadoContrato") || '»,' else '' end || ' era el de la compra anterior)');
      end if;
      v_contrato := 'Pendiente';
      v_estado_contrato := '';
    end if;
  end if;
  v_plan := btrim(coalesce(s."planDePago", ''));
  if v_plan <> '' then
    v_partes := array_append(v_partes, 'su plan de pago pasa a ser el de esta compra (el escrito era «' || v_plan || '»)');
  end if;

  /* El disparador de abajo deja pasar el cambio de compra sólo a quien lo hace desde acá. */
  perform set_config('apicanta.ciclo_nuevo', p_venta, true);
  update seguimiento_alumnos set programas = v_programas, "duracionMeses" = v_meses, "planDePago" = '',
    "contratoFirmado" = v_contrato, "estadoContrato" = v_estado_contrato, "cicloDeVenta" = p_venta where id = s.id;
  perform set_config('apicanta.ciclo_nuevo', '', true);

  return nullif(array_to_string(v_partes, '; '), '');
end;
$$;

revoke all on function public.ficha_del_ciclo_nuevo(text, text) from public, anon, authenticated;
grant execute on function public.ficha_del_ciclo_nuevo(text, text) to service_role;

/* Se corrigen los meses de una venta que ya es el servicio del alumno: su ficha pasa a esos meses (o a los del programa, si se borraron). */
create or replace function public.ventas_meses_a_la_ficha()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_programa text;
  v_meses integer;
  s record;
begin
  if (old.extra -> 'meses') is not distinct from (new.extra -> 'meses') then return new; end if;
  v_programa := public.programa_de_producto(new."productoId");
  if v_programa is null then return new; end if;
  v_meses := coalesce(public.meses_de_la_venta(new.id), public.meses_de_programa(v_programa));
  for s in
    select sa.id, sa."duracionMeses", a.id as alumno, a.nombre
      from seguimiento_alumnos sa join alumnos a on a.id = sa."alumnoId"
     where sa."cicloDeVenta" = new.id and sa."duracionMeses" is distinct from v_meses
  loop
    update seguimiento_alumnos set "duracionMeses" = v_meses where id = s.id;
    insert into actividad (id, accion, actor, entidad, "entidadId", titulo, fecha, detalle)
    values ('act_meses_' || substr(md5(new.id || s.id || now()::text), 1, 12), 'actualizo', 'Apicanta', 'alumno', s.alumno, s.nombre, now(),
      'La venta pasó a ' || v_meses || case when v_meses = 1 then ' mes' else ' meses' end
      || ': su ficha de Servicio también' || case when s."duracionMeses" is not null then ' (antes ' || s."duracionMeses" || ')' else '' end || '.')
    on conflict (id) do nothing;
  end loop;
  return new;
end;
$$;

revoke all on function public.ventas_meses_a_la_ficha() from public, anon, authenticated;

drop trigger if exists ventas_meses_a_la_ficha on public.ventas;
create trigger ventas_meses_a_la_ficha after update of extra on public.ventas
  for each row execute function public.ventas_meses_a_la_ficha();

/* ¿Quien compra «Upgrade AI» ya tiene Hackear AI? (lib/upgrade-ya-tiene.ts). El closer ve sólo sus ventas y la anterior puede ser de otro:
   la base contesta con el servicio y la fecha, nada más. Sólo para quien puede entrar a la app. */
create or replace function public.compra_de_hackear_ai(p_contacto text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('fecha', v.fecha, 'producto', coalesce(p.nombre, 'Hackear AI'))
    from ventas v left join productos p on p.id = v."productoId"
   where public.puede_entrar()
     and v."contactoId" = p_contacto
     and v.estado = 'activa'
     and v."productoId" in ('prod_hackear_ai', 'prod_upgrade_ai', 'prod_resell')
   order by v.fecha desc
   limit 1;
$$;

revoke all on function public.compra_de_hackear_ai(text) from public, anon;
grant execute on function public.compra_de_hackear_ai(text) to authenticated;

-- Comprobación: tiene que dar las cuatro funciones y el disparador.
select
  (select count(*) from pg_proc where proname in ('meses_de_la_venta', 'ficha_del_ciclo_nuevo', 'ventas_meses_a_la_ficha', 'compra_de_hackear_ai')) as funciones,
  (select count(*) from pg_trigger where tgname = 'ventas_meses_a_la_ficha') as disparador;
