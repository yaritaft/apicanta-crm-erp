/* Lo que Martina hace con las tareas del ERP desde cualquier lado (el agente, los canales, las reuniones, las rutinas).
   Siempre con una sesión real (`yo`, de base.mjs): la base decide qué se puede, con las mismas reglas que la app. */
import { config } from "./config.mjs";

export const nuevoIdTarea = () => `tar_mt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/* Mail de Slack → id de la tabla equipo (eq_…). La tabla cambia poco: se guarda 30 minutos. */
let cacheEquipo = { en: 0, filas: [] };
export async function equipoERP(yo) {
  if (Date.now() - cacheEquipo.en < 30 * 60_000 && cacheEquipo.filas.length) return cacheEquipo.filas;
  const r = await yo.pedir("equipo", { query: "select=id,nombre,email,activo&limit=500" });
  if (r.ok && Array.isArray(r.datos)) cacheEquipo = { en: Date.now(), filas: r.datos };
  return cacheEquipo.filas;
}

export async function miembroPorMail(yo, mail) {
  const m = String(mail ?? "").trim().toLowerCase();
  if (!m) return null;
  const filas = await equipoERP(yo);
  const delMail = filas.filter((f) => String(f.email ?? "").trim().toLowerCase() === m);
  return (delMail.find((f) => f.activo !== false) ?? delMail[0])?.id ?? null;
}

/** Crea una tarea. responsableMails: mails de Slack. Devuelve { ok, id } o { error }. */
export async function crearTarea(yo, t) {
  const responsables = [];
  for (const mail of t.responsableMails ?? []) {
    const id = await miembroPorMail(yo, mail);
    if (id) responsables.push(id);
  }
  const fila = {
    id: nuevoIdTarea(),
    proyectoId: t.proyectoId || config.proyectoPorDefecto,
    nombre: String(t.nombre ?? "").slice(0, 300),
    descripcion: String(t.descripcion ?? "").slice(0, 4000),
    responsables,
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(t.fecha ?? "") ? t.fecha : null,
    prioridad: ["urgent", "high", "normal", "low"].includes(t.prioridad) ? t.prioridad : "normal",
    origen: ["audio", "reunion", "martina", "slack"].includes(t.origen) ? t.origen : "martina",
    creadoPor: t.creadoPor ?? null,
    propuestaDe: t.propuestaDe ?? null,
  };
  if (!fila.proyectoId) return { error: "no hay proyecto por defecto (MARTINA_PROYECTO)" };
  if (!fila.nombre) return { error: "la tarea no tiene nombre" };
  const r = await yo.pedir("tareas", { method: "POST", body: fila, prefer: "return=minimal" });
  if (!r.ok) return { error: `la base no la aceptó (HTTP ${r.status})` };
  return { ok: true, id: fila.id, sinResponsable: (t.responsableMails ?? []).length > responsables.length };
}

/** Las tareas abiertas con los nombres de sus responsables (para el vigía de canales y las reuniones). */
export async function tareasAbiertas(yo, limite = 600) {
  const [t, filas] = await Promise.all([
    yo.pedir("tareas", { query: `select=id,nombre,estado,fecha,responsables,proyectoId&estado=not.in.(completada,idea)&porAprobar=eq.false&order=actualizadoEn.desc&limit=${limite}` }),
    equipoERP(yo),
  ]);
  if (!t.ok) return [];
  const porId = Object.fromEntries(filas.map((f) => [f.id, f]));
  return (t.datos ?? []).map((x) => ({ ...x, quienes: (Array.isArray(x.responsables) ? x.responsables : []).map((id) => porId[id]).filter(Boolean) }));
}

export async function completarTarea(yo, id) {
  const r = await yo.pedir("tareas", { method: "PATCH", query: `id=eq.${encodeURIComponent(id)}&estado=neq.completada`, body: { estado: "completada" }, prefer: "return=representation" });
  return r.ok && r.datos?.length ? { ok: true, tarea: r.datos[0] } : { error: r.ok ? "ya estaba completada o no se ve" : `HTTP ${r.status}` };
}

/** Los proyectos activos (id y nombre), para que Martina elija dónde va cada tarea. */
export async function proyectosActivos(yo) {
  const r = await yo.pedir("proyectos", { query: "select=id,nombre,tipo&estado=eq.activo&order=orden.asc&limit=200" });
  return r.ok && Array.isArray(r.datos) ? r.datos : [];
}
