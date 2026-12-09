import { test } from "node:test";
import assert from "node:assert/strict";
import { esSoloLectura, PERMISOS_RESPALDO } from "../src/lib/google-empresa";

/* La copia semanal (pedido de Yari, 09/12) sólo acepta un permiso del Drive que no pueda escribir. */
const G = "https://www.googleapis.com/auth/";

test("el permiso de la copia es sólo lectura", () => {
  assert.equal(esSoloLectura(PERMISOS_RESPALDO.join(" ")), true);
  assert.equal(esSoloLectura(`openid ${G}userinfo.email ${G}drive.readonly`), true);
});

test("si vino con edición o con otra cosa, no sirve", () => {
  assert.equal(esSoloLectura(`openid email ${G}drive.readonly ${G}drive`), false);
  assert.equal(esSoloLectura(`openid email ${G}drive.readonly ${G}documents`), false);
  assert.equal(esSoloLectura(`openid email ${G}drive.readonly ${G}gmail.readonly`), false);
  assert.equal(esSoloLectura("openid email"), false);
  assert.equal(esSoloLectura(null), false);
});
