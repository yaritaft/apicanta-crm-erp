import { NextResponse } from "next/server";
import { baseDelPedido } from "@/lib/permisos-servidor";
import { nubeServidor } from "@/lib/servidor";
import { miembroDeCloser } from "@/lib/crm";
import { ErrorCalendario } from "@/lib/google-calendario-servidor";
import { leerCriterio, sincronizarCalendario } from "@/lib/follow-ups/servidor";
import type { Plan, Toque } from "@/lib/follow-ups/calculo";

/* Los pasos de un follow up en el Google Calendar de quien los sigue (22/12, idea de Juan: «ponérselos directo en su calendario»).
   Siempre en el calendario PROPIO de la sesión verificada: el plan se lee y se escribe con sus permisos (RLS) y tiene que ser de una
   llamada que atendió. La clave de servicio sólo se usa para leer su permiso de Google y anotar qué evento quedó puesto. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const no = (error: string, status: number, codigo?: string) => NextResponse.json({ error, ...(codigo ? { codigo } : {}) }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(peticion: Request) {
  const mia = baseDelPedido(peticion);
  if (!mia) return no("Hace falta iniciar sesión.", 401);
  const { data, error } = await mia.auth.getUser();
  const email = data.user?.email?.toLowerCase();
  if (error || !email) return no("Hace falta iniciar sesión.", 401);
  const b = await peticion.json().catch(() => null) as { plan?: unknown; poner?: unknown } | null;
  const id = typeof b?.plan === "string" ? b.plan.slice(0, 200) : "";
  if (!id) return no("Falta qué follow up.", 400);

  const p = await mia.from("follow_ups").select("*").eq("id", id).maybeSingle();
  if (p.error) return no("No pudimos leer el follow up, probá de nuevo.", 503);
  const plan = p.data as Plan | null;
  if (!plan) return no("Ese follow up no existe o no es tuyo.", 404);
  const db = nubeServidor();
  if (!db) return no("No hay base configurada.", 503);
  const eq = await db.from("equipo").select("id, nombre, email, activo");
  if (eq.error) return no("No pudimos comprobar de quién es la llamada, probá de nuevo.", 503);
  const suyo = miembroDeCloser(plan.closer ?? "", (eq.data ?? []) as { id: string; nombre: string; email: string | null; activo: boolean }[]);
  if (suyo?.email?.trim().toLowerCase() !== email) return no(`Va en el calendario de ${plan.closer ?? "quien atendió la llamada"}: lo tiene que poner esa persona desde su cuenta.`, 403, "ajeno");

  if (typeof b?.poner === "boolean" && b.poner !== plan.enCalendario) {
    const u = await mia.from("follow_ups").update({ enCalendario: b.poner, actualizadoEn: new Date().toISOString() }).eq("id", id).select("id");
    if (u.error || !u.data?.length) return no("No se pudo guardar el cambio.", 502);
    if (b.poner) await db.from("follow_up_toques").update({ eventoHuella: null }).eq("planId", id).is("eventoId", null);
    plan.enCalendario = b.poner;
  }
  const t = await db.from("follow_up_toques").select("*").eq("planId", id).order("venceEn");
  if (t.error) return no("No pudimos leer los pasos, probá de nuevo.", 503);
  try {
    const r = await sincronizarCalendario(db, email, [plan], ((t.data ?? []) as Toque[]).map((x) => (b?.poner && !x.eventoId ? { ...x, eventoHuella: null } : x)), await leerCriterio(db));
    const despues = await db.from("follow_up_toques").select("*").eq("planId", id).order("venceEn");
    return NextResponse.json({ ok: true, enCalendario: plan.enCalendario, ...r, toques: despues.data ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    /* Sin calendario conectado no quedó nada puesto: el plan vuelve a decirlo. */
    if (b?.poner === true) await mia.from("follow_ups").update({ enCalendario: false }).eq("id", id);
    if (e instanceof ErrorCalendario) return no(e.status === 409 ? "Tu Google Calendar no está conectado o se venció el permiso. Conectalo desde «Conectar mi calendario», abajo a la izquierda." : e.message, e.status, e.status === 409 ? "sin-calendario" : undefined);
    return no("No se pudo poner en el calendario. Probá de nuevo.", 500);
  }
}
