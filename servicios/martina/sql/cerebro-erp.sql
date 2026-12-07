-- Segundo cerebro: lo que ya está en la base del ERP entra solo, sin salir de Supabase.
-- cerebro_sincronizar_erp() la llama Martina cada 10 minutos (sólo service_role). Toma lo nuevo o cambiado de:
--   - grabaciones (llamadas de venta atadas a Calendly, con transcripción) → fuente 'venta', áreas {crm}
--   - fathom_reuniones que no son una grabación de venta ya cargada → 'reunion':
--       de closer/setter/director → {crm}; de customer success → {alumnos}; internas o del resto → privado
--       (sólo participantes y dueños)
--   - wiki_documentos (Notion, Drive y documentos de la wiki) → 'wiki', con las áreas de su sección
--   - webinars (números y notas de cada uno) → 'webinar', áreas {webinars}
-- Los trozos entran sin vector; el embebedor de Martina los completa.

-- Parte una lista de líneas en trozos de ~1.500 caracteres (sin cortar líneas), con el título adelante.
create or replace function public.cerebro_partir(p_lineas text[], p_segs int[], p_titulo text)
returns jsonb language plpgsql immutable as $$
declare out jsonb := '[]'; actual text := ''; desde int := null; i int; l text;
begin
  if p_lineas is null then return out; end if;
  for i in 1 .. coalesce(array_length(p_lineas, 1), 0) loop
    l := btrim(p_lineas[i]);
    continue when l is null or l = '';
    if length(actual) + length(l) > 1500 and actual <> '' then
      out := out || jsonb_build_object('n', jsonb_array_length(out), 'desde_seg', desde, 'texto', '[' || coalesce(p_titulo, '') || E']\n' || actual);
      actual := ''; desde := null;
    end if;
    if desde is null and p_segs is not null then desde := p_segs[i]; end if;
    actual := case when actual = '' then l else actual || E'\n' || l end;
  end loop;
  if actual <> '' then
    out := out || jsonb_build_object('n', jsonb_array_length(out), 'desde_seg', desde, 'texto', '[' || coalesce(p_titulo, '') || E']\n' || actual);
  end if;
  return out;
end $$;

create or replace function public.cerebro_seg(p text)
returns int language sql immutable as $$
  select case when p ~ '^\d+(:\d+){1,2}$' then
    (select sum(x::int * power(60, n - o))::int from unnest(string_to_array(p, ':')) with ordinality u(x, o), (select cardinality(string_to_array(p, ':')) n) c)
  end;
$$;

create or replace function public.cerebro_sincronizar_erp(p_limite int default 150)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; v_lineas text[]; v_segs int[]; v_p jsonb; v_res text;
  c_venta int := 0; c_reu int := 0; c_wiki int := 0; c_web int := 0;
  v_est jsonb := coalesce((select estado from cerebro_fuentes where fuente = 'erp'), '{}');
  v_g timestamptz := coalesce((v_est->>'grabaciones')::timestamptz, '2000-01-01');
  v_f timestamptz := coalesce((v_est->>'fathom')::timestamptz, '2000-01-01');
  v_w timestamptz := coalesce((v_est->>'wiki')::timestamptz, '2000-01-01');
  m_g timestamptz := v_g; m_f timestamptz := v_f; m_w timestamptz := v_w;
begin
  -- llamadas de venta
  for r in select * from grabaciones g
           where g."actualizadoEn" > v_g and jsonb_typeof(g.transcripcion) = 'array' and jsonb_array_length(g.transcripcion) > 0
           order by g."actualizadoEn" limit p_limite loop
    select array_agg(coalesce(e->>'quien', '?') || ': ' || coalesce(e->>'texto', '') order by o),
           array_agg(public.cerebro_seg(e->>'t') order by o)
      into v_lineas, v_segs from jsonb_array_elements(r.transcripcion) with ordinality x(e, o);
    v_p := jsonb_build_object('id', 'venta:' || r.id, 'fuente', 'venta', 'ref', r.id,
      'titulo', coalesce(r.titulo, 'Llamada de venta'), 'url', coalesce(r."shareUrl", r.url),
      'fecha', coalesce(r."grabadaDesde", r.empieza, r."creadoEn"), 'areas', '["crm"]'::jsonb, 'privado', false,
      'emails', coalesce((select jsonb_agg(i->>'email') from jsonb_array_elements(coalesce(r.invitados, '[]')) i where coalesce(i->>'email', '') <> ''), '[]') || to_jsonb(array_remove(array[r."grabadoPor"], null)),
      'resumen', r.resumen, 'texto', array_to_string(v_lineas, E'\n'),
      'meta', jsonb_build_object('closer', r."grabadoPorNombre", 'sesionId', r."sesionId", 'recordingId', r."recordingId"),
      'hash', md5(coalesce(r.titulo, '') || r.transcripcion::text || coalesce(r.resumen, '')),
      'trozos', public.cerebro_partir(v_lineas, v_segs, coalesce(r.titulo, 'Llamada de venta')));
    v_res := public.cerebro_guardar(v_p);
    if v_res <> 'igual' then c_venta := c_venta + 1; end if;
    m_g := greatest(m_g, r."actualizadoEn");
  end loop;

  -- reuniones de Fathom (las que no son una venta ya cargada)
  for r in select f.*, (select u.rol from usuarios_permitidos u where lower(u.email) = f.grabo_email limit 1) as rol
           from fathom_reuniones f
           where f."actualizadoEn" > v_f and length(coalesce(f.transcripcion, '')) > 200
             and not exists (select 1 from grabaciones g where g."recordingId" = f.id)
           order by f."actualizadoEn" limit p_limite loop
    v_lineas := string_to_array(r.transcripcion, E'\n');
    v_p := jsonb_build_object('id', 'reunion:' || r.id, 'fuente', 'reunion', 'ref', r.id,
      'titulo', coalesce(r.titulo, 'Reunión'), 'url', r.share_url, 'fecha', r.inicio,
      'areas', case when r.interna then null
                    when r.rol in ('closer', 'closer_ve_leads', 'setter', 'director') then '["crm"]'::jsonb
                    when r.rol = 'customer_success' then '["alumnos"]'::jsonb end,
      'privado', r.interna or r.rol is null or r.rol not in ('closer', 'closer_ve_leads', 'setter', 'director', 'customer_success'),
      'emails', to_jsonb(r.emails), 'resumen', r.resumen, 'texto', r.transcripcion,
      'meta', jsonb_build_object('interna', r.interna, 'grabo', r.grabo_email),
      'hash', md5(coalesce(r.titulo, '') || r.transcripcion || coalesce(r.resumen, '') || coalesce(r.rol, '')),
      'trozos', public.cerebro_partir(v_lineas, null, coalesce(r.titulo, 'Reunión')));
    v_res := public.cerebro_guardar(v_p);
    if v_res <> 'igual' then c_reu := c_reu + 1; end if;
    m_f := greatest(m_f, r."actualizadoEn");
  end loop;

  -- wiki (Notion, Drive, documentos)
  for r in select d.*, s.areas as s_areas, s.nombre as seccion
           from wiki_documentos d left join wiki_secciones s on s.id = d."seccionId"
           where greatest(d."actualizadoEn", coalesce(d."textoEn", d."actualizadoEn")) > v_w
             and length(coalesce(d.texto, '')) > 40 and coalesce(d."quitadoDelDrive", false) = false
           order by greatest(d."actualizadoEn", coalesce(d."textoEn", d."actualizadoEn")) limit p_limite loop
    v_lineas := regexp_split_to_array(r.texto, E'\n+');
    v_p := jsonb_build_object('id', 'wiki:' || r.id, 'fuente', 'wiki', 'ref', r.id,
      'titulo', coalesce(r.titulo, 'Documento'), 'url', r.enlace, 'fecha', r."actualizadoEn",
      'areas', to_jsonb(r.s_areas), 'privado', false, 'emails', '[]'::jsonb, 'texto', r.texto,
      'meta', jsonb_build_object('seccion', r.seccion, 'notion', r."notionId" is not null, 'drive', r."driveId" is not null),
      'hash', md5(coalesce(r.titulo, '') || r.texto || coalesce(r.s_areas::text, '')),
      'trozos', public.cerebro_partir(v_lineas, null, coalesce(r.titulo, 'Documento')));
    v_res := public.cerebro_guardar(v_p);
    if v_res <> 'igual' then c_wiki := c_wiki + 1; end if;
    m_w := greatest(m_w, r."actualizadoEn", coalesce(r."textoEn", r."actualizadoEn"));
  end loop;

  -- webinars: una ficha por webinar con sus números (son pocos: siempre se recorren, el hash evita reescribir)
  for r in select * from webinars loop
    v_lineas := array[
      'Webinar «' || coalesce(r.titulo, '') || '» del ' || coalesce(to_char(r.fecha at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY HH24:MI'), 's/f') || ' (' || coalesce(r.estado, '') || ').',
      'Registrados: ' || coalesce(r.registrados, 0) || '. Asistentes: ' || coalesce(r.asistentes, 0) || '. Formularios: ' || coalesce(r.formularios, 0) || '. Grupo de WhatsApp: ' || coalesce(r."grupoWpp", 0) || '.',
      'Llamadas en vivo: ' || coalesce(r."llamadasVivo", 0) || ', posteriores: ' || coalesce(r."llamadasPosterior", 0) || ', calificadas: ' || coalesce(r."llamadasCalificadas", 0) || ', no calificadas: ' || coalesce(r."llamadasNoCalificadas", 0) || ', canceladas: ' || coalesce(r."llamadasCanceladas", 0) || ', inasistidas: ' || coalesce(r."llamadasInasistidas", 0) || '.',
      'Inversión: ' || coalesce(r.inversion, 0) || coalesce(' (DM ads ' || r."inversionDmAds" || ')', '') || '.',
      coalesce('Replay: ' || coalesce(r."youtubeUrl", r."enlaceReplay"), ''),
      coalesce('Notas: ' || r.notas, '')];
    v_p := jsonb_build_object('id', 'webinar:' || r.id, 'fuente', 'webinar', 'ref', r.id,
      'titulo', 'Webinar ' || coalesce(r.titulo, ''), 'url', coalesce(r."youtubeUrl", r."enlaceReplay"), 'fecha', r.fecha,
      'areas', '["webinars"]'::jsonb, 'privado', false, 'emails', '[]'::jsonb, 'texto', array_to_string(v_lineas, E'\n'),
      'hash', md5(array_to_string(v_lineas, '|')),
      'trozos', public.cerebro_partir(v_lineas, null, 'Webinar ' || coalesce(r.titulo, '')));
    v_res := public.cerebro_guardar(v_p);
    if v_res <> 'igual' then c_web := c_web + 1; end if;
  end loop;

  perform public.cerebro_marcar_fuente('erp', jsonb_build_object('grabaciones', m_g, 'fathom', m_f, 'wiki', m_w));
  return jsonb_build_object('venta', c_venta, 'reunion', c_reu, 'wiki', c_wiki, 'webinar', c_web);
end $$;

revoke all on function public.cerebro_sincronizar_erp(int) from public, anon, authenticated;
grant execute on function public.cerebro_sincronizar_erp(int) to service_role;
