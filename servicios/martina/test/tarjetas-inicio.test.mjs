/* La fecha de inicio de una tarjeta llega al ERP: antes quedaba sólo en el detalle y el Gantt mostraba un solo día. */
import test from "node:test";
import assert from "node:assert/strict";
import { fechasDeTarjeta, filaDeTarjeta } from "../src/propuestas.mjs";
import { bloquesDeTarea, vistaEditar, leerVistaEditar } from "../src/mensajes.mjs";
import { HERRAMIENTAS } from "../src/agente.mjs";

const T = { id: "tar_1", titulo: "Armar los mails", detalle: "", responsable: "U1", inicio: "2027-01-06", fecha: "2027-01-11", prioridad: "normal", origen: "audio", estado: "propuesta" };
const quien = { creadoPor: "eq_1", responsable: "eq_2", proyectoPorDefecto: "pry_sueltas" };

test("al aprobar, la fila lleva inicio y fin", () => {
  const f = filaDeTarjeta(T, quien);
  assert.equal(f.inicio, "2027-01-06");
  assert.equal(f.fecha, "2027-01-11");
  assert.deepEqual(f.responsables, ["eq_2"]);
  assert.equal(f.proyectoId, "pry_sueltas");
  assert.equal(f.origen, "audio");
});

test("una tarjeta de antes, sin inicio, se aprueba igual", () => {
  const { inicio, ...vieja } = T;
  assert.equal(filaDeTarjeta(vieja, quien).inicio, null);
  assert.equal(filaDeTarjeta({ ...vieja, fecha: "" }, quien).fecha, null);
});

test("el inicio nunca queda después del fin, y lo que no es fecha se descarta", () => {
  assert.deepEqual(fechasDeTarjeta({ inicio: "2027-01-06", fecha: "2027-01-04" }), { inicio: "2027-01-04", fecha: "2027-01-04" });
  assert.deepEqual(fechasDeTarjeta({ inicio: "mañana", fecha: null }), { inicio: "", fecha: "" });
  assert.deepEqual(fechasDeTarjeta({ inicio: "2027-01-06", fecha: "" }), { inicio: "2027-01-06", fecha: "" });
});

test("la tarjeta muestra de cuándo a cuándo", () => {
  const texto = (t) => bloquesDeTarea(t, () => "Agus")[0].text.text;
  assert.match(texto(T), /06\/01\/27 → 11\/01\/27/);
  assert.doesNotMatch(texto({ ...T, inicio: "" }), /→/);
  assert.doesNotMatch(texto({ ...T, inicio: T.fecha }), /→/);
});

test("«Editar» trae el inicio y lo devuelve", () => {
  const b = vistaEditar(T).blocks.find((x) => x.block_id === "inicio");
  assert.equal(b.element.initial_date, "2027-01-06");
  assert.ok(!("initial_date" in vistaEditar({ ...T, inicio: "" }).blocks.find((x) => x.block_id === "inicio").element));
  const v = leerVistaEditar({ state: { values: { titulo: { v: { value: "A" } }, inicio: { v: { selected_date: "2027-01-07" } } } } });
  assert.equal(v.inicio, "2027-01-07");
});

test("Julieta tiene dónde poner el inicio al proponer", () => {
  const item = HERRAMIENTAS.find((h) => h.name === "proponer_tareas").input_schema.properties.tareas.items;
  assert.ok(item.required.includes("inicio") && item.properties.inicio);
});
