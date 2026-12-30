import test from "node:test";
import assert from "node:assert/strict";
import {
  bolsilloDe, descuentoEnHonorarios, gastoQueManda, idDelDescuento, manerasDeDevolver, noSalioDeLaCaja, porDevolver, sincronizarDescuentos, textoDeBorrarGasto,
} from "@/lib/bolsillo";
import { alElegirPersona, alPagarloAlguien, borradorInicial, datosDelGasto, problemaDelPaso, problemasDelGasto, type BorradorGasto } from "@/lib/carga-gasto";
import { cajaEsperada } from "@/lib/caja";
import { calcularPyL } from "@/lib/finanzas";
import { efectoEnCaja } from "@/lib/efecto-en-caja";
import { gastosSinCuenta, saldosEsperados } from "@/lib/traspasos";
import { auditarCaja } from "@/lib/auditoria-caja";
import { gastosParecidos } from "@/lib/gastos";
import { resumenDe, transaccionesDe } from "@/lib/transacciones";
import { cruzarConLaApp, type MovimientoDelBanco } from "@/lib/movimientos-del-banco";
import { pagosSospechosos } from "@/lib/pagos-equipo";
import { candidatosDePago } from "@/lib/pagos-liquidacion";
import { rangoDePeriodo } from "@/lib/periodos";
import { estadoVacio } from "@/lib/seed";
import type { EstadoApp, Gasto, MiembroEquipo } from "@/lib/types";

/* ==================================================================
   Un gasto de la empresa que alguien pagó de su bolsillo (Aldana, 29/12):
   · Yari puso $ 550.000 del estudio de grabación: no se le devuelve, baja lo
     que ya gastó en Honorarios del CEO.
   · Aldana puso $ 1.110.000 y se le transfirieron US$ 641,60 por Mercury.
   ================================================================== */

const miembro = (m: Partial<MiembroEquipo> & { id: string; nombre: string }): MiembroEquipo => ({ rol: "otro", comisionRate: 0, activo: true, sinComision: false, ...m });
const YARI = miembro({ id: "eq_yari", nombre: "Yari", rol: "ceo" });
const ALDANA = miembro({ id: "eq_aldana", nombre: "Aldana Prueba" });

const base = (gastos: Gasto[] = []): EstadoApp => {
  const e = estadoVacio();
  return {
    ...e, equipo: [YARI, ALDANA],
    ajustes: { ...e.ajustes, monedaBase: "USD", tipoCambio: 1600 },
    procesadores: [
      { id: "proc_mercury", nombre: "ACH-WIRE Mercury", activo: true, fee: 0 },
      { id: "proc_financiera_capital_ars", nombre: "Financiera Capital ARS", activo: true, fee: 0, moneda: "ARS" },
    ] as unknown as EstadoApp["procesadores"],
    arqueos: [{
      id: "arq", fecha: "2026-12-28T02:59:59.999Z", total: 10000, tipoCambio: 1600, creadoEn: "2026-12-28T03:00:00.000Z",
      saldos: [{ procesadorId: "proc_mercury", monto: 10000, moneda: "USD", montoBase: 10000 }],
    }] as unknown as EstadoApp["arqueos"],
    gastos,
  };
};
const HASTA = "2026-12-31T02:59:59.999Z";
const ARQUEO = { fecha: "2026-12-28T02:59:59.999Z", total: 10000 };
const DICIEMBRE = rangoDePeriodo("2026-12");

const borrador = (c: Partial<BorradorGasto>): BorradorGasto => ({
  ...borradorInicial({ monedaBase: "USD", tipoCambio: 1600 }, null, new Date(2026, 11, 29)),
  concepto: "Estudio de grabación", categoria: "Producción audiovisual", proveedor: "Estudio de grabación", ...c,
});
const gastoDe = (b: BorradorGasto, id: string, e = base()): Gasto => ({
  id, ...datosDelGasto(b, { base: "USD", opciones: [], cuentas: e.procesadores, equipo: e.equipo, ahora: "2026-12-30T12:00:00.000Z" }),
});
const conDescuentos = (gs: Gasto[]) => sincronizarDescuentos(gs, gs.map((g) => g.id)).gastos;

const deYari = borrador({ monto: "550.000", moneda: "ARS", tipoCambio: "1.710", bolsillo: true, persona: "eq_yari", como: "honorarios" });
const deAldana = borrador({ monto: "1.110.000", moneda: "ARS", tipoCambio: "1.600", bolsillo: true, persona: "eq_aldana", como: "devuelto", cuenta: "ACH-WIRE Mercury", devuelto: "641,60" });
const honorarios: Gasto = {
  id: "g_hon", categoria: "Honorarios del CEO", grupo: "dueno", concepto: "Gasto Personal Yari", monto: 1500, moneda: "USD", fecha: "2026-12-28T15:00:00.000Z",
  recurrente: false, proveedor: "Yari", creadoEn: "2026-12-28T15:00:00.000Z", extra: { cuenta: "ACH-WIRE Mercury", proveedorEquipoId: "eq_yari" },
};

test("lo que puso el CEO baja sus honorarios, suma en su categoría y no mueve la caja", () => {
  const g = gastoDe(deYari, "g_yari");
  assert.equal(g.monto, 321.64);
  assert.deepEqual(bolsilloDe(g), { miembroId: "eq_yari", nombre: "Yari", como: "honorarios" });
  assert.equal(g.extra.cuenta, undefined);

  const antes = base([honorarios]);
  const despues = base([...conDescuentos([g]), honorarios]);
  const p0 = calcularPyL(antes, DICIEMBRE), p1 = calcularPyL(despues, DICIEMBRE);
  assert.equal(p0.honorariosCeo, 1500);
  assert.equal(Math.round(p1.honorariosCeo * 100) / 100, 1178.36, "si había 1.500 gastado, se descuenta lo que puso");
  assert.equal(Math.round((p1.gastosOperativos - p0.gastosOperativos) * 100) / 100, 321.64);
  assert.equal(Math.round(p1.netoCC * 100), Math.round(p0.netoCC * 100), "el profit neto no cambia: un gasto más, honorarios menos");

  assert.equal(cajaEsperada(despues, ARQUEO, HASTA).esperado, cajaEsperada(antes, ARQUEO, HASTA).esperado);
  assert.equal(saldosEsperados(despues, despues.arqueos![0], HASTA).get("proc_mercury")!.esperado, 8500);
  assert.deepEqual(gastosSinCuenta(despues, ARQUEO.fecha, HASTA), { n: 0, total: 0 });
  assert.ok(!auditarCaja(despues, HASTA).some((x) => x.clave === "gastos-sin-cuenta"));
});

test("lo que pagó Aldana y se le devolvió sale de Mercury por lo que se le transfirió", () => {
  const g = gastoDe(deAldana, "g_aldana");
  assert.equal(g.monto, 641.6);
  assert.equal(g.extra.montoOriginal, 1110000);
  assert.equal(g.extra.monedaOriginal, "ARS");
  assert.equal(g.extra.tipoCambio, 1730.0499);
  assert.equal(noSalioDeLaCaja(g), false);
  assert.equal(descuentoEnHonorarios(g), null);

  const e = base([g]);
  assert.equal(cajaEsperada(e, ARQUEO, HASTA).esperado, 9358.4);
  assert.equal(saldosEsperados(e, e.arqueos![0], HASTA).get("proc_mercury")!.esperado, 9358.4);
  assert.equal(calcularPyL(e, DICIEMBRE).honorariosCeo, 0);
});

test("la devolución no se lee como un sueldo ni se vuelve a pedir desde el banco", () => {
  const g = gastoDe(deAldana, "g_aldana");
  const e = base([g]);
  const persona = { miembroId: "eq_aldana", nombre: "Aldana Prueba", total: 641.6 };
  assert.deepEqual(pagosSospechosos(e, { personas: [persona] } as never, DICIEMBRE), []);
  assert.deepEqual(candidatosDePago(e, { id: "liq", periodo: "2026-12" } as never, persona), []);
  const mov = {
    ref: "mercury:tx1", refApp: [], cuentaId: "proc_mercury", fecha: "2026-12-29T18:00:00.000Z", monto: -641.6, tipo: "salida",
    contraparte: "Aldana Micaela Prueba", detalle: "", pendiente: false,
  } as unknown as MovimientoDelBanco;
  const [x] = cruzarConLaApp(e, [mov]);
  assert.equal(x.estadoApp, "cargado");
  assert.match(x.donde ?? "", /devolución a Aldana Prueba/);
});

test("mientras no se le devolvió, cuenta como gasto y no toca la caja; al devolvérselo, sale ese día", () => {
  const g = gastoDe({ ...deAldana, como: "a-devolver", cuenta: "", devuelto: "" }, "g_debe");
  assert.equal(g.monto, 693.75);
  const e = base([g]);
  assert.equal(calcularPyL(e, DICIEMBRE).gastosOperativos, 693.75);
  assert.equal(cajaEsperada(e, ARQUEO, HASTA).esperado, 10000);
  assert.deepEqual(gastosSinCuenta(e, ARQUEO.fecha, HASTA), { n: 0, total: 0 });
  assert.deepEqual(porDevolver(e.gastos).map((x) => x.id), ["g_debe"]);
  assert.equal(efectoEnCaja(e, [g]).sinPago, 1);

  const b = { ...borradorInicial(e.ajustes, g, undefined, e.procesadores), como: "devuelto" as const, cuenta: "ACH-WIRE Mercury", devuelto: "641,60", fechaPago: "2026-12-30T15:00:00.000Z" };
  const listo: Gasto = { id: g.id, ...datosDelGasto(b, { base: "USD", previo: g, opciones: [], cuentas: e.procesadores, equipo: e.equipo, ahora: "2026-12-30T18:00:00.000Z" }) };
  assert.equal(listo.monto, 641.6);
  assert.equal(listo.fechaPago?.slice(0, 10), "2026-12-30");
  assert.deepEqual(porDevolver([listo]), []);
  assert.equal(cajaEsperada(base([listo]), ARQUEO, HASTA).esperado, 9358.4);
});

test("el descuento nace, cambia y se borra con su gasto; nunca queda suelto ni repetido", () => {
  const g = gastoDe(deYari, "g_yari");
  const una = sincronizarDescuentos([g, honorarios], ["g_yari"]);
  assert.equal(una.gastos.length, 3);
  const d = una.gastos.find((x) => x.id === idDelDescuento("g_yari"))!;
  assert.equal(d.monto, -321.64);
  assert.equal(d.grupo, "dueno");
  assert.equal(d.categoria, "Honorarios del CEO");
  assert.equal(gastoQueManda(una.gastos, d).id, "g_yari");
  assert.equal(sincronizarDescuentos(una.gastos, ["g_yari"]).gastos.length, 3, "dos veces no lo duplica");

  const corregido = una.gastos.map((x) => (x.id === "g_yari" ? { ...x, monto: 400 } : x));
  assert.equal(sincronizarDescuentos(corregido, ["g_yari"]).gastos.find((x) => x.id === d.id)!.monto, -400);

  /* Al final se le devolvió, o se borró. */
  const devuelto = una.gastos.map((x) => (x.id === "g_yari" ? { ...x, extra: { ...x.extra, bolsillo: { ...bolsilloDe(x)!, como: "devuelto" } } } : x));
  assert.deepEqual(sincronizarDescuentos(devuelto, ["g_yari"]).borrar, [d.id]);
  const borrado = sincronizarDescuentos(una.gastos.filter((x) => x.id !== "g_yari"), ["g_yari"]);
  assert.deepEqual(borrado.gastos.map((x) => x.id), ["g_hon"]);
  assert.match(textoDeBorrarGasto(g), /honorarios de Yari/);

  /* Un gasto común no se toca: la misma lista. */
  const lista = [honorarios];
  assert.equal(sincronizarDescuentos(lista, ["g_hon"]).gastos, lista);
});

test("en Transacciones se ven los dos, cuentan en su categoría y no suman como plata que entró o salió", () => {
  const e = base([...conDescuentos([gastoDe(deYari, "g_yari")])]);
  const { filas } = transaccionesDe(e);
  assert.deepEqual(filas.map((f) => f.origen), ["bolsillo", "bolsillo"]);
  const r = resumenDe(filas);
  assert.equal(r.ingresos, 0); assert.equal(r.egresos, 0);
  assert.deepEqual(filas.map((f) => f.estado).sort(), ["Baja los honorarios", "Lo puso Yari"]);
  const dev = transaccionesDe(base([gastoDe(deAldana, "g_aldana")]));
  assert.equal(dev.resumen.egresos, 641.6);
  assert.equal(dev.filas[0].estado, "Se le devolvió a Aldana");
  /* El descuento no se ofrece para repetir. */
  assert.ok(gastosParecidos("lo puso", e).length === 0);
});

test("lo que falta para cargarlo se pide en su paso", () => {
  const cuentas = base().procesadores;
  const falta = (c: Partial<BorradorGasto>) => problemaDelPaso("origen", borrador({ monto: "1.110.000", moneda: "ARS", ...c }), "USD", cuentas);
  assert.match(falta({}) ?? "", /de qué cuenta salió/);
  assert.equal(falta({ bolsillo: true }), "Elegí quién lo pagó");
  assert.equal(falta({ bolsillo: true, persona: "eq_yari", como: "honorarios" }), null);
  assert.equal(falta({ bolsillo: true, persona: "eq_aldana", como: "a-devolver" }), null);
  assert.equal(falta({ bolsillo: true, persona: "eq_aldana", como: "devuelto" }), "Elegí de qué cuenta se le devolvió");
  assert.equal(falta({ bolsillo: true, persona: "eq_aldana", como: "devuelto", cuenta: "ACH-WIRE Mercury" }), "Escribí cuánto se le devolvió");
  assert.equal(falta({ bolsillo: true, persona: "eq_aldana", como: "devuelto", cuenta: "Financiera Capital ARS" }), null, "en la misma moneda es lo mismo que pagó");
  assert.deepEqual(problemasDelGasto(deAldana, "USD", cuentas), {});
  assert.deepEqual(problemasDelGasto({ ...deAldana, tipoCambio: "" }, "USD", cuentas), {}, "el cambio sale solo");
});

test("elegir quién lo pagó deja puesta la manera de siempre", () => {
  const b = borrador({});
  assert.equal(alElegirPersona(b, YARI).como, "honorarios");
  assert.equal(alElegirPersona(b, ALDANA).como, "devuelto");
  assert.equal(alElegirPersona(b, YARI, true).como, "devuelto", "si ya salió del banco, se le devolvió");
  assert.deepEqual(manerasDeDevolver(ALDANA), ["devuelto", "a-devolver"]);
  /* Desde la transferencia que vio Mercury: la persona no es el proveedor, es la que puso la plata. */
  assert.deepEqual(alPagarloAlguien({ proveedor: "aldana prueba", categoria: "", grupo: "operativo" }, [YARI, ALDANA], true), { bolsillo: true, ingreso: false, persona: "eq_aldana", como: "devuelto", proveedor: "" });
});

test("editar abre lo guardado y volver a «una cuenta de la empresa» lo deja como un gasto común", () => {
  const e = base();
  for (const [b, id] of [[deYari, "a"], [deAldana, "b"]] as const) {
    const g = gastoDe(b, id);
    const otra = borradorInicial(e.ajustes, g, undefined, e.procesadores);
    assert.equal(otra.persona, b.persona); assert.equal(otra.como, b.como);
    const igual = datosDelGasto(otra, { base: "USD", previo: g, opciones: [], cuentas: e.procesadores, equipo: e.equipo });
    assert.equal(igual.monto, g.monto); assert.deepEqual(igual.extra, g.extra);
  }
  const g = gastoDe(deYari, "a");
  const comun = datosDelGasto({ ...borradorInicial(e.ajustes, g), bolsillo: false, persona: "", como: "", cuenta: "Financiera Capital ARS" }, { base: "USD", previo: g, opciones: [], cuentas: e.procesadores, equipo: e.equipo });
  assert.equal(comun.extra.bolsillo, undefined);
  assert.equal(comun.extra.cuenta, "Financiera Capital ARS");
});
