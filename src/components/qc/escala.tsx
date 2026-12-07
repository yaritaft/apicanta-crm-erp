"use client";

import React from "react";
import { COLUMNA_NOTA, ETAPAS_QC, type QcLlamada } from "@/lib/qc/prompt";

/* La escala de las notas (1-10): 7 pasos divergentes, rojo → neutro → turquesa (globals.css, --qc-*). El neutro es 6 a 6,7: «correcta,
   con ajustes» no es ni bien ni mal. */
export function pasoNota(n: number): string {
  if (n < 3.5) return "n3";
  if (n < 4.75) return "n2";
  if (n < 5.75) return "n1";
  if (n < 6.75) return "0";
  if (n < 7.75) return "p1";
  if (n < 8.75) return "p2";
  return "p3";
}

export function estiloNota(n: number | null | undefined): React.CSSProperties {
  if (typeof n !== "number" || !Number.isFinite(n)) return {};
  const p = pasoNota(n);
  return { background: `var(--qc-${p})`, color: `var(--qc-${p}-t)` };
}

/* Resolución de objeciones (0 a 1) en la misma escala: 60 % es el neutro. */
export function estiloResolucion(r: number | null): React.CSSProperties {
  return r === null ? {} : estiloNota(r * 10);
}

/* Cuántas veces (frecuencia): violeta de un solo tono, del más claro al más fuerte. */
export function estiloFrecuencia(x: number, max: number): React.CSSProperties {
  if (!x || !max) return {};
  const paso = Math.min(5, Math.max(1, Math.ceil((x / max) * 5)));
  return { background: `var(--qc-f${paso})`, color: `var(--qc-f${paso}-t)` };
}

export const PASOS_LEYENDA = ["n3", "n2", "n1", "0", "p1", "p2", "p3"];

const UNA = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const textoNota = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? UNA.format(n) : "—");
export const PCT = new Intl.NumberFormat("es-AR", { style: "percent", maximumFractionDigits: 0 });

export function NotaPill({ n, grande, titulo }: { n: number | null | undefined; grande?: boolean; titulo?: string }) {
  return (
    <span className={`qc-nota${grande ? " qc-nota--grande" : ""}`} style={estiloNota(n)} title={titulo}>
      {textoNota(n)}
    </span>
  );
}

/* Las 7 etapas de una llamada en 7 rayitas, para una celda o una fila. */
export function MiniEtapas({ q, clase = "qc-celda__mini" }: { q: QcLlamada; clase?: string }) {
  return (
    <span className={clase} aria-hidden>
      {ETAPAS_QC.map((e) => {
        const n = q[COLUMNA_NOTA[e.id]] as number | null | undefined;
        return <span key={e.id} style={typeof n === "number" ? estiloNota(n) : { background: "var(--surface-200)" }} title={`${e.titulo}: ${textoNota(n)}`} />;
      })}
    </span>
  );
}

export function LeyendaNotas({ texto = "Nota" }: { texto?: string }) {
  return (
    <span className="qc-esc">
      {texto} 1
      <span className="qc-esc__barra">{PASOS_LEYENDA.map((p) => <span key={p} style={{ background: `var(--qc-${p})` }} />)}</span>
      10
    </span>
  );
}
