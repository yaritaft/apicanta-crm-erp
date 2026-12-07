-- QC de llamadas: informe largo y Slack (07/12).
-- `informeLargo`: el informe por secciones estilo Marcos (markdown) que se lee en el panel de la llamada.
-- `slack`: el mensaje ya armado para el canal privado #qc-llamadas ({canal, mensaje, hilo[]} en mrkdwn); lo publica Martina (VPS)
-- y marca "slackEnviadoEn" (ya existía) y "slackTs". Si falla no marca nada y reintenta en la vuelta siguiente.
-- Aditivo: sólo columnas nuevas.

alter table public.qc_llamadas add column if not exists "informeLargo"       text;
alter table public.qc_llamadas add column if not exists "informeLargoEn"     timestamptz;
alter table public.qc_llamadas add column if not exists "versionInforme"     text;
alter table public.qc_llamadas add column if not exists "costoInformeUsd"    numeric(8,4);
alter table public.qc_llamadas add column if not exists slack               jsonb;
alter table public.qc_llamadas add column if not exists "slackEnviadoEn"     timestamptz;
alter table public.qc_llamadas add column if not exists "slackTs"            text;

-- Lo que Martina tiene que mandar: armado y sin enviar.
create index if not exists qc_llamadas_slack_pend_idx on public.qc_llamadas ("actualizadoEn") where slack is not null and "slackEnviadoEn" is null;

select count(*) filter (where "informeLargo" is not null) as con_informe, count(*) as filas from public.qc_llamadas;

-- Intentos del informe largo (reintenta hasta 3 si falla, como el análisis corto).
alter table public.qc_llamadas add column if not exists "intentosInforme" integer not null default 0;
alter table public.qc_llamadas add column if not exists "errorInforme"    text;
