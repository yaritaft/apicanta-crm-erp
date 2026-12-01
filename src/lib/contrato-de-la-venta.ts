import { plantillaDelContrato, programaDeProducto, type Programa } from "./programas";
import type { Cuota, ID } from "./types";

/* ==================================================================
   Qué contrato le corresponde a una venta (Manuel, 01/12: Alan Vargas).

   Valentín cargó una reserva de US$ 62,50 del Downsell Plus+. Ese programa no tenía contrato de reserva, y el cartel decía «elegí la
   reserva de otro programa»: eligió «Hackear AI» a secas y salió el contrato COMPLETO de Hackear AI por «Un pago único de 62,50 USD».
   Lo firmó, y con ese contrato se le dieron los 11 accesos de Hackear AI.

   Dos reglas, las mismas en la pantalla y en el servidor (la pantalla no las ofrece, el servidor no las deja pasar):
   1. El contrato es del programa que se vendió.
   2. Si lo único de la venta es la reserva, el contrato es el de la reserva.
   ================================================================== */

type CuotaDeVenta = Pick<Cuota, "monto" | "esReserva"> & Partial<Pick<Cuota, "estado">>;

/** ¿La venta es sólo la reserva? No cuentan las cuotas canceladas ni las de monto 0. Si lo que se cargó como «reserva» ya cubre el precio de
    lista, es el pago entero mal rotulado (Leonardo Beltrán, 27/11) y no una reserva. */
export function ventaDeSoloReserva(cuotas: readonly CuotaDeVenta[], precioLista?: number | null): boolean {
  const vivas = cuotas.filter((c) => c.estado !== "cancelada" && Number(c.monto) > 0);
  if (vivas.length === 0 || !vivas.every((c) => c.esReserva)) return false;
  const total = vivas.reduce((n, c) => n + Number(c.monto), 0);
  return !(precioLista && precioLista > 0 && total >= precioLista - 0.009);
}

/** ¿Ese programa sirve para una venta de ese servicio? El de la venta, siempre; uno sin servicios propios (Principals Mastermind), también.
    Una venta de un servicio sin programa puede llevar cualquiera. */
export function programaSirveParaLaVenta(programa: Pick<Programa, "id" | "productos">, deLaVenta: Pick<Programa, "id"> | null | undefined): boolean {
  return !deLaVenta || programa.id === deLaVenta.id || programa.productos.length === 0;
}

/** Los contratos que se ofrecen: los del programa que se vendió (todos, si el servicio no tiene programa) y, si la venta es sólo la reserva,
    nada más que el de la reserva. El de la reserva sin plantilla se muestra igual, dicho así, para que no parezca que hay que elegir otro. */
export const SUFIJO_RESERVA = "::reserva";
export function contratosParaLaVenta(programas: readonly Programa[], deLaVenta: Programa | null | undefined, soloReserva: boolean): { valor: string; texto: string }[] {
  const sirven = programas.filter((p) => p.activo && programaSirveParaLaVenta(p, deLaVenta));
  const deReserva = sirven.flatMap((p) => plantillaDelContrato(p, true).id
    ? [{ valor: `${p.id}${SUFIJO_RESERVA}`, texto: `${p.nombre} — sólo la reserva` }]
    : soloReserva && p.id === deLaVenta?.id ? [{ valor: `${p.id}${SUFIJO_RESERVA}`, texto: `${p.nombre} — sólo la reserva (falta el contrato)` }] : []);
  if (soloReserva) return deReserva;
  return [...sirven.filter((p) => plantillaDelContrato(p, false).id).map((p) => ({ valor: p.id, texto: p.nombre })), ...deReserva];
}

export interface PedidoParaLaVenta {
  programas: readonly Programa[];
  programa: Programa;
  productoId: ID | null | undefined;
  reserva: boolean;
  cuotas: readonly CuotaDeVenta[];
  precioLista?: number | null;
}

/** Por qué ese contrato no puede salir para esa venta, o null si está bien. */
export function frenoDelContrato(p: PedidoParaLaVenta): { motivo: "programa" | "reserva"; texto: string } | null {
  const deLaVenta = programaDeProducto([...p.programas], p.productoId);
  if (!programaSirveParaLaVenta(p.programa, deLaVenta)) {
    return {
      motivo: "programa",
      texto: `La venta es de ${deLaVenta!.nombre} y el contrato elegido es el de ${p.programa.nombre}: tienen que ser del mismo programa. Si el servicio está mal cargado, corregilo en la venta y mandalo de nuevo.`,
    };
  }
  if (!p.reserva && ventaDeSoloReserva(p.cuotas, p.precioLista)) {
    return {
      motivo: "reserva",
      texto: `La venta es sólo la reserva: no puede salir el contrato completo de ${p.programa.nombre}. Mandá el de la reserva o, si ya pagó lo que falta, tocá «Completar la reserva» en la venta.`,
    };
  }
  return null;
}
