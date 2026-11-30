import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { correoDelPedido, exigirArea } from "@/lib/permisos-servidor";
import { actualizarLectura, cruzar, ErrorWisboo, marcarNoEsAlumno, sacarAccesoDeAfuera, sumarDesdeWisboo, ultimaLectura, unirConAlumno, type CruceGuardado } from "@/lib/wisboo-cruce-servidor";

/* ==================================================================
   Alumnos → Wisboo (Liliana, 30/11): quién tiene acceso en Wisboo y cómo está
   en la app.
   GET  → el cruce con la última lectura (quien ve Alumnos).
   POST { accion } (quien edita Alumnos):
     - "actualizar": vuelve a leer Wisboo;
     - "sumar" { usuarioIds }: crea la ficha de los que no están;
     - "es-el-mismo" { usuarioId, alumnoId }: es esa persona, con otro mail;
     - "sacar-acceso" { usuarioId }: a quien está de baja o egresado, los cursos que le quedan (lo único que escribe en Wisboo);
     - "no-es-alumno" / "volver" { usuarioId }: una cuenta del equipo o de prueba.
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/* La lectura completa de Wisboo son unos 200 pedidos, y Wisboo hace esperar. */
export const maxDuration = 300;

const SIN_CACHE = { headers: { "Cache-Control": "no-store" } };
const falla = (e: unknown) => {
  if (e instanceof ErrorWisboo) return NextResponse.json({ error: e.message }, { status: 409 });
  console.error("[wisboo cruce]", e instanceof Error ? e.message : String(e));
  return NextResponse.json({ error: "No se pudo hacer el cruce." }, { status: 500 });
};
const respuesta = async (db: NonNullable<ReturnType<typeof nubeServidor>>, fila: CruceGuardado | null) =>
  fila ? { hechoEn: fila.hechoEn, hechoPor: fila.hechoPor, incompleta: fila.datos.incompleta ?? null, diagnostico: fila.datos.diagnostico ?? null, ...(await cruzar(db, fila.datos)) } : { hechoEn: null };

export async function GET(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["alumnos"], 1, { cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base configurada." }, { status: 503 });
  try { return NextResponse.json(await respuesta(db, await ultimaLectura(db)), SIN_CACHE); } catch (e) { return falla(e); }
}

export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["alumnos"], 2, { cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "Sin base configurada." }, { status: 503 });
  const b = (await peticion.json().catch(() => ({}))) as { accion?: string; usuarioIds?: unknown; usuarioId?: unknown; alumnoId?: unknown };
  const quien = correoDelPedido(peticion) || "Apicanta";
  const id = typeof b.usuarioId === "string" ? b.usuarioId : "";
  try {
    if (b.accion === "actualizar") return NextResponse.json(await respuesta(db, await actualizarLectura(db, quien)), SIN_CACHE);
    if (b.accion === "sumar") {
      const ids = Array.isArray(b.usuarioIds) ? b.usuarioIds.filter((x): x is string => typeof x === "string").slice(0, 300) : [];
      if (!ids.length) return NextResponse.json({ error: "Elegí a quién sumar." }, { status: 400 });
      const r = await sumarDesdeWisboo(db, ids, quien);
      return NextResponse.json({ ...r, cruce: await respuesta(db, await ultimaLectura(db)) }, SIN_CACHE);
    }
    if (!id) return NextResponse.json({ error: "Falta la cuenta de Wisboo." }, { status: 400 });
    if (b.accion === "es-el-mismo") {
      const r = await unirConAlumno(db, id, typeof b.alumnoId === "string" ? b.alumnoId : "", quien);
      return NextResponse.json({ ...r, cruce: await respuesta(db, await ultimaLectura(db)) }, SIN_CACHE);
    }
    if (b.accion === "sacar-acceso") {
      const r = await sacarAccesoDeAfuera(db, id, quien);
      return NextResponse.json({ ...r, cruce: await respuesta(db, await ultimaLectura(db)) }, SIN_CACHE);
    }
    if (b.accion === "no-es-alumno" || b.accion === "volver") {
      await marcarNoEsAlumno(db, id, quien, b.accion === "volver");
      return NextResponse.json({ cruce: await respuesta(db, await ultimaLectura(db)) }, SIN_CACHE);
    }
    return NextResponse.json({ error: "No sé hacer eso." }, { status: 400 });
  } catch (e) { return falla(e); }
}
