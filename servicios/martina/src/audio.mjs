/* Audio → texto, todo en la Mac: Whisper (mlx, el mismo modelo que usa el cerebro de Yari).
   No cuesta nada por audio y el audio no sale de la máquina. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "./config.mjs";

const correr = promisify(execFile);

export function esAudio(archivo) {
  const m = (archivo?.mimetype || "").toLowerCase();
  return m.startsWith("audio/") || archivo?.subtype === "slack_audio" || /\.(m4a|mp3|wav|ogg|opus|webm|aac)$/i.test(archivo?.name || "");
}

export async function transcribir(bytes, nombre = "audio") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "martina-"));
  try {
    const crudo = path.join(dir, `crudo${path.extname(nombre) || ".bin"}`);
    const wav = path.join(dir, "audio.wav");
    fs.writeFileSync(crudo, bytes);
    await correr("ffmpeg", ["-y", "-loglevel", "error", "-i", crudo, "-ac", "1", "-ar", "16000", wav]);
    await correr("mlx_whisper", [wav, "--model", config.whisperModelo, "--language", "es",
      "--output-format", "txt", "--output-dir", dir, "--output-name", "texto", "--verbose", "False"],
    { maxBuffer: 20 * 1024 * 1024, timeout: 10 * 60_000 });
    return fs.readFileSync(path.join(dir, "texto.txt"), "utf8").trim();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
