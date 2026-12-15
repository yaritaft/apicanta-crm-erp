-- ==================================================================
-- Mails sin caracteres invisibles — Apicanta ERP (Liliana, 10/12 y 15/12).
--
-- Al copiar un mail de WhatsApp o de un Excel viajan pegadas marcas que no se ven (espacio de ancho cero, marca de dirección, «word joiner»).
-- «alex@…» con la marca y sin ella se ven iguales y no son el mismo texto: a quien tenía esa marca en su ficha, la app no le encontraba sus clases de Zoom
-- (tres alumnos con 9, 12 y 15 clases figuraban «sin ingresos» yendo a todas).
--
--   · `public.limpiar_mail(text)`: el mail sin invisibles ni espacios alrededor (las mayúsculas se respetan: es lo que hace lib/contactos.ts → limpiarEmail).
--   · Un disparador en alumnos, contactos, leads y los «otros mails» de seguimiento_alumnos: lo que se guarde, por la ruta que sea, se guarda limpio.
--   · La limpieza de lo que ya estaba.
--
-- Idempotente y aditivo: sólo reescribe los mails que traían una marca. Para deshacer los disparadores:
--   drop trigger if exists mails_limpios on public.alumnos; (y lo mismo en contactos, leads y seguimiento_alumnos).
-- ==================================================================

do $$ begin
  if to_regclass('public.alumnos') is null or to_regclass('public.seguimiento_alumnos') is null then
    raise exception 'Esta no es la base del ERP (apicanta-erp): faltan alumnos o seguimiento_alumnos.';
  end if;
end $$;

create or replace function public.limpiar_mail(t text) returns text
language sql immutable as $$
  select btrim(regexp_replace(coalesce(t, ''), '[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00A0]', '', 'g'))
$$;

create or replace function public.mails_limpios() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'seguimiento_alumnos' then
    if new."otrosMails" is not null and jsonb_typeof(new."otrosMails") = 'array' then
      new."otrosMails" := coalesce((
        select jsonb_agg(z.m order by z.o)
        from (
          select distinct on (lower(q.m)) q.m, q.o
          from (select public.limpiar_mail(x.v) as m, x.o from jsonb_array_elements_text(new."otrosMails") with ordinality as x(v, o)) q
          where q.m <> ''
          order by lower(q.m), q.o
        ) z
      ), '[]'::jsonb);
    end if;
  elsif new.email is not null then
    new.email := public.limpiar_mail(new.email);
  end if;
  return new;
end $$;

drop trigger if exists mails_limpios on public.alumnos;
create trigger mails_limpios before insert or update of email on public.alumnos
  for each row execute function public.mails_limpios();

drop trigger if exists mails_limpios on public.contactos;
create trigger mails_limpios before insert or update of email on public.contactos
  for each row execute function public.mails_limpios();

drop trigger if exists mails_limpios on public.leads;
create trigger mails_limpios before insert or update of email on public.leads
  for each row execute function public.mails_limpios();

drop trigger if exists mails_limpios on public.seguimiento_alumnos;
create trigger mails_limpios before insert or update of "otrosMails" on public.seguimiento_alumnos
  for each row execute function public.mails_limpios();

-- Lo que ya estaba (el disparador hace la limpieza al tocar la fila).
update public.alumnos set email = email where email is distinct from public.limpiar_mail(email);
update public.contactos set email = email where email is distinct from public.limpiar_mail(email);
update public.leads set email = email where email is distinct from public.limpiar_mail(email);
update public.seguimiento_alumnos s set "otrosMails" = s."otrosMails"
  where exists (select 1 from jsonb_array_elements_text(s."otrosMails") m where m is distinct from public.limpiar_mail(m));
