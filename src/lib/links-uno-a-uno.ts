/* Los links para agendar las sesiones 1 a 1 (Liliana, 21/12: «que se pueda vincular en la ficha de cada alumno»). Salen en la
   ficha → Servicio → Bonos, con un botón para copiarlos y mandárselos al alumno.

   - Nahuel: Calendly de la organización de Yari. Lo que el alumno agenda ahí llega solo a la ficha (supabase/sesiones-1a1-y-avisos-
     de-resell.sql reconoce el evento «Sesión 1 a 1 (Nahuel)») y cuenta contra las sesiones del contrato.
   - Lili: página de citas de Google Calendar. Su calendario está conectado («Conectar mi calendario»): la pasada de Google lo
     trae cada 15 minutos y supabase/sesiones-1a1-de-google.sql anota el 1 a 1 en la ficha (21/12). */

export interface LinkUnoAUno {
  con: string;
  url: string;
  /* Si lo que se agenda con este link llega solo a la ficha. */
  llegaSolo: boolean;
}

export const LINK_1A1_NAHUEL: LinkUnoAUno = { con: "Nahuel", url: "https://calendly.com/nahuel-apicanta/sesion-1-a-1-nahuel", llegaSolo: true };
export const LINK_1A1_LILI: LinkUnoAUno = { con: "Lili", url: "https://calendar.app.google/7wHjMxK47Qwj4zf9A", llegaSolo: true };

/** De dónde llegó una sesión 1 a 1 que se anotó sola: Calendly o el Google Calendar de Lili ('gcal:…'). Sin sesionId, se anotó a mano. */
export function origenDeSesion(sesionId?: string | null): "Calendly" | "Google Calendar" | null {
  if (!sesionId) return null;
  return sesionId.startsWith("gcal:") ? "Google Calendar" : "Calendly";
}
