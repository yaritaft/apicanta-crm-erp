/* El QC de cada llamada de venta, publicado en Slack.

   El ERP analiza la llamada y deja en qc_llamadas.slack el texto listo ({canal, mensaje, hilo[]}).
   Martina sólo lo publica: el mensaje en el canal y cada parte del informe largo como respuesta
   en el hilo. Después lo marca como enviado.

   No lee qc_llamadas directo: usa dos funciones de la base (security definer, sólo para
   service_role) que devuelven el texto a publicar y nada más. Así la clave de servicio sigue sin
   leer datos del ERP; sólo pasa lo que el ERP ya armó para Slack.

   Si Slack falla a mitad de un hilo, lo publicado se guarda en datos/qc-slack.json y en la vuelta
   siguiente sigue desde la parte que faltaba, sin repetir el mensaje principal. */
import fs from "node:fs";
import path from "node:path";
import { config, DATOS } from "./config.mjs";

const ARCH = path.join(DATOS, "qc-slack.json");
const CADA = 3 * 60_000;

const leer = () => { try { return JSON.parse(fs.readFileSync(ARCH, "utf8")); } catch { return {}; } };
const guardar = (e) => { fs.mkdirSync(DATOS, { recursive: true }); fs.writeFileSync(ARCH, JSON.stringify(e)); };

async function rpc(fn, args) {
  const r = await fetch(`${config.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn} ${r.status} ${(await r.text()).slice(0, 160)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

export function crearQcSlack({ api, log }) {
  let corriendo = false;

  async function publicar(fila, estado) {
    const s = fila.slack ?? {};
    const canal = s.canal;
    const hilo = Array.isArray(s.hilo) ? s.hilo.filter((x) => String(x ?? "").trim()) : [];
    if (!canal || !String(s.mensaje ?? "").trim()) throw new Error("sin canal o sin mensaje");
    const p = estado[fila.id] ?? { ts: null, partes: 0 };
    if (!p.ts) {
      const r = await api("chat.postMessage", { channel: canal, text: s.mensaje, unfurl_links: false, unfurl_media: false });
      p.ts = r.ts; estado[fila.id] = p; guardar(estado);
    }
    while (p.partes < hilo.length) {
      await api("chat.postMessage", { channel: canal, thread_ts: p.ts, text: hilo[p.partes], unfurl_links: false, unfurl_media: false });
      p.partes += 1; guardar(estado);
    }
    await rpc("martina_qc_enviado", { p_id: String(fila.id), p_ts: p.ts });
    delete estado[fila.id]; guardar(estado);
  }

  async function correr() {
    if (corriendo) return "ya estoy publicando";
    if (!config.supabaseUrl || !config.supabaseServicio) return "sin base, no publico QC";
    corriendo = true;
    try {
      const filas = (await rpc("martina_qc_pendientes", { p_limite: 5 })) ?? [];
      if (!filas.length) return "no había QC para publicar";
      const estado = leer();
      let ok = 0;
      for (const f of filas) {
        try { await publicar(f, estado); ok += 1; }
        catch (e) { log(`QC ${f.id}: ${e.message} (reintento en la próxima vuelta)`); }
      }
      const r = `QC en Slack: publiqué ${ok} de ${filas.length}.`;
      log(r);
      return r;
    } catch (e) {
      // Antes de que el ERP corra su SQL, las funciones no existen: no llenar el log.
      if (!/404|PGRST202/.test(e.message)) log(`QC en Slack: ${e.message}`);
      return `QC en Slack: ${e.message}`;
    } finally { corriendo = false; }
  }

  return { correr, arrancar: () => { setTimeout(correr, 30_000); setInterval(correr, CADA); } };
}
