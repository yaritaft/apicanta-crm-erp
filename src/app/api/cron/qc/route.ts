import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { analizarGrabacion, pendientesQc } from "@/lib/qc/analizar";

/* ==================================================================
   Cada 15 minutos: las grabaciones nuevas de llamadas de closers que
   todavía no tienen su QC se analizan con Claude (lib/qc/analizar.ts), de
   a dos por vuelta para entrar en el tiempo de la función. Tiene un tope
   de gasto por mes (QC_TOPE_MENSUAL_USD, 60 por defecto): si se llega, para
   y lo dice; el mes siguiente sigue solo.
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const POR_VUELTA = 2;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base." }, { status: 503 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ ok: true, omitido: "Falta ANTHROPIC_API_KEY." });

  const tope = Number(process.env.QC_TOPE_MENSUAL_USD || 60);
  const inicioMes = new Date();
  inicioMes.setUTCDate(1);
  inicioMes.setUTCHours(0, 0, 0, 0);
  const { data: gastos } = await db.from("qc_llamadas").select("costoUsd, \"costoInformeUsd\"").gte("actualizadoEn", inicioMes.toISOString());
  /* Suma también el informe largo (cron qc-informe): el tope es uno solo. */
  const gastado = (gastos ?? []).reduce((a, g) => a + Number(g.costoUsd || 0) + Number(g.costoInformeUsd || 0), 0);
  if (gastado >= tope) {
    console.warn(`[cron qc] tope mensual alcanzado: US$ ${gastado.toFixed(2)} de ${tope}`);
    return NextResponse.json({ ok: true, omitido: "Tope mensual alcanzado", gastado, tope });
  }

  const ids = await pendientesQc(db, POR_VUELTA);
  const reloj = Date.now() + 270_000;
  const hechos = [];
  for (const id of ids) {
    if (Date.now() > reloj - 120_000) break; // no arrancar uno que no llega a terminar
    hechos.push(await analizarGrabacion(db, id));
  }
  const errores = hechos.filter((h) => h.estado === "error");
  if (errores.length) console.error("[cron qc]", errores);
  return NextResponse.json({ ok: true, gastado, tope, hechos });
}
