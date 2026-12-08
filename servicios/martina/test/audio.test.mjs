import { test } from "node:test";
import assert from "node:assert/strict";
import { limpiarRepeticiones } from "../src/audio.mjs";

test("saca la frase que Whisper inventa y repite al final", () => {
  const crudo = "Ah, y el miércoles hacemos un ensayo.\nGracias Martí, cualquier cosa me preguntas.\nGracias Martí, el miércoles a la tarde.\n\n" + "Gracias Martí, el miércoles a la tarde.\n".repeat(8);
  assert.equal(limpiarRepeticiones(crudo), "Ah, y el miércoles hacemos un ensayo.\nGracias Martí, cualquier cosa me preguntas.");
});
test("dos líneas iguales seguidas quedan en una y lo demás no se toca", () => {
  assert.equal(limpiarRepeticiones("hola Marti\nhola Marti\nla landing para el jueves"), "hola Marti\nla landing para el jueves");
  assert.equal(limpiarRepeticiones("una cosa\notra cosa"), "una cosa\notra cosa");
});
