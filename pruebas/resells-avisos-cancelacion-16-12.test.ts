import test, { after } from "node:test";
import assert from "node:assert/strict";
import { armarBanco, cargarPglite, ESQUEMA_MINIMO, PERMISOS_DE_ENSAYO, sqlDe, type Banco } from "./sql/arnes-pg";

/* Lili (16/12), supabase/resells-avisos-cancelacion-16-12.sql: una llamada de resell que se cancela, se reprograma o se borra le avisa
   a Customer Success, por cualquier camino (webhook, cron o la app). Casos reales:
   - Julián Rentería: canceló el 03/12 la del 07/12 con Valentín, sin motivo, y no volvió a agendar → «Se canceló».
   - Manuela Sanchez: agendó otra para el 22/12 y después canceló la del 09/12 → «reprogramó», y la nueva no hereda «No se presentó».
   - Una reprogramación de Calendly (la cancelación llega antes o después que la nueva) → un solo aviso, con los dos días. */

const Pg = await cargarPglite();
const saltear = Pg ? false : "PGlite no está en el disco (ver pruebas/sql/arnes-pg.ts)";
const abiertos: Banco[] = [];
after(async () => { for (const b of abiertos) await b.db.close(); });

const LUNES = "2099-12-07T15:00:00Z"; // lunes 07/12 a las 12:00 en Argentina
const MIERCOLES = "2099-12-09T20:00:00Z";
const MARTES = "2099-12-22T20:00:00Z";

async function banco(): Promise<Banco> {
  const db = new Pg!();
  await db.exec(ESQUEMA_MINIMO);
  await db.exec("create role anon; create role service_role");
  await db.exec(`
    alter table public.equipo add column puesto text;
    alter table public.alumnos add column nombre text, add column email text, add column estado text, add column inicio text, add column "leadId" text;
    alter table public.sesiones add column tipo text, add column titulo text, add column inicia timestamptz, add column estado text default 'agendada',
      add column email text, add column invitado text, add column "reprogramadaDe" text, add column "motivoCancelacion" text,
      add column extra jsonb not null default '{}'::jsonb;
    create table public.seguimiento_alumnos (id text primary key, "alumnoId" text not null unique, "sesionesUnoAUno" jsonb not null default '[]'::jsonb,
      "sesionesMentor" int, "actualizadoEn" timestamptz default now(), notas text not null default '');
    create table public.avisos (id text primary key, para text not null, tipo text not null default 'mencion', titulo text not null, cuerpo text, de text,
      "deEmail" text, "contactoId" text, persona text, "comentarioId" text, "leidoEn" timestamptz, "creadoEn" timestamptz not null default now());
    create table public.testimonios (id text primary key, "alumnoId" text not null, estado text not null default 'pedido', link text not null default '',
      fecha text, notas text not null default '', "creadoEn" timestamptz not null default now(), "followUp" text not null default '', "fechaGrabacion" text,
      "conQuien" text not null default '', resell text not null default '', "estadoVideo" text not null default '');
    create table public.resells (id text primary key, "sesionId" text, "fechaHora" timestamptz not null default now(), nombre text not null default '',
      email text not null default '', closer text not null default '', estado text not null default '', "cashCollect" numeric,
      "casoDeExito" boolean not null default false, cancelada boolean not null default false, origen text not null default 'calendly',
      testimonio text not null default '', "linkTestimonio" text not null default '', "linkPitch" text not null default '', grabacion text not null default '',
      "actualizadoPor" text not null default '', notas text not null default '', "alumnoId" text, "contactoId" text, "actualizadoEn" timestamptz default now());
    create table public.accesos_alumno (id text primary key, "alumnoId" text not null, estado text not null default 'pendiente');
    insert into public.equipo (id, nombre, email, activo, puesto) values
      ('eq_lili', 'Liliana Riveros', 'liliana@apicanta.com', true, 'Customer Success Manager'),
      ('eq_dante', 'Dante Barbieri', 'dante@apicanta.com', true, 'Closer');
    insert into public.usuarios_permitidos (email, nombre, rol) values
      ('liliana@apicanta.com', 'Liliana Riveros', 'equipo'), ('dante@apicanta.com', 'Dante Barbieri', 'equipo');
    insert into public.alumnos (id, nombre, email, estado, inicio, "leadId") values
      ('alu_julian', 'Julián Rentería', 'julian@x.com', 'activo', '2026-01-01', 'lea_julian'),
      ('alu_manuela', 'Manuela Sanchez', 'manuela@x.com', 'activo', '2026-01-01', 'lea_manuela');
  `);
  await db.exec(sqlDe("sesiones-1a1-y-avisos-de-resell.sql"));
  await db.exec(sqlDe("resells-grabacion-y-repetidos.sql"));
  await db.exec(sqlDe("resells-avisos-cancelacion-16-12.sql"));
  await db.exec(sqlDe("resells-avisos-cancelacion-16-12.sql")); // se puede volver a correr
  await db.exec(PERMISOS_DE_ENSAYO);
  const b = armarBanco(db);
  abiertos.push(b);
  return b;
}

type Av = { id: string; para: string; tipo: string; titulo: string; cuerpo: string; contactoId: string | null };
const avisos = (b: Banco) => b.servicio<Av>(`select id, para, tipo, titulo, cuerpo, "contactoId" from public.avisos order by "creadoEn", id`);

const agenda = (id: string, quien: "julian" | "manuela", cuando: string, closer: string, extra = "") =>
  `insert into public.resells (id, "sesionId", "fechaHora", nombre, email, closer${extra ? ", estado" : ""}) values
   ('rs_${id}', '${id}', '${cuando}', '${quien === "julian" ? "Julian Rentería" : "Manuela Sanchez"}', '${quien}@x.com', '${closer}'${extra ? `, '${extra}'` : ""})`;
const sesion = (id: string, cuando: string, extra: Record<string, unknown> = {}, reprogramadaDe?: string) =>
  `insert into public.sesiones (id, inicia, titulo, extra, "reprogramadaDe") values ('${id}', '${cuando}', 'Próximos pasos', '${JSON.stringify(extra)}', ${reprogramadaDe ? `'${reprogramadaDe}'` : "null"})`;

test("Julián: canceló sin motivo y no tiene otra → «Se canceló», con quién, cuándo, quién la canceló y que no dejó motivo", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(sesion("cal_j", LUNES));
  await b.ejecutar(agenda("cal_j", "julian", LUNES, "Valentín Abadía"));
  assert.equal((await avisos(b)).length, 0, "agendar una llamada nueva no avisa");

  // Lo que hace el webhook de Calendly: primero la llamada (con quién canceló), después la agenda.
  await b.ejecutar(`update public.sesiones set estado = 'cancelada', extra = '{"canceloElInvitado": true}' where id = 'cal_j'`);
  await b.ejecutar(`update public.resells set cancelada = true where id = 'rs_cal_j'`);
  const a = await avisos(b);
  assert.equal(a.length, 1);
  assert.deepEqual([a[0].para, a[0].tipo, a[0].contactoId], ["liliana@apicanta.com", "resell-cancelado", "lea_julian"]);
  assert.equal(a[0].titulo, "Se canceló la llamada de Julian Rentería");
  assert.match(a[0].cuerpo, /lunes 07\/12 a las 12:00 \(hora de Argentina\) con Valentín\. La canceló Julian desde Calendly y no dejó motivo\. No tiene otra llamada agendada/);

  // El cron la vuelve a traer: no se repite. Y si después vuelve a agendar, avisa el día nuevo.
  await b.ejecutar(`update public.resells set cancelada = true where id = 'rs_cal_j'`);
  await b.ejecutar(sesion("cal_j2", MARTES));
  await b.ejecutar(agenda("cal_j2", "julian", MARTES, "Valentín Abadía"));
  const d = await avisos(b);
  assert.equal(d.length, 2);
  assert.equal(d[1].titulo, "Julian Rentería volvió a agendar su llamada");
  assert.match(d[1].cuerpo, /Pasó del lunes 07\/12 a las 12:00 al martes 22\/12 a las 17:00 \(hora de Argentina\), con Valentín/);
});

test("con motivo: el motivo va en el aviso", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(sesion("cal_m", LUNES));
  await b.ejecutar(agenda("cal_m", "julian", LUNES, "Valentín"));
  await b.ejecutar(`update public.sesiones set "motivoCancelacion" = 'Ya no voy a seguir' where id = 'cal_m'`);
  await b.ejecutar(`update public.resells set cancelada = true where id = 'rs_cal_m'`);
  assert.match((await avisos(b))[0].cuerpo, /Se canceló en Calendly\. Motivo: «Ya no voy a seguir»\. No tiene otra/);
});

test("Manuela: agendó otra y después canceló la vieja → «reprogramó» (uno solo) y la nueva no hereda «No se presentó»", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(sesion("cal_v", MIERCOLES));
  await b.ejecutar(agenda("cal_v", "manuela", MIERCOLES, "Dante Barbieri", "No se presentó"));
  await b.ejecutar(sesion("cal_n", MARTES));
  await b.ejecutar(agenda("cal_n", "manuela", MARTES, "Dante Barbieri"));
  assert.equal((await avisos(b)).length, 0, "agendar otra mientras la vieja sigue viva no es novedad");

  await b.ejecutar(`update public.sesiones set estado = 'cancelada' where id = 'cal_v'`);
  await b.ejecutar(`update public.resells set cancelada = true where id = 'rs_cal_v'`);
  await b.ejecutar(`select public.unir_resells_repetidos()`);
  const a = await avisos(b);
  assert.equal(a.length, 1, "la unión (que borra la cancelada) no manda otro");
  assert.equal(a[0].tipo, "resell-reprogramado");
  assert.equal(a[0].titulo, "Manuela Sanchez reprogramó su llamada");
  assert.match(a[0].cuerpo, /Pasó del miércoles 09\/12 a las 17:00 al martes 22\/12 a las 17:00 \(hora de Argentina\), con Dante\. Sigue en pie/);

  const [n] = await b.servicio<{ estado: string; notas: string }>(`select estado, notas from public.resells where id = 'rs_cal_n'`);
  assert.equal(n.estado, "", "la del 22/12 todavía no pasó: no puede decir «No se presentó»");
  assert.match(n.notas, /Antes: No se presentó/);
});

test("reprogramación de Calendly: llegue primero la cancelación o la nueva, un solo aviso con los dos días", { skip: saltear }, async () => {
  for (const primero of ["cancelacion", "nueva"] as const) {
    const b = await banco();
    await b.ejecutar(sesion("cal_a", MIERCOLES));
    await b.ejecutar(agenda("cal_a", "manuela", MIERCOLES, "Dante"));
    const cancelar = async () => {
      await b.ejecutar(`update public.sesiones set estado = 'cancelada', "motivoCancelacion" = 'Reprogramada' where id = 'cal_a'`);
      await b.ejecutar(`update public.resells set cancelada = true where id = 'rs_cal_a'`);
    };
    const nueva = async () => {
      await b.ejecutar(sesion("cal_b", MARTES, {}, "cal_a"));
      // registrarResell: la nueva hereda y la vieja se borra.
      await b.ejecutar(agenda("cal_b", "manuela", MARTES, "Dante"));
      await b.ejecutar(`delete from public.resells where id = 'rs_cal_a'`);
    };
    if (primero === "cancelacion") { await cancelar(); await nueva(); } else { await nueva(); await cancelar(); }
    const a = await avisos(b);
    assert.equal(a.length, 1, `primero la ${primero}: ${JSON.stringify(a.map((x) => x.titulo))}`);
    assert.equal(a[0].titulo, "Manuela Sanchez reprogramó su llamada");
    assert.match(a[0].cuerpo, /Pasó del miércoles 09\/12 a las 17:00 al martes 22\/12/);
  }
});

test("borrarla en la app avisa con quién la borró; a quien la borra no le llega lo suyo", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(agenda("man_1", "julian", LUNES, "Valentín"));
  const r = await b.intentar("dante@apicanta.com", `delete from public.resells where id = 'rs_man_1'`);
  assert.ok(r.ok, JSON.stringify(r));
  const a = await avisos(b);
  assert.equal(a.length, 1);
  assert.equal(a[0].titulo, "Se borró la llamada de Julian Rentería");
  assert.match(a[0].cuerpo, /La borró Dante Barbieri en la app\./);

  await b.ejecutar(agenda("man_2", "julian", LUNES, "Valentín"));
  await b.intentar("liliana@apicanta.com", `delete from public.resells where id = 'rs_man_2'`);
  assert.equal((await avisos(b)).length, 1, "Lili borró la suya: no se avisa a sí misma");
});

test("lo viejo no avisa: una cancelación de una llamada de hace días es una corrección", { skip: saltear }, async () => {
  const b = await banco();
  await b.ejecutar(agenda("vieja", "julian", "2020-01-01T15:00:00Z", "Valentín"));
  await b.ejecutar(`update public.resells set cancelada = true where id = 'rs_vieja'`);
  await b.ejecutar(`delete from public.resells where id = 'rs_vieja'`);
  assert.equal((await avisos(b)).length, 0);
});
