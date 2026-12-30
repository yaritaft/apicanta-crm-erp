import type { Arqueo, EstadoApp, Gasto, ID, Moneda } from "./types";
import { fechaDeAcreditacion, retenciones } from "./acreditacion";
import { arqueoEnSuCuenta, enSuCuenta } from "./cuenta-unificada";
import { esDevolucionConfirmada, pesosQueSalieron } from "./devoluciones";
import { aMonedaBase, fechaDePago, montoOriginalConSigno } from "./gastos";
import { FUENTES_DE_SALDO } from "./saldos-reales";
import { cuentaDeGasto } from "./traspasos";
import { noSalioDeLaCaja } from "./bolsillo";

/* ==================================================================
   Lo que se cargó después de contar una cuenta, con fecha de antes.

   Aldana (11/12), conciliando la Financiera con su portal: «Pago a Daniel (Setter) del 4/11: ya está cargado por 601,56 pero el saldo no lo
   descontó». Se cargó el 14/11 con la fecha del pago, el 4/11. El arqueo del 8/11 ya había contado la Financiera USD, y lo que la app espera
   de una cuenta parte del último conteo y suma lo que pasó DESPUÉS: un movimiento con fecha anterior al conteo no lo baja ningún saldo.

   Si el conteo fue con el saldo real (el banco, el portal), ese movimiento ya estaba adentro y no hay nada que hacer. Si se contó con lo que
   decía la app, falta. La app no puede saberlo: lo pregunta. Cada movimiento así aparece en Saldos y en el arqueo hasta que alguien decide:
     · «Ya estaba en el conteo» → queda anotado en ese arqueo (`revisados`) y no se vuelve a preguntar.
     · «Descontarlo hoy» → un ajuste de «Sólo en la caja» con la fecha de hoy por lo mismo que movió el original (`extra.ajusteDe`): baja (o sube)
       la cuenta desde ahora sin tocar el original ni el estado de resultados.

   Las cuentas que se leen solas (Mercury, Stripe, USDT Trust, Bank of America) no entran: su conteo es siempre el saldo real. Lo cargado hasta
   `CONTROL_DESDE` quedó conciliado con el portal de la financiera el 11/12 y no se vuelve a abrir.

   Sin React ni red.
   ================================================================== */

/* Hasta acá, lo cargado quedó conciliado con el portal de la financiera (los ajustes de Aldana del 11/12). */
export const CONTROL_DESDE = "2026-12-11T03:00:00.000Z";

export const CATEGORIA_AJUSTE_DE_SALDO = "Ajuste de saldo";

export type TipoCargado = "gasto" | "cobro" | "devolucion";

export interface CargadoDespues {
  /* El id del gasto, cobro o devolución. */
  id: ID;
  tipo: TipoCargado;
  texto: string;
  cuentaId: ID;
  cuenta: string;
  moneda: Moneda;
  /* Lo que le hizo a la cuenta, en su moneda: positivo si entró plata, negativo si salió. */
  efecto: number;
  /* Lo mismo en la moneda base, para sumar. */
  efectoBase: number;
  /* Cuándo pasó la plata y cuándo se cargó. */
  fecha: string;
  cargado: string;
  /* El conteo que no lo vio. */
  arqueoId: ID;
  arqueoFecha: string;
}

/* Lo que se decidió sobre un movimiento cargado después de ese arqueo. */
export interface Revisado {
  decision: "en-el-conteo";
  por?: string;
  en: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Los movimientos cargados después de contar su cuenta, con fecha anterior al conteo, sobre los que nadie decidió todavía. Del más nuevo al más viejo. */
export function cargadosDespuesDeContar(e: EstadoApp, ahoraIso: string, desde: string = CONTROL_DESDE): CargadoDespues[] {
  const ahora = Date.parse(ahoraIso);
  const piso = Date.parse(desde);
  /* dLocal vive en la Financiera: lo que se cargó ahí se mira en la cuenta en la que está la plata. */
  const x = enSuCuenta(e, ahoraIso);
  const arqueos = [...(e.arqueos ?? [])]
    .filter((a) => Date.parse(a.fecha) <= ahora)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((a) => ({ a, contadas: new Set(arqueoEnSuCuenta(a, e.procesadores, ahoraIso).saldos.map((s) => s.procesadorId)) }));
  if (!arqueos.length) return [];

  /* Lo que ya se resolvió: un ajuste que lo descuenta o la decisión anotada en el arqueo. */
  const ajustados = new Set(e.gastos.map((g) => g.extra?.ajusteDe).filter((v): v is string => typeof v === "string"));
  const revisado = (a: Arqueo, id: ID) => Boolean((a.revisados as Record<string, unknown> | undefined)?.[id]);

  const base = e.ajustes.monedaBase;
  const tc = e.ajustes.tipoCambio;
  const nombre = (id: ID) => e.procesadores.find((p) => p.id === id)?.nombre ?? id;
  const monedaDe = (id: ID): Moneda => x.procesadores.find((p) => p.id === id)?.moneda ?? e.procesadores.find((p) => p.id === id)?.moneda ?? "USD";

  const out: CargadoDespues[] = [];
  const mirar = (tipo: TipoCargado, id: ID, texto: string, cuentaId: ID | undefined, fecha: string, cargado: string | undefined, efecto: number) => {
    if (!cuentaId || cuentaId in FUENTES_DE_SALDO || !cargado || Date.parse(cargado) < piso) return;
    if (ajustados.has(id) || !Number.isFinite(efecto) || !r2(efecto)) return;
    const t = Date.parse(fecha);
    /* El primer conteo de esa cuenta en o después del día de la plata. Si se guardó después de cargarlo, el conteo lo pudo ver: no hay nada que preguntar. */
    const conteo = arqueos.find(({ a, contadas }) => Date.parse(a.fecha) >= t && contadas.has(cuentaId))?.a;
    if (!conteo || Date.parse(conteo.creadoEn || conteo.fecha) >= Date.parse(cargado) || revisado(conteo, id)) return;
    const moneda = monedaDe(cuentaId);
    out.push({
      id, tipo, texto, cuentaId, cuenta: nombre(cuentaId), moneda, efecto: r2(efecto),
      efectoBase: r2(moneda === base ? efecto : aMonedaBase(efecto, moneda, base, tc)),
      fecha, cargado, arqueoId: conteo.id, arqueoFecha: conteo.fecha,
    });
  };

  for (const g of x.gastos) {
    /* El costo de un pase ya está en el pase; el cierre de una liquidación no sale de ninguna cuenta; un ajuste es la respuesta, no la pregunta. */
    if (g.extra?.traspasoId || g.extra?.liquidacionId || g.extra?.ajusteDe || noSalioDeLaCaja(g)) continue;
    const cuenta = cuentaDeGasto(g, x.procesadores);
    mirar("gasto", g.id, g.concepto || g.categoria, cuenta, fechaDePago(g), g.creadoEn, cuenta ? -efectoDeGasto(g, monedaDe(cuenta), tc) : NaN);
  }

  const retencion = retenciones(x.procesadores);
  const cliente = new Map((x.ventas ?? []).map((v) => [v.id, v.contactoNombre] as const));
  const ventaDeCuota = new Map((x.cuotas ?? []).map((c) => [c.id, c.ventaId] as const));
  for (const p of x.pagos) {
    if (!p.procesadorId) continue;
    const enPesos = monedaDe(p.procesadorId) === "ARS";
    const tcp = p.tipoCambio ?? tc;
    const efecto = enPesos ? (p.montoArs ?? (tcp > 0 ? p.monto * tcp : NaN)) - (tcp > 0 ? p.feeMonto * tcp : 0) : p.monto - p.feeMonto;
    const quien = cliente.get(ventaDeCuota.get(p.cuotaId) ?? "");
    mirar("cobro", p.id, quien ? `Cobro de ${quien}` : "Cobro", p.procesadorId, fechaDeAcreditacion(p, retencion), p.creadoEn, efecto);
  }

  for (const d of x.devoluciones ?? []) {
    if (!d.procesadorId || !esDevolucionConfirmada(d)) continue;
    const efecto = monedaDe(d.procesadorId) === "ARS" ? -pesosQueSalieron(x, d) : -d.monto;
    const quien = cliente.get(d.ventaId ?? "");
    mirar("devolucion", d.id, quien ? `Devolución a ${quien}` : "Devolución", d.procesadorId, d.fecha, d.creadoEn, efecto);
  }

  return out.sort((a, b) => b.cargado.localeCompare(a.cargado));
}

/** Lo que un gasto sacó de su cuenta, en la moneda de la cuenta (positivo = salió). Igual que el saldo esperado (`saldosEsperados`). */
function efectoDeGasto(g: Gasto, moneda: Moneda, tc: number): number {
  if (moneda !== "ARS") return g.monto;
  const original = montoOriginalConSigno(g);
  if (original?.moneda === "ARS") return original.monto;
  return tc > 0 ? g.monto * tc : NaN;
}

/** El ajuste que descuenta hoy lo que el conteo no vio: «Sólo en la caja», en la cuenta y la moneda del original, por lo mismo que movió. */
export function ajusteDeLoCargadoDespues(
  c: CargadoDespues, ctx: { base: Moneda; tipoCambio: number; ahora: string },
): Omit<Gasto, "id"> {
  /* Un gasto resta plata: lo que salió de la cuenta va en positivo y lo que entró, como plata que volvió (en negativo). */
  const sale = -c.efecto;
  const enBase = c.moneda === ctx.base ? sale : aMonedaBase(sale, c.moneda, ctx.base, ctx.tipoCambio);
  const dia = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
  const extra: Record<string, unknown> = { cuentaId: c.cuentaId, cuenta: c.cuenta, ajusteDe: c.id, arqueoId: c.arqueoId };
  if (sale < 0) extra.ingreso = true;
  if (c.moneda !== ctx.base) { extra.montoOriginal = r2(Math.abs(sale)); extra.monedaOriginal = c.moneda; extra.tipoCambio = ctx.tipoCambio; }
  return {
    categoria: CATEGORIA_AJUSTE_DE_SALDO,
    grupo: "caja",
    concepto: `Ajuste: ${c.texto} del ${dia(c.fecha)} no estaba en el arqueo del ${dia(c.arqueoFecha)}`,
    monto: r2(enBase),
    moneda: ctx.base,
    fecha: ctx.ahora,
    recurrente: false,
    creadoEn: ctx.ahora,
    extra,
  };
}

/** El arqueo con la decisión anotada: ese movimiento ya estaba en lo que se contó. */
export function anotarEnElConteo(a: Arqueo, id: ID, por: string | undefined, ahora: string): Arqueo {
  const revisados = { ...((a.revisados as Record<string, Revisado> | undefined) ?? {}), [id]: { decision: "en-el-conteo" as const, ...(por ? { por } : {}), en: ahora } };
  return { ...a, revisados };
}
