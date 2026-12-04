import { esEventoDeTestimonio, esLlamadaDeResell } from "./resells";
import { esSesionUnoAUno } from "./llamadas-de-venta";

/* ==================================================================
   Qué clase de llamada es cada una de la agenda: una sola regla para la
   marca de la fila, el filtro Canal de la Agenda y la ficha.

   Santi (04/12): «estaría increíble poner resell y otra de testimonio en el
   canal de llamadas». Hasta hoy la app tenía una sola pregunta, «¿es de
   resell?», y la de testimonio respondía que sí (se carga en la misma fila de
   Resell, lib/resells.ts): la Agenda la marcaba «Resell» y el filtro Canal la
   tiraba a «Otro», con las de Calendly sin canal. Eran tres clases de llamada
   que no son de venta mezcladas en una.

   La de testimonio es la que Customer Success tiene marcada como caso de éxito
   en su fila de Resell (el evento «Testimonio» entra así solo, y un «Próximos
   pasos» también si el alumno tenía uno por grabar; si dicen «no era para
   testimonio», deja de serlo). Sin la fila a la vista (el setter), manda el
   nombre del evento. Puro y sin dependencias: lo usan estados.ts y las
   pantallas.
   ================================================================== */

export type ClaseDeLlamada = "venta" | "resell" | "testimonio" | "1a1";

export const ETIQUETA_CLASE: Record<ClaseDeLlamada, string> = {
  venta: "Venta", resell: "Resell", testimonio: "Testimonio", "1a1": "Sesión 1 a 1",
};

type DeLaAgenda = { tipo?: string | null; titulo?: string | null; utm?: Record<string, string> | null };

/** La clase de una llamada. `fila` es su fila de Resell, si la cuenta la ve (de ahí sale si es caso de éxito). */
export function claseDeLlamada(s: DeLaAgenda, fila?: { casoDeExito?: boolean | null } | null): ClaseDeLlamada {
  if (esSesionUnoAUno(s)) return "1a1";
  if (fila) return fila.casoDeExito ? "testimonio" : "resell";
  if (!esLlamadaDeResell(s)) return "venta";
  return esEventoDeTestimonio(s) ? "testimonio" : "resell";
}
