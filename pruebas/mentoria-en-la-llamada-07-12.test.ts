import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/* Santi, 07/12: «no están esos estados, sobre todo en llamada necesitaba que estén, ya que veo todo de ahí». La mentoría (Caso de éxito /
   No logró resultado / No hizo la mentoría) sólo aparecía en la ficha si ya estaba cargada. Ahora cada llamada de resell de la ficha
   tiene su casillero con las tres opciones (MentoriaEditable), y la pastilla del estado no la repite. */

const vista = readFileSync("src/components/ficha/VistaLlamadas.tsx", "utf8");
const estado = readFileSync("src/components/estados/EstadoDeResell.tsx", "utf8");

test("mentoría en la llamada: cada rama de resell de la ficha (venta y otra llamada) muestra su casillero editable, sin repetirla en el estado", () => {
  const ramas = vista.match(/ver\.resell \? <>[^\n]*/g) ?? [];
  assert.equal(ramas.length, 2, "las dos maneras de mostrar una llamada en la ficha (Llamada y OtraLlamada)");
  for (const r of ramas) {
    assert.match(r, /<MentoriaEditable resell=\{ver\.resell\}/);
    assert.match(r, /<EstadoDeResell [^>]*sinMentoria/);
  }
  assert.doesNotMatch(vista, /ver\.resell \? <EstadoDeResell/, "ninguna llamada de resell queda sin el casillero de la mentoría");
});

test("mentoría en la llamada: el casillero ofrece las tres opciones de RESULTADOS_ALUMNO y guarda en el resell", () => {
  assert.match(estado, /export function MentoriaEditable/);
  assert.match(estado, /RESULTADOS_ALUMNO\.map/);
  assert.match(estado, /acciones\.guardarResell\(\{ \.\.\.resell, resultadoAlumno: nuevo \}\)/);
});
