import test, { after } from "node:test";
import assert from "node:assert/strict";
import { armarBanco, cargarPglite, ESQUEMA_MINIMO, PERMISOS_DE_ENSAYO, sqlDe, type Banco } from "./sql/arnes-pg";
import { armarDesdePlantilla, quienesLaVen, tareaNueva, veLaTarea, type Plantilla, type Proyecto } from "@/lib/tareas/tipos";

/* Manu, 11/12: «las tareas que yo agrego y que son mías, ¿las puede ver todo el mundo? La del pony la ve Aldana».
   Antes una tarea sin «privada» la veía todo el equipo, y nadie la marcaba. Ahora la ve quien participa, los del
   proyecto (si no es privada) y los dueños. La misma regla en la app (veLaTarea) y en la base (tareas-quien-ve.sql). */

const MANU = "eq_manu", ALDANA = "eq_aldana", MARIANO = "eq_mariano";
const sueltos: Proyecto = { id: "pry_sueltas", slug: "sueltos", nombre: "Pendientes sueltos", descripcion: "", color: "", icono: "", tipo: "departamento",
  areas: [], duenoId: MANU, miembros: [], estado: "activo", orden: 0 };
const webinar: Proyecto = { ...sueltos, id: "pry_web", nombre: "Webinar", tipo: "proyecto", duenoId: MANU, miembros: [MANU, ALDANA] };

test("la tarea propia de Manu no la ve Aldana; sí quien participa y los dueños", () => {
  const pony = tareaNueva("t1", "pry_sueltas", "Comprar pony rosa", { creadoPor: MANU, responsables: [MANU] });
  assert.equal(veLaTarea(pony, ALDANA, false, sueltos), false, "Aldana no la ve: no participa ni es del proyecto");
  assert.equal(veLaTarea(pony, MANU, false, sueltos), true, "Manu sí: la creó");
  assert.equal(veLaTarea(pony, ALDANA, true, sueltos), true, "un dueño ve todo");
  assert.equal(veLaTarea({ ...pony, seguidores: [ALDANA] }, ALDANA, false, sueltos), true, "si la sumás como seguidora, la ve");
  assert.equal(veLaTarea({ ...pony, responsables: [MANU, ALDANA] }, ALDANA, false, sueltos), true, "y si es responsable");
  assert.equal(veLaTarea(pony, null, false, sueltos), false, "sin ficha en Equipo no ve nada ajeno");
});

test("en un proyecto compartido la ven sus miembros, salvo que sea privada", () => {
  const t = tareaNueva("t2", "pry_web", "Grabar anuncios", { creadoPor: MANU, responsables: [MANU] });
  assert.equal(veLaTarea(t, ALDANA, false, webinar), true, "Aldana es del proyecto");
  assert.equal(veLaTarea(t, MARIANO, false, webinar), false, "Mariano no");
  assert.equal(veLaTarea({ ...t, privada: true }, ALDANA, false, webinar), false, "privada: ni los del proyecto");
  assert.match(quienesLaVen(t, webinar), /miembros del proyecto/);
  assert.match(quienesLaVen(t, sueltos), /sólo quienes participan/);
  assert.match(quienesLaVen({ privada: true }, webinar), /sólo quienes participan/);
});

test("un proyecto armado desde una plantilla suma como miembros a todos los responsables y a quien lo creó", () => {
  const plantilla: Plantilla = { id: "pl", nombre: "Webinar", descripcion: "", color: "", areas: [], tareas: [
    { clave: "a", nombre: "Landing", dia: -10, duracion: 2, responsable: "Aldana" },
    { clave: "b", nombre: "Anuncios", dia: -7, duracion: 1, responsable: "Mariano" },
    { clave: "c", nombre: "Sin dueño", dia: -1, duracion: 1 },
  ] };
  let n = 0;
  const { proyecto } = armarDesdePlantilla(plantilla, "Webinar 20/12", "2026-12-20", "webinar", (p) => `${p}_${n++}`,
    (r) => ({ Aldana: ALDANA, Mariano: MARIANO } as Record<string, string>)[r], MANU);
  assert.deepEqual([...proyecto.miembros].sort(), [ALDANA, MANU, MARIANO].sort());
});

/* ---- la regla de verdad, en la base (RLS) ---- */

const Pg = await cargarPglite();
const saltear = Pg ? false : "PGlite no está en el disco (ver pruebas/sql/arnes-pg.ts)";
let banco: Promise<Banco> | null = null;
const abiertos: Banco[] = [];
async function armar(): Promise<Banco> {
  const db = new Pg!();
  await db.exec(ESQUEMA_MINIMO);
  await db.exec("create role anon");
  for (const a of ["tipos-cuenta.sql", "avisos.sql", "proyectos.sql", "tareas-quien-ve.sql"]) { await db.exec(PERMISOS_DE_ENSAYO); await db.exec(sqlDe(a)); }
  await db.exec(PERMISOS_DE_ENSAYO);
  const b = armarBanco(db);
  abiertos.push(b);
  await b.ejecutar(`
    insert into public.usuarios_permitidos (email, nombre, rol) values
      ('manu@x.com', 'Manu', 'dueno'), ('aldana@x.com', 'Aldana', 'marketing'), ('mariano@x.com', 'Mariano', 'director');
    insert into public.equipo (id, nombre, email) values
      ('${MANU}', 'Manu', 'manu@x.com'), ('${ALDANA}', 'Aldana', 'aldana@x.com'), ('${MARIANO}', 'Mariano', 'mariano@x.com');
    insert into public.proyectos (id, slug, nombre, tipo, "duenoId", miembros) values
      ('pry_sueltas', 'sueltos', 'Pendientes sueltos', 'departamento', '${MANU}', '[]'),
      ('pry_web', 'webinar', 'Webinar', 'proyecto', '${MANU}', '["${MANU}", "${ALDANA}"]');
    insert into public.tareas (id, "proyectoId", nombre, "creadoPor", responsables, privada) values
      ('pony', 'pry_sueltas', 'Comprar pony rosa', '${MANU}', '["${MANU}"]', false),
      ('cuaderno', 'pry_sueltas', 'Comprar cuaderno', '${MANU}', '["${MANU}", "${ALDANA}"]', false),
      ('anuncios', 'pry_web', 'Grabar anuncios', '${MANU}', '["${MANU}"]', false),
      ('secreta', 'pry_web', 'Sorpresa', '${MANU}', '["${MANU}"]', true);
  `);
  return b;
}
const base = () => (banco ??= armar());
after(async () => { for (const b of abiertos) await b.db.close(); });

const ids = async (b: Banco, email: string) => {
  const r = await b.intentar<{ id: string }>(email, `select id from public.tareas order by id`);
  assert.ok(r.ok, r.ok ? "" : r.mensaje);
  return r.ok ? r.rows.map((x) => x.id) : [];
};

test("en la base: Aldana ve lo suyo y lo de su proyecto; el pony no", { skip: saltear }, async () => {
  const b = await base();
  assert.deepEqual(await ids(b, "aldana@x.com"), ["anuncios", "cuaderno"]);
  assert.deepEqual(await ids(b, "mariano@x.com"), [], "Mariano no participa de ninguna");
  assert.deepEqual(await ids(b, "manu@x.com"), ["anuncios", "cuaderno", "pony", "secreta"], "el dueño ve todo");
});

test("en la base: no puede cambiar ni comentar lo que no ve, y tarea_visible dice lo mismo", { skip: saltear }, async () => {
  const b = await base();
  const cambio = await b.intentar("aldana@x.com", `update public.tareas set nombre = 'otra' where id = 'pony'`);
  assert.ok(cambio.ok && cambio.n === 0, "el update no toca nada");
  const [{ nombre }] = await b.servicio<{ nombre: string }>(`select nombre from public.tareas where id = 'pony'`);
  assert.equal(nombre, "Comprar pony rosa");
  const vis = await b.intentar<{ p: boolean; c: boolean; s: boolean }>("aldana@x.com",
    `select public.tarea_visible('pony') p, public.tarea_visible('cuaderno') c, public.tarea_visible('secreta') s`);
  assert.ok(vis.ok);
  assert.deepEqual(vis.ok && vis.rows[0], { p: false, c: true, s: false });
});

test("en la base: sumarla como seguidora se la muestra", { skip: saltear }, async () => {
  const b = await base();
  await b.ejecutar(`update public.tareas set seguidores = '["${MARIANO}"]' where id = 'pony'`);
  assert.deepEqual(await ids(b, "mariano@x.com"), ["pony"]);
  await b.ejecutar(`update public.tareas set seguidores = '[]' where id = 'pony'`);
});
