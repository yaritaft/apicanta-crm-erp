/* La memoria de Julieta (Juan, 07/12: «que tenga memoria, que recuerde decisiones, que vaya aprendiendo sobre cada usuario»;
   08/12: «una memoria por persona más armada: cómo trabaja cada uno, su ritmo real» y «que todo quede guardado en la base»).

   Vive en Supabase (sql/personas.sql); acá hay una copia en memoria para no consultar la base en cada mensaje:
   - personas: lo que aprendió de cada integrante (cómo prefiere que le hablen, cómo trabaja, en qué anda, qué lo traba).
     Es para que ella se adapte: nunca se le cita a nadie («tengo anotado que sos lento»).
   - decisiones: lo que se decidió en charlas, canales y reuniones («el webinar del 20 se pasa al 27»), con quién y dónde.
     Sólo entra como contexto cuando habla con dirección (Yari, Manu, Juan), porque puede venir de un canal privado.
   - ritmos: el ritmo real de cada persona, calculado de los datos (días y horario en el ERP, en qué trabaja, tareas a tiempo
     y atrasos). Lo calcula la base cada 6 horas (martina_calcular_ritmo), que además lo deja en el cerebro (sólo dueños).
     A cada persona se le muestra sólo el suyo; a dirección, el de quien se nombre.

   Topes (los aplica la base): 150 cosas por persona y 300 decisiones. */
import fs from "node:fs";
import path from "node:path";
import { DATOS } from "./config.mjs";
import { rpcServicio } from "./archivo-fathom.mjs";

const VIEJO = path.join(DATOS, "memoria.json"); // donde vivía antes del 08/12: se importa una vez y se renombra
const CADA_RITMO = 6 * 3600_000;

let mem = { personas: {}, decisiones: [], lecciones: [], ritmos: {} };
let equipo = async () => [];
let mailDe = () => "";
let log = () => {};

const norm = (s) => String(s ?? "").toLowerCase().replace(/\W+/g, " ").trim();
const parecido = (a, b) => norm(a) === norm(b);

async function leer() {
  const j = await rpcServicio("martina_memoria_leer", {});
  mem = { personas: j?.personas ?? {}, decisiones: j?.decisiones ?? [], lecciones: j?.lecciones ?? [], ritmos: j?.ritmos ?? {} };
}

/** Importa una sola vez el memoria.json del VPS a la base (con los mails de Slack) y lo deja como .importado. */
async function importarViejo(gente) {
  let viejo;
  try { viejo = JSON.parse(fs.readFileSync(VIEJO, "utf8")); } catch { return 0; }
  const mail = (id) => gente.find((p) => p.id === id)?.mail ?? "";
  let n = 0;
  for (const [slackId, p] of Object.entries(viejo.personas ?? {})) {
    for (const h of p.hechos ?? []) {
      if (await rpcServicio("martina_recordar", { p: { tipo: "persona", slack_id: slackId, email: mail(slackId), nombre: p.nombre, texto: h.t, fuente: h.fuente, en: h.en } })) n++;
    }
  }
  for (const d of viejo.decisiones ?? []) {
    if (await rpcServicio("martina_recordar", { p: { tipo: "decision", texto: d.t, fuente: d.fuente, quien: d.quien, en: d.en } })) n++;
  }
  fs.renameSync(VIEJO, `${VIEJO}.importado`);
  return n;
}

async function recalcularRitmo() {
  const n = await rpcServicio("martina_calcular_ritmo", { p_dias: 30 });
  await leer();
  log(`Memoria: ritmo de ${n} personas recalculado.`);
}

/** Carga la memoria de la base (e importa la vieja si queda). Se llama una vez al arrancar, antes de atender. */
export async function iniciarMemoria({ elEquipo, log: l = () => {} }) {
  log = l;
  equipo = elEquipo;
  try {
    const gente = await elEquipo().catch(() => []);
    mailDe = (id) => gente.find((p) => p.id === id)?.mail ?? "";
    const importadas = await importarViejo(gente);
    if (importadas) log(`Memoria: ${importadas} notas del memoria.json pasadas a la base.`);
    await leer();
    log(`Memoria: ${Object.keys(mem.personas).length} personas, ${mem.decisiones.length} decisiones, ${Object.keys(mem.ritmos).length} ritmos.`);
  } catch (e) {
    log(`Memoria: no pude leer la base (${e.message}); arranco sin memoria y reintento en la próxima vuelta.`);
  }
  setTimeout(() => recalcularRitmo().catch((e) => log(`Memoria: ritmo falló: ${e.message}`)), 2 * 60_000);
  setInterval(() => recalcularRitmo().catch((e) => log(`Memoria: ritmo falló: ${e.message}`)), CADA_RITMO);
  setInterval(async () => {
    try { const g = await equipo(); mailDe = (id) => g.find((p) => p.id === id)?.mail ?? ""; } catch { /* sigue con el anterior */ }
  }, 30 * 60_000);
}

/** Anota algo de una persona (slackId) o una decisión del equipo. Devuelve false si ya estaba. Se guarda en la base. */
export function recordar({ tipo, slackId, nombre, texto, fuente = "", quien = "" }) {
  const t = String(texto ?? "").trim().slice(0, 400);
  if (!t) return false;
  const en = new Date().toISOString();
  if (tipo === "persona") {
    if (!slackId) return false;
    const p = (mem.personas[slackId] ??= { nombre: nombre ?? "", hechos: [] });
    if (nombre) p.nombre = nombre;
    if (p.hechos.some((h) => parecido(h.t, t))) return false;
    p.hechos.push({ t, en, fuente });
    if (p.hechos.length > 40) p.hechos = p.hechos.slice(-40);
  } else if (tipo === "leccion") {
    if (mem.lecciones.some((d) => parecido(d.t, t))) return false;
    mem.lecciones.push({ t, en, quien, fuente });
    if (mem.lecciones.length > 200) mem.lecciones = mem.lecciones.slice(-200);
  } else {
    if (mem.decisiones.some((d) => parecido(d.t, t))) return false;
    mem.decisiones.push({ t, en, quien, fuente });
  }
  if (process.env.MARTINA_ENSAYO !== "1") rpcServicio("martina_recordar", { p: { tipo, slack_id: slackId ?? "", email: slackId ? mailDe(slackId) : "", nombre, texto: t, fuente, quien } })
    .catch((e) => log(`Memoria: no se guardó en la base (${e.message}): ${t.slice(0, 60)}`));
  return true;
}

/** Olvida algo que quedó viejo o mal anotado (por el texto exacto o parecido). */
/* soloPersona: quien no es de dirección borra lo anotado de sí, no las decisiones ni las lecciones. */
export function olvidar({ slackId, texto, soloPersona = false }) {
  const antes = JSON.stringify([mem.personas[slackId]?.hechos, mem.decisiones, mem.lecciones]);
  if (slackId && mem.personas[slackId]) mem.personas[slackId].hechos = mem.personas[slackId].hechos.filter((h) => !parecido(h.t, texto));
  if (!soloPersona) {
    mem.decisiones = mem.decisiones.filter((d) => !parecido(d.t, texto));
    mem.lecciones = mem.lecciones.filter((d) => !parecido(d.t, texto));
  }
  if (JSON.stringify([mem.personas[slackId]?.hechos, mem.decisiones, mem.lecciones]) === antes) return false;
  if (process.env.MARTINA_ENSAYO !== "1") rpcServicio("martina_olvidar", { p_slack_id: slackId ?? "", p_texto: texto }).catch((e) => log(`Memoria: no se borró en la base (${e.message})`));
  return true;
}

const dia = (iso) => String(iso ?? "").slice(0, 10);

/**
 * El bloque de memoria para el prompt.
 * - slackIds: quien escribe y quienes se nombran. Las notas de cada uno.
 * - quienEscribe: su slackId. El ritmo real se muestra sólo el suyo, salvo a dirección (conDecisiones), que ve el de todos.
 * - conDecisiones: dirección; suma las decisiones recientes.
 */
export function memoriaPara({ slackIds = [], quienEscribe = "", conDecisiones = false, dias = 45 }) {
  const partes = [];
  for (const id of [...new Set(slackIds)].filter(Boolean)) {
    const p = mem.personas[id];
    /* Lo que otro dijo de quien escribe no entra en su charla (salvo dirección): es de quien lo contó. */
    const lineas = (p?.hechos ?? []).filter((h) => conDecisiones || id !== quienEscribe || !/\(lo dijo [^)]+\)$/.test(h.t)).slice(-25).map((h) => `- ${h.t} (${dia(h.en)})`);
    const r = (conDecisiones || id === quienEscribe) ? mem.ritmos[mailDe(id) || p?.email || ""] : null;
    if (r?.resumen) lineas.unshift(`- Ritmo real (datos de los últimos 30 días, ${dia(r.calculadoEn)}): ${r.resumen}`);
    if (lineas.length) partes.push(`${p?.nombre || r?.nombre || id}:\n${lineas.join("\n")}`);
  }
  if (conDecisiones) {
    const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
    const ds = mem.decisiones.filter((d) => d.en >= desde).slice(-30);
    if (ds.length) partes.push(`Decisiones que anotaste (son notas tuyas, no la fuente: antes de afirmarle algo a alguien o de marcar un choque con ellas, chequealo en el ERP o en el cerebro; si no lo podés confirmar, preguntalo como duda y decí de dónde lo sacaste):\n${ds.map((d) => `- ${dia(d.en)}: ${d.t}${d.quien ? ` (${d.quien})` : ""}${d.fuente ? ` [${d.fuente}]` : ""}`).join("\n")}`);
  }
  return partes.join("\n\n");
}

/** Las lecciones que aprendió mirando al equipo (cómo resolvieron algo que ella puede repetir). Sin datos de clientes:
 *  son formas de chequear y de preguntar, para cualquiera. Las más nuevas primero si hay que cortar. */
export function leccionesPara(max = 40) {
  return mem.lecciones.slice(-max).map((l) => `- ${l.t}${l.quien ? ` (lo vio ${l.quien})` : ""}`).join("\n");
}

/** El ritmo de una persona por mail (para la reunión semanal o un 1 a 1). */
export const ritmoDe = (mail) => mem.ritmos[String(mail ?? "").toLowerCase()] ?? null;

/** Las decisiones desde una fecha (para el resumen de la mañana y la reunión semanal). */
export function decisionesDesde(iso) {
  return mem.decisiones.filter((d) => d.en >= iso);
}
