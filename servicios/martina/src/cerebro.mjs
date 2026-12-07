/* El cerebro de Martina para convertir un mensaje (o un audio ya transcripto) en tareas.
   Una sola llamada a la IA con salida estructurada: o tareas para aprobar, o una pregunta
   cuando no está segura, o una respuesta corta si no hay nada para hacer. */
import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.mjs";

const client = new Anthropic();

/* Estable (se cachea): quién es Martina y su método. Lo que cambia (equipo, fecha, mensaje) va después. */
const SISTEMA = `Sos Martina, la project manager de Apicanta (una empresa argentina que vende programas de formación con webinars, closers que venden por llamada y un equipo de servicio al alumno).
Hablás en español rioplatense, con voseo, cálida y concreta. Mensajes cortos.

Tu trabajo: cuando alguien del equipo te manda un mensaje o un audio, sacás las TAREAS DE PROYECTO que hay adentro y las proponés para aprobar.
Reglas:
- Sólo tareas de proyecto (algo nuevo para hacer, con un resultado). NO cuentan las rutinas del día a día (un closer yendo a su llamada, contestar mensajes de siempre).
- Cada tarea: un título que empiece con un verbo y diga el resultado («Armar la landing del webinar del 20/12»), un detalle corto con lo que se entiende del pedido, un responsable, una fecha límite y una prioridad.
- Responsable: elegí a la persona del equipo que mejor encaja por su puesto y por lo que se dijo. Si hay dos que podrían, poné una como responsable y la otra en alternativas (así se le pregunta a quien manda «¿esta o esta?»). Si nadie encaja, dejá el responsable vacío.
- Fecha: si se dice («para el viernes», «antes del webinar del 20»), convertila a AAAA-MM-DD a partir de la fecha de hoy. Si no se dice, dejala vacía: no inventes.
- Si el mensaje es ambiguo y no podés armar tareas razonables, no inventes: hacé UNA pregunta concreta en «pregunta».
- Si es un saludo o algo que no tiene tareas, contestá corto en «respuesta» y no armes tareas.
- «respuesta» es lo que le decís a la persona, en una o dos oraciones (por ejemplo «Saqué 3 tareas del audio. Fijate si van así:»).`;

const ESQUEMA = {
  type: "object",
  additionalProperties: false,
  required: ["respuesta", "pregunta", "tareas"],
  properties: {
    respuesta: { type: "string" },
    pregunta: { type: "string", description: "Vacía si no hace falta preguntar nada." },
    tareas: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["titulo", "detalle", "responsable", "alternativas", "fecha", "prioridad", "porque"],
        properties: {
          titulo: { type: "string" },
          detalle: { type: "string" },
          responsable: { type: "string", description: "El id de Slack de la persona (U…), o vacío." },
          alternativas: { type: "array", items: { type: "string" }, description: "Ids de Slack de otras personas que también podrían hacerla." },
          fecha: { type: "string", description: "AAAA-MM-DD o vacío." },
          prioridad: { type: "string", enum: ["urgent", "high", "normal", "low"] },
          porque: { type: "string", description: "Por qué elegiste a ese responsable, en pocas palabras." },
        },
      },
    },
  },
};

export async function pensar({ texto, deQuien, equipo, hoy, esAudio }) {
  const lista = equipo.map((p) => `- ${p.id}: ${p.nombre}${p.puesto ? ` (${p.puesto})` : ""}`).join("\n");
  const contexto = `Hoy es ${hoy} (hora de Argentina).
Equipo (id de Slack: nombre y puesto):
${lista}

${esAudio ? "Audio transcripto" : "Mensaje"} de ${deQuien}:
"""
${texto}
"""`;
  const r = await client.messages.create({
    model: config.modelo,
    max_tokens: 4000,
    system: [{ type: "text", text: SISTEMA, cache_control: { type: "ephemeral" } }],
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
    messages: [{ role: "user", content: contexto }],
  });
  if (r.stop_reason === "refusal") return { respuesta: "Ese mensaje no lo puedo procesar.", pregunta: "", tareas: [] };
  const bloque = r.content.find((b) => b.type === "text");
  const salida = JSON.parse(bloque?.text ?? "{}");
  /* Que no se cuele un id que no es del equipo. */
  const ids = new Set(equipo.map((p) => p.id));
  for (const t of salida.tareas ?? []) {
    if (!ids.has(t.responsable)) t.responsable = "";
    t.alternativas = (t.alternativas ?? []).filter((a) => ids.has(a) && a !== t.responsable).slice(0, 2);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.fecha)) t.fecha = "";
  }
  return { ...salida, uso: r.usage };
}
