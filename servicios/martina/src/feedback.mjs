/* El feedback del equipo sobre Julieta (Juan, 29/12: «estemos atentos a todos los feedback que vamos recibiendo»).
   Lo que alguien le dice a ella, lo que se comenta en un canal y los errores que tuvo quedan en martina_feedback, y a quienes
   reciben los informes (Juan) les llega un aviso en el momento, con las capturas si las hay. */
import { config } from "./config.mjs";

export const TIPOS = { falla: "algo no anduvo", idea: "idea", bien: "salió bien" };
const LIMPIO = (t, n) => String(t ?? "").trim().slice(0, n) || null;

export async function rest(ruta, { method = "GET", body, prefer } = {}) {
  const r = await fetch(`${config.supabaseUrl.replace(/\/$/, "")}/rest/v1/${ruta}`, {
    method,
    headers: { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}`, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${ruta.split("?")[0]} ${r.status} ${t.slice(0, 160)}`);
  return t ? JSON.parse(t) : null;
}

/** El aviso que le llega a Juan. */
export function avisoDeFeedback(f) {
  return [`*Feedback de ${f.quien ?? "alguien del equipo"}* · ${TIPOS[f.tipo]}${f.origen && f.origen !== "privado" ? ` · ${f.origen}` : ""}${f.id ? ` · n.º ${f.id}` : ""}`,
    `>${f.texto.replace(/\n/g, "\n>")}`,
    f.pidio ? `Le pidió: ${f.pidio}` : "", f.esperaba ? `Esperaba: ${f.esperaba}` : ""].filter(Boolean).join("\n");
}

let avisar = async () => {};
/** `avisar(texto, capturas)` lo pone index.mjs: le escribe a quienes reciben los informes. */
export function iniciarFeedback({ avisar: a }) { avisar = a; }

/* Las fallas propias se juntan: con Claude caído, a Juan le llegaba un aviso por cada mensaje de cada persona. Sale la primera
   de cada tipo y después una por hora, con cuántas hubo. */
const fallas = new Map();
export async function avisarFalla(clave, texto, { ahora = Date.now(), cada = 3600_000 } = {}) {
  const f = fallas.get(clave) ?? { en: 0, juntas: 0 };
  fallas.set(clave, f);
  if (ahora - f.en < cada) { f.juntas++; return false; }
  const mas = f.juntas;
  f.en = ahora; f.juntas = 0;
  await avisar(`⚠️ ${texto}${mas ? `\n(y pasó ${mas} ${mas === 1 ? "vez" : "veces"} más desde el último aviso)` : ""}`, []).catch((e) => console.log(`No pude avisar una falla: ${e.message}`));
  return true;
}

/** Guarda y avisa. Si la base no anda, igual avisa: el feedback no se pierde. */
export async function anotarFeedback({ tipo, texto, pidio, esperaba, quien, email, origen = "privado", capturas = [] }, log = console.log) {
  if (!TIPOS[tipo]) return { error: "tipo: falla, idea o bien." };
  if (!LIMPIO(texto, 2000)) return { error: "Falta qué dijo." };
  const f = { tipo, texto: LIMPIO(texto, 2000), pidio: LIMPIO(pidio, 600), esperaba: LIMPIO(esperaba, 600), quien: LIMPIO(quien, 120), email: LIMPIO(email, 200), origen, capturas: capturas.length };
  if (process.env.MARTINA_ENSAYO === "1") return { ok: true, ensayo: true };
  let id = null, guardado = true;
  try { [{ id }] = await rest("martina_feedback", { method: "POST", body: f, prefer: "return=representation" }); }
  catch (e) { guardado = false; log(`Feedback: no se guardó en la base (${e.message})`); }
  let avisado = true;
  try { await avisar(avisoDeFeedback({ ...f, id }), capturas); } catch (e) { avisado = false; log(`Feedback: no pude avisar (${e.message})`); }
  return guardado || avisado ? { ok: true, id, avisado } : { error: "No pude guardarlo ni avisarle a Juan Cruz: pedile que se lo escriba directo." };
}

export async function verFeedback({ estado = "nuevo" } = {}) {
  return rest(`martina_feedback?select=id,tipo,texto,pidio,esperaba,quien,origen,capturas,estado,nota,creadoEn${estado === "todos" ? "" : `&estado=eq.${estado === "resuelto" ? "resuelto" : "nuevo"}`}&order=creadoEn.desc&limit=60`);
}
export async function resolverFeedback(id, nota) {
  const r = await rest(`martina_feedback?id=eq.${Number(id)}`, { method: "PATCH", body: { estado: "resuelto", nota: LIMPIO(nota, 600), resueltoEn: new Date().toISOString() }, prefer: "return=representation" });
  return r?.length ? { ok: true } : { error: "No encontré ese feedback." };
}
