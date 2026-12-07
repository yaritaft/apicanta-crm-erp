import type { CanalOrigen, Contacto, EstadoApp, ID, Lead, Sesion } from "./types";
import { normalizarUtm, origenDe } from "./utms";

/* ==================================================================
   De qué embudo es cada llamada, cada persona y cada oportunidad.

   Las ventas ya guardan su embudo (lo elige la regla de lib/utms.ts y lo
   confirma quien carga). Las llamadas, los contactos y los leads no: hasta
   el 07/12 el Dashboard sólo sabía decir «vino de un webinar», y con
   cualquier otro embudo las llamadas quedaban en «—». Pero cada agenda de
   Calendly trae sus UTMs y su tipo de evento, así que se sabe (Juan Cruz,
   07/12: «sabemos de dónde vino cada llamada»).

   Una llamada es del embudo de, en este orden:
   1. la venta que salió de ella (lo que se confirmó al cargar la venta);
   2. sus UTMs, con la misma regla que las ventas (origenDe: el estándar
      de Yari y las reglas de Ajustes → UTMs);
   3. el tipo de evento de Calendly (el canal): webinar o setter dicen el
      embudo. Hay un solo evento para todos los VSL: el link de la landing
      que no es de YouTube (Landing-Organic de Instagram, «link_in_bio») es
      VSL Landing (así lo cargaron las 5 ventas de esa fuente; con medium YT
      ya es VSL YOUTUBE por el paso 2), y si hay un único embudo VSL, ése;
   4. la llamada anterior de la misma persona (una reagenda o «próximos
      pasos» siguen siendo del embudo por el que entró). Un resell, un
      testimonio o una sesión 1 a 1 no heredan: son de alguien que ya compró.
   Sin nada de eso, no tiene embudo: no cuenta para ningún filtro.

   Una persona (contacto) es del embudo de sus UTMs, o del de su primera
   llamada; una oportunidad (lead), del de su contacto.
   ================================================================== */

interface Indice {
  porSesion: Map<ID, ID | undefined>;
  porContacto: Map<ID, ID | undefined>;
}

const cache = new WeakMap<EstadoApp, Indice>();

/* Sin tipo de evento (un contacto que llegó por un formulario), la fuente del link dice el canal: setter-ia, Webinar, Landing-Organic. */
function canalDeFuente(utm?: Record<string, string>): CanalOrigen | undefined {
  const f = normalizarUtm(utm).source ?? "";
  if (/setter/i.test(f)) return "setter";
  if (/webinar/i.test(f)) return "webinar";
  if (/^landing/i.test(f)) return "vsl";
  return undefined;
}

function embudoDeCanal(e: EstadoApp, canal: CanalOrigen | undefined, utm?: Record<string, string>): ID | undefined {
  if (canal === "webinar") return e.embudos.find((x) => x.esWebinar)?.id ?? e.embudos.find((x) => /^webinar$/i.test(x.nombre))?.id;
  if (canal === "setter") return e.embudos.find((x) => /setter/i.test(x.nombre))?.id;
  if (canal === "vsl") {
    const vsl = e.embudos.filter((x) => x.activo && /vsl/i.test(x.nombre));
    const fuente = normalizarUtm(utm).source ?? "";
    if (/^landing/i.test(fuente)) return vsl.find((x) => /landing/i.test(x.nombre))?.id;
    return vsl.length === 1 ? vsl[0].id : undefined;
  }
  return undefined;
}

/* De alguien que ya es alumno: no es una agenda del embudo por el que entró. */
const noHereda = (s: Sesion) => /resell/i.test(s.utm?.utm_source ?? "") || /testimonio|1 a 1|auditor/i.test(s.tipo ?? "");

function indice(e: EstadoApp): Indice {
  const hecho = cache.get(e);
  if (hecho) return hecho;

  /* La misma UTM se repite cientos de veces (el link del webinar): se traduce una vez. El embudo no depende de la fecha. */
  const porUtm = new Map<string, ID | undefined>();
  const deUtm = (crudo: Record<string, string> | undefined, cuando: string): ID | undefined => {
    const utm = normalizarUtm(crudo);
    if (!Object.keys(utm).length) return undefined;
    const k = JSON.stringify([utm.source, utm.medium, utm.campaign, utm.content]);
    if (!porUtm.has(k)) porUtm.set(k, origenDe(e, utm, cuando)?.embudoId);
    return porUtm.get(k);
  };

  const deVenta = new Map<ID, ID>();
  for (const v of e.ventas) if (v.sesionId && v.embudoId && v.estado !== "cancelada") deVenta.set(v.sesionId, v.embudoId);

  /* 1 a 3: lo que dice cada llamada por sí sola. */
  const propio = new Map<ID, ID | undefined>();
  for (const s of e.sesiones) {
    propio.set(s.id, deVenta.get(s.id) ?? deUtm(s.utm, s.creadoEn) ?? embudoDeCanal(e, s.canal ?? canalDeFuente(s.utm), s.utm));
  }

  /* 4: la que no dice nada hereda de la anterior de la misma persona (o de la que reagendó). */
  const porSesion = new Map<ID, ID | undefined>();
  const porPersona = new Map<ID, Sesion[]>();
  for (const s of e.sesiones) {
    const k = s.contactoId ?? s.leadId ?? s.email;
    if (!k) continue;
    const xs = porPersona.get(k);
    if (xs) xs.push(s); else porPersona.set(k, [s]);
  }
  for (const xs of porPersona.values()) {
    xs.sort((a, b) => (a.creadoEn < b.creadoEn ? -1 : a.creadoEn > b.creadoEn ? 1 : 0));
    let ultimo: ID | undefined;
    for (const s of xs) {
      const hereda = !noHereda(s);
      const p = propio.get(s.id) ?? (hereda ? (s.reprogramadaDe ? propio.get(s.reprogramadaDe) : undefined) ?? ultimo : undefined);
      porSesion.set(s.id, p);
      if (p) ultimo = p;
    }
  }
  for (const s of e.sesiones) if (!porSesion.has(s.id)) porSesion.set(s.id, propio.get(s.id));

  /* La persona: sus UTMs y, si no dicen, su primera llamada con embudo. */
  const primeraLlamada = new Map<ID, ID>();
  for (const xs of porPersona.values()) {
    const c = xs[0]?.contactoId;
    const con = xs.find((s) => porSesion.get(s.id));
    if (c && con) primeraLlamada.set(c, porSesion.get(con.id)!);
  }
  const porContacto = new Map<ID, ID | undefined>();
  for (const c of e.contactos) {
    porContacto.set(c.id, deUtm(c.utm, c.creadoEn)
      ?? (c.origenCanal === "webinar" || c.origenWebinarId ? embudoDeCanal(e, "webinar") : undefined)
      ?? primeraLlamada.get(c.id)
      ?? embudoDeCanal(e, c.origenCanal ?? canalDeFuente(c.utm), c.utm));
  }

  const ix = { porSesion, porContacto };
  cache.set(e, ix);
  return ix;
}

/** El embudo de una llamada, o undefined si no deja rastro. */
export const embudoDeLlamada = (e: EstadoApp, s: Sesion): ID | undefined => indice(e).porSesion.get(s.id);

/** El embudo por el que entró una persona. */
export const embudoDeContacto = (e: EstadoApp, c: Contacto): ID | undefined => indice(e).porContacto.get(c.id);

/** El embudo de una oportunidad: el de su persona (el origen es de la persona, no del lead). */
export const embudoDeLead = (e: EstadoApp, l: Lead): ID | undefined => (l.contactoId ? indice(e).porContacto.get(l.contactoId) : undefined);
