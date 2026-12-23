"use client";

/* Los follow ups en el navegador (22/12). No van en el store general: se traen aparte, cuando una pantalla los pide, y se comparten.
   Cada cambio se ve al instante y se guarda; si la base lo rechaza, vuelve atrás y lo dice. Sin nube (app local) vive en memoria. */

import { useEffect, useSyncExternalStore } from "react";
import { nube } from "@/lib/supabase";
import {
  correrSiguientes, DIA, noSePudoEscribir, pasosNuevos, planNuevo, type LlamadaFu, type Plan, type Toque,
} from "./calculo";
import { CRITERIO, criterioCon, situacionDe, type Criterio } from "./criterio";

export interface Preferencia { email: string; closer: string | null; calendarioSolo: boolean; estilo: string | null }
export interface DatosDemo { telefono: string; pais: string; grabacion: string; estadoLlamada: string }
export interface FotoFu {
  estado: "sin-cargar" | "cargando" | "listo" | "error"; error?: string;
  planes: Plan[]; toques: Toque[]; porPlan: Map<string, Toque[]>;
  criterio: Criterio; preferencia: Preferencia | null; demo: Map<string, DatosDemo>;
}
let foto: FotoFu = { estado: "sin-cargar", planes: [], toques: [], porPlan: new Map(), criterio: CRITERIO, preferencia: null, demo: new Map() };
const oyentes = new Set<() => void>();
function poner(cambio: Partial<FotoFu>) {
  const toques = cambio.toques ?? foto.toques;
  let porPlan = foto.porPlan;
  if (cambio.toques) {
    porPlan = new Map();
    for (const t of [...toques].sort((a, b) => a.venceEn.localeCompare(b.venceEn) || a.orden - b.orden)) porPlan.set(t.planId, [...(porPlan.get(t.planId) ?? []), t]);
  }
  foto = { ...foto, ...cambio, porPlan };
  oyentes.forEach((f) => f());
}
/* La base devuelve las fechas con +00:00 y la app las escribe con Z: una sola forma, así se comparan como texto. */
const toqueDe = (t: Toque): Toque => ({ ...t, venceEn: new Date(t.venceEn).toISOString() });

let modoDemo = false;
export function ponerFollowUpsDePrueba(d: { planes: Plan[]; toques: Toque[]; demo: Map<string, DatosDemo> }) { modoDemo = true; poner({ ...d, estado: "listo" }); }
const base = () => (modoDemo ? null : nube);

let enCurso: Promise<void> | null = null;
export function cargarFollowUps(forzar = false): Promise<void> {
  if (enCurso) return enCurso;
  if (foto.estado === "listo" && !forzar) return Promise.resolve();
  const db = base();
  if (!db) { if (foto.estado !== "listo") poner({ estado: "listo" }); return Promise.resolve(); }
  if (foto.estado !== "listo") poner({ estado: "cargando" });
  enCurso = (async () => {
    const todo = async <T,>(tabla: string, orden: string, recorte?: string): Promise<T[]> => {
      const r: T[] = [];
      for (let d = 0; ; d += 1000) {
        let q = db.from(tabla).select("*");
        if (recorte) q = q.or(recorte);
        const { data, error } = await q.order(orden).order("id").range(d, d + 999);
        if (error) throw new Error(error.message);
        r.push(...((data ?? []) as T[]));
        if (!data || data.length < 1000) return r;
      }
    };
    try {
      /* Los que siguen, todos; los cerrados, los de los últimos 90 días. */
      const [planes, toques, c, p] = await Promise.all([
        todo<Plan>("follow_ups", "creadoEn", `estado.neq.cerrado,actualizadoEn.gte.${new Date(Date.now() - 90 * DIA).toISOString()}`),
        todo<Toque>("follow_up_toques", "venceEn"),
        db.from("follow_up_criterio").select("datos").eq("id", "actual").maybeSingle(),
        db.from("follow_up_preferencias").select('email, closer, "calendarioSolo", estilo').maybeSingle(),
      ]);
      if (modoDemo) return;
      const ids = new Set(planes.map((x) => x.id));
      poner({ estado: "listo", error: undefined, planes, toques: toques.filter((t) => ids.has(t.planId)).map(toqueDe), criterio: criterioCon(c.data?.datos), preferencia: (p.data as Preferencia | null) ?? null });
    } catch (e) {
      if (foto.estado !== "listo") poner({ estado: "error", error: e instanceof Error ? e.message : String(e) });
    }
  })().finally(() => { enCurso = null; });
  return enCurso;
}

export function useFollowUps(): FotoFu {
  const f = useSyncExternalStore((cb) => { oyentes.add(cb); return () => oyentes.delete(cb); }, () => foto, () => foto);
  useEffect(() => {
    if (f.estado === "sin-cargar") void cargarFollowUps();
  }, [f.estado]);
  /* Mientras Julieta escribe, se vuelve a mirar cada 30 segundos; y al volver a la pestaña. */
  const esperando = f.planes.some((p) => p.pedido && p.estado === "activo" && !noSePudoEscribir(p));
  useEffect(() => {
    const mirar = () => { if (document.visibilityState === "visible") void cargarFollowUps(true); };
    document.addEventListener("visibilitychange", mirar);
    const reloj = esperando ? window.setInterval(mirar, 30_000) : undefined;
    return () => { document.removeEventListener("visibilitychange", mirar); window.clearInterval(reloj); };
  }, [esperando]);
  return f;
}

/* ---------- guardar ---------- */

export type Guardado = { ok: true } | { ok: false; error: string };
const OK: Guardado = { ok: true };
const falla = (error?: string): Guardado => ({ ok: false, error: error?.includes("row-level security") ? "Tu cuenta no puede cambiar este follow up." : "No se pudo guardar. Probá de nuevo." });

/** Aplica el cambio en pantalla, lo guarda y, si la base no lo toma, vuelve a traer lo que hay guardado. */
async function conBase(cambio: Partial<FotoFu>, guardar: (db: NonNullable<typeof nube>) => Promise<string | null>): Promise<Guardado> {
  const antes = { planes: foto.planes, toques: foto.toques, criterio: foto.criterio, preferencia: foto.preferencia };
  poner(cambio);
  const db = base();
  if (!db) return OK;
  let error: string | null;
  try { error = await guardar(db); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  if (!error) return OK;
  poner(antes);
  void cargarFollowUps(true);
  return falla(error);
}
const sello = () => new Date().toISOString();
const conPlan = (id: string, v: Partial<Plan>) => foto.planes.map((p) => (p.id === id ? { ...p, ...v } : p));
const conToques = (cambios: Map<string, Partial<Toque>>) => foto.toques.map((t) => (cambios.has(t.id) ? { ...t, ...cambios.get(t.id) } : t));

/* Una fila que RLS no deja tocar no da error: vuelve vacía. */
const actualizar = async (db: NonNullable<typeof nube>, tabla: string, id: string, v: object): Promise<string | null> => {
  const { data, error } = await db.from(tabla).update({ ...v, actualizadoEn: sello() }).eq("id", id).select("id");
  return error ? error.message : data?.length ? null : "row-level security";
};

/* Las fechas que se corrieron al marcar un paso hecho tarde: si lo deshace, vuelven a donde estaban. */
const corridos = new Map<string, Pick<Toque, "id" | "venceEn">[]>();

export async function guardarToque(t: Toque, v: Partial<Pick<Toque, "mensaje" | "venceEn" | "canal" | "estado" | "respondio" | "respuesta">>, ahora = Date.now()): Promise<Guardado> {
  const cambios = new Map<string, Partial<Toque>>();
  const suyo: Partial<Toque> = { ...v };
  /* El primer retoque a mano guarda cómo estaba: así se sabe qué corrigió, y Julieta no se lo pisa. */
  if (v.mensaje !== undefined && !t.mensajeOriginal && v.mensaje !== t.mensaje) suyo.mensajeOriginal = t.mensaje;
  if (v.estado === "hecho") suyo.hechoEn = new Date(ahora).toISOString();
  if (v.estado === "pendiente") { suyo.hechoEn = null; suyo.respondio = null; suyo.respuesta = null; }
  cambios.set(t.id, suyo);
  const suyos = foto.porPlan.get(t.planId) ?? [];
  if (v.estado === "hecho") {
    const nuevas = correrSiguientes(suyos, t, ahora);
    corridos.set(t.id, suyos.filter((x) => nuevas.some((n) => n.id === x.id)).map((x) => ({ id: x.id, venceEn: x.venceEn })));
    for (const x of nuevas) cambios.set(x.id, { venceEn: x.venceEn });
  }
  if (v.estado === "pendiente") {
    for (const x of corridos.get(t.id) ?? []) if (suyos.find((y) => y.id === x.id)?.estado === "pendiente") cambios.set(x.id, { venceEn: x.venceEn });
    corridos.delete(t.id);
  }
  const r = await conBase({ toques: conToques(cambios) }, async (db) => {
    for (const [id, c] of cambios) { const e = await actualizar(db, "follow_up_toques", id, c); if (e) return e; }
    return null;
  });
  if (r.ok) void alCalendario(t.planId);
  return r;
}

export async function guardarPlan(p: Plan, v: Partial<Pick<Plan, "estado" | "motivo" | "pedido" | "notaPedido">>): Promise<Guardado> {
  const c: Partial<Plan> = { ...v, ...(v.pedido ? { error: null, intentos: 0 } : {}) };
  const r = await conBase({ planes: conPlan(p.id, c) }, (db) => actualizar(db, "follow_ups", p.id, c));
  if (r.ok && v.estado) void alCalendario(p.id);
  return r;
}

/** Otra situación: se cambian los pasos que faltan; lo ya mandado queda. */
export async function cambiarSituacion(p: Plan, situacion: string, s: LlamadaFu, ahora = Date.now()): Promise<Guardado> {
  const suyos = foto.porPlan.get(p.id) ?? [];
  const faltan = suyos.filter((t) => t.estado === "pendiente"), sueltos = faltan.filter((t) => !t.eventoId), puestos = faltan.filter((t) => t.eventoId);
  const orden = Math.max(0, ...suyos.filter((t) => !sueltos.includes(t)).map((t) => t.orden));
  const nuevos = pasosNuevos(foto.criterio, situacion, s, p.nombre, ahora, orden);
  const c: Partial<Plan> = { situacion, situacionPor: null, estado: "activo", motivo: null, pedido: "reescribir", notaPedido: null, error: null, intentos: 0 };
  const fuera = new Set(sueltos.map((t) => t.id));
  const r = await conBase({
    planes: conPlan(p.id, c),
    toques: [...foto.toques.filter((t) => !fuera.has(t.id)).map((t) => (puestos.includes(t) ? { ...t, estado: "salteado" as const } : t)), ...nuevos],
  }, async (db) => {
    const a = await db.from("follow_up_toques").insert(nuevos);
    if (a.error) return a.error.message;
    for (const t of puestos) { const e = await actualizar(db, "follow_up_toques", t.id, { estado: "salteado" }); if (e) return e; }
    if (sueltos.length) { const b = await db.from("follow_up_toques").delete().in("id", [...fuera]); if (b.error) return b.error.message; }
    return actualizar(db, "follow_ups", p.id, c);
  });
  if (r.ok) void alCalendario(p.id);
  return r;
}

export async function agregarPaso(p: Plan, t: Pick<Toque, "venceEn" | "canal" | "objetivo" | "mensaje">, ahora = Date.now()): Promise<Guardado> {
  const orden = Math.max(0, ...(foto.porPlan.get(p.id) ?? []).map((x) => x.orden)) + 1;
  const nuevo: Toque = { ...t, id: `${p.id}:${orden}:${ahora.toString(36)}`, planId: p.id, orden, estado: "pendiente", mensajeOriginal: null };
  const r = await conBase({ toques: [...foto.toques, nuevo] }, async (db) => (await db.from("follow_up_toques").insert(nuevo)).error?.message ?? null);
  if (r.ok) void alCalendario(p.id);
  return r;
}

export async function armarPlan(s: LlamadaFu, nombre: string | null, quien: string | null, ahora = Date.now()): Promise<Guardado> {
  const { plan, toques } = planNuevo(foto.criterio, s, nombre, ahora);
  return conBase({ planes: [...foto.planes, plan], toques: [...foto.toques, ...toques] }, async (db) => {
    const a = await db.from("follow_ups").insert({ ...plan, creadoPor: quien });
    if (a.error) return a.error.message;
    return (await db.from("follow_up_toques").insert(toques)).error?.message ?? null;
  });
}

export const guardarCriterio = (c: Criterio, quien: string | null): Promise<Guardado> =>
  conBase({ criterio: criterioCon(c) }, async (db) => (await db.from("follow_up_criterio").upsert({ id: "actual", datos: c, actualizadoPor: quien, actualizadoEn: sello() })).error?.message ?? null);

export const guardarPreferencia = (p: Preferencia): Promise<Guardado> =>
  conBase({ preferencia: p }, async (db) => (await db.from("follow_up_preferencias").upsert({ ...p, actualizadoEn: sello() })).error?.message ?? null);

/* ---------- el calendario ---------- */

export async function ponerEnCalendario(id: string, poner?: boolean): Promise<Guardado & { creados?: number }> {
  const db = base();
  if (!db) { if (poner !== undefined) ponerFoto(id, poner); return OK; }
  try {
    const { data } = await db.auth.getSession();
    const r = await fetch("/api/follow-ups/calendario", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      body: JSON.stringify({ plan: id, ...(poner === undefined ? {} : { poner }) }),
    });
    const j = await r.json().catch(() => ({})) as { error?: string; toques?: Toque[]; enCalendario?: boolean; creados?: number };
    if (!r.ok) return { ok: false, error: j.error ?? "No se pudo poner en el calendario. Probá de nuevo." };
    const frescos = new Map((j.toques ?? []).map((t) => [t.id, toqueDe(t)]));
    poner_({ planes: conPlan(id, { enCalendario: Boolean(j.enCalendario) }), toques: foto.toques.map((t) => frescos.get(t.id) ?? t) });
    return { ok: true, creados: j.creados };
  } catch { return { ok: false, error: "No se pudo llegar al calendario. Fijate la conexión y probá de nuevo." }; }
}
const poner_ = poner;
const ponerFoto = (id: string, en: boolean) => poner_({ planes: conPlan(id, { enCalendario: en }) });
/* Después de un cambio, el calendario acompaña. Si falla (o el plan es de otro closer), lo arregla la pasada de cada 10 minutos. */
const alCalendario = async (id: string) => { if (foto.planes.find((p) => p.id === id)?.enCalendario) await ponerEnCalendario(id); };

export const tituloSituacion = (id: string) => situacionDe(foto.criterio, id).titulo;
