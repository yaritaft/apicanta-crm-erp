/* Si dice que buscó y no usó ninguna herramienta, ese mensaje no sale: se le pide una vuelta más (11/12). API falsa. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.MARTINA_ENV = "/dev/null";
process.env.MARTINA_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), "martina-control-"));
process.env.MARTINA_ENSAYO = "1";
process.env.ANTHROPIC_API_KEY = "sk-prueba";
process.env.CHARLA_MOTOR = "api";
let respuestas = [];
let pedidos = [];
globalThis.fetch = async (url, o) => {
  assert.match(String(url?.url ?? url), /api\.anthropic\.com/, "no sale nada a otro lado");
  pedidos.push(JSON.parse(o.body));
  return new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: "text", text: respuestas.shift() ?? "listo" }] }), { status: 200, headers: { "content-type": "application/json" } });
};
const { atender } = await import("../src/agente.mjs");
const probar = async (textos, extra = {}) => {
  respuestas = [...textos]; pedidos = [];
  const r = await atender({ clave: `t${Math.random()}`, texto: "hola", persona: { nombre: "Manuel", mail: "m@x.com", cuenta: null }, equipoSlack: [{ id: "U1", nombre: "Manuel" }], hoy: "2026-12-11", lugar: "privado", slackId: "U1", ...extra });
  return { texto: r.texto, vueltas: pedidos.length };
};

test("«intenté buscarlo y no me dejó» sin herramientas: no sale, va otra vuelta", async () => {
  const r = await probar(["intenté buscarlo y no me dejó", "es la del pony, la cierro"]);
  assert.equal(r.vueltas, 2);
  assert.match(r.texto, /pony/);
  assert.match(JSON.stringify(pedidos[1].messages), /no usaste ninguna herramienta/);
});
test("una respuesta común sale de una", async () => {
  assert.equal((await probar(["buen día Manu!"])).vueltas, 1);
});
test("insiste una sola vez, no se queda dando vueltas", async () => {
  assert.equal((await probar(["no lo encuentro", "no lo encuentro", "no lo encuentro"])).vueltas, 2);
});
test("el chequeo de los canales no puede decir NADA sin consultar", async () => {
  assert.equal((await probar(["NADA", "NADA"], { exigeConsulta: true, soporte: true, cerebro: {} })).vueltas, 2);
});
test("lo que se ve en Slack llega al modelo", async () => {
  await probar(["dale!"], { contextoSlack: "Vos (Julieta): la tuya es el pony" });
  assert.match(JSON.stringify(pedidos[0].system), /la tuya es el pony/);
});
