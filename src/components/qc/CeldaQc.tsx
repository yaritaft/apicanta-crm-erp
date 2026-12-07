"use client";

import React from "react";
import { useQc } from "@/lib/qc/cliente";
import { abrirQc } from "./PanelQc";
import { MiniEtapas, NotaPill } from "./escala";

/* La celda QC del CRM: la nota general y las 7 etapas en rayitas; un toque abre el informe. Sin análisis, dice por qué. */
export function CeldaQc({ sesionId, conGrabacion }: { sesionId: string; conGrabacion: boolean }) {
  const { porSesion, estado } = useQc();
  const q = porSesion.get(sesionId);
  if (!q) {
    if (estado === "cargando" || estado === "sin-cargar") return <span className="qc-celda__estado">…</span>;
    return <span className="qc-celda__estado" title={conGrabacion ? "Todavía no se analizó: entra sola en la próxima vuelta." : "Sin grabación de Fathom: no hay qué analizar."}>{conGrabacion ? "Pendiente" : "—"}</span>;
  }
  if (q.estado !== "listo") {
    const t = q.estado === "omitida" ? "No aplica" : q.estado === "error" ? "Reintentando" : "Analizando";
    const ayuda = q.estado === "omitida" ? q.motivoOmitida ?? "" : q.estado === "error" ? q.error ?? "" : "Tarda un par de minutos.";
    return (
      <button type="button" className="qc-celda" onClick={(ev) => { ev.stopPropagation(); abrirQc(q.id); }} title={ayuda}>
        <span className="qc-celda__estado">{t}</span>
      </button>
    );
  }
  return (
    <button type="button" className="qc-celda" onClick={(ev) => { ev.stopPropagation(); abrirQc(q.id); }}
      aria-label={`Abrir el QC: nota ${q.notaGeneral ?? "sin nota"}`} title="Abrir el informe de la llamada">
      <NotaPill n={q.notaGeneral} />
      <MiniEtapas q={q} />
    </button>
  );
}
