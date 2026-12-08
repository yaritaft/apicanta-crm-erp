-- Gmail y Calendar de la cuenta de Google de la empresa → Supabase → cerebro de Martina (pedido de Juan, 08/12).
--
-- · google_correos / google_eventos: cada mail y cada evento, tal cual (los trae el cron /api/cron/google-empresa
--   con el permiso de sólo lectura que dio la cuenta conectada en Documentación → Drive). No se leen desde el
--   navegador: sólo el servidor.
-- · google_privados: los correos que pueden ver ese material (Juan decidió: Yari, Manu y él; ni el resto de los
--   dueños). Se cargan aparte, a mano: el repo es público y acá no va ninguno.
-- · cerebro_ve(): suma la marca '__solo_emails' en areas. Un documento con esa marca lo ven SÓLO los correos del
--   documento, aunque quien pregunta sea dueño (hasta hoy un dueño veía todo, también lo privado).
-- · google_al_cerebro(): pasa al cerebro lo nuevo o cambiado (fuentes 'correo' y 'calendario'), con esa marca.
--
-- Idempotente: se puede correr de nuevo.

create table if not exists public.google_privados (
  email   text primary key,
  "desde" timestamptz not null default now(),
  constraint google_privados_email check (email = lower(btrim(email)) and email like '%@%')
);
alter table public.google_privados enable row level security;
revoke all on public.google_privados from anon, authenticated;

create table if not exists public.google_correos (
  id             text primary key,               -- id del mensaje en Gmail
  hilo           text not null,
  cuenta         text not null,                  -- la cuenta conectada (de quién es el buzón)
  fecha          timestamptz not null,
  de             text,
  para           text,
  cc             text,
  asunto         text,
  etiquetas      text[] not null default '{}',
  resumen        text,                           -- el «snippet» de Gmail
  texto          text,
  adjuntos       jsonb not null default '[]',    -- [{nombre, tipo, tamano}]
  "traidoEn"     timestamptz not null default now(),
  "cerebroEn"    timestamptz
);
create index if not exists google_correos_fecha on public.google_correos (fecha desc);
create index if not exists google_correos_hilo on public.google_correos (hilo);
create index if not exists google_correos_cerebro on public.google_correos ("traidoEn") where "cerebroEn" is null;
alter table public.google_correos enable row level security;
revoke all on public.google_correos from anon, authenticated;

create table if not exists public.google_eventos (
  id             text primary key,               -- id del evento (instancia) en Calendar
  calendario     text not null,
  cuenta         text not null,
  titulo         text,
  descripcion    text,
  lugar          text,
  inicio         timestamptz,
  fin            timestamptz,
  "todoElDia"    boolean not null default false,
  organizador    text,
  invitados      jsonb not null default '[]',    -- [{email, nombre, respuesta}]
  enlace         text,                           -- el link del evento
  reunion        text,                           -- el link de Meet/Zoom
  estado         text,                           -- confirmed | tentative | cancelled
  "actualizadoEn" timestamptz,
  "traidoEn"     timestamptz not null default now(),
  "cerebroEn"    timestamptz
);
create index if not exists google_eventos_inicio on public.google_eventos (inicio desc);
create index if not exists google_eventos_cerebro on public.google_eventos ("traidoEn") where "cerebroEn" is null;
alter table public.google_eventos enable row level security;
revoke all on public.google_eventos from anon, authenticated;

-- Por dónde va cada lectura (el último cambio visto, la página del buzón viejo que falta traer, etc.).
create table if not exists public.google_estado (
  clave text primary key,
  valor jsonb not null default '{}',
  "en"  timestamptz not null default now()
);
alter table public.google_estado enable row level security;
revoke all on public.google_estado from anon, authenticated;

-- La regla única de quién ve qué en el cerebro, con la marca nueva. Igual a la de cerebro-rapido.sql para todo lo
-- demás: dueño ve todo; quien está en los correos del documento lo ve; lo no privado, por áreas.
create or replace function public.cerebro_ve(p_emails text[], p_privado boolean, p_areas text[],
  p_es_dueno boolean, p_puede_entrar boolean, p_mi_email text, p_mis_areas text[])
returns boolean language sql immutable as $$
  select case
    when '__solo_emails' = any (coalesce(p_areas, '{}')) then
      coalesce(p_puede_entrar, false) and lower(coalesce(p_mi_email, '')) = any (coalesce(p_emails, '{}'))
    else coalesce(p_es_dueno, false)
      or (coalesce(p_puede_entrar, false) and (
            lower(coalesce(p_mi_email, '')) = any (coalesce(p_emails, '{}'))
            or (not coalesce(p_privado, false) and (p_areas is null or cardinality(p_areas) = 0
                or p_areas && coalesce(p_mis_areas, '{}')))))
  end;
$$;
grant execute on function public.cerebro_ve(text[], boolean, text[], boolean, boolean, text, text[]) to authenticated, service_role;

-- Lo nuevo o cambiado al cerebro. Los mails de promociones y redes no entran (ruido); el resto sí, uno por mail.
create or replace function public.google_al_cerebro(p_limite int default 300)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; v_p jsonb; v_res text; c_mail int := 0; c_ev int := 0; v_texto text;
  v_emails jsonb := coalesce((select jsonb_agg(email order by email) from google_privados), '[]'::jsonb);
begin
  if jsonb_array_length(v_emails) = 0 then return jsonb_build_object('error', 'google_privados está vacía'); end if;

  for r in select * from google_correos where "cerebroEn" is null order by fecha desc limit p_limite loop
    if r.etiquetas && array['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'SPAM', 'TRASH'] then
      update google_correos set "cerebroEn" = now() where id = r.id;
      continue;
    end if;
    v_texto := concat_ws(E'\n',
      'De: ' || coalesce(r.de, ''), 'Para: ' || coalesce(r.para, ''),
      case when coalesce(r.cc, '') <> '' then 'CC: ' || r.cc end,
      'Fecha: ' || to_char(r.fecha at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY HH24:MI'),
      'Asunto: ' || coalesce(r.asunto, '(sin asunto)'),
      case when jsonb_array_length(r.adjuntos) > 0 then 'Adjuntos: ' || (select string_agg(a->>'nombre', ', ') from jsonb_array_elements(r.adjuntos) a) end,
      '', coalesce(nullif(r.texto, ''), r.resumen, ''));
    v_p := jsonb_build_object('id', 'correo:' || r.id, 'fuente', 'correo', 'ref', r.id,
      'titulo', coalesce(nullif(r.asunto, ''), '(sin asunto)'),
      'url', 'https://mail.google.com/mail/u/' || r.cuenta || '/#all/' || r.hilo, 'fecha', r.fecha,
      'areas', jsonb_build_array('__solo_emails'), 'privado', true, 'emails', v_emails, 'texto', v_texto,
      'meta', jsonb_build_object('de', r.de, 'para', r.para, 'hilo', r.hilo, 'cuenta', r.cuenta, 'etiquetas', to_jsonb(r.etiquetas)),
      'hash', md5(v_texto || v_emails::text),
      'trozos', public.cerebro_partir(regexp_split_to_array(v_texto, E'\n+'), null, coalesce(nullif(r.asunto, ''), 'Mail')));
    v_res := public.cerebro_guardar(v_p);
    update google_correos set "cerebroEn" = now() where id = r.id;
    if v_res <> 'igual' then c_mail := c_mail + 1; end if;
  end loop;

  for r in select * from google_eventos where "cerebroEn" is null order by inicio desc nulls last limit p_limite loop
    if r.estado = 'cancelled' then
      delete from cerebro_docs where id = 'calendario:' || r.id;
      update google_eventos set "cerebroEn" = now() where id = r.id;
      continue;
    end if;
    v_texto := concat_ws(E'\n',
      'Evento: ' || coalesce(r.titulo, '(sin título)'),
      'Cuándo: ' || case when r."todoElDia" then to_char(r.inicio at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY') || ' (todo el día)'
                         else to_char(r.inicio at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY HH24:MI') || ' a ' || to_char(r.fin at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') end,
      case when coalesce(r.organizador, '') <> '' then 'Organiza: ' || r.organizador end,
      case when jsonb_array_length(r.invitados) > 0 then 'Invitados: ' || (select string_agg(coalesce(nullif(i->>'nombre', ''), i->>'email') || coalesce(' (' || (i->>'respuesta') || ')', ''), ', ') from jsonb_array_elements(r.invitados) i) end,
      case when coalesce(r.lugar, '') <> '' then 'Dónde: ' || r.lugar end,
      case when coalesce(r.reunion, '') <> '' then 'Reunión: ' || r.reunion end,
      case when coalesce(r.descripcion, '') <> '' then E'\n' || r.descripcion end);
    v_p := jsonb_build_object('id', 'calendario:' || r.id, 'fuente', 'calendario', 'ref', r.id,
      'titulo', coalesce(nullif(r.titulo, ''), '(sin título)'), 'url', r.enlace, 'fecha', r.inicio,
      'areas', jsonb_build_array('__solo_emails'), 'privado', true, 'emails', v_emails, 'texto', v_texto,
      'meta', jsonb_build_object('inicio', r.inicio, 'fin', r.fin, 'calendario', r.calendario, 'cuenta', r.cuenta),
      'hash', md5(v_texto || v_emails::text),
      'trozos', public.cerebro_partir(regexp_split_to_array(v_texto, E'\n+'), null, coalesce(nullif(r.titulo, ''), 'Evento')));
    v_res := public.cerebro_guardar(v_p);
    update google_eventos set "cerebroEn" = now() where id = r.id;
    if v_res <> 'igual' then c_ev := c_ev + 1; end if;
  end loop;

  perform public.cerebro_marcar_fuente('google', jsonb_build_object('correo', c_mail, 'calendario', c_ev));
  return jsonb_build_object('correo', c_mail, 'calendario', c_ev);
end $$;
revoke all on function public.google_al_cerebro(int) from public, anon, authenticated;
grant execute on function public.google_al_cerebro(int) to service_role;
