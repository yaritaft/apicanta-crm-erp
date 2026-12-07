-- Documentación en prueba (07/12): mientras no esté lista, la ven sólo las cuentas anotadas acá.
--
-- · wiki_previa: los correos que la ven. Vacía = abierta para todo el que entra (lo de wiki.sql de siempre).
--   Los correos se cargan aparte, a mano (el repo es público: acá no va ninguno).
-- · wiki_abierta(): ¿quien llama la ve? La app la usa para mostrar u ocultar el menú y la pantalla.
-- · wiki_ve() y wiki_edita() suman esa condición, así que la base esconde todo (secciones, documentos, PDFs e imágenes,
--   cuyas políticas pasan por las tablas) a quien no está en la lista, aunque sea dueño.
--
-- Para abrirla a todos: delete from public.wiki_previa;
-- Idempotente: se puede correr de nuevo.

create table if not exists public.wiki_previa (
  email     text primary key,
  "desde"   timestamptz not null default now(),
  constraint wiki_previa_email check (email = lower(btrim(email)) and email like '%@%')
);
alter table public.wiki_previa enable row level security;
revoke all on public.wiki_previa from anon, authenticated;

create or replace function public.wiki_abierta()
returns boolean language sql stable security definer set search_path = public as $$
  select public.puede_entrar() and (
    not exists (select 1 from public.wiki_previa)
    or exists (select 1 from public.wiki_previa w where w.email = lower(coalesce(auth.jwt() ->> 'email', '')))
  );
$$;

create or replace function public.wiki_ve(p_areas text[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.puede_entrar() and public.wiki_abierta() and (
    p_areas is null or cardinality(p_areas) = 0 or public.es_dueno()
    or coalesce((
      select exists (select 1 from jsonb_each_text(public.areas_con_extra(t.areas, u."areasExtra")) a
                     where a.value in ('ver', 'editar') and a.key = any(p_areas))
      from public.usuarios_permitidos u join public.tipos_cuenta t on t.id = u.rol
      where lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      limit 1), false)
  );
$$;

create or replace function public.wiki_edita()
returns boolean language sql stable security definer set search_path = public as $$
  select public.puede_entrar() and public.wiki_abierta() and (public.es_dueno() or public.edita('ajustes'));
$$;

revoke all on function public.wiki_abierta() from public;
grant execute on function public.wiki_abierta() to authenticated, service_role;
