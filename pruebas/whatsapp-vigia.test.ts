import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cuandoPasoTexto, estadoDelLector, type LatidoLector } from "@/lib/whatsapp";
import { avisosDelLector, mailDelAviso, mailsValidos, textoDelAviso, REPETIR_AVISO_CADA_H } from "@/lib/whatsapp-vigia";

/* El caso real del 14/12/2026: WhatsApp desvinculó el número del lector a la 01:27 (hora argentina = 04:27 UTC) y a las 23:08 todavía
   nadie se había enterado. */
const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 10);
const CAIDA = Date.parse("2026-12-14T04:27:00.000Z");
const AHORA = Date.parse("2026-12-15T02:08:00.000Z"); // 23:08 del 14/12 en Argentina
const iso = (ms: number) => new Date(ms).toISOString();
const latido = (extra: Partial<LatidoLector> = {}): LatidoLector => ({
  ultimoLatido: iso(AHORA - 30_000), enLector: iso(AHORA - 30_000), conectado: false, estado: "esperando_qr", grupos: 89,
  ultimaConexion: iso(CAIDA), desde: "2026-10-09T11:56:00.000Z", ...extra,
});
const DUENOS = ["Juan@Apicanta.com ", "manuel@apicanta.com", "yari@apicanta.com", "manuel@apicanta.com", "", null];

test("la hora de un corte, siempre en Argentina y con «hoy» o «ayer»", () => {
  assert.equal(cuandoPasoTexto(iso(CAIDA), AHORA), "hoy a las 01:27");
  assert.equal(cuandoPasoTexto(iso(CAIDA), AHORA + 24 * 3_600_000), "ayer a las 01:27");
  assert.equal(cuandoPasoTexto(iso(CAIDA), AHORA + 5 * 24 * 3_600_000), "el 14/12 a las 01:27");
  /* Pasadas las 21 en Argentina el día UTC ya cambió: no tiene que correrse. */
  assert.equal(cuandoPasoTexto("2026-12-15T00:30:00.000Z", Date.parse("2026-12-15T02:00:00.000Z")), "hoy a las 21:30");
  assert.equal(cuandoPasoTexto("basura", AHORA), "");
});

test("el cartel de «esperando que lo escaneen» dice desde cuándo y quién lo arregla", () => {
  const e = estadoDelLector(latido(), AHORA);
  assert.equal(e.tipo, "esperando-qr");
  assert.equal(e.alarma, true);
  assert.match(e.detalle, /hoy a las 01:27/);
  assert.match(e.detalle, /hace 22 horas/);
  assert.match(e.detalle, /quien tenga el teléfono de ese número/);
  assert.match(e.detalle, /código QR/);
  /* La primera vinculación (nunca estuvo conectado) conserva el texto de siempre. */
  const primera = estadoDelLector(latido({ ultimaConexion: null, desde: iso(AHORA - 5 * 60_000) }), AHORA);
  assert.match(primera.detalle, /^Hay que vincular el número del lector/);
});

test("lector caído: un aviso por dueño, con mails limpios y sin repetidos", () => {
  const filas = avisosDelLector(latido(), DUENOS, AHORA, hash);
  assert.deepEqual(filas.map((f) => f.para).sort(), ["juan@apicanta.com", "manuel@apicanta.com", "yari@apicanta.com"]);
  assert.equal(new Set(filas.map((f) => f.id)).size, 3);
  for (const f of filas) {
    assert.equal(f.tipo, "whatsapp-lector");
    assert.match(f.id, /^av_wpp_lector_/);
    assert.match(f.titulo, /perdió la vinculación/);
    assert.match(f.cuerpo, /desvinculó el número del lector hoy a las 01:27/);
    assert.match(f.cuerpo, /Ajustes → WhatsApp/);
    assert.ok(f.cuerpo.length <= 400, "la campanita guarda hasta 400 caracteres");
    assert.ok(f.titulo.length <= 120);
  }
});

test("el mismo aviso no se repite en cada pasada del cron, y vuelve cada 12 horas mientras siga caído", () => {
  const a = avisosDelLector(latido(), DUENOS, AHORA, hash).map((f) => f.id);
  const diezMinutosDespues = avisosDelLector(latido({ ultimoLatido: iso(AHORA + 600_000 - 20_000) }), DUENOS, AHORA + 600_000, hash).map((f) => f.id);
  assert.deepEqual(diezMinutosDespues, a);
  const mas12h = AHORA + (REPETIR_AVISO_CADA_H + 1) * 3_600_000;
  const b = avisosDelLector(latido({ ultimoLatido: iso(mas12h - 20_000) }), DUENOS, mas12h, hash).map((f) => f.id);
  assert.equal(b.filter((x) => a.includes(x)).length, 0, "pasado el bloque de 12 h es un aviso nuevo");
  /* Otro episodio (se conectó y se volvió a caer) también es un aviso nuevo. */
  const otro = avisosDelLector(latido({ ultimaConexion: iso(CAIDA + 3_600_000) }), DUENOS, AHORA, hash).map((f) => f.id);
  assert.equal(otro.filter((x) => a.includes(x)).length, 0);
});

test("no avisa si el lector anda, si recién se cortó o si todavía no hay lector", () => {
  assert.deepEqual(avisosDelLector(null, DUENOS, AHORA, hash), []);
  assert.deepEqual(avisosDelLector(latido({ conectado: true, estado: "conectado", ultimaConexion: iso(AHORA - 30_000) }), DUENOS, AHORA, hash), []);
  /* Se cortó hace 5 minutos: puede volver solo. */
  assert.deepEqual(avisosDelLector(latido({ ultimaConexion: iso(AHORA - 5 * 60_000) }), DUENOS, AHORA, hash), []);
  assert.deepEqual(avisosDelLector(latido(), [], AHORA, hash), [], "sin dueños no hay a quién avisar");
});

test("cada tipo de caída tiene su texto", () => {
  const t = (extra: Partial<LatidoLector>) => textoDelAviso(latido(extra), AHORA)!;
  assert.match(t({ estado: "cerrado" }).titulo, /perdió la sesión/);
  assert.match(t({ estado: "reconectando" }).titulo, /no logra reconectarse/);
  const sinSenal = t({ ultimoLatido: iso(AHORA - 3 * 3_600_000) });
  assert.match(sinSenal.titulo, /no da señal hace 3 horas/);
  assert.match(sinSenal.cuerpo, /Hostinger/);
});

test("el mail lleva lo mismo que la campanita y el link a Ajustes → WhatsApp, sin HTML suelto", () => {
  const m = mailDelAviso({ titulo: "T", cuerpo: "Dice <b>algo</b> & más" }, "https://apicanta-erp.vercel.app/");
  assert.equal(m.asunto, "T");
  assert.match(m.texto, /https:\/\/apicanta-erp\.vercel\.app\/ajustes\?seccion=whatsapp/);
  assert.ok(!m.html.includes("<b>"));
  assert.match(m.html, /&lt;b&gt;/);
  assert.deepEqual(mailsValidos([" A@B.com", "a@b.com", "sin-arroba", null]), ["a@b.com"]);
});
