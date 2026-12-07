import test from "node:test";
import assert from "node:assert/strict";
import { embudoDeContacto, embudoDeLead, embudoDeLlamada } from "@/lib/embudo-de-llamada";
import { Contexto } from "@/lib/kpis";
import type { Contacto, EstadoApp, Lead, Sesion } from "@/lib/types";
import { estadoDePrueba } from "./estado-liquidacion";

/* De qué embudo es cada llamada (Juan Cruz, 07/12: «sabemos de dónde vino cada llamada»).
   Los UTMs y tipos de evento son los de producción. */

const EMBUDOS = [
  { id: "emb_webinar", nombre: "Webinar", activo: true, orden: 1, esWebinar: true },
  { id: "emb_vsl_landing", nombre: "VSL Landing", activo: true, orden: 2 },
  { id: "emb_vsl_youtube", nombre: "VSL YOUTUBE", activo: true, orden: 3 },
  { id: "emb_setter", nombre: "Setter", activo: true, orden: 4 },
  { id: "emb_venta_interna", nombre: "Venta interna", activo: true, orden: 5 },
];

let n = 0;
const ses = (contactoId: string, creadoEn: string, x: Partial<Sesion> = {}): Sesion =>
  ({ id: `s${++n}`, contactoId, creadoEn, inicia: creadoEn, estado: "hecha", tipo: "Llamada de Asesoramiento - VSL - Team", origen: "calendly", ...x }) as unknown as Sesion;

const estado = (sesiones: Sesion[], extra: Partial<EstadoApp> = {}): EstadoApp =>
  ({ embudos: EMBUDOS, sesiones, ventas: [], contactos: [], leads: [], webinars: [], equipo: [], ajustes: {}, cuotas: [], pagos: [], devoluciones: [], gastos: [], comisiones: [], resells: [], ...extra }) as unknown as EstadoApp;

test("los UTMs dicen el embudo: el link del webinar, YouTube (YT o Landing-Organic con medium YT) y el setter", () => {
  const s = [
    ses("a", "2026-11-02T10:00:00Z", { canal: "webinar", tipo: "Llamada de Asesoramiento - Webinar - Team", utm: { utm_source: "Webinar", utm_medium: "07-10" } }),
    ses("b", "2026-11-02T10:00:00Z", { canal: "vsl", utm: { utm_source: "Landing-Organic", utm_medium: "YT" } }),
    ses("c", "2026-11-02T10:00:00Z", { canal: "vsl", utm: { utm_source: "YT", utm_medium: "Bio" } }),
    ses("d", "2026-11-02T10:00:00Z", { canal: "setter", tipo: "Llamada de Asesoramiento - Setter", utm: { utm_source: "setter-ia", utm_medium: "IG" } }),
  ];
  const e = estado(s);
  assert.deepEqual(s.map((x) => embudoDeLlamada(e, x)), ["emb_webinar", "emb_vsl_youtube", "emb_vsl_youtube", "emb_setter"]);
});

test("la landing de Instagram (Landing-Organic sin YT) es VSL Landing; un VSL sin UTM, con varios VSL, no se adivina", () => {
  const s = [
    ses("a", "2026-11-02T10:00:00Z", { canal: "vsl", utm: { utm_source: "Landing-Organic", utm_medium: "IG", utm_content: "link_in_bio" } }),
    ses("b", "2026-11-02T10:00:00Z", { canal: "vsl" }),
  ];
  const e = estado(s);
  assert.equal(embudoDeLlamada(e, s[0]), "emb_vsl_landing");
  assert.equal(embudoDeLlamada(e, s[1]), undefined);
});

test("la venta que salió de la llamada manda sobre sus UTMs", () => {
  const s = [ses("a", "2026-11-02T10:00:00Z", { canal: "webinar", utm: { utm_source: "Webinar", utm_medium: "07-10" } })];
  const e = estado(s, { ventas: [{ id: "v1", sesionId: s[0].id, embudoId: "emb_venta_interna", estado: "activa" }] as unknown as EstadoApp["ventas"] });
  assert.equal(embudoDeLlamada(e, s[0]), "emb_venta_interna");
});

test("«próximos pasos» y la reagenda heredan el embudo de la primera llamada; un resell o un testimonio no", () => {
  const s = [
    ses("a", "2026-11-02T10:00:00Z", { canal: "setter", tipo: "Llamada de Asesoramiento - Setter", utm: { utm_source: "setter-ia" } }),
    ses("a", "2026-11-05T10:00:00Z", { canal: "otro", tipo: "Llamada de Asesoramiento - Próximos pasos" }),
    ses("a", "2026-12-01T10:00:00Z", { canal: "otro", tipo: "Llamada de Auditoría", utm: { utm_source: "Resell" } }),
    ses("a", "2026-12-02T10:00:00Z", { canal: "otro", tipo: "Testimonio" }),
  ];
  const e = estado(s);
  assert.deepEqual(s.map((x) => embudoDeLlamada(e, x)), ["emb_setter", "emb_setter", undefined, undefined]);
});

test("la persona es del embudo de sus UTMs o, si no dicen nada, del de su primera llamada; el lead, del de su persona", () => {
  const s = [ses("c2", "2026-11-03T10:00:00Z", { canal: "vsl", utm: { utm_source: "YT", utm_medium: "Bio" } })];
  const contactos = [
    { id: "c1", creadoEn: "2026-11-01T10:00:00Z", utm: { utm_source: "setter-ia", utm_medium: "IG" } },
    { id: "c2", creadoEn: "2026-11-01T10:00:00Z" },
  ] as unknown as Contacto[];
  const leads = [{ id: "l1", contactoId: "c2" }] as unknown as Lead[];
  const e = estado(s, { contactos, leads });
  assert.equal(embudoDeContacto(e, contactos[0]), "emb_setter");
  assert.equal(embudoDeContacto(e, contactos[1]), "emb_vsl_youtube");
  assert.equal(embudoDeLead(e, leads[0]), "emb_vsl_youtube");
});

test("el Dashboard filtrado por un embudo que no es el webinar ya tiene sus llamadas (antes daba «—»)", () => {
  const s = [
    ses("a", "2026-11-02T10:00:00Z", { canal: "vsl", utm: { utm_source: "YT", utm_medium: "Bio" } }),
    ses("b", "2026-11-02T10:00:00Z", { canal: "webinar", tipo: "Llamada de Asesoramiento - Webinar - Team", utm: { utm_source: "Webinar", utm_medium: "07-10" } }),
  ];
  const e = { ...estadoDePrueba(), embudos: EMBUDOS, sesiones: s, ventas: [], contactos: [], leads: [], webinars: [] } as unknown as EstadoApp;
  const ctx = new Contexto(e, { clave: "nov", titulo: "Noviembre", desde: "2026-11-01", hasta: "2026-11-30", foto: false, filtro: { embudoId: "emb_vsl_youtube" } });
  assert.deepEqual(ctx.sesiones()?.map((x) => x.id), [s[0].id]);
});
