import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { hayTelegram } from "@/lib/accesos-servidor";
import { anotarPasada, pasadaDeProgramados } from "@/lib/telegram-programados-servidor";

/* ==================================================================
   Los mensajes automáticos a los grupos de Telegram (Lili, 03/12): cada
   minuto (vercel.json) manda los que tocan, reintenta los que Telegram
   rechazó y avisa en la campanita de los que no salieron
   (lib/telegram-programados-servidor.ts).
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  if (!hayTelegram()) return NextResponse.json({ error: "Falta TELEGRAM_BOT_TOKEN." }, { status: 503 });
  try {
    const pasada = await pasadaDeProgramados(db);
    await anotarPasada(db, pasada.errores.length === 0, { ...pasada });
    return NextResponse.json({ ok: true, ...pasada });
  } catch (e) {
    const msj = e instanceof Error ? e.message : String(e);
    console.error("[cron telegram-programados]", msj);
    await anotarPasada(db, false, { error: msj }).catch(() => null);
    return NextResponse.json({ error: "No se pudo hacer la pasada." }, { status: 500 });
  }
}
