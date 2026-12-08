import test from "node:test";
import assert from "node:assert/strict";
import { alcanceDe, embudoVivo, equipoEn, mapaDeHoras } from "@/lib/en-vivo";
import { Contexto } from "@/lib/kpis";
import { nombreDePrograma, opcionesDePrograma, programaValido, ventaDelPrograma } from "@/lib/filtro-programa";
import type { Producto, Sesion } from "@/lib/types";
import { estadoDePrueba } from "./estado-liquidacion";

/* El filtro «Programa» (Yari, 08/12): todas las llamadas son para la mentoría, así que el programa
   corta los cierres y su plata, nunca las llamadas. Una llamada que terminó en downsell sigue siendo
   llamada con «Mentorías», pero no cierre. */

const llamada = (id: string, inicia: string, extra: Partial<Sesion> = {}): Sesion =>
  ({ id, anfitrion: "Mariano Arias", inicia, creadoEn: inicia, estado: "hecha", tipo: "Asesoramiento X", origen: "calendly", contactoId: `c_${id}`, utm: { utm_source: "ig" }, ...extra }) as unknown as Sesion;

const AHORA = Date.parse("2026-09-30T23:00:00.000Z");
const SEP = { desde: "2026-09-01", hasta: "2026-09-30", titulo: "Septiembre" };

const estado = () => {
  const e = estadoDePrueba();
  const productos: Producto[] = [
    { id: "p_ment", nombre: "Hackear AI", precioLista: 3000, tipo: "principal", activo: true, orden: 1 },
    { id: "p_down", nombre: "Downsell", precioLista: 497, tipo: "downsell", activo: true, orden: 2 },
  ];
  /* m1 terminó en la mentoría (v1), m2 en el downsell (v2), m3 no compró. */
  const ventas = e.ventas.map((v) => (v.id === "v1" ? { ...v, sesionId: "m1" } : v.id === "v2" ? { ...v, sesionId: "m2" } : v));
  const sesiones = [
    ...e.sesiones,
    llamada("m1", "2026-09-03T18:00:00.000Z", { resultado: "compro" }),
    llamada("m2", "2026-09-08T19:00:00.000Z", { resultado: "compro" }),
    llamada("m3", "2026-09-09T20:00:00.000Z", { resultado: "no-compro" }),
  ];
  return {
    ...e, productos, ventas, sesiones,
    contactos: e.contactos ?? [], webinars: e.webinars ?? [], leads: e.leads ?? [], ajustes: e.ajustes ?? {},
    metas: [], embudos: [], resells: [], formularios: [], respuestas: [],
  } as unknown as typeof e;
};

test("con «Todas las mentorías» las llamadas son las mismas y sólo cierra la venta de la mentoría", () => {
  const e = estado();
  const sin = equipoEn(e, SEP, AHORA).closers.find((c) => c.miembro.id === "mariano")!;
  const con = equipoEn(e, SEP, AHORA, { programa: "tipo:principal" }).closers.find((c) => c.miembro.id === "mariano")!;
  assert.equal(sin.r.ventas, 2);
  assert.equal(con.r.ventas, 1);
  assert.equal(con.r.agendas, sin.r.agendas);
  assert.equal(con.r.showUps, sin.r.showUps);
  assert.ok((con.r.pctCierre ?? 0) < (sin.r.pctCierre ?? 0));
});

test("la llamada que terminó en downsell no es cierre de la mentoría, pero sí del downsell", () => {
  const e = estado();
  const filaDe = (id: string) => ({ resultado: "Con cierre", ventaIds: id === "m1" ? ["v1"] : ["v2"] }) as never;
  const ment = alcanceDe(e, { programa: "tipo:principal" });
  const down = alcanceDe(e, { programa: "p_down" });
  assert.equal(ment.cierre(filaDe("m1")), true);
  assert.equal(ment.cierre(filaDe("m2")), false);
  assert.equal(down.cierre(filaDe("m2")), true);
  assert.equal(down.cierre(filaDe("m1")), false);
  assert.equal(ment.todas, true);
  assert.equal(ment.general, false);
});

test("en el Dashboard el programa corta ventas y su plata, no las llamadas", () => {
  const e = estado();
  const corte = { clave: "x", titulo: "x", desde: SEP.desde, hasta: SEP.hasta, foto: false };
  const todo = new Contexto(e, corte);
  const ment = new Contexto(e, { ...corte, filtro: { programa: "tipo:principal" } });
  assert.deepEqual(ment.sesiones()?.map((s) => s.id), todo.sesiones()?.map((s) => s.id));
  assert.ok(ment.ventas().every((v) => v.productoId === "p_ment"));
  assert.ok(ment.ventas().length < todo.ventas().length);
  assert.ok(ment.facturado() < todo.facturado());
  /* Las métricas del webinar cuentan todas sus ventas: con un programa no se muestran. */
  assert.equal(ment.web(), null);
  /* Se combina con un embudo: las ventas de ese embudo Y de ese programa. */
  const otro = new Contexto(e, { ...corte, filtro: { programa: "tipo:principal", embudoId: "no-existe" } });
  assert.equal(otro.ventas().length, 0);
});

test("dos tasas de cierre: mentoría y downsell, sobre las mismas llamadas que vinieron", () => {
  const e = estado();
  const mariano = equipoEn(e, SEP, AHORA).closers.find((c) => c.miembro.id === "mariano")!;
  const vinieron = mariano.r.showUps;
  assert.ok(vinieron >= 3);
  assert.equal(mariano.cierre.mentorias, 1);
  assert.equal(mariano.cierre.downsells, 1);
  assert.equal(mariano.cierre.pctMentoria, Math.round((1 / vinieron) * 1000) / 10);
  assert.equal(mariano.cierre.pctDownsell, Math.round((1 / vinieron) * 1000) / 10);
  /* El rescate: de los que no compraron la mentoría, cuántos se llevaron el downsell. */
  assert.equal(mariano.cierre.pctRescate, Math.round((1 / (vinieron - 1)) * 1000) / 10);
  /* Sumadas no pasan del cierre de todo. */
  assert.ok((mariano.cierre.pctMentoria ?? 0) + (mariano.cierre.pctDownsell ?? 0) <= (mariano.r.pctCierre ?? 0));
  /* El embudo de arriba usa la misma cuenta. */
  const emb = embudoVivo(e, SEP, AHORA);
  assert.ok(emb.cierre.mentorias >= 1 && emb.cierre.downsells >= 1);
  /* El mapa de horas sólo cuenta la llamada de la mentoría (m1), no la del downsell (m2). */
  assert.equal(mapaDeHoras(e, "2026-09-30", AHORA).ventas, 1);
});

test("el cierre va con la llamada: la mentoría cerrada en el seguimiento cuenta en el mes de la llamada, no en el de la venta", () => {
  /* Dante (08/12): 3 mentorías de diciembre salían de llamadas de noviembre y daba 150%. */
  const e = estado();
  const OCT = { desde: "2026-10-01", hasta: "2026-10-31", titulo: "Octubre" };
  const ventas = e.ventas.map((v) => (v.id === "v1" ? { ...v, fecha: "2026-10-05T15:00:00.000Z" } : v));
  const e2 = { ...e, ventas } as typeof e;
  const sep = equipoEn(e2, SEP, AHORA).closers.find((c) => c.miembro.id === "mariano")!;
  assert.equal(sep.cierre.mentorias, 1, "la llamada m1 es de septiembre");
  const oct = equipoEn(e2, OCT, AHORA).closers.find((c) => c.miembro.id === "mariano");
  assert.ok(!oct || oct.cierre.mentorias === 0, "octubre no tiene llamadas: no puede tener cierres");
  assert.ok(!oct || (oct.cierre.pctMentoria ?? 0) <= 100);
});

test("una venta sin llamada (Principals de una venta interna) no es cierre de mentoría", () => {
  const e = estado();
  const ventas = [...e.ventas, { ...e.ventas.find((v) => v.id === "v1")!, id: "v9", sesionId: undefined }];
  const mariano = equipoEn({ ...e, ventas } as typeof e, SEP, AHORA).closers.find((c) => c.miembro.id === "mariano")!;
  assert.equal(mariano.cierre.mentorias, 1);
});

test("la mentoría del lanzamiento interno no es cierre de llamada", () => {
  const e = estado();
  const ventas = e.ventas.map((v) => (v.id === "v1" ? { ...v, embudoId: "emb_lanzamiento_interno" } : v));
  const mariano = equipoEn({ ...e, ventas } as typeof e, SEP, AHORA).closers.find((c) => c.miembro.id === "mariano")!;
  assert.equal(mariano.cierre.mentorias, 0);
  assert.equal(mariano.cierre.downsells, 1);
});

test("las opciones, los nombres y qué venta entra", () => {
  const e = estado();
  const grupos = opcionesDePrograma(e);
  assert.equal(grupos[0].opciones[0].valor, "tipo:principal");
  assert.ok(grupos.some((g) => g.titulo === "Mentorías" && g.opciones.some((o) => o.valor === "p_ment")));
  assert.equal(nombreDePrograma(e, "p_down"), "Downsell");
  assert.equal(nombreDePrograma(e, "tipo:downsell"), "Todos los downsells");
  assert.equal(programaValido(e, "tipo:evento"), false);
  assert.equal(programaValido(e, "p_borrado"), false);
  const tipo = (id: string) => e.productos.find((p) => p.id === id)?.tipo;
  const v1 = e.ventas.find((v) => v.id === "v1")!;
  assert.equal(ventaDelPrograma(tipo, v1, undefined), true);
  assert.equal(ventaDelPrograma(tipo, v1, "tipo:downsell"), false);
  assert.equal(ventaDelPrograma(tipo, { ...v1, productoId: undefined }, "tipo:principal"), false);
});
