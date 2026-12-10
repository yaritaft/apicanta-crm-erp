/* El archivo de Slack y el cruce de #llamadas-de-venta con el ERP (Juan, 10/12). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { filaDe, leerAvisoDeVenta, cruzarVentas } from "../src/slack-archivo.mjs";

test("guarda lo que alguien escribió, no las entradas al canal", () => {
  assert.equal(filaDe("C1", { ts: "1.1", subtype: "channel_join", text: "x se unió" }), null);
  const f = filaDe("C1", { ts: "1796900000.1", user: "U1", text: "hola", thread_ts: "1796800000.1" }, () => "Dante");
  assert.equal(f.autor, "Dante"); assert.equal(f.hilo, "1796800000.1"); assert.equal(f.borrado, false);
});

test("lee el aviso de venta: nombre, mail y teléfono", () => {
  const a = leerAvisoDeVenta("German Cuevas 10.12: abona $1000 <mailto:german.1990.cuevas@gmail.com|german.1990.cuevas@gmail.com> <tel:+5491122515719|+54 9 11 2251-5719> <@U0AU08BG6EA> xfa");
  assert.equal(a.nombre, "German Cuevas"); assert.deepEqual(a.mails, ["german.1990.cuevas@gmail.com"]); assert.deepEqual(a.tels, ["22515719"]);
});

test("cruza: cargada por mail, por teléfono, sin cargar y cargada sin aviso", () => {
  const avisos = [
    { nombre: "Ana Pérez", mails: ["ana@x.com"], tels: [], quien: "Dante", cuando: "2026-12-10 10:00", texto: "Ana" },
    { nombre: "Beto Gómez", mails: [], tels: ["22515719"], quien: "Mariano", cuando: "2026-12-10 11:00", texto: "Beto" },
    { nombre: "Carla Ruiz", mails: ["carla@x.com"], tels: [], quien: "Valentín", cuando: "2026-12-10 12:00", texto: "Carla" },
  ];
  const ventas = [
    { id: "v1", contactoId: "l1", contactoNombre: "Ana P", fecha: "2026-12-10", closerId: "e1" },
    { id: "v2", contactoId: "l2", contactoNombre: "Roberto", fecha: "2026-12-09", closerId: "e2" },
    { id: "v3", contactoId: "l3", contactoNombre: "Diego Sosa", fecha: "2026-12-10", closerId: "e1" },
    { id: "v4", contactoId: "l4", contactoNombre: "Vieja", fecha: "2026-11-01", closerId: "e1" },
  ];
  const leads = [{ id: "l1", email: "ANA@x.com " }, { id: "l2", telefono: "+54 9 11 2251-5719" }, { id: "l3", email: "diego@x.com" }, { id: "l4", email: "v@x.com" }];
  const r = cruzarVentas(avisos, ventas, leads, [{ id: "e1", nombre: "Dante" }], { desde: "2026-12-10", hasta: "2026-12-10" });
  assert.equal(r.avisadas.length, 2);
  assert.deepEqual(r.sinCargar.map((x) => x.cliente), ["Carla Ruiz"]);
  assert.deepEqual(r.ventasSinAviso.map((x) => x.cliente), ["Diego Sosa"]); // la vieja queda afuera del rango
});

test("novedades: cuenta sólo las que faltan, y lo que necesita de Manu", async () => {
  const { pendientes, textoParaContar } = await import("../src/novedades.mjs");
  const lista = [{ id: "a", que: "A" }, { id: "b", que: "B", pedido: "pedile X" }];
  assert.deepEqual(pendientes(lista, new Set(["a"])).map((n) => n.id), ["b"]);
  assert.match(textoParaContar(lista), /pedile X/);
});

test("tolerancia: en tiempo hasta 5 h, pendiente hasta el fin del día, atrasada después", async () => {
  const { plazoDeCarga } = await import("../src/slack-archivo.mjs");
  const ahora = new Date("2026-12-10T22:00:00-03:00");
  assert.equal(plazoDeCarga("2026-12-10 19:30", ahora).estado, "en tiempo");
  assert.equal(plazoDeCarga("2026-12-10 10:00", ahora).estado, "pendiente");
  assert.equal(plazoDeCarga("2026-12-09 23:00", ahora).estado, "atrasada");
});
