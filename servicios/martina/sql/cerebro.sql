-- Segundo cerebro de Martina (Juan, 07/12): todo lo que la empresa dice y escribe, en un solo lugar, con búsqueda
-- semántica (embeddings multilingual-e5-large, 1024 dimensiones, en halfvec) + búsqueda por palabras en español,
-- fusionadas (RRF). Respeta los mismos accesos que la app.
--
-- Fuentes: llamadas de venta (grabaciones), reuniones y llamadas de servicio (Fathom), la wiki (Notion y Drive),
-- los webinars y sus replays, YouTube, la página web, la academia (videos de los programas) y los canales de Slack.
--
-- Quién ve qué (política cerebro_docs_ver):
--   - los dueños, todo;
--   - cada persona, lo que la tiene como participante (emails): sus llamadas, sus reuniones, sus canales;
--   - lo que no es privado, quien ve alguna de sus áreas (misma regla que la wiki: wiki_ve). Áreas vacías = todo el
--     equipo; '__duenos' = sólo dueños. Las llamadas de venta son {crm}; las de servicio, {alumnos}.
-- Quién escribe: sólo Martina (service_role), con las funciones cerebro_*.
-- Aditivo: no toca nada existente.

create extension if not exists vector with schema extensions;

create table if not exists public.cerebro_docs (
  id          text primary key,              -- fuente:ref
  fuente      text not null,                 -- venta | reunion | wiki | webinar | youtube | web | academia | slack
  ref         text not null,
  titulo      text,
  url         text,
  fecha       timestamptz,
  areas       text[],
  privado     boolean not null default false,
  emails      text[] not null default '{}',
  resumen     text,
  texto       text,
  meta        jsonb not null default '{}',
  hash        text,
  "creadoEn"  timestamptz not null default now(),
  "actualizadoEn" timestamptz not null default now()
);
create index if not exists cerebro_docs_fuente on public.cerebro_docs (fuente, fecha desc);
create index if not exists cerebro_docs_emails on public.cerebro_docs using gin (emails);

create table if not exists public.cerebro_trozos (
  id         bigserial primary key,
  doc_id     text not null references public.cerebro_docs(id) on delete cascade,
  n          int not null,
  desde_seg  int,
  texto      text not null,
  embedding  extensions.halfvec(1024),
  tsv        tsvector generated always as (to_tsvector('spanish', texto)) stored
);
create index if not exists cerebro_trozos_doc on public.cerebro_trozos (doc_id, n);
create index if not exists cerebro_trozos_tsv on public.cerebro_trozos using gin (tsv);
create index if not exists cerebro_trozos_vec on public.cerebro_trozos using hnsw (embedding extensions.halfvec_cosine_ops);
create index if not exists cerebro_trozos_sin_vec on public.cerebro_trozos (id) where embedding is null;

create table if not exists public.cerebro_fuentes (
  fuente     text primary key,
  estado     jsonb not null default '{}',
  "corridaEn" timestamptz
);

-- ---------- quién ve qué ----------
-- Las áreas que ve quien llama (misma cuenta que la wiki: tipo de cuenta + permisos de más). Se calcula una vez por
-- consulta (initplan), así el RLS no recalcula por fila.
create or replace function public.cerebro_mis_areas()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce((
    select array_agg(a.key) from usuarios_permitidos u join tipos_cuenta t on t.id = u.rol,
      jsonb_each_text(public.areas_con_extra(t.areas, u."areasExtra")) a
    where lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and a.value in ('ver', 'editar')), '{}');
$$;
revoke all on function public.cerebro_mis_areas() from public, anon;
grant execute on function public.cerebro_mis_areas() to authenticated, service_role;

alter table public.cerebro_docs enable row level security;
alter table public.cerebro_trozos enable row level security;
alter table public.cerebro_fuentes enable row level security;

drop policy if exists cerebro_docs_ver on public.cerebro_docs;
create policy cerebro_docs_ver on public.cerebro_docs for select to authenticated
  using (
    (select public.es_dueno())
    or ((select public.puede_entrar()) and (
          lower(coalesce((select public.mi_email()), '')) = any (emails)
          or (not privado and (areas is null or cardinality(areas) = 0 or areas && (select public.cerebro_mis_areas())))))
  );
drop policy if exists cerebro_trozos_ver on public.cerebro_trozos;
create policy cerebro_trozos_ver on public.cerebro_trozos for select to authenticated
  using (exists (select 1 from public.cerebro_docs d where d.id = doc_id));
drop policy if exists cerebro_fuentes_ver on public.cerebro_fuentes;
create policy cerebro_fuentes_ver on public.cerebro_fuentes for select to authenticated using (public.es_dueno());
grant select on public.cerebro_docs, public.cerebro_trozos, public.cerebro_fuentes to authenticated;

-- ---------- escribir (sólo Martina) ----------
-- p = {id, fuente, ref, titulo, url, fecha, areas[], privado, emails[], resumen, texto, meta, hash, trozos:[{n, desde_seg, texto}]}
-- Si el hash no cambió y ya tiene trozos, no toca nada (devuelve 'igual'). Los trozos entran sin vector: los completa
-- el embebedor (cerebro_sin_vector / cerebro_poner_vectores).
create or replace function public.cerebro_guardar(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare v_id text := p->>'id'; v_hash text := p->>'hash'; v_viejo text; v_hay boolean;
begin
  if coalesce(v_id, '') = '' then return 'sin id'; end if;
  select hash into v_viejo from cerebro_docs where id = v_id;
  v_hay := exists (select 1 from cerebro_trozos where doc_id = v_id);
  insert into cerebro_docs (id, fuente, ref, titulo, url, fecha, areas, privado, emails, resumen, texto, meta, hash)
  values (v_id, p->>'fuente', p->>'ref', p->>'titulo', p->>'url', nullif(p->>'fecha', '')::timestamptz,
    (select array_agg(x) from jsonb_array_elements_text(case when jsonb_typeof(p->'areas') = 'array' then p->'areas' else '[]' end) x),
    coalesce((p->>'privado')::boolean, false),
    coalesce((select array_agg(distinct lower(x)) from jsonb_array_elements_text(case when jsonb_typeof(p->'emails') = 'array' then p->'emails' else '[]' end) x where x <> ''), '{}'),
    p->>'resumen', p->>'texto', coalesce(p->'meta', '{}'), v_hash)
  on conflict (id) do update set fuente = excluded.fuente, ref = excluded.ref, titulo = excluded.titulo, url = excluded.url,
    fecha = excluded.fecha, areas = excluded.areas, privado = excluded.privado, emails = excluded.emails,
    resumen = excluded.resumen, texto = excluded.texto, meta = excluded.meta, hash = excluded.hash, "actualizadoEn" = now();
  if v_hay and v_viejo is not distinct from v_hash and v_hash is not null then return 'igual'; end if;
  delete from cerebro_trozos where doc_id = v_id;
  insert into cerebro_trozos (doc_id, n, desde_seg, texto, embedding)
  select v_id, (t->>'n')::int, nullif(t->>'desde_seg', '')::int, t->>'texto',
         case when jsonb_typeof(t->'v') = 'array' then (t->>'v')::extensions.halfvec(1024) end
  from jsonb_array_elements(coalesce(p->'trozos', '[]')) t where coalesce(t->>'texto', '') <> '';
  return case when v_viejo is null then 'nuevo' else 'cambiado' end;
end $$;

create or replace function public.cerebro_borrar(p_id text)
returns void language sql security definer set search_path = public as $$ delete from cerebro_docs where id = p_id; $$;

-- p_partes/p_parte: para repartir el barrido entre varios procesos (id % partes = parte).
-- p_nuevos: los más nuevos primero (el embebedor del VPS), así no pisa al barrido grande, que va de los más viejos.
create or replace function public.cerebro_sin_vector(p_limite int default 64, p_partes int default 1, p_parte int default 0, p_nuevos boolean default false)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'texto', texto)), '[]'::jsonb)
  from (select id, texto from cerebro_trozos where embedding is null and id % greatest(p_partes, 1) = p_parte
        order by case when p_nuevos then -id else id end limit least(greatest(p_limite, 1), 512)) q;
$$;

-- p = [{id, v: [1024 floats]}]
create or replace function public.cerebro_poner_vectores(p jsonb)
returns int language sql security definer set search_path = public as $$
  with x as (select (e->>'id')::bigint id, (e->>'v')::extensions.halfvec(1024) v from jsonb_array_elements(p) e),
       u as (update cerebro_trozos t set embedding = x.v from x where t.id = x.id returning 1)
  select count(*)::int from u;
$$;

create or replace function public.cerebro_marcar_fuente(p_fuente text, p_estado jsonb)
returns void language sql security definer set search_path = public as $$
  insert into cerebro_fuentes (fuente, estado, "corridaEn") values (p_fuente, coalesce(p_estado, '{}'), now())
  on conflict (fuente) do update set estado = cerebro_fuentes.estado || excluded.estado, "corridaEn" = now();
$$;

revoke all on function public.cerebro_guardar(jsonb) from public, anon, authenticated;
revoke all on function public.cerebro_borrar(text) from public, anon, authenticated;
drop function if exists public.cerebro_sin_vector(int);
drop function if exists public.cerebro_sin_vector(int, int, int);
revoke all on function public.cerebro_sin_vector(int, int, int, boolean) from public, anon, authenticated;
revoke all on function public.cerebro_poner_vectores(jsonb) from public, anon, authenticated;
revoke all on function public.cerebro_marcar_fuente(text, jsonb) from public, anon, authenticated;
grant execute on function public.cerebro_guardar(jsonb) to service_role;
grant execute on function public.cerebro_borrar(text) to service_role;
grant execute on function public.cerebro_sin_vector(int, int, int, boolean) to service_role;
grant execute on function public.cerebro_poner_vectores(jsonb) to service_role;
grant execute on function public.cerebro_marcar_fuente(text, jsonb) to service_role;

-- ---------- buscar (con la sesión de quien pregunta: el RLS decide) ----------
-- Híbrida: 80 candidatos por significado (vector) + 80 por palabras (español, con O), fusionados con RRF.
-- p_vector llega como texto '[0.1, …]' (el vector de la pregunta, de e5 con el prefijo «query: »).
create or replace function public.cerebro_buscar(
  p_texto text, p_vector text default null, p_fuentes text[] default null,
  p_desde timestamptz default null, p_hasta timestamptz default null, p_limite int default 12)
returns table (doc_id text, fuente text, titulo text, url text, fecha timestamptz, n int, desde_seg int, texto text, puntaje float8)
language plpgsql stable security invoker set search_path = public, extensions as $$
declare v extensions.halfvec(1024); q tsquery;
begin
  if p_vector is not null and p_vector <> '' then v := p_vector::extensions.halfvec(1024); end if;
  q := nullif(replace(plainto_tsquery('spanish', coalesce(p_texto, ''))::text, ' & ', ' | '), '')::tsquery;
  return query
  with filtro as (
    select d.id from cerebro_docs d
    where (p_fuentes is null or d.fuente = any (p_fuentes))
      and (p_desde is null or d.fecha >= p_desde) and (p_hasta is null or d.fecha < p_hasta)
  ),
  sem as (
    select t.id, row_number() over (order by t.embedding <=> v) r
    from cerebro_trozos t where v is not null and t.embedding is not null and t.doc_id in (select id from filtro)
    order by t.embedding <=> v limit 80
  ),
  lex as (
    select t.id, row_number() over (order by ts_rank_cd(t.tsv, q) desc) r
    from cerebro_trozos t where q is not null and t.tsv @@ q and t.doc_id in (select id from filtro)
    order by ts_rank_cd(t.tsv, q) desc limit 80
  ),
  fus as (select x.id, sum(1.0 / (60 + x.r)) s from (select * from sem union all select * from lex) x group by x.id)
  select d.id, d.fuente, d.titulo, d.url, d.fecha, t.n, t.desde_seg, t.texto, f.s::float8
  from fus f join cerebro_trozos t on t.id = f.id join cerebro_docs d on d.id = t.doc_id
  order by f.s desc, d.fecha desc nulls last
  limit least(greatest(coalesce(p_limite, 12), 1), 40);
end $$;
grant execute on function public.cerebro_buscar(text, text, text[], timestamptz, timestamptz, int) to authenticated;

-- Los trozos vecinos de uno (para leer el contexto alrededor de un hallazgo).
create or replace function public.cerebro_contexto(p_doc text, p_n int, p_radio int default 2)
returns table (n int, desde_seg int, texto text)
language sql stable security invoker set search_path = public as $$
  select t.n, t.desde_seg, t.texto from cerebro_trozos t
  where t.doc_id = p_doc and t.n between p_n - least(greatest(p_radio, 0), 6) and p_n + least(greatest(p_radio, 0), 6)
  order by t.n;
$$;
grant execute on function public.cerebro_contexto(text, int, int) to authenticated;
