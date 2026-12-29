/* La apertura a todo el equipo (Juan, 29/12: «el 1 de enero abramos Julieta para todos y que les mande un mensajito por
   privado mandándoles el video … por si no lo vieron y un mensajito tipo cálida bienvenida»).

   MARTINA_ABRE=2027-01-01T11:00:00-03:00 en el env. Hasta esa hora no cambia nada (config.mjs la deja en prueba). A esa hora
   el proceso se cierra solo, systemd lo levanta y arranca abierto; ahí manda las bienvenidas. Para volver atrás: sacar
   MARTINA_ABRE y reiniciar. Si el servidor estaba apagado a esa hora, abre cuando vuelva. */
import fs from "node:fs";
import path from "node:path";
import { config, DATOS } from "./config.mjs";
import { rest } from "./feedback.mjs";

export const VIDEO = path.join(DATOS, "bienvenida.mp4");
const TITULO = "Cómo funciona Julieta";
const VENTANA = 24 * 3600_000; // pasado un día ya no es una bienvenida

/** El mensaje, en un solo envío con el video adjunto. A quienes ya la venían probando no les dice «ya me podés escribir». */
export function textoBienvenida(nombre, yaLaUsa = false) {
  const n = String(nombre ?? "").trim().split(/\s+/)[0];
  return [
    `hola${n ? ` ${n}` : ""}! feliz año 🥂`,
    yaLaUsa
      ? "desde hoy estoy abierta para todo el equipo, y vos ya sos de la casa. gracias por la paciencia de estas semanas 💜"
      : "soy Juli, la project manager de Apicanta, y desde hoy ya me podés escribir por acá cuando quieras, con un mensaje o un audio 💜",
    "te doy una mano con tus tareas, te hago acordar de lo que me pidas y te busco lo que necesites del ERP",
    "acá te dejo un video de 3 minutos donde te muestro cómo funciono, por si no lo viste todavía",
    "estoy en versión beta, así que alguna le voy a pifiar. si pasa, contámelo por acá o escribile a Juan Cruz, que así voy mejorando",
    "qué lindo arrancar el año con este equipo. cualquier cosa, acá estoy 🫶",
  ].join("\n\n");
}

/** Quiénes la reciben: sólo quien tiene cuenta en el ERP (en Slack quedan cuentas de gente que ya no está). */
export async function destinatarios(gente, cuentaDe) {
  const si = [], no = [];
  for (const p of gente) (p.mail && await cuentaDe(p.mail) ? si : no).push(p);
  return { si, no };
}

/** Cierra el proceso a la hora de abrir, cuando no esté contestándole a nadie (espera hasta 5 minutos). */
export function vigilarApertura({ log, ocupada = () => false, salir = () => process.exit(0), cada = 15_000 }) {
  if (!config.abreEn || config.abierta) return null;
  log(`Abro para todo el equipo el ${new Date(config.abreEn).toLocaleString("es-AR", { timeZone: config.zona })}.`);
  const t = setInterval(() => {
    if (Date.now() < config.abreEn || (ocupada() && Date.now() < config.abreEn + 5 * 60_000)) return;
    clearInterval(t);
    log("Llegó la hora: me reinicio abierta para todo el equipo.");
    salir();
  }, cada);
  return t;
}

/* La reserva de la fila va antes de mandar («mandando»). Justo antes de publicar pasa a «dudosa» y, cuando Slack confirma, a
   «enviada». Así, si el proceso se corta, una «mandando» seguro no salió (se reintenta) y una «dudosa» puede haber llegado (no se
   repite y se le cuenta a Juan). */
export const tabla = {
  reservar: async (p) => Boolean((await rest("martina_bienvenidas?on_conflict=email", { method: "POST", body: { email: p.mail, slackId: p.id, nombre: p.nombre }, prefer: "resolution=ignore-duplicates,return=representation" }))?.length),
  /** Las que quedaron a mitad de camino: suelta las que no llegaron a publicarse (corre un solo proceso y de a una,
      así que una «mandando» vieja es de uno que ya no está) y devuelve las dudosas recientes. */
  retomar: async () => {
    const hace = (min) => encodeURIComponent(new Date(Date.now() - min * 60_000).toISOString());
    await rest(`martina_bienvenidas?estado=eq.mandando`, { method: "DELETE" });
    return (await rest(`martina_bienvenidas?select=nombre&estado=eq.dudosa&creadoEn=gte.${hace(20)}`)) ?? [];
  },
  soltar: (p) => rest(`martina_bienvenidas?email=eq.${encodeURIComponent(p.mail)}`, { method: "DELETE" }),
  marcar: (p, estado) => rest(`martina_bienvenidas?email=eq.${encodeURIComponent(p.mail)}`, { method: "PATCH", body: { estado, ...(estado === "enviada" ? { enviadaEn: new Date().toISOString() } : {}) } }),
};

/** Una pasada. Devuelve { enviadas, fallas, dudosas } (nombres). */
export async function darBienvenidas({ gente, cuentaDe, abrirPrivado, subir, base = tabla, video = VIDEO, log = () => {} }) {
  const bytes = fs.readFileSync(video); // sin video no se manda nada
  const { si } = await destinatarios(gente, cuentaDe);
  const r = { enviadas: [], fallas: [], dudosas: [] };
  for (const p of si) {
    let publicando = false;
    try {
      if (!await base.reservar(p)) continue;
      const canal = await abrirPrivado(p.id);
      await subir({ canal, nombre: "como-funciona-julieta.mp4", titulo: TITULO, bytes, comentario: textoBienvenida(p.nombre, config.probadores.includes(p.mail)), alPublicar: async () => { await base.marcar(p, "dudosa"); publicando = true; } });
      await base.marcar(p, "enviada").catch((e) => log(`Bienvenida a ${p.nombre}: salió, pero no pude anotarlo (${e.message}); no se repite.`));
      r.enviadas.push(p.nombre);
    } catch (e) {
      log(`Bienvenida a ${p.nombre}: ${e.message}`);
      /* «Slack …:» = Slack contestó que no; cualquier otra cosa al publicar puede haber salido igual. */
      if (publicando && !/^Slack /.test(e.message)) r.dudosas.push(p.nombre);
      else { await base.soltar(p).catch(() => {}); r.fallas.push(p.nombre); }
    }
  }
  return r;
}

/** Al arrancar abierta: manda las bienvenidas, reintenta las que fallaron y le cuenta a Juan cómo quedó. */
export async function abrir({ log, avisar, base = tabla, espera = 5 * 60_000, intentos = 4, ...x }) {
  if (!config.abierta) return;
  if (Date.now() > config.abreEn + VENTANA) {
    /* Estuvo apagada todo ese día: no manda bienvenidas viejas, pero que Juan lo sepa (una vez). */
    const marca = path.join(DATOS, "apertura-tarde.txt");
    if (Date.now() > config.abreEn + 7 * VENTANA || fs.existsSync(marca)) return;
    const hubo = await rest("martina_bienvenidas?select=email&limit=1").catch(() => [1]);
    if (hubo?.length) return;
    fs.writeFileSync(marca, new Date().toISOString());
    return avisar("Ya estoy abierta para todo el equipo, pero volví más de un día tarde y no mandé las bienvenidas con el video.");
  }
  const total = { enviadas: [], dudosas: [] };
  await base.retomar().then((xs) => total.dudosas.push(...xs.map((x) => x.nombre)), (e) => log(`Bienvenidas: no pude mirar las que quedaron a mitad (${e.message})`));
  let fallas = [];
  for (let i = 0; i < intentos; i++) {
    if (i) { await new Promise((ok) => setTimeout(ok, espera)); await base.retomar().catch(() => {}); }
    try {
      const r = await darBienvenidas({ ...x, base, gente: await x.elEquipo(), log });
      total.enviadas.push(...r.enviadas); total.dudosas.push(...r.dudosas); fallas = r.fallas;
      if (!fallas.length) break;
    } catch (e) { log(`Bienvenidas: ${e.message}`); fallas = [`todos (${e.message})`]; }
  }
  if (!total.enviadas.length && !total.dudosas.length && !fallas.length) return;
  log(`Bienvenidas: ${total.enviadas.length} enviadas, ${total.dudosas.length} dudosas, ${fallas.length} sin mandar.`);
  await avisar([`Ya estoy abierta para todo el equipo 🎉`, total.enviadas.length ? `Le mandé la bienvenida con el video a: ${total.enviadas.join(", ")}` : "",
    total.dudosas.length ? `No sé si les llegó (se cortó justo): ${total.dudosas.join(", ")}` : "", fallas.length ? `No le pude mandar a: ${fallas.join(", ")}` : ""].filter(Boolean).join("\n"));
}
