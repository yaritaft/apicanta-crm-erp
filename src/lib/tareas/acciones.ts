/* ==================================================================
   Las acciones de proyectos y tareas sobre el store local-first.
   Las reglas que no dependen de quién escribe (historial, avisos,
   cerrar subtareas, «ya podés arrancar») las hace la base con sus
   disparadores (supabase/proyectos.sql): así valen igual desde la app,
   desde Julieta o desde Slack. Acá se repite en memoria sólo lo que la
   pantalla tiene que ver al instante.
   A la base va sólo lo que cambió (update), nunca la fila entera: otra
   pestaña o Julieta pueden estar tocando la misma tarea.
   ================================================================== */
import { nucleo, nuevoId } from "@/lib/store";
import type { Adjunto, EstadoApp, ID } from "@/lib/types";
import { hoyDelNegocio } from "@/lib/seguimiento";
import { limpiarRecurrencia, siguienteVuelta, type RecurrenciaGuardada } from "./recurrencia";
import {
  armarDesdePlantilla, diasEntre, slugDe, sumarDiasA, tareaNueva, TOPE_RESPONSABLES,
  type ComentarioTarea, type Objetivo, type Plantilla, type Proyecto, type Tarea,
} from "./tipos";

const { snapshot, guardar, empujar, llegoDeLaBase } = nucleo;
const ahora = () => new Date().toISOString();
const tareasDe = (e: EstadoApp) => e.tareas ?? [];

/* Las tablas y su colección en memoria (tarea_comentarios no se llama igual). */
const COLECCION = {
  proyectos: "proyectos", tareas: "tareas", tarea_comentarios: "tareaComentarios",
  objetivos: "objetivos", plantillas: "plantillas",
} as const;
export type TablaDeTareas = keyof typeof COLECCION;

/** Lo que cambia de verdad: sin esto, reabrir el panel y guardar mandaba la fila entera. */
function diferencias<T extends object>(antes: T, cambios: Partial<T>): Partial<T> {
  const fuera: Partial<T> = {};
  for (const [k, v] of Object.entries(cambios) as [keyof T, T[keyof T]][]) {
    if (JSON.stringify(antes[k] ?? null) !== JSON.stringify(v ?? null)) fuera[k] = v;
  }
  return fuera;
}

/* La regla de la tarea RECURRENTE, la misma de Blue OS (app/proyectos/tareas-actions.ts):
   no se vuelve a crear; al completarse, la MISMA tarea mueve su fecha a la vuelta siguiente
   y vuelve a «sin iniciar», así conserva historial, comentarios y lugar. Decide el dato
   (tiene regla), no el tipo. La «personalizada» no avanza. */
function aplicarVuelta(antes: Tarea, patch: Partial<Tarea>): Partial<Tarea> {
  if (patch.estado !== "completada" || antes.estado === "completada") return patch;
  const regla = patch.recurrencia !== undefined
    ? (patch.recurrencia as RecurrenciaGuardada | null)
    : limpiarRecurrencia(antes.recurrencia, { conAncla: true });
  if (!regla || regla.regla === "personalizada") return patch;
  const desde = patch.fecha !== undefined ? patch.fecha : antes.fecha;
  const prox = siguienteVuelta(desde ?? null, regla, hoyDelNegocio());
  if (!prox) return patch;
  const fecha = prox.fecha.slice(0, 10);
  /* El inicio se corre lo mismo que la fecha: la tarea conserva su duración. */
  const corrimiento = desde ? diasEntre(desde.slice(0, 10), fecha) : null;
  return {
    ...patch, estado: "sin iniciar", fecha, recurrencia: prox.recurrencia,
    ...(antes.inicio && corrimiento ? { inicio: sumarDiasA(antes.inicio.slice(0, 10), corrimiento) } : {}),
  };
}

function normalizar(patch: Partial<Tarea>): Partial<Tarea> {
  const p = { ...patch };
  if (p.responsables) p.responsables = [...new Set(p.responsables)].slice(0, TOPE_RESPONSABLES);
  if (p.nombre !== undefined) p.nombre = p.nombre.trim() || "Sin nombre";
  /* inicio después de la fecha no existe: se corre el inicio. */
  return p;
}

export const accionesTareas = {
  /* ---------- tareas ---------- */
  crearTarea(proyectoId: ID, nombre: string, extra: Partial<Tarea> = {}, yo?: ID): Tarea {
    const e = snapshot();
    const t = tareaNueva(nuevoId("tar"), proyectoId, nombre, {
      creadoPor: yo ?? null, creadoEn: ahora(), actualizadoEn: ahora(),
      ...(yo && !extra.responsables ? { responsables: [yo] } : {}),
      ...normalizar(extra),
    });
    guardar({ ...e, tareas: [t, ...tareasDe(e)] });
    empujar({ tipo: "upsert", tabla: "tareas", filas: [t] });
    return t;
  },

  editarTarea(id: ID, cambios: Partial<Tarea>) {
    accionesTareas.editarTareas([id], cambios);
  },

  /** El mismo cambio en varias (el lote de la lista). Cada una calcula su propia vuelta. */
  editarTareas(ids: ID[], cambios: Partial<Tarea>) {
    const e = snapshot();
    const set = new Set(ids);
    const patches = new Map<ID, Partial<Tarea>>();
    let tareas = tareasDe(e).map((t) => {
      if (!set.has(t.id)) return t;
      const p = diferencias(t, aplicarVuelta(t, normalizar(cambios)));
      if (!Object.keys(p).length) return t;
      if (p.estado !== undefined) p.cerradaEn = p.estado === "completada" ? (t.cerradaEn ?? ahora()) : null;
      p.actualizadoEn = ahora();
      patches.set(t.id, p);
      return { ...t, ...p };
    });
    if (!patches.size) return;
    /* Completar cierra sus subtareas (la base hace lo mismo; acá para verlo ya). */
    const completadas = new Set([...patches].filter(([, p]) => p.estado === "completada").map(([id]) => id));
    if (completadas.size) {
      tareas = tareas.map((t) => (t.madreId && completadas.has(t.madreId) && t.estado !== "completada"
        ? { ...t, estado: "completada", cerradaEn: ahora() } : t));
    }
    guardar({ ...e, tareas });
    for (const [id, p] of patches) empujar({ tipo: "update", tabla: "tareas", ids: [id], cambios: p as Record<string, unknown> });
  },

  borrarTareas(ids: ID[]) {
    const e = snapshot();
    /* Con ellas se van sus subtareas (en la base, por la FK en cascada). */
    const fuera = new Set(ids);
    let crecio = true;
    while (crecio) {
      crecio = false;
      for (const t of tareasDe(e)) if (t.madreId && fuera.has(t.madreId) && !fuera.has(t.id)) { fuera.add(t.id); crecio = true; }
    }
    guardar({
      ...e,
      tareas: tareasDe(e).filter((t) => !fuera.has(t.id))
        .map((t) => (t.bloqueadaPor.some((b) => fuera.has(b)) ? { ...t, bloqueadaPor: t.bloqueadaPor.filter((b) => !fuera.has(b)) } : t)),
      tareaComentarios: (e.tareaComentarios ?? []).filter((c) => !fuera.has(c.tareaId)),
    });
    empujar({ tipo: "delete", tabla: "tareas", ids: ids.filter((id) => fuera.has(id)) });
    for (const t of tareasDe(e)) {
      if (!fuera.has(t.id) && t.bloqueadaPor.some((b) => fuera.has(b))) {
        empujar({ tipo: "update", tabla: "tareas", ids: [t.id], cambios: { bloqueadaPor: t.bloqueadaPor.filter((b) => !fuera.has(b)) } });
      }
    }
  },

  /** Las Prioridades de cada uno (arriba de Mis tareas): {miembroId: orden}. */
  fijar(id: ID, yo: ID, fijada: boolean) {
    const t = tareasDe(snapshot()).find((x) => x.id === id);
    if (!t) return;
    const fijadas = { ...t.fijadas };
    if (fijada) fijadas[yo] = Date.now(); else delete fijadas[yo];
    accionesTareas.editarTarea(id, { fijadas });
  },

  seguir(id: ID, yo: ID, sigue: boolean) {
    const t = tareasDe(snapshot()).find((x) => x.id === id);
    if (!t) return;
    const seguidores = sigue ? [...new Set([...t.seguidores, yo])] : t.seguidores.filter((s) => s !== yo);
    accionesTareas.editarTarea(id, { seguidores });
  },

  /* ---------- lo que propone Julieta ---------- */
  aprobar(ids: ID[]) {
    accionesTareas.editarTareas(ids, { porAprobar: false });
  },
  descartar(ids: ID[]) {
    accionesTareas.borrarTareas(ids);
  },

  /* ---------- archivos de la tarea (fuera de los comentarios) ---------- */
  adjuntar(tareaId: ID, nuevos: Adjunto[]) {
    const t = (snapshot().tareas ?? []).find((x) => x.id === tareaId);
    if (!t || nuevos.length === 0) return;
    accionesTareas.editarTarea(tareaId, { adjuntos: [...((t.adjuntos ?? []) as Adjunto[]), ...nuevos] });
  },
  sacarAdjunto(tareaId: ID, adjuntoId: ID) {
    const t = (snapshot().tareas ?? []).find((x) => x.id === tareaId);
    if (!t) return;
    accionesTareas.editarTarea(tareaId, { adjuntos: ((t.adjuntos ?? []) as Adjunto[]).filter((a) => a.id !== adjuntoId) });
  },

  /* ---------- comentarios ---------- */
  /** Un comentario con texto, archivos o una nota de voz (alcanza con uno de los tres). */
  comentar(tareaId: ID, texto: string, autor: { id?: ID | null; nombre: string; email?: string | null }, madreId?: ID | null, adjuntos: Adjunto[] = [], citaA?: ID | null): ComentarioTarea | null {
    const limpio = texto.trim();
    if (!limpio && adjuntos.length === 0) return null;
    const e = snapshot();
    const c: ComentarioTarea = {
      id: nuevoId("tco"), tareaId, madreId: madreId ?? null, autorId: autor.id ?? null, autor: autor.nombre,
      texto: limpio, adjuntos, creadoEn: ahora(), reacciones: [],
      ...(citaA ? { citaA } : {}), ...(autor.email ? { autorEmail: autor.email } : {}),
    };
    guardar({ ...e, tareaComentarios: [...(e.tareaComentarios ?? []), c] });
    empujar({ tipo: "upsert", tabla: "tarea_comentarios", filas: [c] });
    return c;
  },
  editarComentario(id: ID, texto: string) {
    const e = snapshot();
    const editadoEn = ahora();
    guardar({ ...e, tareaComentarios: (e.tareaComentarios ?? []).map((c) => (c.id === id ? { ...c, texto, editadoEn } : c)) });
    empujar({ tipo: "update", tabla: "tarea_comentarios", ids: [id], cambios: { texto, editadoEn } });
  },
  /** Pone o saca una reacción (una por persona y emoji), como en el chat de la ficha. Sólo cambia `reacciones`:
      cualquiera que ve la tarea puede reaccionar (supabase/tareas-chat.sql). */
  reaccionarComentario(id: ID, emoji: string, quien: string, email?: string | null) {
    const e = snapshot();
    const c = (e.tareaComentarios ?? []).find((x) => x.id === id);
    if (!c || !emoji) return;
    const esMia = (r: { emoji: string; quien: string; email?: string }) => r.emoji === emoji && (email ? r.email === email : !r.email && r.quien === quien);
    const antes = c.reacciones ?? [];
    const reacciones = antes.some(esMia) ? antes.filter((r) => !esMia(r)) : [...antes, { emoji, quien, ...(email ? { email } : {}) }];
    guardar({ ...e, tareaComentarios: (e.tareaComentarios ?? []).map((x) => (x.id === id ? { ...x, reacciones } : x)) });
    empujar({ tipo: "update", tabla: "tarea_comentarios", ids: [id], cambios: { reacciones } });
  },
  borrarComentario(id: ID) {
    const e = snapshot();
    guardar({ ...e, tareaComentarios: (e.tareaComentarios ?? []).filter((c) => c.id !== id && c.madreId !== id) });
    empujar({ tipo: "delete", tabla: "tarea_comentarios", ids: [id] });
  },

  /* ---------- proyectos ---------- */
  guardarProyecto(p: Proyecto) {
    const e = snapshot();
    const fila = { ...p, actualizadoEn: ahora(), creadoEn: p.creadoEn ?? ahora() };
    guardar({ ...e, proyectos: [...(e.proyectos ?? []).filter((x) => x.id !== p.id), fila] });
    empujar({ tipo: "upsert", tabla: "proyectos", filas: [fila] });
  },
  crearProyecto(nombre: string, extra: Partial<Proyecto> = {}): Proyecto {
    const e = snapshot();
    const p: Proyecto = {
      id: nuevoId("pry"), slug: slugDe(nombre, new Set((e.proyectos ?? []).map((x) => x.slug))), nombre: nombre.trim(),
      descripcion: "", color: "#7c5cff", icono: "folder", tipo: "proyecto", areas: [], miembros: [], estado: "activo",
      orden: (e.proyectos ?? []).length, ...extra,
    };
    accionesTareas.guardarProyecto(p);
    return p;
  },
  borrarProyecto(id: ID) {
    const e = snapshot();
    const tareas = tareasDe(e).filter((t) => t.proyectoId === id).map((t) => t.id);
    guardar({
      ...e,
      proyectos: (e.proyectos ?? []).filter((p) => p.id !== id),
      tareas: tareasDe(e).filter((t) => t.proyectoId !== id),
      tareaComentarios: (e.tareaComentarios ?? []).filter((c) => !tareas.includes(c.tareaId)),
      objetivos: (e.objetivos ?? []).filter((o) => o.proyectoId !== id),
    });
    empujar({ tipo: "delete", tabla: "proyectos", ids: [id] });
  },

  /** Un proyecto entero desde su SOP: «Webinar del 20/12» con todas sus tareas, fechas y dependencias. */
  crearDesdePlantilla(plantillaId: ID, nombre: string, fechaEvento: string, resolverResponsable: (r: string) => ID | undefined, yo?: ID) {
    const e = snapshot();
    const p = (e.plantillas ?? []).find((x) => x.id === plantillaId);
    if (!p) return null;
    const slug = slugDe(nombre, new Set((e.proyectos ?? []).map((x) => x.slug)));
    const armado = armarDesdePlantilla(p, nombre, fechaEvento, slug, nuevoId, resolverResponsable, yo);
    const proyecto = { ...armado.proyecto, orden: (e.proyectos ?? []).length, creadoEn: ahora(), actualizadoEn: ahora() };
    /* Las madres primero: la FK de madreId tiene que encontrarlas. */
    const tareas = [...armado.tareas].sort((a, b) => Number(Boolean(a.madreId)) - Number(Boolean(b.madreId)))
      .map((t) => ({ ...t, creadoEn: ahora(), actualizadoEn: ahora() }));
    guardar({ ...e, proyectos: [...(e.proyectos ?? []), proyecto], tareas: [...tareas, ...tareasDe(e)] });
    empujar({ tipo: "upsert", tabla: "proyectos", filas: [proyecto] });
    const madres = tareas.filter((t) => !t.madreId);
    const hijas = tareas.filter((t) => t.madreId);
    if (madres.length) empujar({ tipo: "upsert", tabla: "tareas", filas: madres });
    if (hijas.length) empujar({ tipo: "upsert", tabla: "tareas", filas: hijas });
    return proyecto;
  },

  /* ---------- objetivos y plantillas ---------- */
  guardarObjetivo(o: Objetivo) {
    const e = snapshot();
    const fila = { ...o, actualizadoEn: ahora(), creadoEn: o.creadoEn ?? ahora() };
    guardar({ ...e, objetivos: [...(e.objetivos ?? []).filter((x) => x.id !== o.id), fila] });
    empujar({ tipo: "upsert", tabla: "objetivos", filas: [fila] });
  },
  borrarObjetivo(id: ID) {
    const e = snapshot();
    guardar({
      ...e,
      objetivos: (e.objetivos ?? []).filter((o) => o.id !== id),
      tareas: tareasDe(e).map((t) => (t.objetivoId === id ? { ...t, objetivoId: null } : t)),
    });
    empujar({ tipo: "delete", tabla: "objetivos", ids: [id] });
  },
  guardarPlantilla(p: Plantilla) {
    const e = snapshot();
    const fila = { ...p, actualizadoEn: ahora(), creadoEn: p.creadoEn ?? ahora() };
    guardar({ ...e, plantillas: [...(e.plantillas ?? []).filter((x) => x.id !== p.id), fila] });
    empujar({ tipo: "upsert", tabla: "plantillas", filas: [fila] });
  },
  borrarPlantilla(id: ID) {
    const e = snapshot();
    guardar({ ...e, plantillas: (e.plantillas ?? []).filter((p) => p.id !== id) });
    empujar({ tipo: "delete", tabla: "plantillas", ids: [id] });
  },

  /* ---------- en vivo ----------
     Lo que llegó por Realtime (lo que cargó otro, lo que creó Julieta, lo que cerró
     un disparador): entra a la memoria sin volver a escribirse. */
  recibir(tabla: TablaDeTareas, filas: { id: ID }[], borrados: ID[] = []) {
    llegoDeLaBase(tabla, filas, borrados);
    const e = snapshot();
    const col = COLECCION[tabla];
    const actual = (e[col] ?? []) as { id: ID }[];
    const llegan = new Map(filas.map((f) => [f.id, f] as const));
    const fuera = new Set(borrados);
    let cambio = false;
    const lista = actual.flatMap((x) => {
      if (fuera.has(x.id)) { cambio = true; return []; }
      const n = llegan.get(x.id);
      if (!n) return [x];
      llegan.delete(x.id);
      const junto = { ...x, ...n };
      if (JSON.stringify(junto) === JSON.stringify(x)) return [x];
      cambio = true;
      return [junto];
    });
    const nuevas = [...llegan.values()];
    if (!cambio && !nuevas.length) return;
    guardar({ ...e, [col]: [...nuevas, ...lista] } as EstadoApp);
  },
};

export type AccionesTareas = typeof accionesTareas;
