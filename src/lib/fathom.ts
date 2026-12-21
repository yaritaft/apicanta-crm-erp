/* ==================================================================
   Las grabaciones de Fathom de cada llamada (fase 4 del feedback de
   Yari): el link, el resumen, los accionables y la transcripción llegan
   solos, sin que el closer pegue nada.

   Fathom avisa por webhook cuando una reunión está lista (api/fathom/
   webhook) y lo de antes se trae por su API (api/fathom). Cada reunión se
   ata a su llamada de Calendly por el correo del invitado y la hora, como
   en Blue OS; la que no tiene llamada (personal o interna) no se guarda.
   Acá, lo que no toca la red ni la base, para poder probarlo: cómo se lee
   una reunión de Fathom, con qué llamada va y si se guarda.
   ================================================================== */

export interface InvitadoGrabacion { nombre?: string; email?: string; externo?: boolean }
export interface FraseGrabacion { quien: string; texto: string; t: string }
export interface AccionableGrabacion { texto: string; hecho: boolean; quien?: string; t?: string; link?: string }

/* Una fila de la tabla `grabaciones` (supabase/fathom.sql). */
export interface Grabacion {
  id: string;
  fuente: "fathom";
  recordingId: string;
  /* La llamada (sesiones.id) con la que va, si se encontró. */
  sesionId?: string | null;
  /* Cómo se ató: por el link que pegó el closer, por el correo y la hora, o a mano. */
  emparejadaPor?: "link" | "email-y-hora" | "a-mano" | null;
  titulo: string;
  url?: string | null;
  shareUrl?: string | null;
  empieza?: string | null;
  grabadaDesde?: string | null;
  grabadaHasta?: string | null;
  grabadoPor?: string | null;
  grabadoPorNombre?: string | null;
  invitados: InvitadoGrabacion[];
  /* En markdown, como lo arma Fathom. */
  resumen?: string | null;
  transcripcion?: FraseGrabacion[] | null;
  accionables: AccionableGrabacion[];
  idioma?: string | null;
  creadoEn?: string;
  actualizadoEn?: string;
}

const texto = (...vs: unknown[]): string | undefined => {
  for (const v of vs) {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
};
const objeto = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Una reunión de Fathom (el webhook o un item de GET /meetings) como una
    fila de `grabaciones`. null si no trae su recording_id. */
export function leerReunion(payload: unknown): Grabacion | null {
  const p = objeto(payload);
  const m = objeto(p.meeting ?? p);
  const recordingId = texto(m.recording_id, m.id, p.recording_id, p.id);
  if (!recordingId) return null;
  const grabo = objeto(m.recorded_by);
  const resumen = objeto(m.default_summary ?? p.default_summary);
  const transcripcion = lista(m.transcript ?? p.transcript).map((x) => {
    const o = objeto(x);
    return { quien: texto(objeto(o.speaker).display_name, o.speaker_name) ?? "", texto: texto(o.text) ?? "", t: texto(o.timestamp) ?? "" };
  }).filter((x) => x.texto);
  return {
    id: `fathom_${recordingId}`,
    fuente: "fathom",
    recordingId,
    titulo: texto(m.title, m.meeting_title) ?? "Reunión de Fathom",
    url: texto(m.url) ?? null,
    shareUrl: texto(m.share_url, m.url) ?? null,
    empieza: texto(m.scheduled_start_time) ?? null,
    grabadaDesde: texto(m.recording_start_time) ?? null,
    grabadaHasta: texto(m.recording_end_time) ?? null,
    grabadoPor: texto(grabo.email)?.toLowerCase() ?? null,
    grabadoPorNombre: texto(grabo.name) ?? null,
    invitados: lista(m.calendar_invitees).map((x) => {
      const o = objeto(x);
      return { nombre: texto(o.name), email: texto(o.email)?.toLowerCase(), externo: typeof o.is_external === "boolean" ? o.is_external : undefined };
    }),
    resumen: texto(resumen.markdown_formatted) ?? null,
    transcripcion: transcripcion.length ? transcripcion : null,
    accionables: lista(m.action_items).map((x) => {
      const o = objeto(x);
      return {
        texto: texto(o.description, o.text) ?? "",
        hecho: o.completed === true,
        quien: texto(objeto(o.assignee).name),
        t: texto(o.recording_timestamp),
        link: texto(o.recording_playback_url),
      };
    }).filter((a) => a.texto),
    idioma: texto(m.transcript_language) ?? null,
    creadoEn: texto(m.created_at),
  };
}

/* ---------- con qué llamada va ---------- */

/** El id de un link compartido de Fathom (fathom.video/share/<id>), o null si
    no es uno. Es lo que pegan los closers en el cierre del día: la API no
    deja pedir una grabación por ese link, pero cada reunión que devuelve
    trae su `share_url`, y con el id se encuentran. */
export function idDeShare(url: string | null | undefined): string | null {
  const m = /fathom\.video\/share\/([A-Za-z0-9_-]+)/i.exec(url ?? "");
  return m ? m[1] : null;
}

/** De las llamadas que tienen pegado el link de esta grabación, la que va:
    la más cercana en el tiempo a cuando se grabó (si la misma grabación se
    pegó en varias, por ejemplo en una reagenda). */
export function llamadaDeLink(
  g: Pick<Grabacion, "shareUrl" | "empieza" | "grabadaDesde" | "creadoEn">,
  conLink: { id: string; grabacion?: string | null; inicia: string }[],
): string | null {
  const id = idDeShare(g.shareUrl);
  if (!id) return null;
  const t = Date.parse(g.empieza ?? g.grabadaDesde ?? g.creadoEn ?? "");
  const mias = conLink.filter((l) => idDeShare(l.grabacion) === id);
  if (mias.length === 0) return null;
  const lejos = (l: { inicia: string }) => (Number.isFinite(t) && Number.isFinite(Date.parse(l.inicia)) ? Math.abs(Date.parse(l.inicia) - t) : 0);
  return [...mias].sort((a, b) => lejos(a) - lejos(b))[0].id;
}

export interface LlamadaCandidata { id: string; email?: string | null; inicia: string; anfitrion?: string | null }

/* Por el mail del invitado: primero lo que empieza a menos de 4 horas y, si no hay, hasta 36 horas (21/12: la llamada con Milton
   se hizo al otro día del turno de Calendly sin reagendarlo, y era una venta). */
const MARGEN = 4 * 3600_000;
export const MARGEN_MAIL_LEJOS = 36 * 3600_000;
/* Sin invitados (un Meet armado en el momento: Santiago graba así todas): la llamada de ese closer que arranca a esa hora. */
export const ANTES_DEL_TURNO = 15 * 60_000;
export const DESPUES_DEL_TURNO = 45 * 60_000;
const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const corto = (s: string) => sinTildes(s).split(/\s+/).slice(0, 2).join(" ");

/** La llamada de Calendly de una grabación:
    - por el correo del invitado (sin contar los del equipo): la que empieza a menos de 4 horas o, si no hay, a menos de 36; si hay
      más de una, la del closer que grabó y, si no, la más cercana en el tiempo;
    - si la grabación no tiene invitados de afuera (Meet improvisado), la llamada del closer que grabó cuyo turno arranca entre 15
      minutos después y 45 minutos antes de que empiece la grabación. */
export function llamadaDe(
  g: Pick<Grabacion, "empieza" | "grabadaDesde" | "creadoEn" | "invitados" | "grabadoPor" | "grabadoPorNombre">,
  llamadas: LlamadaCandidata[],
  equipo: { nombre: string; email?: string | null }[],
): string | null {
  const t = Date.parse(g.empieza ?? g.grabadaDesde ?? g.creadoEn ?? "");
  if (!Number.isFinite(t)) return null;
  const internos = new Set(equipo.map((m) => (m.email ?? "").trim().toLowerCase()).filter(Boolean));
  if (g.grabadoPor) internos.add(g.grabadoPor.toLowerCase());
  const externos = new Set(g.invitados.map((i) => i.email?.toLowerCase() ?? "").filter((x) => x && !internos.has(x)));
  const quienGrabo = equipo.find((m) => g.grabadoPor && (m.email ?? "").trim().toLowerCase() === g.grabadoPor.toLowerCase())?.nombre
    ?? g.grabadoPorNombre ?? "";
  const esDeQuienGrabo = (a?: string | null) => Boolean(quienGrabo && a && corto(a) === corto(quienGrabo));
  if (externos.size === 0) {
    /* Sólo un Meet donde no hay nadie más anotado (ni del equipo: eso es una reunión interna) y grabado por alguien de Equipo. */
    const otros = g.invitados.filter((i) => i.email && i.email.toLowerCase() !== (g.grabadoPor ?? "").toLowerCase());
    const delEquipo = equipo.some((m) => g.grabadoPor && (m.email ?? "").trim().toLowerCase() === g.grabadoPor.toLowerCase());
    if (otros.length || !delEquipo) return null;
    const suyas = llamadas
      .filter((l) => esDeQuienGrabo(l.anfitrion))
      .map((l) => ({ l, desde: t - Date.parse(l.inicia) }))
      .filter((x) => Number.isFinite(x.desde) && x.desde >= -ANTES_DEL_TURNO && x.desde <= DESPUES_DEL_TURNO)
      .sort((a, b) => Math.abs(a.desde) - Math.abs(b.desde));
    return suyas[0]?.l.id ?? null;
  }
  const porMail = llamadas
    .filter((l) => l.email && externos.has(l.email.trim().toLowerCase()))
    .map((l) => ({ l, delta: Math.abs(Date.parse(l.inicia) - t) }))
    .filter((x) => Number.isFinite(x.delta) && x.delta <= MARGEN_MAIL_LEJOS);
  const cerca = porMail.filter((x) => x.delta <= MARGEN);
  const candidatas = cerca.length ? cerca : porMail;
  if (candidatas.length === 0) return null;
  candidatas.sort((a, b) => Number(esDeQuienGrabo(b.l.anfitrion)) - Number(esDeQuienGrabo(a.l.anfitrion)) || a.delta - b.delta);
  return candidatas[0].l.id;
}

/* ---------- si se guarda ----------
   Sólo se guardan las grabaciones de las llamadas de venta: las que tienen
   su llamada de Calendly en la app. Una reunión personal o interna, sin
   llamada, se descarta sin guardar nada ("si es una llamada personal que no
   tiene ningún evento de Calendly asociado, no traerlo", Yari 30/09). */

export interface DecisionGrabacion { guardar: boolean; sesionId: string | null; por: Grabacion["emparejadaPor"] }

/** Qué hacer con una grabación que llega: `antes` es la que ya estaba
    guardada (si había) y `encontrada`, la llamada que se le encontró ahora
    (`por` dice cómo: por el link pegado o por el correo y la hora). */
export function decidirGrabacion(
  antes: Pick<Grabacion, "sesionId" | "emparejadaPor"> | null | undefined,
  encontrada: string | null,
  por: "link" | "email-y-hora" = "email-y-hora",
): DecisionGrabacion {
  /* La que se ató a mano no se desata sola. */
  if (antes?.emparejadaPor === "a-mano" && antes.sesionId) return { guardar: true, sesionId: antes.sesionId, por: "a-mano" };
  if (encontrada) return { guardar: true, sesionId: encontrada, por };
  /* Si ya estaba atada y ahora no se encuentra (la llamada se movió), sigue con la de antes. */
  if (antes?.sesionId) return { guardar: true, sesionId: antes.sesionId, por: antes.emparejadaPor ?? "email-y-hora" };
  return { guardar: false, sesionId: null, por: null };
}

/** Desde cuándo pedirle a Fathom lo anterior: no antes del día previo a la
    primera llamada de Calendly que hay en la app (lo de antes no tiene con
    qué atarse) ni de un año atrás. null si no hay ninguna llamada. */
export function desdeParaImportar(pedido: string | null | undefined, primeraLlamada: string | null | undefined, ahora: number): string | null {
  const primera = Date.parse(primeraLlamada ?? "");
  if (!Number.isFinite(primera)) return null;
  const piso = Math.max(primera - 86_400_000, ahora - 365 * 86_400_000);
  const pedida = Date.parse(pedido ?? "");
  return new Date(Number.isFinite(pedida) ? Math.max(pedida, piso) : piso).toISOString();
}

/* ---------- atar a mano ----------
   Si la grabación de una llamada no se ató sola (la persona entró con otro
   mail, o a un Meet armado en el momento), en el cierre del día se busca
   entre las que grabó el closer de esa llamada, alrededor de ese día, y se
   elige. Sólo las de ese closer: las reuniones de los demás no se listan. */

export interface CandidataGrabacion {
  recordingId: string;
  titulo: string;
  empieza: string | null;
  duracion: string;
  /* Los invitados que no son quien grabó, por nombre (o por correo). */
  invitados: string[];
  shareUrl: string | null;
  /* Si ya está guardada atada a otra llamada. */
  otraLlamada?: boolean;
}

/** Las reuniones de Fathom como candidatas para una llamada, de la más
    cercana en el tiempo a la más lejana. */
export function candidatasPara(items: unknown[], inicia: string): CandidataGrabacion[] {
  const t = Date.parse(inicia);
  return items
    .map((x) => leerReunion(x))
    .filter((g): g is Grabacion => g !== null)
    .map((g) => {
      const cuando = g.empieza ?? g.grabadaDesde ?? g.creadoEn ?? null;
      return {
        lejos: Math.abs(Date.parse(cuando ?? "") - t),
        c: {
          recordingId: g.recordingId, titulo: g.titulo, empieza: cuando, duracion: duracion(g),
          invitados: g.invitados.filter((i) => !i.email || i.email !== g.grabadoPor).map((i) => i.nombre || i.email || "").filter(Boolean),
          shareUrl: g.shareUrl ?? null,
        } as CandidataGrabacion,
      };
    })
    .sort((a, b) => (Number.isFinite(a.lejos) ? a.lejos : Infinity) - (Number.isFinite(b.lejos) ? b.lejos : Infinity))
    .map((x) => x.c);
}

/** Entre qué momentos buscar las grabaciones de una llamada: desde medio
    día antes hasta un día y medio después (Fathom las crea cuando terminan). */
export function ventanaDeBusqueda(inicia: string): { desde: string; hasta: string } | null {
  const t = Date.parse(inicia);
  if (!Number.isFinite(t)) return null;
  return { desde: new Date(t - 12 * 3600_000).toISOString(), hasta: new Date(t + 36 * 3600_000).toISOString() };
}

/** Cuánto esperar cuando Fathom contesta 429, de su Retry-After (segundos
    o una fecha): entre 5 segundos y 2 minutos; sin el dato, un minuto. */
export function segundosDeEspera(retryAfter: string | null | undefined, ahora: number): number {
  const v = (retryAfter ?? "").trim();
  let s = v === "" ? NaN : /^\d+(\.\d+)?$/.test(v) ? Number(v) : (Date.parse(v) - ahora) / 1000;
  if (!Number.isFinite(s)) s = 60;
  return Math.min(120, Math.max(5, Math.ceil(s)));
}

/** Cuánto duró, "34 min", de lo que grabó Fathom. */
export function duracion(g: Pick<Grabacion, "grabadaDesde" | "grabadaHasta">): string {
  const d = Date.parse(g.grabadaHasta ?? "") - Date.parse(g.grabadaDesde ?? "");
  if (!Number.isFinite(d) || d <= 0) return "";
  const min = Math.round(d / 60_000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}
