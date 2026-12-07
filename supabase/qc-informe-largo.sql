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


-- Intentos del informe largo (reintenta hasta 3 si falla, como el análisis corto).
alter table public.qc_llamadas add column if not exists "intentosInforme" integer not null default 0;
alter table public.qc_llamadas add column if not exists "errorInforme"    text;

-- Martina (VPS) publica en Slack por RPC, sin acceso general a qc_llamadas: trae lo pendiente y marca lo enviado.
-- Sólo service_role (la usa Martina para pedir sesiones); nadie más puede ejecutarlas.
create or replace function public.martina_qc_pendientes(p_limite int default 5)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'slack', q.slack) order by q.orden), '[]'::jsonb)
  from (select id, slack, coalesce("informeLargoEn", "creadoEn") as orden from qc_llamadas
        where slack is not null and "slackEnviadoEn" is null
        order by coalesce("informeLargoEn", "creadoEn") limit least(greatest(p_limite, 1), 20)) q;
$$;

create or replace function public.martina_qc_enviado(p_id text, p_ts text)
returns void language sql security definer set search_path = public as $$
  update qc_llamadas set "slackEnviadoEn" = now(), "slackTs" = p_ts where id = p_id;
$$;

revoke all on function public.martina_qc_pendientes(int) from public, anon, authenticated;
revoke all on function public.martina_qc_enviado(text, text) from public, anon, authenticated;
grant execute on function public.martina_qc_pendientes(int) to service_role;
grant execute on function public.martina_qc_enviado(text, text) to service_role;

select jsonb_array_length(public.martina_qc_pendientes(5)) as pendientes;
