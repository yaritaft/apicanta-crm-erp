import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { generarInformeLargo, pendientesInforme } from "@/lib/qc/informe-largo";

/* ==================================================================
   Cada 15 minutos (desfasado del QC corto): una llamada con QC listo y
   sin informe largo recibe el informe por secciones (lib/qc/informe-largo.ts)
   y deja armado su mensaje de Slack. Una por vuelta: escribe ~20 mil tokens
   y tarda varios minutos. Comparte el tope de gasto mensual con el QC corto
   (QC_TOPE_MENSUAL_USD, 60 por defecto).
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 800;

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
  const gastado = (gastos ?? []).reduce((a, g) => a + Number(g.costoUsd || 0) + Number(g.costoInformeUsd || 0), 0);
  if (gastado >= tope) {
    console.warn(`[cron qc-informe] tope mensual alcanzado: US$ ${gastado.toFixed(2)} de ${tope}`);
    return NextResponse.json({ ok: true, omitido: "Tope mensual alcanzado", gastado, tope });
  }

  const [id] = await pendientesInforme(db, 1);
  if (!id) return NextResponse.json({ ok: true, gastado, tope, hecho: null });
  const hecho = await generarInformeLargo(db, id);
  if (hecho.estado === "error") console.error("[cron qc-informe]", hecho);
  return NextResponse.json({ ok: true, gastado, tope, hecho });
}
