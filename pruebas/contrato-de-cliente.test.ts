import test from "node:test";
import assert from "node:assert/strict";
import { alumnosQueCoinciden, esSuContrato, mejorContrato, palabras } from "@/lib/contrato-de-cliente";

/* Julieta busca el contrato de un cliente para contestar en Slack (Juan, 10/12: el caso de Mariano y Francisco Martínez). */

test("el contrato de una persona: dice «contrato» y tiene dos palabras de su nombre, sin importar tildes", () => {
  assert.deepEqual(palabras("Francisco Martínez Javier"), ["francisco", "martinez", "javier"]);
  assert.equal(esSuContrato("Contrato de Mentoría - Hackear AI Francisco Martinez Javier.pdf", "Francisco Martinez Javier"), true);
  assert.equal(esSuContrato("Contrato de Mentoría - Francisco Matías Aguirre.pdf", "Francisco Martinez Javier"), false, "con un solo nombre en común no alcanza");
  assert.equal(esSuContrato("Factura Francisco Martinez.pdf", "Francisco Martinez"), false, "tiene que ser un contrato");
  assert.equal(esSuContrato("Contrato - Juan Carlos Palomo Martinez.pdf", "Alan Alberto Ochoa Martínez"), false);
});

test("de varios, el que más se parece y, a igualdad, el más nuevo", () => {
  const a = [
    { titulo: "Contrato de Mentoría - Alan Alberto Ochoa Martínez.pdf", fecha: "2026-10-01" },
    { titulo: "Contrato de Mentoría - Hackear AI Alan Alberto Ochoa Martinez.pdf", fecha: "2026-11-01" },
    { titulo: "Contrato - Alan Ochoa.pdf", fecha: "2026-12-01" },
  ];
  assert.equal(mejorContrato(a, "Alan Alberto Ochoa Martínez")?.fecha, "2026-11-01");
  assert.equal(mejorContrato(a, "Gustavo Trejo"), null);
});

test("qué alumno es: el nombre exacto gana, si no todas las palabras, y por mail sólo el mismo mail", () => {
  const l = [
    { nombre: "Francisco Martinez Javier", email: "fmartinez@gmail.com" },
    { nombre: "Francisco Matías Aguirre", email: "fma@gmail.com" },
    { nombre: "Francisco Martínez", email: "otro@gmail.com" },
  ];
  assert.deepEqual(alumnosQueCoinciden(l, "francisco martinez").map((a) => a.email), ["otro@gmail.com"], "el exacto, aunque haya otro que también tiene esas palabras");
  assert.deepEqual(alumnosQueCoinciden(l, "Martinez Javier").map((a) => a.email), ["fmartinez@gmail.com"]);
  assert.equal(alumnosQueCoinciden(l, "Francisco").length, 3, "con sólo el nombre de pila son varios: hay que preguntar cuál");
  assert.deepEqual(alumnosQueCoinciden(l, "FMA@gmail.com").map((a) => a.nombre), ["Francisco Matías Aguirre"]);
  assert.equal(alumnosQueCoinciden(l, "").length, 0);
});
