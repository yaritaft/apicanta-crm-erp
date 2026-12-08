/* motor-qc.mjs: el pedido de la API sale por `claude -p` y vuelve con forma de Message. Con un claude de mentira (no gasta nada). */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "motor-qc-"));
fs.mkdirSync(path.join(dir, "bin")); const bin = path.join(dir, "bin", "claude");
/* Guarda los argumentos, stdin y el entorno, y contesta como claude -p (o con error si existe el archivo «roto»). */
fs.writeFileSync(bin, `#!/bin/sh
printf '%s\\n' "$@" > "${dir}/args.txt"; cat > "${dir}/stdin.txt"; env > "${dir}/env.txt"
if [ -f "${dir}/roto" ]; then echo '{"is_error":true,"result":"Credit balance is too low"}'
else if grep -q -- --json-schema "${dir}/args.txt"; then echo '{"is_error":false,"result":"","structured_output":{"nota":7}}'; else printf '%s\\n' '{"is_error":false,"result":"# Informe\\nlargo"}'; fi; fi
`, { mode: 0o755 });
process.env.QC_CLAUDE_BIN = bin;
process.env.MARTINA_DATOS = dir;
process.env.QC_MOTOR = "suscripcion";
process.env.CLAUDE_CODE_OAUTH_TOKEN = "token-de-prueba";
process.env.ANTHROPIC_API_KEY = "no-debe-pasar";
const { pedirSuscripcion, MOTOR_QC } = await import("../src/motor-qc.mjs");

test("el QC con esquema devuelve el JSON estructurado como texto", async () => {
  assert.equal(MOTOR_QC, "suscripcion");
  assert.equal(process.env.QC_MODELO, "claude-sonnet-5-5");
  const m = await pedirSuscripcion({
    model: "claude-sonnet-5-5", system: [{ type: "text", text: "SISTEMA" }],
    output_config: { effort: "medium", format: { type: "json_schema", schema: { type: "object" } } },
    messages: [{ role: "user", content: "la transcripción" }],
  });
  assert.deepEqual(JSON.parse(m.content[0].text), { nota: 7 });
  assert.equal(m.stop_reason, "end_turn");
  assert.equal(m.usage.output_tokens, 0);
  const args = fs.readFileSync(path.join(dir, "args.txt"), "utf8").split("\n");
  assert.equal(args[args.indexOf("--model") + 1], "claude-sonnet-5-5");
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert.equal(fs.readFileSync(path.join(dir, "stdin.txt"), "utf8"), "la transcripción");
  const env = fs.readFileSync(path.join(dir, "env.txt"), "utf8");
  assert.match(env, /CLAUDE_CODE_OAUTH_TOKEN=token-de-prueba/);
  assert.doesNotMatch(env, /ANTHROPIC_API_KEY/);
  /* el archivo del sistema no queda tirado */
  assert.deepEqual(fs.readdirSync(path.join(dir, "claude")).filter((f) => f.startsWith("sistema-")), []);
});

test("el informe largo (sin esquema) vuelve como markdown", async () => {
  const m = await pedirSuscripcion({ model: "claude-sonnet-5-5", system: "S", messages: [{ role: "user", content: [{ type: "text", text: "x" }] }] });
  assert.equal(m.content[0].text, "# Informe\nlargo");
});

test("si la suscripción contesta error, tira error (y el motor pasa a la API)", async () => {
  fs.writeFileSync(path.join(dir, "roto"), "");
  await assert.rejects(pedirSuscripcion({ model: "m", system: "S", messages: [{ role: "user", content: "x" }] }), /Credit balance/);
  fs.rmSync(path.join(dir, "roto"));
});
