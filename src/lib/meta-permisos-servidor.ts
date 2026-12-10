import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { GRAPH } from "./meta";
import { APP_APICANTA, armarDiagnostico, avisosDeMeta, type DebugToken, type DiagnosticoMeta } from "./meta-permisos";
import { diaDeNegocio } from "./dia-negocio";

/* ==================================================================
   La revisión del token de Meta contra Meta (ver lib/meta-permisos.ts).

   /debug_token se pide con el mismo token: no hace falta el App Secret,
   y así funciona aunque falte META_APP_SECRET. Son dos pedidos livianos
   (el token y sus páginas): no gastan la cuota de los anuncios.
   ================================================================== */

export const appEsperada = () => process.env.META_APP_ID?.trim() || APP_APICANTA;

async function pedirJson<T>(u: URL): Promise<T> {
  const r = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  return (await r.json().catch(() => ({}))) as T;
}

/** Le pregunta a Meta qué es el token, qué permisos tiene y qué páginas ve. */
export async function diagnosticarMeta(token: string): Promise<DiagnosticoMeta> {
  let debug: DebugToken | null = null;
  try {
    const u = new URL(`${GRAPH}/debug_token`);
    u.searchParams.set("input_token", token);
    u.searchParams.set("access_token", token);
    const j = await pedirJson<{ data?: DebugToken; error?: { message?: string } }>(u);
    debug = j.data ?? { is_valid: false, error: j.error };
  } catch (err) {
    debug = { is_valid: false, error: { message: `No se pudo preguntar a Meta: ${err instanceof Error ? err.message : String(err)}` } };
  }

  const paginas: string[] = [];
  let errorPaginas: string | undefined;
  if (debug?.is_valid) {
    try {
      const u = new URL(`${GRAPH}/me/accounts`);
      u.searchParams.set("fields", "name");
      u.searchParams.set("limit", "100");
      u.searchParams.set("access_token", token);
      const j = await pedirJson<{ data?: { name: string }[]; error?: { message?: string } }>(u);
      if (j.error) errorPaginas = j.error.message;
      for (const p of j.data ?? []) paginas.push(p.name);
    } catch (err) {
      errorPaginas = err instanceof Error ? err.message : String(err);
    }
  }
  return armarDiagnostico(debug, paginas, appEsperada(), new Date(), errorPaginas);
}

const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 10);

/** Si al token le falta algo, avisa a los dueños por la campanita (uno por día). Nunca rompe a quien lo llama. */
export async function avisarSiFaltaMeta(db: SupabaseClient, dx: DiagnosticoMeta, ahora = Date.now()): Promise<number> {
  if (dx.ok) return 0;
  try {
    const dia = diaDeNegocio(new Date(ahora).toISOString()).replace(/-/g, "");
    const d = await db.from("usuarios_permitidos").select("email").eq("rol", "dueno");
    if (d.error) { console.error("[meta] dueños:", d.error.message); return 0; }
    const filas = avisosDeMeta(dx, ((d.data ?? []) as { email?: string | null }[]).map((m) => m.email ?? ""), dia, hash);
    if (!filas.length) return 0;
    const g = await db.from("avisos").upsert(filas, { onConflict: "id", ignoreDuplicates: true });
    if (g.error) { console.error("[meta] no se pudieron guardar los avisos:", g.error.message); return 0; }
    return filas.length;
  } catch (err) {
    console.error("[meta] aviso de permisos:", err instanceof Error ? err.message : err);
    return 0;
  }
}
