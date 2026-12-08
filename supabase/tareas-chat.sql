-- Los comentarios de las tareas son el mismo chat de la ficha (components/ficha/ChatEquipo.tsx):
-- reacciones con emoji, «Responder» que cita y el mail de quien escribe (para su foto y los tildes).
-- Aditivo: columnas nuevas con valor por defecto, una política de UPDATE para reaccionar y un guardián.
alter table public.tarea_comentarios add column if not exists reacciones jsonb not null default '[]'::jsonb;
alter table public.tarea_comentarios add column if not exists "citaA" text;
alter table public.tarea_comentarios add column if not exists "autorEmail" text;

-- Cualquiera que ve la tarea puede reaccionar a un comentario…
drop policy if exists tarea_comentarios_reaccionar on public.tarea_comentarios;
create policy tarea_comentarios_reaccionar on public.tarea_comentarios for update
  using (public.tarea_visible("tareaId")) with check (public.tarea_visible("tareaId"));

-- …pero sólo el autor (o un dueño) cambia el resto del comentario.
create or replace function public.tarea_comentarios_solo_reacciones() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or old."autorId" = public.mi_miembro_id() or public.es_dueno() then
    return new;
  end if;
  if (to_jsonb(new) - 'reacciones') is distinct from (to_jsonb(old) - 'reacciones') then
    raise exception 'Sólo quien escribió el comentario puede cambiarlo; los demás pueden reaccionar.';
  end if;
  return new;
end $$;
drop trigger if exists tarea_comentarios_solo_reacciones on public.tarea_comentarios;
create trigger tarea_comentarios_solo_reacciones before update on public.tarea_comentarios
  for each row execute function public.tarea_comentarios_solo_reacciones();
