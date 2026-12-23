import type { SupabaseClient } from "@supabase/supabase-js";
import { clienteDe, puedeAgendar, renovarConCliente } from "@/lib/google-empresa";
import { conexionDrive, tokenDrive } from "@/lib/wiki-drive-servidor";

/* ==================================================================
   Julieta agenda (Juan, 10/12: «que pueda editar calendarios, agregar eventos y todo eso»). Crear, mover, cambiar y
   borrar eventos en el calendario de la empresa (el de Yari, conectado en Ajustes) o en el de una persona que lo
   conectó con «Conectar mi calendario» y dio el permiso de agendar (calendar.events). Quién puede pedir qué lo decide
   /api/martina/calendario. Nunca devuelve un token.
   ================================================================== */

const CAL = "https://www.googleapis.com/calendar/v3";
const ZONA = "America/Argentina/Buenos_Aires";

export const COMO_DAR_PERMISO = (cuenta: string | null) => `El calendario de la empresa está conectado sólo para leer. Lo arregla quien tenga la cuenta de Google ${cuenta ?? "de la empresa"} (Yari), de cualquiera de estas dos formas: entrar al ERP y tocar «Conectar mi calendario» (abajo a la izquierda), o en Documentación → Editar → «Drive de la empresa» tocar «Dar permiso para agendar». Mientras tanto el evento se puede crear ya en el calendario de quien lo pide, invitando a ${cuenta ?? "Yari"}: le aparece igual en el suyo.`;

export class ErrorCalendario extends Error { constructor(public status: number, mensaje: string) { super(mensaje); } }

/** El calendario de la empresa es el de una persona (Yari): si la conexión general es sólo para leer pero esa persona conectó
    el suyo con «Conectar mi calendario» y dio el permiso de agendar, es el mismo calendario y se usa ése (11/12). */
export async function personalDeLaEmpresa(db: SupabaseClient, cuenta: string | null): Promise<string | null> {
  if (!cuenta) return null;
  const r = await db.from("google_calendarios").select("email, permisos").eq("cuenta", cuenta.toLowerCase()).limit(5);
  return ((r.data ?? []) as { email: string; permisos: string | null }[]).find((c) => puedeAgendar(c.permisos))?.email ?? null;
}

/** El acceso al calendario: "empresa" o el mail (del ERP) de alguien que lo conectó. */
export async function accesoCalendario(db: SupabaseClient, de: string): Promise<{ acceso: string; cuenta: string }> {
  if (de === "empresa") {
    const c = await conexionDrive(db);
    if (!c || c.cliente !== "empresa") throw new ErrorCalendario(409, "No está conectado el Google de la empresa.");
    if (!puedeAgendar(c.permisos)) {
      const suya = await personalDeLaEmpresa(db, c.cuenta);
      if (suya) return accesoCalendario(db, suya);
      throw new ErrorCalendario(409, COMO_DAR_PERMISO(c.cuenta));
    }
    const t = await tokenDrive(c.refreshToken, c.cliente);
    if (typeof t !== "string") throw new ErrorCalendario(409, t.error);
    return { acceso: t, cuenta: c.cuenta ?? "empresa" };
  }
  const r = await db.from("google_calendarios").select('cuenta, permisos, "refreshToken"').eq("email", de.toLowerCase()).maybeSingle();
  const c = r.data as { cuenta: string | null; permisos: string | null; refreshToken: string } | null;
  if (!c) throw new ErrorCalendario(409, `${de} todavía no conectó su calendario en el ERP.`);
  if (!puedeAgendar(c.permisos)) throw new ErrorCalendario(409, `${de} conectó su calendario sólo para leer: tiene que volver a conectarlo (le aparece el cartel en el ERP) para que se le pueda agendar.`);
  const cliente = clienteDe("empresa");
  if (!cliente) throw new ErrorCalendario(503, "Falta configurar el Google de la empresa en el proyecto.");
  const t = await renovarConCliente(cliente, c.refreshToken);
  if ("error" in t) throw new ErrorCalendario(409, t.vencido ? `El permiso del calendario de ${de} se venció: tiene que volver a conectarlo.` : "No pude renovar el permiso del calendario.");
  return { acceso: t.acceso, cuenta: c.cuenta ?? de };
}

async function g<T>(acceso: string, ruta: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`${CAL}${ruta}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${acceso}`, ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  if (r.status === 204) return {} as T;
  const j = await r.json().catch(() => ({})) as T & { error?: { message?: string } };
  if (!r.ok) throw new ErrorCalendario(r.status === 404 ? 404 : 502, r.status === 404 ? "Google no encuentra ese evento." : `Google contestó ${r.status}: ${j.error?.message ?? ""}`.trim());
  return j;
}

export interface DatosEvento {
  titulo?: string; inicio?: string; fin?: string; todoElDia?: boolean; descripcion?: string; lugar?: string;
  invitados?: string[]; conMeet?: boolean;
  /* No ocupa el rato: Calendly sigue ofreciendo ese horario (los follow ups, 22/12). */
  libre?: boolean;
  /* Un aviso en pantalla, tantos minutos antes. Sin dato, los avisos de siempre de ese calendario. */
  avisoMin?: number;
}
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/** El cuerpo para Google. Las horas vienen en hora de Argentina («2026-12-11T15:00»). */
export function cuerpoEvento(d: DatosEvento, nuevo: boolean): Record<string, unknown> {
  const b: Record<string, unknown> = {};
  if (d.titulo !== undefined) b.summary = String(d.titulo).slice(0, 300);
  if (d.descripcion !== undefined) b.description = String(d.descripcion).slice(0, 8000);
  if (d.lugar !== undefined) b.location = String(d.lugar).slice(0, 500);
  if (d.inicio !== undefined || d.fin !== undefined) {
    if (d.todoElDia) {
      if (!DIA.test(d.inicio ?? "")) throw new ErrorCalendario(400, "Para todo el día, inicio = AAAA-MM-DD.");
      const fin = DIA.test(d.fin ?? "") ? d.fin! : d.inicio!;
      const siguiente = new Date(Date.parse(`${fin}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10); // Google: fin exclusivo
      b.start = { date: d.inicio }; b.end = { date: siguiente };
    } else {
      if (!HORA.test(d.inicio ?? "") || !HORA.test(d.fin ?? "")) throw new ErrorCalendario(400, "inicio y fin: AAAA-MM-DDTHH:MM (hora de Argentina).");
      if (d.fin! <= d.inicio!) throw new ErrorCalendario(400, "El fin tiene que ser después del inicio.");
      b.start = { dateTime: d.inicio!.length === 16 ? `${d.inicio}:00` : d.inicio, timeZone: ZONA };
      b.end = { dateTime: d.fin!.length === 16 ? `${d.fin}:00` : d.fin, timeZone: ZONA };
    }
  } else if (nuevo) throw new ErrorCalendario(400, "Falta cuándo (inicio y fin).");
  if (nuevo && !b.summary) throw new ErrorCalendario(400, "Falta el título.");
  if (d.invitados) b.attendees = [...new Set(d.invitados.map((x) => String(x).trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))].slice(0, 50).map((email) => ({ email }));
  if (d.libre !== undefined) b.transparency = d.libre ? "transparent" : "opaque";
  if (d.avisoMin !== undefined) b.reminders = { useDefault: false, overrides: [{ method: "popup", minutes: Math.max(0, Math.round(d.avisoMin)) }] };
  if (d.conMeet) b.conferenceData = { createRequest: { requestId: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, conferenceSolutionKey: { type: "hangoutsMeet" } } };
  return b;
}

const resumen = (e: Record<string, unknown>) => {
  const s = e.start as { dateTime?: string; date?: string } | undefined, f = e.end as { dateTime?: string; date?: string } | undefined;
  return { id: e.id, titulo: e.summary, inicio: s?.dateTime ?? s?.date, fin: f?.dateTime ?? f?.date, link: e.htmlLink, meet: e.hangoutLink ?? null,
    invitados: Array.isArray(e.attendees) ? (e.attendees as { email: string; responseStatus?: string }[]).map((a) => `${a.email}${a.responseStatus ? ` (${a.responseStatus})` : ""}`) : [] };
};

export async function crearEvento(acceso: string, d: DatosEvento, avisar: boolean) {
  const q = new URLSearchParams({ sendUpdates: avisar ? "all" : "none", ...(d.conMeet ? { conferenceDataVersion: "1" } : {}) });
  return resumen(await g<Record<string, unknown>>(acceso, `/calendars/primary/events?${q}`, { method: "POST", body: JSON.stringify(cuerpoEvento(d, true)) }));
}
export async function cambiarEvento(acceso: string, id: string, d: DatosEvento, avisar: boolean) {
  const q = new URLSearchParams({ sendUpdates: avisar ? "all" : "none", ...(d.conMeet ? { conferenceDataVersion: "1" } : {}) });
  return resumen(await g<Record<string, unknown>>(acceso, `/calendars/primary/events/${encodeURIComponent(id)}?${q}`, { method: "PATCH", body: JSON.stringify(cuerpoEvento(d, false)) }));
}
export async function borrarEvento(acceso: string, id: string, avisar: boolean) {
  await g(acceso, `/calendars/primary/events/${encodeURIComponent(id)}?sendUpdates=${avisar ? "all" : "none"}`, { method: "DELETE" });
}
/** Los eventos de un rango (para encontrar el id del que hay que mover). */
export async function eventosEntre(acceso: string, desde: string, hasta: string, buscar = "") {
  const q = new URLSearchParams({ timeMin: new Date(`${desde}T00:00:00-03:00`).toISOString(), timeMax: new Date(`${hasta}T23:59:59-03:00`).toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "100", ...(buscar ? { q: buscar } : {}) });
  const j = await g<{ items?: Record<string, unknown>[] }>(acceso, `/calendars/primary/events?${q}`);
  return (j.items ?? []).map(resumen);
}
/** Los ratos ocupados de un calendario en un rango (para no superponer). */
export async function ocupado(acceso: string, desde: string, hasta: string) {
  const j = await g<{ calendars?: Record<string, { busy?: { start: string; end: string }[] }> }>(acceso, "/freeBusy", { method: "POST",
    body: JSON.stringify({ timeMin: new Date(`${desde}T00:00:00-03:00`).toISOString(), timeMax: new Date(`${hasta}T23:59:59-03:00`).toISOString(), timeZone: ZONA, items: [{ id: "primary" }] }) });
  return j.calendars?.primary?.busy ?? [];
}
