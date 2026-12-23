import React from "react";
import { GraduationCap, Repeat2, Video } from "lucide-react";
import { Badge } from "@/components/ui/ui";
import { claseDeLlamada, type ClaseDeLlamada } from "@/lib/clase-de-llamada";
import type { Sesion } from "@/lib/types";

/* La marca de una llamada de resell (la que se agenda con un alumno para renovar: eventos «auditoría», «resell» o «próximos pasos», o
   utm_source Resell). Donde se mezclan con las de venta (la Agenda, la ficha de la persona) se distinguen de un vistazo; en Mis llamadas
   y el CRM tienen su propia solapa, Resell (Mariano, 19/10). */
/* La de testimonio lleva su propia marca (Santi, 04/12): se graba el testimonio y también se ofrece renovar, así que tiene los dos
   estados, pero no es un resell a secas. `clase` viene de estadoVisible (mira si Customer Success la marcó caso de éxito); sin ella, se
   decide por el nombre del evento. */
export function BadgeResell({ s, clase }: { s?: Pick<Sesion, "tipo" | "titulo" | "utm">; clase?: ClaseDeLlamada }) {
  const c = clase ?? (s ? claseDeLlamada(s) : "venta");
  /* La sesión 1 a 1 con el mentor (Yari, Nahuel…) tampoco es una llamada de venta: es un bono del contrato y queda en la ficha del alumno
     (Lili, 26/11; lib/llamadas-de-venta.ts). */
  if (c === "1a1") {
    return (
      <span title="Sesión 1 a 1 con el mentor: es un bono del contrato, queda en la ficha del alumno (Servicio → Bonos) y no cuenta como llamada de venta">
        <Badge variante="info" icono={<GraduationCap size={12} aria-hidden />}>1 a 1</Badge>
      </span>
    );
  }
  if (c === "testimonio") {
    return (
      <span title="Llamada de testimonio: el alumno graba su testimonio y se le ofrece renovar. Lleva si grabó y el estado de la llamada; se carga al cerrar el día o en la solapa Resell">
        <Badge variante="brand" icono={<Video size={12} aria-hidden />}>Testimonio</Badge>
      </span>
    );
  }
  if (c !== "resell") return null;
  return (
    <span title="Llamada de resell: se carga al cerrar el día o en la solapa Resell de Mis llamadas y el CRM">
      <Badge variante="info" icono={<Repeat2 size={12} aria-hidden />}>Resell</Badge>
    </span>
  );
}
