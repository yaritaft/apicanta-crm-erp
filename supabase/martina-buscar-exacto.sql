-- Búsqueda exacta en la Documentación (pedido de Juan, 09/12).
-- La búsqueda por significado del cerebro trae lo más parecido, pero no garantiza traer TODOS los documentos donde
-- dice algo. Para cambiar «la garantía es de 15 días» en todos lados, Martina primero busca la frase exacta acá.
-- Corre con los permisos de quien pregunta (security invoker): sólo ve los documentos que esa persona ve en la app.
-- Devuelve el conteo y un pedacito alrededor, nunca el texto entero.

create extension if not exists pg_trgm with schema extensions;

create index if not exists wiki_documentos_texto_trgm
  on public.wiki_documentos using gin (texto extensions.gin_trgm_ops);

create or replace function public.wiki_buscar_exacto(p_frase text, p_limite int default 200)
returns table (id text, titulo text, enlace text, "driveMime" text, exactas int, todas int, muestra text)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select w.id, w.titulo, w.enlace, w."driveMime",
    ((length(w.texto) - length(replace(w.texto, p_frase, ''))) / greatest(length(p_frase), 1))::int,
    ((length(lower(w.texto)) - length(replace(lower(w.texto), lower(p_frase), ''))) / greatest(length(lower(p_frase)), 1))::int,
    substr(w.texto, greatest(strpos(lower(w.texto), lower(p_frase)) - 90, 1), length(p_frase) + 180)
  from public.wiki_documentos w
  where length(coalesce(p_frase, '')) >= 3
    and w.texto ilike '%' || replace(replace(replace(p_frase, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    and w."quitadoDelDrive" = false
  order by 5 desc, 6 desc, w.titulo
  limit least(greatest(coalesce(p_limite, 200), 1), 500);
$$;

revoke all on function public.wiki_buscar_exacto(text, int) from public, anon;
grant execute on function public.wiki_buscar_exacto(text, int) to authenticated;
