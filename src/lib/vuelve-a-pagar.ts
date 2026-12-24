import type { Cuota, Devolucion, EstadoApp, ID, Movimiento, Pago } from "./types";

/* ==================================================================
   La devolución que se hace para que el cliente vuelva a pagar.

   Una devolución es una transacción aparte (lib/devoluciones.ts): resta en
   el mes en que sale la plata y la venta y sus cobros quedan como estaban.
   Casi siempre es lo que se quiere: el cliente se va, o se le perdona una
   parte. Pero a veces pide la devolución para pagar lo MISMO de otra forma
   (otra tarjeta, otro medio). Esa plata no se perdonó: la cuota se vuelve a
   deber. Antes la cuota seguía «Cobrada» después de la devolución, y cuando
   entraba el pago nuevo no había dónde atarlo, porque la venta figuraba
   saldada (Finanzas, 22/12).

   La regla es una sola: lo que cubre una cuota son sus cobros MENOS lo que
   se devolvió de ella para volver a pagarlo. La devolución sigue restando en
   la caja y en la comisión como cualquier otra, y el pago nuevo suma como
   cualquier otro: los dos movimientos de plata existieron. Lo único que
   cambia es que la cuota vuelve a estar por cobrar.

   Sin React ni base: la ficha, la conciliación, registrar un pago y las
   pruebas usan estas mismas cuentas.
   ================================================================== */

export const MARCA_VUELVE_A_PAGAR = "vuelveAPagar";

export interface VuelveAPagar {
  /* La cuota que se vuelve a deber. */
  cuotaId: ID;
  /* Cuándo y quién lo marcó. */
  en: string;
  por: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

const confirmada = (d: Pick<Devolucion, "estado">) => (d.estado ?? "confirmada") === "confirmada";

/** La marca de una devolución que se hizo para volver a pagar (o nada). */
export function vuelveAPagarDe(d: Pick<Devolucion, "extra">): VuelveAPagar | undefined {
  const x = d.extra?.[MARCA_VUELVE_A_PAGAR] as Partial<VuelveAPagar> | undefined;
  return x && typeof x === "object" && typeof x.cuotaId === "string" && x.cuotaId
    ? { cuotaId: x.cuotaId, en: typeof x.en === "string" ? x.en : "", por: typeof x.por === "string" ? x.por : "" }
    : undefined;
}

/** Lo que se devolvió de cada cuota para volver a pagarlo (sólo las devoluciones confirmadas). */
export function devueltoParaVolverAPagar(devoluciones: readonly Devolucion[] | undefined): Map<ID, number> {
  const out = new Map<ID, number>();
  for (const d of devoluciones ?? []) {
    if (!confirmada(d)) continue;
    const m = vuelveAPagarDe(d);
    if (m) out.set(m.cuotaId, r2((out.get(m.cuotaId) ?? 0) + d.monto));
  }
  return out;
}

/** Lo que cubre una cuota: sus cobros menos lo que se devolvió de ella para volver a pagarlo. */
export function cubiertoDeCuota(
  cuotaId: ID, pagos: readonly Pick<Pago, "cuotaId" | "monto">[], devoluciones?: readonly Devolucion[],
): number {
  const cobrado = pagos.reduce((a, p) => (p.cuotaId === cuotaId ? a + p.monto : a), 0);
  return r2(cobrado - (devueltoParaVolverAPagar(devoluciones).get(cuotaId) ?? 0));
}

/** Lo que cubre cada cuota (para recorrer muchas sin volver a sumar). */
export function cubiertoPorCuota(
  pagos: readonly Pick<Pago, "cuotaId" | "monto">[], devoluciones?: readonly Devolucion[],
): Map<ID, number> {
  const out = new Map<ID, number>();
  for (const p of pagos) out.set(p.cuotaId, (out.get(p.cuotaId) ?? 0) + p.monto);
  for (const [cuotaId, devuelto] of devueltoParaVolverAPagar(devoluciones)) out.set(cuotaId, (out.get(cuotaId) ?? 0) - devuelto);
  for (const [k, v] of out) out.set(k, r2(v));
  return out;
}

/** Los cobros con lo devuelto para volver a pagar restado (un renglón negativo por cuota marcada): para las cuentas que reciben una lista de
 *  cobros (rearmar el plan, pasar a Downsell) y así cuentan lo mismo que la ficha sin saber de devoluciones. */
export function conLoQueVuelve<P extends Pick<Pago, "cuotaId" | "monto">>(
  pagos: readonly P[], devoluciones?: readonly Devolucion[],
): Pick<Pago, "cuotaId" | "monto">[] {
  const restas = [...devueltoParaVolverAPagar(devoluciones)].map(([cuotaId, devuelto]) => ({ cuotaId, monto: -devuelto }));
  return restas.length ? [...pagos, ...restas] : [...pagos];
}

/** Cómo queda guardada una cuota según lo que la cubre: la cancelada no se toca. */
export function estadoSegunLoCubierto(c: Pick<Cuota, "estado" | "monto">, cubierto: number): Cuota["estado"] {
  if (c.estado === "cancelada") return c.estado;
  return cubierto >= c.monto - 0.01 ? "pagada" : "pendiente";
}

/* ---------- Lo devuelto que no es un cobro ----------
   La regla de arriba es para saber cuánto falta cobrar. Esta es su par para
   mostrar cuánto se COBRÓ de una venta: si la plata salió y volvió a entrar,
   los cobros la tienen contada dos veces y la devolución aparte; en el
   detalle de comisiones una venta de 1.000 decía 1.900 (Finanzas, 23/12).

   No alcanza con la marca: una venta vieja, o una cargada por otro camino,
   no la tiene. Los números lo dicen solos: si la venta (o una cuota) quedó
   cobrada DE MÁS por al menos lo devuelto, esa devolución sólo sacó lo que
   sobraba. En una devolución de verdad no sobra nada y no entra. */

type BaseDeCobros = Pick<EstadoApp, "ventas" | "cuotas" | "pagos"> & { devoluciones?: readonly Devolucion[] };

/** Las devoluciones confirmadas cuyo monto no es un cobro de la venta: se volvió a pagar (marcada o no), o era plata de más. Se restan de «lo
 *  cobrado» en vez de mostrarse aparte. La caja y el P&L no la usan: ahí las dos salidas y las dos entradas existieron. */
export function devolucionesDeCobrosDeMas(e: BaseDeCobros): Set<ID> {
  const out = new Set<ID>();
  const porVenta = new Map<ID, Devolucion[]>();
  for (const d of e.devoluciones ?? []) {
    if (!confirmada(d) || !d.ventaId) continue;
    const xs = porVenta.get(d.ventaId);
    if (xs) xs.push(d); else porVenta.set(d.ventaId, [d]);
  }
  if (porVenta.size === 0) return out;

  const cuotasDe = new Map<ID, Cuota[]>();
  const conDevolucion = new Set<ID>();
  for (const c of e.cuotas) {
    if (!porVenta.has(c.ventaId)) continue;
    const xs = cuotasDe.get(c.ventaId);
    if (xs) xs.push(c); else cuotasDe.set(c.ventaId, [c]);
    conDevolucion.add(c.id);
  }
  const pagado = new Map<ID, number>();
  for (const p of e.pagos) if (conDevolucion.has(p.cuotaId)) pagado.set(p.cuotaId, (pagado.get(p.cuotaId) ?? 0) + p.monto);

  for (const v of e.ventas) {
    const devs = porVenta.get(v.id);
    if (!devs) continue;
    let total = 0, sobraEnCuotas = 0;
    for (const c of cuotasDe.get(v.id) ?? []) {
      const x = pagado.get(c.id) ?? 0;
      total += x;
      sobraEnCuotas += Math.max(0, x - c.monto);
    }
    let sobra = r2(Math.max(sobraEnCuotas, total - v.precioAcordado, 0));
    /* Primero las marcadas (ya sabemos que se volvieron a pagar) y después las demás, en orden. */
    const enOrden = [...devs].sort((a, b) => Number(Boolean(vuelveAPagarDe(b))) - Number(Boolean(vuelveAPagarDe(a))) || Date.parse(a.fecha) - Date.parse(b.fecha) || a.id.localeCompare(b.id));
    for (const d of enOrden) {
      if (!vuelveAPagarDe(d) && sobra < d.monto - 0.01) continue;
      out.add(d.id);
      sobra = r2(sobra - d.monto);
    }
  }
  return out;
}

/** Lo que dicen las pantallas junto a un «cobrado» al que ya se le restó lo devuelto. Con el monto ya escrito en la moneda de la pantalla. */
export const notaDeLoDevuelto = (monto: string, enLinea = false) => `${enLinea ? "ya" : "Ya"} sin ${monto} que se devolvieron`;

/** Los cobros que esas devoluciones devolvieron, cuando la pasarela dijo cuál fue: para señalarlos en las listas cobro por cobro. */
export function cobrosDevueltos(e: BaseDeCobros & { movimientos?: readonly Movimiento[] }, devoluciones: ReadonlySet<ID>): Set<ID> {
  const out = new Set<ID>();
  for (const d of e.devoluciones ?? []) {
    if (!devoluciones.has(d.id)) continue;
    const refs = referenciasDevueltas(d);
    if (refs.length === 0) continue;
    const movs = new Set((e.movimientos ?? []).filter((m) => (!d.proveedor || m.proveedor === d.proveedor) && refs.includes(m.referencia)).map((m) => m.id));
    const p = e.pagos.find((x) => (x.movimientoId && movs.has(x.movimientoId)) || (x.referencia && refs.includes(x.referencia)));
    if (p) out.add(p.id);
  }
  return out;
}

/* ---------- Qué cuota se vuelve a deber ---------- */

type Base = Pick<EstadoApp, "ventas" | "cuotas" | "pagos" | "movimientos"> & { devoluciones?: Devolucion[] };

/* Las referencias del cobro que se devolvió, si la pasarela las dijo (Whop y Stripe las mandan). */
function referenciasDevueltas(d: Pick<Devolucion, "extra">): string[] {
  return Array.isArray(d.extra?.referenciasCobro)
    ? (d.extra.referenciasCobro as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0)
    : [];
}

/* El cobro que se devolvió, como lo trajo la pasarela. */
function cobroDevuelto(e: Base, d: Devolucion): Movimiento | undefined {
  const refs = referenciasDevueltas(d);
  if (refs.length === 0) return undefined;
  return (e.movimientos ?? []).find((m) => (!d.proveedor || m.proveedor === d.proveedor) && refs.includes(m.referencia));
}

export interface CuotaQueVuelve {
  cuota: Cuota;
  /* Lo que la cubre hoy (antes de marcar la devolución). */
  cubierto: number;
  /* Si es la del cobro que la pasarela dijo que se devolvió. */
  delCobro: boolean;
}

/** Las cuotas de la venta que se pueden volver a deber con esta devolución: las que tienen cubierto al menos lo devuelto,
 *  primero la del cobro que se devolvió (si se sabe) y después la última cobrada. */
export function cuotasQueVuelven(e: Base, d: Devolucion): CuotaQueVuelve[] {
  if (!d.ventaId) return [];
  const cubiertos = cubiertoPorCuota(e.pagos, e.devoluciones);
  const cobro = cobroDevuelto(e, d);
  const delCobro = cobro?.cuotaId
    ?? (cobro?.pagoId ? e.pagos.find((p) => p.id === cobro.pagoId)?.cuotaId : undefined)
    ?? (cobro ? e.pagos.find((p) => p.movimientoId === cobro.id)?.cuotaId : undefined);
  return e.cuotas
    .filter((c) => c.ventaId === d.ventaId && c.estado !== "cancelada" && (cubiertos.get(c.id) ?? 0) >= d.monto - 0.01)
    .map((c) => ({ cuota: c, cubierto: cubiertos.get(c.id) ?? 0, delCobro: c.id === delCobro }))
    .sort((a, b) => Number(b.delCobro) - Number(a.delCobro) || b.cuota.numero - a.cuota.numero);
}

export type PorQueNo =
  | "no-confirmada" | "ya-marcada" | "sin-venta" | "venta-de-baja" | "sin-cuota";

/** Si esta devolución se puede marcar como «vuelve a pagar» y, si no, por qué (en palabras para la pantalla). */
export function puedeVolverAPagar(e: Base, d: Devolucion): { ok: true; cuotas: CuotaQueVuelve[] } | { ok: false; motivo: PorQueNo; texto: string } {
  if (!confirmada(d)) return { ok: false, motivo: "no-confirmada", texto: "Primero hay que confirmar la devolución." };
  if (vuelveAPagarDe(d)) return { ok: false, motivo: "ya-marcada", texto: "Ya está marcada: la cuota se volvió a deber." };
  const venta = d.ventaId ? e.ventas.find((v) => v.id === d.ventaId) : undefined;
  if (!venta) return { ok: false, motivo: "sin-venta", texto: "La devolución no está atada a una venta." };
  if (venta.estado !== "activa") return { ok: false, motivo: "venta-de-baja", texto: "La venta está dada de baja: no se le vuelve a cobrar." };
  const cuotas = cuotasQueVuelven(e, d);
  if (cuotas.length === 0) return { ok: false, motivo: "sin-cuota", texto: "Ninguna cuota de la venta tiene cobrado lo que se devolvió." };
  return { ok: true, cuotas };
}

/** Si se puede deshacer la marca: no, si el pago nuevo ya entró a la cuota (la dejaría cobrada dos veces). */
export function puedeDeshacerVolverAPagar(e: Base, d: Devolucion): { ok: true; cuota: Cuota } | { ok: false; texto: string } {
  const m = vuelveAPagarDe(d);
  const cuota = m ? e.cuotas.find((c) => c.id === m.cuotaId) : undefined;
  if (!m || !cuota) return { ok: false, texto: "La devolución no está marcada." };
  const sinLaMarca = cubiertoDeCuota(cuota.id, e.pagos, (e.devoluciones ?? []).filter((x) => x.id !== d.id));
  if (sinLaMarca > cuota.monto + 0.01) {
    return { ok: false, texto: "El pago nuevo ya entró a esa cuota: deshacerlo la dejaría cobrada dos veces. Si el pago nuevo no era esto, primero sacalo de la cuota." };
  }
  return { ok: true, cuota };
}

/* ---------- El pago nuevo, en Conciliación ---------- */

const DIAS_PARA_VOLVER = 45;
const DIA = 86_400_000;

const normal = (s?: string) => (s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export interface PagoDeNuevo {
  devolucion: Devolucion;
  cuota: Cuota;
  ventaId: ID;
  contacto: string;
}

/** Un cobro sin conciliar que parece el pago de nuevo de algo devuelto: del mismo cliente (el correo o el nombre del cobro que se devolvió,
 *  o el de la venta), por lo mismo y hasta 45 días después. Sólo devoluciones confirmadas, sin marcar, de ventas activas. */
export function pagoDeNuevoDe(e: Base & Pick<EstadoApp, "leads">, mov: Movimiento): PagoDeNuevo | undefined {
  if (mov.estado !== "pendiente") return undefined;
  const cuando = Date.parse(mov.fecha);
  if (Number.isNaN(cuando)) return undefined;
  const mail = normal(mov.clienteEmail);
  const nombre = normal(mov.clienteNombre);
  for (const d of [...(e.devoluciones ?? [])].sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha))) {
    if (!confirmada(d) || vuelveAPagarDe(d) || !d.ventaId) continue;
    if (d.moneda !== mov.moneda || Math.abs(d.monto - mov.monto) > 1) continue;
    const dia = Date.parse(d.fecha);
    if (Number.isNaN(dia) || cuando < dia - DIA || cuando > dia + DIAS_PARA_VOLVER * DIA) continue;
    const venta = e.ventas.find((v) => v.id === d.ventaId);
    if (!venta || venta.estado !== "activa") continue;
    const cobro = cobroDevuelto(e, d);
    const lead = (e.leads ?? []).find((l) => l.id === venta.contactoId);
    const mails = [cobro?.clienteEmail, lead?.email].map(normal).filter(Boolean);
    const nombres = [cobro?.clienteNombre, venta.contactoNombre].map(normal).filter(Boolean);
    const mismo = (mail && mails.includes(mail)) || (nombre && nombres.includes(nombre));
    if (!mismo) continue;
    const p = puedeVolverAPagar(e, d);
    if (!p.ok) continue;
    return { devolucion: d, cuota: p.cuotas[0].cuota, ventaId: venta.id, contacto: venta.contactoNombre };
  }
  return undefined;
}
