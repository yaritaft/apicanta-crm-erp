import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { crearFollowUps } from "../src/follow-ups.mjs";

const armar = (respuestas, extra = {}) => {
  const vistos = [], dichos = [];
  const f = crearFollowUps({ log: (m) => dichos.push(m), db: {}, pedidos: async () => Object.keys(respuestas), redactar: async (_, id) => { vistos.push(id); return { id, ...respuestas[id] }; }, ...extra });
  return { f, vistos, dichos };
};

test("los que esperan la grabación no le sacan el lugar a los demás", async () => {
  const { f, vistos } = armar({ a: { estado: "espera" }, b: { estado: "espera" }, c: { estado: "escrito", con: "llamada" }, d: { estado: "escrito", con: "notas" }, e: { estado: "error", error: "x" }, g: { estado: "escrito", con: "llamada" } });
  assert.equal(await f.correr(), "escrito con llamada, escrito con notas, error (x)");
  assert.deepEqual(vistos, ["a", "b", "c", "d", "e"]);
});

test("respeta el tope del día", async () => {
  const { f, vistos } = armar({ a: { estado: "escrito", con: "notas" }, b: { estado: "escrito", con: "notas" } }, { porDia: 1 });
  await f.correr();
  assert.deepEqual(vistos, ["a"]);
});

test("la copia de los follow ups del ERP está al día (si falla: node servicios/martina/scripts/armar-follow-ups.mjs)", () => {
  const src = new URL("../src/follow-ups-erp/criterio.mjs", import.meta.url);
  assert.match(fs.readFileSync(src, "utf8"), /^\/\/ GENERADO por scripts\/armar-follow-ups\.mjs/);
});
