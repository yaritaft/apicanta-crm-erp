-- ==================================================================
-- Los números que están en los grupos de muchos webinars (17/12).
--
-- La lista para el call caller (Formularios) baja a todo el grupo de WhatsApp
-- de un webinar. En el del 16/12 se colaron números del equipo: las cuentas
-- «test», Agustín y otros que están en los grupos de 12 a 38 webinars. Un lead
-- de verdad no entra a 10 talleres distintos, así que un número que está en
-- los grupos de 10 webinars o más se toma como del equipo y no se llama.
--
-- Una fila por teléfono habitual: el teléfono y en cuántos webinars está.
--
-- SEGURIDAD. Trae teléfonos: sólo la lee el servidor con la clave de servicio
-- (api/whatsapp/webinar, que ya exige el área Webinars y no «sólo lo suyo»).
-- Nadie con sesión ni sin sesión la puede leer directo.
--
-- Se puede correr de nuevo sin problema.
-- ==================================================================

create or replace view public.whatsapp_habituales as
select m.telefono, count(distinct g."webinarId")::int as webinars
  from public.whatsapp_miembros m
  join public.whatsapp_grupos g on g.id = m."grupoId"
 where g."webinarId" is not null
 group by m.telefono
having count(distinct g."webinarId") >= 10;

revoke all on public.whatsapp_habituales from public, anon, authenticated;
grant select on public.whatsapp_habituales to service_role;
