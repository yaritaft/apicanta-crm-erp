import type { SupabaseClient } from "@supabase/supabase-js";
import { mailLimpio } from "./mails-de-alumnos";
import { sumarMailsAlAlumno } from "./mails-de-alumnos-servidor";
import { mailsDeZoomSinAtar, type AsistenciaParaAtar, type MailDeZoomSinAtar } from "./zoom-sin-atar";

/* Los mails de Zoom sin atar a un alumno, con quién puede ser cada uno, y lo que una persona hace con ellos (lib/zoom-sin-atar.ts). */

async function todas<T>(db: SupabaseClient, tabla: string, columnas: string, orden: string): Promise<T[]> {
  const out: T[] = [];
  for (let desde = 0; desde < 200_000; desde += 1000) {
    const r = await db.from(tabla).select(columnas).order(orden).range(desde, desde + 999);
    if (r.error) throw new Error(`${tabla}: ${r.error.message}`);
    out.push(...((r.data ?? []) as T[]));
    if ((r.data?.length ?? 0) < 1000) break;
  }
  return out;
}

export interface SinAtar { filas: MailDeZoomSinAtar[]; ignorados: { email: string; nombre: string; clases: number }[] }

export async function leerSinAtar(db: SupabaseClient): Promise<SinAtar> {
  const [asistencias, alumnos, seguimientos, equipo, entran, ignorados] = await Promise.all([
    todas<AsistenciaParaAtar>(db, "asistencias_zoom", "id,email,nombre,instancia,inicio", "id"),
    todas<{ id: string; nombre: string; email: string | null; estado: string | null }>(db, "alumnos", "id,nombre,email,estado", "id"),
    todas<{ alumnoId: string; otrosMails: unknown }>(db, "seguimiento_alumnos", 'id,"alumnoId","otrosMails"', "alumnoId"),
    todas<{ email: string | null }>(db, "equipo", "id,email", "id"),
    todas<{ email: string | null }>(db, "usuarios_permitidos", "email", "email"),
    db.from("zoom_mails_ignorados").select("email"),
  ]);
  const otros = new Map(seguimientos.map((s) => [s.alumnoId, Array.isArray(s.otrosMails) ? (s.otrosMails as unknown[]).filter((x): x is string => typeof x === "string") : []] as const));
  /* El estado de la ficha alcanza para ordenar las sugerencias (los que cursan primero); la situación de verdad se calcula en la pantalla. */
  const lista = alumnos.map((a) => ({ id: a.id, nombre: a.nombre, email: a.email ?? "", otrosMails: otros.get(a.id) ?? [], estado: a.estado ?? "" }));
  const ign = new Set(((ignorados.data ?? []) as { email: string }[]).map((x) => mailLimpio(x.email)));
  const filas = mailsDeZoomSinAtar(asistencias, lista, {
    equipo: new Set([...equipo, ...entran].map((x) => mailLimpio(x.email)).filter(Boolean)), ignorados: ign,
  });
  const resumen = mailsDeZoomSinAtar(asistencias, lista, { equipo: new Set() }).filter((x) => ign.has(x.email)).map((x) => ({ email: x.email, nombre: x.nombre, clases: x.clases }));
  return { filas, ignorados: resumen };
}

export class ErrorSinAtar extends Error {}

/** «Ese mail es de este alumno»: queda entre sus «Otros mails» y desde ya cuentan sus clases. */
export async function atarMailDeZoom(db: SupabaseClient, email: string, alumnoId: string, quien: string): Promise<{ nombre: string }> {
  const k = mailLimpio(email);
  if (!k) throw new ErrorSinAtar("Ese mail no es válido.");
  const al = await db.from("alumnos").select("id,nombre").eq("id", alumnoId).maybeSingle();
  if (!al.data) throw new ErrorSinAtar("No encuentro a ese alumno.");
  const nombre = (al.data as { nombre: string }).nombre;
  const sumo = await sumarMailsAlAlumno(db, alumnoId, [k], quien);
  if (sumo) {
    await db.from("actividad").insert({
      id: `act_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, accion: "actualizo", actor: quien,
      entidad: "alumno", entidadId: alumnoId, titulo: nombre, fecha: new Date().toISOString(),
      detalle: `Se confirmó que ${k} (el mail con el que entra a Zoom) es de ${nombre}: sus clases ahora cuentan.`,
    });
  }
  return { nombre };
}

export async function ignorarMailDeZoom(db: SupabaseClient, email: string, quien: string, volver = false): Promise<void> {
  const k = mailLimpio(email);
  if (!k) throw new ErrorSinAtar("Ese mail no es válido.");
  const r = volver
    ? await db.from("zoom_mails_ignorados").delete().eq("email", k)
    : await db.from("zoom_mails_ignorados").upsert({ email: k, quien, en: new Date().toISOString() }, { onConflict: "email" });
  if (r.error) throw new Error(`zoom_mails_ignorados: ${r.error.message}`);
}
