/* Las herramientas del agente contra una base de mentira: qué le piden a la API de Supabase. */
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.MARTINA_ENV = "/dev/null";
process.env.ANTHROPIC_API_KEY ||= "sk-prueba";
const { ejecutar } = await import("../src/agente.mjs");

const CATALOGO = { cuotas: ["id", "ventaId", "monto"], tareas: ["id", "nombre"] };
function falsa(respuesta = { ok: true, status: 200, datos: [] }) {
  const pedidos = [];
  return { email: "x@y.z", pedidos, pedir: async (ruta, o = {}) => { pedidos.push({ ruta, ...o }); return typeof respuesta === "function" ? respuesta(ruta, o) : respuesta; } };
}
const ctx = (b, extra = {}) => ({ base: b, catalogo: CATALOGO, propuestas: [], borrados: [], tablas: new Set(), cambios: [], nombre: "Juan", miembroId: "eq_juan", ...extra });

test("consultar: comillas en camelCase, filtros válidos, tope de 50 y nada de columnas raras", async () => {
  const b = falsa();
  const c = ctx(b);
  await ejecutar("consultar", { tabla: "cuotas", columnas: ["id", "ventaId", "monto;drop"],
    filtros: [{ columna: "ventaId", op: "eq", valor: "v1" }, { columna: "x or 1=1", op: "eq", valor: "1" }, { columna: "id", op: "in", valor: 'a,b"c' }],
    orden: "-monto", limite: 500, contar: true }, c);
  const q = new URLSearchParams(b.pedidos[0].query);
  assert.equal(b.pedidos[0].ruta, "cuotas");
  assert.equal(q.get("select"), 'id,"ventaId"');
  assert.equal(q.get('"ventaId"'), "eq.v1");
  assert.equal(q.get("id"), 'in.("a","bc")');
  assert.equal(q.get("order"), "monto.desc");
  assert.equal(q.get("limit"), "50");
  assert.equal([...q.keys()].some((k) => k.includes("1=1")), false);
  assert.equal(b.pedidos[0].prefer, "count=exact");
  assert.deepEqual([...c.tablas], ["cuotas"]);
});

test("consultar: tabla inexistente no llega a la base", async () => {
  const b = falsa();
  const r = await ejecutar("consultar", { tabla: "auth.users" }, ctx(b));
  assert.match(r.error, /No existe/);
  assert.equal(b.pedidos.length, 0);
});

test("cero filas avisa que puede ser falta de permiso; 403 se traduce", async () => {
  const r1 = await ejecutar("consultar", { tabla: "cuotas" }, ctx(falsa()));
  assert.match(r1.nota, /permiso/);
  const r2 = await ejecutar("consultar", { tabla: "cuotas" }, ctx(falsa({ ok: false, status: 403, datos: { message: "permission denied" } })));
  assert.match(r2.error, /no lo permite/);
});

test("sin cuenta del ERP no se lee nada; proponer igual funciona", async () => {
  const c = ctx(null);
  const r = await ejecutar("consultar", { tabla: "cuotas" }, c);
  assert.match(r.error, /no tiene cuenta|no me conectaron/);
  const p = await ejecutar("proponer_tareas", { tareas: [{ titulo: "A" }] }, c);
  assert.equal(p.ok, true);
  assert.equal(c.propuestas.length, 1);
});

test("escribir está apagado por defecto (MARTINA_ESCRIBE_ERP)", async () => {
  const b = falsa();
  for (const h of ["crear_tarea", "editar_tarea", "comentar_tarea", "pedir_borrar_tarea"]) {
    const r = await ejecutar(h, { id: "tar_1", nombre: "x", texto: "y" }, ctx(b));
    assert.match(r.error, /Todavía no puedo escribir/);
  }
  assert.equal(b.pedidos.length, 0);
});
