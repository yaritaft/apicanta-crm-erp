import type { EstadoApp, ID, Sesion } from "./types";
import { esLlamadaDeVenta } from "./llamadas-de-venta";
import { personasQueCoinciden, type PersonaHallada } from "./buscar-persona";
import { coincideTalCual } from "./texto-parecido";
import { normalizarUtm, origenDe } from "./utms";

/* ==================================================================
   Las agendas que marca el setter (Daniel, 24/10: «sería buen cambio si
   pudiera marcar directamente las agendas que ayudé setteando, así no hace
   falta avisarle a cada closer cada vez que suben una»).

   Hasta acá una agenda era del setter sólo si entraba por su link
   (utm_campaign=setter_nombre); las que setteaba por otro lado dependían de
   que el closer se acordara de ponerlo al cargar la venta. Ahora el setter
   la marca desde Mi panel y la venta de esa persona lo toma sola. La misma
   regla está en la base (supabase/setter-marca-agendas.sql →
   setter_de_agendas), que la aplica a toda venta que entra sin setter: acá
   es para mostrarlo antes de guardar.
   ================================================================== */

/** Cuántos días antes de la venta cuenta una agenda marcada de esa persona. */
export const DIAS_DE_LA_MARCA = 45;
const DIA = 86_400_000;

/** El setter que marcó la agenda de la que sale una venta: la llamada misma o, si no está marcada, la última agenda
    marcada de esa persona en los 45 días antes de la venta. */
export function setterDeAgendas(
  sesiones: readonly Pick<Sesion, "id" | "contactoId" | "leadId" | "inicia" | "setterId">[],
  v: { sesionId?: ID; contactoId?: ID; fecha?: string },
): ID | undefined {
  const propia = v.sesionId ? sesiones.find((s) => s.id === v.sesionId) : undefined;
  if (propia?.setterId) return propia.setterId;
  if (!v.contactoId) return undefined;
  const cuando = v.fecha ? Date.parse(v.fecha) : Date.now();
  let mejor: { setterId: ID; t: number } | undefined;
  for (const s of sesiones) {
    if (!s.setterId || (s.contactoId !== v.contactoId && s.leadId !== v.contactoId)) continue;
    const t = Date.parse(s.inicia);
    if (t > cuando + DIA || t < cuando - DIAS_DE_LA_MARCA * DIA) continue;
    if (!mejor || t > mejor.t) mejor = { setterId: s.setterId, t };
  }
  return mejor?.setterId;
}

/** El % que cobra el setter en una venta que sale de una agenda que ÉL marcó (la llamada misma o, si no está marcada, la última agenda marcada de esa
    persona en los 45 días antes), si tiene uno para esos casos (`MiembroEquipo.comisionSetterMarcada`: Fede, 02/11, «Daniel setter comisión 2%»). Undefined:
    no corresponde, comisiona lo de siempre. Es la misma regla que aplica la base al guardar la venta (supabase/comision-setter-marcada.sql); acá es para
    que la pantalla lo muestre ya. */
export function porcentajeDelSetterMarcado(
  e: { sesiones: readonly Pick<Sesion, "id" | "contactoId" | "leadId" | "inicia" | "setterId" | "setterMarcadoEn">[]; equipo: readonly { id: ID; comisionSetterMarcada?: number | null }[] },
  v: { setterId?: ID; sesionId?: ID; contactoId?: ID; fecha?: string },
): number | undefined {
  if (!v.setterId) return undefined;
  const porc = e.equipo.find((m) => m.id === v.setterId)?.comisionSetterMarcada;
  if (typeof porc !== "number" || !Number.isFinite(porc) || porc < 0 || porc > 1) return undefined;
  const cuando = v.fecha ? Date.parse(v.fecha) : Date.now();
  const marcada = e.sesiones.some((s) => {
    if (s.setterId !== v.setterId || !s.setterMarcadoEn) return false;
    if (v.sesionId && s.id === v.sesionId) return true;
    if (!v.contactoId || (s.contactoId !== v.contactoId && s.leadId !== v.contactoId)) return false;
    const t = Date.parse(s.inicia);
    return t <= cuando + DIA && t >= cuando - DIAS_DE_LA_MARCA * DIA;
  });
  return marcada ? porc : undefined;
}

/* ---------- Mi panel → «Sumar agendas» ---------- */

/** Las agendas que un setter puede marcar: de 3 semanas atrás a 2 adelante, sin las canceladas ni los resells. Primero
    las que vienen (la más próxima arriba) y después las que ya pasaron (la más reciente arriba). */
export const DIAS_ATRAS = 21;
export const DIAS_ADELANTE = 14;
/** Buscando a alguien por su nombre, bastante más: Daniel (29/12) buscó a un lead que estaba en el CRM con su llamada de 46 días atrás, le dio
    vacío y no tenía cómo saber por qué. */
export const DIAS_ATRAS_BUSCANDO = 90;
export const DIAS_ADELANTE_BUSCANDO = 60;

export interface AgendaParaMarcar {
  sesion: Sesion;
  /* Quién la marcó, si alguien la marcó (puede ser este mismo setter). */
  marcadaPor?: { id: ID; nombre: string };
  /* Entró por el link de este setter: ya es suya sin marcarla. */
  porLink: boolean;
  yaPaso: boolean;
}

export function agendasParaMarcar(e: EstadoApp, setterId: ID, ahora: number, busqueda = ""): AgendaParaMarcar[] {
  const t = busqueda.trim();
  const atras = t ? DIAS_ATRAS_BUSCANDO : DIAS_ATRAS;
  const adelante = t ? DIAS_ADELANTE_BUSCANDO : DIAS_ADELANTE;
  const nombres = new Map(e.equipo.map((m) => [m.id, m.nombre] as const));
  const lista = e.sesiones
    .filter((s) => {
      if (s.estado === "cancelada" || !esLlamadaDeVenta(s)) return false;
      const cuando = Date.parse(s.inicia);
      if (!(cuando >= ahora - atras * DIA && cuando <= ahora + adelante * DIA)) return false;
      return coincideTalCual(t, [s.invitado, s.email]);
    })
    .map((s): AgendaParaMarcar => {
      const utm = normalizarUtm(s.utm);
      return {
        sesion: s,
        ...(s.setterId ? { marcadaPor: { id: s.setterId, nombre: nombres.get(s.setterId) ?? "otro setter" } } : {}),
        porLink: Boolean(utm.campaign || utm.source) && origenDe(e, utm, s.inicia)?.setterId === setterId,
        yaPaso: Date.parse(s.inicia) < ahora,
      };
    });
  const proximas = lista.filter((x) => !x.yaPaso).sort((a, b) => a.sesion.inicia.localeCompare(b.sesion.inicia));
  const pasadas = lista.filter((x) => x.yaPaso).sort((a, b) => b.sesion.inicia.localeCompare(a.sesion.inicia));
  return [...proximas, ...pasadas];
}

/** Marcar una llamada de hace más de 45 días sólo le da el setter a la venta que se cargó en esa misma llamada (setterDeAgendas). */
export const marcaVieja = (s: Pick<Sesion, "inicia">, ahora: number): boolean => Date.parse(s.inicia) < ahora - DIAS_DE_LA_MARCA * DIA;

/** Una agenda del Google Calendar del setter de la que no se supo la persona (agendas_de_google_sin_persona en la base). */
export interface AgendaSinPersona { evento: string; nombre: string; email: string; inicia: string; closer: string | null }

/** A quién más encuentra lo que escribió: están en el CRM pero sin una agenda que se pueda marcar. Así no parece que no existen. */
export function personasSinAgenda(e: EstadoApp, busqueda: string, listadas: readonly AgendaParaMarcar[], max = 4): PersonaHallada[] {
  if (busqueda.trim().length < 3) return [];
  const salvo = new Set(listadas.flatMap(({ sesion: s }) => [s.contactoId, s.leadId].filter((x): x is string => Boolean(x))));
  const halladas = personasQueCoinciden(e, busqueda, max, salvo);
  /* Si ya hay agendas que coinciden, los sólo parecidos sobran. */
  return listadas.length ? halladas.filter((p) => !p.parecida) : halladas;
}

/* ---------- De dónde sale el setter de una venta (Aldana, 31/10) ----------
   «Necesito saber qué ventas está comisionando Daniel: su comisión según el cierre mensual es mil y pico y nunca comisionó tanto por
   setting, o los closers están marcando mal esa opción o hay algo que se está computando mal.» Cada venta con setter dice cómo lo tiene:
   porque el setter marcó la agenda de esa persona, porque entró por su link (utm_campaign=setter_nombre) o porque el closer lo puso. */

export type ViaDelSetter = "marcada" | "link" | "closer";
export interface OrigenDelSetter {
  via: ViaDelSetter;
  /* aaaa-mm-dd: cuándo marcó la agenda, si la marcó */
  marcadaEl?: string;
  /* La marcó un día después de la venta: el closer ya había cerrado cuando se la quedó el setter. */
  despuesDeLaVenta?: boolean;
}

const hayLinkDeSetter = (s: Pick<Sesion, "utm">) => /^setter[_-]/i.test(String((s.utm as Record<string, string> | undefined)?.utm_campaign ?? ""));

/** Cómo llegó el setter a cada venta que lo tiene. Sólo mira las agendas del setter (unas pocas): barato aunque haya miles de ventas. */
export function origenDelSetterPorVenta(
  e: { ventas: readonly { id: ID; setterId?: ID; contactoId?: ID; sesionId?: ID; fecha: string }[]; sesiones: readonly Pick<Sesion, "id" | "contactoId" | "leadId" | "inicia" | "setterId" | "setterMarcadoEn" | "utm">[] },
): Map<ID, OrigenDelSetter> {
  const delSetter = e.sesiones.filter((s) => s.setterId);
  const out = new Map<ID, OrigenDelSetter>();
  for (const v of e.ventas) {
    if (!v.setterId) continue;
    const cuando = Date.parse(v.fecha);
    let mejor: (typeof delSetter)[number] | undefined;
    for (const s of delSetter) {
      if (s.setterId !== v.setterId) continue;
      /* La llamada de la que salió la venta, sin importar cuánto pasó (la misma regla que setter_de_agendas en la base). */
      if (v.sesionId && s.id === v.sesionId) { mejor = s; break; }
      if (!v.contactoId || (s.contactoId !== v.contactoId && s.leadId !== v.contactoId)) continue;
      const t = Date.parse(s.inicia);
      if (t > cuando + DIA || t < cuando - DIAS_DE_LA_MARCA * DIA) continue;
      if (!mejor || Date.parse(s.inicia) > Date.parse(mejor.inicia)) mejor = s;
    }
    if (!mejor) { out.set(v.id, { via: "closer" }); continue; }
    if (hayLinkDeSetter(mejor) && !mejor.setterMarcadoEn) { out.set(v.id, { via: "link" }); continue; }
    const marcadaEl = mejor.setterMarcadoEn ? mejor.setterMarcadoEn.slice(0, 10) : undefined;
    out.set(v.id, { via: "marcada", marcadaEl, despuesDeLaVenta: Boolean(marcadaEl && marcadaEl > v.fecha.slice(0, 10)) });
  }
  return out;
}

/** Lo dicho en una frase corta, para la tabla y la ficha. */
export function textoDelOrigen(o: OrigenDelSetter | undefined): string {
  if (!o) return "";
  if (o.via === "marcada") {
    const cuando = o.marcadaEl ? ` el ${o.marcadaEl.slice(8, 10)}/${o.marcadaEl.slice(5, 7)}` : "";
    return `marcó la agenda${cuando}${o.despuesDeLaVenta ? " (la venta ya estaba hecha)" : ""}`;
  }
  return o.via === "link" ? "entró por su link" : "lo puso el closer";
}
