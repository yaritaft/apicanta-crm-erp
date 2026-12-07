import test from "node:test";
import assert from "node:assert/strict";
import { compactar, decodificar, docDeGoogle, docValido, enlaceSeguro, VERSION_DOC, type Bloque } from "@/lib/wiki-doc";

/* Documentación (07/12, 2.ª parte): el Google Doc se ve con la cara de la app. Google exporta HTML con sus estilos; acá se pasa a
   bloques simples que la pantalla arma con React. Estas pruebas fijan qué se conserva, qué se tira y que nada de afuera se cuela. */

const doc = (cuerpo: string, css = "") => docDeGoogle(`<html><head><meta charset="utf-8"><style type="text/css">${css}</style></head><body class="doc-content" style="max-width:451pt">${cuerpo}</body></html>`);
const texto = (b: Bloque) => ("c" in b ? b.c.map((t) => t.x).join("") : "");

test("títulos, párrafos y negrita por estilo en línea (como exporta Google)", () => {
  const d = doc(`<h1 id="h.abc" style="font-size:20pt"><span style="font-weight:700">NEOS &times; YARI</span></h1>
    <p style="margin:0"><span style="font-weight:400">Hola </span><span style="font-weight:700">mundo</span><span style="font-style:italic"> lindo</span></p>`);
  assert.equal(d.v, VERSION_DOC);
  assert.deepEqual(d.bloques[0], { t: "h", n: 1, id: "h.abc", c: [{ x: "NEOS × YARI", b: 1 }] });
  assert.deepEqual(d.bloques[1], { t: "p", c: [{ x: "Hola " }, { x: "mundo", b: 1 }, { x: " lindo", i: 1 }] });
});

test("negrita y cursiva por clases del <style> (la otra forma de exportar)", () => {
  const d = doc(`<p class="c2"><span class="c5">fuerte</span><span class="c7">inclinado</span><span class="c9">tachado</span></p>`,
    ".c5{font-weight:700;color:#000}.c7{font-style:italic}.c9{text-decoration:line-through}.c2{margin:0}");
  assert.deepEqual(d.bloques[0], { t: "p", c: [{ x: "fuerte", b: 1 }, { x: "inclinado", i: 1 }, { x: "tachado", s: 1 }] });
});

test("los párrafos vacíos que Google usa de separador no aparecen", () => {
  const d = doc(`<p><span></span></p><p><span>uno</span></p><p style="height:11pt"><span>&nbsp;</span></p><p><span>dos</span></p>`);
  assert.deepEqual(d.bloques.map(texto), ["uno", "dos"]);
});

test("listas: las <ul> seguidas de Google se juntan y el nivel sale de la clase", () => {
  const d = doc(`<ul class="lst-kix_x-0 start"><li><span>a</span></li></ul><ul class="lst-kix_x-1"><li><span>a.1</span></li></ul>
    <ul class="lst-kix_x-0"><li><span>b</span></li></ul><ol class="lst-kix_y-0"><li><span>primero</span></li></ol>`);
  assert.equal(d.bloques.length, 2);
  assert.deepEqual(d.bloques[0], { t: "lista", items: [{ n: 0, c: [{ x: "a" }] }, { n: 1, c: [{ x: "a.1" }] }, { n: 0, c: [{ x: "b" }] }] });
  assert.deepEqual(d.bloques[1], { t: "lista", ord: 1, items: [{ n: 0, c: [{ x: "primero" }] }] });
});

test("tablas: filas y celdas con sus párrafos", () => {
  const d = doc(`<table><tbody><tr><td><p><span style="font-weight:700">Proyecto</span></p></td><td><p><span>USD 1.500</span></p></td></tr>
    <tr><td><p><span>Wiki</span></p></td><td>suelto</td></tr></tbody></table>`);
  const t = d.bloques[0];
  assert.equal(t.t, "tabla");
  if (t.t !== "tabla") return;
  assert.equal(t.filas.length, 2);
  assert.deepEqual(t.filas[0][0], [{ t: "p", c: [{ x: "Proyecto", b: 1 }] }]);
  assert.deepEqual(t.filas[1][1], [{ t: "p", c: [{ x: "suelto" }] }]);
});

test("subtítulo y título por clase (las notas de Gemini los usan)", () => {
  const d = doc(`<p class="title"><span>Gran título</span></p><p class="subtitle" id="h.k1"><span>Acordada</span></p>`);
  assert.deepEqual(d.bloques, [{ t: "h", n: 1, c: [{ x: "Gran título" }] }, { t: "p", id: "h.k1", c: [{ x: "Acordada" }], sub: 1 }]);
});

test("links: se saca el de verdad del envoltorio de Google; mailto y anclas pasan", () => {
  assert.equal(enlaceSeguro("https://www.google.com/url?q=https://apicanta.com/a?b%3D1&sa=D&ust=1"), "https://apicanta.com/a?b=1");
  assert.equal(enlaceSeguro("mailto:alguien@ejemplo.com"), "mailto:alguien@ejemplo.com");
  assert.equal(enlaceSeguro("#h.m3vn3thv42fh"), "#h.m3vn3thv42fh");
  const d = doc(`<p><span><a href="https://www.google.com/url?q=https://docs.google.com/x&amp;sa=D">ver</a></span></p>`);
  assert.deepEqual(d.bloques[0], { t: "p", c: [{ x: "ver", href: "https://docs.google.com/x" }] });
});

test("nada de afuera se cuela: scripts, estilos, javascript: y data: se tiran", () => {
  assert.equal(enlaceSeguro("javascript:alert(1)"), undefined);
  assert.equal(enlaceSeguro("https://www.google.com/url?q=javascript:alert(1)"), undefined);
  assert.equal(enlaceSeguro("data:text/html,<script>alert(1)</script>"), undefined);
  assert.equal(enlaceSeguro("#\"><img onerror=x>"), undefined);
  const d = doc(`<p>a<script>alert("x")</script>b</p><style>p{color:red}</style><iframe src="https://mal.com"></iframe>
    <p><a href="javascript:alert(1)" onclick="robar()">clic</a><img src="javascript:x" onerror="robar()"><img src="http://sin-https.com/a.png"></p>
    <p id="x&quot; onmouseover=&quot;robar()"><span>texto</span></p>`);
  const json = JSON.stringify(d);
  for (const malo of ["script", "alert", "robar", "javascript", "onclick", "onerror", "mal.com", "color:red", "sin-https"]) assert.ok(!json.includes(malo), malo);
  assert.deepEqual(d.bloques.map(texto), ["ab", "clic", "texto"]);
});

test("imágenes https adentro de un párrafo salen como bloque propio", () => {
  const d = doc(`<p><span>foto:</span><span><img alt="Logo" src="https://lh7-rt.googleusercontent.com/docsz/abc"></span></p>`);
  assert.deepEqual(d.bloques, [{ t: "p", c: [{ x: "foto:" }] }, { t: "img", src: "https://lh7-rt.googleusercontent.com/docsz/abc", alt: "Logo" }]);
});

test("saltos de línea, entidades y espacios de las puntas", () => {
  assert.equal(decodificar("&aacute;&ntilde;&#39;&#x1F600;&ldquo;x&rdquo;&desconocida;"), "áñ'😀“x”&desconocida;");
  const d = doc(`<p><span>Resumen<br><br></span><span style="font-weight:700">Punto</span><span><br>detalle  </span></p>`);
  assert.deepEqual(d.bloques[0], { t: "p", c: [{ x: "Resumen\n\n" }, { x: "Punto", b: 1 }, { x: "\ndetalle" }] });
  assert.deepEqual(compactar([{ x: "  " }, { x: " hola" }, { x: " chau ", b: 1 }]), [{ x: "hola" }, { x: " chau", b: 1 }]);
});

test("una línea horizontal no queda al principio, repetida ni al final", () => {
  const d = doc(`<hr><p><span>uno</span></p><hr><hr><p><span>dos</span></p><hr>`);
  assert.deepEqual(d.bloques.map((b) => b.t), ["p", "hr", "p"]);
});

test("HTML roto no rompe: etiquetas sin cerrar o de más", () => {
  const d = doc(`<p><span>uno<p>dos</span></span></div><ul><li>a<li>b</ul><table><tr><td>x<td>y</table>`);
  assert.deepEqual(d.bloques.map((b) => b.t), ["p", "p", "lista", "tabla"]);
});

test("un documento enorme se corta y lo avisa, sin colgarse", () => {
  const html = `<body>${"<p><span>renglón de prueba con algo de texto</span></p>".repeat(20000)}</body>`;
  const t0 = performance.now();
  const d = docDeGoogle(html);
  assert.ok(performance.now() - t0 < 3000);
  assert.equal(d.truncado, 1);
  assert.ok(d.bloques.length <= 6000);
});

test("lo guardado vale sólo si es de esta versión", () => {
  assert.equal(docValido(doc("<p>x</p>")), true);
  assert.equal(docValido({ v: VERSION_DOC + 1, bloques: [] }), false);
  assert.equal(docValido(null), false);
  assert.equal(docValido({ v: VERSION_DOC }), false);
});
