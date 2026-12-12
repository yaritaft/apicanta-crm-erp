import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { baseDelPedido, exigirArea } from "@/lib/permisos-servidor";
import { nubeServidor } from "@/lib/servidor";
import { puedeAgendar } from "@/lib/google-empresa";
import { conexionDrive } from "@/lib/wiki-drive-servidor";
import { accesoCalendario, borrarEvento, cambiarEvento, crearEvento, ErrorCalendario, eventosEntre, ocupado, personalDeLaEmpresa, COMO_DAR_PERMISO, type DatosEvento } from "@/lib/google-calendario-servidor";

/* ==================================================================
   Julieta y los calendarios (Juan, 10/12: «que pueda editar calendarios, agregar eventos» + «que si Manu le pregunta
   si ya tiene acceso a todos los calendarios, le pueda responder cuáles le faltan»).

   Como /api/martina/metricas: la clave de servicio (sólo la tiene el servicio de Julieta) + la sesión de la persona
   (X-Sesion). La regla:
   · el calendario propio, cualquiera del equipo;
   · el de la empresa (el de Yari) y el de otra persona, sólo con permiso de editar Ajustes (la dirección).
   El estado de quién conectó qué: con permiso de ver Ajustes.

   GET  ?accion=estado                                quién conectó su calendario y si se le puede agendar
   GET  ?accion=eventos&de=&desde=&hasta=[&buscar=]   eventos con su id (para moverlos)
   GET  ?accion=ocupado&de=&desde=&hasta=             ratos ocupados
   POST {accion:"crear"|"cambiar"|"borrar", de, id?, evento?, avisar?}
   de = "yo" | "empresa" | mail de la persona.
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
const sinCache = { "Cache-Control": "no-store" };

async function laPersona(req: Request): Promise<{ persona: Request; email: string } | NextResponse> {
  if (!servicioOk(req)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const sesion = req.headers.get("x-sesion") ?? "";
  if (!sesion) return NextResponse.json({ error: "Falta la sesión de la persona (X-Sesion)." }, { status: 401 });
  const persona = new Request(req.url, { headers: { authorization: `Bearer ${sesion}` } });
  const mia = baseDelPedido(persona);
  const u = mia ? await mia.auth.getUser() : null;
  const email = u?.data.user?.email?.toLowerCase();
  if (!email) return NextResponse.json({ error: "Sesión inválida." }, { status: 401 });
  const entra = await mia!.rpc("puede_entrar");
  if (entra.data !== true) return NextResponse.json({ error: "Esa cuenta no tiene acceso a la app." }, { status: 403 });
  return { persona, email };
}

/** De quién es el calendario y si quien pide puede tocarlo. */
async function calendarioPedido(persona: Request, email: string, de: unknown): Promise<string | NextResponse> {
  const d = String(de ?? "yo").trim().toLowerCase();
  const destino = d === "yo" || d === email ? email : d;
  if (destino !== email) {
    const noPuede = await exigirArea(persona, ["ajustes"], 2, { cerrado: true, sinSoloLoSuyo: true });
    if (noPuede) return NextResponse.json({ error: "Sólo la dirección puede tocar el calendario de la empresa o el de otra persona." }, { status: 403 });
    if (destino !== "empresa" && !destino.includes("@")) return NextResponse.json({ error: "de = yo | empresa | el mail de la persona." }, { status: 400 });
  }
  return destino;
}

function error(e: unknown) {
  if (e instanceof ErrorCalendario) return NextResponse.json({ error: e.message }, { status: e.status, headers: sinCache });
  return NextResponse.json({ error: e instanceof Error ? e.message : "Error." }, { status: 500, headers: sinCache });
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const p = await laPersona(req);
  if (p instanceof NextResponse) return p;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No hay base." }, { status: 503 });
  const q = new URL(req.url).searchParams;
  try {
    if (q.get("accion") === "estado") {
      const noPuede = await exigirArea(p.persona, ["ajustes"], 1, { cerrado: true, sinSoloLoSuyo: true });
      if (noPuede) return noPuede;
      const [eq, cal, emp] = await Promise.all([
        db.from("equipo").select("nombre, email, puesto, activo"),
        db.from("google_calendarios").select('email, cuenta, permisos, "ultimaPasada", "ultimoError"'),
        conexionDrive(db),
      ]);
      const cals = new Map(((cal.data ?? []) as { email: string; permisos: string | null; ultimoError: string | null; ultimaPasada: string | null }[]).map((c) => [c.email.toLowerCase(), c]));
      const gente = ((eq.data ?? []) as { nombre: string; email: string | null; puesto: string | null; activo: boolean }[])
        .filter((e) => e.activo !== false && e.email).map((e) => {
          const c = cals.get(String(e.email).toLowerCase());
          const estado = !c ? "sin conectar" : c.ultimoError && /volver a conectar/i.test(c.ultimoError) ? "vencido" : puedeAgendar(c.permisos) ? "puede agendar" : "sólo lectura (tiene que reconectar)";
          return { nombre: e.nombre, email: e.email, puesto: e.puesto, estado, ultimaLectura: c?.ultimaPasada ?? null };
        });
      const empresa = !emp || emp.cliente !== "empresa" ? "sin conectar" : puedeAgendar(emp.permisos) || await personalDeLaEmpresa(db, emp.cuenta) ? "puede agendar" : "sólo lectura";
      const cuenta = (estado: string) => gente.filter((g) => g.estado === estado).map((g) => g.nombre);
      return NextResponse.json({ empresa: { cuenta: emp?.cuenta ?? null, estado: empresa, ...(empresa === "sólo lectura" ? { comoSeArregla: COMO_DAR_PERMISO(emp?.cuenta ?? null) } : {}) }, gente,
        resumen: { puedenAgendar: cuenta("puede agendar"), soloLectura: cuenta("sólo lectura (tiene que reconectar)"), vencidos: cuenta("vencido"), sinConectar: cuenta("sin conectar") } }, { headers: sinCache });
    }
    const de = await calendarioPedido(p.persona, p.email, q.get("de"));
    if (de instanceof NextResponse) return de;
    const desde = q.get("desde") ?? "", hasta = q.get("hasta") ?? desde;
    if (!DIA.test(desde) || !DIA.test(hasta) || desde > hasta) return NextResponse.json({ error: "desde y hasta: AAAA-MM-DD." }, { status: 400 });
    const { acceso } = await accesoCalendario(db, de);
    if (q.get("accion") === "ocupado") return NextResponse.json({ de, ocupado: await ocupado(acceso, desde, hasta) }, { headers: sinCache });
    return NextResponse.json({ de, eventos: await eventosEntre(acceso, desde, hasta, (q.get("buscar") ?? "").slice(0, 100)) }, { headers: sinCache });
  } catch (e) { return error(e); }
}

export async function POST(req: Request) {
  const p = await laPersona(req);
  if (p instanceof NextResponse) return p;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No hay base." }, { status: 503 });
  const b = await req.json().catch(() => ({})) as { accion?: string; de?: string; id?: string; evento?: DatosEvento; avisar?: boolean };
  try {
    const de = await calendarioPedido(p.persona, p.email, b.de);
    if (de instanceof NextResponse) return de;
    const { acceso, cuenta } = await accesoCalendario(db, de);
    const avisar = b.avisar !== false;
    if (b.accion === "crear") return NextResponse.json({ ok: true, en: cuenta, evento: await crearEvento(acceso, b.evento ?? {}, avisar) }, { headers: sinCache });
    if (!b.id) return NextResponse.json({ error: "Falta el id del evento (sacalo de accion=eventos)." }, { status: 400 });
    if (b.accion === "cambiar") return NextResponse.json({ ok: true, en: cuenta, evento: await cambiarEvento(acceso, b.id, b.evento ?? {}, avisar) }, { headers: sinCache });
    if (b.accion === "borrar") { await borrarEvento(acceso, b.id, avisar); return NextResponse.json({ ok: true, en: cuenta, borrado: b.id }, { headers: sinCache }); }
    return NextResponse.json({ error: "Acción desconocida." }, { status: 400 });
  } catch (e) { return error(e); }
}
