import test from "node:test";
import assert from "node:assert/strict";
import {
  embebibleDe, enlaceDeDrive, gruposDe, idDeCarpeta, ordenAlFinal, ordenarDocumentos, pesoLegible, plano, puedeEditarWiki, trozosResaltados,
} from "@/lib/wiki";
import type { MiAcceso } from "@/lib/permisos";

/* Documentación (07/12): la wiki traída de Blue OS. El visor muestra el documento vivo de Google; estas reglas deciden qué se ve adentro,
   en qué orden y quién edita. */

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";

test("un Google Doc se ve adentro, con /preview (el vivo, no una copia)", () => {
  const e = embebibleDe(`https://docs.google.com/document/d/${ID}/edit?usp=sharing`);
  assert.equal(e?.tipo, "documento");
  assert.equal(e?.embed, `https://docs.google.com/document/d/${ID}/preview`);
  assert.equal(e?.driveId, ID);
});

test("hojas, presentaciones y archivos de Drive también se ven adentro", () => {
  assert.equal(embebibleDe(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`)?.embed, `https://docs.google.com/spreadsheets/d/${ID}/preview`);
  assert.equal(embebibleDe(`https://docs.google.com/presentation/d/${ID}/edit`)?.embed, `https://docs.google.com/presentation/d/${ID}/preview`);
  assert.equal(embebibleDe(`https://drive.google.com/file/d/${ID}/view?usp=drive_link`)?.embed, `https://drive.google.com/file/d/${ID}/preview`);
  assert.equal(embebibleDe(`https://drive.google.com/open?id=${ID}`)?.embed, `https://drive.google.com/file/d/${ID}/preview`);
});

test("un formulario de Google, Notion o cualquier otro sitio se abre afuera", () => {
  assert.equal(embebibleDe(`https://docs.google.com/forms/d/${ID}/viewform`)?.embed, null);
  assert.equal(embebibleDe("https://www.notion.so/apicanta/Oferta-123")?.embed, null);
  assert.equal(embebibleDe("https://docs.google.com/document/u/0/")?.embed, null);
});

test("lo que no es un enlace web no se muestra", () => {
  assert.equal(embebibleDe(null), null);
  assert.equal(embebibleDe(""), null);
  assert.equal(embebibleDe("no es un link"), null);
  assert.equal(embebibleDe("javascript:alert(1)"), null);
  assert.equal(embebibleDe("ftp://algo.com/x"), null);
});

test("el id de una carpeta sale del link, en sus formas de Drive", () => {
  assert.equal(idDeCarpeta(`https://drive.google.com/drive/folders/${ID}?usp=sharing`), ID);
  assert.equal(idDeCarpeta(`https://drive.google.com/drive/u/1/folders/${ID}`), ID);
  assert.equal(idDeCarpeta(`https://drive.google.com/open?id=${ID}`), ID);
  assert.equal(idDeCarpeta(`  ${ID}  `), ID);
  assert.equal(idDeCarpeta("https://www.dropbox.com/folders/abcdefghijklmnop"), null);
  assert.equal(idDeCarpeta("carpeta de ventas"), null);
});

test("cada tipo de Drive se abre en su editor", () => {
  assert.match(enlaceDeDrive(ID, "application/vnd.google-apps.document"), /docs\.google\.com\/document\/d\/.+\/edit$/);
  assert.match(enlaceDeDrive(ID, "application/vnd.google-apps.spreadsheet"), /spreadsheets/);
  assert.match(enlaceDeDrive(ID, "application/pdf"), /drive\.google\.com\/file\/d\/.+\/view$/);
});

test("las subsecciones salen en el orden de su primer documento", () => {
  const docs = ordenarDocumentos([
    { id: "a", titulo: "Z", orden: 30, grupo: "Guiones" },
    { id: "b", titulo: "A", orden: 10, grupo: null },
    { id: "c", titulo: "B", orden: 20, grupo: "Ofertas" },
    { id: "d", titulo: "C", orden: 40, grupo: "Ofertas" },
  ]);
  assert.deepEqual(docs.map((d) => d.id), ["b", "c", "a", "d"]);
  assert.deepEqual(gruposDe(docs), ["Ofertas", "Guiones"]);
});

test("a igual orden, desempata el nombre y después el id (nunca salta)", () => {
  const docs = ordenarDocumentos([
    { id: "2", titulo: "Ética", orden: 10 }, { id: "1", titulo: "Ética", orden: 10 }, { id: "3", titulo: "Adelanto", orden: 10 },
  ]);
  assert.deepEqual(docs.map((d) => d.id), ["3", "1", "2"]);
});

test("lo agregado queda al final de su subsección", () => {
  const docs = [{ grupo: "Ofertas", orden: 20 }, { grupo: "Ofertas", orden: 40 }, { grupo: null, orden: 1000 }];
  assert.equal(ordenAlFinal(docs, "Ofertas"), 50);
  assert.equal(ordenAlFinal(docs, null), 1010);
  assert.equal(ordenAlFinal(docs, "Nueva"), 1010);
  assert.equal(ordenAlFinal([], null), 10);
});

test("la búsqueda por nombre no mira tildes ni mayúsculas", () => {
  assert.equal(plano("Garantía DE Devolución"), "garantia de devolucion");
  assert.ok(plano("Guión de ventas — Webinar").includes(plano("guion")));
});

test("el fragmento de la búsqueda adentro marca lo encontrado", () => {
  assert.deepEqual(trozosResaltados("…la ⟦garantía⟧ es de 7 días…"), [
    { texto: "…la ", marcado: false }, { texto: "garantía", marcado: true }, { texto: " es de 7 días…", marcado: false },
  ]);
  assert.deepEqual(trozosResaltados("⟦precio⟧ y ⟦precio⟧"), [
    { texto: "precio", marcado: true }, { texto: " y ", marcado: false }, { texto: "precio", marcado: true },
  ]);
  assert.deepEqual(trozosResaltados("sin marcas, con «comillas» de verdad"), [{ texto: "sin marcas, con «comillas» de verdad", marcado: false }]);
  assert.deepEqual(trozosResaltados(""), []);
});

test("el peso del PDF se lee en KB o MB", () => {
  assert.equal(pesoLegible(0), "0 KB");
  assert.equal(pesoLegible(300), "1 KB");
  assert.equal(pesoLegible(2.5 * 1024 * 1024), "2,5 MB");
});

test("editan los dueños y quien edita Ajustes; el resto sólo lee", () => {
  const base = { email: "x@y.com", tipo: "closer", areas: {}, soloLoSuyo: false } as unknown as MiAcceso;
  assert.equal(puedeEditarWiki(null), false);
  assert.equal(puedeEditarWiki(base), false);
  assert.equal(puedeEditarWiki({ ...base, areas: { ajustes: "ver" } } as unknown as MiAcceso), false);
  assert.equal(puedeEditarWiki({ ...base, areas: { ajustes: "editar" } } as unknown as MiAcceso), true);
});

/* ---------- En el menú ---------- */
import { inicioPara, navPara, RUTA_DOCUMENTACION } from "@/components/shell/nav";
import { ACCESO_DUENO, nivelDeRuta, TIPOS_POR_DEFECTO } from "@/lib/permisos";

const menuDe = (a: MiAcceso | null) => navPara(a).flatMap((g) => g.items.map((i) => i.href));
const tipo = (areas: Record<string, string>, soloLoSuyo = false, wikiAbierta = true) => ({ tipo: "t", nombre: "T", areas, soloLoSuyo, wikiAbierta } as unknown as MiAcceso);

test("en prueba: quien no está en la lista (wiki_previa) no ve Documentación, ni siendo dueño", () => {
  for (const a of [{ ...ACCESO_DUENO, wikiAbierta: false }, { ...ACCESO_DUENO, wikiAbierta: undefined }, tipo({ panel: "ver", ajustes: "editar" }, false, false)]) {
    assert.equal(nivelDeRuta(a, RUTA_DOCUMENTACION), 0);
    assert.equal(nivelDeRuta(a, `${RUTA_DOCUMENTACION}?doc=x`), 0);
    assert.ok(!menuDe(a).includes(RUTA_DOCUMENTACION));
  }
  assert.ok(nivelDeRuta({ ...ACCESO_DUENO, wikiAbierta: false }, "/panel") > 0, "el resto de la app no cambia");
});

test("Documentación está al final del menú de todo el que ve algo, closers incluidos, y nunca es la pantalla de inicio", () => {
  const casos: MiAcceso[] = [
    ACCESO_DUENO,
    ...TIPOS_POR_DEFECTO.filter((t) => t.id !== "dueno").map((t) => tipo(t.areas as Record<string, string>, t.soloLoSuyo)),
    tipo({ cash: "ver" }), tipo({ liquidacion: "ver" }), tipo({ crm: "editar", ventas: "editar" }, true),
  ];
  for (const a of casos) {
    const menu = menuDe(a);
    assert.equal(menu.at(-1), RUTA_DOCUMENTACION, `${a.tipo}: [${menu.join(", ")}]`);
    assert.equal(menu.filter((h) => h === RUTA_DOCUMENTACION).length, 1);
    assert.notEqual(inicioPara(a), RUTA_DOCUMENTACION);
    assert.ok(nivelDeRuta(a, RUTA_DOCUMENTACION) > 0);
  }
});

test("quien no ve nada tampoco ve Documentación", () => {
  assert.equal(nivelDeRuta(tipo({}), RUTA_DOCUMENTACION), 0);
  assert.deepEqual(menuDe(tipo({})), []);
  assert.deepEqual(menuDe(null), []);
});
