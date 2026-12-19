import test from "node:test";
import assert from "node:assert/strict";
import { comisionaLoCobrado } from "@/lib/comision";
import { reversasDelMes } from "@/lib/devoluciones";
import { comisionesDelMes } from "@/lib/finanzas";
import { calcularLiquidacion, diferenciasDesdeElCierre, PREFIJO_DE_RESTO, rangoDePeriodo } from "@/lib/honorarios";
import { estadoVacio } from "@/lib/seed";
import { acciones } from "@/lib/store";
import type { Devolucion, EstadoApp, Liquidacion, Venta } from "@/lib/types";
import { concepto, esquema, estadoDePrueba, miembro, PERIODO } from "./estado-liquidacion";

/* ==================================================================
   Aldana, 18/12: pagó dos de tres cuotas, la tercera quedó incobrable y se canceló la venta. La liquidación de diciembre
   le descontaba a Nahuel la cuota de noviembre, ya cobrada y liquidada. Cancelar corta lo que falta cobrar, no lo que ya entró: lo
   cobrado sigue comisionando a todos, y sólo una devolución cargada lo descuenta.
   ================================================================== */

const SIGUIENTE = "2026-10";
const r = rangoDePeriodo(PERIODO);

/* El closer, el director, el setter, uno que cobra del profit general y uno del profit propio (la cadena de Nahuel). */
function base(): EstadoApp {
  const e = estadoDePrueba();
  return {
    ...e,
    equipo: [...e.equipo, miembro("nahuel", "Nahuel de prueba", "otro")],
    honorarios: [...e.honorarios, esquema("nahuel", [
      concepto({ id: "c_pp", tipo: "porcentaje", nombre: "Comisión del profit propio", tasa: 0.10, base: "profit", profitPropio: true, descuentaComisionDe: ["agus"], sinVentasSinComision: true }),
    ])],
  } as EstadoApp;
}
const con = (e: EstadoApp, id: string, cambios: Partial<Venta>): EstadoApp =>
  ({ ...e, ventas: e.ventas.map((v) => (v.id === id ? { ...v, ...cambios } : v)) });
const EN_LA_APP: Partial<Venta> = { estado: "cancelada", extra: { bajaEn: "2026-10-15T20:18:41.215Z", cuotasCanceladasConLaBaja: [] } };
const DE_LA_PLANILLA: Partial<Venta> = { estado: "cancelada", extra: { planilla: true } };
const totales = (e: EstadoApp) => calcularLiquidacion(e, PERIODO).personas.map((p) => [p.nombre, p.total]);
const cerrada = (e: EstadoApp): Liquidacion => ({
  id: "liq_sep", periodo: PERIODO, estado: "cerrada", entradas: {}, extras: [], corte: null, cerradaEn: "2026-10-01T12:00:00Z",
  resultado: calcularLiquidacion(e, PERIODO),
} as unknown as Liquidacion);
const devolucion = (monto: number, fecha = "2026-09-25T15:00:00.000Z"): Devolucion =>
  ({ id: "dev1", ventaId: "v1", monto, moneda: "USD", fecha, estado: "confirmada", creadoEn: fecha, extra: {} } as unknown as Devolucion);

test("cancelar en la app una venta ya cobrada no le cambia la liquidación a nadie", () => {
  const antes = base(), despues = con(antes, "v1", EN_LA_APP);
  assert.deepEqual(totales(despues), totales(antes));
  assert.deepEqual(comisionesDelMes(despues, r), comisionesDelMes(antes, r));
});

test("con el mes ya cerrado, cancelarla no genera ningún ajuste en el mes que sigue", () => {
  const antes = base(), liq = cerrada(antes);
  const despues = { ...con(antes, "v1", EN_LA_APP), liquidaciones: [liq] } as EstadoApp;
  assert.deepEqual(diferenciasDesdeElCierre(despues, liq), []);
  const lineas = calcularLiquidacion(despues, SIGUIENTE).personas.flatMap((p) => p.lineas);
  assert.deepEqual(lineas.filter((l) => l.clave.startsWith(PREFIJO_DE_RESTO)), []);
});

test("si la plata se devuelve, la comisión se revierte igual que en una venta activa", () => {
  const activa = { ...base(), devoluciones: [devolucion(3000)] } as EstadoApp;
  const baja = con(activa, "v1", EN_LA_APP);
  assert.ok(reversasDelMes(activa, r).length > 0);
  assert.deepEqual(reversasDelMes(baja, r).map((x) => x.partes.map((p) => [p.nombre, p.reversa])), reversasDelMes(activa, r).map((x) => x.partes.map((p) => [p.nombre, p.reversa])));
  assert.deepEqual(totales(baja), totales(activa));
  /* Devuelto todo, por esa venta al closer no le queda nada. */
  const deV1 = comisionesDelMes(baja, r).filter((c) => c.ventaId === "v1").reduce((a, c) => a + c.comisionCloser, 0);
  assert.ok(Math.abs(deV1) < 0.01, String(deV1));
});

test("las que la planilla trajo ya canceladas siguen sin comisionar: esos meses no se mueven", () => {
  const e = con(base(), "v1", DE_LA_PLANILLA);
  assert.equal(comisionesDelMes(e, r).some((c) => c.ventaId === "v1"), false);
  assert.equal(comisionaLoCobrado({ estado: "cancelada", extra: null }), false);
  assert.equal(comisionaLoCobrado({ estado: "cancelada" }), false);
  assert.equal(comisionaLoCobrado({ estado: "activa" }), true);
  assert.equal(comisionaLoCobrado({ estado: "reembolsada" }), true);
});

test("el camino real: «Cancelar venta» deja la marca de la baja y la liquidación queda igual", () => {
  const antes = base();
  assert.equal(acciones.importar(JSON.stringify({ ...estadoVacio(), ...antes })), true);
  const inicial = JSON.parse(acciones.exportar()) as EstadoApp;
  acciones.actualizar<Venta>("ventas", "v1", { estado: "cancelada" }, "Belén Godoy", "Se canceló la venta");
  const e = JSON.parse(acciones.exportar()) as EstadoApp;
  const v = e.ventas.find((x) => x.id === "v1")!;
  assert.equal(v.estado, "cancelada");
  assert.equal(typeof v.extra?.bajaEn, "string");
  assert.deepEqual(totales(e), totales(inicial));
});

test("editar una venta que sigue cancelada no le saca la marca", () => {
  assert.equal(acciones.importar(JSON.stringify({ ...estadoVacio(), ...con(base(), "v1", EN_LA_APP) })), true);
  acciones.actualizar<Venta>("ventas", "v1", { notas: "Aclaración" }, "Belén Godoy", "Nota");
  const v = (JSON.parse(acciones.exportar()) as EstadoApp).ventas.find((x) => x.id === "v1")!;
  assert.equal(comisionaLoCobrado(v), true);
});
