/* ==================================================================
   Wiki (Documentación) — lo que no depende de la base ni de la pantalla.

   Traída de Blue OS (lib/documentacion.ts y lib/videos-embebibles.ts) y
   adaptada: un documento es un ENLACE o un PDF subido; a la derecha se
   abre el documento de verdad, adentro de la app. Los de Google se
   muestran con su dirección `/preview`, que es el documento vivo: si
   alguien lo cambia en Drive, se ve cambiado al volver a abrirlo.
   ================================================================== */

import type { MiAcceso } from "./permisos";
import { esDueno, nivelEn } from "./permisos";

export interface SeccionWiki {
  id: string;
  nombre: string;
  descripcion: string | null;
  /** null = la lee todo el que entra. */
  areas: string[] | null;
  orden: number;
}

export interface DocumentoWiki {
  id: string;
  seccionId: string;
  titulo: string;
  enlace: string | null;
  archivoPath: string | null;
  archivoNombre: string | null;
  archivoTamano: number | null;
  grupo: string | null;
  orden: number;
  estado: "borrador" | "publicado";
  driveId: string | null;
  driveMime: string | null;
  driveModificado: string | null;
  carpetaId: string | null;
  quitadoDelDrive: boolean;
  textoEn: string | null;
  textoError: string | null;
  /** De qué página de Notion (del BOS) salió, y cuándo cambió allá. null = no es de Notion. */
  notionId?: string | null;
  notionEditado?: string | null;
  actualizadoEn: string;
  actualizadoPor: string | null;
}

/** Las columnas que lee la lista (el `texto` no: puede ser largo y sólo lo usa la búsqueda, que corre en la base). */
export const COLUMNAS_WIKI =
  'id, "seccionId", titulo, enlace, "archivoPath", "archivoNombre", "archivoTamano", grupo, orden, estado, "driveId", "driveMime", "driveModificado", "carpetaId", "quitadoDelDrive", "textoEn", "textoError", "notionId", "notionEditado", "actualizadoEn", "actualizadoPor"';

export interface CarpetaWiki {
  id: string;
  nombre: string;
  seccionId: string;
  activa: boolean;
  ultimaPasada: string | null;
  ultimoError: string | null;
  documentos: number;
}

/** El tope de un PDF: el mismo que declara el bucket (supabase/wiki.sql). */
export const MAX_PDF_BYTES = 100 * 1024 * 1024;

/** ¿Puede cambiar la wiki? La misma regla que wiki_edita() en la base: un dueño o quien edita Ajustes.
    Sólo decide qué botones se dibujan; el candado es la base. */
export function puedeEditarWiki(a: MiAcceso | null | undefined): boolean {
  return esDueno(a) || nivelEn(a, "ajustes") === 2;
}

/* ---------- Qué se puede mostrar adentro ----------
   Medido en Blue OS con curl contra cada proveedor: Google Docs, Hojas,
   Presentaciones y los archivos de Drive se dejan mostrar adentro de otra
   página con `/preview`; Notion, Coda y casi cualquier sitio con sesión, no.
   Cuando no se puede, la pantalla lo dice y ofrece abrirlo afuera: nunca un
   cuadro en blanco. */

export type TipoGoogle = "documento" | "hoja" | "presentacion" | "archivo" | "formulario";

export interface Embebible {
  tipo: TipoGoogle | "otro";
  nombre: string;
  /** La dirección para el visor, o null si no se deja mostrar. */
  embed: string | null;
  /** El id del archivo en Drive, si es de Google. */
  driveId: string | null;
}

const NOMBRE_TIPO: Record<TipoGoogle | "otro", string> = {
  documento: "Documento de Google", hoja: "Hoja de cálculo de Google", presentacion: "Presentación de Google",
  archivo: "Archivo de Drive", formulario: "Formulario de Google", otro: "Enlace",
};

export function embebibleDe(crudo: string | null | undefined): Embebible | null {
  if (!crudo) return null;
  let u: URL;
  try { u = new URL(crudo.trim()); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  if (host === "docs.google.com") {
    const m = /^\/(document|spreadsheets|presentation|forms)\/d\/([A-Za-z0-9_-]{10,})/.exec(u.pathname);
    if (!m) return { tipo: "otro", nombre: NOMBRE_TIPO.otro, embed: null, driveId: null };
    const tipo: TipoGoogle = m[1] === "document" ? "documento" : m[1] === "spreadsheets" ? "hoja" : m[1] === "presentation" ? "presentacion" : "formulario";
    /* Un formulario embebido se puede CONTESTAR desde acá: se abre afuera. */
    if (tipo === "formulario") return { tipo, nombre: NOMBRE_TIPO[tipo], embed: null, driveId: m[2] };
    return { tipo, nombre: NOMBRE_TIPO[tipo], embed: `https://docs.google.com/${m[1]}/d/${m[2]}/preview`, driveId: m[2] };
  }
  if (host === "drive.google.com") {
    const m = /^\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(u.pathname) ?? (u.pathname === "/open" ? [null, u.searchParams.get("id")] : null);
    const id = m?.[1];
    if (id && /^[A-Za-z0-9_-]{10,}$/.test(id)) return { tipo: "archivo", nombre: NOMBRE_TIPO.archivo, embed: `https://drive.google.com/file/d/${id}/preview`, driveId: id };
  }
  return { tipo: "otro", nombre: NOMBRE_TIPO.otro, embed: null, driveId: null };
}

/** El id de una carpeta de Drive a partir de su link (o el id pegado solo). null si no parece una carpeta. */
export function idDeCarpeta(crudo: string): string | null {
  const t = crudo.trim();
  if (/^[A-Za-z0-9_-]{15,}$/.test(t)) return t;
  let u: URL;
  try { u = new URL(t); } catch { return null; }
  if (u.hostname.toLowerCase() !== "drive.google.com") return null;
  const m = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(u.pathname);
  if (m) return m[1];
  const id = u.searchParams.get("id");
  return id && /^[A-Za-z0-9_-]{10,}$/.test(id) ? id : null;
}

/** El enlace para abrir un archivo de Drive según su tipo (lo que la persona abriría en Google). */
export function enlaceDeDrive(id: string, mime: string): string {
  if (mime === "application/vnd.google-apps.document") return `https://docs.google.com/document/d/${id}/edit`;
  if (mime === "application/vnd.google-apps.spreadsheet") return `https://docs.google.com/spreadsheets/d/${id}/edit`;
  if (mime === "application/vnd.google-apps.presentation") return `https://docs.google.com/presentation/d/${id}/edit`;
  return `https://drive.google.com/file/d/${id}/view`;
}

/** Los tipos de Drive que entran a la wiki. Imágenes, videos, zips y planillas de Excel sueltas no son documentación. */
export const MIMES_DE_WIKI = new Set([
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.spreadsheet",
  "application/vnd.google-apps.presentation",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
]);

/* ---------- Orden y subsecciones (igual que Blue OS) ---------- */

export function ordenarDocumentos<T extends Pick<DocumentoWiki, "orden" | "titulo" | "id">>(docs: T[]): T[] {
  return [...docs].sort((a, b) => a.orden - b.orden || a.titulo.localeCompare(b.titulo, "es") || a.id.localeCompare(b.id));
}

/** Las subsecciones, en el orden en que aparece su primer documento. Vacío = la sección no está dividida. */
export function gruposDe(docs: Pick<DocumentoWiki, "grupo">[]): string[] {
  const vistos: string[] = [];
  for (const d of docs) if (d.grupo && !vistos.includes(d.grupo)) vistos.push(d.grupo);
  return vistos;
}

/** El `orden` para que un documento quede AL FINAL de su subsección (o de la sección, sin subsección). */
export function ordenAlFinal(docs: Pick<DocumentoWiki, "grupo" | "orden">[], grupo: string | null): number {
  const suyos = docs.filter((d) => (d.grupo ?? null) === grupo).map((d) => d.orden);
  const todos = docs.map((d) => d.orden);
  const base = suyos.length ? suyos : todos;
  return base.length ? Math.max(...base) + 10 : 10;
}

/** Sin tildes y en minúsculas, para buscar por nombre. */
export const plano = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

/** «2,4 MB». */
export function pesoLegible(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "0 KB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("es-AR")} KB`;
}

/** Un id nuevo para una fila de la wiki. */
export const idWiki = (prefijo: "wdoc" | "wsec") => `${prefijo}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Parte un fragmento de la búsqueda («…la ⟦garantía⟧ es de…», marcado por wiki_buscar) en trozos normales y resaltados. */
export function trozosResaltados(fragmento: string): { texto: string; marcado: boolean }[] {
  const out: { texto: string; marcado: boolean }[] = [];
  const re = /⟦([^⟦⟧]*)⟧/g;
  let ultimo = 0;
  for (let m = re.exec(fragmento); m; m = re.exec(fragmento)) {
    if (m.index > ultimo) out.push({ texto: fragmento.slice(ultimo, m.index), marcado: false });
    out.push({ texto: m[1], marcado: true });
    ultimo = m.index + m[0].length;
  }
  if (ultimo < fragmento.length) out.push({ texto: fragmento.slice(ultimo), marcado: false });
  return out;
}
