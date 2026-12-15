import test from "node:test";
import assert from "node:assert/strict";
import { instalarFetchFalso, URL_NUBE } from "./nube-falsa";

/* ==================================================================
   ESTRÉS · el vigía del lector de WhatsApp (cron cada 10 minutos), contra una
   nube de mentira en memoria. El 14/12/2026 WhatsApp desvinculó el número del
   lector a la 01:27 y pasaron 21 horas sin que nadie se enterara. Acá se
   comprueba que: sin el secreto no hace nada; con el lector caído avisa una
   sola vez a cada dueño (y no a los demás); correr otra vez no repite; al
   volver el lector los avisos quedan leídos; y deja su constancia.
   ================================================================== */

process.env.SUPABASE_URL = URL_NUBE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "svc-vigia-wpp-falsa-0011";
process.env.CRON_SECRET = "secreto-de-prueba-del-vigia-0011";
delete process.env.RESEND_API_KEY;
delete process.env.RESEND_FROM;

const nube = instalarFetchFalso();
const { GET } = await import("@/app/api/cron/whatsapp-vigia/route");
test.after(() => nube.restaurar());

const llamar = (auth?: string) => GET(new Request("http://localhost/api/cron/whatsapp-vigia", { headers: auth ? { authorization: auth } : {} }));
const OK = () => `Bearer ${process.env.CRON_SECRET}`;
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

function sembrar(lector: Record<string, unknown> | null) {
  nube.nube.vaciar();
  nube.nube.declarar("whatsapp_lector", [["id"]]);
  nube.nube.declarar("cron_estado", [["clave"]]);
  nube.nube.tablas.set("whatsapp_lector", []);
  nube.nube.tablas.set("cron_estado", []);
  if (lector) nube.nube.filas("whatsapp_lector").push({ id: 1, ...lector });
  nube.nube.filas("usuarios_permitidos").push(
    { id: "u1", email: "juan@apicanta.com", rol: "dueno" },
    { id: "u2", email: "manuel@apicanta.com", rol: "dueno" },
    { id: "u3", email: "closer@apicanta.com", rol: "closer" },
  );
}
const caido = () => ({ ultimoLatido: hace(0.3), enLector: hace(0.3), conectado: false, estado: "esperando_qr", grupos: 89, ultimaConexion: hace(21 * 60), desde: hace(60 * 24 * 60) });
const avisos = () => nube.nube.filas("avisos").filter((a) => String(a.id).startsWith("av_wpp_lector_"));

test("sin el secreto, o con uno equivocado, no hace nada", async () => {
  sembrar(caido());
  assert.equal((await llamar()).status, 401);
  assert.equal((await llamar("Bearer equivocado")).status, 401);
  assert.equal((await llamar("Bearer undefined")).status, 401);
  assert.equal(avisos().length, 0);
});

test("lector desvinculado hace 21 horas: un aviso a cada dueño, ninguno al closer, y el mismo no se repite", async () => {
  sembrar(caido());
  const res = await llamar(OK());
  assert.equal(res.status, 200);
  const j = (await res.json()) as { estado: string; alarma: boolean; avisosNuevos: number; mails: { enviados: number } };
  assert.deepEqual([j.estado, j.alarma, j.avisosNuevos, j.mails.enviados], ["esperando-qr", true, 2, 0]);
  assert.deepEqual(avisos().map((a) => a.para).sort(), ["juan@apicanta.com", "manuel@apicanta.com"]);
  assert.ok(avisos().every((a) => a.tipo === "whatsapp-lector" && a.leidoEn == null));
  assert.match(String(avisos()[0].cuerpo), /Ajustes → WhatsApp/);
  /* La pasada siguiente (10 minutos después) no duplica. */
  const j2 = (await (await llamar(OK())).json()) as { avisosNuevos: number };
  assert.equal(j2.avisosNuevos, 0);
  assert.equal(avisos().length, 2);
});

test("si el lector se cortó hace poco no avisa todavía; si anda, tampoco", async () => {
  sembrar({ ...caido(), ultimaConexion: hace(5) });
  assert.equal(((await (await llamar(OK())).json()) as { avisosNuevos: number }).avisosNuevos, 0);
  sembrar({ ...caido(), conectado: true, estado: "conectado", ultimaConexion: hace(0.3) });
  const j = (await (await llamar(OK())).json()) as { estado: string; avisosNuevos: number };
  assert.deepEqual([j.estado, j.avisosNuevos], ["conectado", 0]);
  assert.equal(avisos().length, 0);
});

test("al volver el lector, los avisos sin leer quedan leídos (y no se toca ningún otro aviso)", async () => {
  sembrar(caido());
  await llamar(OK());
  nube.nube.filas("avisos").push({ id: "av_otro_1", para: "juan@apicanta.com", tipo: "mencion", titulo: "otro", leidoEn: null });
  nube.nube.filas("whatsapp_lector")[0] = { id: 1, ...caido(), conectado: true, estado: "conectado", ultimaConexion: hace(0.2) };
  const j = (await (await llamar(OK())).json()) as { estado: string; leidos: number };
  assert.deepEqual([j.estado, j.leidos], ["conectado", 2]);
  assert.ok(avisos().every((a) => a.leidoEn));
  assert.equal(nube.nube.filas("avisos").find((a) => a.id === "av_otro_1")!.leidoEn, null);
});

test("deja su constancia en cron_estado (una sola fila); sin lector configurado o sin las tablas no falla", async () => {
  sembrar(caido());
  await llamar(OK());
  await llamar(OK());
  const fila = nube.nube.filas("cron_estado").filter((x) => x.clave === "whatsapp-vigia");
  assert.equal(fila.length, 1);
  assert.equal(fila[0].ok, true);
  sembrar(null);
  const sinLector = await llamar(OK());
  assert.equal(sinLector.status, 200);
  assert.equal(avisos().length, 0);
  nube.nube.tablas.delete("whatsapp_lector");
  const sinTablas = await llamar(OK());
  assert.equal(sinTablas.status, 200);
  assert.equal(((await sinTablas.json()) as { sinTablas?: boolean }).sinTablas, true);
});
