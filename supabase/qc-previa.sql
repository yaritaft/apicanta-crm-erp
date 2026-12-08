-- QC de llamadas en prueba (08/12): mientras tanto lo ven sólo las cuentas anotadas acá (mismo patrón que wiki-previa.sql).
--
-- · qc_previa: los correos que lo ven. Vacía = lo de qc-llamadas.sql de siempre (quien ve las grabaciones).
--   Los correos se cargan aparte, a mano (el repo es público: acá no va ninguno).
-- · qc_abierto(): ¿quien llama lo ve? La app lo usa para mostrar u ocultar el menú y la pantalla.
-- · La política de qc_llamadas suma esa condición, así que la base no le da nada a quien no está en la lista, aunque sea dueño.
--   qc_objeciones es security_invoker: hereda la política. Martina usa service_role (sin RLS): sigue publicando en Slack.
--
-- Para abrirlo a todos: delete from public.qc_previa;
-- Idempotente: se puede correr de nuevo.

create table if not exists public.qc_previa (
  email     text primary key,
  "desde"   timestamptz not null default now(),
  constraint qc_previa_email check (email = lower(btrim(email)) and email like '%@%')
);
alter table public.qc_previa enable row level security;
revoke all on public.qc_previa from anon, authenticated;

create or replace function public.qc_abierto()
returns boolean language sql stable security definer set search_path = public as $$
  select public.puede_entrar() and (
    not exists (select 1 from public.qc_previa)
    or exists (select 1 from public.qc_previa q where q.email = lower(coalesce(auth.jwt() ->> 'email', '')))
  );
$$;
revoke all on function public.qc_abierto() from public;
grant execute on function public.qc_abierto() to authenticated, service_role;

drop policy if exists ver_qc_llamadas on public.qc_llamadas;
create policy ver_qc_llamadas on public.qc_llamadas for select to authenticated using (
  (select public.qc_abierto())
  and (select public.ve('sesiones'))
  and ((select not public.solo_lo_suyo_en('grabaciones')) or "sesionId" = any((select public.mis_sesiones())::text[])));

select (select count(*) from public.qc_previa) as en_la_lista;
