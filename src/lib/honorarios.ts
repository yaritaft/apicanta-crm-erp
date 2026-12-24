import type {
  PagadoPorFuera,
  AlcanceVentas, BaseMedicion, ConceptoPago, Devolucion, DesgloseLinea, EntradaLiquidacion, EscalaCierre, EsquemaPago, EstadoApp, ExtraLiquidacion,
  Gasto, ID, ItemDesglose, LineaLiquidada, Liquidacion, ListaDesglose, MiembroEquipo, Moneda, Pago, PersonaLiquidada,
  PasoDesglose, ResultadoLiquidacion, TasaVigente, TipoConcepto, Venta,
} from "./types";
import type { RangoMes } from "./metricas";
import { calcularPyL, closerDeCuota, cobraEnFecha, costosDelMes, pagosDelMes, parteMarketing, tasaDeComision, ventasDelMes } from "./finanzas";
import { comisionaLoCobrado, comprobanteRechazado } from "./comision";
import { cobrosDevueltos, devolucionesDeCobrosDeMas } from "./vuelve-a-pagar";
import { esPeriodo, finDelDia, moverPeriodo, nombrePeriodo, periodoDe, rangoDePeriodo } from "./periodos";
import { aMonedaBase, categoriaDe, normalizar } from "./gastos";
import { totalMarcados } from "./pagos-equipo";
import { grupoDeLinea } from "./equipo-por-tipo";
import { fechaLarga, money, num, pct, tasaTexto } from "./format";
import {
  conCorreccion, plataPaso, desgloseBono, desgloseDeudaQueEntra, desgloseDeudaQueSale, desgloseFijo, desgloseMedido, desglosePieza,
  desgloseReversa, LIMITE_LISTA, listaDeAgendas, listaDeCobros, listaDeItems, listaDeVentas, paso,
  type CobroContado, type CobroExcluido, type Fuente, type PartesProfit,
} from "./desglose";
import { devolucionesDelMes, liquidadaEn, mesDeLiquidacion, reversasDeComision, type OpcionesDeReversas, type ParteReversa, type Reversa } from "./devoluciones";
import { descuentaPorCierre, descuentoDesde, diaSinCierreDe, reglaDeCierre, ventasSinCierre } from "./cierre-del-dia";
import { instanteDeAgenda } from "./resells-agendados";
import { cierreDeResells, escalaNormal, rangoDeEscala, tasaDeEscala, textoDeEscala, textoDelCierre, type CierreDeResells } from "./escala-cierre";
import { diaAnterior, diaSiguiente, reglasConHistoria, versionesDe } from "./versiones-regla";

/* ==================================================================
   Honorarios: lo que cobra cada uno y la liquidación de cada mes.

   Lo que cobra una persona es una lista de conceptos: un fijo, un bono
   que se decide al liquidar, un porcentaje, un monto por cada tramo o una
   tarifa por pieza. Cada variable dice sobre qué se mide —cash collected,
   cash post pasarelas, lo facturado, el profit, ventas, llamadas o una
   cantidad que se carga a mano— y, si sale de las ventas, de cuáles.

   Lo medido sale de las mismas funciones que Finanzas (pagosDelMes,
   ventasDelMes, calcularPyL): la comisión de un closer en la liquidación
   es la del renglón de Finanzas, no una cuenta paralela que pueda dar
   distinto. Sin React, para poder probarlo contra la base real.
   ================================================================== */

/* ---------- Lo que la pantalla ofrece elegir ---------- */

export const TIPOS_CONCEPTO: { tipo: TipoConcepto; nombre: string; sub: string }[] = [
  { tipo: "fijo", nombre: "Fijo mensual", sub: "Un monto todos los meses: sueldo, abono, honorario." },
  { tipo: "bono", nombre: "Bono", sub: "Un monto que se decide al liquidar: lo ganó o no." },
  { tipo: "porcentaje", nombre: "Comisión (%)", sub: "Un porcentaje de algo que se mide: cash, profit, lo facturado." },
  { tipo: "tramo", nombre: "Por cada tramo", sub: "Un monto por cada tanto de algo: US$ 500 cada US$ 100.000, US$ 100 cada 15 llamadas." },
  { tipo: "unidad", nombre: "Por pieza", sub: "Una tarifa por unidad; cuántas, se carga al liquidar: reels, sesiones, minutos." },
];

export interface InfoBase {
  base: BaseMedicion;
  nombre: string;
  sub: string;
  /* Se mide en plata (y no en cantidad). */
  plata: boolean;
  /* Sale de las ventas: se elige de cuáles. */
  deVentas: boolean;
}

export const BASES: InfoBase[] = [
  { base: "cash-neto", nombre: "Cash collected post pasarelas", sub: "Lo que entró menos la comisión del procesador (Stripe, Hotmart, dLocal…).", plata: true, deVentas: true },
  { base: "cash", nombre: "Cash collected", sub: "Todo lo que entró, antes de la comisión del procesador.", plata: true, deVentas: true },
  { base: "facturado", nombre: "Facturado", sub: "El valor total de las ventas cerradas en el mes.", plata: true, deVentas: true },
  { base: "profit", nombre: "Profit", sub: "El resultado operativo del mes: lo cobrado menos costos, gastos y sueldos.", plata: true, deVentas: false },
  { base: "ventas", nombre: "Ventas cerradas", sub: "Cuántas ventas se cerraron en el mes.", plata: false, deVentas: true },
  { base: "llamadas", nombre: "Llamadas agendadas", sub: "Las que se reservaron en el mes en la Agenda, sin las canceladas.", plata: false, deVentas: false },
  { base: "llamadas-hechas", nombre: "Llamadas hechas", sub: "Las que se hicieron en el mes, según la Agenda.", plata: false, deVentas: false },
  /* Lili (26/10): las llamadas de resell no traen utm_source desde que entran por «Próximos pasos»; se cuentan de su agenda. */
  { base: "resells", nombre: "Resells agendados", sub: "Las llamadas de resell y de testimonio del mes (la agenda de resells de Customer Success, por el día de la llamada), sin las canceladas.", plata: false, deVentas: false },
  { base: "manual", nombre: "Una cantidad que cargás al liquidar", sub: "Lo que la app no mide sola: se escribe cada mes.", plata: false, deVentas: false },
];

export const infoBase = (b?: BaseMedicion): InfoBase => BASES.find((x) => x.base === b) ?? BASES[BASES.length - 1];

export const ALCANCES: { alcance: AlcanceVentas; nombre: string; sub: string }[] = [
  { alcance: "closer", nombre: "Las que cerró como closer", sub: "Las ventas donde figura como vendedor." },
  { alcance: "setter", nombre: "Las que agendó como setter", sub: "Las ventas donde figura como setter." },
  { alcance: "director", nombre: "Las que dirige como director", sub: "Las ventas que llevan su nombre como director comercial." },
  { alcance: "todas", nombre: "Todas las ventas del negocio", sub: "Las de toda la empresa, las haya vendido quien las haya vendido." },
];

/* En qué renglón de Finanzas cae lo que se le paga a alguien, si no se
   eligió otra cosa. Setters es costo directo, como siempre lo cargó la
   planilla; lo demás, gasto operativo. */
export function categoriaPorDefecto(m: Pick<MiembroEquipo, "rol" | "puesto">): string {
  if (m.rol === "setter") return "Setters";
  const p = normalizar(m.puesto ?? "");
  if (/film|camar|grabac/.test(p)) return "Filmmaker";
  if (/edic|editor/.test(p)) return "Edición de contenido";
  return "Equipo / Salarios";
}

/* ---------- Períodos: un mes, "2026-09" ----------
   Viven en lib/periodos.ts; se reexportan para quien los importaba de acá. */

export { esPeriodo, moverPeriodo, nombrePeriodo, periodoDe, rangoDePeriodo };

export const idLiquidacion = (periodo: string) => `liq_${periodo}`;
export const idEsquema = (miembroId: ID) => `hon_${miembroId}`;
export const claveEntrada = (miembroId: ID, conceptoId: ID) => `${miembroId}:${conceptoId}`;

/* ---------- Formato ---------- */

const r2 = (n: number) => Math.round(n * 100) / 100;

/* Con centavos sólo si los tiene: "US$ 1.700", "US$ 3.456,78". */
export function plata(n: number, moneda: Moneda): string {
  return money(n, moneda, Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2);
}

/* «octubre»: el mes solo, para decir de cuál viene o a cuál pasa algo. */
const mesCorto = (periodo: string) => nombrePeriodo(periodo).split(" ")[0].toLowerCase();

const cant = (n: number, uno: string, varios: string) => `${num(n, Number.isInteger(n) ? 0 : 2)} ${n === 1 ? uno : varios}`;

/* Los que "no comisionan" (Yari): sus ventas no le dejan comisión a nadie. */
export function quienesNoComisionan(e: Pick<EstadoApp, "equipo">): string {
  const nombres = e.equipo.filter((x) => x.sinComision).map((x) => x.nombre.split(" ")[0]);
  return nombres.length ? nombres.join(" y ") : "quien no comisiona";
}

/* ---------- La frase de cada concepto ---------- */

const PORCENTAJE_DE: Partial<Record<BaseMedicion, string>> = {
  "cash": "del cash collected",
  "cash-neto": "del cash collected post pasarelas",
  "facturado": "de lo facturado",
  "profit": "del profit",
};

const DE_LAS_VENTAS: Record<AlcanceVentas, string> = {
  closer: "de las ventas que cerró",
  setter: "de las ventas que agendó",
  director: "de las ventas que dirige",
  todas: "del negocio",
};

/* "venta que cerró" / "ventas que cerró": el verbo no cambia con el número. */
const VENTAS_DE: Record<AlcanceVentas, [string, string]> = {
  closer: ["venta que cerró", "ventas que cerró"],
  setter: ["venta que agendó", "ventas que agendó"],
  director: ["venta que dirige", "ventas que dirige"],
  todas: ["venta del negocio", "ventas del negocio"],
};

type Catalogos = Pick<EstadoApp, "equipo" | "productos" | "ajustes"> & Partial<Pick<EstadoApp, "embudos">>;

/* "por cada 15 llamadas", pero "por cada llamada": con uno, sin el número. */
const porCada = (n: number, [uno, varios]: [string, string]) =>
  n === 1 ? uno : `${num(n, Number.isInteger(n) ? 0 : 2)} ${varios}`;

function filtros(c: ConceptoPago, e: Catalogos, hermanos?: ConceptoPago[]): string[] {
  const out: string[] = [];
  const nombresDe = (ids: ID[]) => ids.map((id) => e.productos.find((p) => p.id === id)?.nombre).filter(Boolean);
  if (c.productoIds?.length) {
    const nombres = nombresDe(c.productoIds);
    if (nombres.length) out.push(`sólo ${nombres.join(", ")}`);
  } else if (hermanos) {
    /* Los servicios que tienen su propio %: en ésos no vale esta comisión. */
    const propios = nombresDe([...serviciosConComisionPropia(hermanos, c)]);
    if (propios.length) out.push(`menos ${propios.join(", ")}, que ${propios.length === 1 ? "tiene su propio %" : "tienen su propio %"}`);
  }
  if (c.sinEmbudoIds?.length) {
    const nombres = c.sinEmbudoIds.map((id) => e.embudos?.find((x) => x.id === id)?.nombre ?? "una estrategia borrada");
    out.push(`sin ${nombres.length === 1 ? "la estrategia" : "las estrategias"} ${nombres.join(" y ")}`);
  }
  if (c.siempreEmbudoIds?.length && c.productoIds?.length) {
    const nombres = c.siempreEmbudoIds.map((id) => e.embudos?.find((x) => x.id === id)?.nombre ?? "una estrategia borrada");
    out.push(`y todas las de ${nombres.length === 1 ? "la estrategia" : "las estrategias"} ${nombres.join(" y ")}, sea cual sea el servicio`);
  }
  if (c.sinVentasSinComision && (c.alcance ?? "todas") === "todas") out.push(`sin las que cerró ${quienesNoComisionan(e)}`);
  if (c.sinExcluidasMarketing) out.push("sin las excluidas de marketing");
  if (inicioDeVentas(c)) out.push("sólo ventas cerradas desde el inicio");
  if (c.base === "cash-neto" && c.procesadoresDeTodas) out.push("restando los procesadores de pago de todas las ventas del mes");
  /* Una comisión de ventas va directo sobre su base: no resta lo que cobra otro (eso sólo lo hace el profit propio, con
     `descuentaComisionDe`). Se dice en la regla para que nadie tenga que preguntarlo. */
  if (esComisionDeVentas(c)) out.push(c.alcance === "closer" ? "sin restar lo que cobra el director" : "sin restar lo que cobran los closers");
  if (c.profitPropio && c.descuentaComisionDe?.length) {
    const nombres = c.descuentaComisionDe.map((id) => e.equipo.find((m) => m.id === id)?.nombre).filter(Boolean);
    if (nombres.length) out.push(`restando antes la comisión de ${nombres.join(" y ")}`);
  }
  /* El profit es el resultado operativo: lo que se lleva el CEO se resta después. Aldana preguntó si entraba. */
  if (c.base === "profit") {
    out.push(c.profitPropio && c.reembolsosSoloDeLoSuyo ? "con los reembolsos de sus ventas ya descontados (los de ventas que no le suman no le restan)" : "con los reembolsos a clientes ya descontados",
      "antes de los honorarios del CEO");
  }
  return out;
}

/* Lo que se mide, con su alcance: "del cash collected post pasarelas de las
   ventas que cerró", "llamadas agendadas con utm_source Resell". */
function queSeMide(c: ConceptoPago, e: Catalogos, cada?: number, hermanos?: ConceptoPago[]): string {
  const b = c.base ?? "manual";
  const alcance = c.alcance ?? "todas";
  const extra = filtros(c, e, hermanos);
  const conFiltros = (s: string) => (extra.length ? `${s} (${extra.join(", ")})` : s);
  const n = cada ?? 0;
  switch (b) {
    case "cash": case "cash-neto": case "facturado": case "profit": {
      if (cada !== undefined) {
        const nombre = { "cash": "cash collected", "cash-neto": "cash collected post pasarelas", "facturado": "facturación", "profit": "profit" }[b];
        return conFiltros(`${plata(n, e.ajustes.monedaBase)} de ${nombre}${b === "profit" ? " del mes" : ` ${DE_LAS_VENTAS[alcance]}`}`);
      }
      return conFiltros(`${PORCENTAJE_DE[b]}${b === "profit" ? (c.profitPropio ? " propio" : " del mes") : ` ${DE_LAS_VENTAS[alcance]}`}`);
    }
    case "ventas":
      return conFiltros(cada !== undefined ? porCada(n, VENTAS_DE[alcance]) : `de las ${VENTAS_DE[alcance][1]}`);
    case "llamadas": case "llamadas-hechas": {
      const que: [string, string] = b === "llamadas" ? ["llamada agendada", "llamadas agendadas"] : ["llamada hecha", "llamadas hechas"];
      const utm = c.utmSource?.trim() ? ` con utm_source ${c.utmSource.trim()}` : "";
      return cada !== undefined ? `${porCada(n, que)}${utm}` : `de las ${que[1]}${utm}`;
    }
    case "resells":
      return cada !== undefined ? porCada(n, ["resell agendado", "resells agendados"]) : "de los resells agendados";
    default: {
      const unidad = c.unidad?.trim() || "unidades";
      return cada !== undefined ? porCada(n, [unidad, unidad]) : `de lo que se cargue a mano (${unidad})`;
    }
  }
}

function vigenciaTexto(c: Pick<ConceptoPago, "desde" | "hasta">): string {
  const d = (s: string) => fechaLarga(`${s.slice(0, 10)}T12:00:00`);
  if (c.desde && c.hasta) return `del ${d(c.desde)} al ${d(c.hasta)}`;
  if (c.desde) return `desde el ${d(c.desde)}`;
  if (c.hasta) return `hasta el ${d(c.hasta)}`;
  return "";
}

/** Si lo que sobra de un mes pasa al que sigue: sólo en los tramos de cantidades (resells, llamadas, ventas), no en los de plata. */
export const acumula = (c: Pick<ConceptoPago, "tipo" | "base" | "acumulaDesde">): boolean =>
  c.tipo === "tramo" && Boolean(c.acumulaDesde) && !infoBase(c.base).plata;

/** La regla dicha en castellano: "15% del cash collected post pasarelas de
 *  las ventas que cerró", "US$ 500 por cada US$ 100.000 de cash collected
 *  post pasarelas del negocio". Con `hermanos` (todo lo que cobra la
 *  persona), la comisión general dice qué servicios quedan afuera porque
 *  tienen su propio %. */
export function describirConcepto(c: ConceptoPago, e: Catalogos, hermanos?: ConceptoPago[]): string {
  const M = (n?: number) => plata(n ?? 0, c.moneda);
  let frase: string;
  switch (c.tipo) {
    case "fijo": frase = `${M(c.monto)} por mes`; break;
    case "bono": frase = `${M(c.monto)} si lo gana${c.condicion?.trim() ? ` (${c.condicion.trim()})` : ""}`; break;
    case "porcentaje": {
      const escala = escalaDe(c);
      frase = escala
        ? `${rangoDeEscala(escala, c.tasa ?? 0)} ${queSeMide(c, e, undefined, hermanos)}, según su % de cierre de resell del mes (${textoDeEscala(escala, c.tasa ?? 0)})`
        : `${pct((c.tasa ?? 0) * 100, decimalesTasa(c.tasa))} ${queSeMide(c, e, undefined, hermanos)}`;
      break;
    }
    case "tramo": frase = `${M(c.monto)} por cada ${queSeMide(c, e, c.cada ?? 0)}${acumula(c) ? "; lo que sobra pasa al mes que sigue" : ""}`; break;
    case "unidad": frase = `${M(c.monto)} por ${c.unidad?.trim() || "pieza"}`; break;
  }
  const v = vigenciaTexto(c);
  return v ? `${frase} · ${v}` : frase;
}

/* 15%, 12,5% o 7,25%: los decimales que tenga, hasta dos. */
export function decimalesTasa(t?: number): number {
  const x = Math.round((t ?? 0) * 1e6) / 1e4;
  return Number.isInteger(x) ? 0 : Number.isInteger(Math.round(x * 1e3) / 1e2) ? 1 : 2;
}

const PORCENTAJE_CORTO: Partial<Record<BaseMedicion, string>> = {
  "cash": "del cash", "cash-neto": "del cash post pasarelas", "facturado": "de lo facturado", "profit": "del profit",
};
const TRAMOS_DE: Record<BaseMedicion, string> = {
  "cash": "cash", "cash-neto": "cash", "facturado": "facturación", "profit": "profit",
  "ventas": "ventas", "llamadas": "llamadas", "llamadas-hechas": "llamadas", "resells": "resells", "manual": "cantidad",
};

/** Lo que cobra alguien, en una línea: "US$ 1.700 fijo + bono + tramos de
 *  cash", "15% del cash post pasarelas", "5 tarifas por pieza". */
export function resumenEsquema(esq: EsquemaPago | undefined): string {
  if (!esq || esq.conceptos.length === 0) return esq?.pendiente?.trim() ? "A definir" : "Sin cargar";
  /* Una regla por renglón, la que vale hoy: las versiones de antes son historia (lib/versiones-regla.ts). */
  return resumenDe(reglasConHistoria(esq.conceptos, hoyIso()).map((r) => r.actual));
}

function resumenDe(conceptos: ConceptoPago[]): string {
  const esq = { conceptos };
  const porMoneda = new Map<Moneda, number>();
  for (const c of esq.conceptos) {
    if (c.tipo === "fijo") porMoneda.set(c.moneda, (porMoneda.get(c.moneda) ?? 0) + (c.monto ?? 0));
  }
  const partes = [...porMoneda.entries()].map(([m, n]) => `${plata(n, m)} fijo`);
  const bonos = esq.conceptos.filter((c) => c.tipo === "bono").length;
  if (bonos) partes.push(bonos === 1 ? "bono" : `${bonos} bonos`);
  for (const c of esq.conceptos) {
    if (c.tipo !== "porcentaje") continue;
    const escala = escalaDe(c);
    partes.push(`${escala ? `${rangoDeEscala(escala, c.tasa ?? 0)} según cierre` : pct((c.tasa ?? 0) * 100, decimalesTasa(c.tasa))} ${PORCENTAJE_CORTO[c.base ?? "cash"] ?? ""}`.trim());
  }
  const tramos = [...new Set(esq.conceptos.filter((c) => c.tipo === "tramo").map((c) => TRAMOS_DE[c.base ?? "manual"]))];
  if (tramos.length) partes.push(`tramos de ${tramos.join(" y ")}`);
  const piezas = esq.conceptos.filter((c) => c.tipo === "unidad").length;
  if (piezas) partes.push(piezas === 1 ? "1 tarifa por pieza" : `${piezas} tarifas por pieza`);
  return partes.join(" + ");
}

/* ---------- Vigencia ---------- */

const DIA = 86400000;
const diaLocal = (s: string, fin = false) => {
  const [a, m, d] = s.slice(0, 10).split("-").map(Number);
  return fin ? finDelDia(new Date(a, m - 1, d)) : new Date(a, m - 1, d);
};
const diasEntre = (a: Date, b: Date) =>
  Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime()
    - new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()) / DIA) + 1;

/** La parte del mes en la que el concepto vale, o null si no vale ningún día. */
export function vigenciaEnMes(c: Pick<ConceptoPago, "desde" | "hasta">, r: RangoMes) {
  const desde = c.desde ? diaLocal(c.desde) : r.desde;
  const hasta = c.hasta ? diaLocal(c.hasta, true) : r.hasta;
  const d = desde > r.desde ? desde : r.desde;
  const h = hasta < r.hasta ? hasta : r.hasta;
  if (d.getTime() > h.getTime()) return null;
  return { rango: { ...r, desde: d, hasta: h }, dias: diasEntre(d, h), diasMes: diasEntre(r.desde, r.hasta) };
}

/* ---------- Un % general y otro por servicio ----------
   "Es diferente el % por closer y por servicio vendido" (Angelo, 02/10).
   La comisión de las ventas que alguien cerró, agendó o dirige puede tener
   un % general y otro para algunos servicios. La que nombra servicios vale
   para ésos EN VEZ de la general: las dos son «hermanas» (porcentaje, misma
   base y mismo alcance) y un cobro entra en una sola. Si dos nombran el
   mismo servicio, vale la primera. */

type Vigencia = Pick<ConceptoPago, "desde" | "hasta">;
const valeEl = (c: Vigencia, dia: string) => (!c.desde || c.desde.slice(0, 10) <= dia) && (!c.hasta || c.hasta.slice(0, 10) >= dia);
/* El día de un cobro, en la hora de acá: el mismo borde que las fechas de salida. */
const diaDe = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10);

/** «Sólo ventas cerradas desde el inicio»: desde qué día cuentan las ventas (YYYY-MM-DD), o undefined si la regla no lo pide. En una
 *  versión que no es la primera, el inicio de la regla de verdad (`inicioVentas`), no el día del cambio (lib/versiones-regla.ts). */
export function inicioDeVentas(c: Pick<ConceptoPago, "soloVentasDesdeInicio" | "desde" | "inicioVentas">): string | undefined {
  if (!c.soloVentasDesdeInicio) return undefined;
  const d = c.inicioVentas ?? c.desde;
  return d ? d.slice(0, 10) : undefined;
}

/** Una comisión sobre las ventas de alguien (las que cerró, agendó o dirige). */
export const esComisionDeVentas = (c: ConceptoPago): boolean =>
  c.tipo === "porcentaje" && (c.base === "cash" || c.base === "cash-neto")
  && (c.alcance === "closer" || c.alcance === "setter" || c.alcance === "director");

/** La escala de una comisión cuyo % sube según el % de cierre del mes (lib/escala-cierre.ts): sólo en la de las ventas que cierra
 *  (las llamadas son del closer). undefined: es un % fijo. */
export const escalaDe = (c: ConceptoPago) =>
  c.tipo === "porcentaje" && c.alcance === "closer" && (c.base === "cash" || c.base === "cash-neto") ? escalaNormal(c.escala) : undefined;

/** Los servicios que llevan escala en lo que cobra alguien (los que valen ese día, o todos): una venta de ésos es un cierre de resell
 *  aunque no se la pueda atar a una llamada. La misma lista arma Finanzas desde `comisionHistorial`. */
export function serviciosConEscala(conceptos: readonly ConceptoPago[], dia?: string): ID[] {
  const out = new Set<ID>();
  for (const c of conceptos) {
    if (!escalaDe(c) || !c.productoIds?.length || (dia && !valeEl(c, dia))) continue;
    for (const id of c.productoIds) out.add(id);
  }
  return [...out].sort();
}

const sonHermanas = (a: ConceptoPago, b: ConceptoPago) =>
  esComisionDeVentas(a) && esComisionDeVentas(b) && a.base === b.base && a.alcance === b.alcance;

/** La comisión hermana de `c` que nombra ese servicio y vale ese día (la
 *  primera, si hay más de una). */
function comisionDelServicio(conceptos: ConceptoPago[], c: ConceptoPago, productoId: ID | undefined, dia?: string): ConceptoPago | undefined {
  if (!productoId) return undefined;
  return conceptos.find((x) => x.productoIds?.includes(productoId) && sonHermanas(x, c) && (!dia || valeEl(x, dia)));
}

/** Los servicios que tienen su propio % al lado de la comisión general `c`. */
export function serviciosConComisionPropia(conceptos: ConceptoPago[], c: ConceptoPago, dia?: string): Set<ID> {
  const out = new Set<ID>();
  if (!esComisionDeVentas(c) || c.productoIds?.length) return out;
  for (const x of conceptos) {
    if (x.id === c.id || !x.productoIds?.length || !sonHermanas(x, c) || (dia && !valeEl(x, dia))) continue;
    for (const id of x.productoIds) out.add(id);
  }
  return out;
}

/* ---------- Qué entra en Finanzas por su cuenta ----------
   Finanzas calcula sola, de las ventas, la comisión de cada closer y del
   director (cash post pasarelas × su % en ese servicio) y el reparto del
   profit del growth partner y del socio. Esos renglones no se cargan como
   gasto al cerrar: se contarían dos veces. Para que Finanzas diga lo mismo
   que la liquidación, `comisionRate` y `comisionServicios` se escriben
   desde el esquema (tasaParaFinanzas, tasasPorServicio) cada vez que se
   guarda. */

export function calculaFinanzas(m: Pick<MiembroEquipo, "rol">, c: ConceptoPago): boolean {
  if (c.tipo !== "porcentaje") return false;
  /* Finanzas no sabe sacar el profit de lo suyo ni la regla de cuotas por fecha de venta: con
     alguna de las dos, el renglón es un costo de la liquidación (entra a Finanzas al cerrarla) y
     su tasa para Finanzas queda en 0, así no se cuenta dos veces. */
  if (c.profitPropio || inicioDeVentas(c) || c.sinEmbudoIds?.length || c.siempreEmbudoIds?.length) return false;
  if (c.base === "profit") return m.rol === "growth" || m.rol === "socio";
  if (c.base !== "cash-neto") return false;
  if (c.alcance === "closer") return m.rol === "closer" || m.rol === "ceo";
  if (c.alcance === "director") return m.rol === "director";
  return false;
}

/* La comisión de la persona según su rol: la que Finanzas (closer, director,
   growth, socio) o la planilla (setter) le calculan. */
function esLaDeSuRol(m: Pick<MiembroEquipo, "rol">): ((c: ConceptoPago) => boolean) | null {
  switch (m.rol) {
    case "closer": case "ceo": case "director": case "growth": case "socio":
      return (c) => calculaFinanzas(m, c);
    /* El setter no es un renglón de Finanzas (lo que cobra entra como gasto),
       pero su porcentaje es el que usa la planilla de Angelo al exportar. */
    case "setter":
      return (c) => c.tipo === "porcentaje" && c.alcance === "setter" && (c.base === "cash" || c.base === "cash-neto");
    default:
      return null;
  }
}

const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** La tasa con la que Finanzas tiene que calcular a esta persona. undefined:
 *  el esquema no dice nada (vacío, o su rol no comisiona en Finanzas) y
 *  queda la que estaba. Una persona tiene UNA tasa en Finanzas: si alguien
 *  cierra ventas y además las dirige, Finanzas usa la de su rol. */
export function tasaParaFinanzas(m: Pick<MiembroEquipo, "rol">, esq: EsquemaPago | undefined): number | undefined {
  if (!esq || esq.conceptos.length === 0) return undefined;
  const suya = esLaDeSuRol(m);
  if (!suya) return undefined;
  /* La general: la que no nombra servicios. Con sólo comisiones por
     servicio, lo demás no comisiona: 0. */
  const es = (c: ConceptoPago) => suya(c) && !c.productoIds?.length;
  const hoy = hoyIso();
  const c = esq.conceptos.find((x) => es(x) && valeEl(x, hoy)) ?? esq.conceptos.find(es);
  return c ? (c.tasa ?? 0) : 0;
}

/** El % de cada servicio que comisiona distinto del general, para Finanzas
 *  (`equipo.comisionServicios`). undefined: el esquema no dice nada y queda
 *  lo que estaba, como en tasaParaFinanzas. Sin servicios aparte, {}. */
export function tasasPorServicio(m: Pick<MiembroEquipo, "rol">, esq: EsquemaPago | undefined): Record<ID, number> | undefined {
  if (!esq || esq.conceptos.length === 0) return undefined;
  const suya = esLaDeSuRol(m);
  if (!suya) return undefined;
  const hoy = hoyIso();
  const out: Record<ID, number> = {};
  for (const c of esq.conceptos) {
    if (!suya(c) || !esComisionDeVentas(c) || !c.productoIds?.length || !valeEl(c, hoy)) continue;
    /* Si dos nombran el mismo servicio, vale la primera. */
    for (const id of c.productoIds) if (!(id in out)) out[id] = c.tasa ?? 0;
  }
  return out;
}

/** La historia de los % de esta persona para Finanzas (`equipo.comisionHistorial`): un tramo por cada período en que su comisión fue
 *  la misma, así cada cobro se calcula con el % que valía ese día. undefined: el esquema no dice nada (como tasaParaFinanzas). Sin
 *  reglas con fecha, un solo tramo abierto con lo mismo que `comisionRate` y `comisionServicios`. Un día en que no vale ninguna
 *  comisión suya (antes del inicio, después del fin) va en 0, como en la liquidación. */
export function historialParaFinanzas(m: Pick<MiembroEquipo, "rol">, esq: EsquemaPago | undefined): TasaVigente[] | undefined {
  if (!esq || esq.conceptos.length === 0) return undefined;
  const suya = esLaDeSuRol(m);
  if (!suya) return undefined;
  const propias = esq.conceptos.filter((c) => suya(c));
  const bordes = new Set<string>();
  for (const c of propias) {
    if (c.desde) bordes.add(c.desde.slice(0, 10));
    if (c.hasta) bordes.add(diaSiguiente(c.hasta.slice(0, 10)));
  }
  /* Los servicios con escala (el % sube según el cierre del mes): `servicios[id]` es su % de base y `escalas[id]`, la escala. */
  const escalasDe = (vale: (c: ConceptoPago) => boolean): Record<ID, EscalaCierre> | undefined => {
    const out: Record<ID, EscalaCierre> = {};
    const visto = new Set<ID>();
    for (const c of propias) {
      if (!esComisionDeVentas(c) || !c.productoIds?.length || !vale(c)) continue;
      const escala = escalaDe(c);
      /* Si dos nombran el mismo servicio, vale la primera (con o sin escala). */
      for (const id of c.productoIds) { if (!visto.has(id) && escala) out[id] = escala; visto.add(id); }
    }
    return Object.keys(out).length ? out : undefined;
  };
  const conEscalas = (t: TasaVigente, vale: (c: ConceptoPago) => boolean): TasaVigente => {
    const escalas = escalasDe(vale);
    return escalas ? { ...t, escalas } : t;
  };
  if (bordes.size === 0) {
    const hoy = hoyIso();
    return [conEscalas({ general: tasaParaFinanzas(m, esq) ?? 0, servicios: tasasPorServicio(m, esq) ?? {} }, (c) => valeEl(c, hoy))];
  }
  const enDia = (dia: string): TasaVigente => {
    const general = propias.find((c) => !c.productoIds?.length && valeEl(c, dia));
    const servicios: Record<ID, number> = {};
    for (const c of propias) {
      if (!esComisionDeVentas(c) || !c.productoIds?.length || !valeEl(c, dia)) continue;
      for (const id of c.productoIds) if (!(id in servicios)) servicios[id] = c.tasa ?? 0;
    }
    return conEscalas({ general: general?.tasa ?? 0, servicios }, (c) => valeEl(c, dia));
  };
  const xs = [...bordes].sort();
  const tramos: TasaVigente[] = [{ ...enDia(diaAnterior(xs[0])), hasta: diaAnterior(xs[0]) }];
  xs.forEach((d, i) => {
    const t: TasaVigente = { desde: d, ...enDia(d) };
    if (i + 1 < xs.length) t.hasta = diaAnterior(xs[i + 1]);
    tramos.push(t);
  });
  /* Dos tramos seguidos con los mismos % son uno solo. */
  const juntos: TasaVigente[] = [];
  for (const t of tramos) {
    const ult = juntos[juntos.length - 1];
    if (ult && Math.abs(ult.general - t.general) < 1e-12 && mismasTasas(ult.servicios, t.servicios) && mismasEscalas(ult.escalas, t.escalas)) {
      if (t.hasta) ult.hasta = t.hasta; else delete ult.hasta;
    } else juntos.push({ ...t });
  }
  return juntos.map((t) => {
    const out: TasaVigente = { general: t.general, servicios: t.servicios ?? {} };
    if (t.desde) out.desde = t.desde;
    if (t.hasta) out.hasta = t.hasta;
    if (t.escalas) out.escalas = t.escalas;
    return out;
  });
}

/** Si dos historias de % dicen lo mismo (sin historia = un tramo con lo de hoy). */
export function mismoHistorial(a: TasaVigente[] | undefined, b: TasaVigente[] | undefined): boolean {
  const x = a ?? [], y = b ?? [];
  if (x.length !== y.length) return false;
  return x.every((t, i) => (t.desde ?? "") === (y[i].desde ?? "") && (t.hasta ?? "") === (y[i].hasta ?? "")
    && Math.abs(t.general - y[i].general) < 1e-12 && mismasTasas(t.servicios, y[i].servicios) && mismasEscalas(t.escalas, y[i].escalas));
}

/** Si dos mapas de escalas por servicio dicen lo mismo (sin escalas = vacío). */
export function mismasEscalas(a: Record<ID, EscalaCierre> | undefined, b: Record<ID, EscalaCierre> | undefined): boolean {
  const forma = (x: Record<ID, EscalaCierre> | undefined) => JSON.stringify(Object.keys(x ?? {}).sort().map((k) => {
    const e = escalaNormal(x![k]);
    return [k, (e?.escalones ?? []).map((t) => [t.desde, Boolean(t.estricto), t.tasa])];
  }));
  return forma(a) === forma(b);
}

/** Si dos mapas de % por servicio dicen lo mismo. */
export function mismasTasas(a: Record<ID, number> | undefined, b: Record<ID, number> | undefined): boolean {
  const x = a ?? {}, y = b ?? {};
  const claves = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of claves) if (!(k in x) || !(k in y) || Math.abs(x[k] - y[k]) > 1e-9) return false;
  return true;
}

/* ---------- Hasta qué día cuenta la liquidación ----------
   «En la liquidación incluye las ventas del día de hoy. Como el día aún no cerró estaría bueno poder discriminar las
   de hoy y que sea el cierre sólo hasta el 25/10» (Aldana, 26/10). La fecha de corte recorta lo que se MIDE (cobros,
   ventas, llamadas, el profit); lo fijo (sueldos, bonos, piezas cargadas) sigue siendo del mes entero. */

/** El último instante del día de corte, o null si no hay corte o llega al fin del mes (es como no tenerlo). Una fecha
 *  anterior al mes se toma como el día anterior al primero: no cuenta nada. */
export function corteDe(periodo: string, corte?: string | null): Date | null {
  if (!corte || !/^\d{4}-\d{2}-\d{2}$/.test(corte)) return null;
  const [a, m, d] = corte.split("-").map(Number);
  const dia = new Date(a, m - 1, d);
  if (Number.isNaN(dia.getTime())) return null;
  const rango = rangoDePeriodo(periodo);
  const fin = finDelDia(dia);
  if (fin.getTime() >= rango.hasta.getTime()) return null;
  return fin.getTime() < rango.desde.getTime() ? new Date(rango.desde.getTime() - 1) : fin;
}

/* La parte de la regla que se mide: con corte, sólo hasta ese día. */
function medida(vig: NonNullable<ReturnType<typeof vigenciaEnMes>>, corte: Date | null): RangoMes {
  if (!corte || corte.getTime() >= vig.rango.hasta.getTime()) return vig.rango;
  return { ...vig.rango, hasta: corte.getTime() < vig.rango.desde.getTime() ? new Date(vig.rango.desde.getTime() - 1) : corte };
}

/* ---------- Medir ---------- */

interface Contexto {
  e: EstadoApp;
  rango: RangoMes;
  base: Moneda;
  tc: number;
  ventaDeCuota: Map<ID, Venta>;
  /* El closer de cada cuota: el que la heredó o el de la venta. */
  closerDeCuota: Map<ID, ID | undefined>;
  equipo: Map<ID, MiembroEquipo>;
  ventas: Map<ID, Venta>;
  /* Las ventas de un día sin cierre cargado ese mismo día: vacío con el
     interruptor apagado (lib/cierre-del-dia.ts). */
  sinCierre: ReadonlySet<ID>;
  /* Los cobros que la pasarela devolvió y se volvieron a hacer (lib/vuelve-a-pagar.ts): se señalan en las listas cobro por cobro. */
  devueltos: ReadonlySet<ID>;
  /* «Cuota 2 de 3» de cada cuota, para la lista completa de cobros. */
  cuotaTexto: Map<ID, string>;
  /* Hasta qué día cuenta lo que se mide (cobros, ventas, llamadas, profit): el último instante de ese día. Null:
     todo el mes. Los fijos no se tocan: un sueldo es del mes entero. */
  corte: Date | null;
}

function armarContexto(e: EstadoApp, rango: RangoMes, tc: number, corte: Date | null = null): Contexto {
  const ventas = new Map(e.ventas.map((v) => [v.id, v] as const));
  const ventaDeCuota = new Map<ID, Venta>();
  const closerDe = new Map<ID, ID | undefined>();
  const porVenta = new Map<ID, number>();
  for (const c of e.cuotas) if (!c.esReserva) porVenta.set(c.ventaId, (porVenta.get(c.ventaId) ?? 0) + 1);
  const cuotaTexto = new Map<ID, string>();
  for (const c of e.cuotas) {
    const v = ventas.get(c.ventaId);
    if (!v) continue;
    ventaDeCuota.set(c.id, v);
    closerDe.set(c.id, closerDeCuota(v, c));
    cuotaTexto.set(c.id, c.esReserva ? "Reserva" : `Cuota ${c.numero} de ${porVenta.get(c.ventaId) ?? c.numero}`);
  }
  return {
    e, rango, base: e.ajustes.monedaBase, tc, ventaDeCuota, closerDeCuota: closerDe,
    equipo: new Map(e.equipo.map((m) => [m.id, m] as const)), ventas, sinCierre: ventasSinCierre(e), devueltos: cobrosDevueltos(e, devolucionesDeCobrosDeMas(e)), cuotaTexto, corte,
  };
}

/* Todo lo cobrado de la empresa, sin filtro: tiene que dar lo mismo que el
   Cash collected de Finanzas, así que cuenta todos los pagos. */
const esTotal = (c: ConceptoPago) =>
  (c.alcance ?? "todas") === "todas" && !c.productoIds?.length && !c.sinVentasSinComision && !c.sinExcluidasMarketing && !c.sinEmbudoIds?.length
  && !inicioDeVentas(c);

/* Si una venta cuenta para este concepto. Lo cobrado de
   una venta que después se canceló cuenta igual (comisionaLoCobrado, la misma
   regla que las comisiones de Finanzas), y en las del
   closer, el setter o el director tampoco las que cerró quien no comisiona:
   "si la venta la cerró Yari, no comisiona nadie".
   Con un cobro (`p`), el del closer va para el closer de la cuota (el que
   la heredó, si el suyo se fue), y quien ya no está no suma lo que entró
   después de su fecha de salida: lo mismo que Finanzas. */
/** Si un cobro (o una venta) cuenta para este concepto, y, cuando era de esta persona y una regla lo dejó afuera, por qué.
 *  «Era de esta persona»: la venta que cerró, agendó o dirige; para lo que se mide sobre todo el negocio (el profit propio, los
 *  tramos), cualquiera. Sin esto, comparar dos totales (lo de los closers contra lo del director) es adivinar. */
interface Veredicto { cuenta: boolean; motivo?: string }
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function veredicto(cx: Pick<Contexto, "e" | "equipo" | "closerDeCuota">, c: ConceptoPago, m: MiembroEquipo, v: Venta | undefined, p?: Pago, hermanos?: ConceptoPago[]): Veredicto {
  if (esTotal(c)) return { cuenta: true };
  if (!v) return { cuenta: false };
  const alcance = c.alcance ?? "todas";
  const esSuya = alcance === "closer" ? (p ? cx.closerDeCuota.get(p.cuotaId) : v.closerId) === m.id
    : alcance === "director" ? true
    : alcance === "setter" ? v.setterId === m.id : true;
  const no = (motivo: string): Veredicto => ({ cuenta: false, ...(esSuya ? { motivo } : {}) });
  /* Al director se le explica también lo que dirige otro (o nadie): es justo lo que separa su lista de la suma de los closers. Hay pocos
     directores y las ventas de otro no se repiten acá cuando están canceladas, así que la lista no se llena de ruido. */
  const deOtroDirector = alcance === "director" && v.directorId !== m.id;
  if (!comisionaLoCobrado(v)) return deOtroDirector ? { cuenta: false } : no("La venta está cancelada");
  if (deOtroDirector) {
    const otro = v.directorId ? cx.equipo.get(v.directorId)?.nombre : undefined;
    const inicio = inicioDeVentas(c);
    const antes = inicio && diaDe(v.fecha) < inicio;
    return no(otro
      ? `La dirige ${otro}, no ${m.nombre}${antes ? ` (venta del ${ddmm(diaDe(v.fecha))}, anterior al inicio de su regla)` : ""}`
      : "La venta no tiene director asignado");
  }
  /* La regla de cuotas: sólo las ventas cerradas desde el inicio de la regla; lo que se
     cobra hoy de una venta anterior no cuenta, aunque entre dentro de los días de la regla. */
  const inicio = inicioDeVentas(c);
  if (inicio && diaDe(v.fecha) < inicio) {
    return no(`Venta del ${ddmm(diaDe(v.fecha))}, anterior al inicio de su regla (${ddmm(inicio)}): no cuenta lo que se cobra de ventas de antes`);
  }
  /* Un % general y otro por servicio: el cobro entra en uno solo. */
  if (hermanos && esComisionDeVentas(c)) {
    const propia = comisionDelServicio(hermanos, c, v.productoId, p ? diaDe(p.fecha) : undefined);
    if (propia && propia.id !== c.id) return { cuenta: false };
  }
  if (alcance === "closer" && (p ? cx.closerDeCuota.get(p.cuotaId) : v.closerId) !== m.id) return { cuenta: false };
  if (p && (alcance === "closer" || alcance === "director") && !cobraEnFecha(m, p.fecha)) return no("Se cobró después de su salida");
  if (p && alcance === "closer" && comprobanteRechazado(p)) return no("El comprobante está rechazado: comisiona cuando se corrija");
  if (alcance === "setter" && v.setterId !== m.id) return { cuenta: false };
  if (alcance === "director" && v.directorId !== m.id) return { cuenta: false };
  if (c.productoIds?.length && !(v.productoId && c.productoIds.includes(v.productoId)) && !(v.embudoId && c.siempreEmbudoIds?.includes(v.embudoId))) {
    const servicio = cx.e.productos.find((x) => x.id === v.productoId)?.nombre;
    return no(servicio ? `Es de ${servicio}, que no está entre los servicios que cuentan` : "No es de ninguno de los servicios que cuentan");
  }
  if (c.sinEmbudoIds?.length && v.embudoId && c.sinEmbudoIds.includes(v.embudoId)) {
    const estrategia = cx.e.embudos?.find((x) => x.id === v.embudoId)?.nombre;
    return no(estrategia ? `Es de la estrategia ${estrategia}, que no cuenta` : "Es de una estrategia que no cuenta");
  }
  if ((alcance !== "todas" || c.sinVentasSinComision) && v.closerId && cx.equipo.get(v.closerId)?.sinComision) {
    return no(`La cerró ${cx.equipo.get(v.closerId)?.nombre ?? "alguien"}, que no comisiona`);
  }
  if (c.sinExcluidasMarketing && v.excluidoMarketing) return no("Venta excluida de marketing");
  return { cuenta: true };
}

function cuenta(cx: Contexto, c: ConceptoPago, m: MiembroEquipo, v: Venta | undefined, p?: Pago, hermanos?: ConceptoPago[]): boolean {
  return veredicto(cx, c, m, v, p, hermanos).cuenta;
}

const enRango = (iso: string | undefined, r: RangoMes) => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= r.desde.getTime() && t <= r.hasta.getTime();
};

/* `n`, `bruto`, `cobros` y `ventas` son para el desglose: cuántos entraron en
   la cuenta, cuáles, y lo cobrado antes de restar el procesador. */
interface Medido {
  valor: number; cuantos: string; n?: number; bruto?: number; cobros?: CobroContado[]; ventas?: Venta[];
  /* Lo que se cuenta por cantidad (resells, llamadas): quiénes entraron y quiénes no, con el motivo (para la lista con nombres). */
  agendas?: { titulo: string; items: ItemDesglose[]; excluidos: ItemDesglose[] };
  /* ConceptoPago.procesadoresDeTodas: lo que se quedaron los procesadores en TODAS las ventas de esos días (lo que se resta). */
  feesDeTodas?: number;
  /* Los cobros de esta persona que una regla dejó afuera, y por qué (para poder compararlos con otra lista). */
  excluidos?: CobroExcluido[];
  /* Lo devuelto en esos días que resta de lo medido, cuántas devoluciones son y
     lo que daba la cuenta antes de no bajar de cero. */
  devoluciones?: number; nDev?: number; crudo?: number;
}

/* Lo que se mide en los días del concepto. null: no se mide solo (el profit
   se calcula aparte y lo manual se carga). */
function medir(cx: Contexto, c: ConceptoPago, m: MiembroEquipo, r: RangoMes, hermanos?: ConceptoPago[]): Medido | null {
  const b = c.base ?? "manual";
  switch (b) {
    case "cash": case "cash-neto": {
      let valor = 0, bruto = 0, n = 0;
      const cobros: CobroContado[] = [];
      const excluidos: CobroExcluido[] = [];
      for (const p of pagosDelMes(cx.e, r)) {
        const venta = cx.ventaDeCuota.get(p.cuotaId);
        const ver = veredicto(cx, c, m, venta, p, hermanos);
        if (!ver.cuenta) { if (ver.motivo) excluidos.push({ pago: p, venta, motivo: ver.motivo }); continue; }
        valor += b === "cash" ? p.monto : p.monto - p.feeMonto;
        bruto += p.monto;
        cobros.push({ pago: p, venta });
        n++;
      }
      /* Lo que se devolvió en esos días resta, igual que en el Cash Collected
         de Finanzas (la comisión de la pasarela no se devuelve: los fees
         siguen siendo los de los cobros). Las comisiones de ventas
         (closer, setter, director) no netean su base: se revierte lo que se
         les comisionó con su propia línea (lineasDeReversa). */
      let dev = 0, nDev = 0;
      if (!esComisionDeVentas(c)) {
        for (const d of devolucionesDelMes(cx.e, r)) {
          const venta = d.ventaId ? cx.ventas.get(d.ventaId) : undefined;
          /* «No descontar al closer»: quien cobra por sus ventas sigue cobrando igual. */
          if (d.noDescontarAlCloser && (c.alcance ?? "todas") !== "todas") continue;
          if (!cuenta(cx, c, m, venta, undefined, hermanos)) continue;
          dev += d.monto; nDev++;
        }
      }
      /* Los procesadores de todas las ventas del mes, no sólo los de estos cobros. */
      let feesDeTodas: number | undefined;
      if (b === "cash-neto" && c.procesadoresDeTodas) {
        feesDeTodas = r2(pagosDelMes(cx.e, r).reduce((a, p) => a + p.feeMonto, 0));
        valor = bruto - feesDeTodas;
      }
      const conFees = feesDeTodas !== undefined ? { feesDeTodas } : {};
      if (dev <= 0) return { valor: r2(valor), cuantos: cant(n, "cobro", "cobros"), n, bruto: r2(bruto), cobros, excluidos, ...conFees };
      const crudo = r2(valor - dev);
      return {
        valor: Math.max(0, crudo), cuantos: `${cant(n, "cobro", "cobros")} y ${cant(nDev, "devolución", "devoluciones")}`,
        n, bruto: r2(bruto), cobros, excluidos, devoluciones: r2(dev), nDev, crudo, ...conFees,
      };
    }
    case "facturado": case "ventas": {
      let valor = 0, n = 0;
      const ventas: Venta[] = [];
      for (const v of ventasDelMes(cx.e, r)) {
        if (!cuenta(cx, c, m, v)) continue;
        valor += b === "facturado" ? v.precioAcordado : 1;
        ventas.push(v);
        n++;
      }
      return { valor: r2(valor), cuantos: cant(n, "venta", "ventas"), n, ventas };
    }
    case "llamadas": case "llamadas-hechas": {
      /* Agendadas: las que se reservaron en el mes (cuando entró la reserva),
         sin las canceladas. Hechas: las que se hicieron en el mes. */
      const utm = c.utmSource?.trim().toLowerCase();
      const items: ItemDesglose[] = [];
      const excluidos: ItemDesglose[] = [];
      for (const s of cx.e.sesiones) {
        if (!enRango(b === "llamadas" ? s.creadoEn : s.inicia, r)) continue;
        if (utm && (s.utm?.utm_source ?? "").trim().toLowerCase() !== utm) continue;
        const it: ItemDesglose = { fecha: s.inicia, cliente: s.invitado?.trim() || "Sin nombre", closer: s.anfitrion, agendado: s.creadoEn, monto: 0 };
        /* Las agendadas que se cancelaron se listan aparte (son las que se suelen contar de más a mano); las que no se
           hicieron, en «hechas», no: son todas las demás de la agenda. */
        if (b === "llamadas" ? s.estado === "cancelada" : s.estado !== "hecha") {
          if (b === "llamadas") excluidos.push({ ...it, motivo: "Se canceló" });
          continue;
        }
        items.push(it);
      }
      const n = items.length;
      return { valor: n, cuantos: "según la Agenda", n, agendas: { titulo: b === "llamadas" ? "Las llamadas agendadas" : "Las llamadas hechas", items, excluidos } };
    }
    case "resells": {
      /* Los de la agenda de Customer Success, por el día de la llamada (lib/resells-agendados.ts: la misma cuenta que ve Lili). */
      const items: ItemDesglose[] = [];
      const excluidos: ItemDesglose[] = [];
      for (const x of cx.e.resells ?? []) {
        if (!enRango(instanteDeAgenda(x), r)) continue;
        const it: ItemDesglose = {
          fecha: instanteDeAgenda(x), cliente: x.nombre?.trim() || "Sin nombre", closer: x.closer || undefined,
          agendado: x.agendadoEn ?? undefined, nota: x.casoDeExito ? "Testimonio" : undefined, monto: 0,
        };
        if (x.cancelada) excluidos.push({ ...it, motivo: "Se canceló: no cuenta" });
        else items.push(it);
      }
      const n = items.length;
      return { valor: n, cuantos: "según la agenda de resells", n, agendas: { titulo: "Los resells agendados", items, excluidos } };
    }
    default:
      return null;
  }
}

/* Lo medido, dicho: "US$ 23.045,20 de cash post pasarelas", "32 llamadas agendadas". */
function medidoTexto(b: BaseMedicion, valor: number, base: Moneda, unidad?: string): string {
  switch (b) {
    case "cash": return `${plata(valor, base)} de cash collected`;
    case "cash-neto": return `${plata(valor, base)} de cash post pasarelas`;
    case "facturado": return `${plata(valor, base)} facturados`;
    case "profit": return `${plata(valor, base)} de profit`;
    case "ventas": return cant(valor, "venta", "ventas");
    case "llamadas": return cant(valor, "llamada agendada", "llamadas agendadas");
    case "llamadas-hechas": return cant(valor, "llamada hecha", "llamadas hechas");
    case "resells": return cant(valor, "resell agendado", "resells agendados");
    default: return `${num(valor, Number.isInteger(valor) ? 0 : 2)} ${unidad?.trim() || "unidades"}`;
  }
}

/* ---------- Un renglón ---------- */

/* El profit del mes y las partes con las que se armó (para el desglose). */
/* `costos`: todo lo que le resta el mes a lo cobrado (devoluciones, procesadores, comisiones, costos directos,
   gastos operativos y los sueldos de esta liquidación): lo cobrado menos el profit. Es la base del profit propio. */
interface Profit { profit: number; parte: number; partes?: PartesProfit; costos?: number; devueltos?: Devolucion[] }
/* Lo que se resta de un profit propio antes del porcentaje: la comisión de otro, con su nombre. */
type DescuentoProfit = { nombre: string; monto: number };

/* Los nombres que lleva la lista de cobros y de ventas del desglose. */
const nombresDeLista = (cx: Contexto) => ({
  nota: (p: Pago) => (cx.devueltos.has(p.id) ? "Este cobro se devolvió" : undefined),
  servicio: (id?: ID) => (id ? cx.e.productos.find((p) => p.id === id)?.nombre : undefined),
  procesador: (id?: ID) => (id ? cx.e.procesadores.find((p) => p.id === id)?.nombre : undefined),
  cuota: (id?: ID) => (id ? cx.cuotaTexto.get(id) : undefined),
  closer: (cuotaId?: ID) => {
    const id = cuotaId ? cx.closerDeCuota.get(cuotaId) : undefined;
    return id ? cx.equipo.get(id)?.nombre : undefined;
  },
  estrategia: (v?: Venta) => v
    ? (v.embudoId ? cx.e.embudos.find((x) => x.id === v.embudoId)?.nombre ?? "Estrategia borrada" : "Sin estrategia")
    : undefined,
});

/** Los reembolsos del mes, uno por uno, para quien cobra del profit. Restan todos (son un costo del mes), salvo que su regla diga que sólo le
 *  restan los de sus ventas (`noLeResta`). En los de ventas que no le suman se dice por qué no están entre las suyas. */
function reembolsosParaElDesglose(cx: Contexto, c: ConceptoPago, m: MiembroEquipo, devueltos: Devolucion[] | undefined): ItemDesglose[] {
  const nombres = nombresDeLista(cx);
  return (devueltos ?? []).map((d) => {
    const v = d.ventaId ? cx.ventas.get(d.ventaId) : undefined;
    const ver = c.profitPropio && v ? veredicto(cx, c, m, v) : undefined;
    return {
      fecha: d.fecha, cliente: v?.contactoNombre?.trim() || "Reembolso sin venta", servicio: nombres.servicio(v?.productoId),
      procesador: nombres.procesador(d.procesadorId), monto: r2(d.monto), nota: ver && !ver.cuenta ? ver.motivo : undefined,
    };
  });
}

/** Si el reembolso de esta venta no le resta: su regla dice que sólo le restan los de sus ventas, y ésta no le suma. Sin venta no se sabe
 *  de quién es, así que resta como cualquier costo. */
const noLeResta = (cx: Parameters<typeof veredicto>[0], c: ConceptoPago, m: MiembroEquipo, v: Venta | undefined): boolean =>
  Boolean(c.profitPropio && c.reembolsosSoloDeLoSuyo && v && !veredicto(cx, c, m, v).cuenta);

/** Quiénes cobran un % del profit ese día: a ellos también les baja la comisión cuando se reembolsa una venta (lo devuelto es un costo del
 *  mes), aunque no se les revierta con una línea propia como al closer y al director. Lo dice el cuadro donde se carga el reembolso. Con la
 *  venta, `noLeResta` marca a quienes no les baja porque esa venta no les suma. */
export function cobranDelProfit(
  e: Pick<EstadoApp, "honorarios" | "equipo" | "productos" | "embudos">, dia: string, venta?: Venta,
): { miembroId: ID; nombre: string; tasa: number; noLeResta?: boolean }[] {
  const d = dia.slice(0, 10);
  const cx = { e: e as EstadoApp, equipo: new Map(e.equipo.map((m) => [m.id, m] as const)), closerDeCuota: new Map<ID, ID | undefined>() };
  return e.honorarios.flatMap((h) => {
    const m = e.equipo.find((x) => x.id === h.miembroId);
    if (!m || (!m.activo && !m.hasta) || (m.hasta && m.hasta.slice(0, 10) < d)) return [];
    const c = h.conceptos.find((x) => x.tipo === "porcentaje" && x.base === "profit" && (x.tasa ?? 0) > 0
      && (!x.desde || x.desde.slice(0, 10) <= d) && (!x.hasta || x.hasta.slice(0, 10) >= d));
    return c ? [{ miembroId: m.id, nombre: m.nombre, tasa: c.tasa!, ...(noLeResta(cx, c, m, venta) ? { noLeResta: true } : {}) }] : [];
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** El % que le toca este mes a una comisión con escala, con el cierre del que sale; undefined si es un % fijo. Se mira el mes entero
 *  (hasta el corte, si lo hay) aunque la regla haya empezado a mitad de mes: es la misma cuenta que hace Finanzas cobro por cobro. */
function tasaDelMes(cx: Contexto, c: ConceptoPago, m: MiembroEquipo, hermanos?: ConceptoPago[]): { tasa: number; escala: EscalaCierre; cierre: CierreDeResells } | undefined {
  const escala = escalaDe(c);
  if (!escala) return undefined;
  const hasta = cx.corte && cx.corte.getTime() < cx.rango.hasta.getTime() ? cx.corte.getTime() : cx.rango.hasta.getTime();
  const desdeDia = diaDe(cx.rango.desde.toISOString()), hastaDia = diaDe(new Date(hasta).toISOString());
  /* Los servicios con escala que valen algún día del mes. */
  const servicios = new Set<ID>();
  for (const x of hermanos ?? [c]) {
    if (!escalaDe(x) || (x.desde && x.desde.slice(0, 10) > hastaDia) || (x.hasta && x.hasta.slice(0, 10) < desdeDia)) continue;
    for (const id of x.productoIds ?? []) servicios.add(id);
  }
  const cierre = cierreDeResells(cx.e, m, cx.rango.desde.getTime(), hasta, { productoIds: [...servicios].sort() });
  return { tasa: tasaDeEscala(escala, c.tasa ?? 0, cierre.pct), escala, cierre };
}

function linea(
  cx: Contexto, m: MiembroEquipo, c: ConceptoPago, entrada: EntradaLiquidacion | undefined, prof?: Profit,
  /* Todo lo que cobra la persona: para que un cobro no entre en dos comisiones. */
  hermanos?: ConceptoPago[],
  /* profitPropio: las comisiones de otros que se restan antes del porcentaje. */
  descuentos: DescuentoProfit[] = [],
  /* tramo que acumula: los que vienen del mes anterior. */
  vienen?: number,
): LineaLiquidada | null {
  /* Quien se fue cobra hasta su fecha de salida: el fijo, prorrateado. */
  const hasta = m.hasta && (!c.hasta || m.hasta < c.hasta) ? m.hasta : c.hasta;
  const vig = vigenciaEnMes({ desde: c.desde, hasta }, cx.rango);
  if (!vig) return null;
  const M = (n: number, mon: Moneda = c.moneda) => plata(n, mon);
  const parcial = vig.dias < vig.diasMes;
  /* Lo que se mide llega hasta el corte (si hay); el prorrateo de lo fijo, no. */
  const rm = medida(vig, cx.corte);
  const recortada = rm !== vig.rango;
  let monto = 0;
  let detalle = "";
  let medido: number | undefined;
  let sobran: number | undefined;
  let falta: string | undefined;
  /* Cómo se llegó al monto: se arma con los mismos números de la cuenta. */
  let desglose: DesgloseLinea | undefined;
  const regla = describirConcepto(c, cx.e, hermanos);

  switch (c.tipo) {
    case "fijo": {
      const lleno = c.monto ?? 0;
      monto = parcial ? (lleno * vig.dias) / vig.diasMes : lleno;
      detalle = parcial ? `${M(lleno)} por mes, prorrateado: ${vig.dias} de ${vig.diasMes} días` : `${M(lleno)} por mes`;
      desglose = desgloseFijo({
        regla, moneda: c.moneda, mensual: lleno, monto: r2(monto),
        ...(parcial ? { prorrateo: { dias: vig.dias, diasMes: vig.diasMes, desde: vig.rango.desde.getDate(), hasta: vig.rango.hasta.getDate(), mes: nombrePeriodo(cx.rango.clave) } } : {}),
      });
      break;
    }
    case "bono": {
      const gano = entrada?.cumplido !== false;
      monto = gano ? (c.monto ?? 0) : 0;
      detalle = gano
        ? `Lo ganó${c.condicion?.trim() ? ` · ${c.condicion.trim()}` : ""}`
        : `No lo ganó este mes (era ${M(c.monto ?? 0)})`;
      desglose = desgloseBono({ regla, moneda: c.moneda, previsto: c.monto ?? 0, gano, condicion: c.condicion, monto: r2(monto) });
      break;
    }
    case "unidad": {
      const n = entrada?.cantidad;
      const tarifa = c.monto ?? 0;
      const unidad = c.unidad?.trim() || c.nombre;
      if (n === undefined) {
        falta = `Cargá cuántas: ${unidad}`;
        detalle = `${M(tarifa)} por ${unidad} · falta cargar cuántas`;
      } else {
        medido = n;
        monto = n * tarifa;
        detalle = `${num(n, Number.isInteger(n) ? 0 : 2)} × ${M(tarifa)} (${unidad})`;
      }
      desglose = desglosePieza({ regla, moneda: c.moneda, tarifa, unidad, cantidad: n, monto: r2(monto) });
      break;
    }
    case "porcentaje": case "tramo": {
      const b = c.base ?? "manual";
      const plataBase = infoBase(b).plata;
      let valor = 0;
      let origen = "";
      /* De dónde salió lo medido, para el desglose. */
      let fuente: Fuente = { tipo: "falta" };
      /* Lo que se reembolsó en el mes le baja el profit: se nombra a cada uno, no sólo el total. */
      const delMes = b === "profit" && entrada?.cantidad === undefined ? prof?.devueltos ?? [] : [];
      const ajeno = (d: Devolucion) => noLeResta(cx, c, m, d.ventaId ? cx.ventas.get(d.ventaId) : undefined);
      const devueltos = reembolsosParaElDesglose(cx, c, m, delMes.filter((d) => !ajeno(d)));
      const noRestan = reembolsosParaElDesglose(cx, c, m, delMes.filter(ajeno));
      if (entrada?.cantidad !== undefined) {
        valor = entrada.cantidad;
        origen = "cargado a mano";
        fuente = { tipo: "mano" };
      } else if (b === "profit" && c.profitPropio && prof?.costos !== undefined) {
        /* El profit de lo suyo (como lo calculan las hojas de comisión): lo cobrado de sus ventas en los
           días de la regla, menos la parte de los costos del mes que le toca, menos la comisión de
           quienes se nombran. El cobrado va bruto: lo devuelto ya está en los costos. */
        const x = medir(cx, { ...c, base: "cash" }, m, rm);
        const ingresos = r2(x?.bruto ?? 0);
        /* A cuatro decimales (66,67%): la parte que se ve es la parte con la que se hace la cuenta. */
        const imputado = Math.round((vig.dias / vig.diasMes) * 1e4) / 1e4;
        /* Lo devuelto de ventas que no le suman sale de sus costos (si su regla lo dice); lo que se quedó el procesador, no. */
        const devueltoAjeno = r2(noRestan.reduce((a, x) => a + x.monto, 0));
        const costos = r2(prof.costos - devueltoAjeno);
        const costosImputados = r2(costos * imputado);
        const crudo = r2(ingresos - costosImputados - descuentos.reduce((a, d) => a + d.monto, 0));
        valor = Math.max(crudo, 0);
        origen = crudo < -0.004 ? "lo de sus ventas no cubre los costos que se le imputan" : "lo de sus ventas menos la parte de los costos del mes";
        fuente = {
          tipo: "profit-propio", ingresos, cuantos: x?.n ?? 0,
          ...(x?.cobros ? { lista: listaDeCobros(x.cobros, nombresDeLista(cx), cx.base, x.excluidos) } : {}),
          costos, imputado, costosImputados, descuentos, crudo,
          ...(prof.partes ? {
            partes: devueltoAjeno > 0
              ? { ...prof.partes, devoluciones: r2((prof.partes.devoluciones ?? 0) - devueltoAjeno), devolucionesAjenas: devueltoAjeno }
              : prof.partes,
          } : {}),
          ...(devueltos.length ? { devueltos } : {}),
          ...(noRestan.length ? { noRestan } : {}),
          ...(cx.corte ? { corte: `${cx.corte.getFullYear()}-${String(cx.corte.getMonth() + 1).padStart(2, "0")}-${String(cx.corte.getDate()).padStart(2, "0")}` } : {}),
          ...(parcial ? { dias: { dias: vig.dias, diasMes: vig.diasMes } } : {}),
          ...(inicioDeVentas(c) ? { soloVentasDesde: inicioDeVentas(c) } : {}),
        };
      } else if (b === "profit") {
        const p = prof ?? { profit: 0, parte: 1 };
        const parte = c.sinExcluidasMarketing ? p.parte : 1;
        valor = r2(Math.max(p.profit, 0) * parte);
        origen = p.profit <= 0
          ? "el mes dio pérdida: no hay profit para repartir"
          : parte < 1
            ? `el ${pct(parte * 100, 0)} de ${plata(p.profit, cx.base)}: lo demás es de ventas excluidas de marketing`
            : "el resultado operativo del mes";
        fuente = { tipo: "profit", profit: p.profit, parte, partes: p.partes, ...(devueltos.length ? { devueltos } : {}) };
      } else {
        const x = medir(cx, c, m, rm, hermanos);
        if (x) {
          valor = x.valor; origen = x.cuantos;
          fuente = {
            tipo: "medido", bruto: x.bruto, cuantos: x.n ?? 0,
            ...(x.feesDeTodas !== undefined ? { feesDeTodas: x.feesDeTodas } : {}),
            lista: x.cobros ? listaDeCobros(x.cobros, nombresDeLista(cx), cx.base, x.excluidos)
              : x.ventas ? listaDeVentas(x.ventas, nombresDeLista(cx), cx.base)
              : x.agendas ? listaDeAgendas(x.agendas.items, cx.base, x.agendas.titulo, x.agendas.excluidos) : undefined,
            ...(x.devoluciones ? { devoluciones: x.devoluciones, nDev: x.nDev ?? 0, crudo: x.crudo } : {}),
          };
        } else { falta = "Cargá la cantidad"; origen = "falta cargarla"; }
      }
      if (devueltos.length) origen += `, con ${cant(devueltos.length, "reembolso", "reembolsos")} por ${plata(r2(devueltos.reduce((a, x) => a + x.monto, 0)), cx.base)} ya descontados`;
      if ((parcial || recortada) && b !== "manual" && b !== "profit" && entrada?.cantidad === undefined) {
        origen = `${origen}, del ${rm.desde.getDate()} al ${rm.hasta.getDate()}`;
      }
      medido = valor;
      const lo = medidoTexto(b, valor, cx.base, c.unidad);
      let veces = 0;
      /* Lo del mes más lo que vino del anterior: con eso se arman los tramos. */
      const total = r2(valor + (vienen ?? 0));
      /* El % sube según el cierre del mes (resell): el que le toca con sus llamadas y sus ventas de este mes. */
      const escalado = c.tipo === "porcentaje" ? tasaDelMes(cx, c, m, hermanos) : undefined;
      const tasa = escalado?.tasa ?? c.tasa ?? 0;
      if (c.tipo === "porcentaje") {
        monto = valor * tasa;
        detalle = `${pct(tasa * 100, decimalesTasa(tasa))} de ${lo} (${origen})${escalado ? ` · ${textoDelCierre(escalado.cierre)}` : ""}`;
      } else {
        const cada = c.cada ?? 0;
        veces = cada > 0 ? Math.floor(total / cada + 1e-9) : 0;
        monto = veces * (c.monto ?? 0);
        const tramo = plataBase ? plata(cada, cx.base) : num(cada, Number.isInteger(cada) ? 0 : 2);
        detalle = `${veces} ${veces === 1 ? "tramo" : "tramos"} de ${tramo}: ${lo} (${origen})`;
        if (vienen !== undefined) {
          const c1 = (n: number) => num(n, Number.isInteger(n) ? 0 : 2);
          sobran = r2(total - veces * cada);
          if (vienen > 0) detalle += ` + ${c1(vienen)} que ${vienen === 1 ? "viene" : "vienen"} de ${mesCorto(moverPeriodo(cx.rango.clave, -1))} = ${c1(total)}`;
          if (sobran > 0) detalle += ` · ${sobran === 1 ? "pasa" : "pasan"} ${c1(sobran)} a ${mesCorto(moverPeriodo(cx.rango.clave, 1))}`;
        }
      }
      desglose = desgloseMedido({
        regla, tipo: c.tipo, base: b, plataBase, monedaBase: cx.base, moneda: c.moneda, fuente, valor,
        tasa, cada: c.cada, veces, montoPorTramo: c.monto, monto: r2(monto),
        ...(vienen !== undefined ? { acumula: {
          vienen, total, aMano: entrada?.vienen !== undefined, sobran: sobran ?? 0,
          de: mesCorto(moverPeriodo(cx.rango.clave, -1)), a: mesCorto(moverPeriodo(cx.rango.clave, 1)),
        } } : {}),
        unidad: c.unidad?.trim() || undefined, utm: c.utmSource,
        ...(escalado ? { escala: {
          texto: textoDeEscala(escalado.escala, c.tasa ?? 0), cierre: textoDelCierre(escalado.cierre),
          llamadas: escalado.cierre.detalle.llamadas, ventas: escalado.cierre.detalle.ventas.map((v) => ({ ...v, servicio: nombresDeLista(cx).servicio(v.productoId) })),
        } } : {}),
        ...((parcial || recortada) && b !== "manual" && b !== "profit" && entrada?.cantidad === undefined
          ? { vigencia: { desde: rm.desde.getDate(), hasta: rm.hasta.getDate(), mes: nombrePeriodo(cx.rango.clave) } }
          : {}),
      });
      /* La lista con nombres dice también cuántos se suman del mes anterior: así «33 nombres» y «36» se entienden juntos. */
      if (desglose.lista?.tipo === "agendas" && (vienen ?? 0) > 0) {
        desglose.lista = { ...desglose.lista, vienen: { cantidad: vienen!, de: mesCorto(moverPeriodo(cx.rango.clave, -1)) } };
      }
      break;
    }
  }

  let corregido = false;
  if (entrada?.monto !== undefined && Number.isFinite(entrada.monto)) {
    detalle = `Corregido a mano: la cuenta daba ${M(r2(monto))}${entrada.nota?.trim() ? ` · ${entrada.nota.trim()}` : ""}`;
    if (desglose) desglose = conCorreccion(desglose, r2(monto), entrada.nota);
    monto = entrada.monto;
    corregido = true;
    falta = undefined;
  }
  /* La regla acordada: lo que se escribió en sus notas y quién la confirmó (o que falta confirmarla). */
  if (desglose && (c.tipo === "porcentaje" || c.tipo === "tramo")) {
    desglose = {
      ...desglose,
      ...(c.notas?.trim() ? { criterio: c.notas.trim() } : {}),
      confirmada: c.confirmadaPor?.trim() ? { por: c.confirmadaPor.trim(), el: c.confirmadaEl ?? "" } : null,
    };
  }
  monto = r2(monto);
  return {
    clave: c.id, conceptoId: c.id, tipo: c.tipo, nombre: c.nombre, detalle, moneda: c.moneda,
    monto, montoBase: r2(aMonedaBase(monto, c.moneda, cx.base, cx.tc)),
    variable: c.tipo !== "fijo", medido, enFinanzas: calculaFinanzas(m, c), falta, corregido,
    ...(c.tipo === "porcentaje" || c.tipo === "tramo" ? { base: c.base ?? "manual" } : {}),
    ...(c.tipo === "unidad" || c.base === "manual" ? { unidad: c.unidad?.trim() || undefined } : {}),
    ...(sobran !== undefined ? { vienen: vienen ?? 0, sobran } : {}),
    ...(desglose ? { desglose } : {}),
  };
}

/* ---------- Lo que sobra de un tramo pasa al mes que sigue ----------
   Aldana (30/11), por el bono de Lili cada 15 resells: «este mes hizo 18, entonces se le pagan 15 y esos 3 quedan para el mes
   siguiente». Lo que viene sale solo del mes anterior:
   - Un mes ya cerrado que se vuelve a calcular usa lo que vino cuando se cerró (la foto): lo que cambió antes no lo toca.
   - El anterior se mide con los datos de hoy y el mes entero, aunque esté cerrado: si cambió después de cerrar, la plata de esa
     diferencia ya pasa sola a este mes (restoDelMesAnterior) y lo que sobra tiene que ser de la misma cuenta.
   - Lo cargado a mano en el mes (entrada.vienen) manda sobre la cuenta. */
function vienenDelMesAnterior(e: EstadoApp, m: MiembroEquipo, conceptos: ConceptoPago[], c: ConceptoPago, periodo: string, liq?: Liquidacion | null): number | undefined {
  if (!acumula(c)) return undefined;
  const aMano = liq?.entradas[claveEntrada(m.id, c.id)]?.vienen;
  if (aMano !== undefined && Number.isFinite(aMano)) return aMano;
  const foto = liq?.estado === "cerrada"
    ? liq.resultado?.personas.find((p) => p.miembroId === m.id)?.lineas.find((l) => l.conceptoId === c.id)?.vienen : undefined;
  if (foto !== undefined) return foto;
  const anterior = moverPeriodo(periodo, -1);
  if (anterior < c.acumulaDesde!.slice(0, 7)) return 0;
  const cx = armarContexto(e, rangoDePeriodo(anterior), e.ajustes.tipoCambio ?? 0);
  const liqAnterior = e.liquidaciones.find((l) => l.periodo === anterior);
  /* La versión de la regla que valía al terminar ese mes: cambiar cuánto se paga no hace perder lo acumulado. */
  for (const x of versionesDe(conceptos, c).reverse()) {
    if (x.tipo !== "tramo" || x.base !== c.base) continue;
    const vienen = vienenDelMesAnterior(e, m, conceptos, { ...x, acumulaDesde: c.acumulaDesde }, anterior, liqAnterior);
    const l = linea(cx, m, { ...x, acumulaDesde: c.acumulaDesde }, liqAnterior?.entradas[claveEntrada(m.id, x.id)], undefined, conceptos, [], vienen);
    if (l) return l.sobran ?? 0;
  }
  return 0;
}

/* ---------- El descuento por el cierre del día ----------
   Con el interruptor de Ajustes → CRM prendido, la comisión de closer de las
   ventas que salieron de una llamada de un día sin cierre cargado ese mismo
   día no se paga (lib/cierre-del-dia.ts). Finanzas ya la calcula sin esas
   ventas (comisionesDelMes), así que acá la comisión sale entera, con todo lo
   que entró, y un renglón aparte, negativo, resta lo que no se paga: se ve
   cuánto fue y por qué, y la suma da lo mismo que Finanzas. Con el interruptor
   apagado no existe: ningún número cambia. */

export const esComisionDeCloser = (c: ConceptoPago): boolean =>
  c.tipo === "porcentaje" && (c.base === "cash" || c.base === "cash-neto") && c.alcance === "closer";

/* "7/10", "9/10". */
const diaCorto = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

function lineaDeDescuento(
  cx: Contexto, m: MiembroEquipo, c: ConceptoPago, comision: LineaLiquidada, entrada: EntradaLiquidacion | undefined, hermanos?: ConceptoPago[],
): LineaLiquidada | null {
  /* Corregida a mano la comisión, o lo medido cargado a mano: la cuenta no es de la app. */
  if (cx.sinCierre.size === 0 || !esComisionDeCloser(c) || comision.corregido || entrada?.cantidad !== undefined) return null;
  const hasta = m.hasta && (!c.hasta || m.hasta < c.hasta) ? m.hasta : c.hasta;
  const vig = vigenciaEnMes({ desde: c.desde, hasta }, cx.rango);
  if (!vig) return null;
  const b = c.base === "cash" ? "cash" : "cash-neto";
  let valor = 0, bruto = 0;
  const cobros: CobroContado[] = [];
  const dias = new Set<string>();
  for (const p of pagosDelMes(cx.e, medida(vig, cx.corte))) {
    const venta = cx.ventaDeCuota.get(p.cuotaId);
    if (!venta || !descuentaPorCierre(cx.sinCierre, venta, cx.closerDeCuota.get(p.cuotaId))) continue;
    if (!cuenta(cx, c, m, venta, p, hermanos)) continue;
    valor += b === "cash" ? p.monto : p.monto - p.feeMonto;
    bruto += p.monto;
    cobros.push({ pago: p, venta });
    const d = diaSinCierreDe(cx.e, venta);
    if (d) dias.add(d);
  }
  valor = r2(valor); bruto = r2(bruto);
  const tasa = tasaDelMes(cx, c, m, hermanos)?.tasa ?? c.tasa ?? 0;
  const noSePaga = r2(valor * tasa);
  const monto = -noSePaga;
  if (cobros.length === 0 || Math.abs(monto) < 0.005) return null;

  const B = cx.base;
  const cuantos = cant(cobros.length, "cobro", "cobros");
  const pasos = [
    ...(b === "cash-neto"
      ? [
        paso("base", "Cobrado en los días sin cierre", bruto, "plata", { moneda: B, nota: cuantos }),
        paso("menos", "Lo que se quedaron los procesadores de pago", r2(bruto - valor), "plata", { moneda: B }),
        paso("igual", "Cash collected post pasarelas de esos días", valor, "plata", { moneda: B }),
      ]
      : [paso("base", "Cash collected de los días sin cierre", valor, "plata", { moneda: B, nota: cuantos })]),
    paso("por", "Porcentaje de su comisión", tasa, "tasa"),
    paso("igual", "Comisión que no se paga", noSePaga, "plata", { moneda: c.moneda }),
    paso("por", "Se resta: es un descuento", -1, "cantidad"),
    paso("igual", "Descuento por cierre del día", monto, "plata", { moneda: c.moneda }),
  ];
  const lista = listaDeCobros(cobros, nombresDeLista(cx), B);
  const desde = descuentoDesde(reglaDeCierre(cx.e.ajustes));
  const diasTexto = [...dias].sort().map(diaCorto).join(", ");
  return {
    clave: `cierre:${c.id}`, tipo: "descuento", nombre: "Descuento por cierre del día",
    detalle: `${pct(tasa * 100, decimalesTasa(tasa))} de ${plata(valor, B)} cobrados en días sin cierre cargado ese mismo día (${cuantos})`,
    moneda: c.moneda, monto, montoBase: r2(aMonedaBase(monto, c.moneda, B, cx.tc)),
    variable: true, enFinanzas: comision.enFinanzas,
    desglose: {
      regla: `${pct(tasa * 100, decimalesTasa(tasa))} ${PORCENTAJE_DE[b]} de las ventas que salieron de un día en que no se cargó el cierre ese mismo día`,
      moneda: c.moneda, pasos,
      ...(lista ? { lista: { ...lista, titulo: "Los cobros de esos días" } } : {}),
      avisos: [
        `Con el interruptor de Ajustes → CRM prendido, no se comisiona lo de un día cuyo cierre no se cargó el mismo día${desde ? `. Rige para las llamadas desde el ${fechaLarga(`${desde}T12:00:00`)}` : ""}.`,
        ...(diasTexto ? [`Días sin cierre: ${diasTexto}.`] : []),
        "La comisión de arriba está entera; Finanzas ya la calcula sin estas ventas, así que acá se resta y da lo mismo.",
      ],
    },
  };
}

/* ---------- El porcentaje propio de una venta (setter) ----------
   Una venta puede traer su propio % para el setter (Venta.comisionSetter; vacío = el de siempre; 0 = no comisiona). Finanzas lo usa
   en cada cobro (comisionSetterDePago). Acá la comisión del setter sale entera, con el % de su regla, y un renglón aparte suma o
   resta la diferencia de esas ventas: se ve cuánto fue y por qué, y la suma da lo mismo que Finanzas. Sin ventas con % propio no
   existe: ningún número cambia. Lo fija quien liquida (supabase/comision-setter-por-venta.sql). */

function lineaDeAjusteDeSetter(
  cx: Contexto, m: MiembroEquipo, c: ConceptoPago, comision: LineaLiquidada, entrada: EntradaLiquidacion | undefined, hermanos?: ConceptoPago[],
): LineaLiquidada | null {
  if (c.tipo !== "porcentaje" || c.alcance !== "setter" || (c.base !== "cash" && c.base !== "cash-neto")) return null;
  if (comision.corregido || entrada?.cantidad !== undefined) return null;
  if (!cx.e.ventas.some((v) => v.setterId === m.id && typeof v.comisionSetter === "number")) return null;
  const hasta = m.hasta && (!c.hasta || m.hasta < c.hasta) ? m.hasta : c.hasta;
  const vig = vigenciaEnMes({ desde: c.desde, hasta }, cx.rango);
  if (!vig) return null;
  const b = c.base === "cash" ? "cash" : "cash-neto";
  const tasa = c.tasa ?? 0;
  let valor = 0, bruto = 0, conPropia = 0;
  const cobros: CobroContado[] = [];
  const porVenta = new Map<ID, { venta: Venta; tasa: number }>();
  for (const p of pagosDelMes(cx.e, medida(vig, cx.corte))) {
    const venta = cx.ventaDeCuota.get(p.cuotaId);
    const propia = venta?.comisionSetter;
    if (!venta || typeof propia !== "number" || !Number.isFinite(propia) || propia < 0 || Math.abs(propia - tasa) < 1e-9) continue;
    if (!cuenta(cx, c, m, venta, p, hermanos)) continue;
    const neto = b === "cash" ? p.monto : p.monto - p.feeMonto;
    valor += neto; bruto += p.monto; conPropia += neto * propia;
    cobros.push({ pago: p, venta });
    porVenta.set(venta.id, { venta, tasa: propia });
  }
  valor = r2(valor); bruto = r2(bruto);
  const conLaDeSiempre = r2(valor * tasa);
  const monto = r2(conPropia - valor * tasa);
  if (cobros.length === 0 || Math.abs(monto) < 0.005) return null;

  const B = cx.base;
  const cuantos = cant(cobros.length, "cobro", "cobros");
  const ventasTexto = cant(porVenta.size, "venta", "ventas");
  const propias = r2(conPropia);
  const pasos = [
    ...(b === "cash-neto"
      ? [
        paso("base", "Cobrado de esas ventas", bruto, "plata", { moneda: B, nota: cuantos }),
        paso("menos", "Lo que se quedaron los procesadores de pago", r2(bruto - valor), "plata", { moneda: B }),
        paso("igual", "Cash collected post pasarelas de esas ventas", valor, "plata", { moneda: B }),
      ]
      : [paso("base", "Cash collected de esas ventas", valor, "plata", { moneda: B, nota: cuantos })]),
    paso("por", "Porcentaje de su regla", tasa, "tasa"),
    paso("igual", "Comisión con el porcentaje de su regla (ya contada arriba)", conLaDeSiempre, "plata", { moneda: c.moneda }),
    paso("base", "Comisión con el porcentaje propio de cada venta", propias, "plata", { moneda: c.moneda }),
    paso("menos", "Lo que ya se contó arriba", conLaDeSiempre, "plata", { moneda: c.moneda }),
    paso("igual", monto < 0 ? "Diferencia: se resta" : "Diferencia: se suma", monto, "plata", { moneda: c.moneda }),
  ];
  const lista = listaDeCobros(cobros, nombresDeLista(cx), B);
  const quien = (x: { venta: Venta; tasa: number }) => `${x.venta.contactoNombre?.trim() || "Una venta"}: ${pct(x.tasa * 100, decimalesTasa(x.tasa))}`;
  return {
    clave: `setter-propio:${c.id}`, tipo: "descuento", nombre: "Ajuste por porcentaje propio",
    detalle: `${ventasTexto} con su propio porcentaje en vez del ${pct(tasa * 100, decimalesTasa(tasa))} de su regla (${cuantos})`,
    moneda: c.moneda, monto, montoBase: r2(aMonedaBase(monto, c.moneda, B, cx.tc)),
    variable: true, enFinanzas: comision.enFinanzas,
    desglose: {
      regla: `La diferencia entre el ${pct(tasa * 100, decimalesTasa(tasa))} de su regla y el porcentaje que se fijó en cada una de estas ventas`,
      moneda: c.moneda, pasos,
      ...(lista ? { lista: { ...lista, titulo: "Los cobros de esas ventas" } } : {}),
      avisos: [
        `Porcentaje de cada venta: ${[...porVenta.values()].map(quien).join(" · ")}.`,
        "La comisión de arriba está entera, con el porcentaje de su regla; Finanzas y el panel del setter ya usan el de cada venta, así que acá se suma o resta la diferencia y da lo mismo. Se cambia en Ventas, en la columna Setter.",
      ],
    },
  };
}

/* "Lo cargó Juan Cruz el 7 oct 2026 desde la liquidación de septiembre 2026". */
function cargadoTexto(x: ExtraLiquidacion, periodo: string): string | undefined {
  if (!x.creadoEn && !x.creadoPor?.trim()) return undefined;
  const quien = x.creadoPor?.trim() ? ` ${x.creadoPor.trim()}` : "";
  const cuando = x.creadoEn ? ` el ${fechaLarga(x.creadoEn)}` : "";
  const desde = x.desdePeriodo && x.desdePeriodo !== periodo && esPeriodo(x.desdePeriodo)
    ? ` desde la liquidación de ${nombrePeriodo(x.desdePeriodo)}` : "";
  return `Lo cargó${quien}${cuando}${desde}.`;
}

function lineaExtra(cx: Contexto, x: ExtraLiquidacion): LineaLiquidada {
  const monto = r2(x.monto);
  const nota = x.nota?.trim();
  const cargado = cargadoTexto(x, cx.rango.clave);
  return {
    clave: `extra:${x.id}`, extraId: x.id, tipo: "extra", nombre: x.concepto.trim() || "Monto a mano",
    detalle: monto < 0 ? "Descuento cargado a mano" : x.adelantoDe ? "Cargado a mano, como adelanto" : "Cargado a mano",
    moneda: x.moneda, monto, montoBase: r2(aMonedaBase(monto, x.moneda, cx.base, cx.tc)),
    variable: true, enFinanzas: false,
    ...(nota ? { nota } : {}), ...(cargado ? { cargado } : {}),
  };
}

/* ---------- Lo que ya se adelantó ----------
   Un monto a mano puede decir que es el adelanto de un renglón que se calcula solo (ExtraLiquidacion.adelantoDe): el bono por cada
   US$ 100.000 de cash que se pagó antes de llegar, por ejemplo. Mientras el renglón da cero, el adelanto es lo único que se paga. Cuando
   el renglón da, este renglón resta lo ya adelantado (hasta lo que da) y no se paga dos veces. */
function lineaDeAdelanto(cx: Contexto, x: ExtraLiquidacion, concepto: LineaLiquidada): LineaLiquidada | null {
  if (!(x.monto > 0) || concepto.moneda !== x.moneda || concepto.monto <= 0.004) return null;
  const monto = -r2(Math.min(x.monto, concepto.monto));
  if (Math.abs(monto) < 0.005) return null;
  const mon = x.moneda;
  const nombre = x.concepto.trim() || "Monto a mano";
  return {
    clave: `adelanto:${x.id}`, tipo: "descuento", nombre: `Ya adelantado: ${nombre}`,
    detalle: `Se le adelantó ${plata(r2(x.monto), mon)} de «${concepto.nombre}» (cargado a mano): ahora que da ${plata(concepto.monto, mon)}, no se paga dos veces`,
    moneda: mon, monto, montoBase: r2(aMonedaBase(monto, mon, cx.base, cx.tc)), variable: true, enFinanzas: false,
    desglose: {
      regla: `Lo que se adelantó a mano de «${concepto.nombre}» se resta cuando ese renglón da: queda pagado una sola vez`,
      moneda: mon,
      pasos: [
        paso("base", `Lo que da «${concepto.nombre}» este mes`, concepto.monto, "plata", { moneda: mon }),
        paso("base", `Lo que se adelantó a mano (${nombre})`, r2(x.monto), "plata", { moneda: mon }),
        paso("base", "Lo que ya se pagó de más y se resta", -monto, "plata", { moneda: mon }),
        paso("por", "Se resta: ya está pagado", -1, "cantidad"),
        paso("igual", "Se descuenta", monto, "plata", { moneda: mon }),
      ],
      avisos: ["El adelanto se cargó como un monto a mano, marcado como adelanto de este renglón. Si el renglón diera menos de lo adelantado, se resta sólo lo que da."],
    },
  };
}

/* ---------- Devoluciones: lo que se revierte y lo que queda debiendo ----------
   Al closer y al director se les revierte EXACTAMENTE lo que se les comisionó
   por lo cobrado de la venta que se devolvió, como una línea negativa de este
   mes (lib/devoluciones.ts: son las mismas cuentas con las que Finanzas
   resta la comisión, así que «Ya está en Finanzas» es cierto). Si el mes da
   en negativo, no se le paga nada y lo que queda debiendo es otro renglón:
   «Pasa al mes siguiente» acá y «Deuda de …» en la liquidación que sigue. Una
   liquidación cerrada no se reescribe: lo que llega después entra en la
   primera abierta. */

const conceptoDeReversa = (r: Reversa, p: ParteReversa) => `devolucion:${r.devolucion.id}:${p.rol}`;

/** Cómo se le comisionó a quien cobra por una regla de su liquidación (el director: «Comisión de director», 5% con sus propias condiciones) y no por la que
 *  calcula Finanzas con el `comisionRate` de su ficha: la reversa sale de ESA regla, con las mismas ventas y cobros que contó. Sin regla propia, lo de siempre. */
function reglasPropias(cx: Contexto, esquemaDe: Map<ID, EsquemaPago>): NonNullable<OpcionesDeReversas["propia"]> {
  return (m, rol, venta) => {
    const delRol = (esquemaDe.get(m.id)?.conceptos ?? []).filter((c) => esComisionDeVentas(c) && c.alcance === rol);
    if (!delRol.length || delRol.some((c) => calculaFinanzas(m, c))) return undefined;
    const c = delRol.find((x) => veredicto(cx, x, m, venta, undefined, delRol).cuenta);
    /* Esa venta no le comisionó nada por su regla: no hay qué revertir. */
    if (!c) return { tasa: 0, cuentaCobro: () => false };
    return { tasa: c.tasa ?? 0, cuentaCobro: (p) => veredicto(cx, c, m, venta, p, delRol).cuenta };
  };
}

function lineaDeReversa(cx: Contexto, r: Reversa, parte: ParteReversa, entrada: EntradaLiquidacion | undefined): LineaLiquidada {
  const cliente = r.venta.contactoNombre?.trim() || "una venta";
  const clave = conceptoDeReversa(r, parte);
  const comoQue = parte.rol === "director" ? "de las ventas que dirige" : "de las ventas que cerró";
  const regla = `Se le revierte lo que se le comisionó (${tasaTexto(parte.tasa)} del cash collected post pasarelas ${comoQue}) por lo cobrado de la venta de ${cliente}, en la parte que se devolvió el ${fechaLarga(r.devolucion.fecha)}`;
  let desglose: DesgloseLinea | undefined = desgloseReversa({
    regla, moneda: cx.base, tasa: parte.tasa, cobrado: parte.cobrado, fees: parte.fees, neto: parte.neto, cuantos: parte.cobros.length,
    comision: parte.comision, yaRevertido: parte.yaRevertido, quedaba: parte.quedaba, devuelto: r.devuelto, deCuanto: r.quedaba,
    reversa: parte.reversa, fecha: r.devolucion.fecha, heredadaDe: parte.heredadaDe,
    lista: listaDeCobros(parte.cobros.map((pago) => ({ pago, venta: cx.ventaDeCuota.get(pago.cuotaId) })), nombresDeLista(cx), cx.base),
  });
  let monto = -parte.reversa;
  let detalle = `Se le había comisionado ${plata(parte.comision, cx.base)} por esos cobros: se devolvieron ${plata(r.devuelto, cx.base)} de ${plata(r.quedaba, cx.base)}${r.parte < 1 ? ` (el ${pct(r.parte * 100, 0)})` : ""}`;
  let corregido = false;
  if (entrada?.monto !== undefined && Number.isFinite(entrada.monto)) {
    detalle = `Corregido a mano: la cuenta daba ${plata(r2(monto), cx.base)}${entrada.nota?.trim() ? ` · ${entrada.nota.trim()}` : ""}`;
    desglose = conCorreccion(desglose, r2(monto), entrada.nota);
    monto = entrada.monto;
    corregido = true;
  }
  monto = r2(monto);
  return {
    clave, conceptoId: clave, devolucionId: r.devolucion.id, tipo: "devolucion",
    nombre: `Devolución de ${cliente}`, detalle, moneda: cx.base, monto, montoBase: monto,
    variable: true, enFinanzas: !parte.propia, corregido, desglose,
  };
}

/** Las líneas «Devolución de …» de esta persona: una por cada devolución
 *  de este mes que le revierte comisión (como closer o como director). */
function lineasDeReversa(cx: Contexto, m: MiembroEquipo, reversas: Reversa[], entradas: Record<string, EntradaLiquidacion>): LineaLiquidada[] {
  const out: LineaLiquidada[] = [];
  for (const r of reversas) {
    for (const parte of r.partes) {
      if (parte.miembroId !== m.id || parte.reversa < 0.005) continue;
      out.push(lineaDeReversa(cx, r, parte, entradas[claveEntrada(m.id, conceptoDeReversa(r, parte))]));
    }
  }
  return out;
}

const idDeuda = (periodo: string, mon: Moneda, sentido: "entra" | "sale") => `arrastre-${sentido}:${periodo}:${mon}`;

/** Lo que quedó debiendo de la liquidación anterior (cerrada): se descuenta de ésta. */
function lineaDeDeudaQueEntra(cx: Contexto, m: MiembroEquipo, mesAnterior: string, mon: Moneda, deuda: number, entrada: EntradaLiquidacion | undefined): LineaLiquidada {
  const clave = idDeuda(mesAnterior, mon, "entra");
  const nombreMes = nombrePeriodo(mesAnterior);
  const regla = `Lo que ${m.nombre.split(" ")[0]} quedó debiendo de la liquidación de ${nombreMes} (las devoluciones que se le descontaron fueron más que lo que cobraba) se descuenta de ${nombrePeriodo(cx.rango.clave)}`;
  let desglose: DesgloseLinea | undefined = desgloseDeudaQueEntra({ regla, moneda: mon, deuda, mesAnterior: nombreMes });
  let monto = -deuda;
  let detalle = `Lo que quedó debiendo de ${nombreMes}: se descuenta de este mes`;
  let corregido = false;
  if (entrada?.monto !== undefined && Number.isFinite(entrada.monto)) {
    detalle = `Corregido a mano: la cuenta daba ${plata(r2(monto), mon)}${entrada.nota?.trim() ? ` · ${entrada.nota.trim()}` : ""}`;
    desglose = conCorreccion(desglose, r2(monto), entrada.nota);
    monto = entrada.monto;
    corregido = true;
  }
  monto = r2(monto);
  return {
    clave, conceptoId: clave, tipo: "arrastre", nombre: `Deuda de ${nombreMes}`, detalle, moneda: mon,
    monto, montoBase: r2(aMonedaBase(monto, mon, cx.base, cx.tc)), variable: true, enFinanzas: true, corregido, desglose,
  };
}

/* ---------- Lo que entró después del corte del mes anterior ----------
   Aldana (29/10): «el próximo cierre tiene que cubrir todo lo que pase del 25 al 31». Un mes cerrado con fecha de corte deja afuera lo que
   entró después: la liquidación que sigue lo trae solo, para cada uno, como la diferencia entre lo que daba el mes entero hoy y lo que se
   pagó. Lo que se cobró antes no se toca; si se reabre el mes y se vuelve a cerrar entero, la diferencia es cero. */

export const PREFIJO_DE_RESTO = "resto:";
const claveDeResto = (mesAnterior: string) => `${PREFIJO_DE_RESTO}${mesAnterior}`;

export interface RestoDeCorte {
  miembroId: ID;
  /* Lo que se cerró (sin el resto de otro mes) y lo que daría hoy con todo el mes. */
  cerrado: number;
  hoy: number;
  /* El día del corte (aaaa-mm-dd), para decirlo. Vacío si se cerró el mes entero: entonces es lo que cambió después de cerrar. */
  corte: string;
  /* Si sus renglones variables los calcula Finanzas (los closers): el resto ya está en los costos de ese mes, no se vuelve a cargar al cerrar. */
  enFinanzas: boolean;
  /* Qué renglones cambiaron desde el cierre, y los cobros que entraron después del corte y cuentan en lo suyo: para ver DE DÓNDE sale el
     resto (Aldana, 01/11: «quería ver cuáles son las ventas que está contemplando»). */
  renglones: CambioDeRenglon[];
  despues: ItemDesglose[];
}

/** Un renglón de una persona: lo que se cerró y lo que da hoy con todo el mes, y de dónde sale la diferencia (23/11: el ajuste sólo
 *  decía «Comisión: antes → hoy» y nadie sabía por qué; eran ventas que después del cierre pasaron a una estrategia que no le cuenta, y
 *  costos del mes que bajaron). */
export interface CambioDeRenglon {
  clave: string; nombre: string; cerrado: number; hoy: number;
  /* Los pasos de la cuenta (en plata) que se movieron: «Costos del mes que se le imputan: 70.000 → 68.733». */
  pasos?: PasoQueCambio[];
  /* Los cobros que contaban al cerrar y hoy no (con el motivo de hoy) y los que hoy cuentan y al cerrar no. Sólo si el renglón existe en
     los dos y las dos listas están completas: con un recorte no se sabe qué salió. */
  salieron?: ItemDesglose[];
  entraron?: ItemDesglose[];
}
export interface PasoQueCambio {
  texto: string; cerrado: number; hoy: number;
  /* De qué está hecho el paso (los costos del mes: gastos operativos, pagos al equipo marcados…): las partes que se movieron. */
  partes?: { texto: string; cerrado: number; hoy: number }[];
}

/* Un cobro se reconoce por el instante, el monto y la cuenta: el nombre del cliente puede haberse corregido después. */
const claveDeCobro = (it: ItemDesglose) => `${it.fecha}|${r2(it.monto)}|${it.procesador ?? ""}`;

/* La lista completa de cobros de un renglón; null si guardó un recorte (o nada): no se puede comparar. */
function cobrosDe(l: LineaLiquidada): ItemDesglose[] | null {
  const lista = l.desglose?.lista;
  if (!lista || lista.tipo !== "cobros") return null;
  if (lista.todos) return lista.todos;
  return lista.items.length === lista.total ? lista.items : null;
}

/* Lo que se le resta a una lista (una bolsa: dos cobros iguales cuentan dos veces). */
function sinLosDe(a: readonly ItemDesglose[], b: readonly ItemDesglose[]): ItemDesglose[] {
  const quedan = new Map<string, number>();
  for (const it of b) quedan.set(claveDeCobro(it), (quedan.get(claveDeCobro(it)) ?? 0) + 1);
  return a.filter((it) => {
    const k = claveDeCobro(it), n = quedan.get(k) ?? 0;
    if (n > 0) { quedan.set(k, n - 1); return false; }
    return true;
  });
}

const minuscula = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** De dónde sale lo que cambió en un renglón entre el cierre y hoy: los pasos de la cuenta que se movieron y los cobros que salieron o
 *  entraron, cada uno con su motivo (el de la regla que hoy lo deja afuera, o el que lo dejaba afuera al cerrar). */
export function porQueCambioElRenglon(antes: LineaLiquidada, hoy: LineaLiquidada, corteDia = ""): Pick<CambioDeRenglon, "pasos" | "salieron" | "entraron"> {
  const out: Pick<CambioDeRenglon, "pasos" | "salieron" | "entraron"> = {};
  const pasosAntes = antes.desglose?.pasos ?? [], pasosHoy = hoy.desglose?.pasos ?? [];
  const ultimo = pasosHoy.length - 1;
  const pasos: PasoQueCambio[] = [];
  pasosHoy.forEach((p, i) => {
    /* El último «igual» es el renglón mismo; los subtotales y los porcentajes salen de los demás. */
    if (p.formato !== "plata" || p.op === "igual" || i === ultimo) return;
    const a = pasosAntes.find((x) => x.texto === p.texto && x.op === p.op && x.formato === "plata");
    if (!a || Math.abs(r2(p.valor) - r2(a.valor)) < 0.01) return;
    /* Los subtotales de grupo se repiten en sus partes: van las partes. */
    const partes = (p.partes ?? []).filter((x) => !x.grupo).flatMap((x) => {
      const y = (a.partes ?? []).find((z) => z.texto === x.texto && !z.grupo);
      return y && Math.abs(r2(x.valor) - r2(y.valor)) >= 0.01 ? [{ texto: x.texto, cerrado: r2(y.valor), hoy: r2(x.valor) }] : [];
    });
    pasos.push({ texto: p.texto, cerrado: r2(a.valor), hoy: r2(p.valor), ...(partes.length ? { partes } : {}) });
  });
  if (pasos.length) out.pasos = pasos;
  const ca = cobrosDe(antes), ch = cobrosDe(hoy);
  if (!ca || !ch) return out;
  /* El mismo cobro en la lista de los que no cuentan del otro lado: su motivo, y su estrategia y closer de ese momento. */
  const excluidosDe = (l: LineaLiquidada) => {
    const m = new Map<string, ItemDesglose>();
    for (const x of l.desglose?.lista?.excluidos ?? []) if (x.motivo && !m.has(claveDeCobro(x))) m.set(claveDeCobro(x), x);
    return m;
  };
  const exHoy = excluidosDe(hoy), exAntes = excluidosDe(antes);
  /* «Webinar → VSL YOUTUBE»: lo que era al cerrar y lo que es hoy, si cambió. */
  const deA = (a?: string, b?: string) => (a && b && a !== b ? `${a} → ${b}` : a ?? b);
  const conLoDeHoy = (it: ItemDesglose, otro: ItemDesglose | undefined, alReves: boolean): Partial<ItemDesglose> => {
    if (!otro) return {};
    const [a, b] = alReves ? [otro, it] : [it, otro];
    const estrategia = deA(a.estrategia, b.estrategia), closer = deA(a.closer, b.closer);
    return { ...(estrategia ? { estrategia } : {}), ...(closer ? { closer } : {}) };
  };
  const salieron = sinLosDe(ca, ch).map((it) => {
    const x = exHoy.get(claveDeCobro(it));
    return {
      ...it, ...conLoDeHoy(it, x, false),
      monto: -it.monto, ...(it.fee !== undefined ? { fee: -it.fee } : {}), ...(it.neto !== undefined ? { neto: -it.neto } : {}),
      motivo: x ? `Salió: ${minuscula(x.motivo!)}` : "Salió: hoy ya no está entre sus cobros del mes (se borró, cambió de fecha o de venta)",
    };
  });
  /* Lo que entró después del corte ya va en su propia lista. */
  const entraron = sinLosDe(ch, ca).filter((it) => !corteDia || diaDe(it.fecha) <= corteDia).map((it) => {
    const x = exAntes.get(claveDeCobro(it));
    return {
      ...it, ...conLoDeHoy(it, x, true),
      motivo: x ? `Entró: al cerrar no contaba (${minuscula(x.motivo!)})` : "Entró: se cargó o se concilió después de cerrar",
    };
  });
  if (salieron.length) out.salieron = salieron;
  if (entraron.length) out.entraron = entraron;
  return out;
}

/* «Salieron 5 cobros (US$ 9.900): es de la estrategia X, que no cuenta». Con motivos distintos, cuántos de cada uno. */
function resumenDeCobros(items: readonly ItemDesglose[], verbo: [string, string], moneda: Moneda): string {
  const porMotivo = new Map<string, number>();
  for (const it of items) {
    const m = (it.motivo ?? "").replace(/^(Salió|Entró): /, "");
    porMotivo.set(m, (porMotivo.get(m) ?? 0) + 1);
  }
  const suma = r2(items.reduce((a, it) => a + Math.abs(it.monto), 0));
  const motivos = [...porMotivo].filter(([m]) => m).map(([m, n]) => (porMotivo.size === 1 ? m : `${m} (${n})`)).join("; ");
  return `${items.length === 1 ? verbo[0] : verbo[1]} ${cant(items.length, "cobro", "cobros")} (${plata(suma, moneda)})${motivos ? `: ${motivos}` : ""}`;
}

/* «costos del mes que se le imputan US$ 70.000 → US$ 68.733 (gastos operativos US$ 29.000 → US$ 27.733)». */
function textoDePasos(pasos: readonly PasoQueCambio[], moneda: Moneda): string {
  const de = (x: { texto: string; cerrado: number; hoy: number }) => `${minuscula(x.texto)} ${plata(x.cerrado, moneda)} → ${plata(x.hoy, moneda)}`;
  return pasos.map((p) => `${de(p)}${p.partes?.length ? ` (${p.partes.map(de).join("; ")})` : ""}`).join("; ");
}

/** Por qué cambió lo de una persona, corto (sin los montos de cada renglón): para la lista del mes cerrado. Vacío si no se sabe. */
export function porQueCambio(renglones: readonly CambioDeRenglon[], moneda: Moneda): string {
  const varios = renglones.length > 1;
  return renglones.map((x) => {
    const frases: string[] = [];
    if (x.salieron?.length) frases.push(resumenDeCobros(x.salieron, ["Salió", "Salieron"], moneda));
    if (x.entraron?.length) frases.push(resumenDeCobros(x.entraron, ["Entró", "Entraron"], moneda));
    if (x.pasos?.length) frases.push(`En la cuenta: ${textoDePasos(x.pasos, moneda)}`);
    return frases.length ? `${varios ? `${x.nombre} · ` : ""}${frases.join(". ")}` : "";
  }).filter(Boolean).join(" · ");
}

/** Lo que cambió en un renglón, dicho en pocas frases: el monto, los cobros que salieron o entraron y los pasos de la cuenta que se movieron. */
export function textoDelCambio(x: CambioDeRenglon, moneda: Moneda): string {
  const d = r2(x.hoy - x.cerrado);
  const frases = [`${x.nombre}: ${plata(r2(x.cerrado), moneda)} → ${plata(r2(x.hoy), moneda)} (${d > 0 ? "+" : ""}${plata(d, moneda)})`];
  if (x.salieron?.length) frases.push(resumenDeCobros(x.salieron, ["Salió", "Salieron"], moneda));
  if (x.entraron?.length) frases.push(resumenDeCobros(x.entraron, ["Entró", "Entraron"], moneda));
  if (x.pasos?.length) frases.push(`En la cuenta: ${textoDePasos(x.pasos, moneda)}`);
  return `${frases.join(". ")}.`;
}

/* Con o sin fecha de corte: lo que cambió después de cerrar el mes anterior pasa solo a este, a cada uno lo suyo. Antes, cerrado sin corte, había
   que sumarlo a mano, y a mano se pierde la cadena (05/11: al corregir 5 ventas de YouTube de octubre, a Agustín le tocaban US$ 495 menos y a
   Nahuel, cuya comisión resta la de Agustín, US$ 49,50 más; el descuento de Agustín se hizo a mano y lo de Nahuel se pasaba por alto). */
function restoDelMesAnterior(e: EstadoApp, mesAnterior: string): Map<ID, RestoDeCorte> {
  const out = new Map<ID, RestoDeCorte>();
  const prev = e.liquidaciones.find((l) => l.periodo === mesAnterior && l.estado === "cerrada" && l.resultado);
  if (!prev?.resultado) return out;
  /* Un corte el último día (o ninguno) es el mes entero: lo que queda es lo que cambió, no lo que entró después. */
  const conCorte = corteDe(prev.periodo, prev.corte) ? String(prev.corte).slice(0, 10) : "";
  for (const d of diferenciasDesdeElCierre(e, prev)) {
    const lineas = prev.resultado.personas.find((p) => p.miembroId === d.miembroId)?.lineas ?? [];
    /* Las que calcula Finanzas son las comisiones de las ventas (y lo que se les revierte): un descuento o un monto a mano a un closer no
       cambia de qué lado va su resto. */
    const comisiones = lineas.filter((l) => ["porcentaje", "tramo", "devolucion"].includes(l.tipo) && Math.abs(l.montoBase) >= 0.005 && !l.clave.startsWith(PREFIJO_DE_RESTO));
    out.set(d.miembroId, {
      miembroId: d.miembroId, cerrado: d.cerrado, hoy: d.hoy, corte: conCorte,
      enFinanzas: comisiones.length > 0 && comisiones.every((l) => l.enFinanzas),
      renglones: d.renglones, despues: d.despues,
    });
  }
  return out;
}

/* La lista del renglón de ajuste: los cobros que salieron (en negativo) o entraron desde el cierre, con su motivo, y los que entraron después
   del corte. Un cobro que cambió en dos renglones de la misma persona va una vez. */
function listaDelResto(r: RestoDeCorte, dia: string, mon: Moneda): { lista: ListaDesglose } | undefined {
  const vistos = new Set<string>();
  const cambiados: ItemDesglose[] = [];
  for (const x of r.renglones) {
    for (const it of [...(x.salieron ?? []), ...(x.entraron ?? [])]) {
      const k = `${claveDeCobro({ ...it, monto: Math.abs(it.monto) })}|${it.monto < 0 ? "-" : "+"}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      cambiados.push(it);
    }
  }
  if (!cambiados.length) {
    if (!r.despues.length) return undefined;
    const lista = listaDeItems(r.despues, mon, `Los cobros después del ${dia} que cuentan en lo suyo`, `Los ${LIMITE_LISTA} cobros más grandes después del ${dia} que cuentan en lo suyo`);
    return lista ? { lista } : undefined;
  }
  const todos = [...cambiados, ...r.despues.map((it) => ({ ...it, motivo: `Entró: después del corte del ${dia}` }))];
  const lista = listaDeItems(todos, mon, "Los cobros que cambiaron desde el cierre", `Los ${LIMITE_LISTA} cobros más grandes que cambiaron desde el cierre`);
  return lista ? { lista } : undefined;
}

function lineaDeResto(cx: Contexto, m: MiembroEquipo, r: RestoDeCorte, entrada: EntradaLiquidacion | undefined): LineaLiquidada {
  const mesAnterior = moverPeriodo(cx.rango.clave, -1);
  const clave = claveDeResto(mesAnterior);
  const nombreMes = nombrePeriodo(mesAnterior);
  const dia = r.corte ? `${r.corte.slice(8, 10)}/${r.corte.slice(5, 7)}` : "";
  const nombre = r.corte ? `Resto de ${nombreMes}, después del ${dia}` : `Ajuste de ${nombreMes}: cambió después de cerrar`;
  const mon = cx.base;
  let monto = r2(r.hoy - r.cerrado);
  let desglose: DesgloseLinea | undefined = {
    regla: r.corte
      ? `${nombreMes} se cerró con fecha de corte el ${dia}: lo que entró después y lo que cambió desde el cierre se paga en esta liquidación, a cada uno lo suyo.`
      : `${nombreMes} ya está cerrado: lo que cambió después (una venta corregida, un cobro que se concilió tarde) se paga o se descuenta en esta liquidación, a cada uno lo suyo, con las comisiones que dependen de otras.`,
    moneda: mon,
    pasos: [
      plataPaso("base", `Lo que da ${nombreMes} entero, con los datos de hoy`, r.hoy, mon),
      plataPaso("menos", `Lo que ya se pagó al cerrar ${nombreMes}`, r.cerrado, mon),
      plataPaso("igual", "Lo que falta pagar", monto, mon),
    ],
    avisos: [
      ...r.renglones.map((x) => `Qué cambió · ${textoDelCambio(x, mon)}`),
      "Si se reabre el mes anterior y se cierra entero, esta diferencia queda en cero. Si no corresponde, se puede corregir el monto a mano.",
    ],
    ...(listaDelResto(r, dia, mon) ?? {}),
  };
  let detalle = r.corte
    ? `Con todo ${nombreMes} da ${plata(r.hoy, mon)} y se pagaron ${plata(r.cerrado, mon)} al cerrar hasta el ${dia}`
    : `Con los datos de hoy ${nombreMes} da ${plata(r.hoy, mon)} y se liquidaron ${plata(r.cerrado, mon)} al cerrarlo`;
  let corregido = false;
  if (entrada?.monto !== undefined && Number.isFinite(entrada.monto)) {
    detalle = `Corregido a mano: la cuenta daba ${plata(monto, mon)}${entrada.nota?.trim() ? ` · ${entrada.nota.trim()}` : ""}`;
    desglose = conCorreccion(desglose, monto, entrada.nota);
    monto = entrada.monto;
    corregido = true;
  }
  monto = r2(monto);
  return {
    clave, conceptoId: clave, tipo: "arrastre", nombre, detalle, moneda: mon,
    monto, montoBase: monto, variable: true, enFinanzas: r.enFinanzas, corregido, desglose,
  };
}

/** El mes da en negativo: no se le paga nada y lo que queda debiendo pasa al mes siguiente. */
function lineaDeDeudaQueSale(cx: Contexto, nombre: string, mon: Moneda, suma: number): LineaLiquidada {
  const periodo = cx.rango.clave;
  const siguiente = nombrePeriodo(moverPeriodo(periodo, 1));
  const deuda = r2(-suma);
  const regla = `Este mes la suma de los renglones de ${nombre.split(" ")[0]} da en negativo (las devoluciones que se le descuentan son más que lo que cobra): no se le paga nada y lo que queda debiendo pasa a la liquidación de ${siguiente}`;
  return {
    clave: idDeuda(periodo, mon, "sale"), tipo: "arrastre", nombre: `Pasa a ${siguiente}`,
    detalle: `Queda debiendo ${plata(deuda, mon)}: se descuenta de la liquidación de ${siguiente}`, moneda: mon,
    monto: deuda, montoBase: r2(aMonedaBase(deuda, mon, cx.base, cx.tc)), variable: true, enFinanzas: true,
    desglose: desgloseDeudaQueSale({ regla, moneda: mon, suma, deuda, mesSiguiente: siguiente }),
  };
}

/* ---------- La liquidación ---------- */

/** Quiénes entran en la liquidación: los activos con algo cargado, y los
 *  activos sin nada cargado (salvo el CEO), para que nadie quede afuera
 *  sin que se note. De los que ya no están:
 *  - con esquema, sólo el período en que se fueron (tienen fecha de salida
 *    y es de este período o después): cobran los días que estuvieron. Sin
 *    fecha de salida no entran, como siempre: su fijo no sigue corriendo.
 *  - sin esquema, si Finanzas les calcula comisión (ver comisionDeFinanzas)
 *    y no se fueron antes del período.
 *  `desde` es el primer día del período. Los que no tienen nada en el mes
 *  se sacan después (calcularLiquidacion). */
export function miembrosALiquidar(e: EstadoApp, desde?: string): MiembroEquipo[] {
  const conEsquema = new Set(e.honorarios.filter((h) => h.conceptos.length > 0).map((h) => h.miembroId));
  const conAlgo = new Set(e.honorarios.map((h) => h.miembroId));
  const estuvo = (m: MiembroEquipo) => !desde || !m.hasta || m.hasta >= desde;
  return e.equipo
    .filter((m) => (m.activo && (conAlgo.has(m.id) || m.rol !== "ceo"))
      || (!m.activo && conEsquema.has(m.id) && Boolean(m.hasta) && estuvo(m))
      || (!m.activo && !conEsquema.has(m.id) && tasaImplicita(m) > 0 && estuvo(m)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/* Quien vende y no tiene nada cargado en lo que cobra igual le cuesta
   comisión a Finanzas, que la calcula con equipo.comisionRate. Para que la
   liquidación no diga menos que Finanzas, ese renglón sale igual, con esa
   tasa y avisado. */
const tasaImplicita = (m: MiembroEquipo) =>
  (m.rol === "closer" || m.rol === "director") && !m.sinComision
    ? Math.max(m.comisionRate, ...Object.values(m.comisionServicios ?? {})) : 0;

export const ID_COMISION_DE_FINANZAS = "finanzas";

function comisionDeFinanzas(m: MiembroEquipo): ConceptoPago[] {
  const comun = {
    tipo: "porcentaje" as const, moneda: "USD" as const, base: "cash-neto" as const,
    alcance: m.rol === "director" ? "director" as const : "closer" as const,
    /* Un director que ya se fue cobra sólo lo que entró hasta su salida. */
    ...(m.rol === "director" && m.hasta ? { hasta: m.hasta } : {}),
  };
  /* Los servicios con su propio %, agrupados por tasa: un renglón por cada una. */
  const porTasa = new Map<number, ID[]>();
  for (const [id, t] of Object.entries(m.comisionServicios ?? {})) porTasa.set(t, [...(porTasa.get(t) ?? []), id]);
  return [
    { ...comun, id: ID_COMISION_DE_FINANZAS, nombre: "Comisión", tasa: m.comisionRate },
    ...[...porTasa.entries()].map(([tasa, productoIds], i) => ({
      ...comun, id: `${ID_COMISION_DE_FINANZAS}:${i}`, nombre: "Comisión por servicio", tasa, productoIds,
    })),
  ];
}

/** La liquidación del mes, calculada con los datos de hoy. Una liquidación
 *  cerrada se muestra con su foto (`resultado`), no con esto. */
/* Las categorías de gasto donde se cargan a mano los pagos a la gente del equipo. */
const CATEGORIAS_DE_EQUIPO = new Set(["Equipo / Salarios", "Edición de contenido", "Filmmaker"]);

/** `sinResto`: sin lo que quedó de después del corte del mes anterior. Lo usa la cuenta que compara contra lo cerrado (para no pedir el resto del
 *  resto) y nadie más. */
export interface OpcionesDeLiquidacion { sinResto?: boolean }

/* ---------- Lo que se pagó por fuera de la app ----------
   Julio, agosto y septiembre de 2026 se liquidaron y pagaron con la planilla de Angelo. La app los recalcula con las reglas y los datos de
   hoy (reglas que cambiaron después, comisiones de procesador reales, cuotas que pasaron de un closer a otro) y no da lo que se pagó
   (Aldana, 23/11). Con lo pagado cargado (Liquidacion.porFuera), la persona cobra eso: los
   renglones de la cuenta quedan a la vista y este renglón es la diferencia. No es «en Finanzas»: al cerrar entra en los costos, así el mes
   cuesta lo que se pagó. */
export const CLAVE_PAGADO = "pagado-por-fuera";

const diaDeFecha = (f?: string) => (f && /^\d{4}-\d{2}-\d{2}/.test(f) ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : "");

function lineaDePagadoPorFuera(cx: Contexto, p: PagadoPorFuera, cuentaDaba: number, variable: boolean): LineaLiquidada {
  const base = cx.base;
  const monto = r2(p.monto);
  const dif = r2(monto - cuentaDaba);
  const dia = diaDeFecha(p.fecha);
  const nota = p.nota?.trim();
  return {
    clave: CLAVE_PAGADO, tipo: "pagado", nombre: "Diferencia con lo que se pagó",
    detalle: `Se le pagó ${plata(monto, base)}${dia ? ` el ${dia}` : ""} por fuera de la app; la cuenta de la app da ${plata(cuentaDaba, base)}`,
    moneda: base, monto: dif, montoBase: dif, variable, enFinanzas: false,
    ...(p.cargadoPor || p.cargadoEn ? { cargado: `Lo cargó${p.cargadoPor ? ` ${p.cargadoPor}` : ""}${p.cargadoEn ? ` el ${fechaLarga(p.cargadoEn)}` : ""}.` } : {}),
    desglose: {
      regla: "Lo que se le pagó por fuera de la app manda sobre la cuenta: este renglón completa lo que se pagó.",
      moneda: base,
      pasos: [
        { op: "base", texto: `Se le pagó por fuera de la app${dia ? ` (${dia})` : ""}`, valor: monto, formato: "plata", moneda: base },
        { op: "menos", texto: "Lo que da la cuenta de la app con las reglas y los datos de hoy", valor: cuentaDaba, formato: "plata", moneda: base },
        { op: "igual", texto: "Diferencia", valor: dif, formato: "plata", moneda: base },
      ],
      avisos: [nota ? `De dónde sale lo pagado: ${nota}.` : "Lo pagado se cargó a mano."],
    },
  };
}

/** Lo que se le pagó por fuera de la app a cada uno en esa liquidación (vacío si no hay nada cargado). */
export function pagadosPorFuera(liq?: Pick<Liquidacion, "porFuera"> | null): Record<ID, PagadoPorFuera> {
  return liq?.porFuera?.personas ?? {};
}

/** La liquidación con lo pagado a una persona cargado (o sacado, con null). Lo cerrado no cambia: devuelve null. */
export function conPagadoPorFuera(liq: Liquidacion, miembroId: ID, pagado: PagadoPorFuera | null, fuente?: string): Liquidacion | null {
  if (liq.estado === "cerrada") return null;
  const personas = { ...pagadosPorFuera(liq) };
  if (pagado && Number.isFinite(pagado.monto)) personas[miembroId] = { ...pagado, monto: r2(pagado.monto) };
  else delete personas[miembroId];
  const hay = Object.keys(personas).length > 0;
  return {
    ...liq,
    porFuera: hay ? { ...(liq.porFuera ?? {}), ...(fuente ? { fuente } : {}), personas } : null,
  };
}

export function calcularLiquidacion(e: EstadoApp, periodo: string, liq?: Liquidacion | null, opciones: OpcionesDeLiquidacion = {}): ResultadoLiquidacion {
  const rango = rangoDePeriodo(periodo);
  /* Con fecha de corte, el profit y las devoluciones también llegan sólo hasta ese día. */
  const corte = corteDe(periodo, liq?.corte);
  const rangoMedido: RangoMes = corte ? { ...rango, hasta: corte } : rango;
  const tc = liq?.tipoCambio ?? e.ajustes.tipoCambio ?? 0;
  const cx = armarContexto(e, rango, tc, corte);
  const entradas = liq?.entradas ?? {};
  const extras = liq?.extras ?? [];
  const esquemaDe = new Map(e.honorarios.map((h) => [h.miembroId, h] as const));

  /* Primero todo lo que no depende del profit. Los % del profit van después:
     el profit se calcula con los sueldos de esta misma liquidación adentro. */
  type Fila = { persona: PersonaLiquidada; m: MiembroEquipo; lineas: (LineaLiquidada | null)[] };
  const filas: Fila[] = [];
  const delProfit: { fila: Fila; i: number; c: ConceptoPago }[] = [];

  /* Quien tiene un monto a mano cargado para este mes sale igual, aunque ya
     no esté entre los que se liquidan: un descuento no puede perderse en
     silencio. De ésos, sólo sale lo cargado a mano. */
  const aLiquidar = miembrosALiquidar(e, periodo.slice(0, 7) + "-01");
  const yaSalen = new Set(aLiquidar.map((m) => m.id));
  /* Y quien tiene cargado lo que se le pagó por fuera de la app aunque ya no esté: cobra lo que se le pagó. */
  const porFuera = pagadosPorFuera(liq);
  const soloMontos = new Set(e.equipo.filter((m) => !yaSalen.has(m.id) && (extras.some((x) => x.miembroId === m.id) || porFuera[m.id])).map((m) => m.id));

  /* Las devoluciones que se le descuentan a alguien este mes: las de la fecha
     de este mes y las que llegaron tarde (con su mes ya cerrado), que entran
     en la primera liquidación abierta. Y lo que alguien quedó debiendo de la
     liquidación anterior, si ya está cerrada. Quien tiene algo de eso sale
     igual aunque ya no esté entre los que se liquidan: una deuda no puede
     perderse en silencio. */
  const liquidadas = liquidadaEn(e.liquidaciones);
  const reversas = reversasDeComision(e, { propia: reglasPropias(cx, esquemaDe) }).filter((r) => !r.sinDescuento && mesDeLiquidacion(r.devolucion, e.liquidaciones, liquidadas) === periodo
    && (!corte || new Date(r.devolucion.fecha).getTime() <= corte.getTime()));
  const conReversa = new Set(reversas.flatMap((r) => r.partes.filter((x) => x.reversa >= 0.005 && x.miembroId).map((x) => x.miembroId as ID)));
  const mesAnterior = moverPeriodo(periodo, -1);
  const fotoAnterior = e.liquidaciones.find((l) => l.periodo === mesAnterior && l.estado === "cerrada" && l.resultado);
  const deudasDeAntes = new Map<ID, [Moneda, number][]>();
  for (const p of fotoAnterior?.resultado?.personas ?? []) {
    const d = (Object.entries(p.deuda ?? {}) as [Moneda, number][]).filter(([, n]) => n >= 0.005);
    if (d.length) deudasDeAntes.set(p.miembroId, d);
  }
  /* Lo que entró después del corte del mes anterior (si se cerró con fecha de corte): pasa solo a esta liquidación, a cada uno lo suyo. */
  const restos = opciones.sinResto ? new Map<ID, RestoDeCorte>() : restoDelMesAnterior(e, mesAnterior);
  const soloDevolucion = new Set(e.equipo
    .filter((m) => !yaSalen.has(m.id) && !soloMontos.has(m.id) && (conReversa.has(m.id) || deudasDeAntes.has(m.id) || restos.has(m.id))).map((m) => m.id));
  /* De éstos sólo salen sus montos a mano, sus devoluciones y su deuda. */
  const soloLoSuyo = new Set([...soloMontos, ...soloDevolucion]);
  const miembros = soloLoSuyo.size
    ? [...aLiquidar, ...e.equipo.filter((m) => soloLoSuyo.has(m.id))].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    : aLiquidar;

  for (const m of miembros) {
    const esq = esquemaDe.get(m.id);
    const sinCargar = !esq || esq.conceptos.length === 0;
    const pendiente = esq?.pendiente?.trim() || undefined;
    /* Sin nada cargado, lo que le calcula Finanzas: su comisión con la tasa de siempre. */
    const conceptos = soloLoSuyo.has(m.id) ? [] : sinCargar && tasaImplicita(m) > 0 ? comisionDeFinanzas(m) : esq?.conceptos ?? [];
    const fila: Fila = {
      m, lineas: [],
      persona: {
        miembroId: m.id, nombre: m.nombre, puesto: m.puesto?.trim() || undefined,
        categoriaGasto: esq?.categoriaGasto?.trim() || categoriaPorDefecto(m),
        lineas: [], aPagar: {}, total: 0, fijo: 0, variable: 0, pendiente,
        ...(sinCargar && !soloLoSuyo.has(m.id) ? { sinCargar } : {}), ...(!m.activo ? { inactivo: true } : {}),
      },
    };
    for (const c of conceptos) {
      if (c.base === "profit" && (c.tipo === "porcentaje" || c.tipo === "tramo") && entradas[claveEntrada(m.id, c.id)]?.cantidad === undefined) {
        delProfit.push({ fila, i: fila.lineas.length, c });
        fila.lineas.push(null);
        continue;
      }
      const l = linea(cx, m, c, entradas[claveEntrada(m.id, c.id)], undefined, conceptos, [], vienenDelMesAnterior(e, m, conceptos, c, periodo, liq));
      fila.lineas.push(l);
      /* Con el interruptor del cierre del día prendido, el renglón que resta lo que no se paga. */
      const descuento = l ? lineaDeDescuento(cx, m, c, l, entradas[claveEntrada(m.id, c.id)], conceptos) : null;
      if (descuento) fila.lineas.push(descuento);
      /* Y, si una venta del setter trae su propio porcentaje, el renglón que suma o resta la diferencia. */
      const ajuste = l ? lineaDeAjusteDeSetter(cx, m, c, l, entradas[claveEntrada(m.id, c.id)], conceptos) : null;
      if (ajuste) fila.lineas.push(ajuste);
    }
    fila.lineas.push(...lineasDeReversa(cx, m, reversas, entradas));
    for (const x of extras) if (x.miembroId === m.id) fila.lineas.push(lineaExtra(cx, x));
    for (const [mon, deuda] of deudasDeAntes.get(m.id) ?? []) {
      fila.lineas.push(lineaDeDeudaQueEntra(cx, m, mesAnterior, mon, deuda, entradas[claveEntrada(m.id, idDeuda(mesAnterior, mon, "entra"))]));
    }
    const resto = restos.get(m.id);
    if (resto) fila.lineas.push(lineaDeResto(cx, m, resto, entradas[claveEntrada(m.id, claveDeResto(mesAnterior))]));
    filas.push(fila);
  }

  /* El profit: el resultado operativo de Finanzas sin los gastos que ya
     cargó esta liquidación (si se reabrió), menos lo que esta liquidación
     va a cargar en costos directos y gastos operativos. Las comisiones de
     closers y del director ya están adentro: Finanzas las calcula solas. */
  const idLiq = idLiquidacion(periodo);
  const pyl = calcularPyL({ ...e, gastos: e.gastos.filter((g) => g.extra?.liquidacionId !== idLiq) }, rangoMedido);
  let aCargar = 0;
  /* De lo que carga esta liquidación, lo que es comisión (del director, del setter, y los descuentos que se le hacen a un closer):
     para decirlo aparte de los sueldos en el desglose de los costos (Aldana, 29/10). */
  let aCargarComisiones = 0;
  for (const f of filas) {
    if ((categoriaDe(e, f.persona.categoriaGasto)?.grupo ?? "operativo") === "dueno") continue;
    for (const l of f.lineas) {
      if (!l || l.enFinanzas) continue;
      /* El resto del mes anterior ya estaba en los costos de ese mes (con todo el mes): contarlo acá lo sumaría dos veces. */
      if (l.clave.startsWith(PREFIJO_DE_RESTO)) continue;
      aCargar += l.montoBase;
      const g = grupoDeLinea(f.m.rol, f.persona.categoriaGasto, l);
      if (g === "closers" || g === "directores") aCargarComisiones += l.montoBase;
    }
  }
  /* Los pagos al equipo que alguien cargó a mano como gasto y la liquidación no cuenta (editores, filmmaker, una sociedad):
     entran como gasto operativo; se dice cuánto es para poder compararlo con «sueldos del equipo». */
  const equipoCargado = r2(costosDelMes({ ...e, gastos: e.gastos.filter((g) => g.extra?.liquidacionId !== idLiq) }, rangoMedido)
    .filter((g) => g.grupo === "operativo" && CATEGORIAS_DE_EQUIPO.has(g.categoria)).reduce((a, g) => a + g.monto, 0));
  const profit = r2(pyl.operativoCC - aCargar);
  const prof: Profit = {
    profit, parte: parteMarketing(e, rangoMedido),
    /* Lo cobrado menos el profit: todo lo que le resta el mes (devoluciones incluidas). */
    costos: r2(pyl.cobrado - profit),
    devueltos: devolucionesDelMes(e, rangoMedido),
    partes: {
      cash: r2(pyl.cobrado), ...(pyl.devoluciones > 0 ? { devoluciones: r2(pyl.devoluciones) } : {}),
      procesadores: r2(pyl.feesProcesador), comisiones: r2(pyl.comisionCloser + pyl.comisionDirector),
      otrosDirectos: r2(pyl.otrosDirectos), gastosOperativos: r2(pyl.gastosOperativos), sueldos: r2(aCargar),
      comisionesDeLiquidacion: r2(aCargarComisiones), ...(equipoCargado > 0 ? { equipoCargado } : {}),
      honorariosCeo: r2(pyl.honorariosCeo),
      ...(totalMarcados(e, rangoMedido) > 0 ? { pagosDeEquipo: totalMarcados(e, rangoMedido) } : {}),
    },
  };
  const calcular = (x: (typeof delProfit)[number], descuentos: DescuentoProfit[] = []) => {
    x.fila.lineas[x.i] = linea(cx, x.fila.m, x.c, entradas[claveEntrada(x.fila.m.id, x.c.id)], prof, undefined, descuentos);
  };
  /* Primero los que no descuentan nada; después los que restan la comisión de otro (al socio se
     le descuenta la del director de tráfico antes de su %), que para entonces ya está calculada. Un solo
     nivel: si la comisión de la que se descuenta depende de otra, todavía no existe y no resta. */
  for (const x of delProfit) if (!x.c.descuentaComisionDe?.length) calcular(x);
  for (const x of delProfit) {
    if (!x.c.descuentaComisionDe?.length) continue;
    const descuentos: DescuentoProfit[] = [];
    for (const id of x.c.descuentaComisionDe) {
      const otra = filas.find((f) => f.m.id === id);
      if (!otra) continue;
      const monto = r2(otra.lineas.reduce((a, l) => a + (l && l.base === "profit" ? l.montoBase : 0), 0));
      if (monto > 0) descuentos.push({ nombre: otra.m.nombre, monto });
    }
    calcular(x, descuentos);
  }

  const personas = filas.map(({ persona, lineas }) => {
    const ls = lineas.filter((l): l is LineaLiquidada => l !== null)
      .map((l) => (l.conceptoId?.split(":")[0] === ID_COMISION_DE_FINANZAS && !l.corregido
        ? {
          ...l, detalle: `${l.detalle} · con la tasa que usa Finanzas: no tiene cargado lo que cobra`,
          ...(l.desglose ? { desglose: { ...l.desglose, avisos: [...(l.desglose.avisos ?? []), "No tiene cargado lo que cobra: esta comisión sale con la tasa que usa Finanzas."] } } : {}),
        }
        : l));
    /* Si el mes da en negativo por las devoluciones (las que se le descuentan
       son más que lo que cobra), no se le paga nada: lo que queda debiendo es
       otro renglón que pasa a la liquidación que sigue. Un descuento a mano
       solo (sin devoluciones) sigue como siempre: queda en negativo. */
    /* Un monto a mano marcado como adelanto de un renglón que ya da: se resta lo adelantado (no se paga dos veces). */
    for (const x of extras) {
      if (x.miembroId !== persona.miembroId || !x.adelantoDe) continue;
      const concepto = ls.find((l) => l.conceptoId === x.adelantoDe && l.tipo !== "extra");
      const adelanto = concepto ? lineaDeAdelanto(cx, x, concepto) : null;
      if (adelanto) ls.push(adelanto);
    }
    /* Si se le pagó por fuera de la app, cobra eso: la diferencia con la cuenta va en un renglón aparte. */
    const pagado = porFuera[persona.miembroId];
    let pagadoPorFuera: PersonaLiquidada["pagadoPorFuera"];
    if (pagado && Number.isFinite(pagado.monto)) {
      const cuentaDaba = r2(ls.reduce((a, l) => a + l.montoBase, 0));
      /* Variable si algo de lo que cobra es variable (una comisión); si sólo tiene fijo (o nada cargado), fijo. */
      const variable = ls.some((l) => l.variable);
      if (Math.abs(r2(pagado.monto) - cuentaDaba) >= 0.005) ls.push(lineaDePagadoPorFuera(cx, pagado, cuentaDaba, variable));
      pagadoPorFuera = { ...pagado, monto: r2(pagado.monto), cuentaDaba };
    }
    const sumas: Partial<Record<Moneda, number>> = {};
    for (const l of ls) sumas[l.moneda] = r2((sumas[l.moneda] ?? 0) + l.monto);
    const deuda: Partial<Record<Moneda, number>> = {};
    if (ls.some((l) => l.tipo === "devolucion" || l.tipo === "arrastre")) {
      for (const [mon, suma] of Object.entries(sumas) as [Moneda, number][]) {
        if (suma >= -0.005) continue;
        ls.push(lineaDeDeudaQueSale(cx, persona.nombre, mon, suma));
        deuda[mon] = r2(-suma);
      }
    }
    const aPagar: Partial<Record<Moneda, number>> = {};
    for (const l of ls) aPagar[l.moneda] = r2((aPagar[l.moneda] ?? 0) + l.monto);
    const fijo = r2(ls.filter((l) => !l.variable).reduce((a, l) => a + l.montoBase, 0));
    const variable = r2(ls.filter((l) => l.variable).reduce((a, l) => a + l.montoBase, 0));
    return {
      ...persona, lineas: ls, aPagar, fijo, variable, total: r2(fijo + variable), ...(Object.keys(deuda).length ? { deuda } : {}),
      ...(pagadoPorFuera ? { pagadoPorFuera } : {}),
    };
  }).filter((p) => !p.inactivo || Math.abs(p.total) >= 0.005 || p.lineas.some((l) => l.corregido) || Boolean(p.deuda) || Boolean(p.pagadoPorFuera));

  /* Lo que se pagó por fuera de la app y la cuenta no tenía también entra en los costos al cerrar: el profit del mes lo resta. */
  const difPagado = r2(personas.reduce((a, p) => {
    if ((categoriaDe(e, p.categoriaGasto)?.grupo ?? "operativo") === "dueno") return a;
    return a + p.lineas.filter((l) => l.tipo === "pagado").reduce((x, l) => x + l.montoBase, 0);
  }, 0));

  const aPagar: Partial<Record<Moneda, number>> = {};
  for (const p of personas) {
    for (const [mon, n] of Object.entries(p.aPagar) as [Moneda, number][]) aPagar[mon] = r2((aPagar[mon] ?? 0) + n);
  }
  return {
    personas,
    total: r2(personas.reduce((a, p) => a + p.total, 0)),
    fijo: r2(personas.reduce((a, p) => a + p.fijo, 0)),
    variable: r2(personas.reduce((a, p) => a + p.variable, 0)),
    aPagar, tipoCambio: tc, profit: r2(profit - difPagado), calculadoEn: new Date().toISOString(),
    ...(corte && liq?.corte ? { corte: liq.corte } : {}),
  };
}

/** Lo que hay que mirar antes de cerrar: renglones sin cargar, arreglos a
 *  definir y lo que se paga en pesos sin tipo de cambio. */
export function faltantes(r: ResultadoLiquidacion) {
  /* A quien se le pagó por fuera de la app no le falta nada: ya cobró lo que se le pagó. */
  const lineas = r.personas.filter((p) => !p.pagadoPorFuera).flatMap((p) => p.lineas.filter((l) => l.falta).map((l) => ({ persona: p, linea: l })));
  const pendientes = r.personas.filter((p) => !p.inactivo && !p.pagadoPorFuera && (p.pendiente || p.sinCargar));
  const sinCambio = !(r.tipoCambio > 0) && r.personas.some((p) => p.lineas.some((l) => l.moneda !== "USD" && l.monto !== 0));
  return { lineas, pendientes, sinCambio };
}

/** Lo que cambió después de cerrar este mes, ¿pasa solo al que sigue? Sí mientras el siguiente no esté cerrado (restoDelMesAnterior). */
export function pasaAlMesQueSigue(liquidaciones: readonly Liquidacion[], periodo: string): boolean {
  const siguiente = moverPeriodo(periodo, 1);
  return !liquidaciones.some((l) => l.periodo === siguiente && l.estado === "cerrada");
}

/** Lo que cambió desde que se cerró: un cobro que se concilió tarde, una
 *  venta que se corrigió. Lo cerrado no se toca; esto dice cuánto sería hoy. */
export function diferenciasDesdeElCierre(e: EstadoApp, liq: Liquidacion) {
  if (liq.estado !== "cerrada" || !liq.resultado) return [];
  /* Con fecha de corte, «hoy» es el mes entero: la diferencia es lo que entró después del corte (lo que se suma en la
     liquidación que sigue). */
  const hoy = calcularLiquidacion(e, liq.periodo, { ...liq, corte: null }, { sinResto: true });
  const antes = new Map(liq.resultado.personas.map((p) => [p.miembroId, p] as const));
  /* Lo cerrado sin el resto que traía de otro mes: se compara el mes con el mes. */
  const delResto = (id: ID) => (antes.get(id)?.lineas ?? []).filter((l) => l.clave.startsWith(PREFIJO_DE_RESTO)).reduce((a, l) => a + l.montoBase, 0);
  const corteDia = String(liq.corte ?? "").slice(0, 10);
  return hoy.personas
    .map((p) => {
      const a = antes.get(p.miembroId);
      const claves = new Set([...(a?.lineas ?? []).map((l) => l.clave), ...p.lineas.map((l) => l.clave)]);
      const renglones: CambioDeRenglon[] = [...claves].filter((c) => !c.startsWith(PREFIJO_DE_RESTO)).map((clave) => {
        const x = a?.lineas.find((l) => l.clave === clave), y = p.lineas.find((l) => l.clave === clave);
        const cambio: CambioDeRenglon = { clave, nombre: y?.nombre ?? x?.nombre ?? clave, cerrado: x?.montoBase ?? 0, hoy: y?.montoBase ?? 0 };
        return x && y && Math.abs(cambio.hoy - cambio.cerrado) >= 0.01 ? { ...cambio, ...porQueCambioElRenglon(x, y, corteDia) } : cambio;
      }).filter((c) => Math.abs(c.hoy - c.cerrado) >= 0.01);
      /* Los cobros que entraron después del corte y cuentan en algún renglón suyo: salen de las listas de sus renglones de hoy. */
      const vistos = new Set<string>();
      const despues: ItemDesglose[] = [];
      if (corteDia) {
        for (const l of p.lineas) {
          const lista = l.desglose?.lista;
          if (!lista || lista.tipo !== "cobros") continue;
          for (const it of lista.todos ?? lista.items) {
            if (diaDe(it.fecha) <= corteDia) continue;
            const k = `${it.fecha}|${it.cliente}|${it.monto}|${it.procesador ?? ""}`;
            if (vistos.has(k)) continue;
            vistos.add(k);
            despues.push(it);
          }
        }
      }
      return { miembroId: p.miembroId, nombre: p.nombre, cerrado: r2((a?.total ?? 0) - delResto(p.miembroId)), hoy: p.total, renglones, despues };
    })
    .filter((x) => Math.abs(x.hoy - x.cerrado) >= 0.01);
}

/* ---------- Al cerrar: lo que va a Finanzas ----------
   Un gasto por categoría y moneda, con la suma: el detalle por persona
   vive acá, que sólo ven los dueños. En Finanzas lo ve todo el equipo,
   así que ahí no va el sueldo de nadie con nombre y apellido. */

const slug = (s: string) => normalizar(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function gastosDeLiquidacion(e: EstadoApp, liq: Pick<Liquidacion, "id" | "periodo">, r: ResultadoLiquidacion): Gasto[] {
  const base = e.ajustes.monedaBase;
  const grupos = new Map<string, { categoria: string; moneda: Moneda; monto: number; personas: Set<ID> }>();
  for (const p of r.personas) {
    for (const l of p.lineas) {
      if (l.enFinanzas || Math.abs(l.monto) < 0.005) continue;
      const k = `${p.categoriaGasto}|${l.moneda}`;
      let g = grupos.get(k);
      if (!g) { g = { categoria: p.categoriaGasto, moneda: l.moneda, monto: 0, personas: new Set() }; grupos.set(k, g); }
      g.monto += l.monto;
      g.personas.add(p.miembroId);
    }
  }
  /* El día que se cierra si es dentro del mes (así se ve en "Este mes" de
     Finanzas, que llega hasta hoy); si se cierra después, el último día del
     mes. A mediodía: cae en ese día con cualquier huso. */
  const [a, m] = liq.periodo.split("-").map(Number);
  const hoy = new Date();
  const dia = hoy.getFullYear() === a && hoy.getMonth() === m - 1 ? hoy.getDate() : new Date(a, m, 0).getDate();
  const fecha = new Date(a, m - 1, dia, 12).toISOString();
  const ahora = hoy.toISOString();
  return [...grupos.values()]
    .filter((g) => g.monto > 0.005)
    .map((g): Gasto => {
      const enBase = g.moneda === base;
      const n = g.personas.size;
      return {
        id: `gas_liq_${liq.periodo}_${slug(g.categoria)}_${g.moneda.toLowerCase()}`,
        categoria: g.categoria,
        grupo: categoriaDe(e, g.categoria)?.grupo ?? "operativo",
        concepto: `Liquidación de ${nombrePeriodo(liq.periodo)} · ${n} ${n === 1 ? "persona" : "personas"}`,
        monto: r2(enBase ? g.monto : aMonedaBase(g.monto, g.moneda, base, r.tipoCambio)),
        moneda: base,
        fecha,
        recurrente: false,
        notas: "La cargó la liquidación de sueldos (Equipo y honorarios). Si se reabre, se borra sola.",
        creadoEn: ahora,
        extra: {
          liquidacionId: liq.id,
          ...(enBase ? {} : { montoOriginal: r2(g.monto), monedaOriginal: g.moneda, tipoCambio: r.tipoCambio }),
        },
      };
    });
}

/* ---------- Exportar ---------- */

/** La liquidación en CSV: una fila por renglón, con la persona adelante. */
export function liquidacionCsv(r: ResultadoLiquidacion, periodo: string): string {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const n = (x: number) => x.toFixed(2);
  const filas = [
    `Liquidación,${q(nombrePeriodo(periodo))}`,
    `Tipo de cambio,${n(r.tipoCambio)}`,
    "Persona,Puesto,Concepto,Detalle,Moneda,Monto,Monto en USD,Ya está en Finanzas",
  ];
  for (const p of r.personas) {
    for (const l of p.lineas) {
      filas.push([q(p.nombre), q(p.puesto ?? ""), q(l.nombre), q(l.nota ? `${l.detalle} · Nota: ${l.nota}` : l.detalle), l.moneda, n(l.monto), n(l.montoBase), l.enFinanzas ? "Sí" : "No"].join(","));
    }
    filas.push([q(p.nombre), q(p.puesto ?? ""), q("Total"), q(""), "USD", n(p.total), n(p.total), ""].join(","));
  }
  filas.push([q("Todo el equipo"), q(""), q("Total"), q(""), "USD", n(r.total), n(r.total), ""].join(","));
  return filas.join("\n");
}

/** Lo que se le manda a cada uno: su liquidación en texto, lista para pegar. */
export function textoParaEnviar(p: PersonaLiquidada, periodo: string, corte?: string | null): string {
  /* La nota de un monto a mano va debajo de su renglón: quien ejecuta el pago la lee ahí. */
  const lineas = p.lineas.flatMap((l) => [
    `• ${l.nombre}: ${plata(l.monto, l.moneda)}${l.detalle ? ` — ${l.detalle}` : ""}`,
    ...(l.nota ? [`   Nota: ${l.nota}`] : []),
  ]);
  const total = (Object.entries(p.aPagar) as [Moneda, number][])
    .filter(([, x]) => Math.abs(x) >= 0.005).map(([m, x]) => plata(x, m)).join(" + ");
  const hasta = corte ? ` (hasta el ${corte.slice(8, 10)}/${corte.slice(5, 7)})` : "";
  return [`Hola ${p.nombre.split(" ")[0]}, tu liquidación de ${nombrePeriodo(periodo)}${hasta}:`, ...lineas, `Total: ${total || plata(0, "USD")}`].join("\n");
}

/** El detalle de lo que cobra una persona, para mandarle: cada renglón con su regla y su cuenta paso a paso, con la misma forma que el informe de Angelo
 *  (Paso · Cálculo · Monto, y abajo lo que se paga), más los cobros que cuentan
 *  (Aldana, 01/11: «un reporte que le pueda mandar a Nahuel, a Agustín, a Santi y a Yari, con el detalle de qué es lo que cobran»; y el ejemplo de Angelo para Agustín). */
export function informeParaEnviar(p: PersonaLiquidada, periodo: string, corte?: string | null): string {
  const hasta = corte ? ` (hasta el ${corte.slice(8, 10)}/${corte.slice(5, 7)})` : "";
  const dia = (iso: string) => { const d = diaDe(iso); return `${d.slice(8, 10)}/${d.slice(5, 7)}`; };
  /* El valor de un paso como se lee dentro de una cuenta: sin el signo de la moneda, como en la hoja de Angelo («74.529,14 × 66,67%»). */
  const enCuenta = (x: PasoDesglose): string =>
    x.formato === "tasa" ? pct(x.valor * 100, decimalesTasa(x.valor))
    : x.formato === "fraccion" ? `${num(x.valor, 0)}/${num(x.de ?? 0, 0)}`
    : num(x.valor, x.formato === "plata" ? 2 : Number.isInteger(x.valor) ? 0 : 2);
  const suelto = (n: number) => num(n, Number.isInteger(n) ? 0 : 2);
  /* Cada paso con lo que va dando la cuenta: «Cálculo» muestra de dónde sale y «Monto», cómo queda. El «igual» no es un paso más: es lo que se paga. */
  const filasDe = (pasos: PasoDesglose[], mon: Moneda): string[] => {
    let acc = 0, n = 0;
    const filas: string[] = [];
    for (const x of pasos) {
      if (x.op === "igual") { acc = x.valor; continue; }
      const antes = acc;
      let calculo = "", cuantos = false;
      switch (x.op) {
        case "base": acc = x.valor; calculo = x.nota ?? ""; cuantos = x.formato === "cantidad" || x.formato === "fraccion"; break;
        case "mas": acc += x.valor; calculo = `${suelto(antes)} + ${enCuenta(x)}`; cuantos = x.formato === "cantidad"; break;
        case "menos": acc -= x.valor; calculo = `${suelto(antes)} − ${enCuenta(x)}`; break;
        case "por": acc *= x.formato === "fraccion" ? x.valor / (x.de || 1) : x.valor; calculo = `${suelto(antes)} × ${enCuenta(x)}`; break;
        case "tramos": acc = x.valor > 0 ? Math.floor(acc / x.valor + 1e-9) : 0; calculo = `${suelto(antes)} ÷ ${enCuenta(x)}, los tramos completos`; cuantos = true; break;
      }
      if (x.op !== "base" && x.nota) calculo += ` (${x.nota})`;
      const monto = x.op === "base" && x.formato === "tasa" ? pct(x.valor * 100, decimalesTasa(x.valor)) : cuantos ? suelto(acc) : plata(acc, x.moneda ?? mon);
      n++;
      filas.push(`   ${n}. ${x.texto}${calculo ? ` · ${calculo}` : ""} · ${monto}`);
    }
    return filas;
  };
  const bloques = p.lineas.map((l) => {
    const d = l.desglose;
    const partes: string[] = [`${l.nombre.toUpperCase()}`];
    if (d?.regla) partes.push(`Regla: ${d.regla}.`);
    if (d?.pasos.length) {
      partes.push("Paso · Cálculo · Monto");
      partes.push(...filasDe(d.pasos, l.moneda).map((f) => f.trimStart()));
    } else if (l.detalle) {
      partes.push(l.detalle);
    }
    if (l.nota) partes.push(`Nota: ${l.nota}`);
    const lista = d?.lista;
    if (lista && lista.tipo === "cobros") {
      const filas = lista.todos ?? lista.items;
      partes.push("", `${lista.titulo.replace(/^Los \d+ cobros más grandes/, "Los cobros")} (${lista.total}):`);
      for (const c of filas) {
        partes.push(`• ${dia(c.fecha)} · ${c.cliente}${c.servicio ? ` · ${c.servicio}` : ""}${c.procesador ? ` · ${c.procesador}` : ""} · ${plata(c.monto, lista.moneda)}${c.neto !== undefined && Math.abs((c.fee ?? 0)) >= 0.005 ? ` (neto ${plata(c.neto, lista.moneda)})` : ""}`);
      }
      if (!lista.todos && lista.resto) partes.push(`… y ${lista.resto.cantidad} más por ${plata(lista.resto.monto, lista.moneda)}`);
    } else if (lista && lista.tipo === "ventas") {
      partes.push("", `${lista.titulo} (${lista.total}):`);
      for (const c of lista.items) partes.push(`• ${dia(c.fecha)} · ${c.cliente}${c.servicio ? ` · ${c.servicio}` : ""} · ${plata(c.monto, lista.moneda)}`);
    } else if (lista && lista.tipo === "agendas") {
      partes.push("", `${lista.titulo} (${lista.total}${lista.vienen ? ` + ${lista.vienen.cantidad} de ${lista.vienen.de}` : ""}):`);
      lista.items.forEach((c, i) => partes.push(`${i + 1}. ${dia(c.fecha)} · ${c.cliente}${c.closer ? ` · ${c.closer}` : ""}${c.nota ? ` · ${c.nota}` : ""}`));
      if (lista.excluidos?.length) partes.push(`No cuentan: ${lista.excluidos.map((c) => `${c.cliente} (${(c.motivo ?? "").split(":")[0].toLowerCase()})`).join(", ")}`);
    }
    const dev = d?.reembolsos;
    if (dev?.items.length) {
      partes.push("", `Reembolsos a clientes, ya descontados adentro de los costos (${dev.items.length}):`);
      for (const c of dev.items) partes.push(`• ${dia(c.fecha)} · ${c.cliente}${c.servicio ? ` · ${c.servicio}` : ""} · −${plata(c.monto, dev.moneda)}`);
      partes.push(`Total: −${plata(dev.total, dev.moneda)}${dev.baja !== undefined ? ` (son ${plata(dev.baja, dev.moneda)} menos de comisión)` : ""}`);
    }
    if (dev?.noRestan?.length) {
      partes.push("", `Reembolsos que no te restan, porque son de ventas que no te suman: ${dev.noRestan.map((c) => `${c.cliente} (${plata(c.monto, dev.moneda)})`).join(", ")}`);
    }
    partes.push("", `Lo que se paga por esto: ${plata(l.monto, l.moneda)}`);
    return partes.join("\n");
  });
  const total = (Object.entries(p.aPagar) as [Moneda, number][])
    .filter(([, x]) => Math.abs(x) >= 0.005).map(([m, x]) => plata(x, m)).join(" + ");
  return [
    `Hola ${p.nombre.split(" ")[0]}, el detalle de tu liquidación de ${nombrePeriodo(periodo)}${hasta}:`,
    "",
    ...bloques.flatMap((b) => [b, "", "――――――――", ""]),
    `Total: ${total || plata(0, "USD")}`,
  ].join("\n");
}

/* ---------- Ver un renglón, mes a mes ---------- */

/** El renglón de una persona en una liquidación (con su desglose, si lo tiene). */
export function renglonDe(r: ResultadoLiquidacion | null | undefined, miembroId: ID, clave: string):
  { persona: PersonaLiquidada; linea: LineaLiquidada } | undefined {
  const persona = r?.personas.find((p) => p.miembroId === miembroId);
  const linea = persona?.lineas.find((l) => l.clave === clave);
  return persona && linea ? { persona, linea } : undefined;
}

/** Los meses cerrados en los que esta persona tuvo este renglón, del más
 *  viejo al más nuevo: para mirar cómo se calculó mes a mes. */
export function mesesDelRenglon(liquidaciones: Liquidacion[], miembroId: ID, clave: string): string[] {
  return liquidaciones
    .filter((l) => l.estado === "cerrada" && renglonDe(l.resultado, miembroId, clave))
    .map((l) => l.periodo)
    .sort();
}

/* ---------- Montos a mano, también para los meses que vienen ----------
   «Un closer cobró algo en su cuenta personal y el mes que viene hay que
   descontárselo» (Angelo, 06/10): el monto se anota con su nota para quien
   paga en la liquidación del mes al que corresponde, aunque todavía no haya
   llegado. Si ese mes todavía no tiene liquidación, se crea con lo único que
   tiene: el monto. Es la misma que arma sola la pantalla mientras no existe
   (liquidacionVacia), así que al motor no le cambia nada. */

/** Una liquidación sin nada cargado. */
export function liquidacionVacia(periodo: string, ahora = new Date().toISOString()): Liquidacion {
  return {
    id: idLiquidacion(periodo), periodo, estado: "abierta", entradas: {}, extras: [],
    pagos: {}, gastoIds: [], creadoEn: ahora,
  };
}

/** La lista de liquidaciones con el monto sumado en la del mes `periodo` (se
 *  crea si no existe), o null si ese mes ya está cerrado: lo cerrado no
 *  cambia. Con el mismo id dos veces, el monto queda una sola vez. */
export function conExtraEnMes(
  liquidaciones: Liquidacion[], periodo: string, extra: ExtraLiquidacion, ahora = new Date().toISOString(),
): { liquidaciones: Liquidacion[]; liquidacion: Liquidacion } | null {
  const actual = liquidaciones.find((l) => l.periodo === periodo);
  if (actual?.estado === "cerrada") return null;
  const base = actual ?? liquidacionVacia(periodo, ahora);
  const extras = base.extras.some((x) => x.id === extra.id)
    ? base.extras.map((x) => (x.id === extra.id ? extra : x))
    : [...base.extras, extra];
  const liquidacion: Liquidacion = { ...base, extras, actualizadoEn: ahora };
  return {
    liquidacion,
    liquidaciones: actual ? liquidaciones.map((l) => (l.id === actual.id ? liquidacion : l)) : [...liquidaciones, liquidacion],
  };
}

/** Marca (o desmarca) un monto a mano como adelanto de un renglón. A diferencia de sacarlo, se puede en una liquidación cerrada: no cambia
 *  ningún monto pagado, sólo dice que ese monto ya incluía el renglón. null si no está. */
export function conAdelantoEnExtra(
  liquidaciones: Liquidacion[], liquidacionId: ID, extraId: ID, conceptoId: ID | null, ahora = new Date().toISOString(),
): { liquidaciones: Liquidacion[]; liquidacion: Liquidacion } | null {
  const actual = liquidaciones.find((l) => l.id === liquidacionId);
  if (!actual || !actual.extras.some((x) => x.id === extraId)) return null;
  const extras = actual.extras.map((x) => {
    if (x.id !== extraId) return x;
    const { adelantoDe: _antes, ...resto } = x;
    return conceptoId ? { ...resto, adelantoDe: conceptoId } : resto;
  });
  const liquidacion: Liquidacion = { ...actual, extras, actualizadoEn: ahora };
  return { liquidacion, liquidaciones: liquidaciones.map((l) => (l.id === actual.id ? liquidacion : l)) };
}

/** La lista sin ese monto, o null si no está o la liquidación ya se cerró. */
export function sinExtraEnLiquidacion(
  liquidaciones: Liquidacion[], liquidacionId: ID, extraId: ID, ahora = new Date().toISOString(),
): { liquidaciones: Liquidacion[]; liquidacion: Liquidacion } | null {
  const actual = liquidaciones.find((l) => l.id === liquidacionId);
  if (!actual || actual.estado === "cerrada" || !actual.extras.some((x) => x.id === extraId)) return null;
  const liquidacion: Liquidacion = { ...actual, extras: actual.extras.filter((x) => x.id !== extraId), actualizadoEn: ahora };
  return { liquidacion, liquidaciones: liquidaciones.map((l) => (l.id === actual.id ? liquidacion : l)) };
}

/** Lo anotado para los meses que vienen (liquidaciones abiertas, después de
 *  `despuesDe`), del más cercano al más lejano. */
export function extrasPorVenir(liquidaciones: Liquidacion[], despuesDe: string):
  { liquidacionId: ID; periodo: string; extra: ExtraLiquidacion }[] {
  return liquidaciones
    .filter((l) => l.estado !== "cerrada" && l.periodo > despuesDe && l.extras.length > 0)
    .sort((a, b) => a.periodo.localeCompare(b.periodo))
    .flatMap((l) => l.extras.map((extra) => ({ liquidacionId: l.id, periodo: l.periodo, extra })));
}

/** Los meses en los que se puede anotar un monto mirando `mirando`: ése y los
 *  que vienen (hasta medio año), más el mes de hoy y los dos siguientes, sin
 *  los cerrados. */
export function mesesParaExtra(liquidaciones: Liquidacion[], mirando: string, hoy: string): string[] {
  const cerrados = new Set(liquidaciones.filter((l) => l.estado === "cerrada").map((l) => l.periodo));
  const candidatos = new Set<string>();
  for (let i = 0; i <= 6; i++) candidatos.add(moverPeriodo(mirando, i));
  for (let i = 0; i <= 2; i++) candidatos.add(moverPeriodo(hoy, i));
  return [...candidatos].filter((p) => p >= mirando && !cerrados.has(p)).sort();
}
