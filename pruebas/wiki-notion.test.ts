import test from "node:test";
import assert from "node:assert/strict";
import {
  areasDelBos, docDeNotion, enlaceDeFila, esBorrador, estadoDeFila, grupoDeTabla, idNotion, seccionDeArea, textoPlano, tituloDeFila, tramosDe,
  type BloqueNotion, type TextoRico,
} from "@/lib/wiki-notion";

/* Documentación (07/12, 3.ª parte): el BOS de Notion entra a la wiki. La API de Notion manda bloques; acá se pasan a los mismos
   bloques simples que el Google Doc, para leerlos con la cara de la app. Estas pruebas usan la forma real de la API. */

const rt = (plain_text: string, extra: Partial<TextoRico> = {}): TextoRico => ({ type: "text", plain_text, href: null, annotations: {}, ...extra });
let n = 0;
const bloque = (type: string, datos: Record<string, unknown>, hijos?: BloqueNotion[]): BloqueNotion =>
  ({ id: `b${++n}`, type, has_children: !!hijos?.length, [type]: datos, ...(hijos ? { hijos } : {}) });

test("ids de Notion: de un id con guiones, de un link de notion.so y de uno ajeno", () => {
  assert.equal(idNotion("9b7263d6-5a73-83ed-bf15-01f97f86fecd"), "9b7263d65a7383edbf1501f97f86fecd");
  assert.equal(idNotion("https://www.notion.so/yari/BOS-9b7263d65a7383edbf1501f97f86fecd?v=1234"), "9b7263d65a7383edbf1501f97f86fecd");
  assert.equal(idNotion("https://evil.com/9b7263d65a7383edbf1501f97f86fecd"), null);
  assert.equal(idNotion(""), null);
});

test("texto con marcas, código en línea y links (los de otra página de la wiki se abren adentro)", () => {
  const t = tramosDe([
    rt("Hola ", { annotations: { bold: true } }),
    rt("npm test", { annotations: { code: true } }),
    rt(" ver", { href: "/afc263d65a73830e96320156c99d6d10" }),
    rt(" afuera", { href: "javascript:alert(1)" }),
  ], (id) => (id === "afc263d65a73830e96320156c99d6d10" ? "/documentacion?doc=w1" : undefined));
  assert.deepEqual(t[0], { x: "Hola ", b: 1 });
  assert.deepEqual(t[1], { x: "npm test", k: 1 });
  assert.deepEqual(t[2], { x: " ver", href: "/documentacion?doc=w1" });
  assert.equal(t[3].href, undefined, "un javascript: nunca pasa");
});

test("títulos, listas anidadas, tareas, callout, toggle, cita y código", () => {
  const d = docDeNotion([
    bloque("heading_1", { rich_text: [rt("Proceso")] }),
    bloque("bulleted_list_item", { rich_text: [rt("uno")] }, [bloque("bulleted_list_item", { rich_text: [rt("uno.a")] })]),
    bloque("bulleted_list_item", { rich_text: [rt("dos")] }),
    bloque("to_do", { rich_text: [rt("llamar")], checked: true }),
    bloque("callout", { rich_text: [rt("Ojo")], icon: { type: "emoji", emoji: "⚠️" }, color: "orange_background" }),
    bloque("toggle", { rich_text: [rt("Más")] }, [bloque("paragraph", { rich_text: [rt("adentro")] })]),
    bloque("quote", { rich_text: [rt("dijo")] }),
    bloque("code", { rich_text: [rt("SELECT 1")], language: "sql" }),
    bloque("divider", {}),
  ]);
  const tipos = d.bloques.map((b) => b.t);
  assert.deepEqual(tipos, ["h", "lista", "lista", "aviso", "pliegue", "cita", "codigo", "hr"]);
  const lista = d.bloques[1];
  assert.ok(lista.t === "lista");
  assert.deepEqual(lista.items.map((i) => [i.n, i.c[0].x]), [[0, "uno"], [1, "uno.a"], [0, "dos"]]);
  const tareas = d.bloques[2];
  assert.ok(tareas.t === "lista" && tareas.items[0].chk === 1);
  const aviso = d.bloques[3];
  assert.ok(aviso.t === "aviso" && aviso.ico === "⚠️" && aviso.tono === "naranja");
  const pliegue = d.bloques[4];
  assert.ok(pliegue.t === "pliegue" && pliegue.hijos[0].t === "p");
  const codigo = d.bloques[6];
  assert.ok(codigo.t === "codigo" && codigo.x === "SELECT 1" && codigo.lang === "sql");
  assert.match(textoPlano(d), /Proceso[\s\S]*adentro[\s\S]*SELECT 1/);
});

test("imágenes: las de Notion sólo con dónde quedaron guardadas; las externas sólo https", () => {
  const propia = bloque("image", { type: "file", file: { url: "https://prod-files-secure.s3.amazonaws.com/x.png?X-Amz=1" } });
  const externa = bloque("image", { type: "external", external: { url: "https://i.imgur.com/a.png" } });
  const insegura = bloque("image", { type: "external", external: { url: "http://i.imgur.com/a.png" } });
  const sinGuardar = docDeNotion([propia, externa, insegura]);
  assert.deepEqual(sinGuardar.bloques.map((b) => (b.t === "img" ? b.src : b.t)), ["https://i.imgur.com/a.png"]);
  const guardada = docDeNotion([propia], { imagen: (id) => (id === propia.id ? `wiki-img:w1/${id}.png` : undefined) });
  assert.deepEqual(guardada.bloques[0], { t: "img", src: `wiki-img:w1/${propia.id}.png` });
});

test("tabla con encabezado, video, subpágina y lo que no entra (bases adentro)", () => {
  const fila = (a: string, b: string) => bloque("table_row", { cells: [[rt(a)], [rt(b)]] });
  const d = docDeNotion([
    bloque("table", { has_column_header: true, table_width: 2 }, [fila("Paso", "Quién"), fila("Llamar", "Closer")]),
    bloque("video", { type: "external", external: { url: "https://www.loom.com/share/abc" } }),
    bloque("child_page", { title: "Guión" }),
    bloque("child_database", { title: "Registro de Reuniones" }),
  ]);
  const tabla = d.bloques[0];
  assert.ok(tabla.t === "tabla" && tabla.cab === 1 && tabla.filas.length === 2);
  const video = d.bloques[1];
  assert.ok(video.t === "enlace" && video.tipo === "video" && video.href === "https://www.loom.com/share/abc");
  const pagina = d.bloques[2];
  assert.ok(pagina.t === "enlace" && pagina.tipo === "pagina" && pagina.x === "Guión");
  assert.equal(d.bloques.length, 3, "la base de reuniones no entra");
});

test("filas de la tabla de SOPs: título, estado, borrador y Link SOP", () => {
  const f = {
    id: "x",
    properties: {
      Microtarea: { type: "title", title: [rt("Cargar la venta")] },
      Estado: { type: "status", status: { name: "En desarrollo" } },
      "Link SOP": { type: "url", url: "https://www.loom.com/share/z" },
      Notas: { type: "url", url: "https://otro.com" },
    },
  };
  assert.equal(tituloDeFila(f), "Cargar la venta");
  assert.equal(estadoDeFila(f), "En desarrollo");
  assert.equal(esBorrador(estadoDeFila(f)), true);
  assert.equal(esBorrador("Documentado"), false);
  assert.equal(esBorrador(null), false);
  assert.equal(enlaceDeFila(f), "https://www.loom.com/share/z");
});

test("qué tablas entran y quién ve cada área (lo que definió Manu)", () => {
  assert.equal(grupoDeTabla("Sistemas y SOPs — Comercial"), "Sistemas y SOPs");
  assert.equal(grupoDeTabla("Recursos — Finanzas"), "Recursos");
  assert.equal(grupoDeTabla("Registro de Reuniones — Comercial"), null);
  assert.equal(grupoDeTabla("Semáforo diario"), null);
  assert.equal(areasDelBos("Núcleo"), null, "Núcleo lo lee todo el equipo");
  assert.equal(areasDelBos("Núcleo del Negocio"), null);
  assert.deepEqual(areasDelBos("Comercial"), ["ventas"]);
  assert.deepEqual(areasDelBos("Servicio"), ["alumnos"]);
  assert.deepEqual(areasDelBos("CEO"), ["__duenos"]);
  assert.deepEqual(areasDelBos("Un área nueva"), ["__duenos"], "lo que no está en la lista, cerrado");
  assert.equal(seccionDeArea("afc263d6-5a73-830e-9632-0156c99d6d10"), "wsec_n_afc263d65a73830e96320156c99d6d10");
});
