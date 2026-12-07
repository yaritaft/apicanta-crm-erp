-- ==================================================================
-- Wiki (Documentación) — 07/12/2026.
--
-- Yari (reunión del 25/11): «cada vez que planteamos un cambio, que sepamos
-- todos los lugares donde eso está y se actualice: página web, Notion,
-- contrato, guión de ventas, manual de pagos…». Y Juan Cruz: la misma
-- wiki que Blue OS (Documentación), con los documentos del Drive adentro
-- y el Google Doc vivo a la derecha.
--
-- Igual que Blue OS: una sección tiene documentos, y un documento es un
-- ENLACE (Google Doc, Hoja, Presentación, archivo de Drive…) o un PDF
-- subido. Nada se escribe adentro de la app: los documentos viven donde
-- ya viven, y el visor los muestra al día.
--
-- Lo que Apicanta suma:
--   · `wiki_carpetas`: carpetas del Drive de la empresa que se siguen.
--     Cada pasada (cron cada 15 minutos) trae los documentos nuevos, los
--     nombres que cambiaron y los que se sacaron del Drive. La subcarpeta
--     es la subsección (`grupo`).
--   · `texto`: lo que dice cada documento, traído del Drive cuando cambia.
--     Con eso se busca ADENTRO de todos («¿dónde dice garantía?») y la IA
--     (Martina, el Claude de Yari) puede leer la versión al día.
--   · `drive_conexion`: el permiso de sólo lectura del Drive (un refresh
--     token). La lee sólo el servidor: no tiene políticas.
--
-- Permisos: lee todo el que entra (las secciones con áreas, sólo quien ve
-- alguna). Edita un dueño o quien edita Ajustes.
--
-- Aditivo y se puede volver a correr. Para deshacerlo:
--   drop table public.wiki_documentos, public.wiki_carpetas, public.wiki_secciones, public.drive_conexion;
--   delete from storage.buckets where id = 'wiki-archivos';
-- ==================================================================

do $$ begin
  if to_regclass('public.usuarios_permitidos') is null then
    raise exception 'Esta no es la base del ERP (apicanta-erp): falta usuarios_permitidos.';
  end if;
end $$;

-- ---------- Las dos preguntas del candado ----------
-- ¿Quien llama ve alguna de estas áreas? null o vacío = todo el que entra.
create or replace function public.wiki_ve(p_areas text[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.puede_entrar() and (
    p_areas is null or cardinality(p_areas) = 0 or public.es_dueno()
    or coalesce((
      select exists (select 1 from jsonb_each_text(public.areas_con_extra(t.areas, u."areasExtra")) a
                     where a.value in ('ver', 'editar') and a.key = any(p_areas))
      from public.usuarios_permitidos u join public.tipos_cuenta t on t.id = u.rol
      where lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      limit 1), false)
  );
$$;

-- ¿Quien llama puede cambiar la wiki? Un dueño o quien edita Ajustes.
create or replace function public.wiki_edita()
returns boolean language sql stable security definer set search_path = public as $$
  select public.puede_entrar() and (public.es_dueno() or public.edita('ajustes'));
$$;

revoke all on function public.wiki_ve(text[]) from public;
revoke all on function public.wiki_edita() from public;
grant execute on function public.wiki_ve(text[]) to authenticated, service_role;
grant execute on function public.wiki_edita() to authenticated, service_role;

-- ---------- Secciones ----------
create table if not exists public.wiki_secciones (
  id              text primary key,
  nombre          text not null,
  descripcion     text,
  -- null = la lee todo el que entra. Con áreas (ids de lib/permisos AREAS), sólo quien ve alguna.
  areas           text[],
  orden           integer not null default 0,
  "creadoEn"      timestamptz not null default now(),
  "actualizadoEn" timestamptz not null default now(),
  constraint wiki_secciones_nombre check (length(btrim(nombre)) between 1 and 80)
);

alter table public.wiki_secciones enable row level security;
drop policy if exists wiki_secciones_ver on public.wiki_secciones;
create policy wiki_secciones_ver on public.wiki_secciones for select to authenticated
  using (public.wiki_ve(areas) or (select public.wiki_edita()));
drop policy if exists wiki_secciones_cargar on public.wiki_secciones;
create policy wiki_secciones_cargar on public.wiki_secciones for insert to authenticated with check ((select public.wiki_edita()));
drop policy if exists wiki_secciones_editar on public.wiki_secciones;
create policy wiki_secciones_editar on public.wiki_secciones for update to authenticated
  using ((select public.wiki_edita())) with check ((select public.wiki_edita()));
drop policy if exists wiki_secciones_borrar on public.wiki_secciones;
create policy wiki_secciones_borrar on public.wiki_secciones for delete to authenticated using ((select public.wiki_edita()));
revoke all on public.wiki_secciones from anon;
grant select, insert, update, delete on public.wiki_secciones to authenticated;

-- ---------- Documentos ----------
create table if not exists public.wiki_documentos (
  id               text primary key,
  "seccionId"      text not null references public.wiki_secciones(id) on delete restrict,
  titulo           text not null,
  -- Un documento es un enlace O un PDF subido (nunca las dos, nunca ninguna).
  enlace           text,
  "archivoPath"    text,
  "archivoNombre"  text,
  "archivoTamano"  bigint,
  -- La subsección adentro de la sección (la subcarpeta del Drive). null = suelto.
  grupo            text,
  orden            integer not null default 0,
  -- 'borrador' lo ve sólo quien edita; 'publicado', el equipo.
  estado           text not null default 'publicado',
  -- Del Drive: de qué archivo y carpeta salió, de qué tipo es y cuándo cambió por última vez.
  "driveId"        text unique,
  "driveMime"      text,
  "driveModificado" timestamptz,
  -- El nombre que tenía en Drive la última vez: si el título de la app sigue igual a ése, un cambio de nombre
  -- en Drive se trae; si alguien lo renombró en la app, se respeta.
  "driveNombre"    text,
  "carpetaId"      text,
  -- La carpeta del Drive ya no lo tiene (se borró o se movió). No se borra solo: se marca.
  "quitadoDelDrive" boolean not null default false,
  -- Lo que dice el documento, traído del Drive cuando cambia (para buscar adentro y para la IA).
  texto            text,
  "textoEn"        timestamptz,
  "textoError"     text,
  -- El Google Doc en bloques para verlo con la cara de la app (src/lib/wiki-doc.ts). null = se ve el de Google.
  contenido        jsonb,
  "creadoEn"       timestamptz not null default now(),
  "creadoPor"      text,
  "actualizadoEn"  timestamptz not null default now(),
  "actualizadoPor" text,
  busqueda         tsvector generated always as (
                     setweight(to_tsvector('spanish', coalesce(titulo, '')), 'A') ||
                     setweight(to_tsvector('spanish', coalesce(grupo, '')), 'B') ||
                     setweight(to_tsvector('spanish', left(coalesce(texto, ''), 400000)), 'C')
                   ) stored,
  constraint wiki_documentos_titulo check (length(btrim(titulo)) between 1 and 200),
  constraint wiki_documentos_estado check (estado in ('borrador', 'publicado')),
  constraint wiki_documentos_enlace_o_pdf check (num_nonnulls(enlace, "archivoPath") = 1),
  constraint wiki_documentos_enlace_http check (enlace is null or enlace ~ '^https?://\S+$'),
  constraint wiki_documentos_pdf_en_su_seccion check (
    "archivoPath" is null or (split_part("archivoPath", '/', 1) = "seccionId" and "archivoPath" ~ '\.pdf$' and "archivoNombre" is not null)
  )
);
alter table public.wiki_documentos add column if not exists "driveNombre" text;
create index if not exists wiki_documentos_seccion on public.wiki_documentos ("seccionId", orden, titulo);
create index if not exists wiki_documentos_busqueda on public.wiki_documentos using gin (busqueda);
create index if not exists wiki_documentos_carpeta on public.wiki_documentos ("carpetaId");

alter table public.wiki_documentos enable row level security;
drop policy if exists wiki_documentos_ver on public.wiki_documentos;
create policy wiki_documentos_ver on public.wiki_documentos for select to authenticated using (
  (select public.wiki_edita())
  or (estado = 'publicado' and exists (select 1 from public.wiki_secciones s where s.id = "seccionId" and public.wiki_ve(s.areas)))
);
drop policy if exists wiki_documentos_cargar on public.wiki_documentos;
create policy wiki_documentos_cargar on public.wiki_documentos for insert to authenticated with check ((select public.wiki_edita()));
drop policy if exists wiki_documentos_editar on public.wiki_documentos;
create policy wiki_documentos_editar on public.wiki_documentos for update to authenticated
  using ((select public.wiki_edita())) with check ((select public.wiki_edita()));
drop policy if exists wiki_documentos_borrar on public.wiki_documentos;
create policy wiki_documentos_borrar on public.wiki_documentos for delete to authenticated using ((select public.wiki_edita()));
revoke all on public.wiki_documentos from anon;
grant select, insert, update, delete on public.wiki_documentos to authenticated;

create or replace function public.wiki_tocado()
returns trigger language plpgsql set search_path = public as $$
begin
  new."actualizadoEn" := now();
  return new;
end;
$$;
drop trigger if exists wiki_documentos_tocado on public.wiki_documentos;
create trigger wiki_documentos_tocado before update on public.wiki_documentos
  for each row execute function public.wiki_tocado();
drop trigger if exists wiki_secciones_tocado on public.wiki_secciones;
create trigger wiki_secciones_tocado before update on public.wiki_secciones
  for each row execute function public.wiki_tocado();

-- ---------- Carpetas del Drive que se siguen ----------
create table if not exists public.wiki_carpetas (
  id               text primary key,               -- el id de la carpeta en Drive
  nombre           text not null default '',
  "seccionId"      text not null references public.wiki_secciones(id) on delete cascade,
  activa           boolean not null default true,
  "ultimaPasada"   timestamptz,
  "ultimoError"    text,
  documentos       integer not null default 0,
  "creadoEn"       timestamptz not null default now(),
  "creadoPor"      text
);
alter table public.wiki_carpetas enable row level security;
drop policy if exists wiki_carpetas_ver on public.wiki_carpetas;
create policy wiki_carpetas_ver on public.wiki_carpetas for select to authenticated using ((select public.wiki_edita()));
drop policy if exists wiki_carpetas_editar on public.wiki_carpetas;
create policy wiki_carpetas_editar on public.wiki_carpetas for update to authenticated
  using ((select public.wiki_edita())) with check ((select public.wiki_edita()));
drop policy if exists wiki_carpetas_borrar on public.wiki_carpetas;
create policy wiki_carpetas_borrar on public.wiki_carpetas for delete to authenticated using ((select public.wiki_edita()));
-- Las carpetas se agregan por el servidor (/api/wiki/carpetas), que comprueba que el Drive las ve.
revoke all on public.wiki_carpetas from anon;
grant select, update, delete on public.wiki_carpetas to authenticated;

-- ---------- El permiso del Drive (sólo el servidor) ----------
create table if not exists public.drive_conexion (
  id               text primary key,               -- 'drive'
  "refreshToken"   text not null,
  cuenta           text,
  "conectadoPor"   text,
  "conectadoEn"    timestamptz not null default now()
);
alter table public.drive_conexion enable row level security;
revoke all on public.drive_conexion from anon, authenticated;

-- ---------- Buscar adentro de los documentos ----------
-- Con la sesión de quien busca (security invoker): la RLS decide qué documentos entran.
create or replace function public.wiki_buscar(q text, tope integer default 40)
returns table (id text, rango real, fragmento text)
language sql stable security invoker set search_path = public as $$
  with consulta as (select websearch_to_tsquery('spanish', q) as tq)
  select d.id,
         ts_rank(d.busqueda, c.tq) as rango,
         ts_headline('spanish', coalesce(d.texto, d.titulo), c.tq,
           'StartSel=⟦, StopSel=⟧, MaxWords=28, MinWords=10, MaxFragments=2, FragmentDelimiter= … ') as fragmento
  from public.wiki_documentos d, consulta c
  where length(btrim(coalesce(q, ''))) >= 2 and d.busqueda @@ c.tq
  order by rango desc, d.titulo
  limit least(greatest(coalesce(tope, 40), 1), 100);
$$;
revoke all on function public.wiki_buscar(text, integer) from public;
grant execute on function public.wiki_buscar(text, integer) to authenticated;

-- ---------- Los PDFs ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wiki-archivos', 'wiki-archivos', false, 104857600, array['application/pdf'])
on conflict (id) do nothing;

drop policy if exists wiki_archivos_subir on storage.objects;
create policy wiki_archivos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'wiki-archivos' and (select public.wiki_edita()));
drop policy if exists wiki_archivos_borrar on storage.objects;
create policy wiki_archivos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'wiki-archivos' and (select public.wiki_edita()));
-- Leer: hace falta un documento que apunte a ese archivo y que la persona vea (la subconsulta corre con su RLS).
drop policy if exists wiki_archivos_leer on storage.objects;
create policy wiki_archivos_leer on storage.objects for select to authenticated
  using (bucket_id = 'wiki-archivos' and (
    (select public.wiki_edita())
    or exists (select 1 from public.wiki_documentos d where d."archivoPath" = name)
  ));

-- ---------- Las secciones de arranque ----------
-- Las mismas cinco de Blue OS, con los nombres de Apicanta. `on conflict do nothing`: si ya las cambiaron, no se pisan.
insert into public.wiki_secciones (id, nombre, descripcion, areas, orden) values
  ('wsec_general',   'General',    'La visión, la oferta vigente (precios, garantía, condiciones) y los códigos de conducta.', null, 10),
  ('wsec_marketing', 'Marketing',  'Webinars, anuncios, guiones de contenido y landings.', null, 20),
  ('wsec_ventas',    'Ventas',     'Guión de llamada, objeciones, manual de pagos y contratos.', null, 30),
  ('wsec_servicio',  'Servicio',   'El programa: roadmap, onboarding, clases y seguimiento de alumnos.', null, 40),
  ('wsec_operaciones','Operaciones','Finanzas, procesos internos y herramientas.', null, 50)
on conflict (id) do nothing;


-- 07/12 (2.ª parte): el Doc con la cara de la app. Aditivo: para una base que ya tenía la tabla.
alter table public.wiki_documentos add column if not exists contenido jsonb;
