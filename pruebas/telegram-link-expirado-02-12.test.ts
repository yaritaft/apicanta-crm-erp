import test from "node:test";
import assert from "node:assert/strict";
import { darAccesos, levantarProhibicion } from "@/lib/accesos-servidor";
import type { Programa } from "@/lib/programas";
import { baseEnMemoria } from "./ayudas-accesos";

/* Lili (02/12): «Ayer se eliminó a alumnos de Telegram que no estaban identificados… les paso el link de accesos desde la app pero les sale
   a todos expirados». Los links estaban vivos (t.me mostraba el grupo): sacar a alguien de un supergrupo desde Telegram le deja la entrada
   PROHIBIDA, y entonces cualquier link le dice «Este enlace de invitación expiró». La app ahora le levanta esa prohibición antes de darle el link. */

const GENERAL = "-1001000000001", NOVEDADES = "-1001000000002";

/** Un Telegram de mentira por fetch (darAccesos usa el real): `miembros` = estado de cada «chat:usuario». */
async function conTelegram<T>(miembros: Record<string, string>, correr: (llamados: { metodo: string; cuerpo: Record<string, unknown> }[]) => Promise<T>): Promise<T> {
  const antes = { fetch: globalThis.fetch, t: process.env.TELEGRAM_BOT_TOKEN };
  process.env.TELEGRAM_BOT_TOKEN = "bot";
  const llamados: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  let n = 0;
  globalThis.fetch = (async (entrada: string | URL, init?: RequestInit) => {
    const metodo = String(entrada).split("/").at(-1) ?? "";
    const cuerpo = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    llamados.push({ metodo, cuerpo });
    const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { "Content-Type": "application/json" } });
    if (metodo === "getChatMember") return json({ ok: true, result: { status: miembros[`${cuerpo.chat_id}:${cuerpo.user_id}`] ?? "left" } });
    if (metodo === "createChatInviteLink") return json({ ok: true, result: { invite_link: `https://t.me/+nuevo${++n}` } });
    return json({ ok: true, result: true });
  }) as typeof fetch;
  try { return await correr(llamados); }
  finally {
    globalThis.fetch = antes.fetch;
    if (antes.t === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = antes.t;
  }
}

const programa: Programa = {
  id: "hackear-ai", nombre: "Hackear AI", productos: [], plantillaId: "", plantillaNombre: "", wisboo: [], telegram: [GENERAL, NOVEDADES], zoom: [], bonos: [], activo: true,
};
const persona = { nombre: "Saniurys Villazana", email: "alumna@ejemplo.com", telefono: "" };

test("levantarProhibicion: sólo a quien tiene la entrada prohibida, y sin sacar a nadie que esté adentro", async () => {
  const llamados: string[] = [];
  const tg = (estado: string, desbanea = true) => async (metodo: string, cuerpo: Record<string, unknown> = {}) => {
    llamados.push(`${metodo}:${String(cuerpo.only_if_banned ?? "")}`);
    if (metodo === "getChatMember") return { ok: true, result: { status: estado } };
    return desbanea ? { ok: true, result: true } : { ok: false, description: "Bad Request: not enough rights" };
  };
  assert.equal(await levantarProhibicion(GENERAL, 30, tg("kicked")), true);
  assert.deepEqual(llamados, ["getChatMember:", "unbanChatMember:true"]);
  for (const estado of ["member", "left", "administrator", "restricted"]) {
    llamados.length = 0;
    assert.equal(await levantarProhibicion(GENERAL, 30, tg(estado)), false, estado);
    assert.deepEqual(llamados, ["getChatMember:"], `${estado}: no se le toca nada`);
  }
  await assert.rejects(levantarProhibicion(GENERAL, 30, tg("kicked", false)), /no le levantó la prohibición.*not enough rights/);
});

test("darAccesos: a una cuenta conocida que sacaron a mano del grupo se le levanta la prohibición ANTES de darle el link", async () => {
  const { db, tablas } = baseEnMemoria({
    telegram_personas: [{ id: "30", usuario: null, alumnoId: "alu_m" }],
    telegram_grupos: [{ chatId: GENERAL, titulo: "General" }, { chatId: NOVEDADES, titulo: "Novedades - Mentoría" }],
  });
  await conTelegram({ [`${GENERAL}:30`]: "kicked", [`${NOVEDADES}:30`]: "left" }, async (llamados) => {
    const r = await darAccesos(db, { alumnoId: "alu_m", persona, programa, origen: "manual", quien: "liliana@ejemplo.com" });
    assert.equal(r.desbloqueados, 1);
    assert.equal(r.links.length, 2);
    const orden = llamados.filter((l) => l.metodo === "unbanChatMember" || l.metodo === "createChatInviteLink").map((l) => `${l.metodo}:${String(l.cuerpo.chat_id)}`);
    assert.deepEqual(orden, [`unbanChatMember:${GENERAL}`, `createChatInviteLink:${GENERAL}`, `createChatInviteLink:${NOVEDADES}`]);
    assert.equal(llamados.find((l) => l.metodo === "unbanChatMember")!.cuerpo.only_if_banned, true);
  });
  const general = tablas.accesos_alumno.find((f) => f.recurso === GENERAL)!;
  assert.equal(general.estado, "dado");
  assert.equal(typeof (general.externo as Record<string, unknown>).desbloqueadoEn, "string");
  assert.equal((tablas.accesos_alumno.find((f) => f.recurso === NOVEDADES)!.externo as Record<string, unknown>).desbloqueadoEn, undefined);
});

test("darAccesos otra vez: el link que ya tenía se vuelve a pasar, pero antes se le levanta la prohibición si lo sacaron a mano después", async () => {
  const { db, tablas } = baseEnMemoria({
    telegram_personas: [{ id: "30", usuario: null, alumnoId: "alu_m" }],
    accesos_alumno: [{ id: "acc_alu_m_telegram_g", alumnoId: "alu_m", plataforma: "telegram", recurso: GENERAL, recursoNombre: "General", estado: "dado", externo: { link: "https://t.me/+viejo" }, programa: "hackear-ai", origen: "manual", dadoEn: new Date(Date.now() - 864e5).toISOString() }],
  });
  await conTelegram({ [`${GENERAL}:30`]: "kicked" }, async (llamados) => {
    const r = await darAccesos(db, { alumnoId: "alu_m", persona, programa: { ...programa, telegram: [GENERAL] }, origen: "manual", quien: "liliana@ejemplo.com" });
    assert.equal(r.yaEstaban, 1);
    assert.equal(r.desbloqueados, 1);
    assert.deepEqual(r.links.map((l) => l.url), ["https://t.me/+viejo"], "el mismo link: no hace falta otro");
    assert.equal(llamados.filter((l) => l.metodo === "createChatInviteLink").length, 0);
  });
  assert.equal(typeof (tablas.accesos_alumno[0].externo as Record<string, unknown>).desbloqueadoEn, "string");
});

test("darAccesos: sin cuenta conocida no se consulta nada de más, y si nadie tiene prohibida la entrada no se desbanea a nadie", async () => {
  const { db } = baseEnMemoria({ telegram_personas: [{ id: "31", usuario: null, alumnoId: "alu_n" }] });
  await conTelegram({}, async (llamados) => {
    const r = await darAccesos(db, { alumnoId: "alu_sin", persona, programa, origen: "manual", quien: "x" });
    assert.equal(r.desbloqueados, 0);
    assert.equal(llamados.filter((l) => l.metodo === "getChatMember" || l.metodo === "unbanChatMember").length, 0);
    const r2 = await darAccesos(db, { alumnoId: "alu_n", persona, programa, origen: "manual", quien: "x" });
    assert.equal(r2.desbloqueados, 0);
    assert.equal(llamados.filter((l) => l.metodo === "unbanChatMember").length, 0);
  });
});
