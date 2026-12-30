import type { SeguimientoAlumno } from "./types";
import type { SituacionAlumno } from "./situacion-alumno";

/* ==================================================================
   El «Estado del contrato» de un alumno (Liliana, 11/12): en qué está su
   contrato hoy, entre «Estado del alumno» y «Contacto inicial» en la ficha y
   en «Se les termina el contrato» de Mi panel.

     · Vigente              hasta el fin del programa (sale solo de las fechas:
                            el inicio que dejan los accesos, la duración y las pausas).
     · Garantía extendida   ya venció, pero sigue activo y cumple la garantía: conserva los accesos.
     · En seguimiento para agendar llamada   ya venció y está pendiente la llamada de resell o de testimonio.
     · Finalizado           se marcó el outboarding (o quedó de baja / egresado).

   Sólo los dos del medio se eligen a mano, y sólo cuando el contrato ya venció:
   «Vigente» y «Finalizado» no se guardan porque salen de datos que ya existen
   (si se guardaran, quedarían viejos el día que alguien renueva o hace el
   outboarding). Un vencido al que nadie le eligió nada queda «Vencido: sin definir».

   Lo elegido vale para el fin de contrato en que se eligió (`vigenciaDelEgreso`):
   si renueva, vuelve a «Vigente»; y si el contrato nuevo vence, arranca sin definir
   en vez de arrastrar lo del ciclo anterior.
   ================================================================== */

export const GARANTIA_EXTENDIDA = "Garantía extendida";
export const SEGUIMIENTO_PARA_LLAMADA = "En seguimiento para agendar llamada";
/** Lo que se elige a mano para un contrato vencido. */
export const VIGENCIAS_A_MANO = [GARANTIA_EXTENDIDA, SEGUIMIENTO_PARA_LLAMADA] as const;
export type VigenciaAMano = (typeof VIGENCIAS_A_MANO)[number];

export type IdEstadoContrato = "vigente" | "garantia" | "seguimiento" | "vencido" | "finalizado" | "reserva" | "sinFecha";

export interface EstadoDelContrato {
  id: IdEstadoContrato;
  /* Cómo se lee en la ficha y en las tablas: «Vigente», «Garantía extendida», «Vencido: sin definir»… */
  texto: string;
  /* El fin del contrato (el de «Vence»), para «Vigente hasta…» y «Venció el…». */
  hasta: string | null;
  /* ¿Se puede elegir a mano? Sólo con el contrato vencido y el alumno todavía adentro. */
  aMano: boolean;
}

export const TEXTO_ESTADO_CONTRATO: Record<IdEstadoContrato, string> = {
  vigente: "Vigente",
  garantia: GARANTIA_EXTENDIDA,
  seguimiento: SEGUIMIENTO_PARA_LLAMADA,
  vencido: "Vencido: sin definir",
  finalizado: "Finalizado",
  reserva: "Reserva: todavía no arranca",
  sinFecha: "Sin fecha de fin",
};

/** Los vencidos, en el orden en que se reparten en Mi panel. */
export const VENCIDOS_POR_ESTADO: readonly IdEstadoContrato[] = ["garantia", "seguimiento", "vencido"];

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Lo elegido a mano, reconocido sin mirar mayúsculas ni tildes (o null si no es una de las dos). */
export function vigenciaAMano(x: unknown): VigenciaAMano | null {
  const t = typeof x === "string" ? sinTildes(x) : "";
  if (!t) return null;
  if (t.startsWith("garantia")) return GARANTIA_EXTENDIDA;
  if (t.includes("seguimiento") || t.includes("agendar")) return SEGUIMIENTO_PARA_LLAMADA;
  return null;
}

export interface DatosDelContrato {
  /* La situación de verdad (lib/situacion-alumno.ts): baja (outboarding, venta caída) y egresado cerraron el contrato. */
  situacion: SituacionAlumno;
  /* El fin del contrato: el mismo «Vence» de Clientes y la ficha (con pausas y renovaciones). */
  egreso: string | null;
  seg: Pick<SeguimientoAlumno, "vigenciaContrato" | "vigenciaDelEgreso"> | null | undefined;
}

/** El estado del contrato de un alumno hoy. Una sola regla: la usan la ficha, Clientes, la cartera y Mi panel. */
export function estadoDelContrato({ situacion, egreso, seg }: DatosDelContrato, hoy: string): EstadoDelContrato {
  const es = (id: IdEstadoContrato, aMano = false): EstadoDelContrato => ({ id, texto: TEXTO_ESTADO_CONTRATO[id], hasta: egreso, aMano });
  if (situacion === "baja" || situacion === "graduado" || situacion === "equipo") return es("finalizado");
  if (situacion === "reserva") return es("reserva");
  if (!egreso) return es("sinFecha");
  if (egreso >= hoy) return es("vigente");
  /* Vencido: lo que se eligió para ESTE fin de contrato. */
  const elegido = seg && seg.vigenciaDelEgreso === egreso ? vigenciaAMano(seg.vigenciaContrato) : null;
  if (elegido === GARANTIA_EXTENDIDA) return es("garantia", true);
  if (elegido === SEGUIMIENTO_PARA_LLAMADA) return es("seguimiento", true);
  return es("vencido", true);
}

/** Lo que se guarda al elegir (o limpiar, con null) el estado de un contrato vencido. */
export function eleccionDeVigencia(valor: VigenciaAMano | null, egreso: string | null): Pick<SeguimientoAlumno, "vigenciaContrato" | "vigenciaDelEgreso"> {
  return valor ? { vigenciaContrato: valor, vigenciaDelEgreso: egreso } : { vigenciaContrato: "", vigenciaDelEgreso: null };
}
