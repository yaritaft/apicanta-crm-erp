import test from "node:test";
import assert from "node:assert/strict";
import { bloquesDeCambio, contexto, HERR_CAMBIOS, idDeDrive, vecesEn } from "../src/cambios.mjs";

/* Los cambios de documentos (08/12): Martina propone, la gente aprueba en Slack, el ERP escribe. */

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

/* Búsqueda exacta (09/12): para no dejarse ningún documento al proponer cambios. */
import { frasesDe, resumenDeBusqueda, HERR_BUSCAR_EXACTO } from "../src/cambios.mjs";

test("frasesDe: sin repetir, de 3 letras o más y hasta 6", () => {
  assert.deepEqual(frasesDe(["15 días", " 15 días ", "ab", "", "quince días"]), ["15 días", "quince días"]);
  assert.deepEqual(frasesDe("garantía"), ["garantía"]);
  assert.equal(frasesDe(["uno1", "dos2", "tres", "cuatro", "cinco", "seis", "siete"]).length, 6);
});

test("resumenDeBusqueda: exactas, con otras mayúsculas, si se puede editar y el total", () => {
  const r = resumenDeBusqueda([
    { id: "wdoc_a", titulo: "Manual de cobros", driveMime: "application/vnd.google-apps.document", exactas: 2, todas: 3, muestra: "la garantía\n es de  15 días" },
    { id: "wdoc_b", titulo: "Contrato", driveMime: "application/pdf", exactas: 1, todas: 1, muestra: null },
    { id: "wdoc_c", titulo: "Guía", driveMime: null, exactas: 0, todas: 1, muestra: "Garantía" },
  ]);
  assert.equal(r.cuantos, 3);
  assert.equal(r.vecesExactas, 3);
  assert.deepEqual(r.documentos[0], { doc: "wiki:wdoc_a", titulo: "Manual de cobros", tipo: "Doc", editable: true, exactas: 2, conOtrasMayusculas: 1, muestra: "la garantía es de 15 días" });
  assert.equal(r.documentos[1].editable, false);
  assert.equal(r.documentos[1].tipo, "PDF");
  assert.equal(r.documentos[2].tipo, "de la app");
});

test("la herramienta pide frases y avisa que es para no dejarse documentos", () => {
  assert.equal(HERR_BUSCAR_EXACTO.name, "buscar_texto_exacto");
  assert.deepEqual(HERR_BUSCAR_EXACTO.input_schema.required, ["frases"]);
  assert.match(HERR_BUSCAR_EXACTO.description, /TODOS/);
});

/* Copias semanales (09/12): Martina avisa cada resultado y si se atrasan. */
import { textoDeRespaldo, atrasoDeCopia } from "../src/cambios.mjs";

test("textoDeRespaldo: tilde o cruz según cómo salió, y de qué es", () => {
  assert.equal(textoDeRespaldo({ tipo: "base", ok: true, resumen: "118 tablas iguales." }), "✅ *Copia semanal de la base:* 118 tablas iguales.");
  assert.match(textoDeRespaldo({ tipo: "drive", ok: false, resumen: "falló" }), /^❌ \*Copia semanal del Drive:\*/);
});

test("atrasoDeCopia: sin copia o con más de 8 días avisa; al día no", () => {
  const ahora = Date.parse("2026-12-20T12:00:00Z");
  assert.equal(atrasoDeCopia(null, ahora), "todavía no hay ninguna copia buena.");
  assert.equal(atrasoDeCopia("2026-12-13T07:30:00Z", ahora), null);
  assert.equal(atrasoDeCopia("2026-12-10T07:30:00Z", ahora), "la última copia buena es de hace 10 días.");
});
