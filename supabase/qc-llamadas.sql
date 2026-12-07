-- QC de llamadas de closers (07/12).
-- Cada grabación de Fathom atada a una llamada de venta se analiza una vez con Claude (lib/qc/). El informe completo queda en `informe`
-- (jsonb) y lo que se cruza en tableros va también en columnas sueltas, para que cualquiera lo consulte con SQL (el Claude de Yari
-- incluido) sin abrir el JSON. Lo escribe sólo el servidor (service role); el equipo lo lee con los mismos permisos que las grabaciones.
-- Aditivo: no toca ninguna tabla existente.

create table if not exists public.qc_llamadas (
  id                text primary key,                 -- = grabaciones.id
  "grabacionId"     text not null,
  "sesionId"        text,
  closer            text,                             -- sesiones.anfitrion al momento del análisis
  prospecto         text,
  fecha             timestamptz,                      -- cuándo fue la llamada
  "duracionMin"     integer,

  estado            text not null default 'pendiente' -- pendiente | analizando | listo | error | omitida
                    check (estado in ('pendiente','analizando','listo','error','omitida')),
  "motivoOmitida"   text,                             -- no era de venta, transcripción corta…
  error             text,
  intentos          integer not null default 0,

  -- Notas 1-10 por etapa (null = no aplica en esta llamada)
  "notaGeneral"       numeric(3,1),
  "notaApertura"      numeric(3,1),
  "notaDescubrimiento" numeric(3,1),
  "notaMeta"          numeric(3,1),
  "notaPresentacion"  numeric(3,1),
  "notaInversion"     numeric(3,1),
  "notaObjeciones"    numeric(3,1),
  "notaCierre"        numeric(3,1),

  -- Cómo terminó, según la transcripción (se compara con lo que cargó el closer en sesiones."estadoLlamada")
  "resultadoSugerido" text,                           -- una de las opciones de Estado de llamada (Compra Full, Compra Cuotas…)
  "resultadoMinuto"   text,                           -- mm:ss en que se definió
  "resultadoDetalle"  text,                           -- «2 pagos con tarjeta de US$ 1.250», en una línea
  pago               jsonb,                           -- {programa, montoTotal, moneda, pagadoEnLlamada, metodo, cuotas}

  objeciones        jsonb not null default '[]'::jsonb, -- [{categoria, cita, minuto, resuelta, siguioMarco, respuesta, mejorRespuesta}]
  "frasesNoCompra"  jsonb not null default '[]'::jsonb, -- frases textuales del prospecto que frenaron la compra
  prioridades       jsonb not null default '[]'::jsonb, -- las 3 cosas a corregir, con la frase sugerida
  "habloCloserPct"  integer,
  resumen           text,                              -- la lectura de 90 segundos
  informe           jsonb,                             -- el informe entero, tal cual lo devolvió el modelo

  modelo            text,
  "versionPrompt"   text,
  "tokensEntrada"   integer,
  "tokensSalida"    integer,
  "costoUsd"        numeric(8,4),
  "slackEnviadoEn"  timestamptz,
  "creadoEn"        timestamptz not null default now(),
  "actualizadoEn"   timestamptz not null default now()
);

create index if not exists qc_llamadas_sesion_idx on public.qc_llamadas ("sesionId");
create index if not exists qc_llamadas_fecha_idx  on public.qc_llamadas (fecha desc);
create index if not exists qc_llamadas_closer_idx on public.qc_llamadas (closer);
create index if not exists qc_llamadas_estado_idx on public.qc_llamadas (estado);

alter table public.qc_llamadas enable row level security;

-- Lo ve quien ve las grabaciones: mismo criterio (si un tipo de cuenta ve sólo lo suyo en grabaciones, ve sólo el QC de sus llamadas).
drop policy if exists ver_qc_llamadas on public.qc_llamadas;
create policy ver_qc_llamadas on public.qc_llamadas for select to authenticated using (
  (select public.ve('sesiones'))
  and ((select not public.solo_lo_suyo_en('grabaciones')) or "sesionId" = any((select public.mis_sesiones())::text[])));
-- Sin insert/update/delete para authenticated: lo escribe el servidor.

-- Una fila por objeción, para contar y cruzar sin desarmar el JSON (vista con los permisos de quien consulta).
create or replace view public.qc_objeciones with (security_invoker = true) as
select q.id as "qcId", q."sesionId", q.closer, q.fecha, q."resultadoSugerido",
       o.ord as orden,
       o.v->>'categoria'   as categoria,
       o.v->>'cita'        as cita,
       o.v->>'minuto'      as minuto,
       o.v->>'resuelta'    as resuelta,          -- si | parcial | no
       (o.v->>'siguioMarco')::boolean as "siguioMarco",
       o.v->>'respuesta'   as respuesta,
       o.v->>'mejorRespuesta' as "mejorRespuesta"
from public.qc_llamadas q
cross join lateral jsonb_array_elements(q.objeciones) with ordinality as o(v, ord)
where q.estado = 'listo';

grant select on public.qc_objeciones to authenticated;

select
  (select count(*) from public.qc_llamadas) as filas,
  (select relrowsecurity from pg_class where oid = 'public.qc_llamadas'::regclass) as rls;
