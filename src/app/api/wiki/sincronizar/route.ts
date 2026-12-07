import { NextResponse } from "next/server";
import { exigirArea } from "@/lib/permisos-servidor";
import { nubeServidor } from "@/lib/servidor";
import { pasadaDrive } from "@/lib/wiki-drive-servidor";

/* Documentación → «Actualizar ahora»: la misma pasada que el cron, a pedido de quien edita la wiki. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true, cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No hay base configurada." }, { status: 503 });
  const resultado = await pasadaDrive(db);
  return NextResponse.json({ ok: true, resultado });
}
