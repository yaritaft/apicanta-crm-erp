import test from "node:test";
import assert from "node:assert/strict";
import { analizarHistorica, esDeCupo, hastaElPrecio, corte, ESQUEMA_SENALES, SENALES } from "../src/qc-historico.mjs";
import { ETAPAS_QC } from "../src/qc-erp/prompt.mjs";
import { PASOS_GUION } from "../src/qc-erp/pasos.mjs";

const TX = ["00:10 Closer: hola, ¿cómo va?", "20:00 Closer: el programa sale 2500 dólares", "24:00 Prospecto: lo tengo que pensar", "40:00 Prospecto: dale, pago ahora", "01:05:00 Closer: bienvenido"].join("\n");
const msg = (j) => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(j) }], usage: {} });
const primera = {
  tipoLlamada: "venta", minutoPrecio: "20:00", resultado: {}, monologos: [], fallas: [], etapas: ETAPAS_QC.map((e) => ({ etapa: e.id })),
  pasos: PASOS_GUION.map((p) => ({ paso: p.id, estado: "no", minuto: "", cita: "", porque: "" })),
};
const dobles = (revision) => {
  const pedidos = [];
  return { pedidos, pedir: async (p) => {
    pedidos.push(p);
    if (pedidos.length === 1) return msg(primera);
    if (pedidos.length === 2) return revision();
    return msg({ senales: [], primeraReaccion: "sin_traba", loQueMovio: "" });
  } };
};

test("las señales se piden sin el final de la llamada, así no se filtra si compró", async () => {
  const d = dobles(() => msg({ pasos: [], fallas: [] }));
  const { senales } = await analizarHistorica(d.pedir, "ctx", TX);
  assert.equal(senales.primeraReaccion, "sin_traba");
  const ultimo = d.pedidos[2].messages[0].content;
  assert.match(ultimo, /lo tengo que pensar/);
  assert.doesNotMatch(ultimo, /pago ahora|bienvenido/);
});
test("sin precio corta a los 40 minutos, también con horas", () => assert.doesNotMatch(hastaElPrecio(TX, {}), /bienvenido/));
test("si la revisión falla no guarda notas a medias: la llamada se reintenta", async () => {
  const d = dobles(() => { throw new Error("claude -p: You've hit your weekly limit"); });
  await assert.rejects(analizarHistorica(d.pedir, "ctx", TX), /limit/);
});
test("distingue falta de cupo de un error común", () => {
  assert.ok(esDeCupo("claude -p: You've hit your weekly limit · resets 6pm"));
  assert.ok(esDeCupo("API Error: 429"));
  assert.ok(!esDeCupo("Unexpected end of JSON input"));
  assert.ok(!esDeCupo("claude -p tardó más de 15 min"));
});
test("el esquema acepta exactamente las señales definidas", () => assert.deepEqual(ESQUEMA_SENALES.properties.senales.items.properties.id.enum, SENALES.map((s) => s[0])));
test("el corte llega a la primera traba o al pedido, aunque el precio se haya dicho al pasar mucho antes", () => {
  const min = (inf) => corte({ minutoPrecio: "18:00", ...inf }) / 60;
  assert.equal(min({}), 28);
  assert.equal(min({ objeciones: [{ minuto: "05:00" }, { minuto: "45:00" }, { minuto: "50:00" }] }), 48);
  assert.equal(min({ pasos: [{ paso: "ci_pide", estado: "hecho", minuto: "40:00" }], objeciones: [{ minuto: "45:00" }] }), 43);
  assert.equal(min({ objeciones: [{ minuto: "19:00" }] }), 23);
});
