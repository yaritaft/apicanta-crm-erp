-- Alumnos que pasan a Outboarding debiendo (Aldana, 15/12: «cuando se haga outboarding a un alumno que tiene deuda, que me
-- llegue una notificación, así la marco incobrable»).
--
-- Raíz: el Follow Up lo cambia Servicio (ficha, Clientes, «No renueva», la pasada de cada hora), y las cuotas sin pagar del
-- alumno seguían pendientes sin que Finanzas se enterara. Este disparador mira el momento en que el Follow Up PASA a
-- Outboarding (entre por la pantalla o el proceso que entre) y, si sus ventas activas tienen cuotas pendientes con saldo, le
-- deja un aviso en la campanita a cada cuenta que edita Finanzas. La misma regla que lib/outboarding-con-deuda.ts: sus ventas
-- son la enlazada al alumno y las activas de su mismo lead; la deuda, cada cuota pendiente menos lo pagado.
-- Aditivo: no toca datos. Se puede correr de nuevo.

-- public.es_outboarding(text) ya existe (supabase/outboarding-es-baja-27-11.sql): la misma regla que lib/outboarding.ts.

create or replace function public.avisar_outboarding_con_deuda()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  al record;
  n integer;
  saldo numeric;
begin
  if not public.es_outboarding(new."followUp") then return new; end if;
  if tg_op = 'UPDATE' and public.es_outboarding(old."followUp") then return new; end if;

  select a.id, a.nombre, a."ventaId", a."leadId" into al from public.alumnos a where a.id = new."alumnoId";
  if al.id is null then return new; end if;

  select count(*), coalesce(sum(d.saldo), 0) into n, saldo
  from (
    select cu.monto - coalesce((select sum(p.monto) from public.pagos p where p."cuotaId" = cu.id), 0) as saldo
    from public.cuotas cu
    join public.ventas v on v.id = cu."ventaId"
    where cu.estado = 'pendiente'
      and v.estado = 'activa'
      and (v.id = al."ventaId" or (al."leadId" is not null and v."contactoId" = al."leadId"))
  ) d
  where d.saldo > 0.01;

  if n = 0 then return new; end if;

  insert into public.avisos (id, para, tipo, titulo, cuerpo, de)
  select
    'av_od_' || substr(md5(al.id || '|' || lower(u.email) || '|' || to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD')), 1, 20),
    lower(u.email), 'outboarding-deuda',
    '«' || coalesce(nullif(btrim(al.nombre), ''), 'Un alumno') || '» pasó a Outboarding debiendo',
    'Le ' || case when n = 1 then 'queda 1 cuota' else 'quedan ' || n || ' cuotas' end || ' sin pagar por US$ '
      || translate(to_char(saldo, 'FM999G999G990D00'), ',.', '.,')
      || '. Si no se van a cobrar, dalas por incobrables en Finanzas → Cobros.',
    'Servicio'
  from public.usuarios_permitidos u
  join public.tipos_cuenta t on t.id = u.rol
  where coalesce(t.areas ->> 'finanzas', '') = 'editar' and u.email is not null
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists seguimiento_avisa_outboarding_con_deuda on public.seguimiento_alumnos;
create trigger seguimiento_avisa_outboarding_con_deuda
  after insert or update on public.seguimiento_alumnos
  for each row execute function public.avisar_outboarding_con_deuda();

-- Diagnóstico: el disparador está y la regla reconoce las formas del Follow Up.
select
  (select count(*) from pg_trigger where tgname = 'seguimiento_avisa_outboarding_con_deuda') as disparador,
  public.es_outboarding('OUTBOARDING') and public.es_outboarding(' Outbording') and not public.es_outboarding('Caso de éxito') as regla_ok;
