import test from "node:test";
import assert from "node:assert/strict";
import { darAccesos, linksDeTelegramAlDia } from "@/lib/accesos-servidor";
import { anotarSalidaDelGrupo, linksAlDiaSiCorresponde, revisarQuienSigueEnLosGrupos } from "@/lib/telegram-identidades-servidor";
import { linkDeTelegramSirve, necesitaLinkNuevo, salioDelGrupo } from "@/lib/telegram-links";
import type { Programa } from "@/lib/programas";
import { baseEnMemoria, type Fila } from "./ayudas-accesos";

/* Lili (07/12): «dos alumnos que fueron eliminados de Telegram por no estar correctamente identificados con nombre y apellido. Ahora quieren
   volver a ingresar, pero el link del mail de bienvenida les dice que el acceso expiró».
   - David: sus links eran del 29/10 y duran 30 días. La app los seguía mostrando.
   - Ramiro: había entrado con sus links (de un solo uso: gastados) y lo sacaron. La app seguía diciendo «Está en el grupo» y no le daba otro.
   Ahora, antes de mostrar o copiar los links, la app le da uno nuevo en esos casos (y le levanta la prohibición si lo sacaron a mano). */

const GENERAL = "-1001000000001", NOVEDADES = "-1001000000002";
const AHORA = new Date("2026-12-07T21:00:00.000Z");

type Llamado = { metodo: string; cuerpo: Record<string, unknown> };
/** Un Telegram de mentira: `miembros` = estado de cada «chat:usuario» («left» si no está). `falla` = métodos que contestan error. */
function telegramFalso(miembros: Record<string, string>, falla: string[] = []) {
  const llamados: Llamado[] = [];
  let n = 0;
  const tg = async (metodo: string, cuerpo: Record<string, unknown> = {}) => {
    llamados.push({ metodo, cuerpo });
    if (falla.includes(metodo)) return { ok: false, description: "Too Many Requests" };
    if (metodo === "getChatMember") return { ok: true, result: { status: miembros[`${String(cuerpo.chat_id)}:${String(cuerpo.user_id)}`] ?? "left" } };
    if (metodo === "createChatInviteLink") return { ok: true, result: { invite_link: `https://t.me/+nuevo${++n}` } };
    return { ok: true, result: true };
  };
  return { tg, llamados, de: (m: string) => llamados.filter((l) => l.metodo === m) };
}

const acceso = (alumnoId: string, recurso: string, estado: string, externo: Fila, dadoEn: string): Fila => ({
  id: `acc_${alumnoId}_telegram_${recurso}`, alumnoId, plataforma: "telegram", recurso, recursoNombre: recurso === GENERAL ? "General" : "Novedades - Mentoría",
  estado, externo, dadoEn, programa: "hackear-ai", origen: "automatico", venceEn: null, error: null,
});
const activo = (id: string, nombre: string): Fila[] => [{ id, nombre, estado: "activo", ventaId: null }];

test("el link sirve si existe y le quedan más de 2 días; si no, hay que darle otro", () => {
  const dado = (dadoEn: string, externo: Fila = { link: "https://t.me/+x" }) => ({ estado: "dado", dadoEn, externo });
  assert.equal(linkDeTelegramSirve(dado("2026-10-29T16:13:17Z"), AHORA), false, "el de David: 39 días");
  assert.equal(linkDeTelegramSirve(dado("2026-11-17T20:43:40Z"), AHORA), true, "20 días: le quedan 10");
  assert.equal(linkDeTelegramSirve(dado("2026-11-08T22:00:00Z"), AHORA), false, "le queda 1 día: se cambia");
  assert.equal(linkDeTelegramSirve(dado("2026-10-01T00:00:00Z", { link: "https://t.me/+x", linkCreadoEn: "2026-12-06T00:00:00Z" }), AHORA), true, "manda cuándo se creó el link");
  assert.equal(necesitaLinkNuevo(dado("2026-10-29T16:13:17Z"), AHORA), "vencido");
  assert.equal(necesitaLinkNuevo({ estado: "dado", dadoEn: "2026-12-06T00:00:00Z", externo: {} }, AHORA), "sin-link");
  assert.equal(necesitaLinkNuevo({ estado: "entro", externo: { salioEn: "2026-12-02T01:59:00Z" } }, AHORA), "salio");
  assert.equal(necesitaLinkNuevo({ estado: "entro", externo: {} }, AHORA), null);
  assert.equal(necesitaLinkNuevo({ estado: "quitado", externo: { link: "https://t.me/+x" } }, AHORA), null, "lo quitado no se renueva nunca");
  assert.equal(salioDelGrupo({ estado: "quitado", externo: { salioEn: "2026-12-02T01:59:00Z" } }), false);
});

test("David: el link venció (era del 29/10) → link nuevo, se anula el viejo, y se le levanta el bloqueo si lo sacaron a mano", async () => {
  const { db, tablas } = baseEnMemoria({
    alumnos: activo("alu_d", "David Alvarado"),
    telegram_personas: [{ id: "8585", alumnoId: "alu_d" }],
    accesos_alumno: [acceso("alu_d", GENERAL, "dado", { link: "https://t.me/+viejoG" }, "2026-10-29T16:13:17.848Z")],
  });
  const { tg, de } = telegramFalso({ [`${GENERAL}:8585`]: "kicked" });
  const r = await linksDeTelegramAlDia(db, "alu_d", { tg, ahora: AHORA });
  assert.deepEqual(r.renovados, [{ recurso: GENERAL, motivo: "vencido" }]);
  assert.deepEqual(r.desbloqueados, [GENERAL]);
  assert.deepEqual(r.links, [{ recurso: GENERAL, nombre: "General", url: "https://t.me/+nuevo1" }]);
  const crear = de("createChatInviteLink")[0].cuerpo;
  assert.equal(crear.member_limit, 1);
  assert.equal(crear.name, "David Alvarado");
  assert.deepEqual(de("revokeChatInviteLink").map((l) => l.cuerpo.invite_link), ["https://t.me/+viejoG"]);
  assert.equal(de("unbanChatMember")[0].cuerpo.only_if_banned, true, "nunca saca a nadie que esté adentro");
  const f = tablas.accesos_alumno[0];
  const ex = f.externo as Fila;
  assert.equal(f.estado, "dado");
  assert.equal(ex.link, "https://t.me/+nuevo1");
  assert.equal(ex.linkCreadoEn, AHORA.toISOString());
  assert.equal(ex.renovadoPor, "vencido");
  assert.equal(f.dadoEn, "2026-10-29T16:13:17.848Z", "la fecha en que se le dio el acceso no cambia");
  assert.equal(linkDeTelegramSirve(f, AHORA), true);
});

test("Ramiro: había entrado (link de un uso, ya gastado) y lo sacaron a mano → se le levanta el bloqueo y se le da un link nuevo", async () => {
  const { db, tablas } = baseEnMemoria({
    alumnos: activo("alu_r", "Ramiro Feichubuinm"),
    telegram_personas: [{ id: "5481", alumnoId: "alu_r" }],
    accesos_alumno: [
      acceso("alu_r", GENERAL, "entro", { link: "https://t.me/+usadoG", telegramUserId: 5481, telegramUsuario: "Feanra" }, "2026-11-17T20:43:40Z"),
      acceso("alu_r", NOVEDADES, "entro", { link: "https://t.me/+usadoN", telegramUserId: 5481, telegramUsuario: "Feanra" }, "2026-11-17T20:43:40Z"),
    ],
  });
  /* De General lo sacaron (prohibido); de Novedades se fue solo. */
  const { tg, de } = telegramFalso({ [`${GENERAL}:5481`]: "kicked", [`${NOVEDADES}:5481`]: "left" });
  const r = await linksDeTelegramAlDia(db, "alu_r", { tg, ahora: AHORA });
  assert.deepEqual(r.renovados.map((x) => x.motivo), ["salio", "salio"]);
  assert.deepEqual(r.desbloqueados, [GENERAL]);
  assert.equal(de("createChatInviteLink").length, 2);
  for (const f of tablas.accesos_alumno) {
    const ex = f.externo as Fila;
    assert.equal(f.estado, "dado", "vuelve a «falta que entre» con su link nuevo");
    assert.match(String(ex.link), /^https:\/\/t\.me\/\+nuevo/);
    assert.equal(ex.telegramUserId, 5481, "se sigue sabiendo quién es: «Quitar» lo puede sacar");
    assert.equal(ex.salioEn, undefined);
  }
});

test("si está adentro, o Telegram no contesta, no se le toca nada; un link vigente que no usó se le vuelve a pasar igual", async () => {
  const { db, tablas } = baseEnMemoria({
    alumnos: activo("alu_x", "Alumna"),
    telegram_personas: [{ id: "30", alumnoId: "alu_x" }],
    accesos_alumno: [
      acceso("alu_x", GENERAL, "entro", { telegramUserId: 30 }, "2026-11-17T20:43:40Z"),
      acceso("alu_x", NOVEDADES, "dado", { link: "https://t.me/+vigente" }, "2026-12-01T10:00:00Z"),
    ],
  });
  const { tg, de } = telegramFalso({ [`${GENERAL}:30`]: "member" });
  const r = await linksDeTelegramAlDia(db, "alu_x", { tg, ahora: AHORA });
  assert.deepEqual(r.renovados, []);
  assert.deepEqual(r.links.map((l) => l.url), ["https://t.me/+vigente"]);
  assert.equal(de("createChatInviteLink").length, 0);
  assert.equal(de("revokeChatInviteLink").length, 0);
  assert.equal(tablas.accesos_alumno[1].externo && (tablas.accesos_alumno[1].externo as Fila).link, "https://t.me/+vigente");

  /* Telegram no contesta: con «entró», no se sabe si salió → no se le cambia nada. */
  const caido = telegramFalso({}, ["getChatMember"]);
  const r2 = await linksDeTelegramAlDia(db, "alu_x", { tg: caido.tg, ahora: AHORA });
  assert.deepEqual(r2.renovados, []);
  assert.equal(tablas.accesos_alumno[0].estado, "entro");
});

test("si el link nuevo no sale, el acceso queda como estaba (no se pierde el que tenía)", async () => {
  const { db, tablas } = baseEnMemoria({
    alumnos: activo("alu_d", "David"),
    telegram_personas: [{ id: "8585", alumnoId: "alu_d" }],
    accesos_alumno: [acceso("alu_d", GENERAL, "dado", { link: "https://t.me/+viejoG" }, "2026-10-29T16:13:17Z")],
  });
  const { tg, de } = telegramFalso({}, ["createChatInviteLink"]);
  const r = await linksDeTelegramAlDia(db, "alu_d", { tg, ahora: AHORA });
  assert.deepEqual(r.renovados, []);
  assert.equal(de("revokeChatInviteLink").length, 0, "el viejo no se anula si no hay uno nuevo");
  assert.equal((tablas.accesos_alumno[0].externo as Fila).link, "https://t.me/+viejoG");
});

test("a quien está de baja no se le renueva nada ni se le levanta el bloqueo", async () => {
  const { db, tablas } = baseEnMemoria({
    alumnos: [{ id: "alu_b", nombre: "De baja", estado: "baja", ventaId: null }],
    seguimiento_alumnos: [],
    telegram_personas: [{ id: "40", alumnoId: "alu_b" }],
    accesos_alumno: [acceso("alu_b", GENERAL, "entro", { telegramUserId: 40 }, "2026-10-01T00:00:00Z")],
  });
  const { tg, llamados } = telegramFalso({ [`${GENERAL}:40`]: "kicked" });
  const r = await linksAlDiaSiCorresponde(db, tg, "alu_b", AHORA);
  assert.deepEqual(r, { renovados: [], desbloqueados: [], links: [] });
  assert.equal(llamados.length, 0);
  assert.equal(tablas.accesos_alumno[0].estado, "entro");
});

test("el aviso de Telegram anota que salió del grupo (y lo borra si vuelve); sólo en el acceso de esa cuenta y ese grupo", async () => {
  const { db, tablas } = baseEnMemoria({
    accesos_alumno: [
      acceso("alu_r", GENERAL, "entro", { telegramUserId: 5481 }, "2026-11-17T20:43:40Z"),
      acceso("alu_r", NOVEDADES, "entro", { telegramUserId: 5481 }, "2026-11-17T20:43:40Z"),
      acceso("alu_otro", GENERAL, "entro", { telegramUserId: 99 }, "2026-11-17T20:43:40Z"),
    ],
  });
  assert.equal(await anotarSalidaDelGrupo(db, 5481, GENERAL, false, AHORA), 1);
  assert.equal((tablas.accesos_alumno[0].externo as Fila).salioEn, AHORA.toISOString());
  assert.equal((tablas.accesos_alumno[1].externo as Fila).salioEn, undefined, "otro grupo");
  assert.equal((tablas.accesos_alumno[2].externo as Fila).salioEn, undefined, "otra cuenta");
  assert.equal(salioDelGrupo(tablas.accesos_alumno[0]), true);
  assert.equal(await anotarSalidaDelGrupo(db, 5481, GENERAL, false, AHORA), 0, "dos veces no cambia nada");
  assert.equal(await anotarSalidaDelGrupo(db, 5481, GENERAL, true, AHORA), 1);
  assert.equal((tablas.accesos_alumno[0].externo as Fila).salioEn, undefined);
});

test("la revisión de cada hora anota a quien ya no está, empieza por lo que hace más que no se revisa y no pasa del límite", async () => {
  const { db, tablas } = baseEnMemoria({
    accesos_alumno: [
      acceso("alu_a", GENERAL, "entro", { telegramUserId: 1, revisadoEn: "2026-12-07T10:00:00.000Z" }, "2026-11-01T00:00:00Z"),
      acceso("alu_b", GENERAL, "entro", { telegramUserId: 2 }, "2026-11-01T00:00:00Z"),
      acceso("alu_c", GENERAL, "entro", { telegramUserId: 3, revisadoEn: "2026-12-06T10:00:00.000Z" }, "2026-11-01T00:00:00Z"),
      acceso("alu_d", GENERAL, "entro", {}, "2026-11-01T00:00:00Z"),
    ],
  });
  const { tg, de } = telegramFalso({ [`${GENERAL}:1`]: "member", [`${GENERAL}:2`]: "kicked", [`${GENERAL}:3`]: "member" });
  assert.equal(await revisarQuienSigueEnLosGrupos(db, tg, { limite: 2, ahora: AHORA }), 1);
  assert.deepEqual(de("getChatMember").map((l) => l.cuerpo.user_id), [2, 3], "el nunca revisado y el más viejo; sin cuenta, no se pregunta");
  assert.equal((tablas.accesos_alumno[1].externo as Fila).salioEn, AHORA.toISOString());
  assert.equal((tablas.accesos_alumno[2].externo as Fila).revisadoEn, AHORA.toISOString());
  assert.equal((tablas.accesos_alumno[0].externo as Fila).revisadoEn, "2026-12-07T10:00:00.000Z", "quedó para la próxima");
});

test("«Dar accesos» otra vez a David: el link vencido no se le vuelve a pasar, se le da uno nuevo", async () => {
  const programa: Programa = {
    id: "hackear-ai", nombre: "Hackear AI", productos: [], plantillaId: "", plantillaNombre: "", wisboo: [], telegram: [GENERAL], zoom: [], bonos: [], activo: true,
  };
  const { db, tablas } = baseEnMemoria({
    alumnos: activo("alu_d", "David Alvarado"),
    telegram_personas: [{ id: "8585", usuario: "d4veDev", alumnoId: "alu_d" }],
    telegram_grupos: [{ chatId: GENERAL, titulo: "General" }],
    accesos_alumno: [acceso("alu_d", GENERAL, "dado", { link: "https://t.me/+viejoG" }, "2026-10-29T16:13:17Z")],
  });
  const antes = { fetch: globalThis.fetch, t: process.env.TELEGRAM_BOT_TOKEN };
  process.env.TELEGRAM_BOT_TOKEN = "bot";
  globalThis.fetch = (async (entrada: string | URL) => {
    const metodo = String(entrada).split("/").at(-1);
    const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { "Content-Type": "application/json" } });
    if (metodo === "getChatMember") return json({ ok: true, result: { status: "left" } });
    if (metodo === "createChatInviteLink") return json({ ok: true, result: { invite_link: "https://t.me/+nuevoDavid" } });
    return json({ ok: true, result: true });
  }) as typeof fetch;
  try {
    const r = await darAccesos(db, { alumnoId: "alu_d", persona: { nombre: "David Alvarado", email: "d@ejemplo.com", telefono: "" }, programa, origen: "manual", quien: "liliana@ejemplo.com" });
    assert.deepEqual(r.links.map((l) => l.url), ["https://t.me/+nuevoDavid"]);
    assert.equal(r.yaEstaban, 1);
    assert.equal((tablas.accesos_alumno[0].externo as Fila).link, "https://t.me/+nuevoDavid");
  } finally {
    globalThis.fetch = antes.fetch;
    if (antes.t === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = antes.t;
  }
});
