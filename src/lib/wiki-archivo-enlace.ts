import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/* Documentación → el enlace firmado para ver un archivo de Drive adentro de la app (ver api/wiki/archivo).

   11/12: el enlace sólo sirve en el navegador que lo pidió. Quien pide recibe una llave en una cookie que el código
   de la página no puede leer, y el enlace lleva una huella de esa llave: copiado y pegado en otro lado no abre nada.
   Sin clave del servidor no se firma ni se acepta nada (antes, sin clave, se firmaba con una vacía). */

export const COOKIE_LLAVE = "wiki_llave";
export const VIGENCIA_MS = 2 * 60 * 60_000;
const LLAVE_OK = /^[A-Za-z0-9_-]{32,64}$/;

export type Enlace = { f: string; m: string };

const claveServidor = () => process.env.GOOGLE_CLIENT_SECRET?.trim() || process.env.GOOGLE_EMPRESA_CLIENT_SECRET?.trim() || "";
const firmar = (clave: string, cuerpo: string) => createHmac("sha256", clave).update(`wiki-archivo:${cuerpo}`).digest("base64url");
const huella = (llave: string) => createHash("sha256").update(`wiki-archivo:${llave}`).digest("base64url").slice(0, 22);

export const llaveNueva = () => randomBytes(32).toString("base64url");

export function llaveDeCookie(cookie: string | null): string | null {
  const m = /(?:^|;\s*)wiki_llave=([^;]+)/.exec(cookie ?? "");
  return m && LLAVE_OK.test(m[1]) ? m[1] : null;
}

export function armarEnlace(e: Enlace, llave: string, ahora = Date.now(), clave = claveServidor()): string | null {
  if (!clave || !LLAVE_OK.test(llave)) return null;
  const cuerpo = Buffer.from(JSON.stringify({ f: e.f, m: e.m, exp: ahora + VIGENCIA_MS, k: huella(llave) })).toString("base64url");
  return `${cuerpo}.${firmar(clave, cuerpo)}`;
}

export function leerEnlace(t: string | null, llave: string | null, ahora = Date.now(), clave = claveServidor()): Enlace | null {
  if (!clave || !llave) return null;
  const [cuerpo, s] = (t ?? "").split(".");
  if (!cuerpo || !s) return null;
  const a = Buffer.from(firmar(clave, cuerpo));
  const b = Buffer.from(s);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const x = JSON.parse(Buffer.from(cuerpo, "base64url").toString()) as { f: string; m: string; exp: number; k?: string };
    if (!x.k || x.k !== huella(llave)) return null;
    return ahora > x.exp || !/^[A-Za-z0-9_-]{10,}$/.test(x.f) ? null : { f: x.f, m: x.m };
  } catch { return null; }
}
