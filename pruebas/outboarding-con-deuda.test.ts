import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { alumnosConDeudaEnOutboarding } from "@/lib/outboarding-con-deuda";
import type { Cuota, Venta } from "@/lib/types";

/* Aldana (15/12): un alumno que pasa a Outboarding debiendo aparece en Finanzas → Cobros para darle las cuotas por
   incobrables. La misma regla corre en la base (supabase/outboarding-con-deuda.sql) para el aviso de la campanita. */

const venta = (id: string, extra: Partial<Venta> = {}) => ({ id, estado: "activa", contactoId: "lead1", contactoNombre: "Ana", ...extra }) as Venta;
const cuota = (id: string, ventaId: string, monto: number, extra: Partial<Cuota> = {}) =>
  ({ id, ventaId, numero: 1, monto, estado: "pendiente", esReserva: false, vence: "2026-11-01", ...extra }) as Cuota;

function datos(o: { followUp?: string; cuotas?: Cuota[]; pagos?: { cuotaId: string; monto: number }[]; ventas?: Venta[] } = {}) {
  return {
    alumnos: [{ id: "a1", nombre: "Ana", ventaId: "v1", leadId: "lead1" }],
    seguimientos: [{ alumnoId: "a1", followUp: o.followUp ?? "OUTBOARDING" }],
    ventas: o.ventas ?? [venta("v1")],
    cuotas: o.cuotas ?? [cuota("c1", "v1", 500), cuota("c2", "v1", 500, { numero: 2, vence: "2026-12-01" })],
    pagos: o.pagos ?? [],
  };
}

describe("alumnos en Outboarding con deuda", () => {
  it("suma lo que no pagó, descontando los pagos parciales", () => {
    const [a] = alumnosConDeudaEnOutboarding(datos({ pagos: [{ cuotaId: "c1", monto: 200 }] }));
    assert.equal(a.alumnoId, "a1");
    assert.equal(a.cuotas.length, 2);
    assert.equal(a.saldo, 800);
  });

  it("reconoce «Outbording» como venía del Airtable, y no a quien sigue cursando", () => {
    assert.equal(alumnosConDeudaEnOutboarding(datos({ followUp: " Outbording" })).length, 1);
    assert.equal(alumnosConDeudaEnOutboarding(datos({ followUp: "No renueva" })).length, 0);
  });

  it("sale de la lista cuando se paga todo o se da por incobrable", () => {
    assert.equal(alumnosConDeudaEnOutboarding(datos({ pagos: [{ cuotaId: "c1", monto: 500 }, { cuotaId: "c2", monto: 500 }] })).length, 0);
    const incobrables = [cuota("c1", "v1", 500, { estado: "cancelada", notas: "Incobrable: se fue" }), cuota("c2", "v1", 500, { estado: "cancelada", notas: "Incobrable: se fue" })];
    assert.equal(alumnosConDeudaEnOutboarding(datos({ cuotas: incobrables })).length, 0);
  });

  it("toma también otra venta activa del mismo lead, pero no las ventas canceladas", () => {
    const ventas = [venta("v1"), venta("v2"), venta("v3", { estado: "cancelada" })];
    const cuotas = [cuota("c1", "v1", 100), cuota("c2", "v2", 300), cuota("c3", "v3", 900)];
    const [a] = alumnosConDeudaEnOutboarding(datos({ ventas, cuotas }));
    assert.equal(a.saldo, 400);
    assert.deepEqual(a.cuotas.map((c) => c.cuota.id).sort(), ["c1", "c2"]);
  });
});
