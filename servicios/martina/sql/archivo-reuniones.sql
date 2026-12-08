-- Archivo de reuniones de Fathom en Supabase (Juan, 07/12): todas las transcripciones quedan guardadas
-- para que Martina las lea de acá (y el cerebro las parta y las busque) en vez de pedirle cada vez a Fathom. Aditivo: no toca nada existente.
--
-- Quién ve qué (RLS): los dueños ven todo; cada persona ve las reuniones en las que estuvo
-- (invitada o quien grabó). Martina busca con la sesión de quien pregunta, así que un closer
-- sólo encuentra sus llamadas.
-- Quién escribe: sólo Martina, con funciones security definer que únicamente puede llamar service_role.

create table if not exists public.fathom_reuniones (
  id            text primary key,              -- recording_id de Fathom
  titulo        text,
  inicio        timestamptz,
  fin           timestamptz,
  url           text,
  share_url     text,
  grabo_email   text,
  emails        text[] not null default '{}',  -- invitados + quien grabó, en minúscula
  invitados     jsonb not null default '[]',
  interna       boolean not null default false, -- todos los invitados son del equipo (al menos dos)
  resumen       text,
  transcripcion text,
  "tareasLeidasEn" timestamptz,                 -- cuándo Martina sacó las tareas (sólo internas)
  "creadoEn"    timestamptz not null default now(),
  "actualizadoEn" timestamptz not null default now()
);
create index if not exists fathom_reuniones_inicio on public.fathom_reuniones (inicio desc);
create index if not exists fathom_reuniones_emails on public.fathom_reuniones using gin (emails);

-- fathom_fragmentos (los trozos para buscar por palabras) se borró el 08/12: el cerebro (cerebro_docs/trozos)
-- ya guarda cada reunión partida y con vectores, y nadie leía esta copia (101 MB repetidos).
drop function if exists public.buscar_en_reuniones(text, timestamptz, int);
drop table if exists public.fathom_fragmentos;

alter table public.fathom_reuniones enable row level security;

drop policy if exists fathom_reuniones_ver on public.fathom_reuniones;
create policy fathom_reuniones_ver on public.fathom_reuniones for select to authenticated
  using (public.es_dueno() or lower(coalesce(public.mi_email(), '')) = any (emails));

grant select on public.fathom_reuniones to authenticated;

-- Guardar (o actualizar) una reunión. Sólo service_role (Martina).
create or replace function public.martina_guardar_reunion(p jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_id text := p->>'id';
  v_emails text[];
  v_invitados text[];
  v_equipo text[];
  v_nueva boolean;
begin
  if v_id is null or v_id = '' then return false; end if;
  select coalesce(array_agg(distinct lower(e)), '{}') into v_emails
    from jsonb_array_elements_text(coalesce(p->'emails', '[]')) e where e <> '';
  select coalesce(array_agg(distinct lower(x->>'email')), '{}') into v_invitados
    from jsonb_array_elements(coalesce(p->'invitados', '[]')) x where coalesce(x->>'email', '') <> '';
  select coalesce(array_agg(distinct lower(email)), '{}') into v_equipo from (
    select email from equipo where email is not null and activo
    union select email from usuarios_permitidos where email is not null) q;
  v_nueva := not exists (select 1 from fathom_reuniones where id = v_id);

  insert into fathom_reuniones (id, titulo, inicio, fin, url, share_url, grabo_email, emails, invitados, interna, resumen, transcripcion)
  values (v_id, p->>'titulo', (p->>'inicio')::timestamptz, (p->>'fin')::timestamptz, p->>'url', p->>'share_url',
          lower(p->>'grabo_email'), v_emails, coalesce(p->'invitados', '[]'),
          cardinality(v_invitados) >= 2 and v_invitados <@ v_equipo,
          p->>'resumen', p->>'transcripcion')
  on conflict (id) do update set
    titulo = excluded.titulo, inicio = excluded.inicio, fin = excluded.fin, url = excluded.url,
    share_url = excluded.share_url, grabo_email = excluded.grabo_email, emails = excluded.emails,
    invitados = excluded.invitados, interna = excluded.interna, resumen = excluded.resumen,
    transcripcion = excluded.transcripcion, "actualizadoEn" = now();

  return v_nueva;
end $$;

-- Reuniones internas que todavía no pasaron por el lector de tareas (desde una fecha).
create or replace function public.martina_reuniones_para_tareas(p_desde timestamptz, p_limite int default 5)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'titulo', titulo, 'inicio', inicio, 'share_url', share_url,
    'transcripcion', left(transcripcion, 80000)) order by inicio), '[]'::jsonb)
  from (select * from fathom_reuniones
        where interna and "tareasLeidasEn" is null and inicio >= p_desde and length(coalesce(transcripcion, '')) >= 200
        order by inicio limit least(greatest(p_limite, 1), 20)) q;
$$;

create or replace function public.martina_reunion_tareas_leidas(p_id text)
returns void language sql security definer set search_path = public as $$
  update fathom_reuniones set "tareasLeidasEn" = now() where id = p_id;
$$;

revoke all on function public.martina_guardar_reunion(jsonb) from public, anon, authenticated;
revoke all on function public.martina_reuniones_para_tareas(timestamptz, int) from public, anon, authenticated;
revoke all on function public.martina_reunion_tareas_leidas(text) from public, anon, authenticated;
grant execute on function public.martina_guardar_reunion(jsonb) to service_role;
grant execute on function public.martina_reuniones_para_tareas(timestamptz, int) to service_role;
grant execute on function public.martina_reunion_tareas_leidas(text) to service_role;
