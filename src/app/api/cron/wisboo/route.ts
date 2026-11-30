import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { pasadaDeWisboo } from "@/lib/wisboo-cruce-servidor";

/* Una vez por día: el cruce con Wisboo al día y el aviso a Servicio si aparece alguien con acceso y sin ficha (lib/wisboo-cruce-servidor.ts). */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  try { return NextResponse.json({ ok: true, ...(await pasadaDeWisboo(db)) }); }
  catch (e) {
    console.error("[cron wisboo]", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo." }, { status: 500 });
  }
}
