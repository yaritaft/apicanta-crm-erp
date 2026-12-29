/* Recordatorios programados (Juan, 10/12): «recordame todos los días cómo vengo con X», «avisame el viernes a las 10».
   Se guardan en la base (martina_recordatorios) y un reloj de un minuto manda los que tocan por privado, con el mismo tono
   de siempre. Si el recordatorio está atado a una tarea y la tarea se completó, se apaga solo en vez de molestar. */
import { config } from "./config.mjs";
import { avisarFalla } from "./feedback.mjs";

const fallos = new Map(); // id → cuántas veces no se lo pudo mandar

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

async function rest(ruta, { method = "GET", body, prefer } = {}) {
  const r = await fetch(`${config.supabaseUrl.replace(/\/$/, "")}/rest/v1/${ruta}`, {
    method,
    headers: { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}`, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${ruta.split("?")[0]} ${r.status} ${t.slice(0, 160)}`);
  return t ? JSON.parse(t) : null;
}
const hayBase = () => Boolean(config.supabaseUrl && config.supabaseServicio);

/** «2026-12-11» + «09:00» en Argentina (UTC-3, sin horario de verano) → instante ISO. */
export const instanteAR = (dia, hora) => new Date(`${dia}T${hora}:00-03:00`).toISOString();
const diaAR = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: config.zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export const horaAR = (d = new Date()) => new Intl.DateTimeFormat("es-AR", { timeZone: config.zona, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

/** El próximo envío después de `iso` según cómo se repite; null si no hay otro (no se repite o se pasa de `hasta`). */
export function siguiente(iso, repetir, hasta) {
  if (repetir !== "diario" && repetir !== "habiles") return null;
  let t = new Date(iso).getTime() + 86_400_000;
  if (repetir === "habiles") {
    for (;;) { const dow = new Date(t - 3 * 3_600_000).getUTCDay(); if (dow !== 0 && dow !== 6) break; t += 86_400_000; }
  }
  const prox = new Date(t);
  if (hasta && diaAR(prox) > hasta) return null;
  return prox.toISOString();
}

/** «ahora» → el día y la hora de este minuto: el reloj lo manda en la próxima pasada. */
export const conAhora = (e) => String(e.hora ?? "").trim().toLowerCase() === "ahora" ? { ...e, dia: diaAR(new Date()), hora: horaAR(new Date()) } : e;

/** Lo que le falta a un pedido de recordatorio para poder guardarse. */
export function faltaEnRecordatorio(e) {
  const falta = [];
  if (!String(e.texto ?? "").trim()) falta.push("qué recordar");
  if (!DIA.test(e.dia ?? "")) falta.push("día (AAAA-MM-DD)");
  if (!HORA.test(e.hora ?? "")) falta.push("hora (HH:MM)");
  if (!["no", "diario", "habiles"].includes(e.repetir ?? "no")) falta.push("repetir: no, diario o habiles");
  if ((e.repetir === "diario" || e.repetir === "habiles") && !DIA.test(e.hasta ?? "")) falta.push("hasta cuándo (AAAA-MM-DD)");
  if (DIA.test(e.dia ?? "") && HORA.test(e.hora ?? "") && Date.parse(instanteAR(e.dia, e.hora)) < Date.now() - 60_000) falta.push("un momento que no haya pasado");
  return falta;
}

export async function programar({ para, paraNombre, texto, dia, hora, repetir = "no", hasta = null, tareaId = null, creadoPor = null }) {
  if (!hayBase()) return { error: "La base no está conectada: no puedo guardar recordatorios." };
  const fila = { para, paraNombre, texto: String(texto).trim().slice(0, 1000), proximo: instanteAR(dia, hora), repetir,
    hasta: repetir === "no" ? null : hasta, tareaId: tareaId || null, creadoPor };
  if (process.env.MARTINA_ENSAYO === "1") return { ok: true, ensayo: true, primero: `${dia} ${hora}` };
  const [r] = await rest("martina_recordatorios", { method: "POST", body: fila, prefer: "return=representation" });
  return { ok: true, id: r.id, primero: `${dia} ${hora}`, repetir, hasta: fila.hasta };
}

/** `creadoPor`: además de los que son para esa persona, los que programó ella para otros (si no, no los puede ni ver ni apagar). */
export async function listar(para, creadoPor = "") {
  if (!hayBase()) return [];
  const q = `select=id,paraNombre,texto,proximo,repetir,hasta,tareaId,enviados&activo=eq.true&order=proximo&limit=50`;
  const de = (f) => rest(`martina_recordatorios?${q}${f}`).then((x) => x ?? []);
  const filas = !para ? await de("") : [...await de(`&para=eq.${encodeURIComponent(para)}`), ...(creadoPor ? await de(`&creadoPor=eq.${encodeURIComponent(creadoPor)}&para=neq.${encodeURIComponent(para)}`) : [])];
  return filas.map((r) => ({ ...r, proximo: `${diaAR(new Date(r.proximo))} ${horaAR(new Date(r.proximo))}` }));
}

/** `duenio` ({ slackId, nombre }): si viene, sólo apaga los que son para esa persona o los que programó ella. */
export async function cancelar(id, duenio = null) {
  if (!hayBase()) return { error: "La base no está conectada." };
  if (duenio) {
    const [x] = (await rest(`martina_recordatorios?select=para,creadoPor&id=eq.${Number(id)}`)) ?? [];
    if (!x || (x.para !== duenio.slackId && x.creadoPor !== duenio.nombre)) return { error: "No encontré ese recordatorio entre los tuyos." };
  }
  const r = await rest(`martina_recordatorios?id=eq.${Number(id)}`, { method: "PATCH", body: { activo: false }, prefer: "return=representation" });
  return r?.length ? { ok: true } : { error: "No encontré ese recordatorio." };
}

/** Manda los que tocan. `enviar(slackId, texto)` lo pone el que arranca (index.mjs). */
export async function tic({ enviar, log = () => {}, ahora = new Date() } = {}) {
  if (!hayBase()) return 0;
  const tocan = (await rest(`martina_recordatorios?select=*&activo=eq.true&proximo=lte.${ahora.toISOString()}&order=proximo&limit=20`)) ?? [];
  let n = 0;
  for (const r of tocan) try {
    let completada = false;
    if (r.tareaId) {
      const t = await rest(`tareas?select=estado&id=eq.${encodeURIComponent(r.tareaId)}`).catch(() => null);
      completada = t?.[0]?.estado === "completada" || (Array.isArray(t) && t.length === 0);
    }
    /* El próximo se calcula desde el que tocaba, no desde ahora: si el servidor estuvo apagado, no se amontonan. */
    let prox = siguiente(r.proximo, r.repetir, r.hasta);
    while (prox && Date.parse(prox) <= ahora.getTime()) prox = siguiente(prox, r.repetir, r.hasta);
    const cambio = completada ? { activo: false } : { enviados: r.enviados + 1, ultimoEnvio: ahora.toISOString(), ...(prox ? { proximo: prox } : { activo: false }) };
    /* Primero se marca (sólo si sigue como lo leyó: otra pasada pudo mandarlo) y después se manda: nunca llegan dos iguales. */
    const mio = await rest(`martina_recordatorios?id=eq.${r.id}&activo=eq.true&proximo=eq.${encodeURIComponent(r.proximo)}`, { method: "PATCH", body: cambio, prefer: "return=representation" });
    if (!mio?.length) continue;
    if (completada) { log(`Recordatorio ${r.id} apagado: la tarea ${r.tareaId} ya está completada.`); continue; }
    const tarde = ahora.getTime() - Date.parse(r.proximo) > 30 * 60_000;
    try { await enviar(r.para, tarde ? `perdón, esto te lo tenía que mandar antes\n${r.texto}` : r.texto); n++; fallos.delete(r.id); } catch (e) {
      log(`No pude mandar el recordatorio ${r.id}: ${e.message}`);
      /* Si no salió ni un renglón vuelve a la fila (hasta 5 veces); si algo salió, no se repite. */
      const van = (fallos.get(r.id) ?? 0) + 1;
      fallos.set(r.id, van);
      if (!e.yaSalio && /^Slack /.test(e.message) && van < 5) await rest(`martina_recordatorios?id=eq.${r.id}`, { method: "PATCH", body: { activo: true, proximo: r.proximo, enviados: r.enviados } });
      else { fallos.delete(r.id); avisarFalla("recordatorio", `no pude mandarle un recordatorio a ${r.paraNombre ?? "alguien"}: ${e.message}`); }
    }
  } catch (e) { log(`Recordatorio ${r.id}: ${e.message}`); }
  return n;
}

export function iniciarRecordatorios({ enviar, log = () => {} }) {
  if (!hayBase()) return;
  let corriendo = false;
  setInterval(() => {
    if (corriendo) return;
    corriendo = true;
    tic({ enviar, log }).catch((e) => log(`Recordatorios: ${e.message}`)).finally(() => { corriendo = false; });
  }, 60_000);
}
