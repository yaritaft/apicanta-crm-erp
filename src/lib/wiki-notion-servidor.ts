import type { SupabaseClient } from "@supabase/supabase-js";
import { AVISO_VACIO, idWiki, tieneTexto } from "./wiki";
import { VERSION_DOC, type Bloque, type DocNativo } from "./wiki-doc";
import {
  areasDelBos, conGuiones, docDeNotion, enlaceDeFila, enlaceDeNotion, esBorrador, estadoDeFila, grupoDeTabla, idNotion,
  seccionDeArea, textoPlano, tituloDeFila, type BloqueNotion, type FilaNotion, type TextoRico,
} from "./wiki-notion";

/* ==================================================================
   La wiki y el Notion del BOS, del lado del servidor (07/12, 3.ª parte).

   Un dueño del espacio de Notion crea una «integración interna» (una
   llave secreta), le comparte la página del BOS y la pega en
   Documentación → Notion. La llave queda en `notion_conexion`, que no se
   lee desde el navegador.

   La pasada (cron cada 15 minutos y el botón «Actualizar ahora»):
     · lee las áreas del BOS (una fila por área) y arma una sección por
       área, con quién la ve (AREAS_DEL_BOS) sólo al crearla;
     · encuentra las tablas «Sistemas y SOPs» y «Recursos» de cada área
       (buscando todas las tablas que ve la llave y subiendo por sus
       padres hasta el área: así no importa si la tabla está suelta, en
       un recuadro o en una subpágina);
     · cada fila de esas tablas es un documento; la ficha del área y sus
       subpáginas, también;
     · trae de nuevo lo que cambió en Notion (last_edited_time), lo pasa a
       bloques (wiki-notion.ts) y guarda el texto para buscar adentro;
     · las imágenes subidas a Notion vencen en una hora: se copian al
       bucket privado wiki-imagenes.
   ================================================================== */

const API = "https://api.notion.com/v1";
/* La de data sources (las tablas de Notion pasaron a tener «fuentes de datos»). Sigue soportada (developers.notion.com/reference/versioning). */
const VERSION = "2025-09-03";
const ESPERA_MS = 20_000;
/* Notion deja ~3 pedidos por segundo por integración. */
const ENTRE_PEDIDOS_MS = 350;
const PROFUNDIDAD_BLOQUES = 8;
const TOPE_IMAGEN = 10 * 1024 * 1024;
const BUCKET_IMAGENES = "wiki-imagenes";
/** La pasada corta antes de que la función se quede sin tiempo: lo que falta, en la siguiente. */
const TIEMPO_PASADA_MS = 230_000;

/* ---------- La conexión ---------- */

export interface ConexionNotion { token: string; baseId: string; espacio: string | null; conectadoPor: string | null; conectadoEn: string | null }

export async function conexionNotion(db: SupabaseClient): Promise<ConexionNotion | null> {
  const r = await db.from("notion_conexion").select('token, "baseId", espacio, "conectadoPor", "conectadoEn"').eq("id", "notion").maybeSingle();
  if (r.error || !r.data) return null;
  return r.data as ConexionNotion;
}

/* ---------- Pedirle a Notion ---------- */

type Error_ = { error: string; status?: number };
const esError = (x: unknown): x is Error_ => Boolean(x && typeof x === "object" && "error" in x && typeof (x as Error_).error === "string");

export class ClienteNotion {
  private ultimo = 0;
  constructor(private token: string) {}

  async pedir<T>(ruta: string, init: { method?: string; body?: unknown } = {}, intento = 0): Promise<T | Error_> {
    const espera = this.ultimo + ENTRE_PEDIDOS_MS - Date.now();
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
    this.ultimo = Date.now();
    const r = await fetch(`${API}${ruta}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${this.token}`, "Notion-Version": VERSION, "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(ESPERA_MS),
    }).catch(() => null);
    if (!r) return { error: "Notion no contestó a tiempo." };
    if (r.status === 429 && intento < 3) {
      const s = Number(r.headers.get("retry-after")) || 2;
      await new Promise((ok) => setTimeout(ok, Math.min(s, 20) * 1000));
      return this.pedir<T>(ruta, init, intento + 1);
    }
    if (r.status >= 500 && intento < 2) {
      await new Promise((ok) => setTimeout(ok, 1500 * (intento + 1)));
      return this.pedir<T>(ruta, init, intento + 1);
    }
    if (!r.ok) {
      const j = (await r.json().catch(() => null)) as { code?: string; message?: string } | null;
      if (r.status === 401) return { error: "Notion no acepta la llave: puede que la hayan borrado o cambiado. Hay que volver a conectarlo.", status: 401 };
      if (r.status === 404 || j?.code === "object_not_found") {
        return { error: "La integración no ve esa página: hay que compartirle la página del BOS (en Notion: ⋯ → Conexiones).", status: 404 };
      }
      return { error: j?.message ?? `Notion respondió ${r.status}.`, status: r.status };
    }
    return (await r.json()) as T;
  }

  /** Todos los resultados de un listado paginado de Notion. */
  async todos<T>(ruta: string, cuerpo?: Record<string, unknown>, tope = 2000): Promise<T[] | Error_> {
    const out: T[] = [];
    let cursor: string | undefined;
    do {
      const j = cuerpo
        ? await this.pedir<{ results: T[]; has_more?: boolean; next_cursor?: string | null }>(ruta, { method: "POST", body: { ...cuerpo, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) } })
        : await this.pedir<{ results: T[]; has_more?: boolean; next_cursor?: string | null }>(`${ruta}${ruta.includes("?") ? "&" : "?"}page_size=100${cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (esError(j)) return j;
      out.push(...(j.results ?? []));
      cursor = j.has_more && j.next_cursor ? j.next_cursor : undefined;
    } while (cursor && out.length < tope);
    return out;
  }

  /** Los bloques de una página, con sus hijos colgados (sin entrar a subpáginas ni tablas, que son otros documentos). */
  async bloques(id: string, nivel = 0): Promise<BloqueNotion[] | Error_> {
    const lista = await this.todos<BloqueNotion>(`/blocks/${conGuiones(id.replace(/-/g, ""))}/children`, undefined, 3000);
    if (esError(lista)) return lista;
    if (nivel >= PROFUNDIDAD_BLOQUES) return lista;
    for (const b of lista) {
      if (!b.has_children || b.type === "child_page" || b.type === "child_database") continue;
      const hijos = await this.bloques(b.id, nivel + 1);
      /* Un bloque cuyos hijos no se pueden leer no tumba la página entera. */
      if (!esError(hijos)) b.hijos = hijos;
    }
    return lista;
  }
}

/* ---------- Validar la conexión ---------- */

interface BaseNotion { id: string; title?: TextoRico[]; data_sources?: { id: string; name?: string }[]; parent?: Padre }
interface Padre { type?: string; page_id?: string; database_id?: string; data_source_id?: string; block_id?: string }

/** Comprueba que la llave ve la base del BOS. Devuelve su nombre y el del espacio. */
export async function probarConexion(token: string, baseId: string): Promise<{ base: string; espacio: string | null } | Error_> {
  const c = new ClienteNotion(token);
  const base = await c.pedir<BaseNotion>(`/databases/${conGuiones(baseId)}`);
  if (esError(base)) {
    return base.status === 404
      ? { error: "La llave anda, pero no ve la base del BOS. En Notion, abrí la página del BOS → ⋯ → Conexiones y agregá la integración." }
      : base;
  }
  if (!base.data_sources?.length) return { error: "Ese link no es de una base de Notion (una tabla). Pegá el link de la base del BOS." };
  const yo = await c.pedir<{ bot?: { workspace_name?: string } }>("/users/me");
  return { base: (base.title ?? []).map((t) => t.plain_text ?? "").join("") || "Business Operating System", espacio: esError(yo) ? null : yo.bot?.workspace_name ?? null };
}

/* ---------- La pasada ---------- */

export interface ResultadoNotion { areas: number; nuevos: number; actualizados: number; contenidos: number; quitados: number; pendientes: number; errores: string[] }

interface Deseado {
  notionId: string; seccionId: string; titulo: string; grupo: string | null; orden: number; estado: "borrador" | "publicado";
  editado: string | null; enlaceAlternativo: string | null;
}

interface FilaDoc {
  id: string; notionId: string; titulo: string; seccionId: string; grupo: string | null; orden: number; estado: string;
  notionEditado: string | null; quitadoDelDrive: boolean; textoEn: string | null; enlace: string | null;
}

interface DataSource { id: string; title?: TextoRico[]; parent?: Padre; database_parent?: Padre }

export async function pasadaNotion(db: SupabaseClient, opciones: { tiempoMs?: number } = {}): Promise<ResultadoNotion> {
  const inicio = Date.now();
  const tiempo = opciones.tiempoMs ?? TIEMPO_PASADA_MS;
  const queda = () => Date.now() - inicio < tiempo;
  const res: ResultadoNotion = { areas: 0, nuevos: 0, actualizados: 0, contenidos: 0, quitados: 0, pendientes: 0, errores: [] };
  const con = await conexionNotion(db);
  if (!con) { res.errores.push("Notion no está conectado."); return res; }
  const c = new ClienteNotion(con.token);

  /* 1. Las áreas del BOS. */
  const base = await c.pedir<BaseNotion>(`/databases/${conGuiones(con.baseId)}`);
  if (esError(base)) { res.errores.push(base.error); return res; }
  const fuente = base.data_sources?.[0]?.id;
  if (!fuente) { res.errores.push("La base del BOS no tiene filas para leer."); return res; }
  const filasAreas = await c.todos<FilaNotion>(`/data_sources/${fuente}/query`, { sorts: [{ property: "Orden", direction: "ascending" }] });
  if (esError(filasAreas)) { res.errores.push(filasAreas.error); return res; }
  const areas = filasAreas.filter((f) => !f.in_trash && !f.archived).map((f, i) => {
    const props = f.properties ?? {};
    const orden = (props.Orden as { number?: number } | undefined)?.number;
    const desc = ((props["Descripción"] ?? props.Descripcion) as { rich_text?: TextoRico[] } | undefined)?.rich_text;
    return {
      id: f.id.replace(/-/g, ""), nombre: tituloDeFila(f) || "Área sin nombre", editado: f.last_edited_time ?? null,
      orden: typeof orden === "number" ? orden : i + 1, descripcion: (desc ?? []).map((t) => t.plain_text ?? "").join("").trim() || null,
    };
  });
  res.areas = areas.length;
  const idsAreas = new Set(areas.map((a) => a.id));

  /* 2. Una sección por área. Quién la ve se pone al crearla; después manda lo que digan en la app. */
  const secciones = await db.from("wiki_secciones").select("id, nombre, descripcion, orden").like("id", "wsec_n_%");
  if (secciones.error) { res.errores.push(secciones.error.message); return res; }
  const yaSecciones = new Map(((secciones.data ?? []) as { id: string; nombre: string; descripcion: string | null; orden: number }[]).map((s) => [s.id, s]));
  for (const a of areas) {
    const id = seccionDeArea(a.id);
    const nombre = a.nombre.slice(0, 80);
    const descripcion = a.descripcion?.slice(0, 400) ?? null;
    /* Las del BOS van primero (orden 1 a 9); las del Drive arrancan en 10. */
    const orden = Math.max(1, Math.round(a.orden));
    const ya = yaSecciones.get(id);
    if (!ya) {
      const r = await db.from("wiki_secciones").insert({ id, nombre, descripcion, orden, areas: areasDelBos(a.nombre) });
      if (r.error) res.errores.push(`${a.nombre}: ${r.error.message}`);
    } else if (ya.nombre !== nombre || ya.descripcion !== descripcion || ya.orden !== orden) {
      await db.from("wiki_secciones").update({ nombre, descripcion, orden }).eq("id", id);
    }
  }

  /* 3. Qué documentos tiene que haber. */
  const deseados = new Map<string, Deseado>();
  let completo = true;
  const bloquesDeArea = new Map<string, BloqueNotion[]>();

  for (const a of areas) {
    const seccionId = seccionDeArea(a.id);
    deseados.set(a.id, { notionId: a.id, seccionId, titulo: a.nombre.slice(0, 200), grupo: null, orden: 0, estado: "publicado", editado: a.editado, enlaceAlternativo: null });
    const bs = await c.bloques(a.id);
    if (esError(bs)) { res.errores.push(`${a.nombre}: ${bs.error}`); completo = false; continue; }
    bloquesDeArea.set(a.id, bs);
    /* Las subpáginas de la ficha del área (la rúbrica, un reporte…) también son documentos. */
    let k = 0;
    const subpaginas = (lista: BloqueNotion[]) => {
      for (const b of lista) {
        if (b.type === "child_page") {
          const id = b.id.replace(/-/g, "");
          const titulo = String((b.child_page as { title?: string } | undefined)?.title ?? "").trim();
          if (titulo) deseados.set(id, { notionId: id, seccionId, titulo: titulo.slice(0, 200), grupo: null, orden: 10 + 10 * k++, estado: "publicado", editado: null, enlaceAlternativo: null });
        } else if (b.hijos) subpaginas(b.hijos);
      }
    };
    subpaginas(bs);
  }
  /* El last_edited_time del bloque «subpágina» no cambia cuando se edita lo de adentro: se pide el de la página. */
  for (const d of deseados.values()) {
    if (d.orden === 0 || d.grupo !== null) continue;
    const p = await c.pedir<{ last_edited_time?: string }>(`/pages/${conGuiones(d.notionId)}`);
    if (!esError(p) && p.last_edited_time) d.editado = p.last_edited_time;
  }

  /* Las tablas: todas las que ve la llave, y de cada una se sube por sus padres hasta ver de qué área es. */
  const fuentes = await c.todos<DataSource>("/search", { filter: { property: "object", value: "data_source" } }, 1000);
  if (esError(fuentes)) { res.errores.push(fuentes.error); completo = false; }
  const areaDe = new Map<string, string | null>();
  const subir = async (padre: Padre | undefined, nivel = 0): Promise<string | null> => {
    if (!padre || nivel > 12) return null;
    if (padre.type === "page_id" && padre.page_id) {
      const id = padre.page_id.replace(/-/g, "");
      if (idsAreas.has(id)) return id;
      if (areaDe.has(id)) return areaDe.get(id)!;
      const p = await c.pedir<{ parent?: Padre }>(`/pages/${conGuiones(id)}`);
      const r = esError(p) ? null : await subir(p.parent, nivel + 1);
      areaDe.set(id, r);
      return r;
    }
    if (padre.type === "block_id" && padre.block_id) {
      const id = padre.block_id.replace(/-/g, "");
      if (areaDe.has(id)) return areaDe.get(id)!;
      const b = await c.pedir<{ parent?: Padre }>(`/blocks/${conGuiones(id)}`);
      const r = esError(b) ? null : await subir(b.parent, nivel + 1);
      areaDe.set(id, r);
      return r;
    }
    if (padre.type === "database_id" && padre.database_id) {
      const id = padre.database_id.replace(/-/g, "");
      if (areaDe.has(id)) return areaDe.get(id)!;
      const d = await c.pedir<{ parent?: Padre }>(`/databases/${conGuiones(id)}`);
      const r = esError(d) ? null : await subir(d.parent, nivel + 1);
      areaDe.set(id, r);
      return r;
    }
    if (padre.type === "data_source_id" && padre.data_source_id) {
      /* Una fila de otra tabla (no debería pasar con las tablas de un área): se sube por la base. */
      const d = await c.pedir<{ parent?: Padre }>(`/data_sources/${padre.data_source_id}`);
      return esError(d) ? null : subir(d.parent, nivel + 1);
    }
    return null;
  };

  for (const f of esError(fuentes) ? [] : fuentes) {
    const titulo = (f.title ?? []).map((t) => t.plain_text ?? "").join("");
    const grupo = grupoDeTabla(titulo);
    if (!grupo) continue;
    const area = await subir(f.database_parent ?? f.parent);
    if (!area) continue;
    const filas = await c.todos<FilaNotion>(`/data_sources/${f.id}/query`, {});
    if (esError(filas)) { res.errores.push(`${titulo}: ${filas.error}`); completo = false; continue; }
    const baseOrden = grupo === "Sistemas y SOPs" ? 1000 : 2000;
    filas.filter((x) => !x.in_trash && !x.archived).forEach((x, i) => {
      const id = x.id.replace(/-/g, "");
      const t = tituloDeFila(x);
      if (!t) return;
      deseados.set(id, {
        notionId: id, seccionId: seccionDeArea(area), titulo: t.slice(0, 200), grupo, orden: baseOrden + (i + 1) * 10,
        estado: esBorrador(estadoDeFila(x)) ? "borrador" : "publicado", editado: x.last_edited_time ?? null, enlaceAlternativo: enlaceDeFila(x),
      });
    });
  }

  /* 4. Lo que ya está en la wiki. */
  const ya = await db.from("wiki_documentos")
    .select('id, "notionId", titulo, "seccionId", grupo, orden, estado, "notionEditado", "quitadoDelDrive", "textoEn", enlace')
    .not("notionId", "is", null).range(0, 4999);
  if (ya.error) { res.errores.push(ya.error.message); return res; }
  const porNotion = new Map(((ya.data ?? []) as FilaDoc[]).map((f) => [f.notionId, f]));

  const nuevos: Record<string, unknown>[] = [];
  for (const d of deseados.values()) {
    const f = porNotion.get(d.notionId);
    if (!f) {
      nuevos.push({
        id: idWiki("wdoc"), seccionId: d.seccionId, titulo: d.titulo, enlace: enlaceDeNotion(d.notionId), grupo: d.grupo, orden: d.orden,
        estado: d.estado, notionId: d.notionId, notionEditado: d.editado, creadoPor: "Notion", actualizadoPor: "Notion",
      });
      continue;
    }
    const cambios: Record<string, unknown> = {};
    if (f.titulo !== d.titulo) cambios.titulo = d.titulo;
    if (f.seccionId !== d.seccionId) cambios.seccionId = d.seccionId;
    if ((f.grupo ?? null) !== d.grupo) cambios.grupo = d.grupo;
    if (f.estado !== d.estado) cambios.estado = d.estado;
    if (f.quitadoDelDrive) cambios.quitadoDelDrive = false;
    /* El orden de la tabla de Notion manda sólo para lo nuevo: si en la app lo movieron, se respeta. */
    if (d.editado && f.notionEditado !== d.editado) {
      cambios.notionEditado = d.editado;
      if (f.textoEn) cambios.textoEn = null; // cambió en Notion: hay que traerlo de nuevo
    }
    if (Object.keys(cambios).length) {
      const r = await db.from("wiki_documentos").update({ ...cambios, actualizadoPor: "Notion" }).eq("id", f.id);
      if (r.error) res.errores.push(`${d.titulo}: ${r.error.message}`); else res.actualizados += 1;
    }
  }
  for (let i = 0; i < nuevos.length; i += 200) {
    const r = await db.from("wiki_documentos").insert(nuevos.slice(i, i + 200));
    if (r.error) res.errores.push(r.error.message); else res.nuevos += Math.min(200, nuevos.length - i);
  }
  /* Lo que ya no está en el BOS: se marca, no se borra. Sólo si se pudo leer todo (si no, un error marcaría medio índice). */
  if (completo) {
    const idos = [...porNotion.values()].filter((f) => !deseados.has(f.notionId) && !f.quitadoDelDrive).map((f) => f.id);
    if (idos.length) {
      const r = await db.from("wiki_documentos").update({ quitadoDelDrive: true, actualizadoPor: "Notion" }).in("id", idos);
      if (r.error) res.errores.push(r.error.message); else res.quitados += idos.length;
    }
  }

  /* 5. El contenido de lo que cambió (o nunca se trajo), mientras haya tiempo. */
  const todos = await db.from("wiki_documentos").select('id, "notionId"').not("notionId", "is", null).range(0, 4999);
  const enLaWiki = new Map(((todos.data ?? []) as { id: string; notionId: string }[]).map((f) => [f.notionId, f.id]));
  const resolver = (idPagina: string) => { const w = enLaWiki.get(idPagina); return w ? `/documentacion?doc=${encodeURIComponent(w)}` : undefined; };

  const faltan = await db.from("wiki_documentos").select('id, "notionId"').not("notionId", "is", null).is("textoEn", null)
    .eq("quitadoDelDrive", false).order("orden").limit(400);
  const lista = (faltan.data ?? []) as { id: string; notionId: string }[];
  for (let i = 0; i < lista.length; i++) {
    if (!queda()) { res.pendientes = lista.length - i; break; }
    const f = lista[i];
    const r = await traerPagina(db, c, f, deseados.get(f.notionId)?.enlaceAlternativo ?? null, bloquesDeArea.get(f.notionId), resolver);
    if (r === true) res.contenidos += 1;
    else if (r) res.errores.push(r);
  }
  return res;
}

/** Trae una página, copia sus imágenes y guarda el documento y su texto. true si salió; un texto si falló. */
async function traerPagina(
  db: SupabaseClient, c: ClienteNotion, f: { id: string; notionId: string }, enlaceAlternativo: string | null,
  yaTraidos: BloqueNotion[] | undefined, resolver: (id: string) => string | undefined,
): Promise<true | string | null> {
  const bs = yaTraidos ?? await c.bloques(f.notionId);
  const ahora = new Date().toISOString();
  if (esError(bs)) {
    await db.from("wiki_documentos").update({ textoError: bs.error }).eq("id", f.id);
    return bs.status === 404 ? null : bs.error; // una página que la llave no ve no es un error de la pasada
  }
  const imagenes = await copiarImagenes(db, f.id, bs);
  let contenido: DocNativo = docDeNotion(bs, { resolver, imagen: (b) => imagenes.get(b) });
  /* Un SOP cuya página está vacía pero tiene su «Link SOP»: el documento es ese enlace. */
  if (!contenido.bloques.length && enlaceAlternativo) {
    const bloque: Bloque = { t: "enlace", href: enlaceAlternativo, x: "Abrir el documento", tipo: "web" };
    contenido = { v: VERSION_DOC, bloques: [bloque] };
  }
  const texto = textoPlano(contenido);
  const r = await db.from("wiki_documentos").update({ contenido, texto, textoEn: ahora, textoError: contenido.bloques.length || tieneTexto(texto) ? null : AVISO_VACIO }).eq("id", f.id);
  return r.error ? r.error.message : true;
}

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg" };

/** Las imágenes subidas a Notion, copiadas al bucket (vencen en una hora en Notion). id del bloque → `wiki-img:<ruta>`. */
async function copiarImagenes(db: SupabaseClient, docId: string, bs: BloqueNotion[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const pendientes: { id: string; url: string }[] = [];
  const ir = (lista: BloqueNotion[]) => {
    for (const b of lista) {
      if (b.type === "image") {
        const d = b.image as { type?: string; file?: { url?: string } } | undefined;
        if ((d?.type === "file" || d?.type === "file_upload") && d.file?.url) pendientes.push({ id: b.id.replace(/-/g, ""), url: d.file.url });
      }
      if (b.hijos) ir(b.hijos);
    }
  };
  ir(bs);
  for (const p of pendientes.slice(0, 60)) {
    try {
      const r = await fetch(p.url, { cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS) });
      if (!r.ok) continue;
      const tipo = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      /* SVG no: puede llevar scripts. Sólo imágenes de mapa de bits. */
      if (!EXT[tipo] || tipo === "image/svg+xml") continue;
      const datos = new Uint8Array(await r.arrayBuffer());
      if (datos.byteLength > TOPE_IMAGEN) continue;
      const ruta = `${docId}/${p.id}.${EXT[tipo]}`;
      const sub = await db.storage.from(BUCKET_IMAGENES).upload(ruta, datos, { contentType: tipo, upsert: true, cacheControl: "86400" });
      if (!sub.error) out.set(p.id, `wiki-img:${ruta}`);
    } catch { /* una imagen que no baja no frena el documento */ }
  }
  return out;
}

/** El id de la base a partir de lo que pegaron (link o id). */
export const idDeBase = (crudo: string) => idNotion(crudo);
