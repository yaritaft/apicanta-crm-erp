/* El archivo de Slack (Juan, 10/12: «que vaya guardando en Supabase todos los chats de Slack para que tenga contexto de
   todos los canales»).

   Guarda en slack_mensajes TODO lo que se escribe en los canales donde está Julieta: lo que llega en vivo y, cada media
   hora, una pasada que trae lo que faltó (la primera vez, la historia entera de cada canal, con los hilos). Los mensajes
   privados nunca se guardan. Las ediciones pisan el texto y los borrados quedan marcados (no se muestran).

   Quién ve qué no cambia: cada persona ve sólo lo de los canales en los que está (buscar). Sirve también para cruzar
   #llamadas-de-venta con el ERP: qué ventas pasó un closer al canal y todavía no cargó (ventasDelCanal + agente.mjs). */
import { config } from "./config.mjs";
import { rest } from "./manual.mjs";

const hayBase = () => Boolean(config.supabaseUrl && config.supabaseServicio);
const ensayo = () => process.env.MARTINA_ENSAYO === "1";
const fechaDe = (ts) => new Date(Number(ts) * 1000).toISOString();
const IGNORAR = new Set(["channel_join", "channel_leave", "channel_topic", "channel_purpose", "channel_name", "bot_add", "bot_remove", "pinned_item", "channel_archive", "channel_unarchive"]);
export const CANAL_VENTAS = "llamadas-de-venta";

/** Una fila de slack_mensajes desde un mensaje de Slack (null si no es algo que alguien escribió). */
export function filaDe(canal, m, nombreDe = (id) => id) {
  if (!m?.ts || IGNORAR.has(m.subtype)) return null;
  const archivos = (m.files ?? []).map((f) => ({ nombre: f.name ?? f.title ?? "", tipo: f.mimetype ?? "" }));
  const texto = String(m.text ?? "").slice(0, 8000);
  if (!texto && !archivos.length) return null;
  return {
    canal, ts: m.ts, hilo: m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : null,
    usuario: m.user ?? m.bot_id ?? null, autor: m.user ? nombreDe(m.user) : (m.username ?? "bot"),
    texto, archivos, respuestas: m.reply_count ?? 0, editado: Boolean(m.edited), borrado: false, fecha: fechaDe(m.ts),
  };
}

/* ---------- Lo que se le dice al canal de ventas ---------- */

const MAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
export const soloDigitos = (s) => String(s ?? "").replace(/\D/g, "");
/** Los últimos 8 dígitos: alcanza para reconocer un teléfono escrito con o sin código de país, espacios o guiones. */
export const finTel = (s) => { const d = soloDigitos(s); return d.length >= 8 ? d.slice(-8) : ""; };
export const normNombre = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length > 2);

/** De un aviso de venta («Carlos Martínez <mailto:…> <tel:…> Hackear IA 2000 dolares PIF Webinar @Lili…»): nombre, mails, teléfonos y el texto. */
export function leerAvisoDeVenta(texto) {
  const crudo = String(texto ?? "");
  const mails = [...new Set([...crudo.matchAll(/<mailto:([^|>]+)/g)].map((x) => x[1].toLowerCase()).concat((crudo.replace(/<[^>]+>/g, " ").match(MAIL) ?? []).map((x) => x.toLowerCase())))];
  const tels = [...new Set([...crudo.matchAll(/<tel:([^|>]+)/g)].map((x) => finTel(x[1])).concat((crudo.match(/\+?\d[\d\s().-]{8,}\d/g) ?? []).map(finTel)).filter(Boolean))];
  const legible = crudo.replace(/<mailto:[^|>]+\|([^>]+)>/g, "$1").replace(/<tel:[^|>]+\|([^>]+)>/g, "$1").replace(/<@[A-Z0-9]+>/g, "").replace(/[•⁠‪‬]/g, " ").replace(/\s+/g, " ").trim();
  /* El nombre: lo que viene antes del primer mail, teléfono, fecha o «:». */
  const corte = legible.search(/[\w.+-]+@|\+?\d{2,}|:/);
  const nombre = (corte > 0 ? legible.slice(0, corte) : legible.split(" ").slice(0, 4).join(" ")).trim().replace(/[-–,]+$/, "").trim();
  return { nombre, mails, tels, texto: legible.slice(0, 400) };
}

export function crearArchivoSlack({ api, elEquipo, yoId, log = () => {} }) {
  let gente = [];
  const nombreDe = (id) => (id === yoId ? "Julieta" : gente.find((p) => p.id === id)?.nombre ?? id);
  const canales = new Map(); // id → { nombre, privado, miembros:Set }
  let corriendo = false;

  async function subir(filas) {
    if (!filas.length || ensayo() || !hayBase()) return;
    for (let i = 0; i < filas.length; i += 500) {
      await rest("slack_mensajes?on_conflict=canal,ts", { method: "POST", body: filas.slice(i, i + 500), prefer: "resolution=merge-duplicates,return=minimal" });
    }
  }

  async function miembrosDe(id) {
    const ids = [];
    let cursor = "";
    for (let i = 0; i < 20; i++) {
      const r = await api("conversations.members", { channel: id, limit: 500, ...(cursor ? { cursor } : {}) }, { form: true }).catch(() => null);
      ids.push(...(r?.members ?? []));
      cursor = r?.response_metadata?.next_cursor ?? "";
      if (!cursor) break;
    }
    return ids;
  }

  /** Lo que llega en vivo (index.mjs, por cada evento de mensaje en un canal). */
  async function guardar(ev) {
    if (!["channel", "group"].includes(ev.channel_type)) return;
    if (!gente.length) gente = await elEquipo().catch(() => []);
    if (ev.subtype === "message_deleted") {
      if (!ensayo() && hayBase()) await rest(`slack_mensajes?canal=eq.${ev.channel}&ts=eq.${ev.deleted_ts}`, { method: "PATCH", body: { borrado: true, texto: "" }, prefer: "return=minimal" });
      return;
    }
    const m = ev.subtype === "message_changed" ? { ...ev.message, edited: ev.message?.edited ?? { ts: ev.event_ts } } : ev;
    const f = filaDe(ev.channel, m, nombreDe);
    if (!f) return;
    if (!canales.has(ev.channel)) await conocerCanal(ev.channel).catch(() => {});
    await subir([f]);
  }

  async function conocerCanal(id, info) {
    const c = info ?? (await api("conversations.info", { channel: id }, { form: true })).channel;
    const miembros = await miembrosDe(id);
    canales.set(id, { nombre: c.name, privado: Boolean(c.is_private), miembros: new Set(miembros) });
    if (!ensayo() && hayBase()) await rest("slack_canales?on_conflict=id", { method: "POST", body: [{ id, nombre: c.name, privado: Boolean(c.is_private), miembros, actualizadoEn: new Date().toISOString() }], prefer: "resolution=merge-duplicates,return=minimal" });
  }

  async function hilo(canal, ts) {
    const filas = [];
    let cursor = "";
    for (let i = 0; i < 50; i++) {
      const r = await api("conversations.replies", { channel: canal, ts, limit: 200, ...(cursor ? { cursor } : {}) }, { form: true });
      for (const m of r.messages ?? []) if (m.ts !== ts) { const f = filaDe(canal, m, nombreDe); if (f) filas.push(f); }
      cursor = r.response_metadata?.next_cursor ?? "";
      if (!cursor) break;
    }
    return filas;
  }

  /** Trae lo de un canal desde la última pasada (la primera, toda la historia). Los hilos con respuestas nuevas, también. */
  async function ponerAlDia(id, leidoHasta) {
    let cursor = "", ultimo = leidoHasta ?? "0", total = 0;
    for (let i = 0; i < 500; i++) {
      const r = await api("conversations.history", { channel: id, limit: 200, oldest: leidoHasta ?? "0", ...(cursor ? { cursor } : {}) }, { form: true });
      const filas = [];
      for (const m of r.messages ?? []) {
        const f = filaDe(id, m, nombreDe);
        if (f) filas.push(f);
        if (Number(m.ts) > Number(ultimo)) ultimo = m.ts;
        if (m.reply_count && (!leidoHasta || Number(m.latest_reply ?? 0) > Number(leidoHasta))) filas.push(...await hilo(id, m.ts).catch(() => []));
      }
      await subir(filas);
      total += filas.length;
      cursor = r.response_metadata?.next_cursor ?? "";
      if (!cursor) break;
    }
    return { ultimo, total };
  }

  /** La pasada: todos los canales donde está, al día. */
  async function sincronizar() {
    if (corriendo || !hayBase()) return;
    corriendo = true;
    try {
      gente = await elEquipo().catch(() => gente);
      const guardados = new Map(((await rest("slack_canales?select=id,leidoHasta")) ?? []).map((c) => [c.id, c.leidoHasta]));
      let cursor = "", traidos = 0, n = 0;
      for (let i = 0; i < 20; i++) {
        const r = await api("conversations.list", { types: "public_channel,private_channel", exclude_archived: true, limit: 200, ...(cursor ? { cursor } : {}) }, { form: true });
        for (const c of (r.channels ?? []).filter((x) => x.is_member)) {
          try {
            await conocerCanal(c.id, c);
            const { ultimo, total } = await ponerAlDia(c.id, guardados.get(c.id));
            traidos += total; n++;
            if (!ensayo()) await rest(`slack_canales?id=eq.${c.id}`, { method: "PATCH", body: { leidoHasta: ultimo }, prefer: "return=minimal" });
          } catch (e) { log(`Archivo de Slack: #${c.name}: ${e.message}`); }
        }
        cursor = r.response_metadata?.next_cursor ?? "";
        if (!cursor) break;
      }
      log(`Archivo de Slack: ${n} canales al día${traidos ? ` (${traidos} mensajes nuevos)` : ""}.`);
    } finally { corriendo = false; }
  }

  /** Los canales en los que está esta persona (lo de la base, que incluye los miembros). */
  async function canalesDe(slackId) {
    const filas = (await rest(`slack_canales?select=id,nombre,miembros&miembros=cs.{${slackId}}`)) ?? [];
    return filas;
  }

  /** Para el agente: lo que se dijo en los canales donde está esta persona, en todo el historial. */
  async function buscar(slackId, { texto = "", dias = 30, canal = "", desde = "", hasta = "" } = {}) {
    if (!hayBase()) return { error: "El archivo de Slack no está disponible." };
    if (!gente.length) gente = await elEquipo().catch(() => []);
    let suyos = await canalesDe(slackId);
    if (canal) suyos = suyos.filter((c) => c.nombre === String(canal).replace(/^#/, "").toLowerCase());
    if (!suyos.length) return { mensajes: [], cantidad: 0, nota: canal ? `No estás en #${canal} o no existe.` : "No estás en ningún canal donde esté yo." };
    const nombre = new Map(suyos.map((c) => [c.id, c.nombre]));
    const q = new URLSearchParams({ select: "canal,ts,hilo,autor,texto,archivos,fecha", borrado: "eq.false", order: "fecha.desc", limit: "80" });
    q.append("canal", `in.(${suyos.map((c) => c.id).join(",")})`);
    const ini = desde ? `${desde}T03:00:00Z` : new Date(Date.now() - Math.min(Number(dias) || 30, 3650) * 86_400_000).toISOString();
    q.append("fecha", `gte.${ini}`);
    if (hasta) q.append("fecha", `lt.${new Date(Date.parse(`${hasta}T03:00:00Z`) + 86_400_000).toISOString()}`);
    const palabras = String(texto).toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}@.+-]/gu, "")).filter((w) => w.length > 2).slice(0, 8);
    if (palabras.length) q.append("or", `(${palabras.flatMap((w) => [`texto.ilike.*${w}*`, `autor.ilike.*${w}*`]).join(",")})`);
    const filas = (await rest(`slack_mensajes?${q}`)) ?? [];
    const legible = (t) => String(t).replace(/<@([A-Z0-9]+)>/g, (m, id) => `@${nombreDe(id)}`).replace(/<mailto:[^|>]+\|([^>]+)>/g, "$1").replace(/<tel:[^|>]+\|([^>]+)>/g, "$1");
    const lineas = filas.reverse().map((m) => {
      const hora = new Date(Date.parse(m.fecha) - 3 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
      return `${hora} #${nombre.get(m.canal)}${m.hilo ? " (en hilo)" : ""} — ${m.autor}: ${legible(m.texto).slice(0, 600)}${m.archivos?.length ? ` [${m.archivos.map((a) => a.nombre).join(", ")}]` : ""}`;
    });
    return { mensajes: lineas, cantidad: lineas.length, nota: filas.length === 80 ? "Mostré los 80 más nuevos: afiná con texto, canal o fechas." : undefined, horas: "hora de Argentina" };
  }

  /** Los avisos de venta de #llamadas-de-venta en esos días (de Argentina), leídos: quién la pasó, cliente, mails, teléfonos. */
  async function ventasDelCanal(slackId, desde, hasta) {
    const c = (await canalesDe(slackId)).find((x) => x.nombre === CANAL_VENTAS);
    if (!c) return null;
    if (!gente.length) gente = await elEquipo().catch(() => []);
    const q = new URLSearchParams({ select: "ts,usuario,autor,texto,fecha", canal: `eq.${c.id}`, hilo: "is.null", borrado: "eq.false", order: "fecha.asc", limit: "500" });
    q.append("fecha", `gte.${desde}T03:00:00Z`);
    q.append("fecha", `lt.${new Date(Date.parse(`${hasta}T03:00:00Z`) + 86_400_000).toISOString()}`);
    const filas = (await rest(`slack_mensajes?${q}`)) ?? [];
    return filas.map((m) => ({ ...leerAvisoDeVenta(m.texto), quien: m.autor, quienSlack: m.usuario, cuando: new Date(Date.parse(m.fecha) - 3 * 3600_000).toISOString().slice(0, 16).replace("T", " "), ts: m.ts }))
      .filter((a) => a.mails.length || a.tels.length); // los que no traen ni mail ni teléfono son charla, no avisos de venta
  }

  /** Un aviso de #llamadas-de-venta por cliente (nombre, mail o teléfono), con lo que le contestaron en el hilo. */
  async function avisoDe(slackId, buscar, dias = 30) {
    const c = (await canalesDe(slackId)).find((x) => x.nombre === CANAL_VENTAS);
    if (!c) return null;
    if (!gente.length) gente = await elEquipo().catch(() => []);
    const q = new URLSearchParams({ select: "ts,usuario,autor,texto,fecha", canal: `eq.${c.id}`, hilo: "is.null", borrado: "eq.false", order: "fecha.desc", limit: "300" });
    q.append("fecha", `gte.${new Date(Date.now() - dias * 86_400_000).toISOString()}`);
    const filas = (await rest(`slack_mensajes?${q}`)) ?? [];
    const b = String(buscar).toLowerCase().trim(), tel = finTel(buscar), palabras = normNombre(buscar);
    const m = filas.find((x) => { const a = leerAvisoDeVenta(x.texto); return (b.includes("@") && a.mails.includes(b)) || (tel && a.tels.includes(tel)) || (palabras.length && palabras.every((w) => normNombre(a.nombre).includes(w))); });
    if (!m) return { encontrado: false };
    const hilo = (await rest(`slack_mensajes?select=autor,texto,fecha&canal=eq.${c.id}&hilo=eq.${m.ts}&borrado=eq.false&order=fecha.asc&limit=50`)) ?? [];
    const quien = gente.find((p) => p.id === m.usuario);
    return { encontrado: true, ts: m.ts, canal: c.id, ...leerAvisoDeVenta(m.texto), crudo: m.texto.replace(/<@([A-Z0-9]+)>/g, (x, id) => `@${nombreDe(id)}`),
      quien: m.autor, quienMail: quien?.mail ?? null, cuando: new Date(Date.parse(m.fecha) - 3 * 3600_000).toISOString().slice(0, 16).replace("T", " "),
      hilo: hilo.map((h) => `${h.autor}: ${h.texto}`) };
  }

  return {
    guardar, sincronizar, buscar, ventasDelCanal, avisoDe,
    arrancar() {
      if (!hayBase()) return;
      sincronizar().catch((e) => log(`Archivo de Slack: ${e.message}`));
      setInterval(() => sincronizar().catch((e) => log(`Archivo de Slack: ${e.message}`)), 30 * 60_000);
    },
  };
}

/** Cruza los avisos del canal con las ventas del ERP: mail, teléfono (últimos 8 dígitos) o nombre (2 palabras en común). */
/* La tolerancia (Juan, 10/12): el closer pasa la venta a Slack en el momento y la carga en el ERP hasta el fin del día.
   Con menos de 5 horas está «en tiempo»; después, «pendiente» (tiene hasta el fin del día); de un día que ya terminó,
   «atrasada». Sólo la atrasada es un problema; lo otro se informa como diferencia, sin retar a nadie. */
export const TOLERANCIA_HORAS = 5;
/** El día de Argentina de una fecha del ERP (puede venir con hora en UTC: «2026-12-10 19:11:43+00»). */
export const diaAR = (f) => { const s = String(f ?? ""); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const t = Date.parse(s.replace(" ", "T")); return Number.isNaN(t) ? s.slice(0, 10) : new Date(t - 3 * 3_600_000).toISOString().slice(0, 10); };
export function plazoDeCarga(cuando, ahora = new Date()) {
  const aviso = Date.parse(`${String(cuando).replace(" ", "T")}:00-03:00`);
  const horas = Math.max(0, (ahora.getTime() - aviso) / 3_600_000);
  const hoyAR = new Date(ahora.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  const estado = String(cuando).slice(0, 10) < hoyAR ? "atrasada" : horas < TOLERANCIA_HORAS ? "en tiempo" : "pendiente";
  return { estado, horas: Math.round(horas * 10) / 10 };
}

export function cruzarVentas(avisos, ventas, leads, equipo = [], rango = null, ahora = new Date()) {
  const leadDe = new Map(leads.map((l) => [l.id, l]));
  const nombreEq = new Map(equipo.map((e) => [e.id, e.nombre]));
  const usadas = new Set();
  const conVenta = (a) => ventas.find((v) => {
    if (usadas.has(v.id)) return false;
    const l = leadDe.get(v.contactoId) ?? {};
    if (l.email && a.mails.includes(String(l.email).toLowerCase().trim())) return true;
    if (finTel(l.telefono) && a.tels.includes(finTel(l.telefono))) return true;
    const n1 = new Set(normNombre(a.nombre)), n2 = normNombre(v.contactoNombre || l.nombre);
    return n2.filter((w) => n1.has(w)).length >= 2;
  });
  const fila = (v) => ({ cliente: v.contactoNombre, fecha: diaAR(v.fecha), cargadaEl: String(v.creadoEn ?? "").slice(0, 10), estado: v.estado, monto: v.precioAcordado, moneda: v.moneda, closer: nombreEq.get(v.closerId) ?? null });
  const avisadas = [], sinCargar = [];
  for (const a of avisos) {
    const v = conVenta(a);
    if (v) { usadas.add(v.id); avisadas.push({ aviso: `${a.cuando} ${a.quien}: ${a.texto.slice(0, 160)}`, venta: fila(v) }); }
    else sinCargar.push({ cliente: a.nombre, quien: a.quien, cuando: a.cuando, ...plazoDeCarga(a.cuando, ahora), aviso: a.texto.slice(0, 300) });
  }
  return { avisadas, sinCargar, ventasSinAviso: ventas.filter((v) => !usadas.has(v.id) && (!rango || (diaAR(v.fecha) >= rango.desde && diaAR(v.fecha) <= rango.hasta))).map(fila) };
}
