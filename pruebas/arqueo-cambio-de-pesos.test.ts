import test from "node:test";
import assert from "node:assert/strict";
import { arqueoVivo, esperadoDelArqueo } from "@/lib/arqueo";
import type { Arqueo, EstadoApp, Traspaso } from "@/lib/types";
import { estadoDeYari } from "./estado-devolucion";

/* ==================================================================
   El cambio de los pesos no es plata que falte (Aldana, 07/12).

   «Hice el arqueo y coincidían los saldos al centavo entre las cuentas, sin embargo me marcó que faltaban 6k». Cada cuenta daba en su moneda,
   pero el total en dólares contaba los pesos al cambio del arqueo anterior (1.450 el 01/12) y no veía que el 07/12 valían a 1.600, ni que el
   pase de pesos a dólares se hizo a ~1.710. Ese cambio ahora está dentro del esperado y se dice aparte.
   ================================================================== */

const saldo = (procesadorId: string, monto: number, moneda: "USD" | "ARS", tc = 1) => ({ procesadorId, monto, moneda, montoBase: Math.round((moneda === "ARS" ? monto / tc : monto) * 100) / 100 });
const arqueo = (id: string, fecha: string, tc: number, ars: number, usd: number, previo: boolean): Arqueo => {
  const saldos = [saldo("proc_financiera_ars", ars, "ARS", tc), saldo("proc_financiera_usd", usd, "USD")];
  const total = Math.round(saldos.reduce((s, x) => s + x.montoBase, 0) * 100) / 100;
  return { id, fecha, total, saldos, tipoCambio: tc, creadoEn: fecha, ...(previo ? { esperado: total, diferencia: 0 } : {}) } as Arqueo;
};
/* 36.250.000 pesos a dólares a 1.712,5: llegan US$ 21.168,61. */
const PASE: Traspaso = {
  id: "tra_cambio", fecha: "2026-12-02T15:00:00.000Z", origenId: "proc_financiera_ars", destinoId: "proc_financiera_usd",
  montoSale: 36_250_000, monedaSale: "ARS", montoLlega: 21_167.88, monedaLlega: "USD", estado: "confirmado", origen: "manual", creadoEn: "2026-12-02T15:00:00.000Z",
} as Traspaso;
const A1 = arqueo("a1", "2026-12-01T02:59:59.999Z", 1450, 81_000_000, 4_000, false);

function estado(a2: Arqueo): EstadoApp {
  const e = estadoDeYari({ arqueos: [A1, a2], traspasos: [PASE] });
  const procesadores = [
    { id: "proc_financiera_ars", nombre: "Financiera ARS Juan", feeRate: 0, activo: true, automatico: false, moneda: "ARS" },
    { id: "proc_financiera_usd", nombre: "Financiera USD Juan", feeRate: 0, activo: true, automatico: false, moneda: "USD" },
  ] as EstadoApp["procesadores"];
  return { ...e, procesadores, ventas: [], cuotas: [], pagos: [], gastos: [], devoluciones: [], ajustes: { ...e.ajustes, tipoCambio: 1600, monedaBase: "USD" } };
}

test("si cada cuenta da en su moneda, el arqueo da aunque los pesos valgan menos dólares", () => {
  /* Lo que tiene que haber: 81.000.000 − 36.250.000 pesos y 4.000 + 21.167,88 dólares, contados a 1.600. */
  const a2 = arqueo("a2", "2026-12-07T06:36:19.131Z", 1600, 44_750_000, 25_167.88, false);
  const e = estado(a2);
  const x = esperadoDelArqueo({ ...e, arqueos: [A1] }, a2);
  assert.equal(x.cuentas.length, 2);
  for (const c of x.cuentas) {
    assert.ok(Math.abs((c.esperado ?? NaN) - a2.saldos.find((s) => s.procesadorId === c.procesador.id)!.monto) < 0.005, `${c.procesador.id} da al centavo`);
  }
  /* 81M a 1.450 = 55.862,07; quedan 44,75M a 1.600 = 27.968,75 y el pase trajo 21.167,88: 55.862,07 − 27.968,75 − 21.167,88 = 6.725,44 menos. */
  assert.equal(x.cambioDePesos, -6725.44);
  assert.equal(x.diferencia, 0, "no falta nada");
  assert.ok(Math.abs(x.conciliacion?.sinExplicar ?? 1) < 0.005, "la suma de las cuentas y el total dan lo mismo");
});

test("una falta de verdad en la cuenta en pesos se sigue viendo (no se esconde como cambio)", () => {
  const a2 = arqueo("a2", "2026-12-07T06:36:19.131Z", 1600, 44_750_000 - 1_600_000, 25_167.88, false);
  const x = esperadoDelArqueo({ ...estado(a2), arqueos: [A1] }, a2);
  assert.equal(x.diferencia, -1000, "1.600.000 pesos que faltan son US$ 1.000");
});

test("un arqueo guardado antes del arreglo no se marca como «cambió desde que se guardó» por el cambio de los pesos", () => {
  const base = arqueo("a2", "2026-12-07T06:36:19.131Z", 1600, 44_750_000, 25_167.88, false);
  /* Lo que guardó la app vieja: esperaba sin el cambio y marcaba la falta. */
  const a2 = { ...base, esperado: base.total + 6725.44, diferencia: -6725.44 };
  const v = arqueoVivo(estado(a2), a2);
  assert.equal(v.diferencia, 0);
  assert.equal(v.cambioDePesos, -6725.44);
  assert.equal(v.cambio, false);
});
