import test from "node:test";
import assert from "node:assert/strict";
import { datosDelGasto, borradorInicial } from "@/lib/carga-gasto";
import { sugerirCategoria } from "@/lib/gastos";
import { cruzarConLaApp } from "@/lib/movimientos-del-banco";
import { gastosAutomaticos, movimientosDelBancoDePlaid, type PlaidCuenta, type PlaidTransaccion } from "@/lib/plaid";
import { avisarSalidasDelBanco } from "@/lib/plaid-servidor";
import {
  avisosDeSalidas, borradorDeLaSalida, destinatarioDe, esElAvisoDe, hayQuePreguntar, paseDeLaSalida, pasesQuePuedenSer, retiroCorregido, retiroDeLaSalida, retirosQuePuedenSer,
  salidasParaPreguntar, TIPO_AVISO_SALIDA,
} from "@/lib/salidas-del-banco";
import { construirSemilla } from "@/lib/seed";
import { conciliarPuntas } from "@/lib/traspasos";
import type { EstadoApp, Gasto, Traspaso } from "@/lib/types";

/* ==================================================================
   Una salida grande de Bank of America: ¿fue un retiro, un pase o un gasto? (Juan Cruz, 28/12). Los textos tienen la forma de los del banco, con
   nombres y números inventados: el repositorio es público.
   ================================================================== */

const CUENTAS: PlaidCuenta[] = [{ account_id: "acc_chk", name: "Checking", type: "depository", subtype: "checking" }];
let n = 0;
const tx = (fecha: string, amount: number, descripcion: string, extra: Partial<PlaidTransaccion> = {}): PlaidTransaccion => ({
  transaction_id: `plaidTx${++n}`, account_id: "acc_chk", amount, iso_currency_code: "USD", date: fecha, name: descripcion.split(" ")[0], original_description: descripcion, pending: false, ...extra,
});
const RETENIDA = "WIRE TRANSFER HOLD ON 12/28 FOR WIRE #XXXXX0000";
const wire = (a: string, dia = "261229") => `WIRE TYPE:WIRE OUT DATE:${dia} TIME:0900 ET TRN:2026122900000001 BNF:${a} ID:000 BNF BK:UN BANCO ID:111`;
const AHORA = new Date("2026-12-28T18:00:00.000Z");
const DESPUES = new Date("2026-12-30T18:00:00.000Z");

const base = (x: Partial<EstadoApp> = {}): EstadoApp => {
  const s = construirSemilla() as EstadoApp;
  return {
    ...s, gastos: [], traspasos: [], movimientos: [], devoluciones: [], pagos: [], ventas: [], ajustes: { ...s.ajustes, monedaBase: "USD", tipoCambio: 1450 },
    equipo: [{ id: "eq_ana", nombre: "Ana Prueba", rol: "growth", comisionRate: 0, activo: true, sinComision: false }] as EstadoApp["equipo"], ...x,
  };
};
const movs = (ts: PlaidTransaccion[]) => movimientosDelBancoDePlaid(ts, CUENTAS);
const preguntas = (e: EstadoApp, ts: PlaidTransaccion[], ahora = AHORA) => salidasParaPreguntar(e, cruzarConLaApp(e, movs(ts)), ahora);
const hash = (s: string) => s.replace(/[^a-z]/g, "").slice(0, 8);

test("se pregunta por una transferencia que sale (retenida o asentada) y por una salida grande; no por lo que la app ya sabe qué es", () => {
  const e = base();
  const si = (monto: number, texto: string) => hayQuePreguntar(movs([tx("2026-12-28", monto, texto)])[0], e);
  assert.equal(si(70000, RETENIDA), true);
  assert.equal(si(900, wire("UNA EMPRESA SA")), true, "una transferencia nunca se carga sola: se pregunta aunque sea chica");
  assert.equal(si(20000, "CHECK 1234"), true);
  assert.equal(si(9999, "CHECK 1234"), false, "lo de menos de 10.000 que no es una transferencia se carga solo como gasto");
  assert.equal(si(30, "Wire Transfer Fee"), false);
  assert.equal(si(15000, "BANK OF AMERICA CREDIT CARD Bill Payment"), false);
  assert.equal(si(15000, "CHECKCARD 1228 UNA TIENDA"), false);
  assert.equal(si(12000, "Zelle payment to Ana Prueba Conf# abc"), false, "un pago al equipo ya se reconoce");
  assert.equal(si(-70000, "WIRE TYPE:WIRE IN DATE: 261228 ORIG:ALGUIEN"), false, "lo que entra no");
});

test("a quién fue: lo dice la transferencia asentada, un Zelle o un débito; la retenida no", () => {
  const a = (t: string) => destinatarioDe(movs([tx("2026-12-28", 20000, t)])[0]);
  assert.equal(a(wire("JUANA PEREZ")), "JUANA PEREZ");
  assert.equal(a("Zelle payment to Pedro Gomez Conf# abc123"), "Pedro Gomez");
  assert.equal(a("IRS DES:USATAXPYMT ID:000 INDN:EMPRESA"), "IRS");
  assert.equal(a(RETENIDA), null);
  assert.equal(a("CHECK 1234"), null);
});

test("fue un retiro: queda con un toque, y al asentarse (otro texto, otro día, otro id) no vuelve a preguntar ni entra como gasto", () => {
  const retenida = tx("2026-12-28", 70000, RETENIDA, { pending: true });
  const [p] = preguntas(base(), [retenida]);
  assert.equal(p.m.pendiente, true);
  assert.equal(p.sugerencia, null);
  const g = retiroDeLaSalida(base(), p.m, AHORA);
  assert.deepEqual([g.grupo, g.monto, g.extra?.cuentaId, g.fecha], ["retiro", 70000, "proc_bofa", "2026-12-28T15:00:00.000Z"]);
  const e = base({ gastos: [g] });
  assert.equal(preguntas(e, [retenida]).length, 0);
  /* El banco dice cuál era. */
  const enlazada = tx("2026-12-29", 70000, wire("JUANA PEREZ"), { pending_transaction_id: retenida.transaction_id });
  /* O no lo dice. */
  const suelta = tx("2026-12-29", 70000, wire("JUANA PEREZ"));
  for (const t of [enlazada, suelta]) {
    const [m] = cruzarConLaApp(e, movs([t]));
    assert.deepEqual([m.estadoApp, m.gastoId], ["cargado", g.id]);
    assert.match(m.donde!, /^Está como retiro/);
    assert.equal(preguntas(e, [t], DESPUES).length, 0);
    assert.equal(gastosAutomaticos([t], CUENTAS, e, { desde: "2026-12-01", ahora: DESPUES }).gastos.length, 0);
  }
  /* Otra igual es otra: se pregunta. */
  assert.equal(preguntas(e, [enlazada, tx("2026-12-29", 70000, wire("OTRA PERSONA"))], DESPUES).length, 1);
  assert.equal(preguntas(e, [suelta, tx("2026-12-30", 70000, wire("OTRA PERSONA"))], DESPUES).length, 1);
});

test("contestada a la mañana no queda en el futuro, y dos personas que contestan a la vez dejan un solo retiro", () => {
  const [m] = movs([tx("2026-12-28", 70000, RETENIDA, { pending: true })]);
  const g = retiroDeLaSalida(base(), m, new Date("2026-12-28T12:10:00.000Z"));
  assert.equal(g.fecha, "2026-12-28T12:10:00.000Z");
  assert.equal(retiroDeLaSalida(base(), m, AHORA).id, g.id);
});

test("un retiro ya cargado en otra cuenta o redondeado se ofrece como el mismo y se corrige, sin cargar otro", () => {
  const cargado = { id: "g1", grupo: "retiro", categoria: "Retiro de beneficios", concepto: "Retiro", monto: 70000, moneda: "USD", fecha: "2026-12-27T15:00:00.000Z", recurrente: false, creadoEn: "2026-12-27T15:00:00.000Z", extra: { cuentaId: "proc_trust" } } as unknown as Gasto;
  const t = tx("2026-12-28", 70025, RETENIDA, { pending: true });
  const e = base({ gastos: [cargado] });
  const [p] = preguntas(e, [t]);
  assert.deepEqual(retirosQuePuedenSer(e, p.m).map((g) => g.id), ["g1"]);
  const corregido = { ...cargado, ...retiroCorregido(e, cargado, p.m) } as Gasto;
  assert.deepEqual([corregido.monto, corregido.extra?.cuentaId], [70025, "proc_bofa"]);
  assert.equal(preguntas(base({ gastos: [corregido] }), [t]).length, 0);
  assert.deepEqual(retirosQuePuedenSer({ gastos: [corregido] }, p.m), [], "uno ya atado a un movimiento del banco no se ofrece para otro");
});

test("pasó a otra cuenta: queda en camino, no se vuelve a preguntar, y cuando Mercury la ve llegar es el mismo pase", () => {
  const retenida = tx("2026-12-28", 25000, RETENIDA, { pending: true });
  const [p] = preguntas(base(), [retenida]);
  const pase = paseDeLaSalida(base(), p.m, "proc_mercury", { ahora: AHORA });
  assert.deepEqual([pase.origenId, pase.destinoId, pase.montoSale, pase.montoLlega, pase.todaviaNoLlego], ["proc_bofa", "proc_mercury", 25000, 25000, true]);
  const e = base({ traspasos: [pase] });
  assert.equal(preguntas(e, [retenida]).length, 0);
  const asentada = tx("2026-12-29", 25000, wire("APICANTA LLC"));
  assert.equal(preguntas(e, [asentada], DESPUES).length, 0);
  const r = conciliarPuntas([pase], [{ cuentaId: "proc_mercury", otraCuentaId: "proc_bofa", lado: "llegada", monto: 25000, moneda: "USD", fecha: "2026-12-29T14:00:00.000Z", ref: "mercury:abc", seguro: false }], DESPUES.toISOString());
  assert.equal(r.nuevos.length, 0);
  assert.equal(r.cambios[0].cambios.llegadaRef, "mercury:abc");
  const llegado = { ...pase, ...r.cambios[0].cambios };
  assert.equal(preguntas(base({ traspasos: [llegado] }), [asentada], DESPUES).length, 0);
});

test("Mercury ya la vio llegar y nadie lo confirmó: se sugiere ese pase y se confirma ése", () => {
  const visto: Traspaso = {
    id: "tra_mercury_x", fecha: "2026-12-28T20:00:00.000Z", origenId: "proc_bofa", destinoId: "proc_mercury", montoSale: 25000, monedaSale: "USD", montoLlega: 25000, monedaLlega: "USD",
    estado: "propuesto", llegadaRef: "mercury:abc", origen: "api", creadoEn: "2026-12-28T20:00:00.000Z",
  };
  const t = tx("2026-12-28", 25000, wire("APICANTA LLC"));
  const e = base({ traspasos: [visto] });
  const [p] = preguntas(e, [t]);
  assert.deepEqual([p.sugerencia?.que, p.sugerencia?.cuentaId], ["pase", "proc_mercury"]);
  const c = paseDeLaSalida(e, p.m, "proc_mercury", { ya: visto, ahora: DESPUES });
  assert.deepEqual([c.id, c.estado, c.llegadaRef], ["tra_mercury_x", "confirmado", "mercury:abc"]);
  assert.equal(preguntas(base({ traspasos: [c] }), [t]).length, 0);
  /* Confirmado, no se pregunta nada. */
  assert.equal(preguntas(base({ traspasos: [{ ...visto, estado: "confirmado" }] }), [t]).length, 0);
  /* Llegó menos (el banco se quedó con la comisión): se ofrece el mismo y se corrige lo que salió. */
  const menos: Traspaso = { ...visto, estado: "confirmado", montoSale: 24985, montoLlega: 24985 };
  const e2 = base({ traspasos: [menos] });
  const [q] = preguntas(e2, [t]);
  const [ya] = pasesQuePuedenSer(e2, q.m, "proc_mercury");
  const corregido = paseDeLaSalida(e2, q.m, "proc_mercury", { ya });
  assert.deepEqual([corregido.id, corregido.montoSale, corregido.montoLlega], ["tra_mercury_x", 25000, 24985]);
  assert.equal(preguntas(base({ traspasos: [corregido] }), [t]).length, 0);
});

test("fue un gasto: el asistente arranca con lo que se sabe y lo que se guarda queda atado, aunque se cargue antes de asentarse", () => {
  const retenida = tx("2026-12-28", 12000, RETENIDA, { pending: true });
  const [p] = preguntas(base(), [retenida]);
  const b = borradorDeLaSalida(p.m, "Bank of America");
  assert.equal(b.concepto, "", "lo que escribe el banco de una transferencia no es un concepto");
  assert.equal(borradorDeLaSalida(movs([tx("2026-12-28", 12000, wire("ESTUDIO LOPEZ"))])[0], "Bank of America").concepto, "Pago a ESTUDIO LOPEZ");
  assert.equal(sugerirCategoria("Pago a JUANA PEREZ", base())?.categoria, undefined, "sin una pista no se adivina una categoría (con «transferencia» caía en Comisiones bancarias)");
  const e = base();
  const datos = datosDelGasto({ ...borradorInicial(e.ajustes, null, undefined, e.procesadores), ...b, concepto: "Contador", proveedor: "Estudio Lopez", categoria: "Contable", grupo: "operativo" as never },
    { base: "USD", opciones: [], cuentas: e.procesadores });
  const g = { ...datos, id: "g_contador" } as Gasto;
  assert.equal(g.extra?.plaidId, retenida.transaction_id);
  assert.equal(g.extra?.bancoPendiente, true);
  const asentada = tx("2026-12-29", 12000, wire("ESTUDIO LOPEZ"), { pending_transaction_id: retenida.transaction_id });
  assert.equal(preguntas(base({ gastos: [g] }), [asentada], DESPUES).length, 0);
});

test("lo chico cargado a mano antes de asentarse tampoco entra otra vez solo", () => {
  const pendiente = tx("2026-12-28", 300, "Zelle payment to Pedro Gomez", { pending: true });
  const [m] = movs([pendiente]);
  const g = { id: "g_z", grupo: "operativo", categoria: "Otros", concepto: "Pedro", monto: 300, moneda: "USD", fecha: m.fecha, recurrente: false, creadoEn: m.fecha, extra: { cuentaId: "proc_bofa", bancoRef: m.ref, plaidId: m.refApp[0], bancoPendiente: true } } as unknown as Gasto;
  const asentado = tx("2026-12-31", 300, "Zelle payment to Pedro Gomez Conf# zzz", { pending_transaction_id: pendiente.transaction_id });
  assert.equal(gastosAutomaticos([asentado], CUENTAS, base({ gastos: [g] }), { desde: "2026-12-01", ahora: DESPUES }).gastos.length, 0);
  assert.equal(gastosAutomaticos([asentado], CUENTAS, base(), { desde: "2026-12-01", ahora: DESPUES }).gastos.length, 1);
});

test("a la misma persona se le sugiere lo que se contestó la última vez, aunque se haya contestado con la transferencia retenida", () => {
  const vieja = tx("2026-12-01", 40000, RETENIDA, { pending: true });
  const retiro = retiroDeLaSalida(base(), movs([vieja])[0], new Date("2026-12-01T18:00:00Z"));
  const viejaAsentada = tx("2026-12-02", 40000, wire("JUANA PEREZ", "261202"), { pending_transaction_id: vieja.transaction_id });
  const nueva = tx("2026-12-28", 5000, wire("Juana  Pérez"));
  const [p] = preguntas(base({ gastos: [retiro] }), [viejaAsentada, nueva], DESPUES);
  assert.equal(p.sugerencia?.que, "retiro");
  assert.match(p.sugerencia!.porque, /02\/12.*fue un retiro/);
  /* A una cuenta de la Financiera. */
  const pase = paseDeLaSalida(base(), movs([viejaAsentada])[0], "proc_financiera_usd", { ahora: new Date("2026-12-02T18:00:00Z") });
  const [q] = preguntas(base({ traspasos: [pase] }), [viejaAsentada, nueva], DESPUES);
  assert.deepEqual([q.sugerencia?.que, q.sugerencia?.cuentaId], ["pase", "proc_financiera_usd"]);
  /* A otra persona, no. */
  assert.equal(preguntas(base({ gastos: [retiro] }), [viejaAsentada, tx("2026-12-28", 5000, wire("OTRA PERSONA"))], DESPUES)[0].sugerencia, null);
});

test("lo de hace más de diez días no se pregunta", () => {
  assert.equal(preguntas(base(), [tx("2026-12-10", 50000, wire("ALGUIEN", "261210"))]).length, 0);
});

test("el aviso: uno por dueño y por salida, no se repite al asentarse y se apaga cuando se contesta", () => {
  const retenida = tx("2026-12-28", 70000, RETENIDA, { pending: true });
  const duenos = ["Yari@Ejemplo.com", "socio@ejemplo.com", "", "yari@ejemplo.com"];
  const correr = (e: EstadoApp, ts: PlaidTransaccion[], existentes: { id: string; para: string; leidoEn: string | null }[], ahora = AHORA) =>
    avisosDeSalidas({ preguntas: preguntas(e, ts, ahora), todos: movs(ts), existentes, duenos, cuenta: "Bank of America", hash });
  const uno = correr(base(), [retenida], []);
  assert.equal(uno.nuevos.length, 2);
  assert.match(uno.nuevos[0].titulo, /^Salieron US\$\s?70\.000 de Bank of America: ¿qué fue\?$/);
  assert.equal(uno.nuevos[0].tipo, TIPO_AVISO_SALIDA);
  const ya = uno.nuevos.map((a) => ({ id: a.id, para: a.para, leidoEn: null }));
  assert.deepEqual(correr(base(), [retenida], ya), { nuevos: [], apagar: [] });
  const enlazada = tx("2026-12-29", 70000, wire("ALGUIEN"), { pending_transaction_id: retenida.transaction_id });
  const suelta = tx("2026-12-29", 70000, wire("ALGUIEN"));
  for (const t of [enlazada, suelta]) assert.deepEqual(correr(base(), [t], ya, DESPUES), { nuevos: [], apagar: [] });
  /* Otra por el mismo monto, con la primera a la vista, sí avisa. */
  const otra = tx("2026-12-28", 70000, wire("OTRO"));
  assert.equal(correr(base(), [retenida, otra], ya).nuevos.length, 2);
  assert.equal(esElAvisoDe(ya[0].id, movs([otra])[0], movs([retenida, otra])), false);
  const g = retiroDeLaSalida(base(), movs([retenida])[0], AHORA);
  assert.deepEqual(correr(base({ gastos: [g] }), [retenida], ya), { nuevos: [], apagar: ya.map((a) => a.id) });
});

/* ---------- La pasada de cada hora ---------- */

type Fila = Record<string, unknown>;
function baseFalsa(tablas: Record<string, Fila[]>, falla?: string) {
  const db = {
    from(nombre: string) {
      const filas = (tablas[nombre] ??= []);
      const filtros: ((f: Fila) => boolean)[] = [];
      let accion: () => Fila[] | null = () => filas.filter((f) => filtros.every((x) => x(f)));
      const correr = () => (nombre === falla ? { data: null, error: { message: "la base no contestó" } } : { data: accion(), error: null });
      const c = {
        select: () => c, order: () => c,
        eq: (k: string, v: unknown) => { filtros.push((f) => f[k] === v); return c; },
        gte: (k: string, v: string) => { filtros.push((f) => String(f[k]) >= v); return c; },
        in: (k: string, v: unknown[]) => { filtros.push((f) => v.includes(f[k])); return c; },
        update: (x: Fila) => { accion = () => { filas.filter((f) => filtros.every((y) => y(f))).forEach((f) => Object.assign(f, x)); return null; }; return c; },
        upsert: (x: Fila[]) => { accion = () => { for (const f of x) if (!filas.some((y) => y.id === f.id)) filas.push({ leidoEn: null, ...f }); return null; }; return c; },
        maybeSingle: async () => { const r = correr(); return { data: r.data?.[0] ?? null, error: r.error }; },
        then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(correr()).then(ok, no),
      };
      return c;
    },
  };
  return db as unknown as NonNullable<Parameters<typeof avisarSalidasDelBanco>[0]>;
}

test("de punta a punta: la pasada avisa una vez, se contesta y la siguiente apaga el aviso; si la base falla, no pregunta", async () => {
  const antes = { id: process.env.PLAID_CLIENT_ID, s: process.env.PLAID_SECRET, env: process.env.PLAID_ENV, f: globalThis.fetch, err: console.error };
  Object.assign(process.env, { PLAID_CLIENT_ID: "cliente", PLAID_SECRET: "secreto", PLAID_ENV: "production" });
  console.error = () => undefined;
  let ts = [tx("2026-12-28", 70000, RETENIDA, { pending: true })];
  globalThis.fetch = (async () => new Response(JSON.stringify({ transactions: ts, accounts: CUENTAS, total_transactions: ts.length }))) as typeof fetch;
  try {
    const tablas: Record<string, Fila[]> = {
      conexion_bancaria: [{ id: "bofa", accessToken: "x", itemId: "i", pideReautorizar: false }],
      procesadores: base().procesadores as unknown as Fila[],
      usuarios_permitidos: [{ email: "yari@ejemplo.com", rol: "dueno" }, { email: "closer@ejemplo.com", rol: "closer" }],
    };
    const db = baseFalsa(tablas);
    assert.deepEqual(await avisarSalidasDelBanco(baseFalsa(tablas, "gastos"), AHORA), { sinExplicar: 0, avisados: 0, apagados: 0, mensaje: "la base no contestó" });
    assert.deepEqual(await avisarSalidasDelBanco(db, AHORA), { sinExplicar: 1, avisados: 1, apagados: 0 });
    assert.deepEqual(tablas.avisos.map((a) => a.para), ["yari@ejemplo.com"]);
    /* Mercury la vio llegar: ya está para confirmar en Caja, así que no se avisa (y el aviso que estaba se apaga). */
    const llegada = { id: "tra_mercury_y", fecha: "2026-12-28T17:00:00.000Z", origenId: "proc_bofa", destinoId: "proc_mercury", montoSale: 70000, monedaSale: "USD", montoLlega: 70000, monedaLlega: "USD", estado: "propuesto", llegadaRef: "mercury:y", origen: "api", creadoEn: "2026-12-28T17:00:00.000Z" };
    const conLlegada = { ...tablas, traspasos: [llegada], avisos: tablas.avisos.map((a) => ({ ...a })) };
    assert.deepEqual(await avisarSalidasDelBanco(baseFalsa(conLlegada), AHORA), { sinExplicar: 0, avisados: 0, apagados: 1 });
    assert.deepEqual(await avisarSalidasDelBanco(db, AHORA), { sinExplicar: 1, avisados: 0, apagados: 0 });
    tablas.gastos.push(retiroDeLaSalida(base(), movs(ts)[0], AHORA) as unknown as Fila);
    ts = [tx("2026-12-29", 70000, wire("ALGUIEN"), { pending_transaction_id: ts[0].transaction_id })];
    assert.deepEqual(await avisarSalidasDelBanco(db, DESPUES), { sinExplicar: 0, avisados: 0, apagados: 1 });
    assert.ok(tablas.avisos[0].leidoEn);
  } finally {
    globalThis.fetch = antes.f; console.error = antes.err;
    for (const [k, v] of [["PLAID_CLIENT_ID", antes.id], ["PLAID_SECRET", antes.s], ["PLAID_ENV", antes.env]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
