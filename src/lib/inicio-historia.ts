import { diaDeNegocio } from "./dia-negocio";
import type { EstadoApp } from "./types";

/* Desde cuándo hay datos: la primera venta, llamada, lead o contacto. Es el principio de «Máximo» en el CRM y la Agenda (Mariano, 30/11: puso
   «Máximo» para encontrar a una clienta de diciembre de 2025 y decía «1 ene – 8 dic», porque arrancaba en la primera LLAMADA; las ventas
   vienen de 2025). */
export function inicioDeLaHistoria(e: Pick<EstadoApp, "sesiones" | "ventas" | "leads" | "contactos">): string | null {
  let primero: string | null = null;
  const mirar = (iso: string | null | undefined) => { if (iso && (!primero || iso < primero)) primero = iso; };
  for (const s of e.sesiones) mirar(s.inicia);
  for (const v of e.ventas) mirar(v.fecha);
  for (const l of e.leads) mirar(l.creadoEn);
  for (const c of e.contactos) mirar(c.creadoEn);
  return primero ? diaDeNegocio(primero) || null : null;
}
