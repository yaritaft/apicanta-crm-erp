-- Las llamadas viejas pasadas por el QC para ver qué separa a las que venden (23/12). Va APARTE de qc_llamadas a propósito: así no
-- entran a los tableros, no se les escribe informe largo y no se publican en Slack. Aditivo.
-- Sólo servidor: RLS prendido y sin políticas. Para frenar la corrida: update qc_historico set estado='pausada' where estado='pendiente'.
create table if not exists public.qc_historico (
  id              text primary key,        -- = grabaciones.id
  "sesionId"      text,
  closer          text,
  fecha           timestamptz,
  "duracionMin"   integer,
  "estadoReal"    text,                    -- lo que cargó el closer; nunca se le muestra al modelo
  grupo           text not null,           -- full | cuotas | downsell | reserva | no_venta
  orden           integer not null,
  estado          text not null default 'pendiente'
                  check (estado in ('pendiente','analizando','listo','error','omitida','pausada')),
  intentos        integer not null default 0,
  error           text,
  nota            numeric(3,1),
  informe         jsonb,
  senales         jsonb,
  segundos        integer,
  "versionPrompt" text,
  "actualizadoEn" timestamptz not null default now()
);
create index if not exists qc_historico_cola_idx on public.qc_historico (estado, orden);
alter table public.qc_historico enable row level security;

-- La cola: intercala una Compra Full, una sin venta y una en cuotas, para que cualquier corte parcial ya sea comparable.
with g as (
  select g.id, s.id sid, s.anfitrion, g.empieza, s."estadoLlamada" el,
    round(extract(epoch from (g."grabadaHasta" - g."grabadaDesde")) / 60)::int dur,
    case when s."estadoLlamada" = 'Compra Full' then 'full'
         when s."estadoLlamada" = 'Compra Cuotas' then 'cuotas'
         when s."estadoLlamada" = 'Compra Downsell' then 'downsell'
         when s."estadoLlamada" = 'Reserva' then 'reserva'
         when s."estadoLlamada" in ('Seguimiento Nutrición','Seguimiento de Pago','NO Calificado','Lead descartado','Califica Downsell') then 'no_venta' end grupo
  from grabaciones g join sesiones s on s.id = g."sesionId"
  where jsonb_typeof(g.transcripcion) = 'array' and jsonb_array_length(g.transcripcion) >= 60
    and not exists (select 1 from qc_llamadas q where q.id = g.id)
), n as (select *, row_number() over (partition by grupo order by md5(id)) rn from g where grupo is not null)
insert into public.qc_historico (id, "sesionId", closer, fecha, "duracionMin", "estadoReal", grupo, orden)
select id, sid, anfitrion, empieza, dur, el, grupo,
  case grupo when 'full' then rn*3 when 'no_venta' then rn*3+1 when 'cuotas' then rn*3+2 else 10000+rn end
from n on conflict (id) do nothing;
