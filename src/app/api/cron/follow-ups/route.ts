import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { pasadaFollowUps } from "@/lib/follow-ups/servidor";

/* Cada 10 minutos (22/12): arma el seguimiento de las llamadas que no cerraron, cierra el de quien ya compró o volvió a agendar y deja
   al día el Google Calendar de cada closer. No escribe mensajes: eso lo hace Julieta en el VPS (servicios/martina/src/follow-ups.mjs). */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  try {
    const r = await pasadaFollowUps(db);
    if (r.errores.length) console.warn("[cron follow-ups]", r.errores.slice(0, 5).join(" | "));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("[cron follow-ups]", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo." }, { status: 500 });
  }
}
