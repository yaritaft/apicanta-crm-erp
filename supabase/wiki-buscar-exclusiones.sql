-- 11/12 (segundo estrés): una búsqueda hecha sólo de exclusiones («-venta») coincidía con los 5000 documentos y
-- tardaba 5 s armando los resaltados. Ahora no trae nada (no hay qué buscar), como una búsqueda vacía.
-- Es la misma wiki_buscar de wiki-buscar-rapido.sql con esa condición de más.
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
      and querytree(c.tq) <> 'T'   -- sólo exclusiones («-venta»): coincidiría con todo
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
