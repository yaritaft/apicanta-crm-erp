/* Con qué corre todo lo de Julieta que usa Claude (charlas, reuniones, voz, borradores y canales; el QC va por motor-qc.mjs) (10/12, Juan Cruz: «quiero que se use el propio Claude para procesar la info»).

   agente.mjs arma cada vuelta de la charla como un pedido de la API (system, messages, tools) y espera un Message.
   Este archivo le da un `messages.create` con esa misma forma:
   - motor «suscripcion» (por defecto si hay CLAUDE_CODE_OAUTH_TOKEN): la vuelta va a `claude -p` con el plan Max de Juan
     (el mismo camino que el QC, motor-qc.mjs), sin costo por llamada. `claude -p` no sabe de las herramientas de
     Julieta, así que se le describen en el prompt y se le pide que conteste con un JSON fijo: o la respuesta, o las
     herramientas que quiere usar. Eso se devuelve como bloques text / tool_use, y el lazo de agente.mjs sigue igual
     (ejecuta las herramientas, manda los resultados y pide otra vuelta).
   - motor «api» (CHARLA_MOTOR=api, o sin token): la API de Anthropic, como antes.
   Las charlas (agente.mjs) ya no van por acá desde el 11/12: usan motor-herramientas.mjs, con las herramientas conectadas de
   verdad. Lo del JSON queda para lo demás que pida herramientas sin ser una charla.
   Si la suscripción falla (cupo agotado, token vencido, respuesta rota), esa vuelta sale por la API y queda dicho en el
   log: Julieta no deja de contestar. */
import { randomBytes } from "node:crypto";
import AnthropicApi from "@anthropic-ai/sdk";
import { config } from "./config.mjs";
import { pedirSuscripcion } from "./motor-qc.mjs";

export const MOTOR_CHARLA = config.charlaMotor;

let avisar = (m) => console.log(m);
export function logMotorCharla(fn) { avisar = fn; }

const ESQUEMA = {
  type: "object",
  additionalProperties: false,
  required: ["tipo", "texto", "herramientas"],
  properties: {
    tipo: { type: "string", enum: ["respuesta", "herramientas"] },
    texto: { type: "string", description: "La respuesta para la persona (tipo respuesta), o vacío." },
    herramientas: {
      type: "array",
      description: "Las herramientas a usar ahora (tipo herramientas), o vacío.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["nombre", "entrada"],
        properties: {
          nombre: { type: "string" },
          entrada: { type: "string", description: "Los parámetros de la herramienta como un objeto JSON escrito en texto, según su esquema." },
        },
      },
    },
  },
};

export const textoDe = (c) => (typeof c === "string" ? c : (c ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n"));

/** Las herramientas, explicadas para `claude -p`. */
function describirHerramientas(tools) {
  return tools.map((t) => `### ${t.name}\n${t.description ?? ""}\nParámetros (JSON Schema): ${JSON.stringify(t.input_schema ?? {})}`).join("\n\n");
}

/** La charla hasta ahora (con las herramientas que se usaron y lo que devolvieron) como texto. */
export function transcribir(mensajes) {
  const partes = [];
  for (const m of mensajes) {
    if (typeof m.content === "string") { partes.push(`${m.role === "user" ? "PERSONA" : "VOS (Julieta)"}:\n${m.content}`); continue; }
    for (const b of m.content ?? []) {
      if (b.type === "text" && b.text?.trim()) partes.push(`${m.role === "user" ? "PERSONA" : "VOS (Julieta)"}:\n${b.text}`);
      else if (b.type === "tool_use") partes.push(`VOS usaste la herramienta ${b.name} con ${JSON.stringify(b.input ?? {})}`);
      else if (b.type === "tool_result") partes.push(`RESULTADO de la herramienta${b.is_error ? " (con error)" : ""}:\n${textoDe(b.content)}`);
    }
  }
  return partes.join("\n\n");
}

const PROTOCOLO = `

## Cómo contestás en esta conversación
Tus herramientas (las de la lista de abajo) SÍ funcionan y son la única forma de ver datos reales (agenda, ERP, tareas, cerebro, canales). No son herramientas de este programa: las pedís escribiéndolas en tu respuesta y el sistema que te llama las ejecuta y te pone el resultado en la conversación en el próximo paso. Por eso, si para contestar necesitás un dato, tu respuesta es pedir la herramienta, nunca decir que no tenés acceso o que no te responden: eso sólo lo podés decir si ya la pediste y el RESULTADO de arriba trae un error. Tu respuesta es SIEMPRE un JSON con este formato:
- Para usar herramientas: {"tipo":"herramientas","texto":"","herramientas":[{"nombre":"<nombre exacto>","entrada":"<objeto JSON con los parámetros, escrito como texto>"}]}. Podés pedir varias a la vez si no dependen una de otra. Después vas a ver su resultado en la conversación y seguís.
- Para contestarle a la persona: {"tipo":"respuesta","texto":"<tu mensaje, tal cual lo mandarías por Slack>","herramientas":[]}.
Usá sólo las herramientas de la lista, con su nombre exacto y parámetros que respeten su esquema. Nunca inventes el resultado de una herramienta: pedila y esperá.

## Herramientas
`;

/* Juan Cruz, 10/12: todo lo de Julieta que pasa por la suscripción va con Sonnet 5.5 (el QC tiene su propio modelo). */
export const MODELO_SUSCRIPCION = "claude-sonnet-5-5";

/** Un pedido sin herramientas (texto libre o JSON con output_config.format). */
async function simplePorSuscripcion(p) {
  const r = await pedirSuscripcion({ model: MODELO_SUSCRIPCION, system: p.system ?? "", output_config: p.output_config, messages: p.messages });
  return { ...r, model: MODELO_SUSCRIPCION };
}

/** Herramienta forzada (tool_choice tool): se pide el JSON con el esquema de esa herramienta y vuelve como su tool_use. */
async function forzadaPorSuscripcion(p) {
  const h = (p.tools ?? []).find((t) => t.name === p.tool_choice.name);
  if (!h) throw new Error(`no está la herramienta ${p.tool_choice.name}`);
  const r = await pedirSuscripcion({
    model: MODELO_SUSCRIPCION,
    system: `${textoDe(p.system)}\n\nRespondé con los parámetros de «${h.name}»: ${h.description ?? ""}`,
    output_config: { effort: p.output_config?.effort || "medium", format: { type: "json_schema", schema: h.input_schema } },
    messages: p.messages,
  });
  const entrada = JSON.parse(r.content[0].text);
  return { role: "assistant", model: MODELO_SUSCRIPCION, stop_reason: "tool_use", usage: r.usage,
    content: [{ type: "tool_use", id: `toolu_sus_${randomBytes(9).toString("hex")}`, name: h.name, input: entrada }] };
}

async function porSuscripcion(p) {
  const sistema = `${textoDe(p.system)}${PROTOCOLO}${describirHerramientas(p.tools ?? [])}`;
  const r = await pedirSuscripcion({
    model: MODELO_SUSCRIPCION,
    system: sistema,
    output_config: { effort: p.output_config?.effort || "medium", format: { type: "json_schema", schema: ESQUEMA } },
    messages: [{ role: "user", content: `${transcribir(p.messages)}\n\n(Seguí la conversación: tu próximo paso, en el formato JSON.)` }],
  });
  const j = JSON.parse(r.content[0].text);
  const nombres = new Set((p.tools ?? []).map((t) => t.name));
  if (j.tipo === "herramientas" && j.herramientas?.length) {
    const bloques = j.herramientas.map((h) => {
      if (!nombres.has(h.nombre)) throw new Error(`pidió una herramienta que no existe: ${h.nombre}`);
      let entrada;
      try { entrada = h.entrada ? JSON.parse(h.entrada) : {}; } catch { throw new Error(`parámetros que no son JSON para ${h.nombre}`); }
      return { type: "tool_use", id: `toolu_sus_${randomBytes(9).toString("hex")}`, name: h.nombre, input: entrada };
    });
    return { role: "assistant", model: p.model, stop_reason: "tool_use", content: bloques, usage: r.usage };
  }
  return { role: "assistant", model: p.model, stop_reason: "end_turn", content: [{ type: "text", text: String(j.texto ?? "") }], usage: r.usage };
}

/** Lo que usan agente, reuniones, voz, borradores y canales en lugar de `new Anthropic()`. `quien` sólo es para el log. */
export function clienteClaude(quien = "Charla") {
  const api = new AnthropicApi();
  return {
    messages: {
      create: async (p) => {
        if (MOTOR_CHARLA === "suscripcion") {
          try {
            if (p.tool_choice?.type === "tool") return await forzadaPorSuscripcion(p);
            if (p.tools?.length) return await porSuscripcion(p);
            return await simplePorSuscripcion(p);
          } catch (e) {
            avisar(`${quien}: la suscripción falló (${String(e.message).slice(0, 160)}); este pedido sale por la API.`);
          }
        }
        return api.messages.create(p);
      },
    },
  };
}
export const clienteCharla = () => clienteClaude("Charla");
