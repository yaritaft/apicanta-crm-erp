import { NextResponse } from "next/server";
import { baseDelPedido } from "@/lib/permisos-servidor";
import { hayServidor, nubeServidor } from "@/lib/servidor";
import { crearEstado } from "@/lib/youtube-analytics";
import { clienteDe, PERMISOS_CALENDARIO, puedeAgendar, urlDePermiso } from "@/lib/google-empresa";

/* «Conectar mi calendario» (Juan, 10/12: «que cada uno conecte su calendario»). Cada persona del equipo da permiso
   para leer su propio calendario de Google y para que Julieta le agende eventos cuando se lo piden; el cron /api/cron/google-empresa lo trae cada 15 minutos y lo
   pasa al cerebro de Julieta, visible para esa persona y para los de google_privados.

   Todo se hace a nombre de la sesión verificada (auth.getUser), nunca de un mail que mande el navegador.
   Nunca devuelve el token. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function quienPide(peticion: Request): Promise<string | NextResponse> {
  const mia = baseDelPedido(peticion);
  if (!mia) return NextResponse.json({ error: "Hace falta iniciar sesión." }, { status: 401 });
  const { data, error } = await mia.auth.getUser();
  const email = data.user?.email?.toLowerCase();
  if (error || !email) return NextResponse.json({ error: "Hace falta iniciar sesión." }, { status: 401 });
  const entra = await mia.rpc("puede_entrar");
  if (entra.error) return NextResponse.json({ error: "No pudimos comprobar tu acceso, probá de nuevo." }, { status: 503 });
  if (entra.data !== true) return NextResponse.json({ error: "Tu cuenta no tiene acceso a la app." }, { status: 403 });
  return email;
}

export async function GET(peticion: Request) {
  const email = await quienPide(peticion);
  if (typeof email !== "string") return email;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ configurado: false, conectado: false });
  const r = await db.from("google_calendarios").select('cuenta, permisos, "conectadoEn", "ultimaPasada", "ultimoError"').eq("email", email).maybeSingle();
  const c = r.data as { cuenta: string | null; permisos: string | null; conectadoEn: string; ultimaPasada: string | null; ultimoError: string | null } | null;
  return NextResponse.json({
    configurado: clienteDe("empresa")?.cual === "empresa",
    conectado: Boolean(c), puedeAgendar: puedeAgendar(c?.permisos), cuenta: c?.cuenta ?? null, conectadoEn: c?.conectadoEn ?? null,
    ultimaPasada: c?.ultimaPasada ?? null, ultimoError: c?.ultimoError ?? null,
  });
}

/* Arranca: devuelve la URL de Google. El state sale firmado con el mail de la sesión. */
export async function POST(peticion: Request) {
  const email = await quienPide(peticion);
  if (typeof email !== "string") return email;
  const cliente = clienteDe("empresa");
  if (!cliente || cliente.cual !== "empresa") return NextResponse.json({ error: "Falta configurar el Google de la empresa en el proyecto." }, { status: 503 });
  if (!hayServidor) return NextResponse.json({ error: "No hay dónde guardar el permiso." }, { status: 503 });
  const leido: unknown = await peticion.json().catch(() => null);
  const v = (leido && typeof leido === "object" ? (leido as { volver?: unknown }).volver : null);
  const volver = typeof v === "string" && v.startsWith("/") && !v.startsWith("//") ? v : "/mi-panel";
  const origen = new URL(peticion.url).origin;
  const url = urlDePermiso(cliente, origen, PERMISOS_CALENDARIO.join(" "), crearEstado(volver, email, "calendario"));
  return NextResponse.json({ url });
}

/* Desconectar: se borra el permiso y lo que se trajo de su calendario (de la tabla y del cerebro). */
export async function DELETE(peticion: Request) {
  const email = await quienPide(peticion);
  if (typeof email !== "string") return email;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No hay base configurada." }, { status: 503 });
  const r = await db.from("google_calendarios").delete().eq("email", email);
  if (r.error) return NextResponse.json({ error: "No pude desconectar tu calendario." }, { status: 502 });
  await db.from("cerebro_docs").delete().like("id", `calendario:p:${email}:%`);
  await db.from("google_eventos").delete().eq("calendario", "persona").eq("cuenta", email);
  return NextResponse.json({ ok: true });
}
