import test from "node:test";
import assert from "node:assert/strict";
import { alumnosQueCoinciden, esSuContrato, mejorContrato, palabras } from "@/lib/contrato-de-cliente";

/* Julieta busca el contrato de un cliente para contestar en Slack (Juan, 10/12: un closer preguntó por el contrato de un cliente). */

test("el contrato de una persona: dice «contrato» y tiene dos palabras de su nombre, sin importar tildes", () => {
  assert.deepEqual(palabras("Tomás Gómez Ruiz"), ["tomas", "gomez", "ruiz"]);
  assert.equal(esSuContrato("Contrato de Mentoría - Hackear AI Tomas Gomez Ruiz.pdf", "Tomas Gomez Ruiz"), true);
  assert.equal(esSuContrato("Contrato de Mentoría - Tomás Pablo Ibarra.pdf", "Tomas Gomez Ruiz"), false, "con un solo nombre en común no alcanza");
  assert.equal(esSuContrato("Factura Tomas Gomez.pdf", "Tomas Gomez"), false, "tiene que ser un contrato");
  assert.equal(esSuContrato("Contrato - Luis Ernesto Vera Gomez.pdf", "Ana Belén Soto Gómez"), false);
});

test("de varios, el que más se parece y, a igualdad, el más nuevo", () => {
  const a = [
    { titulo: "Contrato de Mentoría - Ana Belén Soto Gómez.pdf", fecha: "2026-10-01" },
    { titulo: "Contrato de Mentoría - Hackear AI Ana Belen Soto Gomez.pdf", fecha: "2026-11-01" },
    { titulo: "Contrato - Ana Soto.pdf", fecha: "2026-12-01" },
  ];
  assert.equal(mejorContrato(a, "Ana Belén Soto Gómez")?.fecha, "2026-11-01");
  assert.equal(mejorContrato(a, "Pedro Lanza"), null);
});

test("qué alumno es: el nombre exacto gana, si no todas las palabras, y por mail sólo el mismo mail", () => {
  const l = [
    { nombre: "Tomas Gomez Ruiz", email: "tgomez@ejemplo.com" },
    { nombre: "Tomás Pablo Ibarra", email: "tpi@ejemplo.com" },
    { nombre: "Tomás Gómez", email: "otro@ejemplo.com" },
  ];
  assert.deepEqual(alumnosQueCoinciden(l, "tomas gomez").map((a) => a.email), ["otro@ejemplo.com"], "el exacto, aunque haya otro que también tiene esas palabras");
  assert.deepEqual(alumnosQueCoinciden(l, "Gomez Ruiz").map((a) => a.email), ["tgomez@ejemplo.com"]);
  assert.equal(alumnosQueCoinciden(l, "Tomás").length, 3, "con sólo el nombre de pila son varios: hay que preguntar cuál");
  assert.deepEqual(alumnosQueCoinciden(l, "TPI@ejemplo.com").map((a) => a.nombre), ["Tomás Pablo Ibarra"]);
  assert.equal(alumnosQueCoinciden(l, "").length, 0);
});
