import test from "node:test";
import assert from "node:assert/strict";
import { abreFicha, buscarEnArchivo, columnasVisibles, filasParaCsv, nombreDeArchivo, tablaDelArchivo, textoEnApp, type FilaArchivoDb } from "@/lib/archivo-externo";

const fila = (n: number, datos: unknown[], enApp: FilaArchivoDb["enApp"] = null): FilaArchivoDb =>
  ({ id: `airtable:Clientes:${n}`, fuente: "airtable", base: "CRM", tabla: "Clientes", fila: n, datos, enApp, guardadoEn: "2026-12-05T12:00:00Z", guardadoPor: "" });

const FILAS = [
  fila(2, ["José Núñez", "", "+54 9 11 5555-1111", "Notas"], { tipo: "alumno", id: "a2", nombre: "José Núñez" }),
  fila(0, ["Alumno", "Vacía", "Teléfono"]),
  fila(1, ["Ana López", "", "", "", "sobra"], { tipo: "resell", id: "r1", nombre: "Ana" }),
];

test("la tabla del archivo: la fila 0 son las columnas, las filas salen en orden y las que sobran se numeran", () => {
  const t = tablaDelArchivo("Clientes", FILAS);
  assert.deepEqual(t.columnas, ["Alumno", "Vacía", "Teléfono", "Columna 4", "Columna 5"]);
  assert.deepEqual(t.filas.map((f) => f.n), [1, 2]);
  assert.equal(t.filas[1].valores[3], "Notas");
  assert.equal(t.filas[1].valores[4], "", "lo que falta queda vacío");
  assert.deepEqual(columnasVisibles(t), [0, 2, 3, 4], "la columna sin datos no se muestra");
});

test("buscar en el archivo: sin tildes, cada palabra, y un teléfono por sus números", () => {
  const t = tablaDelArchivo("Clientes", FILAS);
  assert.equal(buscarEnArchivo(t.filas, "").length, 2);
  assert.deepEqual(buscarEnArchivo(t.filas, "jose nunez").map((f) => f.n), [2]);
  assert.deepEqual(buscarEnArchivo(t.filas, "nunez ana").map((f) => f.n), [], "tienen que estar todas las palabras");
  assert.deepEqual(buscarEnArchivo(t.filas, "1155551111").map((f) => f.n), [2]);
  assert.deepEqual(buscarEnArchivo(t.filas, "11 5555 1111").map((f) => f.n), [2]);
});

test("dónde quedó en la app, el CSV y el nombre del archivo", () => {
  const t = tablaDelArchivo("Clientes", FILAS);
  assert.equal(textoEnApp(t.filas[1].enApp), "Alumno · José Núñez");
  assert.equal(textoEnApp(null), "No está en la app");
  assert.equal(abreFicha(t.filas[1].enApp), true);
  assert.equal(abreFicha(t.filas[0].enApp), false, "un resell no tiene ficha");
  const c = filasParaCsv(t, t.filas);
  assert.equal(c.cabecera.at(-1), "En la app");
  assert.equal(c.filas[1].at(-1), "Alumno · José Núñez");
  assert.equal(nombreDeArchivo("airtable", "☎️ Booking Calls"), "airtable-booking-calls");
  assert.equal(nombreDeArchivo("airtable", "🧑‍🧑‍🧒‍🧒"), "airtable-tabla");
});
