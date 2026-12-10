import test from "node:test";
import assert from "node:assert/strict";
import { bloquesDeCambio, contexto, HERR_CAMBIOS, idDeDrive, vecesEn } from "../src/cambios.mjs";

/* Los cambios de documentos (08/12): Julieta propone, la gente aprueba en Slack, el ERP escribe. */

test("el id de Drive sale del link de un Doc, de una presentación, de ?id= o pelado", () => {
  assert.equal(idDeDrive("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUv/edit"), "1AbCdEfGhIjKlMnOpQrStUv");
  assert.equal(idDeDrive("https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUv/edit#slide=id.p"), "1AbCdEfGhIjKlMnOpQrStUv");
  assert.equal(idDeDrive("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUv"), "1AbCdEfGhIjKlMnOpQrStUv");
  assert.equal(idDeDrive("1AbCdEfGhIjKlMnOpQrStUv"), "1AbCdEfGhIjKlMnOpQrStUv");
  assert.equal(idDeDrive("la garantía"), null);
  assert.equal(idDeDrive(""), null);
});

test("cuenta las veces exactas (mayúsculas y acentos importan) y muestra el contexto", () => {
  const t = "La garantía es de 14 días. Garantía de 14 días. la garantía es de 14 días.";
  assert.equal(vecesEn(t, "garantía es de 14 días"), 2);
  assert.equal(vecesEn(t, "Garantía de 14"), 1);
  assert.equal(vecesEn(t, "garantia"), 0);
  assert.equal(vecesEn("", "x"), 0);
  assert.equal(vecesEn("aaaa", "aa"), 2);
  assert.match(contexto("x".repeat(300) + "OBJETIVO" + "y".repeat(300), "OBJETIVO"), /^….*OBJETIVO.*…$/);
  assert.equal(contexto("nada", "OBJETIVO"), null);
});

test("la tarjeta: con botones mientras espera (Aprobar con confirmación); sin botones y con el resultado después", () => {
  const c = { id: "mcam_1", titulo: "Manual de cobros", enlace: "https://docs.google.com/x", driveMime: "application/vnd.google-apps.document",
    buscar: "14 días", reemplazar: "30 días", veces: 2, propuestoPor: "yari@x.com", motivo: "Cambió la garantía", estado: "propuesto" };
  const b = bloquesDeCambio(c);
  const acciones = b.find((x) => x.type === "actions");
  assert.ok(acciones);
  assert.deepEqual(acciones.elements.map((e) => e.action_id), ["aprobar_cambio", "descartar_cambio"]);
  assert.ok(acciones.elements[0].confirm, "aprobar pide confirmación");
  assert.match(JSON.stringify(b), /2 veces/);
  const hecho = bloquesDeCambio({ ...c, estado: "aplicado", decididoPor: "manuel@x.com", resultado: "Listo: se cambió 2 veces." });
  assert.ok(!hecho.some((x) => x.type === "actions"));
  assert.match(JSON.stringify(hecho), /Aplicado.*lo aprobó manuel@x\.com.*se cambió 2 veces/);
  assert.match(JSON.stringify(bloquesDeCambio({ ...c, estado: "descartado", decididoPor: "j@x.com" })), /lo descartó j@x\.com/);
});

test("la herramienta pide documento, texto viejo exacto, nuevo y motivo, y deja claro que no cambia nada sola", () => {
  assert.deepEqual(HERR_CAMBIOS.input_schema.required.sort(), ["buscar", "documento", "motivo", "reemplazar"]);
  assert.match(HERR_CAMBIOS.description, /NO lo cambia/);
  assert.match(HERR_CAMBIOS.description, /aprueban/);
});
