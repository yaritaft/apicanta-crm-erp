-- Alan Vargas (Manuel, 01/12): la reserva de 62,50 (14/11) y los 937,50 (16/11) del Downsell Plus+ quedan en UNA venta de 1.000.
--
-- La reserva salió con el contrato completo de Hackear AI (Downsell Plus+ no tenía contrato de reserva y el closer eligió otro programa) y lo que
-- faltaba se cargó como otra venta. Para eliminar la primera la app pedía anular ese contrato, que está firmado y no se puede anular.
-- Mismo patrón que Héctor Méndez y Cristian Lopez (supabase/reservas-unidas-hector-cristian-19-11.sql).
--   · Queda la venta de la reserva, con su cuota de 937,50, su cobro y el contrato del Downsell Plus+ firmado.
--   · El contrato de Hackear AI queda «Sin efecto» (con su PDF y su historial).
--   · NINGÚN cobro cambia en nada (la guarda lo exige). Los accesos no se tocan.
-- Respaldo: respaldo.alan_vargas_0112. Se puede correr más de una vez.

create schema if not exists respaldo;
create table if not exists respaldo.alan_vargas_0112 (
  tabla text not null, id text not null, fila jsonb not null, cuando timestamptz not null default now(), primary key (tabla, id)
);
alter table respaldo.alan_vargas_0112 enable row level security;

do $$
declare
  r constant text := 'ven_mwgyyeq0002ij7q';
  f constant text := 'ven_mwjhfi9y0012lx3';
  cuota_resto constant text := 'cuo_mwjh0a2p000yji9';
  cuota_reserva constant text := 'cuo_mwgyqw3s002hf4l';
  pagos_ids constant text[] := array['pag_mwgyyeq6002j2py', 'pag_mwjhfia60014pqg'];
  contrato_malo constant text := 'ctr_mwgyyh4q6w63d';
  contrato_bueno constant text := 'ctr_mwjhfjpgqbdj6';
  alumno constant text := 'alu_mwgyyeq6002ldsf';
  persona constant text := 'con_web_269910400621e41b';
  antes jsonb;
  despues jsonb;
  n int;
begin
  if not exists (select 1 from public.ventas where id = f) then
    raise notice 'Alan Vargas: la venta de 937,50 ya no está, nada que hacer.';
    return;
  end if;
  if not exists (select 1 from public.ventas where id = r and estado = 'activa' and "precioAcordado" = 62.5 and "productoId" = 'prod_downsell_plus' and "contactoId" = persona)
     or not exists (select 1 from public.ventas where id = f and estado = 'activa' and "precioAcordado" = 937.5 and "productoId" = 'prod_downsell_plus' and "contactoId" = persona) then
    raise exception 'Las ventas de Alan Vargas cambiaron: revisar antes de unir.';
  end if;
  if (select array_agg(id order by id) from public.cuotas where "ventaId" in (r, f)) is distinct from (select array_agg(x order by x) from unnest(array[cuota_resto, cuota_reserva]) x)
     or (select array_agg(id order by id) from public.pagos where "cuotaId" in (cuota_resto, cuota_reserva)) is distinct from (select array_agg(x order by x) from unnest(pagos_ids) x) then
    raise exception 'Las cuotas o los cobros de Alan Vargas cambiaron: revisar antes de unir.';
  end if;
  if exists (select 1 from public.devoluciones where "ventaId" in (r, f)) or exists (select 1 from public.movimientos where "ventaId" in (r, f)) then
    raise exception 'Hay una devolución o un movimiento atado a las ventas de Alan Vargas: revisar antes de unir.';
  end if;

  insert into respaldo.alan_vargas_0112 (tabla, id, fila)
    select 'ventas', v.id, to_jsonb(v) from public.ventas v where v.id in (r, f)
    union all select 'cuotas', c.id, to_jsonb(c) from public.cuotas c where c."ventaId" in (r, f)
    union all select 'pagos', p.id, to_jsonb(p) from public.pagos p where p.id = any (pagos_ids)
    union all select 'contratos', k.id, to_jsonb(k) from public.contratos k where k."ventaId" in (r, f)
    union all select 'alumnos', a.id, to_jsonb(a) from public.alumnos a where a.id = alumno
    union all select 'accesos_alumno', x.id, to_jsonb(x) from public.accesos_alumno x where x."alumnoId" = alumno
  on conflict (tabla, id) do nothing;

  select jsonb_agg(to_jsonb(p) order by p.id) into antes from public.pagos p where p.id = any (pagos_ids);

  update public.cuotas set "ventaId" = r where id = cuota_resto;
  update public.contratos set "ventaId" = r where id = contrato_bueno;
  update public.alumnos set "ventaId" = r where "ventaId" = f;
  delete from public.ventas where id = f;
  update public.ventas set
    "precioAcordado" = 1000,
    extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('reservaCompletada',
      jsonb_build_object('en', now(), 'por', 'Arreglo del 01/12: se unió con la venta de 937,50', 'valia', 62.5, 'unidaCon', f))
  where id = r;

  update public.contratos set estado = 'anulado', "anuladoEn" = now(), enlace = null, "actualizadoEn" = now() where id = contrato_malo and estado = 'firmado';
  insert into public.contrato_eventos (id, "contratoId", evento, detalle, cuando, quien, origen)
  values ('cev_alan_sin_efecto_0112', contrato_malo, 'anulado',
    jsonb_build_object('sinEfecto', true, 'motivo', 'Era una reserva del Downsell Plus+ y salió el contrato de Hackear AI'), now(), 'Apicanta', 'app')
  on conflict (id) do nothing;

  insert into public.actividad (id, entidad, "entidadId", titulo, accion, detalle, actor, fecha)
  values ('act_alan_reserva_0112', 'transaccion', r, 'Alan Vargas', 'actualizo',
    'Alan Vargas completó la reserva: la reserva (62,50) y lo que faltaba (937,50) quedaron en esta sola venta de 1.000; se eliminó la venta de 937,50 que se había cargado aparte. El contrato de Hackear AI que salió por error quedó sin efecto; vale el del Downsell Plus+.',
    'Apicanta', now())
  on conflict (id) do nothing;

  select jsonb_agg(to_jsonb(p) order by p.id) into despues from public.pagos p where p.id = any (pagos_ids);
  if antes is distinct from despues then raise exception 'Un cobro de Alan Vargas cambió: no se hace nada.'; end if;
  select count(*) into n from public.ventas where "contactoId" = persona and estado = 'activa';
  if n <> 1 then raise exception 'Quedaron % ventas activas de Alan Vargas (tenía que quedar 1).', n; end if;
  if (select sum(p.monto) from public.pagos p join public.cuotas c on c.id = p."cuotaId" where c."ventaId" = r) <> 1000
     or (select sum(c.monto) from public.cuotas c where c."ventaId" = r) <> 1000 then
    raise exception 'La venta unida de Alan Vargas no cierra en 1.000.';
  end if;
  if not exists (select 1 from public.alumnos where id = alumno and "ventaId" = r and estado = 'activo') then
    raise exception 'El alumno quedó mal.';
  end if;
  --[ensayo]
end $$;
