/* Lo que Julieta hace sola, sin que nadie le escriba (Juan, 07/12: «que siempre se mantenga proactiva y accountable»).

   Cada día hábil, a partir de la hora de la rutina (9 de Argentina por defecto), una sola vez por día:
     1. Resumen de la mañana para Manu (COO): lo vencido, lo que vence hoy, lo que no tiene dueño o fecha y lo que está en corregir,
        y lo que ya empujó dos veces sin respuesta (para que él decida). Los lunes es la reunión semanal armada: qué se cerró la
        semana pasada, qué se atrasó, qué está trabado, quién está cargado y las decisiones de la semana.
     2. Seguimiento de verdad (Juan, 07/12): a cada responsable con tareas vencidas o que vencen hoy, un mensaje por privado
        mencionándolo («che @Dante cómo venís con lo de la llamada?»). Lleva la cuenta de cuántas veces empujó cada tarea.
   Y a la tarde (16 por defecto): a quien tiene algo que vence hoy y sigue abierto, un toque corto.

   Mientras Julieta está en prueba (MARTINA_SOLO con alguien), nada de esto le llega al equipo: todo va a quienes la prueban,
   con una línea arriba que dice a quién le habría llegado. Los datos se leen con la sesión de MARTINA_RUTINA_COMO (un dueño),
   así que respeta los permisos de la base como cualquier pregunta. */
import { guardarBorradores } from "./borradores.mjs";
import path from "node:path";
import { config, DATOS, hoyAR } from "./config.mjs";
import { atender, esNada } from "./agente.mjs";
import { escribirJson, leerJson } from "./disco.mjs";
import { avisarFalla } from "./feedback.mjs";
import { decisionesDesde } from "./memoria.mjs";
import { cuentaDe, comoPersona, hayBase } from "./base.mjs";
import { comentarComoJulieta, comentarioDeSeguimiento, ultimosComentarios } from "./seguimiento.mjs";

const ARCHIVO = path.join(DATOS, "rutinas.json");
const leer = () => leerJson(ARCHIVO, {});
const guardar = (e) => escribirJson(ARCHIVO, e, 2);
const INTENTOS = 4; // si a alguien no le pudo escribir, cuántas pasadas prueba (una cada 5 minutos) antes de dejarlo y avisar

function ahoraAR() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: config.zona, weekday: "short", hour: "numeric", hourCycle: "h23" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { fecha: hoyAR(), hora: Number(p.hour), finde: p.weekday === "Sat" || p.weekday === "Sun", lunes: p.weekday === "Mon" };
}

const primerNombre = (n) => String(n ?? "").trim().split(/\s+/)[0] || "";

/** Manda el texto como lo haría una persona: una línea por mensaje. En prueba, arriba va a quién le habría llegado. */
/** Lo mismo, en el canal con Manu. */
async function enviarACanal(api, canal, texto) {
  let salio = false;
  for (const parte of String(texto).split("\n").map((l) => l.trim()).filter(Boolean)) await api("chat.postMessage", { channel: canal, text: parte }).then(() => { salio = true; }, (e) => { throw Object.assign(e, { yaSalio: salio }); });
}

async function enviar(api, slackId, texto, aviso) {
  const dm = await api("conversations.open", { users: slackId });
  const canal = dm.channel?.id;
  if (!canal) throw new Error("Slack no abrió el privado");
  const partes = String(texto).split("\n").map((l) => l.trim()).filter(Boolean);
  if (aviso) partes.unshift(`_${aviso}_`);
  for (const [i, parte] of partes.entries()) {
    if (i) await new Promise((ok) => setTimeout(ok, Math.min(2200, 500 + parte.length * 25)));
    /* Si ya salió algún renglón, no se vuelve a empezar: le llegaría repetido. */
    try { await api("chat.postMessage", { channel: canal, text: parte }); } catch (e) { throw Object.assign(e, { yaSalio: i > (aviso ? 1 : 0) }); }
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
  const nombreDeMail = (mail) => (e.datos ?? []).find((m) => mail && m.activo !== false && String(m.email ?? "").toLowerCase() === mail)?.nombre ?? "";
  return { nombreDeMail, tareas, vencidas, deHoy, sinDueno, sinFecha, corregir, linea, miembros, proyecto };
}

/** Lo de la semana para la reunión de los lunes: lo que se cerró, lo trabado y la carga de cada uno. */
async function semana(yo, r) {
  const desde = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const c = await yo.pedir("tareas", { query: `select=id,nombre,responsables,proyectoId,cerradaEn&estado=eq.completada&cerradaEn=gte.${desde}&limit=500` });
  const cerradas = (c.datos ?? []).map((x) => ({ ...x, quienes: (x.responsables ?? []).map((id) => r.miembros[id]).filter(Boolean) }));
  const abiertas = new Set(r.tareas.map((x) => x.id));
  const t = await yo.pedir("tareas", { query: "select=id,bloqueadaPor&estado=not.in.(completada,idea)&limit=2000" });
  const trabadas = (t.datos ?? []).filter((x) => (x.bloqueadaPor ?? []).some((b) => abiertas.has(b))).map((x) => r.tareas.find((y) => y.id === x.id)).filter(Boolean);
  const carga = new Map();
  for (const x of r.tareas) for (const m of x.quienes) carga.set(m.nombre, (carga.get(m.nombre) ?? 0) + 1);
  const decisiones = decisionesDesde(desde);
  return [
    `Cerradas en los últimos 7 días (${cerradas.length}):\n${cerradas.slice(0, 40).map((x) => `- «${x.nombre}» (${r.proyecto[x.proyectoId] ?? ""}; ${x.quienes.map((m) => m.nombre).join(", ") || "nadie"})`).join("\n") || "ninguna"}`,
    lista("Trabadas por otra tarea sin terminar", trabadas, r.linea),
    `Tareas abiertas por persona: ${[...carga.entries()].sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ${k}`).join(", ") || "nadie tiene"}`,
    `Decisiones de la semana (de charlas, canales y reuniones):\n${decisiones.map((d) => `- ${d.t}${d.quien ? ` (${d.quien})` : ""}`).join("\n") || "ninguna anotada"}`,
  ].join("\n\n");
}

const MAX = 25;
const lista = (titulo, xs, linea) => xs.length ? `${titulo} (${xs.length}):\n${xs.slice(0, MAX).map(linea).join("\n")}${xs.length > MAX ? `\n…y ${xs.length - MAX} más` : ""}` : `${titulo}: ninguna`;

export function crearRutinas({ api, elEquipo, log }) {
  let corriendo = false;

  async function correr({ forzar = false, tipo = "" } = {}) {
    if (corriendo) return "ya estoy corriendo la rutina";
    const ahora = ahoraAR();
    const estado = leer();
    if (!tipo) {
      if (ahora.finde) return null;
      /* Con hora tope: si el servidor vuelve a la noche, no le escribe a la gente a las 22:30 (prueba del 29/12). */
      if (ahora.hora >= config.rutinaHora && ahora.hora < config.rutinaHora + 4 && estado.ultima !== ahora.fecha) tipo = "manana";
      else if (ahora.hora >= config.seguimientoHora && ahora.hora < config.seguimientoHora + 3 && estado.ultimaTarde !== ahora.fecha) tipo = "tarde";
      else return null;
    }
    if (!forzar && (ahora.finde || config.sinRutina.includes(ahora.fecha))) return null;
    const semanal = tipo === "semanal" || (tipo === "manana" && ahora.lunes);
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
      const probadores = gente.filter((g) => config.informesPara.includes(g.mail));
      const coo = gente.find((g) => config.cooMail && g.mail === config.cooMail) ?? gente.find((g) => /^manuel\b|^manu\b/i.test(g.nombre));
      /* Nivel 1: todo va al canal con Manu (#test-julieta, donde Juan audita) o, sin canal, a Manu por privado con copia a Juan.
         Lo de los demás es «avisale a X» con el mensaje exacto que ella le mandaría. */
      const nivel1 = config.nivel < 2 && Boolean(coo || config.canalManu);
      const entregar = async (destino, nombre, texto) => {
        if (nivel1) await guardarBorradores(texto, { origen: "rutina" });
        if (nivel1 && config.canalManu) await enviarACanal(api, config.canalManu, texto);
        else if (nivel1) {
          await enviar(api, coo.id, texto);
          for (const p of probadores.filter((x) => x.id !== coo.id)) await enviar(api, p.id, texto, `(copia) le mandé esto a ${primerNombre(coo.nombre)}${destino?.id === coo.id ? "" : `, para que le hable a ${nombre}`}`);
        } else if (prueba) { for (const p of probadores) await enviar(api, p.id, texto, `(prueba) esto le llegaría a ${nombre}`); }
        else if (destino) await enviar(api, destino.id, texto);
      };
      /* Lo que en nivel 2 es un mensaje a la persona, en nivel 1 es un recordatorio para Manu. */
      const esElQueLee = (m) => Boolean(coo) && String(m?.email ?? "").toLowerCase() === coo.mail;
      const pedirA = (m, pedido) => nivel1 && esElQueLee(m)
        ? `Le estás hablando a Manu: escribile directo a él, en segunda persona (nunca «avisale a Manu»). Escribile ${pedido}`
        : nivel1
        ? `Escribile a Manu «avisale a ${primerNombre(m.nombre)}:» y abajo, sin comillas, los mensajes LITERALES que le mandarías vos a ${m.nombre}, una línea por mensaje de Slack (sin aclarar que no le podés escribir, Manu ya lo sabe; no lo escribas como si fuera de Manu). Los mensajes: escribile ${pedido}`
        : `Escribile por privado a ${m.nombre} ${pedido}`;
      const hoy = ahora.fecha;
      const r = await relevar(yo, hoy);
      /* Nivel 2: lee lo que ya se dijo en cada tarea antes de preguntar, y deja escrito el seguimiento. */
      const nivel2 = !nivel1 && !prueba;
      const dichos = nivel2 ? await ultimosComentarios(yo, [...r.vencidas, ...r.deHoy].map((x) => x.id)).catch((e) => { log(`Rutina: no pude leer los comentarios (${e.message})`); return new Map(); }) : new Map();
      const conDichos = (x) => `${r.linea(x)}${dichos.get(x.id)?.length ? `\n  comentarios de la tarea: ${dichos.get(x.id).join(" | ")}` : ""}`;
      const comentar = async (tareas) => {
        if (!nivel2) return;
        for (const x of new Set(tareas)) {
          const c = comentarioDeSeguimiento({ ...x, quienes: x.quienes.filter(alcanzable) }, empujones[x.id], { hoy, coo: r.nombreDeMail(coo?.mail), contestada: contestada(x) });
          if (!c) continue;
          const h = await comentarComoJulieta(yo, x.id, c.texto).catch((e) => ({ error: e.message }));
          if (h.ok) { empujones[x.id] = { ...empujones[x.id], [c.marca]: hoy }; anotar(); } else log(`Rutina: no pude comentar ${x.id}: ${h.error}`);
        }
      };
      const base = { persona: { nombre: cuenta.nombre ?? "Juan", mail: cuenta.email, cuenta }, equipoSlack: gente, hoy, lugar: "privado" };
      /* Lo contado en la etapa de prueba no vale: esos mensajes nunca le llegaron a la persona. */
      const empujones = nivel2 && !estado.directo ? {} : estado.empujones ?? {};
      if (nivel2) estado.directo = true;
      /* Una vez por día y por tarea, aunque tenga varios responsables o se le escriba a la mañana y a la tarde. */
      const contar = (x) => { const e = empujones[x.id]; if (e?.ultimo !== hoy) empujones[x.id] = { ...e, n: (e?.n ?? 0) + 1, ultimo: hoy, fecha: x.fecha }; };
      /* Si le cambiaron la fecha, se empieza de cero: lo de antes ya quedó arreglado. */
      for (const x of r.tareas) if (empujones[x.id]?.fecha && empujones[x.id].fecha !== x.fecha) delete empujones[x.id];
      /** Cuántos días se la preguntó ANTES de hoy (si no, al segundo responsable le decía que ya se la había nombrado). */
      const previas = (x) => { const e = empujones[x.id]; return (e?.n ?? 0) - (e?.ultimo === hoy ? 1 : 0); };
      const contestada = (x) => { const u = dichos.get(x.id)?.at(-1); return Boolean(u) && !u.slice(11).startsWith("Julieta:") && Date.parse(hoy) - Date.parse(u.slice(0, 10)) <= 7 * 86_400_000; }; // hace poco: si pasó el día que dijo, vuelve a contar
      /* Lo de hoy ya mandado, persona por persona y anotado apenas sale: si algo falla o se reinicia a mitad, la próxima pasada
         sigue con los que faltan en vez de escribirles de nuevo a todos (prueba del 29/12: 4 resúmenes iguales a Manu). */
      const previo = !forzar && estado.progreso?.dia === hoy && estado.progreso?.tipo === tipo ? estado.progreso : null;
      const progreso = { dia: hoy, tipo, hechos: previo?.hechos ?? [], intentos: (previo?.intentos ?? 0) + 1 };
      const anotar = (extra = {}) => guardar({ ...estado, progreso, empujones, ...extra });
      anotar();
      const fallaron = [];
      const unaVez = async (clave, nombre, hacer) => {
        if (progreso.hechos.includes(clave)) return true;
        try { await hacer(); } catch (e) {
          log(`Rutina: no pude con ${nombre} (${e.message})${e.yaSalio ? "; algo le llegó, no lo repito" : ""}`);
          if (!e.yaSalio) { fallaron.push(nombre); return false; }
        }
        progreso.hechos.push(clave); anotar();
        return true;
      };
      /** ¿Se cierra la rutina de hoy? Con fallas pendientes vuelve en la próxima pasada, hasta agotar los intentos. */
      const cerrar = () => {
        if (!fallaron.length) return true;
        if (!forzar && progreso.intentos < INTENTOS) return false;
        avisarFalla("rutina", `en la rutina de hoy no le pude escribir a ${fallaron.join(", ")}`);
        return true;
      };
      const automatico = (nombre) => (nivel2 ? { automatico: nombre } : {});
      /* Una tarea de medio equipo (una cena, un evento) no se persigue uno por uno: va en el resumen y lo decide Manu. */
      /* Sin cuenta en Slack no hay a quién escribirle: no se cuenta como preguntado, se lo dice a Manu. */
      const alcanzable = (m) => !nivel2 || Boolean(slackDe(m.email));
      const personal = (x) => !nivel2 || x.quienes.length <= 3;
      const codigoDe = (mail) => { const i = gente.findIndex((g) => g.mail && g.mail === String(mail ?? "").toLowerCase()); return i >= 0 ? `@p${i + 1}` : ""; };

      if (tipo === "tarde") {
        /* A la tarde: lo que vence hoy y sigue abierto, un toque corto a cada uno. */
        let n = 0;
        const porPersona = new Map();
        for (const x of r.deHoy.filter(personal)) for (const m of x.quienes) if (m.activo !== false) { if (!porPersona.has(m.id)) porPersona.set(m.id, { m, tareas: [] }); porPersona.get(m.id).tareas.push(x); }
        for (const { m, tareas } of [...porPersona.values()].filter(({ m }) => alcanzable(m)).slice(0, config.rutinaMaxEmpujones)) await unaVez(m.id, m.nombre, async () => {
          const msg = await atender({ ...base, clave: `tarde:${hoy}:${m.id}`, esAudio: false, ...automatico(m.nombre),
            texto: `[SEGUIMIENTO AUTOMÁTICO DE LA TARDE, no es un mensaje de una persona. No crees ni edites nada.]
${pedirA(m, `(mencionalo con ${codigoDe(m.email) || primerNombre(m.nombre)}) un toque corto porque hoy vence esto y sigue abierto: cómo viene, si llega hoy o qué necesita. Una o dos líneas, sin sermón, sin repetir lo que ya le dijiste a la mañana.`)}
${tareas.slice(0, 6).map(conDichos).join("\n")}` });
          if (esNada(msg.texto)) return;
          await entregar(slackDe(m.email), m.nombre, msg.texto);
          tareas.slice(0, 6).forEach(contar);
          n++;
        });
        if (!cerrar()) return `me faltó escribirle a ${fallaron.join(", ")}; pruebo de nuevo en 5 minutos`;
        anotar({ ultimaTarde: hoy });
        log(`Seguimiento de la tarde ${hoy}: ${n} persona(s)${prueba ? " (en prueba)" : ""}.`);
        return `listo: seguimiento de la tarde a ${n} persona(s)`;
      }

      /* Lo que ya se empujó dos veces o más y sigue vencido: lo decide Manu. */
      const aEscalar = r.vencidas.filter((x) => (empujones[x.id]?.n ?? 0) >= 2);

      /* 1. Resumen para Manu. */
      const datos = [lista("Vencidas", r.vencidas, conDichos), lista("Vencen hoy", r.deHoy, conDichos), lista("En corregir", r.corregir, r.linea),
        lista("Sin responsable", r.sinDueno, r.linea), lista("Arrancadas y sin fecha", r.sinFecha, r.linea),
        lista("Ya las empujé 2 veces o más y siguen vencidas (para que decida Manu)", aEscalar, (x) => `${r.linea(x)} — la empujé ${empujones[x.id].n} veces`),
        ...(semanal ? [await semana(yo, r)] : [])].join("\n\n");
      /* Quiénes tienen algo vencido o que vence hoy (sin contar a Manu, que es quien lee). */
      const porPersona = new Map();
      for (const x of [...r.vencidas, ...r.deHoy].filter(personal)) for (const m of x.quienes) {
        if (m.activo === false) continue;
        if (!porPersona.has(m.id)) porPersona.set(m.id, { m, tareas: [] });
        porPersona.get(m.id).tareas.push(x);
      }
      const todos = [...porPersona.values()].filter(({ m }) => !esElQueLee(m) && alcanzable(m));
      if (todos.length > config.rutinaMaxEmpujones) log(`Rutina: ${todos.length} personas con algo pendiente y el tope es ${config.rutinaMaxEmpujones}: hoy quedan afuera ${todos.slice(config.rutinaMaxEmpujones).map(({ m }) => m.nombre).join(", ")}.`);
      const aEmpujar = [...porPersona.values()].filter(({ m }) => !esElQueLee(m) && alcanzable(m)).slice(0, config.rutinaMaxEmpujones);
      const sinSlack = [...porPersona.values()].filter(({ m }) => !alcanzable(m)).map(({ m }) => m.nombre);
      const paraAvisar = nivel1 && !semanal && aEmpujar.length
        ? `\n\nA quién avisarle (con ${"@"}pN para mencionarlo; «ya la empujaste» = cuántas veces):\n${aEmpujar.map(({ m, tareas }) => `${primerNombre(m.nombre)} ${codigoDe(m.email)}: ${tareas.slice(0, 6).map((x) => `«${x.nombre}» ${x.fecha === hoy ? "vence hoy" : "VENCIDA"}${previas(x) ? `, ya la empujaste ${previas(x)}` : ""}`).join("; ")}`).join("\n")}`
        : "";
      let enviados = 0;
      await unaVez("coo", coo?.nombre ?? "Manu", async () => {
        const resumen = await atender({ ...base, clave: `rutina:${hoy}:coo`, esAudio: false, ...automatico(coo?.nombre ?? "Manu"),
        texto: semanal ? `[REUNIÓN SEMANAL AUTOMÁTICA DEL LUNES, no es un mensaje de una persona. No crees ni edites nada.]
Escribile a Manu (Manuel, el COO, tu jefe directo) la reunión semanal ya armada, como se la mandarías por Slack el lunes temprano: cómo cerró la semana pasada (lo que se terminó, festejalo corto), lo que se atrasó y lo trabado, quién está muy cargado, las decisiones que se tomaron y si alguna quedó sin tarea, y lo que hay que destrabar esta semana. Agrupá, nombrá personas y tareas concretas y cerrá con las 1 o 2 decisiones que necesitás de él.
Hay ${r.tareas.length} tareas abiertas. Los datos (${hoy}):\n\n${datos}` : `[RUTINA AUTOMÁTICA DE LA MAÑANA, no es un mensaje de una persona. No crees ni edites nada.]
Escribile a Manu (Manuel, el COO, tu jefe directo) el resumen de la mañana de cómo viene la ejecución, como se lo mandarías por Slack a primera hora.
Corto y claro (Juan, 11/12: «que sea más concisa, primero qué vence y de quién»):
- La primera línea es el titular: qué está vencido o vence hoy y de quién. Si no hay vencidas no lo anuncies aparte («no hay nada vencido» y después «hoy vencen dos» confunde): andá directo a lo que hay. Si no hay nada de nada, una línea y festejalo.
- Cada dato una sola vez. Nada de repetir la misma tarea en dos lugares.
- Manu es con quien hablás: lo suyo va en segunda persona («la tuya»), nunca «avisale a Manu».
- ${nivel1 ? "Para cada OTRA persona que tiene algo vencido o que vence hoy, al final: «avisale a <nombre>:» y abajo los 1 o 2 mensajes literales que le mandarías (corto, humano, como mucho una pregunta; si ya la empujaste antes por la misma, un poco más firme). Nada más de esa persona fuera de ese bloque." : "A los demás les escribís vos aparte: acá no los repitas, sólo nombralos si hay algo para que decida Manu."}
- Usá criterio, como una persona: si una tarea es claramente un chiste o una prueba (algo absurdo, como «comprar un pony rosa»), o quedó a medias (sin título, sin nada), no la trates como trabajo ni la persigas: juntalas en una línea con humor y preguntá si las borrás.
${nivel2 ? "- Las tareas con más de 3 responsables no se las preguntás a cada uno: si están vencidas, preguntale a él si ya se cierran.\n" : ""}- Si hay tareas que ya empujaste 2 veces sin respuesta, decíselo para que decida.
- Cerrá, si hace falta, con una sola pregunta.
Hay ${r.tareas.length} tareas abiertas. Los datos de hoy (${hoy}):\n\n${datos}${paraAvisar}${sinSlack.length ? `\n\nNo les puedo escribir porque no los encuentro en Slack: ${sinSlack.join(", ")} (si tienen algo vencido, decíselo)` : ""}` });
        await entregar(coo, coo?.nombre ?? "Manu", esNada(resumen.texto) ? "no tengo nada vencido ni para hoy 🙌" : resumen.texto);
        enviados++;
      });

      /* 2. Seguimiento a quienes tienen tareas vencidas o que vencen hoy. En nivel 1 ya fue dentro del resumen (un solo mensaje,
         sin repetir); en nivel 2 le escribe a cada uno. */
      if (paraAvisar) for (const { tareas } of aEmpujar) tareas.forEach(contar);
      const seguidas = [];
      for (const { m, tareas } of paraAvisar ? [] : aEmpujar) if (await unaVez(m.id, m.nombre, async () => {
        const nombre = primerNombre(m.nombre);
        const msg = await atender({ ...base, clave: `rutina:${hoy}:${m.id}`, esAudio: false, ...automatico(m.nombre),
          texto: `[SEGUIMIENTO AUTOMÁTICO DE LA MAÑANA, no es un mensaje de una persona. No crees ni edites nada.]
${pedirA(m, `(llamalo ${nombre} y mencionalo con ${codigoDe(m.email) || nombre}, por ejemplo "che ${codigoDe(m.email) || nombre} cómo venís con…") por sus tareas: las vencidas, cariñoso pero firme (para cuándo las cierra o qué lo traba); las que vencen hoy, cómo viene. Ofrecele ayuda. Corto, humano, sin sermón. Como mucho una pregunta. Si ya lo empujaste antes por la misma, decílo distinto y un poco más firme. Si en los comentarios de la tarea ya contestó cómo viene, no se lo vuelvas a preguntar: partí de eso. Las que son claramente un chiste o una prueba («comprar un pony rosa», «asd», «test») no se las nombres. Si no queda nada que preguntarle, o pidió que no le escribas hasta otro día, respondé sólo NADA.`)}
Sus tareas al ${hoy}:\n${tareas.slice(0, 10).map((x) => `${conDichos(x)}${x.fecha === hoy ? " — vence HOY" : " — VENCIDA"}${previas(x) ? ` — ya la empujaste ${previas(x)} vez/veces` : ""}`).join("\n")}` });
        if (esNada(msg.texto)) return;
        await entregar(slackDe(m.email), m.nombre, msg.texto);
        tareas.slice(0, 10).forEach(contar);
        enviados++;
      })) seguidas.push(...tareas.slice(0, 10).filter((x) => empujones[x.id]?.ultimo === hoy));
      await comentar(seguidas);
      if (!cerrar()) { anotar(); return `me faltó escribirle a ${fallaron.join(", ")}; pruebo de nuevo en 5 minutos`; }
      /* Las tareas que ya no están abiertas salen de la cuenta de empujones. */
      const abiertas = new Set(r.tareas.map((x) => x.id));
      for (const id of Object.keys(empujones)) if (!abiertas.has(id)) delete empujones[id];
      anotar({ ultima: hoy, enviados, en: new Date().toISOString() });
      log(`Rutina ${hoy}${semanal ? " (semanal)" : ""}: resumen para ${coo?.nombre ?? "Manu"} y ${seguidas.length ? "seguimiento de " + seguidas.length + " tarea(s)" : "sin seguimientos"}${prueba ? " (en prueba: sólo a quienes la prueban)" : ""}. ${r.tareas.length} abiertas, ${r.vencidas.length} vencidas.`);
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
