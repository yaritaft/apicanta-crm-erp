import test from "node:test";
import assert from "node:assert/strict";
import { cuentaDelRetiro, montosParecidos, retirosParecidos } from "@/lib/retiros";
import type { Gasto } from "@/lib/types";

/* Aldana (12/12): el retiro de US$ 50.000 quedó cargado en Financiera ARS (11/12) y en Financiera USD (12/12). */

const retiro = (id: string, monto: number, fecha: string, cuentaId?: string, proveedor?: string): Gasto => ({
  id, categoria: "Retiro de beneficios", grupo: "retiro", concepto: "Retiro de beneficios", monto, moneda: "USD",
  fecha, recurrente: false, proveedor, creadoEn: fecha, extra: cuentaId ? { cuentaId } : {},
} as Gasto);

const procesadores = [
  { id: "proc_financiera_ars", nombre: "Financiera ARS Juan" },
  { id: "proc_financiera_usd", nombre: "Financiera USD Juan" },
  { id: "proc_trust", nombre: "USDT Trust" },
];

test("el mismo retiro cargado en la otra Financiera al día siguiente se detecta", () => {
  const cargados = [retiro("a", 50000, "2026-12-11T15:00:00.000Z", "proc_financiera_ars")];
  const r = retirosParecidos(cargados, { monto: 50000, fecha: "2026-12-12T15:00:00.000Z" });
  assert.deepEqual(r.map((g) => g.id), ["a"]);
});

test("un retiro de otro monto, o de hace más de 3 días, no se parece", () => {
  const cargados = [
    retiro("a", 25000, "2026-12-04T15:00:00.000Z", "proc_trust"),
    retiro("b", 50000, "2026-12-01T15:00:00.000Z", "proc_financiera_usd"),
    retiro("c", 512, "2026-12-11T15:00:00.000Z", "proc_binance"),
  ];
  assert.equal(retirosParecidos(cargados, { monto: 50000, fecha: "2026-12-12T15:00:00.000Z" }).length, 0);
});

test("lo que no es un retiro no cuenta, y el que se está corrigiendo no se compara consigo mismo", () => {
  const gasto = { ...retiro("g", 50000, "2026-12-11T15:00:00.000Z"), grupo: "operativo" } as Gasto;
  const mio = retiro("mio", 50000, "2026-12-11T15:00:00.000Z", "proc_financiera_ars");
  assert.equal(retirosParecidos([gasto], { monto: 50000, fecha: "2026-12-11T15:00:00.000Z" }).length, 0);
  assert.equal(retirosParecidos([mio], { monto: 50000, fecha: "2026-12-11T15:00:00.000Z", excluirId: "mio" }).length, 0);
});

test("sin monto o con fecha inválida no se pregunta nada", () => {
  const cargados = [retiro("a", 50000, "2026-12-11T15:00:00.000Z")];
  assert.equal(retirosParecidos(cargados, { monto: 0, fecha: "2026-12-11T15:00:00.000Z" }).length, 0);
  assert.equal(retirosParecidos(cargados, { monto: 50000, fecha: "no es fecha" }).length, 0);
});

test("el margen es el 1 % o un dólar, lo que sea mayor", () => {
  assert.equal(montosParecidos(50000, 50400), true);
  assert.equal(montosParecidos(50000, 50600), false);
  assert.equal(montosParecidos(10, 10.9), true);
  assert.equal(montosParecidos(10, 12), false);
});

test("la cuenta del retiro sale del id, de lo escrito al cargarlo o dice «Sin especificar»", () => {
  assert.equal(cuentaDelRetiro(retiro("a", 1, "2026-12-11T15:00:00.000Z", "proc_financiera_ars", "otro"), procesadores), "Financiera ARS Juan");
  assert.equal(cuentaDelRetiro(retiro("b", 1, "2026-12-11T15:00:00.000Z", undefined, "Efectivo USD"), procesadores), "Efectivo USD");
  assert.equal(cuentaDelRetiro(retiro("c", 1, "2026-12-11T15:00:00.000Z"), procesadores), "Sin especificar");
});

test("el cartel de borrar un retiro dice monto, día y cuenta (dos retiros se llaman igual) y que el estado de resultados no cambia", async () => {
  const { cartelDeBorrarRetiro } = await import("@/lib/retiros");
  const c = cartelDeBorrarRetiro(retiro("a", 50000, "2026-12-11T15:00:00.000Z", "proc_financiera_ars"), procesadores);
  assert.equal(c.titulo, "¿Eliminar este retiro?");
  assert.match(c.texto, /50\.000/);
  assert.match(c.texto, /Financiera ARS Juan/);
  assert.match(c.texto, /11 dic 2026/);
  assert.match(c.texto, /estado de resultados no cambia/);
});
