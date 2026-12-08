import { evaluarAgenda } from "./calificacion";
import { fueraDelResultado } from "./gastos";
import { embudoDeContacto, embudoDeLead, embudoDeLlamada } from "./embudo-de-llamada";
import type { Contacto, Cuota, EstadoApp, ID, Lead, Pago, Sesion, Venta, Webinar, Devolucion } from "./types";
import {
  calcularPyL, comisionesDelMes, costosDelMes, cuotasPorCobrar, cuotasVencidas, devolucionesDelMes, gastosDelMes, gastosDePublicidad, pagosDelMes, type ComisionVenta, type PyL,
} from "./finanzas";
import {
  filasMeta, leadsDelPipeline, leadsMes, leadsSinContactar, mrr, periodoAnterior, rangoDeFechas, tasaConversion, totalesMeta,
  valorPipeline, type MetricasMeta, type RangoMes,
} from "./metricas";
import {
  deAlumnos, deAnuncios, deAtrasados, deCashCollected, deComisiones, deDevoluciones, deFees, deGastos, deLeads, deLlamadas, deMovimientos, dePagos, dePersonas,
  dePublicidad, deVencidas, deVentas, deWebinars, type PartesDetalle,
} from "./kpis-detalle";
import { gastoDelWebinarEnDias, gastoDeWebinarsEnDias, metricasDeWebinar, sumarMetricas, sumarMetricasConPauta, type GastoDeWebinar, type MetricasWebinar } from "./webinar";
import { numerosDe, rendimientoPorVia, type LinkVia, type NumerosVia } from "./vias-webinar";
import type { ViaLanzamiento } from "./agendas-webinar";
import { inversionDelEmbudo } from "./embudos";
import { rachasAHoy } from "./reportes";
import { etapaDelAlumno, etapasDeServicio } from "./alumnos";
import { diaDeNegocio } from "./dia-negocio";
import type { QueDesglosar } from "@/components/panel/Desglose";
import { esSoloReserva } from "./angelo";
import { esSesionUnoAUno } from "./llamadas-de-venta";
import { alumnosActivos } from "./situacion-alumno";
import { ventaDelPrograma } from "./filtro-programa";

/* ==================================================================
   Dashboard & KPIs: la tabla maestra del negocio.

   Filas: cada métrica, de la publicidad (TOFU) a la plata que queda.
   Columnas: "cortes" — un período, un mes, un embudo o un webinar.

   Acá no hay fórmulas nuevas: cada número sale de la misma función que
   lo calcula en su pantalla (calcularPyL, metricasDeWebinar, filasMeta,
   cuotasVencidas...). El Dashboard no puede dar distinto que Finanzas o
   que la planilla de Webinars, porque es la misma cuenta.
   ================================================================== */

export type SeccionKpi = "adquisicion" | "agenda" | "ventas" | "cobranza" | "rentabilidad" | "servicio";

export const SECCIONES: { id: SeccionKpi; titulo: string; etapa: string; sub: string }[] = [
  { id: "adquisicion", titulo: "Adquisición", etapa: "TOFU", sub: "Publicidad, formularios y gente que entra" },
  { id: "agenda", titulo: "Webinar y agenda", etapa: "MOFU", sub: "El vivo, las agendas y las llamadas" },
  { id: "ventas", titulo: "Ventas", etapa: "BOFU", sub: "Qué se vendió, cómo y a qué costo" },
  { id: "cobranza", titulo: "Cobranza", etapa: "Post-venta", sub: "Lo cobrado, lo que falta y quién está atrasado" },
  { id: "rentabilidad", titulo: "Rentabilidad", etapa: "Resultado", sub: "Costos, gastos y lo que queda" },
  { id: "servicio", titulo: "Servicio", etapa: "Alumnos", sub: "Quién está cursando y cómo viene" },
];

export type FormatoKpi = "moneda" | "cantidad" | "pct" | "x" | "dias" | "resultado";

/* ---------- Cortes: las columnas ---------- */

/* Qué parte del negocio se mira. Es aparte de las columnas: se puede ver
   un webinar día por día, o el embudo de webinar mes por mes. */
export interface FiltroKpi {
  embudoId?: ID;
  webinarId?: ID;
  /* Qué se cuenta como cierre: un producto o un tipo (lib/filtro-programa.ts). Corta las ventas
     y su plata, no las llamadas ni los leads: todas las llamadas son para la mentoría. */
  programa?: string;
}

export interface Corte {
  clave: string;
  titulo: string;
  sub?: string;
  /* Días del negocio, inclusive. */
  desde: string;
  hasta: string;
  filtro?: FiltroKpi;
  /* Las fotos (por cobrar, pipeline, alumnos activos) son de HOY: se
     muestran sólo en la columna que representa el presente. Repetidas
     en cada día parecerían una serie que no es. */
  foto: boolean;
  destacado?: boolean;
  total?: boolean;
  /* Es un mes calendario: se compara contra el mes anterior, no contra
     "los mismos días para atrás". */
  mes?: boolean;
  /* Contra qué se compara, con "Comparar períodos" prendido. */
  previo?: Corte;
}

/* ---------- Índices: se arman una vez por estado ---------- */

interface Indices {
  ventaPorId: Map<ID, Venta>;
  cuotaPorId: Map<ID, Cuota>;
  cuotasPorVenta: Map<ID, Cuota[]>;
  tipoProducto: Map<ID, string>;
  contactoPorId: Map<ID, Contacto>;
  leadPorId: Map<ID, Lead>;
  /* Los embudos que son "el de webinar": los marcados así en Ajustes (en la
     planilla de Angelo se llamaba "Lanzamiento") o, si ninguno lo está, los
     que se llaman "webinar". No se deduce de las ventas: una venta de
     webinar cargada con otro embudo haría que ese embudo se lleve las
     agendas y los registros de webinar. */
  embudosWebinar: Set<ID>;
}

const INDICES = new WeakMap<EstadoApp, Indices>();

function indices(e: EstadoApp): Indices {
  let ix = INDICES.get(e);
  if (ix) return ix;
  const cuotasPorVenta = new Map<ID, Cuota[]>();
  for (const c of e.cuotas) {
    const xs = cuotasPorVenta.get(c.ventaId);
    if (xs) xs.push(c); else cuotasPorVenta.set(c.ventaId, [c]);
  }
  const marcados = e.embudos.filter((x) => x.esWebinar);
  const embudosWebinar = new Set((marcados.length ? marcados : e.embudos.filter((x) => /webinar/i.test(x.nombre))).map((x) => x.id));
  ix = {
    ventaPorId: new Map(e.ventas.map((v) => [v.id, v])),
    cuotaPorId: new Map(e.cuotas.map((c) => [c.id, c])),
    cuotasPorVenta,
    tipoProducto: new Map(e.productos.map((p) => [p.id, p.tipo])),
    contactoPorId: new Map(e.contactos.map((c) => [c.id, c])),
    leadPorId: new Map(e.leads.map((l) => [l.id, l])),
    embudosWebinar,
  };
  INDICES.set(e, ix);
  return ix;
}

/* ---------- Contexto: todo lo que un corte necesita, calculado una vez ---------- */

export class Contexto {
  private cache = new Map<string, unknown>();
  readonly ix: Indices;

  constructor(readonly e: EstadoApp, readonly corte: Corte) {
    this.ix = indices(e);
  }

  private memo<T>(k: string, f: () => T): T {
    if (!this.cache.has(k)) this.cache.set(k, f());
    return this.cache.get(k) as T;
  }

  get filtro(): FiltroKpi { return this.corte.filtro ?? {}; }
  /* Todo el negocio, sin filtro. Es el único corte donde existen el P&L,
     Meta, el pipeline y los alumnos: nada de eso tiene embudo todavía. */
  get general() { return this.sinSegmento && !this.filtro.programa; }
  /* Sin embudo ni webinar (puede haber programa): las llamadas, las personas y los leads son todos. */
  get sinSegmento() { return !this.filtro.embudoId && !this.filtro.webinarId; }

  /* Qué se puede decir de webinars con este filtro: todos, uno solo, o
     nada (un embudo que no es el de webinar). */
  get alcanceWebinar(): "todos" | "uno" | "ninguno" {
    if (this.filtro.webinarId) return "uno";
    if (this.filtro.embudoId) return this.ix.embudosWebinar.has(this.filtro.embudoId) ? "todos" : "ninguno";
    return "todos";
  }

  get m(): RangoMes {
    const { desde, hasta, titulo } = this.corte;
    return this.memo("m", () => rangoDeFechas(desde, hasta, titulo));
  }

  /* Un instante cae en el corte por su día en Argentina: lo cargado a las
     22 es de ese día aunque el ISO ya diga el siguiente. */
  enDias(iso?: string | null): boolean {
    if (!iso) return false;
    const d = diaDeNegocio(iso);
    return d >= this.corte.desde && d <= this.corte.hasta;
  }

  /* Una venta pertenece al corte por su embudo o su webinar, sin mirar
     fechas. Sirve para las fotos (por cobrar, mora) y para los pagos. */
  ventaEnCorte(v: Venta | undefined): boolean {
    if (!v) return false;
    if (this.filtro.webinarId && v.webinarId !== this.filtro.webinarId) return false;
    if (this.filtro.embudoId && v.embudoId !== this.filtro.embudoId) return false;
    if (this.filtro.programa && !ventaDelPrograma((id) => this.ix.tipoProducto.get(id), v, this.filtro.programa)) return false;
    return true;
  }

  /** Todas las ventas del corte, canceladas incluidas. */
  ventasTodas(): Venta[] {
    return this.memo("ventasTodas", () => {
      const m = this.m;
      return this.e.ventas.filter((v) => {
        const t = new Date(v.fecha).getTime();
        return t >= m.desde.getTime() && t <= m.hasta.getTime() && this.ventaEnCorte(v);
      });
    });
  }

  /** Las ventas que cuentan: sin las canceladas, igual que Finanzas. */
  ventas(): Venta[] {
    return this.memo("ventas", () => this.ventasTodas().filter((v) => v.estado !== "cancelada"));
  }

  /** Las que se cuentan como venta: sin las que son sólo una reserva ("una
   *  reserva no la considero una venta", Yari). Su plata sí cuenta como
   *  cobrada y facturada. */
  ventasContables(): Venta[] {
    return this.memo("ventasContables", () =>
      this.ventas().filter((v) => !esSoloReserva(this.ix.cuotasPorVenta.get(v.id) ?? [])));
  }

  /** Los pagos que entraron en el período (de ventas de cualquier fecha). */
  pagos(): Pago[] {
    return this.memo("pagos", () => {
      const delMes = pagosDelMes(this.e, this.m);
      if (this.general) return delMes;
      return delMes.filter((p) => {
        const c = this.ix.cuotaPorId.get(p.cuotaId);
        return this.ventaEnCorte(c ? this.ix.ventaPorId.get(c.ventaId) : undefined);
      });
    });
  }

  /** Lo que entró en el corte: la suma de sus pagos, sin restar lo devuelto. */
  entrado(): number { return this.memo("entrado", () => this.pagos().reduce((a, p) => a + p.monto, 0)); }

  /** Las devoluciones que se hicieron en el corte, de las ventas del corte. */
  devoluciones(): Devolucion[] {
    return this.memo("devoluciones", () => {
      const delMes = devolucionesDelMes(this.e, this.m);
      if (this.general) return delMes;
      return delMes.filter((d) => this.ventaEnCorte(d.ventaId ? this.ix.ventaPorId.get(d.ventaId) : undefined));
    });
  }
  devuelto(): number { return this.memo("devuelto", () => this.devoluciones().reduce((a, d) => a + d.monto, 0)); }

  /** El Cash Collected (CC) del corte: lo que entró menos lo que se devolvió
   *  en el mismo corte (una devolución resta en el mes en que se devuelve la
   *  plata, no en el de la venta). */
  cobrado(): number { return this.memo("cobrado", () => this.entrado() - this.devuelto()); }
  facturado(): number { return this.memo("facturado", () => this.ventas().reduce((a, v) => a + v.precioAcordado, 0)); }
  fees(): number { return this.memo("fees", () => this.pagos().reduce((a, p) => a + p.feeMonto, 0)); }

  /** El estado de resultados, tal cual lo arma Finanzas. */
  py(): PyL | null {
    return this.memo("py", () => (this.general ? calcularPyL(this.e, this.m) : null));
  }

  /** Lo que comisiona cada venta del corte por lo cobrado en el período. */
  comisionesPorVenta(): ComisionVenta[] {
    return this.memo("comisionesPorVenta", () =>
      comisionesDelMes(this.e, this.m).filter((c) => this.ventaEnCorte(this.ix.ventaPorId.get(c.ventaId))));
  }

  /** Comisiones de closers y director de las ventas del corte. */
  comisiones(): { closers: number; director: number } {
    return this.memo("comisiones", () => {
      const cs = this.comisionesPorVenta();
      return {
        closers: cs.reduce((a, c) => a + c.comisionCloser, 0),
        director: cs.reduce((a, c) => a + c.comisionDirector, 0),
      };
    });
  }

  /** Lo invertido en el embudo del filtro (lib/embudos.ts). Sólo con un
   *  embudo elegido: en general es la publicidad de Finanzas. */
  inversionEmbudo(): number | null {
    return this.memo("invEmbudo", () =>
      this.filtro.embudoId && !this.filtro.webinarId ? inversionDelEmbudo(this.e, this.filtro.embudoId, this.m) : null);
  }

  /** Los webinars con fecha en el corte, con los números de su planilla. */
  webinars(): Webinar[] {
    return this.memo("webinars", () => {
      if (this.alcanceWebinar === "ninguno") return [];
      return this.e.webinars.filter((w) =>
        (!this.filtro.webinarId || w.id === this.filtro.webinarId) && this.enDias(w.fecha));
    });
  }

  /** Los webinars del filtro SIN mirar su fecha: su gasto se cuenta día por día, no el día del vivo. */
  webinarsDelGasto(): Webinar[] {
    return this.memo("webinarsDelGasto", () => {
      if (this.alcanceWebinar === "ninguno") return [];
      return this.e.webinars.filter((w) => !this.filtro.webinarId || w.id === this.filtro.webinarId);
    });
  }

  /** Lo que se gastó en los días del corte en los webinars del filtro (pauta, DM Ads y WhatsApp API), cada día en su día.
   *  null si en esos días no se gastó nada: la tabla muestra un guion, como con «Gasto en Meta». */
  gastoWebinars(): GastoDeWebinar | null {
    return this.memo("gastoWebinars", () => {
      const x = gastoDeWebinarsEnDias(this.e, this.webinarsDelGasto(), this.corte.desde, this.corte.hasta);
      return x.pauta + x.dmAds + x.whatsappApi > 0 ? x : null;
    });
  }

  /** Los webinars que gastaron algo en los días del corte, con lo que gastó cada uno (para el detalle de cada número). */
  webinarsConGasto(): { webinar: Webinar; gasto: GastoDeWebinar }[] {
    return this.memo("webinarsConGasto", () =>
      this.webinarsDelGasto()
        .map((webinar) => ({ webinar, gasto: gastoDelWebinarEnDias(this.e, webinar, this.corte.desde, this.corte.hasta) }))
        .filter((x) => x.gasto.pauta + x.gasto.dmAds + x.gasto.whatsappApi > 0));
  }

  web(): MetricasWebinar | null {
    return this.memo("web", () => {
      /* Las métricas del webinar cuentan todas sus ventas: con un programa elegido darían el cierre de todo. */
      if (this.filtro.programa) return null;
      const ws = this.webinars();
      if (ws.length === 0) return null;
      return sumarMetricas(ws.map((w) => metricasDeWebinar(this.e, w)));
    });
  }

  /** Lo mismo, de los webinars con pauta cargada: para ROAS, ROI, profit y CAC (lib/webinar.ts, sumarMetricasConPauta). */
  webConPauta(): MetricasWebinar | null {
    return this.memo("webConPauta", () => {
      if (this.filtro.programa) return null;
      const ws = this.webinars();
      if (ws.length === 0) return null;
      return sumarMetricasConPauta(ws.map((w) => metricasDeWebinar(this.e, w)));
    });
  }

  /** Lo de Meta, como la fila de totales de Marketing. */
  meta(): MetricasMeta | null {
    return this.memo("meta", () => {
      if (!this.general) return null;
      const filas = filasMeta(this.e, this.corte.desde, this.corte.hasta, "campania");
      return filas.length > 0 ? totalesMeta(filas) : null;
    });
  }

  /* De dónde viene una persona, una oportunidad o una llamada. Con un
     webinar, del webinar que dice su origen; con un embudo, del embudo que
     dicen sus UTMs, su agenda o su venta (lib/embudo-de-llamada.ts; hasta
     el 07/12 sólo se sabía «vino de un webinar»). */
  private contactoEsDelFiltro(c: Contacto | undefined): boolean {
    if (!c) return false;
    if (this.filtro.webinarId) return c.origenWebinarId === this.filtro.webinarId;
    return embudoDeContacto(this.e, c) === this.filtro.embudoId;
  }
  private leadEsDelFiltro(l: Lead | undefined): boolean {
    if (!l) return false;
    if (this.filtro.webinarId) return l.webinarId === this.filtro.webinarId;
    return embudoDeLead(this.e, l) === this.filtro.embudoId;
  }

  /** Las personas que entraron en el período. */
  contactos(): Contacto[] | null {
    return this.memo("contactos", () => {
      const xs = this.e.contactos.filter((x) => this.enDias(x.creadoEn));
      return this.sinSegmento ? xs : xs.filter((x) => this.contactoEsDelFiltro(x));
    });
  }

  /** Las oportunidades que se abrieron en el período. */
  leadsNuevos(): Lead[] | null {
    return this.memo("leads", () => {
      const xs = leadsMes(this.e, this.m);
      return this.sinSegmento ? xs : xs.filter((l) => this.leadEsDelFiltro(l));
    });
  }

  /** Las llamadas que se pueden atribuir al filtro (de cualquier fecha). Sin las sesiones 1 a 1 con el mentor: son un bono del contrato
      (Servicio), no una agenda de venta (Lili, 26/11; lib/llamadas-de-venta.ts). Las de resell siguen contando, como siempre. */
  sesiones(): Sesion[] | null {
    return this.memo("sesiones", () => {
      const deVenta = this.e.sesiones.filter((s) => !esSesionUnoAUno(s));
      if (this.sinSegmento) return deVenta;
      if (!this.filtro.webinarId) return deVenta.filter((s) => embudoDeLlamada(this.e, s) === this.filtro.embudoId);
      return deVenta.filter((s) =>
        this.contactoEsDelFiltro(s.contactoId ? this.ix.contactoPorId.get(s.contactoId) : undefined) ||
        this.leadEsDelFiltro(s.leadId ? this.ix.leadPorId.get(s.leadId) : undefined));
    });
  }

  /** Cuotas de las ventas del corte, sin la reserva ni las canceladas. */
  cuotasDe(v: Venta): Cuota[] {
    return (this.ix.cuotasPorVenta.get(v.id) ?? []).filter((c) => !c.esReserva && c.estado !== "cancelada");
  }

  vencidas() {
    return this.memo("vencidas", () => cuotasVencidas(this.e).filter((c) => this.ventaEnCorte(this.ix.ventaPorId.get(c.ventaId))));
  }
}

/* ---------- La definición de cada fila ---------- */

export interface DefKpi {
  id: string;
  seccion: SeccionKpi;
  grupo: string;
  etiqueta: string;
  /* Qué es y cómo se calcula, en castellano. */
  ayuda: string;
  formato: FormatoKpi;
  /* Para pintar la variación: si subir es bueno o malo. */
  mejor?: "sube" | "baja";
  /* Un número de hoy, no de un período (ver Corte.foto). */
  foto?: boolean;
  /* Dónde se ve el detalle. */
  href?: string;
  /* El panel lateral que abre el número, en los cortes por fechas. */
  desglose?: QueDesglosar;
  /* Los registros que forman el número, para ir a verlos (lib/kpis-detalle).
     Lo completa catalogo(), al final. Sin esto (ni desglose) la celda no se
     abre: una tasa o un costo por unidad no tienen qué mostrar. */
  detalle?: (c: Contexto) => PartesDetalle | null;
  /* Filas que sólo existen si tienen algo (una por categoría de gasto). */
  ocultarEnCero?: boolean;
  /* null: el número no existe para ese corte (se muestra "—"). */
  valor: (c: Contexto) => number | null;
}

const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const pctDe = (a: number, b: number): number | null => (b > 0 ? (a / b) * 100 : null);
/* Lo que sólo existe en el corte general (P&L, Meta, agenda...). */
const g = <T,>(c: Contexto, f: () => T): T | null => (c.general ? f() : null);
/* Por vía del lanzamiento (lib/vias-webinar.ts), sumando los webinars del
   corte. null si con este corte no hay webinars o si ninguno tiene agendas
   con los links del lanzamiento (los de antes de Calendly): ahí un 0 diría
   que la vía no trajo nada, y no se sabe. */
const via = (c: Contexto, v: ViaLanzamiento, link: LinkVia | undefined, f: (n: NumerosVia) => number): number | null => {
  if (c.filtro.programa) return null;
  const ws = c.webinars();
  if (ws.length === 0) return null;
  const r = rendimientoPorVia(c.e, ws);
  return r.hayAgendas ? f(numerosDe(r, v, link)) : null;
};
const w = (c: Contexto, f: (m: MetricasWebinar) => number | null): number | null => {
  const m = c.web();
  return m ? f(m) : null;
};
/* El gasto de los webinars cae día por día (lib/webinar.ts, gastoDelWebinarEnDias): no depende de qué día fue el vivo. */
const gw = (c: Contexto, f: (x: GastoDeWebinar) => number): number | null => {
  const x = c.gastoWebinars();
  return x ? f(x) : null;
};
/* Lo que compara plata con lo que costó el webinar: sólo cuenta los webinars con pauta cargada. */
const wp = (c: Contexto, f: (m: MetricasWebinar) => number | null): number | null => {
  const m = c.webConPauta();
  return m ? f(m) : null;
};
const SOLO_CON_PAUTA = " Cuenta sólo los webinars con pauta cargada: los de antes de conectar Meta no tienen cuánto costaron.";

/** Las cuotas que ya vencieron, pagadas o no, de ventas activas del corte:
 *  la base de la tasa de mora. Está aparte para que «cómo se calcula» cuente
 *  las mismas que la fila. */
export function cuotasExigibles(c: Contexto) {
  return c.e.cuotas.filter((x) => x.vence && new Date(x.vence).getTime() < Date.now() && x.estado !== "cancelada"
    && c.ix.ventaPorId.get(x.ventaId)?.estado === "activa" && c.ventaEnCorte(c.ix.ventaPorId.get(x.ventaId)));
}

export function catalogo(e: EstadoApp): DefKpi[] {
  const lista: DefKpi[] = [];
  const add = (seccion: SeccionKpi, grupo: string, defs: Omit<DefKpi, "seccion" | "grupo">[]) => {
    for (const d of defs) lista.push({ ...d, seccion, grupo });
  };

  /* ================= TOFU: Adquisición ================= */

  add("adquisicion", "Inversión", [
    { id: "inv_ads", etiqueta: "Inversión en publicidad", formato: "moneda", href: "/finanzas",
      ayuda: "Los gastos cargados como Meta Ads, Google Ads o TikTok Ads. Es la base del ROAS y el CAC de Finanzas.",
      valor: (c) => g(c, () => c.py()!.inversionAds) },
    { id: "w_pauta", etiqueta: "Pauta de captación (webinars)", formato: "moneda", href: "/webinars",
      ayuda: "Lo que se gastó cada día en las campañas de captación de los webinars (con un webinar elegido, sólo en las de ése). Si la pauta de un webinar está cargada a mano en su planilla, se cuenta el día del vivo.",
      valor: (c) => gw(c, (x) => x.pauta) },
    { id: "w_dm", etiqueta: "DM Ads (webinars)", formato: "moneda", href: "/webinars",
      ayuda: "Lo que se gastó cada día en los anuncios a mensaje directo de los webinars (cada día va al próximo vivo). Lo cargado a mano en la planilla se cuenta el día del vivo.",
      valor: (c) => gw(c, (x) => x.dmAds) },
    { id: "w_wapi", etiqueta: "WhatsApp API (webinars)", formato: "moneda", href: "/webinars",
      ayuda: "Lo que cobró WhatsApp cada día por los mensajes de la API (cada día va al próximo vivo). Lo cargado a mano en la planilla se cuenta el día del vivo.",
      valor: (c) => gw(c, (x) => x.whatsappApi) },
    { id: "w_inv", etiqueta: "Inversión total del webinar", formato: "moneda", href: "/webinars",
      ayuda: "Pauta + DM Ads + WhatsApp API gastados ese día en los webinars. Los costos por formulario, por agenda y el ROAS usan el total de cada webinar, no este número.",
      valor: (c) => gw(c, (x) => x.pauta + x.dmAds + x.whatsappApi) },
  ]);

  add("adquisicion", "Meta (sincronizado)", [
    { id: "meta_gasto", etiqueta: "Gasto en Meta", formato: "moneda", href: "/marketing",
      ayuda: "Lo que informa el Administrador de anuncios para los días del período.", valor: (c) => g(c, () => c.meta()?.inversion ?? null) },
    { id: "meta_impr", etiqueta: "Impresiones", formato: "cantidad", href: "/marketing",
      ayuda: "Veces que se mostró un anuncio.", valor: (c) => g(c, () => c.meta()?.impresiones ?? null) },
    { id: "meta_ctr", etiqueta: "CTR", formato: "pct", mejor: "sube", href: "/marketing",
      ayuda: "Clicks sobre impresiones.", valor: (c) => g(c, () => c.meta()?.ctr ?? null) },
    { id: "meta_cpc", etiqueta: "CPC", formato: "moneda", mejor: "baja", href: "/marketing",
      ayuda: "Gasto sobre clicks.", valor: (c) => g(c, () => c.meta()?.cpc ?? null) },
    { id: "meta_cpm", etiqueta: "CPM", formato: "moneda", mejor: "baja", href: "/marketing",
      ayuda: "Lo que cuestan mil impresiones.", valor: (c) => g(c, () => c.meta()?.cpm ?? null) },
    { id: "meta_leads", etiqueta: "Leads según Meta", formato: "cantidad", mejor: "sube", href: "/marketing",
      ayuda: "Las conversiones que Meta cuenta como lead.", valor: (c) => g(c, () => c.meta()?.leads ?? null) },
    { id: "meta_cpl", etiqueta: "Costo por lead (Meta)", formato: "moneda", mejor: "baja", href: "/marketing",
      ayuda: "Gasto en Meta sobre los leads que informa Meta.", valor: (c) => g(c, () => { const m = c.meta(); return m && m.leads > 0 ? m.cpl : null; }) },
  ]);

  add("adquisicion", "Captación del webinar", [
    { id: "w_form", etiqueta: "Formularios completados", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Gente que completó el formulario de registro al webinar.", valor: (c) => w(c, (m) => m.formularios) },
    { id: "w_cpf", etiqueta: "Costo por formulario", formato: "moneda", mejor: "baja", href: "/webinars",
      ayuda: "Inversión del webinar sobre formularios completados.", valor: (c) => w(c, (m) => m.cplFormulario) },
    { id: "w_grupo", etiqueta: "Se unieron al grupo", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Los que entraron al grupo de WhatsApp.", valor: (c) => w(c, (m) => m.grupoWpp) },
    { id: "w_cpg", etiqueta: "Costo por unión al grupo", formato: "moneda", mejor: "baja", href: "/webinars",
      ayuda: "Inversión del webinar sobre los que entraron al grupo.", valor: (c) => w(c, (m) => m.cplGrupo) },
    { id: "w_form_grupo", etiqueta: "Formulario → grupo", formato: "pct", mejor: "sube", href: "/webinars",
      ayuda: "De los que completaron el formulario, cuántos entraron al grupo.", valor: (c) => w(c, (m) => m.asistenciaFormulario) },
  ]);

  add("adquisicion", "Personas", [
    { id: "personas", etiqueta: "Personas nuevas", formato: "cantidad", mejor: "sube", href: "/leads",
      ayuda: "Contactos que entraron en el período: por el formulario, por una agenda o por otro canal. Filtrando un webinar, los que se registraron a ese webinar.",
      valor: (c) => c.contactos()?.length ?? null },
    { id: "leads_nuevos", etiqueta: "Leads nuevos", formato: "cantidad", mejor: "sube", href: "/leads", desglose: { tipo: "leads" },
      ayuda: "Oportunidades que se abrieron en el período.", valor: (c) => c.leadsNuevos()?.length ?? null },
  ]);

  /* ================= MOFU: Webinar y agenda ================= */

  add("agenda", "Webinar", [
    { id: "w_n", etiqueta: "Webinars", formato: "cantidad", href: "/webinars",
      ayuda: "Webinars con fecha en el período.", valor: (c) => (c.alcanceWebinar === "ninguno" ? null : c.webinars().length || null) },
    { id: "w_asist", etiqueta: "Asistieron al vivo", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "El pico: la mayor cantidad de gente viendo a la vez en el vivo.", valor: (c) => w(c, (m) => m.asistentes) },
    { id: "w_asist_pct", etiqueta: "Asistencia al taller", formato: "pct", mejor: "sube", href: "/webinars",
      ayuda: "Asistentes al vivo sobre los que entraron al grupo.", valor: (c) => w(c, (m) => m.asistenciaTaller) },
    { id: "w_ll_vivo", etiqueta: "Agendas en el vivo", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Llamadas agendadas durante el vivo.", valor: (c) => w(c, () => c.webinars().reduce((a, x) => a + x.llamadasVivo, 0)) },
    { id: "w_ll_post", etiqueta: "Agendas después del vivo", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Llamadas agendadas después del vivo: con el replay, el seguimiento, la clase cero o el Q&A.", valor: (c) => w(c, () => c.webinars().reduce((a, x) => a + x.llamadasPosterior, 0)) },
    /* De dónde vinieron las de después (Yari, 25/09): cada vía por separado. */
    { id: "w_ll_replay", etiqueta: "Agendas con el replay", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Agendas con el link de la grabación del webinar (utm_content=replay). Parte de «Agendas después del vivo».",
      valor: (c) => via(c, "webinar", "replay", (n) => n.agendas) },
    { id: "w_ll_seguimiento", etiqueta: "Agendas del seguimiento", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Agendas con el link de los mails o mensajes de después del webinar (utm_content=seguimiento). Parte de «Agendas después del vivo».",
      valor: (c) => via(c, "webinar", "seguimiento", (n) => n.agendas) },
    { id: "w_ll_clase0", etiqueta: "Agendas de la clase cero", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Agendas con los links de la clase cero del webinar (vivo, replay y seguimiento). Parte de «Agendas después del vivo».",
      valor: (c) => via(c, "clase0", undefined, (n) => n.agendas) },
    { id: "w_ll_qa", etiqueta: "Agendas del Q&A", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Agendas con los links del Q&A del webinar (vivo, replay y seguimiento). Parte de «Agendas después del vivo».",
      valor: (c) => via(c, "qa", undefined, (n) => n.agendas) },
    { id: "w_ll", etiqueta: "Agendas del webinar", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "En el vivo + después.", valor: (c) => w(c, (m) => m.llamadas) },
    { id: "w_pct_agenda", etiqueta: "Grupo → agenda", formato: "pct", mejor: "sube", href: "/webinars",
      ayuda: "De los que entraron al grupo, cuántos agendaron.", valor: (c) => w(c, (m) => m.porcentajeAgenda) },
    { id: "w_cpll", etiqueta: "Costo por agenda (webinar)", formato: "moneda", mejor: "baja", href: "/webinars",
      ayuda: "Inversión del webinar sobre las agendas que trajo.", valor: (c) => w(c, (m) => m.cpLlamada) },
    { id: "w_ll_calif", etiqueta: "Llamadas calificadas", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Llamadas hechas con gente que sí calificaba.", valor: (c) => w(c, (m) => m.llamadasCalificadas) },
    { id: "w_cpllc", etiqueta: "Costo por llamada calificada", formato: "moneda", mejor: "baja", href: "/webinars",
      ayuda: "Inversión del webinar sobre llamadas calificadas.", valor: (c) => w(c, (m) => m.cpLlamadaCalificada) },
  ]);

  /* Las llamadas del filtro: todas sin filtro; con un webinar, las de la
     gente que vino de ese webinar. null si el filtro no se puede atribuir. */
  const agendadas = (c: Contexto) => c.sesiones()?.filter((s) => c.enDias(s.creadoEn)) ?? null;
  const lasPasadas = (c: Contexto, estado: string) => c.sesiones()?.filter((s) => s.estado === estado && c.enDias(s.inicia)) ?? null;
  const pasadas = (c: Contexto, estado: string) => lasPasadas(c, estado)?.length ?? null;
  const personaDe = (c: Contexto, s: Sesion) => c.ix.contactoPorId.get(s.contactoId ?? "") ?? c.ix.leadPorId.get(s.leadId ?? "");
  const lasCalificadas = (c: Contexto) => agendadas(c)?.filter((s) => evaluarAgenda(s, personaDe(c, s)).calificada) ?? null;
  const calificadas = (c: Contexto) => lasCalificadas(c)?.length ?? null;
  const porVenir = (c: Contexto) => c.sesiones()?.filter((s) => s.estado === "agendada" && new Date(s.inicia).getTime() >= Date.now()) ?? null;

  add("agenda", "Agenda (Calendly)", [
    { id: "ag_nuevas", etiqueta: "Llamadas agendadas", formato: "cantidad", mejor: "sube", href: "/agenda",
      ayuda: "Agendas que entraron en el período. Filtrando un webinar, las de la gente que vino de ese webinar.", valor: (c) => agendadas(c)?.length ?? null },
    { id: "ag_costo", etiqueta: "Costo por agenda", formato: "moneda", mejor: "baja", href: "/agenda",
      ayuda: "Inversión en publicidad sobre las llamadas agendadas en el período.",
      valor: (c) => g(c, () => div(c.py()!.inversionAds, agendadas(c)?.length ?? 0)) },
    /* Agenda calificada: puede invertir 1000 USD o más, inglés conversacional
       y carrera, según lo que contestó en Calendly (lib/calificacion.ts). */
    { id: "ag_calif", etiqueta: "Agendas calificadas", formato: "cantidad", mejor: "sube", href: "/agenda?calificada=si",
      ayuda: "Agendas del período de gente que califica: puede invertir 1000 USD o más, tiene inglés conversacional y carrera (lo que contestó en Calendly).",
      valor: (c) => calificadas(c) },
    { id: "ag_calif_pct", etiqueta: "% de agendas calificadas", formato: "pct", mejor: "sube", href: "/agenda?calificada=si",
      ayuda: "Agendas calificadas sobre todas las agendas del período.",
      valor: (c) => { const n = calificadas(c), t = agendadas(c)?.length ?? null; return n === null || t === null ? null : pctDe(n, t); } },
    { id: "ag_costo_calif", etiqueta: "Costo por agenda calificada", formato: "moneda", mejor: "baja", href: "/agenda?calificada=si",
      ayuda: "Inversión en publicidad sobre las agendas calificadas del período.",
      valor: (c) => g(c, () => div(c.py()!.inversionAds, calificadas(c) ?? 0)) },
    { id: "ag_hechas", etiqueta: "Llamadas hechas", formato: "cantidad", mejor: "sube", href: "/agenda",
      ayuda: "Llamadas del período que se hicieron.", valor: (c) => pasadas(c, "hecha") },
    { id: "ag_noshow", etiqueta: "No vinieron", formato: "cantidad", mejor: "baja", href: "/agenda",
      ayuda: "Llamadas del período a las que la persona no se presentó.", valor: (c) => pasadas(c, "no-show") },
    { id: "ag_canceladas", etiqueta: "Canceladas", formato: "cantidad", mejor: "baja", href: "/agenda",
      ayuda: "Llamadas del período que se cancelaron.", valor: (c) => pasadas(c, "cancelada") },
    { id: "ag_show", etiqueta: "Asistencia a llamadas", formato: "pct", mejor: "sube", href: "/agenda",
      ayuda: "Hechas sobre hechas + no vinieron.",
      valor: (c) => { const h = pasadas(c, "hecha"), n = pasadas(c, "no-show"); return h === null || n === null ? null : pctDe(h, h + n); } },
    { id: "ag_porvenir", etiqueta: "Llamadas por venir", formato: "cantidad", foto: true, href: "/agenda",
      ayuda: "Agendadas que todavía no pasaron.",
      valor: (c) => porVenir(c)?.length ?? null },
  ]);

  add("agenda", "Pipeline de ventas", [
    { id: "pipe_abierto", etiqueta: "Pipeline abierto", formato: "moneda", foto: true, href: "/leads",
      ayuda: "Lo que valen los leads que todavía no se definieron.", valor: (c) => g(c, () => valorPipeline(c.e).bruto) },
    { id: "pipe_pond", etiqueta: "Pipeline ponderado", formato: "moneda", foto: true, href: "/leads", desglose: { tipo: "pipeline" },
      ayuda: "El pipeline abierto ajustado por la probabilidad de cada etapa.", valor: (c) => g(c, () => valorPipeline(c.e).ponderado) },
    { id: "pipe_sincontactar", etiqueta: "Leads sin contactar", formato: "cantidad", mejor: "baja", foto: true, href: "/leads",
      ayuda: "Leads en la primera etapa del pipeline.", valor: (c) => g(c, () => leadsSinContactar(c.e).length) },
    { id: "pipe_cierre", etiqueta: "Tasa de cierre del pipeline", formato: "pct", mejor: "sube", foto: true, href: "/leads", desglose: { tipo: "cierre" },
      ayuda: "De los leads que ya se definieron, cuántos se ganaron.", valor: (c) => g(c, () => tasaConversion(c.e)) },
  ]);

  /* ================= BOFU: Ventas ================= */

  const lasDeTipo = (c: Contexto, tipo: string) => c.ventasContables().filter((v) => v.productoId && c.ix.tipoProducto.get(v.productoId) === tipo);
  const deTipo = (c: Contexto, tipo: string) => lasDeTipo(c, tipo).length;
  const lasEnCuotas = (c: Contexto, n: number, oMas = false) =>
    c.ventasContables().filter((v) => { const k = c.cuotasDe(v).length; return oMas ? k >= n : k === n; });
  const enCuotas = (c: Contexto, n: number, oMas = false) => lasEnCuotas(c, n, oMas).length;
  /* Programas + (downsells + reservas) / ticket del programa. La plata de
     las reservas es la seña de las ventas que quedaron en sólo reserva. */
  const ventasEquivalentes = (c: Contexto): number | null => {
    const tipo = (v: Venta) => (v.productoId ? c.ix.tipoProducto.get(v.productoId) : undefined);
    const programas = c.ventasContables().filter((v) => tipo(v) === "principal");
    const ticket = div(programas.reduce((a, v) => a + v.precioAcordado, 0), programas.length);
    if (!ticket) return null;
    const downsells = c.ventasContables().filter((v) => tipo(v) === "downsell").reduce((a, v) => a + v.precioAcordado, 0);
    const reservas = c.ventas()
      .filter((v) => esSoloReserva(c.ix.cuotasPorVenta.get(v.id) ?? []))
      .reduce((a, v) => a + (c.ix.cuotasPorVenta.get(v.id) ?? []).reduce((x, q) => x + q.monto, 0), 0);
    return Math.round((programas.length + (downsells + reservas) / ticket) * 10) / 10;
  };

  add("ventas", "Ventas", [
    { id: "v_n", etiqueta: "Ventas", formato: "cantidad", mejor: "sube", href: "/ventas",
      ayuda: "Ventas cerradas en el período, sin las canceladas ni las que son sólo una reserva.", valor: (c) => c.ventasContables().length },
    { id: "v_principal", etiqueta: "Programas (mentorías)", formato: "cantidad", mejor: "sube", href: "/ventas",
      ayuda: "Ventas de un producto principal. Para Yari, una venta es una mentoría: el downsell y la reserva no cuentan como venta.",
      valor: (c) => deTipo(c, "principal") },
    { id: "v_downsell", etiqueta: "Downsells", formato: "cantidad", href: "/ventas", ayuda: "Ventas del downsell.", valor: (c) => deTipo(c, "downsell") },
    { id: "v_upsell", etiqueta: "Upsells", formato: "cantidad", href: "/ventas", ayuda: "Ventas de un upsell.", valor: (c) => deTipo(c, "upsell") },
    { id: "v_1", etiqueta: "En 1 pago", formato: "cantidad", href: "/ventas", ayuda: "Ventas con una sola cuota, sin contar la reserva.", valor: (c) => enCuotas(c, 1) },
    { id: "v_2", etiqueta: "En 2 cuotas", formato: "cantidad", href: "/ventas", ayuda: "Sin contar la reserva.", valor: (c) => enCuotas(c, 2) },
    { id: "v_3", etiqueta: "En 3 cuotas", formato: "cantidad", href: "/ventas", ayuda: "Sin contar la reserva.", valor: (c) => enCuotas(c, 3) },
    { id: "v_4", etiqueta: "En 4 cuotas o más", formato: "cantidad", href: "/ventas", ayuda: "Sin contar la reserva.", valor: (c) => enCuotas(c, 4, true) },
    { id: "v_fact", etiqueta: "Revenue (facturado)", formato: "moneda", mejor: "sube", href: "/ventas",
      ayuda: "Revenue: el precio acordado de las ventas del período, se haya cobrado o no.", valor: (c) => c.facturado() },
    { id: "v_ticket", etiqueta: "Ticket promedio", formato: "moneda", mejor: "sube", href: "/ventas",
      ayuda: "Revenue (lo facturado) sobre la cantidad de ventas.", valor: (c) => div(c.facturado(), c.ventasContables().length) },
    { id: "v_1_pct", etiqueta: "Pagaron todo de una", formato: "pct", mejor: "sube", href: "/ventas",
      ayuda: "Ventas en un solo pago sobre todas las ventas del período: cuánta gente paga el programa entero de entrada.",
      valor: (c) => pctDe(enCuotas(c, 1), c.ventasContables().length) },
    { id: "v_equiv", etiqueta: "Ventas equivalentes", formato: "cantidad", mejor: "sube", href: "/ventas",
      ayuda: "Como las cuenta Yari: los programas vendidos más lo que juntaron los downsells y las reservas, pasado a programas con el ticket promedio del programa. Cinco downsells de 500 con un programa de 2.500 son una venta más.",
      valor: (c) => ventasEquivalentes(c) },
  ]);

  add("ventas", "Conversión", [
    { id: "v_ag_venta", etiqueta: "Agenda → venta", formato: "pct", mejor: "sube", href: "/agenda",
      ayuda: "Ventas del período sobre llamadas agendadas en el período.",
      valor: (c) => { const a = agendadas(c); return a ? pctDe(c.ventasContables().length, a.length) : null; } },
    { id: "w_cierre", etiqueta: "Tasa de cierre (webinar)", formato: "pct", mejor: "sube", href: "/webinars",
      ayuda: "Ventas del webinar sobre todas sus llamadas agendadas (en el vivo y después).", valor: (c) => w(c, (m) => m.tasaCierre) },
    { id: "w_grupo_venta", etiqueta: "Grupo → venta (webinar)", formato: "pct", mejor: "sube", href: "/webinars",
      ayuda: "Ventas del webinar sobre los que entraron al grupo.", valor: (c) => w(c, (m) => m.convLeadVenta) },
  ]);

  /* Una venta del webinar es de la vía por la que agendó esa persona
     (lib/vias-webinar.ts): así se ve cuánto vende cada cosa. */
  add("ventas", "Ventas del webinar, por vía", [
    { id: "wv_vivo", etiqueta: "Ventas del vivo", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Ventas del webinar de gente que agendó en el vivo.", valor: (c) => via(c, "webinar", "vivo", (n) => n.ventas) },
    { id: "wv_replay", etiqueta: "Ventas del replay", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Ventas del webinar de gente que agendó con el link de la grabación.", valor: (c) => via(c, "webinar", "replay", (n) => n.ventas) },
    { id: "wv_seguimiento", etiqueta: "Ventas del seguimiento", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Ventas del webinar de gente que agendó con el link de los mails o mensajes de después.", valor: (c) => via(c, "webinar", "seguimiento", (n) => n.ventas) },
    { id: "wv_clase0", etiqueta: "Ventas de la clase cero", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Ventas del webinar de gente que agendó con un link de la clase cero.", valor: (c) => via(c, "clase0", undefined, (n) => n.ventas) },
    { id: "wv_qa", etiqueta: "Ventas del Q&A", formato: "cantidad", mejor: "sube", href: "/webinars",
      ayuda: "Ventas del webinar de gente que agendó con un link del Q&A.", valor: (c) => via(c, "qa", undefined, (n) => n.ventas) },
  ]);

  add("ventas", "Costo de adquisición y retorno", [
    { id: "cac", etiqueta: "CAC", formato: "moneda", mejor: "baja", href: "/finanzas",
      ayuda: "Inversión en publicidad sobre ventas del período. Es el de Finanzas. Con un embudo elegido, lo invertido en ese embudo sobre sus ventas.",
      valor: (c) => {
        const inv = c.inversionEmbudo();
        if (inv !== null) return inv > 0 ? div(inv, c.ventasContables().length) : null;
        return g(c, () => { const p = c.py()!; return p.ventas > 0 ? p.cac : null; });
      } },
    { id: "w_cac", etiqueta: "CAC del webinar", formato: "moneda", mejor: "baja", href: "/webinars",
      ayuda: `Inversión del webinar sobre sus ventas.${SOLO_CON_PAUTA}`, valor: (c) => wp(c, (m) => (m.ventas > 0 ? m.cpa : null)) },
    { id: "roas_cc", etiqueta: "ROAS on CC", formato: "x", mejor: "sube", href: "/finanzas",
      ayuda: "Cash Collected (CC) sobre inversión en publicidad: por cada dólar invertido, cuántos entraron (con un embudo elegido, la inversión de ese embudo).",
      valor: (c) => { const inv = c.inversionEmbudo(); return inv !== null ? (inv > 0 ? c.cobrado() / inv : null) : g(c, () => c.py()!.roasCC || null); } },
    { id: "roi_cc", etiqueta: "ROI on CC", formato: "pct", mejor: "sube", href: "/finanzas",
      ayuda: "Lo que ganó la publicidad sobre lo que costó: (Cash Collected − procesadores − comisiones − inversión) sobre la inversión. 100% = por cada dólar invertido, otro dólar de ganancia (con un embudo elegido, la inversión de ese embudo).",
      valor: (c) => {
        const inv = c.inversionEmbudo();
        if (inv !== null) { if (inv <= 0) return null; const k = c.comisiones(); return ((c.cobrado() - c.fees() - k.closers - k.director - inv) / inv) * 100; }
        return g(c, () => { const p = c.py()!; return p.inversionAds > 0 ? ((p.cashCollected - p.feesProcesador - p.comisionCloser - p.comisionDirector - p.inversionAds) / p.inversionAds) * 100 : null; });
      } },
    { id: "roas_rev", etiqueta: "ROAS on Revenue", formato: "x", mejor: "sube", href: "/finanzas",
      ayuda: "Revenue (lo facturado) sobre inversión en publicidad: por cada dólar invertido, cuántos se vendieron, como si todos pagaran todas las cuotas.",
      valor: (c) => { const inv = c.inversionEmbudo(); return inv !== null ? (inv > 0 ? c.facturado() / inv : null) : g(c, () => c.py()!.roasRev || null); } },
    { id: "w_roas_cc", etiqueta: "ROAS on CC (webinar)", formato: "x", mejor: "sube", href: "/webinars",
      ayuda: `ROAS on CC del webinar: lo cobrado de sus ventas sobre su inversión total.${SOLO_CON_PAUTA}`, valor: (c) => wp(c, (m) => m.roasCC) },
    { id: "w_roi", etiqueta: "ROI on CC (webinar)", formato: "pct", mejor: "sube", href: "/webinars",
      ayuda: `Lo que ganó el webinar sobre lo que costó: su Profit on CC sobre su inversión total. 100% = por cada dólar invertido, otro dólar de ganancia.${SOLO_CON_PAUTA}`,
      valor: (c) => wp(c, (m) => (m.inversionTotal > 0 ? (m.beneficioCC / m.inversionTotal) * 100 : null)) },
    { id: "w_roas_rev", etiqueta: "ROAS on Revenue (webinar)", formato: "x", mejor: "sube", href: "/webinars",
      ayuda: `ROAS on Revenue del webinar: lo facturado por sus ventas sobre su inversión total.${SOLO_CON_PAUTA}`, valor: (c) => wp(c, (m) => m.roasRev) },
  ]);

  /* ================= Post-venta: Cobranza ================= */

  const clientesAtrasados = (c: Contexto, dias: number) => new Set(c.vencidas().filter((x) => x.diasAtraso >= dias).map((x) => x.ventaId)).size;

  add("cobranza", "Cobrado", [
    { id: "c_cc", etiqueta: "Cash Collected (CC)", formato: "moneda", mejor: "sube", href: "/finanzas/ventas-y-cash", desglose: { tipo: "ingresos" },
      ayuda: "Cash Collected (CC): la plata que entró en el período, de ventas de cualquier fecha, menos lo que se devolvió en el período.", valor: (c) => c.cobrado() },
    { id: "c_devoluciones", etiqueta: "Devoluciones", formato: "moneda", mejor: "baja", ocultarEnCero: true, href: "/finanzas/detalle?seccion=devoluciones",
      ayuda: "La plata que se le devolvió a clientes en el período. Resta en el mes en que se devuelve la plata, no en el de la venta.", valor: (c) => c.devuelto() },
    { id: "c_tasa", etiqueta: "Tasa de cobro", formato: "pct", mejor: "sube", href: "/finanzas/ventas-y-cash",
      ayuda: "Cash Collected (CC) sobre Revenue: de todo lo que vendemos, cuánto entra.", valor: (c) => pctDe(c.cobrado(), c.facturado()) },
    { id: "c_reservas", etiqueta: "Cobrado en reservas", formato: "moneda", href: "/ventas",
      ayuda: "Lo que entró como reserva o seña.",
      valor: (c) => c.pagos().filter((p) => c.ix.cuotaPorId.get(p.cuotaId)?.esReserva).reduce((a, p) => a + p.monto, 0) },
  ]);

  add("cobranza", "Lo que falta cobrar", [
    { id: "c_porcobrar", etiqueta: "Por cobrar", formato: "moneda", foto: true, href: "/finanzas/detalle", desglose: { tipo: "cobrar" },
      ayuda: "Cuotas pendientes, vencidas o no.",
      valor: (c) => cuotasPorCobrar(c.e).filter((x) => c.ventaEnCorte(c.ix.ventaPorId.get(x.cuota.ventaId))).reduce((a, x) => a + x.saldo, 0) },
    { id: "c_vencido", etiqueta: "Vencido", formato: "moneda", mejor: "baja", foto: true, href: "/finanzas/detalle",
      ayuda: "Lo que ya se tendría que haber cobrado y no entró.", valor: (c) => c.vencidas().reduce((a, x) => a + x.saldo, 0) },
    { id: "c_vencidas", etiqueta: "Cuotas vencidas", formato: "cantidad", mejor: "baja", foto: true, href: "/finanzas/detalle",
      ayuda: "Cuotas con saldo y el vencimiento ya pasado.", valor: (c) => c.vencidas().length },
    { id: "c_mora", etiqueta: "Tasa de mora", formato: "pct", mejor: "baja", foto: true, href: "/finanzas/detalle",
      ayuda: "Cuotas vencidas sin pagar sobre todas las que ya vencieron. El que se atrasa pero sigue: no es una cancelación.",
      valor: (c) => {
        const exigibles = cuotasExigibles(c);
        return exigibles.length ? (c.vencidas().length / exigibles.length) * 100 : 0;
      } },
    { id: "c_7", etiqueta: "Clientes con 7 días o más de atraso", formato: "cantidad", mejor: "baja", foto: true, href: "/finanzas/detalle?atraso=7",
      ayuda: "Ventas con al menos una cuota vencida hace 7 días o más.", valor: (c) => clientesAtrasados(c, 7) },
    { id: "c_10", etiqueta: "Clientes con 10 días o más", formato: "cantidad", mejor: "baja", foto: true, href: "/finanzas/detalle?atraso=10",
      ayuda: "Ventas con al menos una cuota vencida hace 10 días o más.", valor: (c) => clientesAtrasados(c, 10) },
    { id: "c_12", etiqueta: "Clientes con 12 días o más", formato: "cantidad", mejor: "baja", foto: true, href: "/finanzas/detalle?atraso=12",
      ayuda: "Ventas con al menos una cuota vencida hace 12 días o más.", valor: (c) => clientesAtrasados(c, 12) },
    { id: "c_15", etiqueta: "Clientes con 15 días o más", formato: "cantidad", mejor: "baja", foto: true, href: "/finanzas/detalle?atraso=15",
      ayuda: "Ventas con al menos una cuota vencida hace 15 días o más.", valor: (c) => clientesAtrasados(c, 15) },
    { id: "c_20", etiqueta: "Clientes con 20 días o más", formato: "cantidad", mejor: "baja", foto: true, href: "/finanzas/detalle?atraso=20",
      ayuda: "Ventas con al menos una cuota vencida hace 20 días o más: las que tendrían que tener a alguien encima.", valor: (c) => clientesAtrasados(c, 20) },
    { id: "c_peor", etiqueta: "El más atrasado", formato: "dias", mejor: "baja", foto: true, href: "/finanzas/detalle",
      ayuda: "Los días de atraso de la cuota más vieja sin pagar.", valor: (c) => c.vencidas()[0]?.diasAtraso ?? 0 },
  ]);

  add("cobranza", "Bajas", [
    { id: "c_canceladas", etiqueta: "Ventas canceladas", formato: "cantidad", mejor: "baja", href: "/ventas",
      ayuda: "Ventas del período que se dieron de baja: se van y sus cuotas futuras se cancelan.",
      valor: (c) => c.ventasTodas().filter((v) => v.estado === "cancelada").length },
    { id: "c_cancel_pct", etiqueta: "Tasa de cancelación", formato: "pct", mejor: "baja", href: "/ventas",
      ayuda: "Canceladas sobre todas las ventas del período.",
      valor: (c) => pctDe(c.ventasTodas().filter((v) => v.estado === "cancelada").length, c.ventasTodas().length) },
    { id: "c_reembolsadas", etiqueta: "Reembolsadas", formato: "cantidad", mejor: "baja", href: "/ventas",
      ayuda: "Ventas del período marcadas como reembolsadas.", valor: (c) => c.ventasTodas().filter((v) => v.estado === "reembolsada").length },
  ]);

  add("cobranza", "Conciliación", [
    { id: "c_sinconciliar", etiqueta: "Cobros sin conciliar", formato: "moneda", foto: true, href: "/conciliacion",
      ayuda: "Plata que entró a una pasarela y todavía no se imputó a ninguna cuota: se ve, pero no cuenta como cobrada.",
      valor: (c) => g(c, () => c.e.movimientos.filter((x) => x.estado === "pendiente").reduce((a, x) => a + x.monto, 0)) },
  ]);

  /* ================= Rentabilidad ================= */

  add("rentabilidad", "Costos de la venta", [
    { id: "r_fees", etiqueta: "Procesadores de pago", formato: "moneda", mejor: "baja", href: "/finanzas",
      ayuda: "Lo que se quedaron Stripe, Hotmart y compañía de los pagos del corte.", valor: (c) => c.fees() },
    { id: "r_closers", etiqueta: "Comisión de closers", formato: "moneda", href: "/finanzas/detalle",
      ayuda: "Cash collected menos procesador, por el porcentaje de cada closer. Si cerró Yari, no comisiona nadie.",
      valor: (c) => c.comisiones().closers },
    { id: "r_director", etiqueta: "Comisión del director", formato: "moneda", href: "/finanzas/detalle",
      ayuda: "Cash collected menos procesador, por el porcentaje del director.", valor: (c) => c.comisiones().director },
    { id: "r_directos", etiqueta: "Otros costos directos", formato: "moneda", href: "/finanzas",
      ayuda: "Setters, financieras y el resto de los gastos marcados como directos.", valor: (c) => g(c, () => c.py()!.otrosDirectos) },
    { id: "r_bruto", etiqueta: "Utilidad bruta (cobrado)", formato: "resultado", mejor: "sube", href: "/finanzas",
      ayuda: "Cash collected menos todos los costos directos.", valor: (c) => g(c, () => c.py()!.brutoCC) },
  ]);

  /* Los gastos segregados: una fila por categoría, en el orden de lo que
     más pesa en total. Las que en ningún corte tienen nada no aparecen, y
     los honorarios del dueño van abajo, en el resultado. */
  const porCategoria = new Map<string, number>();
  for (const x of e.gastos) {
    if (x.grupo === "dueno" || fueraDelResultado(x.grupo)) continue;
    porCategoria.set(x.categoria, (porCategoria.get(x.categoria) ?? 0) + x.monto);
  }
  add("rentabilidad", "Gastos", [
    { id: "r_opex", etiqueta: "Gastos operativos", formato: "moneda", mejor: "baja", href: "/finanzas",
      ayuda: "Todo lo que cuesta tener el negocio andando.", valor: (c) => g(c, () => c.py()!.gastosOperativos) },
    ...[...porCategoria.entries()].sort((a, b) => b[1] - a[1]).map(([cat]) => ({
      id: `r_cat:${cat}`, etiqueta: cat, formato: "moneda" as const, ocultarEnCero: true, href: `/finanzas/detalle?seccion=gastos&categoria=${encodeURIComponent(cat)}`,
      ayuda: `Los gastos cargados como «${cat}».`,
      valor: (c: Contexto) => g(c, () => costosDelMes(c.e, c.m!).filter((x) => x.categoria === cat && x.grupo !== "dueno" && !fueraDelResultado(x.grupo)).reduce((a, x) => a + x.monto, 0)),
    })),
  ]);

  add("rentabilidad", "Resultado", [
    { id: "r_operativo", etiqueta: "Profit del negocio sin el CEO", formato: "resultado", mejor: "sube", href: "/finanzas",
      ayuda: "Resultado operativo sobre lo cobrado: utilidad bruta menos gastos operativos. De acá sale el reparto.",
      valor: (c) => g(c, () => c.py()!.operativoCC) },
    { id: "r_growth", etiqueta: "Growth partner", formato: "moneda", href: "/finanzas",
      ayuda: "Su porcentaje del profit sin el CEO, sin las ventas excluidas de marketing.", valor: (c) => g(c, () => c.py()!.growth) },
    { id: "r_socio", etiqueta: "Socio", formato: "moneda", href: "/finanzas",
      ayuda: "Su porcentaje del profit sin el CEO.", valor: (c) => g(c, () => c.py()!.socio) },
    { id: "r_ceo", etiqueta: "Honorarios del CEO", formato: "moneda", href: "/finanzas",
      ayuda: "Lo cargado como honorarios del dueño.", valor: (c) => g(c, () => c.py()!.honorariosCeo) },
    { id: "r_neto_cc", etiqueta: "Profit on Cash Collected (CC)", formato: "resultado", mejor: "sube", href: "/finanzas", desglose: { tipo: "resultado" },
      ayuda: "Lo que de verdad quedó: la rentabilidad neta sobre lo cobrado, la misma del estado de resultados. Cash Collected (CC) menos costos directos, gastos operativos y honorarios del CEO. El reparto no se resta.",
      valor: (c) => g(c, () => c.py()!.netoCC) },
    { id: "r_neto_rev", etiqueta: "Profit on Revenue", formato: "resultado", mejor: "sube", href: "/finanzas",
      ayuda: "Lo que en teoría ganaste por las ventas: la rentabilidad neta sobre lo facturado. La misma cuenta, partiendo del Revenue en vez de lo cobrado.", valor: (c) => g(c, () => c.py()!.netoRev) },
    { id: "r_margen", etiqueta: "Margen neto", formato: "pct", mejor: "sube", href: "/finanzas",
      ayuda: "Profit on Cash Collected (CC) sobre Cash Collected (CC).", valor: (c) => g(c, () => { const p = c.py()!; return pctDe(p.netoCC, p.cashCollected); }) },
    { id: "r_queda", etiqueta: "Queda para el negocio", formato: "resultado", mejor: "sube", href: "/finanzas",
      ayuda: "Profit on Cash Collected (CC) menos growth partner y socio: lo que ganó el negocio después de pagarle a todo el mundo.",
      valor: (c) => g(c, () => { const p = c.py()!; return p.netoCC - p.growth - p.socio; }) },
  ]);

  add("rentabilidad", "Profit del embudo", [
    { id: "e_inv", etiqueta: "Inversión del embudo", formato: "moneda", href: "/finanzas",
      ayuda: "Con un embudo elegido: lo invertido en él (sus webinars, sus campañas de Meta y los gastos cargados con ese embudo).",
      valor: (c) => c.inversionEmbudo() },
    { id: "e_profit_cc", etiqueta: "Profit on CC (embudo)", formato: "resultado", mejor: "sube", href: "/finanzas",
      ayuda: "Con un embudo elegido: lo cobrado menos procesador, comisiones e inversión del embudo. Sin los gastos fijos de la empresa.",
      valor: (c) => { const inv = c.inversionEmbudo(); if (inv === null) return null; const k = c.comisiones(); return c.cobrado() - c.fees() - k.closers - k.director - inv; } },
    { id: "e_profit_rev", etiqueta: "Profit on Revenue (embudo)", formato: "resultado", mejor: "sube", href: "/finanzas",
      ayuda: "La misma cuenta partiendo del Revenue (lo facturado).",
      valor: (c) => { const inv = c.inversionEmbudo(); if (inv === null) return null; const k = c.comisiones(); return c.facturado() - c.devuelto() - c.fees() - k.closers - k.director - inv; } },
  ]);

  add("rentabilidad", "Profit del webinar", [
    { id: "w_profit_cc", etiqueta: "Profit on CC (webinar)", formato: "resultado", mejor: "sube", href: "/webinars",
      ayuda: `Lo cobrado por las ventas del webinar menos pauta, DM Ads, WhatsApp API, comisiones, procesador y los otros gastos cargados a ese webinar.${SOLO_CON_PAUTA}`, valor: (c) => wp(c, (m) => m.beneficioCC) },
    { id: "w_profit_rev", etiqueta: "Profit on Revenue (webinar)", formato: "resultado", mejor: "sube", href: "/webinars",
      ayuda: `Lo facturado por las ventas del webinar menos los mismos descuentos.${SOLO_CON_PAUTA}`, valor: (c) => wp(c, (m) => m.beneficioRev) },
  ]);

  /* ================= Servicio ================= */

  /* Los activos de verdad (lib/situacion-alumno.ts): sin reservas, sin Outboarding y sin ventas canceladas o reembolsadas. El mismo
     número que el filtro «Activos» de Alumnos y el del menú (Liliana, 27/11: acá contaba el campo crudo y daba 701). */
  const activos = (c: Contexto) => alumnosActivos(c.e);
  add("servicio", "Alumnos", [
    { id: "s_activos", etiqueta: "Alumnos activos", formato: "cantidad", mejor: "sube", foto: true, href: "/alumnos",
      ayuda: "Alumnos que cursan hoy: sin las reservas (todavía no arrancaron), sin los que están en Outboarding y sin las ventas canceladas o reembolsadas.", valor: (c) => g(c, () => activos(c).length) },
    { id: "s_nuevos", etiqueta: "Alumnos nuevos", formato: "cantidad", mejor: "sube", href: "/alumnos",
      ayuda: "Alumnos que empezaron en el período.", valor: (c) => g(c, () => c.e.alumnos.filter((a) => c.enDias(a.inicio)).length) },
    { id: "s_mrr", etiqueta: "MRR", formato: "moneda", mejor: "sube", foto: true, href: "/alumnos", desglose: { tipo: "mrr" },
      ayuda: "Lo que entra todos los meses por cuotas de alumnos activos.", valor: (c) => g(c, () => mrr(c.e)) },
    { id: "s_progreso", etiqueta: "Progreso promedio", formato: "pct", mejor: "sube", foto: true, href: "/alumnos",
      ayuda: "Del programa, entre los activos.",
      valor: (c) => g(c, () => { const xs = activos(c); return xs.length ? xs.reduce((a, x) => a + x.progreso, 0) / xs.length : null; }) },
    { id: "s_sinreportar", etiqueta: "Sin reportar hace 2 semanas o más", formato: "cantidad", mejor: "baja", foto: true, href: "/reportes",
      ayuda: "Activos que no mandaron su reporte semanal en las últimas 2 semanas o más.",
      valor: (c) => g(c, () => { const r = rachasAHoy(c.e); return activos(c).filter((a) => (r.get(a.id) ?? 0) >= 2).length; }) },
  ]);

  const etapas = etapasDeServicio(e);
  add("servicio", "Pipeline de servicio", etapas.map((et) => ({
    id: `s_etapa:${et.id}`, etiqueta: et.nombre, formato: "cantidad" as const, foto: true, href: "/alumnos?seccion=pipeline",
    ayuda: `Alumnos en la etapa «${et.nombre}» del pipeline de servicio.`,
    valor: (c: Contexto) => g(c, () => c.e.alumnos.filter((a) => etapaDelAlumno(etapas, a)?.id === et.id).length),
  })));

  /* ================= Qué forma cada número =================
     Los registros detrás de cada celda (lib/kpis-detalle.ts), con la misma
     lista que cuenta el número. Lo que es una cuenta sobre otros números
     (tasas, costos por unidad, ROAS, CAC, ticket, profit) no tiene qué
     mostrar y no se abre. Los del webinar se abren por webinar: son los
     números de su planilla. */
  type Detalle = (c: Contexto) => PartesDetalle | null;
  const webinars = (cuenta: (c: Contexto, x: Webinar) => number | null, formato: "moneda" | "cantidad", etiqueta: string): Detalle =>
    (c) => (c.webinars().length ? deWebinars(c, c.webinars(), (x) => cuenta(c, x), formato, etiqueta) : null);
  /* El gasto de los webinars en los días del corte: una línea por webinar con lo que gastó en esos días (lib/webinar.ts, gastoDelWebinarEnDias). */
  const gastoWeb = (cuenta: (x: GastoDeWebinar) => number, etiqueta: string): Detalle => (c) => {
    const xs = c.webinarsConGasto();
    if (xs.length === 0) return null;
    const por = new Map(xs.map((x) => [x.webinar.id, cuenta(x.gasto)] as const));
    return deWebinars(c, xs.map((x) => x.webinar), (x) => por.get(x.id) ?? 0, "moneda", etiqueta);
  };
  const deVia = (v: ViaLanzamiento, link: LinkVia | undefined, f: (n: NumerosVia) => number, etiqueta: string): Detalle =>
    webinars((c, x) => { const r = rendimientoPorVia(c.e, [x]); return r.hayAgendas ? f(numerosDe(r, v, link)) : null; }, "cantidad", etiqueta);
  const llamadas = (lista: (c: Contexto) => Sesion[] | null, orden: "llamada" | "agendo" = "llamada"): Detalle =>
    (c) => { const xs = lista(c); return xs ? deLlamadas(c, xs, orden) : null; };
  const ventas = (lista: (c: Contexto) => Venta[]): Detalle => (c) => deVentas(c, lista(c));
  const gastos = (lista: (c: Contexto) => EstadoApp["gastos"], etiqueta: string): Detalle => (c) => g(c, () => deGastos(c, lista(c), etiqueta));
  const alumnos = (lista: (c: Contexto) => EstadoApp["alumnos"]): Detalle => (c) => g(c, () => deAlumnos(c, lista(c)));
  const atrasados = (dias: number): Detalle => (c) => deAtrasados(c, c.vencidas(), dias);

  const detalles: Record<string, Detalle> = {
    /* Adquisición */
    inv_ads: (c) => g(c, () => dePublicidad(c, gastosDePublicidad(c.e, c.m))),
    w_pauta: gastoWeb((x) => x.pauta, "Pauta"),
    w_dm: gastoWeb((x) => x.dmAds, "DM Ads"),
    w_wapi: gastoWeb((x) => x.whatsappApi, "WhatsApp API"),
    w_inv: gastoWeb((x) => x.pauta + x.dmAds + x.whatsappApi, "Inversión"),
    meta_gasto: (c) => g(c, () => deAnuncios(c, "inversion")),
    meta_impr: (c) => g(c, () => deAnuncios(c, "impresiones")),
    meta_leads: (c) => g(c, () => deAnuncios(c, "leads")),
    w_form: webinars((c, x) => metricasDeWebinar(c.e, x).formularios, "cantidad", "Formularios"),
    w_grupo: webinars((c, x) => metricasDeWebinar(c.e, x).grupoWpp, "cantidad", "En el grupo"),
    personas: (c) => { const xs = c.contactos(); return xs ? dePersonas(c, xs) : null; },
    leads_nuevos: (c) => { const xs = c.leadsNuevos(); return xs ? deLeads(c, xs) : null; },
    /* Webinar y agenda */
    w_asist: webinars((c, x) => metricasDeWebinar(c.e, x).asistentes, "cantidad", "Asistieron"),
    w_ll_vivo: webinars((_c, x) => x.llamadasVivo, "cantidad", "Agendas en el vivo"),
    w_ll_post: webinars((_c, x) => x.llamadasPosterior, "cantidad", "Agendas después"),
    w_ll_replay: deVia("webinar", "replay", (n) => n.agendas, "Agendas con el replay"),
    w_ll_seguimiento: deVia("webinar", "seguimiento", (n) => n.agendas, "Agendas del seguimiento"),
    w_ll_clase0: deVia("clase0", undefined, (n) => n.agendas, "Agendas de la clase cero"),
    w_ll_qa: deVia("qa", undefined, (n) => n.agendas, "Agendas del Q&A"),
    w_ll: webinars((c, x) => metricasDeWebinar(c.e, x).llamadas, "cantidad", "Agendas"),
    w_ll_calif: webinars((c, x) => metricasDeWebinar(c.e, x).llamadasCalificadas, "cantidad", "Calificadas"),
    ag_nuevas: llamadas(agendadas, "agendo"),
    ag_calif: llamadas(lasCalificadas, "agendo"),
    ag_hechas: llamadas((c) => lasPasadas(c, "hecha")),
    ag_noshow: llamadas((c) => lasPasadas(c, "no-show")),
    ag_canceladas: llamadas((c) => lasPasadas(c, "cancelada")),
    ag_porvenir: llamadas(porVenir),
    pipe_abierto: (c) => g(c, () => deLeads(c, leadsDelPipeline(c.e).map((x) => x.lead))),
    pipe_sincontactar: (c) => g(c, () => deLeads(c, leadsSinContactar(c.e))),
    /* Ventas */
    v_n: ventas((c) => c.ventasContables()),
    v_principal: ventas((c) => lasDeTipo(c, "principal")),
    v_downsell: ventas((c) => lasDeTipo(c, "downsell")),
    v_upsell: ventas((c) => lasDeTipo(c, "upsell")),
    v_1: ventas((c) => lasEnCuotas(c, 1)),
    v_2: ventas((c) => lasEnCuotas(c, 2)),
    v_3: ventas((c) => lasEnCuotas(c, 3)),
    v_4: ventas((c) => lasEnCuotas(c, 4, true)),
    v_fact: ventas((c) => c.ventas()),
    wv_vivo: deVia("webinar", "vivo", (n) => n.ventas, "Ventas del vivo"),
    wv_replay: deVia("webinar", "replay", (n) => n.ventas, "Ventas del replay"),
    wv_seguimiento: deVia("webinar", "seguimiento", (n) => n.ventas, "Ventas del seguimiento"),
    wv_clase0: deVia("clase0", undefined, (n) => n.ventas, "Ventas de la clase cero"),
    wv_qa: deVia("qa", undefined, (n) => n.ventas, "Ventas del Q&A"),
    /* Cobranza */
    c_cc: (c) => deCashCollected(c),
    c_devoluciones: (c) => deDevoluciones(c, c.devoluciones()),
    c_reservas: (c) => dePagos(c, c.pagos().filter((p) => c.ix.cuotaPorId.get(p.cuotaId)?.esReserva)),
    c_vencido: (c) => deVencidas(c, c.vencidas()),
    c_vencidas: (c) => deVencidas(c, c.vencidas()),
    c_7: atrasados(7), c_10: atrasados(10), c_12: atrasados(12), c_15: atrasados(15), c_20: atrasados(20),
    c_peor: (c) => deVencidas(c, c.vencidas().slice(0, 1)),
    c_canceladas: ventas((c) => c.ventasTodas().filter((v) => v.estado === "cancelada")),
    c_reembolsadas: ventas((c) => c.ventasTodas().filter((v) => v.estado === "reembolsada")),
    c_sinconciliar: (c) => g(c, () => deMovimientos(c, c.e.movimientos.filter((x) => x.estado === "pendiente"))),
    /* Rentabilidad */
    r_fees: (c) => deFees(c, c.pagos()),
    r_closers: (c) => deComisiones(c, c.comisionesPorVenta(), "closer"),
    r_director: (c) => deComisiones(c, c.comisionesPorVenta(), "director"),
    r_directos: gastos((c) => costosDelMes(c.e, c.m, "directo"), "Costos directos"),
    r_opex: gastos((c) => costosDelMes(c.e, c.m, "operativo"), "Gastos operativos"),
    r_ceo: gastos((c) => gastosDelMes(c.e, c.m, "dueno"), "Honorarios"),
    /* Servicio */
    s_activos: alumnos(activos),
    s_nuevos: alumnos((c) => c.e.alumnos.filter((a) => c.enDias(a.inicio))),
    s_sinreportar: alumnos((c) => { const r = rachasAHoy(c.e); return activos(c).filter((a) => (r.get(a.id) ?? 0) >= 2); }),
  };
  for (const cat of porCategoria.keys()) {
    detalles[`r_cat:${cat}`] = gastos((c) => costosDelMes(c.e, c.m).filter((x) => x.categoria === cat && x.grupo !== "dueno" && !fueraDelResultado(x.grupo)), cat);
  }
  for (const et of etapas) detalles[`s_etapa:${et.id}`] = alumnos((c) => c.e.alumnos.filter((a) => etapaDelAlumno(etapas, a)?.id === et.id));
  for (const d of lista) if (detalles[d.id]) d.detalle = detalles[d.id];

  return lista;
}

/* ---------- Evaluar ---------- */

export function valorEn(def: DefKpi, c: Contexto): number | null {
  if (def.foto && !c.corte.foto) return null;
  const v = def.valor(c);
  return v === null || !Number.isFinite(v) ? null : v;
}

/* ---------- Armar las columnas de cada vista ---------- */

const isoDia = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

/** Los 6 meses calendario que terminan en el mes de `hasta`, y el Total
 *  de los seis al final. Las fotos de hoy van sólo en el Total, igual que
 *  en la vista por día. */
export function cortesPorMes(hasta: string): Corte[] {
  const [y, m] = hasta.split("-").map(Number);
  const out: Corte[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const desde = isoDia(d.getFullYear(), d.getMonth(), 1);
    const fin = isoDia(d.getFullYear(), d.getMonth(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
    out.push({
      clave: desde.slice(0, 7), titulo: `${MESES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
      desde, hasta: fin, foto: false, mes: true,
    });
  }
  out.push({
    clave: "total", titulo: "Total", sub: "6 meses", desde: out[0].desde, hasta: out[out.length - 1].hasta,
    foto: true, destacado: true, total: true,
  });
  return out;
}

const DIAS_SEMANA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
/* Más de esto, día por día no se lee: pasa a una columna por mes. */
export const MAX_DIAS = 92;

/** Una columna por día del rango y el Total al final. El Total no es la
 *  suma de las columnas: se calcula sobre el rango entero, así las tasas y
 *  los costos unitarios salen bien (el promedio de 23 CPL no es el CPL del
 *  mes). Las fotos de hoy van sólo en el Total. */
export function cortesPorDia(desde: string, hasta: string, sub: string): Corte[] {
  const [y, m, d] = desde.split("-").map(Number);
  const inicio = new Date(y, m - 1, d);
  const [y2, m2, d2] = hasta.split("-").map(Number);
  const fin = new Date(y2, m2 - 1, d2);
  const dias = Math.round((fin.getTime() - inicio.getTime()) / 86400000) + 1;
  const out: Corte[] = [];

  if (dias <= MAX_DIAS) {
    for (let i = 0; i < dias; i++) {
      const t = new Date(y, m - 1, d + i);
      const dia = isoDia(t.getFullYear(), t.getMonth(), t.getDate());
      out.push({
        clave: dia, titulo: `${t.getDate()} ${MESES[t.getMonth()].toLowerCase()}`, sub: DIAS_SEMANA[t.getDay()],
        desde: dia, hasta: dia, foto: false,
      });
    }
  } else {
    /* Un mes por columna, recortado a los bordes del rango. */
    let t = new Date(y, m - 1, 1);
    while (t <= fin) {
      const primero = isoDia(t.getFullYear(), t.getMonth(), 1);
      const ultimo = isoDia(t.getFullYear(), t.getMonth(), new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate());
      const a = primero < desde ? desde : primero;
      const b = ultimo > hasta ? hasta : ultimo;
      out.push({
        clave: primero.slice(0, 7), titulo: `${MESES[t.getMonth()]} ${String(t.getFullYear()).slice(2)}`,
        sub: a === primero && b === ultimo ? undefined : `${Number(a.slice(8))}–${Number(b.slice(8))}`,
        desde: a, hasta: b, foto: false, mes: a === primero && b === ultimo,
      });
      t = new Date(t.getFullYear(), t.getMonth() + 1, 1);
    }
  }

  out.push({ clave: "total", titulo: "Total", sub, desde, hasta, foto: true, destacado: true, total: true });
  return out;
}

/** Los webinars que se pueden elegir en el filtro, el más nuevo primero. */
export function webinarsParaFiltro(e: EstadoApp): Webinar[] {
  return e.webinars
    .filter((x) => x.estado !== "borrador")
    .sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha));
}

/** Aplica el filtro de embudo o webinar a todas las columnas. */
export function conFiltro(cortes: Corte[], filtro: FiltroKpi): Corte[] {
  if (!filtro.embudoId && !filtro.webinarId && !filtro.programa) return cortes;
  return cortes.map((c) => ({ ...c, filtro }));
}

/* ---------- Comparar períodos ----------
   Cada columna se compara con "la misma cosa, un paso para atrás": el
   período con el anterior del mismo largo, un mes con el mes anterior,
   un embudo con ese embudo en el período anterior, un webinar con el
   webinar anterior. */

export function conPrevios(cortes: Corte[]): Corte[] {
  const rangoStr = (desde: string, hasta: string) => {
    const f = (x: string) => `${Number(x.slice(8, 10))} ${MESES[Number(x.slice(5, 7)) - 1].toLowerCase()}`;
    return desde === hasta ? f(desde) : `${f(desde)} – ${f(hasta)}`;
  };

  const previoDe = (c: Corte): Corte => {
    if (c.mes) {
      const [y, m] = c.desde.split("-").map(Number);
      const d = new Date(y, m - 2, 1);
      const desde = isoDia(d.getFullYear(), d.getMonth(), 1);
      const hasta = isoDia(d.getFullYear(), d.getMonth(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
      return { clave: `${c.clave}:previo`, titulo: `${MESES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, desde, hasta, filtro: c.filtro, foto: false, mes: true };
    }
    const p = periodoAnterior(c.desde, c.hasta);
    return { clave: `${c.clave}:previo`, titulo: "Período anterior", sub: rangoStr(p.desde, p.hasta), desde: p.desde, hasta: p.hasta, filtro: c.filtro, foto: false };
  };

  return cortes.map((c) => ({ ...c, previo: previoDe(c) }));
}
