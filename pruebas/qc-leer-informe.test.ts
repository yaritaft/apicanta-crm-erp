import test from "node:test";
import assert from "node:assert/strict";
import { leerInforme, etapaPorNombre, tonoResultado } from "@/lib/qc/leer-informe";
import { largoDemo, qcDemo } from "@/lib/qc/demo";

/* El panel del QC (08/12) se arma con el informe largo leído por partes: nada se genera aparte. Datos inventados (el repo
   es público): el informe de la demo tiene la forma exacta del prompt, y los casos sueltos copian las variaciones que el
   modelo hace de verdad («**Clave.**», «Sí.» con tilde, el programa en una sola línea, «N/A»). */

const unaLlamada = () => qcDemo(10).lista.find((x) => x.estado === "listo")!;

test("lee todas las partes del informe con la forma del prompt", () => {
  const q = unaLlamada();
  const r = leerInforme(largoDemo(q))!;
  assert.ok(r);
  assert.equal(r.closer, q.closer);
  assert.equal(r.resultado, q.resultadoSugerido);
  assert.deepEqual(r.presentoPrecio, { si: true, texto: "Sí" });
  assert.equal(r.seguimiento.filas.length, 3);
  assert.equal(r.linea.length, 7);
  assert.ok(r.linea.every((t) => t.etapa && t.desde && (t.duracion ?? 0) > 0));
  assert.equal(r.etapas.length, 7);
  assert.equal(r.decir.length, 7);
  assert.ok(r.decir.every((d) => d.frase.startsWith("Frase de ejemplo")));
  assert.equal(r.descubrimiento.preguntas, "32");
  assert.equal(r.descubrimiento.prospectoPct, 35);
  assert.deepEqual(r.descubrimiento.puntos.map((p) => p.ok), [true, true, false, false]);
  assert.equal(r.objeciones.total, 5);
  assert.equal(r.objeciones.filas.length, 5);
  assert.equal(r.objeciones.peor?.categoria, "Dinero");
  assert.deepEqual(r.programa.campos.map((c) => c.clave), ["Programa ofrecido", "Precio dicho", "Forma de pago", "Pagó en la llamada", "¿Era el programa para su perfil?"]);
  assert.equal(r.programa.calificaba, true);
  assert.equal(r.referido, "No aplica: no compró.");
  assert.equal(r.nota, q.notaGeneral);
  assert.match(r.notaTexto, /^Una llamada correcta/);
  assert.equal(r.prioridades.length, 3);
  assert.ok(r.prioridades.every((p) => p.frase && p.frase.length >= 40));
  assert.equal(r.prioridades[0].texto, "en el [41:10] siguió hablando después del precio.");
  assert.deepEqual(r.notas.map((n) => n.clave), ["Por qué agendó", "Situación actual", "Meta", "Próximo paso acordado", "Resultado"]);
});

test("sin informe, o con un texto cualquiera, no rompe", () => {
  assert.equal(leerInforme(null), null);
  assert.equal(leerInforme("   "), null);
  const r = leerInforme("Un texto sin el formato del prompt.")!;
  assert.equal(r.presentoPrecio, null);
  assert.deepEqual(r.etapas, []);
  assert.deepEqual(r.prioridades, []);
  assert.equal(r.nota, null);
});

test("las variaciones del modelo: «No.», «N/A», programa en una línea y notas con punto", () => {
  const md = `## PARTE 1 — Notas del prospecto

**Meta.** Llegar a 2.000 por mes.
- una viñeta suelta que sigue a la meta

## PARTE 2 — Control de calidad

# Closer Inventado
Duración: 30 min · Resultado: no compró
**¿Se presentó la mentoría y el precio?** No. Se cortó antes.

**Etapas (contra el guion de Apicanta)**

| Etapa | Nota | Evidencia |
|---|---|---|
| Objeciones | N/A — no hubo | Sin objeciones |
| Cierre | 4/10 | «Lo vemos otro día» [29:00] |

**Programa y pago**
Programa ofrecido: renovación · Precio dicho: US$ 1.000 · ¿Era el programa para su perfil? No, le falta base técnica.

**Top 3 prioridades para la próxima llamada**
1. **Pedir la decisión** — se fue sin fecha. Si no decide, cerrar con: «¿Qué día de esta semana hablamos quince minutos y me decís sí o no?»`;
  const r = leerInforme(md)!;
  assert.deepEqual(r.presentoPrecio, { si: false, texto: "No. Se cortó antes." });
  assert.deepEqual(r.etapas.map((e) => [e.etapa, e.nota, e.na]), [["objeciones", null, true], ["cierre", 4, false]]);
  assert.deepEqual(r.programa.campos.map((c) => c.clave), ["Programa ofrecido", "Precio dicho", "¿Era el programa para su perfil?"]);
  assert.equal(r.programa.calificaba, false);
  assert.equal(r.notas.length, 1);
  assert.equal(r.notas[0].clave, "Meta");
  assert.match(r.notas[0].texto, /una viñeta suelta/);
  /* Lo que quedaba antes de la frase sin cerrar («Si no decide, cerrar con:») se corta en la última oración entera. */
  assert.equal(r.prioridades[0].texto, "se fue sin fecha.");
  assert.match(r.prioridades[0].frase ?? "", /^¿Qué día/);
});

test("las etapas por su nombre y el tono del resultado", () => {
  assert.equal(etapaPorNombre("**Inversión y pedido [33:52]**"), "inversion");
  assert.equal(etapaPorNombre("Cierre"), "cierre");
  assert.equal(etapaPorNombre("Otra cosa"), null);
  assert.equal(tonoResultado("no compró", "Seguimiento"), "no");
  assert.equal(tonoResultado("reservó con US$ 100", null), "seguimiento");
  assert.equal(tonoResultado("compró", null), "si");
  assert.equal(tonoResultado(null, "Compra Full"), "si");
  assert.equal(tonoResultado(null, "Reserva"), "seguimiento");
  assert.equal(tonoResultado(null, null), null);
});
