import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { clienteDe, esSoloLectura } from "@/lib/google-empresa";

/* La copia semanal del Drive (servicios/respaldo, pedido de Yari 09/12) pide acá un acceso de Google que dura una hora.
   Así el servidor de la copia no guarda el cliente de Google ni el permiso permanente: sólo una clave propia
   (RESPALDO_SECRETO) que no sirve para nada más. El acceso sale del permiso de SÓLO LECTURA (drive_conexion
   'respaldo') y si Google lo devuelve con algo más que lectura, no se entrega. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function autorizado(peticion: Request): boolean {
  const esperado = process.env.RESPALDO_SECRETO;
  if (!esperado || esperado.length < 32) return false;
  const dado = (peticion.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(dado);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(peticion: Request) {
  if (!autorizado(peticion)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const db = nubeServidor();
  const cliente = clienteDe("empresa");
  if (!db || !cliente || cliente.cual !== "empresa") return NextResponse.json({ error: "Falta configurar la base o el cliente de Google." }, { status: 503 });
  const c = await db.from("drive_conexion").select('"refreshToken", permisos').eq("id", "respaldo").maybeSingle();
  const guardado = c.data as { refreshToken: string; permisos: string | null } | null;
  if (!guardado) return NextResponse.json({ error: "Todavía no está el permiso de sólo lectura para la copia." }, { status: 404 });
  if (!esSoloLectura(guardado.permisos)) return NextResponse.json({ error: "El permiso guardado no es de sólo lectura." }, { status: 409 });

  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: guardado.refreshToken, client_id: cliente.id, client_secret: cliente.secreto, grant_type: "refresh_token" }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!r) return NextResponse.json({ error: "Google no contestó a tiempo." }, { status: 504 });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; scope?: string; error?: string };
  if (!r.ok || !j.access_token) return NextResponse.json({ error: `Google no renovó el permiso (${j.error ?? r.status}).` }, { status: 502 });
  if (!esSoloLectura(j.scope)) return NextResponse.json({ error: "Google devolvió un acceso con más que lectura: no se entrega." }, { status: 409 });
  return NextResponse.json({ acceso: j.access_token, venceEnSegundos: j.expires_in ?? 3600, permisos: j.scope });
}
