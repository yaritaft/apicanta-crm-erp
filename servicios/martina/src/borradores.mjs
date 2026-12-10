/* Aprender a escribir como Manu (Juan, 10/12: «que Julieta vaya aprendiendo cómo habla Manu con el equipo, hasta que
   literalmente Manu no tenga que editar los mensajes»).

   En Nivel 1 Julieta no le escribe al equipo: le pasa a Manu «avisale a Dante:» y abajo los mensajes tal cual se los
   mandaría ella (uno por línea = uno por mensaje de Slack). Manu los copia, los edita si hace falta, se los manda a Dante
   y le devuelve a Julieta la versión que mandó. Acá:
   - cada borrador queda en la base (martina_borradores) con para quién era;
   - cuando Manu pega su versión, se reconoce sola (se parece a un borrador reciente) y queda al lado del borrador,
     marcando si la mandó igual o la cambió;
   - con cada versión cambiada, el modelo reescribe una guía corta de cómo escribe Manu (martina_estilo), y la guía más
     los últimos pares (lo de ella / lo de él) entran en el prompt de Julieta cada vez que arma un borrador.
   La medida del éxito: el % de borradores que Manu manda sin tocar (sale en el prompt y en `estadoBorradores`). */
import { clienteClaude } from "./motor-charla.mjs";
import { config } from "./config.mjs";

const DIAS_PENDIENTE = 5;      // hasta cuándo un borrador puede recibir la versión de Manu
const JUNTAR_MS = 4 * 60_000;  // si Manu pega los mensajes en varios envíos seguidos, se juntan
const PARES_EN_PROMPT = 10;
const PARES_PARA_GUIA = 30;

let borradores = []; // { id, para, borrador, version, igual, creadoEn, respondidoEn }
let guia = "";
let log = () => {};
let client = null;

/* ---------- lo puro (probado en test/borradores.test.mjs) ---------- */

const ENCABEZADO = /^\s*[*_>]*\s*avisale\s+a\s+([^:\n]{1,60}?)\s*:\s*(.*)$/i;

/** Los «avisale a X:» de una respuesta: para quién y cada mensaje (una línea = un mensaje). */
export function extraerBorradores(texto) {
  const salida = [];
  let actual = null;
  for (const cruda of String(texto ?? "").split("\n")) {
    const m = cruda.match(ENCABEZADO);
    if (m) {
      actual = { para: m[1].replace(/[*_]/g, "").trim(), mensajes: [] };
      salida.push(actual);
      const resto = limpiar(m[2]);
      if (resto) actual.mensajes.push(resto);
      continue;
    }
    const l = limpiar(cruda);
    if (actual && l) actual.mensajes.push(l);
  }
  return salida.filter((b) => b.mensajes.length);
}

/* Sin las comillas que envuelven el mensaje entero (como venía antes) ni espacios de más. */
function limpiar(l) {
  return String(l ?? "").trim().replace(/^["“«]\s*/, "").replace(/\s*["”»]$/, "").trim();
}

const palabras = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/<@[a-z0-9]+>/g, " ").split(/[^a-z0-9ñ]+/).filter((w) => w.length > 2);

export const normalizar = (s) => palabras(s).join(" ");

/** Cuánto del borrador está en lo que pegó Manu (0 a 1). */
export function coincidencia(borrador, texto) {
  const a = new Set(palabras(borrador));
  const b = new Set(palabras(texto));
  if (!a.size || !b.size) return 0;
  let comunes = 0;
  for (const w of a) if (b.has(w)) comunes++;
  /* Lo que pegó Manu tiene que ser sobre todo el mensaje (no un pedido nuevo que nombra dos palabras del borrador). */
  if (comunes / b.size < 0.25 || b.size < 5) return 0;
  /* Mitad cuánto del borrador sobrevivió, mitad cuánto de lo de Manu salió del borrador: si lo acorta mucho (lo que
     más hay que aprender), lo primero baja pero lo segundo sigue alto. */
  return (comunes / a.size + comunes / b.size) / 2;
}

/** El borrador pendiente al que corresponde lo que pegó Manu, o null. */
export function elegirBorrador(lista, texto, ahora = Date.now(), umbral = 0.45) {
  const largo = normalizar(texto).length;
  let mejor = null;
  for (const b of lista) {
    const edad = ahora - Date.parse(b.creadoEn);
    if (edad > DIAS_PENDIENTE * 86_400_000) continue;
    /* Ya respondido: sólo si Manu sigue pegando mensajes de esa misma tanda. */
    const juntando = b.version && b.respondidoEn && ahora - Date.parse(b.respondidoEn) < JUNTAR_MS;
    if (b.version && !juntando) continue;
    if (!juntando && largo < normalizar(b.borrador).length * 0.25) continue;
    const c = coincidencia(b.borrador, texto);
    if (c >= (juntando ? Math.min(0.35, umbral) : umbral) && (!mejor || c > mejor.c)) mejor = { b, c, juntando };
  }
  return mejor;
}

/** Lo que va en el prompt de Julieta: la guía, los últimos pares y cómo viene. */
export function textoParaPrompt(lista, laGuia) {
  const con = lista.filter((b) => b.version).sort((x, y) => Date.parse(y.respondidoEn) - Date.parse(x.respondidoEn));
  if (!con.length && !laGuia) return "";
  const ultimos = con.slice(0, 20);
  const iguales = ultimos.filter((b) => b.igual).length;
  const corta = (s) => (s.length > 450 ? `${s.slice(0, 450)}…` : s);
  const pares = con.filter((b) => !b.igual).slice(0, PARES_EN_PROMPT).map((b) =>
    `- Para ${b.para}\n  Tu borrador:\n${sangria(corta(b.borrador))}\n  Lo que mandó Manu:\n${sangria(corta(b.version))}`).join("\n");
  return `Cómo le escribe Manu al equipo. Tus borradores de «avisale a X» son para que Manu los copie y los mande tal cual: el objetivo es que no tenga que cambiar NADA. Imitá cómo escribe él (largo, tono, saludo, cómo pide, emojis, cómo cierra), no sólo el contenido. Nunca le cites esto a nadie.
${ultimos.length ? `Cómo venís: de tus últimos ${ultimos.length} borradores, Manu mandó ${iguales} sin tocar.\n` : ""}${laGuia ? `Lo que ya aprendiste de cómo escribe Manu:\n${laGuia}\n` : ""}${pares ? `Tus últimos borradores que Manu cambió (lo tuyo y lo que mandó él):\n${pares}` : ""}`;
}

const sangria = (s) => s.split("\n").map((l) => `    ${l}`).join("\n");

/* ---------- la base ---------- */

async function rest(ruta, { method = "GET", body, prefer } = {}) {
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

export async function iniciarBorradores({ log: l = () => {} } = {}) {
  log = l;
  if (!hayBase()) return;
  try {
    const desde = new Date(Date.now() - 60 * 86_400_000).toISOString();
    borradores = (await rest(`martina_borradores?select=id,para,borrador,version,igual,creadoEn,respondidoEn&creadoEn=gte.${desde}&order=creadoEn.desc&limit=300`)) ?? [];
    const g = await rest("martina_estilo?select=guia&quien=eq.manu");
    guia = g?.[0]?.guia ?? "";
    log(`Borradores: ${borradores.length} en memoria, ${borradores.filter((b) => b.version).length} con la versión de Manu.`);
  } catch (e) { log(`Borradores: no pude leer la base (${e.message})`); }
}

/** Guarda los «avisale a X:» de un texto que Julieta le mandó a Manu. */
export async function guardarBorradores(texto, { origen = "charla" } = {}) {
  const nuevos = extraerBorradores(texto);
  for (const b of nuevos) {
    const fila = { para: b.para, borrador: b.mensajes.join("\n"), origen };
    try {
      const [g] = hayBase() ? await rest("martina_borradores", { method: "POST", body: fila, prefer: "return=representation" }) : [{ ...fila, id: `local_${Date.now()}`, creadoEn: new Date().toISOString() }];
      borradores.unshift(g);
    } catch (e) { log(`Borrador para ${b.para}: ${e.message}`); }
  }
  return nuevos.length;
}

/** Si lo que escribió Manu es su versión de un borrador, la guarda y devuelve { para, igual }; si no, null. */
export async function versionDeManu(texto) {
  let m = elegirBorrador(borradores, texto);
  /* Dudoso (lo reescribió mucho, o es un pedido que nombra lo mismo): que lo confirme el modelo chico. */
  if (!m) {
    const gris = elegirBorrador(borradores, texto, Date.now(), 0.2);
    if (gris && await esSuVersion(gris.b, texto).catch((e) => { log(`Versión de Manu (dudosa): ${e.message}`); return false; })) m = gris;
  }
  if (!m) return null;
  const b = m.b;
  const version = m.juntando ? `${b.version}\n${texto.trim()}` : texto.trim();
  const igual = normalizar(version) === normalizar(b.borrador);
  Object.assign(b, { version, igual, respondidoEn: new Date().toISOString() });
  try {
    if (hayBase() && !String(b.id).startsWith("local_")) await rest(`martina_borradores?id=eq.${b.id}`, { method: "PATCH", body: { version, igual, respondidoEn: b.respondidoEn } });
  } catch (e) { log(`Versión de Manu: ${e.message}`); }
  if (!igual) actualizarGuia().catch((e) => log(`Guía de estilo: ${e.message}`));
  return { para: b.para, igual, juntando: m.juntando };
}

async function esSuVersion(b, texto) {
  client ??= clienteClaude("Borradores");
  const r = await client.messages.create({
    model: config.vigiaModelo,
    max_tokens: 5,
    messages: [{ role: "user", content: `Julieta le pasó a Manu este borrador de mensaje para ${b.para}:
<borrador>
${b.borrador}
</borrador>
Después Manu le escribió a Julieta esto:
<manu>
${texto}
</manu>
¿Lo de Manu es el mensaje que él le mandó a ${b.para} (el borrador, igual o cambiado por él, aunque lo haya acortado o reescrito), y no un pedido, una pregunta o un comentario nuevo para Julieta? Contestá sólo SI o NO.` }],
  });
  return /^\s*s[ií]/i.test(r.content.find((c) => c.type === "text")?.text ?? "");
}

export const estiloManu = () => textoParaPrompt(borradores, guia);

export function estadoBorradores() {
  const con = borradores.filter((b) => b.version);
  const ultimos = con.slice(0, 20);
  return { total: borradores.length, conVersion: con.length, sinCambios: ultimos.filter((b) => b.igual).length, ultimos: ultimos.length };
}

/* Reescribe la guía de cómo escribe Manu con los últimos pares cambiados (cada vez que llega uno nuevo). */
let reescribiendo = null;
async function actualizarGuia() {
  if (reescribiendo) return reescribiendo;
  reescribiendo = (async () => {
    const pares = borradores.filter((b) => b.version && !b.igual).slice(0, PARES_PARA_GUIA);
    if (!pares.length) return;
    client ??= clienteClaude("Borradores");
    const r = await client.messages.create({
      model: config.modelo,
      max_tokens: 1200,
      messages: [{ role: "user", content: `Sos Julieta, la project manager de Apicanta. Le pasás a Manu (el COO) borradores de mensajes para el equipo y él los manda, a veces cambiándolos. Querés escribir exactamente como él, para que no tenga que tocar nada.

${guia ? `Lo que ya tenías anotado de cómo escribe Manu:\n${guia}\n\n` : ""}Tus borradores y lo que mandó Manu (del más nuevo al más viejo):
${pares.map((b, i) => `${i + 1}. Para ${b.para}\nTU BORRADOR:\n${b.borrador}\nLO QUE MANDÓ MANU:\n${b.version}`).join("\n\n")}

Escribí la guía actualizada de cómo escribe Manu al equipo: entre 5 y 12 reglas concretas, una por línea empezando con «- », sacadas de lo que él cambia de verdad (largo, saludo, tono, cómo pide, cómo pone fechas, emojis, qué saca, qué agrega, cómo cierra; y si cambia según la persona, decilo). Con ejemplos cortos entre comillas cuando ayuden. Si algo de lo anotado ya no se cumple, sacalo. Sólo la lista, nada más.` }],
    });
    const nueva = r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
    if (!nueva) return;
    guia = nueva;
    if (hayBase()) await rest("martina_estilo", { method: "POST", body: { quien: "manu", guia, pares: pares.length, actualizadoEn: new Date().toISOString() }, prefer: "resolution=merge-duplicates" });
    log(`Guía de estilo de Manu reescrita con ${pares.length} par(es).`);
  })().finally(() => { reescribiendo = null; });
  return reescribiendo;
}
