/* Aldana, 16/12: una pestaña que no sabía lo que ya había en la base importó los reembolsos de las pasarelas como nuevos y devolvió a
   «por confirmar» devoluciones ya confirmadas. Con la cola de verdad contra una base de mentira. */
import test from "node:test";
import assert from "node:assert/strict";
import { BaseFalsa, esperarHasta, instalar } from "./_nube";
import { conDemo, estadoDe, yEsperar } from "./_escenas";
import { storeNuevo } from "./_fresco";
import type { ReembolsoCrudo } from "@/lib/reembolsos";
import type { E } from "./_acciones";

const base = new BaseFalsa();
instalar(base);

const crudo = (n: string) => ({
  proveedor: "stripe", referencia: `re_${n}`, referenciasCobro: [`ch_${n}`], monto: 500, moneda: "USD", fecha: "2026-11-12T20:00:00.000Z",
}) as ReembolsoCrudo;
const cobro = (n: string) => ({
  proveedor: "stripe", referencia: `ch_${n}`, fecha: "2026-11-12T20:00:00.000Z", monto: 500, fee: 10, moneda: "USD", clienteNombre: n,
}) as E;
const deLaBase = (tabla: string, ref: string) => [...base.tabla(tabla).values()].filter((f) => String(f.referencia).endsWith(ref));

/** Dos pestañas: la vieja cargó antes de que la otra importara y alguien confirmara. */
async function escena(n: string) {
  const buena = await conDemo(base);
  const vieja = await storeNuevo();
  await vieja.cargarDeLaNube();
  await yEsperar(buena, () => { buena.acciones.importarMovimientos([cobro(n)], "api"); buena.acciones.importarReembolsos([crudo(n)]); });
  const [d] = deLaBase("devoluciones", `re_${n}`);
  Object.assign(d, { estado: "confirmada", cargadaPor: "Finanzas" });
  Object.assign(deLaBase("movimientos", `ch_${n}`)[0], { estado: "conciliado" });
  return { vieja, id: String(d.id), antes: JSON.stringify(d) };
}

test("una pestaña vieja que importa NO pisa lo confirmado, y lo nuevo de la misma tanda entra igual", async () => {
  const { vieja, id, antes } = await escena("uno");
  await yEsperar(vieja, () => {
    vieja.acciones.importarMovimientos([cobro("uno"), cobro("uno_nuevo")], "api");
    vieja.acciones.importarReembolsos([crudo("uno"), crudo("uno_nuevo")]);
  });
  assert.equal(JSON.stringify(base.tabla("devoluciones").get(id)), antes, "la confirmada queda idéntica");
  assert.equal(deLaBase("movimientos", "ch_uno").length, 1);
  assert.equal(deLaBase("movimientos", "ch_uno")[0].estado, "conciliado");
  assert.equal(deLaBase("devoluciones", "re_uno_nuevo").length, 1);
  assert.equal(deLaBase("movimientos", "ch_uno_nuevo").length, 1);
  /* Y la pantalla termina mostrando lo de la base, no lo que creyó importar. */
  assert.ok(await esperarHasta(() => estadoDe(vieja).devoluciones.find((x: E) => x.id === id)?.estado === "confirmada"));
  assert.ok(await esperarHasta(() => estadoDe(vieja).movimientos.filter((m: E) => m.referencia === "ch_uno").every((m: E) => m.estado === "conciliado")));
});

test("si relee la base antes de importar, ni siquiera lo cree nuevo", async () => {
  const { vieja } = await escena("dos");
  assert.equal(await vieja.acciones.prepararImportacion(), true);
  assert.equal(vieja.acciones.importarMovimientos([cobro("dos")], "api").nuevos, 0);
  assert.equal(vieja.acciones.importarReembolsos([crudo("dos")])!.nuevas.length, 0);
});

test("sin haber cargado nada de la base, no deja importar", async () => {
  const S = await storeNuevo();
  assert.equal(await S.acciones.prepararImportacion(), false);
});
