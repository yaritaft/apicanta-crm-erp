/* Lo que encontró la prueba de estrés del 29/12 en los canales. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.MARTINA_ENV = "/dev/null";
process.env.MARTINA_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), "martina-canales-"));
process.env.MARTINA_ENSAYO = "1";
process.env.ANTHROPIC_API_KEY ||= "sk-prueba";
const { crearCanales, cuandoFue, esCortesia, textoAnotadas } = await import("../src/canales.mjs");
const { diceQueHizo, faltoUsar, ejecutar } = await import("../src/agente.mjs");
const nuevo = () => crearCanales({ api: async () => ({ ok: true }), elEquipo: async () => [{ id: "U1", nombre: "Ana Uno", mail: "ana@x.test" }], yoId: "UJ", log: () => {} });
const ev = (text, mas = {}) => ({ channel: "C1", channel_type: "channel", user: "U1", ts: `${Math.random()}`, thread_ts: "9.9", text, ...mas });

test("lo que espera en un hilo sobrevive a un reinicio, trae la tarea y «gracias» no lo gasta", () => {
  nuevo().esperar("C1", "9.9", "U1", [{ id: "tar_1", nombre: "Mandar el guion" }]);
  const c = nuevo(); // como si se hubiera reiniciado
  assert.equal(c.leContesta(ev("gracias juli!")), false);
  assert.equal(c.leContesta(ev("<@U2> fijate vos")), false);
  assert.deepEqual(c.leContesta(ev("alta, para el jueves")).tareas, [{ id: "tar_1", nombre: "Mandar el guion" }]);
  assert.equal(c.leContesta(ev("otra cosa")), false);
});
test("«dale» contesta, «gracias» no", () => {
  for (const t of ["gracias", "muchas gracias juli!! 🙌", "genia"]) assert.ok(esCortesia(t), t);
  for (const t of ["dale", "ok", "👍", "gracias, ponele alta", "para el viernes"]) assert.ok(!esCortesia(t), t);
});
test("un mensaje editado o borrado antes de mirarlo vale como quedó", async () => {
  const c = nuevo(), leer = () => fs.readFileSync(path.join(process.env.MARTINA_DATOS, "canales", "C1.jsonl"), "utf8");
  await c.anotar(ev("mandá el informe", { ts: "100.1" })); await c.anotar(ev("borrame", { ts: "100.2" }));
  await c.anotar({ channel: "C1", channel_type: "channel", subtype: "message_changed", message: { ts: "100.1", text: "no mandes nada" } });
  await c.anotar({ channel: "C1", channel_type: "channel", subtype: "message_deleted", deleted_ts: "100.2" });
  assert.match(leer(), /no mandes nada/); assert.doesNotMatch(leer(), /mandá el informe|borrame/);
});
test("el día es el del mensaje, no el de cuando lo lee", () => { assert.equal(cuandoFue(Date.parse("2027-01-04T23:57:00-03:00") / 1000), "lun 04/01 23:57"); });
test("varias tareas de un mensaje se preguntan juntas y dice si alguien quedó sin asignar", () => {
  const x = (nombre, mas = {}) => ({ nombre, fecha: "", pidio: { id: "U1" }, resp: { id: "U2", nombre: "Beto Dos" }, ...mas });
  assert.match(textoAnotadas([x("Mandar el guion")]), /^<@U1> la anoté para <@U2>: «Mandar el guion»\npara cuándo es\?/);
  const t = textoAnotadas([x("Una"), x("Dos", { fecha: "2027-01-08", sinResponsable: true })]);
  assert.match(t, /anoté estas 2/); assert.match(t, /a Beto Dos no le encontré la cuenta/); assert.equal(t.match(/prioridad/g).length, 1);
});
test("decir «alta anotada» sin haber guardado se controla, y una herramienta que falló no prueba nada", () => {
  assert.ok(diceQueHizo("dale, alta anotada")); assert.ok(diceQueHizo("la reintento en un rato y te aviso"));
  assert.ok(faltoUsar("listo, la completé", ["editar_tarea (error)"])); assert.ok(!faltoUsar("listo, la completé", ["editar_tarea"]));
  assert.ok(!diceQueHizo("para cuándo la querés?"));
});
test("en el hilo de una tarea recién anotada no crea otra a la primera", async () => {
  const ctx = { sobreTareas: [{ id: "tar_1", nombre: "Mandar el guion" }], tablas: new Set() };
  assert.match((await ejecutar("crear_tareas", { tareas: [] }, ctx)).error, /ya creaste.*tar_1/);
});
