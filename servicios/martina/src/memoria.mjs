/* La memoria de Martina (Juan, 07/12: «que tenga memoria, que recuerde decisiones, que vaya aprendiendo sobre cada usuario»).

   Dos cosas, en datos/memoria.json (fuera del código, sólo la lee el usuario martina del VPS):
   - personas: lo que aprendió de cada integrante (cómo prefiere que le hablen, cómo trabaja, en qué anda, qué lo traba).
     Es para que ella se adapte: nunca se le cita a nadie («tengo anotado que sos lento»).
   - decisiones: lo que se decidió en charlas, canales y reuniones («el webinar del 20 se pasa al 27»), con quién y dónde.
     Sólo entra como contexto cuando habla con dirección (Yari, Manu, Juan), porque puede venir de un canal privado.

   Topes para que no crezca sin fin: 40 cosas por persona y 300 decisiones (se van las más viejas). */
import fs from "node:fs";
import path from "node:path";
import { DATOS } from "./config.mjs";

const ARCHIVO = path.join(DATOS, "memoria.json");
const POR_PERSONA = 40;
const DECISIONES = 300;

let mem = null;
function cargar() {
  if (mem) return mem;
  try { mem = JSON.parse(fs.readFileSync(ARCHIVO, "utf8")); } catch { mem = {}; }
  mem.personas ??= {};
  mem.decisiones ??= [];
  return mem;
}
function guardar() {
  fs.mkdirSync(DATOS, { recursive: true });
  const tmp = `${ARCHIVO}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(mem, null, 1));
  fs.renameSync(tmp, ARCHIVO);
}

const parecido = (a, b) => a.toLowerCase().replace(/\W+/g, " ").trim() === b.toLowerCase().replace(/\W+/g, " ").trim();

/** Anota algo de una persona (slackId) o una decisión del equipo. Devuelve false si ya estaba. */
export function recordar({ tipo, slackId, nombre, texto, fuente = "", quien = "" }) {
  const m = cargar();
  const t = String(texto ?? "").trim().slice(0, 400);
  if (!t) return false;
  const en = new Date().toISOString();
  if (tipo === "persona") {
    if (!slackId) return false;
    const p = (m.personas[slackId] ??= { nombre: nombre ?? "", hechos: [] });
    if (nombre) p.nombre = nombre;
    if (p.hechos.some((h) => parecido(h.t, t))) return false;
    p.hechos.push({ t, en, fuente });
    if (p.hechos.length > POR_PERSONA) p.hechos = p.hechos.slice(-POR_PERSONA);
  } else {
    if (m.decisiones.some((d) => parecido(d.t, t))) return false;
    m.decisiones.push({ t, en, quien, fuente });
    if (m.decisiones.length > DECISIONES) m.decisiones = m.decisiones.slice(-DECISIONES);
  }
  guardar();
  return true;
}

/** Olvida algo que quedó viejo o mal anotado (por el texto exacto o parecido). */
export function olvidar({ slackId, texto }) {
  const m = cargar();
  const antes = JSON.stringify(m);
  if (slackId && m.personas[slackId]) m.personas[slackId].hechos = m.personas[slackId].hechos.filter((h) => !parecido(h.t, texto));
  m.decisiones = m.decisiones.filter((d) => !parecido(d.t, texto));
  if (JSON.stringify(m) === antes) return false;
  guardar();
  return true;
}

const dia = (iso) => String(iso ?? "").slice(0, 10);

/** El bloque de memoria para el prompt: lo de las personas que importan y, si habla con dirección, las decisiones recientes. */
export function memoriaPara({ slackIds = [], conDecisiones = false, dias = 45 }) {
  const m = cargar();
  const partes = [];
  for (const id of [...new Set(slackIds)].filter(Boolean)) {
    const p = m.personas[id];
    if (!p?.hechos?.length) continue;
    partes.push(`${p.nombre || id}:\n${p.hechos.slice(-15).map((h) => `- ${h.t} (${dia(h.en)})`).join("\n")}`);
  }
  if (conDecisiones) {
    const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
    const ds = m.decisiones.filter((d) => d.en >= desde).slice(-30);
    if (ds.length) partes.push(`Decisiones recientes del equipo:\n${ds.map((d) => `- ${dia(d.en)}: ${d.t}${d.quien ? ` (${d.quien})` : ""}${d.fuente ? ` [${d.fuente}]` : ""}`).join("\n")}`);
  }
  return partes.join("\n\n");
}

/** Las decisiones desde una fecha (para el resumen de la mañana y la reunión semanal). */
export function decisionesDesde(iso) {
  return cargar().decisiones.filter((d) => d.en >= iso);
}
