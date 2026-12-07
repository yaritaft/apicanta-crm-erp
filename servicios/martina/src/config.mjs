/* Configuración de Martina. Las claves NO viven acá: se leen del .env.local del ERP
   (erp-martina/.env.local, que git ignora), donde las dejó scripts/cargar-clave.sh.
   Nunca imprimir una clave: sólo se dice si está o no. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.resolve(aqui, "..");
export const DATOS = path.join(RAIZ, "datos");

function leerJson(archivo) {
  try { return JSON.parse(fs.readFileSync(archivo, "utf8")); } catch { return {}; }
}

function leerEnv(archivo) {
  if (!fs.existsSync(archivo)) return {};
  const fuera = {};
  for (const linea of fs.readFileSync(archivo, "utf8").split("\n")) {
    const m = linea.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) fuera[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return fuera;
}

/* En la Mac, el .env.local del ERP; en el VPS, el archivo que diga MARTINA_ENV (chmod 600, fuera del código). */
const archivoEnv = process.env.MARTINA_ENV || path.resolve(RAIZ, "../../.env.local");
const env = { ...leerEnv(archivoEnv), ...process.env };

export const config = {
  slackApp: env.SLACK_APP_TOKEN ?? "",
  slackBot: env.SLACK_BOT_TOKEN ?? "",
  /* Mientras se prueba, Martina sólo le contesta a estas personas (mails de Slack, separados por coma).
     Vacío = le contesta a cualquiera del Slack. */
  soloPara: (env.MARTINA_SOLO ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  /* Juan (07/12 noche): Sonnet 5.5 para todo, la inteligencia vive en el VPS. */
  modelo: env.MARTINA_MODELO || "claude-sonnet-5-5",
  /* La base del ERP. La clave de servicio sólo abre sesiones de la persona que pregunta (ver base.mjs). */
  supabaseUrl: env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "",
  supabasePublica: env.SUPABASE_PUBLICA || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
  supabaseServicio: env.SUPABASE_SERVICE_ROLE_KEY || "",
  /* Escribir tareas en el ERP (crear, editar, borrar, aprobar). Apagado hasta publicar /tareas:
     si no, las tareas y sus avisos de la campanita apuntan a una pantalla que la gente no tiene. */
  escribeERP: env.MARTINA_ESCRIBE_ERP === "1",
  /* Proyecto donde caen las tareas que no dicen de qué proyecto son. */
  proyectoPorDefecto: env.MARTINA_PROYECTO || "",
  mailsSlack: leerJson(path.join(RAIZ, "mails-slack.json")),
  /* Audio: en la Mac mlx_whisper (Apple); en Linux, Whisper en CPU con transformers.js (sin compilar nada). */
  whisperMotor: env.MARTINA_WHISPER_MOTOR || (process.platform === "darwin" ? "mlx" : "transformers"),
  whisperModelo: env.MARTINA_WHISPER || (process.platform === "darwin" ? "mlx-community/whisper-large-v3-turbo" : "onnx-community/whisper-large-v3-turbo"),
  zona: "America/Argentina/Buenos_Aires",
  /* Rutinas (rutinas.mjs): a qué hora de Argentina arrancan, con la sesión de quién leen el ERP, quién es el COO y a cuántos empuja como mucho. */
  /* Notas de voz con ElevenLabs. Voz elegida por Juan el 07/12: Rita (rioplatense, joven); ajustes como los de NEOS ART. */
  elevenKey: env.ELEVENLABS_API_KEY || "",
  vozId: env.MARTINA_VOZ || "klD8ai7tOs4cUL3kcChn",
  vozModelo: env.MARTINA_VOZ_MODELO || "eleven_v4",
  rutinaHora: Number(env.MARTINA_RUTINA_HORA || 9),
  rutinaComo: (env.MARTINA_RUTINA_COMO || "").toLowerCase(),
  cooMail: (env.MARTINA_COO || "").toLowerCase(),
  rutinaMaxEmpujones: Number(env.MARTINA_RUTINA_MAX || 8),
  tieneIA: Boolean(env.ANTHROPIC_API_KEY),
};

/* La clave de IA la toma el SDK de la variable de entorno: la pasamos sin mostrarla. */
if (env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;

export function faltantes() {
  const f = [];
  if (!config.slackApp.startsWith("xapp-")) f.push("SLACK_APP_TOKEN");
  if (!config.slackBot.startsWith("xoxb-")) f.push("SLACK_BOT_TOKEN");
  if (!config.tieneIA) f.push("ANTHROPIC_API_KEY");
  return f;
}

/** «2026-12-07» en hora de Argentina (el negocio vive en UTC-3). */
export function hoyAR(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: config.zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
