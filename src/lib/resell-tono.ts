import { sinTildes } from "./crm";

/* El color de un estado de resell, aparte de la pantalla que lo pinta: lo usan la tabla de Resell (components/cs/pastillas.tsx) y el estado
   de la llamada en la Agenda, la ficha y Webinars (lib/estados.ts). */

export type TonoDeResell = "ok" | "aviso" | "malo" | "neutra";

/** El color de un estado de resell (Lili, 19/11: «se me marean los colores»). Una sola regla: Upgrade (y Renueva) en verde, lo que sale del
    programa (Outbording, no quiere renovar o grabar) en rojo y todo lo demás —2da Agenda, Seguimiento, Alumno activo, Reservó, Garantía…— en amarillo. */
export function tonoDeResell(valor: string): TonoDeResell {
  const t = sinTildes(valor).trim();
  if (!t) return "neutra";
  if (/(outbo+a?rding|no quiere|no quiso|no renueva)/.test(t)) return "malo";
  if (/(upgrade|^renueva$)/.test(t)) return "ok";
  return "aviso";
}
