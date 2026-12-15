import { fechaLarga, money } from "./format";
import { fechaDePago } from "./gastos";
import { cuentaDeGasto } from "./traspasos";
import type { Gasto, ID } from "./types";

/* ==================================================================
   Retiros del dueño: cuál se parece a uno que ya está cargado.

   Aldana (12/12): cargó el retiro de US$ 50.000 dos veces, una en Financiera ARS y otra en
   Financiera USD, y la tabla de la Caja no mostraba la cuenta ni dejaba borrar. Un retiro grande
   no se repite en dos cuentas con días de diferencia: si hay uno igual, antes de guardar se
   pregunta si es el mismo.
   ================================================================== */

/** Cuántos días de diferencia entre el día del retiro nuevo y uno cargado para que se parezcan. */
export const DIAS_PARA_PARECERSE = 3;

const DIA = 24 * 3600 * 1000;

/** Mismo monto: el centavo no importa, y un 1 % de margen cubre la comisión o un redondeo. */
export const montosParecidos = (a: number, b: number): boolean =>
  Math.abs(a - b) <= Math.max(1, Math.max(Math.abs(a), Math.abs(b)) * 0.01);

/** Los retiros ya cargados que se parecen al que se va a cargar: mismo monto y a pocos días, en
 *  la cuenta que sea (la misma o la otra). `excluirId` es el retiro que se está corrigiendo, para
 *  que no se compare consigo mismo. */
export function retirosParecidos(
  gastos: readonly Gasto[],
  nuevo: { monto: number; fecha: string; excluirId?: ID },
): Gasto[] {
  if (!(nuevo.monto > 0)) return [];
  const t = new Date(nuevo.fecha).getTime();
  if (Number.isNaN(t)) return [];
  return gastos
    .filter((g) =>
      g.grupo === "retiro" && g.id !== nuevo.excluirId
      && montosParecidos(g.monto, nuevo.monto)
      && Math.abs(new Date(fechaDePago(g)).getTime() - t) <= DIAS_PARA_PARECERSE * DIA)
    .sort((a, b) => +new Date(fechaDePago(b)) - +new Date(fechaDePago(a)));
}

/** Nombre de la cuenta de la que salió un retiro, para mostrarlo: la que dice el dato, o lo que se
 *  escribió al cargarlo, o «Sin especificar». */
export function cuentaDelRetiro(g: Gasto, procesadores: readonly { id: ID; nombre: string }[]): string {
  const id = cuentaDeGasto(g, procesadores);
  return (id && procesadores.find((p) => p.id === id)?.nombre) || g.proveedor || "Sin especificar";
}

/** Lo que dice el cartel de «¿Eliminar?» de un retiro. Dos retiros se llaman igual («Retiro de beneficios»): sin el monto, el día y la
 *  cuenta no hay cómo saber cuál se borra, y un retiro no toca el estado de resultados (sólo la caja). */
export function cartelDeBorrarRetiro(g: Gasto, procesadores: readonly { id: ID; nombre: string }[]): { titulo: string; texto: string } {
  return {
    titulo: "¿Eliminar este retiro?",
    texto: `Se borra el retiro de ${money(g.monto, g.moneda, 2)} del ${fechaLarga(fechaDePago(g))} (${cuentaDelRetiro(g, procesadores)}). La plata vuelve a esa cuenta en la caja; el estado de resultados no cambia.`,
  };
}
