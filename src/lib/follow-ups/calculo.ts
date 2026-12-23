/* ==================================================================
   Las cuentas de los follow ups (22/12): qué llamadas llevan seguimiento,
   en qué situación arrancan, qué día y a qué hora cae cada paso y cuándo
   un plan se cierra solo. Lógica pura, probada en pruebas/follow-ups-*.
   Corre igual en la app y en el VPS de Julieta.

   Las horas se hacen a mano en UTC−3 (Argentina no cambia la hora): así
   dan lo mismo en el navegador, en Vercel y en el VPS.
   ================================================================== */

import { situacionDe, verboCanal, type Canal, type Criterio } from "./criterio";

export interface Contexto {
  /* Lo que más lo mueve, con su imagen concreta: a esto vuelven todos los mensajes. Vacío: no lo contó o no hay grabación. */
  ancla?: string | null;
  dolor?: string | null; deseo?: string | null; freno?: string | null;
  /* Lo que dijo, textual, y el minuto de la grabación. */
  frase?: string | null; minuto?: string | null;
  decide?: string | null; pactado?: string | null; programa?: string | null;
  /* El día pactado (aaaa-mm-dd) y algo para no decir (una situación delicada que contó). */
  pactadoEl?: string | null; cuidado?: string | null;
}
/* Cuántas veces prueba Julieta antes de dejar los mensajes de siempre. */
export const MAX_INTENTOS = 3;
export const noSePudoEscribir = (p: Pick<Plan, "error" | "intentos">) => Boolean(p.error) && (p.intentos ?? 0) >= MAX_INTENTOS;
export type EstadoPlan = "activo" | "pausado" | "cerrado";
export type EstadoToque = "pendiente" | "hecho" | "salteado";

export interface Toque {
  id: string; planId: string; orden: number; venceEn: string; canal: Canal; objetivo: string; mensaje: string;
  mensajeOriginal?: string | null; porque?: string | null; estado: EstadoToque; hechoEn?: string | null;
  respondio?: boolean | null; respuesta?: string | null; eventoId?: string | null; eventoDe?: string | null; eventoHuella?: string | null;
}
export interface Plan {
  id: string; sesionId: string; closer: string | null; nombre: string | null; situacion: string; situacionPor?: string | null;
  contexto: Contexto; estado: EstadoPlan; motivo?: string | null; pedido?: "escribir" | "reescribir" | null; notaPedido?: string | null;
  escritoCon?: string | null; enCalendario: boolean; error?: string | null; intentos?: number; creadoEn: string; actualizadoEn?: string;
}

export interface LlamadaFu {
  id: string; inicia: string; duracionMin?: number | null; anfitrion?: string | null; estado?: string | null; estadoLlamada?: string | null;
  objecion?: string | null; cierreEstimado?: string | null; leadId?: string | null; contactoId?: string | null; canceladaEn?: string | null;
}

export const DIA = 86_400_000;
const HORA = 3_600_000;
const AR = 3 * HORA;
export const plano = (s?: string | null) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/* ---------- qué llamadas ---------- */

/* Los estados de llamada que dejan algo para seguir. «Inasistió» no: ésos los recontacta el setter. */
const SE_SIGUE = /^(seguimiento|reserva|dejo de contestar|califica downsell|llamada interrumpida)/;
export const llevaSeguimiento = (estadoLlamada?: string | null) => SE_SIGUE.test(plano(estadoLlamada));
const COMPRO = /^compra/;
export const esEstadoDeCompra = (estadoLlamada?: string | null) => COMPRO.test(plano(estadoLlamada));
const NO_VA = /^(no calificado|lead descartado|devolucion)/;

/** En qué situación arranca, con lo que cargó el closer. Julieta la corrige si la llamada dice otra cosa. */
export function situacionInicial(s: Pick<LlamadaFu, "estadoLlamada" | "objecion">): string {
  const e = plano(s.estadoLlamada), o = plano(s.objecion);
  if (e.startsWith("reserva")) return "reserva";
  if (e.startsWith("llamada interrumpida")) return "cortada";
  if (e.startsWith("dejo de contestar") || /fantasma|no respondio/.test(o)) return "fantasma";
  if (/esposa|no decide/.test(o)) return "decisor";
  if (e.startsWith("seguimiento de pago") || e.startsWith("califica downsell") || /dinero|escasez|downsell/.test(o)) return "plata";
  return "pensarlo";
}

/* ---------- cuándo cae cada paso ---------- */

/** «aaaa-mm-dd» en Argentina. */
export const diaAR = (ms: number) => new Date(ms - AR).toISOString().slice(0, 10);
export const horaAR = (ms: number) => new Date(ms - AR).toISOString().slice(11, 16);
/** El instante de ese día a esa hora de Argentina. */
export const instanteAR = (dia: string, hora: number, minuto = 0) => Date.parse(`${dia}T00:00:00.000Z`) + AR + hora * HORA + minuto * 60_000;
export const sumarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00.000Z`) + n * DIA).toISOString().slice(0, 10);
/* Los días en que no se le escribe a nadie: los domingos y las fiestas (Nochebuena, Navidad, fin de año y Año Nuevo). */
const FIESTAS = new Set(["12-24", "12-25", "12-31", "01-01"]);
export const noSeEscribe = (dia: string) => new Date(`${dia}T12:00:00.000Z`).getUTCDay() === 0 || FIESTAS.has(dia.slice(5));
export const diaParaEscribir = (dia: string) => { let d = dia; while (noSeEscribe(d)) d = sumarDias(d, 1); return d; };
const DIA_ISO = /^\d{4}-\d{2}-\d{2}/;

/**
 * Las fechas de los pasos de una situación.
 * - El del mismo día va dos horas después de terminar la llamada; si a esa hora ya es tarde, a la mañana siguiente.
 * - Los demás, a la mañana y a la tarde alternados, para no escribir siempre a la misma hora. Nunca un domingo ni una fiesta.
 * - Un plan armado tarde arranca hoy: no nace con pasos vencidos.
 * - Con una fecha pactada, los pasos atados a ella se acomodan; siempre quedan en orden y en días distintos.
 */
export function fechasDePasos(c: Criterio, situacion: string, s: Pick<LlamadaFu, "inicia" | "duracionMin" | "cierreEstimado">, ahora: number): string[] {
  const pasos = situacionDe(c, situacion).pasos;
  const fin = Date.parse(s.inicia) + (s.duracionMin || 45) * 60_000;
  const primero = Math.max(fin + 2 * HORA, ahora);
  const tarde = instanteAR(diaAR(primero), c.horaHasta) - 30 * 60_000;
  const temprano = instanteAR(diaAR(primero), c.horaDesde);
  let arranque = primero > tarde ? instanteAR(sumarDias(diaAR(primero), 1), c.horaDesde, 30) : Math.max(primero, temprano + 30 * 60_000);
  if (noSeEscribe(diaAR(arranque))) arranque = instanteAR(diaParaEscribir(diaAR(arranque)), c.horaDesde, 30);
  const base = diaAR(arranque);
  const pactada = DIA_ISO.test(s.cierreEstimado ?? "") ? s.cierreEstimado!.slice(0, 10) : null;
  const sirve = pactada && pactada > base ? pactada : null;
  const fechas: string[] = [];
  let anterior = "";
  pasos.forEach((p, i) => {
    let dia = sirve && p.pactada !== undefined ? sumarDias(sirve, p.pactada) : sumarDias(base, p.dia);
    if (dia < base) dia = base;
    if (anterior && dia <= anterior) dia = sumarDias(anterior, 1);
    dia = diaParaEscribir(dia);
    const enHora = i % 2 ? instanteAR(dia, Math.min(18, c.horaHasta - 1)) : instanteAR(dia, Math.max(10, c.horaDesde), 30);
    fechas.push(new Date(dia === base && !anterior ? redondear(arranque) : enHora).toISOString());
    anterior = dia;
  });
  return fechas;
}
const redondear = (ms: number) => Math.ceil(ms / (15 * 60_000)) * 15 * 60_000;

/* ---------- armar el plan ---------- */

export const primerNombre = (nombre?: string | null) => {
  const n = (nombre ?? "").trim().split(/\s+/)[0] ?? "";
  return n ? n[0].toUpperCase() + n.slice(1).toLowerCase() : "";
};
export function conNombre(base: string, nombre?: string | null): string {
  const n = primerNombre(nombre);
  if (n) return base.replaceAll("{nombre}", n);
  const t = base.replace(/\{nombre\},?\s*/g, "").trim();
  return t.replace(/^([¿¡]?)(\p{L})/u, (_, s: string, l: string) => s + l.toUpperCase());
}

/** Los pasos de una situación, con el mensaje base: es lo que hay hasta que Julieta lo escriba para esa persona. */
export function pasosNuevos(c: Criterio, situacion: string, s: LlamadaFu, nombre: string | null, ahora: number, desdeOrden = 0): Toque[] {
  const fechas = fechasDePasos(c, situacion, s, ahora);
  return situacionDe(c, situacion).pasos.map((p, i) => ({
    id: `${s.id}:${desdeOrden + i + 1}:${ahora.toString(36)}`, planId: s.id, orden: desdeOrden + i + 1, venceEn: fechas[i], canal: p.canal,
    objetivo: p.objetivo, mensaje: conNombre(p.base, nombre), mensajeOriginal: null, porque: null, estado: "pendiente",
  }));
}
export function planNuevo(c: Criterio, s: LlamadaFu, nombre: string | null, ahora: number): { plan: Plan; toques: Toque[] } {
  const situacion = situacionInicial(s);
  return {
    plan: {
      id: s.id, sesionId: s.id, closer: s.anfitrion ?? null, nombre, situacion, contexto: {}, estado: "activo", pedido: "escribir",
      enCalendario: false, creadoEn: new Date(ahora).toISOString(),
    },
    toques: pasosNuevos(c, situacion, s, nombre, ahora),
  };
}

/* ---------- cuándo se cierra solo ---------- */

export interface VentaFu { sesionId?: string | null; estado?: string | null; reservaAbierta?: boolean }
/** ¿De esta venta sólo se pagó la reserva? (la misma cuenta que reservaSinCompletar, sin el precio de lista). */
export const reservaAbierta = (cuotas: readonly { esReserva?: boolean | null; estado?: string | null }[]) =>
  cuotas.some((c) => c.esReserva && c.estado === "pagada") && !cuotas.some((c) => !c.esReserva && c.estado === "pagada");

/** Si ya no hay nada que seguir, por qué. Mira el estado que tiene hoy la llamada, su venta y si la persona tuvo otra después. */
export function motivoDeCierre(s: LlamadaFu | undefined, o: { ventas: readonly VentaFu[]; otras: readonly LlamadaFu[] }): string | null {
  if (!s) return null;
  if (esEstadoDeCompra(s.estadoLlamada)) return "Compró";
  if (NO_VA.test(plano(s.estadoLlamada))) return `Quedó como ${s.estadoLlamada}`;
  const suyas = o.ventas.filter((v) => v.sesionId === s.id);
  const vivas = suyas.filter((v) => !/cancel|reembols/.test(plano(v.estado)));
  if (plano(s.estadoLlamada).startsWith("reserva")) {
    /* La reserva ya tiene su venta: se cierra cuando paga lo que falta o cuando se da de baja. */
    if (vivas.some((v) => v.reservaAbierta === false)) return "Completó el pago";
    if (suyas.length && !vivas.length) return "Se dio de baja la reserva";
  } else if (vivas.length) return "Compró";
  const persona = (x: LlamadaFu) => Boolean((s.contactoId && x.contactoId === s.contactoId) || (s.leadId && x.leadId === s.leadId));
  const otra = o.otras.find((x) => x.id !== s.id && Date.parse(x.inicia) > Date.parse(s.inicia) && x.estado !== "cancelada" && !x.canceladaEn && persona(x));
  if (otra) return esEstadoDeCompra(otra.estadoLlamada) ? "Compró en otra llamada" : "Tuvo o tiene otra llamada";
  return null;
}

/** ¿Hace falta un plan para esta llamada? Hecha hace pocos días, con un estado que se sigue y sin nada que ya la haya cerrado. */
export function faltaPlan(s: LlamadaFu, o: Parameters<typeof motivoDeCierre>[1] & { ahora: number; dias?: number }): boolean {
  const t = Date.parse(s.inicia);
  if (!Number.isFinite(t) || t > o.ahora || o.ahora - t > (o.dias ?? 14) * DIA) return false;
  if (s.estado === "cancelada" || !llevaSeguimiento(s.estadoLlamada)) return false;
  return motivoDeCierre(s, o) === null;
}

/* ---------- lo de hoy ---------- */

export type Cuando = "vencido" | "hoy" | "proximo";
export function cuandoEs(t: Pick<Toque, "venceEn">, ahora: number): Cuando {
  const d = diaAR(Date.parse(t.venceEn)), hoy = diaAR(ahora);
  return d < hoy ? "vencido" : d === hoy ? "hoy" : "proximo";
}
export const pendientes = (ts: readonly Toque[]) => ts.filter((t) => t.estado === "pendiente").sort((a, b) => a.venceEn.localeCompare(b.venceEn));
/** El paso que toca de cada plan: sólo el primero sin hacer. A quien se le atrasaron tres, se le escribe una vez. */
export const elQueToca = (ts: readonly Toque[]): Toque | undefined => pendientes(ts)[0];

/** Hecho tarde: los que siguen se corren lo mismo, para no mandarle dos el mismo día. */
export function correrSiguientes(ts: readonly Toque[], hecho: Pick<Toque, "id" | "venceEn">, ahora: number): { id: string; venceEn: string }[] {
  const atraso = Math.round((Date.parse(`${diaAR(ahora)}T00:00:00Z`) - Date.parse(`${diaAR(Date.parse(hecho.venceEn))}T00:00:00Z`)) / DIA);
  if (atraso <= 0) return [];
  let ultimo = diaAR(ahora);
  return pendientes(ts).filter((t) => t.id !== hecho.id).map((t) => {
    let ms = Date.parse(t.venceEn) + atraso * DIA;
    /* Ni un domingo o una fiesta ni el mismo día que el anterior (al saltear un domingo se juntaba con el del lunes). */
    while (noSeEscribe(diaAR(ms)) || diaAR(ms) <= ultimo) ms += DIA;
    ultimo = diaAR(ms);
    return { id: t.id, venceEn: new Date(ms).toISOString() };
  });
}

/** ¿El closer ya lo tocó a mano? Entonces Julieta no se lo pisa, salvo que él pida reescribirlo. */
export const corregidoAMano = (t: Pick<Toque, "mensaje" | "mensajeOriginal">) => Boolean(t.mensajeOriginal && t.mensajeOriginal !== t.mensaje);

export const tituloToque = (t: Pick<Toque, "canal">, nombre?: string | null) => `${verboCanal(t.canal)} ${nombre?.trim() || "el prospecto"}`;
