import test from "node:test";
import assert from "node:assert/strict";
import {
  PASOS_GUION, agregarPorQue, ajustarPasos, aplicarRevision, filtrarFallas, porQueCadaNota, calcularNotas, citaEnTranscripcion, forzarNotasEnInforme, normalizarTexto, notasParaInforme,
  type PasoMarcado,
} from "@/lib/qc/pasos";
import { ESQUEMA_QC, ETAPAS_QC, SISTEMA_QC, type EtapaQc } from "@/lib/qc/prompt";

/* QC de llamadas (11/12): la nota sale de los pasos del guion marcados, no de una opinión del modelo, y una revisión rescata los
   pasos que la primera pasada no vio porque Fathom puso la pregunta del closer en boca del prospecto. */

const IDS = ETAPAS_QC.map((e) => e.id);
const todos = (estado: PasoMarcado["estado"]): PasoMarcado[] =>
  PASOS_GUION.map((p) => ({ paso: p.id, estado, minuto: null, cita: null, porque: null }));
const con = (base: PasoMarcado[], cambios: Record<string, PasoMarcado["estado"]>): PasoMarcado[] =>
  base.map((p) => (cambios[p.paso] ? { ...p, estado: cambios[p.paso] } : p));

test("todos los pasos hechos dan 10 en cada etapa y 10 de general", () => {
  const c = calcularNotas(todos("hecho"), [], IDS);
  for (const e of IDS) assert.equal(c.etapas[e], 10);
  assert.equal(c.general, 10);
});

test("la nota de la etapa es la proporción de pasos: un parcial vale medio", () => {
  // Meta y brecha tiene 4 pasos: 2 hechos, 1 parcial, 1 no → 10 × 2,5 / 4 = 6,3
  const p = con(todos("hecho"), { me_visualizacion: "no", me_emocion: "parcial" });
  assert.equal(calcularNotas(p, [], IDS).etapas.meta, 6.3);
});

test("no_aplica no cuenta: un cierre con compra se mide sólo con sus pasos", () => {
  const p = con(todos("hecho"), { ci_opciones_escrito: "no_aplica", ci_seguimiento: "no_aplica" });
  assert.equal(calcularNotas(p, [], IDS).etapas.cierre, 10);
  assert.equal(calcularNotas(p, [], IDS).detalle.cierre.aplican, 3);
});

test("una etapa sin pasos que apliquen queda N/A y no baja la general", () => {
  const p = con(todos("hecho"), { ob_bajar: "no_aplica", ob_aclarar: "no_aplica", ob_aislar: "no_aplica", ob_resolver: "no_aplica" });
  const c = calcularNotas(p, [], IDS);
  assert.equal(c.etapas.objeciones, null);
  assert.equal(c.general, 10);
});

test("la general es el promedio de las etapas con nota, no una opinión aparte", () => {
  const p = con(todos("hecho"), Object.fromEntries(PASOS_GUION.filter((x) => x.etapa === "apertura").map((x) => [x.id, "no" as const])));
  const c = calcularNotas(p, [], IDS);
  assert.equal(c.etapas.apertura, 1); // mínimo 1
  assert.equal(c.general, Math.round(((1 + 10 * 6) / 7) * 10) / 10);
});

test("un paso que el modelo no marcó cuenta como no", () => {
  const sinMeta = todos("hecho").filter((p) => p.paso !== "me_consecuencia");
  assert.equal(calcularNotas(sinMeta, [], IDS).etapas.meta, 7.5);
});

test("las fallas restan una vez por tipo en su etapa (un error, un castigo)", () => {
  const f = [
    { tipo: "promesa" as const, etapa: "objeciones" as EtapaQc, minuto: "67:00", cita: "Igual son dos meses" },
    { tipo: "promesa" as const, etapa: "objeciones" as EtapaQc, minuto: "73:39", cita: "No hay chance de no lo ganes" },
    { tipo: "tono" as const, etapa: "objeciones" as EtapaQc, minuto: "68:40", cita: "comiendo arroz" },
  ];
  const c = calcularNotas(todos("hecho"), f, IDS);
  assert.equal(c.etapas.objeciones, 5); // 10 − 2 (promesa, una vez) − 3 (tono)
  assert.equal(c.etapas.presentacion, 10);
});

/* Un caso real (11/12): «hoy en día ustedes llegan a cubrir bien los gastos, ¿no?» quedó en el turno del prospecto. */
const TX = [
  "28:21 Prospecto Uno: Bueno, y es muy alta la presión ¿no? Porque, o sea, hoy en día ustedes llegan a cubrir bien los gastos, ¿no?",
  "28:27 Closer Uno: Sí, hasta cierto punto. A veces sacamos de los ahorros, pero tampoco es que nos excedamos.",
].join("\n");

test("la revisión sube un paso si trae una cita que está en la transcripción, aunque Fathom la haya puesto en el otro turno", () => {
  const p = con(todos("hecho"), { de_plata: "no" });
  const rev: PasoMarcado[] = [{ paso: "de_plata", estado: "hecho", minuto: "28:21", cita: "hoy en día ustedes llegan a cubrir bien los gastos, ¿no?", porque: null }];
  const r = aplicarRevision(p, rev, TX);
  assert.equal(r.find((x) => x.paso === "de_plata")?.estado, "hecho");
  assert.equal(r.find((x) => x.paso === "de_plata")?.revisado, true);
});

test("la revisión no sube un paso con una cita inventada", () => {
  const p = con(todos("hecho"), { de_plata: "no" });
  const rev: PasoMarcado[] = [{ paso: "de_plata", estado: "hecho", minuto: "28:21", cita: "¿con cuánto ahorro contás para invertir?", porque: null }];
  assert.equal(aplicarRevision(p, rev, TX).find((x) => x.paso === "de_plata")?.estado, "no");
});

test("la revisión nunca baja un paso", () => {
  const p = todos("hecho");
  const rev: PasoMarcado[] = [{ paso: "de_plata", estado: "no", minuto: null, cita: null, porque: "no está" }];
  assert.equal(aplicarRevision(p, rev, TX).find((x) => x.paso === "de_plata")?.estado, "hecho");
});

test("la cita se compara sin acentos ni signos, y una larga con 6 palabras seguidas", () => {
  const tx = normalizarTexto(TX);
  assert.ok(citaEnTranscripcion("«A veces sacamos de los ahorros»", tx));
  assert.ok(citaEnTranscripcion("hasta cierto punto a veces sacamos de los ahorros y algo más que no está", tx));
  assert.ok(citaEnTranscripcion("sacamos", tx)); // literal, aunque sea corta
  assert.ok(!citaEnTranscripcion("nunca dijo esto en la llamada", tx));
  assert.ok(!citaEnTranscripcion(null, tx));
});

test("el informe queda con las notas calculadas aunque el modelo haya puesto otras", () => {
  const md = [
    "**Línea de tiempo**", "", "| Etapa | Minutos | Duración |", "|---|---|---|", "| Apertura y marco | 00:02-05:35 | 5 min |", "",
    "**Etapas (contra el guion de Apicanta)**", "", "| Etapa | Nota | Evidencia |", "|---|---|---|",
    "| Apertura y marco | 6/10 | «cita» [03:55] |", "| Objeciones | N/A — sin objeciones | nada |", "",
    "**Lo que tenía que decir**", "", "## Nota general de la llamada: 6/10", "Texto.",
  ].join("\n");
  const notas = { etapas: Object.fromEntries(IDS.map((e) => [e, 7.5])) as Record<EtapaQc, number | null>, general: 8.2 };
  notas.etapas.objeciones = null;
  const out = forzarNotasEnInforme(md, notas, ETAPAS_QC);
  assert.match(out, /\| Apertura y marco \| 7\.5\/10 \| «cita» \[03:55\] \|/);
  assert.match(out, /\| Objeciones \| N\/A \| nada \|/);
  assert.match(out, /## Nota general de la llamada: 8\.2\/10/);
  assert.match(out, /\| Apertura y marco \| 00:02-05:35 \| 5 min \|/, "la línea de tiempo no se toca");
});

test("el bloque para el informe trae la nota, la cuenta y cada paso con su cita", () => {
  const p = con(todos("hecho"), { me_visualizacion: "no" }).map((x) => (x.paso === "de_plata" ? { ...x, cita: "A veces sacamos", minuto: "28:27" } : x));
  const t = notasParaInforme(p, [], ETAPAS_QC);
  assert.match(t, /Meta y brecha: 7\.5\/10 \(3 de 4 pasos\)/);
  assert.match(t, /Con qué plata cuenta: hecho «A veces sacamos» \[28:27\]/);
});

test("el esquema ya no le pide notas al modelo y el prompt trae todos los pasos", () => {
  const props = (ESQUEMA_QC as { properties: Record<string, unknown> }).properties;
  assert.ok(!("notaGeneral" in props));
  assert.ok("pasos" in props && "fallas" in props);
  const etapa = ((props.etapas as { items: { properties: Record<string, unknown> } }).items).properties;
  assert.ok(!("nota" in etapa));
  for (const p of PASOS_GUION) assert.ok(SISTEMA_QC.includes(p.id), `falta ${p.id} en el prompt`);
});

test("si la grabación arranca empezada, la apertura que no se ve no descuenta; lo demás sí", () => {
  const p = con(todos("hecho"), { ap_marco: "no", ap_ingles: "parcial", de_decisor: "no" });
  const r = ajustarPasos(p, true);
  const est = (id: string) => r.find((x) => x.paso === id)?.estado;
  assert.equal(est("ap_marco"), "no_aplica");
  assert.equal(est("ap_ingles"), "parcial");
  assert.equal(est("de_decisor"), "no");
  assert.equal(ajustarPasos(p, false).find((x) => x.paso === "ap_marco")?.estado, "no");
});

test("sin visualización, la emoción no se descuenta de nuevo", () => {
  const r = ajustarPasos(con(todos("hecho"), { me_visualizacion: "no", me_emocion: "no" }), false);
  assert.equal(calcularNotas(r, [], IDS).etapas.meta, 6.7); // 2 de 3
  const conVis = ajustarPasos(con(todos("hecho"), { me_emocion: "no" }), false);
  assert.equal(calcularNotas(conVis, [], IDS).etapas.meta, 7.5);
});

test("una falla resta sólo si su cita existe y la revisión no la descartó", () => {
  const f = (cita: string) => ({ tipo: "promesa" as const, etapa: "presentacion" as EtapaQc, minuto: null, cita });
  const lista = [f("A veces sacamos de los ahorros"), f("hasta cierto punto"), f("esto no lo dijo nadie en la llamada")];
  const r = filtrarFallas(lista, [{ indice: 0, confirmada: false, porque: "no promete nada" }, { indice: 1, confirmada: true, porque: "ok" }], TX);
  assert.deepEqual(r.map((x) => x.cita), ["hasta cierto punto"]);
  assert.equal(r[0].porque, "ok");
});

test("«Por qué cada nota» muestra la cuenta, cada paso y la falla, y va después de la tabla de etapas", () => {
  const p = con(todos("hecho"), { de_decisor: "no" }).map((x) => (x.paso === "de_decisor" ? { ...x, porque: "No preguntó si decide | solo." } : x));
  const t = porQueCadaNota(p, [{ tipo: "tono", etapa: "descubrimiento", minuto: "24:00", cita: "una frase" }], ETAPAS_QC);
  assert.match(t, /\*\*Descubrimiento: 5,9\/10\.\*\* 8 de 9 pasos = 8,9 − 3 por fallas\./);
  assert.match(t, /\| Quién decide \(Nuevo\) \| ✘ 0 \| No preguntó si decide \/ solo\. \|/);
  assert.match(t, /Falla de tono \(−3\): «una frase» \[24:00\]/);
  for (const d of PASOS_GUION) assert.ok(t.includes(d.titulo));
  const md = agregarPorQue("**Etapas (x)**\n\n| a |\n\n**Lo que tenía que decir**\n\nfin", "PORQUE");
  assert.ok(md.indexOf("| a |") < md.indexOf("PORQUE") && md.indexOf("PORQUE") < md.indexOf("**Lo que tenía"));
});
