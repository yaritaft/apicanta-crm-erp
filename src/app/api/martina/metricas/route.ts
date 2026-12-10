import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { catalogo, Contexto, valorEn, type Corte } from "@/lib/kpis";
import { estadoConLaSesion, SinAcceso } from "@/lib/estado-servidor";
import { retenciones, fechaDeAcreditacion } from "@/lib/acreditacion";
import { diaDeNegocio } from "@/lib/dia-negocio";

/* ==================================================================
   Los números del ERP para Julieta (la project manager en Slack).
   Julieta no calcula: le pide al ERP el número y el ERP lo saca con la
   MISMA cuenta que el Dashboard (lib/kpis.ts sobre el estado que arma
   lib/estado-desde-tablas.ts). El 10/12 sacó el cash collected sumando
   pagos a mano, no contó la retención de Hotmart y dio US$ 1.700 menos
   que la pantalla. Si una regla cambia en la app, Julieta la hereda sola.

   - Autenticación doble: la clave de servicio de Supabase (sólo la tiene
     el servidor de Julieta) y la sesión de la persona que pregunta
     (X-Sesion), con la que se leen las tablas: ve lo mismo que en el ERP.
   - GET ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD[&programa=…][&ids=c_cc,c_devoluciones]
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

const DIA = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  if (!servicioOk(req)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const sesion = req.headers.get("x-sesion") ?? "";
  if (!sesion) return NextResponse.json({ error: "Falta la sesión de la persona (X-Sesion)." }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const desde = q.get("desde") ?? "", hasta = q.get("hasta") ?? "";
  if (!DIA.test(desde) || !DIA.test(hasta) || desde > hasta) return NextResponse.json({ error: "desde y hasta tienen que ser AAAA-MM-DD, desde ≤ hasta." }, { status: 400 });
  const programa = q.get("programa") || undefined;
  const ids = (q.get("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean);

  let estado;
  try {
    ({ estado } = await estadoConLaSesion(sesion));
  } catch (e) {
    if (e instanceof SinAcceso) return NextResponse.json({ error: e.message }, { status: 403 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "No pude leer la base." }, { status: 502 });
  }

  const hoy = diaDeNegocio(new Date().toISOString());
  const corte: Corte = { clave: "total", titulo: "Período", desde, hasta, foto: hasta >= hoy, total: true, filtro: programa ? { programa } : {} };
  const c = new Contexto(estado, corte);
  const defs = catalogo(estado).filter((d) => (ids.length ? ids.includes(d.id) : true));
  const kpis = defs
    .map((d) => ({ id: d.id, seccion: d.seccion, grupo: d.grupo, etiqueta: d.etiqueta, ayuda: d.ayuda, formato: d.formato, valor: valorEn(d, c) }))
    .filter((k) => k.valor !== null);

  /* El detalle del Cash Collected, para que Julieta pueda explicar el número sin rehacerlo. */
  const ret = retenciones(estado.procesadores);
  const pagos = c.pagos();
  const nombreCuenta = new Map(estado.procesadores.map((p) => [p.id, p.nombre]));
  const deAntes = pagos.filter((p) => diaDeNegocio(p.fecha) < desde).map((p) => ({
    monto: p.monto, cuenta: nombreCuenta.get(p.procesadorId ?? "") ?? p.procesadorId ?? "", pagado: diaDeNegocio(p.fecha),
    acreditado: diaDeNegocio(fechaDeAcreditacion(p, ret)),
  }));
  return NextResponse.json({
    periodo: { desde, hasta, programa: programa ?? null, zonaHoraria: "Argentina (UTC-3)" },
    cash: {
      cashCollected: c.cobrado(), entrado: c.entrado(), devuelto: c.devuelto(), pagos: pagos.length, devoluciones: c.devoluciones().length,
      regla: "Cash Collected = pagos que cuentan en el período (por su día en Argentina; los de cuentas que retienen, como Hotmart, el día que se acreditan) − devoluciones confirmadas del período.",
      acreditadosDeAntes: deAntes,
    },
    kpis,
  });
}
