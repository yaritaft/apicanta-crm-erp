import { NextResponse } from "next/server";
import { exigirArea } from "@/lib/permisos-servidor";
import { movimientosDeMercury, movimientosDeStripe, movimientosDeTrust, type RespuestaDeMovimientos } from "@/lib/pasarelas-api";
import { ErrorDePlaid, movimientosDeBofa } from "@/lib/plaid-servidor";

/* ==================================================================
   Qué pasó de verdad en una cuenta (lib/movimientos-del-banco.ts).

     GET /api/pasarelas/movimientos?cuenta=proc_mercury&desde=2026-10-21T00:00Z
     GET /api/pasarelas/movimientos?cuenta=proc_stripe&desde=…
     GET /api/pasarelas/movimientos?cuenta=proc_trust&desde=…      (USDT, por la red)
     GET /api/pasarelas/movimientos?cuenta=proc_bofa&desde=…       (Bank of America, por Plaid: lib/plaid-servidor.ts)

   → { movimientos: [{ ref, refApp, cuentaId, fecha, monto, contraparte, detalle?, tipo, pendiente? }], avisos, conectada }

   Lo pide la Caja cuando el saldo real no da con el esperado: para ver qué movió el banco y todavía no está en la app.
   Sólo para quien ve Finanzas. No guarda nada.
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "no-store" };
const DIAS_MAXIMOS = 120;

/* Las mismas cuentas que dice `cuentaConMovimientos` (lib/saldos-reales.ts): el botón aparece donde hay con qué contestar. */
const LECTORES: Record<string, ((desde: Date) => Promise<RespuestaDeMovimientos>) | undefined> = {
  proc_mercury: movimientosDeMercury, proc_stripe: movimientosDeStripe, proc_bofa: movimientosDeBofa, proc_trust: movimientosDeTrust,
};

export async function GET(req: Request) {
  const noPuede = await exigirArea(req, ["finanzas"], 1, { sinSoloLoSuyo: true, cerrado: true });
  if (noPuede) return noPuede;
  const url = new URL(req.url);
  const cuenta = url.searchParams.get("cuenta") ?? "";
  const leer = LECTORES[cuenta];
  if (!leer) {
    return NextResponse.json({ error: "Esa cuenta no se puede leer sola." }, { status: 400, headers: SIN_CACHE });
  }
  const limite = new Date(Date.now() - DIAS_MAXIMOS * 86400000);
  const pedida = new Date(url.searchParams.get("desde") ?? "");
  const desde = Number.isNaN(pedida.getTime()) ? new Date(Date.now() - 14 * 86400000) : pedida < limite ? limite : pedida;
  try {
    const r = await leer(desde);
    return NextResponse.json({ ...r, desde: desde.toISOString() }, { headers: SIN_CACHE });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "No se pudieron leer los movimientos." }, { status: err instanceof ErrorDePlaid && err.status === 503 ? 503 : 502, headers: SIN_CACHE });
  }
}
