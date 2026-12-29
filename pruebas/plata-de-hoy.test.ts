import test from "node:test";
import assert from "node:assert/strict";
import { cajaEsperada } from "@/lib/caja";
import { borradorInicial, datosDelGasto } from "@/lib/carga-gasto";
import { instanteDePlata, sinAdelantarse } from "@/lib/dia-negocio";
import { gastosDeFilas, type FilaMasiva } from "@/lib/gastos-masivos";
import { gastoDelPago } from "@/lib/pagos-liquidacion";
import { construirSemilla } from "@/lib/seed";
import { saldosEsperados } from "@/lib/traspasos";
import type { Arqueo, EstadoApp, Gasto } from "@/lib/types";

/* ==================================================================
   Lo que se carga hoy a la mañana cuenta en la caja en el momento, no desde el mediodía (29/12: un retiro cargado a la madrugada dejó a la cuenta en
   «No da» hasta las 12). Datos inventados.
   ================================================================== */

const MANIANA = new Date("2026-12-29T11:30:00.000Z"); // 08:30 en Argentina
const TARDE = new Date("2026-12-29T20:00:00.000Z"); // 17:00
const MEDIODIA = "2026-12-29T15:00:00.000Z";

const ARQUEO: Arqueo = {
  id: "a0", fecha: "2026-12-28T02:59:59.999Z", total: 1000, creadoEn: "2026-12-28T02:59:59.999Z",
  saldos: [{ procesadorId: "proc_bofa", monto: 1000, moneda: "USD", montoBase: 1000 }],
};
const estado = (gastos: Gasto[] = []): EstadoApp => {
  const s = construirSemilla() as EstadoApp;
  return {
    ...s, gastos, traspasos: [], movimientos: [], devoluciones: [], pagos: [], ventas: [], arqueos: [ARQUEO], ajustes: { ...s.ajustes, monedaBase: "USD", tipoCambio: 1450 },
    procesadores: [{ id: "proc_bofa", nombre: "Bank of America", feeRate: 0, activo: true, automatico: false, moneda: "USD" }] as EstadoApp["procesadores"],
  };
};
const retiro = (fecha: string): Gasto => ({
  id: "gas_r", categoria: "Retiro de beneficios", grupo: "retiro", concepto: "Retiro de beneficios", monto: 700, moneda: "USD", fecha, recurrente: false, creadoEn: fecha,
  extra: { cuentaId: "proc_bofa" },
});

test("la plata de hoy a la mañana queda ahora; a la tarde, y la de otro día, al mediodía", () => {
  assert.equal(instanteDePlata("2026-12-29", MANIANA), MANIANA.toISOString());
  assert.equal(instanteDePlata("2026-12-29", TARDE), MEDIODIA);
  assert.equal(instanteDePlata("2026-12-28", MANIANA), "2026-12-28T15:00:00.000Z");
  /* Una fecha futura de verdad sigue siendo futura. */
  assert.equal(instanteDePlata("2026-12-30", MANIANA), "2026-12-30T15:00:00.000Z");
});

test("el día es el de Argentina: a las 23 y a la 1 de la mañana no se corre", () => {
  const casiMedianoche = new Date("2026-12-29T02:00:00.000Z"); // 23:00 del 28
  assert.equal(instanteDePlata("2026-12-28", casiMedianoche), "2026-12-28T15:00:00.000Z");
  assert.equal(instanteDePlata("2026-12-29", casiMedianoche), MEDIODIA, "mañana es mañana");
  const madrugada = new Date("2026-12-29T03:47:00.000Z"); // 00:47 del 29
  assert.equal(instanteDePlata("2026-12-29", madrugada), madrugada.toISOString());
  assert.equal(sinAdelantarse("no es una fecha", MANIANA), "no es una fecha");
});

test("el retiro cargado a la mañana baja la caja y la cuenta en el momento", () => {
  const ahora = MANIANA.toISOString();
  const e = estado([retiro(instanteDePlata("2026-12-29", MANIANA))]);
  assert.equal(cajaEsperada(e, ARQUEO, ahora).retiros, 700);
  assert.equal(cajaEsperada(e, ARQUEO, ahora).esperado, 300);
  assert.equal(saldosEsperados(e, ARQUEO, ahora).get("proc_bofa")!.esperado, 300);
  /* Como quedaba antes: al mediodía, la caja de la mañana no lo veía. */
  assert.equal(saldosEsperados(estado([retiro(MEDIODIA)]), ARQUEO, ahora).get("proc_bofa")!.esperado, 1000);
});

test("un gasto de hoy, y el que se pagó hoy pero es de otro mes, también", () => {
  const e = estado();
  const b = { ...borradorInicial(e.ajustes), concepto: "Hosting", categoria: "Software", categoriaElegida: true, monto: "50", proveedor: "Proveedor Prueba", cuenta: "Bank of America" };
  const datos = (x: Partial<typeof b>, ahora: Date) => datosDelGasto({ ...b, ...x }, { base: "USD", opciones: [], ahora: ahora.toISOString() });
  assert.equal(datos({ fecha: MEDIODIA }, MANIANA).fecha, MANIANA.toISOString());
  assert.equal(datos({ fecha: MEDIODIA }, TARDE).fecha, MEDIODIA);
  const deOtroMes = datos({ fecha: "2026-11-01T15:00:00.000Z", fechaPago: MEDIODIA }, MANIANA);
  assert.deepEqual([deOtroMes.fecha, deOtroMes.fechaPago], ["2026-11-01T15:00:00.000Z", MANIANA.toISOString()]);
  /* Con una sola fecha no aparece una segunda por haberle movido la hora. */
  assert.equal(datos({ fecha: MEDIODIA }, MANIANA).fechaPago, undefined);
});

test("la carga de varios gastos juntos y el pago de un sueldo siguen la misma regla", () => {
  const e = estado();
  const fila = {
    id: "f1", incluir: true, fecha: "2026-12-29", concepto: "Hosting", proveedor: "Proveedor Prueba", categoria: "Software", monto: "50", moneda: "USD",
    cuenta: "Bank of America", notas: "", ingreso: false, yaCargada: false,
  } as FilaMasiva;
  const [hoy, ayer] = gastosDeFilas([fila, { ...fila, id: "f2", fecha: "2026-12-28" }], e, "lote", MANIANA.toISOString());
  assert.deepEqual([hoy.fecha, ayer.fecha], [MANIANA.toISOString(), "2026-12-28T15:00:00.000Z"]);
  const pago = gastoDelPago(
    e, { id: "liq", periodo: "2026-11", tipoCambio: 1450 }, { miembroId: "eq", nombre: "Ana Prueba", categoriaGasto: "Equipo / Salarios" },
    { dia: "2026-12-29", cuentaId: "proc_bofa", monto: 100 }, "gas_p", MANIANA.toISOString(),
  );
  assert.equal(pago.fecha, MANIANA.toISOString());
});
