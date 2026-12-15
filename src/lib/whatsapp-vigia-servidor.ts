import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { configResend, enviarPorResend } from "./reporte-servidor";
import { estadoDelLector } from "./whatsapp";
import { avisosDelLector, mailDelAviso, PREFIJO_AVISO_LECTOR, type AvisoDelLector } from "./whatsapp-vigia";
import { RepoSupabase } from "./whatsapp-servidor";

/* ==================================================================
   El vigía del lector de WhatsApp, del lado del servidor (lib/whatsapp-vigia.ts
   tiene el porqué). Lo corre /api/cron/whatsapp-vigia cada 10 minutos:

   - lector caído más de 15 minutos → un aviso a cada dueño en la campanita
     (uno por episodio y por bloque de 12 horas) y, si está Resend, un mail;
   - lector otra vez conectado → los avisos que quedaron sin leer pasan a leídos.

   Nunca rompe: lo que falla se cuenta en el resultado, no se tira.
   ================================================================== */

export interface ResultadoVigia {
  estado: string;
  alarma: boolean;
  avisosNuevos: number;
  mails: { enviados: number; fallidos: number };
  leidos: number;
}

const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 10);

export async function vigiarElLector(db: SupabaseClient, opciones: { urlDeLaApp: string; ahora?: number }): Promise<ResultadoVigia> {
  const ahora = opciones.ahora ?? Date.now();
  const latido = await new RepoSupabase(db).leerLatido();
  const est = estadoDelLector(latido, ahora);
  const resultado: ResultadoVigia = { estado: est.tipo, alarma: est.alarma, avisosNuevos: 0, mails: { enviados: 0, fallidos: 0 }, leidos: 0 };

  /* Bien: lo que quedó sin leer de una caída anterior ya se resolvió. */
  if (est.tipo === "conectado") {
    const r = await db.from("avisos").update({ leidoEn: new Date(ahora).toISOString() }).like("id", `${PREFIJO_AVISO_LECTOR}%`).is("leidoEn", null).select("id");
    resultado.leidos = r.error ? 0 : (r.data ?? []).length;
    return resultado;
  }
  if (!est.alarma) return resultado;

  const duenos = await db.from("usuarios_permitidos").select("email").eq("rol", "dueno");
  if (duenos.error) throw new Error(`No pude leer a los dueños: ${duenos.error.message}`);
  const filas = avisosDelLector(latido, ((duenos.data ?? []) as { email?: string | null }[]).map((x) => x.email), ahora, hash);
  if (filas.length === 0) return resultado;

  /* Sólo se avisa (y se manda el mail) por lo que todavía no estaba: el mismo id no se repite. */
  const ya = await db.from("avisos").select("id").in("id", filas.map((f) => f.id));
  if (ya.error) throw new Error(`No pude leer los avisos: ${ya.error.message}`);
  const existentes = new Set(((ya.data ?? []) as { id: string }[]).map((x) => x.id));
  const nuevas: AvisoDelLector[] = filas.filter((f) => !existentes.has(f.id));
  if (nuevas.length === 0) return resultado;

  const g = await db.from("avisos").upsert(nuevas, { onConflict: "id", ignoreDuplicates: true });
  if (g.error) throw new Error(`No pude guardar los avisos: ${g.error.message}`);
  resultado.avisosNuevos = nuevas.length;

  const cfg = configResend();
  if (cfg) {
    for (const a of nuevas) {
      const m = mailDelAviso(a, opciones.urlDeLaApp);
      const r = await enviarPorResend(cfg, { para: a.para, asunto: m.asunto, texto: m.texto, html: m.html });
      if (r.ok) resultado.mails.enviados++; else resultado.mails.fallidos++;
    }
  }
  return resultado;
}
