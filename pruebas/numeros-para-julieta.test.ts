/* Julieta pide los números al ERP (/api/martina/metricas) y el ERP los saca con la misma cuenta del Dashboard: el estado armado
   con estadoDesdeTablas y el Contexto de kpis.ts. El 10/12 los sacó a mano y no contó la retención de Hotmart (US$ 1.700 menos). */
import test from "node:test";
import assert from "node:assert/strict";
import { estadoDesdeTablas } from "@/lib/estado-desde-tablas";
import { TABLAS } from "@/lib/tablas";
import { catalogo, Contexto, valorEn, type Corte } from "@/lib/kpis";

function estado(pagos: unknown[], devoluciones: unknown[] = []) {
  const porTabla: Record<string, unknown[]> = Object.fromEntries(TABLAS.map((t) => [t, []]));
  porTabla.procesadores = [
    { id: "proc_hotmart", nombre: "Hotmart", diasDeRetencion: 15 },
    { id: "proc_whop", nombre: "Whop" },
  ];
  porTabla.ventas = [{ id: "v1", fecha: "2026-11-01T15:00:00Z", estado: "activa", precioAcordado: 5000 }];
  porTabla.cuotas = [{ id: "c1", ventaId: "v1", monto: 5000, estado: "pagada" }];
  porTabla.pagos = pagos;
  porTabla.devoluciones = devoluciones;
  return estadoDesdeTablas(porTabla, {});
}
const pago = (id: string, fecha: string, monto: number, procesadorId: string) => ({ id, cuotaId: "c1", fecha, monto, feeMonto: 0, procesadorId });
const diciembre: Corte = { clave: "total", titulo: "Dic", desde: "2026-12-01", hasta: "2026-12-10", foto: false, total: true };

test("el cash collected de Julieta es el del Dashboard: Hotmart cuenta al acreditarse y el día es el de Argentina", () => {
  const e = estado([
    pago("p1", "2026-11-20T15:00:00Z", 1000, "proc_hotmart"), // se acredita el 05/12: cuenta en diciembre
    pago("p2", "2026-12-01T00:39:40Z", 1800, "proc_whop"),    // 30/11 21:39 en Argentina: es de noviembre
    pago("p3", "2026-12-05T15:00:00Z", 2000, "proc_whop"),
  ], [{ id: "d1", ventaId: "v1", fecha: "2026-12-06T15:00:00Z", monto: 300, estado: "confirmada" }]);
  const c = new Contexto(e, diciembre);
  assert.equal(c.entrado(), 3000);
  assert.equal(c.devuelto(), 300);
  assert.equal(c.cobrado(), 2700);
  const cc = catalogo(e).find((d) => d.id === "c_cc")!;
  assert.equal(valorEn(cc, c), 2700, "la métrica del Dashboard da lo mismo");
});
