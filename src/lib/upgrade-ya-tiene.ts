import type { ID, Producto, Venta } from "./types";

/* ¿Quien compra «Upgrade AI» ya tiene Hackear AI? (Liliana y Manuel, 22/12: Rafael Landa). Lo usa el aviso del asistente de venta
   (components/ventas/AvisoUpgradeYaTiene.tsx); la base hace la misma cuenta en compra_de_hackear_ai (supabase/meses-de-la-venta-22-12.sql),
   para el closer que no ve la venta anterior. */

export const UPGRADE_A_HACKEAR_AI: ID = "prod_upgrade_ai";
/* Lo que es Hackear AI completo: comprado de entrada, el upgrade ya hecho o un resell de mentoría. Hackear IT no: de ahí se hace el upgrade. */
export const PRODUCTOS_DE_HACKEAR_AI: readonly ID[] = ["prod_hackear_ai", "prod_upgrade_ai", "prod_resell"];
/* Lo que se carga cuando se vende más tiempo de mentoría a quien ya la tiene (con los meses en el paso del valor). */
export const PRODUCTO_PARA_MAS_MESES: ID = "prod_resell";

export interface CompraPrevia { fecha: string; producto: string }

/** La última compra viva de Hackear AI de esa persona (sin contar `excepto`), o null. */
export function compraQueYaLoIncluye(
  ventas: readonly Pick<Venta, "id" | "contactoId" | "productoId" | "estado" | "fecha">[],
  productos: readonly Pick<Producto, "id" | "nombre">[],
  contactoId: ID, excepto?: ID | null,
): CompraPrevia | null {
  const previa = ventas
    .filter((v) => v.contactoId === contactoId && v.id !== excepto && v.estado === "activa" && v.productoId && PRODUCTOS_DE_HACKEAR_AI.includes(v.productoId))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  if (!previa) return null;
  return { fecha: previa.fecha, producto: productos.find((p) => p.id === previa.productoId)?.nombre ?? "Hackear AI" };
}
