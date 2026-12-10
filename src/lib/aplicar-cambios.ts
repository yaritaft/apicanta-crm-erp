import type { SupabaseClient } from "@supabase/supabase-js";
import { permiteEditar } from "./google-empresa";
import { conexionDrive, tokenDrive } from "./wiki-drive-servidor";

/* ==================================================================
   Los cambios que Julieta propuso y alguien aprobó en Slack, escritos
   en el documento de Drive (pedido de Juan, 08/12). Lo corre el cron
   /api/cron/aplicar-cambios cada minuto. Ver supabase/martina-cambios.sql.

   Sólo toca lo que está «aprobado». Reemplaza el texto exacto con la API
   de cada tipo de documento (Docs, Slides, Sheets), que respeta el formato.
   Un PDF o un Word subido no se puede editar así: queda en error con la
   explicación, para cambiarlo a mano. Sin permiso de edición, el cambio
   espera (sigue «aprobado») hasta que se vuelva a conectar.
   ================================================================== */

const DOC = "application/vnd.google-apps.document";
const SLIDES = "application/vnd.google-apps.presentation";
const SHEET = "application/vnd.google-apps.spreadsheet";
const ESPERA_MS = 20_000;
const POR_PASADA = 20;

export const ESPERANDO_PERMISO = "Esperando el permiso de edición: hay que volver a conectar en Documentación → Drive.";

interface Cambio { id: string; documentoId: string; driveId: string; driveMime: string; buscar: string; reemplazar: string; resultado?: string | null }

/** El pedido de reemplazo para cada tipo de documento: URL y cuerpo, y de dónde sale cuántas veces cambió. */
export function pedidoDeReemplazo(c: Pick<Cambio, "driveId" | "driveMime" | "buscar" | "reemplazar">): { url: string; cuerpo: unknown; veces: (j: unknown) => number } | { error: string } {
  const id = encodeURIComponent(c.driveId);
  if (c.driveMime === DOC || c.driveMime === SLIDES) {
    const url = c.driveMime === DOC ? `https://docs.googleapis.com/v1/documents/${id}:batchUpdate` : `https://slides.googleapis.com/v1/presentations/${id}:batchUpdate`;
    return {
      url,
      cuerpo: { requests: [{ replaceAllText: { containsText: { text: c.buscar, matchCase: true }, replaceText: c.reemplazar } }] },
      veces: (j) => Number((j as { replies?: { replaceAllText?: { occurrencesChanged?: number } }[] })?.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0),
    };
  }
  if (c.driveMime === SHEET) {
    return {
      url: `https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`,
      cuerpo: { requests: [{ findReplace: { find: c.buscar, replacement: c.reemplazar, matchCase: true, allSheets: true } }] },
      veces: (j) => Number((j as { replies?: { findReplace?: { occurrencesChanged?: number } }[] })?.replies?.[0]?.findReplace?.occurrencesChanged ?? 0),
    };
  }
  return { error: "Este archivo (PDF o Word subido) no se puede editar desde la app: hay que cambiarlo a mano." };
}

async function aplicarUno(acceso: string, c: Cambio): Promise<{ ok: true; veces: number } | { ok: false; error: string }> {
  const p = pedidoDeReemplazo(c);
  if ("error" in p) return { ok: false, error: p.error };
  const r = await fetch(p.url, {
    method: "POST", headers: { Authorization: `Bearer ${acceso}`, "Content-Type": "application/json" },
    body: JSON.stringify(p.cuerpo), cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
  }).catch(() => null);
  if (!r) return { ok: false, error: "Google no contestó a tiempo." };
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const m = (j as { error?: { message?: string } } | null)?.error?.message ?? `Google respondió ${r.status}.`;
    if (r.status === 403 && /has not been used|is disabled/i.test(m)) return { ok: false, error: `La API de ese tipo de documento no está activada en Google Cloud: ${m.slice(0, 140)}` };
    if (r.status === 403 || r.status === 404) return { ok: false, error: "La cuenta conectada no puede editar ese documento (¿es sólo lector?)." };
    return { ok: false, error: m.slice(0, 300) };
  }
  return { ok: true, veces: p.veces(j) };
}

export interface ResultadoCambios { aplicados: number; errores: number; esperando: number }

export async function aplicarCambios(db: SupabaseClient): Promise<ResultadoCambios> {
  const res: ResultadoCambios = { aplicados: 0, errores: 0, esperando: 0 };
  const lista = await db.from("martina_cambios").select('id, "documentoId", "driveId", "driveMime", buscar, reemplazar, resultado').eq("estado", "aprobado").order("decididoEn").limit(POR_PASADA);
  const cambios = (lista.data ?? []) as Cambio[];
  if (!cambios.length) return res;

  const c = await conexionDrive(db);
  const acceso = c && c.cliente === "empresa" && permiteEditar(c.permisos) ? await tokenDrive(c.refreshToken, c.cliente) : null;
  if (typeof acceso !== "string") {
    const motivo = acceso && typeof acceso === "object" ? acceso.error : ESPERANDO_PERMISO;
    /* Siguen aprobados; el mensaje de Slack muestra por qué esperan (una vez). */
    for (const x of cambios) if (x.resultado !== motivo) await db.from("martina_cambios").update({ resultado: motivo, slackAvisado: false }).eq("id", x.id);
    res.esperando = cambios.length;
    return res;
  }

  for (const x of cambios) {
    /* «aplicando» primero: si dos pasadas se cruzan, sólo una lo toma. */
    const tomado = await db.from("martina_cambios").update({ estado: "aplicando" }).eq("id", x.id).eq("estado", "aprobado").select("id");
    if (!tomado.data?.length) continue;
    const r = await aplicarUno(acceso, x);
    const ahora = new Date().toISOString();
    if (r.ok) {
      await db.from("martina_cambios").update({
        estado: "aplicado", aplicadoEn: ahora, slackAvisado: false,
        resultado: r.veces ? `Listo: se cambió ${r.veces === 1 ? "1 vez" : `${r.veces} veces`}.` : "No se encontró el texto en el documento (¿ya lo habían cambiado?).",
      }).eq("id", x.id);
      /* Que la app vuelva a traer el texto del documento en la próxima pasada del Drive. */
      await db.from("wiki_documentos").update({ textoEn: null }).eq("id", x.documentoId);
      res.aplicados += 1;
    } else {
      await db.from("martina_cambios").update({ estado: "error", resultado: r.error, slackAvisado: false }).eq("id", x.id);
      res.errores += 1;
    }
  }
  return res;
}
