import test from "node:test";
import assert from "node:assert/strict";
import { ajusteDeLoCargadoDespues, anotarEnElConteo, cargadosDespuesDeContar } from "@/lib/cargado-despues-de-contar";
import { saldosEsperados } from "@/lib/traspasos";
import { esperadoDelArqueo } from "@/lib/arqueo";
import type { Arqueo, EstadoApp, Gasto } from "@/lib/types";
import { estadoDeYari } from "./estado-devolucion";

/* ==================================================================
   Lo que se carga después de contar la cuenta, con fecha de antes (Aldana, 11/12).

   «Pago a Daniel (Setter) del 4/11: ya está cargado por 601,56 pero el saldo no lo descontó». Se cargó el 14/11 con fecha 4/11; el arqueo del
   8/11 ya había contado la Financiera USD y lo esperado parte de ese conteo: ningún saldo lo bajaba. Ahora aparece para decidir, y el ajuste
   lo baja desde hoy sin tocar el estado de resultados. Y un ingreso en una cuenta en pesos sube el saldo (antes lo bajaba).
   ================================================================== */

const DESDE = "2026-01-01T00:00:00.000Z";
const AHORA = "2026-12-11T16:00:00.000Z";

const arqueo = (id: string, fecha: string, creadoEn: string, usd: number, ars: number): Arqueo => ({
  id, fecha, creadoEn, tipoCambio: 1600, total: usd + ars / 1600 + 1000,
  saldos: [
    { procesadorId: "proc_financiera_usd", monto: usd, moneda: "USD", montoBase: usd },
    { procesadorId: "proc_financiera_ars", monto: ars, moneda: "ARS", montoBase: ars / 1600 },
    { procesadorId: "proc_mercury", monto: 1000, moneda: "USD", montoBase: 1000 },
  ],
}) as Arqueo;

const gasto = (id: string, cuentaId: string, monto: number, fecha: string, creadoEn: string, extra: Record<string, unknown> = {}): Gasto => ({
  id, categoria: "Setters", grupo: "directo", concepto: `Pago ${id}`, monto, moneda: "USD", fecha, recurrente: false, creadoEn,
  extra: { cuentaId, ...extra },
});

function estado(gastos: Gasto[], arqueos: Arqueo[] = [arqueo("a1", "2026-11-09T02:59:59.999Z", "2026-11-09T03:30:00.000Z", 24_000, 45_000_000)]): EstadoApp {
  const e = estadoDeYari({ arqueos });
  const procesadores = [
    { id: "proc_financiera_ars", nombre: "Financiera ARS Juan", feeRate: 0, activo: true, automatico: false, moneda: "ARS" },
    { id: "proc_financiera_usd", nombre: "Financiera USD Juan", feeRate: 0, activo: true, automatico: false, moneda: "USD" },
    { id: "proc_mercury", nombre: "ACH-WIRE Mercury", feeRate: 0, activo: true, automatico: true },
  ] as EstadoApp["procesadores"];
  return { ...e, procesadores, ventas: [], cuotas: [], pagos: [], gastos, devoluciones: [], traspasos: [], ajustes: { ...e.ajustes, tipoCambio: 1600, monedaBase: "USD" } };
}

const DANIEL = gasto("daniel", "proc_financiera_usd", 601.56, "2026-11-04T15:00:00.000Z", "2026-11-14T04:49:04.407Z");

test("el pago cargado el 14/11 con fecha 4/11 no lo baja ningún saldo, y aparece para decidir", () => {
  const e = estado([DANIEL]);
  const s = saldosEsperados(e, e.arqueos[0], AHORA).get("proc_financiera_usd")!;
  assert.equal(s.esperado, 24_000, "el saldo esperado no lo ve: es lo que pasó");
  const xs = cargadosDespuesDeContar(e, AHORA, DESDE);
  assert.equal(xs.length, 1);
  assert.equal(xs[0].id, "daniel");
  assert.equal(xs[0].efecto, -601.56);
  assert.equal(xs[0].arqueoId, "a1");
  assert.equal(xs[0].cuenta, "Financiera USD Juan");
});

test("«Descontarlo hoy» lo baja de la cuenta desde hoy, sólo en la caja, y deja de preguntarse", () => {
  const e = estado([DANIEL]);
  const [c] = cargadosDespuesDeContar(e, AHORA, DESDE);
  const ajuste = { ...ajusteDeLoCargadoDespues(c, { base: "USD", tipoCambio: 1600, ahora: AHORA }), id: "aj" } as Gasto;
  assert.equal(ajuste.grupo, "caja", "no toca el estado de resultados");
  assert.equal(ajuste.monto, 601.56);
  assert.equal(ajuste.extra.ajusteDe, "daniel");
  const despues = { ...e, gastos: [DANIEL, ajuste] };
  assert.equal(saldosEsperados(despues, e.arqueos[0], "2026-12-11T17:00:00.000Z").get("proc_financiera_usd")!.esperado, 23_398.44);
  assert.equal(cargadosDespuesDeContar(despues, AHORA, DESDE).length, 0);
});

test("«Ya estaba en el conteo» queda en el arqueo y no se vuelve a preguntar", () => {
  const e = estado([DANIEL]);
  const [c] = cargadosDespuesDeContar(e, AHORA, DESDE);
  const a = anotarEnElConteo(e.arqueos[0], c.id, "Aldana", AHORA);
  assert.equal(a.revisados?.daniel?.decision, "en-el-conteo");
  assert.equal(cargadosDespuesDeContar({ ...e, arqueos: [a] }, AHORA, DESDE).length, 0);
});

test("lo cargado antes de guardar el arqueo, lo de las cuentas que se leen solas y lo anterior al control no se pregunta", () => {
  const antes = gasto("antes", "proc_financiera_usd", 100, "2026-11-04T15:00:00.000Z", "2026-11-05T10:00:00.000Z");
  const mercury = gasto("mercury", "proc_mercury", 100, "2026-11-04T15:00:00.000Z", "2026-11-14T10:00:00.000Z");
  const despuesDelConteo = gasto("despues", "proc_financiera_usd", 100, "2026-11-10T15:00:00.000Z", "2026-11-14T10:00:00.000Z");
  const e = estado([antes, mercury, despuesDelConteo]);
  assert.deepEqual(cargadosDespuesDeContar(e, AHORA, DESDE), []);
  /* Por defecto, lo cargado hasta el 11/12 ya quedó conciliado con el portal. */
  assert.deepEqual(cargadosDespuesDeContar(estado([DANIEL]), AHORA), []);
});

test("un cobro a la Financiera ARS cargado tarde se suma hoy en pesos, sin la comisión", () => {
  const e = estado([], [arqueo("a1", "2026-12-07T06:36:19.131Z", "2026-12-07T06:40:00.000Z", 24_373, 45_757_034)]);
  const pago = { id: "pag1", cuotaId: "c1", procesadorId: "proc_financiera_ars", fecha: "2026-12-05T15:00:00.000Z", monto: 100, feeMonto: 6, montoArs: 160_000, tipoCambio: 1600, creadoEn: "2026-12-12T10:00:00.000Z" };
  const x = { ...e, pagos: [pago] } as unknown as EstadoApp;
  const [c] = cargadosDespuesDeContar(x, "2026-12-12T12:00:00.000Z", DESDE);
  assert.equal(c.tipo, "cobro");
  assert.equal(c.efecto, 150_400, "160.000 pesos menos los 9.600 de la comisión");
  const ajuste = { ...ajusteDeLoCargadoDespues(c, { base: "USD", tipoCambio: 1600, ahora: "2026-12-12T12:00:00.000Z" }), id: "aj" } as Gasto;
  assert.equal(ajuste.monto, -94, "entra plata: va como lo que volvió");
  assert.equal(ajuste.extra.ingreso, true);
  const s = saldosEsperados({ ...x, gastos: [ajuste] }, x.arqueos[0], "2026-12-12T13:00:00.000Z").get("proc_financiera_ars")!;
  assert.equal(s.esperado, 45_757_034 + 160_000 * 0 + 150_400, "el cobro (anterior al conteo) no entra; el ajuste de hoy suma 150.400");
});

test("un ingreso en una cuenta en pesos sube el saldo (antes lo bajaba) y el arqueo lo ve igual", () => {
  const a1 = arqueo("a1", "2026-12-07T06:36:19.131Z", "2026-12-07T06:40:00.000Z", 24_373, 44_749_252.67);
  /* Diferencia de comisión a favor (13 % vs 13,5 %): $ 22.353,75 que la financiera no cobró. */
  const ingreso = gasto("ing", "proc_financiera_ars", -13.97, "2026-11-30T15:00:00.000Z", "2026-12-11T16:00:00.000Z",
    { montoOriginal: 22_353.75, monedaOriginal: "ARS", tipoCambio: 1600, ingreso: true });
  ingreso.fechaPago = "2026-12-11T16:00:00.000Z";
  ingreso.grupo = "directo";
  const e = estado([ingreso], [a1]);
  const s = saldosEsperados(e, a1, "2026-12-11T17:00:00.000Z").get("proc_financiera_ars")!;
  assert.equal(s.esperado, 44_771_606.42);
  /* Un arqueo contado justo con ese saldo da cero, sin «cambio» de más. */
  const a2 = arqueo("a2", "2026-12-11T17:00:00.000Z", "2026-12-11T17:00:00.000Z", 24_373, 44_771_606.42);
  const x = esperadoDelArqueo({ ...e, arqueos: [a1] }, a2);
  assert.ok(Math.abs(x.diferencia ?? 1) < 0.01, `diferencia ${x.diferencia}`);
  assert.ok(Math.abs(x.conciliacion?.sinExplicar ?? 1) < 0.01, `sin explicar ${x.conciliacion?.sinExplicar}`);
});
