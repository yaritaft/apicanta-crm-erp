-- Wiki ordenada como el Drive (11/12): cada documento guarda el camino de carpetas entero (de la de más arriba a
-- la suya, con id y nombre) para armar el árbol, y la pasada lo mueve si en Drive cambió de carpeta.
-- Aditivo: una columna y una función que sólo usa el servidor.

alter table public.wiki_documentos add column if not exists "carpetaCamino" jsonb;

-- La pasada del Drive manda de a 200 {id, camino, grupo, orden}: uno por uno no entraba en el tiempo.
create or replace function public.wiki_poner_lugares(filas jsonb)
returns integer
language sql
set search_path = public
as $$
  with x as (
    select e->>'id' as id, e->'camino' as camino, nullif(e->>'grupo', '') as grupo, (e->>'orden')::int as orden
    from jsonb_array_elements(filas) e
  ), cambiados as (
    update public.wiki_documentos d
       set "carpetaCamino" = x.camino, grupo = x.grupo, orden = coalesce(x.orden, d.orden), "actualizadoPor" = 'Drive'
      from x
     where d.id = x.id
    returning 1
  )
  select count(*)::int from cambiados;
$$;

revoke all on function public.wiki_poner_lugares(jsonb) from public, anon, authenticated;
grant execute on function public.wiki_poner_lugares(jsonb) to service_role;
