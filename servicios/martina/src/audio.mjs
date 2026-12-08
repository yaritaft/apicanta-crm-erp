/* Audio → texto sin mandar el audio a ningún servicio de afuera (no cuesta nada por audio).
   - En la Mac: mlx_whisper (el mismo modelo que usa el cerebro de Yari).
   - En el VPS (Linux, sin GPU ni compilador): Whisper en CPU con @huggingface/transformers.
     El modelo se carga una sola vez y queda en memoria (~2,7 GB con el codificador en q8: misma calidad que fp32, 40 % menos RAM); 12 s de audio tardan ~12 s. */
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

export async function transcribir(bytes, nombre = "audio") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "martina-"));
  try {
    const crudo = path.join(dir, `crudo${path.extname(nombre) || ".bin"}`);
    fs.writeFileSync(crudo, bytes);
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
