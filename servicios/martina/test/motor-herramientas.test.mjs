/* Las herramientas conectadas de verdad a la suscripción (11/12). Un `claude` falso hace de cliente MCP; API falsa. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "martina-mcp-"));
process.env.MARTINA_ENV = "/dev/null";
process.env.MARTINA_DATOS = dir;
process.env.MARTINA_ENSAYO = "1";
process.env.ANTHROPIC_API_KEY = "sk-prueba";
process.env.CLAUDE_CODE_OAUTH_TOKEN = "token-de-prueba";
/* El claude falso: hace lo que diga guion.json (una corrida por renglón) y anota lo que recibió. */
const bin = path.join(dir, "claude-falso.mjs");
fs.writeFileSync(bin, `#!${process.execPath}
import fs from "node:fs";
const arg = (n) => process.argv[process.argv.indexOf(n) + 1];
const guion = JSON.parse(fs.readFileSync("${dir}/guion.json", "utf8"));
const paso = guion.shift(); fs.writeFileSync("${dir}/guion.json", JSON.stringify(guion));
const { url, headers } = JSON.parse(fs.readFileSync(arg("--mcp-config"), "utf8")).mcpServers.julieta;
let entrada = ""; for await (const t of process.stdin) entrada += t;
fs.appendFileSync("${dir}/visto.jsonl", JSON.stringify({ entrada, argv: process.argv, env: Object.keys(process.env), sinClave: (await fetch(url, { method: "POST", body: "{}" })).status }) + "\\n");
let n = 1;
const rpc = async (method, params) => (await (await fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: n++, method, params }) })).json()).result;
if (!paso.sinConectar) { await rpc("initialize", {}); await rpc("tools/list"); }
for (const u of paso.usar ?? []) await rpc("tools/call", { name: u[0], arguments: u[1] });
if (paso.falla) { console.error("cupo agotado"); process.exit(1); }
console.log(JSON.stringify({ result: paso.texto }));
`, { mode: 0o755 });
process.env.QC_CLAUDE_BIN = bin;
const real = globalThis.fetch;
let api = [];
globalThis.fetch = async (url, o) => {
  if (String(url?.url ?? url).startsWith("http://127.0.0.1")) return real(url, o);
  api.push(JSON.parse(o.body));
  return new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "por la api" }] }), { status: 200, headers: { "content-type": "application/json" } });
};
const { charlarConHerramientas, comoMensajes } = await import("../src/motor-herramientas.mjs");
const { atender, faltoUsar } = await import("../src/agente.mjs");
const guion = (...pasos) => { fs.writeFileSync(`${dir}/guion.json`, JSON.stringify(pasos)); fs.rmSync(`${dir}/visto.jsonl`, { force: true }); api = []; };
const visto = () => fs.readFileSync(`${dir}/visto.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const tools = [{ name: "editar_tarea", description: "x", input_schema: { type: "object" } }];
const persona = { clave: "", texto: "ya compré el pony", persona: { nombre: "Manuel", mail: "m@x.com", cuenta: null }, equipoSlack: [{ id: "U1", nombre: "Manuel" }], hoy: "2026-12-11", lugar: "privado", slackId: "U1" };
let n = 0;

test("Claude usa la herramienta, ve el resultado y no quedan archivos con claves", async () => {
  guion({ usar: [["editar_tarea", { id: "t1", estado: "completada" }]], texto: "cerrada 🙌" });
  const usos = [];
  const r = await charlarConHerramientas({ system: "s", tools, mensajes: [{ role: "user", content: "hola" }], ejecutar: async (...a) => { usos.push(a); return { ok: true }; } });
  assert.equal(r.texto, "cerrada 🙌");
  assert.deepEqual(usos, [["editar_tarea", { id: "t1", estado: "completada" }]]);
  const v = visto()[0];
  assert.equal(v.sinClave, 401, "sin la clave del mensaje no se puede usar nada");
  assert.ok(!v.env.includes("ANTHROPIC_API_KEY") && !JSON.stringify(v.argv).includes("Bearer"));
  assert.deepEqual(fs.readdirSync(path.join(dir, "claude")).filter((f) => /^(mcp|sistema)-/.test(f)), []);
});
test("si se corta después de haber hecho algo, la API sigue desde ahí y sabe qué ya se hizo", async () => {
  guion({ usar: [["ver_recordatorios", {}]], falla: true });
  const r = await atender({ ...persona, clave: `c${n++}` });
  assert.equal(r.texto, "por la api");
  assert.equal(r.usadas.length, 1);
  assert.match(JSON.stringify(api[0].messages), /tool_use.*ver_recordatorios.*tool_result/);
});
test("si Claude no llega a conectarse con las herramientas, no se manda lo que diga", async () => {
  guion({ sinConectar: true, texto: "no tengo herramientas" });
  assert.equal((await atender({ ...persona, clave: `c${n++}` })).texto, "por la api");
});
test("«las herramientas no me respondieron» sin haberlas usado: no sale, va otra vuelta", async () => {
  guion({ texto: "uy, no pude cerrarte la tarea, las herramientas no me respondieron" }, { usar: [["ver_recordatorios", {}]], texto: "ahí la vi" });
  assert.match((await atender({ ...persona, clave: `c${n++}` })).texto, /ahí la vi/);
  assert.equal(visto().length, 2);
  assert.equal(api.length, 0, "todo por la suscripción");
});
test("decir que la cerró sin haberla tocado no pasa; habiéndola editado, sí", () => {
  assert.equal(faltoUsar("listo, la cerré", []), true);
  assert.equal(faltoUsar("la doy por terminada 🙌", ["consultar"]), true);
  assert.equal(faltoUsar("la dejo pendiente, te aviso cuando esté", []), true);
  assert.equal(faltoUsar("listo, la cerré", ["consultar", "editar_tarea"]), false);
  assert.equal(faltoUsar("el domingo te pregunto si quedó", []), true);
  assert.equal(faltoUsar("el domingo te pregunto si quedó", ["programar_recordatorio"]), false);
  assert.equal(faltoUsar("buen día Manu!", []), false);
  assert.equal(faltoUsar("listo, la cerré", ["consultar"], { puedeEscribir: false }), false);
});
test("lo que quedó a medias se marca para revisar antes de repetir", () => {
  assert.match(JSON.stringify(comoMensajes([{ nombre: "crear_tarea", entrada: {}, resultado: null }])), /Consultá cómo quedó antes de repetirlo/);
});
