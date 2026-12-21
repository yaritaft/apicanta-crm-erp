import test from "node:test";
import assert from "node:assert/strict";
import {
  FALLAS_QC, MIN_PASOS_ETAPA, PASOS_GUION, agregarPorQue, ajustarPasos, monologosValidos, segundos, aplicarRevision, filtrarFallas, porQueCadaNota, calcularNotas, citaEnTranscripcion, forzarNotasEnInforme, normalizarTexto, notasParaInforme,
  type PasoMarcado,
} from "@/lib/qc/pasos";
import { ESQUEMA_QC, ETAPAS_QC, RESULTADOS_QC, SISTEMA_QC, type EtapaQc } from "@/lib/qc/prompt";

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
  // Presentación tiene 9 pasos de 1: 7 hechos, 1 parcial, 1 no → 10 × 7,5 / 9 = 8,3
  const p = con(todos("hecho"), { pr_ancla: "no", pr_casos: "parcial" });
  assert.equal(calcularNotas(p, [], IDS).etapas.presentacion, 8.3);
});

test("la consecuencia de inacción vale 3 y el seguimiento con día y hora 0,3 (Santi y Mariano, 21/12)", () => {
  // Meta y brecha: visualización 1 + emoción 1 + consecuencia 3 + responsabilidad 1 = 6 puntos
  const sinC = calcularNotas(con(todos("hecho"), { me_consecuencia: "no" }), [], IDS);
  assert.equal(sinC.etapas.meta, 5); // 3 de 6
  assert.equal(sinC.detalle.meta.aplican, 6);
  const sinVis = calcularNotas(con(todos("hecho"), { me_visualizacion: "no", me_emocion: "parcial" }), [], IDS);
  assert.equal(sinVis.etapas.meta, 7.5); // 4,5 de 6
  // Cierre sin venta: pide 1 + opciones 1 + seguimiento 0,3; olvidarse el seguimiento casi no baja
  const noCerro = con(todos("hecho"), { ci_cobro: "no_aplica", ci_bienvenida: "no_aplica", ci_seguimiento: "no" });
  assert.equal(calcularNotas(noCerro, [], IDS).etapas.cierre, 8.7);
  const t = porQueCadaNota(noCerro, [], ETAPAS_QC);
  assert.match(t, /\| Seguimiento con día y hora \(vale 0,3\) \| ✘ 0 de 0,3 \|/);
  assert.match(t, /2 de 2,3 puntos = 8,7\./);
});

test("sin «Quién decide», «Tiempo por semana» ni «Temperatura»; con «Personaliza con lo que dijo»", () => {
  const ids = PASOS_GUION.map((p) => p.id);
  for (const id of ["de_decisor", "de_horas", "pr_temperatura"]) assert.ok(!ids.includes(id), id);
  assert.ok(ids.includes("pr_personaliza"));
  assert.ok(!FALLAS_QC.find((f) => f.id === "tono")!.que.includes("procrastinador,"));
  assert.ok(RESULTADOS_QC.includes("Posible reserva"));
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
  assert.equal(calcularNotas(sinMeta, [], IDS).etapas.meta, 5); // 3 de 6 puntos: la consecuencia vale 3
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
  assert.match(t, /Meta y brecha: 8\.3\/10 \(5 de 6 puntos\)/);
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
  const p = con(todos("hecho"), { ap_marco: "no", ap_ingles: "parcial", de_historia: "no" });
  const r = ajustarPasos(p, true);
  const est = (id: string) => r.find((x) => x.paso === id)?.estado;
  assert.equal(est("ap_marco"), "no_aplica");
  assert.equal(est("ap_ingles"), "parcial");
  assert.equal(est("de_historia"), "no");
  assert.equal(ajustarPasos(p, false).find((x) => x.paso === "ap_marco")?.estado, "no");
});

test("sin visualización, la emoción no se descuenta de nuevo", () => {
  const r = ajustarPasos(con(todos("hecho"), { me_visualizacion: "no", me_emocion: "no" }), false);
  assert.equal(calcularNotas(r, [], IDS).etapas.meta, 8); // 4 de 5 puntos (la consecuencia vale 3)
  const conVis = ajustarPasos(con(todos("hecho"), { me_emocion: "no" }), false);
  assert.equal(calcularNotas(conVis, [], IDS).etapas.meta, 8.3); // 5 de 6
});

test("una falla resta sólo si su cita existe y la revisión no la descartó", () => {
  const f = (cita: string) => ({ tipo: "promesa" as const, etapa: "presentacion" as EtapaQc, minuto: null, cita });
  const lista = [f("A veces sacamos de los ahorros"), f("hasta cierto punto"), f("esto no lo dijo nadie en la llamada")];
  const r = filtrarFallas(lista, [{ indice: 0, confirmada: false, porque: "no promete nada" }, { indice: 1, confirmada: true, porque: "ok" }], TX);
  assert.deepEqual(r.map((x) => x.cita), ["hasta cierto punto"]);
  assert.equal(r[0].porque, "ok");
});

test("«Por qué cada nota» muestra la cuenta, cada paso y la falla, y va después de la tabla de etapas", () => {
  const p = con(todos("hecho"), { de_plata: "no" }).map((x) => (x.paso === "de_plata" ? { ...x, porque: "No preguntó por la plata | ahorros." } : x));
  const t = porQueCadaNota(p, [{ tipo: "tono", etapa: "descubrimiento", minuto: "24:00", cita: "una frase" }], ETAPAS_QC);
  assert.match(t, /\*\*Descubrimiento: 5,6\/10\.\*\* 6 de 7 puntos = 8,6 − 3 por fallas\./);
  assert.match(t, /\| [^|]+ \(Nuevo\) \| ✘ 0 \| No preguntó por la plata \/ ahorros\. \|/);
  assert.match(t, /Falla de tono \(−3\): «una frase» \[24:00\]/);
  for (const d of PASOS_GUION) assert.ok(t.includes(d.titulo));
  const md = agregarPorQue("**Etapas (x)**\n\n| a |\n\n**Lo que tenía que decir**\n\nfin", "PORQUE");
  assert.ok(md.indexOf("| a |") < md.indexOf("PORQUE") && md.indexOf("PORQUE") < md.indexOf("**Lo que tenía"));
});

/* 16/12: tres pasos que el modelo medía mal pasan a una regla fija. */

test("la plata: antes del precio es 1 y después es 0, diga lo que diga el modelo", () => {
  const conPlata = (estado: PasoMarcado["estado"], minuto: string) =>
    todos("hecho").map((x) => (x.paso === "de_plata" ? { ...x, estado, minuto, porque: "no preguntó por ahorros ni tarjeta" } : x));
  const plata = (r: PasoMarcado[]) => r.find((x) => x.paso === "de_plata")!;
  // como Branny: pregunta por los gastos a las 28:21 y el precio llega a las 40:00 → 1, aunque el modelo haya puesto ½
  assert.equal(plata(ajustarPasos(conPlata("parcial", "28:21"), { minutoPrecio: "40:00" })).estado, "hecho");
  // como Hugo: la pregunta llega a las 48:15 y el precio a las 27:19 → 0, aunque el modelo haya puesto 1
  const tarde = plata(ajustarPasos(conPlata("hecho", "48:15"), { minutoPrecio: "27:19" }));
  assert.equal(tarde.estado, "no");
  assert.match(tarde.porque ?? "", /después del precio \(48:15\); el precio llega en el 27:19/);
  assert.equal(plata(ajustarPasos(conPlata("hecho", "1:02:00"), { minutoPrecio: "45:00" })).estado, "no");
  // sin minuto que se pueda leer, o sin precio, queda como la marcó el modelo; un «no» nunca sube
  assert.equal(plata(ajustarPasos(conPlata("parcial", "15:xx"), { minutoPrecio: "40:00" })).estado, "parcial");
  assert.equal(plata(ajustarPasos(conPlata("parcial", "10:00"), {})).estado, "parcial");
  assert.equal(plata(ajustarPasos(conPlata("no", "10:00"), { minutoPrecio: "40:00" })).estado, "no");
});

test("el prospecto habla: sin monólogos 1, con uno ½, con dos o más 0", () => {
  const m = (n: number) => Array.from({ length: n }, (_, i) => ({ minuto: `0${i + 1}:00`, cita: `frase ${i}` }));
  const esc = (n: number) => ajustarPasos(con(todos("hecho"), { de_escucha: "parcial" }), { monologos: m(n) }).find((x) => x.paso === "de_escucha")!;
  assert.equal(esc(0).estado, "hecho");
  assert.equal(esc(1).estado, "parcial");
  assert.equal(esc(2).estado, "no");
  assert.match(esc(3).porque ?? "", /3 monólogos .*\(01:00, 02:00, 03:00\)/);
  // sin la lista (informes viejos), queda lo que marcó el modelo
  assert.equal(ajustarPasos(con(todos("hecho"), { de_escucha: "parcial" }), {}).find((x) => x.paso === "de_escucha")?.estado, "parcial");
});

test("un monólogo cuenta sólo si su cita está y fue antes del precio", () => {
  const lista = [
    { minuto: "05:00", cita: "A veces sacamos de los ahorros" },
    { minuto: "50:00", cita: "hasta cierto punto" },
    { minuto: "06:00", cita: "esto no lo dijo nadie en la llamada" },
  ];
  assert.deepEqual(monologosValidos(lista, TX, "30:00").map((x) => x.minuto), ["05:00"]);
  assert.equal(monologosValidos(lista, TX, null).length, 2);
});

test("segundos lee mm:ss y h:mm:ss y rechaza lo que no es un minuto", () => {
  assert.equal(segundos("28:21"), 1701);
  assert.equal(segundos("01:02:03"), 3723);
  assert.equal(segundos("15:xx"), null);
  assert.equal(segundos(""), null);
  assert.equal(segundos(null), null);
});

test("una etapa con un solo paso evaluable queda sin nota y no entra en el promedio", () => {
  assert.equal(MIN_PASOS_ETAPA, 2);
  // como Roldán: la llamada se cortó y en el cierre sólo queda «pide la decisión»
  const p = con(todos("hecho"), { ci_cobro: "no_aplica", ci_bienvenida: "no_aplica", ci_opciones_escrito: "no_aplica", ci_seguimiento: "no_aplica" });
  const c = calcularNotas(con(p, { de_historia: "no" }), [], IDS);
  assert.equal(c.etapas.cierre, null);
  assert.equal(c.detalle.cierre.pasos, 1);
  assert.equal(c.general, Math.round((50 + 8.6) / 6 * 10) / 10); // promedio de las otras 6
  assert.match(porQueCadaNota(p, [], ETAPAS_QC), /\*\*Cierre y próximo paso: N\/A\.\*\* Sin nota: sólo 1 paso se podía evaluar/);
});

test("el esquema pide el minuto del precio y los monólogos", () => {
  const props = (ESQUEMA_QC as { properties: Record<string, unknown> }).properties;
  assert.ok("minutoPrecio" in props && "monologos" in props);
  assert.match(SISTEMA_QC, /minutoPrecio:/);
  assert.match(SISTEMA_QC, /monologos:/);
});
