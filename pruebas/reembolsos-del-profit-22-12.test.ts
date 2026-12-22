import test from "node:test";
import assert from "node:assert/strict";
import { calcularLiquidacion, cobranDelProfit, describirConcepto, informeParaEnviar, liquidacionVacia, renglonDe } from "@/lib/honorarios";
import type { ConceptoPago, Devolucion, EstadoApp } from "@/lib/types";
import { concepto, esquema, miembro, pago, venta } from "./estado-liquidacion";

/* Aldana (22/12): «¿a quien cobra del profit se le descuenta cuando una venta se reembolsa?». Sí: cobra un % del profit y lo devuelto es un costo del mes.
   Pero la app lo decía en un solo número, sin nombres, y el cuadro donde se carga el reembolso sólo nombraba al closer y al director.
   Ahora todo renglón que sale del profit nombra los reembolsos que lo bajan. Los nombres y montos de acá son inventados. */

const PER = "2026-12";
const f = (d: number, mes = 12) => `2026-${mes}-${String(d).padStart(2, "0")}T15:00:00.000Z`;
const dev = (id: string, ventaId: string | undefined, monto: number, fecha: string, x: Partial<Devolucion> = {}): Devolucion => ({
  id, ventaId, monto, moneda: "USD", fecha, noDescontarAlCloser: false, estado: "confirmada", creadoEn: fecha, extra: {}, ...x,
});
const PROPIO: Partial<ConceptoPago> = { tipo: "porcentaje", base: "profit", profitPropio: true, productoIds: ["p_curso"], desde: "2026-11-01" };

function diciembre(devoluciones: Devolucion[], trafico: Partial<ConceptoPago> = {}): EstadoApp {
  const V = [["v1", "Cliente Uno", "p_curso", 10_000], ["v2", "Cliente Dos", "p_curso", 2_000], ["v3", "Cliente Tres", "p_resell", 1_000]] as const;
  return {
    ajustes: { monedaBase: "USD", tipoCambio: 1500 },
    equipo: [miembro("trafico", "Tráfico Prueba", "growth", 0), miembro("socio", "Socio Prueba", "socio", 0), miembro("closer", "Closer Prueba", "closer", 0)],
    honorarios: [
      esquema("trafico", [concepto({ id: "c_t", nombre: "Comisión de tráfico", tasa: 0.05, ...PROPIO, ...trafico } as ConceptoPago)]),
      esquema("socio", [concepto({ id: "c_s", nombre: "Comisión del socio", tipo: "porcentaje", base: "profit", tasa: 0.1 } as ConceptoPago)]),
    ],
    ventas: V.map(([id, n, p, m]) => venta({ id, contactoNombre: n, productoId: p, precioAcordado: m, fecha: f(2), closerId: "closer" })),
    cuotas: V.map(([id, , , m]) => ({ id: `c_${id}`, ventaId: id, numero: 1, monto: m, estado: "pagada", esReserva: false })),
    pagos: V.map(([id, , , m]) => pago(`p_${id}`, `c_${id}`, m, 0, f(3), "proc")),
    productos: [{ id: "p_curso", nombre: "Curso" }, { id: "p_resell", nombre: "Resell" }], procesadores: [{ id: "proc", nombre: "Stripe" }],
    gastos: [], sesiones: [], liquidaciones: [], devoluciones,
  } as unknown as EstadoApp;
}
const calc = (e: EstadoApp, quien = "trafico", c = "c_t") => renglonDe(calcularLiquidacion(e, PER, liquidacionVacia(PER, f(20))), quien, c)!;
const DOS = [dev("d2", "v3", 1_000, f(18)), dev("d1", "v2", 2_000, f(12))];

test("el reembolso le baja la comisión a quien cobra del profit, y dice de quién es y cuánto", () => {
  const sin = calc(diciembre([])).linea, con = calc(diciembre(DOS)).linea;
  assert.equal(sin.monto, 600);
  assert.equal(con.monto, 450, "3.000 devueltos × 5% = 150 menos");
  assert.equal(sin.desglose!.reembolsos, undefined, "sin reembolsos no hay nada que mostrar");
  const r = con.desglose!.reembolsos!;
  assert.deepEqual(r.items.map((x) => [x.cliente, x.monto]), [["Cliente Dos", 2_000], ["Cliente Tres", 1_000]], "por fecha");
  assert.deepEqual([r.total, r.tasa, r.baja], [3_000, 0.05, sin.monto - con.monto]);
  assert.match(con.detalle, /con 2 reembolsos por US\$ 3\.000 ya descontados/);
});

test("si la venta reembolsada no le sumaba, lo dice: resta igual, como costo del mes", () => {
  const r = calc(diciembre(DOS)).linea.desglose!.reembolsos!;
  assert.equal(r.items[0].nota, undefined);
  assert.match(r.items[1].nota!, /Resell, que no está entre los servicios que cuentan/);
});

test("con la regla a mitad de mes, baja sólo la parte de los costos que se le imputa", () => {
  const r = calc(diciembre(DOS, { desde: "2026-12-02" })).linea.desglose!.reembolsos!;
  assert.equal(r.imputado, 0.9677);
  assert.equal(r.baja, Math.round(3_000 * 0.9677 * 0.05 * 100) / 100);
});

test("sólo los confirmados, del mes y hasta el corte; y si el mes da pérdida no se inventa una baja", () => {
  const e = diciembre([...DOS, dev("d3", undefined, 50, f(13), { estado: "propuesta" }), dev("d4", "v1", 70, f(28, 11))]);
  assert.equal(calc(e).linea.desglose!.reembolsos!.total, 3_000);
  const cortada = renglonDe(calcularLiquidacion(e, PER, { ...liquidacionVacia(PER, f(20)), corte: "2026-12-15" }), "trafico", "c_t")!;
  assert.equal(cortada.linea.desglose!.reembolsos!.total, 2_000);
  const perdida = calc(diciembre([dev("d1", "v1", 10_000, f(12)), dev("d2", "v2", 2_000, f(12)), dev("d3", "v3", 1_000, f(12))])).linea;
  assert.equal(perdida.monto, 0);
  assert.equal(perdida.desglose!.reembolsos!.baja, undefined);
});

test("un reembolso sin venta atada también se nombra, y el detalle para mandar los lleva", () => {
  const { persona, linea } = calc(diciembre([...DOS, dev("d5", undefined, 100, f(19))]));
  assert.equal(linea.desglose!.reembolsos!.items[2].cliente, "Reembolso sin venta");
  const txt = informeParaEnviar(persona, PER);
  assert.match(txt, /Reembolsos a clientes, ya descontados adentro de los costos \(3\):/);
  assert.match(txt, /• 12\/12 · Cliente Dos · Curso · −US\$ 2\.000/);
});

/* La raíz: ningún renglón que salga del profit puede restar un reembolso sin nombrarlo, ni callarlo en su regla. */
test("todo lo que se cobra del profit nombra los reembolsos y lo dice en la regla", () => {
  const e = diciembre(DOS);
  for (const [quien, c] of [["trafico", "c_t"], ["socio", "c_s"]]) {
    const { linea } = calc(e, quien, c);
    const costo = JSON.stringify(linea.desglose!.pasos);
    assert.match(costo, /Devoluciones/);
    assert.equal(linea.desglose!.reembolsos!.total, 3_000, quien);
    assert.match(describirConcepto(e.honorarios.find((h) => h.miembroId === quien)!.conceptos[0], e as never), /reembolsos a clientes ya descontados/);
  }
});

test("al cargar un reembolso se sabe a quiénes les baja por el profit: los que cobran ese día", () => {
  const e = diciembre([]);
  assert.deepEqual(cobranDelProfit(e, "2026-12-18").map((x) => [x.nombre, x.tasa]), [["Socio Prueba", 0.1], ["Tráfico Prueba", 0.05]]);
  assert.deepEqual(cobranDelProfit(e, "2026-10-18").map((x) => x.miembroId), ["socio"], "la regla de tráfico arranca en noviembre");
  e.equipo[1].activo = false;
  assert.deepEqual(cobranDelProfit(e, "2026-12-18").map((x) => x.miembroId), ["trafico"], "quien ya no está no aparece");
  assert.deepEqual(cobranDelProfit({ ...e, honorarios: [] }, "2026-12-18"), [], "quien no ve lo que cobra cada uno no ve nada de esto");
});
