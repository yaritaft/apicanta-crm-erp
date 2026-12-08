-- YouTube en Supabase (08/12). Las transcripciones de los videos y replays del canal de Yari (y de los webinars que
-- tengan su link de YouTube) quedan en youtube_videos; el cerebro las toma de acá (cerebro_sincronizar_youtube), igual
-- que las llamadas. Las baja la Mac cada pocas horas (scripts/youtube-al-cerebro.py): YouTube bloquea la IP del VPS.

create table if not exists public.youtube_videos (
  id text primary key,                 -- el id de YouTube (11 caracteres)
  canal text,
  titulo text not null,
  descripcion text,
  url text not null,
  tipo text not null default 'video',  -- video | vivo | replay (atado a un webinar)
  "webinarId" text,
  publicado timestamptz,
  "duracionSeg" int,
  vistas int,
  idioma text,
  "fuenteTranscripcion" text,          -- subtitulos | automaticos | sin_transcripcion
  transcripcion jsonb,                 -- [{"t": segundo, "texto": "..."}] en tramos de ~30 s
  "creadoEn" timestamptz not null default now(),
  "actualizadoEn" timestamptz not null default now()
);
create index if not exists youtube_videos_publicado on public.youtube_videos (publicado desc);
create index if not exists youtube_videos_actualizado on public.youtube_videos ("actualizadoEn");

alter table public.youtube_videos enable row level security;
drop policy if exists youtube_videos_ver on public.youtube_videos;
create policy youtube_videos_ver on public.youtube_videos for select to authenticated
  using ((select public.puede_entrar()) or (select public.es_dueno()));
grant select on public.youtube_videos to authenticated;

-- Pasa al cerebro lo nuevo o cambiado de youtube_videos (el hash deja igual lo que no cambió). Contenido público: todo el equipo.
create or replace function public.cerebro_sincronizar_youtube(p_limite int default 60)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; v_lineas text[]; v_segs int[]; v_titulo text; v_res text; c int := 0; vistos int := 0;
  -- marca de agua (fecha, id): con sólo la fecha, un lote guardado en el mismo instante se cortaba a la mitad y el resto no entraba nunca
  m timestamptz := coalesce((select (estado ->> 'youtube')::timestamptz from cerebro_fuentes where fuente = 'youtube'), '-infinity');
  m_id text := coalesce((select estado ->> 'youtube_id' from cerebro_fuentes where fuente = 'youtube'), '');
  m_nueva timestamptz := m; m_id_nuevo text := m_id;
begin
  for r in
    select v.*, w.titulo as webinar_titulo from youtube_videos v left join webinars w on w.id = v."webinarId"
    where (v."actualizadoEn", v.id) > (m, m_id) and jsonb_typeof(v.transcripcion) = 'array' and jsonb_array_length(v.transcripcion) > 0
    order by v."actualizadoEn", v.id limit greatest(p_limite, 1)
  loop
    v_titulo := case when r.webinar_titulo is not null then 'Replay del webinar «' || r.webinar_titulo || '»: ' else 'YouTube: ' end || r.titulo;
    select array_agg(x ->> 'texto' order by ord), array_agg((x ->> 't')::int order by ord)
      into v_lineas, v_segs
      from jsonb_array_elements(r.transcripcion) with ordinality as e(x, ord);
    v_lineas := array[v_titulo || coalesce(' (' || to_char(r.publicado at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY') || ')', '')
                      || coalesce('. ' || left(r.descripcion, 600), '')] || v_lineas;
    v_segs := array[0] || v_segs;
    v_res := public.cerebro_guardar(jsonb_build_object(
      'id', 'youtube:' || r.id, 'fuente', 'youtube', 'ref', r.id, 'titulo', v_titulo, 'url', r.url, 'fecha', r.publicado,
      'areas', '[]'::jsonb, 'privado', false, 'emails', '[]'::jsonb,
      'texto', array_to_string(v_lineas, E'\n'),
      'meta', jsonb_build_object('canal', r.canal, 'tipo', r.tipo, 'webinarId', r."webinarId", 'duracionSeg', r."duracionSeg", 'vistas', r.vistas),
      'hash', md5(v_titulo || '|' || array_to_string(v_lineas, '|')),
      'trozos', public.cerebro_partir(v_lineas, v_segs, v_titulo)));
    if v_res <> 'igual' then c := c + 1; end if;
    vistos := vistos + 1;
    m_nueva := r."actualizadoEn"; m_id_nuevo := r.id;
  end loop;
  perform public.cerebro_marcar_fuente('youtube', jsonb_build_object('youtube', m_nueva, 'youtube_id', m_id_nuevo));
  return jsonb_build_object('youtube', c, 'vistos', vistos);
end $$;
revoke all on function public.cerebro_sincronizar_youtube(int) from public, anon, authenticated;
grant execute on function public.cerebro_sincronizar_youtube(int) to service_role;
