/* Configuración de Julieta. Las claves NO viven acá: se leen del .env.local del ERP
   (erp-martina/.env.local, que git ignora), donde las dejó scripts/cargar-clave.sh.
   Nunca imprimir una clave: sólo se dice si está o no. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.resolve(aqui, "..");
export const DATOS = process.env.MARTINA_DATOS || path.join(RAIZ, "datos");

/** ¿Este nombre o mail de Slack está en la lista? Si la lista trae mails, sólo cuenta el mail exacto: el nombre visible de
    Slack lo cambia cada uno, y alcanzaba con ponerse «Manuel…» para que la tratara como dirección (prueba del 29/12). */
export function enLista(lista, persona) {
  const n = String(persona?.nombre ?? "").toLowerCase(), m = String(persona?.mail ?? "").toLowerCase();
  if (lista.some((x) => x.includes("@"))) return Boolean(m) && lista.includes(m);
  return lista.some((x) => (m && x === m) || (n && (n === x || n.startsWith(`${x} `) || n.startsWith(x))));
}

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
/* Las pruebas (node --test) nunca tocan la base ni Slack de verdad: el 10/12 una prueba dejó en la memoria real una
   «decisión» inventada («el webinar del 20 pasa al 27») y Julieta se la planteó a Manu como un hecho. */
const EN_PRUEBA = Boolean(process.env.NODE_TEST_CONTEXT);
const env = EN_PRUEBA
  ? { ...process.env, SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", SLACK_BOT_TOKEN: "", SLACK_APP_TOKEN: "" }
  : { ...leerEnv(archivoEnv), ...process.env };

/* Apertura a todo el equipo (apertura.mjs): desde MARTINA_ABRE deja de estar en prueba y pasa a nivel 2. */
const abreEn = Date.parse(env.MARTINA_ABRE ?? "") || 0;
const abierta = abreEn > 0 && Date.now() >= abreEn;
const probadores = (env.MARTINA_SOLO ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export const config = {
  abreEn, abierta, probadores,
  slackApp: env.SLACK_APP_TOKEN ?? "",
  slackBot: env.SLACK_BOT_TOKEN ?? "",
  /* Mientras se prueba, Julieta sólo le contesta a estas personas (mails de Slack, separados por coma).
     Vacío = le contesta a cualquiera del Slack. */
  soloPara: abierta ? [] : probadores,
  /* Quiénes reciben los informes de prueba (canales, reuniones): por defecto los mismos de MARTINA_SOLO. Así se puede
     sumar a alguien para que hable con ella (Yari, 10/12) sin que le lleguen los informes. */
  informesPara: (env.MARTINA_INFORMES ?? env.MARTINA_SOLO ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  /* Juan (07/12 noche): Sonnet 5.5 para todo, la inteligencia vive en el VPS. */
  modelo: env.MARTINA_MODELO || "claude-sonnet-5-5",
  /* La base del ERP. La clave de servicio sólo abre sesiones de la persona que pregunta (ver base.mjs). */
  supabaseUrl: env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "",
  supabasePublica: env.SUPABASE_PUBLICA || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
  supabaseServicio: env.SUPABASE_SERVICE_ROLE_KEY || "",
  erpUrl: (env.MARTINA_ERP_URL || "https://apicanta-erp.vercel.app").replace(/\/$/, ""),
  /* Escribir tareas en el ERP (crear, editar, borrar, aprobar). Apagado hasta publicar /tareas:
     si no, las tareas y sus avisos de la campanita apuntan a una pantalla que la gente no tiene. */
  /* En un ensayo (MARTINA_ENSAYO=1) nunca escribe en el ERP: las pruebas no dejan datos en las tablas reales. */
  escribeERP: env.MARTINA_ESCRIBE_ERP === "1" && env.MARTINA_ENSAYO !== "1",
  /* Proyecto donde caen las tareas que no dicen de qué proyecto son. */
  proyectoPorDefecto: env.MARTINA_PROYECTO || "",
  mailsSlack: leerJson(path.join(RAIZ, "mails-slack.json")),
  /* Audio: en la Mac mlx_whisper (Apple); en Linux, la API de OpenAI ("transformers" vuelve al Whisper local). */
  whisperMotor: env.MARTINA_WHISPER_MOTOR || (process.platform === "darwin" ? "mlx" : "openai"),
  openaiKey: env.OPENAI_API_KEY || "",
  openaiModelo: env.MARTINA_TRANSCRIBIR_MODELO || "gpt-4o-transcribe",
  whisperModelo: env.MARTINA_WHISPER || (process.platform === "darwin" ? "mlx-community/whisper-large-v3-turbo" : "onnx-community/whisper-large-v3-turbo"),
  zona: "America/Argentina/Buenos_Aires",
  /* Rutinas (rutinas.mjs): a qué hora de Argentina arrancan, con la sesión de quién leen el ERP, quién es el COO y a cuántos empuja como mucho. */
  /* Notas de voz con ElevenLabs. Voz elegida por Juan el 07/12: Rita (rioplatense, joven); ajustes como los de NEOS ART. */
  elevenKey: env.ELEVENLABS_API_KEY || "",
  vozId: env.MARTINA_VOZ || "klD8ai7tOs4cUL3kcChn",
  vozModelo: env.MARTINA_VOZ_MODELO || "eleven_v4",
  /* Juan, 08/12: «habla muy pausado». eleven_v4 ignora el «speed» de ElevenLabs, así que el audio se acelera después con
     ffmpeg (atempo: más rápido sin cambiar el tono). Juan eligió 1,18 de oído (opción A). */
  vozVelocidad: Math.min(1.4, Math.max(0.8, Number(env.MARTINA_VOZ_VELOCIDAD || 1.18))),
  rutinaHora: Number(env.MARTINA_RUTINA_HORA || 9),
  rutinaComo: (env.MARTINA_RUTINA_COMO || probadores[0] || "").toLowerCase(),
  /* Días (AAAA-MM-DD, separados por coma) sin rutina: feriados. Nadie quiere que lo persigan el 1 de enero. */
  sinRutina: (env.MARTINA_SIN_RUTINA ?? "2027-01-01").split(",").map((s) => s.trim()).filter(Boolean),
  cooMail: (env.MARTINA_COO || "").toLowerCase(),
  /* Nivel de acceso (Juan, 10/12: «vamos abriéndolo de forma granular»). 1: sólo habla con quienes la prueban; a los demás
     les habla Manu, ella le recuerda a quién y qué. 2: ya les escribe ella. */
  nivel: abierta ? 2 : Math.max(1, Math.min(2, Number(env.MARTINA_NIVEL || 1))),
  /* El canal privado con Manu (#test-julieta, Juan 10/12): ahí le escribe lo de la rutina y los recordatorios, y Juan
     audita y corrige. Le contesta todo lo que se escriba ahí, sin hace falta mencionarla, como en un privado. */
  canalManu: (env.MARTINA_CANAL_MANU || "").trim(),
  /* Quién edita y manda los borradores de Nivel 1 (Julieta aprende de sus versiones). */
  editorBorradores: (env.MARTINA_EDITOR || "").trim().toLowerCase(),
  /* La cuenta de Google de la empresa: su calendario es «el de la empresa» (los mails reales viven en martina.env, no en el repo). */
  correoEmpresa: (env.MARTINA_CORREO_EMPRESA || "").trim().toLowerCase(),
  rutinaMaxEmpujones: Number(env.MARTINA_RUTINA_MAX || 20),
  /* Con quiénes Julieta crea las tareas directo, sin tarjetas para aprobar (Juan, 07/12: «cuando Yari mande un audio con todas las tareas,
     que no le pregunte para aprobar cada tarea»). Nombres o mails de Slack, separados por coma; se compara por el comienzo del nombre. */
  autonomos: (env.MARTINA_AUTONOMOS ?? "yari,juan cruz").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  /* Quiénes pueden usar lo que Julieta leyó en los canales como contexto (sólo de los canales en los que están). */
  directores: (env.MARTINA_DIRECTORES ?? "yari,juan cruz,manuel").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  /* El modelo chico que lee los canales y las reuniones en segundo plano (barato: corre todo el día). */
  vigiaModelo: env.MARTINA_VIGIA_MODELO || "claude-haiku-5-5",
  leerCanales: env.MARTINA_LEER_CANALES !== "0",
  /* Lo que hace sola en los canales sin que nadie la llame (contestar, cerrar y crear tareas). Juan, 29/12: al abrir «se
     activan todas sus capacidades». MARTINA_CANALES=prueba la vuelve a dejar contándole a Juan qué habría hecho. */
  canalesSola: abierta && env.MARTINA_CANALES !== "prueba",
  /* Chequear contra la app lo que se afirma en los canales (11/12, como hizo Lili con el teléfono de una venta):
     "prueba" (por defecto hasta que se abre a todos; ahí pasa a "si") = se lo cuenta sólo a quienes reciben los informes; "si" = pregunta en el hilo; "no" = apagado. */
  verificar: ["si", "no", "prueba"].includes(env.MARTINA_VERIFICAR) ? env.MARTINA_VERIFICAR : abierta ? "si" : "prueba",
  /* El canal privado donde Julieta publica los cambios de documentos para aprobar (si no, lo busca: #martina-cambios). */
  canalCambios: env.MARTINA_CANAL_CAMBIOS || "",
  seguimientoHora: Number(env.MARTINA_SEGUIMIENTO_HORA || 16),
  fathomKey: env.FATHOM_API_KEY || "",
  tieneIA: Boolean(env.ANTHROPIC_API_KEY),
  /* El QC de llamadas con el plan Max de Juan (motor-qc.mjs). El token sale de `claude setup-token`; QC_MOTOR=api vuelve a la API. */
  claudeToken: env.CLAUDE_CODE_OAUTH_TOKEN || "",
  qcMotor: env.QC_MOTOR || (env.CLAUDE_CODE_OAUTH_TOKEN ? "suscripcion" : "api"),
  /* Las charlas (agente.mjs) también con el plan Max de Juan (motor-charla.mjs, 10/12); CHARLA_MOTOR=api vuelve a la API. */
  charlaMotor: env.CHARLA_MOTOR || (env.CLAUDE_CODE_OAUTH_TOKEN ? "suscripcion" : "api"),
};

/* Con la suscripción el QC corre en Sonnet 5.5 (Juan, 08/12). src/qc-erp lee QC_MODELO al cargarse: va antes de importarlo. */
if (config.qcMotor === "suscripcion" && !process.env.QC_MODELO) process.env.QC_MODELO = env.QC_MODELO || "claude-sonnet-5-5";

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
