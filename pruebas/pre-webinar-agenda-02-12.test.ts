import { test } from "node:test";
import assert from "node:assert/strict";
import { momentoDe, momentoDeLlamada, webinarsPorFecha } from "@/lib/momento-webinar";

/* Los webinars de producción (hora UTC; el vivo arranca a las 19 de Argentina). */
const W = [
  { id: "w2110", titulo: "Taller 21/10/2026 - Yari Taft", fecha: "2026-10-21T22:00:00Z", estado: "finalizado" },
  { id: "w1111", titulo: "Taller 11/11/2026 - Yari Taft", fecha: "2026-11-11T22:00:00Z", estado: "finalizado" },
  { id: "w2511", titulo: "Taller 25/11/2026 - Yari Taft", fecha: "2026-11-25T22:00:00Z", estado: "finalizado" },
  { id: "w0912", titulo: "Taller 09/12/2026 - Yari Taft", fecha: "2026-12-09T22:00:00Z", estado: "programado" },
] as const;
const orden = webinarsPorFecha(W);
const HOY = Date.parse("2026-12-02T12:00:00Z");

test("Pedro Ariel Dominguez: agendó con el link del vivo una hora después de que empezó → del webinar del 25/11, no pre del 09/12", () => {
  const m = momentoDe("2026-11-25T23:17:00Z", W, HOY, "w2511");
  assert.equal(m?.id, "webinar");
  assert.equal(m?.webinarId, "w2511");
  const l = momentoDeLlamada("2026-11-26T19:46:00Z", orden, "w2511");
  assert.equal(l?.id, "webinar");
});

test("sin el link (no se sabe de qué webinar vino), sigue la regla de siempre: el próximo", () => {
  assert.equal(momentoDe("2026-11-25T23:17:00Z", W, HOY)?.webinarId, "w0912");
});

test("Klever Ontaneda: agendó el 23/11 con el link de seguimiento del 21/10 (reusado) → pre-webinar del 25/11, aun después del vivo", () => {
  const l = momentoDeLlamada("2026-11-23T22:57:00Z", orden, "w2110");
  assert.equal(l?.id, "pre");
  assert.equal(l?.webinarId, "w2511");
  /* La persona, hoy, ya pasó por ese webinar. */
  assert.equal(momentoDe("2026-11-23T14:34:00Z", W, HOY, "w2110")?.id, "webinar");
});

test("Jose Flores: entró el 30/11 con el link viejo → pre-webinar del 09/12", () => {
  const l = momentoDeLlamada("2026-11-30T01:26:00Z", orden, "w2110");
  assert.equal(l?.id, "pre");
  assert.equal(l?.webinarId, "w0912");
  assert.equal(momentoDe("2026-11-30T01:26:00Z", W, HOY, "w2110")?.id, "pre");
});

test("seguimiento del 25/11 días después (Santiago Traba, 30/11) → del webinar del 25/11", () => {
  assert.equal(momentoDeLlamada("2026-11-30T20:13:00Z", orden, "w2511")?.id, "webinar");
});

test("una persona vieja que vuelve a agendar con el vivo: cuenta la hora de la agenda, no cuándo entró", () => {
  /* Francisco Arturo limón: lead del 08/10, agendó en el vivo del 25/11. */
  const l = momentoDeLlamada("2026-11-25T23:16:00Z", orden, "w2511");
  assert.equal(l?.webinarId, "w2511");
  assert.equal(l?.id, "webinar");
});

test("el link del 25/11 usado ANTES de que arranque el vivo → pre-webinar del 25/11", () => {
  const l = momentoDeLlamada("2026-11-25T20:00:00Z", orden, "w2511");
  assert.equal(l?.id, "pre");
  assert.equal(l?.webinarId, "w2511");
});

test("la clase cero del 11/11 agendada el 19/11 es de ese lanzamiento → del webinar", () => {
  assert.equal(momentoDeLlamada("2026-11-19T21:09:00Z", orden, "w1111")?.id, "webinar");
});
