-- APLICADO EN PRODUCCIÓN el 11/12/2026 (segundo estrés): la búsqueda de la wiki sin importar las tildes.
-- «garantia» trae 10 documentos y «garantía» 40: casi nadie escribe con tildes al buscar. Se arma una configuración de
-- español que primero saca las tildes (unaccent) y después reduce a la raíz como antes, se rehace la columna de
-- búsqueda con ella (hay que borrarla y volver a crearla: es generada) y la búsqueda la usa para la pregunta y el resaltado.
-- Reescribe la tabla entera (~5400 filas): tardó 47 s. Correrlo con poco uso. Todo en una transacción: si algo falla, queda como estaba.
begin;
set local lock_timeout = '8s';
set local statement_timeout = '110s';

create extension if not exists unaccent with schema extensions;

do $$ begin
  if not exists (select 1 from pg_ts_config where cfgname = 'es_sin_tildes' and cfgnamespace = 'public'::regnamespace) then
    create text search configuration public.es_sin_tildes (copy = pg_catalog.spanish);
  end if;
end $$;
alter text search configuration public.es_sin_tildes
  alter mapping for hword, hword_part, word with extensions.unaccent, spanish_stem;

drop index if exists public.wiki_documentos_busqueda;
alter table public.wiki_documentos drop column if exists busqueda;
alter table public.wiki_documentos add column busqueda tsvector generated always as (
  setweight(to_tsvector('public.es_sin_tildes', coalesce(titulo, '')), 'A') ||
  setweight(to_tsvector('public.es_sin_tildes', coalesce(grupo, '')), 'B') ||
  setweight(to_tsvector('public.es_sin_tildes', left(coalesce(texto, ''), 400000)), 'C')
) stored;
create index wiki_documentos_busqueda on public.wiki_documentos using gin (busqueda);

create or replace function public.wiki_buscar(q text, tope integer default 40)
returns table(id text, rango real, fragmento text)
language sql stable
set search_path to 'public'
as $$
  with consulta as (
    select websearch_to_tsquery('public.es_sin_tildes', q) as tq,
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
           ts_headline('public.es_sin_tildes', coalesce(left(w.texto, 6000), m.titulo), c.tq, c.op) as h
    from mejores m join public.wiki_documentos w on w.id = m.id, consulta c
  ),
  segundo as (
    select p.*,
           case when strpos(p.h, '⟦') > 0 or length(coalesce(p.texto, '')) <= 6000 then p.h
                when c.palabra is not null and strpos(lower(p.texto), c.palabra) > 0 then
                  ts_headline('public.es_sin_tildes', substr(p.texto, greatest(strpos(lower(p.texto), c.palabra) - 1500, 1), 6000), c.tq, c.op)
           end as h2
    from primero p, consulta c
  )
  select s.id, s.rango,
         case when strpos(coalesce(s.h2, ''), '⟦') > 0 then s.h2
              when length(coalesce(s.texto, '')) <= 6000 then s.h
              else ts_headline('public.es_sin_tildes', left(s.texto, 400000), c.tq, c.op) end as fragmento
  from segundo s, consulta c
  order by s.rango desc, s.titulo;
$$;

commit;
