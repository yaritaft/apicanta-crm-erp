/* Las filas de Follow ups (22/12): cada plan con la persona, su paso y cuándo toca. Lógica pura, sin React. */

import { buscarPersonas } from "@/lib/texto-parecido";
import type { ColumnasDe, OrdenDe } from "@/lib/tabla-filtros";
import { cuandoEs, diaAR, elQueToca, type Cuando, type Plan, type Toque } from "./calculo";
import { situacionDe, textoCanal, type Criterio } from "./criterio";

export const VACIO = "(Vacías)";
export interface FilaFu {
  id: string; plan: Plan; toques: Toque[]; toca: Toque | undefined; cuando: Cuando | null;
  nombre: string; closer: string; situacion: string; telefono: string; pais: string; grabacion: string; llamadaEn: string; estadoLlamada: string;
  hechos: number; total: number; contesto: boolean;
}
export interface PersonaFu { nombre?: string; telefono?: string; pais?: string; grabacion?: string; llamadaEn?: string; estadoLlamada?: string }

export function filasFu(planes: readonly Plan[], porPlan: ReadonlyMap<string, Toque[]>, c: Criterio, persona: (id: string) => PersonaFu, ahora: number): FilaFu[] {
  return planes.map((plan) => {
    const toques = porPlan.get(plan.id) ?? [], x = persona(plan.id);
    const toca = plan.estado === "activo" ? elQueToca(toques) : undefined;
    const cuentan = toques.filter((t) => t.estado !== "salteado");
    return {
      id: plan.id, plan, toques, toca, cuando: toca ? cuandoEs(toca, ahora) : null,
      nombre: plan.nombre || x.nombre || "Sin nombre", closer: plan.closer ?? "", situacion: situacionDe(c, plan.situacion).titulo,
      telefono: x.telefono ?? "", pais: x.pais ?? "", grabacion: x.grabacion ?? "", llamadaEn: x.llamadaEn ?? plan.creadoEn, estadoLlamada: x.estadoLlamada ?? "",
      hechos: cuentan.filter((t) => t.estado === "hecho").length, total: cuentan.length, contesto: toques.some((t) => t.respondio === true),
    };
  });
}

export const textoEstado = (f: FilaFu) =>
  f.plan.estado === "cerrado" ? "Cerrado" : f.plan.estado === "pausado" ? "En pausa" : !f.toca ? "Sin pasos por hacer"
    : f.cuando === "vencido" ? "Atrasado" : f.cuando === "hoy" ? "Hoy" : "Al día";

/** Las tres listas de «Para hoy», cada una por hora. En «Próximos», los siete días que siguen. */
export function paraHoy(filas: readonly FilaFu[], ahora: number): Record<Cuando, FilaFu[]> {
  const r: Record<Cuando, FilaFu[]> = { vencido: [], hoy: [], proximo: [] };
  const tope = ahora + 7 * 86_400_000;
  for (const f of filas) if (f.toca && f.cuando && (f.cuando !== "proximo" || Date.parse(f.toca.venceEn) <= tope)) r[f.cuando].push(f);
  for (const k of Object.keys(r) as Cuando[]) r[k].sort((a, b) => a.toca!.venceEn.localeCompare(b.toca!.venceEn));
  return r;
}

export const COLUMNAS_FU: ColumnasDe<FilaFu> = {
  toca: { clave: "toca", titulo: "Toca", fecha: true, valores: (f) => [f.toca ? diaAR(Date.parse(f.toca.venceEn)) : VACIO], orden: (f) => f.toca?.venceEn ?? "9999-12-31" },
  nombre: { clave: "nombre", titulo: "Prospecto", valores: (f) => [f.nombre], orden: (f) => f.nombre.toLowerCase() },
  closer: { clave: "closer", titulo: "Closer", valores: (f) => [f.closer || VACIO] },
  estado: { clave: "estado", titulo: "Estado", valores: (f) => [textoEstado(f)] },
  situacion: { clave: "situacion", titulo: "Situación", valores: (f) => [f.situacion] },
  paso: { clave: "paso", titulo: "Pasos", valores: (f) => [`${f.hechos} de ${f.total}`], orden: (f) => (f.total ? f.hechos / f.total : 0) },
  canal: { clave: "canal", titulo: "Por", valores: (f) => [f.toca ? textoCanal(f.toca.canal) : VACIO] },
  contesto: { clave: "contesto", titulo: "Contestó", valores: (f) => [f.contesto ? "Sí" : f.hechos ? "No" : VACIO] },
  llamada: { clave: "llamada", titulo: "Llamada", fecha: true, valores: (f) => [diaAR(Date.parse(f.llamadaEn))], orden: (f) => f.llamadaEn },
  crm: { clave: "crm", titulo: "En el CRM", valores: (f) => [f.estadoLlamada || VACIO] },
  motivo: { clave: "motivo", titulo: "Cómo terminó", valores: (f) => [f.plan.estado === "cerrado" ? f.plan.motivo || VACIO : VACIO] },
};
export const ORDEN_FU: OrdenDe[] = [{ clave: "toca", desc: false }];
export const COLUMNAS_FU_DE_ENTRADA = ["toca", "nombre", "closer", "estado", "situacion", "paso", "canal", "contesto", "llamada"];

export function buscarFu(filas: readonly FilaFu[], q: string) {
  return buscarPersonas(filas, q, (f) => [f.nombre, f.telefono, f.closer, f.situacion], (f) => [f.nombre, f.closer]);
}
export const csvFu = (filas: readonly FilaFu[]) => ({
  cabecera: Object.values(COLUMNAS_FU).map((c) => c.titulo),
  filas: filas.map((f) => Object.values(COLUMNAS_FU).map((c) => c.valores(f).filter((v) => v !== VACIO).join(", "))),
});
