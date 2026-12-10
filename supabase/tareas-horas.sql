-- Tareas con hora y sin tope de 10 responsables (Juan, 10/12).
-- 1. «horaInicio» y «horaFin» (HH:MM, opcionales) para la fecha de inicio y la de fin: una cena a las 21, una entrega a las 18.
-- 2. El disparador recortaba los responsables a 10 en silencio: Julieta no pudo asignarle la cena de Navidad a los 17.
-- Aditivo.

alter table public.tareas add column if not exists "horaInicio" text;
alter table public.tareas add column if not exists "horaFin" text;
do $$ begin
  alter table public.tareas add constraint tareas_horas_check
    check (("horaInicio" is null or "horaInicio" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') and ("horaFin" is null or "horaFin" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));
exception when duplicate_object then null; end $$;

create or replace function public.tareas_antes()
returns trigger
language plpgsql
as $$
begin
  new."actualizadoEn" := now();
  if new.estado = 'completada' and (tg_op = 'INSERT' or old.estado is distinct from 'completada') then
    new."cerradaEn" := coalesce(new."cerradaEn", now());
  elsif new.estado <> 'completada' then
    new."cerradaEn" := null;
  end if;
  -- Responsables sin repetidos, máximo 100 (era 10: ver tareas-horas.sql).
  if jsonb_typeof(new.responsables) = 'array' then
    select coalesce(jsonb_agg(r order by pos), '[]'::jsonb) into new.responsables
    from (select r, min(pos) pos from jsonb_array_elements_text(new.responsables) with ordinality x(r, pos)
          where btrim(r) <> '' group by r order by min(pos) limit 100) s;
  end if;
  return new;
end;
$$;
-- El disparador tareas_antes ya existe y usa esta función: no hace falta recrearlo.
