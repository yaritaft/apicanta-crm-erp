"use client";

import React, { useState } from "react";
import { Paperclip, Pencil, Plus, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { Badge, Button, IconButton } from "@/components/ui/ui";
import { Confirmar } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { acciones } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { verComprobante } from "@/lib/comprobantes";
import { abrirDevolucion } from "@/lib/devolucion-ui";
import { devolvibleDeVenta } from "@/lib/devoluciones";
import { fechaLarga, money } from "@/lib/format";
import { puedeCargarDevolucion } from "@/lib/permisos";
import { puedeDeshacerVolverAPagar, puedeVolverAPagar, vuelveAPagarDe } from "@/lib/vuelve-a-pagar";
import type { Devolucion, EstadoApp, Venta } from "@/lib/types";
import { DialogoVolverAPagar } from "./VolverAPagar";

/* ==================================================================
   Las devoluciones de una venta, en su ficha: lo devuelto, por dónde y
   cuándo, con su comprobante, y el botón para cargar otra. El closer las
   ve (las de sus ventas) pero no las carga ni las toca (decisión D6).
   ================================================================== */

export function DevolucionesDeVenta({ e, venta }: { e: EstadoApp; venta: Venta }) {
  const { acceso } = useAcceso();
  const toast = useToast();
  const puede = puedeCargarDevolucion(acceso);
  const [borrar, setBorrar] = useState<Devolucion | null>(null);
  /* «Vuelve a pagar» (lib/vuelve-a-pagar.ts): la devolución se hizo para pagar lo mismo de otra forma. */
  const [vuelve, setVuelve] = useState<Devolucion | null>(null);
  const [deshacer, setDeshacer] = useState<Devolucion | null>(null);
  const nombreCuota = (id: string) => {
    const c = e.cuotas.find((x) => x.id === id);
    return !c ? "la cuota" : c.esReserva ? "la reserva" : `la cuota ${c.numero}`;
  };
  const M = (n: number) => money(n, venta.moneda, 2);

  const lista = (e.devoluciones ?? [])
    .filter((d) => d.ventaId === venta.id && d.estado !== "ignorada")
    .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
  const queda = devolvibleDeVenta(e, venta.id, new Date().toISOString()).queda;
  if (lista.length === 0 && (!puede || queda <= 0.01)) return null;

  return (
    <div className="stack-2" aria-label="Devoluciones de esta venta">
      <div className="row" style={{ gap: 8 }}>
        <span className="t-label">Devoluciones</span>
        <span className="spacer" />
        {puede && queda > 0.01 && (
          <Button sm variante="secondary" icono={<Plus size={14} />} onClick={() => abrirDevolucion({ ventaId: venta.id })}>
            Cargar una devolución
          </Button>
        )}
      </div>
      {lista.map((d) => (
        <div className="devol-fila" key={d.id}>
          <Undo2 size={13} className="t-subtle" aria-hidden />
          <span className="t-subtle">{fechaLarga(d.fecha)}</span>
          <span className="t-muted">{e.procesadores.find((p) => p.id === d.procesadorId)?.nombre ?? "Sin cuenta"}</span>
          {d.estado === "propuesta" && <Badge variante="warning">La informó {d.proveedor ?? "la pasarela"}: falta confirmarla</Badge>}
          {d.estado === "confirmada" && d.referencia && <Badge variante="neutral">Atada a {d.proveedor ?? "la pasarela"}</Badge>}
          {d.noDescontarAlCloser && <Badge variante="neutral">Sin descontar al closer</Badge>}
          {(() => {
            const marca = vuelveAPagarDe(d);
            if (!marca) return null;
            /* Ya entró el pago nuevo: la cuota volvió a quedar cubierta. */
            const cuota = e.cuotas.find((c) => c.id === marca.cuotaId);
            const pago = Boolean(cuota && cuota.estado === "pagada");
            return (
              <span data-vuelve-a-pagar={pago ? "pago" : "falta"}>
                <Badge variante={pago ? "success" : "info"}><RotateCcw size={12} />{pago ? `Volvió a pagar · ${nombreCuota(marca.cuotaId)}` : `Vuelve a pagar · ${nombreCuota(marca.cuotaId)} por cobrar de nuevo`}</Badge>
              </span>
            );
          })()}
          {d.comprobante && (
            <button type="button" className="link t-sm" onClick={() => {
              verComprobante(d.comprobante!).catch((err) => toast(err instanceof Error ? err.message : "No se pudo abrir.", "err"));
            }}>
              <Paperclip size={12} /> comprobante
            </button>
          )}
          {d.motivo && <span className="t-subtle truncate" style={{ maxWidth: 220 }} title={d.motivo}>{d.motivo}</span>}
          <span className="spacer" />
          <span className="t-num t-strong" style={{ color: d.estado === "confirmada" ? "var(--danger)" : undefined }}>
            {d.estado === "confirmada" ? "−" : ""}{M(d.monto)}
          </span>
          {puede && (
            <>
              {d.estado === "confirmada" && !vuelveAPagarDe(d) && puedeVolverAPagar(e, d).ok && (
                <Button sm variante="ghost" icono={<RotateCcw size={14} />} onClick={() => setVuelve(d)}
                  title="Pidió la devolución para pagar lo mismo de otra forma: la cuota vuelve a quedar por cobrar">
                  Vuelve a pagar
                </Button>
              )}
              {vuelveAPagarDe(d) && (() => {
                const p = puedeDeshacerVolverAPagar(e, d);
                return (
                  <Button sm variante="ghost" disabled={!p.ok} onClick={() => setDeshacer(d)} title={p.ok ? "La cuota vuelve a quedar cobrada" : p.texto}>
                    Deshacer
                  </Button>
                );
              })()}
              {d.estado === "propuesta" ? (
                <Button sm variante="secondary" onClick={() => abrirDevolucion({ propuestaId: d.id, ventaId: venta.id })}>Confirmar</Button>
              ) : (
                <IconButton etiqueta="Corregir la devolución" onClick={() => abrirDevolucion({ devolucionId: d.id, ventaId: venta.id })}><Pencil size={14} /></IconButton>
              )}
              <IconButton etiqueta="Borrar la devolución" onClick={() => setBorrar(d)}><Trash2 size={14} /></IconButton>
            </>
          )}
        </div>
      ))}
      {vuelve && <DialogoVolverAPagar e={e} devolucion={vuelve} abierto onCerrar={() => setVuelve(null)} />}
      <Confirmar
        abierto={Boolean(deshacer)} onCerrar={() => setDeshacer(null)}
        titulo="¿Deshacer «vuelve a pagar»?"
        texto={deshacer ? `${nombreCuota(vuelveAPagarDe(deshacer)?.cuotaId ?? "").replace(/^la/, "La")} vuelve a quedar cobrada y la devolución queda como una devolución común.` : ""}
        confirmarTexto="Deshacer" variante="primary"
        onConfirmar={() => { if (deshacer && acciones.deshacerVolverAPagar(deshacer.id)) toast("Listo: la cuota vuelve a quedar cobrada."); setDeshacer(null); }}
      />
      <Confirmar
        abierto={Boolean(borrar)} onCerrar={() => setBorrar(null)}
        titulo="¿Borrar la devolución?"
        texto={`Vuelve a contar lo cobrado y lo comisionado de ${venta.contactoNombre}: Finanzas, la caja y la liquidación se rehacen sin esta devolución.`}
        confirmarTexto="Borrar"
        onConfirmar={() => { if (borrar && acciones.borrarDevolucion(borrar.id)) toast("Devolución borrada."); setBorrar(null); }}
      />
    </div>
  );
}
