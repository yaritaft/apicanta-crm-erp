import { test } from "node:test";
import assert from "node:assert/strict";
import { cuerpoEvento, ErrorCalendario } from "../src/lib/google-calendario-servidor";
import { puedeAgendar, PERMISOS_CALENDARIO } from "../src/lib/google-empresa";

const G = "https://www.googleapis.com/auth/";

test("conectar mi calendario pide leer y agendar eventos, nada más", () => {
  assert.deepEqual(PERMISOS_CALENDARIO, ["openid", "email", G + "calendar.readonly", G + "calendar.events"]);
  assert.equal(puedeAgendar(`openid ${G}calendar.readonly`), false);
  assert.equal(puedeAgendar(`openid ${G}calendar.readonly ${G}calendar.events`), true);
});

test("el evento va en hora de Argentina, con Meet e invitados válidos", () => {
  const b = cuerpoEvento({ titulo: "1 a 1", inicio: "2026-12-11T15:00", fin: "2026-12-11T15:30", invitados: ["DANTE@apicanta.com", "no-es-mail"], conMeet: true }, true);
  assert.deepEqual(b.start, { dateTime: "2026-12-11T15:00:00", timeZone: "America/Argentina/Buenos_Aires" });
  assert.deepEqual(b.attendees, [{ email: "dante@apicanta.com" }]);
  assert.ok((b.conferenceData as { createRequest: unknown }).createRequest);
});

test("todo el día: Google quiere el fin al día siguiente", () => {
  const b = cuerpoEvento({ titulo: "Vacaciones", inicio: "2026-12-24", fin: "2026-12-26", todoElDia: true }, true);
  assert.deepEqual(b.end, { date: "2026-12-27" });
});

test("sin título, sin hora o con el fin antes del inicio, no se crea", () => {
  assert.throws(() => cuerpoEvento({ inicio: "2026-12-11T15:00", fin: "2026-12-11T16:00" }, true), ErrorCalendario);
  assert.throws(() => cuerpoEvento({ titulo: "x" }, true), ErrorCalendario);
  assert.throws(() => cuerpoEvento({ titulo: "x", inicio: "2026-12-11T16:00", fin: "2026-12-11T15:00" }, true), ErrorCalendario);
  assert.doesNotThrow(() => cuerpoEvento({ titulo: "otro nombre" }, false)); // cambiar sólo el título
});
