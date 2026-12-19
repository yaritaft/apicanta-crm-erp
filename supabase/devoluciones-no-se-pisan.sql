-- Una devolución que ya está no se vuelve a crear encima — Apicanta ERP (19/12)
--
-- El 16/12 una pestaña que no tenía los datos cargados trajo los reembolsos de las pasarelas, creyó que todos eran nuevos y los
-- escribió encima de los que ya estaban: devoluciones confirmadas (y descartadas con su motivo) volvieron a «por confirmar», dejaron
-- de restar en meses ya cerrados y la diferencia apareció como ajuste en la liquidación del mes siguiente.
--
-- La app ya no lo hace (store.ts: prepararImportacion y `soloNuevas`); esto lo frena también en la base, para las pestañas que
-- sigan abiertas con la versión anterior y para cualquier camino nuevo. Lo que escribe la app (rol authenticated) no puede:
--   · cambiar la fecha de creación de una devolución: es la marca de que la están creando de nuevo encima;
--   · devolver a «propuesta» una ya confirmada (deshacer un descarte, ignorada → propuesta, sigue andando: conserva su creadoEn).
-- En esos casos la fila queda como estaba, sin error, y la pantalla recibe el valor bueno por Realtime.
--
-- Idempotente: se puede correr de nuevo sin romper nada.

create or replace function public.devoluciones_no_se_pisan() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'authenticated' and (
       new."creadoEn" is distinct from old."creadoEn"
       or (old.estado = 'confirmada' and new.estado = 'propuesta')
     ) then
    return old;
  end if;
  return new;
end $$;

drop trigger if exists devoluciones_no_se_pisan on public.devoluciones;
create trigger devoluciones_no_se_pisan before update on public.devoluciones
  for each row execute function public.devoluciones_no_se_pisan();
