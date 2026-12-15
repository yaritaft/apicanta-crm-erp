import test from "node:test";
import assert from "node:assert/strict";
import { mailLimpio, mailsDelAlumno, mailsQueFaltan } from "@/lib/mails-de-alumnos";
import { mailsDeZoomSinAtar, nombreParecido } from "@/lib/zoom-sin-atar";
import { agruparParticipantes, resumirAsistencia } from "@/lib/zoom-asistencia";
import { alumnoSeguroParaCv, candidatosParaCv } from "@/lib/revision-cv";

/* Liliana, 10/12 y 15/12: una alumna entra a Zoom con un mail que la app no conoce y figura sin una sola clase (la asistencia es condición de la
   garantía extendida); otro, al renovar, recibe una segunda cuenta de Wisboo; y Aldana carga CVs que no quedan atados a la ficha. Todo con
   nombres, mails y teléfonos inventados (el repositorio es público). */

const INVISIBLE = "⁠";

/* ---------- Un mail es un mail aunque traiga caracteres que no se ven ---------- */

test("un mail con caracteres invisibles es el mismo que sin ellos (tres alumnos perdían sus clases por eso)", () => {
  assert.equal(mailLimpio(`Ana.Prueba${INVISIBLE}@Mail.com `), "ana.prueba@mail.com");
  assert.equal(mailLimpio("﻿beto@mail.com"), "beto@mail.com");
  assert.equal(mailLimpio("sin-arroba"), "");
  assert.equal(mailLimpio(null), "");
  assert.deepEqual(mailsDelAlumno(`ana@mail.com${INVISIBLE}`, ["ANA@mail.com", "otro@mail.com", "", null]), ["ana@mail.com", "otro@mail.com"]);
});

test("la asistencia a Zoom cuenta aunque el mail de la ficha traiga un carácter invisible", () => {
  const clase = { reunion: "1", instancia: "i1", tema: "Clase", inicio: "2026-12-01T22:00:00Z" };
  const filas = agruparParticipantes(clase, [{ name: "Ana", user_email: "ana@mail.com", join_time: "2026-12-01T22:00:00Z", leave_time: "2026-12-01T23:00:00Z", duration: 3600 }]);
  assert.equal(filas[0].email, "ana@mail.com");
  const mails = new Set(mailsDelAlumno(`ana@mail.com${INVISIBLE}`));
  assert.ok(mails.has(filas[0].email));
  const r = resumirAsistencia([{ ...clase, participantes: 8, traidoEn: "2026-12-02T00:00:00Z" }], filas.filter((f) => mails.has(f.email)));
  assert.equal(r.asistio, 1);
});

/* ---------- Completar «Otros mails» con lo que se sabe de seguro ---------- */

test("se suman el mail del lead y el del contrato firmado; nunca el del equipo ni el principal de otro alumno", () => {
  const r = mailsQueFaltan({
    alumnos: [
      { id: "a1", email: "romi@trabajo.com", leadId: "l1", otrosMails: [] },
      { id: "a2", email: "carlos@mail.com", leadId: "l2", otrosMails: [] },
      { id: "a3", email: "dani@mail.com", leadId: "l3", otrosMails: ["dani2@mail.com"] },
    ],
    personas: [
      { id: "l1", mails: ["romi@hotmail.com", "ROMI@trabajo.com"] },
      { id: "l2", mails: ["dani@mail.com", "equipo@apicanta.com"] },
      { id: "l3", mails: ["dani2@mail.com"] },
    ],
    contratos: [
      { alumnoId: "a1", leadId: null, estado: "firmado", email: "romi.contrato@gmail.com" },
      { alumnoId: "a1", leadId: null, estado: "enviado", email: "sin-firmar@gmail.com" },
    ],
  });
  assert.deepEqual(r, [{ alumnoId: "a1", nuevos: [
    { mail: "romi@hotmail.com", origen: "su lead o contacto" }, { mail: "romi.contrato@gmail.com", origen: "su contrato firmado" },
  ] }]);
});

/* ---------- Los mails de Zoom que no son de nadie ---------- */

test("«Romi Peralta» es «Romina Sofia Peralta»; «Juan Cruz» no alcanza para saber de quién se habla", () => {
  assert.equal(nombreParecido("Romi Peralta", "Romina Sofia Peralta"), true);
  assert.equal(nombreParecido("Juan Cruz", "Juan Cruz Perez Lopez"), false, "dos palabras cortas: demasiado común");
  assert.equal(nombreParecido("Ana", "Ana Gomez"), false, "una sola palabra no alcanza");
  assert.equal(nombreParecido("Diego Gomez", "Diego Alejandro Gomez Lara"), true);
});

test("lista de sin atar: más clases primero, con a quién se parece; el equipo, los ya atados y los ignorados no aparecen", () => {
  const as = (email: string, nombre: string, instancia: string) => ({ email, nombre, instancia, inicio: "2026-12-01T22:00:00Z" });
  const lista = mailsDeZoomSinAtar(
    [
      as("romi@hotmail.com", "Romi Peralta", "i1"), as("romi@hotmail.com", "Romi Peralta", "i2"), as("romi@hotmail.com", "Romi Peralta", "i3"),
      as("ya@mail.com", "Ya Atada", "i1"),
      as("lili@apicanta.com", "Lili", "i1"),
      as("invitado@mail.com", "Invitado Raro", "i1"),
      as("ignorado@mail.com", "Ignorado Nombre", "i1"),
      as("desconocido@mail.com", "Persona Desconocida", "i1"), as("desconocido@mail.com", "Persona Desconocida", "i2"),
    ],
    [
      { id: "a1", nombre: "Romina Sofia Peralta", email: "romi@trabajo.com", estado: "activo" },
      { id: "a2", nombre: "Ya Atada", email: "x@mail.com", otrosMails: ["ya@mail.com"], estado: "activo" },
    ],
    { equipo: new Set(["invitado@mail.com"]), ignorados: new Set(["ignorado@mail.com"]) },
  );
  assert.deepEqual(lista.map((x) => [x.email, x.clases]), [["romi@hotmail.com", 3], ["desconocido@mail.com", 2]]);
  assert.deepEqual(lista[0].sugeridos, [{ alumnoId: "a1", nombre: "Romina Sofia Peralta", estado: "activo" }]);
  assert.deepEqual(lista[1].sugeridos, []);
});

/* ---------- CVs: de qué alumno es cada revisión ---------- */

const e = {
  alumnos: [
    { id: "a1", nombre: "Carolina Mendez Rios", email: "caro@mail.com", leadId: "l1" },
    { id: "a2", nombre: "Pedro Lopez", email: "pedro@mail.com", leadId: "l2" },
    { id: "a3", nombre: "Pedro Lopez", email: "pedro2@mail.com", leadId: "l3" },
    { id: "a4", nombre: "Lucia Fernandez", email: "lu@mail.com", leadId: undefined },
  ],
  leads: [
    { id: "l1", telefono: "+57 300 5550100" }, { id: "l2", telefono: "+54 9 11 5555-0002", contactoId: "c2" }, { id: "l3", telefono: "+54 9 11 5555-0003" },
  ],
  contactos: [{ id: "c2", telefono: "+54 9 11 5555-0002" }],
} as never;

test("CV: el teléfono, aunque esté escrito distinto, ata sola a quien corresponde", () => {
  const c = candidatosParaCv(e, { nombre: "Caro M.", telefono: "(300) 555-0100" });
  assert.equal(c[0].alumno.id, "a1");
  assert.equal(c[0].motivo, "telefono");
  assert.equal(alumnoSeguroParaCv(c)?.id, "a1");
});

test("CV: el nombre completo (en cualquier orden) ata sola; uno parecido sólo se ofrece; dos iguales no se adivinan", () => {
  assert.equal(alumnoSeguroParaCv(candidatosParaCv(e, { nombre: "Mendez Rios Carolina", telefono: "" }))?.id, "a1");
  const parecido = candidatosParaCv(e, { nombre: "Carolina Mendez", telefono: "" });
  assert.equal(parecido[0].motivo, "parecido");
  assert.equal(alumnoSeguroParaCv(parecido), null, "falta un apellido: lo confirma Aldana");
  const iguales = candidatosParaCv(e, { nombre: "Pedro Lopez", telefono: "" });
  assert.equal(iguales.length, 2);
  assert.equal(alumnoSeguroParaCv(iguales), null, "dos Pedro Lopez: no se sabe cuál es");
  /* Pero con su teléfono sí. */
  assert.equal(alumnoSeguroParaCv(candidatosParaCv(e, { nombre: "Pedro Lopez", telefono: "5491155550003" }))?.id, "a3");
});

test("CV: una sola palabra o un nombre que no está no ofrece nada", () => {
  assert.deepEqual(candidatosParaCv(e, { nombre: "Lucia", telefono: "" }), []);
  assert.deepEqual(candidatosParaCv(e, { nombre: "Alguien Inexistente", telefono: "123" }), []);
});
