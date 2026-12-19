import test from "node:test";
import assert from "node:assert/strict";
import { arqueoVivo, detalleDelArqueo, esperadoDelArqueo } from "@/lib/arqueo";
import { estadoDeLaCaja } from "@/lib/cierre-mes";
import { escribirEnCampo, leerMonto } from "@/lib/monto";
import { movimientosDeCuenta, pistaDe } from "@/lib/por-que-no-da";
import { saldosEsperados } from "@/lib/traspasos";
import type { Arqueo, EstadoApp, Gasto, Traspaso } from "@/lib/types";
import { estadoDeYari } from "./estado-devolucion";

/* ==================================================================
   De dónde sale la diferencia de un arqueo (Aldana, 19/12): «por más que coincida todo lo que esperaba la app con lo que yo estoy poniendo,
   siempre queda diferencia y nunca entiendo de dónde viene».
   ================================================================== */

const r2 = (n: number) => Math.round(n * 100) / 100;
const TC = 1600;
const cuentas = [
  ["banco", "Banco", "USD"], ["pasarela", "Pasarela", "USD"], ["cripto", "Cripto", "USD"], ["pesos", "Caja en pesos", "ARS"], ["efectivo", "Efectivo USD", "USD"],
] as const;
const contar = (id: string, fecha: string, montos: Partial<Record<(typeof cuentas)[number][0], number>>, previo = false): Arqueo => {
  const saldos = cuentas.flatMap(([c, , moneda]) => (montos[c] === undefined ? [] : [{ procesadorId: c, monto: montos[c]!, moneda, montoBase: r2(moneda === "ARS" ? montos[c]! / TC : montos[c]!) }]));
  const total = r2(saldos.reduce((s, x) => s + x.montoBase, 0));
  return { id, fecha, saldos, total, tipoCambio: TC, creadoEn: fecha, ...(previo ? { esperado: total, diferencia: 0 } : {}) } as Arqueo;
};
const gasto = (id: string, fecha: string, monto: number, cuentaId?: string): Gasto => ({
  id, fecha, concepto: `Gasto ${id}`, categoria: "Software", grupo: "operativo", monto, moneda: "USD", recurrente: false, creadoEn: fecha, ...(cuentaId ? { extra: { cuentaId } } : {}),
} as unknown as Gasto);
const A1 = contar("a1", "2026-12-01T03:00:00.000Z", { banco: 1000.45, pasarela: 2000.45, cripto: 300.45, pesos: 1_600_000, efectivo: 500 });
const estado = (o: Partial<EstadoApp> = {}): EstadoApp => {
  const e = estadoDeYari({ arqueos: [A1] });
  return {
    ...e, procesadores: cuentas.map(([id, nombre, moneda]) => ({ id, nombre, moneda, feeRate: 0, activo: true, automatico: false })) as unknown as EstadoApp["procesadores"],
    ventas: [], cuotas: [], pagos: [], gastos: [], devoluciones: [], traspasos: [], ajustes: { ...e.ajustes, tipoCambio: TC, monedaBase: "USD" }, ...o,
  };
};
const F2 = "2026-12-08T03:00:00.000Z";
const suma = (x: ReturnType<typeof esperadoDelArqueo>) => r2(x.porque.partidas.reduce((s, p) => s + p.montoBase, 0) + x.porque.centavos);

test("copiar lo esperado sin centavos en cada cuenta da: los centavos sumados no son una diferencia", () => {
  const x = esperadoDelArqueo(estado(), contar("a2", F2, { banco: 1000, pasarela: 2000, cripto: 300, pesos: 1_600_000, efectivo: 500 }));
  assert.equal(x.diferencia, -1.35, "la cuenta sigue siendo exacta");
  assert.equal(x.porque.da, true);
  assert.equal(x.porque.centavos, -1.35);
  assert.deepEqual(x.porque.partidas, []);
});

test("los centavos no dejan pendiente el paso del arqueo", () => {
  const a2 = contar("a2", F2, { banco: 1000, pasarela: 2000, cripto: 300, pesos: 1_600_000, efectivo: 500 }, true);
  assert.equal(estadoDeLaCaja(estado({ arqueos: [A1, a2] }), Date.parse(F2) + 3600000).alDia, true);
});

test("una cuenta con plata que quedó sin contar se dice por su nombre, y nada más", () => {
  const x = esperadoDelArqueo(estado(), contar("a2", F2, { banco: 1000.45, pasarela: 2000.45, cripto: 300.45, pesos: 1_600_000 }));
  assert.equal(x.diferencia, -500);
  assert.deepEqual(x.porque.partidas.map((p) => [p.tipo, p.cuentaId, p.monto]), [["sin-contar", "efectivo", -500]]);
});

test("cada partida dice cuánto es de cada cosa, y suman la diferencia", () => {
  const e = estado({ gastos: [gasto("g1", "2026-12-03T15:00:00.000Z", 100), gasto("g2", "2026-12-04T15:00:00.000Z", 40, "banco")] });
  const x = esperadoDelArqueo(e, contar("a2", F2, { banco: 900.45, pasarela: 2000, cripto: 300.45, pesos: 1_440_000, efectivo: 500 }));
  const de = (id: string) => x.porque.partidas.find((p) => p.cuentaId === id);
  assert.equal(de("banco")?.monto, -60);
  assert.equal(de("pesos")?.monto, -160_000);
  assert.equal(de("pesos")?.montoBase, -100);
  assert.equal(x.porque.partidas.find((p) => p.tipo === "sin-cuenta")?.monto, 100, "el total resta el gasto y ninguna cuenta lo baja");
  assert.equal(x.porque.partidas.some((p) => p.tipo === "app"), false);
  assert.equal(suma(x), x.diferencia);
});

test("el total puede dar con dos cuentas cruzadas: no da, y la pista dice cuál es la otra", () => {
  const a2 = contar("a2", F2, { banco: 1200.45, pasarela: 1800.45, cripto: 300.45, pesos: 1_600_000, efectivo: 500 });
  const e = estado(), x = esperadoDelArqueo(e, a2);
  assert.equal(x.diferencia, 0);
  assert.equal(x.porque.da, false);
  const pista = pistaDe(e, a2, x, x.porque.partidas.find((p) => p.cuentaId === "banco")!);
  assert.deepEqual(pista, { tipo: "cuenta-cruzada", cuentaId: "pasarela", nombre: "Pasarela" });
});

test("un conteo mal hecho se reconoce en los dos arqueos: el que lo tuvo y el que lo corrigió", () => {
  const a2 = contar("a2", F2, { banco: 6000.45, pasarela: 2000.45, cripto: 300.45, pesos: 1_600_000, efectivo: 500 }, true);
  const a3 = contar("a3", "2026-12-15T03:00:00.000Z", { banco: 1000.45, pasarela: 2000.45, cripto: 300.45, pesos: 1_600_000, efectivo: 500 }, true);
  const e = estado({ arqueos: [A1, a2, a3] });
  const pista = (a: Arqueo) => { const d = detalleDelArqueo(e, a); return pistaDe(e, a, d.calculo, d.calculo.porque.partidas[0], d.vecinos); };
  assert.deepEqual(pista(a2), { tipo: "corrige-siguiente", arqueoId: "a3", fecha: a3.fecha });
  assert.deepEqual(pista(a3), { tipo: "corrige-anterior", arqueoId: "a2", fecha: a2.fecha });
});

test("si hay un movimiento por ese importe justo, se nombra: uno que la app cuenta de más, o uno con fecha de después de contar", () => {
  const e = estado({ gastos: [gasto("rep", "2026-12-03T15:00:00.000Z", 250, "banco"), gasto("tarde", "2026-12-09T15:00:00.000Z", 77, "cripto")] });
  const a2 = contar("a2", F2, { banco: 1000.45, pasarela: 2000.45, cripto: 223.45, pesos: 1_600_000, efectivo: 500 });
  const x = esperadoDelArqueo(e, a2);
  const pista = (id: string) => pistaDe(e, a2, x, x.porque.partidas.find((p) => p.cuentaId === id)!);
  const deMas = pista("banco"), tarde = pista("cripto");
  assert.equal(deMas?.tipo === "de-mas-en-la-app" && deMas.movimiento.id, "rep");
  assert.equal(tarde?.tipo === "despues-del-corte" && tarde.movimiento.id, "tarde");
  const ajuste = { ...gasto("aj", "2026-12-10T15:00:00.000Z", 250, "banco"), extra: { cuentaId: "banco", ajusteDe: "rep" } } as Gasto;
  assert.equal(pistaDe({ ...e, gastos: [...e.gastos, ajuste] }, a2, x, x.porque.partidas.find((p) => p.cuentaId === "banco")!)?.tipo, "ya-ajustado");
});

test("los movimientos de cada cuenta suman lo mismo que «Tendría que haber»", () => {
  const pase = { id: "t1", fecha: "2026-12-03T15:00:00.000Z", origenId: "pesos", destinoId: "banco", montoSale: 160_000, monedaSale: "ARS", montoLlega: 98, monedaLlega: "USD", estado: "confirmado", origen: "manual", creadoEn: F2 } as Traspaso;
  const viaja = { ...pase, id: "t2", origenId: "pasarela", montoSale: 20, monedaSale: "USD", montoLlega: 20, todaviaNoLlego: true } as Traspaso;
  const e = estado({ traspasos: [pase, viaja], gastos: [gasto("g2", "2026-12-04T15:00:00.000Z", 40, "banco"), gasto("g3", "2026-12-04T15:00:00.000Z", 10, "pesos")] });
  const s = saldosEsperados(e, A1, F2);
  for (const [id] of cuentas) {
    const c = s.get(id)!;
    assert.equal(r2(movimientosDeCuenta(e, id, A1.fecha, F2).reduce((a, m) => a + m.efecto, 0)), r2(c.entro + c.pases - c.salio), id);
  }
});

test("el primer arqueo no tiene diferencia que explicar", () => {
  assert.equal(arqueoVivo(estado(), A1).porque.da, true);
});

test("un saldo negativo copiado de la app sigue siendo negativo", () => {
  assert.equal(leerMonto("−$ 797.590,06"), -797590.06);
  for (const t of ["−$ 797.590,06", "-797.590,06", "−US$ 797.590,06"]) assert.equal(escribirEnCampo(t, t.length, { negativos: true, pegado: true }).texto, "-797.590,06", t);
  assert.equal(escribirEnCampo("−$ 797.590,06", 13, { pegado: true }).texto, "797.590,06", "donde no hay negativos, no");
});
