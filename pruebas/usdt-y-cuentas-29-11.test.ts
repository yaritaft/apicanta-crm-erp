import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cruzarConLaApp, movimientoDeStripe, movimientosDeUsdt, resumenDeLoQueFalta, COMISION_DE_ENVIO_MAXIMA } from "@/lib/movimientos-del-banco";
import { comisionDelEnvio } from "@/lib/completar-cobros";
import { saldosEsperados } from "@/lib/traspasos";
import { cuentaConMovimientos, FUENTES_DE_SALDO } from "@/lib/saldos-reales";
import { borradorInicial, datosDelGasto, MENSAJE_SIN_CUENTA, problemaDelPaso, problemasDelGasto, puedeSeguirSinCuenta } from "@/lib/carga-gasto";

/* Aldana, 28/11: «me aparece esa diferencia en USDT, ya cargué los movimientos… actualizo y me sigue apareciendo». Los tres movimientos estaban, pero la
   devolución en USDT Binance, la comisión de la red sin cuenta y el cobro por 2 dólares más de lo que entró. */

const YO = "TYo", OTRA = "TOtra", GAS = "TGas", CLIENTE = "TCliente";
const T0 = Date.parse("2026-11-28T06:24:15Z");
const cadena = [
  { id: "tx_dev", de: YO, a: OTRA, micro: 457_000_000, ts: T0 + 3000 },
  { id: "tx_fee", de: YO, a: GAS, micro: 4_735_840, ts: T0 },
  { id: "tx_in", de: CLIENTE, a: YO, micro: 876_000_000, ts: T0 - 6 * 3600000 },
];
const procesadores = [
  { id: "proc_trust", nombre: "USDT Trust", feeRate: 0, activo: true }, { id: "proc_binance", nombre: "USDT Binance", feeRate: 0, activo: true },
  { id: "proc_stripe", nombre: "Stripe", feeRate: 0.03, activo: true },
];
const estado = () => ({
  procesadores, traspasos: [], ventas: [{ id: "v1", contactoNombre: "Cliente Uno" }],
  movimientos: [{ id: "mov_in", proveedor: "trust", referencia: "tx_in", monto: 876, neto: 876, fee: 0, moneda: "USD", estado: "conciliado", procesadorId: "proc_trust", fecha: "2026-11-28T00:24:15Z" }],
  pagos: [{ id: "p1", movimientoId: "mov_in", monto: 878, feeMonto: 0, feeRate: 0, moneda: "USD", procesadorId: "proc_trust", fecha: "2026-11-27T15:00:00Z", cuotaId: "c1" }],
  gastos: [{ id: "g1", concepto: "Comisión de red USDT", categoria: "x", grupo: "operativo", monto: 4.73, moneda: "USD", fecha: "2026-11-28T15:00:00Z", extra: {} }],
  devoluciones: [{ id: "d1", ventaId: "v1", monto: 457, moneda: "USD", fecha: "2026-11-28T15:00:00Z", procesadorId: "proc_binance", estado: "confirmada" }],
  ajustes: { tipoCambio: 1600, monedaBase: "USD" },
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}) as any;
const movs = () => movimientosDeUsdt(cadena, YO, "proc_trust");
const arqueo = { fecha: "2026-11-23T02:59:59Z", saldos: [{ procesadorId: "proc_trust", monto: 28545.06 }, { procesadorId: "proc_binance", monto: 512 }] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const esperado = (e: any, id: string) => saldosEsperados(e, arqueo as any, "2026-11-29T12:00:00Z").get(id)!.esperado;

test("USDT: la red se lee con su signo, y la comisión se distingue del envío", () => {
  assert.deepEqual(movs().map((m) => [m.ref, m.monto, m.tipo]), [["trust:tx_dev", -457, "salida"], ["trust:tx_fee", -4.74, "comision"], ["trust:tx_in", 876, "cobro"]]);
  /* Una salida chica sola no es una comisión; ni cuenta lo de otra billetera o lo que se manda a sí misma. */
  assert.equal(movimientosDeUsdt([cadena[1]], YO, "proc_trust")[0].tipo, "salida");
  assert.equal(movimientosDeUsdt([{ ...cadena[0], de: YO, a: YO }, { ...cadena[0], de: "X", a: "Y" }], YO, "proc_trust").length, 0);
});

test("USDT: los tres motivos por los que no daba se dicen, cada uno con su arreglo", () => {
  const [dev, fee, entro] = cruzarConLaApp(estado(), movs());
  assert.equal(dev.estadoApp, "otra-cuenta");
  assert.deepEqual(dev.pasar, { que: "devolucion", id: "d1" });
  assert.match(dev.donde!, /de Cliente Uno.*USDT Binance/);
  assert.equal(fee.estadoApp, "otra-cuenta");
  assert.deepEqual(fee.pasar, { que: "gasto", id: "g1" });
  assert.match(fee.donde!, /sin cuenta/);
  assert.equal(entro.estadoApp, "otro-monto");
  assert.deepEqual(entro.deMas, { pagoId: "p1", monto: 2 });
});

test("USDT: con los tres arreglos la cuenta da, y no queda nada por corregir", () => {
  const e = estado();
  assert.equal(esperado(e, "proc_trust"), 29423.06);
  assert.equal(esperado(e, "proc_binance"), 55);
  e.devoluciones[0].procesadorId = "proc_trust";
  e.gastos[0].extra = { cuenta: "USDT Trust" };
  e.pagos[0].feeMonto = comisionDelEnvio(e.pagos[0], e.movimientos[0])!;
  assert.equal(esperado(e, "proc_trust"), 28959.33); // 28.545,06 + 876 − 457 − 4,73
  assert.equal(esperado(e, "proc_binance"), 512);
  assert.deepEqual(cruzarConLaApp(e, movs()).map((m) => m.estadoApp), ["cargado", "parecido", "cargado"]);
});

test("USDT: no inventa: otro monto, otro día, una devolución con referencia o un gasto igual en otra cuenta cualquiera siguen en «Falta»", () => {
  const con = (f: (e: ReturnType<typeof estado>) => void) => { const e = estado(); f(e); return cruzarConLaApp(e, movs()).map((m) => m.estadoApp); };
  assert.equal(con((e) => { e.devoluciones[0].monto = 450; })[0], "falta");
  assert.equal(con((e) => { e.devoluciones[0].fecha = "2026-11-15T15:00:00Z"; })[0], "falta");
  assert.equal(con((e) => { e.devoluciones[0].referencia = "whop:reembolso:x"; })[0], "falta");
  assert.equal(con((e) => { e.devoluciones[0].estado = "propuesta"; })[0], "falta");
  assert.equal(con((e) => { e.gastos[0].extra = { cuenta: "Stripe" }; })[1], "falta");
  assert.equal(con((e) => { e.gastos[0].extra = { cuenta: "USDT Binance" }; })[1], "otra-cuenta", "la hermana sí se ofrece");
  assert.equal(con((e) => { e.gastos[0].extra = { liquidacionId: "liq" }; })[1], "falta");
  assert.equal(con((e) => { e.pagos[0].monto = 1000; })[2], "cargado", "una diferencia grande no es la comisión del envío");
});

test("la comisión del envío: sólo sin pasarela, en la misma moneda y hasta el tope", () => {
  const mov = { proveedor: "trust", monto: 876, moneda: "USD", fee: 0 } as const;
  assert.equal(comisionDelEnvio({ monto: 878, moneda: "USD" }, mov), 2);
  assert.equal(comisionDelEnvio({ monto: 876, moneda: "USD" }, mov), null);
  assert.equal(comisionDelEnvio({ monto: 870, moneda: "USD" }, mov), null);
  assert.equal(comisionDelEnvio({ monto: 878, moneda: "ARS" }, mov), null);
  assert.equal(comisionDelEnvio({ monto: 878, moneda: "USD" }, { ...mov, proveedor: "stripe" }), null);
  assert.equal(comisionDelEnvio({ monto: 876 + COMISION_DE_ENVIO_MAXIMA(876) + 1, moneda: "USD" }, mov), null);
});

test("disputa ganada: la plata que volvió y se cargó sin cuenta se ofrece pasar a Stripe; sin el retiro a la vista no dice «no pasó nada»", () => {
  const vuelve = { ref: "stripe:t", refApp: ["t"], cuentaId: "proc_stripe", fecha: "2026-11-28T20:00:00Z", monto: 457, contraparte: "dispute", tipo: "contracargo" as const };
  const e = { ...estado(), gastos: [{ id: "g2", concepto: "Devolución contracargo", monto: -457, moneda: "USD", fecha: "2026-11-28T15:00:00Z", extra: { ingreso: true } }] };
  assert.deepEqual([cruzarConLaApp(e, [vuelve])[0].estadoApp, cruzarConLaApp(e, [vuelve])[0].pasar], ["otra-cuenta", { que: "gasto", id: "g2" }]);
  e.gastos[0].extra = { ingreso: true, cuenta: "Stripe" };
  assert.equal(cruzarConLaApp(e, [vuelve])[0].estadoApp, "cargado");
  e.gastos = [];
  assert.match(cruzarConLaApp(e, [vuelve])[0].donde!, /antes del último arqueo/);
});

test("un gasto nuevo no se carga sin decir de qué cuenta salió", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = { monedaBase: "USD", tipoCambio: 1600 } as any;
  const b = { ...borradorInicial(a), concepto: "Comisión de red", categoria: "x", proveedor: "Red", monto: "4,73" };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ps = procesadores as any;
  assert.equal(problemasDelGasto(b, "USD", ps).cuenta, MENSAJE_SIN_CUENTA);
  assert.equal(problemaDelPaso("revisar", b, "USD", ps), MENSAJE_SIN_CUENTA);
  assert.equal(problemaDelPaso("monto", b, "USD", ps), null, "se pide en la revisión, no antes");
  assert.equal(problemaDelPaso("revisar", { ...b, cuenta: "USDT Trust" }, "USD", ps), null);
  assert.equal(problemaDelPaso("revisar", b, "USD", ps, { sinCuentaSePuede: true }), null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const e = { arqueos: [arqueo] } as any, g = (x: object) => ({ fecha: "2026-11-28T15:00:00Z", extra: {}, ...x }) as any;
  assert.equal(puedeSeguirSinCuenta(e, g({})), false, "uno que todavía mueve la caja la tiene que decir");
  assert.equal(puedeSeguirSinCuenta(e, g({ fecha: "2026-11-01T15:00:00Z" })), true);
  assert.equal(puedeSeguirSinCuenta(e, g({ fecha: "2026-10-01T15:00:00Z", fechaPago: "2026-11-28T15:00:00Z" })), false);
  assert.equal(puedeSeguirSinCuenta(e, g({ extra: { liquidacionId: "l" } })), true);
});

test("al editar un gasto cargado por id (un retiro), la cuenta se ve y cambiarla cambia el id", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = { monedaBase: "USD", tipoCambio: 1600 } as any, ps = procesadores as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = { id: "g", concepto: "Retiro", categoria: "Retiro", grupo: "retiro", monto: 10, moneda: "USD", fecha: "2026-11-28T15:00:00Z", extra: { cuentaId: "proc_binance" } } as any;
  const b = borradorInicial(a, g, undefined, ps);
  assert.equal(b.cuenta, "USDT Binance");
  assert.equal(datosDelGasto({ ...b, cuenta: "USDT Trust" }, { base: "USD", previo: g, opciones: [], cuentas: ps }).extra!.cuentaId, "proc_trust");
});

test("toda cuenta que se lee sola tiene su «Qué pasó»: el botón y el servidor no se separan", () => {
  for (const id of Object.keys(FUENTES_DE_SALDO)) {
    assert.ok(cuentaConMovimientos(id));
    assert.match(readFileSync("src/app/api/pasarelas/movimientos/route.ts", "utf8"), new RegExp(`${id}: movimientosDe`), id);
  }
  assert.match(readFileSync("src/components/finanzas/vistas/SaldosVista.tsx", "utf8"), /Ver por qué/);
});

test("Stripe: la comisión de una disputa no es la disputa, y un cobro sin venta no figura como cargado", () => {
  const t = (id: string, net: number, x: object) => movimientoDeStripe({ id, net, amount: net, created: T0 / 1000, ...x }, "proc_stripe")!;
  const fee = { type: "stripe_fee", description: "Card Dispute Countered Fee (2026-10-21)" };
  const movs = [t("a", -3000, fee), t("b", 1500, fee), t("c", 133810, { type: "payment", source: "py_1", status: "pending", description: "Subscription update" })];
  assert.deepEqual(movs.map((m) => m.tipo), ["comision", "comision", "cobro"]);
  const e = estado();
  e.gastos = [{ id: "g30", concepto: "contracargo stripe", monto: 30, moneda: "USD", fecha: "2026-11-28T15:00:00Z", extra: { cuenta: "Stripe" } }];
  e.movimientos = [{ id: "mv", proveedor: "stripe", referencia: "py_1", monto: 1400, neto: 1338.1, fee: 61.9, moneda: "USD", estado: "pendiente", procesadorId: "proc_stripe", clienteNombre: "Cliente Dos" }];
  const r = cruzarConLaApp(e, movs);
  assert.deepEqual(r.map((m) => m.estadoApp), ["parecido", "falta", "falta"]);
  assert.ok(r[2].sinVenta);
  assert.match(r[2].donde!, /Cliente Dos.*sin su venta/);
  assert.deepEqual(resumenDeLoQueFalta(r), { n: 2, sale: 0, entra: 1353.1 }, "los 1.353 que sobraban en Stripe el 29/11, al centavo");
  e.movimientos[0].estado = "conciliado";
  assert.equal(cruzarConLaApp(e, movs)[2].estadoApp, "cargado");
});
