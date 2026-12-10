import type { SupabaseClient } from "@supabase/supabase-js";
import { conexionDrive, tokenDrive } from "./wiki-drive-servidor";
import { clienteDe, renovarConCliente } from "./google-empresa";

/* ==================================================================
   Gmail y Calendar de la cuenta de Google de la empresa → Supabase
   (pedido de Juan, 08/12). Lo corre el cron /api/cron/google-empresa.

   Usa la misma conexión que el Drive de Documentación (drive_conexion,
   cliente de la empresa), con permiso de SÓLO LECTURA para correo y
   calendario: nunca manda un mail ni toca la agenda.

   · Correo: en cada pasada, lo nuevo (la primera página del buzón) y
     una página más del buzón viejo, hasta traerlo entero. Cada mail se
     guarda una vez (google_correos); el texto, el de texto plano o, si
     no tiene, el HTML sin etiquetas.
   · Calendario: los eventos del calendario principal que cambiaron
     desde la última pasada (la primera, un año para atrás y seis meses
     para adelante).
   · Después, google_al_cerebro() los pasa al cerebro, visibles sólo
     para los correos de google_privados (ver supabase/google-correo.sql).
   ================================================================== */

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const CALENDAR = "https://www.googleapis.com/calendar/v3";
const ESPERA_MS = 20_000;
const TOPE_MAILS_POR_PASADA = 250;
const TOPE_TEXTO = 60_000;
const DIA = 86_400_000;

export interface ResultadoGoogle { correos: number; eventos: number; buzonCompleto: boolean; cerebro: unknown; errores: string[] }

type Pedido<T> = T | { error: string; status?: number };

async function pedir<T>(acceso: string, url: string): Promise<Pedido<T>> {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS) }).catch(() => null);
  if (!r) return { error: "Google no contestó a tiempo." };
  if (!r.ok) {
    const j = (await r.json().catch(() => null)) as { error?: { message?: string } } | null;
    const m = j?.error?.message ?? `Google respondió ${r.status}.`;
    if (r.status === 403 && /has not been used|is disabled/i.test(m)) return { error: `La API no está activada en el proyecto de Google Cloud: ${m.slice(0, 160)}`, status: 403 };
    if (r.status === 403 && /insufficient/i.test(m)) return { error: "La conexión no tiene ese permiso: hay que volver a conectar en Documentación → Drive.", status: 403 };
    return { error: m, status: r.status };
  }
  return (await r.json()) as T;
}

async function leerEstado<T>(db: SupabaseClient, clave: string): Promise<T | null> {
  const r = await db.from("google_estado").select("valor").eq("clave", clave).maybeSingle();
  return (r.data?.valor as T | undefined) ?? null;
}
async function guardarEstado(db: SupabaseClient, clave: string, valor: unknown) {
  await db.from("google_estado").upsert({ clave, valor, en: new Date().toISOString() });
}

/* ---------- Correo ---------- */

interface ParteGmail { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; size?: number; attachmentId?: string }; parts?: ParteGmail[] }
interface MensajeGmail { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: ParteGmail }

function deBase64Url(s: string): string {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

/** El HTML de un mail en texto legible: sin estilos ni scripts, con saltos donde había bloques. */
export function htmlATexto(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, "\"").replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Texto, encabezados y adjuntos de un mensaje de Gmail. */
export function leerMensaje(m: MensajeGmail): { de: string | null; para: string | null; cc: string | null; asunto: string | null; texto: string; adjuntos: { nombre: string; tipo: string; tamano: number }[] } {
  const cab = new Map((m.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]));
  let plano = ""; let html = "";
  const adjuntos: { nombre: string; tipo: string; tamano: number }[] = [];
  const recorrer = (p: ParteGmail | undefined) => {
    if (!p) return;
    if (p.filename && (p.body?.attachmentId || p.body?.size)) adjuntos.push({ nombre: p.filename, tipo: p.mimeType ?? "", tamano: p.body?.size ?? 0 });
    else if (p.mimeType === "text/plain" && p.body?.data && !plano) plano = deBase64Url(p.body.data);
    else if (p.mimeType === "text/html" && p.body?.data && !html) html = deBase64Url(p.body.data);
    for (const h of p.parts ?? []) recorrer(h);
  };
  recorrer(m.payload);
  const texto = (plano.trim() ? plano.replace(/\r\n/g, "\n").trim() : html ? htmlATexto(html) : "").replace(/\u0000/g, "").slice(0, TOPE_TEXTO);
  return { de: cab.get("from") ?? null, para: cab.get("to") ?? null, cc: cab.get("cc") ?? null, asunto: cab.get("subject") ?? null, texto, adjuntos };
}

async function idsDeUnaPagina(acceso: string, pagina?: string): Promise<Pedido<{ ids: string[]; siguiente?: string }>> {
  const q = new URLSearchParams({ maxResults: "500", ...(pagina ? { pageToken: pagina } : {}) });
  const j = await pedir<{ messages?: { id: string }[]; nextPageToken?: string }>(acceso, `${GMAIL}/messages?${q}`);
  if ("error" in j) return j;
  return { ids: (j.messages ?? []).map((x) => x.id), siguiente: j.nextPageToken };
}

async function pasadaCorreo(db: SupabaseClient, acceso: string, cuenta: string, res: ResultadoGoogle) {
  const estado = (await leerEstado<{ pagina?: string | null; completo?: boolean }>(db, "gmail")) ?? {};
  const candidatos: string[] = [];
  const nuevos = await idsDeUnaPagina(acceso);
  if ("error" in nuevos) { res.errores.push(`Gmail: ${nuevos.error}`); return; }
  candidatos.push(...nuevos.ids);
  /* El buzón viejo, de a una página por pasada (la primera vez arranca después de la primera). */
  let siguiente: string | null | undefined = estado.completo ? null : estado.pagina === undefined ? nuevos.siguiente : estado.pagina;
  if (siguiente) {
    const viejos = await idsDeUnaPagina(acceso, siguiente);
    if ("error" in viejos) res.errores.push(`Gmail (buzón viejo): ${viejos.error}`);
    else { candidatos.push(...viejos.ids); siguiente = viejos.siguiente ?? null; }
  }
  /* Lo que ya está no se vuelve a pedir. */
  const ya = new Set<string>();
  for (let i = 0; i < candidatos.length; i += 300) {
    const r = await db.from("google_correos").select("id").in("id", candidatos.slice(i, i + 300));
    for (const f of (r.data ?? []) as { id: string }[]) ya.add(f.id);
  }
  const faltan = [...new Set(candidatos)].filter((id) => !ya.has(id)).slice(0, TOPE_MAILS_POR_PASADA);
  let traidos = 0;
  for (let i = 0; i < faltan.length; i += 10) {
    const tanda = await Promise.all(faltan.slice(i, i + 10).map((id) => pedir<MensajeGmail>(acceso, `${GMAIL}/messages/${encodeURIComponent(id)}?format=full`)));
    const filas = [];
    for (const m of tanda) {
      if ("error" in m) { if (res.errores.length < 20) res.errores.push(`Gmail: ${m.error}`); continue; }
      const l = leerMensaje(m);
      filas.push({
        id: m.id, hilo: m.threadId, cuenta, fecha: new Date(Number(m.internalDate ?? Date.now())).toISOString(),
        de: l.de, para: l.para, cc: l.cc, asunto: l.asunto, etiquetas: m.labelIds ?? [], resumen: m.snippet ?? null,
        texto: l.texto, adjuntos: l.adjuntos, traidoEn: new Date().toISOString(), cerebroEn: null,
      });
    }
    if (filas.length) {
      const r = await db.from("google_correos").upsert(filas);
      if (r.error) { res.errores.push(r.error.message); break; }
      traidos += filas.length;
    }
  }
  res.correos = traidos;
  /* La página del buzón viejo avanza sólo si no quedó nada pendiente de ésta. */
  const quedan = [...new Set(candidatos)].filter((id) => !ya.has(id)).length > faltan.length;
  if (!quedan) {
    const completo = siguiente === null && !estado.completo ? true : Boolean(estado.completo);
    await guardarEstado(db, "gmail", { pagina: siguiente ?? null, completo });
    res.buzonCompleto = completo;
  } else res.buzonCompleto = false;
}

/* ---------- Calendario ---------- */

interface EventoCalendar {
  id: string; status?: string; summary?: string; description?: string; location?: string; htmlLink?: string; hangoutLink?: string; updated?: string;
  start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string };
  organizer?: { email?: string; displayName?: string };
  attendees?: { email?: string; displayName?: string; responseStatus?: string }[];
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
}

const RESPUESTA: Record<string, string> = { accepted: "aceptó", declined: "no va", tentative: "tal vez", needsAction: "sin responder" };

export function filaDeEvento(e: EventoCalendar, cuenta: string, persona?: string) {
  const todoElDia = Boolean(e.start?.date && !e.start?.dateTime);
  const fecha = (x?: { dateTime?: string; date?: string }) => x?.dateTime ?? (x?.date ? `${x.date}T00:00:00-03:00` : null);
  return {
    /* El calendario de una persona (lo conectó ella): el mismo evento puede estar en varios calendarios, así que
       el id lleva de quién es, y cuenta = su mail del ERP (con ése lo ve en el cerebro). */
    id: persona ? `p:${persona}:${e.id}` : e.id, calendario: persona ? "persona" : "primary", cuenta: persona ?? cuenta, titulo: e.summary ?? null,
    descripcion: e.description ? htmlATexto(e.description).slice(0, TOPE_TEXTO) : null,
    lugar: e.location ?? null, inicio: fecha(e.start), fin: fecha(e.end), todoElDia,
    organizador: e.organizer?.displayName ?? e.organizer?.email ?? null,
    invitados: (e.attendees ?? []).map((a) => ({ email: a.email ?? null, nombre: a.displayName ?? null, respuesta: RESPUESTA[a.responseStatus ?? ""] ?? null })),
    enlace: e.htmlLink ?? null,
    reunion: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null,
    estado: e.status ?? null, actualizadoEn: e.updated ?? null, traidoEn: new Date().toISOString(), cerebroEn: null,
  };
}

async function pasadaCalendario(db: SupabaseClient, acceso: string, cuenta: string, res: ResultadoGoogle) {
  const estado = (await leerEstado<{ desde?: string }>(db, "calendar")) ?? {};
  const arranque = new Date().toISOString();
  const base: Record<string, string> = {
    singleEvents: "true", maxResults: "2500", showDeleted: "true",
    timeMin: new Date(Date.now() - 365 * DIA).toISOString(), timeMax: new Date(Date.now() + 180 * DIA).toISOString(),
    ...(estado.desde ? { updatedMin: new Date(new Date(estado.desde).getTime() - 3_600_000).toISOString() } : {}),
  };
  let pagina: string | undefined; let total = 0;
  do {
    const q = new URLSearchParams({ ...base, ...(pagina ? { pageToken: pagina } : {}) });
    const j = await pedir<{ items?: EventoCalendar[]; nextPageToken?: string }>(acceso, `${CALENDAR}/calendars/primary/events?${q}`);
    if ("error" in j) { res.errores.push(`Calendar: ${j.error}`); return; }
    const filas = (j.items ?? []).filter((e) => e.id).map((e) => filaDeEvento(e, cuenta));
    if (filas.length) {
      const r = await db.from("google_eventos").upsert(filas);
      if (r.error) { res.errores.push(r.error.message); return; }
      total += filas.length;
    }
    pagina = j.nextPageToken;
  } while (pagina);
  res.eventos += total;
  await guardarEstado(db, "calendar", { desde: arranque });
}

/* ---------- El calendario de cada persona (Juan, 10/12: «que cada uno conecte su calendario») ---------- */

export interface CalendarioPersonal { email: string; cuenta: string | null; refreshToken: string; desde: string | null }

/** Una pasada por cada calendario conectado: lo que cambió desde la última (la primera, un año atrás y seis meses adelante).
    Si Google dice que el permiso ya no vale (lo sacó desde su cuenta), queda anotado y la persona lo vuelve a conectar. */
async function pasadaCalendariosPersonales(db: SupabaseClient, res: ResultadoGoogle) {
  const cliente = clienteDe("empresa");
  if (!cliente || cliente.cual !== "empresa") return;
  const r = await db.from("google_calendarios").select('email, cuenta, "refreshToken", desde');
  if (r.error) { if (!/does not exist|schema cache/i.test(r.error.message)) res.errores.push(`Calendarios: ${r.error.message}`); return; }
  for (const c of (r.data ?? []) as CalendarioPersonal[]) {
    const marcar = (campos: Record<string, unknown>) => db.from("google_calendarios").update({ ultimaPasada: new Date().toISOString(), ...campos }).eq("email", c.email);
    const t = await renovarConCliente(cliente, c.refreshToken);
    if ("error" in t) { await marcar({ ultimoError: t.vencido ? "Google ya no da el permiso: hay que volver a conectarlo." : t.error }); continue; }
    const arranque = new Date().toISOString();
    const base: Record<string, string> = {
      singleEvents: "true", maxResults: "2500", showDeleted: "true",
      timeMin: new Date(Date.now() - 365 * DIA).toISOString(), timeMax: new Date(Date.now() + 180 * DIA).toISOString(),
      ...(c.desde ? { updatedMin: new Date(new Date(c.desde).getTime() - 3_600_000).toISOString() } : {}),
    };
    let pagina: string | undefined; let error: string | null = null;
    do {
      const q = new URLSearchParams({ ...base, ...(pagina ? { pageToken: pagina } : {}) });
      const j = await pedir<{ items?: EventoCalendar[]; nextPageToken?: string }>(t.acceso, `${CALENDAR}/calendars/primary/events?${q}`);
      if ("error" in j) { error = j.error; break; }
      const filas = (j.items ?? []).filter((e) => e.id).map((e) => filaDeEvento(e, c.cuenta ?? c.email, c.email));
      if (filas.length) {
        const g = await db.from("google_eventos").upsert(filas);
        if (g.error) { error = g.error.message; break; }
        res.eventos += filas.length;
      }
      pagina = j.nextPageToken;
    } while (pagina);
    await marcar(error ? { ultimoError: error } : { ultimoError: null, desde: arranque });
    if (error) res.errores.push(`Calendario de ${c.email}: ${error}`);
  }
}

/* ---------- La pasada ---------- */

export async function pasadaGoogle(db: SupabaseClient): Promise<ResultadoGoogle> {
  const res: ResultadoGoogle = { correos: 0, eventos: 0, buzonCompleto: false, cerebro: null, errores: [] };
  /* Primero los calendarios de cada persona: no dependen de que esté conectado el Google de la empresa. */
  await pasadaCalendariosPersonales(db, res);
  const c = await conexionDrive(db);
  if (!c || c.cliente !== "empresa") {
    res.errores.push("No está conectado el Google de la empresa.");
    if (res.eventos) { const cerebro = await db.rpc("google_al_cerebro", { p_limite: 400 }); res.cerebro = cerebro.error ? { error: cerebro.error.message } : cerebro.data; }
    return res;
  }
  const acceso = await tokenDrive(c.refreshToken, c.cliente);
  if (typeof acceso !== "string") { res.errores.push(acceso.error); return res; }
  const cuenta = c.cuenta ?? "desconocida";
  const permisos = (c.permisos ?? "").split(/\s+/);
  if (permisos.some((p) => p.endsWith("/gmail.readonly"))) await pasadaCorreo(db, acceso, cuenta, res);
  if (permisos.some((p) => p.endsWith("/calendar.readonly") || p.endsWith("/calendar"))) await pasadaCalendario(db, acceso, cuenta, res);
  const cerebro = await db.rpc("google_al_cerebro", { p_limite: 400 });
  res.cerebro = cerebro.error ? { error: cerebro.error.message } : cerebro.data;
  return res;
}
