import test from "node:test";
import assert from "node:assert/strict";
import { markdownASlack, mensajeSlackQc, partir } from "@/lib/qc/slack";
import { partesInforme } from "@/lib/qc/partes";
import { buscarQc, COLUMNAS_QC, filasQc } from "@/lib/qc/tabla";
import { ordenarFilas, pasaFiltros } from "@/lib/tabla-filtros";
import type { QcLlamada } from "@/lib/qc/prompt";

/* QC de llamadas (07/12): el informe largo va al panel y a Slack (#qc-llamadas, lo publica Julieta), y las llamadas se ven
   como un CRM con filtros tipo Excel y la búsqueda tolerante. */

const q = (x: Partial<QcLlamada>): QcLlamada => ({
  id: "g1", grabacionId: "g1", estado: "listo", objeciones: [], frasesNoCompra: [], prioridades: [], ...x,
});

test("el informe se parte en notas (PARTE 1) e informe (PARTE 2)", () => {
  const md = "## PARTE 1 — Notas\n- Gana 800\n\n## PARTE 2 — Control de calidad\n# Closer\nTexto";
  assert.deepEqual(partesInforme(md), { notas: "- Gana 800", informe: "# Closer\nTexto" });
  assert.deepEqual(partesInforme("Sólo informe"), { notas: null, informe: "Sólo informe" });
});

test("Slack no dibuja tablas ni títulos: una línea por fila y negrita", () => {
  const md = "## Etapas\n\n| Etapa | Nota | Cita |\n|---|---|---|\n| Apertura | 6/10 | «hola» [01:00] |\n| Cierre | 2/10 | — |\n\n**Top 3**\n- [ERP](https://x.com)";
  const s = markdownASlack(md);
  assert.match(s, /^\*Etapas\*/);
  assert.match(s, /• \*Apertura\* — Nota: 6\/10 · Cita: «hola» \[01:00\]/);
  assert.match(s, /• \*Cierre\* — Nota: 2\/10/);
  assert.match(s, /\*Top 3\*/);
  assert.match(s, /<https:\/\/x\.com\|ERP>/);
  assert.doesNotMatch(s, /\|---/);
});

test("el hilo se parte en mensajes de menos de 3.500 caracteres, sin perder texto", () => {
  const largo = Array.from({ length: 40 }, (_, i) => `Párrafo ${i} ${"x".repeat(300)}`).join("\n\n");
  const partes = partir(largo);
  assert.ok(partes.length > 1);
  for (const p of partes) assert.ok(p.length <= 3500, `parte de ${p.length}`);
  assert.equal(partes.join("\n\n"), largo);
  /* Una línea sola más larga que el tope también se corta. */
  assert.ok(partir("y".repeat(8000)).every((p) => p.length <= 3500));
});

test("el mensaje dice nota, etapas, si coincide con el CRM y lleva los links", () => {
  const m = mensajeSlackQc(q({
    closer: "Closer A", prospecto: "Prospecto B", notaGeneral: 3, notaApertura: 6, duracionMin: 48, fecha: "2026-12-01T16:15:00Z",
    resultadoSugerido: "Seguimiento de Pago", resumen: "Se perdió en el cierre.",
    objeciones: [{ categoria: "Dinero", cita: "Tengo deudas", minuto: "38:01", respuesta: "", resuelta: "no", siguioMarco: false, mejorRespuesta: null }],
    prioridades: [{ titulo: "Aislar la objeción", minuto: "38:01", porque: "", fraseSugerida: "" }],
  }), "# Informe\nTexto", { cargado: "Seguimiento Nutrición", linkFathom: "https://fathom.video/share/abc" });
  assert.equal(m.canal, "C0CQFD8TA6Q");
  assert.match(m.mensaje, /\*Closer A · Prospecto B · 3\/10\*/);
  assert.match(m.mensaje, /Apertura 6 · Descubr\. –/);
  assert.match(m.mensaje, /no coincide/);
  assert.match(m.mensaje, /Peor objeción: \*Dinero\* — «Tengo deudas» \(38:01\)/);
  assert.match(m.mensaje, /qc-llamadas\?llamada=g1\|Ver en el ERP/);
  assert.match(m.mensaje, /fathom\.video\/share\/abc\|Grabación de Fathom/);
  assert.deepEqual(m.hilo, ["*Informe*\nTexto"]);
  assert.ok(m.mensaje.length < 3500);
});

test("sin informe largo no hay hilo, y si coincide con el CRM no avisa", () => {
  const m = mensajeSlackQc(q({ resultadoSugerido: "Reserva" }), null, { cargado: "Reserva" });
  assert.deepEqual(m.hilo, []);
  assert.doesNotMatch(m.mensaje, /no coincide|hilo/);
});

test("la tabla: coincide con el CRM, filtra por la peor objeción y ordena por nota", () => {
  const lista = [
    q({ id: "a", sesionId: "s1", prospecto: "José Gómez", closer: "Mariano", notaGeneral: 7, resultadoSugerido: "Reserva" }),
    q({ id: "b", sesionId: "s2", prospecto: "Ana", closer: "Valentín", notaGeneral: 3, resultadoSugerido: "Reagendó",
      objeciones: [{ categoria: "Tiempo", cita: "lo pienso", minuto: "1:00", respuesta: "", resuelta: "parcial", siguioMarco: false, mejorRespuesta: null }] }),
    q({ id: "c", estado: "omitida", prospecto: "Interna" }),
  ];
  const cargado: Record<string, string> = { s1: "Reserva", s2: "Seguimiento de Pago" };
  const filas = filasQc(lista, (s) => cargado[s]);
  assert.deepEqual(filas.map((f) => f.coincide), ["Coincide", "No coincide", "Sin dato"]);
  const conTiempo = filas.filter((f) => pasaFiltros(COLUMNAS_QC, f, { peor: { modo: "solo", valores: ["Tiempo"] } }));
  assert.deepEqual(conTiempo.map((f) => f.id), ["b"]);
  assert.deepEqual(ordenarFilas(COLUMNAS_QC, filas, [{ clave: "nota", desc: true }]).map((f) => f.id), ["a", "b", "c"]);
  /* Tolerante: sin tilde y con una letra de menos. */
  assert.deepEqual(buscarQc(filas, "gomez").filas.map((f) => f.id), ["a"]);
  assert.deepEqual(buscarQc(filas, "valentin").filas.map((f) => f.id), ["b"]);
});
