/* ==================================================================
   Los follow ups del lado del servidor (22/12), sin inteligencia
   artificial: poner los pasos en el Google Calendar del closer y la pasada
   que arma los planes nuevos y cierra los que ya no hacen falta.
   ================================================================== */

import type { SupabaseClient } from "@supabase/supabase-js";
import { miembroDeCloser } from "@/lib/crm";
import { accesoCalendario, borrarEvento, cambiarEvento, crearEvento, ErrorCalendario, ocupado, type DatosEvento } from "@/lib/google-calendario-servidor";
import {
  DIA, diaAR, faltaPlan, horaAR, instanteAR, motivoDeCierre, planNuevo, reservaAbierta, tituloToque,
  type LlamadaFu, type Plan, type Toque, type VentaFu,
} from "./calculo";
import { criterioCon, situacionDe, textoCanal, type Criterio } from "./criterio";

const CUARTO = 15 * 60_000;
/* Cuánto para adelante se ponen eventos: lo de más lejos entra cuando se acerca. */
export const DIAS_EN_CALENDARIO = 45;
const CAMPOS_SESION = 'id, inicia, "duracionMin", anfitrion, estado, "estadoLlamada", objecion, "cierreEstimado", "leadId", "contactoId", "canceladaEn", invitado';

/* ---------- el evento ---------- */

/** El rato libre más cercano a la hora del paso, ese mismo día: primero para adelante y, si no hay, para atrás. */
export function ratoLibre(venceEn: number, ocupados: readonly { start: number; end: number }[], horas: { desde: number; hasta: number }, noAntes = 0): number {
  const dia = diaAR(venceEn), abre = Math.max(instanteAR(dia, horas.desde), Math.ceil(noAntes / CUARTO) * CUARTO), cierra = instanteAR(dia, horas.hasta);
  const libre = (t: number) => t >= abre && t + CUARTO <= cierra && !ocupados.some((o) => t < o.end && t + CUARTO > o.start);
  const en = Math.round(venceEn / CUARTO) * CUARTO;
  for (let t = Math.max(en, abre); t + CUARTO <= cierra; t += CUARTO) if (libre(t)) return t;
  for (let t = Math.min(en, cierra - CUARTO); t >= abre; t -= CUARTO) if (libre(t)) return t;
  return en;
}

/** El evento de un paso: qué hacer, el mensaje listo para copiar y el link a la app. Nada de las notas internas de la llamada. */
export function eventoDelPaso(plan: Plan, t: Toque, c: Criterio, origen: string): DatosEvento {
  const ini = Date.parse(t.venceEn), x = plan.contexto ?? {};
  const linea = (titulo: string, v?: string | null) => (v?.trim() ? `${titulo}: ${v.trim()}` : "");
  return {
    titulo: tituloToque(t, plan.nombre), inicio: `${diaAR(ini)}T${horaAR(ini)}`, fin: `${diaAR(ini + CUARTO)}T${horaAR(ini + CUARTO)}`,
    libre: true, avisoMin: 0,
    descripcion: [
      `${situacionDe(c, plan.situacion).titulo}. Paso ${t.orden}: ${t.objetivo}`,
      [linea("Quiere", x.deseo), linea("Lo frena", x.freno), x.frase ? `Dijo: «${x.frase}»${x.minuto ? ` (${x.minuto})` : ""}` : "", linea("Quedaron en", x.pactado)].filter(Boolean).join("\n"),
      `${t.canal === "audio" ? "Para grabar" : t.canal === "llamada" ? "Mensaje para coordinar la llamada" : `Mensaje de ${textoCanal(t.canal)}`}:\n${t.mensaje}`,
      `Copiarlo, corregirlo o marcarlo hecho: ${origen}/follow-ups?plan=${encodeURIComponent(plan.id)}`,
    ].filter(Boolean).join("\n\n"),
  };
}
/* Con qué quedó puesto el evento: si cambia la hora o el texto, se actualiza. */
export function huella(e: DatosEvento): string {
  const s = `${e.titulo}|${e.inicio}|${e.descripcion}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${e.inicio}|${h.toString(36)}`;
}

/* La marca de un paso que la persona sacó de su calendario a mano. */
export const QUITADO = "quitado";
/* La dirección de la app, siempre la misma: si cambiara según quién pide, la huella de los eventos cambiaría en cada pasada. */
export const origenDeLosEventos = () =>
  (process.env.APP_URL?.trim() || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://apicanta-erp.vercel.app")).replace(/\/+$/, "");

export type QueHacer = { t: Toque; accion: "crear" | "cambiar" | "borrar" };
/** Qué le falta al calendario para decir lo mismo que el plan. */
export function cambiosDeCalendario(plan: Plan, toques: readonly Toque[], email: string, ahora: number, c: Criterio, origen: string): QueHacer[] {
  const va = plan.enCalendario && plan.estado === "activo";
  return toques.flatMap((t): QueHacer[] => {
    const vence = Date.parse(t.venceEn), mio = !t.eventoDe || t.eventoDe === email;
    if (t.eventoId) {
      if (!mio) return [];
      if (va && t.estado === "pendiente") return huella(eventoDelPaso(plan, t, c, origen)) === t.eventoHuella ? [] : [{ t, accion: "cambiar" }];
      /* Lo hecho queda en el calendario como registro, salvo que se haya hecho antes de la hora. */
      return t.estado === "hecho" && vence <= ahora ? [] : [{ t, accion: "borrar" }];
    }
    if (!va || t.estado !== "pendiente" || vence > ahora + DIAS_EN_CALENDARIO * DIA) return [];
    /* Lo borró de su calendario: no se lo volvemos a poner. Lo de días pasados, y lo de hoy cuando ya cerró el horario, queda en la app. */
    if (t.eventoHuella === QUITADO) return [];
    const dia = diaAR(vence), hoy = diaAR(ahora);
    return dia > hoy || (dia === hoy && ahora < instanteAR(hoy, c.horaHasta) - 2 * CUARTO) ? [{ t, accion: "crear" }] : [];
  });
}

const yaNoEsta = (e: unknown) => e instanceof ErrorCalendario && (e.status === 404 || /\b410\b/.test(e.message));
export interface Sincronizado { creados: number; cambiados: number; borrados: number }

/** Deja el calendario de esa persona igual que sus planes. Tira ErrorCalendario si no lo tiene conectado o se venció el permiso. */
export async function sincronizarCalendario(db: SupabaseClient, email: string, planes: readonly Plan[], toques: readonly Toque[], c: Criterio, ahora = Date.now()): Promise<Sincronizado> {
  const origen = origenDeLosEventos();
  const total: Sincronizado = { creados: 0, cambiados: 0, borrados: 0 };
  const hacer = planes.flatMap((p) => cambiosDeCalendario(p, toques.filter((t) => t.planId === p.id), email, ahora, c, origen).map((x) => ({ ...x, plan: p })));
  if (!hacer.length) return total;
  const { acceso } = await accesoCalendario(db, email);
  const nuevos = hacer.filter((x) => x.accion === "crear");
  let ocupados: { start: number; end: number }[] = [];
  if (nuevos.length) {
    const dias = nuevos.map((x) => diaAR(Date.parse(x.t.venceEn))).sort();
    ocupados = (await ocupado(acceso, dias[0], dias[dias.length - 1])).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
    /* Los otros follow ups no figuran como ocupados (no tapan el Calendly): se suman a mano para no poner dos juntos. */
    for (const t of toques) if (t.eventoId && t.estado === "pendiente") ocupados.push({ start: Date.parse(t.venceEn), end: Date.parse(t.venceEn) + CUARTO });
  }
  const guardar = async (id: string, v: Partial<Toque>) => {
    const { error } = await db.from("follow_up_toques").update({ ...v, actualizadoEn: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error(error.message);
  };
  for (const { t, accion, plan } of hacer) {
    if (accion === "borrar") {
      try { await borrarEvento(acceso, t.eventoId!, false); } catch (e) { if (!yaNoEsta(e)) throw e; }
      await guardar(t.id, { eventoId: null, eventoDe: null, eventoHuella: null });
      total.borrados++;
    } else if (accion === "cambiar") {
      const ev = eventoDelPaso(plan, t, c, origen);
      try {
        await cambiarEvento(acceso, t.eventoId!, ev, false);
        await guardar(t.id, { eventoHuella: huella(ev) });
        total.cambiados++;
      } catch (e) {
        /* Lo borró él del calendario: se respeta. */
        if (!yaNoEsta(e)) throw e;
        await guardar(t.id, { eventoId: null, eventoDe: null, eventoHuella: QUITADO });
      }
    } else {
      const en = ratoLibre(Math.max(Date.parse(t.venceEn), diaAR(Date.parse(t.venceEn)) === diaAR(ahora) ? ahora : 0), ocupados, { desde: c.horaDesde, hasta: c.horaHasta }, ahora);
      const puesto = { ...t, venceEn: new Date(en).toISOString() };
      const ev = eventoDelPaso(plan, puesto, c, origen);
      const r = await crearEvento(acceso, ev, false);
      ocupados.push({ start: en, end: en + CUARTO });
      await guardar(t.id, { venceEn: puesto.venceEn, eventoId: String(r.id), eventoDe: email, eventoHuella: huella(ev) });
      total.creados++;
    }
  }
  return total;
}

/* ---------- la pasada ---------- */

export async function leerCriterio(db: SupabaseClient): Promise<Criterio> {
  const { data } = await db.from("follow_up_criterio").select("datos").eq("id", "actual").maybeSingle();
  return criterioCon(data?.datos);
}

type SesionFu = LlamadaFu & { invitado?: string | null };
export interface Pasada { armados: number; cerrados: number; calendario: Sincronizado; errores: string[] }

/** Arma los planes que faltan, cierra los que ya no hacen falta y deja los calendarios al día. Se puede correr las veces que sea. */
export async function pasadaFollowUps(db: SupabaseClient, ahora = Date.now()): Promise<Pasada> {
  const r: Pasada = { armados: 0, cerrados: 0, calendario: { creados: 0, cambiados: 0, borrados: 0 }, errores: [] };
  const criterio = await leerCriterio(db);
  const leer = async <T,>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []) as T[];
  };
  /* Los planes vivos y los que todavía tienen eventos puestos (uno que se cerró a mano). */
  const vivos = await leer<Plan>(db.from("follow_ups").select("*").neq("estado", "cerrado").limit(1000));
  const desde = new Date(ahora - 14 * DIA).toISOString();
  const recientes = await leer<SesionFu>(db.from("sesiones").select(CAMPOS_SESION).gte("inicia", desde).order("inicia").limit(1000));
  const futuras = recientes.length < 1000 ? recientes : [...recientes, ...await leer<SesionFu>(db.from("sesiones").select(CAMPOS_SESION).gt("inicia", recientes[recientes.length - 1].inicia).order("inicia").limit(1000))];
  const viejas = vivos.map((p) => p.id).filter((id) => !futuras.some((s) => s.id === id));
  const deAntes: SesionFu[] = [];
  for (let i = 0; i < viejas.length; i += 100) deAntes.push(...await leer<SesionFu>(db.from("sesiones").select(CAMPOS_SESION).in("id", viejas.slice(i, i + 100))));
  const porId = new Map([...futuras, ...deAntes].map((s) => [s.id, s]));

  const deLosCloser = (s: SesionFu) => !criterio.closers.length || criterio.closers.includes(s.anfitrion ?? "");
  const candidatas = futuras.filter((s) => s.anfitrion && deLosCloser(s) && faltaPlan(s, { ventas: [], otras: futuras, ahora }));
  const mirar = [...new Set([...candidatas.map((s) => s.id), ...vivos.map((p) => p.id)])];
  const ventas: VentaFu[] = [];
  for (let i = 0; i < mirar.length; i += 100) {
    const vs = await leer<{ id: string; sesionId: string; estado: string }>(db.from("ventas").select('id, "sesionId", estado').in("sesionId", mirar.slice(i, i + 100)));
    const cs = vs.length ? await leer<{ ventaId: string; esReserva: boolean; estado: string }>(db.from("cuotas").select('"ventaId", "esReserva", estado').in("ventaId", vs.map((v) => v.id))) : [];
    ventas.push(...vs.map((v) => ({ ...v, reservaAbierta: reservaAbierta(cs.filter((c) => c.ventaId === v.id)) })));
  }

  /* 1. Cerrar. */
  for (const p of vivos) {
    const motivo = motivoDeCierre(porId.get(p.id), { ventas, otras: futuras });
    if (!motivo) continue;
    const { error } = await db.from("follow_ups").update({ estado: "cerrado", motivo, pedido: null, actualizadoEn: new Date(ahora).toISOString() }).eq("id", p.id);
    if (error) r.errores.push(error.message); else { p.estado = "cerrado"; r.cerrados++; }
  }

  /* 2. Armar los que faltan. */
  const nuevas = candidatas.filter((s) => faltaPlan(s, { ventas, otras: futuras, ahora }));
  const ya = new Set<string>();
  for (let i = 0; i < nuevas.length; i += 100) for (const x of await leer<{ id: string }>(db.from("follow_ups").select("id").in("id", nuevas.slice(i, i + 100).map((s) => s.id)))) ya.add(x.id);
  const equipo = await leer<{ id: string; nombre: string; email: string | null; activo: boolean }>(db.from("equipo").select("id, nombre, email, activo"));
  const correoDe = (closer: string | null) => miembroDeCloser(closer ?? "", equipo)?.email?.trim().toLowerCase() || null;
  const prefs = await leer<{ email: string; calendarioSolo: boolean }>(db.from("follow_up_preferencias").select('email, "calendarioSolo"'));
  const solo = new Set(prefs.filter((x) => x.calendarioSolo).map((x) => x.email));
  const aArmar = nuevas.filter((s) => !ya.has(s.id));
  const nombres = new Map<string, string>();
  const leads = [...new Set(aArmar.map((s) => s.leadId).filter((x): x is string => Boolean(x)))];
  for (let i = 0; i < leads.length; i += 100) for (const l of await leer<{ id: string; nombre: string }>(db.from("leads").select("id, nombre").in("id", leads.slice(i, i + 100)))) nombres.set(l.id, l.nombre);
  for (const s of aArmar) {
    const { plan, toques } = planNuevo(criterio, s, (s.leadId && nombres.get(s.leadId)) || s.invitado || null, ahora);
    const correo = correoDe(plan.closer);
    plan.enCalendario = Boolean(correo && solo.has(correo));
    const a = await db.from("follow_ups").insert({ ...plan, creadoPor: "app" });
    /* 23505: lo armó el closer en este momento desde la pantalla. */
    if (a.error) { if (a.error.code !== "23505") r.errores.push(a.error.message); continue; }
    const b = await db.from("follow_up_toques").insert(toques);
    if (b.error) { await db.from("follow_ups").delete().eq("id", plan.id); r.errores.push(b.error.message); continue; }
    vivos.push(plan); r.armados++;
  }

  /* 3. Los calendarios. */
  const conEvento = await leer<{ planId: string }>(db.from("follow_up_toques").select('"planId"').not("eventoId", "is", null).in("estado", ["pendiente", "salteado"]).limit(2000));
  const ids = [...new Set([...vivos.filter((p) => p.enCalendario).map((p) => p.id), ...conEvento.map((x) => x.planId)])];
  if (ids.length) {
    const planes: Plan[] = [], toques: Toque[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      planes.push(...await leer<Plan>(db.from("follow_ups").select("*").in("id", ids.slice(i, i + 100))));
      toques.push(...await leer<Toque>(db.from("follow_up_toques").select("*").in("planId", ids.slice(i, i + 100)).order("venceEn")));
    }
    const porCorreo = new Map<string, Plan[]>();
    for (const p of planes) { const c = correoDe(p.closer); if (c) porCorreo.set(c, [...(porCorreo.get(c) ?? []), p]); }
    for (const [correo, suyos] of porCorreo) {
      try {
        const x = await sincronizarCalendario(db, correo, suyos, toques.filter((t) => suyos.some((p) => p.id === t.planId)), criterio, ahora);
        r.calendario.creados += x.creados; r.calendario.cambiados += x.cambiados; r.calendario.borrados += x.borrados;
      } catch (e) { r.errores.push(`calendario: ${e instanceof Error ? e.message : String(e)}`); }
    }
  }
  return r;
}
