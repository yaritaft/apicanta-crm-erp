import test, { after } from "node:test";
import assert from "node:assert/strict";
import { construirSemilla } from "@/lib/seed";
import { agendasParaMarcar, marcaVieja, origenDelSetterPorVenta, personasSinAgenda } from "@/lib/setter-agendas";
import { miPanelDe, rangoDelPanel } from "@/lib/mi-panel";
import { embudoDeLlamada } from "@/lib/embudo-de-llamada";
import { entraEnTabla, TABLAS_POR_DEFECTO } from "@/lib/crm";
import { esLlamadaDeVenta } from "@/lib/llamadas-de-venta";
import type { EstadoApp, Sesion } from "@/lib/types";
import { armarBanco, cargarPglite, ESQUEMA_MINIMO, sqlDe, type Banco } from "./sql/arnes-pg";

/* Daniel (setter), 29/12: «tengo un par de leads que he agendado manualmente por el mismo google calendar (no pasan por calendly), pero desde
   mi panel no tengo la opción de marcarlos como que tuvieron setting, a pesar de que sí aparecen los leads en el CRM». */

const TIPO = "Llamada de Asesoramiento - Reagenda del setter";
const AHORA = Date.parse("2026-12-29T20:00:00Z");
const S = (id: string, inicia: string, extra: Partial<Sesion> = {}): Sesion => ({
  id, titulo: "Llamada de Asesoramiento - Webinar - Team", tipo: "Llamada de Asesoramiento - Webinar - Team", invitado: "Ana Prueba", email: "ana@mail.com",
  inicia, duracionMin: 60, estado: "hecha", origen: "calendly", creadoEn: inicia, contactoId: "p_ana", leadId: "p_ana", anfitrion: "Dante Barbieri", extra: {}, ...extra,
} as Sesion);
const estado = (sesiones: Sesion[]): EstadoApp => {
  const b = construirSemilla() as EstadoApp;
  return { ...b, sesiones, ventas: [], alumnos: [], leads: [{ ...b.leads[0], id: "p_ana", contactoId: "p_ana", nombre: "Ana Prueba", email: "ana@mail.com" }], contactos: [{ ...b.contactos[0], id: "p_ana", nombre: "Ana Prueba", email: "ana@mail.com" }] } as EstadoApp;
};

test("buscando por nombre aparece la agenda de hace 46 días; sin buscar, siguen siendo 3 semanas", () => {
  const e = estado([S("vieja", "2026-11-13T21:00:00Z")]);
  assert.deepEqual(agendasParaMarcar(e, "eq_daniel", AHORA).map((x) => x.sesion.id), []);
  assert.deepEqual(agendasParaMarcar(e, "eq_daniel", AHORA, "prueba").map((x) => x.sesion.id), ["vieja"]);
  assert.equal(marcaVieja({ inicia: "2026-11-13T21:00:00Z" }, AHORA), true);
  assert.equal(marcaVieja({ inicia: "2026-12-10T21:00:00Z" }, AHORA), false);
});

test("si está en el CRM pero sin agenda para sumar, se dice que existe", () => {
  const e = estado([]);
  assert.deepEqual(personasSinAgenda(e, "ana pru", []).map((p) => p.nombre), ["Ana Prueba"]);
  const con = estado([S("a", "2026-12-28T15:00:00Z")]);
  assert.deepEqual(personasSinAgenda(con, "ana pru", agendasParaMarcar(con, "x", AHORA, "ana pru")), [], "la que ya está en la lista no se repite");
});

test("la llamada de Google es de venta, entra en el CRM y hereda el embudo de la anterior sin sumar al webinar", () => {
  const g = S("gcal_1", "2026-12-30T15:00:00Z", { tipo: TIPO, titulo: TIPO, origen: "google", canal: undefined, utm: undefined, estado: "agendada" });
  assert.equal(esLlamadaDeVenta(g), true);
  assert.equal(entraEnTabla(g, TABLAS_POR_DEFECTO[0]), true);
  const e = estado([S("antes", "2026-11-13T21:00:00Z", { canal: "webinar" }), g]);
  assert.ok(embudoDeLlamada(e, e.sesiones[1]));
  assert.equal(embudoDeLlamada(e, e.sesiones[1]), embudoDeLlamada(e, e.sesiones[0]));
});

test("en Mi panel, la que agendó para mañana se ve aunque el rango llegue hasta hoy; con un rango viejo, no", () => {
  const e = estado([S("manana", "2026-12-30T15:00:00Z", { setterId: "eq_daniel", origen: "google", estado: "agendada" }), S("dic", "2026-12-10T15:00:00Z", { setterId: "eq_daniel" })]);
  const m = { ...e.equipo.find((x) => x.id === "eq_daniel")!, rol: "setter" } as EstadoApp["equipo"][number];
  const ids = (d: string, h: string) => miPanelDe(e, m, rangoDelPanel(d, h, "x"), AHORA).agendasDeSetter.map((a) => a.sesion.id);
  assert.deepEqual(ids("2026-12-01", "2026-12-29"), ["manana", "dic"]);
  assert.deepEqual(ids("2026-12-01", "2026-12-15"), ["dic"]);
});

test("el origen del setter: la llamada de la que salió la venta cuenta aunque hayan pasado más de 45 días", () => {
  const s = S("vieja", "2026-11-13T21:00:00Z", { setterId: "eq_daniel", setterMarcadoEn: "2026-12-29T20:00:00Z" });
  const v = { id: "v1", setterId: "eq_daniel", contactoId: "p_ana", fecha: "2026-12-29T22:00:00Z" };
  assert.equal(origenDelSetterPorVenta({ ventas: [{ ...v, sesionId: "vieja" }], sesiones: [s] }).get("v1")?.via, "marcada");
  assert.equal(origenDelSetterPorVenta({ ventas: [v], sesiones: [s] }).get("v1")?.via, "closer");
});

/* ---------- La base ---------- */

const Pg = await cargarPglite();
const saltear = Pg ? false : "PGlite no está en el disco (ver pruebas/sql/arnes-pg.ts)";
const abiertos: Banco[] = [];
after(async () => { for (const b of abiertos) await b.db.close(); });

const EN = (dias: number, hora = 15) => { const d = new Date(Date.now() + dias * 86_400_000); d.setUTCHours(hora, 0, 0, 0); return d.toISOString(); };
const mesAR = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);

async function banco(): Promise<Banco> {
  const db = new Pg!();
  await db.exec(ESQUEMA_MINIMO);
  await db.exec("create role anon");
  await db.exec(`
    alter table public.equipo add column rol text;
    alter table public.leads add column email text, add column "actualizadoEn" timestamptz default now();
    alter table public.contactos add column email text, add column extra jsonb not null default '{}', add column "creadoEn" timestamptz default now();
    alter table public.ventas add column fecha timestamptz, add column "comisionSetter" numeric;
    alter table public.sesiones add column titulo text, add column tipo text, add column invitado text, add column email text, add column inicia timestamptz,
      add column "duracionMin" int, add column estado text default 'agendada', add column enlace text, add column origen text, add column "creadoEn" timestamptz default now(),
      add column extra jsonb not null default '{}', add column "canceladaEn" timestamptz, add column "motivoCancelacion" text;
    create table public.avisos (id text primary key, para text not null, tipo text not null, titulo text not null, cuerpo text, de text, "deEmail" text,
      "contactoId" text, persona text, "leidoEn" timestamptz, "creadoEn" timestamptz not null default now());
    create table public.liquidaciones (id text primary key, estado text, corte text);
    create table public.google_calendarios (email text primary key, cuenta text);
    create table public.google_eventos (id text primary key, calendario text, cuenta text, titulo text, descripcion text, inicio timestamptz, fin timestamptz,
      "todoElDia" boolean, organizador text, invitados jsonb, reunion text, estado text);
    create function public.mi_miembro_id() returns text language sql stable security definer as $$ select id from public.equipo where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) $$;
    create function public.solo_lo_suyo() returns boolean language sql stable as $$ select false $$;
    create function public.miembro_de_nombre(n text) returns text language sql stable as $$ select id from public.equipo where translate(lower(nombre), 'áéíóú', 'aeiou') = translate(lower(n), 'áéíóú', 'aeiou') $$;
    create function public.mes_de_cobro_cerrado(p timestamptz) returns boolean language sql stable as $$
      select exists (select 1 from public.liquidaciones where id = 'liq_' || to_char(p at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM') and estado = 'cerrada') $$;
    insert into public.equipo (id, nombre, email, rol) values ('eq_set', 'Seba Setter', 'seba@apicanta.com', 'setter'), ('eq_clo', 'Valen Closer', 'valen@apicanta.com', 'closer'),
      ('eq_dos', 'Dana Closer', 'dana@apicanta.com', 'closer');
    insert into public.usuarios_permitidos (email, rol) values ('seba@apicanta.com', 'setter'), ('valen@apicanta.com', 'closer');
    insert into public.google_calendarios values ('seba@apicanta.com', 'seba@apicanta.com'), ('valen@apicanta.com', 'valencloser@apicanta.com');
    insert into public.contactos (id, nombre, email) values ('p_ana', 'Ana Prueba', 'ana@mail.com'), ('p_leo', 'Leo Prueba', 'leo@mail.com');
    insert into public.leads (id, nombre, email, "contactoId") values ('l_ana', 'Ana Prueba', 'ana@mail.com', 'p_ana'), ('l_leo', 'Leo Prueba', 'leo@mail.com', 'p_leo');
    insert into public.sesiones (id, anfitrion, "leadId", "contactoId", tipo, invitado, email, inicia, estado, "estadoLlamada", origen, "creadoEn")
      values ('cal_ana', 'Valén Closer', 'l_ana', 'p_ana', 'Llamada de Asesoramiento - Webinar - Team', 'Ana Prueba', 'ana@mail.com', now() - interval '50 days', 'hecha', 'Seguimiento', 'calendly', now() - interval '51 days');
  `);
  await db.exec(sqlDe("setter-marca-agendas.sql"));
  await db.exec(sqlDe("comision-setter-marcada.sql"));
  await db.exec(`update public.equipo set "comisionSetterMarcada" = 0.02 where id = 'eq_set'`);
  await db.exec(sqlDe("agendas-del-setter-de-google.sql"));
  await db.exec(sqlDe("agendas-del-setter-de-google.sql"));
  await db.exec("grant usage on schema public, auth to authenticated; grant select on all tables in schema public to authenticated;");
  const b = armarBanco(db);
  abiertos.push(b);
  return b;
}

const evento = (id: string, o: { titulo?: string; mail?: string; closer?: string; inicio?: string; cuenta?: string; organizador?: string; descripcion?: string } = {}) => {
  const ini = o.inicio ?? EN(3);
  const inv = [o.closer ?? "valencloser@apicanta.com", "seba@apicanta.com", o.mail ?? "ana@mail.com"].filter(Boolean).map((email) => ({ email, nombre: "", respuesta: "aceptó" }));
  return `insert into public.google_eventos values ('p:${o.cuenta ?? "seba@apicanta.com"}:${id}', 'persona', '${o.cuenta ?? "seba@apicanta.com"}', '${o.titulo ?? "Ana Prueba HACKEAR AI - REAGENDA"}', '${o.descripcion ?? ""}',
    '${ini}', timestamptz '${ini}' + interval '1 hour', false, '${o.organizador ?? "seba@apicanta.com"}', '${JSON.stringify(inv)}', 'https://meet.google.com/x', 'confirmed')`;
};
type Fila = { id: string; estado: string; setterId: string | null; anfitrion: string; contactoId: string; inicia: string; origen: string };
const deGoogle = (b: Banco) => b.servicio<Fila>(`select * from public.sesiones where origen = 'google' order by inicia`);

test("la reagenda por Google Calendar entra sola con el closer, la persona y el setter; se mueve y se cancela con el evento", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(evento("ev1"));
  let [s] = await deGoogle(b);
  assert.equal(s.id, "gcal_ev1");
  assert.equal(s.setterId, "eq_set");
  assert.equal(s.contactoId, "p_ana");
  assert.equal(s.anfitrion, "Valén Closer", "el nombre como ya figura en la Agenda, aunque su Google tenga otro mail");
  const avisos = await b.servicio<{ para: string }>("select para from public.avisos");
  assert.deepEqual(avisos.map((a) => a.para), ["valen@apicanta.com"]);

  /* La copia del mismo evento en el calendario del closer no la duplica. */
  await b.ejecutar(evento("ev1", { cuenta: "valencloser@apicanta.com" }));
  assert.equal((await deGoogle(b)).length, 1);

  const nueva = EN(5, 18);
  await b.ejecutar(`update public.google_eventos set inicio = '${nueva}' where id = 'p:seba@apicanta.com:ev1'`);
  [s] = await deGoogle(b);
  assert.equal(new Date(s.inicia).toISOString(), nueva);
  await b.ejecutar(`update public.google_eventos set estado = 'cancelled', titulo = null, invitados = null, organizador = null where id = 'p:seba@apicanta.com:ev1'`);
  [s] = await deGoogle(b);
  assert.equal(s.estado, "cancelada");

  /* Una venta nueva de esa persona. */
  await b.ejecutar(evento("ev2", { inicio: EN(1) }));
  await b.ejecutar(`insert into public.ventas (id, "contactoId", fecha) values ('v1', 'p_ana', '${EN(1, 17)}')`);
  const [v] = await b.servicio<{ setterId: string; comisionSetter: string }>(`select * from public.ventas where id = 'v1'`);
  assert.equal(v.setterId, "eq_set");
  assert.equal(Number(v.comisionSetter), 0.02);
});

test("lo que ya cargó el closer no se toca: si el evento pasa a otro día, es otra llamada; y lo que el setter sacó no vuelve", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(evento("ev1", { inicio: EN(1) }));
  await b.ejecutar(`update public.sesiones set "estadoLlamada" = 'Inasistió', estado = 'no-show' where id = 'gcal_ev1'`);
  await b.ejecutar(`update public.google_eventos set inicio = '${EN(4)}' where id = 'p:seba@apicanta.com:ev1'`);
  const xs = await deGoogle(b);
  assert.equal(xs.length, 2);
  assert.equal(xs[0].estado, "no-show");
  assert.equal(xs[1].estado, "agendada");

  await b.intentar("seba@apicanta.com", `select public.marcar_agenda_de_setter('${xs[1].id}', false)`);
  await b.ejecutar(`update public.google_eventos set inicio = '${EN(6)}' where id = 'p:seba@apicanta.com:ev1'`);
  const otra = (await deGoogle(b)).find((x) => x.id === xs[1].id)!;
  assert.equal(otra.setterId, null);
  assert.equal(new Date(otra.inicia).toISOString(), EN(6));
});

test("no entran: Calendly, reuniones del equipo, testimonios, lo que organizó otro ni lo viejo", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(evento("a", { descripcion: "Reprogramar: https://calendly.com/x" }));
  await b.ejecutar(evento("b", { mail: "" }));
  await b.ejecutar(evento("c", { titulo: "Testimonio Ana Prueba" }));
  await b.ejecutar(evento("d", { organizador: "valencloser@apicanta.com" }));
  await b.ejecutar(evento("e", { inicio: EN(-10) }));
  await b.ejecutar(evento("f", { closer: "" }));
  assert.deepEqual(await deGoogle(b), []);
});

test("si ese día ya tiene su llamada, o la venta del día ya se cargó en otra, se marca ésa y no se duplica", { skip: saltear }, async () => {
  const b = await banco();
  /* Primero la venta: el closer la cargó en la llamada de hace 50 días. */
  const hoy = new Date().toISOString();
  await b.ejecutar(`insert into public.ventas (id, "contactoId", "sesionId", fecha) values ('v1', 'p_ana', 'cal_ana', '${hoy}')`);
  await b.ejecutar(evento("ev1", { inicio: hoy }));
  assert.deepEqual(await deGoogle(b), []);
  const [v] = await b.servicio<{ setterId: string; comisionSetter: string }>(`select * from public.ventas where id = 'v1'`);
  assert.equal(v.setterId, "eq_set");
  assert.equal(Number(v.comisionSetter), 0.02);
});

test("la venta ya liquidada no se toca; la de después del corte sí, aunque el mes figure cerrado", { skip: saltear }, async () => {
  const hoy = new Date().toISOString();
  for (const [corte, espera] of [[mesAR(hoy), null], [null, null], [mesAR(new Date(Date.now() - 86_400_000).toISOString()), "eq_set"]] as const) {
    const b = await banco();
    await b.ejecutar(`insert into public.liquidaciones values ('liq_${mesAR(hoy).slice(0, 7)}', 'cerrada', ${corte ? `'${corte}'` : "null"})`);
    await b.ejecutar(`insert into public.ventas (id, "contactoId", "sesionId", fecha) values ('v1', 'p_ana', 'cal_ana', '${hoy}')`);
    await b.intentar("seba@apicanta.com", `select public.marcar_agenda_de_setter('cal_ana', true)`);
    const [v] = await b.servicio<{ setterId: string | null }>(`select "setterId" from public.ventas where id = 'v1'`);
    assert.equal(v.setterId, espera, `corte ${corte}`);
  }
});

test("con un mail que no está en el CRM no adivina: avisa, el setter elige y el mail queda en la ficha", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(evento("ev9", { mail: "leo.otro@mail.com", titulo: "Leo Prueba Hackear AI - REAGENDA" }));
  assert.deepEqual(await deGoogle(b), []);
  assert.equal((await b.servicio<{ tipo: string }>("select tipo from public.avisos"))[0].tipo, "setter-sin-persona");

  const lista = await b.intentar<{ evento: string; nombre: string; email: string }>("seba@apicanta.com", "select * from public.agendas_de_google_sin_persona()");
  assert.ok(lista.ok && lista.rows.length === 1 && lista.rows[0].nombre === "Leo Prueba" && lista.rows[0].email === "leo.otro@mail.com");
  const ajena = await b.intentar("valen@apicanta.com", "select * from public.agendas_de_google_sin_persona()");
  assert.ok(ajena.ok && ajena.rows.length === 0, "nadie más las ve");
  assert.equal((await b.intentar("valen@apicanta.com", `select public.atar_agenda_de_google('p:seba@apicanta.com:ev9', 'p_leo')`)).ok, false);
  assert.equal((await b.intentar("seba@apicanta.com", `select public.atar_agenda_de_google('p:seba@apicanta.com:ev9', 'nadie')`)).ok, false);

  assert.equal((await b.intentar("seba@apicanta.com", `select public.atar_agenda_de_google('p:seba@apicanta.com:ev9', 'p_leo')`)).ok, true);
  const [s] = await deGoogle(b);
  assert.equal(s.contactoId, "p_leo");
  assert.equal(s.setterId, "eq_set");
  const despues = await b.intentar("seba@apicanta.com", "select * from public.agendas_de_google_sin_persona()");
  assert.ok(despues.ok && despues.rows.length === 0);

  /* La próxima con ese mail ya se reconoce. */
  await b.ejecutar(evento("ev10", { mail: "leo.otro@mail.com", titulo: "Leo Prueba REAGENDA", inicio: EN(8) }));
  assert.equal((await deGoogle(b)).length, 2);
});

test("las funciones internas no se pueden llamar desde la app", { skip: saltear }, async () => {
  const b = await banco();
  for (const f of ["persona_de_mail('ana@mail.com')", "miembro_de_mail('seba@apicanta.com')", "venta_ya_liquidada(now())"]) {
    assert.equal((await b.intentar("valen@apicanta.com", `select public.${f}`)).ok, false, f);
  }
});
