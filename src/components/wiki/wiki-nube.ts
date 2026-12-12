"use client";

import { useCallback, useEffect, useState } from "react";
import { nube } from "@/lib/supabase";
import { cabeceras } from "@/components/webinars/useYoutube";
import { docValido, type DocNativo } from "@/lib/wiki-doc";
import {
  COLUMNAS_WIKI, idWiki, MAX_PDF_BYTES, plano, type CarpetaWiki, type DocumentoWiki, type SeccionWiki,
} from "@/lib/wiki";

/* ==================================================================
   La wiki desde el navegador. Secciones y documentos se leen y se cambian
   directo en la base con la sesión de quien mira (RLS de
   supabase/wiki.sql): lo que la base no deja ver, no llega. Lo del Drive
   (conectar, carpetas, actualizar) pasa por /api/wiki/*, que es lo único
   que tiene el permiso del Drive.

   ⚠️ Cuando la RLS frena un UPDATE, PostgREST no da error: devuelve cero
   filas. Por eso cada cambio pide `.select()` y trata «no volvió nada»
   como «no tenés permiso» (lección de Blue OS: la pantalla festejaba un
   guardado que no había pasado).

   Sin base (la app local), todo vive en este navegador con documentos de
   ejemplo, para poder mirarla y probarla.
   ================================================================== */

const BUCKET = "wiki-archivos";
const TOPE = 20_000;
const PAGINA = 1000;

export interface DatosWiki {
  secciones: SeccionWiki[];
  documentos: DocumentoWiki[];
  cargando: boolean;
  error: string | null;
  truncado: boolean;
  local: boolean;
}

function mensajeDeLaBase(m: string): string {
  if (m.includes("does not exist") || m.includes("schema cache")) return "Falta correr supabase/wiki.sql en la base.";
  if (m.includes("row-level security") || m.includes("permission denied")) return "Tu cuenta no puede cambiar la documentación.";
  if (m.includes("wiki_documentos_enlace_http")) return "La dirección tiene que empezar con http:// o https://.";
  if (m.includes("wiki_documentos_enlace_o_pdf")) return "Un documento es un enlace o un PDF, no las dos cosas.";
  return m;
}

/* ---------- La app local ---------- */

const CLAVE_LOCAL = "apicanta.wiki.v1";
interface Local { secciones: SeccionWiki[]; documentos: DocumentoWiki[] }

function documentoDeEjemplo(seccionId: string, titulo: string, enlace: string, orden: number, grupo: string | null = null): DocumentoWiki {
  return {
    id: idWiki("wdoc") + orden, seccionId, titulo, enlace, archivoPath: null, archivoNombre: null, archivoTamano: null,
    grupo, orden, estado: "publicado", driveId: null, driveMime: null, driveModificado: null, carpetaId: null,
    quitadoDelDrive: false, textoEn: null, textoError: null, actualizadoEn: new Date(Date.now() - orden * 3_600_000).toISOString(), actualizadoPor: null,
  };
}

function leerLocal(): Local {
  try {
    const crudo = localStorage.getItem(CLAVE_LOCAL);
    if (crudo) return JSON.parse(crudo) as Local;
  } catch { /* se arma de nuevo */ }
  const secciones: SeccionWiki[] = [
    { id: "wsec_general", nombre: "General", descripcion: "La visión, la oferta vigente y los códigos de conducta.", areas: null, orden: 10 },
    { id: "wsec_marketing", nombre: "Marketing", descripcion: null, areas: null, orden: 20 },
    { id: "wsec_ventas", nombre: "Ventas", descripcion: null, areas: null, orden: 30 },
    { id: "wsec_servicio", nombre: "Servicio", descripcion: null, areas: null, orden: 40 },
    { id: "wsec_operaciones", nombre: "Operaciones", descripcion: null, areas: null, orden: 50 },
  ];
  /* Un Google Doc que no existe: en la app local el visor muestra el aviso de Google; con la base se ven los documentos de verdad. */
  const doc = "https://docs.google.com/document/d/1A_qN8m2ko6hE2dFhCkc7ZrUhKqvJbHcp0MyVsbWvC3Q/edit";
  const documentos: DocumentoWiki[] = [
    documentoDeEjemplo("wsec_general", "Visión de Apicanta", doc, 10),
    documentoDeEjemplo("wsec_general", "Oferta vigente: precios, garantía y condiciones", doc, 20),
    documentoDeEjemplo("wsec_ventas", "Guión de llamada", doc, 10, "Llamadas"),
    documentoDeEjemplo("wsec_ventas", "Objeciones frecuentes y cómo rebatirlas", doc, 20, "Llamadas"),
    documentoDeEjemplo("wsec_ventas", "Manual de pagos", doc, 1010, "Cobros"),
    documentoDeEjemplo("wsec_servicio", "Roadmap del programa", doc, 10),
    documentoDeEjemplo("wsec_marketing", "Notion de webinars (no se deja mostrar)", "https://www.notion.so/apicanta/webinars", 10),
  ];
  return { secciones, documentos };
}

function guardarLocal(l: Local) {
  try { localStorage.setItem(CLAVE_LOCAL, JSON.stringify(l)); } catch { /* sin lugar: queda en memoria */ }
}

/* ---------- Leer ---------- */

export function useWiki(): DatosWiki & { releer: () => void; setDocumentos: (f: (d: DocumentoWiki[]) => DocumentoWiki[]) => void } {
  const [d, setD] = useState<DatosWiki>({ secciones: [], documentos: [], cargando: true, error: null, truncado: false, local: !nube });
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    if (!nube) {
      const l = leerLocal();
      Promise.resolve().then(() => { if (vivo) setD({ ...l, cargando: false, error: null, truncado: false, local: true }); });
      return () => { vivo = false; };
    }
    void (async () => {
      try {
        /* La base devuelve hasta 1000 filas por pedido: con el Drive entero son miles, así que se piden de a PAGINA
           hasta traer todo. Antes se cortaba en 1000 y el resto no aparecía ni se podía abrir por enlace. */
        const pagina = (desde: number) => nube!.from("wiki_documentos").select(COLUMNAS_WIKI).order("orden").order("titulo").order("id").range(desde, desde + PAGINA - 1);
        const [s, primera] = await Promise.all([
          nube!.from("wiki_secciones").select("id, nombre, descripcion, areas, orden").order("orden").order("nombre"),
          pagina(0),
        ]);
        if (!vivo) return;
        if (s.error) throw new Error(mensajeDeLaBase(s.error.message));
        if (primera.error) throw new Error(mensajeDeLaBase(primera.error.message));
        const filas = [...(primera.data ?? [])] as unknown as DocumentoWiki[];
        for (let ultima = filas.length; ultima === PAGINA && filas.length <= TOPE; ) {
          const r = await pagina(filas.length);
          if (!vivo) return;
          if (r.error) throw new Error(mensajeDeLaBase(r.error.message));
          filas.push(...((r.data ?? []) as unknown as DocumentoWiki[]));
          ultima = (r.data ?? []).length;
        }
        setD({ secciones: (s.data ?? []) as SeccionWiki[], documentos: filas.slice(0, TOPE), truncado: filas.length > TOPE, cargando: false, error: null, local: false });
      } catch (e) {
        if (vivo) setD((x) => ({ ...x, cargando: false, error: e instanceof Error ? e.message : String(e) }));
      }
    })();
    return () => { vivo = false; };
  }, [vuelta]);
  const releer = useCallback(() => setVuelta((x) => x + 1), []);
  const setDocumentos = useCallback((f: (docs: DocumentoWiki[]) => DocumentoWiki[]) => {
    setD((x) => {
      const documentos = f(x.documentos);
      if (!nube) guardarLocal({ secciones: x.secciones, documentos });
      return { ...x, documentos };
    });
  }, []);
  return { ...d, releer, setDocumentos };
}

/* ---------- Cambiar ---------- */

export type CamposDocumento = Partial<Pick<DocumentoWiki, "titulo" | "enlace" | "archivoPath" | "archivoNombre" | "archivoTamano" | "estado" | "grupo" | "orden" | "seccionId">>;

export async function crearDocumento(
  seccionId: string,
  d: { titulo: string; enlace?: string | null; archivo?: { path: string; nombre: string; tamano: number } | null; grupo?: string | null; orden?: number },
  quien: string,
): Promise<DocumentoWiki> {
  const fila = {
    id: idWiki("wdoc"), seccionId, titulo: d.titulo.trim().slice(0, 200), enlace: d.enlace?.trim() || null,
    archivoPath: d.archivo?.path ?? null, archivoNombre: d.archivo?.nombre ?? null, archivoTamano: d.archivo?.tamano ?? null,
    grupo: d.grupo ?? null, orden: d.orden ?? 10, estado: "publicado" as const, creadoPor: quien || null, actualizadoPor: quien || null,
  };
  if (!nube) {
    const doc: DocumentoWiki = {
      ...fila, driveId: null, driveMime: null, driveModificado: null, carpetaId: null, quitadoDelDrive: false,
      textoEn: null, textoError: null, actualizadoEn: new Date().toISOString(),
    };
    delete (doc as Partial<typeof fila>).creadoPor;
    return doc;
  }
  const r = await nube.from("wiki_documentos").insert(fila).select(COLUMNAS_WIKI).maybeSingle();
  if (r.error) throw new Error(mensajeDeLaBase(r.error.message));
  if (!r.data) throw new Error("No tenés permiso para agregar documentos.");
  return r.data as unknown as DocumentoWiki;
}

export async function guardarDocumento(doc: DocumentoWiki, campos: CamposDocumento, quien: string): Promise<DocumentoWiki> {
  if (!nube) return { ...doc, ...campos, actualizadoEn: new Date().toISOString(), actualizadoPor: quien || null };
  /* Si cambia el enlace, lo traído del Doc anterior ya no vale: la próxima pasada trae el nuevo. */
  const extra = campos.enlace !== undefined && campos.enlace !== doc.enlace ? { textoEn: null, texto: null, contenido: null } : {};
  const r = await nube.from("wiki_documentos").update({ ...campos, ...extra, actualizadoPor: quien || null }).eq("id", doc.id).select(COLUMNAS_WIKI).maybeSingle();
  if (r.error) throw new Error(mensajeDeLaBase(r.error.message));
  /* Cero filas = la RLS lo frenó (no es un error de PostgREST). */
  if (!r.data) throw new Error("No se guardó: tu cuenta no puede cambiar la documentación.");
  return r.data as unknown as DocumentoWiki;
}

export async function borrarDocumento(doc: DocumentoWiki): Promise<void> {
  if (!nube) return;
  const r = await nube.from("wiki_documentos").delete().eq("id", doc.id).select("id");
  if (r.error) throw new Error(mensajeDeLaBase(r.error.message));
  if (!r.data?.length) throw new Error("No se quitó: tu cuenta no puede cambiar la documentación.");
  /* El archivo, después de la fila: si fuera al revés y la fila no se borrara, quedaría apuntando a la nada. */
  if (doc.archivoPath) await borrarPdf(doc.archivoPath);
}

/* ---------- El Doc con la cara de la app ---------- */

const CLAVE_CONTENIDO = "apicanta.wiki.contenido.v1";
const enMemoria = new Map<string, DocNativo | null>();

/** El Google Doc en bloques (lo trae la pasada del Drive). null = todavía no está: se ve el de Google. */
export async function contenidoDe(doc: DocumentoWiki): Promise<DocNativo | null> {
  const clave = `${doc.id}|${doc.textoEn ?? ""}|${doc.driveModificado ?? ""}|${doc.notionEditado ?? ""}`;
  if (enMemoria.has(clave)) return enMemoria.get(clave)!;
  let x: unknown = null;
  if (!nube) {
    try { x = (JSON.parse(localStorage.getItem(CLAVE_CONTENIDO) ?? "{}") as Record<string, unknown>)[doc.id] ?? null; } catch { x = null; }
  } else {
    const r = await nube.from("wiki_documentos").select("contenido").eq("id", doc.id).maybeSingle();
    if (r.error) throw new Error(mensajeDeLaBase(r.error.message));
    x = (r.data as { contenido: unknown } | null)?.contenido ?? null;
  }
  const out = docValido(x) && (x.bloques.length > 0 || !x.error) ? x : null;
  enMemoria.set(clave, out);
  return out;
}

/* ---------- Las imágenes de Notion ---------- */

const BUCKET_IMAGENES = "wiki-imagenes";

/** Las imágenes que la pasada de Notion copió al bucket (`wiki-img:<ruta>`), firmadas por una hora. Las que no se pueden, no vuelven. */
export async function firmarImagenes(rutas: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!nube || !rutas.length) return out;
  const r = await nube.storage.from(BUCKET_IMAGENES).createSignedUrls(rutas, 3600);
  for (const x of r.data ?? []) if (x.path && x.signedUrl) out.set(x.path, x.signedUrl);
  return out;
}

/* ---------- Los PDFs ---------- */

export async function subirPdf(seccionId: string, file: File): Promise<{ path: string; nombre: string; tamano: number }> {
  if (file.type !== "application/pdf") throw new Error("Sólo se pueden subir archivos PDF.");
  if (file.size > MAX_PDF_BYTES) throw new Error("El PDF pasa los 100 MB. Subilo a Drive y pegá el enlace.");
  const path = `${seccionId}/${crypto.randomUUID()}.pdf`;
  if (!nube) throw new Error("En la app local no se pueden subir PDFs: pegá un enlace.");
  const r = await nube.storage.from(BUCKET).upload(path, file, { contentType: "application/pdf", upsert: false, cacheControl: "3600" });
  if (r.error) throw new Error(mensajeDeLaBase(r.error.message));
  return { path, nombre: file.name, tamano: file.size };
}

export async function urlDelPdf(path: string): Promise<string | null> {
  if (!nube) return null;
  const r = await nube.storage.from(BUCKET).createSignedUrl(path, 3600);
  return r.error ? null : r.data?.signedUrl ?? null;
}

export async function borrarPdf(path: string): Promise<void> {
  if (!nube) return;
  await nube.storage.from(BUCKET).remove([path]);
}

/* ---------- Buscar adentro ---------- */

export interface Resultado { id: string; fragmento: string }

/** Busca adentro del texto de los documentos (lo trae el Drive). En la app local, sólo por nombre. */
export async function buscarAdentro(q: string, documentos: DocumentoWiki[]): Promise<Resultado[]> {
  const t = q.trim();
  if (t.length < 2) return [];
  if (!nube) {
    const p = plano(t);
    return documentos.filter((d) => plano(d.titulo).includes(p)).map((d) => ({ id: d.id, fragmento: d.titulo }));
  }
  const r = await nube.rpc("wiki_buscar", { q: t, tope: 40 });
  if (r.error) throw new Error(mensajeDeLaBase(r.error.message));
  return ((r.data ?? []) as { id: string; fragmento: string }[]).map((x) => ({ id: x.id, fragmento: x.fragmento ?? "" }));
}

/* ---------- El Drive (por el servidor) ---------- */

export interface EstadoDrive {
  configurado: boolean;
  /** Está cargado el cliente propio de la empresa (lib/google-empresa.ts). */
  clienteEmpresa?: boolean;
  /** Con qué cliente se conectó lo que está guardado. */
  conectadoCon?: "empresa" | "youtube" | null;
  /** El permiso guardado deja editar los documentos (para los cambios que aprueba la gente). */
  puedeEditar?: boolean;
  /** Julieta puede crear eventos en ese calendario. */
  puedeAgendar?: boolean;
  conectado: boolean;
  cuenta: string | null;
  conectadoPor: string | null;
  conectadoEn: string | null;
  carpetas: CarpetaWiki[];
  ultimaPasada: string | null;
  /** La copia semanal: permiso de sólo lectura del Drive y lo último de cada copia. */
  respaldo?: {
    conectado: boolean;
    soloLectura: boolean | null;
    cuenta: string | null;
    conectadoEn: string | null;
    base: CopiaSemanal | null;
    drive: CopiaSemanal | null;
  };
}

export interface CopiaSemanal { tipo: "base" | "drive"; terminoEn: string; ok: boolean; resumen: string }

async function api<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(ruta, { ...init, cache: "no-store", headers: { "Content-Type": "application/json", ...(await cabeceras()), ...(init.headers ?? {}) } });
  } catch {
    throw new Error("No hay conexión con la app.");
  }
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !j) throw new Error(j?.error ?? `La app respondió ${r.status}.`);
  return j;
}

export const estadoDrive = () => api<EstadoDrive>("/api/wiki/drive");
export const conectarDrive = (quien: string) => api<{ url: string }>("/api/wiki/drive", { method: "POST", body: JSON.stringify({ volver: "/documentacion", quien }) });
export const conectarRespaldo = (quien: string) => api<{ url: string }>("/api/wiki/drive", { method: "POST", body: JSON.stringify({ volver: "/documentacion", quien, para: "respaldo" }) });
/** Un enlace firmado (2 h) para ver adentro de la app un PDF u otro archivo subido a Drive, traído con el Drive de la empresa. */
export const urlDelArchivo = (id: string) => api<{ url: string }>("/api/wiki/archivo", { method: "POST", body: JSON.stringify({ id }) }).then((x) => x.url);
export const desconectarDrive = () => api<{ ok: true }>("/api/wiki/drive", { method: "DELETE" });
export const agregarCarpeta = (link: string, seccionId: string) =>
  api<{ ok: true; carpeta: CarpetaWiki; resultado: ResultadoPasada }>("/api/wiki/carpetas", { method: "POST", body: JSON.stringify({ link, seccionId }) });
export const quitarCarpeta = (id: string) => api<{ ok: true }>(`/api/wiki/carpetas?id=${encodeURIComponent(id)}`, { method: "DELETE" });
export const actualizarDesdeDrive = () => api<{ ok: true; resultado: ResultadoPasada }>("/api/wiki/sincronizar", { method: "POST", body: "{}" });

export interface ResultadoPasada {
  carpetas: number;
  nuevos: number;
  renombrados: number;
  movidos?: number;
  textos: number;
  quitados: number;
  errores: string[];
}

/* ---------- El Notion del BOS (por el servidor) ---------- */

export interface EstadoNotion {
  conectado: boolean;
  espacio: string | null;
  baseId: string | null;
  conectadoPor: string | null;
  conectadoEn: string | null;
  documentos: number;
  sinTraer: number;
  ultimaPasada: string | null;
}

export interface ResultadoNotion { areas: number; nuevos: number; actualizados: number; contenidos: number; quitados: number; pendientes: number; errores: string[] }

export const estadoNotion = () => api<EstadoNotion>("/api/wiki/notion");
export const conectarNotion = (token: string, base: string, quien: string) =>
  api<{ ok: true; base: string; resultado: ResultadoNotion }>("/api/wiki/notion", { method: "POST", body: JSON.stringify({ accion: "conectar", token, base, quien }) });
export const actualizarDesdeNotion = () => api<{ ok: true; resultado: ResultadoNotion }>("/api/wiki/notion", { method: "POST", body: JSON.stringify({ accion: "actualizar" }) });
export const desconectarNotion = () => api<{ ok: true }>("/api/wiki/notion", { method: "DELETE" });
