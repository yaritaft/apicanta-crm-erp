/* Lo que Martina hace sola, sin que nadie le escriba (Juan, 07/12: «que siempre se mantenga proactiva y accountable»).

   Cada día hábil, a partir de la hora de la rutina (9 de Argentina por defecto), una sola vez por día:
     1. Resumen de la mañana para Manu (COO): lo vencido, lo que vence hoy, lo que no tiene dueño o fecha y lo que está en corregir.
     2. Un empujón a cada responsable que tiene tareas vencidas, con cariño, pidiendo fecha nueva o qué lo traba.

   Mientras Martina está en prueba (MARTINA_SOLO con alguien), nada de esto le llega al equipo: todo va a quienes la prueban,
   con una línea arriba que dice a quién le habría llegado. Los datos se leen con la sesión de MARTINA_RUTINA_COMO (un dueño),
   así que respeta los permisos de la base como cualquier pregunta. */
import fs from "node:fs";
import path from "node:path";
import { config, DATOS, hoyAR } from "./config.mjs";
import { atender } from "./agente.mjs";
import { cuentaDe, comoPersona, hayBase } from "./base.mjs";

const ARCHIVO = path.join(DATOS, "rutinas.json");
const leer = () => { try { return JSON.parse(fs.readFileSync(ARCHIVO, "utf8")); } catch { return {}; } };
const guardar = (e) => { fs.mkdirSync(DATOS, { recursive: true }); fs.writeFileSync(ARCHIVO, JSON.stringify(e, null, 2)); };

function ahoraAR() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: config.zona, weekday: "short", hour: "numeric", hourCycle: "h23" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { fecha: hoyAR(), hora: Number(p.hour), finde: p.weekday === "Sat" || p.weekday === "Sun" };
}

const primerNombre = (n) => String(n ?? "").trim().split(/\s+/)[0] || "";

/** Manda el texto como lo haría una persona: una línea por mensaje. En prueba, arriba va a quién le habría llegado. */
async function enviar(api, slackId, texto, aviso) {
  const dm = await api("conversations.open", { users: slackId });
  const canal = dm.channel?.id;
  if (!canal) return;
  const partes = String(texto).split("\n").map((l) => l.trim()).filter(Boolean);
  if (aviso) partes.unshift(`_${aviso}_`);
  for (const [i, parte] of partes.entries()) {
    if (i) await new Promise((ok) => setTimeout(ok, Math.min(2200, 500 + parte.length * 25)));
    await api("chat.postMessage", { channel: canal, text: parte });
  }
}

/** Lee las tareas abiertas y las ordena en lo que le importa a una project manager. */
async function relevar(yo, hoy) {
  const [t, p, e] = await Promise.all([
    yo.pedir("tareas", { query: "select=id,nombre,estado,prioridad,fecha,responsables,proyectoId,madreId&estado=not.in.(completada,idea)&porAprobar=eq.false&limit=2000" }),
    yo.pedir("proyectos", { query: "select=id,nombre&limit=500" }),
    yo.pedir("equipo", { query: "select=id,nombre,email,activo&limit=500" }),
  ]);
  if (!t.ok) throw new Error(`no pude leer tareas (HTTP ${t.status})`);
  const proyecto = Object.fromEntries((p.datos ?? []).map((x) => [x.id, x.nombre]));
  const miembros = Object.fromEntries((e.datos ?? []).map((x) => [x.id, x]));
  const tareas = (t.datos ?? []).map((x) => ({
    ...x, proyecto: proyecto[x.proyectoId] ?? "",
    quienes: (Array.isArray(x.responsables) ? x.responsables : []).map((id) => miembros[id]).filter(Boolean),
  }));
  const linea = (x) => `- «${x.nombre}» (${x.proyecto || "sin proyecto"}; ${x.estado}; prioridad ${x.prioridad}; fecha ${x.fecha ?? "sin fecha"}; responsables: ${x.quienes.map((m) => m.nombre).join(", ") || "nadie"})`;
  const vencidas = tareas.filter((x) => x.fecha && x.fecha < hoy);
  const deHoy = tareas.filter((x) => x.fecha === hoy);
  const sinDueno = tareas.filter((x) => !x.quienes.length && !x.madreId);
  const sinFecha = tareas.filter((x) => !x.fecha && !x.madreId && x.estado !== "sin iniciar");
  const corregir = tareas.filter((x) => x.estado === "corregir");
  return { tareas, vencidas, deHoy, sinDueno, sinFecha, corregir, linea, miembros };
}

const MAX = 25;
const lista = (titulo, xs, linea) => xs.length ? `${titulo} (${xs.length}):\n${xs.slice(0, MAX).map(linea).join("\n")}${xs.length > MAX ? `\n…y ${xs.length - MAX} más` : ""}` : `${titulo}: ninguna`;

export function crearRutinas({ api, elEquipo, log }) {
  let corriendo = false;

  async function correr({ forzar = false } = {}) {
    if (corriendo) return "ya estoy corriendo la rutina";
    const ahora = ahoraAR();
    const estado = leer();
    if (!forzar && (ahora.finde || ahora.hora < config.rutinaHora || estado.ultima === ahora.fecha)) return null;
    if (!hayBase()) return "sin base";
    corriendo = true;
    try {
      const comoMail = config.rutinaComo || config.soloPara[0];
      const cuenta = comoMail ? await cuentaDe(comoMail) : null;
      if (!cuenta) { log(`Rutina: ${comoMail || "nadie"} no tiene cuenta en el ERP`); return "sin cuenta"; }
      const yo = comoPersona(cuenta.email);
      const gente = await elEquipo();
      const slackDe = (mail) => gente.find((g) => g.mail && g.mail === String(mail ?? "").toLowerCase());
      const prueba = config.soloPara.length > 0;
      const probadores = gente.filter((g) => config.soloPara.includes(g.mail));
      const entregar = async (destino, nombre, texto) => {
        if (prueba) { for (const p of probadores) await enviar(api, p.id, texto, `(prueba) esto le llegaría a ${nombre}`); }
        else if (destino) await enviar(api, destino.id, texto);
      };
      const hoy = ahora.fecha;
      const r = await relevar(yo, hoy);
      const base = { persona: { nombre: cuenta.nombre ?? "Juan", mail: cuenta.email, cuenta }, equipoSlack: gente, hoy, lugar: "privado" };

      /* 1. Resumen para Manu. */
      const coo = gente.find((g) => config.cooMail && g.mail === config.cooMail) ?? gente.find((g) => /^manuel\b|^manu\b/i.test(g.nombre));
      const datos = [lista("Vencidas", r.vencidas, r.linea), lista("Vencen hoy", r.deHoy, r.linea), lista("En corregir", r.corregir, r.linea),
        lista("Sin responsable", r.sinDueno, r.linea), lista("Arrancadas y sin fecha", r.sinFecha, r.linea)].join("\n\n");
      const resumen = await atender({ ...base, clave: `rutina:${hoy}:coo`, esAudio: false,
        texto: `[RUTINA AUTOMÁTICA DE LA MAÑANA, no es un mensaje de una persona. No crees ni edites nada.]
Escribile a Manu (Manuel, el COO, tu jefe directo) el resumen de la mañana de cómo viene la ejecución, como se lo mandarías por Slack a primera hora.
Arrancá con lo más importante (lo vencido y lo urgente), nombrá personas y tareas concretas, agrupá si hay muchas, y cerrá con qué decisión o ayuda necesitás de él (como mucho una pregunta). Si está todo al día, decíselo corto y festejalo.
Hay ${r.tareas.length} tareas abiertas. Los datos de hoy (${hoy}):\n\n${datos}` });
      await entregar(coo, coo?.nombre ?? "Manu", resumen.texto);
      let enviados = 1;

      /* 2. Empujones a quienes tienen tareas vencidas. */
      const porPersona = new Map();
      for (const x of r.vencidas) for (const m of x.quienes) {
        if (m.activo === false) continue;
        if (!porPersona.has(m.id)) porPersona.set(m.id, { m, tareas: [] });
        porPersona.get(m.id).tareas.push(x);
      }
      for (const { m, tareas } of [...porPersona.values()].slice(0, config.rutinaMaxEmpujones)) {
        const nombre = primerNombre(m.nombre);
        const msg = await atender({ ...base, clave: `rutina:${hoy}:${m.id}`, esAudio: false,
          texto: `[RUTINA AUTOMÁTICA, no es un mensaje de una persona. No crees ni edites nada.]
Escribile por privado a ${m.nombre} (llamalo ${nombre}) un empujón cariñoso pero firme por sus tareas vencidas: que te diga para cuándo las cierra o qué lo traba, y ofrecele ayuda. Corto, humano, sin sermón. Como mucho una pregunta.
Sus tareas vencidas al ${hoy}:\n${tareas.slice(0, 10).map(r.linea).join("\n")}` });
        await entregar(slackDe(m.email), m.nombre, msg.texto);
        enviados++;
      }
      guardar({ ...estado, ultima: hoy, enviados, en: new Date().toISOString() });
      log(`Rutina ${hoy}: resumen para ${coo?.nombre ?? "Manu"} y ${enviados - 1} empujón(es)${prueba ? " (en prueba: sólo a quienes la prueban)" : ""}. ${r.tareas.length} abiertas, ${r.vencidas.length} vencidas.`);
      return `listo: ${enviados} mensaje(s)`;
    } catch (e) {
      log(`Rutina: ${e.message}`);
      return `error: ${e.message}`;
    } finally {
      corriendo = false;
    }
  }

  return {
    correr,
    arrancar() {
      setTimeout(() => correr().catch(() => {}), 60_000);
      setInterval(() => correr().catch(() => {}), 5 * 60_000);
    },
  };
}
