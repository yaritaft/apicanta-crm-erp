-- ==================================================================
-- Una venta siempre apunta a un LEAD que existe (03/12).
--
-- ventas.contactoId es una FK a leads. La ficha de un alumno viejo que vino
-- del Airtable sin oportunidad (202 al 03/12), o la de un contacto de la
-- landing que nunca tuvo un lead, se abre con otro id: la venta salía con ese
-- id, la base la rechazaba y la app decía «Venta registrada» igual. Aldana y
-- Manuel cargaron dos veces la de Benjamin Castro y no quedó ninguna.
--
-- La app ya le arma su lead antes de guardar (store.ts → leadParaVenta). Esto
-- es la red para una pestaña abierta con la versión vieja: antes de insertar,
-- si el contactoId no es un lead, se lo traduce al lead de esa persona (o se le
-- crea uno, y el alumno queda atado a él). Un id que no es de nadie entra sin
-- persona: mejor eso que una venta perdida.
--
-- Corre antes que los demás disparadores de ventas (van por orden alfabético:
-- «ventas_a_un_lead» < «ventas_guarda_del_closer»), así todos ven el lead.
-- ==================================================================

create or replace function public.venta_apunta_a_un_lead()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead text;
  v_contacto text;
  v_etapa text;
  c record;
  a record;
begin
  if new."contactoId" is null or exists (select 1 from leads where id = new."contactoId") then
    return new;
  end if;

  select id into v_etapa from etapas where "esGanada" order by orden limit 1;
  v_lead := 'lea_v' || substr(md5(random()::text || clock_timestamp()::text), 1, 14);

  -- Un contacto (la persona) que nunca tuvo una oportunidad.
  select * into c from contactos where id = new."contactoId";
  if found then
    select id into v_contacto from leads where "contactoId" = c.id order by "creadoEn" desc limit 1;
    if v_contacto is not null then
      new."contactoId" := v_contacto;
      return new;
    end if;
    insert into leads (id, "contactoId", nombre, email, telefono, pais, fuente, "etapaId", monto, moneda, extra)
    values (v_lead, c.id, c.nombre, coalesce(c.email, ''), c.telefono, c.pais, '', v_etapa,
            coalesce(new."precioAcordado", 0), coalesce(new.moneda, 'USD'), jsonb_build_object('creadoPara', 'venta'));
    new."contactoId" := v_lead;
    return new;
  end if;

  -- Un alumno sin oportunidad (los viejos del Airtable).
  select * into a from alumnos where id = new."contactoId";
  if found then
    if a."leadId" is not null and exists (select 1 from leads where id = a."leadId") then
      new."contactoId" := a."leadId";
      return new;
    end if;
    -- La persona puede existir por el mail; si no, nace con el id del lead (como en la app).
    if coalesce(a.email, '') <> '' then
      select id into v_contacto from contactos where clave_email(email) = clave_email(a.email) limit 1;
    end if;
    if v_contacto is null then
      insert into contactos (id, nombre, email, pais) values (v_lead, a.nombre, coalesce(a.email, ''), a.pais);
      v_contacto := v_lead;
    end if;
    insert into leads (id, "contactoId", nombre, email, pais, fuente, "etapaId", monto, moneda, extra)
    values (v_lead, v_contacto, a.nombre, coalesce(a.email, ''), a.pais, '', v_etapa,
            coalesce(new."precioAcordado", 0), coalesce(new.moneda, 'USD'), jsonb_build_object('creadoPara', 'venta'));
    update alumnos set "leadId" = v_lead where id = a.id;
    new."contactoId" := v_lead;
    return new;
  end if;

  raise warning 'venta % apuntaba a % que no es de nadie: entra sin persona', new.id, new."contactoId";
  new."contactoId" := null;
  return new;
end;
$$;

drop trigger if exists ventas_a_un_lead on public.ventas;
create trigger ventas_a_un_lead
  before insert or update of "contactoId" on public.ventas
  for each row execute function public.venta_apunta_a_un_lead();
