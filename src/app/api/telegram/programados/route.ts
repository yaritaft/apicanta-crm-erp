import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { exigirArea } from "@/lib/permisos-servidor";
import { hayTelegram } from "@/lib/accesos-servidor";
import { CLAVE_CRON_PROGRAMADOS, mandarAhora, variablesDeMensajes } from "@/lib/telegram-programados-servidor";
import type { MensajeProgramado } from "@/lib/telegram-programados";

/* ==================================================================
   Servicio → Mensajes automáticos (Lili, 03/12). Los mensajes y sus envíos los lee y los guarda la pantalla
   directo en la base (RLS de supabase/telegram-programados.sql); acá va lo que necesita el servidor:
   GET: los grupos donde está el bot, los links que se completan solos y cuándo corrió la pasada automática.
   POST { accion: "mandar", id }: lo manda ya a sus grupos (no cuenta como el envío programado del día).
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["alumnos"], 1, { cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base configurada." }, { status: 503 });
  const [grupos, pasada, variables] = await Promise.all([
    db.from("telegram_grupos").select('"chatId", titulo, "botEsAdmin"').order("titulo"),
    db.from("cron_estado").select('"ejecutadoEn", ok, resultado').eq("clave", CLAVE_CRON_PROGRAMADOS).maybeSingle(),
    variablesDeMensajes(db, new URL(peticion.url).origin),
  ]);
  return NextResponse.json({
    bot: hayTelegram(), grupos: grupos.data ?? [], variables, pasada: pasada.data ?? null,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["alumnos"], 2, { cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base configurada." }, { status: 503 });
  if (!hayTelegram()) return NextResponse.json({ error: "Falta TELEGRAM_BOT_TOKEN en Vercel." }, { status: 503 });
  const b = (await peticion.json().catch(() => ({}))) as { accion?: string; id?: string };
  if (b.accion !== "mandar" || !b.id) return NextResponse.json({ error: "No sé hacer eso." }, { status: 400 });
  const r = await db.from("telegram_programados").select("texto, grupos").eq("id", b.id).maybeSingle();
  const p = r.data as Pick<MensajeProgramado, "texto" | "grupos"> | null;
  if (!p) return NextResponse.json({ error: "No encontré ese mensaje." }, { status: 404 });
  try {
    const resultado = await mandarAhora(db, p, new URL(peticion.url).origin);
    return NextResponse.json({ ok: resultado.every((x) => x.ok), resultado });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
