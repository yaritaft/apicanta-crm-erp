/* La rutina de la mañana con fallas: nadie recibe lo mismo dos veces y el que falló se reintenta. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { escribirJson, leerJson } from "../src/disco.mjs";
import { crearCupo } from "../src/cupo.mjs";
import { avisarFalla, iniciarFeedback } from "../src/feedback.mjs";

test("un archivo de estado roto se aparta y no se pisa", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "disco-")), "a.json");
  escribirJson(f, { a: 1 }); assert.deepEqual(leerJson(f, {}), { a: 1 });
  fs.writeFileSync(f, '{"a":'); assert.deepEqual(leerJson(f, { z: 1 }), { z: 1 });
  assert.ok(fs.existsSync(`${f}.roto`)); assert.ok(!fs.existsSync(f));
});
test("nunca corren más de 4 Claude, lo de fondo deja lugar y la charla pasa primero", async () => {
  const cupo = crearCupo({ tope: 4, fondo: 2 }); let hay = 0, max = 0, fondo = 0, maxF = 0; const orden = [];
  const tarea = (t, n) => cupo(t, async () => { max = Math.max(max, ++hay); if (t === "fondo") maxF = Math.max(maxF, ++fondo); await new Promise((ok) => setTimeout(ok, 15)); orden.push(n); hay--; if (t === "fondo") fondo--; if (n === "mal") throw new Error("x"); });
  await Promise.allSettled([...["f1", "f2", "f3", "mal"].map((n) => tarea("fondo", n)), ...["c1", "c2", "c3", "c4"].map((n) => tarea("charla", n))]);
  assert.equal(max, 4); assert.equal(maxF, 2); assert.equal(orden.length, 8);
});
test("las fallas propias se juntan: un aviso por hora con cuántas hubo", async () => {
  const xs = []; iniciarFeedback({ avisar: async (t) => xs.push(t) });
  for (let i = 0; i < 12; i++) await avisarFalla("prueba", "Claude no contesta", { ahora: 10_000_000 + i });
  assert.equal(xs.length, 1);
  await avisarFalla("prueba", "Claude no contesta", { ahora: 10_000_000 + 3_700_000 });
  assert.match(xs[1], /11 veces más/);
});
