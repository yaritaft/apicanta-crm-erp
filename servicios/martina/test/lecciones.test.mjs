/* Lecciones (11/12): Julieta aprende mirando al equipo cómo chequear algo, y lo usa para verificar lo que se afirma en
   los canales. Sin datos de clientes y sin tocar la base (MARTINA_ENSAYO). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.MARTINA_ENV = "/dev/null";
process.env.MARTINA_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), "martina-lecciones-"));
process.env.MARTINA_ENSAYO = "1";
process.env.ANTHROPIC_API_KEY ||= "sk-prueba";
delete process.env.MARTINA_VERIFICAR;
const { recordar, olvidar, leccionesPara, memoriaPara } = await import("../src/memoria.mjs");
const { config } = await import("../src/config.mjs");

test("una lección se guarda una vez, se lista para el chequeo y se puede olvidar", () => {
  const t = "cuando anuncian una venta, buscar el teléfono en la app: si es de otra persona, preguntarle al closer en el hilo";
  assert.equal(recordar({ tipo: "leccion", texto: t, fuente: "#ventas", quien: "Liliana" }), true);
  assert.equal(recordar({ tipo: "leccion", texto: `${t}!`, fuente: "#ventas", quien: "Liliana" }), false, "la misma con otro signo no se repite");
  assert.match(leccionesPara(), /buscar el teléfono en la app/);
  assert.match(leccionesPara(), /lo vio Liliana/);
  assert.equal(memoriaPara({ conDecisiones: true }).includes("buscar el teléfono"), false, "no se mezcla con las decisiones");
  assert.equal(olvidar({ texto: t }), true);
  assert.equal(leccionesPara(), "");
});

test("se guardan las últimas 200 y al prompt van las más nuevas", () => {
  for (let i = 0; i < 205; i++) recordar({ tipo: "leccion", texto: `chequear el dato número ${i}` });
  const lineas = leccionesPara(40).split("\n");
  assert.equal(lineas.length, 40);
  assert.match(lineas.at(-1), /número 204/);
  assert.equal(leccionesPara(500).split("\n").length, 200);
});

test("verificar arranca en modo prueba: no escribe en los canales hasta que se diga", () => {
  assert.equal(config.verificar, "prueba");
});
