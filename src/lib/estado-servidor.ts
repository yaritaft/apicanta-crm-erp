/* El estado de la app armado en el servidor con la sesión de una persona: lo mismo que ve esa persona al entrar al ERP (RLS incluido:
   lo que no le toca, la base no se lo da). Se usa para que las cuentas que salen de afuera (Julieta en Slack) sean LAS de la app. */

import { createClient } from "@supabase/supabase-js";
import type { EstadoApp } from "./types";
import { estadoDesdeTablas, traerCostosWpp, traerGruposWpp, traerRegistrosPorWebinar, traerTabla } from "./estado-desde-tablas";
import { TABLAS, TABLAS_OPCIONALES, tablaFaltante } from "./tablas";

export class SinAcceso extends Error {}

export async function estadoConLaSesion(token: string): Promise<{ estado: EstadoApp; email: string }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, clave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !clave) throw new Error("Falta la configuración de Supabase.");
  const db = createClient(url, clave, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const quien = await db.auth.getUser(token);
  if (quien.error || !quien.data.user?.email) throw new SinAcceso("La sesión no es válida.");
  const permiso = await db.rpc("puede_entrar");
  if (!permiso.error && permiso.data === false) throw new SinAcceso("Esta persona no tiene acceso al ERP.");

  const [ajustesRes, ...resto] = await Promise.all([
    db.from("ajustes").select("*").eq("id", 1).maybeSingle(),
    ...TABLAS.map((t) => traerTabla(db, t)),
  ]);
  const porTabla: Record<string, unknown[]> = {};
  for (const [i, r] of resto.entries()) {
    if (r.error) {
      if (TABLAS_OPCIONALES.has(TABLAS[i]) && tablaFaltante(r.error)) { porTabla[TABLAS[i]] = []; continue; }
      throw new Error(`No pude leer ${TABLAS[i]}: ${r.error.message}`);
    }
    porTabla[TABLAS[i]] = r.data ?? [];
  }
  const { id: _id, ...ajustes } = (ajustesRes.data ?? {}) as Record<string, unknown>;
  void _id;
  const [gruposWpp, registrosPorWebinar, costosWpp] = await Promise.all([traerGruposWpp(db), traerRegistrosPorWebinar(db), traerCostosWpp(db)]);
  return { estado: estadoDesdeTablas(porTabla, ajustes, { gruposWpp, registrosPorWebinar, costosWpp }), email: quien.data.user.email };
}
