/* Configuración de Martina. Las claves NO viven acá: se leen del .env.local del ERP
   (erp-martina/.env.local, que git ignora), donde las dejó scripts/cargar-clave.sh.
   Nunca imprimir una clave: sólo se dice si está o no. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.resolve(aqui, "..");
export const DATOS = path.join(RAIZ, "datos");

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
  /* Juan Cruz pidió usar la IA con criterio («modelos chicos para clasificar»): por eso Haiku por defecto. */
  modelo: env.MARTINA_MODELO || "claude-haiku-5-5",
  /* Audio: en la Mac mlx_whisper (Apple); en Linux, Whisper en CPU con transformers.js (sin compilar nada). */
  whisperMotor: env.MARTINA_WHISPER_MOTOR || (process.platform === "darwin" ? "mlx" : "transformers"),
  whisperModelo: env.MARTINA_WHISPER || (process.platform === "darwin" ? "mlx-community/whisper-large-v3-turbo" : "onnx-community/whisper-large-v3-turbo"),
  zona: "America/Argentina/Buenos_Aires",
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
