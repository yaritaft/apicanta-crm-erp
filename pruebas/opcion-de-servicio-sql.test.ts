import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cargarPglite, sqlDe, type Pg } from "./sql/arnes-pg";
import { CLAVES_DE_LISTAS, LARGO_MAXIMO_DE_OPCION, listaConOpcionNueva, OPCIONES_MAXIMAS_POR_LISTA } from "@/lib/seguimiento";

/* Liliana, 23/12: «no me deja agregar una nueva opción en el follow up». La función que la suma, en un Postgres de verdad
   (PGlite; sin él se saltea). Lo del UPDATE sin WHERE, que PGlite no rechaza, lo cuida sql-update-con-where.test.ts. */

const Pg_ = await cargarPglite();
const saltear = Pg_ ? false : "PGlite no está en el disco (ver pruebas/sql/arnes-pg.ts)";
let db: Pg | null = null;
after(async () => { await db?.close(); });

async function base(): Promise<Pg> {
  if (!db) {
    db = new Pg_!();
    await db.exec(`
      create role anon; create role authenticated;
      create table public.ajustes (id smallint primary key default 1, seguimiento jsonb, tema text default 'dark');
      create function public.edita(t text) returns boolean language sql stable as $$ select current_setting('prueba.edita', true) = t $$;`);
    await db.exec(sqlDe("opcion-de-servicio.sql"));
    await db.exec(sqlDe("opcion-de-servicio.sql"));
  }
  await db.exec(`delete from public.ajustes; insert into public.ajustes (id, seguimiento) values (1, '{"contarDesde":"2026-10-20"}');
    select set_config('prueba.edita', 'seguimiento_alumnos', false);`);
  return db;
}
const BASE = ["Onboarding", "Pausó la mentoría"];
const agregar = async (d: Pg, opcion: string, lista = "followUps", siempre: unknown = BASE) =>
  (await d.query<{ r: { valor: string; nueva: boolean; lista: string[] } }>("select public.agregar_opcion_de_servicio($1, $2, $3::jsonb) r", [lista, opcion, JSON.stringify(siempre)])).rows[0].r;
const seg = async (d: Pg) => (await d.query<{ s: Record<string, unknown> }>("select seguimiento s from public.ajustes")).rows[0].s;

test("la primera opción arranca de las de siempre y no toca nada más; la segunda se suma sobre lo que hay en la base", { skip: saltear }, async () => {
  const d = await base();
  assert.deepEqual(await agregar(d, "  Llamó   el papá "), { valor: "Llamó el papá", nueva: true, lista: [...BASE, "Llamó el papá"] });
  assert.deepEqual(await seg(d), { contarDesde: "2026-10-20", listas: { followUps: [...BASE, "Llamó el papá"] } });
  /* Otra persona, con la pestaña de antes (todavía no vio la primera): no se la borra. */
  await agregar(d, "Viaja en enero");
  await agregar(d, "Otro acceso", "accesos", ["Completos"]);
  assert.deepEqual((await seg(d)).listas, { followUps: [...BASE, "Llamó el papá", "Viaja en enero"], accesos: ["Completos", "Otro acceso"] });
});

test("escrita de otra forma devuelve la que ya está, igual que la app", { skip: saltear }, async () => {
  const d = await base();
  for (const x of ["pauso la MENTORIA", "Pausó  la mentoría!", "Otra más", "ñandú", "Ñandu", "Módulo 1 - IT"]) {
    const antes = ((await seg(d)).listas as { followUps?: string[] } | undefined)?.followUps ?? BASE;
    const app = listaConOpcionNueva(antes, x);
    const r = await agregar(d, x);
    assert.equal(r.nueva, app.tipo === "nueva", x);
    assert.equal(r.valor, app.tipo === "no" ? "" : app.valor, x);
  }
});

test("sin permiso, vacía, larga, con la lista llena o de una lista que no existe: no entra y lo dice", { skip: saltear }, async () => {
  const d = await base();
  const falla = async (p: Promise<unknown>, codigo: string) => assert.rejects(p, (e: { code?: string }) => e.code === codigo);
  await falla(agregar(d, "  "), "22023");
  await falla(agregar(d, "x".repeat(LARGO_MAXIMO_DE_OPCION + 1)), "22023");
  await falla(agregar(d, "Algo", "cadencias"), "22023");
  await falla(agregar(d, "Algo", "followUps", null), "22023");
  await falla(agregar(d, "Una más", "followUps", Array.from({ length: OPCIONES_MAXIMAS_POR_LISTA }, (_, i) => `Opción ${i}`)), "22023");
  assert.deepEqual(await seg(d), { contarDesde: "2026-10-20" }, "nada de eso dejó rastro");
  await d.exec("select set_config('prueba.edita', 'ventas', false)");
  await falla(agregar(d, "Algo"), "42501");
  await falla(d.query("select public.guardar_listas_de_servicio('{}'::jsonb)"), "42501");
  await d.exec("select set_config('prueba.edita', 'ajustes', false)");
  assert.equal((await agregar(d, "Algo")).nueva, true, "quien edita Ajustes también puede");
});

test("Ajustar listas guarda, y si falta la fila de ajustes lo dice en vez de no guardar nada", { skip: saltear }, async () => {
  const d = await base();
  await d.query(`select public.guardar_listas_de_servicio('{"followUps":["A"]}'::jsonb)`);
  assert.deepEqual(await seg(d), { contarDesde: "2026-10-20", listas: { followUps: ["A"] } });
  await d.exec("delete from public.ajustes");
  await assert.rejects(d.query("select public.guardar_listas_de_servicio('{}'::jsonb)"), /Falta la fila/);
  await assert.rejects(agregar(d, "Algo"), /Falta la fila/);
});

test("la base conoce las mismas listas que la app y sólo la puede llamar alguien logueado", () => {
  const sql = sqlDe("opcion-de-servicio.sql");
  for (const k of CLAVES_DE_LISTAS) assert.ok(sql.includes(`'${k}'`), k);
  assert.match(sql, /revoke all on function public\.agregar_opcion_de_servicio\(text, text, jsonb\) from public, anon/);
});

test("la app: suma de a una, manda de Ajustes sólo lo que cambió y no dice «probá de nuevo» cuando el error es nuestro", () => {
  const store = readFileSync("src/lib/store.ts", "utf8");
  assert.match(store, /nube\.rpc\("agregar_opcion_de_servicio"/);
  /* La fila entera de Ajustes sólo se manda en la primera carga de una base vacía: desde una pestaña vieja pisaba lo de otros. */
  assert.equal(store.match(/tabla: "ajustes", filas: \[filaAjustes/g), null);
  assert.equal(store.match(/tabla: "ajustes", filas: \[cambiosDeAjustes/g)?.length, 5);
  assert.match(store, /Avisale a Juan con este código/);
});
