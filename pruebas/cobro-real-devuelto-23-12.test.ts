import test from "node:test";
import assert from "node:assert/strict";
import { acciones, fijarAcceso } from "@/lib/store";
import { ACCESO_DUENO } from "@/lib/permisos";
import { estadoVacio } from "@/lib/seed";
import { comisionesDelMes, totalComisiones } from "@/lib/finanzas";
import { calcularLiquidacion } from "@/lib/honorarios";
import { reversasDelMes } from "@/lib/devoluciones";
import { rangoDePeriodo } from "@/lib/periodos";
import { cobrosDevueltos, devolucionesDeCobrosDeMas } from "@/lib/vuelve-a-pagar";
import type { Devolucion, EstadoApp, Pago } from "@/lib/types";
import { concepto, devolucion, esquema, miembro, pago } from "./estado-devolucion";

/* ==================================================================
   El detalle de comisiones muestra lo que DE VERDAD se cobró (23/12).

   Un cliente paga, pide la plata de vuelta para volver a pagar con otra
   tarjeta y paga de nuevo. El total de comisiones daba bien, pero el renglón
   de la venta sumaba los dos cobros («cobrado 1.900» en una venta de 1.000)
   y la devolución aparecía aparte, en negativo.

   La regla: lo devuelto que no es un cobro (se volvió a pagar, o se había
   cobrado de más) se resta en la fila de la venta. Una devolución de verdad
   sigue apareciendo aparte, y los totales no cambian en ningún caso.
   ================================================================== */

const DIC = rangoDePeriodo("2026-12");
const r2 = (n: number) => Math.round(n * 100) / 100;
const dia = (d: number, h = 15) => `2026-12-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00.000Z`;

type Cuota = { id: string; numero: number; monto: number; estado?: string };

function estado(x: { precio: number; cuotas: Cuota[]; pagos: Pago[]; devoluciones: Devolucion[] }): EstadoApp {
  const equipo = [
    miembro("closer", "Closer Prueba", "closer", 0.10),
    miembro("director", "Director Prueba", "director", 0.05, { puesto: "Director comercial" }),
  ];
  const honorarios = [
    esquema("closer", [concepto({ id: "c_com", tipo: "porcentaje", nombre: "Comisión de closer", tasa: 0.10, base: "cash-neto", alcance: "closer" })]),
    esquema("director", [concepto({ id: "c_dir", tipo: "porcentaje", nombre: "Comisión de director", tasa: 0.05, base: "cash-neto", alcance: "director" })]),
  ];
  return {
    ajustes: { monedaBase: "USD", tipoCambio: 1500 },
    equipo, honorarios,
    ventas: [{
      id: "v1", contactoNombre: "Cliente Prueba", precioAcordado: x.precio, fecha: dia(16), moneda: "USD", productoId: "p",
      closerId: "closer", directorId: "director", excluidoMarketing: false, estado: "activa", creadoEn: dia(16), extra: {},
    }],
    cuotas: x.cuotas.map((c) => ({ ventaId: "v1", vence: dia(18), estado: "pagada", esReserva: false, ...c })),
    pagos: x.pagos, devoluciones: x.devoluciones,
    gastos: [], sesiones: [], liquidaciones: [], productos: [{ id: "p", nombre: "Mentoría" }],
    procesadores: [{ id: "proc_stripe", nombre: "Stripe", moneda: "USD" }],
    embudos: [], movimientos: [], arqueos: [], traspasos: [],
  } as unknown as EstadoApp;
}

const cobro = (id: string, cuotaId: string, monto: number, fee: number, d: number, referencia = id): Pago =>
  ({ ...pago(id, cuotaId, monto, fee, dia(d)), referencia });

const devuelta = (id: string, monto: number, d: number, referencia: string, marcada = false): Devolucion =>
  devolucion({
    id, monto, fecha: dia(d, 18), ventaId: "v1",
    extra: { referenciasCobro: [referencia], ...(marcada ? { vuelveAPagar: { cuotaId: "c1", en: dia(22), por: "Finanzas" } } : {}) },
  });

/* Reserva 100 + 900; se devuelven los 900 y se pagan de nuevo. */
const pagoDeNuevo = (marcada: boolean) => estado({
  precio: 1000,
  cuotas: [{ id: "c0", numero: 0, monto: 100 }, { id: "c1", numero: 1, monto: 900 }],
  pagos: [cobro("p0", "c0", 100, 4.7, 16), cobro("p1", "c1", 900, 40.87, 18, "pay_1"), cobro("p2", "c1", 900, 45.37, 22, "pay_2")],
  devoluciones: [devuelta("d1", 900, 18, "pay_1", marcada)],
});

/* La cuenta de la liquidación, que se arma aparte: el detalle tiene que sumar lo mismo. */
function liquidado(e: EstadoApp, miembroId: string) {
  const p = calcularLiquidacion(e, "2026-12", undefined).personas.find((x) => x.miembroId === miembroId);
  assert.ok(p, `falta ${miembroId} en la liquidación`);
  return r2(p.lineas.filter((l) => l.tipo === "porcentaje" || l.tipo === "devolucion").reduce((a, l) => a + l.monto, 0));
}
const detalle = (e: EstadoApp) => {
  const t = totalComisiones(comisionesDelMes(e, DIC));
  return { closer: r2(t.closers), director: r2(t.director) };
};

for (const [como, marcada] of [["marcada «vuelve a pagar»", true], ["sin marcar", false]] as const) {
  test(`cobro devuelto y pagado de nuevo (${como}): un solo renglón, con lo que de verdad se cobró`, () => {
    const e = pagoDeNuevo(marcada);
    const filas = comisionesDelMes(e, DIC);
    assert.equal(filas.length, 1, "no hay un renglón aparte en negativo");
    assert.equal(filas[0].cobradoEnMes, 1000, "1.000, no 1.900");
    assert.equal(filas[0].devueltoRestado, 900, "y dice cuánto se sacó");
    assert.equal(filas[0].devolucionId, undefined);
    /* La comisión es la de siempre: los dos cobros menos la devolución. */
    assert.deepEqual(detalle(e), { closer: liquidado(e, "closer"), director: liquidado(e, "director") });
  });
}

test("una devolución de verdad sigue apareciendo aparte, en negativo", () => {
  const e = estado({
    precio: 1000,
    cuotas: [{ id: "c0", numero: 0, monto: 100 }, { id: "c1", numero: 1, monto: 900 }],
    pagos: [cobro("p0", "c0", 100, 4.7, 16), cobro("p1", "c1", 900, 40.87, 18, "pay_1")],
    devoluciones: [devuelta("d1", 900, 19, "pay_1")],
  });
  const filas = comisionesDelMes(e, DIC);
  assert.equal(filas.length, 2);
  assert.equal(filas[0].cobradoEnMes, 1000);
  assert.equal(filas[0].devueltoRestado, undefined);
  assert.equal(filas[1].cobradoEnMes, -900);
  assert.equal(filas[1].devolucionId, "d1");
  assert.deepEqual(detalle(e), { closer: liquidado(e, "closer"), director: liquidado(e, "director") });
});

test("con otra cuota todavía sin pagar, el cobro repetido de una cuota también se resta", () => {
  const e = estado({
    precio: 1000,
    cuotas: [{ id: "c0", numero: 0, monto: 100 }, { id: "c1", numero: 1, monto: 450 }, { id: "c2", numero: 2, monto: 450, estado: "pendiente" }],
    pagos: [cobro("p0", "c0", 100, 4.7, 16), cobro("p1", "c1", 450, 20, 18, "pay_1"), cobro("p2", "c1", 450, 20, 22, "pay_2")],
    devoluciones: [devuelta("d1", 450, 19, "pay_1")],
  });
  const filas = comisionesDelMes(e, DIC);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].cobradoEnMes, 550, "reserva + la cuota 1, una vez");
  assert.equal(filas[0].devueltoRestado, 450);
});

test("varias devoluciones parciales: cada renglón en negativo dice lo que de verdad se devolvió", () => {
  const e = estado({
    precio: 73.08,
    cuotas: [{ id: "c1", numero: 1, monto: 73.08 }],
    pagos: [cobro("p1", "c1", 73.08, 3, 16, "pay_1")],
    devoluciones: [devuelta("d1", 3.66, 17, "pay_1"), devuelta("d2", 64.76, 18, "pay_1"), devuelta("d3", 1, 19, "pay_1")],
  });
  const filas = comisionesDelMes(e, DIC);
  assert.deepEqual(filas.filter((f) => f.devolucionId).map((f) => f.cobradoEnMes), [-3.66, -64.76, -1]);
  assert.equal(r2(filas.reduce((a, f) => a + f.cobradoEnMes, 0)), 3.66, "lo que quedó cobrado");
  assert.deepEqual(detalle(e), { closer: liquidado(e, "closer"), director: liquidado(e, "director") });
});

test("juntar los renglones no cambia ningún total: es la suma de los cobros y las devoluciones", () => {
  for (const marcada of [true, false]) {
    const e = pagoDeNuevo(marcada);
    const reversas = reversasDelMes(e, DIC);
    const filas = comisionesDelMes(e, DIC);
    const devuelto = r2(reversas.reduce((a, r) => a + r.devuelto, 0));
    assert.equal(r2(filas.reduce((a, f) => a + f.cobradoEnMes, 0)), r2(1900 - devuelto));
    const revertido = (rol: string) => reversas.flatMap((r) => r.partes).filter((p) => p.rol === rol).reduce((a, p) => a + p.reversa, 0);
    const sinDev = totalComisiones(comisionesDelMes({ ...e, devoluciones: [] }, DIC));
    assert.equal(r2(totalComisiones(filas).closers), r2(sinDev.closers - revertido("closer")));
    assert.equal(r2(totalComisiones(filas).director), r2(sinDev.director - revertido("director")));
  }
});

test("en «Cómo se calculó» de la liquidación, el cobro devuelto queda señalado y el de nuevo no", () => {
  const e = pagoDeNuevo(false);
  assert.deepEqual([...cobrosDevueltos(e, devolucionesDeCobrosDeMas(e))], ["p1"]);
  const persona = calcularLiquidacion(e, "2026-12", undefined).personas.find((x) => x.miembroId === "closer")!;
  const lista = persona.lineas.find((l) => l.clave === "c_com")!.desglose!.lista!;
  assert.ok(lista.tipo === "cobros");
  assert.deepEqual(lista.items.map((i) => i.nota), [undefined, "Este cobro se devolvió", undefined]);
});

test("«vuelve a pagar» siempre le descuenta al closer lo devuelto: cobra por el pago nuevo", () => {
  const e = {
    ...estadoVacio(),
    ventas: [{
      id: "v1", contactoNombre: "Cliente Prueba", productoId: "prod_resell", precioAcordado: 1000, moneda: "USD", closerId: "eq_closer",
      estado: "activa", fecha: dia(16), notas: "", creadoEn: dia(16), excluidoMarketing: false, extra: {},
    }],
    cuotas: [{ id: "c1", ventaId: "v1", numero: 1, monto: 1000, vence: dia(18), estado: "pagada", esReserva: false }],
    pagos: [{ ...pago("p1", "c1", 1000, 40, dia(18)), referencia: "pay_1" }],
    devoluciones: [{ ...devuelta("d1", 1000, 19, "pay_1"), noDescontarAlCloser: true }],
    actividad: [],
  } as unknown as EstadoApp;
  fijarAcceso(ACCESO_DUENO);
  assert.equal(acciones.importar(JSON.stringify(e)), true);
  assert.equal(acciones.volverAPagar("d1"), true);
  const d = (JSON.parse(acciones.exportar()) as EstadoApp).devoluciones!.find((x) => x.id === "d1")!;
  assert.equal(d.noDescontarAlCloser, false, "si cobra por el pago nuevo, se le descuenta el devuelto: si no, cobraría dos veces");
});
