/* Slack sin librerías: la API web con fetch y Socket Mode con el WebSocket de Node.
   Socket Mode = Slack le manda los eventos a Julieta por una conexión que abre ella misma,
   así que corre en la Mac sin publicar ninguna URL. */
import fs from "node:fs";
import path from "node:path";
import { config, RAIZ } from "./config.mjs";

/* Lo que Julieta le manda a Manu «por privado» va al canal de prueba con él (#test-julieta), para que Juan pueda
   auditar todo (Juan, 10/12). Se resuelve acá, así vale para cualquier parte que abra un privado. */
let manuId = null;
export async function idDeManu() {
  if (manuId !== null || !config.canalManu) return manuId;
  const r = await fetch(`https://slack.com/api/users.lookupByEmail?${new URLSearchParams({ email: config.editorBorradores })}`, { headers: { Authorization: `Bearer ${config.slackBot}` } }).then((x) => x.json()).catch(() => null);
  if (r?.ok) manuId = r.user.id;
  return manuId;
}

export async function api(metodo, datos = {}, opciones = {}) {
  if (metodo === "conversations.open" && config.canalManu && datos.users && datos.users === await idDeManu()) return { ok: true, channel: { id: config.canalManu } };
  return apiSlack(metodo, datos, opciones);
}

const ESPERAS_MS = [1000, 3000, 8000];
async function apiSlack(metodo, datos = {}, { form = false } = {}) {
  /* Un tropiezo de Slack no puede cortar una respuesta por la mitad: si pide esperar se espera lo que dice, y si se corta la red
     se prueba de nuevo. Publicar un archivo no se repite cuando no se sabe si salió (la bienvenida llegaría dos veces). */
  for (let intento = 0; ; intento++) {
    let r, j, error;
    try {
      r = await fetch(`https://slack.com/api/${metodo}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.slackBot}`,
          "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json; charset=utf-8",
        },
        body: form ? new URLSearchParams(datos) : JSON.stringify(datos),
        signal: AbortSignal.timeout(60_000),
      });
      j = await r.json();
      if (j.ok) return j;
      error = new Error(`Slack ${metodo}: ${j.error}`);
    } catch (e) { error = e; }
    const frenada = j?.error === "ratelimited";
    const pasajera = !j || r.status >= 500 || ["internal_error", "service_unavailable", "fatal_error"].includes(j.error);
    if (intento >= 3 || !(frenada || pasajera && metodo !== "files.completeUploadExternal")) throw error;
    const pide = Number(r?.headers?.get?.("retry-after"));
    await new Promise((ok) => setTimeout(ok, frenada && pide > 0 ? Math.min(pide, 60) * 1000 : ESPERAS_MS[intento]));
  }
}

/** Sube un archivo (un PDF) a un canal o a un hilo, como si lo adjuntara una persona.
    Slack pide tres pasos: pedir dónde subirlo, mandar los bytes y avisar que terminó (eso lo publica en el canal). */
export async function subirArchivo({ canal, hilo, nombre, titulo, bytes, comentario, alPublicar = () => {} }) {
  const { upload_url, file_id } = await apiSlack("files.getUploadURLExternal", { filename: nombre, length: String(bytes.length) }, { form: true });
  const r = await fetch(upload_url, { method: "POST", body: bytes });
  if (!r.ok) throw new Error(`No pude subir ${nombre} (${r.status})`);
  const datos = { files: JSON.stringify([{ id: file_id, title: titulo ?? nombre.replace(/\.pdf$/i, "") }]), channel_id: canal };
  if (hilo) datos.thread_ts = hilo;
  if (comentario) datos.initial_comment = comentario;
  await alPublicar();
  return apiSlack("files.completeUploadExternal", datos, { form: true });
}

/** El privado de verdad con alguien, también con Manu (sin pasar por su canal): sólo para la bienvenida, que Juan aprobó. */
export const abrirPrivado = async (users) => (await apiSlack("conversations.open", { users })).channel.id;

/** Baja un archivo privado de Slack (un audio) con la clave del bot. */
export async function bajarArchivo(url) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${config.slackBot}` } });
  if (!r.ok) throw new Error(`No pude bajar el archivo (${r.status})`);
  const tipo = r.headers.get("content-type") ?? "";
  /* Si la clave no alcanza, Slack devuelve la página de login en vez del archivo. */
  if (tipo.includes("text/html")) throw new Error("Slack devolvió una página en vez del audio (¿falta el permiso files:read?)");
  return Buffer.from(await r.arrayBuffer());
}

/** Conecta por Socket Mode y llama a `alRecibir(sobre)` con cada evento. Se reconecta solo. */
export function conectar(alRecibir, log = console.log) {
  let cerrado = false, actual = null;
  let espera = 1000;

  async function abrir() {
    const r = await fetch("https://slack.com/api/apps.connections.open", {
      method: "POST", headers: { Authorization: `Bearer ${config.slackApp}` },
    });
    const j = await r.json();
    if (!j.ok) throw new Error(`apps.connections.open: ${j.error}`);
    const ws = actual = new WebSocket(j.url);
    ws.addEventListener("open", () => { espera = 1000; log("Conectada a Slack."); });
    ws.addEventListener("message", async (m) => {
      let sobre;
      try { sobre = JSON.parse(m.data); } catch { return; }
      if (sobre.type === "hello") return;
      if (sobre.type === "disconnect") { ws.close(); return; }
      if (cerrado) return; // sin acuse: Slack lo manda de nuevo cuando vuelva
      /* Slack exige el acuse en menos de 3 segundos: primero se acusa, después se trabaja. */
      if (sobre.envelope_id) ws.send(JSON.stringify({ envelope_id: sobre.envelope_id }));
      try { await alRecibir(sobre); } catch (e) { log(`Error atendiendo un evento: ${e.message}`); }
    });
    ws.addEventListener("close", () => {
      if (cerrado) return;
      log(`Se cortó la conexión; reintento en ${espera / 1000} s.`);
      setTimeout(() => abrir().catch(fallo), espera);
      espera = Math.min(espera * 2, 60_000);
    });
    ws.addEventListener("error", () => { /* el close que sigue reconecta */ });
  }
  function fallo(e) {
    log(`No pude conectar: ${e.message}; reintento en ${espera / 1000} s.`);
    setTimeout(() => abrir().catch(fallo), espera);
    espera = Math.min(espera * 2, 60_000);
  }
  abrir().catch(fallo);
  return { cerrar: () => { cerrado = true; try { actual?.close(); } catch { /* ya estaba */ } } };
}

/** El equipo según Slack: personas reales y activas (sin bots), con su mail y su puesto. */
export async function equipoDeSlack() {
  const gente = [];
  let cursor;
  do {
    const j = await api("users.list", { limit: 200, ...(cursor ? { cursor } : {}) }, { form: true });
    for (const u of j.members) {
      if (u.deleted || u.is_bot || u.id === "USLACKBOT") continue;
      gente.push({
        id: u.id,
        nombre: u.profile?.real_name || u.real_name || u.name,
        puesto: u.profile?.title || "",
        mail: (u.profile?.email || "").toLowerCase(),
      });
    }
    cursor = j.response_metadata?.next_cursor;
  } while (cursor);
  /* Slack casi no tiene puestos: se completan con equipo-puestos.json (editable a mano). */
  let puestos = {};
  try { puestos = JSON.parse(fs.readFileSync(path.join(RAIZ, "equipo-puestos.json"), "utf8")); } catch { /* sin archivo, sólo Slack */ }
  for (const p of gente) if (puestos[p.nombre]) p.puesto = puestos[p.nombre];
  return gente;
}
