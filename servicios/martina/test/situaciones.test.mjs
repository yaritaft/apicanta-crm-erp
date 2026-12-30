import test from "node:test";
import assert from "node:assert/strict";
import { situacionDelAlumno, alumnosPorSituacion } from "../src/situaciones.mjs";

test("quien pasó al equipo no es baja ni activo", () => {
  assert.equal(situacionDelAlumno({ estado: "equipo" }), "equipo");
  assert.equal(situacionDelAlumno({ estado: "Equipo", ventaDeBaja: true }), "equipo");
  assert.equal(situacionDelAlumno({ estado: "equipo", followUp: "Outboarding" }), "baja");
  assert.equal(situacionDelAlumno({ estado: "activo" }), "activo");
  assert.equal(situacionDelAlumno({ estado: "cancelado" }), "baja");
});

test("cuenta y lista a los del equipo aparte", async () => {
  const tablas = { alumnos: [{ id: "a", nombre: "Ana", estado: "activo" }, { id: "b", nombre: "Beto", estado: "equipo" }, { id: "c", nombre: "Ciro", estado: "baja" }] };
  const yo = { pedir: async (t) => ({ ok: true, datos: tablas[t] ?? [] }) };
  const r = await alumnosPorSituacion(yo, { situacion: "equipo" });
  assert.deepEqual(r.porSituacion, { activo: 1, reserva: 0, pausado: 0, egresado: 0, baja: 1, equipo: 1 });
  assert.deepEqual(r.equipo.map((x) => x.nombre), ["Beto"]);
});

test("la reserva dada por incobrable es baja; con algo por cobrar sigue siendo reserva", async () => {
  const cuota = (ventaId, n, esReserva, estado, notas) => ({ id: `${ventaId}${n}`, ventaId, monto: 100, esReserva, estado, notas });
  const tablas = {
    alumnos: ["a", "b"].map((id) => ({ id, nombre: id, estado: "activo", ventaId: `v${id}` })),
    seguimiento_alumnos: ["a", "b"].map((alumnoId) => ({ alumnoId, followUp: "RESERVA" })),
    ventas: ["va", "vb"].map((id) => ({ id, estado: "activa" })),
    cuotas: [cuota("va", 1, true, "pagada"), cuota("va", 2, false, "cancelada", "Incobrable: no contesta"),
      cuota("vb", 1, true, "pagada"), cuota("vb", 2, false, "cancelada", "Incobrable: no contesta"), cuota("vb", 3, false, "pendiente")],
  };
  const r = await alumnosPorSituacion({ pedir: async (t) => ({ ok: true, datos: tablas[t] ?? [] }) });
  assert.deepEqual([r.porSituacion.baja, r.porSituacion.reserva, r.porSituacion.activo], [1, 1, 0]);
});
