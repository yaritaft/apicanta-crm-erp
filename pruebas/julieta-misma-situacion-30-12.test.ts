import test from "node:test";
import assert from "node:assert/strict";
import { indiceDeSituaciones } from "@/lib/situacion-alumno";
import type { Cuota, Venta } from "@/lib/types";

/* Julieta corre en su propio servidor con una copia de la regla (servicios/martina/src/situaciones.mjs). El 30/12 daba 7 reservas de más:
   la app contaba como baja la reserva dada por incobrable desde el 11/12 y a la copia nadie se lo pasó. Esta prueba arma todas las
   combinaciones y exige que las dos digan lo mismo de cada alumno: si la regla cambia en la app, falla hasta cambiarla allá también. */

type Fila = Record<string, unknown>;
const ESTADOS = ["activo", "pausado", "graduado", "egresado", "baja", "equipo"];
const FOLLOW_UPS = [null, "", "Onboarding", "RESERVA", "Reserva", "OUTBOARDING", "Outbording", "Caso de éxito", "No renueva"];
const VENTAS = [null, "activa", "cancelada", "reembolsada"];
const c = (esReserva: boolean, estado: string, monto: number, notas?: string): Fila => ({ esReserva, estado, monto, notas: notas ?? null });
const CUOTAS: Fila[][] = [
  [],
  [c(true, "pagada", 100)],
  [c(true, "pagada", 500)],
  [c(true, "pendiente", 100)],
  [c(true, "pagada", 100), c(false, "pendiente", 400)],
  [c(true, "pagada", 100), c(false, "pagada", 400)],
  [c(true, "pagada", 100), c(false, "cancelada", 400)],
  [c(true, "pagada", 100), c(false, "cancelada", 400, "Incobrable: no contesta")],
  [c(true, "pagada", 500), c(false, "cancelada", 400, "Incobrable: no contesta")],
  [c(true, "pagada", 100), c(false, "cancelada", 200, "Incobrable: no contesta"), c(false, "pendiente", 200)],
  [c(true, "pagada", 100), c(false, "cancelada", 200, "Incobrable: no contesta"), c(false, "cancelada", 200)],
  [c(true, "pagada", 100), c(false, "cancelada", 200, "Incobrable: no contesta"), c(false, "pagada", 200)],
  [c(true, "pagada", 100), c(true, "cancelada", 100, "Incobrable: no contesta")],
];

test("Julieta y la app dicen la misma situación de cada alumno", async () => {
  const ruta = "../servicios/martina/src/situaciones.mjs";
  const { alumnosPorSituacion } = await import(ruta);
  const productos = [{ id: "p", precioLista: 497 }, { id: "sin-precio", precioLista: 0 }];
  const alumnos: Fila[] = [], seguimiento_alumnos: Fila[] = [], ventas: Fila[] = [], cuotas: Fila[] = [];
  for (const estado of ESTADOS) for (const followUp of FOLLOW_UPS) for (const venta of VENTAS) for (const [i, suyas] of CUOTAS.entries()) for (const p of productos) {
    if (!venta && (i > 0 || p.id !== "p")) continue;
    const id = `a${alumnos.length}`;
    alumnos.push({ id, nombre: id, estado, ventaId: venta ? `v-${id}` : null });
    if (followUp !== null) seguimiento_alumnos.push({ alumnoId: id, followUp });
    if (venta) ventas.push({ id: `v-${id}`, estado: venta, productoId: p.id });
    if (venta) suyas.forEach((q, n) => cuotas.push({ ...q, id: `${id}-${n}`, ventaId: `v-${id}` }));
  }
  const enLaApp = indiceDeSituaciones({
    seguimientos: seguimiento_alumnos as { alumnoId: string; followUp: string }[], ventas: ventas as unknown as Venta[], cuotas: cuotas as unknown as Cuota[], productos,
  });
  /* La base de mentira sólo devuelve las columnas que se piden: si a la copia le falta pedir una, se nota. */
  const tablas: Record<string, Fila[]> = { alumnos, seguimiento_alumnos, ventas, cuotas, productos };
  const base = (t: Record<string, Fila[]>) => ({
    pedir: async (tabla: string, { query }: { query: string }) => {
      const q = new URLSearchParams(query), desde = Number(q.get("offset")), columnas = q.get("select")!.split(",");
      return { ok: true, datos: (t[tabla] ?? []).slice(desde, desde + 1000).map((f) => Object.fromEntries(columnas.map((k) => [k, f[k]]))) };
    },
  });
  const de = (filas: Fila[], campo: string) => { const m = new Map<unknown, Fila[]>(); for (const f of filas) m.set(f[campo], [...(m.get(f[campo]) ?? []), f]); return m; };
  const segDe = de(seguimiento_alumnos, "alumnoId"), ventaDe = de(ventas, "id"), cuotasDe = de(cuotas, "ventaId");
  const nombre: Record<string, string> = { graduado: "egresado" };
  const esperado: Record<string, number> = { activo: 0, reserva: 0, pausado: 0, egresado: 0, baja: 0, equipo: 0 };
  const distintos: string[] = [];
  const situaciones = new Map<string, string>();
  for (const a of alumnos) {
    const s = enLaApp(a as never);
    situaciones.set(a.id as string, nombre[s] ?? s);
    esperado[nombre[s] ?? s] += 1;
  }
  assert.ok(Object.values(esperado).every((n) => n > 0), "las combinaciones tienen que cubrir todas las situaciones");
  /* Uno por uno, no sólo los totales: dos errores opuestos se taparían. */
  for (const a of alumnos) {
    const r = await alumnosPorSituacion(base({ alumnos: [a], seguimiento_alumnos: segDe.get(a.id) ?? [], ventas: ventaDe.get(a.ventaId) ?? [], cuotas: cuotasDe.get(a.ventaId) ?? [], productos }));
    const suya = Object.keys(r.porSituacion).find((k) => r.porSituacion[k] === 1);
    if (suya !== situaciones.get(a.id as string)) distintos.push(`${JSON.stringify(a)}: app ${situaciones.get(a.id as string)}, Julieta ${suya}`);
  }
  assert.deepEqual(distintos.slice(0, 5), []);
  assert.deepEqual((await alumnosPorSituacion(base(tablas))).porSituacion, esperado);
});
