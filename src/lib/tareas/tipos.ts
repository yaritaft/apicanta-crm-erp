/* ==================================================================
   Proyectos y tareas: el vocabulario y las cuentas puras.
   Traído de Blue OS (Blue Tasks v2, lib/tareas/tipos.ts) el 07/12/2026,
   con lo que tenía el Gantt de Expansión en Notion y Blue Tasks no:
   dependencias, inicio→fin y la carga de cada persona.
   Acá no hay React ni Supabase: lo usan el store, las pantallas, las
   pruebas y, más adelante, Julieta en el servidor.
   Las filas se llaman igual que las columnas de supabase/proyectos.sql.
   ================================================================== */

import type { ID } from "../types";
import type { RecurrenciaGuardada } from "./recurrencia";

/* ---------- Estados ---------- */

export type EstadoTarea = "idea" | "sin iniciar" | "en progreso" | "en revisión" | "corregir" | "completada";

export const ESTADOS: { id: EstadoTarea; label: string; grupo: "Por iniciar" | "Activos" | "Cerrado"; color: string }[] = [
  { id: "idea", label: "Idea", grupo: "Por iniciar", color: "#a78bfa" },
  { id: "sin iniciar", label: "Sin iniciar", grupo: "Por iniciar", color: "#8b8fa3" },
  { id: "en progreso", label: "En progreso", grupo: "Activos", color: "#3b82f6" },
  { id: "en revisión", label: "En revisión", grupo: "Activos", color: "#f59e0b" },
  { id: "corregir", label: "Corregir", grupo: "Activos", color: "#ef4444" },
  { id: "completada", label: "Completada", grupo: "Cerrado", color: "#22c55e" },
];
export const ORDEN_ESTADO: Record<EstadoTarea, number> = {
  "idea": 0, "sin iniciar": 1, "en progreso": 2, "en revisión": 3, "corregir": 4, "completada": 5,
};
export const infoEstado = (e: EstadoTarea) => ESTADOS.find((x) => x.id === e) ?? ESTADOS[1];
export const estaCerrada = (e: EstadoTarea) => e === "completada";

/* ---------- Tipo y prioridad ---------- */

export type TipoTarea = "milestone" | "tarea" | "recurrente";
export const TIPOS: { id: TipoTarea; label: string }[] = [
  { id: "tarea", label: "Tarea" },
  { id: "milestone", label: "Milestone" },
  { id: "recurrente", label: "Recurrente" },
];

export type Prioridad = "urgent" | "high" | "normal" | "low";
export const PRIORIDADES: { id: Prioridad; label: string; color: string }[] = [
  { id: "urgent", label: "Urgente", color: "#ef4444" },
  { id: "high", label: "Alta", color: "#f59e0b" },
  { id: "normal", label: "Media", color: "#3b82f6" },
  { id: "low", label: "Baja", color: "#8b8fa3" },
];
export const ORDEN_PRIORIDAD: Record<Prioridad, number> = { urgent: 1, high: 2, normal: 3, low: 4 };
export const infoPrioridad = (p: Prioridad) => PRIORIDADES.find((x) => x.id === p) ?? PRIORIDADES[3];

/* ---------- Las filas ---------- */

export interface AreaProyecto { id: string; nombre: string; color: string }

export type TipoProyecto = "departamento" | "proyecto" | "personal";
export interface Proyecto {
  id: ID;
  slug: string;
  nombre: string;
  descripcion: string;
  color: string;
  icono: string;
  tipo: TipoProyecto;
  areas: AreaProyecto[];
  plantillaId?: ID | null;
  inicio?: string | null;
  fin?: string | null;
  duenoId?: ID | null;
  miembros: ID[];
  estado: "activo" | "pausado" | "terminado" | "archivado";
  orden: number;
  creadoEn?: string;
  actualizadoEn?: string;
}

export type OrigenTarea = "manual" | "plantilla" | "audio" | "reunion" | "martina" | "slack";

export interface Tarea {
  id: ID;
  proyectoId: ID;
  areaId?: string | null;
  madreId?: ID | null;
  objetivoId?: ID | null;
  nombre: string;
  descripcion: string;
  estado: EstadoTarea;
  prioridad: Prioridad;
  tipo: TipoTarea;
  /** Días del negocio (AAAA-MM-DD). */
  inicio?: string | null;
  fecha?: string | null;
  /** La hora de inicio y la de fin (HH:MM), si la tarea la tiene (Juan, 10/12: una cena a las 21, una entrega a las 18). */
  horaInicio?: string | null;
  horaFin?: string | null;
  cerradaEn?: string | null;
  responsables: ID[];
  creadoPor?: ID | null;
  privada: boolean;
  acceso: ID[];
  seguidores: ID[];
  /** {miembroId: orden}: las Prioridades de cada uno, arriba de Mis tareas. */
  fijadas: Record<ID, number>;
  /** Las tareas que tienen que terminar antes. */
  bloqueadaPor: ID[];
  estimacionHoras?: number | null;
  recurrencia?: RecurrenciaGuardada | null;
  adjuntos: unknown[];
  etiquetas: string[];
  orden: number;
  origen: OrigenTarea;
  /** Lo que propone Julieta, hasta que alguien lo aprueba. */
  porAprobar: boolean;
  propuestaDe?: string | null;
  creadoEn?: string;
  actualizadoEn?: string;
}

export interface ComentarioTarea {
  id: ID;
  tareaId: ID;
  madreId?: ID | null;
  autorId?: ID | null;
  autor: string;
  texto: string;
  adjuntos: unknown[];
  creadoEn: string;
  editadoEn?: string | null;
  /* Como el chat de la ficha (supabase/tareas-chat.sql): reacciones, «Responder» que cita y el mail de quien escribe. */
  reacciones?: import("../types").Reaccion[];
  citaA?: ID | null;
  autorEmail?: string | null;
}

export type UnidadObjetivo = "numero" | "moneda" | "porcentaje" | "multiplo";
export interface Objetivo {
  id: ID;
  anio: number;
  trimestre?: number | null;
  proyectoId?: ID | null;
  areaId?: string | null;
  responsableId?: ID | null;
  nombre: string;
  ddc: string;
  meta?: number | null;
  unidad: UnidadObjetivo;
  origen: "tareas" | "kpi" | "manual";
  actualManual?: number | null;
  kpiId?: string | null;
  fecha?: string | null;
  sentido: "subir" | "bajar";
  semaforo?: "on" | "off" | null;
  estado: "activo" | "completado" | "archivado";
  orden: number;
  creadoEn?: string;
  actualizadoEn?: string;
}

/** Una tarea del SOP de una plantilla. `dia` cuenta desde la fecha del proyecto (el evento):
    -14 es dos semanas antes. `responsable` es un id de equipo o un puesto («Trafficker»). */
export interface TareaDePlantilla {
  clave: string;
  nombre: string;
  area?: string;
  dia: number;
  duracion: number;
  responsable?: string;
  prioridad?: Prioridad;
  descripcion?: string;
  dependeDe?: string[];
  madre?: string;
  estimacionHoras?: number;
}
export interface Plantilla {
  id: ID;
  nombre: string;
  descripcion: string;
  color: string;
  areas: AreaProyecto[];
  tareas: TareaDePlantilla[];
  creadoEn?: string;
  actualizadoEn?: string;
}

export interface CambioHistorial {
  id: number;
  tareaId: ID;
  actorId?: ID | null;
  campo: string;
  antes?: string | null;
  despues?: string | null;
  creadoEn: string;
}

/* ---------- Fechas (días del negocio, como texto) ---------- */

export function diasEntre(hoy: string, iso: string | null | undefined): number | null {
  if (!iso) return null;
  const a = iso.slice(0, 10).split("-").map(Number);
  const b = hoy.slice(0, 10).split("-").map(Number);
  if (a.length !== 3 || b.length !== 3 || a.some(Number.isNaN) || b.some(Number.isNaN)) return null;
  return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000);
}

export function sumarDiasA(iso: string, n: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const DIAS_LARGOS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

/** «4 Ago»; de otro año, «4-08-27» (entra en la columna). */
export function fechaCorta(iso: string | null | undefined, anioBase?: number): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  if (anioBase && y !== anioBase) return `${d}-${String(m).padStart(2, "0")}-${String(y % 100).padStart(2, "0")}`;
  return `${d} ${MESES_CORTOS[m - 1]}`;
}

export function fechaLarga(iso: string | null | undefined): string {
  if (!iso) return "Sin fecha";
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  if (Number.isNaN(d.getTime())) return "Sin fecha";
  return `${DIAS_LARGOS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES_LARGOS[d.getUTCMonth()]}`;
}

/** «Hoy», «Mañana», «Ayer», «Hace 3 días», «Jue 10» o la fecha corta. */
export function fechaRelativa(iso: string | null | undefined, hoy: string): string {
  const dias = diasEntre(hoy, iso);
  if (!iso || dias === null) return "";
  if (dias === 0) return "Hoy";
  if (dias === 1) return "Mañana";
  if (dias === -1) return "Ayer";
  if (dias < -1 && dias >= -7) return `Hace ${-dias} días`;
  if (dias > 1 && dias <= 6) {
    const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
    return `${DIAS_CORTOS[d.getUTCDay()]} ${d.getUTCDate()}`;
  }
  return fechaCorta(iso, Number(hoy.slice(0, 4)));
}

export const estaAtrasada = (t: Pick<Tarea, "fecha" | "estado">, hoy: string) =>
  !!t.fecha && t.fecha.slice(0, 10) < hoy.slice(0, 10) && !estaCerrada(t.estado);

/* ---------- El calendario: Q4 · DIC · S2 (la fila del calendario de pared) ---------- */

const MES3 = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
export function partesCalendario(iso: string | null | undefined): { anio: number; mes: number; q: number; semana: number } | null {
  if (!iso) return null;
  const [y, m, dia] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !dia) return null;
  const primero = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  return { anio: y, mes: m - 1, q: Math.floor((m - 1) / 3) + 1, semana: Math.floor((dia - 1 + primero) / 7) + 1 };
}
export function calendarioDe(iso: string | null | undefined): string {
  const c = partesCalendario(iso);
  return c ? `Q${c.q} · ${MES3[c.mes]} · S${c.semana}` : "";
}

/* ---------- Cercanía (Mis tareas) ---------- */

export type GrupoCercania = "atrasadas" | "hoy" | "manana" | "semana" | "siguiente" | "adelante" | "sinfecha";
export const CERCANIA: { id: GrupoCercania; label: string }[] = [
  { id: "atrasadas", label: "Atrasadas" },
  { id: "hoy", label: "Hoy" },
  { id: "manana", label: "Mañana" },
  { id: "semana", label: "Esta semana" },
  { id: "siguiente", label: "Semana siguiente" },
  { id: "adelante", label: "Más adelante" },
  { id: "sinfecha", label: "Sin fecha" },
];
export function cercaniaDe(iso: string | null | undefined, hoy: string): GrupoCercania {
  const d = diasEntre(hoy, iso);
  if (d === null) return "sinfecha";
  if (d < 0) return "atrasadas";
  if (d === 0) return "hoy";
  if (d === 1) return "manana";
  const dow = new Date(hoy.slice(0, 10) + "T12:00:00Z").getUTCDay() || 7;
  const hastaDomingo = 7 - dow;
  if (d <= hastaDomingo) return "semana";
  if (d <= hastaDomingo + 7) return "siguiente";
  return "adelante";
}

/* ---------- Dependencias (el Gantt de Expansión) ---------- */

/** Las tareas que todavía frenan a ésta (las que no se completaron). */
export function bloqueos(t: Pick<Tarea, "bloqueadaPor">, porId: ReadonlyMap<ID, Tarea>): Tarea[] {
  return t.bloqueadaPor.map((id) => porId.get(id)).filter((x): x is Tarea => !!x && !estaCerrada(x.estado));
}
/** Las que esperan por ésta. */
export function bloqueaA(id: ID, tareas: readonly Tarea[]): Tarea[] {
  return tareas.filter((t) => t.bloqueadaPor.includes(id));
}
/** ¿Poner `bloqueadora` antes de `tarea` armaría un círculo? (A espera a B y B espera a A). */
export function haceCiclo(tarea: ID, bloqueadora: ID, porId: ReadonlyMap<ID, Tarea>): boolean {
  if (tarea === bloqueadora) return true;
  const vistos = new Set<ID>();
  const pila = [bloqueadora];
  while (pila.length) {
    const x = pila.pop()!;
    if (x === tarea) return true;
    if (vistos.has(x)) continue;
    vistos.add(x);
    for (const y of porId.get(x)?.bloqueadaPor ?? []) pila.push(y);
  }
  return false;
}
/** «Ya podés arrancar»: abierta, sin empezar, y con todo lo que la frenaba completado (tenía algo). */
export function desbloqueada(t: Tarea, porId: ReadonlyMap<ID, Tarea>): boolean {
  return t.bloqueadaPor.length > 0 && !estaCerrada(t.estado) && (t.estado === "sin iniciar" || t.estado === "idea")
    && bloqueos(t, porId).length === 0;
}

/* ---------- Responsables ---------- */

/* Era 10 y Julieta no pudo asignar una cena a los 17 del equipo (Juan, 10/12). El techo queda sólo contra un error. */
export const TOPE_RESPONSABLES = 100;

/** «21» · «2130» · «21:30» · «9.30» · «9hs» → «21:30» / «09:30»; null si no es una hora. */
export function normalizarHora(txt: string): string | null {
  const t = txt.trim().toLowerCase().replace(/\s*(hs?|horas?)\.?$/, "").replace(/[.,h]/g, ":");
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2] ?? 0);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}
export const esDe = (t: Pick<Tarea, "responsables">, miembro: ID | undefined | null) => !!miembro && t.responsables.includes(miembro);

/* ---------- Visibilidad (la misma regla que la RLS: supabase/tareas-quien-ve.sql) ----------
   Manu, 11/12: «las tareas que yo agrego y que son mías, ¿las puede ver todo el mundo? La del pony la ve
   Aldana». Antes una tarea sin «privada» la veía TODO el equipo, y nadie la marcaba: ni la app ni Julieta.
   Ahora nadie ve lo que no le toca por defecto:
   - los dueños, todo;
   - quien participa: la creó, es responsable, tiene acceso o la sigue;
   - los miembros del proyecto (miembros o su dueño), salvo que la tarea sea privada.
   Para que la vea alguien más, se lo suma como seguidor o al proyecto. */

/** ¿Participa de la tarea? (la creó, es responsable, tiene acceso o la sigue) */
export function participaDe(t: Pick<Tarea, "creadoPor" | "responsables" | "acceso" | "seguidores">, yo: ID | undefined | null): boolean {
  if (!yo) return false;
  return t.creadoPor === yo || t.responsables.includes(yo) || t.acceso.includes(yo) || t.seguidores.includes(yo);
}

/** ¿Es del proyecto? (miembro o su dueño) */
export function esDelProyecto(p: Pick<Proyecto, "duenoId" | "miembros"> | null | undefined, yo: ID | undefined | null): boolean {
  return !!yo && !!p && (p.duenoId === yo || (p.miembros ?? []).includes(yo));
}

export function veLaTarea(t: Tarea, yo: ID | undefined | null, esDueno: boolean, proyecto?: Pick<Proyecto, "duenoId" | "miembros"> | null): boolean {
  if (esDueno) return true;
  if (participaDe(t, yo)) return true;
  return !t.privada && esDelProyecto(proyecto, yo);
}

/** En palabras, quiénes la ven (para el detalle de la tarea). */
export function quienesLaVen(t: Pick<Tarea, "privada">, proyecto?: Pick<Proyecto, "duenoId" | "miembros" | "tipo"> | null): string {
  const delProyecto = !t.privada && proyecto && proyecto.tipo !== "personal" && ((proyecto.miembros ?? []).length > 0);
  return delProyecto
    ? "La ven quienes participan, los miembros del proyecto y los dueños"
    : "La ven sólo quienes participan (la creó, es responsable, tiene acceso o la sigue) y los dueños";
}

/* ---------- Objetivos: avance contra tiempo ---------- */

/** No marca 100 % mientras falte llegar; en «bajar» el avance es meta / actual. */
export function avancePct(actual: number | null, meta: number | null | undefined, sentido: "subir" | "bajar" = "subir"): number {
  if (!meta || meta <= 0) return 0;
  if (sentido === "bajar") {
    if (actual === null || !Number.isFinite(actual)) return 0;
    if (actual <= meta) return 100;
    return Math.min(99, Math.max(0, Math.round((meta / actual) * 100)));
  }
  const a = actual ?? 0;
  const r = Math.max(0, Math.round((a / meta) * 100));
  return a < meta ? Math.min(r, 99) : r;
}

export function periodoDe(o: Pick<Objetivo, "anio" | "trimestre" | "fecha">): { desde: string; hasta: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const desde = o.trimestre ? `${o.anio}-${pad((o.trimestre - 1) * 3 + 1)}-01` : `${o.anio}-01-01`;
  const finMes = o.trimestre ? o.trimestre * 3 : 12;
  const cierre = `${o.anio}-${pad(finMes)}-${pad(new Date(Date.UTC(o.anio, finMes, 0)).getUTCDate())}`;
  const hasta = o.fecha && o.fecha < cierre && o.fecha >= desde ? o.fecha.slice(0, 10) : cierre;
  return { desde, hasta };
}

export function tiempoTranscurridoPct(o: Pick<Objetivo, "anio" | "trimestre" | "fecha">, hoy: string): number {
  const { desde, hasta } = periodoDe(o);
  const total = (diasEntre(desde, hasta) ?? 0) + 1;
  const pasados = (diasEntre(desde, hoy) ?? 0) + 1;
  if (pasados <= 0) return 0;
  if (pasados >= total) return 100;
  return Math.round((pasados / total) * 100);
}

export type Semaforo = "on" | "off" | "done" | "sinmeta" | "sindato";
/** Orden: llegó > semáforo a mano > sin meta > sin dato > vencido > bajar sin llegar > avance contra tiempo (−5 de margen). */
export function estadoObjetivo(o: Objetivo, actual: number | null, hoy: string): Semaforo {
  const meta = o.meta ?? 0;
  const bajar = o.sentido === "bajar";
  const hay = actual !== null && Number.isFinite(actual);
  const llego = meta > 0 && hay && (bajar ? actual! <= meta : actual! >= meta);
  if (llego) return "done";
  if (o.semaforo) return o.semaforo;
  if (!(meta > 0)) return "sinmeta";
  if (!hay) return "sindato";
  const transcurrido = tiempoTranscurridoPct(o, hoy);
  if (transcurrido >= 100) return "off";
  if (bajar) return "off";
  return avancePct(actual, meta) - transcurrido >= -5 ? "on" : "off";
}
export const TEXTO_SEMAFORO: Record<Semaforo, string> = {
  on: "En camino", off: "Atrasado", done: "Cumplido", sinmeta: "Sin meta", sindato: "Sin dato",
};

export function formatearMeta(n: number | null | undefined, unidad: UnidadObjetivo): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "–";
  const entero = Number.isInteger(n);
  const min = unidad === "multiplo" ? 1 : 0;
  const max = unidad === "multiplo" ? 1 : entero ? 0 : unidad === "porcentaje" ? 1 : 2;
  const txt = n.toLocaleString("es-AR", { minimumFractionDigits: min, maximumFractionDigits: max });
  if (unidad === "moneda") return `US$ ${txt}`;
  if (unidad === "porcentaje") return `${txt}%`;
  if (unidad === "multiplo") return `${txt}×`;
  return txt;
}

/** Las recurrentes con regla fija no suman al avance de un objetivo (se repiten para siempre). */
export const sumaAlAvance = (t: Tarea) => !(t.tipo === "recurrente" && t.recurrencia && t.recurrencia.regla !== "personalizada");

/* ---------- Carga de cada persona (para repartir: lo que hacía el Gantt de Expansión) ---------- */

export interface CargaPersona {
  miembroId: ID;
  abiertas: number;
  atrasadas: number;
  paraHoy: number;
  bloqueadas: number;
  /** Horas estimadas de lo que vence esta semana y la que viene. */
  horasProximas: number;
  /** Completadas por semana, promedio de las últimas 4. */
  ritmoSemanal: number;
  /** Días promedio entre que se creó y se completó (últimas 4 semanas). */
  diasPorTarea: number | null;
}

export function cargaDe(miembroId: ID, tareas: readonly Tarea[], hoy: string): CargaPersona {
  const porId = new Map(tareas.map((t) => [t.id, t] as const));
  const mias = tareas.filter((t) => t.responsables.includes(miembroId) && !t.porAprobar);
  const abiertas = mias.filter((t) => !estaCerrada(t.estado));
  const hace28 = sumarDiasA(hoy, -28);
  const hechas = mias.filter((t) => estaCerrada(t.estado) && t.cerradaEn && t.cerradaEn.slice(0, 10) >= hace28);
  const duraciones = hechas.map((t) => diasEntre((t.creadoEn ?? t.cerradaEn ?? hoy).slice(0, 10), t.cerradaEn!)).filter((d): d is number => d !== null);
  const en14 = sumarDiasA(hoy, 14);
  return {
    miembroId,
    abiertas: abiertas.length,
    atrasadas: abiertas.filter((t) => estaAtrasada(t, hoy)).length,
    paraHoy: abiertas.filter((t) => t.fecha?.slice(0, 10) === hoy).length,
    bloqueadas: abiertas.filter((t) => bloqueos(t, porId).length > 0).length,
    horasProximas: abiertas.filter((t) => t.fecha && t.fecha.slice(0, 10) <= en14).reduce((s, t) => s + (t.estimacionHoras ?? 0), 0),
    ritmoSemanal: Math.round((hechas.length / 4) * 10) / 10,
    diasPorTarea: duraciones.length ? Math.round((duraciones.reduce((s, d) => s + Math.max(0, d), 0) / duraciones.length) * 10) / 10 : null,
  };
}

/* ---------- Plantillas: un proyecto con todas sus tareas fechadas ---------- */

export interface ArmadoDePlantilla { proyecto: Proyecto; tareas: Tarea[] }

/** Arma el proyecto y sus tareas desde el SOP. `fechaEvento` es el día del evento (el `dia` 0).
    El responsable de cada tarea: el miembro si es un id, o el primero activo con ese puesto. */
export function armarDesdePlantilla(
  plantilla: Plantilla, nombre: string, fechaEvento: string, slug: string,
  nuevoId: (prefijo: string) => string,
  resolverResponsable: (r: string) => ID | undefined,
  creadoPor: ID | undefined,
): ArmadoDePlantilla {
  const p = plantilla;
  const proyectoId = nuevoId("pry");
  const ids = new Map(plantilla.tareas.map((t) => [t.clave, nuevoId("tar")] as const));
  const dias = plantilla.tareas.map((t) => t.dia);
  const inicio = sumarDiasA(fechaEvento, Math.min(0, ...dias));
  const fin = sumarDiasA(fechaEvento, Math.max(0, ...plantilla.tareas.map((t) => t.dia + Math.max(1, t.duracion) - 1)));
  const proyecto: Proyecto = {
    id: proyectoId, slug, nombre, descripcion: p.descripcion, color: p.color, icono: "folder", tipo: "proyecto",
    areas: p.areas, plantillaId: p.id, inicio, fin, duenoId: creadoPor ?? null, miembros: [], estado: "activo", orden: Date.now(),
  };
  /* Los miembros del proyecto son todos los que tienen una tarea en él: así cada uno ve el proyecto entero
     (y no sólo lo suyo), sin abrirlo a todo el equipo. */
  const miembros = new Set<ID>(creadoPor ? [creadoPor] : []);
  for (const t of plantilla.tareas) {
    const resp = t.responsable ? resolverResponsable(t.responsable) : undefined;
    if (resp) miembros.add(resp);
  }
  proyecto.miembros = [...miembros];
  const tareas: Tarea[] = plantilla.tareas.map((t, i) => {
    const desde = sumarDiasA(fechaEvento, t.dia);
    const resp = t.responsable ? resolverResponsable(t.responsable) : undefined;
    return {
      id: ids.get(t.clave)!, proyectoId, areaId: t.area ?? null, madreId: t.madre ? ids.get(t.madre) ?? null : null,
      nombre: t.nombre, descripcion: t.descripcion ?? "", estado: "sin iniciar", prioridad: t.prioridad ?? "normal",
      tipo: "tarea", inicio: desde, fecha: sumarDiasA(desde, Math.max(1, t.duracion) - 1),
      responsables: resp ? [resp] : [], creadoPor: creadoPor ?? null, privada: false, acceso: [], seguidores: [], fijadas: {},
      bloqueadaPor: (t.dependeDe ?? []).map((c) => ids.get(c)).filter((x): x is ID => !!x),
      estimacionHoras: t.estimacionHoras ?? null, recurrencia: null, adjuntos: [], etiquetas: [], orden: i,
      origen: "plantilla", porAprobar: false,
    };
  });
  return { proyecto, tareas };
}

/** El slug de un nombre: «Webinar 15 de enero» → «webinar-15-de-enero». */
export function slugDe(nombre: string, usados: ReadonlySet<string>): string {
  const base = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "proyecto";
  let s = base, i = 2;
  while (usados.has(s)) s = `${base}-${i++}`;
  return s;
}

/** Una tarea nueva con lo mínimo; el resto lo completa quien la crea. */
export function tareaNueva(id: ID, proyectoId: ID, nombre: string, extra: Partial<Tarea> = {}): Tarea {
  return {
    id, proyectoId, nombre: nombre.trim(), descripcion: "", estado: "sin iniciar", prioridad: "low", tipo: "tarea",
    responsables: [], privada: false, acceso: [], seguidores: [], fijadas: {}, bloqueadaPor: [], adjuntos: [], etiquetas: [],
    orden: Date.now(), origen: "manual", porAprobar: false, ...extra,
  };
}

/** Busca sin tildes ni mayúsculas. */
export const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/* ---------- recurrencia (copiado de Blue OS lib/tareas/tipos.ts) ---------- */
export type Recurrencia = {
  regla: "diaria" | "semanal" | "mensual" | "anual" | "dias" | "personalizada";
  /** Cada cuántos períodos: «cada 3 semanas» es `semanal` con `cada: 3`. Sin él, 1. */
  cada?: number;
  /** Sólo `semanal`: qué días de la semana, de 1 (lunes) a 7 (domingo). Sin él, el mismo
      día de la semana que la fecha de la tarea. */
  dias_semana?: number[];
  /** Sólo `mensual`: el día que cae. `dia` (o nada) = el mismo número de día; `ultimo_dia` =
      el último del mes; `dia_semana` = «el primer lunes», «el último miércoles». */
  modo_mes?: "dia" | "ultimo_dia" | "dia_semana";
  /** Con `modo_mes: "dia_semana"`: qué semana (1 a 4, o -1 para la última)… */
  semana?: number;
  /** …y qué día de la semana, de 1 (lunes) a 7 (domingo). */
  dia_semana?: number;
  /** Para «Días después»: cuántos. */
  dias?: number;
  /** Texto libre de la «Personalizada» VIEJA. Ya no se ofrece: queda para leer las que
      ya estaban guardadas así. */
  detalle?: string;
  /** Ancla de la mensual y la anual: el día original (31 ene → 28 feb → 31 mar). La
      escribe SÓLO el servidor (`lib/tareas/recurrencia.ts`). */
  dia?: number;
};

/** Los atajos del menú «Se repite». Son reglas ENTERAS, no nombres: «Días hábiles» es una
    semanal de lunes a viernes, no una regla aparte que la base no entendería.
    ⚠️ «Días después» se sacó de la OFERTA el 22 sep (Marcos), pero la regla sigue
    existiendo en el tipo y en la cuenta: hay tareas que ya la tienen guardada y borrarla
    las dejaría sin próxima vuelta. Se deja de ofrecer, no de entender. */
export const ATAJOS_RECURRENCIA: { id: string; label: string; regla: Recurrencia }[] = [
  { id: "diaria", label: "Diaria", regla: { regla: "diaria" } },
  { id: "habiles", label: "Días hábiles", regla: { regla: "semanal", dias_semana: [1, 2, 3, 4, 5] } },
  { id: "semanal", label: "Semanal", regla: { regla: "semanal" } },
  { id: "mensual", label: "Mensual", regla: { regla: "mensual" } },
  { id: "anual", label: "Anual", regla: { regla: "anual" } },
];

export const DIAS_SEMANA_CORTO = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
export const DIAS_SEMANA_LARGO = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
export const NOMBRE_SEMANA: Record<number, string> = { 1: "primer", 2: "segundo", 3: "tercer", 4: "cuarto", [-1]: "último" };

/** ¿Es la misma regla? Sirve para marcar el atajo elegido: «Semanal» no es «Días hábiles». */
export function mismaRecurrencia(a: Recurrencia | null | undefined, b: Recurrencia | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const norm = (r: Recurrencia) => JSON.stringify({
    regla: r.regla, cada: r.cada && r.cada > 1 ? r.cada : 1,
    ds: r.regla === "semanal" ? [...(r.dias_semana ?? [])].sort() : [],
    mm: r.regla === "mensual" ? r.modo_mes ?? "dia" : "dia",
    s: r.modo_mes === "dia_semana" ? r.semana : null, dsm: r.modo_mes === "dia_semana" ? r.dia_semana : null,
    dias: r.regla === "dias" ? r.dias : null, det: r.regla === "personalizada" ? r.detalle ?? "" : "",
  });
  return norm(a) === norm(b);
}

/** «jue», «lun a vie», «lun, mié y vie». Los días seguidos (3 o más) se dicen como tramo. */
function listaDias(ds: number[]): string {
  const d = [...new Set(ds)].filter((x) => x >= 1 && x <= 7).sort((x, y) => x - y);
  if (d.length >= 3 && d[d.length - 1] - d[0] === d.length - 1) {
    return `${DIAS_SEMANA_CORTO[d[0] - 1]} a ${DIAS_SEMANA_CORTO[d[d.length - 1] - 1]}`;
  }
  const n = d.map((x) => DIAS_SEMANA_CORTO[x - 1]);
  return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
}

/** La regla dicha como la diría una persona: «Días hábiles», «Cada 3 semanas, los jue»,
    «Mensual, el último miércoles», «Cada 3 meses». */
export function textoRecurrencia(r: Recurrencia | null): string {
  if (!r) return "No se repite";
  const cada = r.cada && r.cada > 1 ? r.cada : 1;
  switch (r.regla) {
    case "dias": return `Cada ${r.dias ?? 0} días`;
    case "personalizada": return r.detalle?.trim() || "Personalizada";
    case "diaria": return cada === 1 ? "Diaria" : `Cada ${cada} días`;
    case "semanal": {
      const ds = r.dias_semana ?? [];
      if (cada === 1 && ds.length === 5 && [1, 2, 3, 4, 5].every((x) => ds.includes(x))) return "Días hábiles";
      const base = cada === 1 ? "Semanal" : `Cada ${cada} semanas`;
      return ds.length ? `${base}, ${listaDias(ds)}` : base;
    }
    case "mensual": {
      const base = cada === 1 ? "Mensual" : `Cada ${cada} meses`;
      if (r.modo_mes === "ultimo_dia") return `${base}, el último día`;
      if (r.modo_mes === "dia_semana" && r.semana && r.dia_semana) {
        return `${base}, el ${NOMBRE_SEMANA[r.semana] ?? ""} ${DIAS_SEMANA_LARGO[r.dia_semana - 1] ?? ""}`;
      }
      return base;
    }
    case "anual": return cada === 1 ? "Anual" : `Cada ${cada} años`;
    default: return "Se repite";
  }
}
