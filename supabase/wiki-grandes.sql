-- Lector de archivos grandes de la wiki (10/12): corre en el servidor de la copia (servicios/respaldo/wiki-grandes.mjs).
-- Lee el texto de los PDF y Word de más de 30 MB, que la app no baja. Entra con un usuario propio que sólo puede
-- llamar a estas dos funciones, y éstas sólo tocan filas marcadas «muy grande». La clave del usuario se pone aparte
-- (alter role ... password) y vive sólo en /etc/apicanta-respaldo/wiki.env del servidor.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'wiki_lector_grandes') then
    create role wiki_lector_grandes login noinherit;
  end if;
end $$;

create or replace function public.wiki_grandes_pendientes(p_limite int default 5)
returns table (id text, "driveId" text, "driveMime" text, titulo text)
language sql security definer set search_path = public as $$
  select d.id, d."driveId", d."driveMime", d.titulo
  from wiki_documentos d
  where d."textoError" = 'El archivo es muy grande para traer su texto.'
    and d."driveId" is not null and not d."quitadoDelDrive"
  order by d."textoEn" nulls first, d.id
  limit least(greatest(p_limite, 1), 20)
$$;

create or replace function public.wiki_grandes_guardar(p_id text, p_texto text, p_error text)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update wiki_documentos
     set texto = case when p_error is null then left(p_texto, 400000) else texto end,
         "textoEn" = now(),
         "textoError" = p_error
   where id = p_id and "textoError" = 'El archivo es muy grande para traer su texto.';
  return found;
end $$;

revoke all on function public.wiki_grandes_pendientes(int) from public, anon, authenticated;
revoke all on function public.wiki_grandes_guardar(text, text, text) from public, anon, authenticated;
grant usage on schema public to wiki_lector_grandes;
grant execute on function public.wiki_grandes_pendientes(int) to wiki_lector_grandes;
grant execute on function public.wiki_grandes_guardar(text, text, text) to wiki_lector_grandes;

-- Los tomos de manga (pedido del 10/12: no se leen).
update wiki_documentos
   set "textoError" = 'No se lee: es un tomo de manga (dibujos, sin texto para buscar).'
 where titulo like 'DBS Volume % Colored.pdf' and "textoError" = 'El archivo es muy grande para traer su texto.';
