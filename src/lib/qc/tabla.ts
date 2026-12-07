/* El CRM de llamadas analizadas (07/12): cada llamada con QC como una fila, con las columnas filtrables «como en Excel»
   (lib/tabla-filtros.ts) y la búsqueda tolerante del CRM. Lógica pura: sin React. */

import { diaDeNegocio } from "@/lib/dia-negocio";
import { VACIAS } from "@/lib/crm-tabla";
import type { ColumnasDe, OrdenDe } from "@/lib/tabla-filtros";
import { buscarPersonas } from "@/lib/texto-parecido";
import { COLUMNA_NOTA, ETAPAS_QC, type EtapaQc, type QcLlamada } from "./prompt";

export interface FilaQc {
  id: string;
  q: QcLlamada;
  dia: string;
  /* Lo que cargó el closer en la llamada (sesiones.estadoLlamada). */
  cargado: string;
  coincide: "Coincide" | "No coincide" | "Sin cargar" | "Sin dato";
  peorObjecion: string;
  categorias: string[];
}

export const TEXTO_ESTADO: Record<QcLlamada["estado"], string> = {
  listo: "Analizada", omitida: "No se analizó", error: "Falló", analizando: "Analizando", pendiente: "En cola",
};

function peor(q: QcLlamada): string {
  const o = q.objeciones.find((x) => x.resuelta === "no") ?? q.objeciones.find((x) => x.resuelta === "parcial");
  return o?.categoria ?? "";
}

export function filasQc(lista: readonly QcLlamada[], cargadoDe: (sesionId: string) => string | undefined): FilaQc[] {
  return lista.map((q) => {
    const cargado = (q.sesionId && cargadoDe(q.sesionId)) || "";
    const coincide = !q.resultadoSugerido || q.estado !== "listo" ? "Sin dato" : !cargado ? "Sin cargar" : cargado === q.resultadoSugerido ? "Coincide" : "No coincide";
    return {
      id: q.id, q, dia: diaDeNegocio(q.fecha), cargado, coincide,
      peorObjecion: peor(q), categorias: [...new Set(q.objeciones.map((o) => o.categoria))],
    };
  });
}

/* Una nota como valor de filtro: «7», o vacía. Ordena por el número; sin nota queda primera de menor a mayor y última de mayor a menor. */
const textoNotaFiltro = (n: number | null | undefined) => (typeof n === "number" ? String(Math.round(n)) : VACIAS);
const ordenNota = (n: number | null | undefined) => (typeof n === "number" ? n : -1);

const columnaNota = (clave: string, titulo: string, de: (q: QcLlamada) => number | null | undefined) => ({
  clave, titulo, numerica: true,
  valores: (f: FilaQc) => [textoNotaFiltro(de(f.q))],
  orden: (f: FilaQc) => ordenNota(de(f.q)),
});

const etapas = Object.fromEntries(ETAPAS_QC.map((et) => {
  const clave = `n-${et.id}`;
  return [clave, columnaNota(clave, et.titulo, (q) => q[COLUMNA_NOTA[et.id as EtapaQc]] as number | null)];
}));

export const COLUMNAS_QC: ColumnasDe<FilaQc> = {
  fecha: { clave: "fecha", titulo: "Fecha", fecha: true, valores: (f) => [f.dia || VACIAS], orden: (f) => f.q.fecha ?? "" },
  prospecto: { clave: "prospecto", titulo: "Prospecto", valores: (f) => [f.q.prospecto || VACIAS], orden: (f) => (f.q.prospecto ?? "").toLowerCase() },
  closer: { clave: "closer", titulo: "Closer", valores: (f) => [f.q.closer || VACIAS] },
  nota: columnaNota("nota", "Nota", (q) => q.notaGeneral),
  ...etapas,
  segun: { clave: "segun", titulo: "Según la llamada", valores: (f) => [f.q.resultadoSugerido || VACIAS] },
  cargado: { clave: "cargado", titulo: "En el CRM", valores: (f) => [f.cargado || VACIAS] },
  coincide: { clave: "coincide", titulo: "¿Coincide?", valores: (f) => [f.coincide] },
  peor: { clave: "peor", titulo: "Peor objeción", valores: (f) => [f.peorObjecion || VACIAS] },
  objeciones: {
    clave: "objeciones", titulo: "Objeciones", valores: (f) => (f.categorias.length ? f.categorias : [VACIAS]),
    orden: (f) => f.q.objeciones.length, texto: (f) => f.q.objeciones.map((o) => `${o.categoria} ${o.cita}`).join(" · "),
  },
  duracion: { clave: "duracion", titulo: "Duración", numerica: true, valores: (f) => [f.q.duracionMin ? String(f.q.duracionMin) : VACIAS], orden: (f) => f.q.duracionMin ?? 0 },
  estado: { clave: "estado", titulo: "Estado", valores: (f) => [TEXTO_ESTADO[f.q.estado] ?? f.q.estado] },
};

export const ORDEN_QC_POR_DEFECTO: OrdenDe[] = [{ clave: "fecha", desc: true }];

/* Por defecto se ven las de uso diario; las etapas sueltas y el resto se suman desde «Columnas». */
export const COLUMNAS_QC_POR_DEFECTO = ["fecha", "prospecto", "closer", "nota", "etapas", "segun", "cargado", "peor", "duracion"];

/** La búsqueda tolerante del CRM (nombre con o sin tildes, palabras sueltas, parecidos) sobre prospecto, closer y lo que dijo. */
export function buscarQc(filas: readonly FilaQc[], q: string) {
  return buscarPersonas(
    filas, q,
    (f) => [f.q.prospecto, f.q.closer, f.q.resultadoSugerido, f.cargado, f.q.resumen, ...f.q.objeciones.map((o) => o.cita), ...f.q.frasesNoCompra.map((x) => x.cita)],
    (f) => [f.q.prospecto, f.q.closer],
  );
}

export function csvQc(filas: readonly FilaQc[]): { cabecera: string[]; filas: (string | number | null)[][] } {
  return {
    cabecera: ["Fecha", "Prospecto", "Closer", "Nota", ...ETAPAS_QC.map((e) => e.titulo), "Según la llamada", "En el CRM", "Peor objeción", "Objeciones", "Duración (min)", "Estado", "Resumen"],
    filas: filas.map((f) => [
      f.dia, f.q.prospecto ?? "", f.q.closer ?? "", f.q.notaGeneral ?? null,
      ...ETAPAS_QC.map((e) => (f.q[COLUMNA_NOTA[e.id]] as number | null) ?? null),
      f.q.resultadoSugerido ?? "", f.cargado, f.peorObjecion, f.categorias.join(", "), f.q.duracionMin ?? null, TEXTO_ESTADO[f.q.estado] ?? f.q.estado, f.q.resumen ?? "",
    ]),
  };
}
