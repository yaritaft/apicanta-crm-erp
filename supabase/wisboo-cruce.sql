-- ==================================================================
-- Cruce con Wisboo (Liliana, 30/11/2026)
--
--   «434 alumnos activos en la app y 540 en Wisboo: hay 106 que no están
--    registrados en la app. Quería un listado, e incorporarlos a nuestra base
--    para unificar la información y no dejar alumnos sin seguimiento.»
--
-- Dos tablas que sólo lee y escribe el servidor (la clave de servicio):
--   · wisboo_cruce: la última lectura de Wisboo (cuentas y accesos), de a quién
--     ya se avisó. Una sola fila.
--   · wisboo_decisiones: las cuentas que el equipo marcó que no son un alumno
--     (una cuenta del equipo, una prueba), para que no vuelvan a aparecer.
-- Quién las ve lo decide la ruta /api/wisboo/cruce (quien ve Alumnos); acá no
-- tienen políticas: nadie las lee directo. Se puede volver a correr.
-- Para deshacerlo: drop table public.wisboo_cruce, public.wisboo_decisiones;
-- ==================================================================

create table if not exists public.wisboo_cruce (
  id int primary key default 1 check (id = 1),
  "hechoEn" timestamptz not null default now(),
  "hechoPor" text not null default '',
  datos jsonb not null default '{}'::jsonb,
  -- Las cuentas sin ficha de las que ya se avisó a Servicio (los avisos son de las nuevas).
  avisados jsonb not null default '[]'::jsonb
);

create table if not exists public.wisboo_decisiones (
  "usuarioId" text primary key,
  decision text not null check (decision in ('no-es-alumno')),
  nota text not null default '',
  quien text not null default '',
  en timestamptz not null default now()
);

alter table public.wisboo_cruce enable row level security;
alter table public.wisboo_decisiones enable row level security;
revoke all on public.wisboo_cruce, public.wisboo_decisiones from public, anon, authenticated;
grant select, insert, update, delete on public.wisboo_cruce, public.wisboo_decisiones to service_role;
