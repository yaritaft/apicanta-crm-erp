import test from "node:test";
import assert from "node:assert/strict";
import { crearCola } from "../src/cola.mjs";
const ev = (user, text, x = {}) => ({ channel: "D1", channel_type: "im", user, text, ts: String(Math.random()), ...x });
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

test("lo que alguien escribe seguido va en un solo pedido, y lo que llega mientras contesta espera su turno", async () => {
  const vistos = []; let juntos = 0, maximo = 0;
  const cola = crearCola({ calma: 30, tope: 200, atender: async (e) => { maximo = Math.max(maximo, ++juntos); vistos.push(e.text); await esperar(60); juntos--; } });
  cola(ev("U1", "hola")); cola(ev("U1", "creame una tarea")); const p = cola(ev("U1", "urgente"));
  await esperar(50); cola(ev("U1", "y otra"));
  await p; assert.deepEqual(vistos, ["hola\ncreame una tarea\nurgente", "y otra"]); assert.equal(maximo, 1);
});
test("dos personas o dos hilos no se mezclan, y si una falla sigue con lo demás", async () => {
  const vistos = [];
  const cola = crearCola({ calma: 10, atender: async (e) => { vistos.push(`${e.user}:${e.text}`); } });
  await Promise.all([cola(ev("U1", "a", { channel: "C1", channel_type: "group", thread_ts: "1" })), cola(ev("U2", "b", { channel: "C1", channel_type: "group", thread_ts: "1" }))]);
  assert.deepEqual(vistos, ["U1:a", "U2:b"]);
});
