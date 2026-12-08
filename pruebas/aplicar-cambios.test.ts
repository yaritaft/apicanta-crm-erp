import test from "node:test";
import assert from "node:assert/strict";
import { pedidoDeReemplazo } from "@/lib/aplicar-cambios";

/* Los cambios aprobados de Martina (08/12): cada tipo de documento con su API, texto exacto (mayúsculas incluidas),
   y lo que no se puede editar desde la app queda dicho. */

const base = { driveId: "abc/def", buscar: "garantía de 14 días", reemplazar: "garantía de 30 días" };

test("un Doc y una presentación usan replaceAllText con mayúsculas exactas", () => {
  for (const [mime, host] of [["application/vnd.google-apps.document", "docs.googleapis.com/v1/documents/"], ["application/vnd.google-apps.presentation", "slides.googleapis.com/v1/presentations/"]] as const) {
    const p = pedidoDeReemplazo({ ...base, driveMime: mime });
    assert.ok(!("error" in p));
    assert.ok(p.url.includes(host) && p.url.includes("abc%2Fdef") && p.url.endsWith(":batchUpdate"));
    assert.deepEqual(p.cuerpo, { requests: [{ replaceAllText: { containsText: { text: base.buscar, matchCase: true }, replaceText: base.reemplazar } }] });
    assert.equal(p.veces({ replies: [{ replaceAllText: { occurrencesChanged: 3 } }] }), 3);
    assert.equal(p.veces({}), 0);
  }
});

test("una planilla usa findReplace en todas las hojas", () => {
  const p = pedidoDeReemplazo({ ...base, driveMime: "application/vnd.google-apps.spreadsheet" });
  assert.ok(!("error" in p));
  assert.deepEqual(p.cuerpo, { requests: [{ findReplace: { find: base.buscar, replacement: base.reemplazar, matchCase: true, allSheets: true } }] });
  assert.equal(p.veces({ replies: [{ findReplace: { occurrencesChanged: 2 } }] }), 2);
});

test("un PDF o un Word subido no se edita: se explica que va a mano", () => {
  for (const mime of ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]) {
    const p = pedidoDeReemplazo({ ...base, driveMime: mime });
    assert.ok("error" in p && /a mano/.test(p.error));
  }
});
