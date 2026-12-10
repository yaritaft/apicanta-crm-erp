import { createHmac, timingSafeEqual } from "node:crypto";
import type { ModoContrato } from "./contratos";

/* ==================================================================
   La API de PandaDoc del lado del servidor (developers.pandadoc.com).
   Las claves viven en Vercel (sensibles) y nunca llegan al navegador:

   - PANDADOC_API_KEY: la de producción. Se usa sólo en la app publicada
     (VERCEL_ENV=production): en local o en una versión de prueba nunca
     puede salir un contrato real.
   - PANDADOC_SANDBOX_KEY: la de prueba. Manda sólo a mails del dominio de
     la cuenta y con marca de agua; ve el mismo espacio que la de producción.

   Cada contrato sabe con qué clave se hizo (`modo`), y todo lo que se le
   hace después va con esa misma.
   ================================================================== */

const API = "https://api.pandadoc.com/public/v1";
const ESPERA_MS = 15_000;

/** La clave de ese modo en este entorno. Sin modo: la que corresponde al entorno (producción en la app publicada). */
export function clavePandadoc(modo?: ModoContrato): { clave: string; modo: ModoContrato } | null {
  const enProduccion = process.env.VERCEL_ENV === "production";
  const prod = enProduccion && process.env.PANDADOC_API_KEY ? process.env.PANDADOC_API_KEY : null;
  const prueba = process.env.PANDADOC_SANDBOX_KEY || null;
  if (modo === "produccion") return prod ? { clave: prod, modo } : null;
  if (modo === "prueba") return prueba ? { clave: prueba, modo } : null;
  if (enProduccion) return prod ? { clave: prod, modo: "produccion" } : null;
  return prueba ? { clave: prueba, modo: "prueba" } : null;
}

/** Por qué dijo que no: la clave, el tope de documentos del plan, un permiso, u otra cosa. */
export type MotivoPandadoc = "clave" | "limite" | "permiso" | "espera" | "otro";

/** Un error de PandaDoc, con un texto propio (el de PandaDoc va aparte, para el registro). */
export class ErrorPandadoc extends Error {
  constructor(public status: number, mensaje: string, public detalle = "", public motivo: MotivoPandadoc = "otro") { super(mensaje); }
}

/** El plan llegó a su tope de documentos por API. PandaDoc contesta 403 con «You have reached your document usage limit» y la
    app lo mostraba como «no acepta la clave» (24/10: el contrato de Ricardo Chi Garcia no salía y nadie sabía por qué). */
export const esLimiteDelPlan = (status: number, detalle: string): boolean =>
  (status === 402 || status === 403 || status === 429) && /usage limit|upgrade your plan|document limit/i.test(detalle);

export const MENSAJE_LIMITE = "PandaDoc llegó al límite de contratos que su plan deja mandar desde la app. Ya se les avisó a los dueños para ampliarlo. "
  + "Mientras tanto, mandalo desde PandaDoc con la plantilla (la app lo toma solo) o tocá «Volver a intentar» más tarde.";

/** PandaDoc todavía está armando el documento: contesta 409 «The document isn't ready for a status transition yet… please consider
    implementing a retry». No es un problema del contrato: hay que volver a pedirlo en unos segundos (30/11, Fabiola Tapara: el contrato no
    salió, el aviso decía «no deja hacer eso con el documento en este estado» y salió recién cuando Aldana tocó «Volver a intentar»). */
export const esTodaviaNoListo = (status: number, detalle: string): boolean =>
  status === 409 && /isn.?t ready|not ready|status transition|implementing a retry/i.test(detalle);

export const MENSAJE_ESPERA = "PandaDoc todavía está armando el contrato. La app lo vuelve a mandar sola; si querés, tocá «Volver a intentar».";

async function pd(modo: ModoContrato, ruta: string, init: RequestInit = {}): Promise<Response> {
  const c = clavePandadoc(modo);
  if (!c) {
    throw new ErrorPandadoc(503, modo === "prueba"
      ? "Falta la clave de prueba de PandaDoc (PANDADOC_SANDBOX_KEY) en este entorno."
      : "Falta la clave de PandaDoc de producción (PANDADOC_API_KEY), o esto no es la app publicada.");
  }
  try {
    return await fetch(`${API}${ruta}`, {
      ...init, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
      headers: { Authorization: `API-Key ${c.clave}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
    });
  } catch (e) {
    const tiempo = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new ErrorPandadoc(504, tiempo ? "PandaDoc no contestó a tiempo." : "No se pudo hablar con PandaDoc.");
  }
}

async function json<T = Record<string, unknown>>(r: Response, que: string): Promise<T> {
  const cuerpo = await r.json().catch(() => null) as T & { detail?: unknown; type?: string } | null;
  if (!r.ok) {
    const detalle = typeof cuerpo?.detail === "string" ? cuerpo.detail : JSON.stringify(cuerpo?.detail ?? cuerpo ?? "").slice(0, 300);
    /* Lo que dice PandaDoc decide el texto: un 403 no siempre es la clave (el tope del plan también es 403). */
    const limite = esLimiteDelPlan(r.status, detalle);
    const espera = esTodaviaNoListo(r.status, detalle);
    const motivo: MotivoPandadoc = limite ? "limite" : espera ? "espera" : r.status === 401 ? "clave" : r.status === 403 ? "permiso" : "otro";
    const texto = limite ? MENSAJE_LIMITE
      : espera ? MENSAJE_ESPERA
      : r.status === 401 ? "PandaDoc no acepta la clave."
      : r.status === 403 ? `PandaDoc no le da permiso a la cuenta de la clave para ${que}.`
      : r.status === 404 ? "PandaDoc no encuentra el documento."
      : r.status === 409 ? "PandaDoc no deja hacer eso con el documento en este estado."
      : r.status === 429 ? "PandaDoc pidió esperar un poco: probá de nuevo en un minuto."
      : `PandaDoc contestó ${r.status} al ${que}.`;
    throw new ErrorPandadoc(r.status, texto, detalle, motivo);
  }
  return (cuerpo ?? {}) as T;
}

/* ---------- Documentos ---------- */

export async function crearDocumento(modo: ModoContrato, cuerpo: Record<string, unknown>): Promise<{ id: string; status: string }> {
  const j = await json<{ id?: string; status?: string }>(await pd(modo, "/documents", { method: "POST", body: JSON.stringify(cuerpo) }), "crear el contrato");
  if (!j.id) throw new ErrorPandadoc(502, "PandaDoc no devolvió el documento.");
  return { id: j.id, status: j.status ?? "" };
}

export async function estadoDocumento(modo: ModoContrato, id: string): Promise<string> {
  const j = await json<{ status?: string }>(await pd(modo, `/documents/${encodeURIComponent(id)}`), "pedir el estado");
  return j.status ?? "";
}

/** Recién creado, el documento tarda unos segundos en pasar a borrador (antes no se puede mandar). */
export async function esperarBorrador(modo: ModoContrato, id: string, topeMs = 30_000): Promise<string> {
  const hasta = Date.now() + topeMs;
  let estado = "";
  while (Date.now() < hasta) {
    estado = await estadoDocumento(modo, id);
    if (estado && estado !== "document.uploaded") return estado;
    await new Promise((listo) => setTimeout(listo, 1500));
  }
  return estado;
}

/** El detalle de una plantilla: sus roles, sus variables y sus campos (con su «merge field»). */
export async function detallePlantilla(modo: ModoContrato, id: string): Promise<Record<string, unknown>> {
  return json(await pd(modo, `/templates/${encodeURIComponent(id)}/details`), "leer la plantilla");
}

/* ---------- Plantillas (Julieta, 10/12): la API de PandaDoc deja listar, leer, cambiar las variables y duplicar;
   el TEXTO de una plantilla sólo se edita en el editor de PandaDoc (no hay API para eso). ---------- */

export interface PlantillaListada { id: string; name: string; date_modified?: string }

/** Las plantillas del espacio (hasta 100), opcionalmente buscando por nombre. */
export async function listarPlantillas(modo: ModoContrato, buscar = ""): Promise<PlantillaListada[]> {
  const q = new URLSearchParams({ count: "100", page: "1" });
  if (buscar) q.set("q", buscar);
  const j = await json<{ results?: PlantillaListada[] }>(await pd(modo, `/templates?${q}`), "listar las plantillas");
  return j.results ?? [];
}

/** Cambia el valor por defecto de variables de la plantilla ([Cliente.Nombre]…). 204 sin cuerpo. */
export async function cambiarVariablesPlantilla(modo: ModoContrato, id: string, tokens: { name: string; value: string }[]): Promise<void> {
  const r = await pd(modo, `/templates/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ tokens }) });
  if (!r.ok) await json(r, "cambiar las variables de la plantilla");
}

/** Hace una copia de la plantilla (para armar una versión nueva sin tocar la que se usa). */
export async function duplicarPlantilla(modo: ModoContrato, id: string, nombre: string): Promise<{ id: string; name: string }> {
  return json(await pd(modo, `/templates/${encodeURIComponent(id)}/duplicate`, { method: "POST", body: JSON.stringify({ name: nombre }) }), "duplicar la plantilla");
}

export async function detalleDocumento(modo: ModoContrato, id: string): Promise<Record<string, unknown>> {
  return json(await pd(modo, `/documents/${encodeURIComponent(id)}/details`), "pedir el detalle");
}

/* Cuánto se espera antes de cada intento de mandarlo, en milisegundos: unos 30 segundos en total (la ruta tiene 120). */
export const ESPERAS_AL_MANDAR = [1500, 2500, 4000, 6000, 8000, 9000] as const;

/** Lo manda a firmar. Si PandaDoc todavía lo está armando, lo vuelve a pedir solo. Antes de cada reintento se fija si ya salió (que un pedido
    que sí entró no lo mande dos veces). `dormir` se cambia en las pruebas. */
export async function mandarDocumento(
  modo: ModoContrato, id: string, mail: { subject: string; message: string },
  dormir: (ms: number) => Promise<unknown> = (ms) => new Promise((listo) => setTimeout(listo, ms)),
): Promise<void> {
  for (let intento = 0; ; intento++) {
    try {
      await json(await pd(modo, `/documents/${encodeURIComponent(id)}/send`, {
        method: "POST", body: JSON.stringify({ ...mail, silent: false }),
      }), "mandar el contrato");
      return;
    } catch (e) {
      if (!(e instanceof ErrorPandadoc) || e.motivo !== "espera" || intento >= ESPERAS_AL_MANDAR.length) throw e;
      await dormir(ESPERAS_AL_MANDAR[intento]);
      const estado = await estadoDocumento(modo, id).catch(() => "");
      if (estado === "document.sent" || estado === "document.viewed") return;
    }
  }
}

/** El link para firmar (una sesión de firma del destinatario). Sólo con el documento enviado. */
export async function enlaceDeFirma(modo: ModoContrato, id: string, email: string, segundos = 60 * 60 * 24 * 30): Promise<{ enlace: string; vence: string }> {
  const j = await json<{ id?: string; expires_at?: string }>(await pd(modo, `/documents/${encodeURIComponent(id)}/session`, {
    method: "POST", body: JSON.stringify({ recipient: email, lifetime: segundos }),
  }), "pedir el link para firmar");
  if (!j.id) throw new ErrorPandadoc(502, "PandaDoc no devolvió el link.");
  return { enlace: `https://app.pandadoc.com/s/${j.id}`, vence: j.expires_at ?? new Date(Date.now() + segundos * 1000).toISOString() };
}

/** Le vuelve a llegar el mail para firmar (recordatorio manual) a quien todavía no firmó. */
export async function recordarDocumento(modo: ModoContrato, id: string, recipientIds: string[]): Promise<void> {
  await json(await pd(modo, `/documents/${encodeURIComponent(id)}/send-reminder`, {
    method: "POST", body: JSON.stringify({ reminders: recipientIds.map((recipient_id) => ({ recipient_id })) }),
  }), "reenviar el contrato");
}

/** Anular: PandaDoc lo pasa a «vencido» (código 11). Un firmado no se puede anular. */
export async function anularDocumento(modo: ModoContrato, id: string, nota: string): Promise<void> {
  const r = await pd(modo, `/documents/${encodeURIComponent(id)}/status`, {
    method: "PATCH", body: JSON.stringify({ status: 11, note: nota, notify_recipients: false }),
  });
  if (r.status !== 204) await json(r, "anular el contrato");
}

/** Vuelve a borrador para corregirlo (las firmas se borran; hay que mandarlo de nuevo). */
export async function aBorrador(modo: ModoContrato, id: string): Promise<void> {
  await json(await pd(modo, `/documents/${encodeURIComponent(id)}/draft`, { method: "POST" }), "volver el contrato a borrador");
}

/** Cambia variables, destinatarios o metadata de un documento en borrador. */
export async function actualizarDocumento(modo: ModoContrato, id: string, cambios: Record<string, unknown>): Promise<void> {
  const r = await pd(modo, `/documents/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(cambios) });
  if (r.status !== 204) await json(r, "corregir el contrato");
}

/** Cambia el nombre o el mail de un destinatario que ya está en el documento (por su id: por mail, PandaDoc lo suma
    como otro). Vale en borrador, enviado o visto, mientras no haya firmado. */
export async function editarDestinatario(modo: ModoContrato, id: string, destinatarioId: string, cambios: Record<string, unknown>): Promise<void> {
  const r = await pd(modo, `/documents/${encodeURIComponent(id)}/recipients/recipient/${encodeURIComponent(destinatarioId)}`, {
    method: "PATCH", body: JSON.stringify(cambios),
  });
  if (r.status !== 204) await json(r, "cambiar el nombre o el mail del alumno en el contrato");
}

/** El PDF. Con la clave de producción y el documento firmado, el «protegido» (con su certificado). */
export interface DocumentoListado { id: string; name: string; status: string; date_modified?: string }

/** Los documentos de PandaDoc cuyo nombre tiene ese texto (los contratos que se mandaron también desde afuera de la app). */
export async function buscarDocumentos(modo: ModoContrato, texto: string): Promise<DocumentoListado[]> {
  const q = new URLSearchParams({ q: texto.slice(0, 80), count: "50", order_by: "-date_modified" });
  const j = await json<{ results?: DocumentoListado[] }>(await pd(modo, `/documents?${q}`), "buscar documentos");
  return j.results ?? [];
}

export async function pdfDocumento(modo: ModoContrato, id: string, firmado: boolean): Promise<ArrayBuffer> {
  const ruta = modo === "produccion" && firmado ? "download-protected" : "download";
  const r = await pd(modo, `/documents/${encodeURIComponent(id)}/${ruta}`);
  if (!r.ok) await json(r, "bajar el PDF");
  return r.arrayBuffer();
}

/* ---------- El aviso (webhook) ---------- */

/* document_completed_pdf_ready: el PDF firmado tarda unos segundos en generarse después de la firma (antes, 409). */
export const EVENTOS_AVISO = ["document_state_changed", "recipient_completed", "document_completed_pdf_ready", "document_deleted"];

export async function crearSuscripcion(modo: ModoContrato, url: string): Promise<{ id: string; clave: string }> {
  const j = await json<{ uuid?: string; shared_key?: string }>(await pd(modo, "/webhook-subscriptions", {
    method: "POST",
    body: JSON.stringify({ name: `Apicanta ERP (${modo})`, url, active: true, payload: ["metadata"], triggers: EVENTOS_AVISO }),
  }), "crear la suscripción al aviso");
  if (!j.uuid || !j.shared_key) throw new ErrorPandadoc(502, "PandaDoc no devolvió la suscripción con su clave.");
  return { id: j.uuid, clave: j.shared_key };
}

export async function borrarSuscripcion(modo: ModoContrato, id: string): Promise<void> {
  const r = await pd(modo, `/webhook-subscriptions/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!r.ok && r.status !== 404) await json(r, "borrar la suscripción");
}

/** PandaDoc firma el cuerpo CRUDO con HMAC-SHA256 y lo manda en ?signature= (hex). Vale cualquiera de las claves. */
export function firmaPandadocValida(cuerpo: string, firma: string | null, claves: string[]): boolean {
  if (!firma || !/^[0-9a-f]{64}$/i.test(firma)) return false;
  const dada = Buffer.from(firma, "hex");
  return claves.filter(Boolean).some((clave) => {
    const esperada = createHmac("sha256", clave).update(cuerpo).digest();
    return esperada.length === dada.length && timingSafeEqual(esperada, dada);
  });
}
