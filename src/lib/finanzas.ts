import { fechaDeAcreditacion, retenciones } from "./acreditacion";
import type { Cuota, EstadoApp, Gasto, MiembroEquipo, Pago, Venta } from "./types";
import type { RangoMes } from "./metricas";
import { esSoloReserva } from "./angelo";
import { cobraDirector, cobraEnFecha, closerDeCuota, comisionaLoCobrado, comprobanteRechazado, diaArgentina, tasaDeComision, tasaDeSetterEnVenta } from "./comision";
import { devolucionesDelMes, reversasDelMes, totalDevuelto, type Reversa } from "./devoluciones";
import { fechaDePago } from "./gastos";
import { resolverDeCierre } from "./escala-cierre";
import { rangoDePeriodo } from "./periodos";

/* Las reglas de cuándo y cuánto comisiona alguien viven en lib/comision.ts
   (sin dependencias, para que las devoluciones las usen); acá se reexportan
   para quien las importaba de Finanzas. */
export { cobraDirector, cobraEnFecha, closerDeCuota, tasaDeComision, tasaDeSetterEnVenta };
export { devolucionesDelMes, totalDevuelto };
import { descuentaPorCierre, ventasSinCierre } from "./cierre-del-dia";
import { devueltoParaVolverAPagar, cubiertoPorCuota, devolucionesDeCobrosDeMas } from "./vuelve-a-pagar";

/* ==================================================================
   El P&L de Yari, calculado igual que en su planilla.

   Dos columnas siempre: Revenue (lo facturado) y Cash Collected (lo
   que realmente entró). Casi todo el negocio se lee comparando esas
   dos cifras, porque las ventas se cobran en cuotas.
   ================================================================== */

const enRango = (iso: string, m: RangoMes) => {
  const d = new Date(iso).getTime();
  return d >= m.desde.getTime() && d <= m.hasta.getTime();
};

/* ---------- Bloques base ---------- */

export function ventasDelMes(e: EstadoApp, m: RangoMes): Venta[] {
  return e.ventas.filter((v) => v.estado !== "cancelada" && enRango(v.fecha, m));
}

/** Las que cuentan como venta: sin las que son sólo una reserva ("una
 *  reserva no la considero una venta", Yari). Su plata sí cuenta como
 *  facturada y cobrada. Es la regla de la fila «Ventas» del Dashboard, y el
 *  CAC divide por esto en todos lados: el del P&L, el de cada embudo y el
 *  del Dashboard dan lo mismo. */
export function ventasContablesDelMes(e: EstadoApp, m: RangoMes): Venta[] {
  const ventas = ventasDelMes(e, m);
  const ids = new Set(ventas.map((v) => v.id));
  const cuotasDe = new Map<string, Cuota[]>();
  for (const c of e.cuotas) if (ids.has(c.ventaId)) cuotasDe.set(c.ventaId, [...(cuotasDe.get(c.ventaId) ?? []), c]);
  return ventas.filter((v) => !esSoloReserva(cuotasDe.get(v.id) ?? []));
}

/** Lo facturado: el precio acordado de las ventas cerradas en el mes. */
export function revenue(e: EstadoApp, m: RangoMes): number {
  return ventasDelMes(e, m).reduce((a, v) => a + v.precioAcordado, 0);
}

/** Los pagos que entraron en el mes. Lo usan el total y el desglose del
 *  Panel: los dos salen de la misma lista, así el panel lateral no puede
 *  sumar distinto que la tarjeta. */
export function pagosDelMes(e: EstadoApp, m: RangoMes) {
  /* Un cobro de una cuenta que retiene (Hotmart) cuenta el día que se acredita, no el del pago (lib/acreditacion.ts). */
  const ret = retenciones(e.procesadores);
  if (ret.size === 0) return e.pagos.filter((p) => enRango(p.fecha, m));
  return e.pagos.filter((p) => enRango(fechaDeAcreditacion(p, ret), m));
}

/** Lo que entró en el mes: la suma de sus pagos, sin importar cuándo se
 *  vendió y sin restar lo que se devolvió. */
export function cobrado(e: EstadoApp, m: RangoMes): number {
  return pagosDelMes(e, m).reduce((a, p) => a + p.monto, 0);
}

/** El Cash Collected (CC): lo que entró en el mes menos lo que se devolvió
 *  en el mes. Una devolución resta en el mes en que se devuelve la plata,
 *  no en el de la venta ni en el del cobro (lib/devoluciones.ts). */
export function cashCollected(e: EstadoApp, m: RangoMes): number {
  return cobrado(e, m) - totalDevuelto(e, m);
}

/** Lo que se quedaron Stripe, PayPal y compañía. */
export function feesProcesador(e: EstadoApp, m: RangoMes): number {
  return pagosDelMes(e, m).reduce((a, p) => a + p.feeMonto, 0);
}

/* ---------- La tasa de la cuenta en los cobros ya cargados ----------
   Un cobro que no se concilió ni se corrigió a mano toma la comisión de la
   tasa de su cuenta recaudadora al cargarse. Si después la tasa cambia,
   estos son los que quedaron con la vieja: los conciliados tienen el fee
   real de la pasarela y los corregidos a mano, el que se pagó de verdad,
   así que no entran. */

const r2 = (n: number) => Math.round(n * 100) / 100;

export function cobrosConOtraTasa(e: EstadoApp, procesadorId: string, tasa: number): Pago[] {
  return e.pagos.filter((p) => p.procesadorId === procesadorId && !p.movimientoId && !p.feeManual
    && Math.abs(p.feeMonto - r2(p.monto * tasa)) > 0.004);
}

/** El mismo cobro con la comisión de la tasa. */
export function conTasa(p: Pago, tasa: number): Pago {
  return { ...p, feeRate: tasa, feeMonto: r2(p.monto * tasa) };
}

/** Cash collected sobre revenue: de todo lo que vendemos, cuánto entra. */
export function tasaDeCobro(e: EstadoApp, m: RangoMes): number {
  const r = revenue(e, m);
  return r > 0 ? (cashCollected(e, m) / r) * 100 : 0;
}

/* ---------- Comisiones ----------
   El closer cobra sobre el cash collected neto de procesador, no sobre
   el profit. El director, lo mismo con su porcentaje. Si la venta la
   cerró Yari, no comisiona nadie.                                      */

/* Una fila por venta y por closer: si parte de sus cuotas las heredó otro
   closer, los cobros de ese mes se reparten en dos filas. */
export interface ComisionVenta {
  id: string;
  ventaId: string;
  /* El servicio vendido: de él puede depender el % de cada uno. */
  productoId?: string;
  cobradoEnMes: number;
  netoProcesador: number;
  closerId?: string;
  closerNombre: string;
  /* El % que se le aplicó al closer en esta venta (el de su servicio, o el general). */
  tasaCloser: number;
  /* Lo que se le paga al closer: ya sin lo que se descuenta por el cierre del día. */
  comisionCloser: number;
  /* Lo que se le habría pagado y no se paga porque la venta salió de una
     llamada de un día sin cierre cargado ese mismo día (el interruptor de
     Ajustes → CRM, lib/cierre-del-dia.ts). Sólo está si es más que cero. */
  descuentoCierre?: number;
  /* Lo que no se le paga porque el comprobante de esos cobros está rechazado (lib/comision.ts, comprobanteRechazado): cuántos y cuánto
     habrían dejado. Se paga cuando se corrigen. Sólo está si hay alguno. */
  porRechazo?: { cobros: number; comision: number };
  directorId?: string;
  tasaDirector: number;
  comisionDirector: number;
  sinComision: boolean;
  /* El closer de la venta, si esta fila es de cuotas que heredó otro. */
  heredadaDe?: string;
  /* Si esta fila es lo que se revierte por una devolución: sus montos van en
     negativo (lo comisionado que se descuenta). */
  devolucionId?: string;
  /* Lo devuelto que ya está restado de «cobrado», neto, comisión de esta fila: un cobro que se devolvió y se volvió a pagar (o de más) no es
     un cobro aparte (lib/vuelve-a-pagar.ts, devolucionesDeCobrosDeMas). */
  devueltoRestado?: number;
}

/* Lo que se revierte de una devolución, como filas de comisión en negativo
   (una por closer, con la parte del director en la primera). Las mismas
   cuentas de lib/devoluciones.ts que usa la liquidación. Con `todas`, también
   las que no revierten comisión: igual cambian lo cobrado de la venta. */
function filasDeReversa(r: Reversa, todas = false): ComisionVenta[] {
  const closers = r.partes.filter((x) => x.rol === "closer");
  const director = r.partes.find((x) => x.rol === "director");
  const filas: ComisionVenta[] = [];
  /* Lo cobrado y lo neto que se devolvieron: lo de la devolución, repartido entre los closers según lo que cobró cada uno. No lo cobrado
     hasta ese día por `r.parte`: con una segunda devolución esa cuenta daba más de lo devuelto. */
  const cobradoDeTodos = closers.reduce((a, c) => a + c.cobrado, 0);
  const suParte = (cobrado: number) => (cobradoDeTodos > 0 ? cobrado / cobradoDeTodos : 1 / Math.max(closers.length, 1));
  const delNeto = r.cobradoVenta > 0 ? r.devuelto / r.cobradoVenta : 0;
  closers.forEach((c, i) => {
    const conDirector = i === 0 && director;
    const reversaDirector = conDirector ? director.reversa : 0;
    if (!todas && c.reversa === 0 && reversaDirector === 0) return;
    filas.push({
      id: `dev:${r.devolucion.id}:${c.miembroId ?? "sin"}`,
      ventaId: r.venta.id, productoId: r.venta.productoId,
      cobradoEnMes: -(r.devuelto * suParte(c.cobrado)), netoProcesador: -(c.neto * delNeto),
      closerId: c.miembroId, closerNombre: c.nombre,
      tasaCloser: c.tasa, comisionCloser: -c.reversa,
      directorId: conDirector ? director.miembroId : r.venta.directorId,
      tasaDirector: conDirector ? director.tasa : 0, comisionDirector: -reversaDirector,
      sinComision: false, devolucionId: r.devolucion.id,
      ...(c.heredadaDe ? { heredadaDe: c.heredadaDe } : {}),
    });
  });
  /* Un director sin closer que revertir (la venta no tenía closer). */
  if (closers.length === 0 && director && director.reversa !== 0) {
    filas.push({
      id: `dev:${r.devolucion.id}:dir`, ventaId: r.venta.id, productoId: r.venta.productoId,
      cobradoEnMes: -r.devuelto, netoProcesador: -(director.neto * delNeto),
      closerNombre: "Sin asignar", tasaCloser: 0, comisionCloser: 0,
      directorId: director.miembroId, tasaDirector: director.tasa, comisionDirector: -director.reversa,
      sinComision: false, devolucionId: r.devolucion.id,
    });
  }
  return filas;
}

/** Cada venta por lo cobrado en el período y cada devolución aparte, en
 *  negativo: la cuenta como pasó. Para mostrarla está comisionesDelMes. */
export function movimientosDeComision(e: EstadoApp, m: RangoMes): ComisionVenta[] {
  const out: ComisionVenta[] = [];

  /* Los pagos del período agrupados por venta, de una pasada. Buscarlos venta
     por venta recorría todas las cuotas y todos los pagos para cada una, y
     el Dashboard hace esta cuenta una vez por cada día del rango. */
  const cuotaPorId = new Map(e.cuotas.map((c) => [c.id, c] as const));
  const pagosPorVenta = new Map<string, typeof e.pagos>();
  for (const p of pagosDelMes(e, m)) {
    const v = cuotaPorId.get(p.cuotaId)?.ventaId;
    if (!v) continue;
    const xs = pagosPorVenta.get(v);
    if (xs) xs.push(p); else pagosPorVenta.set(v, [p]);
  }
  const miembro = new Map(e.equipo.map((x) => [x.id, x] as const));
  /* Las ventas de un día sin cierre cargado ese mismo día: vacío mientras el
     interruptor esté apagado, así no cambia nada. */
  const sinCierre = ventasSinCierre(e);
  /* El día que cuenta cada cobro (el de la acreditación, si la cuenta retiene): con el % que valía ese día. */
  const ret = retenciones(e.procesadores);
  const diaDelCobro = (p: Pago) => diaArgentina(ret.size ? fechaDeAcreditacion(p, ret) : p.fecha);
  /* El % de cierre de resell de cada closer en el mes de cada cobro: de ahí sale el % de las comisiones con escala (lib/escala-cierre.ts). */
  const cierre = resolverDeCierre(e, rangoDePeriodo);

  for (const v of e.ventas) {
    if (!comisionaLoCobrado(v)) continue;

    const pagosMes = pagosPorVenta.get(v.id) ?? [];
    if (pagosMes.length === 0) continue;

    /* Si la cerró quien no comisiona (Yari), no comisiona nadie. */
    const deLaVenta = v.closerId ? miembro.get(v.closerId) : undefined;
    const sinComision = Boolean(deLaVenta?.sinComision);
    const director = v.directorId ? miembro.get(v.directorId) : undefined;

    /* Los cobros de cada closer: el de la venta y el que heredó alguna cuota. */
    const porCloser = new Map<string, typeof e.pagos>();
    for (const p of pagosMes) {
      const k = closerDeCuota(v, cuotaPorId.get(p.cuotaId)) ?? "";
      const xs = porCloser.get(k);
      if (xs) xs.push(p); else porCloser.set(k, [p]);
    }
    for (const [k, pagos] of porCloser) {
      const closer = k ? miembro.get(k) : undefined;
      const neto = (xs: typeof pagos) => xs.reduce((a, p) => a + (p.monto - p.feeMonto), 0);
      /* Cada cobro con el % que valía el día que entró (la regla de ese momento, no la de hoy). */
      const comisionDe = (quien: typeof closer, xs: typeof pagos) => {
        const tasas = xs.map((p) => tasaDeComision(quien, v.productoId, diaDelCobro(p), cierre));
        /* Con un solo %, la cuenta de siempre (neto × %), así los totales no cambian ni en un centavo. */
        if (tasas.every((t) => t === tasas[0])) return neto(xs) * (tasas[0] ?? 0);
        return xs.reduce((a, p, i) => a + (p.monto - p.feeMonto) * tasas[i], 0);
      };
      /* Lo que tiene el comprobante rechazado no le comisiona al closer hasta que lo corrija (lib/comision.ts). */
      const enFecha = pagos.filter((p) => cobraEnFecha(closer, p.fecha));
      const delCloser = enFecha.filter((p) => !comprobanteRechazado(p));
      const rechazados = enFecha.filter((p) => comprobanteRechazado(p));
      const delDirector = pagos.filter((p) => cobraDirector(director, p.fecha));
      /* El % que se muestra: el de esos cobros (si cambió en el medio del mes, el que da la cuenta). */
      const tasaDe = (quien: typeof closer, xs: typeof pagos) => {
        if (xs.length === 0) return tasaDeComision(quien, v.productoId, diaDelCobro(pagos[0]), cierre);
        const tasas = xs.map((p) => tasaDeComision(quien, v.productoId, diaDelCobro(p), cierre));
        if (tasas.every((t) => t === tasas[0])) return tasas[0];
        const n = neto(xs);
        return Math.abs(n) > 1e-9 ? comisionDe(quien, xs) / n : tasas[tasas.length - 1];
      };
      const tasaCloser = sinComision ? 0 : tasaDe(closer, delCloser);
      const tasaDirector = sinComision ? 0 : tasaDe(director, delDirector);
      const comisionBruta = sinComision ? 0 : comisionDe(closer, delCloser);
      const descuento = descuentaPorCierre(sinCierre, v, k) ? comisionBruta : 0;
      out.push({
        id: porCloser.size > 1 ? `${v.id}:${k || "sin"}` : v.id,
        ventaId: v.id,
        productoId: v.productoId,
        cobradoEnMes: pagos.reduce((a, p) => a + p.monto, 0),
        netoProcesador: neto(pagos),
        closerId: k || undefined,
        closerNombre: closer?.nombre ?? "Sin asignar",
        tasaCloser,
        comisionCloser: comisionBruta - descuento,
        ...(descuento > 0 ? { descuentoCierre: descuento } : {}),
        ...(!sinComision && rechazados.length ? { porRechazo: { cobros: rechazados.length, comision: comisionDe(closer, rechazados) } } : {}),
        directorId: v.directorId,
        tasaDirector,
        comisionDirector: sinComision ? 0 : comisionDe(director, delDirector),
        sinComision,
        ...(k && k !== v.closerId ? { heredadaDe: deLaVenta?.nombre ?? "otro closer" } : {}),
      });
    }
  }
  /* Lo que se devolvió en este período: se revierte lo comisionado, como
     filas en negativo. Sin devoluciones, no hay nada que sumar. */
  for (const r of reversasDelMes(e, m)) out.push(...filasDeReversa(r));
  return out;
}

/** La comisión venta por venta, tal como se le muestra a cualquiera: un cobro
 *  que se devolvió y se volvió a pagar (o que estaba de más) no es una venta
 *  aparte, así que se resta en la fila de la venta y ésta dice lo que de
 *  verdad se cobró. Una devolución de verdad sigue apareciendo aparte, en
 *  negativo. Los totales son los de movimientosDeComision, ni un centavo más:
 *  toda pantalla usa ésta; la otra es para controlar cada devolución. */
export function comisionesDelMes(e: EstadoApp, m: RangoMes): ComisionVenta[] {
  const filas = movimientosDeComision(e, m);
  if (!filas.some((x) => x.devolucionId)) return filas;
  const deMas = devolucionesDeCobrosDeMas(e);
  const repetidas = reversasDelMes(e, m).filter((r) => deMas.has(r.devolucion.id));
  if (repetidas.length === 0) return filas;
  const out = filas.filter((x) => !x.devolucionId || !deMas.has(x.devolucionId));
  for (const r of repetidas) {
    /* Con todas las partes, también las que no revierten comisión: igual cambian lo cobrado de la venta. */
    for (const fila of filasDeReversa(r, true)) {
      const i = out.findIndex((x) => !x.devolucionId && x.ventaId === fila.ventaId && x.closerId === fila.closerId);
      if (i >= 0) out[i] = restarDeLaVenta(out[i], fila);
      /* Sin fila de la venta en el período (el cobro fue de otro mes), la devolución se ve aparte, como siempre. */
      else if (fila.comisionCloser !== 0 || fila.comisionDirector !== 0) out.push(fila);
    }
  }
  return out;
}

/* Lo que queda de restar dos números iguales es cero, no 0,0000000001. */
const sinRuido = (n: number) => (Math.abs(n) < 1e-9 ? 0 : n);

/* La fila de la venta menos la de la devolución (que viene en negativo). */
const restarDeLaVenta = (venta: ComisionVenta, dev: ComisionVenta): ComisionVenta => ({
  ...venta,
  devueltoRestado: Math.round(((venta.devueltoRestado ?? 0) - dev.cobradoEnMes) * 100) / 100,
  cobradoEnMes: sinRuido(venta.cobradoEnMes + dev.cobradoEnMes),
  netoProcesador: sinRuido(venta.netoProcesador + dev.netoProcesador),
  comisionCloser: sinRuido(venta.comisionCloser + dev.comisionCloser),
  comisionDirector: sinRuido(venta.comisionDirector + dev.comisionDirector),
});

export function totalComisiones(cs: ComisionVenta[]) {
  return {
    closers: cs.reduce((a, c) => a + c.comisionCloser, 0),
    director: cs.reduce((a, c) => a + c.comisionDirector, 0),
  };
}

/* ---------- Setter y referidor ----------
   Un porcentaje de lo que entra post pasarelas (descontado el procesador),
   como todas las comisiones: la planilla de Angelo lo hacía sobre el bruto.
   El del setter es el de su fila de Equipo; el del referidor, el de
   Ajustes → Ventas. Si la venta la cerró Yari no comisiona nadie. Es
   informativo: lo que se les paga entra al P&L como gasto (Setters,
   Referidores), igual que en la planilla, así no se cuenta dos veces. */

const netoDe = (p: Pago) => p.monto - p.feeMonto;

/* El último día del período (YYYY-MM-DD, en la hora de acá): con él se elige el % de lo que se calcula por mes. */
const ultimoDia = (m: RangoMes) => {
  const d = m.hasta;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function comisionSetterDePago(e: EstadoApp, venta: Venta | undefined, p: Pago): number {
  if (!venta?.setterId) return 0;
  if (e.equipo.find((x) => x.id === venta.closerId)?.sinComision) return 0;
  const setter = e.equipo.find((x) => x.id === venta.setterId);
  return setter ? Math.round(netoDe(p) * tasaDeSetterEnVenta(setter, venta) * 100) / 100 : 0;
}

export function comisionReferidorDePago(e: EstadoApp, venta: Venta | undefined, p: Pago): number {
  if (!venta?.referidorNombre?.trim()) return 0;
  if (e.equipo.find((x) => x.id === venta.closerId)?.sinComision) return 0;
  return Math.round(netoDe(p) * (e.ajustes.comisionReferidor ?? 0) * 100) / 100;
}

/** Lo que les toca a setters y referidores por lo que entró en el período. */
export function comisionesSetterYReferidor(e: EstadoApp, m: RangoMes) {
  const cuotaDe = new Map(e.cuotas.map((c) => [c.id, c] as const));
  const ventaDe = new Map(e.ventas.map((v) => [v.id, v] as const));
  let setter = 0, referidor = 0;
  const porPersona = new Map<string, number>();
  for (const p of pagosDelMes(e, m)) {
    const cuota = cuotaDe.get(p.cuotaId);
    const venta = cuota ? ventaDe.get(cuota.ventaId) : undefined;
    const cs = comisionSetterDePago(e, venta, p);
    const cr = comisionReferidorDePago(e, venta, p);
    setter += cs; referidor += cr;
    if (cs) {
      const nombre = e.equipo.find((x) => x.id === venta?.setterId)?.nombre ?? "Setter";
      porPersona.set(nombre, (porPersona.get(nombre) ?? 0) + cs);
    }
    if (cr) {
      const nombre = `${venta?.referidorNombre?.trim()} (referidor)`;
      porPersona.set(nombre, (porPersona.get(nombre) ?? 0) + cr);
    }
  }
  return {
    setter, referidor,
    porPersona: [...porPersona.entries()].map(([nombre, total]) => ({ nombre, total })).sort((a, b) => b.total - a.total),
  };
}

/* ---------- Gastos ---------- */

export function gastosDelMes(e: EstadoApp, m: RangoMes, grupo?: Gasto["grupo"]): Gasto[] {
  return e.gastos.filter((g) => enRango(g.fecha, m) && (!grupo || g.grupo === grupo));
}

/** Los gastos que se PAGARON en el período: los que la caja y el arqueo
 *  cuentan. Cada uno entra el día que se pagó (`fechaPago`), no el mes al que
 *  corresponde: un gasto de septiembre pagado el 2 de octubre resta del
 *  estado de resultados de septiembre (gastosDelMes) y de la caja de octubre.
 *  Sin fecha de pago es el mismo día, y las dos listas coinciden. */
export function gastosPagadosEn(e: Pick<EstadoApp, "gastos">, m: RangoMes, grupo?: Gasto["grupo"]): Gasto[] {
  return e.gastos.filter((g) => enRango(fechaDePago(g), m) && (!grupo || g.grupo === grupo));
}

/** Un gasto que es el PAGO de un sueldo o de una comisión que ya se cuenta aparte (la liquidación de sueldos o las comisiones que
 *  Finanzas calcula de las ventas). Sigue en la caja y en Transacciones —la plata salió—, pero no suma otra vez como costo: si no, el mismo
 *  sueldo cuenta dos veces (el pago cargado a mano y la liquidación). Lo marca quien carga, desde Equipo y honorarios → Liquidación. */
export const esPagoDeEquipo = (g: Pick<Gasto, "extra">): boolean => g.extra?.pagoDeEquipo === true;

/** La categoría con la que se carga lo pagado al director cuando Finanzas no lo calcula (los meses de la planilla de Angelo). */
export const CATEGORIA_COMISION_DIRECTOR = "Comisiones Director de Ventas";
/** Un gasto que es la comisión del director (directo, que cuenta como costo): suma en la línea del director del P&L. */
export const esComisionDeDirectorCargada = (g: Pick<Gasto, "categoria" | "grupo" | "extra">): boolean =>
  g.grupo === "directo" && !esPagoDeEquipo(g) && g.categoria.trim().toLowerCase() === CATEGORIA_COMISION_DIRECTOR.toLowerCase();

/** Los gastos del período que cuentan como costo: todos menos los pagos de equipo marcados. Es lo que suma el P&L. */
export function costosDelMes(e: EstadoApp, m: RangoMes, grupo?: Gasto["grupo"]): Gasto[] {
  return gastosDelMes(e, m, grupo).filter((g) => !esPagoDeEquipo(g));
}

export function totalGastos(e: EstadoApp, m: RangoMes, grupo?: Gasto["grupo"]): number {
  return costosDelMes(e, m, grupo).reduce((a, g) => a + g.monto, 0);
}

export function gastosPorCategoria(e: EstadoApp, m: RangoMes, grupo?: Gasto["grupo"]) {
  const acc = new Map<string, number>();
  for (const g of costosDelMes(e, m, grupo)) acc.set(g.categoria, (acc.get(g.categoria) ?? 0) + g.monto);
  return [...acc.entries()].sort((a, b) => b[1] - a[1]).map(([categoria, monto]) => ({ categoria, monto }));
}

/** Los gastos del período cargados como publicidad. */
export function gastosDePublicidad(e: EstadoApp, m: RangoMes): Gasto[] {
  const ads = ["Meta Ads", "Google Ads", "TikTok Ads"];
  return gastosDelMes(e, m).filter((g) => ads.includes(g.categoria));
}

export function inversionPublicidad(e: EstadoApp, m: RangoMes): number {
  return gastosDePublicidad(e, m).reduce((a, g) => a + g.monto, 0);
}

/* ---------- El P&L completo ---------- */

export interface PyL {
  revenue: number;
  /* Lo que entró en el período (los pagos), lo que se devolvió y el Cash
     Collected, que es lo primero menos lo segundo. */
  cobrado: number;
  devoluciones: number;
  cashCollected: number;
  tasaCobro: number;
  /* Costos directos */
  comisionCloser: number;
  /* La del director: la que Finanzas calcula de las ventas MÁS la cargada como gasto (comisionDirectorCargada). */
  comisionDirector: number;
  /* Lo pagado al director cargado como gasto «Comisiones Director de Ventas» (directo): lo de los meses que se liquidaban con la
     planilla de Angelo, que Finanzas no puede calcular. Va en la línea del director y no en «Otros costos directos». */
  comisionDirectorCargada: number;
  feesProcesador: number;
  otrosDirectos: number;
  totalDirectos: number;
  /* Utilidad bruta */
  brutoCC: number;
  brutoRev: number;
  /* Operativos */
  gastosOperativos: number;
  inversionAds: number;
  /* Resultado */
  operativoCC: number;
  operativoRev: number;
  honorariosCeo: number;
  netoCC: number;
  netoRev: number;
  /* Adquisición */
  ventas: number;
  roasCC: number;
  roasRev: number;
  cac: number;
  /* Reparto */
  growth: number;
  socio: number;
}

export function calcularPyL(e: EstadoApp, m: RangoMes): PyL {
  const rev = revenue(e, m);
  const entro = cobrado(e, m);
  /* Una devolución resta en el mes en que se devuelve la plata, en las dos
     columnas: la venta sigue contando en su mes (Revenue y ventas no
     cambian), pero lo devuelto ya no es ganancia ni cash. La comisión de la
     pasarela no se toca: los fees siguen siendo los de los cobros. */
  const dev = totalDevuelto(e, m);
  const cc = entro - dev;
  const fees = feesProcesador(e, m);

  const cs = comisionesDelMes(e, m);
  const { closers, director } = totalComisiones(cs);

  /* Lo pagado al director cargado como gasto se ve en su línea, no en «Otros costos directos»: el total no cambia. */
  const directos = costosDelMes(e, m, "directo");
  const directorCargada = directos.filter(esComisionDeDirectorCargada).reduce((a, g) => a + g.monto, 0);
  const otrosDirectos = directos.reduce((a, g) => a + g.monto, 0) - directorCargada;
  const totalDirectos = closers + director + directorCargada + fees + otrosDirectos;

  const brutoCC = cc - totalDirectos;
  const brutoRev = rev - dev - totalDirectos;

  const gastosOperativos = totalGastos(e, m, "operativo");
  const inversionAds = inversionPublicidad(e, m);

  const operativoCC = brutoCC - gastosOperativos;
  const operativoRev = brutoRev - gastosOperativos;

  const honorariosCeo = totalGastos(e, m, "dueno");
  const netoCC = operativoCC - honorariosCeo;
  const netoRev = operativoRev - honorariosCeo;

  const nVentas = ventasContablesDelMes(e, m).length;

  /* Growth partner y socio cobran del profit. El growth no cobra de las
     ventas marcadas como excluidas de marketing, así que se prorratea. */
  const parte = parteMarketing(e, m);

  /* El % que valía al cierre del período (si cambió, el mes de antes sigue con el suyo). */
  const tasaGrowth = tasaDeComision(e.equipo.find((x) => x.rol === "growth"), undefined, ultimoDia(m));
  const tasaSocio = tasaDeComision(e.equipo.find((x) => x.rol === "socio"), undefined, ultimoDia(m));
  const baseReparto = Math.max(operativoCC, 0);

  return {
    revenue: rev, cobrado: entro, devoluciones: dev, cashCollected: cc, tasaCobro: rev > 0 ? (cc / rev) * 100 : 0,
    comisionCloser: closers, comisionDirector: director + directorCargada, comisionDirectorCargada: directorCargada, feesProcesador: fees,
    otrosDirectos, totalDirectos,
    brutoCC, brutoRev,
    gastosOperativos, inversionAds,
    operativoCC, operativoRev,
    honorariosCeo, netoCC, netoRev,
    ventas: nVentas,
    roasCC: inversionAds > 0 ? cc / inversionAds : 0,
    roasRev: inversionAds > 0 ? rev / inversionAds : 0,
    cac: nVentas > 0 ? inversionAds / nVentas : 0,
    growth: baseReparto * tasaGrowth * parte,
    socio: baseReparto * tasaSocio,
  };
}

/** Qué parte de lo vendido en el período no está excluida de marketing: la
 *  del profit que le toca al growth partner. Se mide sobre lo facturado, como
 *  siempre calculó el reparto; la liquidación de sueldos usa esta misma.
 *  Una venta con cobros que después se canceló sigue en la cuenta: su plata
 *  está en el profit que se reparte (comisionaLoCobrado). */
export function parteMarketing(e: EstadoApp, m: RangoMes): number {
  const canceladas = new Set(e.ventas.filter((v) => v.estado === "cancelada" && comisionaLoCobrado(v) && enRango(v.fecha, m)).map((v) => v.id));
  const conPlata = new Set<string>();
  if (canceladas.size > 0) {
    const ventaDe = new Map(e.cuotas.filter((c) => canceladas.has(c.ventaId)).map((c) => [c.id, c.ventaId] as const));
    for (const p of e.pagos) { const v = ventaDe.get(p.cuotaId); if (v) conPlata.add(v); }
  }
  const ventasMes = [...ventasDelMes(e, m), ...e.ventas.filter((v) => conPlata.has(v.id))];
  const revTotal = ventasMes.reduce((a, v) => a + v.precioAcordado, 0);
  const revMarketing = ventasMes.filter((v) => !v.excluidoMarketing).reduce((a, v) => a + v.precioAcordado, 0);
  return revTotal > 0 ? revMarketing / revTotal : 1;
}

/* ---------- Mora: lo que Yari quiere ver con alarmas ---------- */

export interface CuotaVencida {
  cuotaId: string;
  ventaId: string;
  contacto: string;
  numero: number;
  monto: number;
  vence: string;
  diasAtraso: number;
  pagado: number;
  saldo: number;
  /* El servicio de la venta y quién comisiona esta cuota (el que la heredó o, si
     nadie, el closer de la venta): para ver la mora por producto y por closer. */
  productoId?: string;
  closerId?: string;
}

export function cuotasVencidas(e: EstadoApp, ahora: number = Date.now()): CuotaVencida[] {
  const hoy = ahora;
  const out: CuotaVencida[] = [];
  /* Con índices: el menú lateral la calcula a cada cambio para la alarma. */
  const ventaDe = new Map(e.ventas.map((v) => [v.id, v] as const));
  const pagadoDe = cubiertoPorCuota(e.pagos, e.devoluciones);

  for (const c of e.cuotas) {
    if (c.estado !== "pendiente" || !c.vence) continue;
    const vence = new Date(c.vence).getTime();
    if (vence >= hoy) continue;

    const venta = ventaDe.get(c.ventaId);
    if (!venta || venta.estado !== "activa") continue;

    const pagado = pagadoDe.get(c.id) ?? 0;
    const saldo = c.monto - pagado;
    if (saldo <= 0.01) continue;

    out.push({
      cuotaId: c.id, ventaId: venta.id, contacto: venta.contactoNombre,
      numero: c.numero, monto: c.monto, vence: c.vence,
      diasAtraso: Math.floor((hoy - vence) / 86400000),
      pagado, saldo,
      productoId: venta.productoId, closerId: closerDeCuota(venta, c) || undefined,
    });
  }
  return out.sort((a, b) => b.diasAtraso - a.diasAtraso);
}

/* ---------- Las alarmas de cobranza ----------
   "Que figure como che, Pepe lleva siete días atrasado, 10, 12, 15, 20:
   que salten alarmas" (Yari). Se cuentan clientes (ventas), no cuotas: el
   que debe dos cuotas es una sola persona a la que hay que llamar. Salta
   desde los 7 días; el menú lateral y el Dashboard la muestran solos, y
   cada escalón tiene su chip en Finanzas y su fila en el Dashboard. */

export const UMBRALES_ATRASO = [7, 10, 12, 15, 20] as const;

export interface AlarmaCobranza {
  /* Clientes con alguna cuota vencida hace al menos 7, 10, 12, 15 y 20 días. */
  clientes: Record<(typeof UMBRALES_ATRASO)[number], number>;
  /* Lo que deben, sumado, los que pasaron los 7 días. */
  saldo: number;
  peor?: CuotaVencida;
}

export function alarmaCobranza(e: EstadoApp, vencidas = cuotasVencidas(e)): AlarmaCobranza {
  const peorPorVenta = new Map<string, number>();
  let saldo = 0;
  for (const c of vencidas) {
    if (c.diasAtraso < UMBRALES_ATRASO[0]) continue;
    saldo += c.saldo;
    peorPorVenta.set(c.ventaId, Math.max(peorPorVenta.get(c.ventaId) ?? 0, c.diasAtraso));
  }
  const dias = [...peorPorVenta.values()];
  return {
    clientes: Object.fromEntries(UMBRALES_ATRASO.map((u) => [u, dias.filter((d) => d >= u).length])) as AlarmaCobranza["clientes"],
    saldo,
    peor: vencidas[0] && vencidas[0].diasAtraso >= UMBRALES_ATRASO[0] ? vencidas[0] : undefined,
  };
}

/* Las cuotas de una venta dada de baja no se cobran: no son mora ni plata por cobrar. */
function ventasActivas(e: EstadoApp): Set<string> {
  return new Set(e.ventas.filter((v) => v.estado === "activa").map((v) => v.id));
}

export function tasaDeMora(e: EstadoApp): number {
  const activas = ventasActivas(e);
  const exigibles = e.cuotas.filter((c) => c.vence && new Date(c.vence).getTime() < Date.now() && c.estado !== "cancelada" && activas.has(c.ventaId));
  if (exigibles.length === 0) return 0;
  return (cuotasVencidas(e).length / exigibles.length) * 100;
}

/** Cada cuota pendiente con lo que falta cobrarle. Misma lista para el total
 *  y para el desglose del Panel. */
export function cuotasPorCobrar(e: EstadoApp) {
  const activas = ventasActivas(e);
  const pagadoDe = cubiertoPorCuota(e.pagos, e.devoluciones);
  return e.cuotas
    .filter((c) => c.estado === "pendiente" && activas.has(c.ventaId))
    .map((c) => {
      const pagado = pagadoDe.get(c.id) ?? 0;
      return { cuota: c, pagado, saldo: Math.max(c.monto - pagado, 0) };
    })
    .filter((x) => x.saldo > 0);
}

export function porCobrarTotal(e: EstadoApp): number {
  return cuotasPorCobrar(e).reduce((a, x) => a + x.saldo, 0);
}

/* ---------- Saldo de una venta ---------- */

export function saldoVenta(e: EstadoApp, ventaId: string) {
  const cuotas = e.cuotas.filter((c) => c.ventaId === ventaId);
  const ids = cuotas.map((c) => c.id);
  /* Lo que cubre las cuotas: lo devuelto para volver a pagarlo se vuelve a deber (lib/vuelve-a-pagar.ts). */
  const devuelto = devueltoParaVolverAPagar(e.devoluciones);
  const cobrado = e.pagos.filter((p) => ids.includes(p.cuotaId)).reduce((a, p) => a + p.monto, 0)
    - ids.reduce((a, id) => a + (devuelto.get(id) ?? 0), 0);
  const total = cuotas.reduce((a, c) => a + (c.estado === "cancelada" ? 0 : c.monto), 0);
  return { total, cobrado, saldo: total - cobrado, cuotas: cuotas.sort((a, b) => a.numero - b.numero) };
}

/* ==================================================================
   El detalle de cada renglón del estado de resultados.

   Cada función devuelve, agrupada, la MISMA lista que calcularPyL ya
   suma: pagosDelMes, ventasDelMes, comisionesDelMes y gastosDelMes. No
   hay una cuenta paralela, así que el detalle no puede sumar distinto
   que el renglón que lo abre — y si mañana cambia una fórmula, el
   detalle cambia con ella.
   ================================================================== */

type PagoApp = EstadoApp["pagos"][number];
type CuotaApp = EstadoApp["cuotas"][number];

const normalNombre = (s: string) =>
  s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");

export interface PagoDetallado { pago: PagoApp; cuota?: CuotaApp; venta?: Venta }

/** Ingresos por cliente: lo cobrado (sus pagos del período) y lo facturado
 *  (sus ventas del período), lado a lado. Un pago cuya cuota no tiene venta
 *  igual suma al cobrado, así que va a un grupo propio en vez de perderse. */
export interface IngresoCliente {
  clave: string;
  nombre: string;
  cobrado: number;
  facturado: number;
  pagos: PagoDetallado[];
  ventas: Venta[];
}

export function ingresosPorCliente(e: EstadoApp, m: RangoMes): IngresoCliente[] {
  const cuotaDe = new Map(e.cuotas.map((c) => [c.id, c] as const));
  const ventaDe = new Map(e.ventas.map((v) => [v.id, v] as const));
  const grupos = new Map<string, IngresoCliente>();

  /* La persona es el contacto si la venta lo tiene; si no, el nombre tal
     como se escribió, para no juntar a dos personas distintas sin nombre. */
  const grupoDe = (v?: Venta): IngresoCliente => {
    const clave = !v ? "sin-venta" : v.contactoId ? `c:${v.contactoId}` : `n:${normalNombre(v.contactoNombre)}`;
    let g = grupos.get(clave);
    if (!g) {
      g = {
        clave, nombre: v ? (v.contactoNombre.trim() || "Sin nombre") : "Pagos sin venta",
        cobrado: 0, facturado: 0, pagos: [], ventas: [],
      };
      grupos.set(clave, g);
    }
    return g;
  };

  for (const p of pagosDelMes(e, m)) {
    const cuota = cuotaDe.get(p.cuotaId);
    const venta = cuota ? ventaDe.get(cuota.ventaId) : undefined;
    const g = grupoDe(venta);
    g.cobrado += p.monto;
    g.pagos.push({ pago: p, cuota, venta });
  }
  for (const v of ventasDelMes(e, m)) {
    const g = grupoDe(v);
    g.facturado += v.precioAcordado;
    g.ventas.push(v);
  }

  for (const g of grupos.values()) {
    g.pagos.sort((a, b) => +new Date(b.pago.fecha) - +new Date(a.pago.fecha));
    g.ventas.sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha));
  }
  return [...grupos.values()].sort((a, b) =>
    b.cobrado - a.cobrado || b.facturado - a.facturado || a.nombre.localeCompare(b.nombre, "es"));
}

/** Comisiones de closers por persona, y dentro, venta por venta. Quien no
 *  comisiona (Yari) aparece igual, en cero: explica por qué esas ventas no
 *  suman. */
export interface ComisionesCloser {
  clave: string;
  closerId?: string;
  nombre: string;
  tasa: number;
  sinComision: boolean;
  total: number;
  ventas: ComisionVenta[];
}

export function comisionesPorCloser(e: EstadoApp, m: RangoMes): ComisionesCloser[] {
  const grupos = new Map<string, ComisionesCloser>();
  for (const c of comisionesDelMes(e, m)) {
    const clave = c.closerId ?? "sin-closer";
    let g = grupos.get(clave);
    if (!g) {
      const x = e.equipo.find((q) => q.id === c.closerId);
      g = {
        clave, closerId: c.closerId, nombre: c.closerNombre,
        tasa: tasaDeComision(x, undefined, ultimoDia(m)), sinComision: c.sinComision, total: 0, ventas: [],
      };
      grupos.set(clave, g);
    }
    g.total += c.comisionCloser;
    g.ventas.push(c);
  }
  for (const g of grupos.values()) g.ventas.sort((a, b) => b.comisionCloser - a.comisionCloser);
  return [...grupos.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, "es"));
}

/** Comisión del director, venta por venta. Las que no le dejan nada (las
 *  cerró Yari, o no tienen director) suman cero: se cuentan aparte. */
export function comisionesDelDirector(e: EstadoApp, m: RangoMes): { ventas: ComisionVenta[]; sinComision: number } {
  const todas = comisionesDelMes(e, m);
  const ventas = todas.filter((c) => c.comisionDirector !== 0).sort((a, b) => b.comisionDirector - a.comisionDirector);
  return { ventas, sinComision: todas.length - ventas.length };
}

/** Lo que se quedó cada procesador, pago por pago. Los pagos sin fee
 *  (transferencias, USDT) no suman nada: se cuentan aparte. */
export interface FeesProcesador {
  clave: string;
  procesadorId?: string;
  nombre: string;
  total: number;
  pagos: PagoDetallado[];
}

export function feesPorProcesador(e: EstadoApp, m: RangoMes): { procesadores: FeesProcesador[]; sinFee: number } {
  const cuotaDe = new Map(e.cuotas.map((c) => [c.id, c] as const));
  const ventaDe = new Map(e.ventas.map((v) => [v.id, v] as const));
  const grupos = new Map<string, FeesProcesador>();
  let sinFee = 0;
  for (const p of pagosDelMes(e, m)) {
    if (p.feeMonto === 0) { sinFee++; continue; }
    const clave = p.procesadorId ?? "sin-medio";
    let g = grupos.get(clave);
    if (!g) {
      g = {
        clave, procesadorId: p.procesadorId,
        nombre: e.procesadores.find((x) => x.id === p.procesadorId)?.nombre ?? "Sin medio de pago",
        total: 0, pagos: [],
      };
      grupos.set(clave, g);
    }
    const cuota = cuotaDe.get(p.cuotaId);
    g.total += p.feeMonto;
    g.pagos.push({ pago: p, cuota, venta: cuota ? ventaDe.get(cuota.ventaId) : undefined });
  }
  for (const g of grupos.values()) g.pagos.sort((a, b) => b.pago.feeMonto - a.pago.feeMonto);
  return {
    procesadores: [...grupos.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, "es")),
    sinFee,
  };
}

/** Los gastos de un bloque del P&L por categoría, cada una con sus gastos.
 *  Es gastosPorCategoria con la lista adentro. */
export interface GastosCategoria { categoria: string; total: number; gastos: Gasto[] }

export function gastosPorCategoriaDetalle(e: EstadoApp, m: RangoMes, grupo?: Gasto["grupo"]): GastosCategoria[] {
  const grupos = new Map<string, GastosCategoria>();
  for (const g of costosDelMes(e, m, grupo)) {
    let c = grupos.get(g.categoria);
    if (!c) { c = { categoria: g.categoria, total: 0, gastos: [] }; grupos.set(g.categoria, c); }
    c.total += g.monto;
    c.gastos.push(g);
  }
  for (const c of grupos.values()) c.gastos.sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha) || b.monto - a.monto);
  return [...grupos.values()].sort((a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria, "es"));
}
