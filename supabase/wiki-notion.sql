-- ==================================================================
-- Documentación + Notion del BOS — 07/12/2026 (3.ª parte).
--
-- La documentación de procesos vive en el Notion de Yari, en el
-- «Business Operating System (BOS)». Manu (07/12): «el que usamos y
-- cuenta es el del BOS». La pasada (src/lib/wiki-notion-servidor.ts)
-- arma una sección por área y un documento por cada SOP o recurso, y los
-- trae de nuevo cuando cambian en Notion.
--
--   · wiki_documentos."notionId" / "notionEditado": de qué página de
--     Notion salió y cuándo cambió por última vez allá.
--   · notion_conexion: la llave de la integración interna de Notion. La
--     lee sólo el servidor: no tiene políticas.
--   · bucket wiki-imagenes: las imágenes subidas a Notion vencen en una
--     hora, así que la pasada las copia acá. Las lee quien ve el
--     documento (la carpeta es el id del documento).
--
-- Aditivo y se puede volver a correr. Para deshacerlo:
--   alter table public.wiki_documentos drop column "notionId", drop column "notionEditado";
--   drop table public.notion_conexion;
--   delete from storage.buckets where id = 'wiki-imagenes';
-- ==================================================================

do $$ begin
  if to_regclass('public.wiki_documentos') is null then
    raise exception 'Falta correr supabase/wiki.sql primero.';
  end if;
end $$;

alter table public.wiki_documentos add column if not exists "notionId" text;
alter table public.wiki_documentos add column if not exists "notionEditado" timestamptz;
create unique index if not exists wiki_documentos_notion on public.wiki_documentos ("notionId") where "notionId" is not null;

-- ---------- La llave de Notion (sólo el servidor) ----------
create table if not exists public.notion_conexion (
  id               text primary key,               -- 'notion'
  token            text not null,
  "baseId"         text not null,                  -- la base del BOS (32 hexadecimales)
  espacio          text,
  "conectadoPor"   text,
  "conectadoEn"    timestamptz not null default now()
);
alter table public.notion_conexion enable row level security;
revoke all on public.notion_conexion from anon, authenticated;

-- ---------- Las imágenes de Notion ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wiki-imagenes', 'wiki-imagenes', false, 10485760, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do nothing;

-- Leer: la carpeta es el id del documento, y la subconsulta corre con la RLS de quien mira (sólo si ve ese documento).
-- Las sube sólo el servidor (service role, que no pasa por estas políticas).
drop policy if exists wiki_imagenes_leer on storage.objects;
create policy wiki_imagenes_leer on storage.objects for select to authenticated
  using (bucket_id = 'wiki-imagenes' and exists (
    select 1 from public.wiki_documentos d where d.id = split_part(name, '/', 1)
  ));
