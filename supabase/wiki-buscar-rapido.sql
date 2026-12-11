-- 11/12: la búsqueda de la wiki (antes 0,5 a 2 s con una palabra común como «venta»).
-- 1) No devuelve lo que ya no está en el Drive (quitadoDelDrive): antes aparecía en los resultados.
-- 2) El orden se arma sólo con id, título y puntaje; el texto (decenas de miles de letras) se trae después y sólo
--    de los que se muestran. Antes se arrastraba el de todos los que coincidían (400+ con «venta»).
-- 3) El fragmento resaltado (ts_headline, lo caro) se arma sobre una ventana de 6000 letras: primero el principio,
--    si ahí no está la palabra, alrededor de donde aparece por primera vez, y sólo si tampoco, el texto entero.
-- Sigue siendo SQL común (no security definer): las reglas de la wiki deciden qué ve cada uno.
create or replace function public.wiki_buscar(q text, tope integer default 40)
returns table(id text, rango real, fragmento text)
language sql stable
set search_path to 'public'
as $$
  with consulta as (
    select websearch_to_tsquery('spanish', q) as tq,
           'StartSel=⟦, StopSel=⟧, MaxWords=28, MinWords=10, MaxFragments=2, FragmentDelimiter= … '::text as op,
           lower(nullif(regexp_replace(split_part(btrim(coalesce(q, '')), ' ', 1), '[^[:alnum:]]', '', 'g'), '')) as palabra
  ),
  mejores as (
    select d.id, d.titulo, ts_rank(d.busqueda, c.tq) as rango
    from public.wiki_documentos d, consulta c
    where length(btrim(coalesce(q, ''))) >= 2
      and d.busqueda @@ c.tq
      and d."quitadoDelDrive" is not true
    order by rango desc, d.titulo
    limit least(greatest(coalesce(tope, 40), 1), 100)
  ),
  primero as (
    select m.id, m.titulo, m.rango, w.texto,
           ts_headline('spanish', coalesce(left(w.texto, 6000), m.titulo), c.tq, c.op) as h
    from mejores m join public.wiki_documentos w on w.id = m.id, consulta c
  ),
  segundo as (
    select p.*,
           case when strpos(p.h, '⟦') > 0 or length(coalesce(p.texto, '')) <= 6000 then p.h
                when c.palabra is not null and strpos(lower(p.texto), c.palabra) > 0 then
                  ts_headline('spanish', substr(p.texto, greatest(strpos(lower(p.texto), c.palabra) - 1500, 1), 6000), c.tq, c.op)
           end as h2
    from primero p, consulta c
  )
  select s.id, s.rango,
         case when strpos(coalesce(s.h2, ''), '⟦') > 0 then s.h2
              when length(coalesce(s.texto, '')) <= 6000 then s.h
              else ts_headline('spanish', left(s.texto, 400000), c.tq, c.op) end as fragmento
  from segundo s, consulta c
  order by s.rango desc, s.titulo;
$$;
