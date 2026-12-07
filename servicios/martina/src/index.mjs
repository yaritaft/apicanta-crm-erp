/* Martina en Slack: escucha los mensajes directos y las menciones (@Martina), transcribe los
   audios, propone las tareas con botones y registra lo que se aprueba o descarta. */
import { config, faltantes, hoyAR } from "./config.mjs";
import { api, bajarArchivo, conectar, equipoDeSlack } from "./slack.mjs";
import { esAudio, transcribir, prepararAudio } from "./audio.mjs";
import { pensar } from "./cerebro.mjs";
import * as P from "./propuestas.mjs";
import { bloquesDeTarea, textoPlano } from "./mensajes.mjs";

const log = (...a) => console.log(new Date().toISOString(), ...a);

const falta = faltantes();
if (falta.length) {
  log(`Faltan claves: ${falta.join(", ")}. Cargalas con martina/scripts/cargar-clave.sh.`);
  process.exit(1);
}

let equipo = [];
let equipoEn = 0;
async function elEquipo() {
  if (Date.now() - equipoEn > 30 * 60_000 || !equipo.length) {
    equipo = await equipoDeSlack();
    equipoEn = Date.now();
  }
  return equipo;
}
const nombreDe = (id) => equipo.find((p) => p.id === id)?.nombre ?? "";

const yo = await api("auth.test");
log(`Soy ${yo.user} (${yo.user_id}) en ${yo.team}. Modelo: ${config.modelo}.${config.soloPara.length ? ` En prueba: sólo para ${config.soloPara.length} persona(s).` : ""}`);

const vistos = new Set();

async function atenderMensaje(ev) {
  if (ev.bot_id || ev.user === yo.user_id) return;
  if (ev.subtype && ev.subtype !== "file_share") return;
  const clave = `${ev.channel}:${ev.ts}`;
  if (vistos.has(clave)) return;
  vistos.add(clave);

  const gente = await elEquipo();
  const autor = gente.find((p) => p.id === ev.user);
  if (config.soloPara.length && !config.soloPara.includes(autor?.mail ?? "")) {
    await api("chat.postMessage", { channel: ev.channel, thread_ts: ev.thread_ts ?? ev.ts,
      text: "¡Hola! Todavía estoy en prueba con Juan Cruz. En unos días ya me vas a poder mandar audios y mensajes." });
    return;
  }

  const hilo = ev.thread_ts ?? ev.ts;
  await api("reactions.add", { channel: ev.channel, timestamp: ev.ts, name: "eyes" }).catch(() => {});

  let texto = (ev.text ?? "").replace(new RegExp(`<@${yo.user_id}>`, "g"), "").trim();
  const audios = (ev.files ?? []).filter(esAudio);
  let transcripto = "";
  for (const a of audios) {
    try {
      const bytes = await bajarArchivo(a.url_private_download ?? a.url_private);
      const t = await transcribir(bytes, a.name ?? "audio.m4a");
      transcripto += (transcripto ? "\n" : "") + t;
    } catch (e) {
      log(`No pude transcribir: ${e.message}`);
      await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: "No pude escuchar el audio. ¿Me lo mandás de nuevo o me lo escribís?" });
      return;
    }
  }
  if (transcripto) texto = [texto, transcripto].filter(Boolean).join("\n\n");
  if (!texto) return;

  const r = await pensar({ texto, deQuien: autor?.nombre ?? "alguien del equipo", equipo: gente, hoy: hoyAR(), esAudio: Boolean(transcripto) });
  log(`Mensaje de ${autor?.nombre ?? ev.user}: ${r.tareas.length} tarea(s). Tokens: ${r.uso?.input_tokens ?? "?"} entrada (${r.uso?.cache_read_input_tokens ?? 0} de caché), ${r.uso?.output_tokens ?? "?"} salida.`);

  let encabezado = r.pregunta || r.respuesta || "Listo.";
  if (transcripto) encabezado = `> _${transcripto.length > 600 ? `${transcripto.slice(0, 600)}…` : transcripto}_\n\n${encabezado}`;
  await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: encabezado });

  for (const t of r.tareas) {
    const tarea = {
      id: P.nuevoId(), ...t, estado: "propuesta",
      origen: transcripto ? "audio" : "slack", propuestaDe: autor?.nombre ?? ev.user, autorSlack: ev.user,
      textoOriginal: texto.slice(0, 4000), creadoEn: new Date().toISOString(),
    };
    const m = await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: textoPlano(tarea), blocks: bloquesDeTarea(tarea, nombreDe) });
    tarea.slack = { canal: ev.channel, ts: m.ts };
    P.agregar([tarea]);
  }
  await api("reactions.remove", { channel: ev.channel, timestamp: ev.ts, name: "eyes" }).catch(() => {});
  await api("reactions.add", { channel: ev.channel, timestamp: ev.ts, name: "white_check_mark" }).catch(() => {});
}

async function atenderBoton(payload) {
  const accion = payload.actions?.[0];
  if (!accion) return;
  const quien = payload.user?.id;
  let t;
  if (accion.action_id === "aprobar") {
    t = P.cambiar(accion.value, { estado: "aprobada", aprobadaPor: quien, aprobadaEn: new Date().toISOString() });
  } else if (accion.action_id === "descartar") {
    t = P.cambiar(accion.value, { estado: "descartada", descartadaPor: quien });
  } else if (accion.action_id === "elegir_responsable") {
    const id = (accion.block_id ?? "").replace(/^t:/, "");
    const antes = P.buscar(id);
    if (antes && accion.selected_user) t = P.cambiar(id, { responsable: accion.selected_user, alternativas: (antes.alternativas ?? []).filter((a) => a !== accion.selected_user) });
  } else if (accion.action_id === "cambiar_responsable") {
    const [id, nuevo] = accion.value.split("|");
    const antes = P.buscar(id);
    if (antes) t = P.cambiar(id, { responsable: nuevo, alternativas: [antes.responsable, ...(antes.alternativas ?? []).filter((a) => a !== nuevo)].filter(Boolean) });
  }
  if (!t?.slack) return;
  await elEquipo();
  await api("chat.update", { channel: t.slack.canal, ts: t.slack.ts, text: textoPlano(t), blocks: bloquesDeTarea(t, nombreDe) });
  log(`${accion.action_id} → ${t.titulo} (${t.estado})`);
}

/* En Linux el modelo de Whisper tarda en cargar: lo dejamos listo en segundo plano. */
prepararAudio().then(() => log("Whisper listo.")).catch((e) => log(`Whisper no cargó: ${e.message}`));
conectar(async (sobre) => {
  if (sobre.type === "events_api") {
    const ev = sobre.payload?.event;
    if (!ev) return;
    if (ev.type === "app_mention" || (ev.type === "message" && ev.channel_type === "im")) await atenderMensaje(ev);
  } else if (sobre.type === "interactive" && sobre.payload?.type === "block_actions") {
    await atenderBoton(sobre.payload);
  }
}, log);

process.on("SIGTERM", () => process.exit(0));
