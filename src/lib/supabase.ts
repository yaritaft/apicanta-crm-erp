"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/* Si las dos variables estan, la app usa la nube y pide login.
   Si no, sigue andando contra el navegador, sin login. */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const clave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const hayNube: boolean = Boolean(url && clave);

export const nube: SupabaseClient | null = hayNube
  ? createClient(url as string, clave as string, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        /* El magic link vuelve con la sesion en el hash de la URL. */
        detectSessionInUrl: true,
        flowType: "pkce",
      },
    })
  : null;

/* La lista de tablas vive en tablas.ts (sin "use client"): la usa también el servidor (lib/estado-servidor.ts). */
export { TABLAS, TABLAS_OPCIONALES, TABLAS_DE_DUENOS, tablaFaltante, type Tabla } from "./tablas";
