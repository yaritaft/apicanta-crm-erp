/* Memoria, autonomía con dirección y quién puede ver lo de los canales. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.MARTINA_ENV = "/dev/null";
process.env.MARTINA_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), "martina-prueba-"));
process.env.MARTINA_ESCRIBE_ERP = "1";
process.env.MARTINA_PROYECTO = "pry_sueltas";
process.env.ANTHROPIC_API_KEY ||= "sk-prueba";
const { ejecutar } = await import("../src/agente.mjs");
const { recordar, memoriaPara } = await import("../src/memoria.mjs");
const { config, enLista } = await import("../src/config.mjs");

const equipoSlack = [
  { id: "U1", nombre: "Yari Taft", mail: "yari@x.com" },
  { id: "U2", nombre: "Manuel Pérez", mail: "manu@x.com" },
  { id: "U3", nombre: "Dante Barbieri", mail: "dante@x.com" },
];
const codigo = new Map(equipoSlack.map((p, i) => [`p${i + 1}`, p.id]));
function falsa() {
  const pedidos = [];
  return { email: "yari@x.com", pedidos, pedir: async (ruta, o = {}) => {
    pedidos.push({ ruta, ...o });
    if (ruta === "equipo") return { ok: true, status: 200, datos: [{ id: "eq_manu", email: "Manu@x.com", activo: true }, { id: "eq_dante", email: "dante@x.com", activo: true }] };
    return { ok: true, status: 201, datos: [] };
  } };
}
const ctx = (b, extra = {}) => ({ base: b, propuestas: [], borrados: [], tablas: new Set(), cambios: [], nombre: "Yari Taft", miembroId: "eq_yari",
  codigo, equipoSlack, autonomo: true, esAudio: true, fuente: "privado", buscarCanales: null, ...extra });

test("dirección: crear_tareas carga directo con el responsable del ERP y cae en Pendientes sueltos si no hay proyecto", async () => {
  const b = falsa();
  const c = ctx(b);
  const r = await ejecutar("crear_tareas", { tareas: [
    { nombre: "Pasarle el documento a Yari", responsables: ["p2"], inicio: "2026-12-08", fecha: "2026-12-09", horaInicio: "", horaFin: "18:00", recursos: "", prioridad: "high", prioridadConfirmada: true, proyectoId: "" },
    { nombre: "Cerrar la llamada de venta", responsables: ["p3"], inicio: "2026-12-10", fecha: "2026-12-11", horaInicio: "", horaFin: "", recursos: "Acceso al CRM", prioridad: "normal", prioridadConfirmada: true, proyectoId: "pry_ventas" },
  ] }, c);
  const altas = b.pedidos.filter((p) => p.ruta === "tareas" && p.method === "POST").map((p) => p.body);
  assert.equal(altas.length, 2);
  assert.deepEqual(altas[0].responsables, ["eq_manu"]);
  assert.equal(altas[0].proyectoId, "pry_sueltas");
  assert.equal(altas[0].origen, "audio");
  assert.equal(altas[0].creadoPor, "eq_yari");
  assert.equal(altas[0].inicio, "2026-12-08");
  assert.equal(altas[0].horaFin, "18:00", "la hora va en su columna, no en la descripción");
  assert.equal(altas[0].horaInicio, null);
  assert.doesNotMatch(altas[0].descripcion, /Deadline/);
  assert.equal(altas[1].proyectoId, "pry_ventas");
  assert.match(altas[1].descripcion, /Recursos: Acceso al CRM/);
  assert.equal(r.creadas.every((x) => x.ok), true);
});

test("crear_tareas no crea una tarea sin responsable, sin fechas o con la prioridad sin preguntar", async () => {
  const b = falsa();
  const r = await ejecutar("crear_tareas", { tareas: [
    { nombre: "Averiguar disponibilidad en Embajada", responsables: [], inicio: "2026-12-10", fecha: "2026-12-14", horaInicio: "", horaFin: "", recursos: "", prioridad: "high", prioridadConfirmada: true, proyectoId: "" },
    { nombre: "Armar la landing", responsables: ["p2"], inicio: "", fecha: "", horaInicio: "", horaFin: "", recursos: "", prioridad: "high", prioridadConfirmada: false, proyectoId: "" },
  ] }, ctx(b));
  assert.equal(b.pedidos.filter((p) => p.ruta === "tareas" && p.method === "POST").length, 0);
  assert.match(r.creadas[0].error, /responsable/);
  assert.match(r.creadas[1].error, /fecha de inicio.*fecha de fin.*prioridad/);
});

test("una tarea para varias personas (la cena del equipo) los asigna a todos, con la hora en su columna", async () => {
  const b = falsa();
  const r = await ejecutar("crear_tareas", { tareas: [
    { nombre: "Asistir a la cena de Navidad", responsables: ["p2", "p3", "P2"], inicio: "2026-12-24", fecha: "2026-12-24", horaInicio: "21:00", horaFin: "", recursos: "", prioridad: "normal", prioridadConfirmada: true, proyectoId: "" },
    { nombre: "Otra", responsables: ["p2", "p9"], inicio: "2026-12-24", fecha: "2026-12-24", horaInicio: "25:00", horaFin: "", recursos: "", prioridad: "normal", prioridadConfirmada: true, proyectoId: "" },
  ] }, ctx(b));
  const altas = b.pedidos.filter((p) => p.ruta === "tareas" && p.method === "POST").map((p) => p.body);
  assert.equal(altas.length, 1);
  assert.deepEqual(altas[0].responsables, ["eq_manu", "eq_dante"]);
  assert.equal(altas[0].horaInicio, "21:00");
  assert.match(r.creadas[1].error, /no conozco p9.*hora de inicio HH:MM/);
});

test("sin ser de dirección, crear_tareas no carga nada", async () => {
  const b = falsa();
  const r = await ejecutar("crear_tareas", { tareas: [{ nombre: "X", responsable: "p2", fecha: "", prioridad: "low", proyectoId: "" }] }, ctx(b, { autonomo: false }));
  assert.match(r.error, /proponer_tareas/);
  assert.equal(b.pedidos.length, 0);
});

test("buscar en canales sólo con dirección", async () => {
  const r = await ejecutar("buscar_en_canales", { texto: "dante" }, ctx(falsa(), { buscarCanales: null }));
  assert.match(r.error, /No tenés acceso/);
});

test("memoria: no repite, y las decisiones sólo entran con dirección", async () => {
  assert.equal(recordar({ tipo: "persona", slackId: "U3", nombre: "Dante", texto: "Prefiere que le pasen las cosas por audio" }), true);
  assert.equal(recordar({ tipo: "persona", slackId: "U3", texto: "prefiere que le pasen las cosas por audio." }), false);
  recordar({ tipo: "decision", texto: "El webinar del 20 pasa al 27", quien: "Yari" });
  assert.match(memoriaPara({ slackIds: ["U3"] }), /por audio/);
  assert.doesNotMatch(memoriaPara({ slackIds: ["U3"] }), /webinar/);
  assert.match(memoriaPara({ slackIds: [], conDecisiones: true }), /webinar del 20 pasa al 27/);
  /* La herramienta recordar traduce el código corto. */
  await ejecutar("recordar", { tipo: "persona", persona: "p2", texto: "Le gusta el resumen a primera hora" }, ctx(falsa()));
  assert.match(memoriaPara({ slackIds: ["U2"] }), /primera hora/);
});

test("quién es de dirección y quién crea directo", () => {
  assert.equal(enLista(config.autonomos, { nombre: "Yari Taft" }), true);
  assert.equal(enLista(config.autonomos, { nombre: "Juan Cruz Russo" }), true);
  assert.equal(enLista(config.autonomos, { nombre: "Dante Barbieri" }), false);
  assert.equal(enLista(config.directores, { nombre: "Manuel Pérez" }), true);
  assert.equal(enLista(config.directores, { nombre: "Mariano Arias" }), false);
});
