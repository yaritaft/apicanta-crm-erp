import type { ID } from "./types";

/* ==================================================================
   Los avisos de cada persona del equipo: la campanita de arriba, como
   en Blue OS (Juan Cruz, 23/10). «X te mencionó» en el chat de una ficha,
   el tope de PandaDoc y «X pidió acceso a…» (26/10). Los crea la base
   (supabase/avisos.sql, disparador de `comentarios`; supabase/pedir-acceso.sql)
   o el servidor; la app los lee, los muestra y los marca leídos. Cada
   uno ve sólo los suyos (RLS por mail).
   ================================================================== */

export interface Aviso {
  id: ID;
  /* El mail de quien lo recibe, en minúsculas. */
  para: string;
  tipo: "mencion" | "pandadoc" | "acceso" | string;
  titulo: string;
  /* El mensaje (hasta 400 caracteres). */
  cuerpo: string | null;
  de: string | null;
  deEmail: string | null;
  /* La persona de la ficha: la clave del chat (lib/persona.ts → clave). */
  contactoId: ID | null;
  /* Su nombre, para decir de qué ficha es. */
  persona: string | null;
  comentarioId: ID | null;
  /* Proyectos y tareas: el aviso de una tarea (asignada, comentada, @mención) lleva a ella. Opcional: los avisos de antes no lo traen. */
  tareaId?: ID | null;
  leidoEn: string | null;
  creadoEn: string;
}

export const AVISOS_A_MOSTRAR = 50;

/* Finanzas le avisa al director que hay ventas y agendas sin origen (Aldana, 31/10). El mes va en el id: de ahí sale a qué mes lleva el aviso, y
   con el día y el mail no se manda dos veces lo mismo el mismo día. */
export const TIPO_AVISO_ORIGEN = "origen";
export const prefijoAvisoOrigen = (mes: string) => `avi_ori_${mes}_`;
export const idDeAvisoOrigen = (mes: string, dia: string, para: string) => `${prefijoAvisoOrigen(mes)}${dia}_${para.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
export const mesDeAvisoOrigen = (id: string): string | null => /^avi_ori_(\d{4}-\d{2})_/.exec(id)?.[1] ?? null;

export const sinLeer = (avisos: readonly Aviso[]): number => avisos.filter((a) => !a.leidoEn).length;

/** «recién», «hace 5 min», «hace 3 h», «ayer», «hace 4 días»: lo que lleva el aviso a la derecha. */
export function hace(iso: string, ahora: number = Date.now()): string {
  const min = Math.floor((ahora - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(min) || min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

/** El renglón de abajo del título: de qué ficha es. */
/** La solapa de la ficha (vista Servicio) que abre cada aviso: el contrato, los accesos del outboarding (también el resell que
    termina en Outboarding: si es alumno viejo, se sacan a mano), la llamada cerrada en Testimonio y la sesión 1 a 1 en Bonos. */
/** Los avisos de la agenda de resells que no son el cierre: cancelada, reprogramada o borrada (Lili, 16/12). */
export const TIPOS_AVISO_AGENDA_RESELL: readonly string[] = ["resell-cancelado", "resell-reprogramado", "resell-borrado"];

export function hojaDelAviso(tipo: string): "contrato" | "accesos" | "testimonio" | "bonos" | "seguimiento" | undefined {
  /* Una venta nueva (supabase/avisos-de-ventas.sql): donde Lili marca la bienvenida. */
  if (tipo === "venta-nueva") return "seguimiento";
  /* Pagó lo que le faltaba a su reserva (supabase/reserva-completada-avisa-30-11.sql): ahí se marca la bienvenida al programa. */
  if (tipo === "reserva-completada") return "seguimiento";
  if (tipo === "contrato" || tipo === "roadmap") return "contrato";
  /* Pagó estando afuera, o ya se le reanudaron los accesos (lib/reanudar-accesos.ts): donde está «Reanudar accesos» y el mensaje. */
  if (tipo === "outboarding" || tipo === "resell-outboarding" || tipo === "reanudar") return "accesos";
  if (tipo === "resell-cerrado") return "testimonio";
  if (tipo === "sesion-1a1") return "bonos";
  /* Su llamada de resell se canceló, se reprogramó o se borró (supabase/resells-avisos-cancelacion-16-12.sql): ahí se ve el Follow Up y
     se gestiona la baja si desistió. */
  if (TIPOS_AVISO_AGENDA_RESELL.includes(tipo)) return "seguimiento";
  return undefined;
}

export const dondeEs = (a: Pick<Aviso, "persona"> & Partial<Pick<Aviso, "tipo">>): string =>
  a.persona ? `En la ficha de ${a.persona}` : a.tipo === "pandadoc" ? "Contratos de PandaDoc" : a.tipo === "acceso" ? "Pedido de acceso · se resuelve en Equipo"
    : a.tipo === TIPO_AVISO_ORIGEN ? "Conciliar el origen · se resuelve en tu panel"
    : a.tipo === "testimonio-pendiente" ? "Testimonio sin completar · se resuelve en tu panel"
    : a.tipo === "setter-sin-persona" ? "Tus agendas · se resuelve en tu panel"
    : a.tipo === "resell-pendiente" ? "Llamada de resell sin cerrar · se resuelve en tu panel"
    : a.tipo === "salida-banco" ? "Bank of America · contestá qué fue"
    : a.tipo === "wisboo" ? "Alumnos · Wisboo"
    : a.tipo === "whatsapp-lector" ? "Ajustes · WhatsApp"
    : a.tipo === "reporte-semanal" ? "Formularios de alumnos" : a.tipo === "fathom" ? "Grabaciones de Fathom" : a.tipo === "meta" ? "Ajustes · Formularios de Meta" : a.tipo === "calendly" ? "Formulario de agenda (Calendly)" : "En el chat de una ficha";

/** Un aviso nuevo en la lista: arriba, sin repetir (llega por Realtime y también al volver a leer). */
export function sumarAviso(lista: readonly Aviso[], nuevo: Aviso, tope = AVISOS_A_MOSTRAR): Aviso[] {
  const sin = lista.filter((a) => a.id !== nuevo.id);
  return [nuevo, ...sin].sort((x, y) => y.creadoEn.localeCompare(x.creadoEn)).slice(0, tope);
}

/** Leído en la lista que se ve, antes de que conteste la base (si falla, la próxima lectura lo corrige). */
export function marcarEnLista(lista: readonly Aviso[], cuales: (a: Aviso) => boolean, cuando: string): Aviso[] {
  return lista.map((a) => (!a.leidoEn && cuales(a) ? { ...a, leidoEn: cuando } : a));
}

/* ---------- El aviso entre partes de la app ----------
   El chat de una ficha apaga los avisos de esa ficha al leerse (como en Blue OS: leer el chat lo apaga en los dos
   lados). La campanita escucha y vuelve a leer. */
type Oyente = () => void;
const oyentes = new Set<Oyente>();
export function avisarCambioDeAvisos(): void {
  for (const fn of oyentes) { try { fn(); } catch { /* un oyente roto no tumba a los otros */ } }
}
export function alCambiarAvisos(fn: Oyente): () => void {
  oyentes.add(fn);
  return () => { oyentes.delete(fn); };
}
