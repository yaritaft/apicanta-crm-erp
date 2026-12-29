/* El manual de Julieta: lo que le enseñan y no se olvida (Juan, 10/12: «que Manu la vaya moldeando en base a lo que a él
   le sirva: que le enseñe nuevas responsabilidades y tareas y que ella las aprenda y se las programe sola»).

   - contexto: lo que tiene que saber siempre (su objetivo, cómo trabaja Yari, cómo se organiza el equipo). Va al prompt.
   - habilidad: algo que hace, con las instrucciones de quien se lo enseñó, que se dispara cuando se lo piden, sola a una
     hora o cuando alguien escribe en un canal. Las que corren solas las mira un reloj de un minuto (iniciarManual).

   Vive en martina_manual (sql/manual.sql); acá hay una copia para no leer la base en cada mensaje. */
import { config } from "./config.mjs";
import { avisarFalla } from "./feedback.mjs";

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIAS = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
const VENTANA_MS = 4 * 3600_000; // si el servicio estuvo caído, una habilidad horaria todavía corre hasta 4 horas tarde

let filas = [];
let log = () => {};

export async function rest(ruta, { method = "GET", body, prefer } = {}) {
  const r = await fetch(`${config.supabaseUrl.replace(/\/$/, "")}/rest/v1/${ruta}`, {
    method,
    headers: { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}`, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${ruta.split("?")[0]} ${r.status} ${t.slice(0, 160)}`);
  return t ? JSON.parse(t) : null;
}
const hayBase = () => Boolean(config.supabaseUrl && config.supabaseServicio);
const ensayo = () => process.env.MARTINA_ENSAYO === "1";

export async function leerManual() {
  if (!hayBase()) return filas;
  filas = (await rest("martina_manual?activo=eq.true&order=id")) ?? [];
  return filas;
}
/** Para las pruebas: reemplaza la copia en memoria. */
export const usarFilas = (f) => { filas = f; };
export const manual = () => filas;

/** Normaliza los días: «todos», «habiles» o una lista «lun,mie,vie». Devuelve null si no se entiende. */
export function normalizarDias(d) {
  const s = String(d ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, "");
  if (!s || s === "todos" || s === "todoslosdias") return "todos";
  if (["habiles", "diashabiles", "lunesaviernes", "lun-vie"].includes(s)) return "habiles";
  const lista = s.split(",").map((x) => x.slice(0, 3)).filter(Boolean);
  return lista.length && lista.every((x) => DIAS.includes(x)) ? [...new Set(lista)].join(",") : null;
}

/** Lo que falta para guardar una habilidad (vacío = está completa). */
export function faltaEnHabilidad(h) {
  const f = [];
  if (!String(h.nombre ?? "").trim()) f.push("un nombre corto");
  if (String(h.instrucciones ?? h.texto ?? "").trim().length < 15) f.push("las instrucciones (qué hacer, de dónde sacar la info y cómo tiene que quedar)");
  if (!["pedido", "horario", "canal"].includes(h.disparador)) f.push("cuándo se hace (cuando te lo piden, a una hora o cuando escriben en un canal)");
  if (h.disparador === "horario") {
    if (!HORA.test(h.hora ?? "")) f.push("la hora (HH:MM)");
    if (!normalizarDias(h.dias)) f.push("qué días (todos, hábiles o cuáles)");
  }
  if (h.disparador === "canal" && !String(h.canal ?? "").replace(/^#/, "").trim()) f.push("qué canal");
  if (h.disparador !== "pedido" && !h.para) f.push("a quién le llega el resultado");
  return f;
}

/** Día y hora de Argentina de un instante. */
function enAR(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: config.zona, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { dow, hhmm: `${p.hour}:${p.minute}`, dia: new Intl.DateTimeFormat("en-CA", { timeZone: config.zona }).format(d) };
}

function tocaHoy(dias, dow) {
  const d = normalizarDias(dias) ?? "todos";
  if (d === "todos") return true;
  if (d === "habiles") return dow >= 1 && dow <= 5;
  return d.split(",").includes(DIAS[dow]);
}

const NOMBRE_DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** Cuándo corrió y cuándo vuelve a correr una habilidad horaria, en palabras (Juan, 10/12: Julieta le prometió a Manu
    el borrador «hoy a las 19» a las 19:07, cuando ya había salido a las 19:00). */
export function cuandoCorre(h, ahora = new Date()) {
  if (!h || h.tipo !== "habilidad" || h.disparador !== "horario" || !HORA.test(h.hora ?? "")) return null;
  const a = enAR(ahora);
  const yaCorrioHoy = Boolean(h.ultimaVez && enAR(new Date(h.ultimaVez)).dia === a.dia);
  let proxima = null;
  for (let i = 0; i < 8 && !proxima; i++) {
    const x = enAR(new Date(ahora.getTime() + i * 86_400_000));
    if (!tocaHoy(h.dias, x.dow)) continue;
    if (i === 0 && (yaCorrioHoy || a.hhmm >= h.hora)) continue;
    proxima = `${i === 0 ? "hoy" : i === 1 ? "mañana" : `el ${NOMBRE_DIA[x.dow]} ${x.dia.slice(8)}/${x.dia.slice(5, 7)}`} a las ${h.hora}`;
  }
  const ultima = h.ultimaVez ? new Intl.DateTimeFormat("es-AR", { timeZone: config.zona, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(h.ultimaVez)) : null;
  return { ahora: `${a.dia} ${a.hhmm}`, yaCorrioHoy, ultimaVez: ultima, proxima };
}

/** Las habilidades horarias que tienen que correr ahora (y no corrieron hoy). */
export function habilidadesQueTocan(ahora = new Date(), lista = filas) {
  /* La de hoy, o la de anoche si el servidor volvió pasada la medianoche. */
  const dias = [enAR(ahora), enAR(new Date(ahora.getTime() - 86_400_000))];
  return lista.filter((h) => {
    if (!h.activo || h.tipo !== "habilidad" || h.disparador !== "horario" || !HORA.test(h.hora ?? "")) return false;
    return dias.some((d, i) => {
      if (i && h.creadoEn && enAR(new Date(h.creadoEn)).dia > d.dia) return false; // recién aprendida: anoche no existía
      const pasaron = ahora.getTime() - new Date(`${d.dia}T${h.hora}:00-03:00`).getTime();
      return tocaHoy(h.dias, d.dow) && pasaron >= 0 && pasaron <= VENTANA_MS && !(h.ultimaVez && Date.parse(h.ultimaVez) >= ahora.getTime() - pasaron)
        && !(h.ultimaVez && enAR(new Date(h.ultimaVez)).dia === d.dia);
    });
  });
}

const nombreCanal = (c) => String(c ?? "").replace(/^#/, "").trim().toLowerCase();
/** Las habilidades que miran un canal (por nombre, sin #). */
export const vigilantesDe = (canal, lista = filas) =>
  lista.filter((h) => h.activo && h.tipo === "habilidad" && h.disparador === "canal" && nombreCanal(h.canal) === nombreCanal(canal));

/* La nota «Nivel 1» del manual dice que no le escriba a nadie más que a Manu: abierta a todos ya no va (Juan, 29/12), pero
   lo que Yari habla en privado sigue sin contarse. Se cambia acá y no en la base, así volver atrás es sólo MARTINA_ABRE. */
export const sinEtapaDePrueba = (f, abierta = config.abierta) => abierta && f.tipo === "contexto" && /^nivel 1\b/i.test(f.texto)
  ? { ...f, nombre: "Tu etapa actual", texto: "Trabajás con todo el equipo y le escribís directo a cada uno. Manu es tu jefe directo: le escalás lo que no podés destrabar y te enseña tareas nuevas, que te programás como habilidades. Lo más sensible: lo que Yari habla en privado con Manu o con Juan no se le pasa a nadie." } : f;

/**
 * El bloque para el prompt: el contexto que corresponde y las habilidades que sabe hacer.
 * - esDirector: ve todo lo de visibilidad 'direccion'.
 */
export function manualPara({ esDirector = false } = {}, lista = filas) {
  const ctx = lista.map(sinEtapaDePrueba).filter((f) => f.activo && f.tipo === "contexto" && (esDirector || f.visibilidad === "todos")
    && (!f.sobre || esDirector));
  const habs = esDirector ? lista.filter((f) => f.activo && f.tipo === "habilidad") : [];
  const partes = [];
  if (ctx.length) partes.push(`Lo que sabés del negocio y del equipo (te lo enseñaron; es tu base, usalo sin citarlo):\n${ctx.map((f) => `- ${f.nombre}: ${f.texto}`).join("\n")}`);
  if (habs.length) partes.push(`Tus habilidades (cosas que te enseñaron a hacer; si te piden una, seguí sus instrucciones y sus correcciones al pie de la letra):\n${habs.map((h) => {
    const c = cuandoCorre(h);
    const cuando = h.disparador === "horario" ? `sola, ${normalizarDias(h.dias)} a las ${h.hora}; ${c?.yaCorrioHoy ? `HOY YA CORRIÓ (${c.ultimaVez})` : "hoy todavía no corrió"}, la próxima: ${c?.proxima ?? "—"}` : h.disparador === "canal" ? `cuando escriben en #${nombreCanal(h.canal)}` : "cuando te la piden";
    const corr = (h.correcciones ?? []).slice(-5).map((c) => `    · corrección (${String(c.en ?? "").slice(0, 10)}): ${c.texto}`).join("\n");
    return `- [${h.id}] ${h.nombre} (${cuando}${h.paraNombre ? `, le llega a ${h.paraNombre}` : ""}${h.modo === "revision" ? ", primero como borrador a quien te la enseñó" : ""}): ${h.texto}${corr ? `\n${corr}` : ""}`;
  }).join("\n")}`);
  return partes.join("\n\n");
}

/** Guarda una habilidad o un contexto nuevo. */
export async function aprender(e) {
  const fila = {
    tipo: e.tipo, nombre: String(e.nombre).trim().slice(0, 120), texto: String(e.texto).trim().slice(0, 4000),
    visibilidad: e.visibilidad === "todos" ? "todos" : "direccion", sobre: String(e.sobre ?? "").toLowerCase().trim(),
    disparador: e.tipo === "habilidad" ? e.disparador : null, dias: e.disparador === "horario" ? normalizarDias(e.dias) : null,
    hora: e.disparador === "horario" ? e.hora : null, canal: e.disparador === "canal" ? nombreCanal(e.canal) : null,
    para: e.para ?? null, paraNombre: e.paraNombre ?? null, modo: e.modo === "directo" ? "directo" : "revision",
    duenio: e.duenio ?? null, duenioSlack: e.duenioSlack ?? null, creadoPor: e.creadoPor ?? null,
  };
  if (ensayo() || !hayBase()) { const f = { ...fila, id: -(filas.length + 1), activo: true, correcciones: [] }; filas.push(f); return { ok: true, id: f.id, ensayo: true }; }
  const [f] = await rest("martina_manual", { method: "POST", body: fila, prefer: "return=representation" });
  filas.push(f);
  return { ok: true, id: f.id };
}

/** Cambia una habilidad o un contexto; con correccion, la suma a su historial (así aprende de lo que le corrigen). */
export async function ajustar(id, cambios = {}, correccion = "", quien = "") {
  const f = filas.find((x) => x.id === id);
  if (!f) return { error: `No tengo nada guardado con el id ${id}.` };
  const body = { editadoEn: new Date().toISOString() };
  for (const k of ["nombre", "texto", "hora", "para", "paraNombre", "modo", "canal", "visibilidad", "disparador", "activo"]) if (cambios[k] !== undefined && cambios[k] !== "") body[k] = cambios[k];
  if (cambios.dias) body.dias = normalizarDias(cambios.dias);
  if (body.hora && !HORA.test(body.hora)) return { error: "La hora tiene que ser HH:MM." };
  if (body.canal) body.canal = nombreCanal(body.canal);
  if (correccion) body.correcciones = [...(f.correcciones ?? []), { texto: String(correccion).slice(0, 600), quien, en: new Date().toISOString() }].slice(-20);
  if (!ensayo() && hayBase()) await rest(`martina_manual?id=eq.${id}`, { method: "PATCH", body });
  Object.assign(f, body);
  if (f.activo === false) filas = filas.filter((x) => x.id !== id);
  return { ok: true, id, quedo: { nombre: f.nombre, texto: f.texto, dias: f.dias, hora: f.hora, modo: f.modo, correcciones: (f.correcciones ?? []).length }, cuando: cuandoCorre(f) ?? undefined };
}

export const olvidarDelManual = (id) => ajustar(id, { activo: false });

async function marcarCorrida(h) {
  h.ultimaVez = new Date().toISOString();
  h.veces = (h.veces ?? 0) + 1;
  if (!ensayo() && hayBase()) await rest(`martina_manual?id=eq.${h.id}`, { method: "PATCH", body: { ultimaVez: h.ultimaVez, veces: h.veces } });
}

/**
 * Corre una habilidad y entrega el resultado.
 * - correr(h, disparo) → el texto que armó (atender con las instrucciones, como quien se la enseñó). «NADA» = no hay nada que mandar.
 * - entregar(h, texto) → lo manda (a quien se la enseñó como borrador, o a 'para').
 */
export async function correrHabilidad(h, { correr, entregar, disparo = "", marcar = true }) {
  if (marcar) await marcarCorrida(h); // primero: si algo falla no se repite cada minuto
  const texto = String(await correr(h, disparo) ?? "").trim();
  if (!texto || /^nada\W*$/i.test(texto)) { log(`Habilidad ${h.id} (${h.nombre}): no había nada para mandar.`); return null; }
  await entregar(h, texto);
  log(`Habilidad ${h.id} (${h.nombre}) corrida${disparo ? " por un mensaje" : ""}.`);
  return texto;
}

/** Arranca: lee el manual, lo refresca cada 5 minutos y cada minuto corre las habilidades horarias que tocan. */
export function iniciarManual({ correr, entregar, log: l = () => {} }) {
  log = l;
  const leerYa = () => leerManual().catch((e) => log(`Manual: no pude leerlo (${e.message})`));
  leerYa().then(() => log(`Manual: ${filas.filter((f) => f.tipo === "contexto").length} cosas de contexto y ${filas.filter((f) => f.tipo === "habilidad").length} habilidades.`));
  setInterval(leerYa, 5 * 60_000);
  let corriendo = false;
  const corridas = new Map(); // id → cuándo: por si la lista se relee justo antes de que quede anotada
  setInterval(async () => {
    if (corriendo) return; // si la pasada anterior sigue, la misma habilidad salía dos veces
    corriendo = true;
    try {
      for (const { id } of habilidadesQueTocan()) {
        const h = habilidadesQueTocan().find((x) => x.id === id);
        if (!h || Date.now() - (corridas.get(id) ?? 0) < 30 * 60_000) continue;
        corridas.set(id, Date.now());
        await correrHabilidad(h, { correr, entregar }).catch((e) => { log(`Habilidad ${h.id}: ${e.message}`); avisarFalla(`habilidad:${h.id}`, `no pude con la habilidad «${h.nombre}»: ${String(e.message).slice(0, 160)}`); });
      }
    } finally { corriendo = false; }
  }, 60_000);
  return {
    /** A pedido (para ver una corrección ya aplicada): corre la habilidad ahora sin contar como la corrida del día. */
    async correrAhora(id) {
      const h = filas.find((x) => x.id === Number(id) && x.tipo === "habilidad" && x.activo);
      if (!h) return { error: `No tengo una habilidad activa con el id ${id}.` };
      const texto = await correrHabilidad(h, { correr, entregar, marcar: false });
      return texto ? { ok: true, entregado: h.modo === "revision" ? "como borrador a quien la enseñó" : `a ${h.paraNombre ?? "quien corresponde"}` } : { ok: true, nota: "Corrió pero no había nada para mandar." };
    },
    /** Un mensaje en un canal: corre las habilidades que lo miran. */
    async alMensajeDeCanal(nombre, ev, autor) {
      for (const h of vigilantesDe(nombre)) {
        const disparo = `Escribió ${autor ?? "alguien"} en #${nombreCanal(nombre)}: «${String(ev.text ?? "").slice(0, 1500)}»`;
        await correrHabilidad(h, { correr, entregar, disparo }).catch((e) => log(`Habilidad ${h.id}: ${e.message}`));
      }
    },
  };
}

