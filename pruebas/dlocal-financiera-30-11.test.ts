import test from "node:test";
import assert from "node:assert/strict";
import type { Arqueo, EstadoApp, Gasto, Pago, Procesador } from "../src/lib/types";
import { construirSemilla } from "../src/lib/seed";
import { saldosEsperados } from "../src/lib/traspasos";
import { saldosPorCuenta } from "../src/lib/saldos-vista";
import { esperadoDelArqueo } from "../src/lib/arqueo";
import { topeDeCuentas } from "../src/lib/tope-cuentas";
import { cajaEsperada } from "../src/lib/caja";
import { calcularPyL } from "../src/lib/finanzas";
import { cuentasConSaldo, deLaUnificada, enSuCuenta, saldosUnificados, UNIFICADAS } from "../src/lib/cuenta-unificada";
import { borradorDesdeElBanco } from "../src/lib/movimientos-del-banco";
import { categoriaDe, fueraDelResultado } from "../src/lib/gastos";

/* Aldana (30/11): dLocal en pesos adentro de Financiera ARS Juan y el resto adentro de Financiera USD Juan, como en el portal de la financiera
   (lib/cuenta-unificada.ts). Y la plata de una disputa ganada, sólo en la caja. Nombres y montos de ejemplo. */

const proc = (id: string, nombre: string, extra: Partial<Procesador> = {}): Procesador => ({ id, nombre, feeRate: 0, activo: true, automatico: false, ...extra });
const ARQUEO = "2026-11-23T02:59:59.999Z", AHORA = "2026-11-30T20:00:00.000Z";
const PROCS = [
  proc("proc_financiera_ars", "Financiera ARS Juan", { moneda: "ARS" }), proc("proc_financiera_usd", "Financiera USD Juan"),
  proc("proc_dlocal", "Dlocal", { automatico: true, proveedor: "dlocal" }), proc("proc_mercury", "ACH-WIRE Mercury"),
];
const arqueo = (fecha = ARQUEO): Arqueo => ({
  id: "a1", fecha, total: 100000, tipoCambio: 1600, creadoEn: fecha,
  saldos: [
    { procesadorId: "proc_financiera_ars", monto: 16_000_000, moneda: "ARS", montoBase: 10000 },
    { procesadorId: "proc_financiera_usd", monto: 40000, moneda: "USD", montoBase: 40000 },
    { procesadorId: "proc_mercury", monto: 20000, moneda: "USD", montoBase: 20000 },
    { procesadorId: "proc_dlocal", monto: 30000, moneda: "USD", montoBase: 30000, detalle: [
      { moneda: "ARS", monto: 32_000_000, tipoCambio: 1600, montoBase: 20000 }, { moneda: "MXN", monto: 148240, tipoCambio: 18.53, montoBase: 8000 },
      { moneda: "PEN", monto: 6820, tipoCambio: 3.41, montoBase: 2000 } ] },
  ],
} as Arqueo);
const pago = (id: string, procesadorId: string, monto: number, fecha: string, extra: Partial<Pago> = {}): Pago => ({
  id, cuotaId: `c_${id}`, procesadorId, monto, moneda: "USD", feeRate: 0, feeMonto: 0, fecha, creadoEn: fecha, ...extra,
});
const gasto = (id: string, monto: number, cuenta: string, extra: Partial<Gasto> = {}): Gasto => ({
  id, categoria: "Software", grupo: "operativo", concepto: id, monto, moneda: "USD", fecha: "2026-11-29T15:00:00.000Z", recurrente: false,
  creadoEn: "2026-11-29T15:00:00.000Z", extra: { cuenta }, ...extra,
});
/* El del 30/11 de verdad: US$ 1.400, 13% de comisión, 2.352.000 pesos. La financiera tiene 2.046.240 por acreditar. */
const ENPESOS = pago("p1", "proc_dlocal", 1400, "2026-11-30T16:01:00.000Z", { feeMonto: 182, monedaLocal: "ARS", montoLocal: 2_352_000, montoArs: 2_352_000, tipoCambio: 1680 });
const ENMXN = pago("p2", "proc_dlocal", 1000, "2026-11-28T16:00:00.000Z", { feeMonto: 130, monedaLocal: "MXN", montoLocal: 18500, tipoCambio: 18.5 });

function estado(cambios: Partial<EstadoApp> = {}): EstadoApp {
  const s = construirSemilla() as EstadoApp;
  return { ...s, procesadores: PROCS, ventas: [], cuotas: [], movimientos: [], devoluciones: [], pagos: [], gastos: [], traspasos: [],
    ajustes: { ...s.ajustes, monedaBase: "USD", tipoCambio: 1600 }, arqueos: [arqueo()], ...cambios } as unknown as EstadoApp;
}
const de = (e: EstadoApp, ahora = AHORA) => saldosEsperados(e, e.arqueos[0], ahora);

test("lo cobrado por dLocal en pesos está en Financiera ARS Juan, en pesos y neto de su comisión; el resto, en Financiera USD Juan", () => {
  const s = de(estado({ pagos: [ENPESOS, ENMXN] }));
  assert.equal(s.get("proc_financiera_ars")!.entro, 2_046_240, "lo mismo que el portal muestra por acreditar");
  assert.equal(s.get("proc_financiera_ars")!.esperado, 16_000_000 + 32_000_000 + 2_046_240);
  assert.equal(s.get("proc_financiera_usd")!.esperado, 40000 + 8000 + 2000 + 870);
  assert.equal(s.has("proc_dlocal"), false, "dLocal ya no es una cuenta con saldo");
});

test("un retiro sale de una sola cuenta aunque parte de la plata haya entrado por dLocal", () => {
  const s = de(estado({ pagos: [ENMXN], gastos: [gasto("retiro", 48000, "Financiera USD Juan", { grupo: "retiro", categoria: "Retiro de beneficios" })] }));
  assert.equal(s.get("proc_financiera_usd")!.esperado, 2870);
});

test("un gasto, un movimiento o una devolución que quedó en dLocal sale de donde está la plata", () => {
  const e = estado({
    pagos: [ENPESOS, ENMXN],
    cuotas: [{ id: "c_p1", ventaId: "v1" }, { id: "c_p2", ventaId: "v2" }] as unknown as EstadoApp["cuotas"],
    gastos: [gasto("g", 100, "Dlocal"), gasto("g2", 10, "Dlocal", { extra: { cuenta: "Dlocal", montoOriginal: 16000, monedaOriginal: "ARS", tipoCambio: 1600 } })],
    traspasos: [{ id: "t", origenId: "proc_dlocal", destinoId: "proc_mercury", montoSale: 500, monedaSale: "USD", montoLlega: 500, monedaLlega: "USD", fecha: "2026-11-29T15:00:00.000Z", estado: "confirmado", origen: "manual", llegadaRef: "x" }] as unknown as EstadoApp["traspasos"],
    devoluciones: [{ id: "d1", ventaId: "v1", monto: 100, fecha: "2026-11-30T17:00:00.000Z", procesadorId: "proc_dlocal", estado: "confirmada" }, { id: "d2", ventaId: "v2", monto: 50, fecha: "2026-11-30T17:00:00.000Z", procesadorId: "proc_dlocal", estado: "confirmada" }] as unknown as EstadoApp["devoluciones"],
  });
  const s = de(e);
  assert.equal(s.get("proc_financiera_usd")!.salio, 150, "el gasto en dólares y la devolución de quien pagó en pesos mexicanos");
  assert.equal(s.get("proc_financiera_usd")!.pases, -500);
  assert.equal(s.get("proc_financiera_ars")!.salio, 16000 + 168000, "el gasto en pesos y la devolución al cambio con que pagó");
});

test("no se toca ningún dato y el total es el mismo: la Caja, el resultado y lo que suman las cuentas", () => {
  const e = estado({ pagos: [ENPESOS, ENMXN] });
  const antes = JSON.stringify(e);
  const v = saldosPorCuenta(e, [], AHORA);
  esperadoDelArqueo(e, { fecha: AHORA, saldos: [], total: 0 });
  assert.equal(JSON.stringify(e), antes);
  assert.equal(v.cuentas.concat(v.aparte).some((c) => c.cuentaId === "proc_dlocal"), false);
  /* 100.000 del arqueo + 870 en dólares + los pesos al cambio de Ajustes. */
  assert.equal(v.total, Math.round((100000 + 870 + 2_046_240 / 1600) * 100) / 100);
  const usd = v.cuentas.find((c) => c.cuentaId === "proc_financiera_usd")!, ars = v.cuentas.find((c) => c.cuentaId === "proc_financiera_ars")!;
  assert.deepEqual([usd.incluye!.nombre, usd.incluye!.monto, ars.incluye!.monto], ["Dlocal", 10870, 34_046_240]);
});

test("el arqueo: dLocal no se cuenta aparte, la cuenta con el saldo del portal da y todo está explicado", () => {
  const e = estado({ pagos: [ENPESOS, ENMXN] });
  const saldos = [
    { procesadorId: "proc_financiera_ars", monto: 50_046_240, moneda: "ARS" as const, montoBase: 31278.9 },
    { procesadorId: "proc_financiera_usd", monto: 50870, moneda: "USD" as const, montoBase: 50870 },
    { procesadorId: "proc_mercury", monto: 20000, moneda: "USD" as const, montoBase: 20000 },
  ];
  const total = saldos.reduce((a, s) => a + s.montoBase, 0);
  const x = esperadoDelArqueo(e, { fecha: AHORA, saldos, total, tipoCambio: 1600 });
  assert.equal(x.cuentas.some((c) => c.procesador.id === "proc_dlocal"), false);
  assert.ok(x.cuentas.every((c) => c.esperado === saldos.find((s) => s.procesadorId === c.procesador.id)!.monto));
  assert.ok(Math.abs(x.conciliacion!.sinExplicar) < 0.05, `sin explicar ${x.conciliacion!.sinExplicar}`);
  /* Si el cambio del arqueo se mueve, los pesos de dLocal también se explican como cambio. */
  const a1700 = saldos.map((s) => (s.moneda === "ARS" ? { ...s, montoBase: Math.round((s.monto / 1700) * 100) / 100 } : s));
  const y = esperadoDelArqueo(e, { fecha: AHORA, saldos: a1700, total: a1700.reduce((a, s) => a + s.montoBase, 0), tipoCambio: 1700 });
  assert.ok(Math.abs(y.conciliacion!.sinExplicar) < 0.05, `sin explicar ${y.conciliacion!.sinExplicar}`);
});

test("una pestaña vieja que todavía contó dLocal aparte: el arqueo siguiente parte bien igual", () => {
  const e = estado({ arqueos: [arqueo("2026-11-30T02:59:59.999Z")] });
  assert.equal(de(e).get("proc_financiera_usd")!.esperado, 50000);
});

test("los arqueos de antes se ven como se contaron: hasta el 22/11 dLocal es su propia cuenta", () => {
  const e = estado({ arqueos: [arqueo("2026-11-16T02:59:59.999Z")], pagos: [pago("p", "proc_dlocal", 129, "2026-11-19T14:00:00.000Z", { monedaLocal: "ARS", montoLocal: 200000, montoArs: 200000, tipoCambio: 1550 })] });
  const s = de(e, ARQUEO);
  assert.equal(s.get("proc_dlocal")!.esperado, 30129);
  assert.equal(s.get("proc_financiera_ars")!.esperado, 16_000_000);
  assert.equal(enSuCuenta(e, ARQUEO), e);
});

test("sumar lo contado no mueve ni un centavo, con detalle, sin detalle o sin la otra cuenta contada", () => {
  const suma = (x: { montoBase: number }[]) => Math.round(x.reduce((a, s) => a + s.montoBase, 0) * 100) / 100;
  const u = UNIFICADAS[0], base = arqueo().saldos;
  for (const saldos of [base, base.map((s) => ({ ...s, detalle: undefined })), base.filter((s) => s.procesadorId !== "proc_financiera_ars")]) {
    const r = saldosUnificados(saldos, u);
    assert.equal(suma(r), suma(saldos)); assert.equal(r.some((s) => s.procesadorId === "proc_dlocal"), false);
  }
});

test("el tope suma lo mismo, sin contar dLocal dos veces", () => {
  const t = topeDeCuentas(estado(), AHORA);
  assert.equal(t.total, 80000);
  assert.deepEqual(t.cuentas.map((c) => c.cuentaId), ["proc_financiera_ars", "proc_financiera_usd"]);
});

test("dLocal no se ofrece como cuenta de la que sale plata, y sigue siendo una forma de cobro", () => {
  assert.deepEqual(cuentasConSaldo(PROCS, AHORA).map((p) => p.id), ["proc_financiera_ars", "proc_financiera_usd", "proc_mercury"]);
  assert.equal(cuentasConSaldo(PROCS.slice(2), AHORA).length, 2, "sin las Financieras dadas de alta no se une nada");
  assert.equal(deLaUnificada(estado(), "proc_mercury", arqueo(), AHORA), undefined);
});

test("la disputa ganada mueve la cuenta y la caja, no el resultado", () => {
  const mov = { ref: "stripe:txn_1", refApp: ["txn_1"], cuentaId: "proc_stripe", tipo: "contracargo", monto: 457, fecha: "2026-11-28T15:00:00.000Z", contraparte: "Chargeback reversal", detalle: "" } as never;
  const b = borradorDesdeElBanco(mov, "ACH-WIRE Mercury", true);
  assert.deepEqual([b.categoria, b.grupo, b.ingreso], ["Disputa ganada", "caja", true]);
  assert.equal(borradorDesdeElBanco({ ...(mov as object), cargableComoGasto: true } as never, "Stripe", true).grupo, undefined, "si ya se había restado como devolución, es del resultado");
  assert.equal(categoriaDe(estado(), "Disputa ganada")!.grupo, "caja");
  assert.ok(fueraDelResultado("caja") && fueraDelResultado("retiro") && !fueraDelResultado("operativo"));
  const con = (g: Gasto[]) => estado({ gastos: g });
  const dis = gasto("dis", -457, "ACH-WIRE Mercury", { categoria: "Disputa ganada", grupo: "caja", extra: { cuenta: "ACH-WIRE Mercury", ingreso: true } });
  const mes = { clave: "2026-11", etiqueta: "noviembre", desde: new Date("2026-11-01T03:00:00Z"), hasta: new Date("2026-12-01T02:59:59Z") };
  assert.deepEqual(calcularPyL(con([dis]), mes), calcularPyL(con([]), mes), "el estado de resultados no se entera");
  const como = calcularPyL(con([{ ...dis, grupo: "operativo", categoria: "Contracargos" }]), mes);
  assert.equal(Math.round(como.gastosOperativos - calcularPyL(con([]), mes).gastosOperativos), -457, "como ingreso de Contracargos sí lo movía: lo que se corrigió");
  const caja = (g: Gasto[]) => { const e = con(g); return cajaEsperada(e, e.arqueos[0], AHORA).enCuentas; };
  assert.equal(caja([dis]) - caja([]), 457);
  assert.equal(de(con([dis])).get("proc_mercury")!.esperado, 20457);
});
