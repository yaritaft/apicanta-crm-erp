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
