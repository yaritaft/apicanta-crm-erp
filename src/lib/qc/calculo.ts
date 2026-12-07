/* Las cuentas del QC de llamadas (07/12): promedios por closer y por etapa, la matriz de objeciones, el top de objeciones y la
   tendencia. Funciones puras: la hoja global y las pruebas usan las mismas. */

import { CATEGORIAS_OBJECION, COLUMNA_NOTA, ETAPAS_QC, type CategoriaObjecion, type EtapaQc, type QcLlamada } from "./prompt";

/* Por debajo de esto, un promedio es anécdota: se muestra, pero tenue y con el aviso. */
export const MIN_LLAMADAS = 3;

export const RESULTADOS_DE_COMPRA = new Set(["Compra Full", "Compra Cuotas", "Reserva", "Compra Downsell"]);

const prom = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const notas = (lista: QcLlamada[], k: keyof QcLlamada) =>
  lista.map((q) => q[k]).filter((n): n is number => typeof n === "number" && Number.isFinite(n));

export interface FilaCloser {
  closer: string;
  n: number;
  notaGeneral: number | null;
  etapas: Record<EtapaQc, number | null>;
  /* En cuántas la transcripción muestra compra o reserva. */
  compras: number;
  objeciones: number;
  resueltas: number;          // "si"
  parciales: number;
  conMarco: number;
  habloCloserPct: number | null;
  tendencia: number | null;   // nota de la mitad nueva menos la de la mitad vieja
}

export function filasPorCloser(lista: QcLlamada[]): FilaCloser[] {
  const listas = new Map<string, QcLlamada[]>();
  for (const q of lista) {
    if (q.estado !== "listo") continue;
    const c = q.closer || "Sin closer";
    listas.set(c, [...(listas.get(c) ?? []), q]);
  }
  return [...listas.entries()].map(([closer, qs]) => {
    const etapas = Object.fromEntries(ETAPAS_QC.map((e) => [e.id, prom(notas(qs, COLUMNA_NOTA[e.id]))])) as Record<EtapaQc, number | null>;
    const objs = qs.flatMap((q) => q.objeciones ?? []);
    const orden = [...qs].sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? ""));
    const mitad = Math.floor(orden.length / 2);
    const vieja = prom(notas(orden.slice(0, mitad), "notaGeneral"));
    const nueva = prom(notas(orden.slice(mitad), "notaGeneral"));
    return {
      closer, n: qs.length,
      notaGeneral: prom(notas(qs, "notaGeneral")),
      etapas,
      compras: qs.filter((q) => RESULTADOS_DE_COMPRA.has(q.resultadoSugerido ?? "")).length,
      objeciones: objs.length,
      resueltas: objs.filter((o) => o.resuelta === "si").length,
      parciales: objs.filter((o) => o.resuelta === "parcial").length,
      conMarco: objs.filter((o) => o.siguioMarco).length,
      habloCloserPct: prom(notas(qs, "habloCloserPct")),
      tendencia: orden.length >= 4 && vieja !== null && nueva !== null ? nueva - vieja : null,
    };
  }).sort((a, b) => (b.notaGeneral ?? -1) - (a.notaGeneral ?? -1) || b.n - a.n);
}

/* El promedio del equipo por etapa: la fila de abajo del mapa de calor. */
export function filaEquipo(lista: QcLlamada[]): FilaCloser {
  const listos = lista.filter((q) => q.estado === "listo");
  const r = filasPorCloser(listos.map((q) => ({ ...q, closer: "Equipo" })))[0];
  return r ?? { closer: "Equipo", n: 0, notaGeneral: null, etapas: Object.fromEntries(ETAPAS_QC.map((e) => [e.id, null])) as Record<EtapaQc, null>, compras: 0, objeciones: 0, resueltas: 0, parciales: 0, conMarco: 0, habloCloserPct: null, tendencia: null };
}

export interface CeldaObjecion {
  total: number;
  resueltas: number;
  parciales: number;
  /* Resolución: resuelta = 1, parcial = 0,5. null sin objeciones. */
  resolucion: number | null;
}

/* Matriz closer × categoría de objeción. */
export function matrizObjeciones(lista: QcLlamada[]): { closers: string[]; celdas: Map<string, CeldaObjecion>; totales: Record<CategoriaObjecion, CeldaObjecion> } {
  const celdas = new Map<string, CeldaObjecion>();
  const totales = Object.fromEntries(CATEGORIAS_OBJECION.map((c) => [c, { total: 0, resueltas: 0, parciales: 0, resolucion: null }])) as Record<CategoriaObjecion, CeldaObjecion>;
  const closers = new Set<string>();
  for (const q of lista) {
    if (q.estado !== "listo") continue;
    const c = q.closer || "Sin closer";
    closers.add(c);
    for (const o of q.objeciones ?? []) {
      if (!CATEGORIAS_OBJECION.includes(o.categoria)) continue;
      const k = `${c}|${o.categoria}`;
      const x = celdas.get(k) ?? { total: 0, resueltas: 0, parciales: 0, resolucion: null };
      for (const y of [x, totales[o.categoria]]) {
        y.total++;
        if (o.resuelta === "si") y.resueltas++;
        if (o.resuelta === "parcial") y.parciales++;
      }
      celdas.set(k, x);
    }
  }
  const cerrar = (x: CeldaObjecion) => { x.resolucion = x.total ? (x.resueltas + x.parciales * 0.5) / x.total : null; };
  celdas.forEach(cerrar);
  Object.values(totales).forEach(cerrar);
  return { closers: [...closers].sort((a, b) => a.localeCompare(b, "es")), celdas, totales };
}

export interface ObjecionTop {
  categoria: CategoriaObjecion;
  total: number;
  pct: number;              // del total de objeciones
  resolucion: number | null;
  /* Las citas textuales más recientes, para leer cómo la dicen. */
  citas: { cita: string; closer: string; resuelta: string; qcId: string; minuto: string }[];
}

export function topObjeciones(lista: QcLlamada[], cuantas = 5): ObjecionTop[] {
  const { totales } = matrizObjeciones(lista);
  const total = Object.values(totales).reduce((a, x) => a + x.total, 0);
  const ordenada = [...lista].filter((q) => q.estado === "listo").sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  return CATEGORIAS_OBJECION
    .map((categoria) => ({
      categoria,
      total: totales[categoria].total,
      pct: total ? totales[categoria].total / total : 0,
      resolucion: totales[categoria].resolucion,
      citas: ordenada.flatMap((q) => (q.objeciones ?? []).filter((o) => o.categoria === categoria).map((o) => ({ cita: o.cita, closer: q.closer ?? "", resuelta: o.resuelta, qcId: q.id, minuto: o.minuto })))
        /* La misma frase dicha por dos prospectos se muestra una vez: dos renglones iguales no enseñan nada. */
        .filter((c, i, xs) => c.cita && xs.findIndex((y) => y.cita.trim().toLowerCase() === c.cita.trim().toLowerCase()) === i).slice(0, 4),
    }))
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, cuantas);
}

/* Las frases de los que no compraron, agrupadas por tema (para contenido). */
export function frasesNoCompra(lista: QcLlamada[], cuantas = 12) {
  return lista
    .filter((q) => q.estado === "listo" && !RESULTADOS_DE_COMPRA.has(q.resultadoSugerido ?? ""))
    .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""))
    .flatMap((q) => (q.frasesNoCompra ?? []).map((f) => ({ ...f, closer: q.closer ?? "", prospecto: q.prospecto ?? "", qcId: q.id })))
    .slice(0, cuantas);
}

/* La nota del equipo semana por semana (lunes a domingo, hora de Argentina). */
export function tendenciaSemanal(lista: QcLlamada[]): { semana: string; nota: number; n: number }[] {
  const porSemana = new Map<string, number[]>();
  for (const q of lista) {
    if (q.estado !== "listo" || typeof q.notaGeneral !== "number" || !q.fecha) continue;
    const d = new Date(new Date(q.fecha).getTime() - 3 * 3600_000);
    const dia = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dia);
    const k = d.toISOString().slice(0, 10);
    porSemana.set(k, [...(porSemana.get(k) ?? []), q.notaGeneral]);
  }
  return [...porSemana.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([semana, xs]) => ({ semana, nota: prom(xs)!, n: xs.length }));
}

/* La etapa más floja del equipo: el titular de la hoja. */
export function etapaMasFloja(eq: FilaCloser): { etapa: EtapaQc; nota: number } | null {
  let peor: { etapa: EtapaQc; nota: number } | null = null;
  for (const e of ETAPAS_QC) {
    const n = eq.etapas[e.id];
    if (n !== null && (!peor || n < peor.nota)) peor = { etapa: e.id, nota: n };
  }
  return peor;
}
