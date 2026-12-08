import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { pasadaGoogle } from "@/lib/google-correo-servidor";

/* Cada 15 minutos: el correo y el calendario de la cuenta de Google de la empresa a Supabase y al cerebro de Martina
   (sólo lectura; ver lib/google-correo-servidor.ts). Sin el Google de la empresa conectado, no hace nada. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  try {
    const resultado = await pasadaGoogle(db);
    if (resultado.errores.length) console.warn("[cron google-empresa]", resultado.errores.slice(0, 5).join(" | "));
    return NextResponse.json({ ok: true, ...resultado });
  } catch (e) {
    console.error("[cron google-empresa]", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo." }, { status: 500 });
  }
}
