/* Los links para agendar las sesiones 1 a 1 (Liliana, 21/12: «que se pueda vincular en la ficha de cada alumno»). Salen en la
   ficha → Servicio → Bonos, con un botón para copiarlos y mandárselos al alumno.

   - Nahuel: Calendly de la organización de Yari. Lo que el alumno agenda ahí llega solo a la ficha (supabase/sesiones-1a1-y-avisos-
     de-resell.sql reconoce el evento «Sesión 1 a 1 (Nahuel)») y cuenta contra las sesiones del contrato.
   - Lili: página de citas de Google Calendar. Google no le avisa nada a la app: la sesión se anota a mano con «Anotar sesión con Lili». */

export interface LinkUnoAUno {
  con: string;
  url: string;
  /* Si lo que se agenda con este link llega solo a la ficha. */
  llegaSolo: boolean;
}

export const LINK_1A1_NAHUEL: LinkUnoAUno = { con: "Nahuel", url: "https://calendly.com/nahuel-apicanta/sesion-1-a-1-nahuel", llegaSolo: true };
export const LINK_1A1_LILI: LinkUnoAUno = { con: "Lili", url: "https://calendar.app.google/7wHjMxK47Qwj4zf9A", llegaSolo: false };
