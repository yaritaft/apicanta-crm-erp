import { NextResponse } from "next/server";
import { correoDelPedido, exigirArea } from "@/lib/permisos-servidor";
import { nubeServidor } from "@/lib/servidor";
import { idDeCarpeta } from "@/lib/wiki";
import { carpetaDeDrive, conexionDrive, pasadaDrive, tokenDrive } from "@/lib/wiki-drive-servidor";

/* Documentación → Drive → carpetas que se siguen. Agregar una comprueba que el Drive conectado la ve, la guarda y
   trae sus documentos en el momento. Quitarla deja de seguirla: los documentos que ya trajo se quedan. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true, cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No hay base configurada." }, { status: 503 });
  const leido: unknown = await peticion.json().catch(() => null);
  const cuerpo = (leido && typeof leido === "object" ? leido : {}) as { link?: string; seccionId?: string };
  const id = idDeCarpeta(String(cuerpo.link ?? ""));
  if (!id) return NextResponse.json({ error: "Pegá el link de una carpeta de Drive (drive.google.com/drive/folders/…)." }, { status: 400 });
  const seccionId = String(cuerpo.seccionId ?? "");
  const seccion = await db.from("wiki_secciones").select("id").eq("id", seccionId).maybeSingle();
  if (!seccion.data) return NextResponse.json({ error: "Elegí la sección donde van los documentos." }, { status: 400 });

  const c = await conexionDrive(db);
  if (!c) return NextResponse.json({ error: "Primero conectá el Drive de la empresa." }, { status: 409 });
  const acceso = await tokenDrive(c.refreshToken, c.cliente);
  if (typeof acceso !== "string") return NextResponse.json({ error: acceso.error }, { status: 502 });
  const carpeta = await carpetaDeDrive(acceso, id);
  if ("error" in carpeta) return NextResponse.json({ error: carpeta.error }, { status: 400 });

  const r = await db.from("wiki_carpetas").upsert({ id, nombre: carpeta.nombre, seccionId, activa: true, creadoPor: correoDelPedido(peticion) || null });
  if (r.error) return NextResponse.json({ error: r.error.message }, { status: 502 });
  const resultado = await pasadaDrive(db, { soloCarpeta: id });
  const fila = await db.from("wiki_carpetas").select('id, nombre, "seccionId", activa, "ultimaPasada", "ultimoError", documentos').eq("id", id).maybeSingle();
  return NextResponse.json({ ok: true, carpeta: fila.data, resultado });
}

export async function DELETE(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true, cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No hay base configurada." }, { status: 503 });
  const id = new URL(peticion.url).searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "Falta la carpeta." }, { status: 400 });
  const r = await db.from("wiki_carpetas").delete().eq("id", id);
  if (r.error) return NextResponse.json({ error: r.error.message }, { status: 502 });
  return NextResponse.json({ ok: true });
}
