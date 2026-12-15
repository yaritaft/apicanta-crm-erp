import { NextResponse } from "next/server";
import { correoDelPedido, exigirArea } from "@/lib/permisos-servidor";
import { nubeServidor } from "@/lib/servidor";
import { atarMailDeZoom, ErrorSinAtar, ignorarMailDeZoom, leerSinAtar } from "@/lib/zoom-sin-atar-servidor";

/* ==================================================================
   Alumnos → Sesiones Zoom → Sin atar: los mails con los que entraron a Zoom que no son de ningún alumno.
   GET  → la lista, con quién puede ser cada uno (quien ve Alumnos).
   POST { accion } (quien edita Alumnos):
     - "atar" { email, alumnoId }: es de ese alumno (queda entre sus «Otros mails»);
     - "ignorar" / "volver" { email }: no es un alumno (el equipo, un invitado) / dejarlo de ignorar.
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SIN_CACHE = { headers: { "Cache-Control": "no-store" } };
const falla = (e: unknown) => {
  if (e instanceof ErrorSinAtar) return NextResponse.json({ error: e.message }, { status: 409 });
  console.error("[zoom sin atar]", e instanceof Error ? e.message : String(e));
  return NextResponse.json({ error: "No se pudo hacer." }, { status: 500 });
};

export async function GET(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["alumnos"], 1, { cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base configurada." }, { status: 503 });
  try { return NextResponse.json(await leerSinAtar(db), SIN_CACHE); } catch (e) { return falla(e); }
}

export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["alumnos"], 2, { cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base configurada." }, { status: 503 });
  const b = (await peticion.json().catch(() => ({}))) as { accion?: string; email?: unknown; alumnoId?: unknown };
  const quien = correoDelPedido(peticion) || "Apicanta";
  const email = typeof b.email === "string" ? b.email : "";
  try {
    if (b.accion === "atar") {
      const r = await atarMailDeZoom(db, email, typeof b.alumnoId === "string" ? b.alumnoId : "", quien);
      return NextResponse.json({ ...r, ...(await leerSinAtar(db)) }, SIN_CACHE);
    }
    if (b.accion === "ignorar" || b.accion === "volver") {
      await ignorarMailDeZoom(db, email, quien, b.accion === "volver");
      return NextResponse.json(await leerSinAtar(db), SIN_CACHE);
    }
    return NextResponse.json({ error: "No sé hacer eso." }, { status: 400 });
  } catch (e) { return falla(e); }
}
