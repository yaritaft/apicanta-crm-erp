import test from "node:test";
import assert from "node:assert/strict";
import { quienCancelo } from "@/lib/calendly-sync";
import { sinNoSePresento } from "@/lib/resell-estado";

/* Lili, 16/12: saber si el alumno desistió. Calendly dice quién canceló (el invitado o el anfitrión); el aviso de la base lo cuenta. */
test("quién canceló: el alumno, el closer, o nada si no se canceló o Calendly no lo dice", () => {
  assert.deepEqual(quienCancelo({ status: "canceled", cancellation: { canceled_by: "Julian Rentería", canceler_type: "invitee", reason: "" } }),
    { canceladaPor: "Julian Rentería", canceloElInvitado: true });
  assert.deepEqual(quienCancelo({ status: "canceled", cancellation: { canceled_by: "Valentín Abadía", canceler_type: "host" } }),
    { canceladaPor: "Valentín Abadía", canceloElInvitado: false });
  assert.deepEqual(quienCancelo({ status: "canceled", cancellation: { reason: "x" } }), {});
  assert.deepEqual(quienCancelo({ status: "active", cancellation: { canceled_by: "x", canceler_type: "invitee" } }), {});
});

test("sinNoSePresento saca sólo ese estado, con o sin tilde", () => {
  assert.equal(sinNoSePresento("No se presentó"), "");
  assert.equal(sinNoSePresento("Seguimiento, no se presento, 2da Agenda"), "Seguimiento, 2da Agenda");
  assert.equal(sinNoSePresento("Renueva"), "Renueva");
});
