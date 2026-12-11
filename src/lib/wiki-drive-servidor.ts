import type { SupabaseClient } from "@supabase/supabase-js";
import { AVISO_VACIO, embebibleDe, enlaceDeDrive, idWiki, MIMES_DE_WIKI, tieneTexto } from "./wiki";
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
/** Un freno por si el Drive crece sin medida: pasado esto, el recorrido queda incompleto (y no marca quitados). */
const TOPE_ARCHIVOS = 60_000;
const TOPE_TEXTOS_POR_PASADA = 80;
export const TIEMPO_PARA_TEXTOS_MS = 210_000;
const TOPE_TEXTO = 400_000;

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

/** De los que no vinieron en la lista, los que Drive confirma que ya no están (no existen para la cuenta o están en
    la papelera). Lo que no se pudo confirmar (Drive no contestó, tope de tiempo) no se marca: se mira en la próxima. */
export async function confirmarIdos(acceso: string, filas: { id: string; driveId: string | null }[], tope = 400): Promise<string[]> {
  const idos: string[] = [];
  const cola = filas.filter((f) => f.driveId).slice(0, tope);
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let f = cola.shift(); f; f = cola.shift()) {
      const r = await pedir<{ id: string; trashed?: boolean }>(acceso, `/files/${encodeURIComponent(f.driveId!)}?fields=id%2Ctrashed&supportsAllDrives=true`);
      if ("error" in r ? r.status === 404 : r.trashed === true) idos.push(f.id);
    }
  }));
  return idos;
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

/** «Todo el Drive» (la carpeta `root`): Mi unidad, más lo compartido con la cuenta y las unidades compartidas,
    cada uno como una carpeta más. 11/12: lo de Mi unidad va adentro de «Mi unidad», como en Drive (antes quedaba
    suelto arriba, mezclado con «Compartido conmigo» y «Unidades compartidas»). */
export const TODO_EL_DRIVE = "root";
export const COMPARTIDO = "Compartido conmigo";
export const UNIDADES = "Unidades compartidas";
export const MIA = "Mi unidad";
/** Los ids de las carpetas que no existen en Drive y arma la wiki para agrupar. */
export const ID_MIA = "__mia";
export const ID_COMPARTIDO = "__compartido";
export const ID_UNIDADES = "__unidades";

/** Una carpeta del camino de un documento, de la de más arriba a la suya. */
export interface PasoCamino { id: string; nombre: string }

export interface Encontrado { archivo: ArchivoDrive; grupo: string | null; camino: PasoCamino[]; posicion: number }

/** El recorrido entero, o lo que se pudo: `completo` = falso si algo quedó afuera (Drive cortó la búsqueda, pasó el
    tope o falló una página). Con un recorrido incompleto NO se marca nada como quitado del Drive. */
export interface Recorrido { encontrados: Encontrado[]; completo: boolean; motivo: string | null }

interface ItemDrive extends ArchivoDrive { parents?: string[] }

/** El nombre del camino, como lo muestra la wiki y lo usa la búsqueda («Unidades compartidas / Apicanta / 4. Alumnos»). */
export const grupoDeCamino = (camino: PasoCamino[]) => (camino.length ? camino.map((p) => p.nombre).join(" / ").slice(0, 1000) : null);

/* Antes se bajaba carpeta por carpeta (un pedido por carpeta, hasta 4 niveles y 3000 archivos): con ~900 carpetas se
   comía los 5 minutos, lo que estaba más abajo de 4 niveles no entraba nunca, y al pasar los 3000 archivos los del
   final quedaban «quitados del Drive» aunque siguieran ahí. Ahora se pide TODO de una (carpetas y documentos, de a
   1000, con su carpeta madre) y el árbol se arma acá: son unos pocos pedidos, sin límite de profundidad. */
async function todoElDrive(acceso: string): Promise<{ items: ItemDrive[]; completo: boolean; motivo: string | null } | { error: string }> {
  const tipos = [CARPETA, ATAJO, ...MIMES_DE_WIKI].map((m) => `mimeType = '${m}'`).join(" or ");
  const items: ItemDrive[] = [];
  let pagina: string | undefined;
  let completo = true;
  let motivo: string | null = null;
  do {
    const q = new URLSearchParams({
      q: `trashed = false and (${tipos})`,
      fields: "nextPageToken, incompleteSearch, files(id, name, mimeType, modifiedTime, parents, shortcutDetails)",
      pageSize: "1000", corpora: "allDrives", supportsAllDrives: "true", includeItemsFromAllDrives: "true",
      ...(pagina ? { pageToken: pagina } : {}),
    });
    const j = await pedir<{ files?: ItemDrive[]; nextPageToken?: string; incompleteSearch?: boolean }>(acceso, `/files?${q}`);
    if ("error" in j) {
      if (!items.length) return { error: j.error };
      completo = false; motivo = `Drive cortó la lista a la mitad (${j.error}).`;
      break;
    }
    if (j.incompleteSearch) { completo = false; motivo = "Drive avisó que la búsqueda no trajo todo."; }
    items.push(...(j.files ?? []));
    pagina = j.nextPageToken;
    if (items.length >= TOPE_ARCHIVOS && pagina) { completo = false; motivo = `Hay más de ${TOPE_ARCHIVOS} archivos y carpetas.`; break; }
  } while (pagina);
  return { items, completo, motivo };
}

/** 11/12: la búsqueda de Google no trae lo que se ve sólo porque está adentro de una carpeta que otro compartió
    (la pasada de las 16:23 no vio 145 contratos de «Mentoria» ni los mangas). Esas carpetas se recorren por dentro,
    una por una, y se suma lo que la lista no trajo. Sólo las compartidas por otros: lo propio ya viene completo. */
export async function completarCompartidas(
  acceso: string, items: ItemDrive[], raices: string[], tiempoMs = 100_000,
): Promise<{ agregados: number; completo: boolean }> {
  const tipos = [CARPETA, ATAJO, ...MIMES_DE_WIKI].map((m) => `mimeType = '${m}'`).join(" or ");
  const vistos = new Set(items.map((x) => x.id));
  const recorridas = new Set<string>();
  const cola = [...new Set(raices)];
  const inicio = Date.now();
  let agregados = 0;
  let completo = true;
  const trabajar = async () => {
    for (let id = cola.shift(); id; id = cola.shift()) {
      if (recorridas.has(id)) continue;
      if (Date.now() - inicio > tiempoMs || recorridas.size >= 5000) { completo = false; cola.length = 0; return; }
      recorridas.add(id);
      let pagina: string | undefined;
      do {
        const q = new URLSearchParams({
          q: `'${id}' in parents and trashed = false and (${tipos})`,
          fields: "nextPageToken, files(id, name, mimeType, modifiedTime, parents, shortcutDetails)",
          pageSize: "1000", supportsAllDrives: "true", includeItemsFromAllDrives: "true",
          ...(pagina ? { pageToken: pagina } : {}),
        });
        const j = await pedir<{ files?: ItemDrive[]; nextPageToken?: string }>(acceso, `/files?${q}`);
        if ("error" in j) { completo = false; break; }
        for (const it of j.files ?? []) {
          if (!vistos.has(it.id)) { vistos.add(it.id); items.push({ ...it, parents: it.parents?.length ? it.parents : [id] }); agregados += 1; }
          if (it.mimeType === CARPETA && !recorridas.has(it.id)) cola.push(it.id);
        }
        pagina = j.nextPageToken;
      } while (pagina);
    }
  };
  /* Varias a la vez; cuando una carpeta suma carpetas nuevas, los que esperaban vuelven a tomar de la cola. */
  while (cola.length) await Promise.all(Array.from({ length: 8 }, trabajar));
  return { agregados, completo };
}

async function unidadesCompartidas(acceso: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let pagina: string | undefined;
  do {
    const q = new URLSearchParams({ pageSize: "100", fields: "nextPageToken, drives(id, name)", ...(pagina ? { pageToken: pagina } : {}) });
    const j = await pedir<{ drives?: { id: string; name: string }[]; nextPageToken?: string }>(acceso, `/drives?${q}`);
    if ("error" in j) break;
    for (const d of j.drives ?? []) out.set(d.id, d.name.trim());
    pagina = j.nextPageToken;
  } while (pagina);
  return out;
}

/** Todo lo de una carpeta (y de sus subcarpetas, a cualquier profundidad) que es documentación, con su camino. */
export async function recorrer(acceso: string, raiz: string): Promise<Recorrido | { error: string }> {
  const [lista, mia, unidades] = await Promise.all([
    todoElDrive(acceso),
    pedir<{ id: string }>(acceso, "/files/root?fields=id&supportsAllDrives=true"),
    unidadesCompartidas(acceso),
  ]);
  if ("error" in lista) return lista;
  const raizMia = "error" in mia ? null : mia.id;
  const esTodo = raiz === TODO_EL_DRIVE;
  const raizId = esTodo ? raizMia : raiz;

  /* Las carpetas compartidas por otros (su madre no se ve: no es mía ni de una unidad) se recorren por dentro. */
  const ids = new Set(lista.items.map((x) => x.id));
  const compartidas = lista.items.filter((it) => it.mimeType === CARPETA
    && !(it.parents ?? []).some((m) => ids.has(m) || m === raizMia || unidades.has(m))).map((it) => it.id);
  if (!esTodo && !ids.has(raiz) && !unidades.has(raiz)) compartidas.push(raiz);
  const extra = await completarCompartidas(acceso, lista.items, compartidas);
  if (!extra.completo) { lista.completo = false; lista.motivo ??= "No alcanzó el tiempo para recorrer todas las carpetas compartidas."; }

  const carpetas = new Map<string, ItemDrive>();
  for (const it of lista.items) if (it.mimeType === CARPETA) carpetas.set(it.id, it);
  /* Una carpeta común que la lista no trae (por ejemplo, la de arriba de una unidad compartida): no hay de dónde
     colgar nada. Mejor un error que vaciar la sección. */
  if (!esTodo && !carpetas.has(raiz) && !unidades.has(raiz)) {
    const r = await pedir<ArchivoDrive>(acceso, `/files/${encodeURIComponent(raiz)}?fields=id,name,mimeType&supportsAllDrives=true`);
    if ("error" in r) return { error: r.error };
  }

  /* El camino de una carpeta: null = no cuelga de la raíz pedida. Se calcula una vez por carpeta. */
  const memo = new Map<string, PasoCamino[] | null>();
  const caminoDe = (id: string, vistas = new Set<string>()): PasoCamino[] | null => {
    if (memo.has(id)) return memo.get(id)!;
    let out: PasoCamino[] | null;
    if (id === raizId) out = esTodo ? [{ id: ID_MIA, nombre: MIA }] : [];
    else if (vistas.has(id)) out = null; // un ciclo (no debería pasar): se corta
    else if (unidades.has(id)) out = esTodo ? [{ id: ID_UNIDADES, nombre: UNIDADES }, { id, nombre: unidades.get(id)! }] : null;
    else {
      const c = carpetas.get(id);
      if (!c) out = null;
      else {
        vistas.add(id);
        const madre = c.parents?.[0];
        const arriba = madre ? caminoDe(madre, vistas) : null;
        const propio = { id, nombre: c.name.trim() || "Sin nombre" };
        /* Con todo el Drive, una carpeta cuya madre no se ve es algo compartido con la cuenta. */
        out = arriba ? [...arriba, propio] : esTodo && !(madre && (madre === raizMia || unidades.has(madre))) ? [{ id: ID_COMPARTIDO, nombre: COMPARTIDO }, propio] : null;
      }
    }
    memo.set(id, out);
    return out;
  };
  const caminoDelArchivo = (it: ItemDrive): PasoCamino[] | null => {
    const madre = it.parents?.[0];
    if (!madre) return esTodo ? [{ id: ID_COMPARTIDO, nombre: COMPARTIDO }] : null;
    const c = caminoDe(madre);
    if (c) return c;
    return esTodo && !carpetas.has(madre) && !unidades.has(madre) && madre !== raizMia ? [{ id: ID_COMPARTIDO, nombre: COMPARTIDO }] : null;
  };

  const vistos = new Set<string>();
  const crudos: { archivo: ArchivoDrive; camino: PasoCamino[] }[] = [];
  const anotar = (a: ItemDrive, real: ArchivoDrive) => {
    if (!MIMES_DE_WIKI.has(real.mimeType) || vistos.has(real.id) || a.name === MARCA_TEMPORAL) return;
    const camino = caminoDelArchivo(a);
    if (!camino) return;
    vistos.add(real.id);
    crudos.push({ archivo: real, camino });
  };
  /* Primero los archivos de verdad; un atajo cuenta sólo si su archivo no apareció en otro lado. */
  for (const it of lista.items) if (it.mimeType !== CARPETA && it.mimeType !== ATAJO) anotar(it, it);
  for (const it of lista.items) {
    if (it.mimeType !== ATAJO || !it.shortcutDetails?.targetId) continue;
    anotar(it, { ...it, id: it.shortcutDetails.targetId, mimeType: it.shortcutDetails.targetMimeType ?? "" });
  }
  /* El orden de Drive: carpeta por carpeta (por nombre, con los números en orden natural) y los archivos por nombre. */
  const cmp = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
  const clave = (c: PasoCamino[]) => c.map((p) => p.nombre).join("\u0000");
  crudos.sort((a, b) => cmp.compare(clave(a.camino), clave(b.camino)) || cmp.compare(a.archivo.name, b.archivo.name));
  return {
    encontrados: crudos.map((x, i) => ({ archivo: x.archivo, camino: x.camino, grupo: grupoDeCamino(x.camino), posicion: i })),
    completo: lista.completo,
    motivo: lista.motivo,
  };
}

/** El texto de un archivo de Google (Docs y Presentaciones en texto; Hojas, la primera en CSV). null si no tiene. */
const ESPERAR = "Google pidió esperar: se vuelve a intentar en la próxima vuelta.";

/** 11/12: por qué Drive no dio el archivo, en palabras. Antes todo 403 decía «es muy grande», y el 403 casi
    siempre es que el dueño no deja bajarlo ni copiarlo (o que la cuenta de la empresa perdió el acceso). */
export function motivoDeDrive(status: number, cuerpo: string): string {
  let razon = "";
  try { razon = (JSON.parse(cuerpo) as { error?: { errors?: { reason?: string }[] } }).error?.errors?.[0]?.reason ?? ""; } catch { /* no era JSON */ }
  if (razon === "exportSizeLimitExceeded") return "El documento es muy grande: Google no deja exportar su texto (más de 10 MB).";
  if (/cannotDownload|cannotExport|cannotCopy/i.test(razon) || /cannot be downloaded|cannot be exported/i.test(cuerpo)) {
    return "El dueño no deja bajar ni copiar este archivo: se puede ver en Google, pero no buscar adentro.";
  }
  if (razon === "insufficientFilePermissions" || razon === "forbidden" || status === 404) return "La cuenta de la empresa ya no tiene acceso a este archivo en el Drive.";
  if (/rateLimit|userRateLimit/i.test(razon) || status === 429) return ESPERAR;
  return `Google Drive respondió ${status}${razon ? ` (${razon})` : ""}.`;
}

export async function textoDe(acceso: string, a: { id: string; mimeType: string }): Promise<{ texto: string } | { error: string } | null> {
  const formato = a.mimeType === "application/vnd.google-apps.document" || a.mimeType === "application/vnd.google-apps.presentation"
    ? "text/plain" : a.mimeType === "application/vnd.google-apps.spreadsheet" ? "text/csv" : null;
  if (!formato) return archivoATexto(acceso, a);
  const r = await fetch(`${API}/files/${encodeURIComponent(a.id)}/export?mimeType=${encodeURIComponent(formato)}`, {
    headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
  }).catch(() => null);
  if (!r) return { error: "Google Drive no contestó a tiempo." };
  if (!r.ok) return { error: motivoDeDrive(r.status, await r.text().catch(() => "")) };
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
  if (!r.ok) return { error: motivoDeDrive(r.status, await r.text().catch(() => "")) };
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
  if (!r.ok) return vacio(motivoDeDrive(r.status, await r.text().catch(() => "")));
  const html = await r.text();
  if (html.length > TOPE_HTML) return vacio("El documento es muy grande para verlo acá.");
  try { return docDeGoogle(html); } catch { return vacio("No se pudo leer el documento."); }
}

/** Trae texto (para buscar) y contenido (para verlo) de un archivo, y lo guarda en su fila. */
async function traerUno(db: SupabaseClient, acceso: string, f: { id: string; driveId: string; driveMime: string }): Promise<boolean> {
  const [t, contenido] = await Promise.all([textoDe(acceso, { id: f.driveId, mimeType: f.driveMime }), contenidoDe(acceso, { id: f.driveId, mimeType: f.driveMime })]);
  /* Si Google pidió esperar no se guarda nada: queda sin leer y entra en la próxima vuelta. */
  if (t && "error" in t && t.error === ESPERAR) return false;
  const ahora = new Date().toISOString();
  const fila: Record<string, unknown> = t === null ? { textoEn: ahora, textoError: null } : "error" in t ? { textoEn: ahora, textoError: t.error }
    : { texto: t.texto, textoEn: ahora, textoError: tieneTexto(t.texto) ? null : AVISO_VACIO };
  fila.contenido = contenido;
  const r = await db.from("wiki_documentos").update(fila).eq("id", f.id);
  return !r.error && Boolean(t && !("error" in t));
}

/** Falta traer: nunca se trajo, cambió en Drive, o es un Doc sin su contenido (lo de antes del 07/12). */
const FALTA_TRAER = `textoEn.is.null,and(driveMime.eq.${DOC},contenido.is.null)`;

/* ---------- La pasada ---------- */

export interface ResultadoPasada { carpetas: number; nuevos: number; renombrados: number; movidos: number; textos: number; quitados: number; errores: string[] }

interface FilaExistente {
  id: string; titulo: string; grupo: string | null; "driveId": string | null; "driveNombre": string | null; "driveModificado": string | null;
  "textoEn": string | null; "carpetaId": string | null; "quitadoDelDrive": boolean; "seccionId": string;
  orden: number; "carpetaCamino": PasoCamino[] | null; "textoError": string | null;
}

const COLUMNAS_EXISTENTE = 'id, titulo, grupo, orden, "carpetaCamino", "textoError", "driveId", "driveNombre", "driveModificado", "textoEn", "carpetaId", "quitadoDelDrive", "seccionId"';
/** Los Word viejos (.doc) no se pueden leer: se dice, en vez de dejarlos «por leer» para siempre. */
const WORD_VIEJO = "application/msword";
const SIN_TEXTO_WORD_VIEJO = "Los Word viejos (.doc) no se leen: guardalo como .docx o como Doc de Google para buscar adentro.";

/** Todos los documentos de una carpeta seguida, de a 1000 (la base no devuelve más por pedido: antes se veían sólo
    los primeros 1000 de 3000 y el resto parecía nuevo o nunca se marcaba). */
export async function todasLasDeCarpeta(db: SupabaseClient, carpetaId: string): Promise<{ data: unknown[]; error: { message: string } | null }> {
  const data: unknown[] = [];
  for (let desde = 0; ; desde += 1000) {
    const r = await db.from("wiki_documentos").select(COLUMNAS_EXISTENTE).eq("carpetaId", carpetaId).order("id").range(desde, desde + 999);
    if (r.error) return { data, error: r.error };
    data.push(...(r.data ?? []));
    if ((r.data ?? []).length < 1000) return { data, error: null };
  }
}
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
  const res: ResultadoPasada = { carpetas: 0, nuevos: 0, renombrados: 0, movidos: 0, textos: 0, quitados: 0, errores: [] };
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
    const recorrido = await recorrer(acceso, carpeta.id);
    if ("error" in recorrido) {
      res.errores.push(`${carpeta.nombre || carpeta.id}: ${recorrido.error}`);
      await db.from("wiki_carpetas").update({ ultimaPasada: new Date().toISOString(), ultimoError: recorrido.error }).eq("id", carpeta.id);
      continue;
    }
    const encontrados = recorrido.encontrados;
    const ids = encontrados.map((e) => e.archivo.id);
    /* Lo que ya está: lo de esta carpeta (de a 1000: la base no devuelve más por pedido) y cualquier documento con
       alguno de estos archivos (pudo cargarse a mano o por otra carpeta). */
    const [deEsta, porArchivo] = await Promise.all([todasLasDeCarpeta(db, carpeta.id), existentesPorArchivo(db, ids)]);
    if (deEsta.error || porArchivo.error) { res.errores.push((deEsta.error ?? porArchivo.error)!.message); continue; }
    const porDrive = new Map<string, FilaExistente>();
    for (const f of [...deEsta.data, ...porArchivo.data] as FilaExistente[]) if (f.driveId) porDrive.set(f.driveId, f);

    /* La wiki es un espejo del Drive: cada documento con su camino de carpetas y en el orden de Drive. Lo que se mueve
       de carpeta en Drive, se mueve acá. */
    const nuevos: Record<string, unknown>[] = [];
    const lugares: { id: string; camino: PasoCamino[]; grupo: string | null; orden: number }[] = [];
    for (const e of encontrados) {
      const a = e.archivo;
      const ya = porDrive.get(a.id);
      const orden = (e.posicion + 1) * 10;
      if (!ya) {
        nuevos.push({
          id: idWiki("wdoc"), seccionId: carpeta.seccionId, titulo: a.name.trim().slice(0, 200) || "Sin nombre",
          enlace: enlaceDeDrive(a.id, a.mimeType), grupo: e.grupo, carpetaCamino: e.camino, orden,
          estado: "publicado", driveId: a.id, driveMime: a.mimeType, driveNombre: a.name, driveModificado: a.modifiedTime ?? null,
          carpetaId: carpeta.id, creadoPor: "Drive", actualizadoPor: "Drive",
          ...(a.mimeType === WORD_VIEJO ? { textoError: SIN_TEXTO_WORD_VIEJO } : {}),
        });
        continue;
      }
      /* Sólo si cambió de carpeta: cada UPDATE vuelve a armar el índice de búsqueda del texto entero (hasta 400 mil
         letras), así que tocar el orden de miles de filas en cada pasada saldría carísimo. */
      if (ya.grupo !== e.grupo || JSON.stringify(ya.carpetaCamino ?? null) !== JSON.stringify(e.camino)) {
        lugares.push({ id: ya.id, camino: e.camino, grupo: e.grupo, orden });
      }
      const cambios: Record<string, unknown> = {};
      if (ya.driveNombre !== a.name) {
        /* Si en la app no lo renombraron (el título sigue siendo el de Drive), se trae el nombre nuevo. */
        if (!ya.driveNombre || ya.titulo === ya.driveNombre) { cambios.titulo = a.name.trim().slice(0, 200) || ya.titulo; res.renombrados += 1; }
        cambios.driveNombre = a.name;
      }
      if (ya.quitadoDelDrive) cambios.quitadoDelDrive = false;
      if (!ya.carpetaId) cambios.carpetaId = carpeta.id;
      if (a.mimeType === WORD_VIEJO && !ya.textoError) cambios.textoError = SIN_TEXTO_WORD_VIEJO;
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
    /* La carpeta de lo que ya estaba (y se movió): de a 200 en una sola llamada (uno por uno no entraba en el tiempo). */
    for (let i = 0; i < lugares.length; i += 200) {
      const r = await db.rpc("wiki_poner_lugares", { filas: lugares.slice(i, i + 200) });
      if (r.error) { res.errores.push(`${carpeta.nombre}: ${r.error.message}`); break; }
      res.movidos += Number(r.data ?? 0);
    }
    /* Lo de esta carpeta que Drive ya no tiene: se marca, no se borra (puede haberse movido o borrado por error).
       Sólo con el recorrido completo: si Drive no trajo todo, lo que faltó no se fue a ningún lado. */
    const activos = (deEsta.data as FilaExistente[]).filter((f) => f.driveId && !f.quitadoDelDrive);
    const presentes = new Set(ids);
    const faltantes = activos.filter((f) => !presentes.has(f.driveId!));
    const sospechoso = faltantes.length > 20 && faltantes.length > activos.length * 0.2;
    /* 11/12: la lista de Google no trae todo lo que se ve (archivos de carpetas compartidas por otros, por ejemplo):
       antes de marcar uno se le pregunta a Drive por ese archivo. Sólo se marca si no existe o está en la papelera. */
    const idos = recorrido.completo && !sospechoso ? await confirmarIdos(acceso, faltantes) : [];
    if (!recorrido.completo) res.errores.push(`${carpeta.nombre}: ${recorrido.motivo ?? "el recorrido no trajo todo"} No se marcó nada como quitado.`);
    else if (sospechoso) res.errores.push(`${carpeta.nombre}: faltarían ${idos.length} de ${activos.length} documentos de una vez; no se marcan como quitados por las dudas.`);
    else {
      for (let i = 0; i < idos.length; i += TANDA_IDS) {
        const tanda = idos.slice(i, i + TANDA_IDS);
        const r = await db.from("wiki_documentos").update({ quitadoDelDrive: true, actualizadoPor: "Drive" }).in("id", tanda);
        if (r.error) { res.errores.push(r.error.message); break; }
        res.quitados += tanda.length;
      }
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
