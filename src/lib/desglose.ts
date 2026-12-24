import type {
  BaseMedicion, DesgloseLinea, ID, ItemDesglose, ListaDesglose, Moneda, Pago, PasoDesglose, Venta,
} from "./types";
import { fechaLarga, money, num, pct } from "./format";
import { diaDeNegocio } from "./dia-negocio";

/* ==================================================================
   El desglose de un renglón de la liquidación: la cuenta con la que se
   llegó al monto, con los números del mes.

   No calcula nada por su cuenta. lib/honorarios.ts hace la cuenta de cada
   renglón y, con los MISMOS números que usó (lo cobrado, los procesadores,
   los tramos, los días), le pide acá que la deje escrita. Por eso el
   desglose no puede decir otra cosa que el monto que se ve.

   Una cuenta es una lista de pasos que se lee de arriba hacia abajo
   (PasoDesglose): arranca, suma, resta, multiplica o divide en tramos, y
   cada «igual» es un subtotal que lo anterior tiene que dar.
   `evaluarPasos` hace esa lectura: las pruebas la usan para comprobar que
   la cuenta cierra con el monto de cada renglón.

   Sin React y sin importar el motor (el motor es el que lo importa a este).
   ================================================================== */

const r2 = (n: number) => Math.round(n * 100) / 100;

/* Con centavos sólo si los tiene, como en toda la liquidación: "US$ 1.700",
   "US$ 3.456,78". */
const M = (n: number, moneda: Moneda) => money(n, moneda, Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2);
const C = (n: number) => num(n, Number.isInteger(n) ? 0 : 2);
const mayus = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

const cobros = (n: number) => `${C(n)} ${n === 1 ? "cobro" : "cobros"}`;
const devoluciones = (n: number) => `${C(n)} ${n === 1 ? "devolución" : "devoluciones"}`;
const ventasTxt = (n: number) => `${C(n)} ${n === 1 ? "venta" : "ventas"}`;

/* Un paso, con sólo los campos que dicen algo (el JSON de la foto del mes
   no lleva undefined ni NaN). */
export function paso(
  op: PasoDesglose["op"], texto: string, valor: number, formato: PasoDesglose["formato"],
  extra: { moneda?: Moneda; de?: number; nota?: string; partes?: PasoDesglose["partes"] } = {},
): PasoDesglose {
  const p: PasoDesglose = { op, texto, valor: Number.isFinite(valor) ? valor : 0, formato };
  if (extra.moneda) p.moneda = extra.moneda;
  if (extra.de !== undefined) p.de = extra.de;
  if (extra.nota) p.nota = extra.nota;
  if (extra.partes?.length) p.partes = extra.partes;
  return p;
}

export const plataPaso = (op: PasoDesglose["op"], texto: string, valor: number, moneda: Moneda, nota?: string) =>
  paso(op, texto, valor, "plata", { moneda, nota });

/* ---------- Leer una cuenta ---------- */

/** Hace la cuenta de arriba hacia abajo. `valor` es lo que queda al final y
 *  `fallas` dice en qué «igual» la cuenta no daba lo que el paso dice (con
 *  la tolerancia de un centavo redondeado). Una cuenta bien armada no tiene
 *  fallas. */
export function evaluarPasos(pasos: PasoDesglose[]): { valor: number; fallas: string[] } {
  let acc = 0;
  const fallas: string[] = [];
  pasos.forEach((p, i) => {
    switch (p.op) {
      case "base": acc = p.valor; break;
      case "mas": acc += p.valor; break;
      case "menos": acc -= p.valor; break;
      case "por": acc *= p.formato === "fraccion" ? p.valor / (p.de || 1) : p.valor; break;
      /* Igual que el motor: los tramos completos, con la misma holgura para los decimales. */
      case "tramos": acc = p.valor > 0 ? Math.floor(acc / p.valor + 1e-9) : 0; break;
      case "igual":
        if (Math.abs(acc - p.valor) > 0.005 + 1e-9) fallas.push(`Paso ${i + 1} («${p.texto}»): la cuenta da ${acc} y dice ${p.valor}.`);
        acc = p.valor;
        break;
    }
  });
  return { valor: acc, fallas };
}

/** El monto con el que cierra la cuenta (el último «igual»), o undefined si
 *  no hay ninguno. */
export function resultadoDelDesglose(d: Pick<DesgloseLinea, "pasos">): number | undefined {
  for (let i = d.pasos.length - 1; i >= 0; i--) if (d.pasos[i].op === "igual") return d.pasos[i].valor;
  return undefined;
}

/* ---------- Fijo, bono y pieza ---------- */

export interface ArgsFijo {
  regla: string;
  moneda: Moneda;
  mensual: number;
  /* Lo que dio la cuenta, a centavos. */
  monto: number;
  /* Si el fijo vale sólo una parte del mes: los días que le tocan. */
  prorrateo?: { dias: number; diasMes: number; desde: number; hasta: number; mes: string };
}

export function desgloseFijo(a: ArgsFijo): DesgloseLinea {
  const pasos = [plataPaso("base", "Monto por mes", a.mensual, a.moneda)];
  const avisos: string[] = [];
  if (a.prorrateo) {
    const q = a.prorrateo;
    pasos.push(paso("por", "Días del mes que le corresponden", q.dias, "fraccion", { de: q.diasMes, nota: `${q.dias} de ${q.diasMes} días` }));
    avisos.push(`Le corresponde del ${q.desde} al ${q.hasta} de ${q.mes}: el fijo se prorratea por días.`);
  }
  pasos.push(plataPaso("igual", "Monto del mes", a.monto, a.moneda));
  return { regla: a.regla, moneda: a.moneda, pasos, ...(avisos.length ? { avisos } : {}) };
}

export interface ArgsBono {
  regla: string;
  moneda: Moneda;
  /* Lo que vale el bono si se gana. */
  previsto: number;
  gano: boolean;
  condicion?: string;
  monto: number;
}

export function desgloseBono(a: ArgsBono): DesgloseLinea {
  const pasos = [plataPaso("base", "Bono", a.previsto, a.moneda)];
  if (!a.gano) pasos.push(paso("por", "No lo ganó este mes", 0, "cantidad"));
  pasos.push(plataPaso("igual", "Monto del mes", a.monto, a.moneda));
  const avisos = [
    a.gano ? "El bono viene como ganado: si no lo ganó, se apaga en la liquidación." : "Se apagó en la liquidación: este mes no lo ganó.",
    ...(a.condicion?.trim() ? [`Para ganarlo: ${a.condicion.trim()}.`] : []),
  ];
  return { regla: a.regla, moneda: a.moneda, pasos, avisos };
}

export interface ArgsPieza {
  regla: string;
  moneda: Moneda;
  tarifa: number;
  unidad: string;
  /* Cuántas se cargaron; sin cargar todavía, undefined. */
  cantidad?: number;
  monto: number;
}

export function desglosePieza(a: ArgsPieza): DesgloseLinea {
  const pasos: PasoDesglose[] = [];
  const avisos: string[] = [];
  if (a.cantidad === undefined) {
    pasos.push(paso("base", `Cuántas: ${a.unidad}`, 0, "cantidad", { nota: "Todavía no se cargó" }));
    avisos.push("Falta cargar cuántas: hasta entonces el renglón va en cero.");
  } else {
    pasos.push(paso("base", `Cuántas: ${a.unidad}`, a.cantidad, "cantidad", { nota: "Se carga a mano al liquidar" }));
  }
  pasos.push(plataPaso("por", `Tarifa por ${a.unidad}`, a.tarifa, a.moneda));
  pasos.push(plataPaso("igual", "Monto del mes", a.monto, a.moneda));
  return { regla: a.regla, moneda: a.moneda, pasos, ...(avisos.length ? { avisos } : {}) };
}

/* ---------- Las listas cortas: los cobros o las ventas que entraron ---------- */

/** Cuántos van en la lista; los demás se resumen en una línea. */
export const LIMITE_LISTA = 10;

export interface CobroContado { pago: Pago; venta?: Venta }
/** Un cobro que una regla dejó afuera de lo que se mide, con el motivo dicho en castellano. */
export interface CobroExcluido extends CobroContado { motivo: string }
/** Cuántos cobros que no cuentan se guardan como mucho (el resto se resume con su cantidad). */
export const LIMITE_EXCLUIDOS = 150;

export interface NombresDeLista {
  servicio: (id?: ID) => string | undefined;
  procesador: (id?: ID) => string | undefined;
  /* «Cuota 2 de 3» de la cuota de un cobro (opcional: sin esto la lista completa no la trae). */
  cuota?: (id?: ID) => string | undefined;
  /* Una aclaración del cobro (se devolvió y se volvió a hacer). */
  nota?: (p: Pago) => string | undefined;
  /* Quién cerró la venta de la cuota de un cobro, y la estrategia de la venta (opcionales: sin esto la lista no los trae). */
  closer?: (cuotaId?: ID) => string | undefined;
  estrategia?: (venta?: Venta) => string | undefined;
}

const sinVacios = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as T;

const t = (iso: string) => { const n = Date.parse(iso); return Number.isFinite(n) ? n : 0; };

/** Una lista de cobros que ya vienen armados (los de otro renglón), sin volver a medirlos: los LIMITE_LISTA más grandes y lo que falta. */
export function listaDeItems(items: ItemDesglose[], moneda: Moneda, titulo: string, tituloRecortado = titulo): ListaDesglose | undefined {
  if (items.length === 0) return undefined;
  /* Por tamaño sin el signo: en la lista de un ajuste, lo que salió va en negativo y cuenta igual que lo que entró. */
  const porTamano = [...items].sort((a, b) => Math.abs(b.monto) - Math.abs(a.monto) || t(a.fecha) - t(b.fecha));
  const quedan = porTamano.slice(0, LIMITE_LISTA).sort((a, b) => t(a.fecha) - t(b.fecha));
  const resto = porTamano.slice(LIMITE_LISTA);
  return {
    tipo: "cobros", titulo: items.length > LIMITE_LISTA ? tituloRecortado : titulo, moneda, total: items.length, items: quedan,
    ...(resto.length ? {
      todos: [...items].sort((a, b) => t(a.fecha) - t(b.fecha) || b.monto - a.monto),
      resto: {
        cantidad: resto.length,
        monto: r2(resto.reduce((a, x) => a + x.monto, 0)),
        fee: r2(resto.reduce((a, x) => a + (x.fee ?? 0), 0)),
        neto: r2(resto.reduce((a, x) => a + (x.neto ?? x.monto - (x.fee ?? 0)), 0)),
      },
    } : {}),
  };
}

/** Los cobros que entraron en lo medido: los LIMITE_LISTA más grandes, por
 *  fecha, y una línea con los que quedaron afuera. */
export function listaDeCobros(lista: CobroContado[], nombres: NombresDeLista, moneda: Moneda, excluidos: CobroExcluido[] = []): ListaDesglose | undefined {
  /* Sin cobros que cuenten pero con cobros que no cuentan, la lista sale igual: lo que importa es ver por qué quedaron afuera. */
  if (lista.length === 0 && excluidos.length === 0) return undefined;
  const porTamano = [...lista].sort((a, b) => b.pago.monto - a.pago.monto || t(a.pago.fecha) - t(b.pago.fecha));
  const quedan = porTamano.slice(0, LIMITE_LISTA).sort((a, b) => t(a.pago.fecha) - t(b.pago.fecha));
  const resto = porTamano.slice(LIMITE_LISTA);
  const item = ({ pago: p, venta: v }: CobroContado): ItemDesglose => sinVacios({
    fecha: p.fecha,
    cliente: v?.contactoNombre?.trim() || "Cobro sin venta",
    servicio: nombres.servicio(v?.productoId),
    closer: nombres.closer?.(p.cuotaId),
    estrategia: nombres.estrategia?.(v),
    procesador: nombres.procesador(p.procesadorId),
    nota: nombres.nota?.(p),
    monto: r2(p.monto), fee: r2(p.feeMonto), neto: r2(p.monto - p.feeMonto),
  });
  const items: ItemDesglose[] = quedan.map(item);
  /* La lista completa, para quien necesita compararla con otra (el closer, su planilla): por fecha, con la cuota y el día de la venta. */
  const todos: ItemDesglose[] = resto.length
    ? [...lista].sort((a, b) => t(a.pago.fecha) - t(b.pago.fecha) || b.pago.monto - a.pago.monto).map((x) => sinVacios({
      ...item(x), cuota: nombres.cuota?.(x.pago.cuotaId), ventaFecha: x.venta?.fecha,
    }))
    : [];
  return {
    tipo: "cobros", titulo: lista.length > LIMITE_LISTA ? `Los ${LIMITE_LISTA} cobros más grandes` : "Los cobros",
    moneda, total: lista.length, items,
    ...(todos.length ? { todos } : {}),
    ...(excluidos.length ? {
      excluidos: [...excluidos].sort((x, y) => t(x.pago.fecha) - t(y.pago.fecha) || y.pago.monto - x.pago.monto).slice(0, LIMITE_EXCLUIDOS).map((x) => sinVacios({
        ...item(x), cuota: nombres.cuota?.(x.pago.cuotaId), ventaFecha: x.venta?.fecha, motivo: x.motivo,
      })),
      totalExcluidos: excluidos.length,
    } : {}),
    ...(resto.length ? {
      resto: {
        cantidad: resto.length,
        monto: r2(resto.reduce((a, x) => a + x.pago.monto, 0)),
        fee: r2(resto.reduce((a, x) => a + x.pago.feeMonto, 0)),
        neto: r2(resto.reduce((a, x) => a + (x.pago.monto - x.pago.feeMonto), 0)),
      },
    } : {}),
  };
}

/** Lo que se cuenta por cantidad (resells agendados, llamadas): cada uno con su nombre, todos (no se recortan: son pocos y
 *  sirven para compararlos con la lista de otro), por el día de la llamada; y los que no cuentan, con el motivo. */
export function listaDeAgendas(items: ItemDesglose[], moneda: Moneda, titulo: string, excluidos: ItemDesglose[] = []): ListaDesglose | undefined {
  if (items.length === 0 && excluidos.length === 0) return undefined;
  const porDia = (a: ItemDesglose, b: ItemDesglose) => t(a.fecha) - t(b.fecha) || a.cliente.localeCompare(b.cliente, "es");
  return {
    tipo: "agendas", titulo, moneda, total: items.length, items: [...items].sort(porDia).map(sinVacios),
    ...(excluidos.length ? {
      excluidos: [...excluidos].sort(porDia).slice(0, LIMITE_EXCLUIDOS).map(sinVacios),
      totalExcluidos: excluidos.length,
    } : {}),
  };
}

/** Las ventas que entraron en lo medido (facturado, ventas cerradas). */
export function listaDeVentas(ventas: Venta[], nombres: Pick<NombresDeLista, "servicio">, moneda: Moneda): ListaDesglose | undefined {
  if (ventas.length === 0) return undefined;
  const porTamano = [...ventas].sort((a, b) => b.precioAcordado - a.precioAcordado || t(a.fecha) - t(b.fecha));
  const quedan = porTamano.slice(0, LIMITE_LISTA).sort((a, b) => t(a.fecha) - t(b.fecha));
  const resto = porTamano.slice(LIMITE_LISTA);
  return {
    tipo: "ventas", titulo: ventas.length > LIMITE_LISTA ? `Las ${LIMITE_LISTA} ventas más grandes` : "Las ventas",
    moneda, total: ventas.length,
    items: quedan.map((v) => sinVacios({
      fecha: v.fecha, cliente: v.contactoNombre?.trim() || "Venta sin nombre",
      servicio: nombres.servicio(v.productoId), monto: r2(v.precioAcordado),
    })),
    ...(resto.length ? { resto: { cantidad: resto.length, monto: r2(resto.reduce((a, v) => a + v.precioAcordado, 0)) } } : {}),
  };
}

/* ---------- Porcentaje y tramo: lo medido, y qué se hace con eso ---------- */

/* El profit del mes armado con lo mismo que usa el motor: el resultado
   operativo de Finanzas, sin lo que ya cargó esta liquidación, menos lo que
   esta liquidación va a cargar. Todo en la moneda base. */
export interface PartesProfit {
  /* Lo que entró en el mes (los cobros), antes de lo devuelto. */
  cash: number;
  /* Lo que se devolvió a clientes en el mes: resta del cash collected. */
  devoluciones?: number;
  /* Lo devuelto de ventas que no le suman, cuando su regla dice que no le resta: ya está afuera de `devoluciones`. */
  devolucionesAjenas?: number;
  procesadores: number;
  /* Las comisiones de closers y del director: Finanzas las calcula de las ventas. */
  comisiones: number;
  otrosDirectos: number;
  gastosOperativos: number;
  /* Lo que esta misma liquidación carga como sueldos y honorarios. */
  sueldos: number;
  /* De eso, lo que es comisión (la del director y la del setter, y los descuentos a un closer): se dice aparte de los sueldos. */
  comisionesDeLiquidacion?: number;
  /* Pagos al equipo cargados a mano como gasto que entran como costo (la liquidación no los cuenta). */
  equipoCargado?: number;
  /* Lo que se lleva el dueño: NO resta del profit (se descuenta después del resultado operativo). Se
     guarda sólo para decirlo en el desglose. */
  honorariosCeo?: number;
  /* Gastos marcados como pago de equipo (sueldos y comisiones que se cuentan aparte): tampoco suman. */
  pagosDeEquipo?: number;
}

/* Lo que no cuenta en el profit, dicho con el monto del mes cuando lo hay. */
const sinHonorariosDelCeo = (p: PartesProfit | undefined, B: Moneda): string =>
  `Los honorarios del CEO${p?.honorariosCeo ? ` (${M(p.honorariosCeo, B)} en el mes)` : ""} no entran: se restan después del resultado operativo, no del profit con el que se calcula esta comisión.`;

export type Fuente =
  /* La cantidad se cargó a mano en la liquidación. */
  | { tipo: "mano" }
  /* Nada que medir y nada cargado: el renglón queda en cero. */
  | { tipo: "falta" }
  | { tipo: "profit"; profit: number; parte: number; partes?: PartesProfit; devueltos?: ItemDesglose[] }
  /* El profit de lo suyo (ConceptoPago.profitPropio): sus ingresos menos la parte de los costos de la empresa. */
  | {
    tipo: "profit-propio";
    /* Lo cobrado de las ventas que le tocan, bruto (las devoluciones ya van en los costos), y de cuántos cobros sale. */
    ingresos: number; cuantos: number; lista?: ListaDesglose;
    /* Los costos del mes de toda la empresa, la parte que se le imputa (0 a 1) y lo que da. */
    costos: number; imputado: number; costosImputados: number;
    /* Lo que se resta antes de sacar el porcentaje: la comisión de otros. */
    descuentos: { nombre: string; monto: number }[];
    /* Lo que dio la cuenta antes de no bajar de cero. */
    crudo: number;
    /* Los días que vale la regla del mes (para decir de dónde sale la parte imputada). */
    dias?: { dias: number; diasMes: number };
    /* La regla de cuotas: desde qué día cuentan las ventas, si se pidió. */
    soloVentasDesde?: string;
    /* De qué están hechos los costos del mes (para listarlos y decir qué no entra). */
    partes?: PartesProfit;
    /* Los reembolsos del mes, uno por uno: ya están adentro de los costos. */
    devueltos?: ItemDesglose[];
    /* Los de ventas que no le suman, si su regla dice que no le restan: ya están afuera de los costos. */
    noRestan?: ItemDesglose[];
    /* Con fecha de corte: el último día que cuenta (aaaa-mm-dd), para que se compare con los totales del mes entero. */
    corte?: string;
  }
  | {
    tipo: "medido"; bruto?: number; cuantos: number; lista?: ListaDesglose;
    /* Los procesadores de TODAS las ventas de esos días, cuando la regla los resta todos y no sólo los de sus cobros. */
    feesDeTodas?: number;
    /* Lo devuelto en el mes que resta de lo medido, y cuántas devoluciones son. */
    devoluciones?: number; nDev?: number;
    /* Lo que da la cuenta antes de no pasar de cero (con más devoluciones que cobros). */
    crudo?: number;
  };

export interface ArgsMedido {
  regla: string;
  tipo: "porcentaje" | "tramo";
  base: BaseMedicion;
  /* Lo medido es plata (y no una cantidad). */
  plataBase: boolean;
  /* La moneda del negocio, en la que se mide la plata. */
  monedaBase: Moneda;
  /* La moneda en la que se paga el renglón. */
  moneda: Moneda;
  fuente: Fuente;
  /* Lo medido, a centavos: el número con el que se hizo la cuenta. */
  valor: number;
  tasa?: number;
  /* Tramo: cada cuánto, cuántos completos y cuánto por cada uno. */
  cada?: number;
  veces?: number;
  montoPorTramo?: number;
  /* Tramo que acumula: los que vienen del mes anterior, el total con el que se arman los tramos y los que pasan al que sigue. */
  acumula?: { vienen: number; total: number; aMano: boolean; sobran: number; de: string; a: string };
  /* Lo que dio la cuenta, a centavos. */
  monto: number;
  unidad?: string;
  utm?: string;
  /* Si la regla vale sólo parte del mes: los días que se miden. */
  vigencia?: { desde: number; hasta: number; mes: string };
  /* El % sale de una escala según el % de cierre de resell del mes (lib/escala-cierre.ts): la escala, el cierre y de dónde salió. */
  escala?: {
    texto: string; cierre: string;
    llamadas: { nombre: string; fechaHora: string; cuenta: boolean; motivo?: string }[];
    ventas: { nombre: string; fecha: string; servicio?: string; repetida: boolean }[];
  };
}

const NOMBRE_BASE: Record<BaseMedicion, string> = {
  "cash": "cash collected", "cash-neto": "cash collected post pasarelas", "facturado": "facturado",
  "profit": "profit del mes", "ventas": "ventas cerradas", "llamadas": "llamadas agendadas",
  "llamadas-hechas": "llamadas hechas", "resells": "resells agendados", "manual": "cantidad",
};

/* Qué se cuenta: "cash collected post pasarelas", "llamadas agendadas", o la
   pieza que se carga a mano ("clases dadas"). */
const queSeCuenta = (a: Pick<ArgsMedido, "base" | "unidad">) =>
  a.base === "manual" ? (a.unidad?.trim() || NOMBRE_BASE.manual) : NOMBRE_BASE[a.base];

/** El profit, de cobrado a lo que le cuenta a quien lo cobra. Termina en un «igual». */
function pasosDeProfit(f: Extract<Fuente, { tipo: "profit" }>, valor: number, B: Moneda): { pasos: PasoDesglose[]; avisos: string[] } {
  const pasos: PasoDesglose[] = [];
  const avisos: string[] = [];
  const p = f.partes;
  if (p) {
    const dev = p.devoluciones ?? 0;
    pasos.push(plataPaso("base", "Cobrado en el mes (cash collected)", p.cash, B));
    if (dev > 0) pasos.push(plataPaso("menos", "Devoluciones del mes", dev, B, "La plata que se devolvió a clientes"));
    pasos.push(plataPaso("menos", "Lo que se quedaron los procesadores de pago", p.procesadores, B));
    pasos.push(plataPaso("menos", "Comisiones de closers y del director", p.comisiones, B, "Finanzas las calcula de las ventas"));
    pasos.push(plataPaso("menos", "Otros costos directos", p.otrosDirectos, B));
    pasos.push(plataPaso("menos", "Gastos operativos", p.gastosOperativos, B));
    pasos.push(plataPaso("menos", "Sueldos y honorarios de esta liquidación", p.sueldos, B, "Los que entran a Finanzas al cerrar"));
    /* Cada parte va a centavos y el profit se redondea una sola vez: si por
       eso difieren un centavo, se dice. */
    const suma = r2(p.cash - dev - p.procesadores - p.comisiones - p.otrosDirectos - p.gastosOperativos - p.sueldos);
    const ajuste = r2(f.profit - suma);
    if (Math.abs(ajuste) >= 0.005) pasos.push(plataPaso(ajuste > 0 ? "mas" : "menos", "Ajuste de centavos por redondeo", Math.abs(ajuste), B));
    pasos.push(plataPaso("igual", "Profit del mes", f.profit, B));
  } else {
    pasos.push(plataPaso("base", "Profit del mes", f.profit, B));
  }
  if (f.profit <= 0) {
    pasos.push(paso("por", "Con pérdida no hay profit para repartir", 0, "cantidad"));
    pasos.push(plataPaso("igual", "Profit que se reparte", 0, B));
    avisos.push("El mes dio pérdida: no hay profit para repartir.");
  } else if (f.parte < 1) {
    const afuera = r2(f.profit - valor);
    const excluida = (1 - f.parte) * 100;
    pasos.push(plataPaso(
      "menos", "Lo que corresponde a ventas excluidas de marketing", afuera, B,
      `Son el ${pct(excluida, Number.isInteger(r2(excluida)) ? 0 : 1)} de lo facturado del mes`,
    ));
    pasos.push(plataPaso("igual", "Profit que le cuenta", valor, B));
    avisos.push("A esta regla no le cuentan las ventas marcadas «Excluida de marketing»: se saca su parte del profit, medida sobre lo facturado.");
  }
  avisos.push("El profit sale de lo que está cargado en Finanzas y con los sueldos de esta misma liquidación adentro: un gasto que falte cargar lo infla.");
  avisos.push(sinHonorariosDelCeo(p, B));
  if (p?.pagosDeEquipo) avisos.push(`Hay ${M(p.pagosDeEquipo, B)} de gastos marcados como pago al equipo: no suman, porque ya los cuenta la liquidación o las comisiones de Finanzas.`);
  return { pasos, avisos };
}

/** De qué están hechos los costos del mes, separando lo que se cargó como gasto de lo que la app calcula sola
 *  (Aldana, 27/10: «los gastos que aparecen son 34.181,60 y los costos dicen 61.804,71, ¿de dónde sale la diferencia?»). */
function partesDeLosCostos(p: PartesProfit, B: Moneda): NonNullable<PasoDesglose["partes"]> {
  const dev = p.devoluciones ?? 0;
  /* Las comisiones juntas, como las suma quien paga (Aldana, 29/10: «si sumo las de los closers y Santi me da 13.693,87»): las de
     los closers (Finanzas las calcula de las ventas) y las de esta liquidación (director, setter, descuentos a un closer). Los
     sueldos, lo que queda. Sin ese dato (una liquidación vieja), como siempre. */
  const separadas = p.comisionesDeLiquidacion !== undefined;
  const comisiones = separadas ? r2(p.comisiones + p.comisionesDeLiquidacion!) : p.comisiones;
  const sueldos = separadas ? r2(p.sueldos - p.comisionesDeLiquidacion!) : p.sueldos;
  return [
    { texto: "Gastos cargados en Finanzas", valor: r2(p.otrosDirectos + p.gastosOperativos), grupo: true },
    { texto: "Otros costos directos", valor: p.otrosDirectos },
    {
      texto: "Gastos operativos", valor: p.gastosOperativos,
      ...(p.equipoCargado ? { nota: `Incluye ${M(p.equipoCargado, B)} de pagos al equipo cargados a mano (editores, filmmaker, otros): la liquidación no los cuenta` } : {}),
    },
    { texto: "Lo que la app calcula sola (no está cargado como gasto)", valor: r2(dev + p.procesadores + p.comisiones + p.sueldos), grupo: true },
    ...(dev > 0 ? [{ texto: "Devoluciones a clientes", valor: dev, ...(p.devolucionesAjenas ? { nota: `Sin ${M(p.devolucionesAjenas, B)} de ventas que no le suman: no le restan` } : {}) }] : []),
    { texto: "Lo que se quedan los procesadores de pago", valor: p.procesadores, nota: "Se calcula de cada cobro" },
    separadas
      ? { texto: "Comisiones de closers, setters y director", valor: comisiones, nota: "Las de los closers salen de las ventas; las del director y el setter, de esta liquidación; menos los descuentos a mano a un closer" }
      : { texto: "Comisiones de closers y del director", valor: comisiones, nota: "Se calculan de las ventas" },
    separadas
      ? { texto: "Sueldos, bonos y pagos por pieza de esta liquidación", valor: sueldos, nota: "Fijos, bonos y piezas que se cargan en esta pantalla (sin el CEO ni las comisiones)" }
      : { texto: "Sueldos y honorarios de esta liquidación", valor: sueldos, nota: "Lo que se carga en esta pantalla (sin el CEO)" },
    ...(p.pagosDeEquipo ? [{
      texto: "Pagos al equipo cargados como gasto y marcados", valor: p.pagosDeEquipo, aparte: true,
      nota: "No suman: ya los cuenta la liquidación o las comisiones de Finanzas",
    }] : []),
  ];
}

/** El profit de lo suyo: lo cobrado de sus ventas, menos la parte de los costos del mes que le toca y
 *  lo que se descuenta antes. Termina en el valor con el que se saca el porcentaje. */
function pasosDeProfitPropio(f: Extract<Fuente, { tipo: "profit-propio" }>, valor: number, B: Moneda): { pasos: PasoDesglose[]; avisos: string[] } {
  const pasos: PasoDesglose[] = [];
  const avisos: string[] = [];
  const parte = pct(f.imputado * 100, Number.isInteger(r2(f.imputado * 100)) ? 0 : 2);
  pasos.push(plataPaso("base", "Cobrado de las ventas que le tocan", f.ingresos, B, cobros(f.cuantos)));
  const hasta = f.corte ? ` hasta el ${f.corte.slice(8, 10)}/${f.corte.slice(5, 7)}` : "";
  const ajenas = r2((f.noRestan ?? []).reduce((s, x) => s + x.monto, 0));
  pasos.push(paso("menos", "Costos del mes que se le imputan", f.costosImputados, "plata", {
    moneda: B,
    nota: `${f.imputado < 1 ? `${M(f.costos, B)} de costos del mes${hasta} × ${parte}` : `Todos los costos del mes${hasta}: ${M(f.costos, B)}`}${ajenas > 0 ? `, sin ${M(ajenas, B)} de reembolsos de ventas que no le suman` : ""}`,
    ...(f.partes ? { partes: partesDeLosCostos(f.partes, B) } : {}),
  }));
  for (const d of f.descuentos) pasos.push(plataPaso("menos", `Comisión de ${d.nombre}`, d.monto, B, "Se descuenta antes de sacar el porcentaje"));
  if (f.crudo < -0.004) {
    pasos.push(paso("por", "Con pérdida no hay profit para repartir", 0, "cantidad"));
    avisos.push("Lo de su base no cubre los costos que se le imputan: no hay profit para repartir.");
  }
  pasos.push(plataPaso("igual", "Profit de lo suyo", valor, B));
  avisos.push("Los costos son los de toda la empresa en el mes (lo cargado en Finanzas y los sueldos de esta liquidación, con lo devuelto a clientes adentro), no sólo los de sus ventas: un gasto que falte cargar infla el profit.");
  const p = f.partes;
  avisos.push(sinHonorariosDelCeo(p, B));
  if (f.dias && f.dias.dias < f.dias.diasMes) {
    avisos.push(`La regla vale ${f.dias.dias} de ${f.dias.diasMes} días del mes: sólo cuenta lo cobrado esos días y se le imputa el ${parte} de los costos.`);
  }
  if (f.soloVentasDesde) {
    avisos.push(`Sólo cuentan las ventas cerradas desde el ${fechaLarga(`${f.soloVentasDesde}T12:00:00`)}: las cuotas que se cobran de ventas anteriores no entran.`);
  }
  return { pasos, avisos };
}

/** Lo medido, de lo que entró a un número. Termina en el valor con el que se hizo la cuenta. */
function pasosDeLoMedido(a: ArgsMedido, f: Extract<Fuente, { tipo: "medido" }>): PasoDesglose[] {
  const B = a.monedaBase;
  const utm = a.utm?.trim() ? ` con utm_source ${a.utm.trim()}` : "";
  const dev = f.devoluciones ?? 0;
  /* Con devoluciones, lo medido es lo que entró menos lo que se devolvió; si
     se devolvió más de lo que entró, no hay base (no se paga sobre un mes en
     negativo). Sin devoluciones, las cuentas son las de siempre. */
  const devolucionesYPiso = (crudo: number): PasoDesglose[] => (crudo < -0.004
    ? [paso("por", "Con más devoluciones que cobros no hay base para pagar", 0, "cantidad"), plataPaso("igual", "Lo que se mide", a.valor, B)]
    : []);
  switch (a.base) {
    case "cash-neto": {
      const bruto = f.bruto ?? a.valor;
      const crudo = f.crudo ?? a.valor;
      return [
        plataPaso("base", "Cobrado en el mes", bruto, B, cobros(f.cuantos)),
        ...(dev > 0 ? [plataPaso("menos", "Devoluciones del mes", dev, B, devoluciones(f.nDev ?? 0))] : []),
        f.feesDeTodas !== undefined
          ? plataPaso("menos", "Lo que se quedaron los procesadores de pago en TODAS las ventas del mes", r2(bruto - dev - crudo), B, "No sólo los de sus cobros: así se cuenta el director")
          : plataPaso("menos", "Lo que se quedaron los procesadores de pago", r2(bruto - dev - crudo), B),
        plataPaso("igual", "Cash collected post pasarelas", crudo, B),
        ...devolucionesYPiso(crudo),
      ];
    }
    case "cash": {
      if (dev <= 0) return [plataPaso("base", "Cash collected del mes", a.valor, B, cobros(f.cuantos))];
      const crudo = f.crudo ?? a.valor;
      return [
        plataPaso("base", "Cobrado en el mes", f.bruto ?? a.valor, B, cobros(f.cuantos)),
        plataPaso("menos", "Devoluciones del mes", dev, B, devoluciones(f.nDev ?? 0)),
        plataPaso("igual", "Cash collected del mes", crudo, B),
        ...devolucionesYPiso(crudo),
      ];
    }
    case "facturado": return [plataPaso("base", "Facturado: el valor de las ventas cerradas en el mes", a.valor, B, ventasTxt(f.cuantos))];
    case "ventas": return [paso("base", "Ventas cerradas en el mes", a.valor, "cantidad")];
    case "llamadas": return [paso("base", `Llamadas agendadas en el mes${utm}`, a.valor, "cantidad", { nota: "Según la Agenda, sin las canceladas" })];
    case "llamadas-hechas": return [paso("base", `Llamadas hechas en el mes${utm}`, a.valor, "cantidad", { nota: "Según la Agenda" })];
    case "resells": return [paso("base", "Resells agendados en el mes", a.valor, "cantidad", { nota: "Según la agenda de resells, por el día de la llamada, sin los cancelados" })];
    default: return [paso("base", mayus(queSeCuenta(a)), a.valor, "cantidad")];
  }
}

/* De dónde salió el % de una comisión con escala: la regla, quiénes compraron y qué llamadas contaron. */
function avisosDeEscala(x: NonNullable<ArgsMedido["escala"]>): string[] {
  const dia = (iso: string) => { const d = diaDeNegocio(iso); return `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`; };
  const lista = (xs: string[]) => (xs.length > 30 ? `${xs.slice(0, 30).join(", ")} y ${xs.length - 30} más` : xs.join(", "));
  const out = [`El % de esta comisión sube con su % de cierre de resell del mes (personas que compraron ÷ llamadas de resell que se hicieron): ${x.texto}. Este mes ${x.cierre}.`];
  const compraron = x.ventas.filter((v) => !v.repetida);
  if (compraron.length) out.push(`Compraron: ${lista(compraron.map((v) => `${v.nombre || "Sin nombre"} (${dia(v.fecha)}${v.servicio ? `, ${v.servicio}` : ""})`))}.`);
  const cuentan = x.llamadas.filter((l) => l.cuenta), no = x.llamadas.filter((l) => !l.cuenta);
  if (cuentan.length) out.push(`Llamadas que cuentan: ${lista(cuentan.map((l) => `${l.nombre || "Sin nombre"} (${dia(l.fechaHora)})`))}.`);
  if (no.length) out.push(`No cuentan: ${lista(no.map((l) => `${l.nombre || "Sin nombre"} (${dia(l.fechaHora)}, ${(l.motivo ?? "").toLowerCase()})`))}.`);
  return out;
}

/** Los reembolsos del mes que le bajan la comisión a quien cobra del profit, con lo que le bajan: su % de lo devuelto (en la parte de los
 *  costos que se le imputa). Con el profit en cero o cargado a mano no le bajan nada: se listan igual, sin ese monto. */
function reembolsosDelProfit(a: ArgsMedido): DesgloseLinea["reembolsos"] {
  const f = a.fuente;
  if (f.tipo !== "profit" && f.tipo !== "profit-propio") return undefined;
  const enOrden = (xs: ItemDesglose[] = []) => [...xs].sort((x, y) => t(x.fecha) - t(y.fecha)).map(sinVacios);
  const items = enOrden(f.devueltos), noRestan = enOrden(f.tipo === "profit-propio" ? f.noRestan : []);
  if (!items.length && !noRestan.length) return undefined;
  const total = r2(items.reduce((s, x) => s + x.monto, 0));
  const imputado = f.tipo === "profit-propio" ? f.imputado : f.parte;
  const tasa = a.tipo === "porcentaje" && a.valor > 0 && a.tasa && total > 0 ? a.tasa : undefined;
  return {
    moneda: a.monedaBase, total, items, ...(noRestan.length ? { noRestan } : {}),
    ...(imputado < 1 ? { imputado } : {}),
    ...(tasa ? { tasa, baja: r2(total * imputado * tasa) } : {}),
  };
}

export function desgloseMedido(a: ArgsMedido): DesgloseLinea {
  const B = a.monedaBase;
  const avisos: string[] = [];
  let pasos: PasoDesglose[] = [];
  const f = a.fuente;
  const formatoBase: PasoDesglose["formato"] = a.plataBase ? "plata" : "cantidad";
  const monedaDeBase = a.plataBase ? B : undefined;

  if (f.tipo === "mano") {
    pasos = [paso("base", `${mayus(queSeCuenta(a))}: cargado a mano`, a.valor, formatoBase, { moneda: monedaDeBase })];
    avisos.push("Esta cantidad se cargó a mano en la liquidación: no es lo que mide la app.");
  } else if (f.tipo === "falta") {
    pasos = [paso("base", mayus(queSeCuenta(a)), 0, "cantidad", { nota: "Todavía no se cargó" })];
    avisos.push("Falta cargar la cantidad: hasta entonces el renglón va en cero.");
  } else if (f.tipo === "profit") {
    const r = pasosDeProfit(f, a.valor, B);
    pasos = r.pasos;
    avisos.push(...r.avisos);
  } else if (f.tipo === "profit-propio") {
    const r = pasosDeProfitPropio(f, a.valor, B);
    pasos = r.pasos;
    avisos.push(...r.avisos);
  } else {
    pasos = pasosDeLoMedido(a, f);
    if ((f.devoluciones ?? 0) > 0) avisos.push("Lo que se devolvió a clientes en el mes resta de lo que se mide, igual que en el Cash Collected de Finanzas (la comisión de la pasarela no se devuelve).");
    if (a.vigencia) avisos.push(`Se mide del ${a.vigencia.desde} al ${a.vigencia.hasta} de ${a.vigencia.mes}: la regla vale sólo esos días.`);
  }

  if (a.tipo === "porcentaje") {
    pasos.push(paso("por", "Porcentaje", a.tasa ?? 0, "tasa", a.escala ? { nota: `Según su cierre de resell: ${a.escala.cierre}` } : {}));
    if (a.escala) avisos.push(...avisosDeEscala(a.escala));
  } else {
    const cada = a.cada ?? 0;
    const veces = a.veces ?? 0;
    const ac = a.acumula;
    if (ac && (ac.vienen > 0 || ac.aMano)) {
      pasos.push(paso("mas", `Los que vienen de ${ac.de}`, ac.vienen, "cantidad", {
        nota: ac.aMano ? "Cargado a mano en la liquidación" : `Lo que sobró de ${ac.de}: no llegó a un tramo`,
      }));
      pasos.push(paso("igual", "Total para los tramos", ac.total, "cantidad"));
    }
    pasos.push(paso("tramos", "Se divide en tramos de", cada, formatoBase, {
      moneda: monedaDeBase, nota: a.plataBase ? undefined : queSeCuenta(a),
    }));
    const sobra = r2((ac?.total ?? a.valor) - veces * cada);
    pasos.push(paso("igual", "Tramos completos", veces, "cantidad", {
      nota: sobra > 0.004 && ac ? `Sobran ${C(sobra)}: pasan a ${ac.a}` : sobra > 0.004 ? `Sobran ${a.plataBase ? M(sobra, B) : C(sobra)}: un tramo incompleto no paga` : undefined,
    }));
    pasos.push(plataPaso("por", "Monto por cada tramo", a.montoPorTramo ?? 0, a.moneda));
  }
  pasos.push(plataPaso("igual", "Monto del mes", a.monto, a.moneda));

  const reembolsos = reembolsosDelProfit(a);
  return {
    regla: a.regla, moneda: a.moneda, pasos,
    ...(reembolsos ? { reembolsos } : {}),
    ...((f.tipo === "medido" || f.tipo === "profit-propio") && f.lista ? { lista: f.lista } : {}),
    ...(avisos.length ? { avisos } : {}),
  };
}

/* ---------- Devoluciones: lo que se revierte y la deuda que queda ---------- */

export interface ArgsReversa {
  regla: string;
  /* La moneda del negocio, en la que se mide la plata. */
  moneda: Moneda;
  tasa: number;
  /* Lo cobrado de esa venta hasta el día de la devolución (lo que le comisionó
     a esta persona), lo que se quedaron los procesadores y lo que quedó. */
  cobrado: number;
  fees: number;
  neto: number;
  /* Cuántos cobros son. */
  cuantos: number;
  /* Lo que se le calculó por esos cobros, lo que ya se le había revertido con
     devoluciones anteriores y lo que quedaba por revertir. */
  comision: number;
  yaRevertido: number;
  quedaba: number;
  /* Qué parte de lo cobrado se devolvió: «devuelto» de «deCuanto». */
  devuelto: number;
  deCuanto: number;
  /* Lo que se revierte, a centavos (positivo). */
  reversa: number;
  /* Los cobros que formaron lo comisionado. */
  lista?: ListaDesglose;
  fecha: string;
  heredadaDe?: string;
}

/** La cuenta de una línea «Devolución de …»: lo que se le comisionó por lo
 *  cobrado de esa venta, y la parte que se devolvió. El renglón es lo que se
 *  descuenta, en negativo. Se arma con los mismos números con los que
 *  Finanzas revierte la comisión (lib/devoluciones.ts). */
export function desgloseReversa(a: ArgsReversa): DesgloseLinea {
  const B = a.moneda;
  const pasos: PasoDesglose[] = [
    plataPaso("base", "Cobrado de esta venta hasta la devolución", a.cobrado, B, cobros(a.cuantos)),
    plataPaso("menos", "Lo que se quedaron los procesadores de pago", a.fees, B),
    plataPaso("igual", "Cash collected post pasarelas de esta venta", a.neto, B),
    paso("por", "Porcentaje de la comisión", a.tasa, "tasa"),
    plataPaso("igual", "Comisión que se le calculó por esos cobros", a.comision, B),
  ];
  if (a.yaRevertido > 0) {
    pasos.push(plataPaso("menos", "Ya revertido con devoluciones anteriores de esta venta", a.yaRevertido, B));
    pasos.push(plataPaso("igual", "Comisión que quedaba por revertir", a.quedaba, B));
  }
  pasos.push(paso("por", "Parte de lo cobrado que se devolvió", a.devuelto, "fraccion", { de: a.deCuanto, nota: `${M(a.devuelto, B)} de ${M(a.deCuanto, B)}` }));
  pasos.push(plataPaso("igual", "Comisión que se revierte", a.reversa, B));
  pasos.push(paso("por", "Se descuenta de esta liquidación", -1, "cantidad"));
  pasos.push(plataPaso("igual", "Monto del mes", -a.reversa, B));

  const avisos = [
    "Se revierte lo que se le comisionó (sobre lo cobrado menos lo que se quedó el procesador), no el porcentaje de lo devuelto: eso daría un poco más.",
    ...(a.devuelto < a.deCuanto - 0.004 ? [`Se devolvió una parte (${M(a.devuelto, B)} de ${M(a.deCuanto, B)}): se revierte esa parte de lo comisionado.`] : []),
    ...(a.heredadaDe ? [`Son cuotas de una venta de ${a.heredadaDe} que le pasaron: comisionaron para esta persona.`] : []),
    `La devolución se hizo el ${fechaLarga(a.fecha)}. La comisión que se quedó la pasarela no se devuelve: sigue en Finanzas.`,
  ];
  return { regla: a.regla, moneda: B, pasos, ...(a.lista ? { lista: a.lista } : {}), avisos };
}

/** Lo que quedó debiendo de la liquidación anterior, que se descuenta de ésta. */
export function desgloseDeudaQueEntra(a: { regla: string; moneda: Moneda; deuda: number; mesAnterior: string }): DesgloseLinea {
  return {
    regla: a.regla, moneda: a.moneda,
    pasos: [
      plataPaso("base", `Lo que quedó debiendo de ${a.mesAnterior}`, a.deuda, a.moneda),
      paso("por", "Se descuenta de este mes", -1, "cantidad"),
      plataPaso("igual", "Monto del mes", -a.deuda, a.moneda),
    ],
    avisos: [`Quedó debiendo porque las devoluciones que se le descontaron en ${a.mesAnterior} fueron más que lo que cobraba ese mes. Si no corresponde, se puede corregir el monto a mano.`],
  };
}

/** El mes da en negativo: no se le paga nada y lo que queda debiendo pasa al mes siguiente. */
export function desgloseDeudaQueSale(a: { regla: string; moneda: Moneda; suma: number; deuda: number; mesSiguiente: string }): DesgloseLinea {
  return {
    regla: a.regla, moneda: a.moneda,
    pasos: [
      plataPaso("base", "Lo que da la suma de sus renglones de este mes", a.suma, a.moneda, "Da en negativo"),
      paso("por", "Pasa al mes siguiente", -1, "cantidad"),
      plataPaso("igual", "Queda debiendo", a.deuda, a.moneda),
    ],
    avisos: [`No se le paga nada este mes. Lo que queda debiendo se descuenta de la liquidación de ${a.mesSiguiente}, cuando se abra: ahí va a aparecer como un renglón en negativo.`],
  };
}

/** El mismo desglose, dicho como corregido a mano: la cuenta daba lo que
 *  dice y el renglón se paga con el monto corregido. La última fila deja de
 *  llamarse «Monto del mes»: es lo que da la cuenta, no lo que se paga. */
export function conCorreccion(d: DesgloseLinea, cuentaDaba: number, nota?: string): DesgloseLinea {
  const ultimo = d.pasos.length - 1;
  const pasos = d.pasos.map((p, i) => (i === ultimo && p.op === "igual" ? { ...p, texto: "Lo que da la cuenta" } : p));
  return { ...d, pasos, correccion: { cuentaDaba, ...(nota?.trim() ? { nota: nota.trim() } : {}) } };
}
