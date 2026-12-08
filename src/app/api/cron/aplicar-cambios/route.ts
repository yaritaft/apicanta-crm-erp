import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { aplicarCambios } from "@/lib/aplicar-cambios";

/* Cada minuto: escribe en el Drive los cambios que Martina propuso y alguien aprobó en Slack
   (ver lib/aplicar-cambios.ts). Sin cambios aprobados, no hace nada. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  try {
    const resultado = await aplicarCambios(db);
    if (resultado.errores) console.warn("[cron aplicar-cambios]", `${resultado.errores} con error`);
    return NextResponse.json({ ok: true, ...resultado });
  } catch (e) {
    console.error("[cron aplicar-cambios]", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo." }, { status: 500 });
  }
}
