import { COMISION_DE_ENVIO_MAXIMA } from "./movimientos-del-banco";
import type { Movimiento, Pago, ProveedorPasarela } from "./types";

/* ==================================================================
   Completar un cobro que ya estaba.

   Un cobro entra una sola vez (la referencia manda), pero a veces entra
   incompleto: el aviso de Stripe llega antes de que Stripe calcule su
   comisión, y la lista de Whop no traía quién pagó ni cuánto se quedó.
   Cuando la pasarela lo vuelve a traer con más datos, se completa lo que
   faltaba. Nunca se pisa lo que ya estaba escrito ni se toca la
   conciliación. Lo usan el cron (servidor.ts) y el botón Sincronizar
   (store.ts): la misma regla en los dos lados.
   ================================================================== */

/* Las pasarelas que se quedan una comisión por cobro. Un cobro suyo con fee
   0 no salió gratis: es que la comisión todavía no se sabe. Mercury, Trust
   y Binance sí reciben sin comisión. */
export const COBRAN_COMISION: ReadonlySet<ProveedorPasarela> = new Set<ProveedorPasarela>([
  "stripe", "whop", "hotmart", "dlocal", "mercadopago",
]);

export const feeDesconocido = (m: Pick<Movimiento, "fee" | "proveedor">): boolean =>
  m.fee === 0 && COBRAN_COMISION.has(m.proveedor);

type DatosDeCobro = Pick<Movimiento,
  "proveedor" | "monto" | "fee" | "neto" | "clienteNombre" | "clienteEmail" | "clienteTelefono" | "metodo" | "descripcion">
  & Partial<Pick<Movimiento, "fecha" | "estado" | "brutoOriginal">>;
export type ParcheDeCobro = Partial<Pick<Movimiento,
  "fee" | "neto" | "clienteNombre" | "clienteEmail" | "clienteTelefono" | "metodo" | "descripcion" | "fecha" | "brutoOriginal">>;

/* La comisión de un pago, si es más que esto del pago, no es una comisión: es otro cobro o un error de carga. */
const COMISION_MAXIMA = 0.35;

/** Un cobro que vino en otra moneda (Hotmart en pesos colombianos): la pasarela no dice el bruto en dólares, pero el pago que cargó el
 *  closer sí, y lo que llegó (`neto`) también. La comisión real es la diferencia: 1.000 − 938,47 = 61,53. Null si no es ese caso o si la
 *  diferencia no tiene sentido (negativa o más de un tercio del pago): entonces se queda la de la cuenta. */
export function feeConBrutoEnOtraMoneda(pago: Pick<Pago, "monto">, mov: Pick<Movimiento, "brutoOriginal" | "neto">): number | null {
  if (!mov.brutoOriginal || !(mov.neto > 0) || !(pago.monto > 0)) return null;
  const fee = r2(pago.monto - mov.neto);
  return fee >= 0 && fee <= pago.monto * COMISION_MAXIMA ? fee : null;
}

/** Un cobro sin comisión de pasarela (USDT, una transferencia) que llegó por un poco menos de lo que se cargó: la diferencia se la quedó el envío y va
 *  como comisión. Si no, la cuenta espera plata que nunca entró (Aldana, 28/11: US$ 878 cargados, US$ 876 en la billetera). Null: no es eso. */
export function comisionDelEnvio(pago: Pick<Pago, "monto" | "moneda">, mov: Pick<Movimiento, "proveedor" | "monto" | "moneda" | "fee">, loDemas = 0): number | null {
  if ((mov.proveedor !== "trust" && mov.proveedor !== "mercury") || mov.fee > 0 || pago.moneda !== mov.moneda) return null;
  const dif = r2(pago.monto + loDemas - mov.monto);
  return dif >= 0.01 && dif <= COMISION_DE_ENVIO_MAXIMA(mov.monto) ? dif : null;
}

/* Un minuto de diferencia no es otra fecha: es la misma, escrita distinto. */
const otraFecha = (a?: string, b?: string): boolean => {
  const x = a ? Date.parse(a) : NaN;
  const y = b ? Date.parse(b) : NaN;
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) > 60000;
};

const vacio = (s?: string | null): boolean => !s || !s.trim();
const r2 = (n: number) => Math.round(n * 100) / 100;

/* Antes la billetera de un cobro en USDT se guardaba cortada: "USDT de
   TPQNPnSLA9…". Si ahora viene entera, se reemplaza. */
const esLaCortada = (guardada?: string | null, traida?: string): boolean =>
  Boolean(guardada && traida && guardada.endsWith("…")
    && traida.length >= guardada.length && traida.startsWith(guardada.slice(0, -1)));

/** Lo que le falta a un cobro guardado y trajo la pasarela. Null si no hay nada que completar. */
export function parcheDeCobro(guardado: DatosDeCobro, traido: Partial<DatosDeCobro>): ParcheDeCobro | null {
  const p: ParcheDeCobro = {};
  if (vacio(guardado.clienteNombre) && !vacio(traido.clienteNombre)) p.clienteNombre = traido.clienteNombre!.trim();
  if (vacio(guardado.clienteEmail) && !vacio(traido.clienteEmail)) p.clienteEmail = traido.clienteEmail!.trim().toLowerCase();
  if (vacio(guardado.clienteTelefono) && !vacio(traido.clienteTelefono)) p.clienteTelefono = traido.clienteTelefono!.trim();
  if (vacio(guardado.metodo) && !vacio(traido.metodo)) p.metodo = traido.metodo!.trim();
  if ((vacio(guardado.descripcion) && !vacio(traido.descripcion)) || esLaCortada(guardado.descripcion, traido.descripcion)) {
    p.descripcion = traido.descripcion!.trim();
  }
  /* Mercury: un pending entra con su fecha de creación y, al asentarse
     (24 a 48 h después), el banco le pone otra, a veces de otro mes. Lo que
     Mercury trae ahora siempre está asentado (lib/mercury.ts): si el cobro
     sigue sin conciliar, pasa a la fecha de asentado. Uno ya conciliado no
     se toca: su pago tiene la fecha con la que se asignó. */
  if (guardado.proveedor === "mercury" && guardado.estado === "pendiente" && otraFecha(guardado.fecha, traido.fecha)) {
    p.fecha = traido.fecha;
  }
  if (vacio(guardado.brutoOriginal) && !vacio(traido.brutoOriginal)) p.brutoOriginal = traido.brutoOriginal!.trim();
  /* La comisión real, sólo si el monto es el mismo cobro. */
  const fee = traido.fee ?? 0;
  if (feeDesconocido(guardado) && fee > 0 && Math.abs((traido.monto ?? guardado.monto) - guardado.monto) < 0.01) {
    p.fee = r2(fee);
    p.neto = r2(traido.neto ?? guardado.monto - fee);
  }
  return Object.keys(p).length > 0 ? p : null;
}

/** Cuando se sabe la comisión real de un cobro ya conciliado, sus pagos la
 *  toman (en proporción, si el cobro se repartió), salvo los que alguien
 *  corrigió a mano. */
export function feeDelPago(
  pago: Pick<Pago, "monto" | "feeManual">, mov: Pick<Movimiento, "monto">, fee: number,
): { feeMonto: number; feeRate: number } | null {
  if (pago.feeManual || mov.monto <= 0) return null;
  const feeMonto = r2(fee * (pago.monto / mov.monto));
  return { feeMonto, feeRate: pago.monto > 0 ? Math.round((feeMonto / pago.monto) * 10000) / 10000 : 0 };
}
