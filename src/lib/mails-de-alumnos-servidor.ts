import type { SupabaseClient } from "@supabase/supabase-js";
import { otrosEmails } from "./duplicados";
import { mailLimpio, mailsDelAlumno, mailsQueFaltan, type MailPorSumar } from "./mails-de-alumnos";
import type { Contacto } from "./types";

/* ==================================================================
   Los «Otros mails» de cada alumno, al día (la regla y por qué: lib/mails-de-alumnos.ts; Liliana, 10/12 y 15/12).

   completarMailsDeAlumnos: suma a cada alumno el mail de su lead o contacto y el de su contrato firmado, si todavía no los tiene.
   Lo corre la pasada de la asistencia a Zoom (cada hora) y, para un alumno solo, apenas se le dan los accesos: el mail con el que
   se le abre Zoom y Wisboo es el mismo con el que va a entrar.

   sumarMailsAlAlumno: lo que ya se sabe de seguro (el mail al que se le dieron los accesos) o lo que confirmó una persona.
   ================================================================== */

const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ahoraIso = () => new Date().toISOString();

async function todas<T>(db: SupabaseClient, tabla: string, columnas: string, orden = "id"): Promise<T[]> {
  const out: T[] = [];
  for (let desde = 0; desde < 200_000; desde += 1000) {
    const r = await db.from(tabla).select(columnas).order(orden).range(desde, desde + 999);
    if (r.error) throw new Error(`${tabla}: ${r.error.message}`);
    out.push(...((r.data ?? []) as T[]));
    if ((r.data?.length ?? 0) < 1000) break;
  }
  return out;
}

interface FilaSeguimiento { id: string; alumnoId: string; otrosMails: unknown }

/** Escribe los mails nuevos en la ficha (sin pisar los que ya tenía). Devuelve cuántos sumó. */
async function escribir(db: SupabaseClient, alumnoId: string, filaId: string | null, ya: readonly string[], nuevos: readonly string[], quien: string): Promise<number> {
  const lista = [...ya];
  for (const m of nuevos) if (!lista.some((x) => mailLimpio(x) === m)) lista.push(m);
  if (lista.length === ya.length) return 0;
  const fila = { id: filaId ?? `seg_${alumnoId}`, alumnoId, otrosMails: lista, actualizadoEn: ahoraIso(), actualizadoPor: quien };
  const r = await db.from("seguimiento_alumnos").upsert(fila, { onConflict: "id" });
  if (r.error) throw new Error(`seguimiento_alumnos: ${r.error.message}`);
  return lista.length - ya.length;
}

export interface ResultadoMails { alumnos: number; mails: number; errores: string[] }

/** Suma los mails que se saben de seguro. `soloAlumnos`: sólo esos (al darles accesos); sin eso, todos. */
export async function completarMailsDeAlumnos(db: SupabaseClient, quien = "Automático (mails de su lead o contrato)", soloAlumnos?: readonly string[]): Promise<ResultadoMails> {
  const res: ResultadoMails = { alumnos: 0, mails: 0, errores: [] };
  const [alumnos, seguimientos, leads, contactos, contratos, equipo, entran] = await Promise.all([
    todas<{ id: string; email: string | null; leadId: string | null }>(db, "alumnos", 'id,email,"leadId"'),
    todas<FilaSeguimiento>(db, "seguimiento_alumnos", 'id,"alumnoId","otrosMails"', "alumnoId"),
    todas<{ id: string; email: string | null; contactoId: string | null }>(db, "leads", 'id,email,"contactoId"'),
    todas<Pick<Contacto, "id" | "email" | "extra">>(db, "contactos", "id,email,extra"),
    todas<{ alumnoId: string | null; leadId: string | null; estado: string; destinatario: { email?: string } | null }>(db, "contratos", 'id,"alumnoId","leadId",estado,destinatario'),
    todas<{ email: string | null }>(db, "equipo", "id,email"),
    todas<{ email: string | null }>(db, "usuarios_permitidos", "email", "email"),
  ]);
  const seg = new Map(seguimientos.map((s) => [s.alumnoId, s] as const));
  const otrosDe = (id: string): string[] => { const o = seg.get(id)?.otrosMails; return Array.isArray(o) ? o.filter((x): x is string => typeof x === "string") : []; };
  const contacto = new Map(contactos.map((c) => [c.id, c] as const));
  /* De cada lead (o contacto suelto) todos sus mails: el suyo, el de su contacto y los que el contacto sumó al juntar duplicados. */
  const personas = [
    ...leads.map((l) => {
      const c = l.contactoId ? contacto.get(l.contactoId) : undefined;
      return { id: l.id, mails: [l.email ?? "", ...(c ? [c.email ?? "", ...otrosEmails(c)] : [])] };
    }),
    ...contactos.filter((c) => !leads.some((l) => l.id === c.id)).map((c) => ({ id: c.id, mails: [c.email ?? "", ...otrosEmails(c)] })),
  ];
  const quedan = mailsQueFaltan({
    alumnos: alumnos
      .filter((a) => !soloAlumnos || soloAlumnos.includes(a.id))
      .map((a) => ({ id: a.id, email: a.email ?? "", leadId: a.leadId, otrosMails: otrosDe(a.id) })),
    personas,
    contratos: contratos.map((c) => ({ alumnoId: c.alumnoId, leadId: c.leadId, estado: c.estado, email: c.destinatario?.email ?? "" })),
    equipo: new Set([...equipo, ...entran].map((x) => mailLimpio(x.email)).filter(Boolean)),
  });
  for (const x of quedan) {
    try {
      const n = await escribir(db, x.alumnoId, seg.get(x.alumnoId)?.id ?? null, otrosDe(x.alumnoId), x.nuevos.map((m) => m.mail), quien);
      if (n) { res.alumnos++; res.mails += n; }
    } catch (e) { res.errores.push(`${x.alumnoId}: ${mensajeDe(e)}`); }
  }
  return res;
}

/** El mail con el que a un alumno se le abren los accesos (o que una persona confirmó que es suyo): queda entre sus «Otros mails». Si es el
 *  principal de su ficha o ya lo tenía, no hace nada. */
export async function sumarMailsAlAlumno(db: SupabaseClient, alumnoId: string, mails: readonly (string | null | undefined)[], quien: string): Promise<number> {
  const al = await db.from("alumnos").select("email").eq("id", alumnoId).maybeSingle();
  if (al.error) throw new Error(`alumnos: ${al.error.message}`);
  if (!al.data) return 0;
  const s = await db.from("seguimiento_alumnos").select('id,"otrosMails"').eq("alumnoId", alumnoId).maybeSingle();
  if (s.error) throw new Error(`seguimiento_alumnos: ${s.error.message}`);
  const fila = s.data as { id: string; otrosMails: unknown } | null;
  const ya = Array.isArray(fila?.otrosMails) ? (fila!.otrosMails as unknown[]).filter((x): x is string => typeof x === "string") : [];
  const tiene = new Set(mailsDelAlumno((al.data as { email: string | null }).email, ya));
  const nuevos = [...new Set(mails.map(mailLimpio).filter((m) => m && !tiene.has(m)))];
  return nuevos.length ? escribir(db, alumnoId, fila?.id ?? null, ya, nuevos, quien) : 0;
}

/** Todos los mails de un alumno tal como están en la base: el de su ficha y sus «Otros mails». */
export async function mailsDeAlumnoEnBase(db: SupabaseClient, alumnoId: string): Promise<string[]> {
  const [al, s] = await Promise.all([
    db.from("alumnos").select("email").eq("id", alumnoId).maybeSingle(),
    db.from("seguimiento_alumnos").select('"otrosMails"').eq("alumnoId", alumnoId).maybeSingle(),
  ]);
  const otros = (s.data as { otrosMails?: unknown } | null)?.otrosMails;
  return mailsDelAlumno((al.data as { email: string | null } | null)?.email, Array.isArray(otros) ? (otros as unknown[]).filter((x): x is string => typeof x === "string") : []);
}

export type { MailPorSumar };
