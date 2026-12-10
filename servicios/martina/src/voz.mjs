/* Notas de voz de Julieta: la respuesta escrita se pasa a cómo lo diría hablando (ESTILO_VOZ), se convierte en audio con
   ElevenLabs (la voz de Rita) y se sube al hilo de Slack. Si algo falla, quien llama manda el texto como siempre. */
import { clienteClaude } from "./motor-charla.mjs";
import { spawn } from "node:child_process";
import { config } from "./config.mjs";
import { ESTILO_VOZ } from "./personalidad.mjs";
import { api } from "./slack.mjs";

const client = clienteClaude("Voz");

export const hayVoz = () => Boolean(config.elevenKey);

/** De la respuesta escrita a 1–3 audios hablados. */
export async function guionDeAudio(texto, contexto = {}) {
  const partes = [];
  if (contexto.mensaje) partes.push(`Lo que le dijeron a Julieta:\n${contexto.mensaje}`);
  if (contexto.tareas?.length) partes.push(`Tareas que Julieta dejó propuestas (salen como tarjetas abajo para aprobar):\n${contexto.tareas.map((t) => `- ${t}`).join("\n")}`);
  partes.push(`Respuesta escrita de Julieta:\n${texto}`);
  const r = await client.messages.create({
    model: config.modelo, max_tokens: 1200,
    system: ESTILO_VOZ,
    messages: [{ role: "user", content: partes.join("\n\n") }],
  });
  const hablado = r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  return hablado.split(/\n\s*---\s*\n/).map((p) => p.trim()).filter(Boolean).slice(0, 3);
}

/** Acelera el mp3 sin cambiar el tono (ffmpeg atempo). Si ffmpeg no está o falla, devuelve el original. */
export function acelerar(mp3, factor = config.vozVelocidad) {
  if (!factor || Math.abs(factor - 1) < 0.01) return Promise.resolve(mp3);
  return new Promise((ok) => {
    let p;
    try { p = spawn("ffmpeg", ["-v", "error", "-i", "pipe:0", "-filter:a", `atempo=${factor}`, "-b:a", "128k", "-f", "mp3", "pipe:1"]); }
    catch { return ok(mp3); }
    const trozos = [];
    p.stdout.on("data", (d) => trozos.push(d));
    p.on("error", () => ok(mp3));
    p.on("close", (codigo) => { const sale = Buffer.concat(trozos); ok(codigo === 0 && sale.length > 1000 ? sale : mp3); });
    p.stdin.on("error", () => {});
    p.stdin.end(mp3);
  });
}

/** Texto → mp3 con la voz de Julieta. */
export async function hablar(texto) {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${config.vozId}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": config.elevenKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text: texto, model_id: config.vozModelo,
      /* Más cadencia (Juan, 08/12: «más dinámica»): menos estabilidad y más estilo. */
      voice_settings: { stability: 0.3, similarity_boost: 0.75, style: 0.35, speed: 1, use_speaker_boost: true } }),
  });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return acelerar(Buffer.from(await r.arrayBuffer()));
}

/** Sube el audio al hilo (necesita el permiso files:write en la app de Slack). */
export async function subirAudio(canal, hilo, bytes, nombre) {
  const u = await api("files.getUploadURLExternal", { filename: nombre, length: String(bytes.length) }, { form: true });
  const s = await fetch(u.upload_url, { method: "POST", body: bytes });
  if (!s.ok) throw new Error(`subida ${s.status}`);
  await api("files.completeUploadExternal", { files: [{ id: u.file_id, title: "nota de voz" }], channel_id: canal, ...(hilo ? { thread_ts: hilo } : {}) });
  /* Slack publica el archivo en segundo plano: si se sube el siguiente antes de que éste aparezca, pueden salir al revés
     (Juan, 07/12: «se mandó primero el último»). Esperamos a que figure compartido en el canal. */
  for (let i = 0; i < 20; i++) {
    await new Promise((ok) => setTimeout(ok, 700));
    const f = await api("files.info", { file: u.file_id }, { form: true }).catch(() => null);
    const sh = f?.file?.shares ?? {};
    if (Object.keys(sh.public ?? {}).length || Object.keys(sh.private ?? {}).length) break;
  }
}

/** Contesta en audios. Devuelve false si no pudo, para que se mande el texto. */
export async function contestarConVoz(canal, hilo, texto, log = console.log, contexto = {}) {
  if (!hayVoz()) return false;
  try {
    const partes = await guionDeAudio(texto, contexto);
    if (!partes.length) return false;
    const audios = await Promise.all(partes.map(hablar));
    for (const [i, a] of audios.entries()) await subirAudio(canal, hilo, a, `martina-${Date.now()}-${i + 1}.mp3`);
    return true;
  } catch (e) {
    log(`Voz: ${e.message}`);
    return false;
  }
}
