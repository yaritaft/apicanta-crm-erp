-- Follow ups (22/12): el seguimiento de cada llamada de venta que no cerró, con sus pasos, sus fechas y el mensaje de cada paso.
--
-- · follow_ups: un plan por llamada (id = sesiones.id). La situación (lo piensa, la plata, decide con otro…) elige los pasos.
-- · follow_up_toques: los pasos del plan. Cada uno con su día y hora, por dónde va, qué tiene que lograr y el mensaje.
-- · follow_up_criterio: UNA fila con lo que se cambió del criterio desde la app. Vacía = el de lib/follow-ups/criterio.ts.
-- · follow_up_preferencias: lo de cada closer: si sus pasos van solos a su Google Calendar y mensajes suyos de ejemplo.
-- · follow_ups_previa / follow_ups_abierto(): en prueba lo ven sólo las cuentas anotadas (mismo patrón que qc-previa.sql). Los correos
--   se cargan a mano: el repo es público. Vacía = todos los que ven llamadas y ventas.
--
-- Cada closer ve y edita SÓLO lo suyo, aunque tenga «Leads de todos»: seguir a alguien es de quien lo atendió. Los mensajes los
-- escribe Julieta (service role) y el closer los corrige. Aditivo e idempotente.

create table if not exists public.follow_ups_previa (
  email   text primary key,
  "desde" timestamptz not null default now(),
  constraint follow_ups_previa_email check (email = lower(btrim(email)) and email like '%@%')
);
alter table public.follow_ups_previa enable row level security;
revoke all on public.follow_ups_previa from anon, authenticated;

create or replace function public.follow_ups_abierto()
returns boolean language sql stable security definer set search_path = public as $$
  select public.puede_entrar() and (
    not exists (select 1 from public.follow_ups_previa)
    or exists (select 1 from public.follow_ups_previa p where p.email = lower(coalesce(auth.jwt() ->> 'email', '')))
  );
$$;
revoke all on function public.follow_ups_abierto() from public;
grant execute on function public.follow_ups_abierto() to authenticated, service_role;

create table if not exists public.follow_ups (
  id               text primary key,                    -- = sesiones.id
  "sesionId"       text not null,
  closer           text,                                -- sesiones.anfitrion al armarlo
  nombre           text,                                -- el prospecto
  situacion        text not null,                       -- clave de lib/follow-ups/criterio.ts
  "situacionPor"   text,                                -- por qué esa, en una línea
  contexto         jsonb not null default '{}'::jsonb,  -- {dolor, deseo, freno, frase, minuto, decide, pactado, programa}
  estado           text not null default 'activo' check (estado in ('activo','pausado','cerrado')),
  motivo           text,                                -- por qué se cerró o se pausó
  -- Lo que se le pide a Julieta: escribir los mensajes (al armarlo) o volver a escribir los que faltan (con la nota del closer).
  pedido           text check (pedido is null or pedido in ('escribir','reescribir')),
  "notaPedido"     text,
  "escritoCon"     text,                                -- llamada | notas | null (todavía el texto base)
  "enCalendario"   boolean not null default false,
  "versionCriterio" text,
  modelo           text,
  error            text,
  intentos         integer not null default 0,
  "creadoPor"      text,
  "creadoEn"       timestamptz not null default now(),
  "actualizadoEn"  timestamptz not null default now(),
  constraint follow_ups_una_por_llamada check (id = "sesionId")
);
create index if not exists follow_ups_estado_idx on public.follow_ups (estado);
create index if not exists follow_ups_closer_idx on public.follow_ups (closer);

create table if not exists public.follow_up_toques (
  id                text primary key,
  "planId"          text not null references public.follow_ups(id) on delete cascade,
  orden             integer not null,
  "venceEn"         timestamptz not null,
  canal             text not null default 'whatsapp' check (canal in ('whatsapp','audio','llamada')),
  objetivo          text not null default '',           -- qué tiene que lograr
  mensaje           text not null default '',           -- lo que se manda (editable)
  "mensajeOriginal" text,                               -- como lo escribió Julieta: la diferencia es lo que corrigió el closer
  porque            text,                               -- por qué este mensaje para esta persona
  estado            text not null default 'pendiente' check (estado in ('pendiente','hecho','salteado')),
  "hechoEn"         timestamptz,
  respondio         boolean,
  respuesta         text,
  "eventoId"        text,                               -- el evento en el Google Calendar del closer
  "eventoDe"        text,                               -- en el calendario de quién (correo)
  "eventoHuella"    text,                               -- con qué hora y mensaje quedó ese evento: si cambia, se actualiza
  "creadoEn"        timestamptz not null default now(),
  "actualizadoEn"   timestamptz not null default now()
);
create index if not exists follow_up_toques_plan_idx  on public.follow_up_toques ("planId");
create index if not exists follow_up_toques_vence_idx on public.follow_up_toques ("venceEn") where estado = 'pendiente';

create table if not exists public.follow_up_criterio (
  id              text primary key default 'actual' check (id = 'actual'),
  datos           jsonb not null default '{}'::jsonb,
  "actualizadoPor" text,
  "actualizadoEn" timestamptz not null default now()
);

create table if not exists public.follow_up_preferencias (
  email            text primary key check (email = lower(btrim(email))),
  closer           text,                                -- con qué nombre atiende (sesiones.anfitrion)
  "calendarioSolo" boolean not null default false,
  estilo           text,                                -- mensajes suyos que funcionaron, para que Julieta escriba como él
  "actualizadoEn"  timestamptz not null default now()
);

alter table public.follow_ups enable row level security;
alter table public.follow_up_toques enable row level security;
alter table public.follow_up_criterio enable row level security;
alter table public.follow_up_preferencias enable row level security;
revoke all on public.follow_ups, public.follow_up_toques, public.follow_up_criterio, public.follow_up_preferencias from anon, authenticated;
grant select, insert, update on public.follow_ups, public.follow_up_toques, public.follow_up_criterio, public.follow_up_preferencias to authenticated;

drop policy if exists ver_follow_ups on public.follow_ups;
create policy ver_follow_ups on public.follow_ups for select to authenticated using (
  (select public.follow_ups_abierto()) and (select public.ve('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "sesionId" = any((select public.mis_sesiones())::text[])));
drop policy if exists crear_follow_ups on public.follow_ups;
create policy crear_follow_ups on public.follow_ups for insert to authenticated with check (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "sesionId" = any((select public.mis_sesiones())::text[])));
drop policy if exists editar_follow_ups on public.follow_ups;
create policy editar_follow_ups on public.follow_ups for update to authenticated using (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "sesionId" = any((select public.mis_sesiones())::text[])))
with check (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "sesionId" = any((select public.mis_sesiones())::text[])));

-- Los pasos: los de un plan que ve (planId = sesionId, así no hace falta mirar la otra tabla).
drop policy if exists ver_follow_up_toques on public.follow_up_toques;
create policy ver_follow_up_toques on public.follow_up_toques for select to authenticated using (
  (select public.follow_ups_abierto()) and (select public.ve('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "planId" = any((select public.mis_sesiones())::text[])));
drop policy if exists crear_follow_up_toques on public.follow_up_toques;
create policy crear_follow_up_toques on public.follow_up_toques for insert to authenticated with check (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "planId" = any((select public.mis_sesiones())::text[])));
drop policy if exists editar_follow_up_toques on public.follow_up_toques;
create policy editar_follow_up_toques on public.follow_up_toques for update to authenticated using (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "planId" = any((select public.mis_sesiones())::text[])))
with check (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "planId" = any((select public.mis_sesiones())::text[])));

-- Cambiar la situación saca los pasos que faltan y pone otros. Los que ya se mandaron no se borran, y los que tienen evento en el
-- calendario tampoco: quedan salteados para que el calendario los saque.
grant delete on public.follow_up_toques to authenticated;
drop policy if exists sacar_follow_up_toques on public.follow_up_toques;
create policy sacar_follow_up_toques on public.follow_up_toques for delete to authenticated using (
  estado = 'pendiente' and "eventoId" is null
  and (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas'))
  and ((select not public.solo_lo_suyo()) or "planId" = any((select public.mis_sesiones())::text[])));

-- El criterio lo lee quien ve los follow ups; lo cambia quien dirige (edita las llamadas y no es de «sólo lo suyo»).
drop policy if exists ver_follow_up_criterio on public.follow_up_criterio;
create policy ver_follow_up_criterio on public.follow_up_criterio for select to authenticated using (
  (select public.follow_ups_abierto()) and (select public.ve('sesiones')) and (select public.ve('ventas')));
drop policy if exists crear_follow_up_criterio on public.follow_up_criterio;
create policy crear_follow_up_criterio on public.follow_up_criterio for insert to authenticated with check (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas')) and (select not public.solo_lo_suyo()));
drop policy if exists editar_follow_up_criterio on public.follow_up_criterio;
create policy editar_follow_up_criterio on public.follow_up_criterio for update to authenticated using (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas')) and (select not public.solo_lo_suyo()))
with check (
  (select public.follow_ups_abierto()) and (select public.edita('sesiones')) and (select public.ve('ventas')) and (select not public.solo_lo_suyo()));

-- Las preferencias, cada uno las suyas.
drop policy if exists ver_follow_up_preferencias on public.follow_up_preferencias;
create policy ver_follow_up_preferencias on public.follow_up_preferencias for select to authenticated using (
  (select public.follow_ups_abierto()) and email = (select lower(coalesce(auth.jwt() ->> 'email', ''))));
drop policy if exists crear_follow_up_preferencias on public.follow_up_preferencias;
create policy crear_follow_up_preferencias on public.follow_up_preferencias for insert to authenticated with check (
  (select public.follow_ups_abierto()) and email = (select lower(coalesce(auth.jwt() ->> 'email', ''))));
drop policy if exists editar_follow_up_preferencias on public.follow_up_preferencias;
create policy editar_follow_up_preferencias on public.follow_up_preferencias for update to authenticated using (
  (select public.follow_ups_abierto()) and email = (select lower(coalesce(auth.jwt() ->> 'email', ''))))
with check ((select public.follow_ups_abierto()) and email = (select lower(coalesce(auth.jwt() ->> 'email', ''))));

notify pgrst, 'reload schema';

select (select count(*) from public.follow_ups) as planes,
       (select count(*) from public.follow_ups_previa) as en_la_lista,
       (select count(*) from pg_policies where tablename like 'follow_up%') as politicas;
