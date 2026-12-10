// La pasada del archivo de Fathom vuelve a mirar los últimos 3 días cada 30 min (reuniones compartidas tarde).
import { test } from "node:test";
import assert from "node:assert/strict";
const { proximaPasada } = await import("../src/archivo-fathom.mjs");
const AHORA = Date.parse("2026-12-10T16:30:00Z");

test("sin repaso reciente, arranca desde 3 días atrás", () => {
  const p = proximaPasada({ desde: "2026-12-10T16:00:00Z", techo: "2026-12-10T16:16:00Z" }, AHORA);
  assert.equal(p.desde, "2026-12-07T16:30:00.000Z");
  assert.equal(p.repasoEn, "2026-12-10T16:30:00.000Z");
});

test("con repaso hace menos de 30 min, sigue desde lo último visto", () => {
  const p = proximaPasada({ desde: "2026-12-07T16:30:00Z", techo: "2026-12-10T16:16:00Z", repasoEn: "2026-12-10T16:10:00Z" }, AHORA);
  assert.equal(p.desde, "2026-12-10T16:16:00Z");
  assert.equal(p.repasoEn, undefined);
});

test("mientras trae la historia vieja no salta hacia adelante", () => {
  const p = proximaPasada({ desde: "2026-06-01T00:00:00Z", techo: "2026-07-15T00:00:00Z" }, AHORA);
  assert.equal(p.desde, "2026-07-15T00:00:00Z");
});
