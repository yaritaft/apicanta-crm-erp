/* Lo que encontró la prueba de estrés del 29/12 en el seguimiento y los recordatorios. */
process.env.MARTINA_ENV = "/dev/null";
import test from "node:test";
import assert from "node:assert/strict";
const { comentarioDeSeguimiento } = await import("../src/seguimiento.mjs");
const { soloDia } = await import("../src/agente.mjs");
const { config } = await import("../src/config.mjs");
config.supabaseUrl = "https://base.test"; config.supabaseServicio = "prueba"; // el fetch es de mentira (abajo)
const { tic } = await import("../src/recordatorios.mjs");

const x = { id: "t", fecha: "2027-01-04", quienes: [{ nombre: "Ana Pérez" }] };
test("si ya contestaron en la tarea, no dice «pregunté varias veces»", () => {
  assert.equal(comentarioDeSeguimiento(x, { n: 3 }, { hoy: "2027-01-08", coo: "Manu" }).marca, "escalada");
  assert.equal(comentarioDeSeguimiento(x, { n: 3 }, { hoy: "2027-01-08", coo: "Manu", contestada: true }), null);
  assert.equal(comentarioDeSeguimiento({ ...x, quienes: [] }, { n: 1 }, { hoy: "2027-01-08", coo: "Manu" }), null);
});
test("una fecha con hora se queda con el día", () => {
  assert.equal(soloDia("2027-01-06T00:00"), "2027-01-06"); assert.equal(soloDia("2027-01-06"), "2027-01-06"); assert.equal(soloDia(), "");
});

/** La base de mentira: una fila, con el mismo filtro que usa el reloj. */
function base(fila) {
  globalThis.fetch = async (url, o = {}) => {
    const q = new URL(url).searchParams; let d = [];
    if ((o.method ?? "GET") === "GET") d = fila.activo ? [{ ...fila }] : [];
    else if ((!q.get("activo") || fila.activo) && (!q.get("proximo") || q.get("proximo") === `eq.${fila.proximo}`)) { Object.assign(fila, JSON.parse(o.body)); d = [{ ...fila }]; }
    return new Response(JSON.stringify(d), { status: 200, headers: { "content-type": "application/json" } });
  };
}
const nueva = () => ({ id: 1, para: "U1", paraNombre: "Ana", texto: "llamá", proximo: "2027-01-05T13:00:00+00:00", repetir: "no", hasta: null, tareaId: null, activo: true, enviados: 0 });
const ahora = new Date("2027-01-05T13:00:30Z");

test("si Slack dice que no, el recordatorio vuelve a la fila y sale después", async () => {
  const f = nueva(); base(f); let van = 0; const salio = [];
  const enviar = async (_, t) => { if (!van++) throw new Error("Slack chat.postMessage: ratelimited"); salio.push(t); };
  await tic({ enviar, ahora }); assert.equal(f.activo, true); assert.equal(f.enviados, 0);
  await tic({ enviar, ahora }); assert.deepEqual(salio, ["llamá"]); assert.equal(f.activo, false);
});
test("si algo ya le llegó, no lo repite", async () => {
  const f = nueva(); base(f);
  await tic({ enviar: async () => { throw Object.assign(new Error("Slack chat.postMessage: internal_error"), { yaSalio: true }); }, ahora });
  assert.equal(f.activo, false);
});
test("dos pasadas encimadas no mandan dos veces", async () => {
  const f = nueva(); base(f); let n = 0; const enviar = async () => { n++; await new Promise((ok) => setTimeout(ok, 20)); };
  await Promise.all([tic({ enviar, ahora }), tic({ enviar, ahora })]); assert.equal(n, 1);
});
test("si llega muy tarde, lo dice", async () => {
  const f = nueva(); base(f); const s = []; await tic({ enviar: async (_, t) => s.push(t), ahora: new Date("2027-01-05T16:00:00Z") });
  assert.match(s[0], /antes\nllamá/);
});
