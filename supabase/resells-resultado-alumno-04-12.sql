-- Cómo le fue al alumno en la mentoría, en cada llamada de resell (Santi, 04/12: «caso de éxito, no logró resultado, no hizo la
-- mentoría… para analizar eso también»). Vacío: sin cargar. La app lo carga al cerrar la llamada y en la solapa Resell
-- (lib/clientes-cs.ts, RESULTADOS_ALUMNO: misma lista que el CHECK). Aditivo: no toca filas ni funciones existentes.
alter table public.resells add column if not exists "resultadoAlumno" text not null default '';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'resells_resultado_alumno_valido') then
    alter table public.resells add constraint resells_resultado_alumno_valido
      check ("resultadoAlumno" in ('', 'Caso de éxito', 'No logró resultado', 'No hizo la mentoría'));
  end if;
end $$;

notify pgrst, 'reload schema';
