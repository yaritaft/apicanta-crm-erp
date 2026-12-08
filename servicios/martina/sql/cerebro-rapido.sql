-- Cerebro: búsqueda rápida con los mismos permisos (08/12).
--
-- Problema que encontró la prueba de estrés: con el RLS puesto, Postgres no deja usar el índice
-- GIN de palabras (el operador @@ no es "leakproof", así que se evalúa después del permiso fila
-- por fila). Para un closer, la parte por palabras recorría las 52 mil partes (≈130 mil páginas):
-- 0,7 s con la base caliente y error 500 (tiempo agotado) con la base fría.
--
-- Arreglo: la regla de quién ve qué queda en UNA función (cerebro_ve), la usa la política y la usa
-- la búsqueda, que pasa a security definer y aplica esa misma regla a mano antes de buscar. Así
-- los índices (GIN y HNSW) se usan y el resultado es exactamente el mismo que con RLS.

-- La regla única, pura: recibe los datos de la sesión ya calculados (una vez por consulta, no por fila).
create or replace function public.cerebro_ve(p_emails text[], p_privado boolean, p_areas text[],
  p_es_dueno boolean, p_puede_entrar boolean, p_mi_email text, p_mis_areas text[])
returns boolean language sql immutable as $$
  select coalesce(p_es_dueno, false)
    or (coalesce(p_puede_entrar, false) and (
          lower(coalesce(p_mi_email, '')) = any (coalesce(p_emails, '{}'))
          or (not coalesce(p_privado, false) and (p_areas is null or cardinality(p_areas) = 0
              or p_areas && coalesce(p_mis_areas, '{}')))));
$$;
grant execute on function public.cerebro_ve(text[], boolean, text[], boolean, boolean, text, text[]) to authenticated, service_role;

drop policy if exists cerebro_docs_ver on public.cerebro_docs;
create policy cerebro_docs_ver on public.cerebro_docs for select to authenticated
  using (public.cerebro_ve(emails, privado, areas, (select public.es_dueno()), (select public.puede_entrar()),
                           (select public.mi_email()), (select public.cerebro_mis_areas())));
drop function if exists public.cerebro_ve(text[], boolean, text[]);

-- La búsqueda: security definer + la regla aplicada a mano. Semántica con HNSW en escaneo
-- iterativo (sigue buscando hasta llenar el cupo aunque la persona vea pocos documentos) y por
-- palabras con el GIN: primero las partes que tienen TODAS las palabras, después cualquiera.
create or replace function public.cerebro_buscar(
  p_texto text, p_vector text default null, p_fuentes text[] default null,
  p_desde timestamptz default null, p_hasta timestamptz default null, p_limite int default 12)
returns table (doc_id text, fuente text, titulo text, url text, fecha timestamptz, n int, desde_seg int, texto text, puntaje float8)
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare v extensions.halfvec(1024); qy tsquery; qo tsquery; vis text[];
  es_d boolean := public.es_dueno(); pe boolean := public.puede_entrar();
  yo text := public.mi_email(); mis text[] := public.cerebro_mis_areas();
begin
  if not coalesce(pe, false) and not coalesce(es_d, false) then return; end if;
  -- (no se puede fijar en la definición: la base no deja SET de parámetros de extensiones ahí)
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  perform set_config('hnsw.ef_search', '100', true);
  if p_vector is not null and p_vector <> '' then v := p_vector::extensions.halfvec(1024); end if;
  qy := nullif(plainto_tsquery('spanish', left(coalesce(p_texto, ''), 2000))::text, '')::tsquery;
  qo := nullif(replace(coalesce(qy::text, ''), ' & ', ' | '), '')::tsquery;

  -- Los documentos que esta persona puede ver (y que pasan los filtros): unos pocos miles como mucho.
  select array_agg(d.id) into vis from cerebro_docs d
  where public.cerebro_ve(d.emails, d.privado, d.areas, es_d, pe, yo, mis)
    and (p_fuentes is null or d.fuente = any (p_fuentes))
    and (p_desde is null or d.fecha >= p_desde) and (p_hasta is null or d.fecha < p_hasta);
  if vis is null then return; end if;

  return query
  with sem as (
    select s.id, row_number() over (order by s.dist) r from (
      select t.id, t.embedding <=> v dist from cerebro_trozos t
      where v is not null and t.embedding is not null and t.doc_id in (select unnest(vis))
      order by t.embedding <=> v limit 80) s
  ),
  todas as (
    -- tope de candidatos: una palabra muy común («llamada») aparece en decenas de miles de partes,
    -- y puntuarlas todas cuesta más de un segundo; la parte semántica ya aporta el orden fino.
    select c.id, ts_rank_cd(c.tsv, qy) + 1 rk from (
      select t.id, t.tsv from cerebro_trozos t
      where qy is not null and t.tsv @@ qy and t.doc_id in (select unnest(vis))
      limit 1500) c
    order by 2 desc limit 80
  ),
  alguna as (
    select c.id, ts_rank_cd(c.tsv, qo) rk from (
      select t.id, t.tsv from cerebro_trozos t
      where qo is not null and qo::text <> qy::text and t.tsv @@ qo and t.doc_id in (select unnest(vis))
      limit 1500) c
    order by 2 desc limit 80
  ),
  lex as (
    select x.id, row_number() over (order by x.rk desc) r
    from (select id, max(rk) rk from (select * from todas union all select * from alguna) u group by id) x
    order by x.rk desc limit 80
  ),
  fus as (select x.id, sum(1.0 / (60 + x.r)) s from (select * from sem union all select * from lex) x group by x.id)
  select d.id, d.fuente, d.titulo, d.url, d.fecha, t.n, t.desde_seg, t.texto, f.s::float8
  from fus f join cerebro_trozos t on t.id = f.id join cerebro_docs d on d.id = t.doc_id
  order by f.s desc, d.fecha desc nulls last
  limit least(greatest(coalesce(p_limite, 12), 1), 40);
end $$;
revoke all on function public.cerebro_buscar(text, text, text[], timestamptz, timestamptz, int) from public, anon;
grant execute on function public.cerebro_buscar(text, text, text[], timestamptz, timestamptz, int) to authenticated, service_role;
