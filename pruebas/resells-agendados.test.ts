import test from "node:test";
import assert from "node:assert/strict";
import { mesEnLetras, otroMes, resellsDelMes, resumenResells, textoParaPasar } from "@/lib/resells-agendados";
import { calcularLiquidacion, liquidacionVacia, renglonDe } from "@/lib/honorarios";
import type { Resell } from "@/lib/types";
import { concepto, esquema, estadoDePrueba } from "./estado-liquidacion";

/* Lili (26/10): «a fin de mes saber cuántos resells agendé en el mes, porque es parte del sueldo». La liquidación contaba
   las llamadas con utm_source «Resell» y los resells que entran por «Próximos pasos» no lo traen: octubre daba 0. Ahora la
   cuenta sale de su agenda, por el día de la LLAMADA como su Airtable (ella contaba 18 en octubre; por el día de la reserva
   daban 16), y la usan su panel y la liquidación (lib/resells-agendados.ts). */

const resell = (id: string, r: Partial<Resell> = {}): Resell => ({
  id, sesionId: `cal_${id}`, fechaHora: "2026-10-20T15:00:00.000Z", nombre: `Alumno ${id}`, email: `${id}@x.com`, telefono: "",
  closer: "Mariano Arias", estado: "", cashCollect: null, casoDeExito: false, notas: "", cancelada: false, origen: "calendly",
  creadoEn: "2026-10-01T12:00:00.000Z", actualizadoEn: "2026-10-01T12:00:00.000Z", actualizadoPor: "", ...r,
});

const agenda: Resell[] = [
  resell("a", { agendadoEn: "2026-10-02T14:00:00.000Z" }),
  /* Reservado el 30/09 para una llamada el 3/10 (Bruno Leonel Olea y Juan Vasquez): es de octubre, como en el Airtable. */
  resell("b", { agendadoEn: "2026-09-30T18:00:00.000Z", fechaHora: "2026-10-03T15:00:00.000Z" }),
  /* La llamada del 31/10 a las 22 de Argentina ya es 1/11 en UTC: es de octubre. */
  resell("c", { agendadoEn: "2026-10-25T14:00:00.000Z", fechaHora: "2026-11-01T01:00:00.000Z", closer: "Dante Barbieri", casoDeExito: true }),
  resell("d", { agendadoEn: "2026-10-05T14:00:00.000Z", cancelada: true }),
  /* Del Airtable, sin la reserva: cuenta por el día de la llamada. */
  resell("e", { sesionId: null, origen: "importado", fechaHora: "2026-10-10T15:00:00.000Z", closer: "Martin,Mariano" }),
  resell("f", { sesionId: null, origen: "importado", fechaHora: "2026-09-10T15:00:00.000Z" }),
];

test("los resells del mes: por el día de la llamada en Argentina (como el Airtable), sin los cancelados", () => {
  const oct = resellsDelMes(agenda, "2026-10");
  assert.deepEqual(oct.map((x) => x.resell.id), ["b", "e", "a", "c"]);
  assert.deepEqual(oct.map((x) => x.dia), ["2026-10-03", "2026-10-10", "2026-10-20", "2026-10-31"]);
  assert.deepEqual(oct.map((x) => x.agendado), ["2026-09-30", null, "2026-10-02", "2026-10-25"]);
  assert.deepEqual(resellsDelMes(agenda, "2026-09").map((x) => x.resell.id), ["f"]);
  assert.deepEqual(resellsDelMes(agenda, "2026-11"), []);
  assert.equal(resellsDelMes(undefined, "2026-10").length, 0);
});

test("el resumen por closer y el texto para pasar", () => {
  const oct = resellsDelMes(agenda, "2026-10");
  assert.deepEqual(resumenResells(oct), { total: 4, testimonio: 1, porCloser: [{ closer: "Mariano", n: 2 }, { closer: "Dante", n: 1 }, { closer: "Martin", n: 1 }] });
  const t = textoParaPasar("2026-10", oct);
  assert.match(t, /^Resells agendados en octubre de 2026: 4\n/);
  assert.match(t, /1 de testimonio/);
  assert.match(t, /• Alumno a \(con Mariano, llamada el 20\/10, agendado el 02\/10\)/);
  assert.match(t, /• Alumno e \(con Martin, llamada el 10\/10\)/);
  assert.equal(textoParaPasar("2026-11", []), "Resells agendados en noviembre de 2026: 0");
});

test("los meses", () => {
  assert.equal(otroMes("2026-10", -1), "2026-09");
  assert.equal(otroMes("2026-12", 1), "2027-01");
  assert.equal(otroMes("2026-01", -1), "2025-12");
  assert.equal(mesEnLetras("2026-09"), "septiembre de 2026");
});

test("la liquidación cuenta los resells de la agenda: el mismo número que ve Customer Success", () => {
  const e = estadoDePrueba();
  /* El concepto de Lili, como quedó en producción (supabase/resells-agendado-en.sql): de la agenda y ya no por utm_source. */
  e.honorarios = e.honorarios.map((h) => h.miembroId === "lili"
    ? esquema("lili", [concepto({ id: "c_tramo", tipo: "tramo", nombre: "Llamadas de Resell", monto: 100, cada: 15, base: "resells" })]) : h);
  const sept = Array.from({ length: 16 }, (_, k) => resell(`s${k}`, { fechaHora: `2026-09-${String(k + 1).padStart(2, "0")}T15:00:00.000Z` }));
  e.resells = [...sept, resell("cancelado", { fechaHora: "2026-09-20T15:00:00.000Z", cancelada: true }),
    /* Agendado en septiembre para octubre: cuenta en octubre. */
    resell("oct", { agendadoEn: "2026-09-25T15:00:00.000Z", fechaHora: "2026-10-01T15:00:00.000Z" })];
  const r = calcularLiquidacion(e, "2026-09", liquidacionVacia("2026-09", "2026-10-01T12:00:00.000Z"));
  const l = renglonDe(r, "lili", "c_tramo")!.linea;
  /* 16 en septiembre (el cancelado y el de octubre no) → 1 tramo de 15. */
  assert.equal(l.monto, 100);
  assert.deepEqual(l.desglose!.pasos.map((p) => [p.op, p.valor]), [["base", 16], ["tramos", 15], ["igual", 1], ["por", 100], ["igual", 100]]);
  assert.equal(l.desglose!.pasos[0].texto, "Resells agendados en el mes");
  assert.equal(resellsDelMes(e.resells, "2026-09").length, 16, "el panel de Lili da lo mismo");
});

/* Aldana (30/11): «Lili tiene un bono cada 15 resells agendados. Este mes hizo 18: se le pagan 15 y esos 3 quedan para el mes siguiente». */
const delMes = (mes: string, n: number) => Array.from({ length: n }, (_, k) => resell(`${mes}-${k}`, { fechaHora: `${mes}-${String(k + 1).padStart(2, "0")}T15:00:00.000Z` }));

function conAcumulado(oct: number, nov: number, dic: number) {
  const e = estadoDePrueba();
  e.honorarios = e.honorarios.map((h) => h.miembroId === "lili"
    ? esquema("lili", [concepto({ id: "c_tramo", tipo: "tramo", nombre: "Llamadas de Resell", monto: 100, cada: 15, base: "resells", acumulaDesde: "2026-10" })]) : h);
  e.resells = [...delMes("2026-09", 23), ...delMes("2026-10", oct), ...delMes("2026-11", nov), ...delMes("2026-12", dic)];
  e.liquidaciones = [];
  return e;
}
const renglon = (e: ReturnType<typeof conAcumulado>, mes: string, liq = e.liquidaciones.find((l) => l.periodo === mes) ?? liquidacionVacia(mes, "2026-12-01T12:00:00.000Z")) =>
  renglonDe(calcularLiquidacion(e, mes, liq), "lili", "c_tramo")!.linea;
const cerrar = (e: ReturnType<typeof conAcumulado>, mes: string) => {
  const liq = e.liquidaciones.find((l) => l.periodo === mes) ?? liquidacionVacia(mes, "2026-12-01T12:00:00.000Z");
  e.liquidaciones = [...e.liquidaciones.filter((l) => l.periodo !== mes), { ...liq, estado: "cerrada", resultado: calcularLiquidacion(e, mes, liq), cerradaEn: "2026-12-01T12:00:00.000Z" }];
};

test("lo que sobra de un tramo pasa solo al mes que sigue", () => {
  const e = conAcumulado(21, 11, 0);
  /* El primer mes arranca de cero: los 8 que sobraron en septiembre no entran. */
  const o = renglon(e, "2026-10");
  assert.deepEqual([o.vienen, o.medido, o.monto, o.sobran], [0, 21, 100, 6]);
  const n = renglon(e, "2026-11");
  assert.deepEqual([n.vienen, n.medido, n.monto, n.sobran], [6, 11, 100, 2]);
  assert.match(n.detalle, /11 resells agendados .* \+ 6 que vienen de octubre = 17 · pasan 2 a diciembre/);
  assert.deepEqual(n.desglose!.pasos.map((p) => [p.op, p.valor]), [["base", 11], ["mas", 6], ["igual", 17], ["tramos", 15], ["igual", 1], ["por", 100], ["igual", 100]]);
  assert.equal(renglon(e, "2026-12").vienen, 2);
});

test("cerrar un mes guarda lo que vino y el cierre no cambia la cuenta", () => {
  const e = conAcumulado(21, 11, 14);
  cerrar(e, "2026-10"); cerrar(e, "2026-11");
  assert.deepEqual([renglon(e, "2026-12").vienen, renglon(e, "2026-12").monto, renglon(e, "2026-12").sobran], [2, 100, 1]);
  /* Octubre cambia con noviembre ya cerrado: noviembre sigue con los 6 que tenía. */
  e.resells = [...(e.resells ?? []).filter((r) => r.id !== "2026-10-0")];
  assert.equal(renglon(e, "2026-11").vienen, 6);
  assert.equal(renglon(e, "2026-12").vienen, 2);
});

test("octubre, cerrado antes de que existiera el acumulado, igual pasa los suyos", () => {
  const e = conAcumulado(21, 11, 0);
  cerrar(e, "2026-10");
  for (const l of e.liquidaciones[0].resultado!.personas.find((p) => p.miembroId === "lili")!.lineas) { delete l.vienen; delete l.sobran; }
  assert.equal(renglon(e, "2026-11").vienen, 6);
});

test("lo cargado a mano manda y sigue en el mes que viene; sin la regla, como siempre", () => {
  const e = conAcumulado(21, 11, 0);
  e.liquidaciones = [{ ...liquidacionVacia("2026-11", "2026-12-01T12:00:00.000Z"), entradas: { "lili:c_tramo": { vienen: 7 } } }];
  const n = renglon(e, "2026-11");
  assert.deepEqual([n.vienen, n.sobran, n.monto], [7, 3, 100]);
  assert.equal(renglon(e, "2026-12").vienen, 3);
  const sin = conAcumulado(21, 11, 0);
  for (const h of sin.honorarios) for (const c of h.conceptos) delete c.acumulaDesde;
  assert.deepEqual([renglon(sin, "2026-11").vienen, renglon(sin, "2026-11").monto], [undefined, 0]);
});

test("cambiar cuánto se paga no hace perder lo acumulado", () => {
  const e = conAcumulado(21, 11, 0);
  e.honorarios = e.honorarios.map((h) => h.miembroId === "lili" ? { ...h, conceptos: [
    { ...h.conceptos[0], hasta: "2026-10-31" }, { ...h.conceptos[0], id: "c_v2", versionDe: "c_tramo", desde: "2026-11-01", monto: 120 }] } : h);
  const l = renglonDe(calcularLiquidacion(e, "2026-11", liquidacionVacia("2026-11", "2026-12-01T12:00:00.000Z")), "lili", "c_v2")!.linea;
  assert.deepEqual([l.vienen, l.monto], [6, 120]);
});
