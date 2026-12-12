import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { baseDelPedido, correoDelPedido, exigirArea } from "@/lib/permisos-servidor";
import { anularPorIncobrable } from "@/lib/contratos-incobrable-servidor";

/* ==================================================================
   POST { ventaId }: alguien acaba de dar por incobrable lo que faltaba de una reserva. Anula el contrato que no firmó y le avisa a Customer
   Success (lib/contratos-de-baja.ts, Liliana 11/12). Igual que /api/contratos/baja: lo llama la pantalla apenas el cambio llega a la base,
   lo hace quien edita Ventas o Finanzas, sólo sobre una venta que ve con SU sesión, y mira en la base que de verdad sea una reserva con lo
   que faltaba dado por incobrable (si no, no hace nada). Si este pedido no sale, la pasada de cada hora hace lo mismo.
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const sinCache = { "Cache-Control": "no-store" };
const mal = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: sinCache });

export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ventas", "finanzas"], 2, { cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  const mia = baseDelPedido(peticion);
  if (!db || !mia) return mal("Sin base configurada.", 503);
  const b = ((await peticion.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  const ventaId = typeof b.ventaId === "string" ? b.ventaId.trim() : "";
  if (!ventaId) return mal("Falta qué venta.");
  const r = await mia.from("ventas").select("id").eq("id", ventaId).maybeSingle();
  if (!r.data) return mal("No encuentro esa venta (o tu cuenta no la ve).", 404);
  try {
    const resultado = await anularPorIncobrable(db, ventaId, { quien: correoDelPedido(peticion) || "Apicanta" });
    return NextResponse.json({ resultado }, { headers: sinCache });
  } catch (e) {
    console.error("[contratos/incobrable]", ventaId, e instanceof Error ? e.message : String(e));
    return mal(e instanceof Error ? e.message : "No se pudo.", 500);
  }
}
