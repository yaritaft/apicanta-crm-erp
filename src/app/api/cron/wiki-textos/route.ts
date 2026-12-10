import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { pasadaTextos } from "@/lib/wiki-drive-servidor";

/* Cada 5 minutos: lee el texto de lo que falta (PDF, Word, Docs, hojas y presentaciones; los PDF escaneados por OCR)
   para que la búsqueda de la wiki y Martina encuentren lo que está adentro. No recorre el Drive: eso lo hace wiki-drive. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  try {
    const r = await pasadaTextos(db);
    if (r.errores.length) console.warn("[cron wiki-textos]", r.errores.slice(0, 5).join(" | "));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("[cron wiki-textos]", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo." }, { status: 500 });
  }
}
