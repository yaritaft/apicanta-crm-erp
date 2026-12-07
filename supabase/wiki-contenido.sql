-- Documentación (07/12, 2.ª parte): el Google Doc en bloques para verlo con la cara de la app.
-- Aditivo. Lo llena la pasada del Drive (src/lib/wiki-drive-servidor.ts) y lo lee el visor.
-- La RLS de wiki_documentos ya decide quién ve cada fila: la columna nueva no cambia nada de eso.
alter table public.wiki_documentos add column if not exists contenido jsonb;
