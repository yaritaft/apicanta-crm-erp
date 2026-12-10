/* Recordatorios programados, los números que se le piden al ERP y crear_tarea con las mismas reglas que crear_tareas (Juan, 10/12). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.MARTINA_ENV = "/dev/null";
process.env.MARTINA_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), "martina-prueba-"));
process.env.MARTINA_ESCRIBE_ERP = "1";
process.env.MARTINA_PROYECTO = "pry_sueltas";
process.env.MARTINA_SOLO = "manu@x.com,yari@x.com";
process.env.ANTHROPIC_API_KEY ||= "sk-prueba";
const { ejecutar } = await import("../src/agente.mjs");
const { siguiente, faltaEnRecordatorio, instanteAR } = await import("../src/recordatorios.mjs");
const { config } = await import("../src/config.mjs");

const equipoSlack = [
  { id: "U1", nombre: "Yari Taft", mail: "yari@x.com" },
  { id: "U2", nombre: "Manuel Pérez", mail: "manu@x.com" },
  { id: "U3", nombre: "Dante Barbieri", mail: "dante@x.com" },
];
const codigo = new Map(equipoSlack.map((p, i) => [`p${i + 1}`, p.id]));
const pedidos = [];
const yo = { email: "manu@x.com", token: async () => "token-de-manu", pedir: async (ruta, o = {}) => { pedidos.push({ ruta, ...o }); return { ok: true, status: 201, datos: [] }; } };
const ctx = (extra = {}) => ({ base: yo, propuestas: [], borrados: [], tablas: new Set(), cambios: [], nombre: "Manuel Pérez", miembroId: "eq_manu",
  slackId: "U2", codigo, equipoSlack, autonomo: true, esAudio: false, fuente: "privado", ...extra });

test("el seguimiento diario va hasta el día que se pidió y los hábiles saltean el finde", () => {
  assert.equal(instanteAR("2026-12-11", "09:00"), "2026-12-11T12:00:00.000Z");
  assert.equal(siguiente("2026-12-16T12:00:00.000Z", "diario", "2026-12-17"), "2026-12-17T12:00:00.000Z");
  assert.equal(siguiente("2026-12-17T12:00:00.000Z", "diario", "2026-12-17"), null, "el 17 es el último");
  assert.equal(siguiente("2026-12-11T12:00:00.000Z", "habiles", "2026-12-31"), "2026-12-14T12:00:00.000Z", "del viernes al lunes");
  assert.equal(siguiente("2026-12-11T12:00:00.000Z", "no", null), null);
});

test("un recordatorio sin hora, sin fin o en el pasado no se programa", () => {
  assert.match(faltaEnRecordatorio({ texto: "x", dia: "2099-01-01", hora: "", repetir: "diario", hasta: "" }).join(), /hora.*hasta/);
  assert.match(faltaEnRecordatorio({ texto: "x", dia: "2020-01-01", hora: "09:00", repetir: "no" }).join(), /no haya pasado/);
  assert.deepEqual(faltaEnRecordatorio({ texto: "x", dia: "2099-01-01", hora: "09:00", repetir: "diario", hasta: "2099-01-07" }), []);
});

test("en nivel 1 sólo programa recordatorios para quienes la prueban; a otro le dice que se lo pase Manu", async () => {
  const r = await ejecutar("programar_recordatorio", { para: "p3", texto: "cómo venís?", dia: "2099-01-01", hora: "09:00", repetir: "no", hasta: "", tareaId: "" }, ctx());
  assert.match(r.error, /no le escribo directo a Dante/);
  const yoMismo = await ejecutar("programar_recordatorio", { para: "yo", texto: "cómo venís?", dia: "2099-01-01", hora: "", repetir: "diario", hasta: "", tareaId: "" }, ctx());
  assert.match(yoMismo.error, /hora.*hasta/);
});

test("crear_tarea no crea sin fecha de fin ni prioridad preguntada (el camino por el que pasó «testearte»)", async () => {
  pedidos.length = 0;
  const r = await ejecutar("crear_tarea", { nombre: "Testear a Julieta", responsables: ["eq_manu"], inicio: "2026-12-10", fecha: "", prioridad: "normal", prioridadConfirmada: false }, ctx());
  assert.match(r.error, /fecha de fin.*prioridad/);
  assert.equal(pedidos.filter((p) => p.ruta === "tareas").length, 0);
  const ok = await ejecutar("crear_tarea", { nombre: "Testear a Julieta", responsables: ["eq_manu"], inicio: "2026-12-10", fecha: "2026-12-17", horaFin: "18:00", prioridad: "high", prioridadConfirmada: true }, ctx());
  assert.equal(ok.ok, true);
  const alta = pedidos.find((p) => p.ruta === "tareas" && p.method === "POST").body;
  assert.equal(alta.fecha, "2026-12-17");
  assert.equal(alta.horaFin, "18:00");
});

test("numeros_erp le pide el número al ERP con la sesión de quien pregunta, no lo calcula", async () => {
  const antes = globalThis.fetch;
  const vistos = [];
  globalThis.fetch = async (url, o) => { vistos.push({ url: String(url), o }); return new Response(JSON.stringify({ cash: { cashCollected: 25876 }, kpis: [{ id: "c_cc", ayuda: "…", valor: 25876 }] }), { status: 200 }); };
  try {
    const r = await ejecutar("numeros_erp", { desde: "2026-12-01", hasta: "2026-12-10" }, ctx());
    assert.equal(r.cash.cashCollected, 25876);
    assert.equal(r.kpis[0].ayuda, undefined, "sin ids no manda la explicación de cada una");
    assert.match(vistos[0].url, new RegExp(`^${config.erpUrl}/api/martina/metricas\\?desde=2026-12-01&hasta=2026-12-10`));
    assert.equal(vistos[0].o.headers["X-Sesion"], "token-de-manu");
  } finally { globalThis.fetch = antes; }
});
