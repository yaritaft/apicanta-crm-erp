/* El manual de Julieta: habilidades que le enseñan (y corren solas) y contexto que no se olvida (Juan, 10/12). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.MARTINA_ENV = "/dev/null";
process.env.MARTINA_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), "martina-prueba-"));
process.env.MARTINA_ENSAYO = "1";
process.env.MARTINA_SOLO = "manu@x.com,yari@x.com";
process.env.ANTHROPIC_API_KEY ||= "sk-prueba";
const { ejecutar } = await import("../src/agente.mjs");
const M = await import("../src/manual.mjs");

const equipoSlack = [
  { id: "U1", nombre: "Yari Taft", mail: "yari@x.com" },
  { id: "U2", nombre: "Manuel Pérez", mail: "manu@x.com" },
  { id: "U3", nombre: "Dante Barbieri", mail: "dante@x.com" },
];
const codigo = new Map(equipoSlack.map((p, i) => [`p${i + 1}`, p.id]));
const ctx = (extra = {}) => ({ base: null, propuestas: [], borrados: [], tablas: new Set(), cambios: [], nombre: "Manuel Pérez", slackId: "U2", mail: "manu@x.com",
  esDirector: true, codigo, equipoSlack, fuente: "privado", ...extra });
const REPORTE = { nombre: "Reporte diario para Yari", instrucciones: "Mirá la agenda de mañana de Yari y armale el resumen con horarios, novedades y lo que necesitamos de él.",
  disparador: "horario", dias: "dom,lun,mar,mie,jue", hora: "19:00", canal: "", para: "p1", modo: "directo" };

test("los días se entienden como los dice la gente", () => {
  assert.equal(M.normalizarDias("hábiles"), "habiles");
  assert.equal(M.normalizarDias("Todos"), "todos");
  assert.equal(M.normalizarDias("lunes, miércoles,viernes"), "lun,mie,vie");
  assert.equal(M.normalizarDias("cuando pinte"), null);
});

test("una habilidad sin hora o sin para quién no se guarda; dirección la guarda y en nivel 1 a Dante queda como borrador", async () => {
  M.usarFilas([]);
  assert.match((await ejecutar("aprender_habilidad", { ...REPORTE, hora: "" }, ctx())).error, /la hora/);
  assert.match((await ejecutar("aprender_habilidad", REPORTE, ctx({ esDirector: false }))).error, /dirección/);
  const ok = await ejecutar("aprender_habilidad", REPORTE, ctx());
  assert.equal(ok.ok, true);
  assert.equal(ok.modo, "directo", "Yari la está probando: puede ir directo");
  const aDante = await ejecutar("aprender_habilidad", { ...REPORTE, nombre: "Aviso a Dante", para: "p3" }, ctx());
  assert.equal(aDante.modo, "revision");
  assert.equal(M.manual().length, 2);
  assert.match(M.manualPara({ esDirector: true }), /Reporte diario para Yari .*sola, dom,lun,mar,mie,jue a las 19:00; .*la próxima: .*, le llega a Yari Taft/);
  assert.equal(M.manualPara({ esDirector: false }), "", "las habilidades y el contexto de dirección no se le muestran a un closer");
});

test("corre a su hora, una sola vez por día, y no los días que no tocan", () => {
  const [h] = M.manual();
  const tocan = (d) => M.habilidadesQueTocan(d).filter((x) => x.id === h.id);
  assert.equal(tocan(new Date("2026-12-10T21:59:00Z")).length, 0, "jueves 18:59");
  assert.equal(tocan(new Date("2026-12-10T22:01:00Z")).length, 1, "jueves 19:01");
  assert.equal(tocan(new Date("2026-12-12T22:01:00Z")).length, 0, "el sábado no toca");
  h.ultimaVez = "2026-12-10T22:01:00Z";
  assert.equal(tocan(new Date("2026-12-10T23:30:00Z")).length, 0, "ya corrió hoy");
  h.ultimaVez = null;
  assert.equal(tocan(new Date("2026-12-11T03:30:00Z")).length, 0, "pasada la medianoche ya es viernes y no toca");
});

test("una corrección queda pegada a la habilidad y cambia la hora", async () => {
  const [h] = M.manual();
  const r = await ejecutar("ajustar_aprendido", { id: h.id, hora: "20:00", correccion: "sin emojis y con la hora primero" }, ctx());
  assert.equal(r.ok, true);
  assert.equal(h.hora, "20:00");
  assert.match(M.manualPara({ esDirector: true }), /corrección .*sin emojis/);
});

test("vigila un canal por nombre y si no hay nada que mandar no manda", async () => {
  M.usarFilas([]);
  await ejecutar("aprender_habilidad", { nombre: "Avisar vacaciones", instrucciones: "Cuando alguien escribe en vacaciones avisame quién y qué días pide.",
    disparador: "canal", dias: "", hora: "", canal: "#Vacaciones", para: "yo", modo: "revision" }, ctx());
  assert.equal(M.vigilantesDe("vacaciones").length, 1);
  const mandados = [];
  const nada = await M.correrHabilidad(M.manual()[0], { correr: async () => "NADA", entregar: async (h, t) => mandados.push(t), disparo: "x" });
  assert.equal(nada, null);
  await M.correrHabilidad(M.manual()[0], { correr: async () => "Dante pidió del 20 al 27", entregar: async (h, t) => mandados.push(t) });
  assert.deepEqual(mandados, ["Dante pidió del 20 al 27"]);
});

test("el contexto de dirección no le llega a un closer; el de todos sí", async () => {
  M.usarFilas([]);
  await ejecutar("anotar_contexto", { nombre: "Objetivo", texto: "Liberarle tiempo a Yari para el contenido.", sobre: "", visibilidad: "todos" }, ctx());
  await ejecutar("anotar_contexto", { nombre: "Cómo trabaja Yari", texto: "Decide rápido con opciones comparadas.", sobre: "p1", visibilidad: "direccion" }, ctx());
  assert.match(M.manualPara({ esDirector: false }), /Liberarle tiempo/);
  assert.doesNotMatch(M.manualPara({ esDirector: false }), /Decide rápido/);
  assert.match(M.manualPara({ esDirector: true }), /Decide rápido/);
});

test("la agenda de la empresa la ve sólo dirección y un closer sólo la suya", async () => {
  assert.match((await ejecutar("ver_agenda", { desde: "2026-12-11", hasta: "2026-12-11", de: "empresa" }, ctx({ esDirector: false }))).error, /sólo dirección/);
  assert.match((await ejecutar("ver_agenda", { desde: "2026-12-11", hasta: "2026-12-11", de: "p1" }, ctx({ esDirector: false, slackId: "U3", mail: "dante@x.com" }))).error, /tu propio calendario/);
});

test("plantillas: sólo dirección, y cambiar exige confirmado", async () => {
  const { ejecutar: ejecutarHerramienta } = await import("../src/agente.mjs");
  const yo = { token: async () => "x" };
  const a = await ejecutarHerramienta("plantillas_contratos", { accion: "listar" }, { base: yo, esDirector: false, tablas: new Set() });
  assert.match(a.error, /dirección/);
  const b = await ejecutarHerramienta("cambiar_plantilla", { accion: "duplicar", id: "abc", nombre: "x", confirmado: false }, { base: yo, esDirector: true, tablas: new Set() });
  assert.match(b.error, /confirmado/);
});
