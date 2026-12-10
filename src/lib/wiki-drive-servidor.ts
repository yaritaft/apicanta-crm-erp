import type { SupabaseClient } from "@supabase/supabase-js";
import { embebibleDe, enlaceDeDrive, idWiki, MIMES_DE_WIKI } from "./wiki";
import { docDeGoogle, VERSION_DOC, type DocNativo } from "./wiki-doc";
import { clienteDe, clienteParaConectar, renovarConCliente } from "./google-empresa";

/* ==================================================================
   La wiki y el Drive de la empresa, del lado del servidor.

   Alguien con acceso al Drive de Apicanta entra una vez con Google
   (Documentación → Drive → Conectar) y le da a la app permiso de SÓLO
   LECTURA. El permiso (un refresh token) queda en `drive_conexion`, que no
   se lee desde el navegador. Desde el 08/12 usa el cliente OAuth propio de
   la empresa si está cargado (lib/google-empresa.ts, vuelta
   /api/google/callback, pide todo lo de la empresa); si no, el de YouTube
   (GOOGLE_CLIENT_ID, vuelta /api/youtube/callback, sólo el Drive).
   `drive_conexion.cliente` dice con cuál se renueva.

   La pasada (cron cada 15 minutos y el botón «Actualizar ahora"):
     · recorre cada carpeta seguida y sus subcarpetas (la subcarpeta es la
       subsección del documento);
     · agrega los documentos nuevos, trae los nombres que cambiaron en
       Drive (si en la app no los renombraron a mano) y marca los que ya
       no están (no los borra);
     · trae el texto de los que cambiaron, para buscar adentro y para la IA.
   El documento en sí no se copia: el visor muestra el de Drive, vivo.
   ================================================================== */

export const PERMISO_DRIVE = "https://www.googleapis.com/auth/drive.readonly";

const TOKEN = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3";
const ESPERA_MS = 15_000;
const CARPETA = "application/vnd.google-apps.folder";
const ATAJO = "application/vnd.google-apps.shortcut";
/** Para que una pasada entre en el tiempo de una función: el resto, en la siguiente. */
const TOPE_ARCHIVOS = 3000;
const TOPE_TEXTOS_POR_PASADA = 80;
export const TIEMPO_PARA_TEXTOS_MS = 210_000;
const TOPE_TEXTO = 400_000;
const PROFUNDIDAD = 4;

export const driveConfigurado = () => clienteParaConectar() !== null;

/* ---------- El permiso ---------- */

export interface ConexionDrive { refreshToken: string; cuenta: string | null; conectadoPor: string | null; conectadoEn: string | null; cliente: string | null; permisos: string | null }

export async function conexionDrive(db: SupabaseClient): Promise<ConexionDrive | null> {
  const r = await db.from("drive_conexion").select('"refreshToken", cuenta, "conectadoPor", "conectadoEn", cliente, permisos').eq("id", "drive").maybeSingle();
  if (r.error || !r.data) return null;
  return r.data as ConexionDrive;
}

let enMemoria: { token: string; vence: number; refresh: string } | null = null;

export async function tokenDrive(refresh: string, cliente?: string | null): Promise<string | { error: string }> {
  if (enMemoria && enMemoria.refresh === refresh && enMemoria.vence > Date.now() + 60_000) return enMemoria.token;
  const c = clienteDe(cliente);
  if (!c) return { error: cliente === "empresa" ? "Falta GOOGLE_EMPRESA_CLIENT_ID / SECRET en el proyecto." : "Falta GOOGLE_CLIENT_ID / SECRET en el proyecto." };
  const r = await renovarConCliente(c, refresh);
  if ("error" in r) return { error: r.vencido ? "El permiso del Drive se venció o lo sacaron: hay que volver a conectarlo." : "No pude renovar el permiso del Drive." };
  enMemoria = { token: r.acceso, vence: r.vence, refresh };
  return r.acceso;
}

async function pedir<T>(acceso: string, ruta: string): Promise<T | { error: string; status?: number }> {
  const r = await fetch(`${API}${ruta}`, { headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS) }).catch(() => null);
  if (!r) return { error: "Google Drive no contestó a tiempo." };
  if (!r.ok) {
    const j = (await r.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
    const razon = j?.error?.errors?.[0]?.reason;
    if (razon === "accessNotConfigured" || r.status === 403 && (j?.error?.message ?? "").includes("has not been used")) {
      return { error: "La Google Drive API no está activada en el proyecto de Google Cloud de la app.", status: 403 };
    }
    if (r.status === 404) return { error: "El Drive conectado no ve esa carpeta o archivo (¿está compartido con esa cuenta?).", status: 404 };
    return { error: j?.error?.message ?? `Google Drive respondió ${r.status}.`, status: r.status };
  }
  return (await r.json()) as T;
}

export async function cuentaDeDrive(acceso: string): Promise<string | null> {
  const j = await pedir<{ user?: { emailAddress?: string } }>(acceso, "/about?fields=user(emailAddress)");
  return "error" in j ? null : j.user?.emailAddress ?? null;
}

export interface ArchivoDrive { id: string; name: string; mimeType: string; modifiedTime?: string; shortcutDetails?: { targetId?: string; targetMimeType?: string } }

export async function carpetaDeDrive(acceso: string, id: string): Promise<{ id: string; nombre: string } | { error: string }> {
  const j = await pedir<ArchivoDrive>(acceso, `/files/${encodeURIComponent(id)}?fields=id,name,mimeType&supportsAllDrives=true`);
  if ("error" in j) return { error: j.error };
  if (j.mimeType !== CARPETA) return { error: "Ese link no es de una carpeta de Drive." };
  return { id: j.id, nombre: j.name };
}

async function hijos(acceso: string, carpeta: string): Promise<ArchivoDrive[] | { error: string }> {
  return listar(acceso, `'${carpeta.replace(/'/g, "\\'")}' in parents and trashed = false`);
}

async function listar(acceso: string, consulta: string, extra: Record<string, string> = {}): Promise<ArchivoDrive[] | { error: string }> {
  const out: ArchivoDrive[] = [];
  let pagina: string | undefined;
  do {
    const q = new URLSearchParams({
      q: consulta,
      fields: "nextPageToken, files(id, name, mimeType, modifiedTime, shortcutDetails)",
      pageSize: "1000", supportsAllDrives: "true", includeItemsFromAllDrives: "true", orderBy: "folder,name_natural",
      ...extra,
      ...(pagina ? { pageToken: pagina } : {}),
    });
    const j = await pedir<{ files?: ArchivoDrive[]; nextPageToken?: string }>(acceso, `/files?${q}`);
    if ("error" in j) return { error: j.error };
    out.push(...(j.files ?? []));
    pagina = j.nextPageToken;
  } while (pagina && out.length < TOPE_ARCHIVOS);
  return out;
}

/** «Todo el Drive» (la carpeta `root`): Mi unidad, más lo compartido con la cuenta y las unidades compartidas,
    cada uno como una subcarpeta más. Lo que falla de los extras no frena Mi unidad. */
export const TODO_EL_DRIVE = "root";
export const COMPARTIDO = "Compartido conmigo";
export const UNIDADES = "Unidades compartidas";

async function raicesExtra(acceso: string): Promise<{ archivos: ArchivoDrive[]; carpetas: { id: string; camino: string[] }[] }> {
  const archivos: ArchivoDrive[] = [];
  const carpetas: { id: string; camino: string[] }[] = [];
  const compartido = await listar(acceso, "sharedWithMe = true and trashed = false", { orderBy: "folder,name_natural" });
  if (!("error" in compartido)) {
    for (const a of compartido) {
      if (a.mimeType === CARPETA) carpetas.push({ id: a.id, camino: [COMPARTIDO, a.name.trim()] });
      else archivos.push(a);
    }
  }
  let pagina: string | undefined;
  do {
    const q = new URLSearchParams({ pageSize: "100", fields: "nextPageToken, drives(id, name)", ...(pagina ? { pageToken: pagina } : {}) });
    const j = await pedir<{ drives?: { id: string; name: string }[]; nextPageToken?: string }>(acceso, `/drives?${q}`);
    if ("error" in j) break;
    for (const d of j.drives ?? []) carpetas.push({ id: d.id, camino: [UNIDADES, d.name.trim()] });
    pagina = j.nextPageToken;
  } while (pagina);
  return { archivos, carpetas };
}

export interface Encontrado { archivo: ArchivoDrive; grupo: string | null; posicion: number }

/** Todo lo de una carpeta y sus subcarpetas que es documentación, con su subsección (el camino de subcarpetas). */
export async function recorrer(acceso: string, raiz: string): Promise<Encontrado[] | { error: string }> {
  const out: Encontrado[] = [];
  const cola: { id: string; camino: string[]; nivel: number }[] = [{ id: raiz, camino: [], nivel: 0 }];
  const vistas = new Set<string>([raiz]);
  const sueltos: { archivo: ArchivoDrive; camino: string[] }[] = [];
  const anotados = new Set<string>();
  if (raiz === TODO_EL_DRIVE) {
    const extra = await raicesExtra(acceso);
    for (const c of extra.carpetas) if (!vistas.has(c.id)) { vistas.add(c.id); cola.push({ id: c.id, camino: c.camino, nivel: 1 }); }
    for (const a of extra.archivos) sueltos.push({ archivo: a, camino: [COMPARTIDO] });
  }
  const anotar = (a: ArchivoDrive, camino: string[]) => {
    /* Un atajo cuenta como el archivo al que apunta. */
    const real: ArchivoDrive = a.mimeType === ATAJO && a.shortcutDetails?.targetId
      ? { ...a, id: a.shortcutDetails.targetId, mimeType: a.shortcutDetails.targetMimeType ?? "" }
      : a;
    if (!MIMES_DE_WIKI.has(real.mimeType) || anotados.has(real.id) || a.name === MARCA_TEMPORAL) return;
    anotados.add(real.id);
    out.push({ archivo: real, grupo: camino.length ? camino.join(" / ").slice(0, 120) : null, posicion: out.length });
  };
  while (cola.length && out.length < TOPE_ARCHIVOS) {
    const c = cola.shift()!;
    const lista = await hijos(acceso, c.id);
    if ("error" in lista) {
      if (c.nivel === 0) return lista;
      continue; // una subcarpeta que falla no tumba la pasada entera
    }
    for (const a of lista) {
      if (a.mimeType === CARPETA) {
        if (c.nivel < PROFUNDIDAD && !vistas.has(a.id)) { vistas.add(a.id); cola.push({ id: a.id, camino: [...c.camino, a.name.trim()], nivel: c.nivel + 1 }); }
        continue;
      }
      anotar(a, c.camino);
    }
  }
  for (const s of sueltos) if (out.length < TOPE_ARCHIVOS) anotar(s.archivo, s.camino);
  return out;
}

/** El texto de un archivo de Google (Docs y Presentaciones en texto; Hojas, la primera en CSV). null si no tiene. */
export async function textoDe(acceso: string, a: { id: string; mimeType: string }): Promise<{ texto: string } | { error: string } | null> {
  const formato = a.mimeType === "application/vnd.google-apps.document" || a.mimeType === "application/vnd.google-apps.presentation"
    ? "text/plain" : a.mimeType === "application/vnd.google-apps.spreadsheet" ? "text/csv" : null;
  if (!formato) return archivoATexto(acceso, a);
  const r = await fetch(`${API}/files/${encodeURIComponent(a.id)}/export?mimeType=${encodeURIComponent(formato)}`, {
    headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
  }).catch(() => null);
  if (!r) return { error: "Google Drive no contestó a tiempo." };
  if (!r.ok) return { error: r.status === 403 ? "El documento es muy grande para traer su texto." : `Google Drive respondió ${r.status}.` };
  const texto = (await r.text()).replace(/\u0000/g, "").slice(0, TOPE_TEXTO);
  return { texto };
}

const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const TOPE_DESCARGA = 30_000_000;
/** Los formatos a los que se les trae el texto: los de Google y, desde el 08/12, PDF y Word. */
const CON_TEXTO = ["application/vnd.google-apps.document", "application/vnd.google-apps.presentation", "application/vnd.google-apps.spreadsheet", PDF, DOCX];

/** El texto de un PDF o un Word subido a Drive: se baja el archivo y se lee acá (Drive no exporta esos formatos).
    Un PDF escaneado (sólo imágenes) no tiene texto: queda vacío. */
async function archivoATexto(acceso: string, a: { id: string; mimeType: string }): Promise<{ texto: string } | { error: string } | null> {
  if (a.mimeType !== PDF && a.mimeType !== DOCX) return null;
  const r = await fetch(`${API}/files/${encodeURIComponent(a.id)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS * 2),
  }).catch(() => null);
  if (!r) return { error: "Google Drive no contestó a tiempo." };
  if (!r.ok) return { error: `Google Drive respondió ${r.status}.` };
  if (Number(r.headers.get("content-length") ?? 0) > TOPE_DESCARGA) return { error: "El archivo es muy grande para traer su texto." };
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.byteLength > TOPE_DESCARGA) return { error: "El archivo es muy grande para traer su texto." };
  try {
    let texto: string;
    if (a.mimeType === PDF) {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(bytes);
      const leido = await extractText(pdf, { mergePages: false });
      texto = (leido.text as string[]).join("\n\n");
    } else {
      const mammoth = await import("mammoth");
      texto = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
    }
    texto = texto.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").trim().slice(0, TOPE_TEXTO);
    /* Casi nada de texto en un PDF = escaneado: lo lee Google. */
    if (a.mimeType === PDF && texto.replace(/\s+/g, "").length < 40) return await textoPorOcr(acceso, a.id);
    return { texto };
  } catch (e) {
    return { error: `No se pudo leer el ${a.mimeType === PDF ? "PDF" : "Word"}: ${e instanceof Error ? e.message.slice(0, 120) : "error"}.` };
  }
}

/** Un PDF escaneado (sólo imágenes) no tiene texto adentro: se lo hace leer a Google (OCR). Drive lo convierte a un
    Google Doc temporal al lado del original, se le saca el texto y se borra en el momento. Google lee hasta las
    primeras páginas de PDFs chicos; lo que no pueda queda anotado en textoError. */
export const MARCA_TEMPORAL = "[lectura temporal de la wiki, se borra sola]";
async function textoPorOcr(acceso: string, id: string): Promise<{ texto: string } | { error: string }> {
  const cab = { Authorization: `Bearer ${acceso}`, "Content-Type": "application/json" };
  const r = await fetch(`${API}/files/${encodeURIComponent(id)}/copy?ocrLanguage=es&supportsAllDrives=true&fields=id`, {
    method: "POST", headers: cab, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS * 4),
    body: JSON.stringify({ name: MARCA_TEMPORAL, mimeType: DOC }),
  }).catch(() => null);
  if (!r) return { error: "Google no contestó al leer el PDF escaneado." };
  if (!r.ok) return { error: `Es un PDF escaneado y Google no lo pudo leer (respondió ${r.status}).` };
  const copia = ((await r.json().catch(() => null)) as { id?: string } | null)?.id;
  if (!copia) return { error: "Es un PDF escaneado y Google no lo pudo leer." };
  try {
    const t = await fetch(`${API}/files/${encodeURIComponent(copia)}/export?mimeType=text%2Fplain`, {
      headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS * 2),
    }).catch(() => null);
    if (!t?.ok) return { error: "Es un PDF escaneado y Google no lo pudo leer." };
    const texto = (await t.text()).replace(/\u0000/g, "").replace(/^\uFEFF/, "").trim().slice(0, TOPE_TEXTO);
    return texto.length ? { texto } : { error: "Es un PDF de imágenes sin texto que se pueda leer." };
  } finally {
    await fetch(`${API}/files/${encodeURIComponent(copia)}?supportsAllDrives=true`, {
      method: "DELETE", headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
    }).catch(() => null);
  }
}

const DOC = "application/vnd.google-apps.document";
const TOPE_HTML = 12_000_000;

/** Un Google Doc en bloques para verlo con la cara de la app. null si no es un Doc. */
export async function contenidoDe(acceso: string, a: { id: string; mimeType: string }): Promise<DocNativo | null> {
  if (a.mimeType !== DOC) return null;
  const r = await fetch(`${API}/files/${encodeURIComponent(a.id)}/export?mimeType=text%2Fhtml`, {
    headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
  }).catch(() => null);
  const vacio = (error: string): DocNativo => ({ v: VERSION_DOC, bloques: [], error });
  if (!r) return vacio("Google Drive no contestó a tiempo.");
  if (!r.ok) return vacio(r.status === 403 ? "El documento es muy grande para traerlo." : `Google Drive respondió ${r.status}.`);
  const html = await r.text();
  if (html.length > TOPE_HTML) return vacio("El documento es muy grande para verlo acá.");
  try { return docDeGoogle(html); } catch { return vacio("No se pudo leer el documento."); }
}

/** Trae texto (para buscar) y contenido (para verlo) de un archivo, y lo guarda en su fila. */
async function traerUno(db: SupabaseClient, acceso: string, f: { id: string; driveId: string; driveMime: string }): Promise<boolean> {
  const [t, contenido] = await Promise.all([textoDe(acceso, { id: f.driveId, mimeType: f.driveMime }), contenidoDe(acceso, { id: f.driveId, mimeType: f.driveMime })]);
  const ahora = new Date().toISOString();
  const fila: Record<string, unknown> = t === null ? { textoEn: ahora, textoError: null } : "error" in t ? { textoEn: ahora, textoError: t.error } : { texto: t.texto, textoEn: ahora, textoError: null };
  fila.contenido = contenido;
  const r = await db.from("wiki_documentos").update(fila).eq("id", f.id);
  return !r.error && Boolean(t && !("error" in t));
}

/** Falta traer: nunca se trajo, cambió en Drive, o es un Doc sin su contenido (lo de antes del 07/12). */
const FALTA_TRAER = `textoEn.is.null,and(driveMime.eq.${DOC},contenido.is.null)`;

/* ---------- La pasada ---------- */

export interface ResultadoPasada { carpetas: number; nuevos: number; renombrados: number; textos: number; quitados: number; errores: string[] }

interface FilaExistente {
  id: string; titulo: string; grupo: string | null; "driveId": string | null; "driveNombre": string | null; "driveModificado": string | null;
  "textoEn": string | null; "carpetaId": string | null; "quitadoDelDrive": boolean; "seccionId": string;
}

const COLUMNAS_EXISTENTE = 'id, titulo, grupo, "driveId", "driveNombre", "driveModificado", "textoEn", "carpetaId", "quitadoDelDrive", "seccionId"';
/** Los ids van en la URL de la consulta: de a muchos, la URL se pasa de largo y la base contesta «Bad Request».
    Por eso se piden en tandas. */
export const TANDA_IDS = 150;
export async function existentesPorArchivo(db: SupabaseClient, ids: string[]): Promise<{ data: unknown[]; error: { message: string } | null }> {
  const data: unknown[] = [];
  for (let i = 0; i < ids.length; i += TANDA_IDS) {
    const r = await db.from("wiki_documentos").select(COLUMNAS_EXISTENTE).in("driveId", ids.slice(i, i + TANDA_IDS));
    if (r.error) return { data, error: r.error };
    data.push(...(r.data ?? []));
  }
  return { data, error: null };
}

/** Drive manda «2026-12-01T18:23:02.782Z» y la base devuelve «2026-12-01 18:23:02.782+00»: se comparan como fechas.
    Comparadas como texto nunca coincidían, y cada pasada tocaba todos los archivos y volvía a pedir todos los textos. */
export function cambioLaFecha(guardada: string | null, deDrive: string): boolean {
  if (!guardada) return true;
  const a = Date.parse(guardada.includes("T") ? guardada : guardada.replace(" ", "T").replace(/\+00$/, "Z"));
  const b = Date.parse(deDrive);
  return Number.isNaN(a) || Number.isNaN(b) ? guardada !== deDrive : a !== b;
}

/** Sólo los textos, sin recorrer el Drive: lee lo que falta (de cualquier carpeta) de a varios a la vez hasta que se
    acaba el tiempo. Recorrer «Mi unidad» entera se comía casi toda la pasada de 15 minutos y quedaban miles de PDFs
    sin leer (10 por hora). Corre sola cada 5 minutos (cron wiki-textos). */
export const TIEMPO_SOLO_TEXTOS_MS = 240_000;
const A_LA_VEZ = 4;
export async function pasadaTextos(db: SupabaseClient): Promise<{ leidos: number; conTexto: number; quedan: number | null; errores: string[] }> {
  const res = { leidos: 0, conTexto: 0, quedan: null as number | null, errores: [] as string[] };
  const inicio = Date.now();
  const c = await conexionDrive(db);
  if (!c) { res.errores.push("El Drive no está conectado."); return res; }
  const acceso = await tokenDrive(c.refreshToken, c.cliente);
  if (typeof acceso !== "string") { res.errores.push(acceso.error); return res; }
  const pendientes = () => db.from("wiki_documentos").select('id, "driveId", "driveMime"', { count: "exact" })
    .not("driveId", "is", null).or(FALTA_TRAER).eq("quitadoDelDrive", false).in("driveMime", CON_TEXTO)
    .order("textoEn", { ascending: true, nullsFirst: true }).order("id");
  const enCurso = new Set<string>();
  while (Date.now() - inicio < TIEMPO_SOLO_TEXTOS_MS) {
    const r = await pendientes().limit(40);
    if (r.error) { res.errores.push(r.error.message); break; }
    res.quedan = r.count ?? null;
    const tanda = ((r.data ?? []) as { id: string; driveId: string; driveMime: string }[]).filter((f) => !enCurso.has(f.id));
    if (!tanda.length) break;
    const cola = [...tanda];
    await Promise.all(Array.from({ length: A_LA_VEZ }, async () => {
      for (let f = cola.shift(); f; f = cola.shift()) {
        if (Date.now() - inicio >= TIEMPO_SOLO_TEXTOS_MS) return;
        /* Lo que falla igual queda con textoEn y su error: no se vuelve a pedir en cada vuelta. */
        enCurso.add(f.id);
        res.leidos += 1;
        if (await traerUno(db, acceso, f)) res.conTexto += 1;
      }
    }));
  }
  if (res.quedan !== null) res.quedan = Math.max(0, res.quedan - res.leidos);
  return res;
}

export async function pasadaDrive(db: SupabaseClient, opciones: { soloCarpeta?: string; sinTextos?: boolean } = {}): Promise<ResultadoPasada> {
  const res: ResultadoPasada = { carpetas: 0, nuevos: 0, renombrados: 0, textos: 0, quitados: 0, errores: [] };
  const inicio = Date.now();
  /* Leer textos (un PDF grande tarda) sólo mientras quede tiempo: la función corta a los 5 minutos y lo que falta
     queda para la pasada siguiente. */
  const quedaTiempo = () => Date.now() - inicio < TIEMPO_PARA_TEXTOS_MS;
  const c = await conexionDrive(db);
  if (!c) { res.errores.push("El Drive no está conectado."); return res; }
  const acceso = await tokenDrive(c.refreshToken, c.cliente);
  if (typeof acceso !== "string") { res.errores.push(acceso.error); return res; }

  let q = db.from("wiki_carpetas").select('id, nombre, "seccionId", activa').eq("activa", true);
  if (opciones.soloCarpeta) q = q.eq("id", opciones.soloCarpeta);
  const carpetas = await q;
  if (carpetas.error) { res.errores.push(carpetas.error.message); return res; }

  /* El cron de cada 15 minutos sólo recorre: los textos los lee pasadaTextos. */
  let textosQueQuedan = opciones.sinTextos ? 0 : TOPE_TEXTOS_POR_PASADA;
  for (const carpeta of (carpetas.data ?? []) as { id: string; nombre: string; seccionId: string }[]) {
    res.carpetas += 1;
    const encontrados = await recorrer(acceso, carpeta.id);
    if ("error" in encontrados) {
      res.errores.push(`${carpeta.nombre || carpeta.id}: ${encontrados.error}`);
      await db.from("wiki_carpetas").update({ ultimaPasada: new Date().toISOString(), ultimoError: encontrados.error }).eq("id", carpeta.id);
      continue;
    }
    const ids = encontrados.map((e) => e.archivo.id);
    /* Lo que ya está: lo de esta carpeta y cualquier documento con alguno de estos archivos (pudo cargarse a mano o por otra carpeta). */
    const [deEsta, porArchivo] = await Promise.all([
      db.from("wiki_documentos").select(COLUMNAS_EXISTENTE).eq("carpetaId", carpeta.id),
      existentesPorArchivo(db, ids),
    ]);
    if (deEsta.error || porArchivo.error) { res.errores.push((deEsta.error ?? porArchivo.error)!.message); continue; }
    const porDrive = new Map<string, FilaExistente>();
    for (const f of [...(deEsta.data ?? []), ...(porArchivo.data ?? [])] as FilaExistente[]) if (f.driveId) porDrive.set(f.driveId, f);

    /* El orden de los nuevos: cada subsección en un bloque de mil, en el orden en que aparece en Drive. */
    const bloques = new Map<string, number>();
    const nuevos: Record<string, unknown>[] = [];
    for (const e of encontrados) {
      const a = e.archivo;
      const ya = porDrive.get(a.id);
      if (!ya) {
        const clave = e.grupo ?? "";
        if (!bloques.has(clave)) bloques.set(clave, bloques.size);
        nuevos.push({
          id: idWiki("wdoc"), seccionId: carpeta.seccionId, titulo: a.name.trim().slice(0, 200) || "Sin nombre",
          enlace: enlaceDeDrive(a.id, a.mimeType), grupo: e.grupo, orden: bloques.get(clave)! * 1000 + (e.posicion + 1) * 10,
          estado: "publicado", driveId: a.id, driveMime: a.mimeType, driveNombre: a.name, driveModificado: a.modifiedTime ?? null,
          carpetaId: carpeta.id, creadoPor: "Drive", actualizadoPor: "Drive",
        });
        continue;
      }
      const cambios: Record<string, unknown> = {};
      if (ya.driveNombre !== a.name) {
        /* Si en la app no lo renombraron (el título sigue siendo el de Drive), se trae el nombre nuevo. */
        if (!ya.driveNombre || ya.titulo === ya.driveNombre) { cambios.titulo = a.name.trim().slice(0, 200) || ya.titulo; res.renombrados += 1; }
        cambios.driveNombre = a.name;
      }
      if (ya.quitadoDelDrive) cambios.quitadoDelDrive = false;
      if (!ya.carpetaId) cambios.carpetaId = carpeta.id;
      if (a.modifiedTime && cambioLaFecha(ya.driveModificado, a.modifiedTime)) {
        cambios.driveModificado = a.modifiedTime;
        /* Cambió en Drive: el texto viejo ya no vale. Se marca para traerlo de nuevo (abajo). */
        if (ya.textoEn) cambios.textoEn = null;
      }
      if (Object.keys(cambios).length) {
        const r = await db.from("wiki_documentos").update({ ...cambios, actualizadoPor: "Drive" }).eq("id", ya.id);
        if (r.error) res.errores.push(`${a.name}: ${r.error.message}`);
      }
    }
    for (let i = 0; i < nuevos.length; i += 200) {
      const r = await db.from("wiki_documentos").insert(nuevos.slice(i, i + 200));
      if (r.error) res.errores.push(`${carpeta.nombre}: ${r.error.message}`);
      else res.nuevos += Math.min(200, nuevos.length - i);
    }
    /* Lo de esta carpeta que Drive ya no tiene: se marca, no se borra (puede haberse movido o borrado por error). */
    const presentes = new Set(ids);
    const idos = ((deEsta.data ?? []) as FilaExistente[]).filter((f) => f.driveId && !presentes.has(f.driveId) && !f.quitadoDelDrive).map((f) => f.id);
    for (let i = 0; i < idos.length; i += TANDA_IDS) {
      const tanda = idos.slice(i, i + TANDA_IDS);
      const r = await db.from("wiki_documentos").update({ quitadoDelDrive: true, actualizadoPor: "Drive" }).in("id", tanda);
      if (r.error) { res.errores.push(r.error.message); break; }
      res.quitados += tanda.length;
    }

    /* El texto (y el Doc para verlo) de lo que cambió o todavía no lo tiene. */
    if (textosQueQuedan > 0) {
      const sinTexto = await db.from("wiki_documentos").select('id, "driveId", "driveMime"')
        .eq("carpetaId", carpeta.id).or(FALTA_TRAER).eq("quitadoDelDrive", false).in("driveMime", CON_TEXTO)
        .order("driveMime", { ascending: false }).limit(textosQueQuedan);
      for (const f of (sinTexto.data ?? []) as { id: string; driveId: string; driveMime: string }[]) {
        if (!quedaTiempo()) { textosQueQuedan = 0; break; }
        textosQueQuedan -= 1;
        if (await traerUno(db, acceso, f)) res.textos += 1;
      }
    }

    const total = await db.from("wiki_documentos").select("id", { count: "exact", head: true }).eq("carpetaId", carpeta.id).eq("quitadoDelDrive", false);
    await db.from("wiki_carpetas").update({ ultimaPasada: new Date().toISOString(), ultimoError: null, documentos: total.count ?? 0 }).eq("id", carpeta.id);
  }

  /* Los Docs pegados a mano (sin carpeta): también se traen, si la cuenta conectada los puede leer. */
  if (textosQueQuedan > 0 && !opciones.soloCarpeta) {
    const sueltos = await db.from("wiki_documentos").select('id, enlace, "driveId", "driveMime"')
      .is("carpetaId", null).is("textoEn", null).like("enlace", "https://docs.google.com/document/%").limit(textosQueQuedan);
    for (const f of (sueltos.data ?? []) as { id: string; enlace: string; driveId: string | null; driveMime: string | null }[]) {
      const driveId = f.driveId ?? embebibleDe(f.enlace)?.driveId ?? null;
      if (!driveId) continue;
      if (!quedaTiempo()) break;
      textosQueQuedan -= 1;
      if (await traerUno(db, acceso, { id: f.id, driveId, driveMime: DOC })) res.textos += 1;
    }
  }
  return res;
}
