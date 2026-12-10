import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { baseDelPedido, exigirArea, correoDelPedido } from "@/lib/permisos-servidor";
import { clavePandadoc, detallePlantilla, listarPlantillas, cambiarVariablesPlantilla, duplicarPlantilla, ErrorPandadoc } from "@/lib/pandadoc-servidor";
import { variablesQueFaltan } from "@/lib/contratos";
import { programasPropios, type Programa } from "@/lib/programas";

/* ==================================================================
   Julieta y las plantillas de contratos de PandaDoc (Juan, 10/12: «que tenga todas las capacidades: si Manu quiere
   cambiar algo en las plantillas de los contratos»).

   Como /api/martina/metricas: la clave de servicio (sólo la tiene el servicio de Julieta) + la sesión de la persona
   (X-Sesion). Con esa sesión se exige el permiso de Ajustes: ver (nivel 1) para leer, editar (nivel 2) para cambiar,
   igual que en Ajustes → Programas. La clave de PandaDoc no sale de acá.

   GET  ?accion=plantillas[&buscar=]  las plantillas y qué programa usa cada una
   GET  ?accion=detalle&id=           roles, variables, campos y qué variables clave le faltan
   POST {accion:"variables", id, variables:[{name,value}]}   cambia el valor por defecto de variables
   POST {accion:"duplicar", id, nombre}                       copia (para una versión nueva)
   POST {accion:"asignar", programa, plantillaId, cual}       qué plantilla usa un programa (normal | reserva | sinSesiones)

   El TEXTO no se puede cambiar por API: sólo en el editor de PandaDoc (se devuelve el link para abrirla).
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function servicioOk(req: Request): boolean {
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const vino = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!clave || !vino) return false;
  const a = Buffer.from(clave), b = Buffer.from(vino);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** El pedido como si lo hiciera la persona desde la app: así valen sus permisos de siempre. */
function comoLaPersona(req: Request): Request | null {
  const sesion = req.headers.get("x-sesion") ?? "";
  return sesion ? new Request(req.url, { headers: { authorization: `Bearer ${sesion}` } }) : null;
}

const ID = /^[A-Za-z0-9]{10,40}$/;
const enlace = (id: string) => `https://app.pandadoc.com/a/#/templates/${id}`;
const sinCache = { "Cache-Control": "no-store" };

function error(e: unknown) {
  if (e instanceof ErrorPandadoc) return NextResponse.json({ error: e.message }, { status: e.status >= 400 && e.status < 600 ? e.status : 502, headers: sinCache });
  return NextResponse.json({ error: e instanceof Error ? e.message : "Error." }, { status: 500, headers: sinCache });
}

async function programasDe(persona: Request): Promise<Programa[]> {
  const db = baseDelPedido(persona);
  if (!db) return [];
  const r = await db.from("ajustes").select("programas").eq("id", 1).maybeSingle();
  return programasPropios((r.data ?? null) as Parameters<typeof programasPropios>[0]);
}

function usos(programas: Programa[], id: string): string[] {
  return programas.flatMap((p) => [
    p.plantillaId === id ? p.nombre : null,
    p.plantillaReservaId === id ? `${p.nombre} (reserva)` : null,
    p.plantillaSinSesionesId === id ? `${p.nombre} (sin sesiones)` : null,
  ].filter((x): x is string => Boolean(x)));
}

export async function GET(req: Request) {
  if (!servicioOk(req)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const persona = comoLaPersona(req);
  if (!persona) return NextResponse.json({ error: "Falta la sesión de la persona (X-Sesion)." }, { status: 401 });
  const noPuede = await exigirArea(persona, ["ajustes"], 1, { cerrado: true, sinSoloLoSuyo: true });
  if (noPuede) return noPuede;
  const clave = clavePandadoc();
  if (!clave) return NextResponse.json({ error: "PandaDoc no está conectado en esta app." }, { status: 503 });
  const q = new URL(req.url).searchParams;
  try {
    const programas = await programasDe(persona);
    if (q.get("accion") === "detalle") {
      const id = q.get("id") ?? "";
      if (!ID.test(id)) return NextResponse.json({ error: "Falta el id de la plantilla." }, { status: 400 });
      const d = await detallePlantilla(clave.modo, id) as Record<string, unknown>;
      const nombres = (lista: unknown, campo: string) => Array.isArray(lista) ? lista.map((x) => (x as Record<string, unknown>)?.[campo]).filter(Boolean) : [];
      return NextResponse.json({
        id, nombre: d.name, modificada: d.date_modified, textoModificado: d.content_date_modified,
        firmantes: nombres(d.roles, "name"),
        variables: Array.isArray(d.tokens) ? (d.tokens as { name?: string; value?: string }[]).map((t) => ({ nombre: t.name, valorPorDefecto: t.value ?? "" })) : [],
        campos: Array.isArray(d.fields) ? (d.fields as { name?: string; merge_field?: string; type?: string }[]).map((f) => ({ nombre: f.merge_field || f.name, tipo: f.type })) : [],
        faltanVariablesClave: variablesQueFaltan(d),
        laUsan: usos(programas, id),
        editarTexto: enlace(id),
      }, { headers: sinCache });
    }
    const lista = await listarPlantillas(clave.modo, (q.get("buscar") ?? "").slice(0, 80));
    return NextResponse.json({
      modo: clave.modo,
      plantillas: lista.map((p) => ({ id: p.id, nombre: p.name, modificada: p.date_modified, laUsan: usos(programas, p.id) })),
      programas: programas.filter((p) => p.activo).map((p) => ({ id: p.id, nombre: p.nombre, plantilla: p.plantillaNombre || null, reserva: p.plantillaReservaNombre || null, sinSesiones: p.plantillaSinSesionesNombre || null })),
    }, { headers: sinCache });
  } catch (e) { return error(e); }
}

export async function POST(req: Request) {
  if (!servicioOk(req)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const persona = comoLaPersona(req);
  if (!persona) return NextResponse.json({ error: "Falta la sesión de la persona (X-Sesion)." }, { status: 401 });
  const noPuede = await exigirArea(persona, ["ajustes"], 2, { cerrado: true, sinSoloLoSuyo: true });
  if (noPuede) return noPuede;
  const clave = clavePandadoc();
  if (!clave) return NextResponse.json({ error: "PandaDoc no está conectado en esta app." }, { status: 503 });
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  try {
    if (b.accion === "variables") {
      const id = String(b.id ?? "");
      const variables = Array.isArray(b.variables) ? (b.variables as { name?: unknown; value?: unknown }[])
        .map((v) => ({ name: String(v.name ?? "").trim(), value: String(v.value ?? "") })).filter((v) => v.name).slice(0, 50) : [];
      if (!ID.test(id) || !variables.length) return NextResponse.json({ error: "Faltan el id y las variables." }, { status: 400 });
      await cambiarVariablesPlantilla(clave.modo, id, variables);
      return NextResponse.json({ ok: true, id, cambiadas: variables.map((v) => v.name), quien: correoDelPedido(persona) }, { headers: sinCache });
    }
    if (b.accion === "duplicar") {
      const id = String(b.id ?? ""), nombre = String(b.nombre ?? "").trim().slice(0, 255);
      if (!ID.test(id) || !nombre) return NextResponse.json({ error: "Faltan el id y el nombre de la copia." }, { status: 400 });
      const copia = await duplicarPlantilla(clave.modo, id, nombre);
      return NextResponse.json({ ok: true, copia: { id: copia.id, nombre: copia.name }, editarTexto: enlace(copia.id) }, { headers: sinCache });
    }
    if (b.accion === "asignar") {
      const plantillaId = String(b.plantillaId ?? ""), programa = String(b.programa ?? "").trim().toLowerCase();
      const cual = b.cual === "reserva" ? "plantillaReserva" : b.cual === "sinSesiones" ? "plantillaSinSesiones" : "plantilla";
      if (!ID.test(plantillaId) || !programa) return NextResponse.json({ error: "Faltan el programa y la plantilla." }, { status: 400 });
      const db = baseDelPedido(persona);
      if (!db) return NextResponse.json({ error: "Sin sesión." }, { status: 401 });
      const programas = await programasDe(persona);
      const p = programas.find((x) => x.id.toLowerCase() === programa || x.nombre.toLowerCase() === programa);
      if (!p) return NextResponse.json({ error: `No hay un programa «${b.programa}». Están: ${programas.map((x) => x.nombre).join(", ")}.` }, { status: 404 });
      const d = await detallePlantilla(clave.modo, plantillaId) as { name?: string };
      const cambiados = programas.map((x) => x.id === p.id ? { ...x, [`${cual}Id`]: plantillaId, [`${cual}Nombre`]: String(d.name ?? "") } : x);
      const r = await db.from("ajustes").update({ programas: cambiados }).eq("id", 1).select("id");
      if (r.error || !r.data?.length) return NextResponse.json({ error: r.error?.message ?? "Tu cuenta no puede cambiar los programas." }, { status: 403 });
      return NextResponse.json({ ok: true, programa: p.nombre, cual, plantilla: d.name, antes: (p as unknown as Record<string, unknown>)[`${cual}Nombre`] || null }, { headers: sinCache });
    }
    return NextResponse.json({ error: "Acción desconocida." }, { status: 400 });
  } catch (e) { return error(e); }
}
