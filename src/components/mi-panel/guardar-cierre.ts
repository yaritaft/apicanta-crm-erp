import { acciones, nucleo } from "@/lib/store";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { testimonioDeLaLlamada, testimonioNormal, type FilaResell } from "@/lib/clientes-cs";
import { resellCerrado, testimonioCerrado, type RespuestaResell } from "@/lib/cierre-resell";

/** Guarda cómo salió una llamada de resell, sobre la fila como está AHORA. Lo del testimonio pasa solo a la ficha del alumno en la base, lo
    cierre quien lo cierre (supabase/resells-testimonio.sql): Mariano y el director no editan alumnos. Si el alumno ya tiene su testimonio y
    esta cuenta lo ve, se cambia también acá, para verlo al instante; uno nuevo lo crea la base. */
export function guardarCierreDeResell(fila: Pick<FilaResell, "resell" | "alumno">, x: RespuestaResell): void {
  const e = nucleo.snapshot();
  const r = (e.resells ?? []).find((y) => y.id === fila.resell.id) ?? fila.resell;
  acciones.guardarResell(resellCerrado(r, x));
  const t0 = fila.alumno ? testimonioDeLaLlamada(e.testimonios ?? [], fila.alumno.id, diaDeNegocio(r.fechaHora)) : undefined;
  const t = t0 ? testimonioCerrado(testimonioNormal(t0), r, x) : null;
  if (t) acciones.guardarTestimonio(t);
}
