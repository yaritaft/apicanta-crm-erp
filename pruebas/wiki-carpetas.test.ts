import test from "node:test";
import assert from "node:assert/strict";
import { arbolDe, buscarNodo, caminoDelDoc } from "@/lib/wiki";

/* 11/12: la wiki ordenada como el Drive (pedido de Juan Cruz): carpetas adentro de carpetas, con el camino entero. */

const doc = (id: string, titulo: string, extra: { grupo?: string | null; carpetaCamino?: { id: string; nombre: string }[] | null; carpetaId?: string | null; orden?: number } = {}) => ({
  id, titulo, grupo: extra.grupo ?? null, carpetaCamino: extra.carpetaCamino ?? null, carpetaId: extra.carpetaId === undefined ? "root" : extra.carpetaId, orden: extra.orden ?? 10,
});

test("arma carpetas adentro de carpetas con el camino guardado (por id: dos carpetas con el mismo nombre no se mezclan)", () => {
  const a = { id: "A", nombre: "4. Alumnos" };
  const docs = [
    doc("1", "Contrato Omar", { carpetaCamino: [a, { id: "c1", nombre: "Contratos" }, { id: "o", nombre: "Omar" }] }),
    doc("2", "Contrato Ana", { carpetaCamino: [a, { id: "c1", nombre: "Contratos" }, { id: "an", nombre: "Ana" }] }),
    doc("3", "Otro contrato", { carpetaCamino: [{ id: "B", nombre: "Viejo" }, { id: "c2", nombre: "Contratos" }] }),
    doc("4", "Suelto"),
  ];
  const r = arbolDe(docs);
  assert.equal(r.total, 4);
  assert.deepEqual(r.docs.map((x) => x.id), ["4"]);
  assert.deepEqual(r.hijas.map((h) => h.nombre), ["4. Alumnos", "Viejo"]);
  const contratos = buscarNodo(r, "d:c1")!;
  assert.equal(contratos.total, 2);
  assert.deepEqual(contratos.hijas.map((h) => h.nombre), ["Ana", "Omar"]);
  assert.deepEqual(contratos.camino.map((p) => p.nombre), ["4. Alumnos", "Contratos"]);
  assert.notEqual(buscarNodo(r, "d:c2"), null);
});

test("los de antes de la pasada (sólo el nombre «A / B») y los de Notion se arman igual", () => {
  const r = arbolDe([doc("1", "x", { grupo: "Compartido conmigo / De Santi" }), doc("2", "y", { grupo: "Compartido conmigo" })]);
  assert.deepEqual(r.hijas.map((h) => h.nombre), ["Compartido conmigo"]);
  const santi = r.hijas[0].hijas[0];
  assert.equal(santi.nombre, "De Santi");
  assert.equal(santi.grupo, "Compartido conmigo / De Santi");
  assert.equal(r.hijas[0].total, 2);
  assert.deepEqual(caminoDelDoc({ grupo: null, carpetaCamino: null }), []);
});

test("las del Drive van por nombre con los números en orden; lo armado a mano respeta su orden", () => {
  const drive = arbolDe([doc("1", "b", { grupo: "10. Diez" }), doc("2", "a", { grupo: "2. Dos" }), doc("3", "Doc 10"), doc("4", "Doc 9")]);
  assert.deepEqual(drive.hijas.map((h) => h.nombre), ["2. Dos", "10. Diez"]);
  assert.deepEqual(drive.docs.map((x) => x.titulo), ["Doc 9", "Doc 10"]);
  const mano = arbolDe([doc("1", "z", { grupo: "Llamadas", carpetaId: null, orden: 10 }), doc("2", "a", { grupo: "Cobros", carpetaId: null, orden: 20 })]);
  assert.deepEqual(mano.hijas.map((h) => h.nombre), ["Llamadas", "Cobros"]);
});

test("con ~3000 documentos y ~900 carpetas se arma rápido", () => {
  const docs = Array.from({ length: 3000 }, (_, i) => doc(`d${i}`, `Doc ${i}`, {
    carpetaCamino: [{ id: `a${i % 9}`, nombre: `A${i % 9}` }, { id: `b${i % 90}`, nombre: `B${i % 90}` }, { id: `c${i % 900}`, nombre: `C${i % 900}` }],
  }));
  const t = performance.now();
  const r = arbolDe(docs);
  assert.ok(performance.now() - t < 200);
  assert.equal(r.total, 3000);
});
