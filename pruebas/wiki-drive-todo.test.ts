import test from "node:test";
import assert from "node:assert/strict";
import { recorrer, TODO_EL_DRIVE, existentesPorArchivo, TANDA_IDS, cambioLaFecha, todasLasDeCarpeta } from "@/lib/wiki-drive-servidor";
import type { SupabaseClient } from "@supabase/supabase-js";

/* «Todo el Drive» (08/12): la carpeta `root` trae Mi unidad, lo compartido con la cuenta y las unidades compartidas,
   cada uno como subsección; una carpeta común sigue trayendo sólo lo suyo. */

const DOC = "application/vnd.google-apps.document";
const CARPETA = "application/vnd.google-apps.folder";

type Item = { id: string; name: string; mimeType: string; modifiedTime?: string; parents?: string[]; shortcutDetails?: { targetId: string; targetMimeType: string } };
const item = (id: string, name: string, madre: string | null, mimeType = DOC): Item => ({ id, name, mimeType, modifiedTime: "2026-12-08T00:00:00Z", ...(madre ? { parents: [madre] } : {}) });

/* El Drive de mentira: Mi unidad (ROOT) con carpetas a 6 niveles, algo compartido con la cuenta (con madre que no se
   ve, o sin madre), una unidad compartida, un video y un atajo. */
const DRIVE: Item[] = [
  item("mi-carpeta", "Ventas", "ROOT", CARPETA),
  item("v1", "Objeciones", "mi-carpeta"),
  item("raiz-doc", "Manual de cobros", "ROOT"),
  item("video", "x.mp4", "ROOT", "video/mp4"),
  item("n1", "1. Uno", "ROOT", CARPETA), item("n2", "2. Dos", "n1", CARPETA), item("n3", "3. Tres", "n2", CARPETA),
  item("n4", "4. Cuatro", "n3", CARPETA), item("n5", "5. Cinco", "n4", CARPETA), item("n6", "6. Seis", "n5", CARPETA),
  item("hondo", "Contrato de alguien", "n6", "application/pdf"),
  item("cmp-carpeta", "De Santi", "carpeta-ajena-que-no-se-ve", CARPETA),
  item("s1", "Pitch", "cmp-carpeta"),
  item("cmp-doc", "Guion compartido", null),
  item("d-carpeta", "Contratos", "drv1", CARPETA),
  item("d1", "Contrato tipo", "d-carpeta"),
  { ...item("atajo", "Atajo al manual", "mi-carpeta", "application/vnd.google-apps.shortcut"), shortcutDetails: { targetId: "raiz-doc", targetMimeType: DOC } },
  { ...item("atajo2", "Atajo a otro", "mi-carpeta", "application/vnd.google-apps.shortcut"), shortcutDetails: { targetId: "lejano", targetMimeType: DOC } },
];

/* 11/12: lo que Google no trae en la búsqueda (está adentro de una carpeta que otro compartió): sólo aparece
   al pedir lo de adentro de esa carpeta, como los contratos de «Mentoria». */
const SOLO_ADENTRO: Item[] = [
  item("cmp-sub", "Alumno X", "cmp-carpeta", CARPETA),
  item("oculto", "Contrato de Mentoría", "cmp-sub", "application/pdf"),
];

function conDrive(f: () => Promise<void>, opciones: { incompleto?: boolean; porPagina?: number; pedidos?: string[] } = {}): Promise<void> {
  const antes = globalThis.fetch;
  const pedidos = opciones.pedidos ?? [];
  globalThis.fetch = (async (entrada: string | URL) => {
    const u = new URL(String(entrada));
    pedidos.push(u.pathname);
    const responder = (j: unknown) => new Response(JSON.stringify(j), { status: 200, headers: { "content-type": "application/json" } });
    if (u.pathname.endsWith("/drives")) return responder({ drives: [{ id: "drv1", name: "Equipo" }] });
    if (u.pathname.endsWith("/files/root")) return responder({ id: "ROOT" });
    const adentro = /^'([^']+)' in parents/.exec(u.searchParams.get("q") ?? "");
    if (u.pathname.endsWith("/files") && adentro) {
      return responder({ files: [...DRIVE, ...SOLO_ADENTRO].filter((x) => x.parents?.[0] === adentro[1]) });
    }
    if (u.pathname.endsWith("/files")) {
      assert.equal(u.searchParams.get("corpora"), "allDrives");
      const n = opciones.porPagina ?? 1000;
      const desde = Number(u.searchParams.get("pageToken") ?? 0);
      const sigue = desde + n < DRIVE.length;
      return responder({ files: DRIVE.slice(desde, desde + n), ...(sigue ? { nextPageToken: String(desde + n) } : {}), ...(opciones.incompleto ? { incompleteSearch: true } : {}) });
    }
    return responder({ id: "x", name: "x", mimeType: CARPETA });
  }) as typeof fetch;
  return f().finally(() => { globalThis.fetch = antes; });
}

test("todo el Drive: Mi unidad, compartido conmigo y unidades compartidas, sin repetir y sólo documentos", () => conDrive(async () => {
  const r = await recorrer("tok", TODO_EL_DRIVE);
  assert.ok(!("error" in r));
  assert.equal(r.completo, true);
  const porId = new Map(r.encontrados.map((e) => [e.archivo.id, e.grupo]));
  assert.equal(porId.get("raiz-doc"), "Mi unidad");                // suelto en Mi unidad (y el atajo no lo repite)
  assert.equal(porId.get("v1"), "Mi unidad / Ventas");
  assert.equal(porId.get("s1"), "Compartido conmigo / De Santi");
  assert.equal(porId.get("cmp-doc"), "Compartido conmigo");
  assert.equal(porId.get("oculto"), "Compartido conmigo / De Santi / Alumno X"); // sólo se ve recorriendo la compartida
  assert.equal(porId.get("d1"), "Unidades compartidas / Equipo / Contratos");
  assert.equal(porId.get("lejano"), "Mi unidad / Ventas");                     // un atajo a algo que no está en otro lado cuenta donde está el atajo
  assert.ok(!porId.has("video"));
  assert.equal(r.encontrados.length, new Set(r.encontrados.map((e) => e.archivo.id)).size);
}));

/* Antes se bajaba hasta 4 niveles: lo de más abajo no entraba nunca. */
test("sin límite de profundidad y con el camino de carpetas entero (id y nombre)", () => conDrive(async () => {
  const r = await recorrer("tok", TODO_EL_DRIVE);
  assert.ok(!("error" in r));
  const hondo = r.encontrados.find((e) => e.archivo.id === "hondo")!;
  assert.deepEqual(hondo.camino.map((p) => p.id), ["__mia", "n1", "n2", "n3", "n4", "n5", "n6"]);
  assert.equal(hondo.grupo, "Mi unidad / 1. Uno / 2. Dos / 3. Tres / 4. Cuatro / 5. Cinco / 6. Seis");
  const d1 = r.encontrados.find((e) => e.archivo.id === "d1")!;
  assert.deepEqual(d1.camino.map((p) => p.id), ["__unidades", "drv1", "d-carpeta"]);
}));

test("una carpeta común trae sólo lo suyo, con el camino desde ella", () => conDrive(async () => {
  const r = await recorrer("tok", "n3");
  assert.ok(!("error" in r));
  assert.deepEqual(r.encontrados.map((e) => [e.archivo.id, e.grupo]), [["hondo", "4. Cuatro / 5. Cinco / 6. Seis"]]);
}));

/* Una pasada se hace con unos pocos pedidos (antes, uno por carpeta: ~900 y se pasaba de los 5 minutos). */
test("trae todas las páginas con pocos pedidos", async () => {
  const pedidos: string[] = [];
  await conDrive(async () => {
    const r = await recorrer("tok", TODO_EL_DRIVE);
    assert.ok(!("error" in r));
    assert.equal(r.encontrados.length, 8);
  }, { porPagina: 5, pedidos });
  /* Las páginas de la búsqueda, más uno por cada carpeta compartida por otro (2) para ver lo de adentro. */
  assert.ok(pedidos.length <= 10, `pedidos: ${pedidos.length}`);
});

test("si Drive avisa que no trajo todo, el recorrido queda incompleto (y la pasada no marca quitados)", () => conDrive(async () => {
  const r = await recorrer("tok", TODO_EL_DRIVE);
  assert.ok(!("error" in r));
  assert.equal(r.completo, false);
  assert.ok(r.motivo);
}, { incompleto: true }));

/* La base devuelve 1000 filas por pedido: con 3000 documentos se veían sólo los primeros 1000. */
test("los documentos de una carpeta se traen todos, de a 1000", async () => {
  const total = 2345;
  const db = { from: () => ({ select: () => ({ eq: () => ({ order: () => ({ range: async (a: number, b: number) => ({ data: Array.from({ length: Math.max(0, Math.min(b, total - 1) - a + 1) }, (_, i) => ({ id: `w${a + i}` })), error: null }) }) }) }) }) } as unknown as SupabaseClient;
  const r = await todasLasDeCarpeta(db, "root");
  assert.equal(r.error, null);
  assert.equal(r.data.length, total);
});

/* 08/12: con lo compartido, la pasada pedía hasta 1000 ids en una sola URL y la base contestaba «Bad Request»;
   desde entonces el Drive no traía nada. Ahora van en tandas. */
test("los documentos existentes se piden en tandas cortas, todas", async () => {
  const pedidos: number[] = [];
  const db = { from: () => ({ select: () => ({ in: async (_col: string, lista: string[]) => {
    pedidos.push(lista.length);
    if (lista.length > TANDA_IDS) return { data: null, error: { message: "Bad Request" } };
    return { data: lista.map((driveId) => ({ id: `w_${driveId}`, driveId })), error: null };
  } }) }) } as unknown as SupabaseClient;
  const ids = Array.from({ length: 1234 }, (_, i) => `d${i}`);
  const r = await existentesPorArchivo(db, ids);
  assert.equal(r.error, null);
  assert.equal(r.data.length, 1234);
  assert.ok(pedidos.every((n) => n <= TANDA_IDS));
  assert.equal((await existentesPorArchivo(db, [])).data.length, 0);
});

/* 08/12: la fecha de Drive y la de la base se comparaban como texto y nunca coincidían: cada pasada tocaba los
   3000 archivos (se pasaba de los 5 minutos) y volvía a pedir todos los textos. */
test("la misma fecha en los formatos de Drive y de la base no cuenta como cambio", () => {
  assert.equal(cambioLaFecha("2026-12-01 18:23:02.782+00", "2026-12-01T18:23:02.782Z"), false);
  assert.equal(cambioLaFecha("2026-12-01T18:23:02.782+00:00", "2026-12-01T18:23:02.782Z"), false);
  assert.equal(cambioLaFecha("2026-12-01 18:23:02+00", "2026-12-01T18:23:02.000Z"), false);
  assert.equal(cambioLaFecha("2026-12-01 18:23:02.782+00", "2026-12-08T23:43:46.000Z"), true);
  assert.equal(cambioLaFecha(null, "2026-12-01T18:23:02.782Z"), true);
});

test("11/12: lo que no vino en la lista sólo se marca si Drive confirma que no está (404 o papelera)", async () => {
  const { confirmarIdos } = await import("@/lib/wiki-drive-servidor");
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const id = decodeURIComponent(String(url).split("/files/")[1].split("?")[0]);
    const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
    if (id === "borrado") return json({ error: { code: 404, message: "File not found" } }, 404);
    if (id === "papelera") return json({ id, trashed: true });
    if (id === "caido") return json({ error: { code: 500, message: "Backend error" } }, 500);
    return json({ id, trashed: false });
  }) as typeof fetch;
  try {
    const idos = await confirmarIdos("x", [
      { id: "w1", driveId: "sigue" }, { id: "w2", driveId: "borrado" }, { id: "w3", driveId: "papelera" }, { id: "w4", driveId: "caido" }, { id: "w5", driveId: null },
    ]);
    assert.deepEqual(idos.sort(), ["w2", "w3"]);
  } finally { globalThis.fetch = original; }
});
