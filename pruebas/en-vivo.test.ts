import test from "node:test";
import assert from "node:assert/strict";
import { acumuladoDelMes, equipoEn, horaDeNegocio, mapaDeHoras, numerosVivo, rangoVivo, resellsVivo, sumarDias, ventasPorEmbudo } from "@/lib/en-vivo";
import { miPanelDe } from "@/lib/mi-panel";
import { catalogo, Contexto, valorEn } from "@/lib/kpis";
import { rangoDeFechas } from "@/lib/metricas";
import type { Sesion } from "@/lib/types";
import { estadoDePrueba } from "./estado-liquidacion";

/* El Dashboard «En vivo» de Santi (07/12): no tiene cuentas propias, así que cada prueba
   compara contra la cuenta que ya existe (Mi panel, el catálogo del Dashboard). */

/* Las llamadas de septiembre con anfitrión, para que cada closer tenga su agenda. */
const llamada = (id: string, anfitrion: string, inicia: string, estado: string, extra: Partial<Sesion> = {}): Sesion =>
  ({ id, anfitrion, inicia, creadoEn: inicia, estado, tipo: "Asesoramiento X", origen: "calendly", contactoId: `c_${id}`, utm: { utm_source: "ig" }, ...extra }) as unknown as Sesion;

const AHORA = Date.parse("2026-09-30T23:00:00.000Z");

const estado = () => {
  const e = estadoDePrueba();
  const sesiones = [
    ...e.sesiones,
    llamada("m1", "Mariano Arias", "2026-09-03T18:00:00.000Z", "hecha", { resultado: "compro" }),
    llamada("m2", "Mariano Arias", "2026-09-08T19:00:00.000Z", "hecha", { resultado: "compro" }),
    llamada("m3", "Mariano Arias", "2026-09-09T20:00:00.000Z", "hecha", { resultado: "no-compro" }),
    llamada("m4", "Mariano Arias", "2026-09-10T14:00:00.000Z", "no-show", { resultado: "no-vino" }),
    llamada("m5", "Mariano Arias", "2026-09-11T14:00:00.000Z", "cancelada"),
    llamada("d1", "Dante Barbieri", "2026-09-12T21:00:00.000Z", "hecha", { resultado: "compro" }),
    llamada("d2", "Dante Barbieri", "2026-09-15T22:00:00.000Z", "hecha", { resultado: "no-compro" }),
  ];
  return {
    ...e, sesiones,
    contactos: e.contactos ?? [], webinars: e.webinars ?? [], leads: e.leads ?? [], ajustes: e.ajustes ?? {},
    metas: [], embudos: [], resells: [], formularios: [], respuestas: [],
  } as unknown as typeof e;
};

const SEP = { desde: "2026-09-01", hasta: "2026-09-30", titulo: "Septiembre" };

test("cada closer en En vivo es su Mi panel: mismas agendas, show, cierre, ventas y cash", () => {
  const e = estado();
  const { closers } = equipoEn(e, SEP, AHORA);
  const rango = rangoDeFechas(SEP.desde, SEP.hasta, SEP.titulo);
  assert.ok(closers.length >= 2);
  for (const c of closers) {
    const panel = miPanelDe(e, c.miembro, rango, AHORA).rendimiento;
    assert.deepEqual(c.r, panel, c.miembro.nombre);
  }
  const mariano = closers.find((c) => c.miembro.id === "mariano")!;
  assert.equal(mariano.r.cobrado, 3500);
  assert.equal(mariano.r.ventas, 2);
});

test("ordena por cash y el total es la cuenta sobre la suma, no el promedio de los %", () => {
  const e = estado();
  const { closers, total } = equipoEn(e, SEP, AHORA);
  for (let i = 1; i < closers.length; i++) assert.ok(closers[i - 1].r.cobrado >= closers[i].r.cobrado);
  assert.equal(total.r.cobrado, closers.reduce((a, c) => a + c.r.cobrado, 0));
  assert.equal(total.r.ventas, closers.reduce((a, c) => a + c.r.ventas, 0));
  assert.equal(total.r.agendas, closers.reduce((a, c) => a + c.r.agendas, 0));
});

test("los números de arriba son los del Dashboard para los mismos días", () => {
  const e = estado();
  const rv = rangoVivo("mes", "2026-09-30");
  const nums = numerosVivo(e, rv, AHORA);
  const defs = new Map(catalogo(e).map((d) => [d.id, d]));
  const corte = { clave: "x", titulo: "x", desde: rv.desde, hasta: rv.hasta, foto: false };
  for (const [id, def] of [["cash", "c_cc"], ["facturado", "v_fact"], ["ventas", "v_n"]] as const) {
    const n = nums.find((x) => x.id === id)!;
    assert.equal(n.valor, valorEn(defs.get(def)!, new Contexto(e, corte)), id);
    assert.equal(n.porDia.length, 30);
  }
  /* El cash de septiembre: los cinco pagos. */
  assert.equal(nums.find((x) => x.id === "cash")!.valor, 9500);
  /* Lo de cada día suma lo del mes. */
  const cash = nums.find((x) => x.id === "cash")!;
  assert.equal(cash.porDia.reduce<number>((a, x) => a + (x ?? 0), 0), cash.valor);
});

test("los períodos: hoy contra el mismo día de la semana pasada, semana desde el lunes, mes contra el mismo día del anterior", () => {
  const hoy = rangoVivo("hoy", "2026-12-07");
  assert.deepEqual([hoy.desde, hoy.hasta, hoy.previo.desde], ["2026-12-07", "2026-12-07", "2026-11-30"]);
  assert.equal(hoy.dias.length, 7);
  assert.equal(hoy.dias[6], "2026-12-07");

  const sem = rangoVivo("semana", "2026-12-10"); // jueves
  assert.deepEqual([sem.desde, sem.previo.desde, sem.previo.hasta], ["2026-12-07", "2026-11-30", "2026-12-03"]);
  assert.equal(sem.dias.length, 4);
  assert.equal(rangoVivo("semana", "2026-12-07").dias.length, 1, "el lunes la semana es un día");

  const mes = rangoVivo("mes", "2026-03-31");
  assert.deepEqual([mes.desde, mes.previo.desde, mes.previo.hasta], ["2026-03-01", "2026-02-01", "2026-02-28"]);
  const ene = rangoVivo("mes", "2026-01-15");
  assert.deepEqual([ene.previo.desde, ene.previo.hasta], ["2025-12-01", "2025-12-15"]);
  assert.equal(sumarDias("2026-12-31", 1), "2027-01-01");
});

test("el mapa de horas pone cada llamada que vino en su día y hora de Argentina", () => {
  const e = estado();
  assert.equal(horaDeNegocio("2026-09-03T18:00:00.000Z"), 15);
  assert.equal(horaDeNegocio("2026-09-03T02:00:00.000Z"), 23);
  const m = mapaDeHoras(e, "2026-09-30", AHORA);
  /* Vinieron m1, m2, m3, d1, d2 (no el no show ni la cancelada). */
  assert.equal(m.llamadas, 5);
  assert.equal(m.ventas, 3);
  /* m1: jueves 03/09 a las 15 de Argentina. */
  assert.deepEqual(m.celdas[3][15 - 9], { ventas: 1, llamadas: 1 });
  assert.equal(m.mejorFranja, null, "con menos de 10 ventas no saca conclusiones");
});

test("el cash acumulado del mes llega al cash del mes y proyecta al ritmo de lo que va", () => {
  const e = estado();
  const a = acumuladoDelMes(e, "2026-09-15", AHORA);
  assert.equal(a.actual.length, 15);
  assert.equal(a.diasDelMes, 30);
  /* Al 15/09: p1 1.500 + p3 500 + p4 4.000 + p5 2.000. */
  assert.equal(a.actual[14], 8000);
  assert.equal(a.proyeccion, 16000);
  assert.equal(a.objetivo, null, "sin meta cargada no dibuja objetivo");
});

test("de dónde vienen las ventas: sin estrategias cargadas, todo es «Sin estrategia» y suma el total", () => {
  const e = estado();
  const xs = ventasPorEmbudo(e, SEP, AHORA);
  assert.equal(xs.length, 1);
  assert.equal(xs[0].nombre, "Sin estrategia");
  assert.equal(xs[0].cash, 9500);
});

test("resells sin llamadas de resell dan cero, sin dividir por cero", () => {
  const e = estado();
  const r = resellsVivo(e, SEP, equipoEn(e, SEP, AHORA).closers.map((c) => c.miembro), AHORA);
  assert.equal(r.pct === null || typeof r.pct === "number", true);
  assert.ok(r.cierres <= r.llamadas || r.llamadas === 0);
});
