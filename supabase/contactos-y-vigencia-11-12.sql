-- Cada día de contacto y el estado del contrato vencido (Liliana, 11/12). Aditivo: suma columnas, no borra nada.
--
-- 1) «Contactados»: «si contacto hoy a alguien no tendría que desaparecer de ayer». La ficha guardaba un solo «Último contacto» y cada
--    contacto nuevo pisaba el anterior, así que el filtro «Contactados ayer» perdía a quien se volvía a contactar hoy. Ahora cada ficha
--    guarda la lista de días (`diasDeContacto`), la app la suma en cada contacto (lib/seguimiento.ts, conDiasDeContacto) y la base
--    también, por si la fecha la escribe otro (un import, el servidor): el disparador de abajo nunca deja afuera las fechas de contacto
--    que tiene la fila. Deshacer un contacto sí lo saca (la app manda la lista de antes).
--    Relleno: los «Se lo contactó» del historial (desde el 21/10), menos los que se deshicieron enseguida, más las fechas que ya tiene.
--
-- 2) «Estado del contrato»: Vigente y Finalizado salen solos (fechas y outboarding). Cuando vence, se elige a mano «Garantía extendida» o
--    «En seguimiento para agendar llamada» (lib/vigencia-contrato.ts). Se guarda junto con el fin de contrato al que corresponde
--    (`vigenciaDelEgreso`): si renueva, el contrato nuevo vuelve a «Vigente» y lo elegido para el viejo no se arrastra.

begin;

-- Respaldo de lo que se toca (sólo las columnas de contacto, por si hubiera que volver).
create table if not exists public.respaldo_contactos_11_12 as
  select id, "alumnoId", "ultimoContacto", "contactoInicial", "contactoSemana", now() as respaldado_en
  from public.seguimiento_alumnos;
alter table public.respaldo_contactos_11_12 enable row level security;

alter table public.seguimiento_alumnos add column if not exists "diasDeContacto" jsonb not null default '[]'::jsonb;
alter table public.seguimiento_alumnos add column if not exists "vigenciaContrato" text not null default '';
alter table public.seguimiento_alumnos add column if not exists "vigenciaDelEgreso" text;

-- Una fecha de contacto válida (YYYY-MM-DD), o null.
create or replace function public.dia_de_contacto(x text) returns text language sql immutable as $$
  select case when x ~ '^\d{4}-\d{2}-\d{2}$' then x else null end
$$;

-- La lista de días sin repetir y en orden, con las fechas de contacto de la fila adentro.
create or replace function public.con_dias_de_contacto() returns trigger language plpgsql as $$
begin
  new."diasDeContacto" := coalesce((
    select jsonb_agg(d order by d)
    from (
      select distinct d from (
        select jsonb_array_elements_text(case when jsonb_typeof(new."diasDeContacto") = 'array' then new."diasDeContacto" else '[]'::jsonb end) as d
        union all select public.dia_de_contacto(new."ultimoContacto")
        union all select public.dia_de_contacto(new."contactoInicial")
        union all select public.dia_de_contacto(new."contactoSemana")
      ) t where public.dia_de_contacto(d) is not null
    ) u
  ), '[]'::jsonb);
  return new;
end $$;

drop trigger if exists seguimiento_dias_de_contacto on public.seguimiento_alumnos;
create trigger seguimiento_dias_de_contacto
  before insert or update of "diasDeContacto", "ultimoContacto", "contactoInicial", "contactoSemana" on public.seguimiento_alumnos
  for each row execute function public.con_dias_de_contacto();

-- Relleno desde el historial: cada «Se lo contactó» en el día de Argentina, salvo los que se deshicieron en los 3 minutos siguientes.
with contactos as (
  select a."entidadId" as alumno, a.fecha,
         to_char(a.fecha at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') as dia
  from public.actividad a
  where a.entidad = 'alumno' and a.detalle like 'Se lo contactó%'
),
validos as (
  select c.alumno, c.dia from contactos c
  where not exists (
    select 1 from public.actividad d
    where d.entidad = 'alumno' and d."entidadId" = c.alumno
      and d.detalle like 'Se deshizo el último cambio del seguimiento%'
      and d.fecha > c.fecha and d.fecha < c.fecha + interval '3 minutes'
  )
),
por_alumno as (
  select alumno, jsonb_agg(distinct dia) as dias from validos group by alumno
)
update public.seguimiento_alumnos s
set "diasDeContacto" = s."diasDeContacto" || p.dias
from por_alumno p
where p.alumno = s."alumnoId";

-- Las que no tenían historial: con tocar la columna, el disparador suma sus fechas de contacto.
update public.seguimiento_alumnos set "diasDeContacto" = "diasDeContacto" where "diasDeContacto" = '[]'::jsonb;

commit;

-- Para ver cómo quedó:
-- select count(*) filter (where jsonb_array_length("diasDeContacto") > 0) con_dias,
--        sum(jsonb_array_length("diasDeContacto")) dias from public.seguimiento_alumnos;
