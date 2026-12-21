/* El historial del seguimiento de un alumno (Liliana, 21/12).

   «Las modificaciones que voy realizando en el campo Follow Up cada vez que me comunico con un alumno no quedan registradas…
   el campo se actualiza y muestra el último estado seleccionado, pero no queda registrado el anterior.»

   La raíz: el Follow Up era un solo casillero que cada cambio pisaba. Ahora cada cambio es un paso en `seguimiento_historial`
   (supabase/historial-follow-up.sql), con cómo estaba, cómo quedó, quién, cuándo, las recomendaciones que se le dieron y el
   comentario. Lo escriben dos:
   - la app, cuando alguien registra un seguimiento o cambia el Follow Up (store → guardarSeguimiento / registrarSeguimiento);
   - la base, con un disparador, cuando el Follow Up cambia por cualquier otro lado (un import, el servidor, otra pantalla que
     se escriba mañana). Si la app ya lo anotó, el disparador no lo repite.
   Así ningún cambio queda sin historia, venga de donde venga.

   Todo acá es puro (sin React ni base) para poder probarlo. */

import type { ID, PasoSeguimiento } from "./types";

/* Al leer no se toca el texto (lo guardado se devuelve tal cual: recargar es la identidad); se limpia al crear el paso. */
const texto = (x: unknown): string => (typeof x === "string" ? x : "");
const textoONulo = (x: unknown): string | null => (typeof x === "string" ? x : null);

function listaDeTextos(x: unknown): string[] {
  let v = x;
  if (typeof v === "string" && v.trim().startsWith("[")) { try { v = JSON.parse(v); } catch { v = []; } }
  /* Un text[] de Postgres que llega como «{a,b}» (una lectura cruda). */
  if (typeof v === "string" && v.startsWith("{") && v.endsWith("}")) v = v.slice(1, -1).split(",").map((s) => s.replace(/^"|"$/g, ""));
  if (!Array.isArray(v)) return [];
  return v.filter((s): s is string => typeof s === "string");
}

/** Las recomendaciones de un paso nuevo: sin espacios de más, sin vacías y sin repetir. */
function recomendacionesLimpias(lista: readonly string[]): string[] {
  const out: string[] = [];
  for (const s of lista) { const t = s.trim(); if (t && !out.includes(t)) out.push(t); }
  return out;
}

const ORIGENES = new Set<PasoSeguimiento["origen"]>(["app", "base", "actividad"]);

/** Un paso como llega de la base o de una copia vieja, completo y sin `undefined`. */
export function pasoNormal(x: Partial<PasoSeguimiento> & { id: ID; alumnoId: ID }): PasoSeguimiento {
  return {
    id: x.id,
    alumnoId: x.alumnoId,
    en: texto(x.en) || new Date(0).toISOString(),
    autor: texto(x.autor),
    followUpAntes: textoONulo(x.followUpAntes),
    followUp: textoONulo(x.followUp),
    recomendaciones: listaDeTextos(x.recomendaciones),
    comentario: texto(x.comentario),
    comentarioId: textoONulo(x.comentarioId),
    origen: ORIGENES.has(x.origen as PasoSeguimiento["origen"]) ? (x.origen as PasoSeguimiento["origen"]) : "app",
  };
}

const igual = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim() === (b ?? "").trim();

/** Si el paso cambió el Follow Up (si no, sólo dejó recomendaciones o un comentario). */
export const cambioElFollowUp = (p: Pick<PasoSeguimiento, "followUpAntes" | "followUp">) => !igual(p.followUpAntes, p.followUp);

/** Si hay algo que anotar: cambió el Follow Up, o hay recomendaciones o comentario. */
export function hayQueAnotar(antes: string | null | undefined, despues: string | null | undefined, recomendaciones: readonly string[] = [], comentario = ""): boolean {
  return !igual(antes, despues) || recomendaciones.some((r) => r.trim()) || Boolean(comentario.trim());
}

let contador = 0;
/** Un id que no se repite aunque se anoten dos en el mismo milisegundo. */
export function idDePaso(ahora = Date.now()): ID {
  contador = (contador + 1) % 1296;
  return `sh_${ahora.toString(36)}${contador.toString(36).padStart(2, "0")}${Math.random().toString(36).slice(2, 7)}`;
}

/** El paso que deja un cambio hecho en la app. */
export function pasoDeCambio(d: {
  alumnoId: ID; antes: string | null | undefined; despues: string | null | undefined; autor: string; en?: string;
  recomendaciones?: readonly string[]; comentario?: string; comentarioId?: ID | null; id?: ID;
}): PasoSeguimiento {
  return pasoNormal({
    id: d.id ?? idDePaso(),
    alumnoId: d.alumnoId,
    en: d.en ?? new Date().toISOString(),
    autor: d.autor.trim(),
    followUpAntes: (d.antes ?? "").trim(),
    followUp: (d.despues ?? "").trim(),
    recomendaciones: recomendacionesLimpias(d.recomendaciones ?? []),
    comentario: (d.comentario ?? "").trim(),
    comentarioId: d.comentarioId ?? null,
    origen: "app",
  });
}

/* ---------- Lo que se muestra en la ficha: los pasos y los comentarios del chat, en una sola línea de tiempo ---------- */

export type RenglonHistorial<C> =
  | { tipo: "paso"; en: string; paso: PasoSeguimiento; nota: C | null }
  | { tipo: "nota"; en: string; nota: C };

/** Los pasos del alumno y los comentarios de seguimiento del chat (lib/nota-de-charla.ts → comentariosDeSeguimiento), del más
 *  nuevo al más viejo. Un comentario que se escribió al registrar un paso va adentro de ese paso: no sale dos veces. */
export function historialDelAlumno<C extends { id: ID; creadoEn: string }>(
  alumnoId: ID, pasos: readonly PasoSeguimiento[], notas: readonly C[],
): RenglonHistorial<C>[] {
  const propios = pasos.filter((p) => p.alumnoId === alumnoId);
  const porId = new Map(notas.map((n) => [n.id, n] as const));
  const usadas = new Set<ID>();
  const out: RenglonHistorial<C>[] = propios.map((p) => {
    const nota = p.comentarioId ? porId.get(p.comentarioId) ?? null : null;
    if (nota) usadas.add(nota.id);
    return { tipo: "paso", en: p.en, paso: p, nota };
  });
  for (const n of notas) if (!usadas.has(n.id)) out.push({ tipo: "nota", en: n.creadoEn, nota: n });
  return out.sort((a, b) => b.en.localeCompare(a.en));
}

export interface RecomendacionDada { texto: string; veces: number; ultima: string }

/** Qué se le recomendó alguna vez, con cuántas veces y la última, de la más reciente a la más vieja. */
export function recomendacionesDadas(alumnoId: ID, pasos: readonly PasoSeguimiento[]): RecomendacionDada[] {
  const m = new Map<string, RecomendacionDada>();
  for (const p of pasos) {
    if (p.alumnoId !== alumnoId) continue;
    for (const r of p.recomendaciones) {
      const x = m.get(r);
      if (!x) m.set(r, { texto: r, veces: 1, ultima: p.en });
      else { x.veces += 1; if (p.en > x.ultima) x.ultima = p.en; }
    }
  }
  return [...m.values()].sort((a, b) => b.ultima.localeCompare(a.ultima));
}

/** Los Follow Up por los que pasó, del primero al último (sin repetir seguidos): «No contesta → Take Home Challenge → …». */
export function recorridoDelFollowUp(alumnoId: ID, pasos: readonly PasoSeguimiento[]): string[] {
  const out: string[] = [];
  const propios = pasos.filter((p) => p.alumnoId === alumnoId && cambioElFollowUp(p)).sort((a, b) => a.en.localeCompare(b.en));
  for (const p of propios) {
    if (out.length === 0 && p.followUpAntes?.trim()) out.push(p.followUpAntes.trim());
    const v = (p.followUp ?? "").trim();
    if (v && out[out.length - 1] !== v) out.push(v);
  }
  return out;
}
