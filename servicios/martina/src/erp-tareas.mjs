/* Lo que Julieta hace con las tareas del ERP desde cualquier lado (el agente, los canales, las reuniones, las rutinas).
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

/* ---------- archivos de las tareas (bucket privado `tareas`, carpeta = id de la tarea) ----------
   Julieta sube con la clave de servicio: el audio de donde sacó la tarea queda adjunto, y quien puede ver la tarea
   lo escucha en «Archivos» (la regla del bucket mira la tarea, supabase/tareas-adjuntos.sql). */
const urlBase = () => config.supabaseUrl.replace(/\/$/, "");
const hServicio = () => ({ apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}` });
const nombreSeguro = (n) => (String(n ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-")
  .replace(/-+/g, "-").replace(/^[-.]+/, "") || "archivo").slice(-80);
const tipoDe = (mime) => mime.startsWith("image/") ? "imagen" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "archivo";

/** Sube un archivo a la carpeta de la tarea y devuelve el Adjunto tal como lo guarda la app. */
export async function subirArchivoATarea(tareaId, { bytes, nombre, mime, transcripcion, subidoPor, notaDeVoz }) {
  const id = crypto.randomUUID();
  const hoy = new Date();
  const m = String(mime || "application/octet-stream").split(";")[0];
  /* Las notas de voz de Slack llegan a veces como video/mp4 o webm sin tipo: si es un audio, va como audio. */
  const tipo = notaDeVoz ? "audio" : tipoDe(m);
  const ruta = `${tareaId}/${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}/${id}-${nombreSeguro(nombre)}`;
  const r = await fetch(`${urlBase()}/storage/v1/object/tareas/${ruta.split("/").map(encodeURIComponent).join("/")}`, {
    method: "POST", headers: { ...hServicio(), "Content-Type": m, "x-upsert": "false" }, body: bytes,
  });
  if (!r.ok) throw new Error(`no pude subir ${nombre} (${r.status} ${(await r.text()).slice(0, 120)})`);
  return {
    id, tipo, nombre: nombre || "audio", mime: tipo === "audio" && !m.startsWith("audio/") ? "audio/mp4" : m, bytes: bytes.length, ruta, bucket: "tareas",
    ...(notaDeVoz ? { notaDeVoz: true } : {}), ...(transcripcion ? { transcripcion: String(transcripcion).slice(0, 8000) } : {}),
    ...(subidoPor ? { subidoPor } : {}), subidoEn: hoy.toISOString(),
  };
}

/** Los audios de un mensaje, subidos a una tarea. Si alguno falla, la tarea igual se crea (sin ese archivo). */
export async function adjuntarAudios(tareaId, audios = [], subidoPor = "") {
  const hechos = [];
  for (const a of audios) {
    try { hechos.push(await subirArchivoATarea(tareaId, { ...a, subidoPor, notaDeVoz: true })); } catch { /* se sigue sin ese */ }
  }
  return hechos;
}

/** Borra todos los archivos de una tarea que nunca llegó a existir (una propuesta descartada). */
export async function borrarArchivosDeTarea(tareaId) {
  const lista = await fetch(`${urlBase()}/storage/v1/object/list/tareas`, {
    method: "POST", headers: { ...hServicio(), "Content-Type": "application/json" }, body: JSON.stringify({ prefix: `${tareaId}/`, limit: 100 }),
  }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  /* El listado devuelve las subcarpetas de mes: se entra a cada una. */
  const rutas = [];
  for (const x of lista) {
    if (x.id) { rutas.push(`${tareaId}/${x.name}`); continue; }
    const sub = await fetch(`${urlBase()}/storage/v1/object/list/tareas`, {
      method: "POST", headers: { ...hServicio(), "Content-Type": "application/json" }, body: JSON.stringify({ prefix: `${tareaId}/${x.name}/`, limit: 100 }),
    }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    for (const y of sub) if (y.id) rutas.push(`${tareaId}/${x.name}/${y.name}`);
  }
  if (!rutas.length) return 0;
  await fetch(`${urlBase()}/storage/v1/object/tareas`, {
    method: "DELETE", headers: { ...hServicio(), "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: rutas }),
  }).catch(() => {});
  return rutas.length;
}

/** Baja un archivo del bucket (para transcribir una nota de voz). */
export async function bajarDeTareas(ruta) {
  const r = await fetch(`${urlBase()}/storage/v1/object/tareas/${ruta.split("/").map(encodeURIComponent).join("/")}`, { headers: hServicio() });
  if (!r.ok) throw new Error(`no pude bajar ${ruta} (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
}

/** Crea una tarea. responsableMails: mails de Slack. t.audios: los audios del mensaje (se adjuntan). Devuelve { ok, id } o { error }. */
export async function crearTarea(yo, t) {
  const responsables = [];
  for (const mail of t.responsableMails ?? []) {
    const id = await miembroPorMail(yo, mail);
    if (id && !responsables.includes(id)) responsables.push(id);
  }
  const id = t.id || nuevoIdTarea(); // con id propio se puede reintentar sin duplicarla
  const fila = {
    id,
    proyectoId: t.proyectoId || config.proyectoPorDefecto,
    nombre: String(t.nombre ?? "").slice(0, 300),
    descripcion: String(t.descripcion ?? "").slice(0, 4000),
    responsables,
    inicio: /^\d{4}-\d{2}-\d{2}$/.test(t.inicio ?? "") ? t.inicio : null,
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(t.fecha ?? "") ? t.fecha : null,
    horaInicio: /^([01]\d|2[0-3]):[0-5]\d$/.test(t.horaInicio ?? "") ? t.horaInicio : null,
    horaFin: /^([01]\d|2[0-3]):[0-5]\d$/.test(t.horaFin ?? "") ? t.horaFin : null,
    prioridad: ["urgent", "high", "normal", "low"].includes(t.prioridad) ? t.prioridad : "normal",
    origen: ["audio", "reunion", "martina", "slack"].includes(t.origen) ? t.origen : "martina",
    creadoPor: t.creadoPor ?? null,
    propuestaDe: t.propuestaDe ?? null,
  };
  if (!fila.proyectoId) return { error: "no hay proyecto por defecto (MARTINA_PROYECTO)" };
  if (!fila.nombre) return { error: "la tarea no tiene nombre" };
  if (t.audios?.length) fila.adjuntos = await adjuntarAudios(id, t.audios, t.subidoPor ?? "");
  const r = await yo.pedir("tareas", { method: "POST", body: fila, prefer: "return=minimal" });
  if (!r.ok && !(t.id && r.status === 409)) {
    if (fila.adjuntos?.length) await borrarArchivosDeTarea(id).catch(() => {});
    return { error: `la base no la aceptó (HTTP ${r.status})` };
  }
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

/** Los proyectos activos (id y nombre), para que Julieta elija dónde va cada tarea. */
export async function proyectosActivos(yo) {
  const r = await yo.pedir("proyectos", { query: "select=id,nombre,tipo&estado=eq.activo&order=orden.asc&limit=200" });
  return r.ok && Array.isArray(r.datos) ? r.datos : [];
}
