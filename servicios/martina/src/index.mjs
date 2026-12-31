/* Julieta en Slack: escucha los mensajes directos y las menciones (@Julieta), transcribe los
   audios y se los pasa al agente (agente.mjs), que contesta, lee el ERP con los permisos de
   quien escribe y propone tareas con botones. */
import { config, DATOS, enLista, faltantes, hoyAR } from "./config.mjs";
import { abrirPrivado, api, bajarArchivo, conectar, equipoDeSlack, idDeManu, subirArchivo } from "./slack.mjs";
import { iniciarMemoria } from "./memoria.mjs";
import { contextoDeSlack } from "./contexto-slack.mjs";
import { crearVerificador } from "./verificar.mjs";
import { iniciarBorradores, guardarBorradores, versionDeManu, extraerBorradores } from "./borradores.mjs";
import { iniciarRecordatorios } from "./recordatorios.mjs";
import { iniciarManual } from "./manual.mjs";
import { esAudio, transcribir, prepararAudio } from "./audio.mjs";
import { atender, esNada, esReservada } from "./agente.mjs";
import { crearCola } from "./cola.mjs";
import { cuentaDe, comoPersona, hayBase } from "./base.mjs";
import * as P from "./propuestas.mjs";
import { crearRutinas } from "./rutinas.mjs";
import { contestarConVoz } from "./voz.mjs";
import { crearCanales } from "./canales.mjs";
import { crearArchivoSlack } from "./slack-archivo.mjs";
import { contarNovedades } from "./novedades.mjs";
import { crearReuniones } from "./reuniones.mjs";
import { crearQcSlack } from "./qc-slack.mjs";
import { crearArchivoFathom } from "./archivo-fathom.mjs";
import { crearCerebro } from "./cerebro.mjs";
import { crearCambios } from "./cambios.mjs";
import { crearQcAnalisis } from "./qc-analisis.mjs";
import { crearQcHistorico } from "./qc-historico.mjs";
import { crearFollowUps } from "./follow-ups.mjs";
import { adjuntarAudios, borrarArchivosDeTarea } from "./erp-tareas.mjs";
import { crearNotasDeVoz } from "./notas-de-voz.mjs";
import { abrir, vigilarApertura } from "./apertura.mjs";
import { avisarFalla, iniciarFeedback } from "./feedback.mjs";
import { escribirJson, leerJson } from "./disco.mjs";
import path from "node:path";
import { bloquesDeTarea, textoPlano, vistaEditar, leerVistaEditar, bloquesBorrar } from "./mensajes.mjs";

const log = (...a) => console.log(new Date().toISOString(), ...a);

const falta = faltantes();
if (falta.length) {
  log(`Faltan claves: ${falta.join(", ")}. Cargalas con martina/scripts/cargar-clave.sh.`);
  process.exit(1);
}

let equipo = [];
let equipoEn = 0, pidiendoEquipo = null;
async function elEquipo() {
  if (Date.now() - equipoEn > 30 * 60_000 || !equipo.length) {
    /* Un solo pedido a la vez, y si Slack no lo da se sigue con la lista que ya había (se reintenta en 1 minuto). */
    pidiendoEquipo ??= equipoDeSlack().then((g) => { equipo = g.map((p) => ({ ...p, mail: config.mailsSlack?.[String(p.mail ?? "").toLowerCase()] ?? p.mail })); // el mail del ERP, si en Slack usa otro
      equipoEn = Date.now(); }, (e) => {
      if (!equipo.length) throw e;
      equipoEn = Date.now() - 29 * 60_000;
      log(`No pude actualizar el equipo de Slack (${e.message}); sigo con la lista anterior.`);
    }).finally(() => { pidiendoEquipo = null; });
    await pidiendoEquipo;
  }
  return equipo;
}
const nombreDe = (id) => equipo.find((p) => p.id === id)?.nombre ?? "";

const yo = await api("auth.test");
log(`Soy ${yo.user} (${yo.user_id}) en ${yo.team}. Modelo: ${config.modelo}. Base: ${hayBase() ? "conectada" : "sin conectar"}. Escribe en el ERP: ${config.escribeERP ? "sí" : "no"}.${config.soloPara.length ? ` En prueba: sólo para ${config.soloPara.length} persona(s).` : ""}`);

await iniciarMemoria({ elEquipo, log });
await iniciarBorradores({ log });
/* Recordatorios programados: cada minuto manda los que tocan, por privado y una línea por mensaje (como escribe ella). */
async function mandarPrivado(slackId, texto, canal = null) {
  const destino = canal ?? (await api("conversations.open", { users: slackId })).channel?.id;
  if (!destino) throw new Error(`no pude abrir el privado con ${slackId}`);
  let yaSalio = false;
  for (const parte of String(texto).split("\n").map((l) => l.trim()).filter(Boolean)) {
    try { await api("chat.postMessage", { channel: destino, text: parte }); yaSalio = true; } catch (e) { throw Object.assign(e, { yaSalio }); }
  }
}
iniciarRecordatorios({ log, enviar: (slackId, texto) => mandarPrivado(slackId, texto) });

const vistos = new Set();
const reservadas = new Set();
const rutinas = crearRutinas({ api, elEquipo, log });
const canales = crearCanales({ api, elEquipo, yoId: yo.user_id, log, responder: (x) => responderPregunta(x), verificar: (x) => verificarDatos(x) });
const archivoSlack = crearArchivoSlack({ api, elEquipo, yoId: yo.user_id, log });
/* Buscar en los canales: el archivo entero de Supabase; si no anda, lo de los últimos 14 días del disco. */
const buscarEn = (slackId) => async (q) => { const r = await archivoSlack.buscar(slackId, q).catch((e) => ({ error: e.message })); return r.error ? canales.buscar(slackId, q) : r; };
const ventasDe = (slackId) => Object.assign((desde, hasta) => archivoSlack.ventasDelCanal(slackId, desde, hasta), { aviso: (b) => archivoSlack.avisoDe(slackId, b) });
const reuniones = crearReuniones({ api, elEquipo, log });
const qc = crearQcSlack({ api, log });
const cerebro = crearCerebro({ log, canales });
const cambiosDocs = crearCambios({ log });
const qcAnalisis = crearQcAnalisis({ log, cerebro });
const qcHistorico = crearQcHistorico({ log });
const followUps = crearFollowUps({ log });
const notasDeVoz = crearNotasDeVoz({ log });
/* Las habilidades que le enseñan (manual.mjs): corren como quien se las enseñó y le llegan como borrador (o directo). */
const manualVivo = iniciarManual({ log,
  correr: async (h, disparo) => {
    const gente = await elEquipo();
    const duenio = gente.find((p) => (p.mail ?? "").toLowerCase() === String(h.duenio ?? "").toLowerCase());
    if (!duenio) throw new Error(`no encuentro en Slack a ${h.duenio}`);
    const cuenta = hayBase() ? await cuentaDe(h.duenio).catch(() => null) : null;
    const correcciones = (h.correcciones ?? []).slice(-8).map((c) => `- ${c.texto}`).join("\n");
    const texto = `[Habilidad programada: nadie te está escribiendo ahora] Toca tu habilidad «${h.nombre}», que te enseñó ${h.creadoPor ?? duenio.nombre}.
Instrucciones: ${h.texto}${correcciones ? `\nCorrecciones que te hicieron (respetalas):\n${correcciones}` : ""}${disparo ? `\nLo que la disparó: ${disparo}` : ""}
Hacela ahora con tus herramientas. Tu respuesta final es EXACTAMENTE el mensaje que le va a llegar a ${h.paraNombre ?? duenio.nombre}: sin contar lo que hiciste, sin preguntas, sin «avisale a». Si no hay nada que mandar, respondé sólo: NADA`;
    const r = await atender({ clave: `habilidad:${h.id}:${Date.now()}`, texto, persona: { nombre: duenio.nombre, mail: duenio.mail, cuenta }, equipoSlack: gente,
      hoy: hoyAR(), lugar: "privado", slackId: duenio.id, esDirector: true, autonomo: false, fuente: `habilidad ${h.id}`,
      buscarCanales: buscarEn(duenio.id), ventasCanal: ventasDe(duenio.id), cerebro, cambiosDocs });
    return r.texto;
  },
  entregar: async (h, texto) => {
    if (h.modo === "directo" && h.para) return mandarPrivado(h.para, texto);
    const gente = await elEquipo();
    const duenio = gente.find((p) => (p.mail ?? "").toLowerCase() === String(h.duenio ?? "").toLowerCase());
    const destino = h.duenioSlack ?? duenio?.id;
    const canal = config.canalManu && (h.duenio ?? "").toLowerCase() === config.editorBorradores ? config.canalManu : null;
    if (!h.para || h.para === destino) return mandarPrivado(destino, `${h.nombre}:\n${texto}`, canal);
    /* Para otro: como borrador «avisale a X:», así si lo corrige y lo pega, aprende cómo lo manda él. */
    const borrador = `tu habilidad «${h.nombre}» (si está bien, mandáselo; si lo cambiás, pegame cómo quedó)\navisale a ${String(h.paraNombre ?? "").split(" ")[0]}:\n${texto}`;
    if (config.nivel < 2) await guardarBorradores(borrador, { origen: `habilidad ${h.id}` }).catch((e) => log(`Borradores: ${e.message}`));
    return mandarPrivado(destino, borrador, canal);
  },
});
const nombresDeCanal = new Map();
async function nombreDeCanal(id) {
  if (!nombresDeCanal.has(id)) nombresDeCanal.set(id, (await api("conversations.info", { channel: id }).catch(() => null))?.channel?.name ?? "");
  return nombresDeCanal.get(id);
}

const archivo = crearArchivoFathom({ log, alGuardar: () => reuniones.correr().catch(() => {}) });

async function subirLosArchivos(archivos, { canal, hilo, comentario }) {
  for (const a of archivos ?? []) {
    await subirArchivo({ canal, hilo, nombre: a.nombre, bytes: a.bytes, comentario })
      .catch((e) => log(`No pude subir ${a.nombre}: ${e.message}`));
  }
}

/* Soporte (Juan, 10/12: «que Juli pueda responder estas cosas tal cual lo hizo Lili y dar soporte al equipo con todo lo
   que pueda resolver así»): el vigía de canales vio una pregunta al equipo que ella puede contestar (sin que la mencionen).
   Contesta como quien preguntó la vería en el ERP (su sesión, sus permisos) y sólo con herramientas de leer.
   En prueba no escribe en el canal: les manda a quienes la prueban lo que habría contestado, con el archivo. */
async function responderPregunta(x) {
  atendiendo++;
  try { return await responderEnCanal(x); } finally { atendiendo--; }
}
async function responderEnCanal({ canal, nombreCanal, msg, pregunta, prueba, testers = [], yaContestaron = () => false }) {
  const gente = await elEquipo();
  const autor = gente.find((p) => p.id === msg.user);
  if (!autor) return;
  const cuenta = hayBase() ? await cuentaDe(autor.mail).catch(() => null) : null;
  const hilo = msg.hilo || msg.ts;
  const r = await atender({
    clave: `soporte:${canal}:${hilo}:${autor.id}`, texto: `[${autor.nombre} preguntó en ${nombreCanal}, sin mencionarte; contestale en el hilo como alguien del equipo, corto]\n${pregunta || msg.texto}`,
    lugar: "canal", hoy: hoyAR(), equipoSlack: gente, slackId: autor.id, esDirector: enLista(config.directores, autor), cerebro, cambiosDocs, soporte: true,
    persona: { nombre: autor.nombre, mail: autor.mail, cuenta },
  });
  log(`Soporte en ${nombreCanal} a ${autor.nombre}: ${r.archivos.length} archivo(s), tablas [${r.tablas.join(", ")}]${prueba ? " (prueba)" : ""}.`);
  const sensible = esReservada(r);
  /* Miró y no tiene nada para aportar: se calla (antes publicaba «NADA» en el hilo). */
  if (esNada(r.texto)) { log(`Soporte en ${nombreCanal}: no tenía nada para contestarle a ${autor.nombre}.`); return; }
  if (yaContestaron()) { log(`Soporte en ${nombreCanal}: mientras miraba ya le contestaron a ${autor.nombre}.`); return; }
  const partes = r.texto.split("\n").map((l) => l.trim()).filter(Boolean);
  if (prueba) {
    for (const p of gente.filter((g) => config.informesPara.includes(g.mail) && testers.includes(g.id))) {
      const dm = (await api("conversations.open", { users: p.id })).channel.id;
      await api("chat.postMessage", { channel: dm, text: `_(prueba) en ${nombreCanal} ${autor.nombre} preguntó:_\n>${legibleCorto(msg.texto)}\n_le habría contestado en el hilo${sensible ? " (sólo a él/ella, es info que no ve todo el canal)" : ""}:_\n${partes.join("\n")}` });
      await subirLosArchivos(r.archivos, { canal: dm });
    }
    return;
  }
  if (sensible) {
    const dm = (await api("conversations.open", { users: autor.id })).channel.id;
    for (const parte of partes) await api("chat.postMessage", { channel: dm, text: parte });
    await subirLosArchivos(r.archivos, { canal: dm });
    await api("chat.postMessage", { channel: canal, thread_ts: hilo, text: `<@${autor.id}> te lo mandé por privado 🫶` });
    return;
  }
  for (const [i, parte] of partes.entries()) {
    if (i) await new Promise((ok) => setTimeout(ok, Math.min(2200, 500 + parte.length * 25)));
    await api("chat.postMessage", { channel: canal, thread_ts: hilo, text: parte });
  }
  await subirLosArchivos(r.archivos, { canal, hilo });
}
const legibleCorto = (t) => String(t ?? "").replace(/\n/g, " ").slice(0, 400);

/* Les escribe a quienes reciben los informes (Juan), con capturas si las hay. */
async function avisarInforme(texto, capturas = []) {
  const para = (await elEquipo()).filter((g) => config.informesPara.includes(g.mail));
  if (!para.length) throw new Error("no encuentro en Slack a quien recibe los informes");
  for (const p of para) {
    const dm = (await api("conversations.open", { users: p.id })).channel.id;
    await api("chat.postMessage", { channel: dm, text: texto });
    for (const c of capturas) await subirArchivo({ canal: dm, nombre: c.name ?? "captura.png", bytes: await bajarArchivo(c.url_private_download ?? c.url_private) }).catch((e) => log(`Feedback: no pude pasar la captura (${e.message})`));
  }
}
iniciarFeedback({ avisar: avisarInforme });

/* Las últimas capturas que mandó cada uno (30 min): suelen venir en un mensaje y la explicación en el siguiente. */
const capturasDe = new Map();
function capturasRecientes(user, nuevas) {
  const vivas = (capturasDe.get(user) ?? []).filter((c) => Date.now() - c.en < 30 * 60_000);
  capturasDe.set(user, [...vivas, ...nuevas.map((f) => ({ en: Date.now(), f }))].slice(-5));
  return capturasDe.get(user).map((c) => c.f);
}

/* Lo que está contestando, en disco: si se apaga en el medio, al volver le avisa a cada uno en vez de dejarlo con el 👀. */
const EN_CURSO = path.join(DATOS, "en-curso.json");
const quedaron = Object.values(leerJson(EN_CURSO, {})).filter((x) => Date.now() - x.en < 3 * 3600_000);
const enCurso = {};
const claveDe = (ev) => `${ev.channel}:${ev.ts}`;
function anotarEnCurso(ev) { enCurso[claveDe(ev)] = { canal: ev.channel, ts: ev.ts, hilo: hiloDe(ev) ?? null, en: Date.now() }; escribirJson(EN_CURSO, enCurso); }
function quitarEnCurso(ev) { delete enCurso[claveDe(ev)]; escribirJson(EN_CURSO, enCurso); }
async function avisarCortados() {
  escribirJson(EN_CURSO, enCurso); // una sola vez, aunque se reinicie de nuevo
  for (const x of quedaron) {
    await api("chat.postMessage", { channel: x.canal, ...(x.hilo ? { thread_ts: x.hilo } : {}), text: "perdón, me reinicié justo mientras te contestaba 🙈\nme lo repetís? si era para crear o cambiar algo, me fijo primero si llegó a quedar" }).catch((e) => log(`No pude avisar un mensaje cortado: ${e.message}`));
    await api("reactions.remove", { channel: x.canal, timestamp: x.ts, name: "eyes" }).catch(() => {});
  }
}

/* Cuántos mensajes está contestando: para no reiniciarse a la hora de abrir en medio de una respuesta. */
let atendiendo = 0;
/* De a uno por conversación, y lo que alguien escribe seguido se junta en un solo pedido: contestando en paralelo se
   contradecía («cargada», «no la cargué todavía», prueba del 29/12). */
const cola = crearCola({ esCharla: (ev) => esPrivado(ev), atender: async (ev) => {
  const marca = {}; // el 👀 que puso, para sacarlo termine como termine
  anotarEnCurso(ev);
  try { await contestarMensaje(ev, marca); } catch (e) {
    log(`Error contestando un mensaje: ${e.stack ?? e.message}`);
    const autor = equipo.find((p) => p.id === ev.user);
    await api("chat.postMessage", { channel: ev.channel, thread_ts: hiloDe(ev), text: "uy, me trabé con esto\nya le avisé a Juan Cruz, probá de nuevo en un ratito" }).catch(() => {});
    await avisarFalla(`trabada:${String(e.message).slice(0, 60)}`, `me trabé contestándole a ${autor?.nombre ?? "alguien"}: ${String(e.message).slice(0, 300)}`);
  } finally {
    quitarEnCurso(ev);
    if (marca.ts) await api("reactions.remove", { channel: marca.canal, timestamp: marca.ts, name: "eyes" }).catch(() => {});
  }
} });
const esPrivado = (ev) => ev.channel_type === "im" || Boolean(config.canalManu) && ev.channel === config.canalManu;
/* En el privado contesta abajo, como una charla: si contestaba siempre en un hilo, lo que ella decía quedaba escondido y al
   mensaje siguiente no se acordaba (repetía avisos y tareas). Si le escriben en un hilo, sigue ahí. En un canal, siempre en hilo. */
const hiloDe = (ev) => ev.thread_ts ?? (esPrivado(ev) ? undefined : ev.ts);
async function atenderMensaje(ev) {
  if (ev.bot_id || !ev.user || ev.user === yo.user_id) return;
  if (ev.subtype && ev.subtype !== "file_share") return;
  const clave = `${ev.channel}:${ev.ts}`;
  if (vistos.has(clave)) return;
  vistos.add(clave);
  if (vistos.size > 5000) vistos.delete(vistos.values().next().value);
  atendiendo++;
  try { await cola(ev); } finally { atendiendo--; }
}

const verificarDatos = crearVerificador({ api, elEquipo, log, cerebro, cambiosDocs });

async function contestarMensaje(ev, marca) {
  /* Dónde lo escribió de verdad: si contestó en un hilo del privado, ese hilo es parte del contexto. */
  const origen = { canal: ev.channel, ts: ev.ts, hilo: ev.thread_ts ?? "" };
  /* Manu le escribe por privado: la charla sigue en #test-julieta (copia de lo que escribió + la respuesta ahí), para
     que Juan pueda auditar todo (Juan, 10/12). */
  if (ev.channel_type === "im" && config.canalManu && ev.user === await idDeManu()) {
    const archivos = (ev.files ?? []).length ? ` _(con ${ev.files.length} archivo(s))_` : "";
    const copia = await api("chat.postMessage", { channel: config.canalManu, text: `_Manu me escribió por privado:_\n>${String(ev.text ?? "").replace(/\n/g, "\n>")}${archivos}` });
    await api("chat.postMessage", { channel: ev.channel, text: "te contesto en #test-julieta 🙌" }).catch(() => {});
    ev = { ...ev, channel: config.canalManu, channel_type: "group", ts: copia.ts, thread_ts: undefined };
  }
  const gente = await elEquipo();
  const autor = gente.find((p) => p.id === ev.user);
  if (config.soloPara.length && !config.soloPara.includes(autor?.mail ?? "")) {
    /* En el canal con Manu puede haber otros mirando (Yari): ahí no les contesta, ni siquiera el «estoy en prueba». */
    if (config.canalManu && ev.channel === config.canalManu) return;
    if (config.abreEn && Date.now() >= config.abreEn) {
      await api("chat.postMessage", { channel: ev.channel, thread_ts: hiloDe(ev), text: "hola! justo estoy abriendo para todo el equipo 🎉\nescribime de nuevo en un minuto" });
      return;
    }
    await api("chat.postMessage", { channel: ev.channel, thread_ts: hiloDe(ev),
      text: `hola${autor?.nombre ? ` ${autor.nombre.split(" ")[0]}` : ""}!\ntodavía estoy en prueba con Juan Cruz\nen unos días ya me vas a poder mandar audios y mensajes 🫶` });
    return;
  }

  /* Abierta para todo el equipo = quien tiene cuenta en el ERP. En Slack quedan cuentas de gente que ya no está o de afuera. */
  if (config.abierta && hayBase()) {
    const sinCuenta = await cuentaDe(autor?.mail).then((c) => !c, () => false);
    if (sinCuenta) {
      await api("chat.postMessage", { channel: ev.channel, thread_ts: hiloDe(ev), text: "hola! para que te pueda ayudar necesitás tener cuenta en el ERP\npedísela a Juan Cruz y arrancamos 🫶" });
      return;
    }
  }

  const hilo = hiloDe(ev);
  await api("reactions.add", { channel: ev.channel, timestamp: ev.ts, name: "eyes" }).then(() => Object.assign(marca, { canal: ev.channel, ts: ev.ts })).catch(() => {});

  let texto = (ev.text ?? "").replace(new RegExp(`<@${yo.user_id}>`, "g"), "").trim();
  const audios = (ev.files ?? []).filter(esAudio);
  let transcripto = "";
  /* Los audios tal cual: se adjuntan a las tareas que salgan de ellos (se escuchan en «Archivos» de la tarea). */
  const crudos = [];
  for (const a of audios) {
    try {
      const bytes = await bajarArchivo(a.url_private_download ?? a.url_private);
      const t = await transcribir(bytes, a.name ?? "audio.m4a");
      transcripto += (transcripto ? "\n" : "") + t;
      crudos.push({ bytes, nombre: a.name ?? "nota-de-voz.m4a", mime: a.mimetype ?? "audio/mp4", transcripcion: t });
    } catch (e) {
      log(`No pude transcribir: ${e.message}`);
      await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: "uy, no pude escuchar el audio\nme lo mandás de nuevo o me lo escribís?" });
      return;
    }
  }
  if (transcripto) texto = [texto, transcripto].filter(Boolean).join("\n\n");
  const capturas = (ev.files ?? []).filter((f) => /^image\//.test(f.mimetype ?? ""));
  const recientes = capturasRecientes(ev.user, capturas);
  if (!texto && capturas.length) {
    await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: "me llegó la imagen, pero todavía no sé leer imágenes 🙈\ncontame en palabras qué necesitás\nsi es algo que hice mal, decime qué pasó y se lo paso a Juan Cruz con la captura" });
    return;
  }
  const otros = (ev.files ?? []).filter((f) => !esAudio(f) && !/^image\//.test(f.mimetype ?? ""));
  if (!texto) {
    await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: otros.length ? "me llegó el archivo, pero todavía no los puedo abrir por acá\ncontame en palabras qué necesitás" : "acá estoy, decime qué necesitás 🙌" });
    return;
  }
  if (otros.length) texto += `\n\n[Mandó ${otros.length} archivo(s) que no podés abrir: ${otros.map((f) => f.name ?? "sin nombre").join(", ")}]`;
  if (capturas.length) texto += `\n\n[Mandó ${capturas.length} imagen(es) que no podés ver; si es feedback sobre vos, a Juan Cruz le llegan solas]`;

  /* Para probar las rutinas sin esperar a la mañana: «rutina ya» (sólo quien la está probando). */
  const manual = texto.match(/^(rutina|rutinas|semanal|seguimiento|reuniones|qc|analisis|análisis|archivo|cerebro|notas)\s+(ya|ahora)\W*$/i);
  if (manual && config.probadores.includes(autor?.mail ?? "")) {
    const que = manual[1].toLowerCase();
    const r = que === "reuniones" ? await reuniones.correr() : que === "qc" ? await qc.correr() : que === "archivo" ? await archivo.correr() : que === "cerebro" ? await cerebro.correr() : que.startsWith("an") ? await qcAnalisis.correr() : que === "notas" ? await notasDeVoz.correr()
      : await rutinas.correr({ forzar: true, tipo: que === "semanal" ? "semanal" : que === "seguimiento" ? "tarde" : "manana" });
    await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: r ?? "no había nada para correr" });
    return;
  }

  const lugar = esPrivado(ev) ? "privado" : "canal";
  /* La memoria: en el privado, una sola por conversación; en un canal, por hilo y por persona (en el mismo hilo escriben
     otros, y lo que consultó dirección no es para ellos). */
  const claveCharla = lugar === "privado" ? ev.channel : `${ev.channel}:${hilo}:${ev.user}`;

  /* Nivel 1: si Manu pega cómo le mandó finalmente un borrador a alguien, se guarda al lado del borrador para que
     Julieta aprenda cómo escribe él (borradores.mjs). No hace falta contestar: una reacción alcanza. */
  if (config.nivel < 2 && lugar === "privado" && !transcripto && (autor?.mail ?? "") === config.editorBorradores) {
    const v = await versionDeManu(texto).catch((e) => { log(`Versión de Manu: ${e.message}`); return null; });
    if (v) {
      log(`Manu devolvió su versión del borrador para ${v.para}: ${v.igual ? "igual" : "cambiada"}${v.juntando ? " (otra parte)" : ""}.`);
      await api("reactions.add", { channel: ev.channel, timestamp: ev.ts, name: v.igual ? "white_check_mark" : "brain" }).catch(() => {});
      return;
    }
  }
  let cuenta = null, baseCaida = false;
  if (hayBase()) cuenta = await cuentaDe(autor?.mail).catch((e) => { log(`Cuenta de ${autor?.nombre}: ${e.message}`); baseCaida = true; return null; });
  const verSlack = (x) => contextoDeSlack({ api, yoId: yo.user_id, nombreDe, log, ...x }).catch((e) => { log(`Contexto de Slack: ${e.message}`); return ""; });
  const contextoSlack = (await Promise.all([
    verSlack({ canal: ev.channel, ts: ev.ts, hilo: ev.thread_ts ?? "" }),
    origen.canal !== ev.channel && origen.hilo ? verSlack(origen) : "",
  ])).filter(Boolean).join("\n\n");
  const r = await atender({
    clave: claveCharla, texto, contextoSlack, esAudio: Boolean(transcripto), audios: crudos, lugar, hoy: hoyAR(), equipoSlack: gente,
    slackId: ev.user, autonomo: enLista(config.autonomos, autor), esDirector: enLista(config.directores, autor),
    sobreTareas: ev.sobreTareas ?? [], buscarCanales: buscarEn(ev.user), ventasCanal: ventasDe(ev.user), cerebro, cambiosDocs, correrHabilidad: (id) => manualVivo.correrAhora(id), capturas: recientes,
    persona: { nombre: autor?.nombre ?? "alguien del equipo", mail: autor?.mail ?? "", cuenta, baseCaida },
  });
  log(`Mensaje de ${autor?.nombre ?? ev.user} (${lugar}): ${r.propuestas.length} propuesta(s), tablas [${r.tablas.join(", ")}]${r.cambios.length ? `, ${r.cambios.join(", ")}` : ""}, herramientas [${r.usadas.join(", ")}]. Tokens: ${r.uso.input_tokens} entrada (${r.uso.cache_read_input_tokens} de caché), ${r.uso.output_tokens} salida.`);

  /* En un canal, si la respuesta usó datos que no son de tareas (alumnos, cobros…), le llega sólo a quien preguntó. */
  if (lugar === "canal" && esReservada(r)) reservadas.add(claveCharla); // lo que siga en esa charla puede repetirlo
  const sensible = lugar === "canal" && reservadas.has(claveCharla);
  /* Como una persona en Slack: cada línea es un mensaje aparte, con una pausa de tipeo entre uno y otro. */
  const partes = r.texto.split("\n").map((l) => l.trim()).filter(Boolean);
  if (transcripto) partes.unshift(`> _${transcripto.length > 600 ? `${transcripto.slice(0, 600)}…` : transcripto}_`);
  const enviar = (text) => sensible
    ? api("chat.postEphemeral", { channel: ev.channel, user: ev.user, thread_ts: hilo, text })
    : api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text });
  /* Si le hablaron con un audio (o le piden audio), contesta con notas de voz; si no se puede, va el texto. */
  /* Los borradores para Manu son para copiar y pegar: siempre en texto. */
  const hayBorrador = extraerBorradores(r.texto).length > 0;
  if (hayBorrador && config.nivel < 2) await guardarBorradores(r.texto, { origen: lugar }).catch((e) => log(`Borradores: ${e.message}`));
  const quiereAudio = !hayBorrador && Boolean(transcripto) || !hayBorrador && /\b(mand[aá]me|pas[aá]me|decime|respond[eé]me|contest[aá]me)\b[^.?!]*\baudio\b/i.test(texto);
  let pendientes = partes;
  if (quiereAudio && !sensible) {
    if (transcripto) { await enviar(partes[0]); pendientes = partes.slice(1); }
    const tareas = r.propuestas.map((t) => `${t.titulo}${t.responsable ? ` → ${nombreDe(t.responsable) || "sin dueño"}` : " (sin dueño)"}`);
    if (await contestarConVoz(ev.channel, hilo, r.texto, log, { mensaje: texto, tareas })) pendientes = [];
  }
  for (const [i, parte] of pendientes.entries()) {
    if (i) await new Promise((ok) => setTimeout(ok, Math.min(2200, 500 + parte.length * 25)));
    await enviar(parte);
  }
  /* Los archivos que adjuntó (un contrato): en el hilo, o por privado si la respuesta era sólo para quien preguntó. */
  await subirLosArchivos(r.archivos, sensible ? { canal: (await api("conversations.open", { users: ev.user })).channel.id } : { canal: ev.channel, hilo });
  if (sensible) await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: "te lo mandé sólo a vos, es info que no ve todo el canal 🫶" });

  /* Si terminó preguntando algo en un canal, lo que esa persona conteste en el hilo es para ella aunque no la mencione. */
  if (lugar === "canal" && partes.some((p) => p.includes("?"))) canales.esperar(ev.channel, hilo, ev.user, ev.sobreTareas ?? []);

  for (const t of r.propuestas) {
    const tarea = {
      id: P.nuevoId(), ...t, estado: "propuesta",
      origen: transcripto ? "audio" : "slack", propuestaDe: autor?.nombre ?? ev.user, autorSlack: ev.user,
      textoOriginal: texto.slice(0, 4000), creadoEn: new Date().toISOString(),
    };
    /* El audio va ya a la carpeta de la tarea (con el mismo id que tendrá en el ERP): al aprobarla queda adjunto. */
    if (crudos.length && config.escribeERP) tarea.adjuntos = await adjuntarAudios(tarea.id, crudos, autor?.nombre ?? "");
    const m = await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: textoPlano(tarea), blocks: bloquesDeTarea(tarea, nombreDe) });
    tarea.slack = { canal: ev.channel, ts: m.ts };
    P.agregar([tarea]);
  }
  for (const b of r.borrados) {
    await api("chat.postMessage", { channel: ev.channel, thread_ts: hilo, text: `Borrar «${b.nombre}»?`, blocks: bloquesBorrar(b, ev.user) });
  }
  await api("reactions.add", { channel: ev.channel, timestamp: ev.ts, name: "white_check_mark" }).catch(() => {});
}

async function refrescar(t, motivo) {
  if (!t?.slack) return;
  await elEquipo();
  await api("chat.update", { channel: t.slack.canal, ts: t.slack.ts, text: textoPlano(t), blocks: bloquesDeTarea(t, nombreDe) });
  log(`${motivo} → ${t.titulo} (${t.estado})`);
}

/* La sesión del ERP de quien tocó un botón. */
async function erpDe(slackId) {
  await elEquipo();
  const p = equipo.find((x) => x.id === slackId);
  const cuenta = hayBase() ? await cuentaDe(p?.mail) : null;
  return cuenta ? comoPersona(cuenta.email) : null;
}

/* Del id de Slack al id de equipo del ERP (por el mail). */
async function miembroDelERP(yo, slackId) {
  const p = equipo.find((x) => x.id === slackId);
  if (!p?.mail) return null;
  const r = await yo.pedir("equipo", { query: `select=id&email=ilike.${encodeURIComponent(p.mail)}&order=activo.desc&limit=1` });
  return r.ok ? r.datos?.[0]?.id ?? null : null;
}

/* Al aprobar, si ya se puede escribir en el ERP, la tarea se crea ahí a nombre de quien aprueba. */
async function pasarAlERP(t, quien) {
  if (!config.escribeERP || !config.proyectoPorDefecto) return null;
  const yo = await erpDe(quien);
  if (!yo) return "sin cuenta";
  const resp = t.responsable ? await miembroDelERP(yo, t.responsable) : null;
  /* Quien aprueba queda como creador: una tarea la ve quien participa (11/12), y sin creador no la vería ni él. */
  const creadoPor = await miembroDelERP(yo, quien);
  const fila = P.filaDeTarjeta(t, { creadoPor, responsable: resp, proyectoPorDefecto: config.proyectoPorDefecto });
  const r = await yo.pedir("tareas", { method: "POST", body: fila, prefer: "return=minimal" });
  return r.ok || r.status === 409 ? "ok" : `error ${r.status}`; // 409: ya estaba (el id de la tarjeta es el de la tarea)
}

const aprobando = new Set();
async function atenderBoton(payload) {
  const accion = payload.actions?.[0];
  if (!accion) return;
  const quien = payload.user?.id;
  if (accion.action_id === "aprobar_cambio" || accion.action_id === "descartar_cambio") {
    await cambiosDocs.boton(payload, await erpDe(quien));
    return;
  }
  if (accion.action_id === "borrar_tarea" || accion.action_id === "no_borrar") {
    const [id, pidio] = accion.value.split("|");
    const canal = payload.channel?.id, ts = payload.message?.ts;
    if (quien !== pidio) return; // sólo quien lo pidió puede confirmar
    if (accion.action_id === "no_borrar") {
      await api("chat.update", { channel: canal, ts, text: "listo, no la borro", blocks: [] });
      return;
    }
    const yo = await erpDe(quien);
    const r = yo ? await yo.pedir("tareas", { method: "DELETE", query: `id=eq.${encodeURIComponent(id)}`, prefer: "return=representation" }) : null;
    const ok = r?.ok && r.datos?.length;
    await api("chat.update", { channel: canal, ts, blocks: [],
      text: ok ? `🗑️ borrada por <@${quien}>` : "uy, no la pude borrar\ncapaz no tenés permiso sobre esa tarea" });
    log(`borrar ${id} por ${quien}: ${ok ? "ok" : r?.status ?? "sin cuenta"}`);
    return;
  }
  const idDelBloque = (accion.block_id ?? "").replace(/^[tr]:/, "");
  const antes = P.buscar(accion.value?.split("|")[0] || idDelBloque);
  if (!antes || antes.estado !== "propuesta") return; // ya aprobada o descartada: no se toca desde la tarjeta
  let t;
  switch (accion.action_id) {
    case "aprobar": {
      if (aprobando.has(antes.id)) return; // doble toque
      aprobando.add(antes.id);
      let enERP;
      try { enERP = await pasarAlERP(antes, quien).catch((e) => `error ${e.message}`); } finally { aprobando.delete(antes.id); }
      if (String(enERP ?? "").startsWith("error")) {
        /* No quedó en el ERP: la tarjeta sigue con sus botones para probar de nuevo. */
        log(`No pude pasar «${antes.titulo}» al ERP: ${enERP}`);
        await api("chat.postEphemeral", { channel: antes.slack?.canal ?? payload.channel?.id, user: quien, text: `no pude pasar «${antes.titulo}» al ERP recién\ntocá Aprobar de nuevo en un ratito` }).catch(() => {});
        return;
      }
      t = P.cambiar(antes.id, { estado: "aprobada", aprobadaPor: quien, aprobadaEn: new Date().toISOString(), enERP });
      break;
    }
    case "descartar":
      t = P.cambiar(antes.id, { estado: "descartada", descartadaPor: quien });
      if (antes.adjuntos?.length) borrarArchivosDeTarea(antes.id).catch(() => {});
      break;
    case "elegir_responsable":
      if (accion.selected_user) t = P.cambiar(antes.id, { responsable: accion.selected_user, alternativas: (antes.alternativas ?? []).filter((a) => a !== accion.selected_user) });
      break;
    case "cambiar_responsable": {
      const nuevo = accion.value.split("|")[1];
      t = P.cambiar(antes.id, { responsable: nuevo, alternativas: [antes.responsable, ...(antes.alternativas ?? []).filter((a) => a !== nuevo)].filter(Boolean) });
      break;
    }
    case "elegir_fecha":
      t = P.cambiar(antes.id, P.fechasDeTarjeta({ inicio: antes.inicio, fecha: accion.selected_date })); break;
    case "elegir_prioridad":
      if (accion.selected_option?.value) t = P.cambiar(antes.id, { prioridad: accion.selected_option.value });
      break;
    case "editar":
      await api("views.open", { trigger_id: payload.trigger_id, view: vistaEditar(antes) });
      return;
  }
  await refrescar(t, accion.action_id);
}

async function guardarEdicion(payload) {
  const antes = P.buscar(payload.view?.private_metadata);
  if (!antes || antes.estado !== "propuesta") return;
  const nuevo = leerVistaEditar(payload.view);
  if (!nuevo.titulo) return;
  const t = P.cambiar(antes.id, { ...nuevo, ...P.fechasDeTarjeta(nuevo), alternativas: (antes.alternativas ?? []).filter((a) => a !== nuevo.responsable), editadaPor: payload.user?.id });
  await refrescar(t, "editar");
}

/* El Whisper local tarda en cargar: si es el elegido, lo dejamos listo en segundo plano. */
prepararAudio().then(() => log(`Audios: ${config.whisperMotor}.`)).catch((e) => log(`Whisper no cargó: ${e.message}`));
const conexion = conectar(async (sobre) => {
  if (sobre.type === "events_api") {
    const ev = sobre.payload?.event;
    if (!ev) return;
    if (ev.type === "message" && ["channel", "group"].includes(ev.channel_type)) {
      await canales.anotar(ev).catch((e) => log(`Canales: ${e.message}`));
      archivoSlack.guardar(ev).catch((e) => log(`Archivo de Slack: ${e.message}`));
      if (!ev.bot_id && !ev.subtype && ev.user !== yo.user_id) {
        const autor = (await elEquipo()).find((p) => p.id === ev.user)?.nombre;
        manualVivo.alMensajeDeCanal(await nombreDeCanal(ev.channel), ev, autor).catch((e) => log(`Manual: ${e.message}`));
      }
    }
    if (ev.type === "message" && ["channel", "group"].includes(ev.channel_type) && ev.user !== yo.user_id ) {
      const deEso = canales.leContesta(ev);
      if (deEso) { await atenderMensaje({ ...ev, sobreTareas: deEso.tareas }); return; }
    }
    const enCanalManu = Boolean(config.canalManu) && ev.channel === config.canalManu;
    if (ev.type === "app_mention" || (ev.type === "message" && (ev.channel_type === "im" || enCanalManu))) await atenderMensaje(ev);
  } else if (sobre.type === "interactive" && sobre.payload?.type === "block_actions") {
    await atenderBoton(sobre.payload);
  } else if (sobre.type === "interactive" && sobre.payload?.type === "view_submission" && sobre.payload.view?.callback_id === "editar_tarea") {
    await guardarEdicion(sobre.payload);
  }
}, log);
rutinas.arrancar();
/* La apertura a todo el equipo (apertura.mjs): espera la hora o, si ya abrió, da las bienvenidas. */
vigilarApertura({ log, ocupada: () => atendiendo > 0 });
abrir({ log, elEquipo, cuentaDe, abrirPrivado, subir: subirArchivo, avisar: avisarInforme }).catch((e) => log(`Apertura: ${e.message}`));
canales.arrancar();
archivoSlack.arrancar();
/* Lo nuevo que aprendió, se lo cuenta a Manu (una vez), un rato después de arrancar. */
setTimeout(() => contarNovedades({ log,
  contar: async (texto) => {
    const gente = await elEquipo();
    const manu = gente.find((p) => (p.mail ?? "").toLowerCase() === config.editorBorradores);
    if (!manu) throw new Error("no encuentro a Manu en Slack");
    const cuenta = hayBase() ? await cuentaDe(manu.mail).catch(() => null) : null;
    const r = await atender({ clave: `novedades:${Date.now()}`, texto, persona: { nombre: manu.nombre, mail: manu.mail, cuenta }, equipoSlack: gente,
      hoy: hoyAR(), lugar: "privado", slackId: manu.id, esDirector: true, autonomo: false, fuente: "novedades",
      buscarCanales: buscarEn(manu.id), ventasCanal: ventasDe(manu.id), cerebro, cambiosDocs });
    return r.texto;
  },
  mandar: async (msg) => {
    const manu = (await elEquipo()).find((p) => (p.mail ?? "").toLowerCase() === config.editorBorradores);
    return mandarPrivado(manu.id, msg, config.canalManu || null);
  },
}).catch((e) => log(`Novedades: ${e.message}`)), 90_000);
reuniones.arrancar();
qc.arrancar();
archivo.arrancar();
cerebro.arrancar();
cambiosDocs.arrancar();
qcAnalisis.arrancar();
qcHistorico.arrancar().catch((e) => log(`QC histórico: ${e.message}`));
followUps.arrancar();
notasDeVoz.arrancar();

avisarCortados();

/* Al apagarla (una actualización) termina lo que está contestando, hasta 80 s, y no toma nada nuevo: lo que llegue sin acuse
   Slack lo manda de nuevo cuando vuelve. */
process.on("SIGTERM", async () => {
  conexion.cerrar();
  for (const hasta = Date.now() + 80_000; atendiendo > 0 && Date.now() < hasta;) await new Promise((ok) => setTimeout(ok, 300));
  process.exit(0);
});
process.on("unhandledRejection", (e) => log(`Error suelto: ${e?.stack ?? e}`));
