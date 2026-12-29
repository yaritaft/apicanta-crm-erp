import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { darBienvenidas, destinatarios, textoBienvenida } from "../src/apertura.mjs";
import { avisoDeFeedback, anotarFeedback, iniciarFeedback } from "../src/feedback.mjs";

const video = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bienv-")), "v.mp4");
fs.writeFileSync(video, "x");
const gente = [{ id: "U1", nombre: "Ana Uno", mail: "ana@x.test" }, { id: "U2", nombre: "Beto Dos", mail: "beto@x.test" }, { id: "U3", nombre: "Ex Tres", mail: "ex@x.test" }, { id: "U4", nombre: "Sin Mail", mail: "" }];
const cuentaDe = async (m) => (m === "ex@x.test" ? null : { email: m });
function baseFalsa() {
  const f = new Map();
  return { f, reservar: async (p) => !f.has(p.mail) && Boolean(f.set(p.mail, "mandando")), soltar: async (p) => f.delete(p.mail), marcar: async (p, e) => f.set(p.mail, e) };
}
const correr = (base, subir) => darBienvenidas({ gente, cuentaDe, abrirPrivado: async (id) => `D${id}`, subir, base, video });

test("sólo la recibe quien tiene cuenta, y una sola vez aunque se corra de nuevo", async () => {
  const base = baseFalsa(), salieron = [];
  const subir = async (x) => { await x.alPublicar(); salieron.push(x.canal); };
  assert.deepEqual((await correr(base, subir)).enviadas, ["Ana Uno", "Beto Dos"]);
  await correr(base, subir);
  assert.deepEqual(salieron, ["DU1", "DU2"]);
  assert.deepEqual((await destinatarios(gente, cuentaDe)).no.map((p) => p.id), ["U3", "U4"]);
});
test("si Slack la rechaza se reintenta; si se cortó al publicar, no se repite", async () => {
  const base = baseFalsa(); let n = 0;
  const r = await correr(base, async (x) => { await x.alPublicar(); if (x.canal === "DU1") throw new Error("Slack files.completeUploadExternal: internal_error"); throw new Error("fetch failed"); });
  assert.deepEqual([r.fallas, r.dudosas], [["Ana Uno"], ["Beto Dos"]]);
  await correr(base, async (x) => { await x.alPublicar(); n++; assert.equal(x.canal, "DU1"); });
  assert.equal(n, 1);
});
test("si no se sabe si alguien tiene cuenta, no se manda nada a medias", async () => {
  const base = baseFalsa();
  await assert.rejects(darBienvenidas({ gente, cuentaDe: async () => { throw new Error("base caída"); }, abrirPrivado: async () => "D", subir: async () => {}, base, video }));
  assert.equal(base.f.size, 0);
});
test("el mensaje saluda por el nombre y no le dice «ya me podés escribir» a quien ya la usaba", () => {
  assert.match(textoBienvenida("Ana Uno"), /^hola Ana!/);
  assert.match(textoBienvenida("Ana Uno"), /ya me podés escribir/);
  assert.doesNotMatch(textoBienvenida("Ana Uno", true), /ya me podés escribir/);
  assert.doesNotMatch(textoBienvenida("Ana"), /[¿¡]/);
});
const conf = (env) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e",
  `const {config:c}=await import(${JSON.stringify(new URL("../src/config.mjs", import.meta.url).href)});console.log(JSON.stringify({a:c.abierta,n:c.nivel,s:c.soloPara,p:c.probadores,r:c.rutinaComo,v:c.verificar,c:c.canalesSola,i:c.informesPara}))`],
  { env: { PATH: process.env.PATH, NODE_TEST_CONTEXT: "child", MARTINA_SOLO: "a@x.test,b@x.test", MARTINA_INFORMES: "a@x.test", ...env } }).toString());
test("antes de la hora sigue en prueba; después abre y conserva quién audita", () => {
  const antes = conf({ MARTINA_ABRE: "2999-01-01T11:00:00-03:00" }), despues = conf({ MARTINA_ABRE: "2020-01-01T11:00:00-03:00" });
  assert.deepEqual([antes.a, antes.n, antes.s.length, antes.v, antes.c], [false, 1, 2, "prueba", false]);
  const freno = conf({ MARTINA_ABRE: "2020-01-01T11:00:00-03:00", MARTINA_CANALES: "prueba", MARTINA_VERIFICAR: "prueba" });
  assert.deepEqual([freno.a, freno.v, freno.c], [true, "prueba", false]);
  assert.deepEqual([despues.a, despues.n, despues.s, despues.r, despues.v, despues.c, despues.i], [true, 2, [], "a@x.test", "si", true, ["a@x.test"]]);
  assert.equal(conf({}).a, false);
});
test("el feedback avisa aunque la base no ande, y no acepta uno vacío", async () => {
  const avisos = []; iniciarFeedback({ avisar: async (t, c) => avisos.push([t, c.length]) });
  const r = await anotarFeedback({ tipo: "falla", texto: "me cargó otra fecha", pidio: "una tarea", quien: "Ana", capturas: [{}] }, () => {});
  assert.equal(r.ok, true); assert.equal(avisos[0][1], 1); assert.match(avisos[0][0], /Feedback de Ana.*algo no anduvo/s);
  assert.ok((await anotarFeedback({ tipo: "idea", texto: " " }, () => {})).error);
  assert.match(avisoDeFeedback({ tipo: "bien", texto: "x", origen: "#general" }), /#general/);
});
test("a la hora de abrir se reinicia una sola vez, y espera si está contestando", async () => {
  const { config } = await import("../src/config.mjs"); const { vigilarApertura } = await import("../src/apertura.mjs");
  const antes = config.abreEn; let salio = 0, ocupada = true;
  config.abreEn = Date.now() + 40;
  vigilarApertura({ log: () => {}, ocupada: () => ocupada, salir: () => salio++, cada: 10 });
  await new Promise((ok) => setTimeout(ok, 20)); assert.equal(salio, 0);
  await new Promise((ok) => setTimeout(ok, 80)); assert.equal(salio, 0);
  ocupada = false; await new Promise((ok) => setTimeout(ok, 60)); assert.equal(salio, 1);
  config.abreEn = antes;
});
