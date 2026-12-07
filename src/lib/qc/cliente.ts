"use client";

/* El QC de llamadas en el navegador (07/12). No va en el store general (no lo usa nada más): se trae aparte, una vez, cuando una
   pantalla lo pide, y se comparte entre la columna del CRM y la hoja global. La lista viene sin `informe` (pesa); el informe entero
   de una llamada se trae al abrirla. La foto se arma una vez por carga: useSyncExternalStore necesita la misma referencia entre
   lecturas. */

import { useEffect, useSyncExternalStore } from "react";
import { nube } from "@/lib/supabase";
import type { InformeQc, QcLlamada } from "./prompt";
import { ponerIndiceQc } from "./indice";

const CAMPOS_LISTA = [
  "id", "grabacionId", "sesionId", "closer", "prospecto", "fecha", "duracionMin", "estado", "motivoOmitida", "error",
  "notaGeneral", "notaApertura", "notaDescubrimiento", "notaMeta", "notaPresentacion", "notaInversion", "notaObjeciones", "notaCierre",
  "resultadoSugerido", "resultadoMinuto", "resultadoDetalle", "pago", "objeciones", "frasesNoCompra", "prioridades", "habloCloserPct",
  "resumen", "costoUsd", "actualizadoEn", "informeLargoEn", "errorInforme",
].map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c)).join(",");

export interface FotoQc {
  estado: "sin-cargar" | "cargando" | "listo" | "error";
  error?: string;
  lista: QcLlamada[];
  porSesion: Map<string, QcLlamada>;
}

let foto: FotoQc = { estado: "sin-cargar", lista: [], porSesion: new Map() };
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

function poner(lista: QcLlamada[], estado: FotoQc["estado"], error?: string) {
  const porSesion = new Map<string, QcLlamada>();
  /* Una llamada con más de una grabación: gana la analizada más nueva. */
  for (const q of lista) {
    if (!q.sesionId) continue;
    const ya = porSesion.get(q.sesionId);
    if (!ya || (q.estado === "listo" && (ya.estado !== "listo" || (q.fecha ?? "") > (ya.fecha ?? "")))) porSesion.set(q.sesionId, q);
  }
  ponerIndiceQc(porSesion);
  foto = { estado, error, lista, porSesion };
  avisar();
}

/* Para probar la pantalla sin la base (pruebas de estrés con datos inventados). */
let modoDemo = false;
export function ponerQcDePrueba(lista: QcLlamada[]) { modoDemo = true; poner(lista, "listo"); }

let enCurso: Promise<void> | null = null;
export function cargarQc(forzar = false): Promise<void> {
  if (enCurso && !forzar) return enCurso;
  if (foto.estado === "listo" && !forzar) return Promise.resolve();
  if (!nube) { poner([], "listo"); return Promise.resolve(); }
  if (foto.estado !== "listo") { foto = { ...foto, estado: "cargando" }; avisar(); }
  const cliente = nube;
  enCurso = (async () => {
    const todas: QcLlamada[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await cliente.from("qc_llamadas").select(CAMPOS_LISTA).order("fecha", { ascending: false }).range(desde, desde + 999);
      if (error) {
        /* Sin la tabla (todavía no se corrió el SQL) o sin permiso: la pantalla lo dice, no rompe. */
        poner(foto.lista, "error", error.message);
        return;
      }
      todas.push(...((data ?? []) as unknown as QcLlamada[]));
      if (!data || data.length < 1000) break;
    }
    if (modoDemo) return;
    poner(todas.map(normalizarFila), "listo");
  })().finally(() => { enCurso = null; });
  return enCurso;
}

/* Postgres devuelve numeric como texto: a número. */
const NUMERICOS = ["notaGeneral", "notaApertura", "notaDescubrimiento", "notaMeta", "notaPresentacion", "notaInversion", "notaObjeciones", "notaCierre", "costoUsd"] as const;
function normalizarFila(q: QcLlamada): QcLlamada {
  const r = { ...q } as Record<string, unknown>;
  for (const k of NUMERICOS) if (r[k] !== null && r[k] !== undefined) r[k] = Number(r[k]);
  r.objeciones = Array.isArray(r.objeciones) ? r.objeciones : [];
  r.frasesNoCompra = Array.isArray(r.frasesNoCompra) ? r.frasesNoCompra : [];
  r.prioridades = Array.isArray(r.prioridades) ? r.prioridades : [];
  return r as unknown as QcLlamada;
}

export function useQc(): FotoQc {
  const f = useSyncExternalStore(
    (cb) => { oyentes.add(cb); return () => oyentes.delete(cb); },
    () => foto,
    () => foto,
  );
  useEffect(() => { if (f.estado === "sin-cargar") void cargarQc(); }, [f.estado]);
  return f;
}

/* El informe entero de una llamada (el JSON del QC corto y el informe largo en markdown), con caché. */
export interface InformesQc { informe: InformeQc | null; largo: string | null }
const informes = new Map<string, InformesQc>();
export async function traerInforme(id: string): Promise<InformesQc> {
  const ya = informes.get(id);
  /* Si todavía no tenía el largo, se vuelve a preguntar: se genera unos minutos después del corto. */
  if (ya && (ya.largo || modoDemo)) return ya;
  if (!nube) return ya ?? { informe: null, largo: null };
  const { data, error } = await nube.from("qc_llamadas").select("informe, \"informeLargo\"").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  const r = { informe: (data?.informe as InformeQc) ?? null, largo: (data?.informeLargo as string) ?? null };
  informes.set(id, r);
  return r;
}
export function ponerInformeDePrueba(id: string, inf: InformeQc, largo: string | null = null) { informes.set(id, { informe: inf, largo }); }
