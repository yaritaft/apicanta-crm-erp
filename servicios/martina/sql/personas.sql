-- La memoria de Martina en Supabase (Juan, 08/12: «una memoria por persona más armada: cómo trabaja cada uno, su
-- ritmo real», y «que todo quede guardado en la base»). Antes vivía en datos/memoria.json del VPS.
--
-- martina_memoria   lo que Martina aprendió de cada persona (por su id de Slack) y las decisiones del equipo.
-- martina_ritmo     el ritmo real de cada persona, calculado de los datos (no de opiniones):
--                   la actividad en el ERP (días, horario, en qué trabaja) y el tablero (a tiempo, atrasos, ciclo).
-- Cada persona además queda como documento del cerebro (fuente 'persona', sólo dueños) para que Martina la encuentre
-- buscando sin recalcular nada.
--
-- Privado: sólo los dueños lo ven desde la app; Martina escribe con service_role. Aditivo.

create table if not exists public.martina_memoria (
  id        bigserial primary key,
  tipo      text not null check (tipo in ('persona', 'decision', 'leccion')),
  slack_id  text,                       -- persona: a quién se refiere
  email     text,                       -- persona: su mail (si se sabe)
  nombre    text,
  texto     text not null,
  fuente    text,                       -- dónde lo aprendió (canal, reunión, charla)
  quien     text,                       -- decisión: quién la tomó o la dijo
  "creadoEn" timestamptz not null default now()
);
create index if not exists martina_memoria_persona on public.martina_memoria (slack_id, "creadoEn") where tipo = 'persona';
create index if not exists martina_memoria_decision on public.martina_memoria ("creadoEn") where tipo = 'decision';
-- 11/12: «lecciones» = cómo resolvió el equipo algo que Julieta puede repetir (Lili vio que el teléfono de una venta era de
-- otro cliente y le preguntó al closer). Las aprende mirando los canales; sin datos de clientes. La tabla ya existía:
alter table public.martina_memoria drop constraint if exists martina_memoria_tipo_check;
alter table public.martina_memoria add constraint martina_memoria_tipo_check check (tipo in ('persona', 'decision', 'leccion'));

create table if not exists public.martina_ritmo (
  email        text primary key,
  nombre       text,
  ritmo        jsonb not null default '{}',
  resumen      text,
  "calculadoEn" timestamptz not null default now()
);

alter table public.martina_memoria enable row level security;
alter table public.martina_ritmo enable row level security;
drop policy if exists martina_memoria_ver on public.martina_memoria;
create policy martina_memoria_ver on public.martina_memoria for select to authenticated using (public.es_dueno());
drop policy if exists martina_ritmo_ver on public.martina_ritmo;
create policy martina_ritmo_ver on public.martina_ritmo for select to authenticated using (public.es_dueno());
grant select on public.martina_memoria, public.martina_ritmo to authenticated;

-- ---------- escribir / leer (Martina) ----------

-- p = {tipo, slack_id, email, nombre, texto, fuente, quien}. Devuelve false si ya estaba (mismo texto, sin signos).
-- Topes: 150 cosas por persona, 300 decisiones y 200 lecciones (se van las más viejas).
create or replace function public.martina_recordar(p jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_t text := left(btrim(coalesce(p->>'texto', '')), 400); v_tipo text := p->>'tipo'; v_norm text;
begin
  if v_t = '' or v_tipo not in ('persona', 'decision', 'leccion') then return false; end if;
  if v_tipo = 'persona' and coalesce(p->>'slack_id', '') = '' then return false; end if;
  v_norm := btrim(regexp_replace(lower(v_t), '\W+', ' ', 'g'));
  if exists (select 1 from martina_memoria m where m.tipo = v_tipo
             and (v_tipo <> 'persona' or m.slack_id = p->>'slack_id')
             and btrim(regexp_replace(lower(m.texto), '\W+', ' ', 'g')) = v_norm) then return false; end if;
  insert into martina_memoria (tipo, slack_id, email, nombre, texto, fuente, quien, "creadoEn")
  values (v_tipo, nullif(p->>'slack_id', ''), nullif(lower(p->>'email'), ''), nullif(p->>'nombre', ''), v_t,
          nullif(p->>'fuente', ''), nullif(p->>'quien', ''), coalesce(nullif(p->>'en', '')::timestamptz, now()));
  if v_tipo = 'persona' then
    delete from martina_memoria where id in (select id from martina_memoria where tipo = 'persona' and slack_id = p->>'slack_id'
                                             order by "creadoEn" desc offset 150);
    -- el nombre y el mail más nuevos valen para todas las notas de esa persona
    update martina_memoria set nombre = coalesce(nullif(p->>'nombre', ''), nombre), email = coalesce(nullif(lower(p->>'email'), ''), email)
     where tipo = 'persona' and slack_id = p->>'slack_id';
  else
    delete from martina_memoria where id in (select id from martina_memoria where tipo = v_tipo order by "creadoEn" desc
                                             offset case v_tipo when 'leccion' then 200 else 300 end);
  end if;
  return true;
end $$;

create or replace function public.martina_olvidar(p_slack_id text, p_texto text)
returns int language sql security definer set search_path = public as $$
  with b as (delete from martina_memoria m
    where btrim(regexp_replace(lower(m.texto), '\W+', ' ', 'g')) = btrim(regexp_replace(lower(coalesce(p_texto, '')), '\W+', ' ', 'g'))
      and (m.tipo <> 'persona' or m.slack_id = p_slack_id) returning 1)
  select count(*)::int from b;
$$;

-- Todo lo que Martina necesita en memoria al arrancar: notas por persona, decisiones (90 días) y ritmos.
create or replace function public.martina_memoria_leer()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'personas', coalesce((select jsonb_object_agg(slack_id, jsonb_build_object('nombre', nombre, 'email', email, 'hechos', hechos))
      from (select slack_id, max(nombre) nombre, max(email) email,
                   jsonb_agg(jsonb_build_object('t', texto, 'en', "creadoEn", 'fuente', fuente) order by "creadoEn") hechos
            from martina_memoria where tipo = 'persona' group by slack_id) x), '{}'),
    'decisiones', coalesce((select jsonb_agg(jsonb_build_object('t', texto, 'en', "creadoEn", 'quien', quien, 'fuente', fuente) order by "creadoEn")
      from martina_memoria where tipo = 'decision' and "creadoEn" > now() - interval '90 days'), '[]'),
    'lecciones', coalesce((select jsonb_agg(jsonb_build_object('t', texto, 'en', "creadoEn", 'quien', quien, 'fuente', fuente) order by "creadoEn")
      from martina_memoria where tipo = 'leccion'), '[]'),
    'ritmos', coalesce((select jsonb_object_agg(email, jsonb_build_object('nombre', nombre, 'resumen', resumen, 'calculadoEn', "calculadoEn"))
      from martina_ritmo), '{}'));
$$;

-- El horario habitual a partir de cuántos días trabajó en cada hora (24 números, de 0 a 23 h): las horas que pasan el
-- umbral se juntan en tramos (pueden cruzar la medianoche: «de 19 a 4 h»; un hueco de una hora no corta) y se dan los
-- dos tramos más fuertes.
-- Con menos de 10 franjas no dice nada (no alcanza para hablar de un hábito).
create or replace function public.martina_horario(p int[])
returns text language plpgsql immutable as $$
declare umbral int; tramos text[] := '{}'; pesos int[] := '{}'; ini int; peso int; h int; i int; arranque int := null;
  orden int[]; res text := '';
begin
  if p is null or array_length(p, 1) <> 24 or (select sum(x) from unnest(p) x) < 10 then return null; end if;
  umbral := greatest(2, ceil(0.35 * (select max(x) from unnest(p) x)));
  -- un hueco de una sola hora entre dos horas fuertes no corta el tramo (el almuerzo, una reunión)
  p := array(select case when p[g + 1] < umbral and p[(g + 23) % 24 + 1] >= umbral and p[(g + 1) % 24 + 1] >= umbral
                         then umbral else p[g + 1] end from generate_series(0, 23) g order by g);
  -- arrancar el recorrido en una hora que NO pase el umbral, así ningún tramo queda partido en dos
  for h in 0..23 loop if p[h + 1] < umbral then arranque := h; exit; end if; end loop;
  if arranque is null then return 'a toda hora'; end if;
  ini := null; peso := 0;
  for i in 1..24 loop
    h := (arranque + i) % 24;
    if p[h + 1] >= umbral then
      if ini is null then ini := h; peso := 0; end if;
      peso := peso + p[h + 1];
    elsif ini is not null then
      tramos := tramos || format('de %s a %s h', ini, case when h = 0 then 24 else h end); pesos := pesos || peso; ini := null;
    end if;
  end loop;
  select array_agg(n order by pesos[n] desc) into orden from generate_subscripts(pesos, 1) n;
  for i in 1..least(2, coalesce(array_length(orden, 1), 0)) loop
    res := res || case when i > 1 then ' y ' else '' end || tramos[orden[i]];
  end loop;
  return nullif(res, '');
end $$;

-- ---------- el ritmo real ----------
-- Por cada persona del equipo con mail: lo que hizo en el ERP los últimos p_dias y cómo le va con sus tareas.
-- La hora es la de Argentina. Escribe martina_ritmo y el documento del cerebro 'persona:<mail>'. Devuelve cuántas.
create or replace function public.martina_calcular_ritmo(p_dias int default 30)
returns int language plpgsql security definer set search_path = public as $$
declare r record; v_ritmo jsonb; v_res text; v_n int := 0; v_desde timestamptz := now() - make_interval(days => p_dias);
  v_erp record; v_tar record; v_dias text; v_en_que text; v_hechos text; v_horario text;
begin
  for r in
    with gente as (
      select lower(email) email, nombre from usuarios_permitidos where coalesce(email, '') <> ''
      union select lower(email), nombre from equipo where activo and coalesce(email, '') <> ''
    )
    select g.email, max(g.nombre) nombre,
           (select array_agg(distinct e.id) from equipo e where lower(e.email) = g.email) ids,
           array_agg(distinct lower(g.nombre)) filter (where g.nombre is not null) nombres
    from gente g where g.email not like 'test@%' and g.email not like 'admin@%' group by g.email
  loop
    -- ERP: días activos, horario (por franjas día+hora en que trabajó: una importación masiva no pesa), días de la semana, en qué trabaja
    select sum(n)::int acciones, count(distinct d) dias, max(ultima) ultima,
           public.martina_horario((select array_agg(coalesce(c, 0)::int order by x) from generate_series(0, 23) x
             left join (select extract(hour from a2.fecha at time zone 'America/Argentina/Buenos_Aires')::int hh,
                               count(distinct (a2.fecha at time zone 'America/Argentina/Buenos_Aires')::date) c
                        from actividad a2 where a2.fecha >= v_desde and lower(a2.actor) = any (r.nombres) group by 1) hs on hs.hh = x)) horario
      into v_erp
      from (select (a.fecha at time zone 'America/Argentina/Buenos_Aires')::date d,
                   extract(hour from a.fecha at time zone 'America/Argentina/Buenos_Aires')::int h, count(*) n, max(a.fecha) ultima
            from actividad a where a.fecha >= v_desde and lower(a.actor) = any (r.nombres) group by 1, 2) f;
    select string_agg(d, ', ' order by o) into v_dias from (
      select to_char(a.fecha at time zone 'America/Argentina/Buenos_Aires', 'ID')::int o,
             (array['lun','mar','mié','jue','vie','sáb','dom'])[to_char(a.fecha at time zone 'America/Argentina/Buenos_Aires', 'ID')::int] d,
             count(distinct (a.fecha at time zone 'America/Argentina/Buenos_Aires')::date) n
      from actividad a where a.fecha >= v_desde and lower(a.actor) = any (r.nombres) group by 1, 2) s
      where n >= greatest(2, p_dias / 7 / 2);
    v_dias := case v_dias when 'lun, mar, mié, jue, vie, sáb, dom' then 'todos los días' when 'lun, mar, mié, jue, vie' then 'de lunes a viernes'
                          when 'lun, mar, mié, jue, vie, sáb' then 'de lunes a sábado' else v_dias end;
    select string_agg(coalesce((jsonb_build_object('transaccion', 'cobros y pagos', 'sesion', 'llamadas', 'alumno', 'alumnos',
             'lead', 'leads', 'webinar', 'webinars', 'contacto', 'contactos', 'config', 'ajustes', 'venta', 'ventas', 'tarea', 'tareas',
             'gasto', 'gastos'))->>entidad, entidad) || ' (' || n || ')', ', ' order by n desc) into v_en_que from (
      select a.entidad, count(*) n from actividad a where a.fecha >= v_desde and lower(a.actor) = any (r.nombres)
      group by 1 order by 2 desc limit 3) s;

    -- Tablero: abiertas, vencidas, cerradas en el período, a tiempo, atraso y ciclo
    select count(*) filter (where t."cerradaEn" is null) abiertas,
           count(*) filter (where t."cerradaEn" is null and t.fecha ~ '^\d{4}-\d{2}-\d{2}' and left(t.fecha, 10)::date < (now() at time zone 'America/Argentina/Buenos_Aires')::date) vencidas,
           count(*) filter (where t."cerradaEn" >= v_desde) cerradas,
           count(*) filter (where t."cerradaEn" >= v_desde and t.fecha ~ '^\d{4}-\d{2}-\d{2}') con_fecha,
           count(*) filter (where t."cerradaEn" >= v_desde and t.fecha ~ '^\d{4}-\d{2}-\d{2}'
                            and (t."cerradaEn" at time zone 'America/Argentina/Buenos_Aires')::date <= left(t.fecha, 10)::date) a_tiempo,
           round(avg(greatest(0, (t."cerradaEn" at time zone 'America/Argentina/Buenos_Aires')::date - left(t.fecha, 10)::date))
                 filter (where t."cerradaEn" >= v_desde and t.fecha ~ '^\d{4}-\d{2}-\d{2}'), 1) atraso,
           round(avg(extract(epoch from t."cerradaEn" - t."creadoEn") / 86400) filter (where t."cerradaEn" >= v_desde)::numeric, 1) ciclo
      into v_tar
      from tareas t
      where r.ids is not null and exists (select 1 from jsonb_array_elements_text(coalesce(t.responsables, '[]')) x where x = any (r.ids));

    v_ritmo := jsonb_build_object('dias', p_dias,
      'erp', jsonb_build_object('acciones', v_erp.acciones, 'dias_activos', v_erp.dias, 'horario', v_erp.horario,
                                'dias_semana', v_dias, 'en_que', v_en_que, 'ultima', v_erp.ultima),
      'tareas', jsonb_build_object('abiertas', v_tar.abiertas, 'vencidas', v_tar.vencidas, 'cerradas', v_tar.cerradas,
                                   'con_fecha', v_tar.con_fecha, 'a_tiempo', v_tar.a_tiempo, 'atraso_prom_dias', v_tar.atraso,
                                   'ciclo_prom_dias', v_tar.ciclo));
    v_res := concat_ws(' ',
      case when v_erp.acciones > 0 then format('En el ERP: %s de los últimos %s días, %s %s%s%s%s.',
        v_erp.dias, p_dias, v_erp.acciones, case when v_erp.acciones = 1 then 'acción' else 'acciones' end,
        case when v_erp.horario is not null then ', suele trabajar ' || v_erp.horario end,
        case when v_dias is not null then format(' (%s)', v_dias) end,
        case when v_en_que is not null then format('; sobre todo %s', v_en_que) end)
      else format('Sin actividad en el ERP los últimos %s días.', p_dias) end,
      case when v_tar.abiertas + v_tar.cerradas > 0 then format('Tablero: %s %s%s; %s cerradas en el período%s%s.',
        v_tar.abiertas, case when v_tar.abiertas = 1 then 'abierta' else 'abiertas' end, case when v_tar.vencidas > 0 then format(' (%s vencidas)', v_tar.vencidas) end, v_tar.cerradas,
        case when v_tar.con_fecha > 0 then format(', %s de %s a tiempo (%s %%)', v_tar.a_tiempo, v_tar.con_fecha, round(100.0 * v_tar.a_tiempo / v_tar.con_fecha)) end,
        case when v_tar.atraso > 0 then format(', atraso medio %s días', v_tar.atraso) end) end);

    insert into martina_ritmo (email, nombre, ritmo, resumen, "calculadoEn") values (r.email, r.nombre, v_ritmo, v_res, now())
    on conflict (email) do update set nombre = excluded.nombre, ritmo = excluded.ritmo, resumen = excluded.resumen, "calculadoEn" = now();

    -- al cerebro: el ritmo + lo que Martina anotó de esa persona (sólo dueños). Los vectores los pone Martina.
    select string_agg('- ' || texto || ' (' || to_char("creadoEn", 'YYYY-MM-DD') || ')', E'\n' order by "creadoEn") into v_hechos
      from martina_memoria where tipo = 'persona' and lower(email) = r.email;
    perform cerebro_guardar(jsonb_build_object(
      'id', 'persona:' || r.email, 'fuente', 'persona', 'ref', r.email, 'titulo', 'Cómo trabaja ' || coalesce(r.nombre, r.email),
      'fecha', now(), 'areas', jsonb_build_array('__duenos'), 'privado', false, 'emails', '[]'::jsonb,
      'texto', concat_ws(E'\n\n', v_res, case when v_hechos is not null then 'Lo que Martina aprendió:' || E'\n' || v_hechos end),
      'meta', jsonb_build_object('ritmo', v_ritmo),
      'hash', md5(coalesce(v_res, '') || coalesce(v_hechos, '')),
      'trozos', jsonb_build_array(jsonb_build_object('n', 0, 'texto',
        '[Cómo trabaja ' || coalesce(r.nombre, r.email) || E']\n' || concat_ws(E'\n\n', v_res, v_hechos)))));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.martina_recordar(jsonb) from public, anon, authenticated;
revoke all on function public.martina_olvidar(text, text) from public, anon, authenticated;
revoke all on function public.martina_memoria_leer() from public, anon, authenticated;
revoke all on function public.martina_calcular_ritmo(int) from public, anon, authenticated;
grant execute on function public.martina_recordar(jsonb) to service_role;
grant execute on function public.martina_olvidar(text, text) to service_role;
grant execute on function public.martina_memoria_leer() to service_role;
grant execute on function public.martina_calcular_ritmo(int) to service_role;
revoke all on function public.martina_horario(int[]) from public, anon;
