import type { Arqueo, Devolucion, EstadoApp, Gasto, ID, Pago, Procesador, SaldoCuenta, Traspaso } from "./types";
import { enSuMoneda } from "./moneda-local";
import { montoOriginal } from "./gastos";
import { cuentaDeGasto } from "./traspasos";

/* ==================================================================
   Una forma de cobro cuya plata vive en otra cuenta.

   Aldana (30/11): «¿Dlocal ARS se puede unificar con Financiera Juan ARS? ¿Y los otros dLocal en pesos MXN, PEN, COL juntarlos con Financiera
   Juan USD? Porque la financiera me los unifica así». Lo que se cobra por dLocal lo recibe y lo liquida la Financiera de Juan: en su portal hay
   un solo saldo en pesos y uno solo en dólares. La app lo tenía en una tercera cuenta (con cuatro monedas adentro), así que un retiro que en la
   financiera es uno solo había que registrarlo partido, y ninguna de las tres daba con el portal.

   dLocal sigue siendo la forma en que paga la persona (su comisión, su moneda, su comprobante, el reporte por pasarela): no cambia ni un cobro.
   Lo que cambia es DÓNDE está esa plata: lo cobrado en pesos argentinos está en la Financiera ARS Juan, en pesos; el resto, en la Financiera USD
   Juan, en dólares.

   Se hace en un solo lugar: antes de calcular lo que hay en cada cuenta, lo de dLocal se lee como de la cuenta en la que está (`enSuCuenta`). Ningún
   dato guardado se toca y el total es el mismo: vale para toda cuenta que se mire desde `DESDE` (el primer instante después del arqueo del 22/11),
   y lo que ese arqueo contó en dLocal —moneda por moneda— pasa a la partida de cada Financiera. Los arqueos anteriores se siguen viendo como se contaron.

   Sin React ni red.
   ================================================================== */

export interface CuentaUnificada {
  /* La forma de cobro. */
  de: ID;
  /* Dónde está lo que se cobró en pesos argentinos, y dónde lo demás. */
  enPesos: ID;
  enDolares: ID;
  /* Desde cuándo se mira así. */
  desde: string;
}

export const UNIFICADAS: readonly CuentaUnificada[] = [
  { de: "proc_dlocal", enPesos: "proc_financiera_ars", enDolares: "proc_financiera_usd", desde: "2026-11-23T03:00:00.000Z" },
];

const r2 = (n: number) => Math.round(n * 100) / 100;

/** La regla de una cuenta, si en ese momento su plata vive en otras (y las dos existen). */
export function unificacionDe(id: ID | undefined | null, procesadores: readonly Pick<Procesador, "id">[], alIso: string): CuentaUnificada | undefined {
  const u = UNIFICADAS.find((x) => x.de === id);
  if (!u || Date.parse(alIso) < Date.parse(u.desde)) return undefined;
  return [u.de, u.enPesos, u.enDolares].every((c) => procesadores.some((p) => p.id === c)) ? u : undefined;
}

/** ¿Es una cuenta de la que puede salir o a la que puede entrar plata? Una forma de cobro unificada no: su plata está en otra. */
export const tieneSaldoPropio = (id: ID, procesadores: readonly Pick<Procesador, "id">[], alIso = new Date().toISOString()): boolean =>
  !unificacionDe(id, procesadores, alIso);

/** Las cuentas que guardan plata hoy: para elegir de dónde sale un gasto, un retiro o un movimiento. */
export const cuentasConSaldo = <P extends Pick<Procesador, "id">>(procesadores: readonly P[], alIso = new Date().toISOString()): P[] =>
  procesadores.filter((p) => tieneSaldoPropio(p.id, procesadores, alIso));

/** Dónde está un cobro: en pesos si la persona pagó pesos argentinos, en dólares si pagó en cualquier otra moneda (o no se sabe). */
export const destinoDelCobro = (u: CuentaUnificada, p: Pick<Pago, "monedaLocal" | "montoLocal" | "montoArs" | "tipoCambio">): ID =>
  enSuMoneda(p)?.moneda === "ARS" ? u.enPesos : u.enDolares;

/** Los saldos contados, con lo de la cuenta unificada sumado a las suyas: cada moneda del detalle a la que le toca; sin detalle, en dólares. */
export function saldosUnificados(saldos: readonly SaldoCuenta[], u: CuentaUnificada): SaldoCuenta[] {
  const suyo = saldos.find((s) => s.procesadorId === u.de);
  if (!suyo) return saldos as SaldoCuenta[];
  const lineas = suyo.detalle?.length ? suyo.detalle : [];
  const pesos = lineas.filter((l) => l.moneda === "ARS");
  const enPesos = { monto: r2(pesos.reduce((a, l) => a + l.monto, 0)), base: r2(pesos.reduce((a, l) => a + l.montoBase, 0)) };
  /* Lo demás es lo que falta para el total de la cuenta: así la suma no se mueve ni un centavo. */
  const enDolares = r2(suyo.montoBase - enPesos.base);
  const out = saldos.filter((s) => s.procesadorId !== u.de).map((s) => ({ ...s }));
  const sumar = (id: ID, monto: number, base: number, moneda: "ARS" | "USD") => {
    if (!monto && !base) return;
    const s = out.find((x) => x.procesadorId === id);
    if (s) { s.monto = r2(s.monto + monto); s.montoBase = r2(s.montoBase + base); }
    else out.push({ procesadorId: id, monto, moneda, montoBase: base });
  };
  sumar(u.enPesos, enPesos.monto, enPesos.base, "ARS");
  sumar(u.enDolares, enDolares, enDolares, "USD");
  return out;
}

type Estado = Pick<EstadoApp, "procesadores"> & Partial<EstadoApp>;

/** El mismo estado con cada cosa en la cuenta en la que está la plata en `alIso`. Si no hay nada que unificar, el mismo objeto. */
export function enSuCuenta<E extends Estado>(e: E, alIso: string): E {
  let out: E = e;
  for (const { de } of UNIFICADAS) {
    const u = unificacionDe(de, out.procesadores, alIso);
    if (u) out = mover(out, u);
  }
  return out;
}

/** Los saldos de un arqueo, leídos igual. */
export function arqueoEnSuCuenta<A extends Pick<Arqueo, "saldos">>(a: A, procesadores: readonly Pick<Procesador, "id">[], alIso: string): A {
  let out = a;
  for (const { de } of UNIFICADAS) {
    const u = unificacionDe(de, procesadores, alIso);
    if (u && out.saldos.some((s) => s.procesadorId === de)) out = { ...out, saldos: saldosUnificados(out.saldos, u) };
  }
  return out;
}

function mover<E extends Estado>(e: E, u: CuentaUnificada): E {
  const pagos = e.pagos?.map((p): Pago => {
    if (p.procesadorId !== u.de) return p;
    const pago = enSuMoneda(p);
    const destino = destinoDelCobro(u, p);
    return destino === u.enPesos ? { ...p, procesadorId: destino, montoArs: pago!.monto, tipoCambio: pago!.tipoCambio } : { ...p, procesadorId: destino };
  });

  /* Una devolución sale de donde está lo que se le cobró a esa venta. */
  const ventaDeCuota = new Map((e.cuotas ?? []).map((c) => [c.id, c.ventaId] as const));
  const cobradoEnPesos = (d: Devolucion): boolean => {
    if (d.montoArs && d.montoArs > 0) return true;
    const suyos = (e.pagos ?? []).filter((p) => p.procesadorId === u.de && d.ventaId && ventaDeCuota.get(p.cuotaId) === d.ventaId);
    return suyos.length > 0 && suyos.every((p) => destinoDelCobro(u, p) === u.enPesos);
  };
  const devoluciones = e.devoluciones?.map((d): Devolucion =>
    d.procesadorId === u.de ? { ...d, procesadorId: cobradoEnPesos(d) ? u.enPesos : u.enDolares } : d);

  const gastos = e.gastos?.map((g): Gasto =>
    cuentaDeGasto(g, e.procesadores) === u.de
      ? { ...g, extra: { ...g.extra, cuentaId: montoOriginal(g)?.moneda === "ARS" ? u.enPesos : u.enDolares } } : g);

  const punta = (id: ID | undefined, moneda: string) => (id === u.de ? (moneda === "ARS" ? u.enPesos : u.enDolares) : id);
  const traspasos = e.traspasos?.map((t): Traspaso =>
    t.origenId === u.de || t.destinoId === u.de
      ? { ...t, origenId: punta(t.origenId, t.monedaSale), destinoId: punta(t.destinoId, t.monedaLlega) } : t);

  const movimientos = e.movimientos?.map((m) =>
    m.procesadorId === u.de ? { ...m, procesadorId: m.moneda === "ARS" ? u.enPesos : u.enDolares } : m);

  return {
    ...e,
    procesadores: e.procesadores.filter((p) => p.id !== u.de),
    ...(pagos ? { pagos } : {}), ...(devoluciones ? { devoluciones } : {}), ...(gastos ? { gastos } : {}),
    ...(traspasos ? { traspasos } : {}), ...(movimientos ? { movimientos } : {}),
  };
}

/** Cuánto de lo que hay en esa cuenta viene de la forma de cobro que se le unificó: lo que contó el último arqueo y lo que cobró después, en su moneda.
 *  Los retiros salen del saldo entero, así que es de dónde vino, no cuánto queda. */
export function deLaUnificada(
  e: Pick<EstadoApp, "procesadores" | "pagos">, cuentaId: ID, previo: Pick<Arqueo, "fecha" | "saldos"> | undefined, alIso: string,
): { de: ID; nombre: string; monto: number } | undefined {
  for (const { de } of UNIFICADAS) {
    const u = unificacionDe(de, e.procesadores, alIso);
    if (!u || (u.enPesos !== cuentaId && u.enDolares !== cuentaId)) continue;
    const enPesos = u.enPesos === cuentaId;
    const desde = previo ? Date.parse(previo.fecha) : -Infinity, hasta = Date.parse(alIso);
    const contado = previo?.saldos.filter((s) => s.procesadorId === de) ?? [];
    let monto = contado.length ? (saldosUnificados(contado, u).find((s) => s.procesadorId === cuentaId)?.monto ?? 0) : 0;
    for (const p of e.pagos) {
      const t = Date.parse(p.fecha);
      if (p.procesadorId !== de || destinoDelCobro(u, p) !== cuentaId || !(t > desde && t <= hasta)) continue;
      const pago = enSuMoneda(p);
      monto += enPesos && pago ? pago.monto - p.feeMonto * pago.tipoCambio : p.monto - p.feeMonto;
    }
    if (!r2(monto)) return undefined;
    return { de, nombre: e.procesadores.find((p) => p.id === de)?.nombre ?? de, monto: r2(monto) };
  }
  return undefined;
}
