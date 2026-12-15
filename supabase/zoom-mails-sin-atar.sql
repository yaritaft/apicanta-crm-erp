-- ==================================================================
-- Mails de Zoom que no son de un alumno — Apicanta ERP (Liliana, 10/12 y 15/12).
--
-- Zoom dice con qué mail entró cada uno a las clases. Los que no están en la ficha de ningún alumno (ni en sus «Otros mails») se ven en
-- Alumnos → Sesiones Zoom → «Sin atar»: se atan a su alumno con un toque, o se marcan «no es un alumno» (el equipo, un invitado). Esta
-- tabla guarda sólo esos «no es un alumno», para que no vuelvan a aparecer.
--
-- Sin políticas: la lee y la escribe sólo el servidor (/api/zoom/sin-atar), que pide ver o editar Alumnos. Idempotente.
-- Para deshacerlo: drop table public.zoom_mails_ignorados;
-- ==================================================================

do $$ begin
  if to_regclass('public.asistencias_zoom') is null then
    raise exception 'Falta la tabla asistencias_zoom (supabase/asistencias-zoom.sql).';
  end if;
end $$;

create table if not exists public.zoom_mails_ignorados (
  email text primary key,
  nota  text not null default '',
  quien text not null default '',
  en    timestamptz not null default now()
);

alter table public.zoom_mails_ignorados enable row level security;
revoke all on public.zoom_mails_ignorados from public, anon, authenticated;
grant select, insert, update, delete on public.zoom_mails_ignorados to service_role;
