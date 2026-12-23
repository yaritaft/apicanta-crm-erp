/* ==================================================================
   Escribir los mensajes de un follow up (22/12). Corre en el VPS de Julieta
   (servicios/martina/src/follow-ups.mjs), con la suscripción de Claude: nunca
   en Vercel ni en el navegador. Toma los planes con `pedido`, lee la llamada
   y guarda los mensajes; lo ya mandado no se toca.
   ================================================================== */

import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { transcripcionCompacta } from "@/lib/qc/analizar";
import { corregidoAMano, diaAR, fechasDePasos, MAX_INTENTOS, pasosNuevos, pendientes, type LlamadaFu, type Plan, type Toque } from "./calculo";
import { criterioCon, situacionDe, type Criterio } from "./criterio";
import { comoLeHablo, defectosFu, esquemaFu, leerRespuestaFu, mensajeFu, pedidoDeCorreccion, SISTEMA_FU, VERSION_PROMPT_FU, type EjemploFu, type RespuestaFu } from "./prompt";

/* Opus y no Sonnet: con las mismas 8 llamadas y las mismas instrucciones, Sonnet repetía el ancla como una ficha y Opus preguntaba como un amigo (22/12).
   Son pocos por día y salen de la suscripción. */
export const MODELO_FU = process.env.FOLLOW_UPS_MODELO || "claude-opus-5-6";
/* La grabación de Fathom entra unos minutos después de la llamada: se la espera hasta este rato antes de escribir sin ella. */
const ESPERA_GRABACION_MS = 6 * 3_600_000;
const CAMPOS_SESION = 'id, inicia, "duracionMin", anfitrion, estado, "estadoLlamada", objecion, "cierreEstimado", "leadId", "contactoId", "canceladaEn", notas';

export interface ResultadoFu { id: string; estado: "escrito" | "espera" | "error"; con?: string; error?: string }

/** Los planes que esperan mensajes, el que antes vence primero. */
export async function pedidosFu(db: SupabaseClient, limite: number): Promise<string[]> {
  const { data, error } = await db.from("follow_ups").select("id").eq("estado", "activo").not("pedido", "is", null).lt("intentos", MAX_INTENTOS)
    .order("actualizadoEn", { ascending: true }).limit(limite);
  if (error) throw new Error(error.message);
  return (data ?? []).map((x) => x.id as string);
}

/** Lo que ese closer corrigió y mandó: con esto escribe cada vez más como él. Primero lo que le contestaron. */
async function ejemplosDe(db: SupabaseClient, closer: string | null, menos: string): Promise<EjemploFu[]> {
  if (!closer) return [];
  const { data: suyos } = await db.from("follow_ups").select("id").eq("closer", closer).neq("id", menos).order("actualizadoEn", { ascending: false }).limit(60);
  const ids = (suyos ?? []).map((x) => x.id as string);
  if (!ids.length) return [];
  const { data } = await db.from("follow_up_toques").select('canal, objetivo, mensaje, "mensajeOriginal", respondio, "hechoEn"').in("planId", ids).eq("estado", "hecho").order("hechoEn", { ascending: false }).limit(80);
  const xs = ((data ?? []) as Pick<Toque, "canal" | "objetivo" | "mensaje" | "mensajeOriginal" | "respondio">[]).filter((t) => t.mensaje?.trim());
  return [...xs.filter((t) => t.respondio), ...xs.filter((t) => !t.respondio && corregidoAMano(t))].slice(0, 12)
    .map((t) => ({ canal: t.canal, objetivo: t.objetivo, antes: t.mensajeOriginal, mando: t.mensaje.slice(0, 600), contesto: t.respondio ?? null }));
}

async function leerCriterio(db: SupabaseClient): Promise<Criterio> {
  const { data } = await db.from("follow_up_criterio").select("datos").eq("id", "actual").maybeSingle();
  return criterioCon(data?.datos);
}

/** Pide los mensajes y, si alguno persigue la excusa, suena a vendedor o quedó largo, los hace corregir una vez. Gana la versión con menos defectos. */
export async function escribirFu(cliente: Anthropic, criterio: Criterio, pedido: string, transcripcion: string, canales: (situacion: string) => (paso: number) => string | undefined, d: { closer: string; ancla?: string | null; hechos?: boolean }): Promise<RespuestaFu> {
  const trato = comoLeHablo(transcripcion, d.closer);
  const pedir = async (contenido: string) => {
    const msg = await cliente.messages.stream({
      model: MODELO_FU, max_tokens: 8000,
      system: [{ type: "text", text: SISTEMA_FU, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: esquemaFu(criterio) } },
      messages: [{ role: "user", content: contenido }],
    } as Anthropic.MessageStreamParams).finalMessage();
    if (msg.stop_reason === "refusal") throw new Error("No quiso escribir este seguimiento");
    if (msg.stop_reason === "max_tokens") throw new Error("La respuesta se cortó por largo");
    const texto = msg.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
    const r = leerRespuestaFu(JSON.parse(texto), criterio, transcripcion);
    return { r, texto, mal: defectosFu(r.situacion, r.pasos, canales(r.situacion), { ancla: r.contexto.ancla || d.ancla, trato, hechos: d.hechos }) };
  };
  const una = await pedir(pedido);
  if (!una.mal.length) return una.r;
  /* La corrección es un arreglo, no un requisito: si falla, queda la primera. */
  const otra = await pedir(`${pedido}\n\n${pedidoDeCorreccion(una.texto, una.mal)}`).catch(() => null);
  return otra && otra.r.pasos.length >= una.r.pasos.length && otra.mal.length < una.mal.length ? otra.r : una.r;
}

export async function redactarFu(db: SupabaseClient, id: string, opciones: { cliente?: Anthropic; ahora?: number } = {}): Promise<ResultadoFu> {
  const ahora = opciones.ahora ?? Date.now();
  const [rp, rt, rs, rg, criterio] = await Promise.all([
    db.from("follow_ups").select("*").eq("id", id).maybeSingle(),
    db.from("follow_up_toques").select("*").eq("planId", id).order("orden"),
    db.from("sesiones").select(CAMPOS_SESION).eq("id", id).maybeSingle(),
    db.from("grabaciones").select("transcripcion, resumen").eq("sesionId", id),
    leerCriterio(db),
  ]);
  const plan = rp.data as Plan | null, s = rs.data as (LlamadaFu & { notas?: string | null }) | null;
  if (!plan || !s || !plan.pedido || plan.estado !== "activo") return { id, estado: "error", error: "No hay nada para escribir" };
  const toques = (rt.data ?? []) as Toque[];

  /* Con más de una grabación, la más larga. */
  const textos = ((rg.data ?? []) as { transcripcion: unknown; resumen: string | null }[])
    .map((g) => ({ t: Array.isArray(g.transcripcion) ? transcripcionCompacta(g.transcripcion) : "", r: g.resumen ?? "" })).sort((a, b) => b.t.length - a.t.length);
  const transcripcion = textos[0]?.t ?? "", resumen = textos[0]?.r ?? "";
  const fin = Date.parse(s.inicia) + (s.duracionMin || 45) * 60_000;
  if (!transcripcion && ahora - fin < ESPERA_GRABACION_MS) return { id, estado: "espera" };

  try {
    const { data: pref } = plan.closer
      ? await db.from("follow_up_preferencias").select("estilo").eq("closer", plan.closer).not("estilo", "is", null).limit(1).maybeSingle() : { data: null };
    /* Recién armado, lo que el closer ya corrigió a mano queda como lo dejó. Si pide reescribir, se reescribe todo lo que falta. */
    const hechos = toques.filter((t) => t.estado === "hecho"), quedanPorHacer = pendientes(toques);
    const aMano = plan.pedido === "escribir" ? quedanPorHacer.filter(corregidoAMano) : [];
    const faltan = quedanPorHacer.filter((t) => !aMano.includes(t));
    const reescribir = plan.pedido === "reescribir" || hechos.length > 0 || aMano.length > 0;
    if (reescribir && !faltan.length) {
      await db.from("follow_ups").update({ pedido: null, notaPedido: null }).eq("id", id);
      return { id, estado: "escrito", con: "nada" };
    }
    const cliente = opciones.cliente ?? new Anthropic({ timeout: 10 * 60_000 });
    const pedido = mensajeFu({
      criterio, closer: plan.closer ?? "", nombre: plan.nombre ?? "", fecha: diaAR(Date.parse(s.inicia)), hoy: diaAR(ahora),
      estadoLlamada: s.estadoLlamada ?? "", objecion: s.objecion ?? "", notas: (s.notas ?? "").slice(0, 3000), sugerida: plan.situacion,
      transcripcion: transcripcion.slice(0, 200_000), resumen: resumen.slice(0, 8000), estilo: (pref?.estilo as string) ?? "",
      ejemplos: await ejemplosDe(db, plan.closer, id),
      ...(reescribir ? { reescribir: { situacion: plan.situacion, pendientes: faltan, hechos, nota: plan.notaPedido ?? "", ancla: plan.contexto?.ancla } } : {}),
    });
    const canales = (situacion: string) => (paso: number) => (reescribir ? faltan.find((t) => t.orden === paso)?.canal : situacionDe(criterio, situacion).pasos[paso - 1]?.canal);
    const r = await escribirFu(cliente, criterio, pedido, transcripcion, canales, { closer: plan.closer ?? "", ancla: plan.contexto?.ancla, hechos: hechos.length > 0 });
    const sello = new Date(ahora).toISOString();
    const dePaso = new Map(r.pasos.map((p) => [p.paso, p]));

    if (reescribir) {
      const escritos = faltan.filter((t) => dePaso.has(t.orden));
      if (!escritos.length) throw new Error("La respuesta no trae los pasos pedidos");
      for (const t of escritos) {
        const p = dePaso.get(t.orden)!;
        await guardar(db.from("follow_up_toques").update({ mensaje: p.mensaje, mensajeOriginal: p.mensaje, porque: p.porque, actualizadoEn: sello }).eq("id", t.id).eq("estado", "pendiente"));
      }
    } else {
      const quedan = situacionDe(criterio, r.situacion).pasos.length;
      if (r.pasos.filter((p) => p.paso <= quedan).length < quedan) throw new Error("La respuesta no trae todos los pasos");
      const conFecha = { ...s, cierreEstimado: s.cierreEstimado || r.contexto.pactadoEl || null };
      const mismos = r.situacion === plan.situacion && faltan.length === quedan && toques.length === quedan;
      if (mismos) {
        /* Las fechas se acomodan sólo si apareció una pactada y nadie las movió ni las puso en el calendario. */
        const nuevas = !s.cierreEstimado && r.contexto.pactadoEl && !faltan.some((t) => t.eventoId) ? fechasDePasos(criterio, r.situacion, conFecha, Date.parse(plan.creadoEn)) : null;
        for (const t of faltan) {
          const p = dePaso.get(t.orden)!;
          await guardar(db.from("follow_up_toques").update({ mensaje: p.mensaje, mensajeOriginal: p.mensaje, porque: p.porque, actualizadoEn: sello, ...(nuevas ? { venceEn: nuevas[t.orden - 1] } : {}) }).eq("id", t.id).eq("estado", "pendiente"));
        }
      } else {
        /* La llamada decía otra cosa: pasos nuevos. Los que ya tenían evento quedan salteados para que el calendario los saque. */
        const nuevos = pasosNuevos(criterio, r.situacion, conFecha, plan.nombre, ahora)
          .map((t) => ({ ...t, mensaje: dePaso.get(t.orden)!.mensaje, mensajeOriginal: dePaso.get(t.orden)!.mensaje, porque: dePaso.get(t.orden)!.porque }));
        await guardar(db.from("follow_up_toques").update({ estado: "salteado", actualizadoEn: sello }).eq("planId", id).eq("estado", "pendiente").not("eventoId", "is", null));
        await guardar(db.from("follow_up_toques").delete().eq("planId", id).eq("estado", "pendiente"));
        await guardar(db.from("follow_up_toques").insert(nuevos));
      }
    }
    const con = transcripcion ? "llamada" : "notas";
    const { pactadoEl, ...delaLlamada } = r.contexto;
    const contexto = { ...delaLlamada, pactadoEl: pactadoEl || null, cuidado: r.cuidado || null };
    /* Al reescribir, el contexto queda como estaba, salvo que todavía no hubiera (cambió la situación antes de la primera escritura). */
    const sinContexto = !Object.values(plan.contexto ?? {}).some(Boolean);
    /* El closer contó el ancla al pedir otra versión: queda guardada para las próximas. */
    const faltabaAncla = !plan.contexto?.ancla && Boolean(r.contexto.ancla);
    await guardar(db.from("follow_ups").update({
      ...(reescribir ? (sinContexto ? { contexto } : faltabaAncla ? { contexto: { ...plan.contexto, ancla: r.contexto.ancla } } : {}) : { situacion: r.situacion, situacionPor: r.situacionPor || null, contexto }),
      pedido: null, notaPedido: null, escritoCon: con, error: null, intentos: 0, modelo: MODELO_FU, versionCriterio: VERSION_PROMPT_FU, actualizadoEn: sello,
    }).eq("id", id));
    return { id, estado: "escrito", con };
  } catch (e) {
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 400);
    await db.from("follow_ups").update({ error, intentos: (plan.intentos ?? 0) + 1, actualizadoEn: new Date(ahora).toISOString() }).eq("id", id);
    return { id, estado: "error", error };
  }
}

async function guardar(q: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await q;
  if (error) throw new Error(error.message);
}
