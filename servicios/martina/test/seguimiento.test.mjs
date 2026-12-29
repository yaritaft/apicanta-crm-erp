import test from "node:test";
import assert from "node:assert/strict";
import { comentarComoJulieta, comentarioDeSeguimiento, ultimosComentarios } from "../src/seguimiento.mjs";
import { crearCanales } from "../src/canales.mjs";

const x = { id: "t1", fecha: "2026-12-28", quienes: [{ nombre: "Ana Uno" }] }, o = { hoy: "2027-01-04", coo: "Manu Jefe" };
test("comenta al empezar a seguir una vencida y al escalarla, no todos los días", () => {
  assert.equal(comentarioDeSeguimiento(x, { n: 1 }, o).marca, "comentada");
  assert.match(comentarioDeSeguimiento(x, { n: 1 }, o).texto, /28\/12.*Ana/);
  assert.equal(comentarioDeSeguimiento(x, { n: 2, comentada: "d" }, o), null);
  const e = comentarioDeSeguimiento(x, { n: 3, comentada: "d" }, o);
  assert.equal(e.marca, "escalada"); assert.match(e.texto, /@Manu Jefe/);
  assert.equal(comentarioDeSeguimiento(x, { n: 9, comentada: "d", escalada: "d" }, o), null);
  assert.equal(comentarioDeSeguimiento({ ...x, fecha: "2027-01-04" }, { n: 1 }, o), null);
});
test("firma Julieta, no la persona de la sesión; y lee los últimos de cada tarea en orden", async () => {
  let fila; const r = await comentarComoJulieta({ pedir: async (_t, p) => { fila = p.body; return { ok: true }; } }, "t1", " hola ");
  assert.equal(r.ok, true); assert.deepEqual([fila.autor, fila.autorId, fila.texto], ["Julieta", null, "hola"]);
  const c = (n) => ({ tareaId: "t1", autor: "Ana", texto: `c${n}`, creadoEn: `2027-01-0${n}T10:00:00Z` });
  const m = await ultimosComentarios({ pedir: async () => ({ ok: true, datos: [4, 3, 2, 1].map(c) }) }, ["t1"]);
  assert.deepEqual(m.get("t1").map((l) => l.slice(-2)), ["c2", "c3", "c4"]);
});
test("en un canal, un mensaje cualquiera no se toma como respuesta a ella", () => {
  const c = crearCanales({ api: async () => ({}), elEquipo: async () => [], yoId: "UJ", log: () => {} });
  assert.equal(c.leContesta({ channel: "C", thread_ts: "1", ts: "2", user: "U1", text: "dale" }), false);
});
test("lo que piensa en voz alta no sale: sólo el mensaje marcado", async () => {
  const { soloElMensaje } = await import("../src/agente.mjs");
  assert.equal(soloElMensaje("salgo sin ver comentarios\n<mensaje>hola Ana\ncómo venís?</mensaje>\nlisto"), "hola Ana\ncómo venís?");
  assert.equal(soloElMensaje("pienso <mensaje>hola"), "hola");
  assert.equal(soloElMensaje("hola sin marcas"), "hola sin marcas");
});
test("abierta a todos, la nota de la etapa de prueba no la frena, y lo privado de Yari sigue sin contarse", async () => {
  const { sinEtapaDePrueba } = await import("../src/manual.mjs");
  const n = { tipo: "contexto", nombre: "Tu etapa de prueba", texto: "Nivel 1: no le escribís a nadie más." };
  assert.equal(sinEtapaDePrueba(n, false), n);
  assert.doesNotMatch(sinEtapaDePrueba(n, true).texto, /Nivel 1|nadie más/); assert.match(sinEtapaDePrueba(n, true).texto, /Yari habla en privado/);
  const o = { tipo: "contexto", texto: "otra" }; assert.equal(sinEtapaDePrueba(o, true), o);
});
