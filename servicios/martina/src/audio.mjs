/* Audio → texto.
   - En el VPS: la API de OpenAI (30/12, pedido de Juan). El audio sale del servidor y se paga por minuto.
   - En la Mac: mlx_whisper (el mismo modelo que usa el cerebro de Yari).
   - MARTINA_WHISPER_MOTOR=transformers vuelve al Whisper local en CPU: ocupa ~3 GB de disco (se baja solo) y queda en memoria. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config, RAIZ } from "./config.mjs";

const correr = promisify(execFile);

/* Whisper a veces se traba al final del audio (silencio) e inventa una frase que repite muchas veces
   (ensayo del lanzamiento, 08/12: «Gracias Martí, el miércoles a la tarde.» ×9 al final del audio de Yari).
   Una línea que aparece 3 veces o más es invento de la máquina: se saca entera. Dos seguidas iguales quedan en una. */
export function limpiarRepeticiones(texto) {
  const lineas = String(texto ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const norma = (l) => l.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ñ ]/g, "").replace(/\s+/g, " ").trim();
  const veces = new Map();
  for (const l of lineas) veces.set(norma(l), (veces.get(norma(l)) ?? 0) + 1);
  const fuera = [];
  for (const l of lineas) {
    const n = norma(l);
    if (!n || veces.get(n) >= 3) continue;
    if (fuera.length && norma(fuera.at(-1)) === n) continue;
    fuera.push(l);
  }
  return fuera.join("\n");
}

export function esAudio(archivo) {
  const m = (archivo?.mimetype || "").toLowerCase();
  return m.startsWith("audio/") || archivo?.subtype === "slack_audio" || /\.(m4a|mp3|wav|ogg|opus|webm|aac)$/i.test(archivo?.name || "");
}

let asr = null; // la tubería de transformers.js, una sola por proceso
async function tuberia() {
  if (!asr) {
    asr = (async () => {
      const { pipeline, env } = await import("@huggingface/transformers");
      env.cacheDir = process.env.MARTINA_MODELOS || path.join(RAIZ, "modelos");
      return pipeline("automatic-speech-recognition", config.whisperModelo,
        { dtype: { encoder_model: "q8", decoder_model_merged: "q4" } });
    })().catch((e) => { asr = null; throw e; });
  }
  return asr;
}

/** Para precargar el modelo al arrancar y que el primer audio no espere la carga. */
export async function prepararAudio() {
  if (config.whisperMotor === "transformers") await tuberia();
}

/* OpenAI corta en 25 MB y en 25 minutos por pedido: los audios largos van en trozos de 10 minutos. */
async function conOpenAI(crudo, dir) {
  if (!config.openaiKey) throw new Error("Falta OPENAI_API_KEY");
  await correr("ffmpeg", ["-y", "-loglevel", "error", "-i", crudo, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
    "-f", "segment", "-segment_time", "600", path.join(dir, "trozo%03d.mp3")]);
  const textos = [];
  for (const trozo of fs.readdirSync(dir).filter((f) => f.startsWith("trozo")).sort()) {
    textos.push(await pedirTexto(fs.readFileSync(path.join(dir, trozo))));
  }
  return textos.filter(Boolean).join(" ").replace(/([.!?])\s+/g, "$1\n");
}

/* Reintenta sólo lo pasajero (sin red, error del lado de ellos, demasiados pedidos). Sin saldo o con la clave mal, falla en el acto. */
async function pedirTexto(mp3) {
  for (let intento = 1; ; intento++) {
    const form = new FormData();
    form.append("file", new Blob([mp3], { type: "audio/mpeg" }), "audio.mp3");
    form.append("model", config.openaiModelo);
    form.append("language", "es");
    let estado = 0;
    let motivo = "";
    try {
      const r = await fetch("https://api.openai.com/v1/audio/transcriptions",
        { method: "POST", headers: { authorization: `Bearer ${config.openaiKey}` }, body: form, signal: AbortSignal.timeout(180_000) });
      if (r.ok) return String((await r.json()).text ?? "").trim();
      estado = r.status;
      motivo = await r.json().then((j) => j?.error?.code || j?.error?.type || "", () => "");
    } catch (e) {
      motivo = e.name;
    }
    const pasajero = estado === 0 || estado >= 500 || (estado === 429 && motivo !== "insufficient_quota");
    if (!pasajero || intento === 3) throw new Error(`OpenAI no transcribió (${estado || "sin respuesta"}${motivo ? `, ${motivo}` : ""})`);
    await new Promise((listo) => setTimeout(listo, 2000 * intento));
  }
}

export async function transcribir(bytes, nombre = "audio") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "martina-"));
  try {
    const crudo = path.join(dir, `crudo${path.extname(nombre) || ".bin"}`);
    fs.writeFileSync(crudo, bytes);
    if (config.whisperMotor === "openai") return await conOpenAI(crudo, dir);
    if (config.whisperMotor === "transformers") {
      const pcm = path.join(dir, "audio.f32");
      await correr("ffmpeg", ["-y", "-loglevel", "error", "-i", crudo, "-ac", "1", "-ar", "16000", "-f", "f32le", pcm]);
      const b = fs.readFileSync(pcm);
      const n = Math.floor(b.length / 4); // copia alineada: el Buffer puede no empezar en múltiplo de 4
      const audio = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + n * 4));
      const r = await (await tuberia())(audio, { language: "spanish", task: "transcribe", chunk_length_s: 30 });
      return limpiarRepeticiones((r?.text || "").replace(/([.!?])\s+/g, "$1\n"));
    }
    const wav = path.join(dir, "audio.wav");
    await correr("ffmpeg", ["-y", "-loglevel", "error", "-i", crudo, "-ac", "1", "-ar", "16000", wav]);
    await correr("mlx_whisper", [wav, "--model", config.whisperModelo, "--language", "es",
      "--output-format", "txt", "--output-dir", dir, "--output-name", "texto", "--verbose", "False",
      "--condition-on-previous-text", "False"],
    { maxBuffer: 20 * 1024 * 1024, timeout: 10 * 60_000 });
    return limpiarRepeticiones(fs.readFileSync(path.join(dir, "texto.txt"), "utf8"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
