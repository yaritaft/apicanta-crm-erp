import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { conexionNotion, pasadaNotion } from "@/lib/wiki-notion-servidor";

/* Cada 15 minutos: la documentación al día con el BOS de Notion (lo nuevo, los nombres y lo que cambió adentro).
   Sin Notion conectado, no hace nada. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  if (!(await conexionNotion(db))) return NextResponse.json({ ok: true, conectado: false });
  try {
    const resultado = await pasadaNotion(db);
    if (resultado.errores.length) console.warn("[cron wiki-notion]", resultado.errores.slice(0, 5).join(" | "));
    return NextResponse.json({ ok: true, ...resultado });
  } catch (e) {
    console.error("[cron wiki-notion]", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo." }, { status: 500 });
  }
}
