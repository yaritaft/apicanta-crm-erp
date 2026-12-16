/* Los estados de un resell, sin dependencias: los usan la agenda de resells (lib/clientes-cs.ts) y el estado de cada llamada en toda la app
   (lib/estados.ts). Aparte para que no se importen en círculo. */

/** Los estados de un resell: se eligen varios, y se guardan en un texto separado por comas. */
export const estadosDeResell = (texto: string | null | undefined): string[] =>
  [...new Set(String(texto ?? "").split(",").map((x) => x.trim()).filter(Boolean))];

/* Los estados con los que un resell queda resuelto: renueva (con o sin upgrade), no renueva, pasa a outboarding, sigue vigente o no se
   presentó (la llamada no se hizo: no hay nada más que cargar; si vuelve a agendar, entra otra). «2da Agenda», «Seguimiento» y «No responde»
   lo dejan abierto: todavía falta una llamada o una respuesta.
   La base usa LA MISMA lista (supabase/resell-cierre-unico.sql, estados_que_cierran_resell) y una prueba verifica que sean iguales
   (pruebas-estres/sql/sql-resell-cierre.test.ts): antes estaba copiada a mano en cada función. */
export const RESELL_RESUELTO = ["upgrade a hackear ia", "no quiere renovar", "outbording", "outboarding", "garantia extendida", "alumno vigente", "renueva", "no renueva", "no se presento"] as const;
const sinTildesResell = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export const resellResuelto = (estado: string | null | undefined): boolean =>
  estadosDeResell(estado).some((x) => (RESELL_RESUELTO as readonly string[]).includes(sinTildesResell(x)));

/** «No se presentó» (Lili, 20/11): la llamada no se hizo. La cierra entera, también la parte del testimonio (no se pudo grabar): si era de
    testimonio, la base devuelve su testimonio a «Pendiente de agendar» (supabase/resell-cierre-unico.sql). */
export const ESTADO_NO_SE_PRESENTO = "No se presentó";
export const resellNoSePresento = (estado: string | null | undefined): boolean =>
  estadosDeResell(estado).some((x) => sinTildesResell(x) === "no se presento");

/** El estado sin «No se presentó» (16/12, Manuela Sanchez): al reprogramar, la llamada nueva no hereda el no-show de la que no se
    hizo. La base usa la misma regla al unir agendas (supabase/resells-avisos-cancelacion-16-12.sql, estado_resell_sin_no_show). */
export const sinNoSePresento = (estado: string | null | undefined): string =>
  estadosDeResell(estado).filter((x) => sinTildesResell(x) !== "no se presento").join(", ");
