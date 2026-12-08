-- Notas de voz de las tareas: Martina las transcribe (Whisper local en el VPS, gratis) y el texto queda en el mismo
-- adjunto (`transcripcion`), así se lee debajo del audio («Ver lo que dice») y se puede buscar sin volver a escucharlo.
-- Mira tareas.adjuntos y tarea_comentarios.adjuntos. Sólo service_role. Aditivo.

-- Los audios que todavía no tienen texto (los más nuevos primero). Se saltean los que ya fallaron 3 veces.
create or replace function public.martina_audios_sin_transcribir(p_limite int default 5)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'en' desc), '[]') from (
    select jsonb_build_object('tabla', 'tareas', 'id', t.id, 'adjunto', a, 'en', coalesce(a->>'subidoEn', t."actualizadoEn"::text)) x
      from tareas t, jsonb_array_elements(coalesce(t.adjuntos, '[]')) a
     where a->>'tipo' = 'audio' and coalesce(a->>'transcripcion', '') = '' and coalesce((a->>'intentos')::int, 0) < 3 and a->>'bucket' = 'tareas'
    union all
    select jsonb_build_object('tabla', 'tarea_comentarios', 'id', c.id, 'adjunto', a, 'en', c."creadoEn"::text)
      from tarea_comentarios c, jsonb_array_elements(coalesce(c.adjuntos, '[]')) a
     where a->>'tipo' = 'audio' and coalesce(a->>'transcripcion', '') = '' and coalesce((a->>'intentos')::int, 0) < 3 and a->>'bucket' = 'tareas'
    limit least(greatest(p_limite, 1), 20)
  ) q;
$$;

-- Pone el texto en el adjunto (o, si p_texto es null, suma un intento fallido). Devuelve si lo encontró.
create or replace function public.martina_poner_transcripcion(p_tabla text, p_id text, p_adjunto text, p_texto text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v jsonb; n int;
begin
  if p_tabla = 'tareas' then select adjuntos into v from tareas where id = p_id;
  elsif p_tabla = 'tarea_comentarios' then select adjuntos into v from tarea_comentarios where id = p_id;
  else return false; end if;
  if v is null then return false; end if;
  select jsonb_agg(case when a->>'id' = p_adjunto then
           case when p_texto is null then a || jsonb_build_object('intentos', coalesce((a->>'intentos')::int, 0) + 1)
                else a || jsonb_build_object('transcripcion', left(p_texto, 8000)) end
         else a end order by o), count(*) filter (where a->>'id' = p_adjunto)
    into v, n
    from jsonb_array_elements(v) with ordinality e(a, o);
  if n = 0 then return false; end if;
  if p_tabla = 'tareas' then update tareas set adjuntos = v where id = p_id;
  else update tarea_comentarios set adjuntos = v where id = p_id; end if;
  return true;
end $$;

revoke all on function public.martina_audios_sin_transcribir(int) from public, anon, authenticated;
revoke all on function public.martina_poner_transcripcion(text, text, text, text) from public, anon, authenticated;
grant execute on function public.martina_audios_sin_transcribir(int) to service_role;
grant execute on function public.martina_poner_transcripcion(text, text, text, text) to service_role;
