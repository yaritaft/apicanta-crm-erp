/* Archivo de Fathom en Supabase (Juan, 07/12: «que toda la data de transcripciones se vaya guardando en un RAG en
   Supabase, así Martina consulta ahí y no procesa llamadas de Fathom directamente»).

   Es el ÚNICO que habla con Fathom. Cada 5 minutos trae las reuniones nuevas (todas: internas, llamadas de venta,
   clases) con su transcripción y su resumen, y las guarda en fathom_reuniones + fathom_fragmentos con la función
   martina_guardar_reunion (sólo service_role). Todo lo demás (las tareas de las reuniones, las búsquedas) lee de
   Supabase.

   Arranca trayendo la historia desde MARTINA_FATHOM_DESDE (por defecto 01/06/2026), de a pocas páginas por vuelta para
   no chocar con el límite de Fathom, y después sigue con lo nuevo. Se puede cortar y retomar: lo que guarda es
   idempotente y el estado (cursor y fecha) queda en datos/archivo-fathom.json. */
import fs from "node:fs";
import path from "node:path";
import { config, DATOS } from "./config.mjs";

const ARCH = path.join(DATOS, "archivo-fathom.json");
const leer = () => { try { return JSON.parse(fs.readFileSync(ARCH, "utf8")); } catch { return {}; } };
const guardar = (e) => { fs.mkdirSync(DATOS, { recursive: true }); fs.writeFileSync(ARCH, JSON.stringify(e)); };

const YARI = (process.env.MARTINA_FATHOM_PERSONALES || "yari.taft@gmail.com,yari@apicanta.com").split(",").map((x) => x.trim().toLowerCase());
let equipoCache = { en: 0, mails: new Set() };
async function mailsEquipo() {
  if (Date.now() - equipoCache.en < 30 * 60_000) return equipoCache.mails;
  const h = { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}` };
  const u = config.supabaseUrl.replace(/\/$/, "");
  const [a, b] = await Promise.all([
    fetch(`${u}/rest/v1/usuarios_permitidos?select=email`, { headers: h }).then((r) => r.json()),
    fetch(`${u}/rest/v1/equipo?select=email&activo=is.true`, { headers: h }).then((r) => r.json()),
  ]);
  equipoCache = { en: Date.now(), mails: new Set([...a, ...b].map((x) => String(x.email ?? "").toLowerCase()).filter(Boolean)) };
  return equipoCache.mails;
}
const esInterna = (fila, mails) => {
  const inv = fila.invitados.map((x) => x.email).filter(Boolean);
  return inv.length >= 2 && inv.every((x) => mails.has(x));
};

export const hayFathom = () => Boolean(config.fathomKey || (config.erpUrl && config.supabaseServicio));

async function pedirFathom(q) {
  /* Con clave propia, directo a Fathom; si no, por el ERP, que la tiene secreta en Vercel. */
  return config.fathomKey
    ? fetch(`https://api.fathom.ai/external/v1/meetings?${q}`, { headers: { "X-Api-Key": config.fathomKey } })
    : fetch(`${config.erpUrl}/api/martina/fathom?${q}`, { headers: { Authorization: `Bearer ${config.supabaseServicio}` } });
}

export async function rpcServicio(fn, args) {
  const r = await fetch(`${config.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn} ${r.status} ${(await r.text()).slice(0, 160)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

const segundos = (ts) => {
  const p = String(ts ?? "").split(":").map(Number);
  if (!p.length || p.some(Number.isNaN)) return null;
  return p.reduce((a, b) => a * 60 + b, 0);
};

/** Parte la transcripción en fragmentos de ~1.500 caracteres, sin cortar a nadie a mitad de frase. */
export function fragmentar(transcript, titulo = "") {
  const lineas = (transcript ?? []).map((x) => ({
    t: `${x.speaker?.display_name ?? "?"}: ${String(x.text ?? "").trim()}`,
    s: segundos(x.timestamp),
  })).filter((x) => x.t.length > 3);
  const out = [];
  let actual = [], largo = 0, desde = null;
  const cerrar = () => {
    if (!actual.length) return;
    out.push({ n: out.length, desde_seg: desde, texto: `[${titulo}]\n${actual.join("\n")}` });
    actual = []; largo = 0; desde = null;
  };
  for (const l of lineas) {
    if (largo + l.t.length > 1500 && actual.length) cerrar();
    if (desde == null) desde = l.s;
    actual.push(l.t); largo += l.t.length + 1;
  }
  cerrar();
  return out;
}

function aFila(m) {
  const titulo = m.title ?? m.meeting_title ?? "Reunión";
  const invitados = (m.calendar_invitees ?? []).map((x) => ({ nombre: x.name ?? "", email: String(x.email ?? "").toLowerCase(), externo: Boolean(x.is_external) }));
  const grabo = String(m.recorded_by?.email ?? "").toLowerCase();
  const transcript = m.transcript ?? [];
  return {
    id: String(m.recording_id ?? m.url ?? ""),
    titulo,
    inicio: m.recording_start_time ?? m.scheduled_start_time ?? m.created_at ?? null,
    fin: m.recording_end_time ?? m.scheduled_end_time ?? null,
    url: m.url ?? null,
    share_url: m.share_url ?? null,
    grabo_email: grabo || null,
    invitados,
    emails: [...invitados.map((x) => x.email), grabo].filter(Boolean),
    resumen: m.default_summary?.markdown_formatted ?? null,
    transcripcion: transcript.map((x) => `${x.speaker?.display_name ?? "?"}: ${x.text ?? ""}`).join("\n"),
    fragmentos: fragmentar(transcript, titulo),
  };
}

export function crearArchivoFathom({ log, alGuardar = async () => {} }) {
  let corriendo = false;

  async function correr({ paginas = 4 } = {}) {
    if (corriendo) return "ya estoy archivando";
    if (!hayFathom()) return "no tengo cómo llegar a Fathom";
    corriendo = true;
    let guardadas = 0, nuevas = 0;
    try {
      const e = leer();
      e.desde ??= process.env.MARTINA_FATHOM_DESDE || "2026-06-01T00:00:00Z";
      for (let i = 0; i < paginas; i++) {
        const q = new URLSearchParams({ created_after: e.desde, include_transcript: "true", include_summary: "true" });
        if (e.cursor) q.set("cursor", e.cursor);
        const r = await pedirFathom(q);
        if (r.status === 429) break; // límite de Fathom: sigue en la próxima vuelta
        if (!r.ok) throw new Error(`Fathom ${r.status}`);
        const j = await r.json();
        for (const m of j.items ?? []) {
          const fila = aFila(m);
          if (!fila.id) continue;
          /* Regla de Yari (30/09): sus reuniones personales nunca se guardan. De lo que graba él, sólo las internas
             (todos los invitados son del equipo, al menos dos). */
          if (YARI.includes(fila.grabo_email ?? "") && !esInterna(fila, await mailsEquipo())) continue;
          if (await rpcServicio("martina_guardar_reunion", { p: fila })) nuevas++;
          guardadas++;
          const creado = m.created_at ?? fila.inicio;
          if (creado && (!e.techo || creado > e.techo)) e.techo = creado;
        }
        e.cursor = j.next_cursor || null;
        if (!e.cursor) {
          // Terminó la pasada: la próxima arranca desde lo más nuevo que vio.
          if (e.techo) e.desde = e.techo;
          e.techo = null;
          guardar(e);
          break;
        }
        guardar(e);
      }
      if (guardadas) log(`Archivo de Fathom: ${guardadas} reunión(es) guardada(s), ${nuevas} nueva(s)${e.cursor ? " (sigue la historia)" : ""}.`);
      if (guardadas) await alGuardar();
      return `archivo de Fathom: ${guardadas} guardada(s), ${nuevas} nueva(s)${e.cursor ? ", todavía trayendo la historia" : ""}`;
    } catch (err) {
      log(`Archivo de Fathom: ${err.message}`);
      return `archivo de Fathom: ${err.message}`;
    } finally { corriendo = false; }
  }

  return {
    correr,
    arrancar() {
      if (!hayFathom()) { log("Archivo de Fathom: no tengo cómo llegar a Fathom."); return; }
      log(`Archivo de Fathom: leo ${config.fathomKey ? "con clave propia" : "por el ERP"} y guardo en Supabase.`);
      setTimeout(() => correr().catch(() => {}), 60_000);
      setInterval(() => correr().catch(() => {}), 5 * 60_000);
    },
  };
}
