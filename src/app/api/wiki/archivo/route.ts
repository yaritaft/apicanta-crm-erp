import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { baseDelPedido } from "@/lib/permisos-servidor";
import { nubeServidor } from "@/lib/servidor";
import { firma } from "@/lib/youtube-analytics";
import { conexionDrive, tokenDrive } from "@/lib/wiki-drive-servidor";

/* Documentación → ver un PDF (o cualquier archivo subido a Drive) adentro de la app.
   El visor de Google pide que cada persona tenga acceso al archivo en su propia cuenta, y si no lo tiene muestra
   «Necesitás acceso» o un link. Acá el archivo lo trae el ERP con el Drive de la empresa, a quien puede ver ese
   documento en la wiki.

   POST {id} con la sesión: comprueba con la base (las reglas de la wiki) que quien pide ve el documento y devuelve
   un enlace firmado por 2 horas. El visor de PDF del navegador no manda la sesión, por eso el enlace va firmado.
   GET ?t=: el archivo, por partes (Range) como lo pide el visor, sin pasar nunca el permiso de Google al navegador. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MUESTRA = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain", "audio/mpeg", "video/mp4"];
const VIGENCIA_MS = 2 * 60 * 60_000;
const firmar = (cuerpo: string) => firma(`wiki-archivo:${cuerpo}`);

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
  const cuerpo = Buffer.from(JSON.stringify({ f: d.driveId, m: d.driveMime, exp: Date.now() + VIGENCIA_MS })).toString("base64url");
  return NextResponse.json({ url: `/api/wiki/archivo?t=${cuerpo}.${firmar(cuerpo)}` }, { headers: { "Cache-Control": "no-store" } });
}

function leer(t: string | null): { f: string; m: string } | null {
  const [cuerpo, s] = (t ?? "").split(".");
  if (!cuerpo || !s) return null;
  const a = Buffer.from(firmar(cuerpo));
  const b = Buffer.from(s);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const x = JSON.parse(Buffer.from(cuerpo, "base64url").toString()) as { f: string; m: string; exp: number };
    return Date.now() > x.exp || !/^[A-Za-z0-9_-]{10,}$/.test(x.f) ? null : x;
  } catch { return null; }
}

const texto = (mensaje: string, status: number) => new Response(mensaje, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function GET(peticion: Request) {
  const x = leer(new URL(peticion.url).searchParams.get("t"));
  if (!x) return texto("El enlace venció: volvé a abrir el documento en la wiki.", 403);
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
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  });
  for (const k of ["content-length", "content-range"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(r.body, { status: r.status, headers: h });
}
