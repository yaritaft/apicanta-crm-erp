import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { ErrorSinTablas } from "@/lib/whatsapp-servidor";
import { vigiarElLector } from "@/lib/whatsapp-vigia-servidor";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/* El vigía del lector de WhatsApp: cada 10 minutos mira su último latido y, si lleva más de 15 minutos sin leer los grupos (se cayó el
   servidor, WhatsApp desvinculó el número, no logra reconectarse), les avisa a los dueños por la campanita y por mail. Cuando vuelve,
   deja los avisos como leídos. Ver lib/whatsapp-vigia.ts. */

const CLAVE = "whatsapp-vigia";

async function dejarConstancia(db: NonNullable<ReturnType<typeof nubeServidor>>, fila: Record<string, unknown>) {
  try {
    const x = await db.from("cron_estado").upsert({ clave: CLAVE, ejecutadoEn: new Date().toISOString(), ...fila }, { onConflict: "clave" });
    if (x.error) console.error(`[cron/${CLAVE}] no pude guardar el estado:`, x.error.message);
  } catch (e) {
    console.error(`[cron/${CLAVE}] no pude guardar el estado:`, e instanceof Error ? e.message : e);
  }
}

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) return new NextResponse("Unauthorized", { status: 401 });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Falta configurar la base (SUPABASE_SERVICE_ROLE_KEY)." }, { status: 503 });

  try {
    const origen = process.env.APP_URL?.trim() || new URL(req.url).origin;
    const r = await vigiarElLector(db, { urlDeLaApp: origen });
    console.log(`[cron/${CLAVE}]`, JSON.stringify(r));
    await dejarConstancia(db, { ok: r.mails.fallidos === 0, resultado: r });
    return NextResponse.json(r);
  } catch (e) {
    /* Sin las tablas del lector (falta correr supabase/whatsapp-lector.sql) no hay nada que vigilar. */
    if (e instanceof ErrorSinTablas) return NextResponse.json({ estado: "nunca", alarma: false, avisosNuevos: 0, sinTablas: true });
    const error = e instanceof Error ? e.message : "No se pudo vigilar el lector.";
    console.error(`[cron/${CLAVE}] fallo entero:`, error);
    await dejarConstancia(db, { ok: false, resultado: { error } });
    return NextResponse.json({ error }, { status: 502 });
  }
}
