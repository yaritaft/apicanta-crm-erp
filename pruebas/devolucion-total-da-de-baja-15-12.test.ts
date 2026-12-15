import test from "node:test";
import assert from "node:assert/strict";
import { avisarReembolsosDePasarela, bajaQueCorresponde, DESDE_BAJAS_POR_DEVOLUCION, pasarDevolucionesTotales } from "@/lib/devoluciones-totales-servidor";
import { CLAVE_BAJA_POR_DEVOLUCION, CLAVE_CUOTAS_DE_LA_BAJA, CLAVE_ESTADO_ANTES_DE_LA_BAJA, CLAVE_SALIDA_POR_BAJA } from "@/lib/contratos-de-baja";

/* Liliana, 15/12: un alumno entró, firmó, recibió sus accesos y a las horas pidió el reembolso. Whop lo informó, Finanzas confirmó la devolución,
   pero la venta siguió «activa» (el switch «Dar de baja la venta» estaba apagado) y Servicio no se enteró: Lili le sacó los accesos a mano.
   Ahora una venta a la que ya se le devolvió TODO se da de baja sola y sigue la salida de siempre. Nombres y montos inventados (repo público). */

type Fila = Record<string, unknown>;
const valor = (f: Fila, c: string): unknown => {
  const [col, sub] = c.split("->>");
  const v = f[col.replace(/"/g, "")];
  return sub ? (v as Fila | null | undefined)?.[sub] : v;
};

function base(tablas: Record<string, Fila[]>) {
  const escritos: { tabla: string; op: string; filas: unknown }[] = [];
  return {
    escritos, tablas,
    from(tabla: string) {
      let filas = [...(tablas[tabla] ?? [])];
      let cambios: Fila | null = null;
      const aplicar = () => {
        if (!cambios) return;
        for (const f of filas) Object.assign(f, cambios);
        escritos.push({ tabla, op: "update", filas: cambios });
        cambios = null;
      };
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { filas = filas.filter((f) => valor(f, c) === v); return q; },
        neq: (c: string, v: unknown) => { filas = filas.filter((f) => valor(f, c) !== v); return q; },
        in: (c: string, v: unknown[]) => { filas = filas.filter((f) => v.includes(valor(f, c))); return q; },
        is: (c: string, v: unknown) => { filas = filas.filter((f) => (valor(f, c) ?? null) === v); return q; },
        not: (c: string, op: string, v: unknown) => { if (op === "is") filas = filas.filter((f) => (valor(f, c) ?? null) !== v); return q; },
        gte: (c: string, v: string) => { filas = filas.filter((f) => typeof valor(f, c) === "string" && (valor(f, c) as string) >= v); return q; },
        or: () => q,
        limit: () => q,
        order: () => q,
        maybeSingle: () => { aplicar(); return Promise.resolve({ data: filas[0] ?? null, error: null }); },
        update: (c: Fila) => { cambios = c; return q; },
        insert: (f: Fila | Fila[]) => {
          const lista = Array.isArray(f) ? f : [f];
          tablas[tabla] = [...(tablas[tabla] ?? []), ...lista];
          escritos.push({ tabla, op: "insert", filas: f });
          return Promise.resolve({ error: null });
        },
        upsert: (f: Fila[]) => {
          const nuevas = f.filter((x) => !(tablas[tabla] ?? []).some((y) => y.id === x.id));
          tablas[tabla] = [...(tablas[tabla] ?? []), ...nuevas];
          escritos.push({ tabla, op: "upsert", filas: nuevas });
          return Promise.resolve({ error: null });
        },
        then: (ok: (r: unknown) => unknown, mal?: (e: unknown) => unknown) => { aplicar(); return Promise.resolve({ data: filas, error: null }).then(ok, mal); },
      };
      return q;
    },
  };
}

const AHORA = new Date("2026-12-16T12:00:00.000Z");
const DEVUELTA = "2026-12-15T22:24:00.000Z";

function baseDelCaso(t: Partial<Record<string, Fila[]>> = {}, devuelto = 2000) {
  return base({
    ventas: [{ id: "v_tomas", estado: "activa", contactoId: "lead_tomas", contactoNombre: "Tomás Pérez", fecha: "2026-12-12T15:19:00.000Z", extra: { otraCosa: 1 } }],
    cuotas: [
      { id: "c1", ventaId: "v_tomas", estado: "pagada", monto: 2000 },
      { id: "c2", ventaId: "v_tomas", estado: "pendiente", monto: 500 },
    ],
    pagos: [{ id: "p1", cuotaId: "c1", monto: 2000, fecha: "2026-12-12T15:19:00.000Z" }],
    devoluciones: [{ id: "dev_1", ventaId: "v_tomas", monto: devuelto, fecha: DEVUELTA, estado: "confirmada", creadoEn: DEVUELTA }],
    alumnos: [{ id: "alu_tomas", nombre: "Tomás Pérez", ventaId: "v_tomas", leadId: "lead_tomas", estado: "activo", extra: {} }],
    accesos_alumno: [{ id: "acc_1", alumnoId: "alu_tomas", estado: "dado" }],
    contratos: [], contrato_eventos: [], ajustes: [{}], avisos: [], actividad: [],
    equipo: [{ email: "liliana@apicanta.com", activo: true, puesto: "Customer Success" }],
    ...t,
  });
}

const quitarDeMentira = (llamados: string[]) => (async (_db: unknown, a: { alumnoId: string; quien: string }) => {
  llamados.push(`${a.alumnoId}:${a.quien}`);
  return { quitados: 2, fallaron: 0, accesos: [
    { plataforma: "wisboo", estado: "quitado", error: null, recurso: "w1", recursoNombre: "Hackear AI" },
    { plataforma: "telegram", estado: "quitado", error: null, recurso: "-100", recursoNombre: "General" },
  ] };
}) as never;
const anularDeMentira = (async () => undefined) as never;

test("devolvió todo: la venta pasa a reembolsada, cancela la cuota pendiente, el alumno queda de baja y Servicio recibe el aviso", async () => {
  const db = baseDelCaso();
  const quitados: string[] = [];
  const r = await pasarDevolucionesTotales(db as never, AHORA, { quitarFn: quitarDeMentira(quitados), anularFn: anularDeMentira });
  assert.equal(r.hechas.length, 1);

  const venta = db.tablas.ventas[0];
  assert.equal(venta.estado, "reembolsada");
  const extra = venta.extra as Record<string, unknown>;
  assert.equal(extra.otraCosa, 1, "lo que ya tenía la venta se conserva");
  assert.deepEqual(extra[CLAVE_CUOTAS_DE_LA_BAJA], ["c2"], "sólo la cuota pendiente sin pagos; la pagada queda como historial");
  assert.deepEqual(extra[CLAVE_BAJA_POR_DEVOLUCION], ["dev_1"]);
  assert.equal(typeof extra.bajaEn, "string");
  assert.equal(db.tablas.cuotas.find((c) => c.id === "c2")!.estado, "cancelada");
  assert.equal(db.tablas.cuotas.find((c) => c.id === "c1")!.estado, "pagada");

  const alumno = db.tablas.alumnos[0];
  assert.equal(alumno.estado, "baja");
  assert.equal((alumno.extra as Record<string, unknown>)[CLAVE_ESTADO_ANTES_DE_LA_BAJA], "activo", "se guarda cómo estaba para poder deshacerlo");

  /* Sigue la salida de siempre: accesos de la app sacados, anotado en la venta y aviso a Customer Success. */
  assert.deepEqual(quitados.length, 1);
  assert.ok(extra[CLAVE_SALIDA_POR_BAJA], "la salida quedó anotada: la pasada de cada hora no la repite");
  assert.equal(db.tablas.avisos.length, 1);
  assert.equal(db.tablas.avisos[0].para, "liliana@apicanta.com");
  assert.match(String(db.tablas.avisos[0].titulo), /Tomás Pérez/);
  assert.ok(db.tablas.actividad.some((a) => a.actor === "Baja automática" && a.entidadId === "v_tomas"));
});

test("la segunda pasada no vuelve a hacer nada", async () => {
  const db = baseDelCaso();
  await pasarDevolucionesTotales(db as never, AHORA, { quitarFn: quitarDeMentira([]), anularFn: anularDeMentira });
  const avisos = db.tablas.avisos.length;
  const quitados: string[] = [];
  const r = await pasarDevolucionesTotales(db as never, AHORA, { quitarFn: quitarDeMentira(quitados), anularFn: anularDeMentira });
  assert.equal(r.hechas.length, 0);
  assert.equal(quitados.length, 0);
  assert.equal(db.tablas.avisos.length, avisos);
});

test("devolución parcial: la venta sigue activa y nadie pierde nada", async () => {
  const db = baseDelCaso({}, 800);
  const r = await pasarDevolucionesTotales(db as never, AHORA, { quitarFn: quitarDeMentira([]), anularFn: anularDeMentira });
  assert.equal(r.hechas.length, 0);
  assert.equal(db.tablas.ventas[0].estado, "activa");
  assert.equal(db.tablas.alumnos[0].estado, "activo");
});

test("una devolución propuesta por la pasarela (sin confirmar) no da de baja a nadie", async () => {
  const db = baseDelCaso({ devoluciones: [{ id: "dev_1", ventaId: "v_tomas", monto: 2000, fecha: DEVUELTA, estado: "propuesta", creadoEn: DEVUELTA }] });
  const r = await pasarDevolucionesTotales(db as never, AHORA, { quitarFn: quitarDeMentira([]), anularFn: anularDeMentira });
  assert.equal(r.hechas.length, 0);
  assert.equal(db.tablas.ventas[0].estado, "activa");
});

test("lo anterior a la publicación no se toca solo", async () => {
  const vieja = new Date(Date.parse(DESDE_BAJAS_POR_DEVOLUCION) - 3 * 86_400_000).toISOString();
  const db = baseDelCaso({ devoluciones: [{ id: "dev_1", ventaId: "v_tomas", monto: 2000, fecha: vieja, estado: "confirmada", creadoEn: vieja }] });
  const r = await pasarDevolucionesTotales(db as never, AHORA, { quitarFn: quitarDeMentira([]), anularFn: anularDeMentira });
  assert.equal(r.revisadas, 0);
  assert.equal(db.tablas.ventas[0].estado, "activa");
});

test("si alguien la reactivó a propósito después de la baja automática, no se vuelve a dar de baja", async () => {
  const db = baseDelCaso({ ventas: [{ id: "v_tomas", estado: "activa", contactoId: "lead_tomas", contactoNombre: "Tomás Pérez", extra: { [CLAVE_BAJA_POR_DEVOLUCION]: ["dev_1"] } }] });
  const r = await pasarDevolucionesTotales(db as never, AHORA, { quitarFn: quitarDeMentira([]), anularFn: anularDeMentira });
  assert.equal(r.hechas.length, 0);
  assert.equal(db.tablas.ventas[0].estado, "activa");
});

test("con otra venta activa de la misma persona, su servicio pasa a esa y no se le saca nada", async () => {
  const db = baseDelCaso({
    ventas: [
      { id: "v_tomas", estado: "activa", contactoId: "lead_tomas", contactoNombre: "Tomás Pérez", fecha: "2026-12-12T15:19:00.000Z", extra: {} },
      { id: "v_nueva", estado: "activa", contactoId: "lead_tomas", contactoNombre: "Tomás Pérez", fecha: "2026-12-14T10:00:00.000Z", extra: {} },
    ],
  });
  const quitados: string[] = [];
  await pasarDevolucionesTotales(db as never, AHORA, { quitarFn: quitarDeMentira(quitados), anularFn: anularDeMentira });
  assert.equal(db.tablas.ventas.find((v) => v.id === "v_tomas")!.estado, "reembolsada");
  const alumno = db.tablas.alumnos[0];
  assert.equal(alumno.ventaId, "v_nueva");
  assert.equal(alumno.estado, "activo", "no queda de baja: tiene otra compra en pie");
  assert.equal(quitados.length, 0);
});

test("bajaQueCorresponde: lo cobrado menos lo devuelto tiene que dar cero, y una venta ya de baja no cuenta", () => {
  const e = {
    pagos: [{ id: "p1", cuotaId: "c1", monto: 100, fecha: "2026-12-01T12:00:00.000Z" }, { id: "p2", cuotaId: "c2", monto: 50.5, fecha: "2026-12-05T12:00:00.000Z" }],
    cuotas: [{ id: "c1", ventaId: "v", estado: "pagada" }, { id: "c2", ventaId: "v", estado: "pagada" }, { id: "c3", ventaId: "v", estado: "pendiente" }],
    devoluciones: [
      { id: "d1", ventaId: "v", monto: 100, fecha: "2026-12-06T12:00:00.000Z", estado: "confirmada" },
      { id: "d2", ventaId: "v", monto: 50.5, fecha: "2026-12-07T12:00:00.000Z", estado: "confirmada" },
    ],
  } as never;
  const plan = bajaQueCorresponde({ id: "v", estado: "activa", extra: {} }, e, "2026-12-08T12:00:00.000Z");
  assert.deepEqual(plan, { devolucionIds: ["d1", "d2"], cuotasACancelar: ["c3"] });
  assert.equal(bajaQueCorresponde({ id: "v", estado: "reembolsada", extra: {} }, e, "2026-12-08T12:00:00.000Z"), null);
  /* Un centavo de diferencia es plata de la venta: no se da de baja. */
  const casi = { ...(e as object), devoluciones: [{ id: "d1", ventaId: "v", monto: 150, fecha: "2026-12-06T12:00:00.000Z", estado: "confirmada" }] } as never;
  assert.equal(bajaQueCorresponde({ id: "v", estado: "activa", extra: {} }, casi, "2026-12-08T12:00:00.000Z"), null);
  /* Sin cobros no hay nada que devolver. */
  assert.equal(bajaQueCorresponde({ id: "v", estado: "activa", extra: {} }, { pagos: [], cuotas: [], devoluciones: [] } as never, "2026-12-08T12:00:00.000Z"), null);
});

/* ---------- El aviso apenas la pasarela informa el reembolso ---------- */

test("la pasarela informa un reembolso de un alumno con accesos: Customer Success se entera, una sola vez", async () => {
  const db = baseDelCaso();
  const n = await avisarReembolsosDePasarela(db as never, [{ ventaId: "v_tomas", monto: 2000, moneda: "USD", proveedor: "whop" }]);
  assert.equal(n, 1);
  assert.equal(db.tablas.avisos.length, 1);
  assert.match(String(db.tablas.avisos[0].titulo), /Le están devolviendo la plata a Tomás Pérez/);
  assert.match(String(db.tablas.avisos[0].cuerpo), /1 acceso dado/);
  /* Si la misma propuesta se informa otra vez, el aviso no se repite. */
  await avisarReembolsosDePasarela(db as never, [{ ventaId: "v_tomas", monto: 2000, moneda: "USD", proveedor: "whop" }]);
  assert.equal(db.tablas.avisos.length, 1);
});

test("no avisa si la venta ya estaba de baja, no tiene alumno o el reembolso no sabe de qué venta es", async () => {
  const deBaja = baseDelCaso({ ventas: [{ id: "v_tomas", estado: "reembolsada", contactoId: "lead_tomas", contactoNombre: "Tomás Pérez", extra: {} }] });
  assert.equal(await avisarReembolsosDePasarela(deBaja as never, [{ ventaId: "v_tomas", monto: 5, moneda: "USD" }]), 0);
  const sinAlumno = baseDelCaso({ alumnos: [] });
  assert.equal(await avisarReembolsosDePasarela(sinAlumno as never, [{ ventaId: "v_tomas", monto: 5, moneda: "USD" }]), 0);
  const sinVenta = baseDelCaso();
  assert.equal(await avisarReembolsosDePasarela(sinVenta as never, [{ monto: 5, moneda: "USD" }]), 0);
  assert.equal(deBaja.tablas.avisos.length + sinAlumno.tablas.avisos.length + sinVenta.tablas.avisos.length, 0);
});
