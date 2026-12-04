import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { telegram } from "./accesos-servidor";
import { baseDeLaApp, configBienvenida } from "./contratos-servidor";
import { enlaceDeReporte } from "./reporte-enlace";
import { enlaceDelAlumno } from "./links-alumno";
import {
  completarTexto, DIAS_DE_VIGIA, enArgentina, INTENTOS_ANTES_DE_AVISAR, noSalieron, pendientesAhora, textoDelAviso, variablesSinValor,
  type EnvioProgramado, type MensajeProgramado, type Pendiente, type Variables,
} from "./telegram-programados";

/* ==================================================================
   La pasada de los mensajes automáticos de Telegram (cada minuto, vercel.json → /api/cron/telegram-programados).
   1. Manda lo que toca ahora (lib/telegram-programados.ts: pendientesAhora). Antes de mandar «toma» el envío en la base
      (insert con clave única, o update condicionado si es un reintento): si dos pasadas corren a la vez, sólo una lo manda.
   2. Si Telegram lo rechaza, se reintenta en la pasada siguiente mientras dure la ventana; al tercer rechazo, aviso.
   3. Lo que ya no se va a mandar (pasó la ventana sin salir: la pasada no corrió, se cortó o Telegram lo rechazó siempre)
      queda como «no salió» y avisa en la campanita a Customer Success y a los dueños. Así un recordatorio que no sale
      nunca pasa inadvertido, que era lo que pasaba cuando se mandaban a mano.
   ================================================================== */

export const CLAVE_CRON_PROGRAMADOS = "telegram-programados";

type Tg = (metodo: string, cuerpo?: Record<string, unknown>) => Promise<{ ok: boolean; result?: unknown; description?: string }>;

/** Los links que se completan solos en los textos: los generales (cada alumno entra con su código) y las salas de Zoom de
    Ajustes → mail de bienvenida. */
export async function variablesDeMensajes(db: SupabaseClient, origenPedido?: string | null): Promise<Variables> {
  const origen = process.env.APP_URL?.trim() || baseDeLaApp(origenPedido ?? null) || "";
  const salas = (await configBienvenida(db).catch(() => null))?.salasZoom ?? {};
  return {
    link_reporte: origen ? enlaceDeReporte(origen) : "",
    link_simulacro: origen ? enlaceDelAlumno("simulacro", origen) : "",
    link_consultas: origen ? enlaceDelAlumno("consulta", origen) : "",
    zoom_martes: salas.martes?.link?.trim() ?? "",
    zoom_miercoles: salas.miercoles?.link?.trim() ?? "",
    zoom_jueves: salas.jueves?.link?.trim() ?? "",
  };
}

async function quienesSeEnteran(db: SupabaseClient): Promise<string[]> {
  const [cs, duenos] = await Promise.all([
    db.from("equipo").select("email").eq("activo", true).or("puesto.ilike.%customer success%,puesto.ilike.%servicio%,puesto.ilike.%csm%"),
    db.from("usuarios_permitidos").select("email").eq("rol", "dueno"),
  ]);
  const mails = [...(cs.data ?? []), ...(duenos.data ?? [])].map((x) => (x as { email?: string | null }).email?.trim().toLowerCase());
  return [...new Set(mails.filter((x): x is string => Boolean(x)))];
}

/** Un aviso por envío y persona (el mismo id si ya se avisó a los tres intentos: no llegan dos por el mismo mensaje). */
async function avisar(db: SupabaseClient, para: string[], p: Pendiente, grupo: string, error: string | null): Promise<void> {
  if (!para.length) return;
  const { titulo, cuerpo } = textoDelAviso(p.programado, p.hora, grupo, p.fecha, error);
  const base = createHash("sha1").update(p.id).digest("hex").slice(0, 12);
  const filas = para.map((email) => ({
    id: `av_tgp_${base}_${createHash("sha1").update(email).digest("hex").slice(0, 10)}`,
    para: email, tipo: "telegram", titulo, cuerpo, de: "Mensajes automáticos",
  }));
  const r = await db.from("avisos").upsert(filas, { onConflict: "id", ignoreDuplicates: true });
  if (r.error) console.error("[telegram-programados] no se pudo avisar", r.error.message);
}

export interface PasadaProgramados { mandados: number; fallaron: number; noSalieron: number; errores: string[] }

/** Toma el envío para esta pasada. true si le toca a ésta mandarlo. */
async function tomar(db: SupabaseClient, p: Pendiente, previo: Pick<EnvioProgramado, "estado" | "intentos"> | undefined): Promise<number | null> {
  if (!previo) {
    const r = await db.from("telegram_programados_envios").insert({
      id: p.id, programadoId: p.programado.id, fecha: p.fecha, chatId: p.chatId, debiaSalir: new Date(p.debiaSalir).toISOString(),
      estado: "enviando", intentos: 1, actualizadoEn: new Date().toISOString(),
    });
    return r.error ? null : 1; /* Clave repetida: otra pasada lo tomó. */
  }
  const n = previo.intentos + 1;
  const r = await db.from("telegram_programados_envios").update({ estado: "enviando", intentos: n, actualizadoEn: new Date().toISOString() })
    .eq("id", p.id).eq("estado", "error").eq("intentos", previo.intentos).select("id");
  return !r.error && (r.data ?? []).length === 1 ? n : null;
}

export async function pasadaDeProgramados(db: SupabaseClient, ahora = Date.now(), tg: Tg = telegram): Promise<PasadaProgramados> {
  const salida: PasadaProgramados = { mandados: 0, fallaron: 0, noSalieron: 0, errores: [] };
  const desde = enArgentina(ahora - DIAS_DE_VIGIA * 86_400_000).fecha;
  const [rp, re, rg] = await Promise.all([
    db.from("telegram_programados").select("*"),
    db.from("telegram_programados_envios").select("id, estado, intentos, error").gte("fecha", desde),
    db.from("telegram_grupos").select('"chatId", titulo'),
  ]);
  if (rp.error) throw new Error(`telegram_programados: ${rp.error.message}`);
  if (re.error) throw new Error(`telegram_programados_envios: ${re.error.message}`);
  const programados = (rp.data ?? []) as MensajeProgramado[];
  const envios = new Map(((re.data ?? []) as Pick<EnvioProgramado, "id" | "estado" | "intentos" | "error">[]).map((e) => [e.id, e]));
  const titulos = new Map(((rg.data ?? []) as { chatId: string; titulo: string }[]).map((g) => [g.chatId, g.titulo]));
  const tituloDe = (chat: string) => titulos.get(chat) || `el grupo ${chat}`;

  const pendientes = pendientesAhora(programados, envios, ahora);
  const tarde = noSalieron(programados, envios, ahora);
  if (!pendientes.length && !tarde.length) return salida;

  const variables = await variablesDeMensajes(db);
  let avisarA: string[] | null = null;
  const destinatarios = async () => (avisarA ??= await quienesSeEnteran(db));

  for (const p of pendientes) {
    const intento = await tomar(db, p, envios.get(p.id));
    if (intento === null) continue;
    const sin = variablesSinValor(p.programado.texto, variables);
    const texto = completarTexto(p.programado.texto, variables);
    let error: string | null = null, mensajeId: number | null = null;
    if (sin.length) error = `falta cargar {${sin.join("}, {")}} en la app`;
    else {
      try {
        const r = await tg("sendMessage", { chat_id: p.chatId, text: texto });
        if (r.ok) mensajeId = (r.result as { message_id?: number } | undefined)?.message_id ?? null;
        else error = r.description ?? "sin motivo";
      } catch (e) { error = e instanceof Error ? e.message : String(e); }
    }
    const fin = await db.from("telegram_programados_envios").update(error
      ? { estado: "error", error, texto, actualizadoEn: new Date().toISOString() }
      : { estado: "enviado", error: null, texto, mensajeId, enviadoEn: new Date().toISOString(), actualizadoEn: new Date().toISOString() }).eq("id", p.id);
    if (fin.error) salida.errores.push(`${p.id}: ${fin.error.message}`);
    if (error) {
      salida.fallaron++;
      salida.errores.push(`${p.programado.nombre} → ${tituloDe(p.chatId)}: ${error}`);
      if (intento === INTENTOS_ANTES_DE_AVISAR || sin.length) await avisar(db, await destinatarios(), p, tituloDe(p.chatId), error);
    } else salida.mandados++;
  }

  for (const p of tarde) {
    const previo = envios.get(p.id) as (Pick<EnvioProgramado, "estado" | "error"> | undefined);
    const error = previo?.estado === "enviando" ? "la pasada se cortó mientras lo mandaba: fijate en el grupo si salió"
      : previo?.error ?? "no se pudo mandar a su hora (la pasada automática no corrió)";
    const r = previo
      ? await db.from("telegram_programados_envios").update({ estado: "no_salio", error, actualizadoEn: new Date().toISOString() }).eq("id", p.id).neq("estado", "enviado")
      : await db.from("telegram_programados_envios").insert({
        id: p.id, programadoId: p.programado.id, fecha: p.fecha, chatId: p.chatId, debiaSalir: new Date(p.debiaSalir).toISOString(),
        estado: "no_salio", intentos: 0, error, actualizadoEn: new Date().toISOString(),
      });
    if (r.error) { salida.errores.push(`${p.id}: ${r.error.message}`); continue; }
    salida.noSalieron++;
    await avisar(db, await destinatarios(), p, tituloDe(p.chatId), error);
  }
  return salida;
}

/** Anota cómo le fue a la pasada (supabase/cron-estado.sql): la pantalla avisa si hace rato que no corre. */
export async function anotarPasada(db: SupabaseClient, ok: boolean, resultado: Record<string, unknown>): Promise<void> {
  const r = await db.from("cron_estado").upsert({ clave: CLAVE_CRON_PROGRAMADOS, ejecutadoEn: new Date().toISOString(), ok, resultado }, { onConflict: "clave" });
  if (r.error) console.error("[telegram-programados] cron_estado", r.error.message);
}

/** Manda uno ya (botón «Mandar ahora» de la pantalla) a sus grupos. No cuenta como el envío programado del día. */
export async function mandarAhora(db: SupabaseClient, p: Pick<MensajeProgramado, "texto" | "grupos">, origen: string | null, tg: Tg = telegram): Promise<{ grupo: string; ok: boolean; error?: string }[]> {
  const variables = await variablesDeMensajes(db, origen);
  const sin = variablesSinValor(p.texto, variables);
  if (sin.length) throw new Error(`Falta cargar {${sin.join("}, {")}}.`);
  const texto = completarTexto(p.texto, variables);
  const rg = await db.from("telegram_grupos").select('"chatId", titulo').in("chatId", p.grupos);
  const titulos = new Map(((rg.data ?? []) as { chatId: string; titulo: string }[]).map((g) => [g.chatId, g.titulo]));
  const salida: { grupo: string; ok: boolean; error?: string }[] = [];
  for (const chat of p.grupos) {
    const r = await tg("sendMessage", { chat_id: chat, text: texto }).catch((e: unknown) => ({ ok: false, description: e instanceof Error ? e.message : String(e) }));
    salida.push({ grupo: titulos.get(chat) ?? chat, ok: r.ok, ...(r.ok ? {} : { error: r.description ?? "sin motivo" }) });
  }
  return salida;
}
