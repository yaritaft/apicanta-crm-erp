-- ============================================================================
-- Quién ve cada tarea (Manu, 11/12: «las tareas que yo agrego y que son mías, ¿las puede ver todo el
-- mundo? La del pony la ve Aldana»).
--
-- Antes: una tarea sin «privada» la veía TODO el equipo, y nadie la marcaba (ni la app ni Julieta), así
-- que todo era público. Ahora nadie ve lo que no le toca por defecto:
--   - los dueños, todo;
--   - quien participa: la creó, es responsable, tiene acceso o la sigue;
--   - los miembros del proyecto (proyectos.miembros o su dueño), salvo que la tarea sea privada.
-- La misma regla vive en la app: src/lib/tareas/tipos.ts → veLaTarea.
-- Los comentarios, el historial y los archivos (bucket tareas) ya dependen de tarea_visible / tareas_ver,
-- así que heredan la regla.
--
-- Idempotente (create or replace / drop policy if exists). No cambia datos.
-- ============================================================================

-- ¿El que está usando la app es del proyecto? (security definer: no depende de lo que deje ver proyectos)
create or replace function public.es_del_proyecto(p_proyecto text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.mi_miembro_id(), '') <> '' and exists (
    select 1 from proyectos p
    where p.id = p_proyecto
      and (p."duenoId" = public.mi_miembro_id() or p.miembros ? public.mi_miembro_id())
  );
$$;
grant execute on function public.es_del_proyecto(text) to authenticated;

-- La regla, en un solo lugar.
create or replace function public.ve_la_tarea(
  p_privada boolean, p_creado text, p_responsables jsonb, p_acceso jsonb, p_seguidores jsonb, p_proyecto text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.puede_entrar() and (
    public.es_dueno()
    or (coalesce(public.mi_miembro_id(), '') <> '' and (
         p_creado = public.mi_miembro_id()
      or coalesce(p_responsables, '[]'::jsonb) ? public.mi_miembro_id()
      or coalesce(p_acceso, '[]'::jsonb) ? public.mi_miembro_id()
      or coalesce(p_seguidores, '[]'::jsonb) ? public.mi_miembro_id()))
    or (not coalesce(p_privada, false) and public.es_del_proyecto(p_proyecto))
  );
$$;
grant execute on function public.ve_la_tarea(boolean, text, jsonb, jsonb, jsonb, text) to authenticated;

create or replace function public.tarea_visible(p_id text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from tareas t
    where t.id = p_id
      and public.ve_la_tarea(t.privada, t."creadoPor", t.responsables, t.acceso, t.seguidores, t."proyectoId")
  );
$$;
grant execute on function public.tarea_visible(text) to authenticated;

drop policy if exists tareas_ver on public.tareas;
create policy tareas_ver on public.tareas for select to authenticated using (
  public.ve_la_tarea(privada, "creadoPor", responsables, acceso, seguidores, "proyectoId"));

drop policy if exists tareas_editar on public.tareas;
create policy tareas_editar on public.tareas for update to authenticated using (
  public.ve_la_tarea(privada, "creadoPor", responsables, acceso, seguidores, "proyectoId")
) with check (public.puede_entrar());
