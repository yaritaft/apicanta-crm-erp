import test from "node:test";
import assert from "node:assert/strict";
import { decidirGrabacion, idDeShare, llamadaDe, llamadaDeLink } from "@/lib/fathom";
import { decidirBarrido, BARRIDO_VACIO, ENTRE_COMPLETOS, ENTRE_FRESCOS } from "@/lib/fathom-barrido";

/* El link de Fathom que pegan los closers es lo que ata la grabación a su llamada (26/10): 840 llamadas con link y
   la tabla de grabaciones vacía, porque sólo se atendía por el correo y la hora. */

test("el id sale del link compartido, con o sin barra final, parámetros o mayúsculas", () => {
  assert.equal(idDeShare("https://fathom.video/share/AbC_12-x"), "AbC_12-x");
  assert.equal(idDeShare("https://fathom.video/share/AbC_12-x/"), "AbC_12-x");
  assert.equal(idDeShare("  HTTPS://FATHOM.VIDEO/share/AbC_12-x?timestamp=33 "), "AbC_12-x");
  assert.equal(idDeShare("https://fathom.video/calls/610313346"), null);
  assert.equal(idDeShare("https://drive.google.com/file/d/1"), null);
  assert.equal(idDeShare(null), null);
  assert.equal(idDeShare(""), null);
});

test("la llamada que va es la que tiene pegado ese link; si hay varias, la más cercana a la grabación", () => {
  const g = { shareUrl: "https://fathom.video/share/zzz", empieza: "2026-10-20T15:00:00.000Z", grabadaDesde: null, creadoEn: undefined };
  const llamadas = [
    { id: "otra", grabacion: "https://fathom.video/share/yyy", inicia: "2026-10-20T15:00:00.000Z" },
    { id: "lejos", grabacion: "https://fathom.video/share/zzz", inicia: "2026-10-27T15:00:00.000Z" },
    { id: "cerca", grabacion: "https://fathom.video/share/zzz/", inicia: "2026-10-20T14:50:00.000Z" },
    { id: "drive", grabacion: "https://drive.google.com/file/d/zzz", inicia: "2026-10-20T15:00:00.000Z" },
  ];
  assert.equal(llamadaDeLink(g, llamadas), "cerca");
  assert.equal(llamadaDeLink({ ...g, shareUrl: "https://fathom.video/share/nada" }, llamadas), null);
  assert.equal(llamadaDeLink({ ...g, shareUrl: null }, llamadas), null);
});

test("lo atado por link se guarda como «link»; lo atado a mano no se pisa", () => {
  assert.deepEqual(decidirGrabacion(null, "cal_1", "link"), { guardar: true, sesionId: "cal_1", por: "link" });
  assert.deepEqual(decidirGrabacion(null, "cal_1"), { guardar: true, sesionId: "cal_1", por: "email-y-hora" });
  assert.deepEqual(decidirGrabacion({ sesionId: "cal_9", emparejadaPor: "a-mano" }, "cal_1", "link"), { guardar: true, sesionId: "cal_9", por: "a-mano" });
  assert.deepEqual(decidirGrabacion(null, null), { guardar: false, sesionId: null, por: null });
});

const AHORA = Date.parse("2026-10-26T12:00:00.000Z");
const hace = (ms: number) => new Date(AHORA - ms).toISOString();
const DIA = 86_400_000;

test("barrido: con uno en curso, sigue; sin links pendientes igual mira los últimos 2 días cada 10 minutos (21/12)", () => {
  assert.deepEqual(decidirBarrido({ ...BARRIDO_VACIO, cursor: "x" }, [], AHORA), { accion: "seguir" });
  assert.deepEqual(decidirBarrido(BARRIDO_VACIO, [], AHORA), { accion: "empezar", tipo: "fresco", desde: hace(2 * DIA) });
  const recien = { ...BARRIDO_VACIO, ultimoFresco: hace(5 * 60_000), ultimoCompleto: hace(3600_000) };
  assert.deepEqual(decidirBarrido(recien, [], AHORA), { accion: "nada", motivo: "esperando" });
  assert.equal(ENTRE_FRESCOS, 10 * 60_000);
});

test("barrido: la primera vez va por todo, desde el día antes de la llamada más vieja", () => {
  const d = decidirBarrido(BARRIDO_VACIO, [{ inicia: hace(100 * DIA) }, { inicia: hace(1 * DIA) }], AHORA);
  assert.equal(d.accion, "empezar");
  assert.equal(d.accion === "empezar" && d.tipo, "completo");
  assert.equal(d.accion === "empezar" && d.desde, hace(101 * DIA));
});

test("barrido: después de uno completo, lo fresco se mira cada 10 minutos y lo viejo, una vez al día", () => {
  const viejas = [{ inicia: hace(40 * DIA) }];
  const frescas = [{ inicia: hace(1 * DIA) }];
  const tras = (completoHace: number, frescoHace: number) => ({ ...BARRIDO_VACIO, ultimoCompleto: hace(completoHace), ultimoFresco: hace(frescoHace) });
  /* Recién terminó: nada. */
  assert.deepEqual(decidirBarrido(tras(60_000, 60_000), [...viejas, ...frescas], AHORA), { accion: "nada", motivo: "esperando" });
  /* Pasaron 11 minutos: sólo lo fresco, desde el día antes de la fresca más vieja. */
  const f = decidirBarrido(tras(3600_000, ENTRE_FRESCOS + 60_000), [...viejas, ...frescas], AHORA);
  assert.equal(f.accion === "empezar" && f.tipo, "fresco");
  assert.equal(f.accion === "empezar" && f.desde, hace(2 * DIA));
  /* Lo viejo que nunca apareció espera a mañana; mientras, se miran los últimos 2 días. */
  assert.deepEqual(decidirBarrido(tras(3600_000, 3600_000), viejas, AHORA), { accion: "empezar", tipo: "fresco", desde: hace(2 * DIA) });
  assert.deepEqual(decidirBarrido(tras(3600_000, 60_000), viejas, AHORA), { accion: "nada", motivo: "esperando" });
  const c = decidirBarrido(tras(ENTRE_COMPLETOS + 60_000, 3600_000), viejas, AHORA);
  assert.equal(c.accion === "empezar" && c.tipo, "completo");
});

test("barrido: «forzar» no espera a que toque", () => {
  const e = { ...BARRIDO_VACIO, ultimoCompleto: hace(60_000), ultimoFresco: hace(60_000) };
  assert.equal(decidirBarrido(e, [{ inicia: hace(40 * DIA) }], AHORA).accion, "nada");
  assert.equal(decidirBarrido(e, [{ inicia: hace(40 * DIA) }], AHORA, true).accion, "empezar");
});

test("barrido: nunca pide más de un año atrás", () => {
  const d = decidirBarrido(BARRIDO_VACIO, [{ inicia: hace(900 * DIA) }], AHORA);
  assert.equal(d.accion === "empezar" && d.desde, hace(365 * DIA));
});

/* 21/12: de las llamadas de venta, sólo se analizaban las que tenían el link pegado. Estos son los tres casos que se perdían. */
const EQUIPO = [{ nombre: "Closer Uno", email: "uno@equipo.test" }, { nombre: "Closer Dos", email: "dos@equipo.test" }];
const grab = (empieza: string, grabadoPor: string, invitados: string[]) => ({
  empieza, grabadaDesde: null, creadoEn: null, grabadoPor, grabadoPorNombre: null,
  invitados: [grabadoPor, ...invitados].map((email) => ({ email, nombre: null })),
}) as unknown as Parameters<typeof llamadaDe>[0];

test("atado: un Meet improvisado (sin invitados) va a la llamada del closer que grabó y arranca a esa hora", () => {
  const llamadas = [
    { id: "a9", email: "p1@x.test", inicia: "2026-12-10T12:00:00Z", anfitrion: "Closer Uno" },
    { id: "a10", email: "p2@x.test", inicia: "2026-12-10T13:00:00Z", anfitrion: "Closer Uno" },
    { id: "b10", email: "p3@x.test", inicia: "2026-12-10T13:00:00Z", anfitrion: "Closer Dos" },
  ];
  assert.equal(llamadaDe(grab("2026-12-10T13:13:53Z", "uno@equipo.test", []), llamadas, EQUIPO), "a10");
  assert.equal(llamadaDe(grab("2026-12-10T12:59:00Z", "dos@equipo.test", []), llamadas, EQUIPO), "b10");
  /* Una hora después del turno ya no es esa llamada (una reunión interna, por ejemplo). */
  assert.equal(llamadaDe(grab("2026-12-10T14:10:00Z", "uno@equipo.test", []), llamadas, EQUIPO), null);
  /* Grabó alguien que no es del equipo: no se adivina. */
  assert.equal(llamadaDe(grab("2026-12-10T13:01:00Z", "otro@x.test", []), llamadas, EQUIPO), null);
});

test("atado: por el mail, primero lo de menos de 4 horas y, si no hay, hasta 36 (la llamada hecha al otro día del turno)", () => {
  const llamadas = [{ id: "turno", email: "p@x.test", inicia: "2026-12-18T22:00:00Z", anfitrion: "Closer Uno" }];
  assert.equal(llamadaDe(grab("2026-12-19T15:01:01Z", "uno@equipo.test", ["p@x.test"]), llamadas, EQUIPO), "turno");
  assert.equal(llamadaDe(grab("2026-12-21T15:00:00Z", "uno@equipo.test", ["p@x.test"]), llamadas, EQUIPO), null);
  const dos = [...llamadas, { id: "reagenda", email: "p@x.test", inicia: "2026-12-19T15:00:00Z", anfitrion: "Closer Uno" }];
  assert.equal(llamadaDe(grab("2026-12-19T15:01:01Z", "uno@equipo.test", ["p@x.test"]), dos, EQUIPO), "reagenda");
});
