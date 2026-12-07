import test, { after } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  completarTexto, cuandoEs, cuandoSale, enArgentina, esPorFechas, idDeEnvio, yaTermino, instanteDe, noSalieron, pendientesAhora, problemaDe, proximoEnvio, variablesSinValor,
  type MensajeProgramado,
} from "@/lib/telegram-programados";
import { pasadaDeProgramados } from "@/lib/telegram-programados-servidor";
import { armarBanco, cargarPglite, ESQUEMA_MINIMO, PERMISOS_DE_ENSAYO, sqlDe, type Banco } from "./sql/arnes-pg";

/* Lili (03/12): los recordatorios semanales a los grupos de Telegram salen solos a su hora; si uno no sale, avisa. */

/* El lunes 07/12/2026 a las 10:00 de Argentina = 13:00 UTC. */
const LUNES_10 = Date.parse("2026-12-07T13:00:00.000Z");
const MIN = 60_000;

const msj = (c: Partial<MensajeProgramado> = {}): MensajeProgramado => ({
  id: "tgp_lun", nombre: "Lunes: reporte", texto: "Completá el reporte: {link_reporte}", grupos: ["-100A", "-100B"], dias: [1], hora: "10:00",
  activo: true, saltear: [], orden: 1, creadoEn: "2026-12-04T15:00:00.000Z", ...c,
});

test("la hora es la de Argentina, mire quien mire", () => {
  assert.deepEqual(enArgentina(LUNES_10), { fecha: "2026-12-07", dia: 1, minutos: 600 });
  assert.deepEqual(enArgentina(Date.parse("2026-12-08T02:30:00.000Z")), { fecha: "2026-12-07", dia: 1, minutos: 23 * 60 + 30 }, "las 23:30 del lunes ya es martes en UTC");
  assert.equal(instanteDe("2026-12-07", "10:00"), LUNES_10);
});

test("sale a su hora, a cada grupo, y no antes ni pasada la ventana", () => {
  const p = [msj()];
  assert.equal(pendientesAhora(p, new Map(), LUNES_10 - MIN).length, 0, "9:59 todavía no");
  const ahora = pendientesAhora(p, new Map(), LUNES_10);
  assert.deepEqual(ahora.map((x) => x.chatId), ["-100A", "-100B"]);
  assert.equal(pendientesAhora(p, new Map(), LUNES_10 + 14 * MIN).length, 2, "si la pasada se atrasó, todavía sale");
  assert.equal(pendientesAhora(p, new Map(), LUNES_10 + 15 * MIN).length, 0, "a los 15 minutos ya no sirve");
  assert.equal(pendientesAhora(p, new Map(), LUNES_10 + 86_400_000).length, 0, "el martes no");
});

test("lo que ya salió o se está mandando no se repite; lo que falló se reintenta hasta el tope", () => {
  const p = [msj()];
  const A = idDeEnvio("tgp_lun", "2026-12-07", "10:00", "-100A"), B = idDeEnvio("tgp_lun", "2026-12-07", "10:00", "-100B");
  const env = new Map([[A, { estado: "enviado" as const, intentos: 1 }], [B, { estado: "enviando" as const, intentos: 1 }]]);
  assert.equal(pendientesAhora(p, env, LUNES_10 + MIN).length, 0);
  assert.equal(pendientesAhora(p, new Map([[A, { estado: "error" as const, intentos: 2 }]]), LUNES_10 + 2 * MIN).length, 2, "el que falló vuelve");
  assert.equal(pendientesAhora(p, new Map([[A, { estado: "error" as const, intentos: 10 }]]), LUNES_10 + 10 * MIN).length, 1, "con 10 intentos se deja");
});

test("pausado, salteado o sin grupos no sale", () => {
  assert.equal(pendientesAhora([msj({ activo: false })], new Map(), LUNES_10).length, 0);
  assert.equal(pendientesAhora([msj({ saltear: ["2026-12-07"] })], new Map(), LUNES_10).length, 0, "feriado");
  assert.equal(pendientesAhora([msj({ saltear: ["2026-12-14"] })], new Map(), LUNES_10).length, 2, "saltear otro día no lo frena hoy");
  assert.equal(pendientesAhora([msj({ grupos: [] })], new Map(), LUNES_10).length, 0);
});

test("pasada la ventana sin salir, queda para avisar; lo creado después de su hora, no", () => {
  const p = [msj()];
  assert.equal(noSalieron(p, new Map(), LUNES_10 + 10 * MIN).length, 0, "todavía está en la ventana");
  assert.equal(noSalieron(p, new Map(), LUNES_10 + 20 * MIN).length, 2);
  const A = idDeEnvio("tgp_lun", "2026-12-07", "10:00", "-100A");
  assert.equal(noSalieron(p, new Map([[A, { estado: "enviado" as const }]]), LUNES_10 + 20 * MIN).length, 1);
  assert.equal(noSalieron([msj({ creadoEn: "2026-12-07T13:30:00.000Z" })], new Map(), LUNES_10 + 40 * MIN).length, 0, "lo crearon a las 10:30");
  assert.equal(noSalieron(p, new Map(), LUNES_10 + 3 * 86_400_000).length, 0, "más de dos días atrás ya no se mira");
});

test("el próximo envío y los textos de la pantalla", () => {
  assert.equal(proximoEnvio(msj(), LUNES_10 - MIN), LUNES_10);
  assert.equal(proximoEnvio(msj(), LUNES_10), LUNES_10 + 7 * 86_400_000, "el de hoy ya salió: el lunes que viene");
  assert.equal(proximoEnvio(msj({ saltear: ["2026-12-14"] }), LUNES_10), LUNES_10 + 14 * 86_400_000, "salteando el 14");
  assert.equal(proximoEnvio(msj({ activo: false }), LUNES_10), null);
  assert.equal(cuandoSale({ dias: [2, 3, 4], hora: "17:45" }), "Martes, miércoles y jueves a las 17:45");
  assert.equal(cuandoSale({ dias: [1, 2, 3, 4, 5], hora: "09:00" }), "De lunes a viernes a las 09:00");
  assert.equal(cuandoEs(LUNES_10, LUNES_10 - 3600_000), "hoy a las 10:00");
  assert.equal(cuandoEs(LUNES_10 + 86_400_000, LUNES_10), "mañana a las 10:00");
  assert.equal(cuandoEs(LUNES_10 + 3 * 86_400_000, LUNES_10), "el jueves 10/12 a las 10:00");
});

/* Lili (07/12): las salas de Hackear AI de los miércoles 9 y 16/12 pasan al viernes 11 y 18. Mensajes que salen sólo esas fechas. */
test("un mensaje de fechas puntuales sale sólo esos días, a cada hora, y después no sale más", () => {
  const VIE_11_10 = instanteDe("2026-12-11", "10:00");
  const p = msj({ id: "tgp_vie", dias: [], fechas: ["2026-12-18", "2026-12-11"], hora: "10:00", horas: ["10:00", "17:45", "18:00"] });
  assert.ok(esPorFechas(p));
  assert.equal(pendientesAhora([p], new Map(), VIE_11_10).length, 2, "el viernes 11 a las 10, a los dos grupos");
  assert.equal(pendientesAhora([p], new Map(), instanteDe("2026-12-11", "17:45")).length, 2, "y a las 17:45");
  assert.equal(pendientesAhora([p], new Map(), instanteDe("2026-12-04", "10:00")).length, 0, "el viernes anterior, no");
  assert.equal(pendientesAhora([p], new Map(), instanteDe("2026-12-25", "10:00")).length, 0, "el viernes 25, tampoco");
  assert.equal(pendientesAhora([msj({ dias: [5], fechas: ["2026-12-11"] })], new Map(), instanteDe("2026-12-25", "10:00")).length, 0, "con fechas, los días de la semana no cuentan");
  assert.equal(proximoEnvio(p, LUNES_10), VIE_11_10);
  assert.equal(proximoEnvio(p, instanteDe("2026-12-11", "18:00")), instanteDe("2026-12-18", "10:00"));
  assert.equal(proximoEnvio(p, instanteDe("2026-12-18", "18:00")), null, "después del último, ninguno");
  assert.equal(yaTermino(p, instanteDe("2026-12-18", "18:10")), false, "todavía en la ventana del último");
  assert.equal(yaTermino(p, instanteDe("2026-12-18", "18:15")), true);
  assert.equal(yaTermino(msj(), LUNES_10 + 900 * 86_400_000), false, "los semanales nunca terminan");
  assert.equal(cuandoSale(p), "Sólo el viernes 11/12 y el viernes 18/12 a las 10:00, 17:45 y 18:00");
  assert.equal(problemaDe({ ...p, texto: "Hola" }), null, "sin días pero con fechas, se puede guardar");
  assert.match(problemaDe({ ...p, texto: "Hola", fechas: [] }) ?? "", /un día o una fecha/);
  assert.match(problemaDe({ ...p, texto: "Hola", fechas: ["11/12/2026"] }) ?? "", /fecha mal escrita/);
  const tarde = noSalieron([p], new Map(), VIE_11_10 + 20 * MIN);
  assert.deepEqual(tarde.map((x) => x.hora), ["10:00", "10:00"], "si no salió a su hora, avisa igual que los semanales");
});

test("los de todas las semanas se saltean en las fechas que se mueven y vuelven después", () => {
  const mie = msj({ id: "tgp_mie", dias: [3], saltear: ["2026-12-09", "2026-12-16"] });
  assert.equal(pendientesAhora([mie], new Map(), instanteDe("2026-12-09", "10:00")).length, 0);
  assert.equal(pendientesAhora([mie], new Map(), instanteDe("2026-12-16", "10:00")).length, 0);
  assert.equal(proximoEnvio(mie, LUNES_10), instanteDe("2026-12-23", "10:00"), "vuelve el miércoles 23");
});

test("los links se completan solos y se frena lo que no se podría completar", () => {
  const v = { link_reporte: "https://app/reporte", zoom_martes: "" };
  assert.equal(completarTexto("Reporte: {link_reporte}", v), "Reporte: https://app/reporte");
  assert.deepEqual(variablesSinValor("{link_reporte} {zoom_martes}", v), ["zoom_martes"]);
  assert.match(problemaDe({ texto: "Sala {zoom_martes}", grupos: ["x"], dias: [2], hora: "10:00" }, v) ?? "", /Falta cargar \{zoom_martes\}/);
  assert.match(problemaDe({ texto: "Hola {zoom}", grupos: ["x"], dias: [2], hora: "10:00" }) ?? "", /No conozco/);
  assert.match(problemaDe({ texto: "Hola", grupos: [], dias: [2], hora: "10:00" }) ?? "", /grupo/);
  assert.match(problemaDe({ texto: "Hola", grupos: ["x"], dias: [2], hora: "25:00" }) ?? "", /hora/);
  assert.equal(problemaDe({ texto: "Hola", grupos: ["x"], dias: [2], hora: "10:00" }), null);
});

test("varias horas: sale a cada una, una vez por hora y grupo", () => {
  const p = [msj({ horas: ["18:00", "10:00"], hora: "10:00" })];
  assert.equal(pendientesAhora(p, new Map(), LUNES_10).length, 2, "a las 10 a los dos grupos");
  const A10 = idDeEnvio("tgp_lun", "2026-12-07", "10:00", "-100A"), B10 = idDeEnvio("tgp_lun", "2026-12-07", "10:00", "-100B");
  const ya = new Map([[A10, { estado: "enviado" as const, intentos: 1 }], [B10, { estado: "enviado" as const, intentos: 1 }]]);
  assert.equal(pendientesAhora(p, ya, LUNES_10 + 8 * 60 * MIN).length, 2, "a las 18 de nuevo, aunque a las 10 ya salió");
  assert.equal(proximoEnvio(p[0], LUNES_10), LUNES_10 + 8 * 60 * MIN, "el próximo es el de las 18 del mismo día");
  assert.equal(cuandoSale({ dias: [2, 3, 4], hora: "17:45", horas: ["18:00", "17:45"] }), "Martes, miércoles y jueves a las 17:45 y 18:00");
  assert.equal(noSalieron(p, ya, LUNES_10 + 9 * 60 * MIN).length, 2, "lo de las 18 que no salió se avisa; lo de las 10 no");
  assert.match(problemaDe({ texto: "Hola", grupos: ["x"], dias: [2], hora: "", horas: [] }) ?? "", /hora/);
  assert.equal(problemaDe({ texto: "Hola", grupos: ["x"], dias: [2], hora: "10:00", horas: ["10:00", "18:00"] }), null);
});

/* ---------- La pasada entera, con una base de mentira y un Telegram de mentira ---------- */

type Fila = Record<string, unknown>;
function baseFalsa(tablas: Record<string, Fila[]>): SupabaseClient {
  const claves: Record<string, string> = { telegram_programados: "id", telegram_programados_envios: "id", avisos: "id", cron_estado: "clave" };
  const from = (t: string) => {
    const filas = (tablas[t] ??= []);
    let filtros: ((f: Fila) => boolean)[] = [];
    let op: { tipo: "select" } | { tipo: "update"; datos: Fila } = { tipo: "select" };
    let devolver = false;
    const correr = () => {
      const elegidas = filas.filter((f) => filtros.every((fn) => fn(f)));
      if (op.tipo === "update") { for (const f of elegidas) Object.assign(f, op.datos); return { data: devolver ? elegidas.map((f) => ({ ...f })) : null, error: null }; }
      return { data: elegidas.map((f) => ({ ...f })), error: null };
    };
    const q: Record<string, unknown> = {
      select: () => { if (op.tipo === "update") devolver = true; return q; },
      eq: (c: string, v: unknown) => { filtros.push((f) => f[c] === v); return q; },
      neq: (c: string, v: unknown) => { filtros.push((f) => f[c] !== v); return q; },
      gte: (c: string, v: string) => { filtros.push((f) => String(f[c]) >= v); return q; },
      in: (c: string, v: unknown[]) => { filtros.push((f) => v.includes(f[c])); return q; },
      or: () => q, order: () => q, limit: () => q,
      maybeSingle: async () => { const r = correr(); return { data: r.data?.[0] ?? null, error: null }; },
      then: (ok: (r: unknown) => unknown, mal: (e: unknown) => unknown) => Promise.resolve(correr()).then(ok, mal),
      update: (datos: Fila) => { op = { tipo: "update", datos }; filtros = []; return q; },
      insert: async (fila: Fila) => {
        if (filas.some((f) => f[claves[t]] === fila[claves[t]])) return { error: { code: "23505", message: "duplicate key" } };
        filas.push({ ...fila }); return { error: null };
      },
      upsert: async (nuevas: Fila | Fila[], o?: { ignoreDuplicates?: boolean }) => {
        for (const n of Array.isArray(nuevas) ? nuevas : [nuevas]) {
          const k = claves[t] ?? "id", ya = filas.find((f) => f[k] === n[k]);
          if (!ya) filas.push({ ...n }); else if (!o?.ignoreDuplicates) Object.assign(ya, n);
        }
        return { error: null };
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

function escenario(c: Partial<MensajeProgramado> = {}) {
  const tablas: Record<string, Fila[]> = {
    telegram_programados: [msj(c) as unknown as Fila],
    telegram_programados_envios: [],
    telegram_grupos: [{ chatId: "-100A", titulo: "Novedades" }, { chatId: "-100B", titulo: "Hackear Biz" }],
    ajustes: [{ bienvenida: { salasZoom: { martes: { link: "https://zoom/martes" } } } }],
    equipo: [{ email: "lili@x.com", activo: true }],
    usuarios_permitidos: [{ email: "dueno@x.com", rol: "dueno" }],
    avisos: [], cron_estado: [],
  };
  const mandados: Fila[] = [];
  let falla: string | null = null;
  const tg = async (_m: string, cuerpo: Record<string, unknown> = {}) => {
    if (falla) return { ok: false, description: falla };
    mandados.push(cuerpo); return { ok: true, result: { message_id: mandados.length } };
  };
  return { db: baseFalsa(tablas), tablas, mandados, tg, fallar: (m: string | null) => { falla = m; } };
}

test("la pasada manda a cada grupo una sola vez, con el link puesto, aunque corra dos veces en el mismo minuto", async () => {
  process.env.APP_URL = "https://apicanta-erp.vercel.app";
  const e = escenario();
  const r1 = await pasadaDeProgramados(e.db, LUNES_10 + 5_000, e.tg);
  const r2 = await pasadaDeProgramados(e.db, LUNES_10 + 30_000, e.tg);
  assert.equal(r1.mandados, 2);
  assert.equal(r2.mandados, 0, "la segunda pasada no repite");
  assert.deepEqual(e.mandados.map((m) => m.chat_id), ["-100A", "-100B"]);
  assert.equal(e.mandados[0].text, "Completá el reporte: https://apicanta-erp.vercel.app/reporte");
  assert.ok(e.tablas.telegram_programados_envios.every((x) => x.estado === "enviado" && x.mensajeId));
  assert.equal(e.tablas.avisos.length, 0);
});

test("si Telegram lo rechaza, reintenta cada minuto, avisa al tercero (una sola vez) y pasada la ventana queda como «no salió»", async () => {
  const e = escenario({ grupos: ["-100A"] });
  e.fallar("Forbidden: bot was kicked from the supergroup chat");
  for (let m = 0; m < 4; m++) await pasadaDeProgramados(e.db, LUNES_10 + m * MIN, e.tg);
  const envio = e.tablas.telegram_programados_envios[0];
  assert.equal(envio.estado, "error");
  assert.equal(envio.intentos, 4);
  assert.equal(e.tablas.avisos.length, 2, "un aviso a Lili y uno al dueño");
  assert.match(String(e.tablas.avisos[0].cuerpo), /Novedades.*kicked/);
  const r = await pasadaDeProgramados(e.db, LUNES_10 + 20 * MIN, e.tg);
  assert.equal(r.noSalieron, 1);
  assert.equal(envio.estado, "no_salio");
  assert.equal(e.tablas.avisos.length, 2, "no llega un segundo aviso por el mismo mensaje");
});

test("si la pasada no corrió a su hora, a la siguiente avisa que no salió y no lo manda tarde", async () => {
  const e = escenario();
  const r = await pasadaDeProgramados(e.db, LUNES_10 + 30 * MIN, e.tg);
  assert.equal(r.noSalieron, 2);
  assert.equal(e.mandados.length, 0);
  assert.equal(e.tablas.avisos.length, 2 * 2, "por cada grupo, a Lili y al dueño");
  assert.match(String(e.tablas.avisos[0].cuerpo), /no corrió/);
});

test("con un link sin cargar no manda «{zoom_jueves}» al grupo: avisa enseguida", async () => {
  const e = escenario({ texto: "Sala: {zoom_jueves}", grupos: ["-100A"] });
  await pasadaDeProgramados(e.db, LUNES_10, e.tg);
  assert.equal(e.mandados.length, 0);
  assert.match(String(e.tablas.telegram_programados_envios[0].error), /zoom_jueves/);
  assert.equal(e.tablas.avisos.length, 2);
});

/* ---------- supabase/telegram-programados.sql en un Postgres en memoria (PGlite) ---------- */

const Pg = await cargarPglite();
const saltear = Pg ? false : "PGlite no está en el disco (ver pruebas/sql/arnes-pg.ts)";
const abiertos: Banco[] = [];
after(async () => { for (const b of abiertos) await b.db.close(); });

test("el SQL corre dos veces, trae los 10 recordatorios de Lili y sólo quien edita alumnos los cambia", { skip: saltear }, async () => {
  const db = new Pg!();
  await db.exec(ESQUEMA_MINIMO);
  await db.exec("create role anon");
  await db.exec(sqlDe("tipos-cuenta.sql"));
  await db.exec(PERMISOS_DE_ENSAYO);
  await db.exec(`create table public.telegram_grupos ("chatId" text primary key, titulo text not null default '')`);
  await db.exec(sqlDe("telegram-programados.sql"));
  await db.exec(sqlDe("telegram-programados.sql"));
  const b = armarBanco(db);
  abiertos.push(b);
  await b.ejecutar(`insert into public.usuarios_permitidos (email, rol) values ('dueno@x.com', 'dueno'), ('closer@x.com', 'closer')`);
  const filas = await b.servicio<{ id: string; hora: string }>(`select id, hora from public.telegram_programados order by orden`);
  assert.equal(filas.length, 10);
  assert.deepEqual([...new Set(filas.map((f) => f.hora))].sort(), ["10:00", "17:45", "18:00"]);
  const dueno = await b.intentar("dueno@x.com", `update public.telegram_programados set texto = 'Otro' where id = 'tgp_lun_reporte'`);
  assert.ok(dueno.ok && dueno.n === 1);
  const closer = await b.intentar<{ id: string }>("closer@x.com", `select id from public.telegram_programados`);
  assert.ok(closer.ok && closer.rows.length === 0, "el closer no los ve");
  assert.equal((await b.intentar("dueno@x.com", `update public.telegram_programados set hora = '25:00' where id = 'tgp_lun_reporte'`)).ok, false);
  assert.equal((await b.intentar("dueno@x.com", `insert into public.telegram_programados_envios (id, "programadoId", fecha, "chatId", "debiaSalir", estado) values ('x', 'y', '2026-12-07', 'z', now(), 'enviado')`)).ok, false, "los envíos los escribe sólo el servidor");
  const varias = await b.intentar("dueno@x.com", `update public.telegram_programados set horas = '{18:00,10:00,10:00}' where id = 'tgp_lun_reporte'`);
  assert.ok(varias.ok);
  const [vh] = await b.servicio<{ hora: string; horas: string[] }>(`select hora, horas from public.telegram_programados where id = 'tgp_lun_reporte'`);
  assert.deepEqual([vh.hora, vh.horas], ["10:00", ["10:00", "18:00"]], "ordenadas, sin repetir, y hora = la primera");
  await b.intentar("dueno@x.com", `update public.telegram_programados set hora = '09:30' where id = 'tgp_lun_reporte'`);
  const [vieja] = await b.servicio<{ horas: string[] }>(`select horas from public.telegram_programados where id = 'tgp_lun_reporte'`);
  assert.deepEqual(vieja.horas, ["09:30"], "la app de antes cambia sólo la hora y se respeta");
  assert.equal((await b.intentar("dueno@x.com", `update public.telegram_programados set horas = '{10:00,99:00}' where id = 'tgp_lun_reporte'`)).ok, false);
  await db.exec(sqlDe("telegram-programados.sql"));
  const otra = await b.servicio<{ texto: string }>(`select texto from public.telegram_programados where id = 'tgp_lun_reporte'`);
  assert.equal(otra[0].texto, "Otro", "volver a correr el SQL no pisa lo que editó Lili");
});
