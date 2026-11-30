import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { armarBanco, cargarPglite, ESQUEMA_MINIMO, sqlDe, type Banco } from "./sql/arnes-pg";
import { EN_RESELL, estadoVisible, POR_VENIR, REPROGRAMO, SIN_CARGAR } from "@/lib/estados";
import { buscarPersonas, coincideParecido, letrasDeDiferencia } from "@/lib/texto-parecido";
import { personasQueCoinciden } from "@/lib/buscar-persona";
import { inicioDeLaHistoria } from "@/lib/inicio-historia";
import { rangoStr } from "@/components/ui/DateRangePicker";
import { navPara } from "@/components/shell/nav";
import { contactosDeIngreso } from "@/lib/seguimiento";
import { diaQueCompletoLaReserva, saleDeReserva } from "@/lib/reservas";
import { hojaDelAviso } from "@/lib/avisos";
import { esTodaviaNoListo, ESPERAS_AL_MANDAR } from "@/lib/pandadoc-servidor";
import { seReintentaSolo } from "@/lib/contratos-servidor";
import { construirSemilla } from "@/lib/seed";
import type { MiAcceso } from "@/lib/permisos";
import type { EstadoApp, Resell, Sesion } from "@/lib/types";

/* Santi, Mariano y Lili, 30/11 por WhatsApp. */

const AHORA = Date.parse("2026-11-30T15:00:00Z");
const sesion = (x: Partial<Sesion> & { id: string }): Sesion => ({
  titulo: "Llamada de Asesoramiento - Webinar - Team", tipo: "Llamada de Asesoramiento - Webinar - Team", invitado: "Jaime Checa", email: "jaime@x.com",
  inicia: "2026-11-26T13:00:00Z", duracionMin: 60, estado: "agendada", origen: "calendly", creadoEn: "2026-11-25T20:00:00Z", extra: {},
  contactoId: "con_1", leadId: "con_1", anfitrion: "Dante Barbieri", ...x,
} as Sesion);
const resell = (x: Partial<Resell> & { sesionId: string }): Resell => ({
  id: `rs_${x.sesionId}`, fechaHora: "2026-11-25T20:00:00Z", nombre: "Agustin Farias", email: "a@x.com", telefono: "", closer: "Mariano Arias", estado: "", cashCollect: null,
  casoDeExito: true, notas: "", cancelada: false, origen: "calendly", creadoEn: "2026-11-17T20:00:00Z", testimonio: "", ...x,
} as Resell);
const app = (sesiones: Sesion[], resells: Resell[] = []): EstadoApp => ({ ...construirSemilla(), sesiones, resells, ventas: [], leads: [], contactos: [] }) as EstadoApp;

/* ---------- Santi: cargada y figura «Sin cargar» o en el estado anterior ---------- */

test("una llamada de testimonio cargada en Resell no dice «Sin cargar» en la Agenda: dice lo que se cargó (Agustín Farías)", () => {
  const s = sesion({ id: "t1", tipo: "Llamada de testimonio", titulo: "Llamada de testimonio", inicia: "2026-11-25T20:00:00Z" });
  const ver = estadoVisible(app([s], [resell({ sesionId: "t1", testimonio: "Grabó", estado: "Alumno vigente" })]), s, AHORA);
  assert.equal(ver.texto, "Grabó · Alumno vigente");
  assert.equal(ver.sinCargar, false);
  assert.equal(ver.resell?.sesionId, "t1", "la Agenda sabe dónde se edita: en su fila de Resell");
});

test("la de resell sin nada cargado sigue pidiéndose, y «No se presentó» cuenta como que no vino", () => {
  const s = sesion({ id: "t2", tipo: "Llamada de Asesoramiento - Próximos pasos", titulo: "Llamada de Asesoramiento - Próximos pasos", inicia: "2026-11-26T20:00:00Z" });
  assert.equal(estadoVisible(app([s], [resell({ sesionId: "t2" })]), s, AHORA).texto, SIN_CARGAR);
  const noVino = estadoVisible(app([s], [resell({ sesionId: "t2", estado: "No se presentó" })]), s, AHORA);
  assert.equal(noVino.texto, "No se presentó");
  assert.equal(noVino.desenlace, "No se presentó");
  /* Quien no ve esa fila de Resell (el setter, o un closer con la de otro) no puede saber si se cargó: no se le dice que falta. */
  assert.equal(estadoVisible(app([s]), s, AHORA).texto, EN_RESELL);
  assert.equal(estadoVisible(app([s], [resell({ sesionId: "otra" })]), s, AHORA).texto, EN_RESELL);
  assert.equal(estadoVisible(app([s]), s, AHORA).sinCargar, false);
});

test("toda llamada con su Resell cargado deja de estar sin cargar, tenga el estado que tenga", () => {
  for (const estado of ["2da Agenda", "Upgrade a Hackear IA", "No quiere renovar, Outbording", "Seguimiento", "Garantía Extendida", "Alumno vigente", "No responde", "Renueva"]) {
    for (const testimonio of ["", "Grabó", "Se reagenda", "No quiso grabar"] as const) {
      const s = sesion({ id: "t", tipo: "Testimonio", titulo: "Testimonio", inicia: "2026-11-20T20:00:00Z" });
      const ver = estadoVisible(app([s], [resell({ sesionId: "t", estado, testimonio })]), s, AHORA);
      assert.equal(ver.sinCargar, false);
      for (const x of estado.split(", ")) assert.ok(ver.texto.includes(x), `${ver.texto} dice ${x}`);
    }
  }
});

test("la agenda que se reprogramó no queda en «Canceló»: dice «Reprogramó» y a cuál pasó, la última de la cadena (Jaime Checa)", () => {
  const a = sesion({ id: "a", estado: "cancelada", motivoCancelacion: "Reprogramada", canceladaEn: "2026-11-26T04:11:58Z" });
  const b = sesion({ id: "b", estado: "cancelada", motivoCancelacion: "Reprogramada", reprogramadaDe: "a", inicia: "2026-11-27T13:00:00Z" });
  const c = sesion({ id: "c", estado: "hecha", estadoLlamada: "Compra Full", reprogramadaDe: "b", inicia: "2026-11-28T13:00:00Z" });
  const e = app([a, b, c]);
  const ver = estadoVisible(e, a, AHORA);
  assert.equal(ver.texto, REPROGRAMO);
  assert.equal(ver.pasoA?.id, "c");
  assert.equal(ver.sinCargar, false);
  assert.equal(estadoVisible(e, b, AHORA).pasoA?.id, "c");
  assert.equal(estadoVisible(e, c, AHORA).texto, "Compra Full");
  assert.equal(estadoVisible(e, c, AHORA).pasoA, undefined);
});

test("lo cargado a mano en la que se movió se sigue viendo, y una cancelada de verdad sigue cancelada", () => {
  const a = sesion({ id: "a", estado: "cancelada", estadoLlamada: "Inasistió" });
  const b = sesion({ id: "b", reprogramadaDe: "a", inicia: "2026-12-02T13:00:00Z" });
  const ver = estadoVisible(app([a, b]), a, AHORA);
  assert.equal(ver.texto, "Inasistió");
  assert.equal(ver.pasoA?.id, "b");
  assert.equal(estadoVisible(app([a, b]), b, AHORA).desenlace, POR_VENIR);
  const sola = sesion({ id: "z", estado: "cancelada" });
  assert.notEqual(estadoVisible(app([sola]), sola, AHORA).texto, REPROGRAMO);
  /* Una cadena que se muerde la cola (datos rotos) no cuelga la pantalla. */
  const x = sesion({ id: "x", estado: "cancelada", reprogramadaDe: "y" }), y = sesion({ id: "y", estado: "cancelada", reprogramadaDe: "x" });
  assert.equal(estadoVisible(app([x, y]), x, AHORA).texto, REPROGRAMO);
});

test("la ficha lista todas las llamadas de la persona, no sólo las de venta, y la Agenda usa la misma pastilla", () => {
  const ficha = readFileSync("src/components/ficha/VistaLlamadas.tsx", "utf8");
  assert.match(ficha, /\[\.\.\.p\.sesiones\]/);
  assert.match(ficha, /Llamadas \(\{todas\.length\}\)/);
  const agenda = readFileSync("src/app/(app)/agenda/page.tsx", "utf8");
  assert.match(agenda, /<EstadoDeResell/);
  assert.match(agenda, /<PasoA/);
});

/* ---------- Mariano: buscar en toda la empresa, aunque el nombre no esté igual ---------- */

test("«solomon» encuentra a Ezequiel Salomon; las palabras al revés y el teléfono con espacios también", () => {
  const gente = [
    { n: "Ezequiel Salomon", m: "ezequiel.salomon@gmail.com", t: "+54 3489684916" },
    { n: "Fabiola Grissel Tapara Quispe", m: "ftapara@unsa.edu.pe", t: "51 983 825 222" },
    { n: "Simón Ledesma", m: "simon@x.com", t: "" },
  ];
  const buscar = (q: string) => buscarPersonas(gente, q, (g) => [g.n, g.m, g.t], (g) => [g.n, g.m]);
  assert.deepEqual(buscar("solomon"), { filas: [gente[0]], parecidos: true });
  assert.deepEqual(buscar("Salomon Ezequiel"), { filas: [gente[0]], parecidos: false });
  assert.deepEqual(buscar("+51 983825222").filas, [gente[1]]);
  assert.deepEqual(buscar("983825222"), { filas: [gente[1]], parecidos: false });
  assert.deepEqual(buscar("ftapara@unsa.edu.pe").filas, [gente[1]]);
  assert.deepEqual(buscar("tapra").filas, [gente[1]], "una letra de menos");
  assert.deepEqual(buscar("simon").filas, [gente[2]], "sin tildes, tal cual");
  assert.deepEqual(buscar("").filas.length, 3);
  assert.deepEqual(buscar("qwertyuiop"), { filas: [], parecidos: false });
  /* Un número parecido es de otra persona: no se adivina. */
  assert.deepEqual(buscar("983825223").filas, []);
  assert.equal(coincideParecido("ana", ["Eva López"]), false, "una palabra corta no se adivina");
});

test("letrasDeDiferencia: cambiar, sacar, sumar o dar vuelta dos letras", () => {
  assert.equal(letrasDeDiferencia("salomon", "solomon", 2), 1);
  assert.equal(letrasDeDiferencia("checa", "checca", 2), 1);
  assert.equal(letrasDeDiferencia("farias", "frias", 2), 1);
  assert.equal(letrasDeDiferencia("tapara", "tapraa", 2), 1, "dadas vuelta");
  assert.equal(letrasDeDiferencia("abcdef", "zzzzzz", 2), 3, "más que el tope");
});

test("quien no tiene llamadas aparece igual en el buscador, también escrito parecido, y dice quién lo lleva", () => {
  const e = construirSemilla() as EstadoApp;
  const v = e.ventas.find((x) => (x.contactoNombre ?? "").trim().split(/\s+/).some((p) => p.length >= 6))!;
  const palabra = v.contactoNombre!.split(/\s+/).find((p) => p.length >= 6)!;
  const mal = palabra.slice(0, 2) + (palabra[2] === "x" ? "z" : "x") + palabra.slice(3);
  const hallados = personasQueCoinciden(e, mal);
  assert.ok(hallados.length >= 1, `${mal} encuentra a alguien parecido a ${palabra}`);
  assert.ok(hallados.every((h) => h.parecida));
  const exactos = personasQueCoinciden(e, v.contactoNombre!);
  assert.ok(exactos.length >= 1 && !exactos[0].parecida);
  /* Las que ya están a la vista no se repiten. */
  assert.deepEqual(personasQueCoinciden(e, v.contactoNombre!, 4, new Set([exactos[0].id, v.contactoId ?? ""])).filter((h) => h.id === exactos[0].id), []);
});

test("«Máximo» arranca donde arranca la historia y el período dice de qué año es", () => {
  const e = { sesiones: [sesion({ id: "s", inicia: "2026-01-01T22:00:00Z" })], ventas: [{ fecha: "2025-08-13T15:00:00Z" }], leads: [{ creadoEn: "2025-12-20T15:00:00Z" }], contactos: [] } as unknown as EstadoApp;
  assert.equal(inicioDeLaHistoria(e), "2025-08-13");
  assert.equal(inicioDeLaHistoria({ sesiones: [], ventas: [], leads: [], contactos: [] } as unknown as EstadoApp), null);
  const anio = new Date().getFullYear();
  assert.equal(rangoStr({ preset: "max", desde: `${anio - 1}-12-20`, hasta: `${anio}-12-08` }), `20 dic ${anio - 1} – 8 dic ${anio}`);
  assert.equal(rangoStr({ preset: "custom", desde: `${anio}-01-01`, hasta: `${anio}-12-08` }), "1 ene – 8 dic");
  assert.equal(rangoStr({ preset: "custom", desde: `${anio - 1}-01-01`, hasta: `${anio - 1}-12-31` }), `1 ene – 31 dic ${anio - 1}`);
});

test("al closer con «Leads de todos» el menú le dice que el CRM es de toda la empresa; al común, lo suyo", () => {
  const areas = { crm: "editar", ventas: "editar", leads: "editar", clientes: "ver" } as unknown as MiAcceso["areas"];
  const base = { rol: "closer_ve_leads", nombre: "Mariano", soloLoSuyo: true, veTodosLosLeads: true, areas } as unknown as MiAcceso;
  const ayuda = (a: MiAcceso, href: string) => navPara(a).flatMap((g) => g.items).find((i) => i.href === href)?.ayuda ?? "";
  const crm = ayuda(base, "/crm");
  if (crm) {
    assert.match(crm, /toda la empresa/);
    assert.match(ayuda({ ...base, veTodosLosLeads: false }, "/crm"), /Todas tus llamadas/);
  }
  const src = readFileSync("src/components/crm-tabla/CrmTabla.tsx", "utf8");
  assert.match(src, /Toda la empresa/);
  assert.match(src, /etiqueta=\{buscando \? "Todo el historial"/, "buscando, el período no recorta y el botón lo dice");
});

/* ---------- Lili: la reserva que se completa ---------- */

test("quien completó la reserva lleva la bienvenida al programa aunque ya la tuviera por la reserva (Fabiola Tapara)", () => {
  const venta = { extra: { reservaCompletada: { en: "2026-11-30T16:32:07.995Z", por: "mariano@apicanta.com", valia: 190 } } };
  const completoReserva = diaQueCompletoLaReserva(venta as never);
  assert.equal(completoReserva, "2026-11-30");
  const x = { inicio: "2027-01-01", contactoInicial: "2025-12-20", contactoSemana: null, ultimoContacto: "2025-12-20" };
  assert.equal(contactosDeIngreso({ ...x }, "2026-11-30").inicial, false, "sin saberlo, no aparecía");
  assert.equal(contactosDeIngreso({ ...x, completoReserva }, "2026-11-30").inicial, true);
  assert.equal(contactosDeIngreso({ ...x, completoReserva, ultimoContacto: "2026-11-30" }, "2026-11-30").inicial, false, "contactada, sale de la lista");
  assert.equal(contactosDeIngreso({ ...x, completoReserva }, "2026-12-25").inicial, false, "a los 20 días lo toma el seguimiento");
  assert.equal(diaQueCompletoLaReserva({ extra: { reservaCompletada: { en: "2026-11-19T17:52:14Z", por: "Arreglo del 19/11" } } } as never), null);
  assert.equal(diaQueCompletoLaReserva({ extra: {} } as never), null);
});

test("con el primer pago del programa sale de «Reserva»; con otra reserva, con uno que ya venía pagando o sin estar en Reserva, no", () => {
  const e = {
    alumnos: [{ id: "a1", ventaId: "v1" }], seguimientos: [{ alumnoId: "a1", followUp: "RESERVA" }],
    cuotas: [{ id: "r", ventaId: "v1", esReserva: true }, { id: "c1", ventaId: "v1", esReserva: false }, { id: "c2", ventaId: "v1", esReserva: false }],
  } as unknown as EstadoApp;
  const c = (id: string) => e.cuotas.find((x) => x.id === id)!;
  assert.equal(saleDeReserva(e, c("c1"), [{ cuotaId: "r", monto: 190 }]), "a1");
  assert.equal(saleDeReserva(e, c("r"), [{ cuotaId: "r", monto: 190 }]), null);
  assert.equal(saleDeReserva(e, c("c1"), []), null, "sin reserva pagada no es una reserva que se completa");
  assert.equal(saleDeReserva(e, c("c2"), [{ cuotaId: "r", monto: 190 }, { cuotaId: "c1", monto: 100 }]), null);
  assert.equal(saleDeReserva({ ...e, seguimientos: [{ alumnoId: "a1", followUp: "Avanzando" }] } as unknown as EstadoApp, c("c1"), [{ cuotaId: "r", monto: 190 }]), null);
  assert.equal(hojaDelAviso("reserva-completada"), "seguimiento");
});

const Pg = await cargarPglite();
const saltear = Pg ? false : "PGlite no está en el disco (ver pruebas/sql/arnes-pg.ts)";
const abiertos: Banco[] = [];
after(async () => { for (const b of abiertos) await b.db.close(); });
async function banco(): Promise<Banco> {
  const db = new Pg!();
  await db.exec(ESQUEMA_MINIMO);
  await db.exec(`
    create role anon; create role service_role;
    alter table public.equipo add column puesto text;
    alter table public.ventas add column "contactoNombre" text, add column "productoId" text, add column extra jsonb default '{}';
    alter table public.alumnos add column nombre text, add column "leadId" text;
    alter table public.cuotas add column monto numeric, add column estado text default 'pendiente', add column "esReserva" boolean default false;
    create table public.productos (id text primary key, nombre text);
    create table if not exists public.pagos (id text primary key, "cuotaId" text);
    alter table public.pagos drop column fecha;
    alter table public.pagos add column if not exists monto numeric, add column if not exists fecha timestamptz default now(), add column if not exists "creadoEn" timestamptz default now(), add column if not exists "cargadoPor" text;
    create table if not exists public.actividad (id text primary key);
    alter table public.actividad add column if not exists entidad text, add column if not exists "entidadId" text, add column if not exists titulo text, add column if not exists accion text,
      add column if not exists detalle text, add column if not exists actor text, add column if not exists fecha timestamptz;
    create table public.avisos (id text primary key, para text not null, tipo text not null default 'mencion', titulo text not null, cuerpo text, de text,
      "deEmail" text, "contactoId" text, persona text, "comentarioId" text, "leidoEn" timestamptz, "creadoEn" timestamptz not null default now());
    create table public.seguimiento_alumnos (id text primary key, "alumnoId" text not null unique, "followUp" text, "actualizadoEn" timestamptz, "actualizadoPor" text);
    create function public.mails_de_servicio() returns setof text language sql stable security definer set search_path = public as $$ select 'liliana@apicanta.com'::text $$;
    insert into public.equipo (id, nombre, email, activo) values ('eq_mariano', 'Mariano Arias', 'mariano@apicanta.com', true);
    insert into public.productos values ('prod_down', 'Downsell');
    insert into public.ventas (id, "contactoId", "contactoNombre", "productoId", estado, extra) values
      ('v_fab', 'lead_fab', 'Fabiola Tapara', 'prod_down', 'activa', '{}'),
      ('v_nueva', 'lead_n', 'Nueva Con Reserva', 'prod_down', 'activa', '{}'),
      ('v_cris', 'lead_c', 'Cristian Lopez', 'prod_down', 'activa', '{"reservaCompletada":{"en":"2026-11-19","por":"Arreglo"}}');
    insert into public.alumnos (id, nombre, "leadId", "ventaId") values ('al_fab', 'Fabiola Tapara', 'lead_fab', 'v_fab'), ('al_n', 'Nueva Con Reserva', 'lead_n', 'v_nueva'), ('al_c', 'Cristian Lopez', 'lead_c', 'v_cris');
    insert into public.seguimiento_alumnos (id, "alumnoId", "followUp") values ('s1', 'al_fab', 'RESERVA'), ('s2', 'al_n', 'Reserva'), ('s3', 'al_c', 'Reserva');
    insert into public.cuotas (id, "ventaId", monto, estado, "esReserva") values
      ('r_fab', 'v_fab', 190, 'pagada', true), ('c_fab', 'v_fab', 350, 'pendiente', false), ('c_fab2', 'v_fab', 100, 'pendiente', false),
      ('r_n', 'v_nueva', 100, 'pagada', true), ('c_n', 'v_nueva', 400, 'pendiente', false);
    insert into public.pagos (id, "cuotaId", monto, fecha, "creadoEn") values ('p_r', 'r_fab', 190, '2025-12-20', '2025-12-20');
  `);
  await db.exec(sqlDe("reserva-completada-avisa-30-11.sql"));
  await db.exec(sqlDe("reserva-completada-avisa-30-11.sql")); // se puede volver a correr
  const b = armarBanco(db);
  abiertos.push(b);
  return b;
}
const avisos = (b: Banco) => b.servicio<{ id: string; para: string; tipo: string; titulo: string; cuerpo: string; persona: string; contactoId: string }>(`select * from public.avisos order by id`);
const followUp = async (b: Banco, id: string) => (await b.servicio<{ followUp: string }>(`select "followUp" from public.seguimiento_alumnos where "alumnoId" = '${id}'`))[0].followUp;

test("SQL: el pago que completa la reserva la saca de Reserva y le avisa a Servicio, una sola vez", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(`insert into public.pagos (id, "cuotaId", monto, "cargadoPor") values ('p1', 'c_fab', 350, 'mariano@apicanta.com')`);
  assert.equal(await followUp(b, "al_fab"), "Onboarding");
  const a = (await avisos(b)).filter((x) => x.persona === "Fabiola Tapara");
  assert.equal(a.length, 1);
  assert.equal(a[0].tipo, "reserva-completada");
  assert.equal(a[0].para, "liliana@apicanta.com");
  assert.equal(a[0].contactoId, "lead_fab");
  assert.equal(a[0].titulo, "Fabiola Tapara completó la reserva");
  assert.match(a[0].cuerpo, /Downsell · entró el pago de US\$ 350\.00 \(le faltan US\$ 100\.00\) · lo cargó Mariano Arias\. Su Follow Up pasó de Reserva a Onboarding\./);
  /* La segunda cuota ya no es «completó la reserva», y si Lili le puso otro Follow Up no se pisa. */
  await b.ejecutar(`update public.seguimiento_alumnos set "followUp" = 'Roadmap' where "alumnoId" = 'al_fab'`);
  await b.ejecutar(`insert into public.pagos (id, "cuotaId", monto, "creadoEn") values ('p2', 'c_fab2', 100, now() + interval '20 minutes')`);
  assert.equal(await followUp(b, "al_fab"), "Roadmap");
  assert.equal((await avisos(b)).filter((x) => x.persona === "Fabiola Tapara").length, 1);
});

test("SQL: la reserva y la cuota cargadas juntas no son «completó la reserva» (ya avisó la venta nueva); la reserva sola tampoco", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(`insert into public.pagos (id, "cuotaId", monto) values ('n1', 'r_n', 100), ('n2', 'c_n', 400)`);
  assert.equal(await followUp(b, "al_n"), "Reserva");
  assert.deepEqual((await avisos(b)).filter((x) => x.persona === "Nueva Con Reserva"), []);
  /* Un pago viejo de una planilla o de una venta cancelada tampoco. */
  await b.ejecutar(`insert into public.pagos (id, "cuotaId", monto, "creadoEn") values ('viejo', 'c_fab', 350, now() - interval '30 days')`);
  assert.equal(await followUp(b, "al_fab"), "RESERVA");
});

test("SQL: el que había quedado en Reserva con la reserva completada (Cristian Lopez) se arregla, con respaldo, historial y aviso", { skip: saltear }, async () => {
  const b = await banco();
  assert.equal(await followUp(b, "al_c"), "Onboarding");
  assert.equal((await b.servicio<{ n: number }>(`select count(*)::int n from respaldo.reserva_completada_3011`))[0].n, 1);
  assert.equal((await avisos(b)).filter((x) => x.persona === "Cristian Lopez").length, 1);
  assert.equal((await b.servicio<{ n: number }>(`select count(*)::int n from public.actividad where "entidadId" = 'al_c'`))[0].n, 1);
  assert.equal(await followUp(b, "al_fab"), "RESERVA", "a quien no completó no se lo toca");
});

test("SQL: si el aviso falla, el pago se guarda igual", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(`alter table public.avisos rename to avisos_x`);
  await b.ejecutar(`insert into public.pagos (id, "cuotaId", monto) values ('p_sin', 'c_fab', 350)`);
  assert.equal((await b.servicio<{ n: number }>(`select count(*)::int n from public.pagos where id = 'p_sin'`))[0].n, 1);
});

/* ---------- El contrato que PandaDoc todavía estaba armando ---------- */

test("«isn't ready for a status transition yet» se reconoce como espera, y otro 409 no", () => {
  const detalle = `{"id":"x","info_message":"The document isn't ready for a status transition yet. If you receive this error, please consider implementing a retry for this operation."}`;
  assert.equal(esTodaviaNoListo(409, detalle), true);
  assert.equal(esTodaviaNoListo(409, "Document is already completed"), false);
  assert.equal(esTodaviaNoListo(403, detalle), false);
  assert.ok(ESPERAS_AL_MANDAR.reduce((a, b) => a + b, 0) <= 40_000, "entra en el tiempo de la ruta");
});

test("mandarDocumento vuelve a probar solo mientras PandaDoc lo arma, no manda dos veces y no reintenta lo que no es pasajero", async () => {
  const { mandarDocumento } = await import("@/lib/pandadoc-servidor");
  const antes = { f: globalThis.fetch, k: process.env.PANDADOC_SANDBOX_KEY };
  process.env.PANDADOC_SANDBOX_KEY = "clave-de-prueba";
  const noListo = () => new Response(JSON.stringify({ detail: "The document isn't ready for a status transition yet." }), { status: 409 });
  const bien = (x: object) => new Response(JSON.stringify(x), { status: 200 });
  try {
    let envios = 0;
    const esperas: number[] = [];
    globalThis.fetch = (async (u: unknown) => (String(u).endsWith("/send") ? (++envios < 3 ? noListo() : bien({ status: "document.sent" })) : bien({ status: "document.draft" }))) as typeof fetch;
    await mandarDocumento("prueba", "doc1", { subject: "a", message: "b" }, async (ms) => { esperas.push(ms); });
    assert.equal(envios, 3);
    assert.deepEqual(esperas, [1500, 2500]);

    envios = 0;
    globalThis.fetch = (async (u: unknown) => (String(u).endsWith("/send") ? (envios++, noListo()) : bien({ status: "document.sent" }))) as typeof fetch;
    await mandarDocumento("prueba", "doc2", { subject: "a", message: "b" }, async () => {});
    assert.equal(envios, 1, "ya había salido: no se manda otra vez");

    envios = 0;
    globalThis.fetch = (async (u: unknown) => (String(u).endsWith("/send") ? (envios++, noListo()) : bien({ status: "document.draft" }))) as typeof fetch;
    await assert.rejects(mandarDocumento("prueba", "doc3", { subject: "a", message: "b" }, async () => {}), /todavía está armando/);
    assert.equal(envios, ESPERAS_AL_MANDAR.length + 1);

    envios = 0;
    globalThis.fetch = (async (u: unknown) => (String(u).endsWith("/send") ? (envios++, new Response(JSON.stringify({ detail: "forbidden" }), { status: 403 })) : bien({}))) as typeof fetch;
    await assert.rejects(mandarDocumento("prueba", "doc4", { subject: "a", message: "b" }, async () => {}));
    assert.equal(envios, 1);
  } finally {
    globalThis.fetch = antes.f;
    if (antes.k === undefined) delete process.env.PANDADOC_SANDBOX_KEY; else process.env.PANDADOC_SANDBOX_KEY = antes.k;
  }
});

test("el cron reintenta sólo lo pasajero, reciente, sin otro contrato después y con la venta en pie", () => {
  const c = { estado: "error", modo: "produccion", documentoId: "d", error: "PandaDoc todavía está armando el contrato. La app…", creadoEn: "2026-11-30T14:00:00Z" } as never;
  const d = { errores: 1, hayOtroDespues: false, ventaDeBaja: false };
  assert.equal(seReintentaSolo(c, d, AHORA), true);
  assert.equal(seReintentaSolo({ ...(c as object), error: "PandaDoc llegó al límite de contratos" } as never, d, AHORA), false);
  assert.equal(seReintentaSolo({ ...(c as object), documentoId: null } as never, d, AHORA), false);
  assert.equal(seReintentaSolo({ ...(c as object), modo: "prueba" } as never, d, AHORA), false);
  assert.equal(seReintentaSolo({ ...(c as object), creadoEn: "2026-11-20T14:00:00Z" } as never, d, AHORA), false);
  assert.equal(seReintentaSolo(c, { ...d, errores: 6 }, AHORA), false);
  assert.equal(seReintentaSolo(c, { ...d, hayOtroDespues: true }, AHORA), false);
  assert.equal(seReintentaSolo(c, { ...d, ventaDeBaja: true }, AHORA), false);
});
