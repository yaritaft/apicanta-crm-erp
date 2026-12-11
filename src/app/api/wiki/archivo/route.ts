import { NextResponse } from "next/server";
import { baseDelPedido } from "@/lib/permisos-servidor";
import { nubeServidor } from "@/lib/servidor";
import { armarEnlace, COOKIE_LLAVE, leerEnlace, llaveDeCookie, llaveNueva, VIGENCIA_MS } from "@/lib/wiki-archivo-enlace";
import { conexionDrive, tokenDrive } from "@/lib/wiki-drive-servidor";

/* Documentación → ver un PDF (o cualquier archivo subido a Drive) adentro de la app.
   El visor de Google pide que cada persona tenga acceso al archivo en su propia cuenta, y si no lo tiene muestra
   «Necesitás acceso» o un link. Acá el archivo lo trae el ERP con el Drive de la empresa, a quien puede ver ese
   documento en la wiki.

   POST {id} con la sesión: comprueba con la base (las reglas de la wiki) que quien pide ve el documento y devuelve
   un enlace firmado por 2 horas. El visor de PDF del navegador no manda la sesión, por eso el enlace va firmado.
   GET ?t=: el archivo, por partes (Range) como lo pide el visor, sin pasar nunca el permiso de Google al navegador.

   11/12: el enlace sólo sirve en el navegador que lo pidió. El POST deja una llave en una cookie que el código de la
   página no puede leer (HttpOnly, sólo para esta ruta) y el enlace lleva una huella de esa llave: copiado y pegado
   en otro lado, sin la cookie, no abre nada. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;


const MUESTRA = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain", "audio/mpeg", "video/mp4"];
export async function POST(peticion: Request) {
  const mia = baseDelPedido(peticion);
  if (!mia) return NextResponse.json({ error: "Hace falta iniciar sesión." }, { status: 401 });
  const { id } = (await peticion.json().catch(() => ({}))) as { id?: string };
  if (!id) return NextResponse.json({ error: "Falta el documento." }, { status: 400 });
  /* Con la sesión de quien pide: si las reglas de la wiki no le dejan ver el documento, no vuelve nada. */
  const r = await mia.from("wiki_documentos").select('"driveId", "driveMime", titulo').eq("id", id).maybeSingle();
  const d = r.data as { driveId: string | null; driveMime: string | null; titulo: string } | null;
  if (r.error || !d) return NextResponse.json({ error: "No ves ese documento." }, { status: 404 });
  if (!d.driveId || !d.driveMime || d.driveMime.startsWith("application/vnd.google-apps.")) {
    return NextResponse.json({ error: "Ese documento no es un archivo de Drive." }, { status: 400 });
  }
  /* La misma llave para todos los documentos que abre este navegador: abrir otro no invalida el anterior. */
  const llave = llaveDeCookie(peticion.headers.get("cookie")) ?? llaveNueva();
  const t = armarEnlace({ f: d.driveId, m: d.driveMime }, llave);
  if (!t) return NextResponse.json({ error: "El servidor no tiene con qué firmar el enlace." }, { status: 503 });
  const res = NextResponse.json({ url: `/api/wiki/archivo?t=${t}` }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(COOKIE_LLAVE, llave, {
    httpOnly: true, sameSite: "strict", path: "/api/wiki/archivo",
    secure: new URL(peticion.url).protocol === "https:", maxAge: VIGENCIA_MS / 1000,
  });
  return res;
}

const texto = (mensaje: string, status: number) => new Response(mensaje, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function GET(peticion: Request) {
  const x = leerEnlace(new URL(peticion.url).searchParams.get("t"), llaveDeCookie(peticion.headers.get("cookie")));
  if (!x) return texto("Este enlace venció o se abrió en otro navegador: volvé a abrir el documento en la wiki.", 403);
  const db = nubeServidor();
  const c = db ? await conexionDrive(db) : null;
  if (!c) return texto("El Drive de la empresa no está conectado.", 503);
  const acceso = await tokenDrive(c.refreshToken, c.cliente);
  if (typeof acceso !== "string") return texto(acceso.error, 503);

  const rango = peticion.headers.get("range");
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(x.f)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${acceso}`, ...(rango ? { Range: rango } : {}) },
    cache: "no-store",
    signal: peticion.signal,
  }).catch(() => null);
  if (!r) return texto("Google Drive no contestó.", 504);
  if (!r.ok && r.status !== 206) {
    const cuerpo = await r.text().catch(() => "");
    if (/cannot be downloaded|malware/i.test(cuerpo)) return texto("El dueño de este archivo no deja bajarlo ni verlo fuera de Drive.", 403);
    return texto(`Google Drive respondió ${r.status}.`, r.status === 404 ? 404 : 502);
  }
  /* Sólo se muestran adentro los formatos que no corren código (un HTML o un SVG desde nuestro dominio podría). */
  const seVe = MUESTRA.includes(x.m);
  const h = new Headers({
    "Content-Type": seVe ? x.m : "application/octet-stream",
    "Content-Disposition": seVe ? "inline" : "attachment",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  for (const k of ["content-length", "content-range"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(r.body, { status: r.status, headers: h });
}
