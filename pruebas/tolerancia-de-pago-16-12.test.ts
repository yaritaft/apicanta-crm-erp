import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { armarBanco, cargarPglite, ESQUEMA_MINIMO, sqlDe, type Banco } from "./sql/arnes-pg";
import { atrasoDeCuota, BAJA_AUTOMATICA_DESDE, diaDeLaBaja, diasDeAtraso } from "@/lib/tolerancia-de-pago";
import { CLAVE_OUTBOARDING_FP, pedidosDeBaja, queFaltaDeLaBaja, quienPidioLaBaja, type OutboardingHecho } from "@/lib/bajas-falta-de-pago";
import { pasarBajasPorFaltaDePago } from "@/lib/bajas-falta-de-pago-servidor";
import type { EstadoApp } from "@/lib/types";

/* Liliana y Santi, 16/12: 30 días de tolerancia con cuatro avisos (al vencer, a los 10, a los 20 y a los 30 días) y la baja automática a
   los 30. Antes la app avisaba hasta el día después del vencimiento y la baja dependía de que el closer la pidiera: había alumnos con
   52, 63 y 122 días de atraso sin ninguna medida. Nombres inventados (el repo es público). */

/* ---------- La regla (lo que muestran las listas) ---------- */

test("cuenta días del calendario de Argentina y dice cuándo se da de baja", () => {
  assert.equal(diasDeAtraso("2026-11-30T15:00:00.000Z", "2026-12-30"), 30);
  assert.equal(diasDeAtraso("2026-12-01T02:00:00.000Z", "2026-12-01"), 1, "las 23 del 30/11 en Argentina vencen el 30/11, no el 01/12");
  assert.equal(diaDeLaBaja("2026-11-30T15:00:00.000Z"), "2026-12-30");
  assert.equal(diaDeLaBaja("2026-12-15T15:00:00.000Z"), "2027-01-14", "cruza el año");
});

test("el casillero: aviso en que está, color y día de la baja; lo de antes de la regla se revisa", () => {
  const vence = "2026-12-10T15:00:00.000Z";
  assert.deepEqual(pick(atrasoDeCuota(vence, "2026-12-10")), { dias: 0, aviso: 1, tono: "accent", texto: "0 días · baja el 09/01", revisar: false });
  assert.deepEqual(pick(atrasoDeCuota(vence, "2026-12-19")), { dias: 9, aviso: 1, tono: "accent", texto: "9 días · baja el 09/01", revisar: false });
  assert.deepEqual(pick(atrasoDeCuota(vence, "2026-12-20")), { dias: 10, aviso: 2, tono: "warning", texto: "10 días · baja el 09/01", revisar: false });
  assert.deepEqual(pick(atrasoDeCuota(vence, "2026-12-30")), { dias: 20, aviso: 3, tono: "danger", texto: "20 días · baja el 09/01", revisar: false });
  assert.deepEqual(pick(atrasoDeCuota(vence, "2027-01-09")), { dias: 30, aviso: 4, tono: "danger", texto: "30 días · baja", revisar: false });
  assert.match(atrasoDeCuota(vence, "2026-12-30").detalle, /Aviso 3 de 4\. Si no paga en 10 días \(el 09\/01\), se le da de baja automáticamente/);
  const viejo = atrasoDeCuota("2026-10-25T15:00:00.000Z", "2026-12-17");
  assert.deepEqual(pick(viejo), { dias: 53, aviso: 4, tono: "danger", texto: "53 días · revisar", revisar: true });
  assert.equal(atrasoDeCuota("2026-11-17T15:00:00.000Z", "2026-12-17").revisar, false, "el primero que llega a 30 días con la regla ya se da de baja solo");
  assert.equal(atrasoDeCuota("2026-11-16T15:00:00.000Z", "2026-12-17").revisar, true);
});
const pick = (a: ReturnType<typeof atrasoDeCuota>) => ({ dias: a.dias, aviso: a.aviso, tono: a.tono, texto: a.texto, revisar: a.revisar });

test("la app y la base usan el mismo día de arranque (si cambia uno solo, las listas y los avisos dirían cosas distintas)", () => {
  const sql = readFileSync(new URL("../supabase/tolerancia-de-pago-16-12.sql", import.meta.url), "utf8");
  assert.match(sql, new RegExp(`desde constant date := date '${BAJA_AUTOMATICA_DESDE}'`));
});

/* ---------- La base: los avisos de cada día y la baja ---------- */

const Pg = await cargarPglite();
const saltear = Pg ? false : "PGlite no está en el disco (ver pruebas/sql/arnes-pg.ts)";
const abiertos: Banco[] = [];
after(async () => { for (const b of abiertos) await b.db.close(); });

async function banco(): Promise<Banco> {
  const db = new Pg!();
  await db.exec(ESQUEMA_MINIMO);
  await db.exec("create role anon");
  await db.exec(`
    alter table public.equipo add column puesto text;
    alter table public.ventas add column "contactoNombre" text, add column "productoId" text, add column moneda text default 'USD';
    alter table public.cuotas add column numero int, add column "esReserva" boolean default false, add column monto numeric, add column vence timestamptz,
      add column estado text default 'pendiente', add column "seguimientoCobro" jsonb, add column "notasCobro" jsonb;
    alter table public.alumnos add column nombre text, add column "leadId" text, add column estado text default 'activo';
    create table public.tipos_cuenta (id text primary key, areas jsonb);
    create table public.seguimiento_alumnos (id text primary key, "alumnoId" text, "followUp" text);
    create table public.productos (id text primary key, nombre text);
    create table public.accesos_alumno (id text primary key, "alumnoId" text, estado text);
    create table public.avisos (id text primary key, para text not null, tipo text not null default 'mencion', titulo text not null, cuerpo text, de text,
      "deEmail" text, "contactoId" text, persona text, "comentarioId" text, "leidoEn" timestamptz, "creadoEn" timestamptz not null default now());
    create function public.es_outboarding(p text) returns boolean language sql immutable as $$ select lower(btrim(coalesce(p, ''))) ~ '^(outboarding|outbording)' $$;
    create function public.mails_de_servicio() returns setof text language sql stable security definer set search_path = public as $$
      select distinct lower(btrim(q.email)) from public.equipo q
      where q.activo and btrim(coalesce(q.email, '')) like '%@%' and (q.puesto ilike '%customer success%' or q.puesto ilike '%servicio%' or q.puesto ilike '%csm%') $$;
    create function public.mails_de_la_persona(p_nombre text) returns setof text language sql stable security definer set search_path = public as $$ select null::text where false $$;
    insert into public.tipos_cuenta (id, areas) values
      ('dueno', '{"finanzas":"editar"}'), ('equipo', '{"finanzas":"editar"}'), ('director', '{"ventas":"editar"}'),
      ('contenido_finanzas', '{"finanzas":"editar"}'), ('customer_success', '{"alumnos":"editar"}'), ('closer_ve_leads', '{"ventas":"editar"}');
    insert into public.usuarios_permitidos (email, nombre, rol) values
      ('dueña@apicanta.com', 'Dueña', 'dueno'), ('compartida@apicanta.com', 'Cuenta compartida', 'equipo'),
      ('director@apicanta.com', 'Pablo Director', 'director'), ('finanzas@apicanta.com', 'Paula Finanzas', 'contenido_finanzas'),
      ('servicio@apicanta.com', 'Sara Servicio', 'customer_success'), ('closer@apicanta.com', 'Carlos Closer', 'closer_ve_leads');
    insert into public.equipo (id, nombre, email, activo, puesto) values
      ('eq_serv', 'Sara Servicio', ' Servicio@Apicanta.com ', true, 'Customer Success Manager'),
      ('eq_closer', 'Carlos Closer', 'closer@apicanta.com', true, 'Closer'),
      ('eq_ido', 'Ido Closer', 'ido@apicanta.com', false, 'Closer');
    insert into public.productos (id, nombre) values ('prod_ai', 'Hackear AI');
    insert into public.ventas (id, "closerId", "contactoId", "contactoNombre", "productoId", estado) values
      ('v_hoy', 'eq_closer', 'l_hoy', 'Ana Hoy', 'prod_ai', 'activa'),
      ('v_diez', 'eq_closer', 'l_diez', 'Beto Diez', 'prod_ai', 'activa'),
      ('v_veinte', 'eq_closer', 'l_veinte', 'Ceci Veinte', 'prod_ai', 'activa'),
      ('v_treinta', 'eq_closer', 'l_treinta', 'Dani Treinta', 'prod_ai', 'activa'),
      ('v_viejo', 'eq_closer', 'l_viejo', 'Eva Vieja', 'prod_ai', 'activa'),
      ('v_afuera', 'eq_closer', 'l_afuera', 'Fede Afuera', 'prod_ai', 'activa'),
      ('v_pidio', 'eq_closer', 'l_pidio', 'Gabi Pedida', 'prod_ai', 'activa'),
      ('v_pago', 'eq_closer', 'l_pago', 'Hugo Pagó', 'prod_ai', 'activa'),
      ('v_cancelada', 'eq_closer', 'l_can', 'Iris Cancelada', 'prod_ai', 'cancelada'),
      ('v_sincloser', 'eq_ido', 'l_sin', 'Juli Sin Closer', 'prod_ai', 'activa');
    insert into public.alumnos (id, "ventaId", nombre, "leadId", estado) values
      ('a_treinta', null, 'Dani Treinta', 'l_treinta', 'activo'), ('a_afuera', 'v_afuera', 'Fede Afuera', 'l_afuera', 'activo'),
      ('a_viejo', 'v_viejo', 'Eva Vieja', 'l_viejo', 'activo');
    insert into public.seguimiento_alumnos (id, "alumnoId", "followUp") values ('s_afuera', 'a_afuera', 'Outboarding'), ('s_treinta', 'a_treinta', 'Módulo 4');
    insert into public.accesos_alumno (id, "alumnoId", estado) values ('acc_t', 'a_treinta', 'dado');
    insert into public.cuotas (id, "ventaId", numero, monto, vence, "seguimientoCobro", "notasCobro") values
      ('c_hoy', 'v_hoy', 1, 400, '2026-12-30T15:00:00Z', null, null),
      ('c_diez', 'v_diez', 2, 750, '2026-12-20T15:00:00Z', null, null),
      ('c_veinte', 'v_veinte', 3, 1000, '2026-12-10T15:00:00Z', '{"estado":"contactado","por":"Carlos Closer","en":"2026-12-12T10:00:00Z"}', null),
      ('c_treinta', 'v_treinta', 2, 1500, '2026-11-30T15:00:00Z', '{"estado":"no-responde","por":"Carlos Closer","en":"2026-12-12T10:00:00Z","nota":"no contesta"}',
        '[{"id":"n1","texto":"le escribí","por":"Carlos Closer","en":"2026-12-12T10:00:00Z"}]'),
      ('c_treinta2', 'v_treinta', 3, 1500, '2026-12-30T15:00:00Z', null, null),
      ('c_viejo', 'v_viejo', 2, 886, '2026-10-25T15:00:00Z', null, null),
      ('c_afuera', 'v_afuera', 2, 500, '2026-11-30T15:00:00Z', null, null),
      ('c_pidio', 'v_pidio', 2, 500, '2026-11-30T15:00:00Z', '{"estado":"baja","por":"Carlos Closer","en":"2026-12-20T10:00:00Z"}', null),
      ('c_pago', 'v_pago', 2, 500, '2026-11-30T15:00:00Z', null, null),
      ('c_cancelada', 'v_cancelada', 2, 500, '2026-11-30T15:00:00Z', null, null),
      ('c_sincloser', 'v_sincloser', 2, 500, '2026-12-20T15:00:00Z', null, null);
    insert into public.pagos (id, "cuotaId", monto) values ('pg1', 'c_pago', 500), ('pg2', 'c_treinta', 300);
  `);
  await db.exec(sqlDe("baja-por-falta-de-pago.sql"));
  await db.exec(sqlDe("tolerancia-de-pago-16-12.sql"));
  await db.exec(sqlDe("tolerancia-de-pago-16-12.sql")); // se puede volver a correr
  const b = armarBanco(db);
  abiertos.push(b);
  return b;
}

type Aviso = { id: string; para: string; tipo: string; titulo: string; cuerpo: string; persona: string | null; contactoId: string | null };
const avisos = (b: Banco) => b.servicio<Aviso>(`select id, para, tipo, titulo, cuerpo, persona, "contactoId" from public.avisos order by titulo, para`);
const correr = async (b: Banco, dia: string) => Number((await b.servicio<{ n: number }>(`select public.avisar_cuotas_por_cobrar(date '${dia}') as n`))[0].n);

test("el 30/12: aviso 1 al vencer, 2 a los 10 días, 3 a los 20; sólo al closer y una vez", { skip: saltear }, async () => {
  const b = await banco();
  await correr(b, "2026-12-30");
  const a = await avisos(b);
  const de = (nombre: string) => a.filter((x) => x.persona === nombre);
  assert.deepEqual(de("Ana Hoy").map((x) => [x.para, x.titulo]), [["closer@apicanta.com", "Aviso 1 de 4: hoy vence la cuota 1 de Ana Hoy"]]);
  assert.match(de("Ana Hoy")[0].cuerpo, /^US\$ 400 · Hackear AI\. Tiene 30 días de tolerancia: si no paga hasta el 29\/01 se le da de baja automáticamente\./);
  assert.deepEqual(de("Beto Diez").map((x) => [x.para, x.titulo]), [["closer@apicanta.com", "Aviso 2 de 4: Beto Diez lleva 10 días sin pagar"]]);
  assert.equal(de("Beto Diez")[0].cuerpo, "La cuota 2 · US$ 750 · Hackear AI, vencía el 20/12. Recordale que regularice el pago: si no paga hasta el 19/01 se le da de baja automáticamente y pierde los accesos.");
  assert.deepEqual(de("Ceci Veinte").map((x) => x.titulo), ["Aviso 3 de 4: Ceci Veinte lleva 20 días sin pagar"], "estar «contactado» no frena los avisos");
  assert.match(de("Ceci Veinte")[0].cuerpo, /Se acerca el límite de tolerancia: si no paga hasta el 09\/01/);
  assert.equal(de("Juli Sin Closer").length, 0, "un closer que ya no está no recibe");
  assert.equal(de("Hugo Pagó").length + de("Iris Cancelada").length + de("Fede Afuera").length + de("Gabi Pedida").length, 0,
    "pagada, venta cancelada, alumno en Outboarding o baja ya pedida: nada");
  assert.equal(await correr(b, "2026-12-30"), 0, "correrla de nuevo el mismo día no repite");
  const antes = (await avisos(b)).length;
  assert.equal(await correr(b, "2026-12-31"), 2);
  assert.equal((await avisos(b)).length, antes + 2);
  assert.deepEqual((await avisos(b)).filter((x) => x.titulo.startsWith("Ayer venció")).map((x) => x.persona).sort(), ["Ana Hoy", "Dani Treinta"],
    "al otro día sólo sale el «Ayer venció» de las que vencieron el 30/12: los avisos 2 y 3 no se repiten");

});

test("a los 30 días: aviso 4 al closer, Dirección, Finanzas y Servicio (no a los dueños), y la app pide la baja", { skip: saltear }, async () => {
  const b = await banco();
  await correr(b, "2026-12-30");
  const a = (await avisos(b)).filter((x) => x.persona === "Dani Treinta" && x.tipo === "baja-falta-de-pago");
  assert.deepEqual(a.map((x) => x.para).sort(), ["closer@apicanta.com", "director@apicanta.com", "finanzas@apicanta.com", "servicio@apicanta.com"],
    "Servicio una sola vez: el disparador de la baja usa el mismo id y no repite; ni la dueña ni la cuenta compartida");
  assert.ok(a.every((x) => x.tipo === "baja-falta-de-pago" && x.titulo === "Aviso 4 de 4: baja de Dani Treinta por 30 días sin pagar"));
  assert.equal(a[0].cuerpo, "No pagó la cuota 2 de Hackear AI (US$ 1.200, vencía el 30/11, closer Carlos) y pasó la tolerancia de 30 días. "
    + "La app pidió la baja por falta de pago: en la próxima pasada (cada hora) le sacamos los accesos de la app y pasa a Outboarding. "
    + "Si ya pagó, carguen el pago y reanuden sus accesos desde su ficha → Accesos.", "lo que falta, descontado lo cobrado");
  assert.equal(a[0].contactoId, "l_treinta");

  const [c] = await b.servicio<{ seg: Record<string, unknown>; notas: Record<string, unknown>[] }>(
    `select "seguimientoCobro" as seg, "notasCobro" as notas from public.cuotas where id = 'c_treinta'`);
  assert.deepEqual({ estado: c.seg.estado, por: c.seg.por, automatica: c.seg.automatica }, { estado: "baja", por: "Apicanta", automatica: true });
  assert.equal(c.notas.length, 2, "la bitácora del cobro suma la baja, no pisa lo anterior");
  assert.match(String(c.notas[1].texto), /^Baja automática: pasó los 30 días de tolerancia/);
  const [otra] = await b.servicio<{ seg: unknown }>(`select "seguimientoCobro" as seg from public.cuotas where id = 'c_treinta2'`);
  assert.equal(otra.seg, null, "la cuota que vence hoy no se marca");

  assert.equal(await correr(b, "2027-01-02"), 0, "ya pedida: no repite ni vuelve a marcar");
});

test("lo que pasó los 30 días antes de la regla no se da de baja: «Revisar» una vez a los mismos cuatro", { skip: saltear }, async () => {
  const b = await banco();
  await correr(b, "2026-12-17");
  const a = (await avisos(b)).filter((x) => x.persona === "Eva Vieja");
  assert.deepEqual(a.map((x) => x.para).sort(), ["closer@apicanta.com", "director@apicanta.com", "finanzas@apicanta.com", "servicio@apicanta.com"]);
  assert.equal(a[0].titulo, "Revisar: Eva Vieja lleva 53 días sin pagar");
  assert.match(a[0].cuerpo, /no se dio de baja sola\. Decidan: si no va a pagar, el closer marca «Pido la baja por falta de pago»/);
  const [c] = await b.servicio<{ seg: unknown }>(`select "seguimientoCobro" as seg from public.cuotas where id = 'c_viejo'`);
  assert.equal(c.seg, null, "no se marca sola");
  await correr(b, "2026-12-18");
  assert.equal((await avisos(b)).filter((x) => x.persona === "Eva Vieja").length, 4, "una sola vez");
});

test("si un día el cron no corrió, al siguiente manda el aviso que corresponde (no se pierde)", { skip: saltear }, async () => {
  const b = await banco();
  await correr(b, "2026-12-22"); // Beto lleva 2 días; Ceci 12
  await correr(b, "2027-01-02"); // no corrió del 23/12 al 01/01: Beto 13 días, Ceci 23, Dani 33
  const titulos = (await avisos(b)).map((x) => x.titulo);
  assert.ok(titulos.includes("Aviso 2 de 4: Beto Diez lleva 13 días sin pagar"));
  assert.ok(titulos.includes("Aviso 3 de 4: Ceci Veinte lleva 23 días sin pagar"));
  assert.ok(titulos.includes("Aviso 4 de 4: baja de Dani Treinta por 30 días sin pagar"));
});

/* ---------- La pasada de cada hora: la baja automática termina en Outboarding ---------- */

function base(tablas: Record<string, Record<string, unknown>[]>) {
  const escritos: { tabla: string; op: string; filas: unknown }[] = [];
  const valor = (f: Record<string, unknown>, c: string) => {
    const [col, clave] = c.split("->>");
    return clave ? (f[col] as Record<string, unknown> | null)?.[clave] : f[col];
  };
  return {
    escritos, tablas,
    from(tabla: string) {
      let filas = [...(tablas[tabla] ?? [])];
      let cambios: Record<string, unknown> | null = null;
      const q = {
        select: () => q,
        in: (c: string, v: unknown[]) => { filas = filas.filter((f) => v.includes(valor(f, c))); return q; },
        eq: (c: string, v: unknown) => {
          filas = filas.filter((f) => valor(f, c) === v);
          if (cambios) { for (const f of filas) Object.assign(f, cambios); escritos.push({ tabla, op: "update", filas: cambios }); return Promise.resolve({ error: null }); }
          return q;
        },
        or: () => q,
        maybeSingle: () => Promise.resolve({ data: filas[0] ?? null, error: null }),
        update: (c: Record<string, unknown>) => { cambios = c; return q; },
        insert: (f: unknown) => { escritos.push({ tabla, op: "insert", filas: f }); return Promise.resolve({ error: null }); },
        upsert: (f: unknown) => { escritos.push({ tabla, op: "upsert", filas: f }); return Promise.resolve({ error: null }); },
        then: (ok: (r: unknown) => unknown, mal?: (e: unknown) => unknown) => Promise.resolve({ data: filas, error: null }).then(ok, mal),
      };
      return q;
    },
  };
}

const auto = { estado: "baja", por: "Apicanta", en: "2026-12-30T12:00:00.000Z", automatica: true };
const quitarTodo = (fallaron = 0) => (async () => ({
  quitados: 2, fallaron,
  accesos: [
    { plataforma: "telegram", estado: "quitado", error: null, recurso: "-100", recursoNombre: "General" },
    { plataforma: "wisboo", estado: fallaron ? "dado" : "quitado", error: fallaron ? "Wisboo no contestó" : null, recurso: "w1", recursoNombre: "Hackear AI" },
    { plataforma: "zoom", estado: "quitado", error: null, recurso: "z1", recursoNombre: "Mentoría" },
  ],
})) as unknown as Parameters<typeof pasarBajasPorFaltaDePago>[2];

function baseDeLaBaja() {
  return base({
    cuotas: [{ id: "c1", ventaId: "v1", numero: 2, esReserva: false, monto: 1500, vence: "2026-11-30T15:00:00.000Z", seguimientoCobro: auto }],
    pagos: [],
    ventas: [{ id: "v1", estado: "activa", contactoId: "l1", contactoNombre: "Dani Treinta", extra: {} }],
    alumnos: [{ id: "a1", nombre: "Dani Treinta", ventaId: "v1", leadId: "l1", estado: "activo" }],
    accesos_alumno: [{ alumnoId: "a1", estado: "dado" }],
    seguimiento_alumnos: [{ id: "s1", alumnoId: "a1", followUp: "Módulo 4" }],
    equipo: [{ email: "servicio@apicanta.com", activo: true, puesto: "Customer Success" }],
  });
}

test("baja automática: le saca los accesos y lo pasa a Outboarding solo; Servicio se entera de que ya está", async () => {
  const db = baseDeLaBaja();
  await pasarBajasPorFaltaDePago(db as never, new Date("2026-12-30T15:25:00.000Z"), quitarTodo());
  assert.equal(db.tablas.seguimiento_alumnos[0].followUp, "OUTBOARDING");
  assert.equal(db.tablas.seguimiento_alumnos[0].actualizadoPor, "Baja automática (30 días sin pagar)");
  const hecho = ((db.tablas.ventas[0].extra as Record<string, unknown>)[CLAVE_OUTBOARDING_FP] as Record<string, OutboardingHecho>).c1;
  assert.equal(hecho.pasoAOutboarding, true);
  assert.equal(queFaltaDeLaBaja(hecho), "Le sacamos solos Telegram, Wisboo y Zoom y quedó en Outboarding");
  const [aviso] = db.escritos.filter((x) => x.tabla === "avisos").flatMap((x) => x.filas as Record<string, unknown>[]);
  assert.equal(aviso.titulo, "Dani Treinta quedó de baja: le sacamos los accesos");
  assert.match(String(aviso.cuerpo), /^Pasaron los 30 días de tolerancia sin pagar: le sacamos 2 accesos/);
  assert.match(String(aviso.cuerpo), /Ya quedó en Outboarding/);
});

test("si algo no se pudo sacar, no lo pasa a Outboarding: queda para Servicio", async () => {
  const db = baseDeLaBaja();
  await pasarBajasPorFaltaDePago(db as never, new Date("2026-12-30T15:25:00.000Z"), quitarTodo(1));
  assert.equal(db.tablas.seguimiento_alumnos[0].followUp, "Módulo 4");
  const [aviso] = db.escritos.filter((x) => x.tabla === "avisos").flatMap((x) => x.filas as Record<string, unknown>[]);
  assert.match(String(aviso.cuerpo), /pasalo a Outboarding/);
});

test("la baja pedida por un closer sigue como antes: no se pasa a Outboarding sola", async () => {
  const db = baseDeLaBaja();
  db.tablas.cuotas[0].seguimientoCobro = { estado: "baja", por: "Carlos Closer", en: "2026-12-30T12:00:00.000Z" };
  await pasarBajasPorFaltaDePago(db as never, new Date("2026-12-30T15:25:00.000Z"), quitarTodo());
  assert.equal(db.tablas.seguimiento_alumnos[0].followUp, "Módulo 4");
});

test("en el panel y la ficha se lee que fue automática", () => {
  const e = {
    cuotas: [{ id: "c1", ventaId: "v1", numero: 2, monto: 1500, vence: "2026-11-30T15:00:00.000Z", estado: "pendiente", seguimientoCobro: auto }],
    ventas: [{ id: "v1", estado: "activa", contactoNombre: "Dani Treinta", extra: {} }],
    pagos: [],
  } as unknown as Pick<EstadoApp, "cuotas" | "ventas" | "pagos">;
  const [p] = pedidosDeBaja(e);
  assert.equal(p.automatica, true);
  assert.equal(quienPidioLaBaja(p), "Baja automática (30 días sin pagar)");
  assert.equal(quienPidioLaBaja({ pidio: "Carlos Closer", automatica: false }), "Carlos Closer pidió la baja");
});
