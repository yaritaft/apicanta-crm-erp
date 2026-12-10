import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { pasadaDrive } from "@/lib/wiki-drive-servidor";

/* Cada 15 minutos: la wiki al día con las carpetas del Drive (documentos nuevos, nombres y lo que cambió; el texto lo lee wiki-textos).
   Sin Drive conectado o sin carpetas, no hace nada. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  try {
    const resultado = await pasadaDrive(db, { sinTextos: true });
    if (resultado.errores.length && resultado.carpetas) console.warn("[cron wiki-drive]", resultado.errores.slice(0, 5).join(" | "));
    return NextResponse.json({ ok: true, ...resultado });
  } catch (e) {
    console.error("[cron wiki-drive]", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo." }, { status: 500 });
  }
}
