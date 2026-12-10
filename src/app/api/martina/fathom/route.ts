import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { fathom, hayApiFathom } from "@/lib/fathom-servidor";

/* ==================================================================
   Pasamanos de Fathom para Julieta (la project manager en Slack, que corre
   en otro servidor). La clave de Fathom vive sólo en Vercel y es secreta:
   no se puede bajar, así que Julieta le pide las reuniones al ERP y el ERP
   las pide a Fathom con su clave.

   - Sólo lee reuniones (GET /meetings), con los parámetros de la lista de
     abajo; nada de webhooks ni de escribir en Fathom.
   - Se autentica con la clave de servicio de Supabase, que Julieta ya tiene
     para pedir sesiones (Authorization: Bearer …).
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERMITIDOS = ["created_after", "created_before", "cursor", "include_transcript", "include_summary",
  "include_action_items", "calendar_invitees_domains_type", "recorded_by[]", "teams[]"];

function autorizado(req: Request): boolean {
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const vino = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!clave || !vino) return false;
  const a = Buffer.from(clave), b = Buffer.from(vino);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!autorizado(req)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (!hayApiFathom()) return NextResponse.json({ error: "Falta FATHOM_API_KEY en Vercel." }, { status: 503 });
  const entrada = new URL(req.url).searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of entrada) if (PERMITIDOS.includes(k)) q.append(k, v);
  const r = await fathom(`/meetings?${q}`);
  const texto = await r.text();
  return new NextResponse(texto, { status: r.status, headers: { "Content-Type": r.headers.get("content-type") ?? "application/json" } });
}
