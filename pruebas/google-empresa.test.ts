import test from "node:test";
import assert from "node:assert/strict";
import { clienteDe, clienteParaConectar, PERMISOS_EMPRESA, permisosPara, urlDePermiso, vueltaDe } from "@/lib/google-empresa";

/* El Google de la empresa (08/12): Yari crea su propio cliente OAuth en el Workspace nuevo. Con ése se pide todo lo de la
   empresa (sólo lectura) y la vuelta es /api/google/callback; sin él, el Drive sigue con el cliente de YouTube, como antes. */

const ENV = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_EMPRESA_CLIENT_ID", "GOOGLE_EMPRESA_CLIENT_SECRET"] as const;
function con(valores: Partial<Record<(typeof ENV)[number], string>>, f: () => void) {
  const antes = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  for (const k of ENV) { if (valores[k] === undefined) delete process.env[k]; else process.env[k] = valores[k]; }
  try { f(); } finally { for (const k of ENV) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; } }
}
const ORIGEN = "https://erp.ejemplo.com";

test("con el cliente de la empresa cargado, se conecta con ése, pide todo y vuelve a /api/google/callback", () => {
  con({ GOOGLE_CLIENT_ID: "yt-id", GOOGLE_CLIENT_SECRET: "yt-s", GOOGLE_EMPRESA_CLIENT_ID: "emp-id", GOOGLE_EMPRESA_CLIENT_SECRET: "emp-s" }, () => {
    const c = clienteParaConectar();
    assert.equal(c?.cual, "empresa");
    assert.equal(vueltaDe(c!, ORIGEN), `${ORIGEN}/api/google/callback`);
    const u = new URL(urlDePermiso(c!, ORIGEN, permisosPara(c!, "solo-drive"), "st"));
    assert.equal(u.searchParams.get("client_id"), "emp-id");
    assert.equal(u.searchParams.get("redirect_uri"), `${ORIGEN}/api/google/callback`);
    assert.equal(u.searchParams.get("access_type"), "offline");
    const pedidos = u.searchParams.get("scope")!.split(" ");
    for (const p of ["drive.readonly", "documents.readonly", "spreadsheets.readonly", "calendar.readonly", "gmail.readonly"]) {
      assert.ok(pedidos.some((x) => x.endsWith(p)), `falta ${p}`);
    }
    /* Todo de sólo lectura (menos la identidad). */
    assert.ok(PERMISOS_EMPRESA.every((x) => x === "openid" || x === "email" || x.endsWith(".readonly")));
  });
});

test("sin el cliente de la empresa, sigue el de YouTube con sólo el Drive y su vuelta de siempre", () => {
  con({ GOOGLE_CLIENT_ID: "yt-id", GOOGLE_CLIENT_SECRET: "yt-s" }, () => {
    const c = clienteParaConectar();
    assert.equal(c?.cual, "youtube");
    assert.equal(vueltaDe(c!, ORIGEN), `${ORIGEN}/api/youtube/callback`);
    assert.equal(permisosPara(c!, "solo-drive"), "solo-drive");
  });
});

test("un permiso guardado se renueva con el cliente del que salió; los viejos (sin cliente) son de YouTube", () => {
  con({ GOOGLE_CLIENT_ID: "yt-id", GOOGLE_CLIENT_SECRET: "yt-s", GOOGLE_EMPRESA_CLIENT_ID: "emp-id", GOOGLE_EMPRESA_CLIENT_SECRET: "emp-s" }, () => {
    assert.equal(clienteDe("empresa")?.id, "emp-id");
    assert.equal(clienteDe("youtube")?.id, "yt-id");
    assert.equal(clienteDe(null)?.id, "yt-id");
  });
  con({ GOOGLE_CLIENT_ID: "yt-id", GOOGLE_CLIENT_SECRET: "yt-s" }, () => {
    /* Si sacaron el de la empresa, no se renueva con otro cliente (Google lo rechazaría igual). */
    assert.equal(clienteDe("empresa"), null);
  });
  con({}, () => assert.equal(clienteParaConectar(), null));
});
