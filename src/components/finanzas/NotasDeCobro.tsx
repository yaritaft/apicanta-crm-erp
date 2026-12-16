"use client";

import React, { useState } from "react";
import { MessageSquareText, Trash2 } from "lucide-react";
import { Badge, Button, IconButton, Textarea } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import "@/components/finanzas/visual/visual.css";
import { useToast } from "@/components/ui/Toast";
import { acciones, miFirma, useEstado } from "@/lib/store";
import { fechaHora } from "@/lib/format";
import { haceCuanto } from "@/lib/hace-cuanto";
import { textoDeMarca, tonoDeSeguimiento } from "@/lib/cobranza-seguimiento";
import type { Cuota, ID, NotaCobro } from "@/lib/types";

/* ==================================================================
   La bitácora del cobro de una cuota vencida (Aldana, 15/12: «dejar notas
   en la lista de cuotas vencidas, así voy dejando asentado en qué estado
   está cada uno»). Las notas se suman, no se pisan: cada una con quién y
   cuándo. La misma ventana se abre desde Finanzas y desde Mi panel del
   closer, así los dos leen lo mismo.
   ================================================================== */

const hace = (iso: string) => haceCuanto(Math.max(0, Date.now() - Date.parse(iso)) / 3_600_000);

/** La última nota de la cuota (o nada), para mostrarla en la fila. */
export function ultimaNotaCobro(c?: Pick<Cuota, "notasCobro">): NotaCobro | undefined {
  const n = c?.notasCobro ?? [];
  return n.length ? n.reduce((a, b) => (b.en > a.en ? b : a)) : undefined;
}

/** Lo que va en la celda «Notas» de una lista: la última nota, cuántas hay y hace cuánto. */
export function CeldaNotasCobro({ cuota, onAbrir }: { cuota?: Cuota; onAbrir: () => void }) {
  const ultima = ultimaNotaCobro(cuota);
  const n = cuota?.notasCobro?.length ?? 0;
  return (
    <button type="button" className="notas-cobro__celda" onClick={(ev) => { ev.stopPropagation(); onAbrir(); }}
      aria-label={n ? `Ver las ${n} notas del cobro` : "Agregar una nota al cobro"}>
      {ultima ? (
        <>
          <span className="notas-cobro__texto" title={ultima.texto}>{ultima.texto}</span>
          <span className="t-sm t-subtle">{n > 1 ? `${n} notas · ` : ""}{hace(ultima.en)}</span>
        </>
      ) : <span className="t-subtle"><MessageSquareText size={14} aria-hidden /> Anotar</span>}
    </button>
  );
}

export function NotasDeCobro({ cuotaId, titulo, sub, puede, onCerrar }: {
  cuotaId: ID; titulo: string; sub?: string; puede: boolean; onCerrar: () => void;
}) {
  const e = useEstado();
  const toast = useToast();
  const [texto, setTexto] = useState("");
  const cuota = e.cuotas.find((c) => c.id === cuotaId);
  const yo = miFirma(e);
  const notas = [...(cuota?.notasCobro ?? [])].sort((a, b) => b.en.localeCompare(a.en));
  const seg = cuota?.seguimientoCobro;

  function agregar() {
    if (!texto.trim()) return;
    const n = acciones.anotarCobro(cuotaId, texto);
    if (n) { setTexto(""); toast("Nota guardada."); } else toast("No se pudo guardar la nota.");
  }

  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo} sub={sub}>
      <div className="notas-cobro">
        {seg && (
          <p className="t-sm notas-cobro__marca">
            <Badge variante={tonoDeSeguimiento(seg.estado) === "danger" ? "danger" : tonoDeSeguimiento(seg.estado) === "warning" ? "warning" : "info"}>{textoDeMarca(seg)}</Badge>
            <span className="t-subtle"> marcado por {seg.automatica ? "la app (30 días sin pagar)" : seg.por} {hace(seg.en)}{seg.nota ? `: «${seg.nota}»` : ""}</span>
          </p>
        )}
        {puede && (
          <div className="notas-cobro__nueva">
            <Textarea rows={3} value={texto} maxLength={1000} autoFocus aria-label="Nota nueva"
              placeholder="Qué pasó: le escribí, dijo que paga el viernes, pidió más tiempo…"
              onChange={(ev) => setTexto(ev.target.value)}
              onKeyDown={(ev) => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); agregar(); } }} />
            <div className="notas-cobro__boton">
              <span className="t-sm t-subtle">Queda con tu nombre y la hora.</span>
              <Button variante="primary" onClick={agregar} disabled={!texto.trim()}>Agregar nota</Button>
            </div>
          </div>
        )}
        {notas.length === 0 ? (
          <p className="t-sm t-subtle">Todavía no hay notas de este cobro.</p>
        ) : (
          <ol className="notas-cobro__lista" aria-label="Notas, de la más nueva a la más vieja">
            {notas.map((n) => (
              <li key={n.id} className="notas-cobro__nota">
                <p className="notas-cobro__cuerpo">{n.texto}</p>
                <div className="notas-cobro__pie">
                  <span className="t-sm t-subtle" title={fechaHora(n.en)}>{n.por} · {fechaHora(n.en)}</span>
                  {puede && n.por === yo && (
                    <IconButton etiqueta="Borrar esta nota" onClick={() => { acciones.borrarNotaCobro(cuotaId, n.id); toast("Nota borrada."); }}>
                      <Trash2 size={14} />
                    </IconButton>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Modal>
  );
}
