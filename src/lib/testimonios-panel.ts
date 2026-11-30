import { sinTildes } from "./crm";
import { faltaDelTestimonio, followUpDelTestimonio, testimonioAgendado, testimonioDeBaja, testimonioNormal, testimonioNoSeGraba } from "./clientes-cs";
import type { Alumno, Testimonio } from "./types";

/* ==================================================================
   «Testimonios» en Mi panel de Customer Success (Lili, 10/11): una lista con TODOS los testimonios, los que ya se grabaron y los
   que no, con su estado y filtros. La lista «Testimonios» de «Para hoy» (lib/panel-servicio.ts) sólo trae lo que pide acción (falta
   agendar la grabación o falta el link): lo grabado y con su video quedaba fuera y no había dónde verlo todo junto. Es la misma
   fuente que la tabla de Alumnos → Testimonios (lib/clientes-cs.ts), contada en pocos estados que se leen de un vistazo.
   ================================================================== */

export type EstadoTestimonio = "con-link" | "sin-link" | "agendado" | "por-agendar" | "no-quiere" | "no-se-concreto" | "de-baja";
/* «incompletos»: grabados a los que les falta algo (faltaDelTestimonio): son la tarea pendiente de Lili. */
export type FiltroTestimonios = "todos" | "incompletos" | EstadoTestimonio;

export const ESTADOS_TESTIMONIO: { id: EstadoTestimonio; chip: string; pastilla: string; ayuda: string; tono: "ok" | "aviso" | "info" | "malo" | "neutra" }[] = [
  { id: "con-link", chip: "Grabados con link", pastilla: "Grabado", tono: "ok", ayuda: "Ya se grabó y el video tiene su link." },
  { id: "sin-link", chip: "Falta el link", pastilla: "Falta el link", tono: "aviso", ayuda: "Ya se grabó (o el video está subido) y todavía no se cargó el link." },
  { id: "agendado", chip: "Agendados", pastilla: "Agendado", tono: "info", ayuda: "La llamada de grabación está agendada y todavía no llegó." },
  { id: "por-agendar", chip: "Por agendar", pastilla: "Por agendar", tono: "aviso", ayuda: "Falta agendar la llamada de grabación." },
  { id: "no-quiere", chip: "No quieren grabar", pastilla: "No quiere grabar", tono: "malo", ayuda: "Dijeron que no: no se les insiste." },
  { id: "no-se-concreto", chip: "No se concretaron", pastilla: "No se concretó", tono: "neutra", ayuda: "La llamada de grabación no se hizo y no se va a hacer (no es que no quieran): no queda nada por agendar." },
  { id: "de-baja", chip: "Dados de baja", pastilla: "Dado de baja", tono: "neutra", ayuda: "No se grabó y el alumno está dado de baja (Outboarding): no queda nada por agendar. Si vuelve al programa, pasa solo a «Por agendar»." },
];

/** En qué está un testimonio. El link manda (si hay link, está grabado); después, que no quiere; después, la fecha de la grabación. El que
    quedó sin agendar de un alumno dado de baja ya no se graba (Lili, 30/11). */
export function estadoDelTestimonio(t: Pick<Testimonio, "link" | "followUp" | "estadoVideo" | "fechaGrabacion">, hoy: string, alumnoDeBaja = false): EstadoTestimonio {
  if ((t.link ?? "").trim()) return "con-link";
  const noSeGraba = testimonioNoSeGraba(t.followUp, t.estadoVideo);
  if (noSeGraba) return noSeGraba.motivo;
  /* Cualquier estado de video dice que se grabó, también los del Airtable («Carpeta Ed + portada», en edición). */
  if ((t.estadoVideo ?? "").trim()) return "sin-link";
  const fecha = (t.fechaGrabacion ?? "").slice(0, 10);
  if (fecha) return fecha <= hoy ? "sin-link" : "agendado";
  if (testimonioAgendado(t.followUp)) return "agendado";
  return testimonioDeBaja(t, alumnoDeBaja) ? "de-baja" : "por-agendar";
}

export interface FilaTestimonioPanel {
  id: string;
  alumnoId: string;
  /* Vacío si el alumno ya no existe. */
  nombre: string;
  estado: EstadoTestimonio;
  fecha: string | null;
  conQuien: string;
  link: string;
  followUp: string;
  /* El resultado del resell después del testimonio, tal cual está cargado («» si falta). */
  resell: string;
  previa: boolean;
  actual: boolean;
  /* Lo que le falta para estar completo, en palabras (vacío: completo o todavía no toca). */
  falta: string[];
  creadoEn: string;
}

/** Todos los testimonios, uno por fila, con el nombre del alumno. */
export function filasDeTestimonios(
  testimonios: readonly Partial<Testimonio>[] | undefined, alumnos: readonly Pick<Alumno, "id" | "nombre">[], hoy: string,
  /* Los alumnos dados de baja de verdad (lib/situacion-alumno.ts). */
  deBaja: ReadonlySet<string>,
): FilaTestimonioPanel[] {
  const nombres = new Map(alumnos.map((a) => [a.id, a.nombre] as const));
  return (testimonios ?? []).filter((t) => t.id && t.alumnoId).map((t0) => {
    const t = testimonioNormal(t0 as Pick<Testimonio, "id" | "alumnoId"> & Partial<Testimonio>);
    return {
      id: t.id, alumnoId: t.alumnoId, nombre: (nombres.get(t.alumnoId) ?? "").trim(), estado: estadoDelTestimonio(t, hoy, deBaja.has(t.alumnoId)),
      fecha: t.fechaGrabacion, conQuien: t.conQuien, link: t.link, followUp: followUpDelTestimonio(t, deBaja.has(t.alumnoId)), resell: t.resell,
      previa: Boolean(t.situacionPrevia.trim()), actual: Boolean(t.situacionActual.trim()), falta: faltaDelTestimonio(t, hoy), creadoEn: t.creadoEn,
    };
  });
}

/** Cuántos hay en cada estado y en total. */
export function resumenDeTestimonios(filas: readonly FilaTestimonioPanel[]): { total: number; porEstado: Record<EstadoTestimonio, number> } {
  const porEstado: Record<EstadoTestimonio, number> = { "con-link": 0, "sin-link": 0, agendado: 0, "por-agendar": 0, "no-quiere": 0, "no-se-concreto": 0, "de-baja": 0 };
  for (const f of filas) porEstado[f.estado] += 1;
  return { total: filas.length, porEstado };
}

/** Cuántos están incompletos (la tarea pendiente de Customer Success). */
export const cuantosIncompletos = (filas: readonly FilaTestimonioPanel[]): number => filas.filter((f) => f.falta.length > 0).length;

/** Lo que se ve en la lista: el filtro elegido y lo que se busca (por alumno). Arriba lo más reciente o lo que viene; sin fecha, al final. */
export function listaDeTestimonios(filas: readonly FilaTestimonioPanel[], filtro: FiltroTestimonios, buscar: string): FilaTestimonioPanel[] {
  const q = sinTildes(buscar).trim();
  return filas
    .filter((f) => (filtro === "todos" || (filtro === "incompletos" ? f.falta.length > 0 : f.estado === filtro)) && (!q || sinTildes(f.nombre).includes(q)))
    .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? "") || b.creadoEn.localeCompare(a.creadoEn) || a.nombre.localeCompare(b.nombre, "es"));
}
