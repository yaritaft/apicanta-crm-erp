/* ==================================================================
   Una página de Notion con la cara de la app (07/12, 3.ª parte).

   La documentación de procesos de Apicanta vive en el Notion de Yari, en
   el «Business Operating System (BOS)»: una ficha por área (Comercial,
   Marketing, Servicio…) y, adentro, las tablas «Sistemas y SOPs» y
   «Recursos». Manu (07/12): «el que usamos y cuenta es el del BOS, lo
   demás ignoralo».

   La API de Notion devuelve cada página como bloques (párrafo, título,
   callout, desplegable, tabla…). Acá se pasan a los mismos bloques que un
   Google Doc (src/lib/wiki-doc.ts), así el visor dibuja las dos cosas
   igual, con la tipografía de la app y sin HTML de afuera.

   Puro: no llama a Notion ni a la base (eso es wiki-notion-servidor.ts).
   ================================================================== */

import { compactar, enlaceSeguro, VERSION_DOC, type Bloque, type DocNativo, type Tramo } from "./wiki-doc";

/* ---------- Lo que manda la API (sólo lo que se usa) ---------- */

export interface TextoRico {
  type?: string;
  plain_text?: string;
  href?: string | null;
  annotations?: { bold?: boolean; italic?: boolean; strikethrough?: boolean; underline?: boolean; code?: boolean };
  mention?: { type?: string; page?: { id?: string }; database?: { id?: string }; link_preview?: { url?: string } };
}

interface ArchivoNotion { type?: "file" | "external" | "file_upload"; file?: { url?: string }; external?: { url?: string }; caption?: TextoRico[]; name?: string }

export interface BloqueNotion {
  id: string;
  type: string;
  has_children?: boolean;
  /** Los hijos, ya traídos (la API los da aparte: wiki-notion-servidor.ts los cuelga acá). */
  hijos?: BloqueNotion[];
  [tipo: string]: unknown;
}

/* ---------- Ids y enlaces ---------- */

/** El id de Notion sin guiones y en minúsculas (de un id, una URL de notion.so o una de app.notion.com). null si no hay. */
export function idNotion(crudo: string | null | undefined): string | null {
  if (!crudo) return null;
  const t = crudo.trim();
  const plano = t.replace(/-/g, "");
  if (/^[0-9a-fA-F]{32}$/.test(plano)) return plano.toLowerCase();
  let u: URL;
  try { u = new URL(t); } catch { return null; }
  const host = u.hostname.toLowerCase();
  if (!(host === "notion.so" || host.endsWith(".notion.so") || host === "notion.com" || host.endsWith(".notion.com") || host.endsWith(".notion.site"))) return null;
  /* El id es el último pedazo de 32 hexadecimales del camino (/Titulo-<id>, /p/<id>, /<workspace>/<id>). */
  const m = u.pathname.replace(/-/g, "").match(/[0-9a-fA-F]{32}(?!.*[0-9a-fA-F]{32})/);
  return m ? m[0].toLowerCase() : null;
}

/** El id con los guiones que usa la API (8-4-4-4-12). */
export const conGuiones = (id: string) => `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;

/** La dirección para abrir una página en Notion. */
export const enlaceDeNotion = (id: string) => `https://www.notion.so/${id.replace(/-/g, "")}`;

/** Un enlace a otra página de Notion que ya está en la wiki se abre en la wiki. */
export type ResolverPagina = (idPagina: string) => string | undefined;

function enlaceDe(href: string | null | undefined, resolver?: ResolverPagina): string | undefined {
  if (!href) return undefined;
  /* Notion escribe los links a sus propias páginas como relativos: «/<id>» o «/Titulo-<id>#bloque». */
  const id = href.startsWith("/") ? idNotion(`https://www.notion.so${href}`) : idNotion(href);
  if (id && resolver) {
    const interno = resolver(id);
    if (interno) return interno;
  }
  /* Un enlace relativo de Notion (/<id>) es una página del mismo espacio. */
  if (href.startsWith("/") && id) return resolver?.(id) ?? enlaceDeNotion(id);
  return enlaceSeguro(href);
}

/* ---------- El texto ---------- */

export function tramosDe(rt: TextoRico[] | undefined, resolver?: ResolverPagina): Tramo[] {
  const out: Tramo[] = [];
  for (const r of rt ?? []) {
    const x = (r.plain_text ?? "").replace(/\u0000/g, "");
    if (!x) continue;
    const t: Tramo = { x };
    const a = r.annotations ?? {};
    if (a.bold) t.b = 1;
    if (a.italic) t.i = 1;
    if (a.underline) t.u = 1;
    if (a.strikethrough) t.s = 1;
    if (a.code) t.k = 1;
    const pagina = r.mention?.page?.id ?? r.mention?.database?.id;
    const href = enlaceDe(r.href ?? (pagina ? enlaceDeNotion(pagina) : r.mention?.link_preview?.url), resolver);
    if (href) t.href = href;
    out.push(t);
  }
  return compactar(out);
}

const textoDe = (rt: TextoRico[] | undefined) => (rt ?? []).map((r) => r.plain_text ?? "").join("");

/* ---------- Los bloques ---------- */

const TONOS: Record<string, NonNullable<Extract<Bloque, { t: "aviso" }>["tono"]>> = {
  gray: "gris", brown: "naranja", orange: "naranja", yellow: "amarillo", green: "verde", blue: "azul", purple: "violeta", pink: "violeta", red: "rojo",
};
const tonoDe = (color: unknown) => (typeof color === "string" ? TONOS[color.replace(/_background$/, "")] : undefined);

function datos<T>(b: BloqueNotion): T {
  return ((b[b.type] ?? {}) as T);
}

/** La dirección de una imagen o archivo: los subidos a Notion vencen en una hora, así que se guardan aparte (ver el servidor). */
function urlDeArchivo(a: ArchivoNotion | undefined): { url: string; propio: boolean } | null {
  if (!a) return null;
  if (a.type === "external" && a.external?.url) return { url: a.external.url, propio: false };
  if ((a.type === "file" || a.type === "file_upload") && a.file?.url) return { url: a.file.url, propio: true };
  return null;
}

export interface Opciones {
  /** Otra página de Notion que está en la wiki → su dirección en la wiki. */
  resolver?: ResolverPagina;
  /** Una imagen subida a Notion (id del bloque) → dónde quedó guardada (`wiki-img:<ruta>`). Sin esto, no se muestra. */
  imagen?: (idBloque: string) => string | undefined;
}

const TOPE_BLOQUES = 6000;

interface Ctx { o: Opciones; n: number; truncado: boolean }

/** Lo de un ítem de lista: su texto y, como subítems, sus hijos (las listas anidadas de Notion). */
function itemsDeLista(bs: BloqueNotion[], ctx: Ctx, nivel: number, tipo: string, out: { n: number; c: Tramo[]; chk?: 0 | 1 }[]) {
  for (const b of bs) {
    ctx.n += 1;
    const d = datos<{ rich_text?: TextoRico[]; checked?: boolean }>(b);
    const c = tramosDe(d.rich_text, ctx.o.resolver);
    const item: { n: number; c: Tramo[]; chk?: 0 | 1 } = { n: nivel, c: c.length ? c : [{ x: " " }] };
    if (tipo === "to_do") item.chk = d.checked ? 1 : 0;
    out.push(item);
    if (b.hijos?.length && nivel < 6) {
      /* Los hijos de un ítem van un nivel adentro, sean de la misma clase de lista o no: así no se corta la lista. */
      for (const h of b.hijos) {
        if (h.type === "bulleted_list_item" || h.type === "numbered_list_item" || h.type === "to_do") itemsDeLista([h], ctx, nivel + 1, h.type, out);
        else {
          const texto = tramosDe(datos<{ rich_text?: TextoRico[] }>(h).rich_text, ctx.o.resolver);
          if (texto.length) out.push({ n: nivel + 1, c: texto });
        }
      }
    }
  }
}

function convertir(bs: BloqueNotion[] | undefined, ctx: Ctx): Bloque[] {
  const out: Bloque[] = [];
  const lista = bs ?? [];
  for (let i = 0; i < lista.length; i++) {
    if (ctx.n >= TOPE_BLOQUES) { ctx.truncado = true; break; }
    const b = lista[i];
    ctx.n += 1;
    const r = ctx.o.resolver;
    switch (b.type) {
      case "paragraph": {
        const c = tramosDe(datos<{ rich_text?: TextoRico[] }>(b).rich_text, r);
        if (c.length) out.push({ t: "p", c });
        /* Un párrafo con hijos (sangría en Notion): los hijos van debajo. */
        if (b.hijos?.length) out.push(...convertir(b.hijos, ctx));
        break;
      }
      case "heading_1": case "heading_2": case "heading_3": case "heading_4": {
        const d = datos<{ rich_text?: TextoRico[]; is_toggleable?: boolean }>(b);
        const n = (Number(b.type.slice(-1)) as 1 | 2 | 3 | 4);
        const c = tramosDe(d.rich_text, r);
        if (!c.length) break;
        if (d.is_toggleable && b.hijos?.length) out.push({ t: "pliegue", c, n: Math.min(n, 3) as 1 | 2 | 3, hijos: convertir(b.hijos, ctx) });
        else out.push({ t: "h", n, id: b.id.replace(/-/g, ""), c });
        break;
      }
      case "bulleted_list_item": case "numbered_list_item": case "to_do": {
        /* Los ítems seguidos de la misma clase son una sola lista. */
        const tipo = b.type;
        const seguidos: BloqueNotion[] = [b];
        while (i + 1 < lista.length && lista[i + 1].type === tipo) seguidos.push(lista[++i]);
        ctx.n -= 1;
        const items: { n: number; c: Tramo[]; chk?: 0 | 1 }[] = [];
        itemsDeLista(seguidos, ctx, 0, tipo, items);
        out.push(tipo === "numbered_list_item" ? { t: "lista", ord: 1, items } : { t: "lista", items });
        break;
      }
      case "quote": {
        const c = tramosDe(datos<{ rich_text?: TextoRico[] }>(b).rich_text, r);
        out.push({ t: "cita", hijos: [...(c.length ? [{ t: "p", c } as Bloque] : []), ...convertir(b.hijos, ctx)] });
        break;
      }
      case "callout": {
        const d = datos<{ rich_text?: TextoRico[]; icon?: { type?: string; emoji?: string }; color?: string }>(b);
        const c = tramosDe(d.rich_text, r);
        const hijos = [...(c.length ? [{ t: "p", c } as Bloque] : []), ...convertir(b.hijos, ctx)];
        if (!hijos.length) break;
        const aviso: Extract<Bloque, { t: "aviso" }> = { t: "aviso", hijos };
        if (d.icon?.type === "emoji" && d.icon.emoji) aviso.ico = d.icon.emoji.slice(0, 8);
        const tono = tonoDe(d.color);
        if (tono) aviso.tono = tono;
        out.push(aviso);
        break;
      }
      case "toggle": {
        const c = tramosDe(datos<{ rich_text?: TextoRico[] }>(b).rich_text, r);
        out.push({ t: "pliegue", c: c.length ? c : [{ x: "Desplegar" }], hijos: convertir(b.hijos, ctx) });
        break;
      }
      case "code": {
        const d = datos<{ rich_text?: TextoRico[]; language?: string }>(b);
        const x = textoDe(d.rich_text).slice(0, 50_000);
        if (x.trim()) out.push(d.language && d.language !== "plain text" ? { t: "codigo", x, lang: d.language.slice(0, 30) } : { t: "codigo", x });
        break;
      }
      case "divider": out.push({ t: "hr" }); break;
      case "equation": {
        const x = String(datos<{ expression?: string }>(b).expression ?? "").trim();
        if (x) out.push({ t: "codigo", x });
        break;
      }
      case "table": {
        const d = datos<{ has_column_header?: boolean }>(b);
        const filas: Bloque[][][] = [];
        for (const fila of b.hijos ?? []) {
          if (fila.type !== "table_row") continue;
          ctx.n += 1;
          const celdas = datos<{ cells?: TextoRico[][] }>(fila).cells ?? [];
          filas.push(celdas.map((celda) => { const c = tramosDe(celda, r); return c.length ? [{ t: "p", c } as Bloque] : []; }));
        }
        if (filas.length) out.push(d.has_column_header ? { t: "tabla", filas, cab: 1 } : { t: "tabla", filas });
        break;
      }
      case "image": {
        const a = datos<ArchivoNotion>(b);
        const u = urlDeArchivo(a);
        const alt = textoDe(a.caption).slice(0, 300) || undefined;
        const src = u?.propio ? ctx.o.imagen?.(b.id.replace(/-/g, "")) : u && /^https:\/\//i.test(u.url) ? u.url : undefined;
        if (src) out.push(alt ? { t: "img", src, alt } : { t: "img", src });
        if (alt) out.push({ t: "p", c: [{ x: alt, i: 1 }], sub: 1 });
        break;
      }
      case "video": case "file": case "pdf": case "audio": case "embed": case "bookmark": case "link_preview": {
        const d = datos<ArchivoNotion & { url?: string }>(b);
        const u = d.url ?? urlDeArchivo(d)?.url;
        /* Un archivo subido a Notion (vence en una hora) no sirve como enlace guardado: se abre desde Notion. */
        const propio = !d.url && urlDeArchivo(d)?.propio;
        const href = propio ? undefined : enlaceDe(u, r);
        const titulo = textoDe(d.caption).trim() || d.name?.trim() || (href ? new URL(href, "https://x").hostname.replace(/^www\./, "") : "");
        const tipo = b.type === "video" || b.type === "audio" ? "video" : b.type === "file" || b.type === "pdf" ? "archivo" : "web";
        if (href) out.push({ t: "enlace", href, x: (titulo || href).slice(0, 200), tipo });
        else if (titulo) out.push({ t: "p", c: [{ x: `${tipo === "video" ? "Video" : "Archivo"} en Notion: ${titulo}`, i: 1 }] });
        break;
      }
      case "child_page": {
        const titulo = String(datos<{ title?: string }>(b).title ?? "").trim() || "Página sin título";
        const id = b.id.replace(/-/g, "");
        out.push({ t: "enlace", href: r?.(id) ?? enlaceDeNotion(id), x: titulo.slice(0, 200), tipo: "pagina" });
        break;
      }
      case "link_to_page": {
        const d = datos<{ type?: string; page_id?: string; database_id?: string }>(b);
        const id = (d.page_id ?? d.database_id ?? "").replace(/-/g, "");
        /* Las tablas (database_id) son el índice de la wiki: no se repiten adentro de la página. */
        if (id && d.page_id) out.push({ t: "enlace", href: r?.(id) ?? enlaceDeNotion(id), x: "Ver la página", tipo: "pagina" });
        break;
      }
      case "column_list": case "column": case "synced_block": case "template":
        /* Columnas y bloques sincronizados: se leen de arriba abajo. */
        out.push(...convertir(b.hijos, ctx));
        break;
      case "child_database": case "table_of_contents": case "breadcrumb": case "unsupported":
        /* Una tabla de Notion adentro de la página es el índice de la wiki (sus filas son los documentos). */
        break;
      default:
        /* Algo que no se conoce: si tiene texto, se muestra como párrafo; si no, se saltea. */
        {
          const c = tramosDe(datos<{ rich_text?: TextoRico[] }>(b).rich_text, r);
          if (c.length) out.push({ t: "p", c });
          if (b.hijos?.length) out.push(...convertir(b.hijos, ctx));
        }
    }
  }
  return out;
}

/** Los bloques de una página (con sus hijos ya colgados) → el documento para el visor. */
export function docDeNotion(bloques: BloqueNotion[], o: Opciones = {}): DocNativo {
  const ctx: Ctx = { o, n: 0, truncado: false };
  const out = convertir(bloques, ctx);
  return ctx.truncado ? { v: VERSION_DOC, bloques: out, truncado: 1 } : { v: VERSION_DOC, bloques: out };
}

/** Lo que dice el documento, en texto plano (para buscar adentro y para la IA). */
export function textoPlano(doc: DocNativo, tope = 400_000): string {
  const partes: string[] = [];
  let largo = 0;
  const tramos = (c: Tramo[]) => c.map((t) => t.x).join("");
  const ir = (bs: Bloque[]) => {
    for (const b of bs) {
      if (largo > tope) return;
      let x = "";
      switch (b.t) {
        case "h": case "p": x = tramos(b.c); break;
        case "lista": x = b.items.map((it) => `${it.chk === undefined ? "•" : it.chk ? "[x]" : "[ ]"} ${tramos(it.c)}`).join("\n"); break;
        case "tabla": x = b.filas.map((f) => f.map((celda) => celda.map((y) => (y.t === "p" ? tramos(y.c) : "")).join(" ")).join(" | ")).join("\n"); break;
        case "codigo": x = b.x; break;
        case "enlace": x = b.x; break;
        case "img": x = b.alt ?? ""; break;
        case "pliegue": partes.push(tramos(b.c)); ir(b.hijos); continue;
        case "aviso": case "cita": ir(b.hijos); continue;
        case "hr": continue;
      }
      if (x) { partes.push(x); largo += x.length + 1; }
    }
  };
  ir(doc.bloques);
  return partes.join("\n").slice(0, tope);
}

/* ---------- Las propiedades de una fila (un SOP o un recurso) ---------- */

interface Propiedad { type?: string; title?: TextoRico[]; rich_text?: TextoRico[]; select?: { name?: string } | null; status?: { name?: string } | null; url?: string | null }

export interface FilaNotion {
  id: string;
  url?: string;
  last_edited_time?: string;
  in_trash?: boolean;
  archived?: boolean;
  properties?: Record<string, Propiedad>;
}

export function tituloDeFila(f: FilaNotion): string {
  for (const p of Object.values(f.properties ?? {})) if (p.type === "title") return textoDe(p.title).trim();
  return "";
}

/** «Documentado», «En desarrollo», «Pendiente documentar»… (la propiedad Estado, si la tabla la tiene). */
export function estadoDeFila(f: FilaNotion): string | null {
  const p = f.properties?.Estado ?? f.properties?.estado;
  return p?.select?.name ?? p?.status?.name ?? null;
}

/** Un SOP «en desarrollo» o «pendiente» queda como borrador: sólo lo ven quienes editan la wiki. */
export function esBorrador(estado: string | null): boolean {
  if (!estado) return false;
  const e = estado.toLowerCase();
  return e.includes("pendiente") || e.includes("desarrollo") || e.includes("borrador");
}

/** La primera propiedad de tipo URL con algo (el «Link SOP»): si la página está vacía, el documento es ese enlace. */
export function enlaceDeFila(f: FilaNotion): string | null {
  for (const [nombre, p] of Object.entries(f.properties ?? {})) {
    if (p.type === "url" && p.url && /^https?:\/\//.test(p.url) && /link|enlace|url|doc/i.test(nombre)) return p.url;
  }
  return null;
}

/* ---------- Qué tablas entran y adónde ---------- */

/** «Sistemas y SOPs — Ventas» → «Sistemas y SOPs»; «Recursos — Ventas» → «Recursos». null = no entra (reuniones, semáforo, análisis…). */
export function grupoDeTabla(titulo: string): string | null {
  const t = titulo.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (/^sistemas y sops?\b/.test(t) || /^sops?\b/.test(t)) return "Sistemas y SOPs";
  if (/^recursos\b/.test(t)) return "Recursos";
  return null;
}

/** Quién ve cada área del BOS (Manu, 07/12). Son las áreas de permisos de la app (lib/permisos AREAS); `__duenos` no lo tiene
    ningún tipo de cuenta, así que esa sección la ven sólo los dueños. Se usa al CREAR la sección: después se cambia en la app. */
export const AREAS_DEL_BOS: Record<string, string[] | null> = {
  "nucleo del negocio": null,          // todo el equipo, para leer
  comercial: ["ventas"],               // director comercial, closers y Aldana
  marketing: ["marketing"],            // Aldana y Agustín
  contenido: ["marketing"],            // Aldana y Agustín
  operaciones: ["__duenos"],           // Manu
  finanzas: ["finanzas"],              // Aldana
  servicio: ["alumnos"],               // Aldana y Liliana
  ceo: ["__duenos"],                   // Yari
  equipo: ["__duenos"],                // Yari
};

export function areasDelBos(area: string): string[] | null {
  const clave = area.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  /* Un área nueva que no está en la lista: cerrada (sólo dueños) hasta que alguien diga quién la ve. */
  if (clave in AREAS_DEL_BOS) return AREAS_DEL_BOS[clave];
  /* «Núcleo», «Núcleo del negocio», «Comercial y ventas»…: alcanza con la primera palabra. */
  const primera = clave.split(/[^a-z]+/).find(Boolean) ?? "";
  const k = Object.keys(AREAS_DEL_BOS).find((x) => x.split(" ")[0] === primera);
  return k ? AREAS_DEL_BOS[k] : ["__duenos"];
}

/** El id de la sección de la wiki para un área del BOS. */
export const seccionDeArea = (idArea: string) => `wsec_n_${idArea.replace(/-/g, "")}`;
