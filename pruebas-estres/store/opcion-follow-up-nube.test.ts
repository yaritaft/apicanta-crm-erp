/* 23/12, Liliana: «no me deja agregar una nueva opción en el follow up». Con la nube: la opción la suma la base, otra pestaña que
   cambia algo de Ajustes no se la borra, y si la base falla se dice qué pasó (no «probá de nuevo»). */
import test from "node:test";
import assert from "node:assert/strict";
import { BaseFalsa, instalar } from "./_nube";
import { conDemo, estadoDe, yEsperar } from "./_escenas";
import { storeNuevo } from "./_fresco";
import { listasCs, LISTAS_POR_DEFECTO } from "@/lib/clientes-cs";

const base = new BaseFalsa();
instalar(base);

/** La base contesta a agregar_opcion_de_servicio() como supabase/opcion-de-servicio.sql, o con el error que se le pida. */
function conFuncion(error?: { status: number; code: string; message: string } | "red") {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
    if (!String(u).includes("/rpc/agregar_opcion_de_servicio")) return real(u, i);
    if (error === "red") throw new TypeError("fetch failed");
    if (error) return new Response(JSON.stringify(error), { status: error.status, headers: { "content-type": "application/json" } });
    const p = JSON.parse(String(i!.body)) as { p_lista: string; p_opcion: string; p_base: string[] };
    const fila = base.tabla("ajustes").get("1")! as Record<string, any>;
    const lista = [...(fila.seguimiento?.listas?.[p.p_lista] ?? p.p_base), p.p_opcion];
    base.tabla("ajustes").set("1", { ...fila, seguimiento: { ...fila.seguimiento, listas: { ...fila.seguimiento?.listas, [p.p_lista]: lista } } });
    return new Response(JSON.stringify({ valor: p.p_opcion, nueva: true, lista }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return () => { globalThis.fetch = real; };
}
const enLaBase = () => (base.tabla("ajustes").get("1") as Record<string, any>).seguimiento?.listas?.followUps as string[] | undefined;

test("dos personas agregan desde pestañas abiertas antes: quedan las dos, y cambiar el tema en una vieja no borra ninguna", async () => {
  await conDemo(base);
  const lili = await storeNuevo(); await lili.cargarDeLaNube();
  const otra = await storeNuevo(); await otra.cargarDeLaNube();
  const sacar = conFuncion();
  try {
    assert.deepEqual(await lili.acciones.agregarOpcionDeServicio("followUps", "Viaja en enero"), { ok: true, valor: "Viaja en enero", nueva: true });
    assert.deepEqual(await otra.acciones.agregarOpcionDeServicio("followUps", "Llamó la familia"), { ok: true, valor: "Llamó la familia", nueva: true });
    const todas = [...LISTAS_POR_DEFECTO.followUps, "Viaja en enero", "Llamó la familia"];
    assert.deepEqual(enLaBase(), todas);
    assert.deepEqual(listasCs(estadoDe(otra).ajustes.seguimiento).followUps, todas, "la segunda ve también la de la primera");
    const vieja = await storeNuevo();
    await vieja.cargarDeLaNube();
    await yEsperar(lili, () => lili.acciones.ajustesSilencioso({ tourVisto: true }));
    await yEsperar(lili, () => lili.acciones.ajustes({ negocio: "Apicanta" }));
    assert.deepEqual(enLaBase(), todas, "Lili sólo conocía la suya y no pisó la otra");
    assert.deepEqual(listasCs(estadoDe(vieja).ajustes.seguimiento).followUps, todas, "al recargar están");
  } finally { sacar(); }
});

test("si la base falla no se agrega nada y se dice qué pasó, con el código cuando el error es nuestro", async () => {
  await conDemo(base);
  const S = await storeNuevo(); await S.cargarDeLaNube();
  const antes = JSON.stringify(estadoDe(S).ajustes.seguimiento ?? null);
  const callar = console.error; console.error = () => {};
  try {
    const con = async (e: Parameters<typeof conFuncion>[0]) => { const sacar = conFuncion(e); try { return await S.acciones.agregarOpcionDeServicio("followUps", "Algo nuevo"); } finally { sacar(); } };
    const nuestro = await con({ status: 400, code: "21000", message: "UPDATE requires a WHERE clause" });
    assert.equal(nuestro.ok, false);
    assert.match(nuestro.error, /error de la app.*21000/);
    assert.doesNotMatch(nuestro.error, /probá de nuevo/i);
    assert.match((await con({ status: 403, code: "42501", message: "No tenés permiso" })).error, /permiso/);
    assert.match((await con("red")).error, /conexión/);
    assert.equal(JSON.stringify(estadoDe(S).ajustes.seguimiento ?? null), antes, "en la pantalla tampoco quedó");
  } finally { console.error = callar; }
});
