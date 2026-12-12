/* Contestar en un hilo sin perder el contexto, y no decir «busqué» sin haber buscado (Manu, 11/12). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.MARTINA_ENV = "/dev/null";
process.env.MARTINA_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), "martina-contexto-"));
process.env.MARTINA_ENSAYO = "1";
process.env.ANTHROPIC_API_KEY ||= "sk-prueba";
const { contextoDeSlack } = await import("../src/contexto-slack.mjs");
const { diceQueMiro } = await import("../src/agente.mjs");

const T = 1765000000;
const ts = (s) => `${T + s}.000100`;
const J = "UJULI", M = "UMANU";
const nombreDe = (id) => ({ [M]: "Manuel" })[id] ?? "";
const canal = [
  { ts: ts(0), user: J, text: "hoy vencen dos tareas" },
  { ts: ts(1), user: J, text: "la tuya es «Comprar pony rosa»" },
  { ts: ts(5), user: J, text: "si te falta algo para comprarlo, decime" },
  { ts: ts(6), user: M, subtype: "channel_join", text: "se unió" },
];
const hilo = [canal[2], { ts: ts(900), user: M, text: "Hola Juli, ya compré el pony" }, { ts: ts(910), user: J, text: "qué pony?" }, { ts: ts(950), user: M, text: "Fijate, me lo mencionaste más arriba" }];
const apiCon = (pedidos) => async (metodo, datos) => {
  pedidos.push({ metodo, ...datos });
  return { messages: metodo === "conversations.replies" ? hilo : [...canal].reverse() };
};

test("si contestan en un hilo, ve lo que ella escribió arriba y las respuestas, en orden y sin el mensaje nuevo", async () => {
  const pedidos = [];
  const c = await contextoDeSlack({ api: apiCon(pedidos), canal: "C1", ts: ts(950), hilo: ts(5), yoId: J, nombreDe });
  assert.match(c, /Vos \(Julieta\)/);
  assert.ok(c.indexOf("hoy vencen dos") < c.indexOf("Comprar pony rosa"));
  assert.match(c, /si te falta algo para comprarlo, decime {3}← de este mensaje cuelga el hilo/);
  assert.match(c, /En el hilo:[\s\S]*Manuel:\n {2}Hola Juli, ya compré el pony/);
  assert.doesNotMatch(c, /me lo mencionaste más arriba/);
  assert.doesNotMatch(c, /se unió/);
  assert.equal(c.split("si te falta algo").length, 2, "el mensaje del que cuelga no se repite en el hilo");
  assert.ok(pedidos.every((p) => p.channel === "C1"), "sólo lee el canal donde le hablaron");
});

test("el mensaje del que cuelga está aunque sea más viejo que lo que trae el canal", async () => {
  const c = await contextoDeSlack({ canal: "C1", ts: ts(950), hilo: ts(5), yoId: J, nombreDe, api: async (m) => ({ messages: m === "conversations.replies" ? hilo : [] }) });
  assert.match(c, /si te falta algo para comprarlo/);
});

test("un mensaje suelto ve lo anterior del canal y no pide ningún hilo", async () => {
  const pedidos = [];
  const c = await contextoDeSlack({ api: apiCon(pedidos), canal: "C1", ts: ts(60), yoId: J, nombreDe });
  assert.match(c, /Comprar pony rosa/);
  assert.deepEqual(pedidos.map((p) => p.metodo), ["conversations.history"]);
});

test("si Slack falla o se cuelga, sigue sin contexto", async () => {
  const datos = { canal: "C1", ts: ts(950), hilo: ts(5), yoId: J, nombreDe };
  assert.equal(await contextoDeSlack({ ...datos, api: async () => { throw new Error("missing_scope"); } }), "");
  assert.equal(await contextoDeSlack({ ...datos, api: () => new Promise(() => {}), esperaMs: 20 }), "");
});

test("reconoce cuando dice que buscó o que no pudo", () => {
  for (const t of ["ahora intenté buscarlo en las tareas y no me dejó", "no lo veo en ninguna tarea", "ya me fijé y está todo bien", "no pude ver la agenda", "no tengo acceso a eso", "no encontré nada"]) assert.equal(diceQueMiro(t), true, t);
  for (const t of ["buen día Manu!", "dale, la doy por terminada", "para cuándo la querés?", "genial, no hace falta nada más"]) assert.equal(diceQueMiro(t), false, t);
});
