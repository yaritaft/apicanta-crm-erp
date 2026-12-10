-- ==================================================================
-- Proyectos y tareas — Apicanta ERP (07/12/2026, proyecto Martina)
--
-- El sistema de tareas de Blue OS («Blue Tasks v2»), traído al ERP, más
-- lo que tenía el Gantt de Expansión en Notion y Blue Tasks no:
-- dependencias entre tareas (bloqueada por / bloquea), inicio y fin, y el
-- aviso «ya podés arrancar» cuando termina lo que te frenaba.
--
--   proyectos         departamentos (Marketing, Ventas…) y proyectos con fecha
--                     (un webinar, un lanzamiento), con sus áreas en jsonb.
--   tareas            tareas y subtareas (hasta 3 niveles), responsables,
--                     dependencias, recurrencia, objetivo, privacidad y lo
--                     que propone Martina para aprobar (porAprobar).
--   tarea_comentarios hilos con @menciones.
--   objetivos         por año/trimestre; el «actual» sale de las tareas, de
--                     un KPI en vivo del ERP (kpiId, catálogo de lib/kpis.ts)
--                     o a mano.
--   plantillas        el SOP de cada tipo de proyecto: crear un proyecto
--                     desde una plantilla arma todas sus tareas fechadas.
--   tarea_historial   quién cambió qué; lo escribe la base.
--
-- Quién es quién: el id de `equipo` (mi_miembro_id()). Martina y los
-- procesos del servidor escriben con la clave de servicio (sin RLS).
-- Idempotente: se puede volver a correr. Requiere tipos-cuenta.sql,
-- honorarios.sql (es_dueno) y avisos.sql.
-- ==================================================================

do $$ begin
  if to_regprocedure('public.mi_miembro_id()') is null or to_regprocedure('public.es_dueno()') is null
     or to_regprocedure('public.puede_entrar()') is null or to_regclass('public.avisos') is null then
    raise exception 'Faltan mi_miembro_id(), es_dueno(), puede_entrar() o la tabla avisos: correr antes tipos-cuenta.sql, honorarios.sql y avisos.sql.';
  end if;
end $$;

-- ---------- Tablas ----------

create table if not exists public.proyectos (
  id text primary key,
  slug text not null unique,
  nombre text not null,
  descripcion text not null default '',
  color text not null default '#7c5cff',
  icono text not null default 'folder',
  -- departamento: permanente · proyecto: tiene fecha y termina · personal: el de cada uno, sólo lo ve su dueño
  tipo text not null default 'proyecto' check (tipo in ('departamento', 'proyecto', 'personal')),
  -- [{id, nombre, color}] — las «listas» o sub-proyectos (en Notion eran los tags)
  areas jsonb not null default '[]'::jsonb,
  "plantillaId" text,
  inicio text,
  fin text,
  "duenoId" text,
  miembros jsonb not null default '[]'::jsonb,
  estado text not null default 'activo' check (estado in ('activo', 'pausado', 'terminado', 'archivado')),
  orden double precision not null default 0,
  "creadoEn" timestamptz not null default now(),
  "actualizadoEn" timestamptz not null default now()
);

create table if not exists public.objetivos (
  id text primary key,
  anio integer not null,
  trimestre integer check (trimestre between 1 and 4),
  "proyectoId" text references public.proyectos(id) on delete cascade,
  "areaId" text,
  "responsableId" text,
  nombre text not null,
  -- Definición de cumplido («Definition of done»).
  ddc text not null default '',
  meta numeric,
  unidad text not null default 'numero' check (unidad in ('numero', 'moneda', 'porcentaje', 'multiplo')),
  origen text not null default 'tareas' check (origen in ('tareas', 'kpi', 'manual')),
  "actualManual" numeric,
  -- El id de un KPI del catálogo de la app (lib/kpis.ts: catalogo()).
  "kpiId" text,
  fecha text,
  sentido text not null default 'subir' check (sentido in ('subir', 'bajar')),
  semaforo text check (semaforo in ('on', 'off')),
  estado text not null default 'activo' check (estado in ('activo', 'completado', 'archivado')),
  orden double precision not null default 0,
  "creadoEn" timestamptz not null default now(),
  "actualizadoEn" timestamptz not null default now(),
  constraint objetivos_kpi_con_id check (origen <> 'kpi' or "kpiId" is not null)
);

create table if not exists public.tareas (
  id text primary key,
  "proyectoId" text not null references public.proyectos(id) on delete cascade,
  "areaId" text,
  "madreId" text references public.tareas(id) on delete cascade,
  "objetivoId" text references public.objetivos(id) on delete set null,
  nombre text not null,
  descripcion text not null default '',
  estado text not null default 'sin iniciar'
    check (estado in ('idea', 'sin iniciar', 'en progreso', 'en revisión', 'corregir', 'completada')),
  prioridad text not null default 'low' check (prioridad in ('urgent', 'high', 'normal', 'low')),
  tipo text not null default 'tarea' check (tipo in ('milestone', 'tarea', 'recurrente')),
  -- Días del negocio («2026-12-07»), como texto: no llevan hora.
  inicio text,
  fecha text,
  "cerradaEn" timestamptz,
  responsables jsonb not null default '[]'::jsonb,
  "creadoPor" text,
  privada boolean not null default false,
  acceso jsonb not null default '[]'::jsonb,
  seguidores jsonb not null default '[]'::jsonb,
  -- {miembroId: orden}: las «Prioridades» que cada uno fija arriba de Mis tareas.
  fijadas jsonb not null default '{}'::jsonb,
  -- Ids de las tareas que tienen que terminar antes (Gantt de Expansión).
  "bloqueadaPor" jsonb not null default '[]'::jsonb,
  "estimacionHoras" numeric,
  recurrencia jsonb,
  adjuntos jsonb not null default '[]'::jsonb,
  etiquetas jsonb not null default '[]'::jsonb,
  orden double precision not null default 0,
  origen text not null default 'manual' check (origen in ('manual', 'plantilla', 'audio', 'reunion', 'martina', 'slack')),
  -- Lo que propone Martina (de un audio o una reunión) hasta que alguien lo aprueba.
  "porAprobar" boolean not null default false,
  "propuestaDe" text,
  "creadoEn" timestamptz not null default now(),
  "actualizadoEn" timestamptz not null default now()
);
create index if not exists tareas_proyecto_idx on public.tareas ("proyectoId");
create index if not exists tareas_madre_idx on public.tareas ("madreId") where "madreId" is not null;
create index if not exists tareas_responsables_idx on public.tareas using gin (responsables);
create index if not exists tareas_bloqueada_idx on public.tareas using gin ("bloqueadaPor");

create table if not exists public.tarea_comentarios (
  id text primary key,
  "tareaId" text not null references public.tareas(id) on delete cascade,
  "madreId" text references public.tarea_comentarios(id) on delete cascade,
  "autorId" text,
  autor text not null default '',
  texto text not null default '',
  adjuntos jsonb not null default '[]'::jsonb,
  "creadoEn" timestamptz not null default now(),
  "editadoEn" timestamptz
);
create index if not exists tarea_comentarios_tarea_idx on public.tarea_comentarios ("tareaId", "creadoEn");

create table if not exists public.plantillas (
  id text primary key,
  nombre text not null,
  descripcion text not null default '',
  color text not null default '#7c5cff',
  areas jsonb not null default '[]'::jsonb,
  -- [{clave, nombre, area, dia (desde el inicio; negativo = antes del evento), duracion, responsable (miembroId|puesto), prioridad, descripcion, dependeDe:[clave], madre?: clave}]
  tareas jsonb not null default '[]'::jsonb,
  "creadoEn" timestamptz not null default now(),
  "actualizadoEn" timestamptz not null default now()
);

create table if not exists public.tarea_historial (
  id bigserial primary key,
  "tareaId" text not null references public.tareas(id) on delete cascade,
  "actorId" text,
  campo text not null,
  antes text,
  despues text,
  "creadoEn" timestamptz not null default now()
);
create index if not exists tarea_historial_tarea_idx on public.tarea_historial ("tareaId", "creadoEn");

alter table public.avisos add column if not exists "tareaId" text;

-- ---------- Quién ve qué ----------

-- ¿El que está usando la app ve esta tarea? (security definer: la usan las políticas de comentarios e historial)
create or replace function public.tarea_visible(p_id text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from tareas t
    where t.id = p_id and public.puede_entrar() and (
      public.es_dueno() or not t.privada
      or t."creadoPor" = public.mi_miembro_id()
      or t.responsables ? coalesce(public.mi_miembro_id(), '')
      or t.acceso ? coalesce(public.mi_miembro_id(), '')
      or t.seguidores ? coalesce(public.mi_miembro_id(), '')
    )
  );
$$;
grant execute on function public.tarea_visible(text) to authenticated;

alter table public.proyectos enable row level security;
alter table public.tareas enable row level security;
alter table public.tarea_comentarios enable row level security;
alter table public.objetivos enable row level security;
alter table public.plantillas enable row level security;
alter table public.tarea_historial enable row level security;

drop policy if exists proyectos_ver on public.proyectos;
create policy proyectos_ver on public.proyectos for select to authenticated
  using (public.puede_entrar() and (tipo <> 'personal' or "duenoId" = public.mi_miembro_id() or public.es_dueno()));
drop policy if exists proyectos_escribir on public.proyectos;
create policy proyectos_escribir on public.proyectos for all to authenticated
  using (public.puede_entrar() and (tipo <> 'personal' or "duenoId" = public.mi_miembro_id() or public.es_dueno()))
  with check (public.puede_entrar() and (tipo <> 'personal' or "duenoId" = public.mi_miembro_id() or public.es_dueno()));

drop policy if exists tareas_ver on public.tareas;
create policy tareas_ver on public.tareas for select to authenticated using (
  public.puede_entrar() and (
    public.es_dueno() or not privada
    or "creadoPor" = public.mi_miembro_id()
    or responsables ? coalesce(public.mi_miembro_id(), '')
    or acceso ? coalesce(public.mi_miembro_id(), '')
    or seguidores ? coalesce(public.mi_miembro_id(), '')
  ));
drop policy if exists tareas_alta on public.tareas;
create policy tareas_alta on public.tareas for insert to authenticated with check (public.puede_entrar());
drop policy if exists tareas_editar on public.tareas;
create policy tareas_editar on public.tareas for update to authenticated using (
  public.puede_entrar() and (
    public.es_dueno() or not privada
    or "creadoPor" = public.mi_miembro_id()
    or responsables ? coalesce(public.mi_miembro_id(), '')
    or acceso ? coalesce(public.mi_miembro_id(), '')
    or seguidores ? coalesce(public.mi_miembro_id(), '')
  )) with check (public.puede_entrar());
drop policy if exists tareas_borrar on public.tareas;
create policy tareas_borrar on public.tareas for delete to authenticated using (
  public.puede_entrar() and (
    public.es_dueno() or "creadoPor" = public.mi_miembro_id() or responsables ? coalesce(public.mi_miembro_id(), '')
  ));

drop policy if exists tarea_comentarios_ver on public.tarea_comentarios;
create policy tarea_comentarios_ver on public.tarea_comentarios for select to authenticated using (public.tarea_visible("tareaId"));
drop policy if exists tarea_comentarios_alta on public.tarea_comentarios;
create policy tarea_comentarios_alta on public.tarea_comentarios for insert to authenticated
  with check (public.tarea_visible("tareaId") and ("autorId" = public.mi_miembro_id() or public.es_dueno() or "autorId" is null));
drop policy if exists tarea_comentarios_propios on public.tarea_comentarios;
create policy tarea_comentarios_propios on public.tarea_comentarios for update to authenticated
  using ("autorId" = public.mi_miembro_id() or public.es_dueno()) with check ("autorId" = public.mi_miembro_id() or public.es_dueno());
drop policy if exists tarea_comentarios_borrar on public.tarea_comentarios;
create policy tarea_comentarios_borrar on public.tarea_comentarios for delete to authenticated
  using ("autorId" = public.mi_miembro_id() or public.es_dueno());

drop policy if exists objetivos_todo on public.objetivos;
create policy objetivos_todo on public.objetivos for all to authenticated using (public.puede_entrar()) with check (public.puede_entrar());
drop policy if exists plantillas_todo on public.plantillas;
create policy plantillas_todo on public.plantillas for all to authenticated using (public.puede_entrar()) with check (public.puede_entrar());

drop policy if exists tarea_historial_ver on public.tarea_historial;
create policy tarea_historial_ver on public.tarea_historial for select to authenticated using (public.tarea_visible("tareaId"));
revoke insert, update, delete on public.tarea_historial from authenticated;
grant select on public.tarea_historial to authenticated;
grant select, insert, update, delete on public.proyectos, public.tareas, public.tarea_comentarios, public.objetivos, public.plantillas to authenticated;

-- ---------- Avisos de tareas ----------

-- Un aviso a una persona del equipo (por su id), con clave para no repetirlo.
create or replace function public.avisar_tarea(p_miembro text, p_tipo text, p_titulo text, p_cuerpo text, p_tarea text, p_clave text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare v_email text; v_de text;
begin
  if p_miembro is null or p_miembro = coalesce(public.mi_miembro_id(), '') then return; end if;
  select lower(btrim(email)) into v_email from equipo where id = p_miembro and coalesce(activo, true);
  if coalesce(v_email, '') not like '%@%' then return; end if;
  select nombre into v_de from equipo where id = public.mi_miembro_id();
  insert into avisos (id, para, tipo, titulo, cuerpo, de, "tareaId")
  values ('avt_' || substr(md5(p_clave || ':' || p_miembro), 1, 24), v_email, p_tipo, p_titulo, left(coalesce(p_cuerpo, ''), 400),
          coalesce(v_de, 'Martina'), p_tarea)
  on conflict (id) do nothing;
end;
$$;
revoke all on function public.avisar_tarea(text, text, text, text, text, text) from public, anon, authenticated;

create or replace function public.tareas_antes()
returns trigger
language plpgsql
as $$
begin
  new."actualizadoEn" := now();
  if new.estado = 'completada' and (tg_op = 'INSERT' or old.estado is distinct from 'completada') then
    new."cerradaEn" := coalesce(new."cerradaEn", now());
  elsif new.estado <> 'completada' then
    new."cerradaEn" := null;
  end if;
  -- Responsables sin repetidos, máximo 100 (era 10: ver tareas-horas.sql).
  if jsonb_typeof(new.responsables) = 'array' then
    select coalesce(jsonb_agg(r order by pos), '[]'::jsonb) into new.responsables
    from (select r, min(pos) pos from jsonb_array_elements_text(new.responsables) with ordinality x(r, pos)
          where btrim(r) <> '' group by r order by min(pos) limit 100) s;
  end if;
  return new;
end;
$$;
drop trigger if exists tareas_antes on public.tareas;
create trigger tareas_antes before insert or update on public.tareas for each row execute function public.tareas_antes();

create or replace function public.tareas_despues()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_actor text := public.mi_miembro_id();
  v_resp text;
  v_t record;
  v_quien text;
begin
  -- Historial (sólo lo que importa leer después).
  if tg_op = 'INSERT' then
    insert into tarea_historial ("tareaId", "actorId", campo, despues) values (new.id, v_actor, 'creada', new.nombre);
  else
    if new.estado is distinct from old.estado then
      insert into tarea_historial ("tareaId", "actorId", campo, antes, despues) values (new.id, v_actor, 'estado', old.estado, new.estado); end if;
    if new.fecha is distinct from old.fecha then
      insert into tarea_historial ("tareaId", "actorId", campo, antes, despues) values (new.id, v_actor, 'fecha', old.fecha, new.fecha); end if;
    if new.inicio is distinct from old.inicio then
      insert into tarea_historial ("tareaId", "actorId", campo, antes, despues) values (new.id, v_actor, 'inicio', old.inicio, new.inicio); end if;
    if new.responsables is distinct from old.responsables then
      insert into tarea_historial ("tareaId", "actorId", campo, antes, despues) values (new.id, v_actor, 'responsables', old.responsables::text, new.responsables::text); end if;
    if new.prioridad is distinct from old.prioridad then
      insert into tarea_historial ("tareaId", "actorId", campo, antes, despues) values (new.id, v_actor, 'prioridad', old.prioridad, new.prioridad); end if;
    if new.nombre is distinct from old.nombre then
      insert into tarea_historial ("tareaId", "actorId", campo, antes, despues) values (new.id, v_actor, 'nombre', old.nombre, new.nombre); end if;
    if new."porAprobar" is distinct from old."porAprobar" and not new."porAprobar" then
      insert into tarea_historial ("tareaId", "actorId", campo, antes, despues) values (new.id, v_actor, 'aprobada', null, null); end if;
  end if;

  -- Lo que está por aprobar no avisa a nadie todavía.
  if new."porAprobar" then return new; end if;
  -- Las subtareas que se cierran solas al completar la madre no avisan.
  if pg_trigger_depth() > 1 then return new; end if;

  -- Asignada (o recién aprobada: entonces avisa a todos los responsables).
  for v_resp in select jsonb_array_elements_text(new.responsables) loop
    if tg_op = 'INSERT' or not old.responsables ? v_resp or old."porAprobar" then
      perform public.avisar_tarea(v_resp, 'tarea-asignada', 'Te asignaron una tarea', new.nombre, new.id, 'asig:' || new.id);
    end if;
  end loop;

  -- Mencionado en la descripción.
  if new.descripcion like '%@%' then
    for v_quien in select e.id from equipo e
      where coalesce(e.activo, true) and public.menciona(new.descripcion, e.nombre)
        and (tg_op = 'INSERT' or not public.menciona(old.descripcion, e.nombre)) loop
      perform public.avisar_tarea(v_quien, 'tarea-mencion', 'Te mencionaron en una tarea', new.nombre, new.id, 'mdesc:' || new.id);
    end loop;
  end if;

  if tg_op = 'UPDATE' and new.estado = 'completada' and old.estado <> 'completada' then
    -- Completar la madre cierra sus subtareas.
    update tareas set estado = 'completada' where "madreId" = new.id and estado <> 'completada';
    -- A quien la creó y a quien la sigue.
    if new."creadoPor" is not null and not new.responsables ? new."creadoPor" then
      perform public.avisar_tarea(new."creadoPor", 'tarea-completada', 'Se completó una tarea', new.nombre, new.id, 'comp:' || new.id);
    end if;
    for v_quien in select jsonb_array_elements_text(new.seguidores) loop
      perform public.avisar_tarea(v_quien, 'tarea-completada', 'Se completó una tarea que seguís', new.nombre, new.id, 'comp:' || new.id);
    end loop;
    -- «Ya podés arrancar»: las tareas que esperaban sólo por ésta.
    for v_t in
      select t.id, t.nombre, t.responsables from tareas t
      where t."bloqueadaPor" ? new.id and t.estado <> 'completada' and not t."porAprobar"
        and not exists (select 1 from jsonb_array_elements_text(t."bloqueadaPor") b(id)
                        join tareas o on o.id = b.id where o.estado <> 'completada')
    loop
      for v_resp in select jsonb_array_elements_text(v_t.responsables) loop
        perform public.avisar_tarea(v_resp, 'tarea-desbloqueada', 'Ya podés arrancar', v_t.nombre || ' (terminó «' || new.nombre || '»)', v_t.id, 'desb:' || v_t.id);
      end loop;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function public.tareas_despues() from public, anon, authenticated;
drop trigger if exists tareas_despues on public.tareas;
create trigger tareas_despues after insert or update on public.tareas for each row execute function public.tareas_despues();

create or replace function public.tarea_comentarios_avisan()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare v_t record; v_quien text; v_mencionados text[] := '{}';
begin
  select id, nombre, responsables, seguidores, "creadoPor" into v_t from tareas where id = new."tareaId";
  if new.texto like '%@%' then
    for v_quien in select e.id from equipo e where coalesce(e.activo, true) and public.menciona(new.texto, e.nombre) loop
      v_mencionados := v_mencionados || v_quien;
      perform public.avisar_tarea(v_quien, 'tarea-mencion', coalesce(nullif(new.autor, ''), 'Alguien') || ' te mencionó en «' || v_t.nombre || '»',
        new.texto, v_t.id, 'mcom:' || new.id);
    end loop;
  end if;
  for v_quien in
    select distinct x from (
      select jsonb_array_elements_text(v_t.responsables) x
      union select jsonb_array_elements_text(v_t.seguidores)
      union select v_t."creadoPor") s
    where x is not null and x <> coalesce(new."autorId", '') and not x = any (v_mencionados)
  loop
    perform public.avisar_tarea(v_quien, 'tarea-comentario', coalesce(nullif(new.autor, ''), 'Alguien') || ' comentó en «' || v_t.nombre || '»',
      new.texto, v_t.id, 'com:' || new.id);
  end loop;
  return new;
end;
$$;
revoke all on function public.tarea_comentarios_avisan() from public, anon, authenticated;
drop trigger if exists tarea_comentarios_avisan on public.tarea_comentarios;
create trigger tarea_comentarios_avisan after insert on public.tarea_comentarios for each row execute function public.tarea_comentarios_avisan();

-- ---------- Departamentos de arranque ----------

insert into public.proyectos (id, slug, nombre, tipo, color, icono, orden, areas) values
  ('pry_direccion',   'direccion',   'Dirección',   'departamento', '#7c5cff', 'compass',        1, '[{"id":"general","nombre":"General","color":"#7c5cff"}]'),
  ('pry_marketing',   'marketing',   'Marketing',   'departamento', '#e8590c', 'megaphone',      2, '[{"id":"general","nombre":"General","color":"#e8590c"},{"id":"webinars","nombre":"Webinars","color":"#f08c00"},{"id":"contenido","nombre":"Contenido","color":"#e64980"},{"id":"ads","nombre":"Ads","color":"#d6336c"}]'),
  ('pry_ventas',      'ventas',      'Ventas',      'departamento', '#2f9e44', 'hand-coins',     3, '[{"id":"general","nombre":"General","color":"#2f9e44"}]'),
  ('pry_servicio',    'servicio',    'Servicio',    'departamento', '#1c7ed6', 'graduation-cap', 4, '[{"id":"general","nombre":"General","color":"#1c7ed6"}]'),
  ('pry_operaciones', 'operaciones', 'Operaciones', 'departamento', '#5c7cfa', 'settings',       5, '[{"id":"general","nombre":"General","color":"#5c7cfa"},{"id":"tech","nombre":"Tech & Data","color":"#4263eb"}]'),
  ('pry_finanzas',    'finanzas',    'Finanzas',    'departamento', '#0ca678', 'wallet',         6, '[{"id":"general","nombre":"General","color":"#0ca678"}]')
on conflict (id) do nothing;

-- ---------- En vivo ----------

do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['proyectos', 'tareas', 'tarea_comentarios', 'objetivos', 'plantillas'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
