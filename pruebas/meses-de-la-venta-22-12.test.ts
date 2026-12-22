import test, { after } from "node:test";
import assert from "node:assert/strict";
import { datosLimpios, textoMeses, textoSesiones, variablesDelContrato } from "@/lib/contratos";
import { extraConMeses, frenoPorMeses, mesesDeLaVenta, mesesDelPrograma, mesesGuardados } from "@/lib/meses-de-la-venta";
import { compraQueYaLoIncluye, PRODUCTOS_DE_HACKEAR_AI } from "@/lib/upgrade-ya-tiene";
import { PROGRAMAS_POR_DEFECTO, programaPorId } from "@/lib/programas";
import { cargarPglite, sqlDe, type Pg } from "./sql/arnes-pg";

/* Liliana, 22/12: Rafael Landa terminó sus 3 meses de Hackear AI el 15/12 y el 22/12 Dante le vendió más mentoría por US$ 500, cargada como
   «Upgrade AI». La ficha le reinició los 3 meses del programa, el contrato iba a salir con «3 (tres) meses» escrito en la plantilla, y Lili
   y Manuel leyeron dos cosas distintas de la misma venta. LA RAÍZ: los meses eran del programa y la venta no tenía dónde decir los suyos.
   Ahora son de la venta (lib/meses-de-la-venta.ts, supabase/meses-de-la-venta-22-12.sql) y un «Upgrade AI» a quien ya tiene Hackear AI avisa. */

const P = PROGRAMAS_POR_DEFECTO;

test("los meses de una venta: los elegidos o, sin elegir, los del programa; los Downsell no se venden por meses", () => {
  assert.equal(mesesDeLaVenta({ productoId: "prod_hackear_ai", extra: {} }, P), 3, "las ventas de siempre no cambian");
  assert.equal(mesesDeLaVenta({ productoId: "prod_upgrade_ai", extra: { filasPlanilla: [1] } }, P), 3);
  assert.equal(mesesDeLaVenta({ productoId: "prod_resell", extra: { meses: 1 } }, P), 1, "Rafael: un mes más de mentoría");
  assert.equal(mesesDeLaVenta({ productoId: "prod_principals", extra: {} }, P), 12);
  assert.equal(mesesDeLaVenta({ productoId: "prod_biz", extra: null }, P), 6);
  assert.equal(mesesDeLaVenta({ productoId: "prod_downsell", extra: { meses: 2 } }, P), null, "el Downsell no lleva duración");
  assert.equal(mesesDeLaVenta({ productoId: "prod_hackear_ia_mid", extra: {} }, P), null);
  assert.equal(mesesDeLaVenta({ productoId: "prod_cena", extra: {} }, P), null, "un evento no es un programa");
  assert.equal(mesesDeLaVenta({ productoId: "prod_hackear_ai", extra: { meses: 0 } }, P), 3, "un valor imposible no cuenta");
  assert.equal(mesesDeLaVenta({ productoId: "prod_hackear_ai", extra: { meses: "1" } }, P), 3, "texto no: sólo un número");
  assert.equal(mesesDeLaVenta({ productoId: "prod_hackear_ai", extra: { meses: 40 } }, P), 3, "más de 36 no");
  assert.equal(mesesDelPrograma(programaPorId(P, "hackear-ai")), 3);
  assert.equal(mesesDelPrograma(null), null);
});

test("la venta guarda los meses sólo si no son los del programa, y no toca lo demás de `extra`", () => {
  assert.deepEqual(extraConMeses({ filasPlanilla: [7] }, 1, 3), { filasPlanilla: [7], meses: 1 });
  assert.deepEqual(extraConMeses({ filasPlanilla: [7], meses: 1 }, 3, 3), { filasPlanilla: [7] }, "volver a los del programa los saca");
  assert.deepEqual(extraConMeses({ meses: 1 }, null, 3), {}, "null = los del programa");
  assert.deepEqual(extraConMeses(undefined, 2, null), {}, "un servicio que no va por meses no guarda nada");
  assert.equal(mesesGuardados({ meses: 6 }), 6);
  assert.equal(mesesGuardados(undefined), null);
});

test("el contrato: [Venta.Meses] dice «1 (un) mes» o «3 (tres) meses» y las sesiones no prometen «los primeros 3 meses» en una venta de 1", () => {
  assert.equal(textoMeses(1), "1 (un) mes");
  assert.equal(textoMeses(3), "3 (tres) meses");
  assert.equal(textoMeses(12), "12 (doce) meses");
  assert.equal(textoMeses(18), "18 meses");
  assert.equal(textoMeses(null), "");
  assert.equal(textoMeses(0), "");
  assert.equal(textoSesiones(2), "2 sesiones 1 a 1 con el mentor, válidas durante los primeros 3 meses del programa", "lo de siempre no cambia");
  assert.equal(textoSesiones(1, 3), "1 sesión 1 a 1 con el mentor, válida durante los primeros 3 meses del programa");
  assert.equal(textoSesiones(1, 12), "1 sesión 1 a 1 con el mentor, válida durante los primeros 3 meses del programa");
  assert.equal(textoSesiones(1, 1), "1 sesión 1 a 1 con el mentor, válida durante el mes del programa");
  assert.equal(textoSesiones(2, 2), "2 sesiones 1 a 1 con el mentor, válidas durante los 2 meses del programa");
  assert.equal(textoSesiones(0, 1), "No incluye sesiones 1 a 1 con el mentor");
  const variables = Object.fromEntries(variablesDelContrato({ meses: 1, sesiones: 1 }, "Hackear AI").map((v) => [v.name, v.value]));
  assert.equal(variables["Venta.Meses"], "1 (un) mes");
  assert.match(variables["Venta.Sesiones"], /durante el mes del programa/);
  assert.equal(datosLimpios({ meses: 1 }).meses, 1);
  assert.equal(datosLimpios({ meses: 99 } as never).meses, undefined, "lo imposible no viaja");
  assert.equal(datosLimpios({}).meses, undefined);
});

test("el contrato no sale con meses distintos de los del programa si la plantilla no tiene [Venta.Meses]", () => {
  const base = { programa: "Hackear AI", plantilla: "Contrato de Mentoría - Hackear AI" };
  assert.equal(frenoPorMeses({ ...base, meses: 3, delPrograma: 3, tieneVariable: false }), null, "con los del programa sale siempre: la plantilla ya los dice");
  assert.equal(frenoPorMeses({ ...base, meses: 1, delPrograma: 3, tieneVariable: true }), null, "con la variable en la plantilla, sale");
  assert.equal(frenoPorMeses({ ...base, meses: null, delPrograma: null, tieneVariable: false }), null, "un servicio sin meses no se frena");
  const sinVariable = frenoPorMeses({ ...base, meses: 1, delPrograma: 3, tieneVariable: false });
  assert.match(sinVariable ?? "", /La venta es por 1 mes y la plantilla «Contrato de Mentoría - Hackear AI» dice 3 meses escritos a mano/);
  assert.match(sinVariable ?? "", /«3 \(tres\) meses» por la variable \[Venta\.Meses\]/);
  assert.match(frenoPorMeses({ ...base, meses: 1, delPrograma: 3, tieneVariable: null }) ?? "", /no pudimos leer la plantilla/, "sin saber, no se arriesga");
});

test("«Upgrade AI» a quien ya tiene Hackear AI: lo encuentra con la compra de Rafael; no con Hackear IT, una venta caída ni la misma venta", () => {
  const productos = [{ id: "prod_hackear_ai", nombre: "Hackear AI" }, { id: "prod_hackear_it", nombre: "Hackear IT" }, { id: "prod_resell", nombre: "Resell Mentoría" }];
  const rafael = { id: "ven_ef_10bey11", contactoId: "lead_ef_19jrf0l", productoId: "prod_hackear_ai", estado: "activa" as const, fecha: "2026-09-15T15:00:00+00:00" };
  assert.deepEqual(compraQueYaLoIncluye([rafael], productos, "lead_ef_19jrf0l"), { fecha: rafael.fecha, producto: "Hackear AI" });
  assert.equal(compraQueYaLoIncluye([{ ...rafael, productoId: "prod_hackear_it" }], productos, "lead_ef_19jrf0l"), null, "de Hackear IT a AI es el upgrade de verdad");
  assert.equal(compraQueYaLoIncluye([{ ...rafael, estado: "reembolsada" }], productos, "lead_ef_19jrf0l"), null);
  assert.equal(compraQueYaLoIncluye([rafael], productos, "lead_ef_19jrf0l", "ven_ef_10bey11"), null);
  assert.equal(compraQueYaLoIncluye([rafael], productos, "otra_persona"), null);
  const resell = { ...rafael, id: "ven_2", productoId: "prod_resell", fecha: "2026-12-22T19:14:31+00:00" };
  assert.equal(compraQueYaLoIncluye([rafael, resell], productos, "lead_ef_19jrf0l")?.producto, "Resell Mentoría", "la más nueva");
});

test("la base y la app reconocen los mismos productos de Hackear AI", () => {
  const sql = sqlDe("meses-de-la-venta-22-12.sql");
  const lista = /"productoId" in \(([^)]*)\)/.exec(sql.slice(sql.indexOf("function public.compra_de_hackear_ai")))?.[1] ?? "";
  assert.deepEqual(lista.split(",").map((x) => x.trim().replace(/'/g, "")).sort(), [...PRODUCTOS_DE_HACKEAR_AI].sort());
});

/* ---------- la base (Postgres de verdad, en memoria) ---------- */

const Pglite = await cargarPglite();
const saltear = Pglite ? false : "PGlite no está en el disco (ver pruebas/sql/arnes-pg.ts)";
const abiertos: Pg[] = [];
after(async () => { for (const db of abiertos) await db.close(); });

const deL20 = sqlDe("compra-nueva-mismo-alumno-20-11.sql");
const TOMA_EL_SERVICIO = deL20.slice(deL20.indexOf("create or replace function public.compra_toma_el_servicio"), deL20.indexOf("create or replace function public.compra_al_alumno"));
const PROGRAMAS = JSON.stringify(P.map((p) => ({ id: p.id, nombre: p.nombre, productos: p.productos, activo: p.activo, ...(p.sumaTiempo ? { sumaTiempo: true } : {}) })));

async function banco(): Promise<Pg> {
  const db = new Pglite!();
  abiertos.push(db);
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create function public.puede_entrar() returns boolean language sql stable as $$ select coalesce(current_setting('prueba.entra', true), 'si') = 'si' $$;
    create table public.alumnos (id text primary key, nombre text, email text, plan text default '', moneda text default 'USD', estado text default 'activo',
      inicio timestamptz, "leadId" text, extra jsonb default '{}'::jsonb, "ventaId" text, "creadoEn" timestamptz default now());
    create table public.ventas (id text primary key, "contactoId" text, "contactoNombre" text, "productoId" text, estado text default 'activa', fecha timestamptz default now(),
      moneda text default 'USD', extra jsonb not null default '{}'::jsonb);
    create table public.productos (id text primary key, nombre text, tipo text);
    create table public.ajustes (id int primary key, programas jsonb);
    create table public.leads (id text primary key, "contactoId" text);
    create table public.seguimiento_alumnos (id text primary key, "alumnoId" text not null unique, programas jsonb not null default '[]'::jsonb, "duracionMeses" integer,
      "ultimoContacto" text, "followUp" text default '', "planDePago" text not null default '',
      "contratoFirmado" text not null default '', "estadoContrato" text not null default '');
    create table public.contratos (id text primary key, "ventaId" text, "leadId" text, "alumnoId" text, programa text not null default '', modo text not null default 'produccion',
      estado text not null default 'creando', datos jsonb not null default '{}'::jsonb, "creadoEn" timestamptz not null default now());
    create table public.actividad (id text primary key, accion text, actor text, entidad text, "entidadId" text, titulo text, fecha timestamptz, detalle text);
    insert into public.productos (id, nombre, tipo) values ('prod_hackear_ai', 'Hackear AI', 'principal'), ('prod_hackear_it', 'Hackear IT', 'principal'),
      ('prod_principals', 'Principals', 'principal'), ('prod_resell', 'Resell Mentoría', 'principal'), ('prod_upgrade_ai', 'Upgrade AI', 'upsell'),
      ('prod_downsell', 'Downsell', 'downsell'), ('prod_cena', 'Cena', 'evento');
  `);
  await db.query(`insert into public.ajustes (id, programas) values (1, $1::jsonb)`, [PROGRAMAS]);
  await db.exec(TOMA_EL_SERVICIO);
  await db.exec(sqlDe("renovacion-deja-la-ficha-26-11.sql"));
  await db.exec(sqlDe("outboarding-es-baja-27-11.sql"));
  await db.exec(sqlDe("meses-de-la-venta-22-12.sql"));
  await db.exec(sqlDe("meses-de-la-venta-22-12.sql")); // se puede volver a correr
  return db;
}

type Ficha = { duracionMeses: number | null; cicloDeVenta: string | null };
const fichaDe = async (db: Pg) => (await db.query<Ficha>(`select "duracionMeses", "cicloDeVenta" from public.seguimiento_alumnos where "alumnoId" = 'alu_1'`)).rows[0];
const pasar = async (db: Pg, venta: string) => (await db.query<{ r: boolean }>(`select public.compra_al_alumno('alu_1', $1) r`, [venta])).rows[0].r;
const notas = async (db: Pg) => (await db.query<{ detalle: string }>(`select detalle from public.actividad where "entidadId" = 'alu_1' order by fecha, id`)).rows.map((r) => r.detalle);

/* Rafael: Hackear AI desde el 15/09, 3 meses, ya vencido. */
async function conRafael(db: Pg) {
  await db.exec(`
    insert into public.ventas (id, "contactoId", "productoId", fecha) values ('ven_ai', 'lead_1', 'prod_hackear_ai', now() - interval '98 days');
    insert into public.alumnos (id, nombre, plan, inicio, "leadId", "ventaId") values ('alu_1', 'Rafael Prueba', 'Hackear AI', now() - interval '98 days', 'lead_1', 'ven_ai');
    insert into public.seguimiento_alumnos (id, "alumnoId", programas, "duracionMeses", "contratoFirmado") values ('seg_1', 'alu_1', '["HACKEAR IA"]'::jsonb, 3, 'Firmado');
  `);
}

test("una venta de 1 mes deja la ficha en 1 mes (y lo anota); la de siempre, en los meses del programa", { skip: saltear }, async () => {
  const db = await banco();
  await conRafael(db);
  await db.exec(`insert into public.ventas (id, "contactoId", "productoId", extra) values ('ven_mas', 'lead_1', 'prod_resell', '{"meses": 1}')`);
  assert.equal(await pasar(db, "ven_mas"), true);
  assert.deepEqual(await fichaDe(db), { duracionMeses: 1, cicloDeVenta: "ven_mas" });
  assert.match((await notas(db)).join(" | "), /su ficha de Servicio queda en Hackear AI, 1 mes \(antes 3\)/);

  const db2 = await banco();
  await conRafael(db2);
  await db2.exec(`insert into public.ventas (id, "contactoId", "productoId") values ('ven_pr', 'lead_1', 'prod_principals')`);
  await pasar(db2, "ven_pr");
  assert.deepEqual(await fichaDe(db2), { duracionMeses: 12, cicloDeVenta: "ven_pr" }, "sin meses en la venta, los del programa: como antes");
});

test("corregir los meses de la venta que es el servicio del alumno corrige su ficha y lo anota; la de otra compra o sin cambio no toca nada", { skip: saltear }, async () => {
  const db = await banco();
  await conRafael(db);
  await db.exec(`insert into public.ventas (id, "contactoId", "productoId") values ('ven_up', 'lead_1', 'prod_upgrade_ai')`);
  await pasar(db, "ven_up");
  assert.deepEqual(await fichaDe(db), { duracionMeses: 3, cicloDeVenta: "ven_up" }, "lo que pasó hoy: Upgrade AI le puso 3");
  await db.exec(`update public.ventas set extra = extra || '{"meses": 1}' where id = 'ven_up'`);
  assert.equal((await fichaDe(db)).duracionMeses, 1);
  assert.match((await notas(db)).at(-1) ?? "", /La venta pasó a 1 mes: su ficha de Servicio también \(antes 3\)\./);
  const cuantas = (await notas(db)).length;
  await db.exec(`update public.ventas set extra = extra || '{"otra": 1}' where id = 'ven_up'`);
  assert.equal((await notas(db)).length, cuantas, "otro cambio de extra no anota nada");
  await db.exec(`update public.ventas set extra = extra - 'meses' where id = 'ven_up'`);
  assert.equal((await fichaDe(db)).duracionMeses, 3, "sacarle los meses vuelve a los del programa");
  /* La compra anterior ya no es el servicio: cambiarle los meses no toca la ficha. */
  await db.exec(`update public.ventas set extra = '{"meses": 6}' where id = 'ven_ai'`);
  assert.equal((await fichaDe(db)).duracionMeses, 3);
  /* Un producto que no es de ningún programa tampoco. */
  await db.exec(`insert into public.ventas (id, "contactoId", "productoId") values ('ven_cena', 'lead_1', 'prod_cena'); update public.ventas set extra = '{"meses": 2}' where id = 'ven_cena'`);
  assert.equal((await fichaDe(db)).duracionMeses, 3);
});

test("compra_de_hackear_ai contesta la compra anterior (aunque sea de otro closer) y nada a quien no puede entrar", { skip: saltear }, async () => {
  const db = await banco();
  await conRafael(db);
  const r = (await db.query<{ r: { producto: string } | null }>(`select public.compra_de_hackear_ai('lead_1') r`)).rows[0].r;
  assert.equal(r?.producto, "Hackear AI");
  assert.equal((await db.query<{ r: unknown }>(`select public.compra_de_hackear_ai('lead_otro') r`)).rows[0].r, null);
  await db.exec(`update public.ventas set "productoId" = 'prod_hackear_it' where id = 'ven_ai'`);
  assert.equal((await db.query<{ r: unknown }>(`select public.compra_de_hackear_ai('lead_1') r`)).rows[0].r, null, "Hackear IT: el upgrade es de verdad");
  await db.exec(`update public.ventas set "productoId" = 'prod_hackear_ai' where id = 'ven_ai'; set prueba.entra = 'no'`);
  assert.equal((await db.query<{ r: unknown }>(`select public.compra_de_hackear_ai('lead_1') r`)).rows[0].r, null, "sin permiso, nada");
});
