"use client";

import React, { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button, Field, Select } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import { acciones } from "@/lib/store";
import { fechaLarga, money } from "@/lib/format";
import { puedeVolverAPagar } from "@/lib/vuelve-a-pagar";
import type { Cuota, Devolucion, EstadoApp } from "@/lib/types";

/* ==================================================================
   «Vuelve a pagar» (lib/vuelve-a-pagar.ts): la devolución se hizo para que
   el cliente pague lo mismo de otra forma. Se elige qué cuota se vuelve a
   deber (la del cobro devuelto, si la pasarela lo dijo) y se explica qué
   pasa antes de hacerlo: la cuota queda por cobrar, el pago nuevo se ata
   ahí y la devolución sigue restando como siempre.
   ================================================================== */

const nombreCuota = (c: Cuota) => (c.esReserva ? "La reserva" : `La cuota ${c.numero}`);

export function DialogoVolverAPagar({ e, devolucion, abierto, onCerrar, alHacerlo }: {
  e: EstadoApp; devolucion: Devolucion; abierto: boolean; onCerrar: () => void;
  /* Lo que sigue después (en Conciliación: atar el cobro nuevo en el mismo paso). */
  alHacerlo?: (cuotaId: string) => void;
}) {
  const toast = useToast();
  const puede = puedeVolverAPagar(e, devolucion);
  const cuotas = puede.ok ? puede.cuotas : [];
  const [elegida, setElegida] = useState<string>(cuotas[0]?.cuota.id ?? "");
  const cuota = cuotas.find((x) => x.cuota.id === elegida)?.cuota ?? cuotas[0]?.cuota;
  const M = (n: number) => money(n, devolucion.moneda, 2);
  const venta = e.ventas.find((v) => v.id === devolucion.ventaId);
  const quien = venta?.contactoNombre ?? "el cliente";

  function hacer() {
    if (!cuota) return;
    if (!acciones.volverAPagar(devolucion.id, cuota.id)) { toast("No se pudo marcar: volvé a abrir la ficha y probá de nuevo.", "err"); return; }
    if (alHacerlo) alHacerlo(cuota.id);
    else toast(`${nombreCuota(cuota)} vuelve a estar por cobrar: cuando entre el pago nuevo, atalo ahí.`);
    onCerrar();
  }

  return (
    <Modal
      abierto={abierto} onCerrar={onCerrar}
      titulo="Vuelve a pagar lo devuelto"
      sub={`${quien} · devolución de ${M(devolucion.monto)} del ${fechaLarga(devolucion.fecha)}`}
      pie={
        <>
          <Button variante="ghost" onClick={onCerrar}>Cancelar</Button>
          <span className="spacer" />
          <Button variante="primary" disabled={!cuota} onClick={hacer}>
            {alHacerlo ? "Reabrir la cuota y atar este cobro" : "Reabrir la cuota"}
          </Button>
        </>
      }
    >
      {!puede.ok ? (
        <p className="t-body t-muted">{puede.texto}</p>
      ) : (
        <div className="stack-3">
          <p className="t-body t-muted" style={{ margin: 0 }}>
            Es para cuando pidió la devolución para pagar lo mismo de otra forma (otra tarjeta, otro medio).
            {cuota ? ` ${nombreCuota(cuota)} vuelve a quedar por cobrar ${M(devolucion.monto)}` : ""}
            {alHacerlo ? " y este cobro se ata ahí." : " y el pago nuevo se ata ahí como cualquier cobro."}
          </p>
          {cuotas.length > 1 && (
            <Field label="Qué cuota se vuelve a deber">
              <Select
                value={elegida} aria-label="Qué cuota se vuelve a deber"
                onChange={(ev) => setElegida(ev.target.value)}
                opciones={cuotas.map((x) => ({
                  valor: x.cuota.id,
                  texto: `${nombreCuota(x.cuota)} · cobrada ${M(x.cubierto)}${x.delCobro ? " · es la del cobro devuelto" : ""}`,
                }))}
              />
            </Field>
          )}
          <p className="t-sm t-subtle" style={{ margin: 0 }}>
            La devolución sigue restando en la caja y en la comisión, y el pago nuevo suma como cualquier cobro: así queda lo que pasó con la plata.
            Si te equivocaste, se deshace desde la misma devolución mientras el pago nuevo no haya entrado.
          </p>
        </div>
      )}
    </Modal>
  );
}
