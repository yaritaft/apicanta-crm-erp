/* El QC de cada llamada, por id de llamada, para leerlo fuera de React (las columnas del CRM, lib/crm-tabla.ts). Módulo puro:
   lo llena lib/qc/cliente.ts cuando trae los análisis; las pruebas lo pueden llenar a mano. */
import type { QcLlamada } from "./prompt";

let porSesion = new Map<string, QcLlamada>();
export function ponerIndiceQc(m: Map<string, QcLlamada>) { porSesion = m; }
export function qcDeSesion(sesionId: string): QcLlamada | undefined { return porSesion.get(sesionId); }

/* El tramo de la nota general, para filtrar la columna QC como un Excel. */
export function tramoQc(sesionId: string): string {
  const q = porSesion.get(sesionId);
  if (!q) return "Sin QC";
  if (q.estado === "omitida") return "No analizada";
  if (q.estado !== "listo" || typeof q.notaGeneral !== "number") return "En análisis";
  if (q.notaGeneral >= 7.75) return "8 a 10";
  if (q.notaGeneral >= 5.75) return "6 a 7";
  if (q.notaGeneral >= 3.75) return "4 a 5";
  return "1 a 3";
}
