/* ==================================================================
   Un Google Doc con la cara de la app (pedido de Juan, 07/12: «que los
   documentos matcheen el UI/UX de la app»).

   Google exporta el Doc en HTML lleno de estilos propios (Arial, hoja
   blanca, márgenes de impresión). Acá ese HTML se pasa a bloques simples
   —títulos, párrafos, listas, tablas, imágenes— con sólo lo que importa
   del texto (negrita, cursiva, subrayado, tachado, links). La pantalla
   arma cada bloque con sus propios elementos de React y la tipografía de
   la app: nunca se inserta HTML de afuera, así que un Doc no puede meter
   un script ni un estilo en el ERP.

   Corre en el servidor al sincronizar (y en las pruebas): no usa el DOM.
   ================================================================== */

/** Sube cuando cambia la forma de los bloques: lo guardado con otra versión se vuelve a traer. */
export const VERSION_DOC = 1;

export interface Tramo {
  x: string;
  b?: 1; i?: 1; u?: 1; s?: 1;
  /** Código en línea (Notion). */
  k?: 1;
  /** Sólo http(s), mailto, un ancla del mismo documento (#…) o otro documento de la wiki (/documentacion?doc=…). */
  href?: string;
}
/* Los de Notion (07/12, 3.ª parte) suman avisos, desplegables, citas, código y tarjetas de enlace. Sumar tipos no cambia
   la versión: lo guardado antes sigue valiendo y un visor viejo saltea lo que no conoce. */
export type Bloque =
  | { t: "h"; n: 1 | 2 | 3 | 4; id?: string; c: Tramo[] }
  | { t: "p"; id?: string; c: Tramo[]; sub?: 1 }
  /** `chk`: una lista de tareas (0 sin hacer, 1 hecha). */
  | { t: "lista"; ord?: 1; items: { n: number; c: Tramo[]; chk?: 0 | 1 }[] }
  | { t: "tabla"; filas: Bloque[][][]; cab?: 1 }
  /** `src`: https, o `wiki-img:<ruta>` (una imagen de Notion guardada en el bucket wiki-imagenes). */
  | { t: "img"; src: string; alt?: string }
  | { t: "hr" }
  /** Un callout de Notion: un recuadro con su emoji. `tono`: el color de Notion, reducido a los de la app. */
  | { t: "aviso"; ico?: string; tono?: "gris" | "naranja" | "verde" | "rojo" | "azul" | "violeta" | "amarillo"; hijos: Bloque[] }
  /** Un desplegable (toggle) o un título desplegable. */
  | { t: "pliegue"; c: Tramo[]; n?: 1 | 2 | 3; hijos: Bloque[] }
  | { t: "cita"; hijos: Bloque[] }
  | { t: "codigo"; x: string; lang?: string }
  /** Un video, un archivo, un marcador o una página: una tarjeta que abre afuera (o en la wiki, si es otro documento suyo). */
  | { t: "enlace"; href: string; x: string; tipo?: "video" | "archivo" | "pagina" | "web" };

export interface DocNativo { v: number; bloques: Bloque[]; truncado?: 1; error?: string }

const TOPE_BLOQUES = 6000;
const TOPE_TEXTO = 600_000;

/* ---------- Leer el HTML (sin DOM) ---------- */

interface Nodo { tag: string; attrs: Record<string, string>; hijos: (Nodo | string)[] }

const VACIOS = new Set(["br", "hr", "img", "meta", "link", "col", "input", "wbr", "area", "base", "source"]);
const CIERRAN_P = new Set(["p", "ul", "ol", "table", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "div", "blockquote", "pre"]);
const IGNORAR = new Set(["head", "style", "script", "title", "noscript", "iframe", "object", "embed", "svg", "math", "template", "form", "button", "select", "textarea"]);

const ENTIDADES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", times: "×", divide: "÷",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
  agrave: "à", egrave: "è", igrave: "ì", ograve: "ò", ugrave: "ù", acirc: "â", ecirc: "ê", ocirc: "ô", atilde: "ã", otilde: "õ", ccedil: "ç", Ccedil: "Ç",
  ntilde: "ñ", Ntilde: "Ñ", uuml: "ü", Uuml: "Ü", iuml: "ï", euml: "ë", ouml: "ö", auml: "ä", iquest: "¿", iexcl: "¡",
  ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", sbquo: "‚", bdquo: "„", laquo: "«", raquo: "»", hellip: "…", mdash: "—", ndash: "–",
  bull: "•", middot: "·", deg: "°", euro: "€", pound: "£", cent: "¢", copy: "©", reg: "®", trade: "™", ordm: "º", ordf: "ª",
  rarr: "→", larr: "←", uarr: "↑", darr: "↓", check: "✓", sect: "§", para: "¶", plusmn: "±", frac12: "½", frac14: "¼", frac34: "¾", sup2: "²", sup3: "³",
  zwj: "‍", zwnj: "‌", shy: "",
};

export function decodificar(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]{1,31});/g, (todo, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    }
    return ENTIDADES[e] ?? todo;
  });
}

function atributos(crudo: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s=\/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(crudo))) out[m[1].toLowerCase()] = decodificar(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

function arbol(html: string): { raiz: Nodo; css: string } {
  const raiz: Nodo = { tag: "#raiz", attrs: {}, hijos: [] };
  const pila: Nodo[] = [raiz];
  let css = "";
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const [todo, cierre, nombre, resto, texto] = m;
    if (texto !== undefined || todo === "<") { pila[pila.length - 1].hijos.push(texto ?? "<"); continue; }
    if (!nombre) continue;
    const tag = nombre.toLowerCase();
    if (cierre) {
      for (let k = pila.length - 1; k > 0; k--) if (pila[k].tag === tag) { pila.length = k; break; }
      continue;
    }
    if (tag === "style" || tag === "script" || tag === "textarea" || tag === "title") {
      /* Su contenido es texto crudo hasta el cierre: se saltea (y el CSS se guarda para leer las clases). */
      const fin = html.toLowerCase().indexOf(`</${tag}`, re.lastIndex);
      const dentro = html.slice(re.lastIndex, fin === -1 ? html.length : fin);
      if (tag === "style") css += dentro;
      re.lastIndex = fin === -1 ? html.length : html.indexOf(">", fin) + 1 || html.length;
      continue;
    }
    const n: Nodo = { tag, attrs: atributos(resto ?? ""), hijos: [] };
    /* Un bloque no va adentro de un <p>: lo cierra (como hace el navegador). */
    if (CIERRAN_P.has(tag)) {
      for (let k = pila.length - 1; k > 0; k--) {
        if (["td", "th", "li", "div", "body", "table"].includes(pila[k].tag)) break;
        if (pila[k].tag === "p") { pila.length = k; break; }
      }
    }
    /* Un <li> o una celda no se anidan: si llega otro, el anterior se cierra. */
    if (tag === "li" || tag === "tr" || tag === "td" || tag === "th") {
      const corta = tag === "li" ? ["li"] : tag === "tr" ? ["tr", "td", "th"] : ["td", "th"];
      const tope = tag === "li" ? ["ul", "ol"] : ["table", "tbody", "thead"];
      for (let k = pila.length - 1; k > 0; k--) {
        if (tope.includes(pila[k].tag)) break;
        if (corta.includes(pila[k].tag)) { pila.length = k; break; }
      }
    }
    pila[pila.length - 1].hijos.push(n);
    if (!VACIOS.has(tag) && !/\/\s*$/.test(resto ?? "")) pila.push(n);
  }
  return { raiz, css };
}

/* ---------- Lo que dice el estilo ---------- */

interface Marcas { b?: 1; i?: 1; u?: 1; s?: 1 }

function marcasDeEstilo(estilo: string): Marcas & { fuera?: boolean } {
  const out: Marcas & { fuera?: boolean } = {};
  for (const d of estilo.split(";")) {
    const i = d.indexOf(":");
    if (i < 0) continue;
    const k = d.slice(0, i).trim().toLowerCase();
    const v = d.slice(i + 1).trim().toLowerCase();
    if (k === "font-weight") { if (v === "bold" || v === "bolder" || Number(v) >= 600) out.b = 1; }
    else if (k === "font-style") { if (v.includes("italic") || v.includes("oblique")) out.i = 1; }
    else if (k === "text-decoration" || k === "text-decoration-line") {
      if (v.includes("underline")) out.u = 1;
      if (v.includes("line-through")) out.s = 1;
    } else if (k === "display" && v === "none") out.fuera = true;
  }
  return out;
}

/** Las clases del <style> de Google (`.c3{font-weight:700}`) con lo que marcan. */
function clasesDelCss(css: string): Map<string, Marcas> {
  const out = new Map<string, Marcas>();
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    const marcas = marcasDeEstilo(m[2]);
    delete marcas.fuera;
    if (!Object.keys(marcas).length) continue;
    for (const sel of m[1].split(",")) {
      const c = /^\s*(?:[a-z0-9]+)?\.([a-zA-Z0-9_-]+)\s*$/.exec(sel);
      if (c) out.set(c[1], { ...out.get(c[1]), ...marcas });
    }
  }
  return out;
}

/* ---------- Links ---------- */

/** Google envuelve los links (`google.com/url?q=…`): se saca el de verdad. Sólo pasan http(s), mailto y anclas. */
export function enlaceSeguro(href: string | undefined): string | undefined {
  if (!href) return undefined;
  let h = href.trim();
  if (h.startsWith("#")) return /^#[A-Za-z0-9._:-]{1,120}$/.test(h) ? h : undefined;
  try {
    const u = new URL(h);
    if ((u.hostname === "www.google.com" || u.hostname === "google.com") && u.pathname === "/url") {
      const q = u.searchParams.get("q");
      if (q) h = q;
    }
  } catch { return undefined; }
  try {
    const u = new URL(h);
    if (u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:") return u.toString();
  } catch { /* no es una dirección */ }
  return undefined;
}

function imagenSegura(src: string | undefined): string | undefined {
  if (!src) return undefined;
  try {
    const u = new URL(src.trim());
    return u.protocol === "https:" ? u.toString() : undefined;
  } catch { return undefined; }
}

/* ---------- Del árbol a bloques ---------- */

interface Ctx { clases: Map<string, Marcas>; bloques: number; texto: number; truncado: boolean }

function marcasDe(n: Nodo, ctx: Ctx): Marcas & { fuera?: boolean } {
  let m: Marcas & { fuera?: boolean } = {};
  for (const c of (n.attrs.class ?? "").split(/\s+/)) { const x = ctx.clases.get(c); if (x) m = { ...m, ...x }; }
  m = { ...m, ...marcasDeEstilo(n.attrs.style ?? "") };
  if (n.tag === "b" || n.tag === "strong") m.b = 1;
  if (n.tag === "i" || n.tag === "em") m.i = 1;
  if (n.tag === "u" || n.tag === "ins") m.u = 1;
  if (n.tag === "s" || n.tag === "strike" || n.tag === "del") m.s = 1;
  return m;
}

/** El texto de un párrafo con sus marcas; las imágenes que tenga adentro salen aparte. */
function tramos(n: Nodo, ctx: Ctx, heredadas: Marcas, href: string | undefined, out: Tramo[], imgs: Bloque[]) {
  for (const h of n.hijos) {
    if (typeof h === "string") {
      const x = decodificar(h).replace(/[\r\n\t]+/g, " ");
      if (!x) continue;
      ctx.texto += x.length;
      const t: Tramo = { x, ...heredadas };
      if (href) { t.href = href; delete t.u; }
      out.push(t);
      continue;
    }
    if (IGNORAR.has(h.tag)) continue;
    if (h.tag === "br") { out.push({ x: "\n", ...heredadas }); continue; }
    if (h.tag === "img") {
      const src = imagenSegura(h.attrs.src);
      if (src) imgs.push({ t: "img", src, ...(h.attrs.alt?.trim() ? { alt: h.attrs.alt.trim().slice(0, 300) } : {}) });
      continue;
    }
    const m = marcasDe(h, ctx);
    if (m.fuera) continue;
    delete m.fuera;
    tramos(h, ctx, { ...heredadas, ...m }, h.tag === "a" ? enlaceSeguro(h.attrs.href) ?? href : href, out, imgs);
  }
}

const igual = (a: Tramo, b: Tramo) => a.b === b.b && a.i === b.i && a.u === b.u && a.s === b.s && a.k === b.k && a.href === b.href;

/** Junta tramos iguales seguidos y recorta los espacios de las puntas. */
export function compactar(ts: Tramo[]): Tramo[] {
  const out: Tramo[] = [];
  for (const t of ts) {
    const ult = out[out.length - 1];
    if (ult && igual(ult, t)) ult.x += t.x; else out.push({ ...t });
  }
  while (out.length && !out[0].x.replace(/^[\s ]+/, "")) out.shift();
  while (out.length && !out[out.length - 1].x.replace(/[\s ]+$/, "")) out.pop();
  if (out.length) {
    out[0].x = out[0].x.replace(/^[  \n]+/, "");
    out[out.length - 1].x = out[out.length - 1].x.replace(/[  \n]+$/, "");
  }
  return out.filter((t) => t.x);
}

/** El ancla de un título o párrafo (Gemini enlaza los minutos a `#h.xxxx`). */
function idDe(n: Nodo): string | undefined {
  const id = n.attrs.id?.trim();
  return id && /^[A-Za-z0-9._:-]{1,120}$/.test(id) ? id : undefined;
}

/** El nivel de un ítem: la clase de Google termina en -N, o la sangría de a 36pt. */
function nivelDe(li: Nodo, lista: Nodo): number {
  const c = /-(\d)\b/.exec(lista.attrs.class ?? "");
  if (c) return Math.min(Number(c[1]), 8);
  const ml = /margin-left:\s*([\d.]+)pt/.exec(li.attrs.style ?? "");
  return ml ? Math.max(0, Math.min(8, Math.round(Number(ml[1]) / 36) - 1)) : 0;
}

function empujar(out: Bloque[], b: Bloque, ctx: Ctx) {
  if (ctx.bloques >= TOPE_BLOQUES || ctx.texto > TOPE_TEXTO) { ctx.truncado = true; return; }
  ctx.bloques += 1;
  out.push(b);
}

function bloquesDe(n: Nodo, ctx: Ctx, out: Bloque[]) {
  for (const h of n.hijos) {
    if (ctx.truncado) return;
    if (typeof h === "string") {
      /* Texto suelto entre bloques (raro en Google): va como párrafo. */
      const c = compactar([{ x: decodificar(h).replace(/\s+/g, " ") }]);
      if (c.length) empujar(out, { t: "p", c }, ctx);
      continue;
    }
    if (IGNORAR.has(h.tag)) continue;
    const m = marcasDe(h, ctx);
    if (m.fuera) continue;
    delete m.fuera;
    const tag = h.tag;
    if (/^h[1-6]$/.test(tag) || tag === "p") {
      const ts: Tramo[] = [], imgs: Bloque[] = [];
      tramos(h, ctx, m, undefined, ts, imgs);
      const c = compactar(ts);
      const id = idDe(h);
      const clase = h.attrs.class ?? "";
      if (c.length) {
        if (tag === "p" && /\btitle\b/.test(clase)) empujar(out, { t: "h", n: 1, ...(id ? { id } : {}), c }, ctx);
        else if (tag === "p") empujar(out, { t: "p", ...(id ? { id } : {}), c, ...(/\bsubtitle\b/.test(clase) ? { sub: 1 as const } : {}) }, ctx);
        else empujar(out, { t: "h", n: Math.min(4, Number(tag[1])) as 1 | 2 | 3 | 4, ...(id ? { id } : {}), c }, ctx);
      }
      for (const i of imgs) empujar(out, i, ctx);
      continue;
    }
    if (tag === "ul" || tag === "ol") {
      const items: { n: number; c: Tramo[] }[] = [];
      const imgs: Bloque[] = [];
      for (const li of h.hijos) {
        if (typeof li === "string" || li.tag !== "li") continue;
        const ts: Tramo[] = [];
        tramos(li, ctx, marcasDe(li, ctx), undefined, ts, imgs);
        const c = compactar(ts);
        if (c.length) items.push({ n: nivelDe(li, h), c });
      }
      if (items.length) {
        /* Google parte una lista en varias <ul> seguidas: si sigue la misma, se suma a la anterior. */
        const ult = out[out.length - 1];
        if (ult && ult.t === "lista" && Boolean(ult.ord) === (tag === "ol")) ult.items.push(...items);
        else empujar(out, { t: "lista", ...(tag === "ol" ? { ord: 1 as const } : {}), items }, ctx);
      }
      for (const i of imgs) empujar(out, i, ctx);
      continue;
    }
    if (tag === "table") {
      const filas: Bloque[][][] = [];
      const recorrerFilas = (x: Nodo) => {
        for (const f of x.hijos) {
          if (typeof f === "string") continue;
          if (f.tag === "tr") {
            const celdas: Bloque[][] = [];
            for (const td of f.hijos) {
              if (typeof td === "string" || (td.tag !== "td" && td.tag !== "th")) continue;
              const dentro: Bloque[] = [];
              const ts: Tramo[] = [], imgs: Bloque[] = [];
              /* Una celda puede traer párrafos o texto directo. */
              const tieneBloques = td.hijos.some((k) => typeof k !== "string" && /^(p|h[1-6]|ul|ol|table|div)$/.test(k.tag));
              if (tieneBloques) bloquesDe(td, ctx, dentro);
              else { tramos(td, ctx, marcasDe(td, ctx), undefined, ts, imgs); const c = compactar(ts); if (c.length) dentro.push({ t: "p", c }); dentro.push(...imgs); }
              celdas.push(dentro);
            }
            if (celdas.length) filas.push(celdas);
          } else if (f.tag === "thead" || f.tag === "tbody" || f.tag === "tfoot") recorrerFilas(f);
        }
      };
      recorrerFilas(h);
      if (filas.some((f) => f.some((c) => c.length))) empujar(out, { t: "tabla", filas }, ctx);
      continue;
    }
    if (tag === "hr") {
      const ult = out[out.length - 1];
      if (out.length && ult?.t !== "hr") empujar(out, { t: "hr" }, ctx);
      continue;
    }
    if (tag === "img") {
      const src = imagenSegura(h.attrs.src);
      if (src) empujar(out, { t: "img", src, ...(h.attrs.alt?.trim() ? { alt: h.attrs.alt.trim().slice(0, 300) } : {}) }, ctx);
      continue;
    }
    /* body, div, span sueltos, a sueltos…: se mira adentro. */
    bloquesDe(h, ctx, out);
  }
}

/** El HTML que exporta Google Docs → bloques con la cara de la app. */
export function docDeGoogle(html: string): DocNativo {
  const { raiz, css } = arbol(html);
  const ctx: Ctx = { clases: clasesDelCss(css), bloques: 0, texto: 0, truncado: false };
  const bloques: Bloque[] = [];
  bloquesDe(raiz, ctx, bloques);
  while (bloques.length && bloques[bloques.length - 1].t === "hr") bloques.pop();
  return { v: VERSION_DOC, bloques, ...(ctx.truncado ? { truncado: 1 as const } : {}) };
}

/** Lo guardado sirve si tiene la forma de esta versión (lo de otra versión o roto se vuelve a traer). */
export function docValido(x: unknown): x is DocNativo {
  return Boolean(x && typeof x === "object" && (x as DocNativo).v === VERSION_DOC && Array.isArray((x as DocNativo).bloques));
}
