import type { EstadoApp, ID, MiembroEquipo, Resell, Venta } from "./types";
import { catalogo, Contexto, valorEn, type Corte, type DefKpi, type FiltroKpi } from "./kpis";
import { rangoDeFechas, type RangoMes } from "./metricas";
import { comisionesDelMes, pagosDelMes, ventasDelMes } from "./finanzas";
import { filasTabla, type FilaTabla } from "./crm-tabla";
import { esDelCloser } from "./eod";
import { esLlamadaDeVenta } from "./llamadas-de-venta";
import { rendimientoDe, type Rendimiento } from "./mi-panel";
import { evaluarAgenda } from "./calificacion";
import { CANCELADA, CON_CIERRE, HECHA, REPROGRAMO, SIN_CIERRE } from "./estados";
import { cierreDeResells } from "./escala-cierre";
import { resultadoDelAlumno } from "./clientes-cs";
import { vendedores } from "./vendedores";
import { diaDeNegocio } from "./dia-negocio";
import { EMBUDO_LANZAMIENTO_INTERNO } from "./estrategia-de-venta";

/* ==================================================================
   El Dashboard «En vivo» (Santi, 07/12: «un dashboard simple para tener
   todas las métricas en vivo y al día»). Es una solapa del Dashboard, al
   lado de Tabla y Gráficos, pensada para el director comercial: hoy, la
   semana o el mes, con cada closer a lo ancho.

   No tiene fórmulas propias. Cada número sale de la cuenta que ya existe:
   - Cash collected, Facturado, Ventas y Ticket: el catálogo del Dashboard
     (lib/kpis.ts, c_cc · v_fact · v_n · v_ticket). Son los mismos números
     que la Tabla para los mismos días.
   - Cierre, show y todo lo de cada closer: rendimientoDe (lib/mi-panel.ts)
     sobre la tabla del CRM (lib/crm-tabla.ts), con el cobrado de
     comisionesDelMes. Es exactamente lo que ve cada closer en su panel.
   - Calificada: evaluarAgenda (lib/calificacion.ts), lo que contestó en
     Calendly.
   - Resells: cierreDeResells (lib/escala-cierre.ts), LA cuenta del % de
     cierre de resell; la mentoría, resultadoDelAlumno (lib/clientes-cs.ts).
   ================================================================== */

export type PeriodoVivo = "hoy" | "semana" | "mes";
/* Lo que se está mirando: uno de los atajos (que terminan hoy) o cualquier rango del selector de fechas. */
export type TipoRango = PeriodoVivo | "rango";

export const PERIODOS_VIVO: { id: PeriodoVivo; titulo: string }[] = [
  { id: "hoy", titulo: "Hoy" },
  { id: "semana", titulo: "Semana" },
  { id: "mes", titulo: "Mes" },
];

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS_SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** «2026-12-07» + n días, sin pasar por la hora local. */
export function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 domingo … 6 sábado. */
export const diaDeLaSemana = (dia: string): number => new Date(`${dia}T12:00:00.000Z`).getUTCDay();
const finDeMes = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const dd = (dia: string) => Number(dia.slice(8, 10));

export interface Tramo { desde: string; hasta: string; titulo: string }

export interface RangoVivo extends Tramo {
  periodo: TipoRango;
  /* Contra qué se compara: los mismos días de la semana o del mes anterior (hasta el mismo día, no el mes entero). */
  previo: Tramo;
  /* Los días de las barras de cada número: los del período; en «Hoy», la última semana. Vacío si son más de MAX_DIAS_BARRAS. */
  dias: string[];
}

export const MAX_DIAS_BARRAS = 92;
const DIA_MS = 86_400_000;
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DIA_MS);
const fechaCorta = (dia: string) => `${dd(dia)}/${Number(dia.slice(5, 7))}`;

/** Lo que eligió en el selector de fechas. Si es hoy, esta semana o este mes (hasta hoy), se mira como esos atajos; si no, es un
 *  rango libre que se compara con los mismos días inmediatamente antes (la semana pasada contra la anterior). Lo que todavía no pasó no cuenta. */
export function rangoElegido(desde: string, hasta: string, hoy: string): RangoVivo {
  const h = hasta > hoy ? hoy : hasta;
  const d = desde > h ? h : desde;
  if (d === hoy && h === hoy) return rangoVivo("hoy", hoy);
  if (h === hoy && d === sumarDias(hoy, -((diaDeLaSemana(hoy) + 6) % 7))) return rangoVivo("semana", hoy);
  if (h === hoy && d === `${hoy.slice(0, 7)}-01`) return rangoVivo("mes", hoy);
  const n = diasEntre(d, h) + 1;
  const titulo = d === h ? `El ${fechaCorta(d)}` : `Del ${fechaCorta(d)} al ${fechaCorta(h)}`;
  return {
    periodo: "rango", desde: d, hasta: h, titulo,
    previo: { desde: sumarDias(d, -n), hasta: sumarDias(d, -1), titulo: n === 1 ? "el día anterior" : n === 7 ? "la semana anterior" : `los ${n} días anteriores` },
    dias: n <= MAX_DIAS_BARRAS ? Array.from({ length: n }, (_, i) => sumarDias(d, i)) : [],
  };
}

/** El tramo de un período que termina hoy (día de Argentina), con su comparación. */
export function rangoVivo(periodo: PeriodoVivo, hoy: string): RangoVivo {
  if (periodo === "hoy") {
    const antes = sumarDias(hoy, -7);
    return {
      periodo, desde: hoy, hasta: hoy, titulo: "Hoy",
      previo: { desde: antes, hasta: antes, titulo: `el ${DIAS_SEMANA[diaDeLaSemana(hoy)]} pasado` },
      dias: Array.from({ length: 7 }, (_, i) => sumarDias(hoy, i - 6)),
    };
  }
  if (periodo === "semana") {
    const lunes = sumarDias(hoy, -((diaDeLaSemana(hoy) + 6) % 7));
    const n = Math.round((Date.parse(hoy) - Date.parse(lunes)) / 86400000);
    return {
      periodo, desde: lunes, hasta: hoy, titulo: "Esta semana",
      previo: { desde: sumarDias(lunes, -7), hasta: sumarDias(hoy, -7), titulo: "la semana pasada" },
      dias: Array.from({ length: n + 1 }, (_, i) => sumarDias(lunes, i)),
    };
  }
  const [a, m] = hoy.split("-").map(Number);
  const pa = m === 1 ? a - 1 : a, pm = m === 1 ? 12 : m - 1;
  const diaPrevio = Math.min(dd(hoy), finDeMes(pa, pm));
  const mesPrevio = `${pa}-${String(pm).padStart(2, "0")}`;
  return {
    periodo, desde: `${hoy.slice(0, 7)}-01`, hasta: hoy, titulo: MESES[m - 1][0].toUpperCase() + MESES[m - 1].slice(1),
    previo: { desde: `${mesPrevio}-01`, hasta: `${mesPrevio}-${String(diaPrevio).padStart(2, "0")}`, titulo: `${MESES[pm - 1].slice(0, 3)}. al día ${diaPrevio}` },
    dias: Array.from({ length: dd(hoy) }, (_, i) => `${hoy.slice(0, 7)}-${String(i + 1).padStart(2, "0")}`),
  };
}

const corteDe = (t: Tramo, filtro: FiltroKpi = {}): Corte => ({ clave: `${t.desde}_${t.hasta}`, titulo: t.titulo, desde: t.desde, hasta: t.hasta, foto: false, ...(filtro.embudoId || filtro.webinarId || filtro.programa ? { filtro } : {}) });
const rangoDe = (t: Tramo): RangoMes => rangoDeFechas(t.desde, t.hasta, t.titulo);

/* ---------- La base: lo que se arma una vez por estado ---------- */

interface Base {
  e: EstadoApp;
  /* Las llamadas de venta (sin 1 a 1 con el mentor), como las ve el CRM. */
  filas: FilaTabla[];
  defs: Map<string, DefKpi>;
  vendedores: MiembroEquipo[];
  calificada: (f: FilaTabla) => boolean;
}

const BASES = new WeakMap<EstadoApp, { ahora: number; base: Base }>();

/* La tabla del CRM depende de la hora (lo que ya pasó o no): se rehace a lo sumo una vez por minuto. */
function baseDe(e: EstadoApp, ahora: number): Base {
  const hay = BASES.get(e);
  if (hay && Math.abs(ahora - hay.ahora) < 60_000) return hay.base;
  const base: Base = {
    e,
    filas: filasTabla(e, ahora).filter((f) => esLlamadaDeVenta(f.sesion)),
    defs: new Map(catalogo(e).map((d) => [d.id, d])),
    vendedores: vendedores(e.equipo),
    calificada: calificadaEn(e),
  };
  BASES.set(e, { ahora, base });
  return base;
}

/* ---------- El filtro de embudo o webinar (el mismo del Dashboard) ---------- */

export interface Alcance {
  /* Sin ningún filtro (ni programa). */
  general: boolean;
  /* Sin embudo ni webinar: todas las llamadas (el programa corta las ventas, no las llamadas: lib/filtro-programa.ts). */
  todas: boolean;
  /* Si la llamada terminó en un cierre que cuenta: con un programa, sólo si alguna venta de la llamada es de ese programa. */
  cierre: (f: FilaTabla) => boolean;
  /* Lo mismo, pero sólo si compró la mentoría (esVentaDeMentoria): el cierre que miran el mapa de horas, el de fuentes y el de calificadas. */
  cierreMentoria: (f: FilaTabla) => boolean;
  /* Si alguna venta atada a la llamada es un downsell del filtro. */
  cierreDownsell: (f: FilaTabla) => boolean;
  /* Una venta es del filtro por su embudo o su webinar (Contexto.ventaEnCorte). */
  venta: (v: Venta | undefined) => boolean;
  /* Las llamadas del filtro (Contexto.sesiones, con el embudo de cada llamada de lib/embudo-de-llamada.ts). null: sin rastro. */
  sesiones: Set<ID> | null;
}

const ALCANCES = new WeakMap<EstadoApp, Map<string, Alcance>>();

/** Qué ventas y qué llamadas entran con el filtro: las mismas reglas que la Tabla del Dashboard filtrada. */
export function alcanceDe(e: EstadoApp, filtro: FiltroKpi = {}): Alcance {
  const clave = `${filtro.embudoId ?? ""}|${filtro.webinarId ?? ""}|${filtro.programa ?? ""}`;
  let m = ALCANCES.get(e);
  if (!m) { m = new Map(); ALCANCES.set(e, m); }
  const hay = m.get(clave);
  if (hay) return hay;
  const todas = !filtro.embudoId && !filtro.webinarId;
  const general = todas && !filtro.programa;
  const ctx = new Contexto(e, { clave: "alcance", titulo: "", desde: "0000-01-01", hasta: "9999-12-31", foto: false, ...(general ? {} : { filtro }) });
  const ses = todas ? null : ctx.sesiones();
  const venta = general ? () => true : (v: Venta | undefined) => ctx.ventaEnCorte(v);
  const ventaPorId = filtro.programa ? new Map(e.ventas.map((v) => [v.id, v] as const)) : null;
  const todasLasVentas = ventaPorId ?? new Map(e.ventas.map((v) => [v.id, v] as const));
  const a: Alcance = {
    general, todas, venta,
    cierre: ventaPorId
      ? (f) => f.resultado === CON_CIERRE && f.ventaIds.some((id) => { const v = ventaPorId.get(id); return !!v && v.estado !== "cancelada" && venta(v); })
      : (f) => f.resultado === CON_CIERRE,
    /* La venta atada alcanza: no se mira el desenlace cargado (una llamada «Hecha» con su venta atada también cerró). */
    cierreMentoria: (f) => f.ventaIds.some((id) => { const v = todasLasVentas.get(id); return !!v && v.estado !== "cancelada" && venta(v) && esVentaDeMentoria(e, v); }),
    cierreDownsell: (f) => f.ventaIds.some((id) => { const v = todasLasVentas.get(id); return !!v && v.estado !== "cancelada" && venta(v) && esVentaDeDownsell(e, v); }),
    sesiones: todas ? null : ses ? new Set(ses.map((x) => x.id)) : null,
  };
  m.set(clave, a);
  return a;
}

/** Si con el filtro se puede decir algo de las llamadas (sin filtro, siempre). */
export const llamadasAtribuibles = (a: Alcance) => a.todas || a.sesiones !== null;
const filasDe = (b: Base, a: Alcance): FilaTabla[] => (a.todas ? b.filas : a.sesiones ? b.filas.filter((f) => a.sesiones!.has(f.sesion.id)) : []);

const enDias = (dia: string, t: Tramo) => dia >= t.desde && dia <= t.hasta;
const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

/* Las llamadas que cuentan para el cierre: lo mismo que rendimientoDe (sin canceladas ni reprogramadas). */
const valida = (f: FilaTabla) => f.resultado !== CANCELADA && f.resultado !== REPROGRAMO;
const vino = (f: FilaTabla) => f.resultado === CON_CIERRE || f.resultado === SIN_CIERRE || f.resultado === HECHA;

/* Si la persona califica (evaluarAgenda), con su contacto o, si no tiene, su lead: como «Agendas calificadas» del Dashboard. */
function calificadaEn(e: EstadoApp): (f: FilaTabla) => boolean {
  const contactos = new Map(e.contactos.map((c) => [c.id, c] as const));
  const leads = new Map(e.leads.map((l) => [l.id, l] as const));
  return (f) => evaluarAgenda(f.sesion, contactos.get(f.sesion.contactoId ?? "") ?? leads.get(f.sesion.leadId ?? "")).calificada;
}

/* ---------- Mentoría y downsell: dos tasas de cierre (Yari y Juan, 08/12) ----------

   Todas las llamadas son para vender la mentoría; el downsell es la última
   opción cuando no la compra (Marcos AI: «nunca es el veredicto, va al final
   como última opción», y en Blue OS el downsell se cuenta aparte del cierre).
   Por eso el cierre se parte en dos, las dos sobre las mismas llamadas que vinieron:
   - Cierre de mentoría: ventas de un programa principal / llamadas que vinieron.
     Las del lanzamiento interno no cuentan: se venden sin llamada (Principals, Upgrade).
   - Cierre de downsell: downsells / llamadas que vinieron. Sumadas no pasan del
     cierre total, y aparte se dice cuántos de los que NO compraron la mentoría
     se llevaron el downsell (el «rescate»).
   Los upsells no entran en ninguna de las dos.

   Se cuenta POR LLAMADA (08/12, Dante daba 150%: 3 mentorías en diciembre sobre 2 llamadas
   de diciembre, porque las 3 salían de llamadas de noviembre cerradas en el seguimiento).
   De las llamadas del tramo que vinieron, cuántas terminaron en una venta de mentoría
   (atada a la llamada: venta.sesionId), aunque la venta se haya cargado días después.
   Así nunca pasa del 100%, y una venta sin llamada (Principals de una venta interna) no suma. */

export interface CierrePartido {
  mentorias: number;
  downsells: number;
  pctMentoria: number | null;
  pctDownsell: number | null;
  /* De los que vinieron y no compraron la mentoría, cuántos se llevaron el downsell. */
  pctRescate: number | null;
}

const TIPOS = new WeakMap<EstadoApp, Map<ID, string>>();
function tipoDeProducto(e: EstadoApp, id: ID | undefined): string | undefined {
  let m = TIPOS.get(e);
  if (!m) { m = new Map(e.productos.map((p) => [p.id, p.tipo] as const)); TIPOS.set(e, m); }
  return id ? m.get(id) : undefined;
}
export const esVentaDeMentoria = (e: EstadoApp, v: Venta): boolean => tipoDeProducto(e, v.productoId) === "principal" && v.embudoId !== EMBUDO_LANZAMIENTO_INTERNO;
export const esVentaDeDownsell = (e: EstadoApp, v: Venta): boolean => tipoDeProducto(e, v.productoId) === "downsell";

/** Las dos tasas sobre las llamadas que vinieron (ya filtradas): la que tiene mentoría cuenta como mentoría aunque también tenga downsell. */
export function cierrePartido(a: Alcance, vinieron: FilaTabla[]): CierrePartido {
  const showUps = vinieron.length;
  const mentorias = vinieron.filter(a.cierreMentoria).length;
  const downsells = vinieron.filter((f) => !a.cierreMentoria(f) && a.cierreDownsell(f)).length;
  return {
    mentorias, downsells,
    pctMentoria: pct(mentorias, showUps),
    pctDownsell: pct(downsells, showUps),
    pctRescate: pct(downsells, Math.max(0, showUps - mentorias)),
  };
}

/* ---------- Cada closer ---------- */

export interface FilaCloser {
  miembro: MiembroEquipo;
  r: Rendimiento;
  /* De las que vinieron, las de gente que calificaba, y de esas, las que terminaron comprando la mentoría (por llamada: nunca pasa del 100%). */
  calificadas: number;
  pctCierreCalificadas: number | null;
  cierre: CierrePartido;
  cashPorAgenda: number | null;
  /* Los cierres de resell del período (LA cuenta de escala-cierre). */
  resells: number;
  llamadasResell: number;
}

export interface Equipo {
  closers: FilaCloser[];
  total: FilaCloser;
}

/** Cada closer en un tramo, ordenado por cash. Es su Mi panel, uno al lado del otro. */
export function equipoEn(e: EstadoApp, t: Tramo, ahora = Date.now(), filtro: FiltroKpi = {}): Equipo {
  const b = baseDe(e, ahora);
  const a = alcanceDe(e, filtro);
  const rango = rangoDe(t);
  const filas = filasDe(b, a).filter((f) => enDias(f.dia, t));
  const ventas = ventasDelMes(e, rango).filter((v) => v.estado !== "cancelada" && a.venta(v));
  const ventaPorId = a.general ? null : new Map(e.ventas.map((v) => [v.id, v] as const));
  const comisiones = comisionesDelMes(e, rango).filter((c) => !ventaPorId || a.venta(ventaPorId.get(c.ventaId)));
  const desdeMs = rango.desde.getTime(), hastaMs = rango.hasta.getTime();

  /* Quién aparece: los que venden (lib/vendedores.ts) y cualquiera que haya vendido en el tramo. */
  const ids = new Set(b.vendedores.map((m) => m.id));
  for (const v of ventas) if (v.closerId) ids.add(v.closerId);
  const miembros = e.equipo.filter((m) => ids.has(m.id));

  const closers: FilaCloser[] = [];
  for (const m of miembros) {
    const suyas = filas.filter((f) => esDelCloser(f.sesion, m.nombre, e.equipo));
    const susVentas = ventas.filter((v) => v.closerId === m.id);
    const cobrado = comisiones.filter((c) => c.closerId === m.id).reduce((a, c) => a + c.cobradoEnMes, 0);
    const r = rendimientoDe(suyas, susVentas, cobrado);
    /* Los resells no tienen embudo: con un filtro puesto no se cuentan. */
    const resell = a.general ? cierreDeResells(e, m, desdeMs, hastaMs, { ahora }) : { llamadas: 0, cierres: 0 };
    if (r.agendas === 0 && r.ventas === 0 && r.cobrado === 0 && resell.llamadas === 0) continue;
    const calif = suyas.filter((f) => valida(f) && vino(f) && b.calificada(f));
    closers.push({
      miembro: m, r, calificadas: calif.length,
      pctCierreCalificadas: pct(calif.filter(a.cierreMentoria).length, calif.length),
      cierre: cierrePartido(a, suyas.filter((f) => valida(f) && vino(f))),
      cashPorAgenda: r.agendas > 0 ? r2(r.cobrado / r.agendas) : null,
      resells: resell.cierres, llamadasResell: resell.llamadas,
    });
  }
  closers.sort((x, y) => y.r.cobrado - x.r.cobrado || y.r.ventas - x.r.ventas || x.miembro.nombre.localeCompare(y.miembro.nombre, "es"));

  /* El total: las mismas cuentas sobre la suma (no el promedio de los porcentajes). */
  const deTodos = filas.filter((f) => closers.some((c) => esDelCloser(f.sesion, c.miembro.nombre, e.equipo)));
  const ventasDeTodos = ventas.filter((v) => closers.some((c) => c.miembro.id === v.closerId));
  const rt = rendimientoDe(deTodos, ventasDeTodos, closers.reduce((a, c) => a + c.r.cobrado, 0));
  const califTodos = deTodos.filter((f) => valida(f) && vino(f) && b.calificada(f));
  const total: FilaCloser = {
    miembro: { id: "equipo", nombre: "Equipo" } as MiembroEquipo,
    r: rt, calificadas: califTodos.length,
    pctCierreCalificadas: pct(califTodos.filter(a.cierreMentoria).length, califTodos.length),
    cierre: cierrePartido(a, deTodos.filter((f) => valida(f) && vino(f))),
    cashPorAgenda: rt.agendas > 0 ? r2(rt.cobrado / rt.agendas) : null,
    resells: closers.reduce((a, c) => a + c.resells, 0),
    llamadasResell: closers.reduce((a, c) => a + c.llamadasResell, 0),
  };
  return { closers, total };
}

/* ---------- Los números de arriba ---------- */

/* «cierre» es el de la mentoría y «downsell» el del downsell (cierrePartido). */
export type IdNumero = "cash" | "facturado" | "ventas" | "cierre" | "downsell" | "show";

export interface NumeroVivo {
  id: IdNumero;
  valor: number | null;
  previo: number | null;
  porDia: (number | null)[];
}

const DEF_DE: Partial<Record<IdNumero, string>> = { cash: "c_cc", facturado: "v_fact", ventas: "v_n" };

export interface EmbudoVivo { r: Rendimiento; calificadas: number; cierre: CierrePartido }

/* Todas las llamadas de venta de un tramo: rendimientoDe sobre el equipo entero (con las ventas que tienen closer) y las calificadas. */
function embudoDe(e: EstadoApp, b: Base, t: Tramo, a: Alcance): EmbudoVivo {
  const filas = filasDe(b, a).filter((f) => enDias(f.dia, t));
  const ventas = ventasDelMes(e, rangoDe(t)).filter((v) => v.estado !== "cancelada" && v.closerId && a.venta(v));
  const r = rendimientoDe(filas, ventas, 0);
  return { r, calificadas: filas.filter((f) => valida(f) && vino(f) && b.calificada(f)).length, cierre: cierrePartido(a, filas.filter((f) => valida(f) && vino(f))) };
}

/** De la agenda a la venta en el tramo: agendadas, las que vinieron, las calificadas y las ventas (las mismas cuentas que Mi panel). */
export const embudoVivo = (e: EstadoApp, t: Tramo, ahora = Date.now(), filtro: FiltroKpi = {}): EmbudoVivo => embudoDe(e, baseDe(e, ahora), t, alcanceDe(e, filtro));

function valorDe(e: EstadoApp, b: Base, id: IdNumero, t: Tramo, filtro: FiltroKpi, a: Alcance): number | null {
  const def = DEF_DE[id];
  if (def) {
    const d = b.defs.get(def);
    return d ? valorEn(d, new Contexto(e, corteDe(t, filtro))) : null;
  }
  if (!llamadasAtribuibles(a)) return null;
  const { r, cierre } = embudoDe(e, b, t, a);
  return id === "cierre" ? cierre.pctMentoria : id === "downsell" ? cierre.pctDownsell : r.pctShowUp;
}

/** Los cinco números del período, con el de comparación y uno por día para las barras. */
export function numerosVivo(e: EstadoApp, rv: RangoVivo, ahora = Date.now(), filtro: FiltroKpi = {}): NumeroVivo[] {
  const b = baseDe(e, ahora);
  const a = alcanceDe(e, filtro);
  const ids: IdNumero[] = ["cash", "facturado", "ventas", "cierre", "downsell", "show"];
  return ids.map((id) => ({
    id,
    valor: valorDe(e, b, id, rv, filtro, a),
    previo: valorDe(e, b, id, rv.previo, filtro, a),
    porDia: rv.dias.map((dia) => valorDe(e, b, id, { desde: dia, hasta: dia, titulo: dia }, filtro, a)),
  }));
}

/** El ticket promedio del período (v_ticket). */
export function ticketVivo(e: EstadoApp, t: Tramo, ahora = Date.now(), filtro: FiltroKpi = {}): number | null {
  const d = baseDe(e, ahora).defs.get("v_ticket");
  return d ? valorEn(d, new Contexto(e, corteDe(t, filtro))) : null;
}

/* ---------- El cash del mes, acumulado ---------- */

export interface Acumulado {
  mes: string;
  /* Lo cobrado acumulado al cierre de cada día, del 1 a hoy. */
  actual: number[];
  /* El mes anterior entero, acumulado. */
  anterior: number[];
  diasDelMes: number;
  /* Si sigue al ritmo de lo que va del mes. */
  proyeccion: number | null;
  /* El objetivo de ingresos del mes cargado en Metas, si hay. */
  objetivo: number | null;
}

/** El cash collected (c_cc) día por día del mes de hoy y del anterior, acumulado. */
export function acumuladoDelMes(e: EstadoApp, hoy: string, ahora = Date.now(), filtro: FiltroKpi = {}): Acumulado {
  const b = baseDe(e, ahora);
  const d = b.defs.get("c_cc");
  const deDia = (dia: string) => (d ? valorEn(d, new Contexto(e, corteDe({ desde: dia, hasta: dia, titulo: dia }, filtro))) ?? 0 : 0);
  const general = !filtro.embudoId && !filtro.webinarId && !filtro.programa;
  const acumular = (dias: string[]) => { let s = 0; return dias.map((x) => r2((s += deDia(x)))); };
  const [a, m] = hoy.split("-").map(Number);
  const pa = m === 1 ? a - 1 : a, pm = m === 1 ? 12 : m - 1;
  const mesPrevio = `${pa}-${String(pm).padStart(2, "0")}`;
  const actual = acumular(Array.from({ length: dd(hoy) }, (_, i) => `${hoy.slice(0, 7)}-${String(i + 1).padStart(2, "0")}`));
  const anterior = acumular(Array.from({ length: finDeMes(pa, pm) }, (_, i) => `${mesPrevio}-${String(i + 1).padStart(2, "0")}`));
  const diasDelMes = finDeMes(a, m);
  const va = actual[actual.length - 1] ?? 0;
  const meta = e.metas.find((x) => x.metrica === "ingresos" && x.periodo === hoy.slice(0, 7));
  return {
    mes: hoy.slice(0, 7), actual, anterior, diasDelMes,
    proyeccion: dd(hoy) >= 3 && va > 0 ? r2((va / dd(hoy)) * diasDelMes) : null,
    /* El objetivo es de todo el negocio: con un filtro no se dibuja. */
    objetivo: general && meta && meta.objetivo > 0 ? meta.objetivo : null,
  };
}

/* ---------- Mapas de calor ---------- */

export const HORAS_MAPA = Array.from({ length: 14 }, (_, i) => i + 9); // 9 a 22
export const DIAS_MAPA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
export const DIAS_MAPA_LARGO = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
export const DIAS_DEL_MAPA = 90;

/** La hora de Argentina (UTC-3, sin horario de verano) de un instante. */
export const horaDeNegocio = (iso: string): number => (new Date(iso).getUTCHours() + 21) % 24;

export interface CeldaHora { ventas: number; llamadas: number }
export interface MapaHoras {
  /* [día 0 = lunes][hora - 9] */
  celdas: CeldaHora[][];
  ventas: number;
  llamadas: number;
  /* Las tres horas seguidas que más venden, si se puede decir algo. */
  mejorFranja: { desde: number; hasta: number; pctVentas: number; pctLlamadas: number } | null;
}

/** Cuándo se vende: las llamadas que vinieron y las que cerraron, por día de la semana y hora (de 9 a 22), en los últimos 90 días. */
export function mapaDeHoras(e: EstadoApp, hoy: string, ahora = Date.now(), filtro: FiltroKpi = {}): MapaHoras {
  const b = baseDe(e, ahora);
  const a = alcanceDe(e, filtro);
  const filas = filasDe(b, a);
  const t = { desde: sumarDias(hoy, -(DIAS_DEL_MAPA - 1)), hasta: hoy, titulo: "" };
  const celdas: CeldaHora[][] = DIAS_MAPA.map(() => HORAS_MAPA.map(() => ({ ventas: 0, llamadas: 0 })));
  let ventas = 0, llamadas = 0;
  const porHora = HORAS_MAPA.map(() => ({ ventas: 0, llamadas: 0 }));
  for (const f of filas) {
    if (!enDias(f.dia, t) || !valida(f) || !vino(f)) continue;
    const h = horaDeNegocio(f.llamada) - HORAS_MAPA[0];
    if (h < 0 || h >= HORAS_MAPA.length) continue;
    const d = (diaDeLaSemana(f.dia) + 6) % 7;
    const cierra = a.cierreMentoria(f) ? 1 : 0;
    celdas[d][h].llamadas++; celdas[d][h].ventas += cierra;
    porHora[h].llamadas++; porHora[h].ventas += cierra;
    llamadas++; ventas += cierra;
  }
  let mejorFranja: MapaHoras["mejorFranja"] = null;
  if (ventas >= 10) {
    for (let i = 0; i + 3 <= HORAS_MAPA.length; i++) {
      const v = porHora.slice(i, i + 3).reduce((a, x) => a + x.ventas, 0);
      const l = porHora.slice(i, i + 3).reduce((a, x) => a + x.llamadas, 0);
      const pv = pct(v, ventas) ?? 0;
      if (!mejorFranja || pv > mejorFranja.pctVentas) mejorFranja = { desde: HORAS_MAPA[i], hasta: HORAS_MAPA[i] + 3, pctVentas: pv, pctLlamadas: pct(l, llamadas) ?? 0 };
    }
  }
  return { celdas, ventas, llamadas, mejorFranja };
}

export interface CeldaOrigen { vinieron: number; ventas: number; pct: number | null }
export interface MapaOrigen {
  fuentes: string[];
  filas: { miembro: MiembroEquipo; celdas: CeldaOrigen[] }[];
  /* El cierre de cada fuente con todo el equipo, y el promedio. */
  porFuente: CeldaOrigen[];
  promedio: number | null;
}

export const SIN_FUENTE = "Sin dato";
const MAX_FUENTES = 5;

/** El % de cierre de cada closer según de dónde vino la persona (la Fuente del CRM: fuenteDeUtm), en el tramo. */
export function mapaDeOrigen(e: EstadoApp, t: Tramo, closers: readonly MiembroEquipo[], ahora = Date.now(), filtro: FiltroKpi = {}): MapaOrigen {
  const b = baseDe(e, ahora);
  const a = alcanceDe(e, filtro);
  const filas = filasDe(b, a).filter((f) => enDias(f.dia, t) && valida(f) && vino(f));
  const fuente = (f: FilaTabla) => f.fuente || SIN_FUENTE;
  const cuenta = new Map<string, number>();
  for (const f of filas) cuenta.set(fuente(f), (cuenta.get(fuente(f)) ?? 0) + 1);
  /* Las cinco que más llamadas tuvieron; «Sin dato» al final si entra. */
  const fuentes = [...cuenta].sort((a, b2) => (a[0] === SIN_FUENTE ? 1 : 0) - (b2[0] === SIN_FUENTE ? 1 : 0) || b2[1] - a[1] || a[0].localeCompare(b2[0], "es"))
    .slice(0, MAX_FUENTES).map(([x]) => x);
  const celda = (xs: FilaTabla[]): CeldaOrigen => {
    const ventas = xs.filter(a.cierreMentoria).length;
    return { vinieron: xs.length, ventas, pct: pct(ventas, xs.length) };
  };
  return {
    fuentes,
    filas: closers.map((m) => {
      const suyas = filas.filter((f) => esDelCloser(f.sesion, m.nombre, e.equipo));
      return { miembro: m, celdas: fuentes.map((x) => celda(suyas.filter((f) => fuente(f) === x))) };
    }),
    porFuente: fuentes.map((x) => celda(filas.filter((f) => fuente(f) === x))),
    promedio: celda(filas).pct,
  };
}

/* ---------- De dónde vienen las ventas ---------- */

export interface VentasDeEmbudo { id: ID | null; nombre: string; ventas: number; facturado: number; cash: number }

/** Ventas, facturado y cash del tramo por estrategia (embudo), con las mismas cuentas del Dashboard filtrado por embudo. */
export function ventasPorEmbudo(e: EstadoApp, t: Tramo, ahora = Date.now()): VentasDeEmbudo[] {
  const b = baseDe(e, ahora);
  const v = (id: string, filtro: Corte["filtro"]) => {
    const d = b.defs.get(id);
    return d ? valorEn(d, new Contexto(e, { ...corteDe(t), filtro })) ?? 0 : 0;
  };
  const out: VentasDeEmbudo[] = e.embudos
    .map((em) => ({ id: em.id, nombre: em.nombre, ventas: v("v_n", { embudoId: em.id }), facturado: v("v_fact", { embudoId: em.id }), cash: v("c_cc", { embudoId: em.id }) }))
    .filter((x) => x.ventas > 0 || x.cash > 0);
  /* Lo que no tiene estrategia: el total menos lo atribuido. */
  const resto = {
    id: null, nombre: "Sin estrategia",
    ventas: v("v_n", {}) - out.reduce((a, x) => a + x.ventas, 0),
    facturado: r2(v("v_fact", {}) - out.reduce((a, x) => a + x.facturado, 0)),
    cash: r2(v("c_cc", {}) - out.reduce((a, x) => a + x.cash, 0)),
  };
  if (resto.ventas > 0 || resto.cash > 0.5) out.push(resto);
  return out.sort((x, y) => y.cash - x.cash || y.ventas - x.ventas);
}

/* ---------- Resells y mentoría ---------- */

export const RESULTADOS_MENTORIA = ["Caso de éxito", "No logró resultado", "No hizo la mentoría", "Sin cargar"] as const;
export type ResultadoMentoria = (typeof RESULTADOS_MENTORIA)[number];

export interface ResellsVivo {
  llamadas: number;
  cierres: number;
  pct: number | null;
  cash: number;
  mentoria: { resultado: ResultadoMentoria; llamadas: number; cierres: number; pct: number | null }[];
}

/** Los resells del tramo: llamadas y cierres de cada closer (cierreDeResells) sumados, su cash y cómo les fue en la mentoría
 *  a esas mismas llamadas (las que cuentan para el cierre: sin canceladas, no shows ni reagendadas). */
export function resellsVivo(e: EstadoApp, t: Tramo, closers: readonly MiembroEquipo[], ahora = Date.now()): ResellsVivo {
  const rango = rangoDe(t);
  const ventaIds = new Set<ID>();
  const llamadaIds = new Set<ID>();
  let llamadas = 0, cierres = 0;
  for (const m of closers) {
    const c = cierreDeResells(e, m, rango.desde.getTime(), rango.hasta.getTime(), { ahora });
    llamadas += c.llamadas;
    cierres += c.cierres;
    for (const v of c.detalle.ventas) ventaIds.add(v.ventaId);
    for (const x of c.detalle.llamadas) if (x.cuenta) llamadaIds.add(x.id);
  }
  const ventaPorId = new Map(e.ventas.map((v) => [v.id, v] as const));
  const cuotaPorId = new Map(e.cuotas.map((c) => [c.id, c] as const));
  const cash = r2(pagosDelMes(e, rango).filter((p) => ventaIds.has(cuotaPorId.get(p.cuotaId)?.ventaId ?? "")).reduce((a, p) => a + p.monto, 0));
  /* Quiénes compraron: la persona o la llamada de la venta, como la cuenta del cierre. */
  const vendidas = [...ventaIds].map((id) => ventaPorId.get(id)).filter((v): v is Venta => Boolean(v));
  const contactos = new Set(vendidas.map((v) => v.contactoId).filter(Boolean));
  const sesiones = new Set(vendidas.map((v) => v.sesionId).filter(Boolean));
  const compro = (r: Resell) => Boolean((r.contactoId && contactos.has(r.contactoId)) || (r.sesionId && sesiones.has(r.sesionId)));
  const suyas = (e.resells ?? []).filter((r) => llamadaIds.has(r.id));
  const mentoria = RESULTADOS_MENTORIA.map((resultado) => {
    const xs = suyas.filter((r) => (resultadoDelAlumno(r) || "Sin cargar") === resultado);
    const n = xs.filter(compro).length;
    return { resultado, llamadas: xs.length, cierres: n, pct: pct(n, xs.length) };
  }).filter((x) => x.llamadas > 0);
  return { llamadas, cierres, pct: pct(cierres, llamadas), cash, mentoria };
}

/** El día de hoy en Argentina. */
export const hoyVivo = (ahora = Date.now()): string => diaDeNegocio(new Date(ahora).toISOString());
