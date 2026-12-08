import test from "node:test";
import assert from "node:assert/strict";
import { recorrer, TODO_EL_DRIVE } from "@/lib/wiki-drive-servidor";

/* «Todo el Drive» (08/12): la carpeta `root` trae Mi unidad, lo compartido con la cuenta y las unidades compartidas,
   cada uno como subsección; una carpeta común sigue trayendo sólo lo suyo. */

const DOC = "application/vnd.google-apps.document";
const CARPETA = "application/vnd.google-apps.folder";
const archivo = (id: string, name: string, mimeType = DOC) => ({ id, name, mimeType, modifiedTime: "2026-12-08T00:00:00Z" });

function conDrive(f: () => Promise<void>) {
  const antes = globalThis.fetch;
  globalThis.fetch = (async (entrada: string | URL) => {
    const u = new URL(String(entrada));
    const q = u.searchParams.get("q") ?? "";
    const responder = (j: unknown) => new Response(JSON.stringify(j), { status: 200, headers: { "content-type": "application/json" } });
    if (u.pathname.endsWith("/drives")) return responder({ drives: [{ id: "drv1", name: "Equipo" }] });
    if (q.startsWith("sharedWithMe")) return responder({ files: [archivo("cmp-carpeta", "De Santi", CARPETA), archivo("cmp-doc", "Guion compartido"), archivo("raiz-doc", "Repetido")] });
    if (q.includes("'root' in parents")) return responder({ files: [archivo("mi-carpeta", "Ventas", CARPETA), archivo("raiz-doc", "Manual de cobros"), archivo("video", "x.mp4", "video/mp4")] });
    if (q.includes("'mi-carpeta' in parents")) return responder({ files: [archivo("v1", "Objeciones")] });
    if (q.includes("'cmp-carpeta' in parents")) return responder({ files: [archivo("s1", "Pitch")] });
    if (q.includes("'drv1' in parents")) return responder({ files: [archivo("d1", "Contrato tipo")] });
    if (q.includes("'comun' in parents")) return responder({ files: [archivo("c1", "Uno")] });
    return responder({ files: [] });
  }) as typeof fetch;
  return f().finally(() => { globalThis.fetch = antes; });
}

test("todo el Drive: Mi unidad, compartido conmigo y unidades compartidas, sin repetir y sólo documentos", () => conDrive(async () => {
  const r = await recorrer("tok", TODO_EL_DRIVE);
  assert.ok(!("error" in r));
  const porId = new Map(r.map((e) => [e.archivo.id, e.grupo]));
  assert.equal(porId.get("raiz-doc"), null);                       // Mi unidad, suelto (y no se repite por compartido)
  assert.equal(porId.get("v1"), "Ventas");
  assert.equal(porId.get("s1"), "Compartido conmigo / De Santi");
  assert.equal(porId.get("cmp-doc"), "Compartido conmigo");
  assert.equal(porId.get("d1"), "Unidades compartidas / Equipo");
  assert.ok(!porId.has("video"));
  assert.equal(r.length, new Set(r.map((e) => e.archivo.id)).size);
}));

test("una carpeta común no suma lo compartido ni las unidades", () => conDrive(async () => {
  const r = await recorrer("tok", "comun");
  assert.ok(!("error" in r));
  assert.deepEqual(r.map((e) => e.archivo.id), ["c1"]);
}));
