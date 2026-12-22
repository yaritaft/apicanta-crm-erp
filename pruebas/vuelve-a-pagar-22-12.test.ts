import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { acciones, fijarAcceso } from "@/lib/store";
import { ACCESO_DUENO } from "@/lib/permisos";
import { estadoVacio } from "@/lib/seed";
import { saldoVenta } from "@/lib/finanzas";
import { cobroDeCuota } from "@/lib/estado-cuota";
import { pagadoDeCuota, sugerenciasPara } from "@/lib/conciliacion";
import { devolucionesDeVenta, devolvibleDeVenta } from "@/lib/devoluciones";
import { bajaQueCorresponde } from "@/lib/devoluciones-totales-servidor";
import { rearmarPlan } from "@/lib/cambio-de-plan";
import {
  conLoQueVuelve, cubiertoDeCuota, pagoDeNuevoDe, puedeDeshacerVolverAPagar, puedeVolverAPagar, vuelveAPagarDe,
} from "@/lib/vuelve-a-pagar";
import type { EstadoApp } from "@/lib/types";

/* ==================================================================
   «Vuelve a pagar» (Finanzas, 22/12). Una venta de 1.000: reserva de 100
   por Stripe y la cuota 1 de 900 por Whop. El cliente pidió la devolución
   de los 900 para pagar con otra tarjeta y Whop la informó. Después pagó
   900 de nuevo, y el cobro no tenía dónde atarse: la venta figuraba
   «Cobrado 1.000 de 1.000».

   La regla (lib/vuelve-a-pagar.ts): lo que cubre una cuota son sus cobros
   menos lo que se devolvió de ella para volver a pagarlo. La devolución
   sigue restando como siempre y el pago nuevo suma como siempre.
   ================================================================== */

const V = "ven_prueba";
const hoy = () => JSON.parse(acciones.exportar()) as EstadoApp;

function armar(conMarca = false) {
  const e = {
    ...estadoVacio(),
    leads: [{
      id: "lead_prueba", contactoId: "lead_prueba", nombre: "Cliente Prueba", email: "cliente@example.com", fuente: "Webinar",
      etapaId: "et_inscripto", monto: 1000, moneda: "USD", responsable: "", etiquetas: [], creadoEn: "2026-12-10T12:00:00.000Z",
      actualizadoEn: "2026-12-10T12:00:00.000Z", extra: {},
    }],
    ventas: [{
      id: V, contactoId: "lead_prueba", contactoNombre: "Cliente Prueba", productoId: "prod_resell", precioAcordado: 1000, moneda: "USD",
      closerId: "eq_closer", estado: "activa", fecha: "2026-12-17T01:19:07.000Z", notas: "", creadoEn: "2026-12-17T01:20:49.000Z",
      excluidoMarketing: false, extra: {},
    }],
    cuotas: [
      { id: "cuo_reserva", ventaId: V, numero: 0, monto: 100, vence: "2026-12-17T01:19:07.000Z", estado: "pagada", esReserva: true },
      { id: "cuo_1", ventaId: V, numero: 1, monto: 900, vence: "2026-12-18T20:51:51.000Z", estado: "pagada", esReserva: false },
    ],
    pagos: [
      { id: "pag_reserva", cuotaId: "cuo_reserva", procesadorId: "proc_stripe", monto: 100, moneda: "USD", feeRate: 0, feeMonto: 0, fecha: "2026-12-16T16:54:59.000Z", creadoEn: "2026-12-17T01:20:49.000Z", movimientoId: "mov_reserva" },
      { id: "pag_1", cuotaId: "cuo_1", procesadorId: "proc_whop", monto: 900, moneda: "USD", feeRate: 0, feeMonto: 40.87, fecha: "2026-12-18T16:42:03.000Z", creadoEn: "2026-12-18T20:52:37.000Z", movimientoId: "mov_1", referencia: "pay_1" },
    ],
    movimientos: [
      { id: "mov_1", proveedor: "whop", procesadorId: "proc_whop", referencia: "pay_1", monto: 900, moneda: "USD", fee: 40.87, neto: 859.13, fecha: "2026-12-18T16:42:03.000Z", clienteNombre: "Cliente J Prueba", clienteEmail: "cliente@example.com", estado: "conciliado", pagoId: "pag_1", cuotaId: "cuo_1", ventaId: V, origen: "api", creadoEn: "2026-12-18T16:42:03.000Z" },
      /* El pago de nuevo, cuatro días después, por la misma pasarela y con el mismo correo. */
      { id: "mov_2", proveedor: "whop", procesadorId: "proc_whop", referencia: "pay_2", monto: 900, moneda: "USD", fee: 45.37, neto: 854.63, fecha: "2026-12-22T23:17:10.000Z", clienteNombre: "Cliente J Prueba", clienteEmail: "cliente@example.com", estado: "pendiente", origen: "api", creadoEn: "2026-12-22T23:17:10.000Z" },
      /* Otro cliente que paga lo mismo el mismo día: no es «el pago de nuevo». */
      { id: "mov_otro", proveedor: "whop", procesadorId: "proc_whop", referencia: "pay_otro", monto: 900, moneda: "USD", fee: 30, neto: 870, fecha: "2026-12-22T20:00:00.000Z", clienteNombre: "Otra Persona", clienteEmail: "otra@example.com", estado: "pendiente", origen: "api", creadoEn: "2026-12-22T20:00:00.000Z" },
    ],
    devoluciones: [{
      id: "dev_whop", ventaId: V, monto: 900, moneda: "USD", fecha: "2026-12-18T15:00:00.000Z", procesadorId: "proc_whop",
      noDescontarAlCloser: false, estado: "confirmada", referencia: "whop:reembolso:pay_1", proveedor: "whop",
      creadoEn: "2026-12-18T17:00:26.000Z",
      extra: { origen: "pasarela", referenciasCobro: ["pay_1"], ...(conMarca ? { vuelveAPagar: { cuotaId: "cuo_1", en: "2026-12-22T23:30:00.000Z", por: "Finanzas" } } : {}) },
    }],
    actividad: [],
  } as unknown as EstadoApp;
  fijarAcceso(ACCESO_DUENO);
  assert.equal(acciones.importar(JSON.stringify(e)), true);
}

test("sin marcar, la devolución no toca la cuota: la venta figura cobrada entera (lo que pasaba)", () => {
  armar();
  const e = hoy();
  assert.equal(saldoVenta(e, V).saldo, 0);
  assert.equal(cubiertoDeCuota("cuo_1", e.pagos, e.devoluciones), 900);
  assert.deepEqual(sugerenciasPara(e, e.movimientos.find((m) => m.id === "mov_2")!).map((s) => s.cuotaId), [], "el cobro nuevo no tenía dónde ir");
});

test("Conciliación reconoce el pago de nuevo del mismo cliente, y no el de otro por el mismo monto", () => {
  armar();
  const e = hoy();
  const deNuevo = pagoDeNuevoDe(e, e.movimientos.find((m) => m.id === "mov_2")!);
  assert.equal(deNuevo?.devolucion.id, "dev_whop");
  assert.equal(deNuevo?.cuota.id, "cuo_1", "la cuota del cobro que se devolvió");
  assert.equal(pagoDeNuevoDe(e, e.movimientos.find((m) => m.id === "mov_otro")!), undefined);
});

test("«vuelve a pagar» reabre la cuota y el pago nuevo se ata ahí sin tocar el precio", () => {
  armar();
  assert.equal(acciones.volverAPagar("dev_whop"), true);
  let e = hoy();
  const dev = e.devoluciones!.find((d) => d.id === "dev_whop")!;
  assert.equal(vuelveAPagarDe(dev)?.cuotaId, "cuo_1");
  const cuota = e.cuotas.find((c) => c.id === "cuo_1")!;
  assert.equal(cuota.estado, "pendiente", "se guarda por cobrar");
  /* Todas las pantallas dicen lo mismo. */
  assert.equal(cubiertoDeCuota("cuo_1", e.pagos, e.devoluciones), 0);
  assert.equal(pagadoDeCuota(e, "cuo_1"), 0, "Conciliación");
  assert.equal(cobroDeCuota(cuota, e.pagos, Date.parse("2026-12-22T12:00:00.000Z"), e.devoluciones).resta, 900, "la ficha");
  assert.deepEqual({ cobrado: saldoVenta(e, V).cobrado, saldo: saldoVenta(e, V).saldo }, { cobrado: 100, saldo: 900 }, "Cobrado 100 de 1.000");
  /* La devolución sigue restando: no se borró ni cambió de monto. */
  assert.deepEqual(devolucionesDeVenta(e, V).map((d) => d.monto), [900]);
  /* Y el cobro nuevo ahora tiene su cuota. */
  const mov = e.movimientos.find((m) => m.id === "mov_2")!;
  assert.equal(sugerenciasPara(e, mov)[0]?.cuotaId, "cuo_1");
  assert.equal(pagoDeNuevoDe(e, mov), undefined, "ya no se vuelve a proponer");

  assert.equal(acciones.conciliar("mov_2", [{ cuotaId: "cuo_1", monto: 900 }]), true);
  e = hoy();
  assert.equal(e.cuotas.find((c) => c.id === "cuo_1")!.estado, "pagada");
  assert.equal(e.cuotas.find((c) => c.id === "cuo_1")!.monto, 900, "no lo toma como «pagó de más»");
  assert.equal(e.ventas.find((v) => v.id === V)!.precioAcordado, 1000, "el precio no sube");
  assert.equal(saldoVenta(e, V).saldo, 0);
  assert.equal(e.movimientos.find((m) => m.id === "mov_2")!.estado, "conciliado");
  /* La plata, entera: 100 + 900 − 900 + 900 = 1.000 cobrados de la venta. */
  assert.equal(devolvibleDeVenta(e, V, "2026-12-31T12:00:00.000Z").queda, 1000);
});

test("registrar el pago a mano también lo ve como lo que faltaba, no como pago de más", () => {
  armar(true);
  assert.equal(acciones.registrarPago({
    cuotaId: "cuo_1", reajuste: "pendiente",
    cobros: [{ procesadorId: "proc_whop", monto: 900, fecha: "2026-12-22T23:17:10.000Z" }] as never,
  }), true);
  const e = hoy();
  assert.equal(e.cuotas.find((c) => c.id === "cuo_1")!.estado, "pagada");
  assert.equal(e.cuotas.find((c) => c.id === "cuo_1")!.monto, 900);
  assert.equal(e.ventas.find((v) => v.id === V)!.precioAcordado, 1000);
});

test("deshacer: se puede antes de que entre el pago nuevo, no después", () => {
  armar();
  acciones.volverAPagar("dev_whop");
  assert.equal(puedeDeshacerVolverAPagar(hoy(), hoy().devoluciones!.find((d) => d.id === "dev_whop")!).ok, true);
  assert.equal(acciones.deshacerVolverAPagar("dev_whop"), true);
  let e = hoy();
  assert.equal(vuelveAPagarDe(e.devoluciones!.find((d) => d.id === "dev_whop")!), undefined);
  assert.equal(e.cuotas.find((c) => c.id === "cuo_1")!.estado, "pagada", "vuelve a quedar cobrada");

  acciones.volverAPagar("dev_whop");
  acciones.conciliar("mov_2", [{ cuotaId: "cuo_1", monto: 900 }]);
  e = hoy();
  assert.equal(puedeDeshacerVolverAPagar(e, e.devoluciones!.find((d) => d.id === "dev_whop")!).ok, false);
  assert.equal(acciones.deshacerVolverAPagar("dev_whop"), false, "la dejaría cobrada dos veces");
});

test("borrar la devolución marcada devuelve la cuota a cobrada", () => {
  armar();
  acciones.volverAPagar("dev_whop");
  assert.equal(acciones.borrarDevolucion("dev_whop"), true);
  assert.equal(hoy().cuotas.find((c) => c.id === "cuo_1")!.estado, "pagada");
});

test("no se marca lo que no corresponde: propuesta sin confirmar, venta de baja o más de lo cobrado en la cuota", () => {
  armar();
  const e = hoy();
  const dev = e.devoluciones!.find((d) => d.id === "dev_whop")!;
  assert.equal(puedeVolverAPagar(e, { ...dev, estado: "propuesta" }).ok, false);
  assert.equal(puedeVolverAPagar({ ...e, ventas: e.ventas.map((v) => ({ ...v, estado: "reembolsada" as const })) }, dev).ok, false);
  assert.equal(puedeVolverAPagar(e, { ...dev, monto: 950 }).ok, false, "ninguna cuota tiene 950 cobrados");
});

test("la baja automática por devolución total respeta «vuelve a pagar»", () => {
  armar(true);
  const e = hoy();
  /* Si se devolvió todo (los 1.000) para volver a pagar, no se da de baja sola. */
  const todo = { ...e, devoluciones: [...e.devoluciones!, { ...e.devoluciones![0], id: "dev_reserva", monto: 100, extra: {} }] };
  assert.equal(bajaQueCorresponde(e.ventas[0], todo as never, "2026-12-23T12:00:00.000Z"), null);
  const sinMarca = { ...todo, devoluciones: todo.devoluciones.map((d) => ({ ...d, extra: {} })) };
  assert.notEqual(bajaQueCorresponde(e.ventas[0], sinMarca as never, "2026-12-23T12:00:00.000Z"), null, "sin marca, sí");
});

test("rearmar el plan cuenta lo mismo que la ficha", () => {
  armar(true);
  const e = hoy();
  const plan = rearmarPlan(e.cuotas, conLoQueVuelve(e.pagos, e.devoluciones), { ventaId: V, precio: 1000, cantidad: 1, primera: "2027-01-10", nuevoId: () => "nueva" });
  assert.equal(plan.cobrado, 100);
  assert.equal(plan.falta, 900);
});

/* ---------- Guardia de raíz ----------
   Lo que cubre una cuota se cuenta en un solo lugar (lib/vuelve-a-pagar.ts). Una suma suelta de los cobros de una cuota volvería a decir
   «Cobrada» después de una devolución para volver a pagar. Sólo pueden sumarla las cuentas puras que reciben la lista ya ajustada con
   conLoQueVuelve, y quien las llama tiene que ajustarla. */
test("guardia: nadie suma los cobros de una cuota por su cuenta", () => {
  const raiz = join(process.cwd(), "src");
  const archivos: string[] = [];
  const recorrer = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) recorrer(p);
      else if (/\.(ts|tsx)$/.test(n)) archivos.push(p);
    }
  };
  recorrer(raiz);
  /* Las dos formas de sumar a mano: filtrar los cobros de una cuota y reducir, o armar un mapa cuota → cobrado recorriendo e.pagos. */
  const suma = /\.filter\(\(\w+\) => \w+\.cuotaId === [\w.]+(?: && [^)]*)?\)\.reduce\(|for \(const p of e\.pagos\)[^\n]*\.set\(p\.cuotaId,[^\n]*\+ p\.monto/;
  const PURAS = new Set(["lib/cambio-de-plan.ts", "lib/baja-a-downsell.ts", "lib/vuelve-a-pagar.ts"]);
  const sueltas = archivos
    .map((p) => ({ rel: p.slice(raiz.length + 1), texto: readFileSync(p, "utf8") }))
    .filter((x) => !PURAS.has(x.rel) && !x.rel.endsWith("seed.ts") && suma.test(x.texto))
    .map((x) => x.rel);
  assert.deepEqual(sueltas, [], "usá cubiertoDeCuota / cubiertoPorCuota");

  const llamadas = archivos.flatMap((p) => (readFileSync(p, "utf8").match(/(?<!function )rearmarPlan\([^,]+,[^,]+,/g) ?? []).map((m) => m));
  assert.ok(llamadas.length >= 2);
  for (const m of llamadas) assert.match(m, /conLoQueVuelve\(/, `rearmarPlan tiene que recibir los cobros ajustados: ${m}`);
  assert.match(readFileSync(join(raiz, "lib/baja-a-downsell-servidor.ts"), "utf8"), /conLoQueVuelve\(/);
});
