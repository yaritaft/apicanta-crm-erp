-- =====================================================================
-- Una agenda con otro mail del alumno llega a su ficha y a su testimonio (17/12, Lili).
--
-- Un alumno agendó su testimonio con un mail que no era el de su ficha. La agenda entró, pero suelta: el resell quedó sin
-- alumno y el testimonio de la ficha siguió «Pendiente de agendar». Lili sumó el mail en «Otros mails» y tampoco: nada
-- volvía a mirar las agendas que ya estaban.
--
-- 1. Sumar un mail en «Otros mails» ata al alumno los resells sueltos con ese mail (como ya pasaba al cambiar el mail
--    principal: alumnos_atar_resells).
-- 2. Un resell de testimonio que recién se ata a su alumno escribe la llamada en su testimonio, igual que si hubiera
--    entrado atado (resell_agenda_a_testimonio no se disparaba al cambiar sólo el alumno).
--
-- 3. Una vez: los resells sueltos cuyo alumno ya se conoce se atan.
--
-- Idempotente: se puede correr de nuevo.
-- =====================================================================

create or replace function public.seguimiento_atar_resells()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  /* Nunca frena guardar la ficha. */
  begin
    update public.resells r set "alumnoId" = new."alumnoId"
    where r."alumnoId" is null
      and lower(btrim(coalesce(r.email, ''))) in (
        select lower(btrim(m))
        from jsonb_array_elements_text(case when jsonb_typeof(new."otrosMails") = 'array' then new."otrosMails" else '[]'::jsonb end) m
        where btrim(m) <> '')
      and public.alumno_de_resell(r.email, r."sesionId", null) = new."alumnoId";
  exception when others then
    raise warning 'seguimiento_atar_resells (%): %', new."alumnoId", sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists seguimiento_atar_resells on public.seguimiento_alumnos;
create trigger seguimiento_atar_resells after insert or update of "otrosMails" on public.seguimiento_alumnos
  for each row execute function public.seguimiento_atar_resells();

-- La misma función que corre al agendar: con el alumno ya puesto, deja «Llamada agendada» en su testimonio (sólo si el
-- testimonio estaba por agendar, la llamada no pasó y es de testimonio; si no, no hace nada).
drop trigger if exists resells_atado_a_testimonio on public.resells;
create trigger resells_atado_a_testimonio after update of "alumnoId" on public.resells
  for each row when (old."alumnoId" is null and new."alumnoId" is not null)
  execute function public.resell_agenda_a_testimonio();

-- Una sola vez (y sin efecto si se repite): los resells sueltos cuyo alumno ya se conoce (al 17/12 eran 5: el testimonio que
-- avisó Lili y 4 llamadas viejas de octubre). Pasan por los mismos disparadores.
update public.resells r set "alumnoId" = public.alumno_de_resell(r.email, r."sesionId", null)
where r."alumnoId" is null and public.alumno_de_resell(r.email, r."sesionId", null) is not null;
