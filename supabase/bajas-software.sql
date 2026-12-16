-- Software dado de baja y la alarma si vuelve a cobrar — Apicanta ERP (Aldana, 15/12)
--
-- «Yari dio de baja un montón de cosas y estaría bueno que quede registrado que eso se dio de baja… y que el sistema nos
-- alerte en caso de que vuelva a ingresar un movimiento de ese software que se dio de baja. Por si alguna suscripción queda
-- activa y no nos damos cuenta.»
--
-- El software no se carga a mano: lo trae la tarjeta de Mercury (Plaid) cargo por cargo, con el nombre como lo escribe
-- cada comercio («ZAPIER.COM/CHARGE», «Zapier»). La app agrupa esos gastos por el nombre limpio (lib/software.ts →
-- claveSoftware) y lo único que se guarda acá es la BAJA: qué herramienta, desde qué día, quién y por qué.
--
-- La alarma no depende de que alguien abra la app: un disparador sobre gastos mira cada cobro que entra (lo cargue la
-- sincronización de Mercury, un CSV o una persona) y, si es de una herramienta dada de baja y es de un día POSTERIOR a la
-- baja, escribe el aviso de la campanita para quienes editan Finanzas. Un aviso por cobro y persona (el id lo evita
-- repetir). clave_software() hace la MISMA cuenta que claveSoftware() en TypeScript: si se cambia una, cambiar la otra.
--
-- Idempotente: se puede correr de nuevo sin romper nada.

do $$ begin
  if to_regclass('public.gastos') is null or to_regclass('public.avisos') is null
     or to_regclass('public.usuarios_permitidos') is null or to_regclass('public.tipos_cuenta') is null then
    raise exception 'Esta no es la base del ERP (apicanta-erp): falta gastos, avisos, usuarios_permitidos o tipos_cuenta.';
  end if;
  if to_regprocedure('public.nivel_area(text)') is null then
    raise exception 'Primero hay que correr tipos-cuenta.sql: falta nivel_area().';
  end if;
end $$;

create table if not exists public.bajas_software (
  id              text primary key,
  -- El nombre limpio de la herramienta (clave_software): «zapier». Una baja por herramienta.
  clave           text not null unique,
  nombre          text not null,
  -- El día de la baja (aaaa-mm-dd, Argentina): un cobro de un día posterior es una alarma.
  fecha           text not null check (fecha ~ '^\d{4}-\d{2}-\d{2}$'),
  por             text,
  nota            text,
  -- Los cobros posteriores a la baja que alguien ya revisó: dejan de avisar.
  "cobrosVistos"  jsonb not null default '[]'::jsonb,
  "creadoEn"      timestamptz not null default now()
);

-- Como los gastos: las ve quien ve Finanzas y las cambia quien edita Finanzas.
alter table public.bajas_software enable row level security;

drop policy if exists ver_bajas_software on public.bajas_software;
create policy ver_bajas_software on public.bajas_software
  for select to authenticated using ((select public.nivel_area('finanzas')) >= 1);
drop policy if exists crear_bajas_software on public.bajas_software;
create policy crear_bajas_software on public.bajas_software
  for insert to authenticated with check ((select public.nivel_area('finanzas')) >= 2);
drop policy if exists editar_bajas_software on public.bajas_software;
create policy editar_bajas_software on public.bajas_software
  for update to authenticated using ((select public.nivel_area('finanzas')) >= 2) with check ((select public.nivel_area('finanzas')) >= 2);
drop policy if exists borrar_bajas_software on public.bajas_software;
create policy borrar_bajas_software on public.bajas_software
  for delete to authenticated using ((select public.nivel_area('finanzas')) >= 2);

-- ---------- El nombre limpio (igual que claveSoftware en src/lib/software.ts) ----------
create or replace function public.clave_software(p text)
returns text
language sql
immutable
as $$
  select regexp_replace(
    regexp_replace(
      regexp_replace(
        btrim(split_part(
          regexp_replace(
            regexp_replace(
              translate(lower(coalesce(p, '')), 'áàäéèëíìïóòöúùüñ', 'aaaeeeiiiooouuun'),
              '\([^)]*\)', ' ', 'g'),
            '^\s*pago\s*-\s*', ''),
          '/', 1)),
        '^(www|plus|app)\.', ''),
      '\.(com|io|ai|app|co|net|org|so|us)(\.[a-z]{2})?\y.*$', ''),
    '[^a-z0-9]', '', 'g');
$$;

-- ---------- La alarma: un cobro de una herramienta dada de baja, posterior a la baja ----------
create or replace function public.avisar_software_dado_de_baja()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  b record;
  dia text;
begin
  if coalesce(new.monto, 0) <= 0 then return new; end if;
  dia := to_char(new.fecha at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD');
  for b in
    select * from public.bajas_software s
    where s.clave <> ''
      and (s.clave = public.clave_software(new.proveedor) or s.clave = public.clave_software(new.concepto))
      and dia > s.fecha
      and not (s."cobrosVistos" ? new.id)
  loop
    insert into public.avisos (id, para, tipo, titulo, cuerpo, de)
    select
      'av_sw_' || substr(md5(new.id || '|' || lower(u.email)), 1, 20),
      lower(u.email), 'software',
      '«' || b.nombre || '» volvió a cobrar',
      'Entró un cobro de ' || case when coalesce(new.moneda, 'USD') = 'USD' then 'US$' else new.moneda end || ' '
        || translate(to_char(new.monto, 'FM999G999G990D00'), ',.', '.,')
        || ' del ' || to_char(new.fecha at time zone 'America/Argentina/Buenos_Aires', 'DD/MM')
        || ', y se dio de baja el ' || to_char(b.fecha::date, 'DD/MM') || '. Revisá que la suscripción esté cancelada en Finanzas → Software.',
      'Software'
    from public.usuarios_permitidos u
    join public.tipos_cuenta t on t.id = u.rol
    where coalesce(t.areas ->> 'finanzas', '') = 'editar' and u.email is not null
    on conflict (id) do nothing;
  end loop;
  return new;
end;
$$;

revoke all on function public.avisar_software_dado_de_baja() from public, anon, authenticated;

drop trigger if exists avisar_software_dado_de_baja on public.gastos;
create trigger avisar_software_dado_de_baja
  after insert or update of fecha, monto, proveedor, concepto on public.gastos
  for each row execute function public.avisar_software_dado_de_baja();

-- ---------- diagnóstico ----------
select
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'bajas_software') as tabla_de_1,
  (select relrowsecurity from pg_class where oid = 'public.bajas_software'::regclass)                             as rls_activo,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'bajas_software')                    as politicas_de_4,
  (select count(*) from pg_trigger where tgname = 'avisar_software_dado_de_baja')                                    as disparador_de_1,
  public.clave_software('ZAPIER.COM/CHARGE') as zapier;
