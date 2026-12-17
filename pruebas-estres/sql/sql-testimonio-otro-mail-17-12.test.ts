/* Una agenda con otro mail del alumno llega a su ficha y a su testimonio (supabase/testimonio-otro-mail-17-12.sql; Lili, 17/12).

   Con el SQL REAL en un Postgres de verdad (PGlite). Un alumno agendó su testimonio con un mail que no era el de su ficha: el resell quedó
   sin alumno y su testimonio siguió «Pendiente de agendar». Lili sumó el mail en «Otros mails» y tampoco cambió nada.

   Necesita PGlite (ver pg-arnes.ts; PGLITE_DIR); sin él, se saltea. */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { cargarPglite, leerSql } from "./pg-arnes";

const Pg = await cargarPglite();
const saltear = Pg ? false : "PGlite no está en el disco (ver pg-arnes.ts)";

const ESQUEMA = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  end $$;
  create table public.alumnos (id text primary key, nombre text, email text, estado text default 'activo', inicio timestamptz default now(), "leadId" text, "ventaId" text);
  create table public.seguimiento_alumnos (id text primary key, "alumnoId" text not null unique, "otrosMails" jsonb default '[]'::jsonb);
  create table public.contactos (id text primary key, nombre text, email text, "creadoEn" timestamptz default now());
  create table public.leads (id text primary key, email text, "contactoId" text);
  create table public.ventas (id text primary key, "contactoId" text);
  create table public.sesiones (id text primary key, "contactoId" text, "leadId" text);
  create table public.testimonios (
    id text primary key, "alumnoId" text not null, "followUp" text default '', "fechaGrabacion" text, "conQuien" text default '',
    resell text default '', "estadoVideo" text default '', link text default '', tecnologias text default '',
    "situacionPrevia" text default '', "situacionActual" text default '', notas text default '', "creadoEn" timestamptz default now()
  );
  create table public.resells (
    id text primary key, "sesionId" text, "fechaHora" timestamptz not null, nombre text default '', email text default '', telefono text default '', closer text default '',
    estado text default '', "casoDeExito" boolean not null default false, cancelada boolean not null default false, testimonio text default '', "linkTestimonio" text default ''
  );
`;

/* Las funciones vivas que unían por mail y que el SQL reescribe: acá, con la condición TAL CUAL la tienen en la base (el SQL real del
   resto de los lotes necesita medio esquema). resell_agenda_a_testimonio es la real. */
const FUNCIONES_VIVAS = `
  create function public.resell_testimonio_a_ficha() returns trigger language plpgsql as $f$
  declare v_alumno text;
  begin
    select a.id into v_alumno from public.alumnos a
    where btrim(coalesce(new.email, '')) <> '' and lower(btrim(a.email)) = lower(btrim(new.email))
    order by (a.estado = 'activo') desc, a.inicio desc nulls last limit 1;
    return new;
  end $f$;
  create function public.avisar_resell_cerrado() returns trigger language plpgsql as $f$
  declare v_alumno text;
  begin
    select a.id into v_alumno from public.alumnos a
    where btrim(coalesce(new.email, '')) <> '' and lower(btrim(a.email)) = lower(btrim(new.email))
    order by (a.estado = 'activo') desc, a.inicio desc nulls last limit 1;
    return new;
  end $f$;
  create function public.testimonio_pendiente_a_resell() returns trigger language plpgsql as $f$
  begin
    update public.resells r set "casoDeExito" = true
    where not r."casoDeExito"
      and exists (select 1 from public.alumnos a where a.id = new."alumnoId" and lower(btrim(a.email)) = lower(btrim(r.email)));
    return new;
  end $f$;
`;

let compartido: Promise<InstanceType<NonNullable<typeof Pg>>> | null = null;
const banco = () => (compartido ??= (async () => {
  const db = new Pg!();
  await db.exec(ESQUEMA);
  await db.exec(leerSql("supabase/testimonio-se-desescribe.sql")); // resell_agenda_a_testimonio, la real
  await db.exec(FUNCIONES_VIVAS);
  await db.exec(leerSql("supabase/resells-vinculo-alumno.sql"));
  await db.exec(leerSql("supabase/testimonio-otro-mail-17-12.sql"));
  return db;
})());
after(async () => { if (compartido) await (await compartido).close(); });

let n = 0;
const id = (p: string) => `${p}${++n}`;
async function sql(q: string, params: unknown[] = []) { return (await (await banco()).query<Record<string, unknown>>(q, params)).rows; }

/* Un alumno con su mail de siempre, su ficha de seguimiento y un testimonio por agendar (como lo dejó Lili). */
async function alumno() {
  const a = id("alu"), propio = `alumno${n}@gmail.com`, otro = `alumno${n}@hotmail.com`;
  await sql(`insert into public.alumnos (id, nombre, email) values ($1, 'Alumno Prueba', $2)`, [a, propio]);
  await sql(`insert into public.seguimiento_alumnos (id, "alumnoId", "otrosMails") values ($1, $2, '[]'::jsonb)`, [`seg_${a}`, a]);
  await sql(`insert into public.testimonios (id, "alumnoId", "followUp", tecnologias) values ($1, $2, 'Pendiente de agendar', 'AI')`, [`tes_${a}`, a]);
  return { a, propio, otro };
}
/* La agenda de testimonio que entra con el otro mail, dentro de unos días, con Yari. */
async function agendaConOtroMail(email: string, dias = 10, caso = true) {
  const r = id("rs_cal_");
  await sql(`insert into public.resells (id, "sesionId", "fechaHora", nombre, email, closer, "casoDeExito") values ($1, $2, now() + ($3 || ' days')::interval, 'Otro Nombre', $4, 'Yari Taft', $5)`,
    [r, r.slice(3), String(dias), email, caso]);
  return r;
}
const resell = async (r: string) => (await sql(`select "alumnoId" from public.resells where id = $1`, [r]))[0];
const testimonio = async (a: string) => (await sql(`select "followUp", "fechaGrabacion", "conQuien", tecnologias from public.testimonios where "alumnoId" = $1`, [a]));

test("la agenda con un mail desconocido queda suelta, como pasó", { skip: saltear }, async () => {
  const { a, otro } = await alumno();
  const r = await agendaConOtroMail(otro);
  assert.equal((await resell(r)).alumnoId, null);
  assert.equal((await testimonio(a))[0].followUp, "Pendiente de agendar");
});

test("sumar el mail en «Otros mails» ata la agenda al alumno y su testimonio pasa a «Llamada agendada» con quien y cuándo", { skip: saltear }, async () => {
  const { a, otro } = await alumno();
  const r = await agendaConOtroMail(otro);
  await sql(`update public.seguimiento_alumnos set "otrosMails" = $1::jsonb where "alumnoId" = $2`, [JSON.stringify([otro.toUpperCase() + " "]), a]);
  assert.equal((await resell(r)).alumnoId, a);
  const t = await testimonio(a);
  assert.equal(t.length, 1, "no crea otro testimonio: usa el que ya tenía");
  assert.equal(t[0].followUp, "Llamada agendada");
  assert.equal(t[0].conQuien, "Yari");
  assert.match(String(t[0].fechaGrabacion), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(t[0].tecnologias, "AI", "lo que cargó Lili queda");
});

test("con el mail ya en «Otros mails», la agenda entra atada y el testimonio se agenda al toque", { skip: saltear }, async () => {
  const { a, otro } = await alumno();
  await sql(`update public.seguimiento_alumnos set "otrosMails" = $1::jsonb where "alumnoId" = $2`, [JSON.stringify([otro]), a]);
  const r = await agendaConOtroMail(otro);
  assert.equal((await resell(r)).alumnoId, a);
  assert.equal((await testimonio(a))[0].followUp, "Llamada agendada");
});

test("una llamada que no es de testimonio se ata pero no toca el testimonio", { skip: saltear }, async () => {
  const { a, otro } = await alumno();
  const r = await agendaConOtroMail(otro, 10, false);
  await sql(`update public.seguimiento_alumnos set "otrosMails" = $1::jsonb where "alumnoId" = $2`, [JSON.stringify([otro]), a]);
  assert.equal((await resell(r)).alumnoId, a);
  assert.equal((await testimonio(a))[0].followUp, "Pendiente de agendar");
});

test("una agenda que ya pasó se ata pero no se «agenda» en el testimonio", { skip: saltear }, async () => {
  const { a, otro } = await alumno();
  const r = await agendaConOtroMail(otro, -5);
  await sql(`update public.seguimiento_alumnos set "otrosMails" = $1::jsonb where "alumnoId" = $2`, [JSON.stringify([otro]), a]);
  assert.equal((await resell(r)).alumnoId, a);
  assert.equal((await testimonio(a))[0].followUp, "Pendiente de agendar");
});

test("no le roba la agenda a otro alumno ni a una ya atada", { skip: saltear }, async () => {
  const uno = await alumno(), dos = await alumno();
  const r = await agendaConOtroMail(uno.propio); // entra atada a «uno» por su mail principal
  assert.equal((await resell(r)).alumnoId, uno.a);
  await sql(`update public.seguimiento_alumnos set "otrosMails" = $1::jsonb where "alumnoId" = $2`, [JSON.stringify([uno.propio]), dos.a]);
  assert.equal((await resell(r)).alumnoId, uno.a);
});

test("la migración se puede volver a correr", { skip: saltear }, async () => {
  const db = await banco();
  await db.exec(leerSql("supabase/testimonio-otro-mail-17-12.sql"));
  const t = await sql(`select tgname from pg_trigger where tgname in ('seguimiento_atar_resells', 'resells_atado_a_testimonio') order by 1`);
  assert.deepEqual(t.map((x) => x.tgname), ["resells_atado_a_testimonio", "seguimiento_atar_resells"]);
});
