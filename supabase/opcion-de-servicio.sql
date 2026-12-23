-- Agregar una opción a una lista de Servicio (Follow Up…) — Liliana, 23/12: «no me deja agregar una nueva opción en el follow up».
--
-- La causa: guardar_listas_de_servicio() (historial-follow-up.sql) hacía `update ajustes set …` SIN `where`. Supabase carga
-- `safeupdate` en las conexiones de la app y rechaza eso («UPDATE requires a WHERE clause», 21000), también adentro de una función
-- security definer. Desde la consola de SQL no se carga: ahí andaba, y por eso se publicó. Nunca le funcionó a nadie desde la app.
-- La guardia para que no vuelva a pasar con ninguna función: pruebas/sql-update-con-where.test.ts.
--
-- 1) guardar_listas_de_servicio(): con su `where`, y si no encuentra la fila lo dice en vez de no guardar nada en silencio.
-- 2) agregar_opcion_de_servicio(): suma UNA opción sobre lo que la base tiene en ese momento. Antes la app mandaba todas las listas
--    enteras desde su memoria: dos personas agregando a la vez, o una pestaña vieja, se borraban la opción entre sí.
--
-- Idempotente: se puede correr de nuevo.

begin;

create or replace function public.guardar_listas_de_servicio(p_listas jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not ((select public.edita('seguimiento_alumnos')) or (select public.edita('ajustes'))) then
    raise exception 'No tenés permiso para cambiar las listas de Servicio.' using errcode = '42501';
  end if;
  if p_listas is null or jsonb_typeof(p_listas) <> 'object' then
    raise exception 'Las listas tienen que venir como un objeto.' using errcode = '22023';
  end if;
  update public.ajustes set seguimiento = jsonb_set(coalesce(seguimiento, '{}'::jsonb), '{listas}', p_listas, true) where id = 1;
  if not found then
    raise exception 'Falta la fila de ajustes.' using errcode = 'P0002';
  end if;
end $$;

revoke all on function public.guardar_listas_de_servicio(jsonb) from public, anon;
grant execute on function public.guardar_listas_de_servicio(jsonb) to authenticated;

-- Lo mismo que claveDeOpcion() de lib/seguimiento.ts: sin tildes, mayúsculas ni signos.
create or replace function public.clave_de_opcion(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'), '[^a-z0-9]+', ' ', 'g'))
$$;

-- p_base: las opciones de siempre (están en el código). Sólo se usan si nadie ajustó todavía esa lista.
-- Devuelve { valor, nueva, lista }: el valor a elegir es el que ya estaba si la opción existía escrita de otra forma.
create or replace function public.agregar_opcion_de_servicio(p_lista text, p_opcion text, p_base jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_opcion text := btrim(regexp_replace(coalesce(p_opcion, ''), '\s+', ' ', 'g'));
  v_seg    jsonb;
  v_lista  jsonb;
  v_igual  text;
begin
  if not ((select public.edita('seguimiento_alumnos')) or (select public.edita('ajustes'))) then
    raise exception 'No tenés permiso para cambiar las listas de Servicio.' using errcode = '42501';
  end if;
  if p_lista is null or p_lista not in ('stacks', 'programas', 'accesos', 'followUps', 'estadosContrato', 'garantias',
    'followUpsTestimonio', 'estadosVideo', 'quienGraba', 'resellsTestimonio', 'estadosResell', 'estadosCv', 'recomendaciones') then
    raise exception 'Esa lista no existe.' using errcode = '22023';
  end if;
  if public.clave_de_opcion(v_opcion) = '' or length(v_opcion) > 120 then
    raise exception 'La opción tiene que tener entre 1 y 120 letras.' using errcode = '22023';
  end if;

  -- Con la fila tomada: si dos personas agregan a la vez, la segunda espera y suma sobre lo de la primera.
  select coalesce(a.seguimiento, '{}'::jsonb) into v_seg from public.ajustes a where a.id = 1 for update;
  if not found then
    raise exception 'Falta la fila de ajustes.' using errcode = 'P0002';
  end if;

  v_lista := v_seg -> 'listas' -> p_lista;
  if v_lista is null or jsonb_typeof(v_lista) <> 'array' or jsonb_array_length(v_lista) = 0 then
    v_lista := p_base;
  end if;
  if v_lista is null or jsonb_typeof(v_lista) <> 'array' then
    raise exception 'Faltan las opciones de siempre.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lista) x where jsonb_typeof(x) <> 'string') then
    raise exception 'Las opciones tienen que ser textos.' using errcode = '22023';
  end if;

  select x into v_igual from jsonb_array_elements_text(v_lista) x where public.clave_de_opcion(x) = public.clave_de_opcion(v_opcion) limit 1;
  if v_igual is not null then
    return jsonb_build_object('valor', v_igual, 'nueva', false, 'lista', v_lista);
  end if;
  if jsonb_array_length(v_lista) >= 300 then
    raise exception 'La lista ya tiene 300 opciones.' using errcode = '22023';
  end if;

  v_lista := v_lista || to_jsonb(v_opcion);
  update public.ajustes
     set seguimiento = v_seg || jsonb_build_object('listas',
           (case when jsonb_typeof(v_seg -> 'listas') = 'object' then v_seg -> 'listas' else '{}'::jsonb end) || jsonb_build_object(p_lista, v_lista))
   where id = 1;
  return jsonb_build_object('valor', v_opcion, 'nueva', true, 'lista', v_lista);
end $$;

revoke all on function public.agregar_opcion_de_servicio(text, text, jsonb) from public, anon;
grant execute on function public.agregar_opcion_de_servicio(text, text, jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';
