import test from "node:test";
import assert from "node:assert/strict";
import { clienteDe, clienteParaConectar, PERMISOS_EMPRESA, permisosPara, permiteEditar, reparoAlReconectar, urlDePermiso, vueltaDe } from "@/lib/google-empresa";

/* El Google de la empresa (08/12): Yari crea su propio cliente OAuth en el Workspace nuevo. Con ése se pide todo lo de la
   empresa (documentos para editar, lo demás sólo lectura) y la vuelta es /api/google/callback; sin él, el Drive sigue con el cliente de YouTube, como antes. */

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
    const G = "https://www.googleapis.com/auth/";
    /* Los documentos, para editar (Julieta aplica lo que se aprueba). */
    for (const p of ["drive", "documents", "spreadsheets", "presentations"]) assert.ok(pedidos.includes(G + p), `falta ${p}`);
    /* Correo, formularios y contactos: sólo lectura; nunca para mandar mails. El calendario: leerlo y, desde el 10/12
       (Juan), crear y mover EVENTOS para que Julieta agende; nunca el permiso entero (calendarios, quién los ve). */
    for (const p of ["calendar.readonly", "calendar.events", "gmail.readonly", "forms.body.readonly", "contacts.readonly"]) assert.ok(pedidos.includes(G + p), `falta ${p}`);
    assert.ok(!pedidos.some((x) => /\/(gmail\.(send|modify|compose)|calendar|mail\.google\.com\/)$/.test(x)));
    assert.ok(PERMISOS_EMPRESA.filter((x) => !x.endsWith(".readonly")).every((x) => ["openid", "email", G + "drive", G + "documents", G + "spreadsheets", G + "presentations", G + "calendar.events"].includes(x)));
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

test("el permiso de edición se reconoce sólo con drive completo (el de sólo lectura de antes no alcanza)", () => {
  const G = "https://www.googleapis.com/auth/";
  assert.equal(permiteEditar(`openid ${G}drive ${G}documents`), true);
  assert.equal(permiteEditar(`openid ${G}drive.readonly ${G}documents.readonly`), false);
  assert.equal(permiteEditar(null), false);
  assert.equal(permiteEditar(""), false);
});

test("al reconectar no se pisa la conexión que anda con otra cuenta ni con permisos destildados (11/12)", () => {
  const antes = { cuenta: "empresa@ejemplo.com", cliente: "empresa" };
  const todo = PERMISOS_EMPRESA.join(" ");
  assert.equal(reparoAlReconectar(antes, "Empresa@ejemplo.com", todo), null);
  assert.equal(reparoAlReconectar(antes, "otra@ejemplo.com", todo), "otra-cuenta");
  assert.equal(reparoAlReconectar(antes, null, todo), "otra-cuenta");
  assert.equal(reparoAlReconectar(antes, "empresa@ejemplo.com", todo.replace(/\S+gmail\.readonly/, "")), "permiso-incompleto");
  assert.equal(reparoAlReconectar(null, "empresa@ejemplo.com", ""), null, "la primera vez, como siempre");
  assert.equal(reparoAlReconectar({ cuenta: "x@ejemplo.com", cliente: null }, "empresa@ejemplo.com", todo), null, "pasar del cliente de YouTube al de la empresa");
});
