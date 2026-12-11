import test from "node:test";
import assert from "node:assert/strict";
import { armarEnlace, leerEnlace, llaveDeCookie, llaveNueva, VIGENCIA_MS } from "@/lib/wiki-archivo-enlace";

/* 11/12: el enlace para ver un archivo de la wiki sólo abre en el navegador que lo pidió y nunca sin clave. */

const CLAVE = "clave-de-prueba";
const ARCHIVO = { f: "1AbCdEfGhIjKlMnOp", m: "application/pdf" };

test("abre con la cookie de quien lo pidió", () => {
  const llave = llaveNueva();
  const t = armarEnlace(ARCHIVO, llave, 1000, CLAVE)!;
  assert.deepEqual(leerEnlace(t, llave, 2000, CLAVE), ARCHIVO);
});

test("copiado a otro navegador (otra llave o ninguna) no abre", () => {
  const t = armarEnlace(ARCHIVO, llaveNueva(), 1000, CLAVE)!;
  assert.equal(leerEnlace(t, llaveNueva(), 2000, CLAVE), null);
  assert.equal(leerEnlace(t, null, 2000, CLAVE), null);
});

test("vence a las 2 horas y no acepta un enlace tocado", () => {
  const llave = llaveNueva();
  const t = armarEnlace(ARCHIVO, llave, 0, CLAVE)!;
  assert.equal(leerEnlace(t, llave, VIGENCIA_MS + 1, CLAVE), null);
  const [cuerpo, firma] = t.split(".");
  const otro = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(cuerpo, "base64url").toString()), f: "OtroArchivo12345" })).toString("base64url");
  assert.equal(leerEnlace(`${otro}.${firma}`, llave, 1, CLAVE), null);
});

test("sin clave del servidor no se firma ni se acepta nada (antes firmaba con una vacía)", () => {
  const llave = llaveNueva();
  assert.equal(armarEnlace(ARCHIVO, llave, 0, ""), null);
  const t = armarEnlace(ARCHIVO, llave, 0, CLAVE)!;
  assert.equal(leerEnlace(t, llave, 1, ""), null);
});

test("la llave sale sólo de su cookie y con forma válida", () => {
  const llave = llaveNueva();
  assert.equal(llaveDeCookie(`otra=1; wiki_llave=${llave}; x=2`), llave);
  assert.equal(llaveDeCookie("wiki_llave=corta"), null);
  assert.equal(llaveDeCookie(null), null);
});

/* 11/12: los avisos de por qué un documento no se puede buscar adentro. */
import { motivoDeDrive } from "@/lib/wiki-drive-servidor";
import { tieneTexto } from "@/lib/wiki";

const errorDrive = (reason: string) => JSON.stringify({ error: { code: 403, errors: [{ reason }] } });

test("un 403 de Drive dice el motivo real, no siempre «es muy grande»", () => {
  assert.match(motivoDeDrive(403, errorDrive("exportSizeLimitExceeded")), /muy grande/);
  assert.match(motivoDeDrive(403, errorDrive("cannotDownloadFile")), /no deja bajar/);
  assert.match(motivoDeDrive(403, errorDrive("cannotExportFile")), /no deja bajar/);
  assert.match(motivoDeDrive(403, errorDrive("insufficientFilePermissions")), /ya no tiene acceso/);
  assert.match(motivoDeDrive(404, "no es json"), /ya no tiene acceso/);
  assert.match(motivoDeDrive(429, ""), /esperar/);
  assert.equal(motivoDeDrive(500, ""), "Google Drive respondió 500.");
});

test("sólo espacios o saltos de línea cuenta como vacío", () => {
  assert.equal(tieneTexto(" \n\t"), false);
  assert.equal(tieneTexto(null), false);
  assert.equal(tieneTexto("hola"), true);
});
