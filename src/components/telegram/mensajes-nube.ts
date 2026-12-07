"use client";

import { useCallback, useEffect, useState } from "react";
import { nube } from "@/lib/supabase";
import { cabeceras } from "@/components/webinars/useYoutube";
import { horasDe, type EnvioProgramado, type MensajeProgramado, type Variables } from "@/lib/telegram-programados";

/* ==================================================================
   Servicio → Mensajes automáticos desde el navegador. Los mensajes y sus
   envíos se leen y se guardan directo en la base con la sesión de quien
   mira (RLS de supabase/telegram-programados.sql: los ve quien ve
   Alumnos, los cambia quien los edita). Los grupos, los links y el estado
   de la pasada vienen de /api/telegram/programados. Sin base (la app
   local), muestra los recordatorios de ejemplo para poder mirarla.
   ================================================================== */

export interface GrupoTg { chatId: string; titulo: string; botEsAdmin: boolean }
export interface InfoMensajes {
  bot: boolean;
  grupos: GrupoTg[];
  variables: Partial<Variables>;
  pasada: { ejecutadoEn: string; ok: boolean; resultado?: Record<string, unknown> } | null;
}

export interface DatosMensajes {
  programados: MensajeProgramado[];
  envios: EnvioProgramado[];
  info: InfoMensajes | null;
  cargando: boolean;
  error: string | null;
  ejemplo: boolean;
  releer: () => void;
}

const DIAS_DE_HISTORIAL = 14;

export function useMensajesProgramados(): DatosMensajes {
  const [d, setD] = useState<Omit<DatosMensajes, "releer">>({ programados: [], envios: [], info: null, cargando: true, error: null, ejemplo: !nube });
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    if (!nube) { setD({ ...ejemplo(), cargando: false, error: null, ejemplo: true }); return; }
    const desde = new Date(Date.now() - DIAS_DE_HISTORIAL * 86_400_000).toISOString().slice(0, 10);
    void (async () => {
      try {
        const [p, e, i] = await Promise.all([
          nube!.from("telegram_programados").select("*").order("orden").order("hora"),
          nube!.from("telegram_programados_envios").select("*").gte("fecha", desde).order("debiaSalir", { ascending: false }).limit(300),
          fetch("/api/telegram/programados", { cache: "no-store", headers: await cabeceras() }).then(async (r) => (r.ok ? (await r.json()) as InfoMensajes : null)).catch(() => null),
        ]);
        if (!vivo) return;
        if (p.error) throw new Error(p.error.message.includes("does not exist") ? "Falta correr supabase/telegram-programados.sql." : p.error.message);
        setD({ programados: (p.data ?? []) as MensajeProgramado[], envios: (e.data ?? []) as EnvioProgramado[], info: i, cargando: false, error: null, ejemplo: false });
      } catch (err) {
        if (vivo) setD((x) => ({ ...x, cargando: false, error: err instanceof Error ? err.message : String(err) }));
      }
    })();
    return () => { vivo = false; };
  }, [vuelta]);
  const releer = useCallback(() => setVuelta((x) => x + 1), []);
  return { ...d, releer };
}

function deLaBase(msj: string): string {
  return msj.includes("row-level security") ? "Tu cuenta no puede cambiar los mensajes automáticos." : "No se pudo guardar el mensaje.";
}

export async function guardarProgramado(p: MensajeProgramado, nuevo: boolean, quien: string): Promise<void> {
  if (!nube) throw new Error("Sin conexión a la base: es la app de ejemplo.");
  const horas = horasDe(p);
  const fila = { ...p, horas, hora: horas[0], actualizadoPor: quien || null, ...(nuevo ? { creadoPor: quien || null } : {}) };
  delete (fila as Partial<MensajeProgramado>).creadoEn;
  delete (fila as Partial<MensajeProgramado>).actualizadoEn;
  const r = nuevo ? await nube.from("telegram_programados").insert(fila) : await nube.from("telegram_programados").update(fila).eq("id", p.id);
  if (r.error) throw new Error(deLaBase(r.error.message));
}

export async function cambiarProgramado(id: string, cambios: Partial<MensajeProgramado>, quien: string): Promise<void> {
  if (!nube) throw new Error("Sin conexión a la base: es la app de ejemplo.");
  const r = await nube.from("telegram_programados").update({ ...cambios, actualizadoPor: quien || null }).eq("id", id);
  if (r.error) throw new Error(deLaBase(r.error.message));
}

export async function borrarProgramado(id: string): Promise<void> {
  if (!nube) throw new Error("Sin conexión a la base: es la app de ejemplo.");
  const r = await nube.from("telegram_programados").delete().eq("id", id);
  if (r.error) throw new Error(deLaBase(r.error.message));
}

export async function mandarYa(id: string): Promise<{ grupo: string; ok: boolean; error?: string }[]> {
  const r = await fetch("/api/telegram/programados", {
    method: "POST", cache: "no-store", headers: { ...(await cabeceras()), "Content-Type": "application/json" }, body: JSON.stringify({ accion: "mandar", id }),
  });
  const j = (await r.json().catch(() => ({}))) as { error?: string; resultado?: { grupo: string; ok: boolean; error?: string }[] };
  if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
  return j.resultado ?? [];
}

/* ---------- Ejemplo (la app sin base): los mismos de supabase/telegram-programados.sql ---------- */

const NOV = "-1004338558206", IA = "-1003990857017", BIZ = "-1004439139014";
function ejemplo(): Pick<DatosMensajes, "programados" | "envios" | "info"> {
  const base = { activo: true, saltear: [] as string[], creadoEn: "2026-12-04T15:00:00.000Z", creadoPor: "Lili (pedido del 03/12)" };
  const programados: MensajeProgramado[] = [
    { ...base, id: "tgp_lun_reporte", orden: 10, nombre: "Lunes: completar el reporte semanal", grupos: [NOV, BIZ], dias: [1], hora: "10:00",
      texto: "📝 ¡Buen día! Hoy es lunes: no te olvides de completar tu reporte semanal.\nEntrá con tu código (el mismo de siempre): {link_reporte}\n¡Nos ayuda a acompañarte mejor! 🙌" },
    { ...base, id: "tgp_mar_simulacro", orden: 20, nombre: "Martes: sala de simulacro e inscripción", grupos: [NOV], dias: [2], hora: "10:00",
      texto: "🎤 ¡Buen día! Hoy a las 18 h (Argentina) es la sala de simulacros de entrevista.\nSi querés participar, anotate con tu código: {link_simulacro}\nLink de la sala: {zoom_martes}" },
    { ...base, id: "tgp_mie_ia", orden: 30, nombre: "Miércoles: sala exclusiva de IA", grupos: [IA], dias: [3], hora: "10:00",
      texto: "🤖 ¡Buen día! Hoy a las 18 h (Argentina) es la sala exclusiva de IA. ¡Traé tus consultas!\nLink de la sala: {zoom_miercoles}" },
    { ...base, id: "tgp_jue_sala", orden: 40, nombre: "Jueves: sala de seguimiento y consultas", grupos: [NOV, BIZ], dias: [4], hora: "10:00",
      texto: "📌 ¡Buen día! Hoy a las 18 h (Argentina) es la sala de seguimiento y consultas.\nSi no podés venir, dejá tu consulta con tu código y te la respondemos en la clase: {link_consultas}\nLink de la sala: {zoom_jueves}" },
    ...([[2, "Martes", "zoom_martes", [NOV]], [3, "Miércoles", "zoom_miercoles", [IA]], [4, "Jueves", "zoom_jueves", [NOV, BIZ]]] as const).flatMap(([d, n, z, g], i) => [
      { ...base, id: `tgp_${d}_15`, orden: 50 + i * 10, nombre: `${n}: en 15 minutos empieza`, grupos: [...g], dias: [d], hora: "17:45", texto: `⏰ En 15 minutos iniciamos la clase. ¡Te esperamos!\n{${z}}` },
      { ...base, id: `tgp_${d}_vivo`, orden: 80 + i * 10, nombre: `${n}: estamos en vivo`, grupos: [...g], dias: [d], hora: "18:00", texto: `🔴 ¡Estamos en vivo! Sumate: {${z}}` },
    ]),
    /* Lili (07/12): las salas de Hackear AI del 9 y 16/12 pasan al viernes 11 y 18. */
    { ...base, id: "tgp_ia_cambio_dic", orden: 200, nombre: "Aviso: las clases de Hackear IA del 9 y 16/12 pasan al viernes", grupos: [IA], dias: [], fechas: ["2026-12-09", "2026-12-16"], hora: "10:00",
      texto: "📢 Aviso importante – Modificación de fechas de clases\n\nCLASES HACKEAR IA\n\nLas clases de los miércoles 9 y 16 de diciembre pasan al viernes 11 y 18.\n🕕 18:00 h (Argentina), misma sala de Zoom." },
    { ...base, id: "tgp_ia_vie_manana_dic", orden: 210, nombre: "Viernes 11 y 18/12: hoy a las 18 h es la sala de IA", grupos: [IA], dias: [], fechas: ["2026-12-11", "2026-12-18"], hora: "10:00",
      texto: "🤖 Buen día! Hoy viernes a las 18 h (Argentina) es la sala exclusiva de IA.\nLink de la sala: {zoom_miercoles}" },
    { ...base, id: "tgp_ia_vie_15_dic", orden: 220, nombre: "Viernes 11 y 18/12: en 15 minutos empieza", grupos: [IA], dias: [], fechas: ["2026-12-11", "2026-12-18"], hora: "17:45", texto: "⏰ En 15 minutos iniciamos la clase.\n{zoom_miercoles}" },
    { ...base, id: "tgp_ia_vie_vivo_dic", orden: 230, nombre: "Viernes 11 y 18/12: estamos en vivo", grupos: [IA], dias: [], fechas: ["2026-12-11", "2026-12-18"], hora: "18:00", texto: "🔴 Estamos en vivo! Sumate: {zoom_miercoles}" },
  ];
  for (const p of programados) if (p.dias.includes(3)) p.saltear = ["2026-12-09", "2026-12-16"];
  return {
    programados: programados.map((p) => ({ ...p, horas: [p.hora] })),
    envios: [],
    info: {
      bot: true,
      grupos: [
        { chatId: "-1004492115716", titulo: "Bolsa de trabajo", botEsAdmin: true }, { chatId: "-1004393795361", titulo: "Contenido recomendado", botEsAdmin: true },
        { chatId: "-1004341505711", titulo: "General", botEsAdmin: true }, { chatId: IA, titulo: "Hackear AI", botEsAdmin: true },
        { chatId: BIZ, titulo: "Hackear Biz", botEsAdmin: true }, { chatId: NOV, titulo: "Novedades - Mentoría", botEsAdmin: true },
        { chatId: "-1003910580644", titulo: "Principals", botEsAdmin: true },
      ],
      variables: {
        link_reporte: "https://apicanta-erp.vercel.app/reporte", link_simulacro: "https://apicanta-erp.vercel.app/simulacro", link_consultas: "https://apicanta-erp.vercel.app/consulta",
        zoom_martes: "https://us06web.zoom.us/j/00000000000", zoom_miercoles: "https://us06web.zoom.us/j/00000000001", zoom_jueves: "https://us06web.zoom.us/j/00000000002",
      },
      pasada: { ejecutadoEn: new Date(Date.now() - 40_000).toISOString(), ok: true },
    },
  };
}
