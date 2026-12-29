/* Las llamadas viejas por el QC, para validar qué separa a las que venden (23/12, Juan Cruz: «¿por qué no aprendemos de las que se
   cerraron pago completo?»). Cola y resultados en qc_historico (supabase/qc-historico.sql), aparte de qc_llamadas: nada de esto llega
   a los tableros, al cerebro ni a Slack.
   - Mismo análisis que las de todos los días (analizarTranscripcion) más un pedido de señales que el QC no mira.
   - El modelo nunca ve cómo terminó según el closer, y las señales se piden sólo hasta poco después del precio.
   - SÓLO suscripción: si no hay cupo, espera; nunca sale por la API paga.
   - Se frena desde la base (estado='pausada') y se apaga con MARTINA_QC_HISTORICO=0. */
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { config } from "./config.mjs";
import { analizarTranscripcion, transcripcionCompacta, MODELO_QC } from "./qc-erp/analizar.mjs";
import { VERSION_PROMPT } from "./qc-erp/prompt.mjs";
import { segundos } from "./qc-erp/pasos.mjs";
import { MOTOR_QC, pedirSuscripcion } from "./motor-qc.mjs";

const EN_PARALELO = Math.max(1, Math.min(3, Number(process.env.QC_HISTORICO_PARALELO || 2)));
const MIN_LIBRE_MB = 900;           /* el VPS lo comparten otros: con menos memoria libre que esto, espera */
const MAX_INTENTOS = 3;
const DESPUES_DEL_PRECIO_S = 5 * 60;
const SIN_PRECIO_S = 40 * 60;

export const SENALES = [
  ["dolor_propio", "Prospecto, antes del precio: cuenta con sus palabras un problema concreto de su trabajo o ingreso y por qué le pesa"],
  ["urgencia_propia", "Prospecto, antes del precio: da un motivo o un plazo propio para resolverlo ahora (no uno que le puso el closer)"],
  ["se_apropia", "Prospecto, antes del precio: habla del plan como si ya fuera a hacerlo («cuando arranque», «yo haría primero…»)"],
  ["pregunta_como", "Prospecto, antes del precio: pregunta cómo va a funcionar para él (horarios, primer paso, acompañamiento)"],
  ["pregunta_precio", "Prospecto: pregunta el precio o las formas de pago antes de que el closer las diga"],
  ["ya_convencido", "Prospecto, antes del precio: llega decidido por el webinar, el contenido o un conocido, y lo dice"],
  ["plata_antes", "Antes del precio queda dicho si tiene de dónde pagarlo (ahorro, tarjeta, límite), no sólo cuánto gana"],
  ["avisa_sin_plata", "Prospecto, antes del precio: avisa que hoy no tiene la plata"],
  ["depende_de_otro", "Prospecto: dice que lo tiene que consultar con otra persona"],
  ["conecta_caso", "Closer: al presentar, une partes del programa con lo que esta persona contó, nombrándolo"],
  ["caso_parecido", "Closer: cuenta un alumno con un punto de partida parecido al del prospecto"],
  ["compromisos", "Closer: antes del precio consigue un sí explícito a que el programa es lo que necesita"],
  ["silencio", "Closer: dice el precio y deja que el prospecto hable primero, sin seguir justificando"],
  ["directo_al_pago", "Closer: después del precio va a lo concreto del pago (tarjeta, límite, cuotas, link) sin abrir un debate"],
  ["apuro", "Closer: usa cupos, vencimiento o descuento por hoy"],
];
export const REACCIONES = ["concreta_pago", "pregunta", "debate", "baja_precio", "suelta", "sin_traba"];

export const ESQUEMA_SENALES = {
  type: "object", additionalProperties: false, required: ["senales", "primeraReaccion", "loQueMovio"],
  properties: {
    senales: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "valor", "cita"],
      properties: { id: { type: "string", enum: SENALES.map((s) => s[0]) }, valor: { type: "string", enum: ["si", "parcial", "no"] }, cita: { type: "string" } } } },
    primeraReaccion: { type: "string", enum: REACCIONES },
    loQueMovio: { type: "string" },
  },
};
export const SISTEMA_SENALES = `Leés la primera parte de una llamada de venta de una mentoría para programadores: llega hasta poco después de la primera traba o del pedido de decisión y se corta ahí a propósito. No sabés cómo terminó: no lo adivines ni dejes que una corazonada tiña lo que marcás.

Marcá TODAS estas señales con si, parcial o no. Con si o parcial, la cita literal corta con su minuto; con no, cita vacía. Ante la duda, no. Fathom a veces confunde quién habla: atribuí por el contenido.
${SENALES.map(([id, d]) => `- ${id}: ${d}`).join("\n")}

primeraReaccion: qué hizo el closer ante la primera traba después del precio. concreta_pago (ofrece una forma concreta de pagarlo) · pregunta (pregunta para entender la traba) · debate (discute el miedo o la duda con argumentos) · baja_precio (descuento u opción más barata) · suelta (acepta el «lo pienso» o deja para otro día) · sin_traba (no hubo traba en lo que leés).
loQueMovio: en una o dos frases, lo que más acercó o alejó a esta persona y que NO esté en la lista de señales. Si no hay nada, vacío.`;

/** Hasta dónde leer, en segundos. El precio suele decirse al pasar en plena presentación: el corte es 3 min después de lo primero que
    pase de verdad con él (una traba o el pedido de decisión), y nunca antes de 5 min del precio. Sin nada de eso, 10 min. */
export function corte(inf) {
  const p = segundos(inf.minutoPrecio);
  if (p == null) return SIN_PRECIO_S;
  const pide = (inf.pasos ?? []).find((x) => x.paso === "ci_pide" && x.estado !== "no");
  const hitos = [...(inf.objeciones ?? []).map((o) => o.minuto), pide?.minuto].map(segundos).filter((x) => x != null && x > p);
  return hitos.length ? Math.max(p + DESPUES_DEL_PRECIO_S, Math.min(...hitos) + 3 * 60) : p + 2 * DESPUES_DEL_PRECIO_S;
}
/** La transcripción hasta ese corte: sin el final no se filtra el resultado. */
export function hastaElPrecio(transcripcion, inf) {
  const tope = corte(inf);
  return transcripcion.split("\n").filter((l) => {
    const s = segundos(l.split(" ")[0]);
    return s == null || s <= tope;
  }).join("\n");
}

export const esDeCupo = (m) => /(usage|rate|session|weekly|hour).{0,3}limit|limit reached|hit your|quota|\b429\b|\b529\b|overloaded/i.test(String(m ?? ""));

function libreMb() {
  try { return Number(fs.readFileSync("/proc/meminfo", "utf8").match(/MemAvailable:\s+(\d+)/)?.[1] ?? 0) / 1024; } catch { return Infinity; }
}

/** El análisis y las señales de una transcripción. `pedir` recibe un pedido con la forma de la API y devuelve un Message. */
export async function analizarHistorica(pedir, contexto, transcripcion) {
  let fallo = null;
  const cliente = { messages: { stream: (p) => ({ finalMessage: async () => {
    try { return await pedir(p); } catch (e) { fallo = e; throw e; }
  } }) } };
  const { inf } = await analizarTranscripcion(cliente, contexto, transcripcion);
  /* analizarTranscripcion se traga una revisión fallida y deja notas más duras: acá se prefiere reintentar la llamada entera. */
  if (fallo) throw fallo;
  if (inf.tipoLlamada === "no_venta") return { inf, senales: null };
  const msg = await cliente.messages.stream({
    model: MODELO_QC, max_tokens: 8000, system: [{ type: "text", text: SISTEMA_SENALES }],
    output_config: { effort: "medium", format: { type: "json_schema", schema: ESQUEMA_SENALES } },
    messages: [{ role: "user", content: `<transcripcion>\n${hastaElPrecio(transcripcion, inf)}\n</transcripcion>` }],
  }).finalMessage();
  return { inf, senales: JSON.parse(msg.content.map((b) => b.text ?? "").join("")) };
}

export function crearQcHistorico({ log }) {
  const db = config.supabaseServicio && config.supabaseUrl
    ? createClient(config.supabaseUrl, config.supabaseServicio, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  const enCurso = new Set();
  let esperarHasta = 0, hechas = 0, vacias = false;

  const guardar = async (id, d) => {
    const { error } = await db.from("qc_historico").update({ ...d, actualizadoEn: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error(error.message);
  };

  async function una(f) {
    const t0 = Date.now(), intentos = (f.intentos ?? 0) + 1;
    try {
      await guardar(f.id, { estado: "analizando" });
      const { data: g, error } = await db.from("grabaciones").select("titulo, empieza, transcripcion").eq("id", f.id).single();
      if (error) throw new Error(error.message);
      const fecha = g.empieza ? new Date(g.empieza).toLocaleDateString("es-AR", { timeZone: config.zona }) : "";
      const contexto = `Closer: ${f.closer ?? "sin dato"}\nProspecto: la otra persona\nFecha: ${fecha}\nDuración: ${f.duracionMin} min\nTítulo en Fathom: ${g.titulo ?? ""}`;
      const { inf, senales } = await analizarHistorica(pedirSuscripcion, contexto, transcripcionCompacta(g.transcripcion ?? []));
      await guardar(f.id, {
        estado: senales ? "listo" : "omitida", intentos, error: null, nota: inf.notaGeneral || null, informe: inf, senales,
        segundos: Math.round((Date.now() - t0) / 1000), versionPrompt: VERSION_PROMPT,
      });
      if (++hechas % 25 === 0) log(`QC histórico: ${hechas} llamadas desde el arranque.`);
    } catch (e) {
      const cupo = esDeCupo(e.message);
      if (cupo) { esperarHasta = Date.now() + 30 * 60_000; log(`QC histórico: sin cupo (${e.message.slice(0, 120)}); espero 30 min.`); }
      await guardar(f.id, cupo ? { estado: "pendiente" } : { estado: intentos >= MAX_INTENTOS ? "error" : "pendiente", intentos, error: e.message.slice(0, 500) }).catch(() => {});
    }
  }

  async function llenar() {
    if (Date.now() < esperarHasta || enCurso.size >= EN_PARALELO || libreMb() < MIN_LIBRE_MB) return;
    const { data, error } = await db.from("qc_historico").select('id, closer, "duracionMin", intentos').eq("estado", "pendiente").order("orden").limit(EN_PARALELO * 2);
    if (error) return log(`QC histórico: ${error.message}`);
    if (!data?.length && !enCurso.size && hechas && !vacias) { vacias = true; log(`QC histórico: terminado, ${hechas} llamadas desde el arranque.`); }
    for (const f of data ?? []) {
      if (enCurso.size >= EN_PARALELO) break;
      if (enCurso.has(f.id)) continue;
      enCurso.add(f.id);
      una(f).finally(() => enCurso.delete(f.id));
    }
  }

  return {
    async arrancar() {
      if (!db || process.env.MARTINA_QC_HISTORICO === "0") return;
      if (MOTOR_QC !== "suscripcion") return log("QC histórico: sólo corre con la suscripción; no arranca.");
      /* Lo que quedó a medias por un reinicio vuelve a la cola. */
      await db.from("qc_historico").update({ estado: "pendiente" }).eq("estado", "analizando");
      let ocupado = false;
      setInterval(async () => {
        if (ocupado) return;
        ocupado = true;
        try { await llenar(); } catch (e) { log(`QC histórico: ${e.message}`); } finally { ocupado = false; }
      }, 20_000);
      log(`QC histórico: listo, de a ${EN_PARALELO}.`);
    },
  };
}
