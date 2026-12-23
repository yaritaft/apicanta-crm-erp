/* Las pruebas de permisos de la base se saltearon semanas sin que nadie lo notara porque buscaban PGlite en la carpeta de otra computadora. */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CANDIDATAS, dirPglite } from "./sql/pglite";

test("PGlite: usa la carpeta elegida, si no la primera que lo tenga, y si la elegida está mal lo dice", () => {
  const raiz = mkdtempSync(join(tmpdir(), "pglite-"));
  try {
    const con = join(raiz, "con"), sin = join(raiz, "sin");
    mkdirSync(join(con, "dist"), { recursive: true }); mkdirSync(sin);
    writeFileSync(join(con, "dist/index.js"), "");
    assert.equal(dirPglite(con, []), con);
    assert.equal(dirPglite("", [sin, con]), con);
    assert.equal(dirPglite("", [sin]), null);
    assert.throws(() => dirPglite(sin, [con]), /PGLITE_DIR apunta a .* no está PGlite/);
  } finally { rmSync(raiz, { recursive: true }); }
});

test("ninguna prueba busca PGlite por su cuenta ni en la carpeta de una persona", () => {
  assert.ok(CANDIDATAS.length >= 2);
  const raiz = new URL("../", import.meta.url).pathname;
  const malos = ["pruebas", "pruebas-estres"].flatMap((dir) => (readdirSync(join(raiz, dir), { recursive: true }) as string[])
    .filter((f) => /\.ts$/.test(f) && f !== "pglite.test.ts")
    .filter((f) => /["'`]\/Users\/[^"'`]*pglite/.test(readFileSync(join(raiz, dir, f), "utf8"))).map((f) => `${dir}/${f}`));
  assert.deepEqual(malos, [], "usar dirPglite()/importarPglite() de pruebas/sql/pglite.ts");
});
