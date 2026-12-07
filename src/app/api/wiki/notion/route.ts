import { NextResponse } from "next/server";
import { exigirArea } from "@/lib/permisos-servidor";
import { hayServidor, nubeServidor } from "@/lib/servidor";
import { conexionNotion, idDeBase, pasadaNotion, probarConexion } from "@/lib/wiki-notion-servidor";

/* Documentación → Notion del BOS: cómo está la conexión, conectarla (pegando la llave de la integración), actualizar
   ahora y desconectar. Lo usa quien edita la wiki (un dueño o quien edita Ajustes). Nunca devuelve la llave. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  const vacio = { conectado: false, espacio: null, baseId: null, conectadoPor: null, conectadoEn: null, documentos: 0, sinTraer: 0, ultimaPasada: null };
  if (!db) return NextResponse.json(vacio);
  const c = await conexionNotion(db);
  if (!c) return NextResponse.json(vacio);
  const [total, sinTraer, ultima] = await Promise.all([
    db.from("wiki_documentos").select("id", { count: "exact", head: true }).not("notionId", "is", null).eq("quitadoDelDrive", false),
    db.from("wiki_documentos").select("id", { count: "exact", head: true }).not("notionId", "is", null).eq("quitadoDelDrive", false).is("textoEn", null),
    db.from("wiki_documentos").select('"textoEn"').not("notionId", "is", null).not("textoEn", "is", null).order("textoEn", { ascending: false }).limit(1),
  ]);
  return NextResponse.json({
    conectado: true, espacio: c.espacio, baseId: c.baseId, conectadoPor: c.conectadoPor, conectadoEn: c.conectadoEn,
    documentos: total.count ?? 0, sinTraer: sinTraer.count ?? 0,
    ultimaPasada: ((ultima.data ?? [])[0] as { textoEn?: string } | undefined)?.textoEn ?? null,
  });
}

export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true, cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db || !hayServidor) return NextResponse.json({ error: "Falta SUPABASE_SERVICE_ROLE_KEY: no hay dónde guardar la llave." }, { status: 503 });
  const leido: unknown = await peticion.json().catch(() => null);
  const cuerpo = (leido && typeof leido === "object" ? leido : {}) as { accion?: string; token?: string; base?: string; quien?: string };

  if (cuerpo.accion === "actualizar") {
    if (!(await conexionNotion(db))) return NextResponse.json({ error: "Notion no está conectado." }, { status: 409 });
    return NextResponse.json({ ok: true, resultado: await pasadaNotion(db) });
  }

  if (cuerpo.accion !== "conectar") return NextResponse.json({ error: "No entendí qué hacer." }, { status: 400 });
  const token = (cuerpo.token ?? "").trim();
  /* Una clave de integración interna (ntn_…, las viejas secret_…) o un token de acceso personal: sin espacios y larga.
     La que vale la decide Notion al probarla. */
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) {
    return NextResponse.json({ error: "Esa no parece una clave de Notion: pegala entera, sin espacios." }, { status: 400 });
  }
  const baseId = idDeBase(cuerpo.base ?? "");
  if (!baseId) return NextResponse.json({ error: "No reconozco ese link: pegá el de la base del BOS en Notion." }, { status: 400 });
  const prueba = await probarConexion(token, baseId);
  if ("error" in prueba) return NextResponse.json({ error: prueba.error }, { status: 400 });
  const r = await db.from("notion_conexion").upsert({
    id: "notion", token, baseId, espacio: prueba.espacio, conectadoPor: cuerpo.quien?.slice(0, 120) || null, conectadoEn: new Date().toISOString(),
  });
  if (r.error) return NextResponse.json({ error: "No pude guardar la llave." }, { status: 502 });
  /* La primera pasada, ahí mismo: arma las secciones y el índice (el contenido sigue en las próximas si no entra). */
  const resultado = await pasadaNotion(db);
  return NextResponse.json({ ok: true, base: prueba.base, resultado });
}

/* Desconectar: se borra la llave. Lo que ya se trajo se queda en la documentación. */
export async function DELETE(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true, cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No hay base configurada." }, { status: 503 });
  const r = await db.from("notion_conexion").delete().eq("id", "notion");
  if (r.error) return NextResponse.json({ error: "No pude desconectar Notion." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
