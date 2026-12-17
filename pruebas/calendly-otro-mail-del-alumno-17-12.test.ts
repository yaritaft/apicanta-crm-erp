import test from "node:test";
import assert from "node:assert/strict";
import { ingresarInvitado } from "@/lib/calendly-sync";
import { idSesionCalendly, type EventoCalendly, type InvitadoCalendly } from "@/lib/calendly";
import { idResell } from "@/lib/resells";
import { ETAPAS } from "@/lib/seed";
import { BaseFalsa } from "../pruebas-estres/closer/base-falsa";

/* Lili (17/12): un alumno agendó su testimonio con Yari usando otro mail (el de su ficha era otro). La agenda entró, pero como una persona
   nueva: no llegó a su ficha ni a su testimonio. La app ya sabía que ese mail era suyo —estaba en «Otros mails» de su ficha y en una
   llamada vieja—, pero la entrada de Calendly sólo miraba el mail del contacto. Ahora mira también los mails del alumno y sus llamadas. */

const URI = (tipo: "scheduled_events" | "invitees", n: string) => tipo === "invitees" ? `https://api.calendly.com/scheduled_events/ev_${n}/invitees/inv_${n}` : `https://api.calendly.com/scheduled_events/ev_${n}`;
const evento = (n: string): EventoCalendly => ({
  uri: URI("scheduled_events", n), name: "Testimonio", status: "active", start_time: "2027-01-05T19:00:00.000Z", end_time: "2027-01-05T20:00:00.000Z",
  created_at: "2026-12-17T21:20:00.000Z", updated_at: "2026-12-17T21:20:00.000Z", location: null, event_memberships: [{ user_name: "Yari Taft" }],
});
const invitado = (n: string, nombre: string, email: string, telefono = "+54 223 555-0101"): InvitadoCalendly => ({
  uri: URI("invitees", n), email, name: nombre, status: "active", event: URI("scheduled_events", n), text_reminder_number: telefono,
  created_at: "2026-12-17T21:20:00.000Z", updated_at: "2026-12-17T21:20:00.000Z",
});

/* La base falsa con la función de la base que dice de qué alumno es un mail (alumno_de_resell): su mail o sus «Otros mails». */
function entorno({ otrosMails = [] as string[], llamadaVieja = false } = {}) {
  const db = new BaseFalsa();
  db.tablas.contactos = [{ id: "con_alumno", nombre: "Pedro Pablo Prueba", email: "pedro@gmail.com", telefono: "54119995550101", extra: {} }];
  db.tablas.leads = [{ id: "lead_alumno", contactoId: "con_alumno", nombre: "Pedro Pablo Prueba", email: "pedro@gmail.com", etapaId: "et_ganado" }];
  db.tablas.alumnos = [{ id: "alu_pedro", nombre: "Pedro Pablo Prueba", email: "pedro@gmail.com", leadId: "lead_alumno" }];
  db.tablas.seguimiento_alumnos = [{ id: "seg_alu_pedro", alumnoId: "alu_pedro", otrosMails }];
  db.tablas.testimonios = [{ id: "tes_pedro", alumnoId: "alu_pedro", followUp: "Pendiente de agendar", estadoVideo: "" }];
  db.tablas.sesiones = llamadaVieja
    ? [{ id: "ses_at_vieja", email: "pedro_pablo@hotmail.com", contactoId: "con_alumno", leadId: "lead_alumno", estado: "cancelada", creadoEn: "2026-09-09T23:30:00.000Z" }]
    : [];
  (db as unknown as { rpc: unknown }).rpc = async (nombre: string, args: { p_email?: string }) => {
    if (nombre !== "alumno_de_resell") return { data: [], error: null };
    const m = (args.p_email ?? "").trim().toLowerCase();
    const a = (db.tablas.alumnos ?? []).find((x) => String(x.email).toLowerCase() === m
      || (db.tablas.seguimiento_alumnos ?? []).some((s) => s.alumnoId === x.id && (s.otrosMails as string[]).some((o) => o.toLowerCase() === m)));
    return { data: a?.id ?? null, error: null };
  };
  const ctx = { db: db as never, webinars: [], etapas: ETAPAS.map(({ id, nombre, orden, esGanada, esPerdida }) => ({ id, nombre, orden, esGanada, esPerdida })), etapaSesion: "et_sesion" };
  const ingresar = (inv: InvitadoCalendly) => ingresarInvitado(inv.uri, { invitado: inv, evento: evento(inv.uri.split("inv_")[1]), desdeLaApi: true }, ctx);
  return { db, ingresar };
}

test("con un mail de sus «Otros mails»: la agenda queda en la persona del alumno, con su nombre, y el mail se suma a su contacto", async () => {
  const { db, ingresar } = entorno({ otrosMails: ["Pedro_Pablo@hotmail.com"] });
  const r = await ingresar(invitado("p1", "Pablo Prueba", "pedro_pablo@hotmail.com"));
  assert.equal(r.contactoId, "con_alumno");
  assert.equal(r.leadId, "lead_alumno", "no nace otra oportunidad");
  assert.equal(r.contactoNuevo, false);
  assert.equal(db.tablas.contactos!.length, 1, "no nace otra persona");
  assert.equal(db.tablas.leads!.length, 1);
  const sesion = db.fila("sesiones", idSesionCalendly(URI("invitees", "p1")))!;
  assert.equal(sesion.invitado, "Pedro Pablo Prueba");
  assert.deepEqual((db.fila("contactos", "con_alumno")!.extra as { emails?: string[] }).emails, ["pedro_pablo@hotmail.com"]);
  const rs = db.fila("resells", idResell(String(sesion.id)))!;
  assert.equal(rs.casoDeExito, true, "es su testimonio");
  assert.equal(rs.nombre, "Pedro Pablo Prueba");
});

test("con el mail de una llamada vieja suya (y nada en «Otros mails»): también es él", async () => {
  const { db, ingresar } = entorno({ llamadaVieja: true });
  const r = await ingresar(invitado("p2", "Pablo Prueba", "PEDRO_PABLO@hotmail.com"));
  assert.equal(r.contactoId, "con_alumno");
  assert.equal(r.leadId, "lead_alumno");
  assert.equal(db.tablas.contactos!.length, 1);
});

test("un mail que nadie conoce sigue naciendo como persona nueva", async () => {
  const { db, ingresar } = entorno({ otrosMails: ["pedro_pablo@hotmail.com"], llamadaVieja: true });
  const r = await ingresar(invitado("p3", "Otra Persona", "otra@x.com", "+54 11 4444-0000"));
  assert.notEqual(r.contactoId, "con_alumno");
  assert.equal(r.contactoNuevo, true);
  assert.equal(db.tablas.contactos!.length, 2);
});

test("si las llamadas con ese mail son de dos personas distintas, no elige ninguna", async () => {
  const { db, ingresar } = entorno({ llamadaVieja: true });
  db.tablas.contactos!.push({ id: "con_otro", nombre: "Otro", email: "otro@x.com", extra: {} });
  db.tablas.sesiones!.push({ id: "ses_otro", email: "pedro_pablo@hotmail.com", contactoId: "con_otro", creadoEn: "2026-10-01T00:00:00.000Z" });
  const r = await ingresar(invitado("p4", "Pablo Prueba", "pedro_pablo@hotmail.com", "+54 11 4444-0000"));
  assert.equal(r.contactoNuevo, true);
});
