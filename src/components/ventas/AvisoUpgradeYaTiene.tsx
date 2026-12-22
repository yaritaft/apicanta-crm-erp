"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/ui";
import { fechaLarga } from "@/lib/format";
import { nube } from "@/lib/supabase";
import { compraQueYaLoIncluye, PRODUCTO_PARA_MAS_MESES, UPGRADE_A_HACKEAR_AI, type CompraPrevia } from "@/lib/upgrade-ya-tiene";
import type { EstadoApp } from "@/lib/types";

/* «Upgrade AI» a quien ya tiene Hackear AI (Liliana y Manuel, 22/12: Rafael Landa). El upgrade es para pasar de Hackear IT o del Downsell a
   Hackear AI; a Rafael, que ya lo tenía y terminó sus 3 meses, Dante le vendió más mentoría y la cargó como upgrade. La app le reinició
   3 meses y Lili y Manuel leyeron dos cosas distintas de la misma venta. Es un aviso, no un freno: con un toque pasa a «Resell Mentoría»,
   y en el paso del valor se eligen los meses.

   El closer ve sólo sus ventas: la compra anterior puede ser de otro closer (la de Rafael era de Valentín). Por eso se le pregunta a la
   base (supabase/meses-de-la-venta-22-12.sql → compra_de_hackear_ai), que devuelve sólo el servicio y la fecha. */

export function AvisoUpgradeYaTiene({ contactoId, productoId, nombre, e, onCambiar }: {
  contactoId?: string; productoId: string; nombre: string; e: EstadoApp; onCambiar: (productoId: string) => void;
}) {
  const esUpgrade = productoId === UPGRADE_A_HACKEAR_AI;
  const local = esUpgrade && contactoId ? compraQueYaLoIncluye(e.ventas, e.productos, contactoId) : null;
  const [remota, setRemota] = useState<{ de: string; compra: CompraPrevia | null } | null>(null);

  useEffect(() => {
    if (!esUpgrade || !contactoId || !nube) return;
    let vivo = true;
    void nube.rpc("compra_de_hackear_ai", { p_contacto: contactoId }).then((r) => {
      if (!vivo || r.error) return;
      const d = r.data as { fecha?: string; producto?: string } | null;
      setRemota({ de: contactoId, compra: d?.fecha ? { fecha: d.fecha, producto: d.producto ?? "Hackear AI" } : null });
    });
    return () => { vivo = false; };
  }, [esUpgrade, contactoId]);

  if (!esUpgrade || !contactoId) return null;
  const compra = local ?? (remota?.de === contactoId ? remota.compra : null);
  if (!compra) return null;
  const masMeses = e.productos.find((p) => p.id === PRODUCTO_PARA_MAS_MESES && p.activo);
  const quien = nombre.trim().split(/\s+/)[0] || "Esta persona";
  return (
    <div className="aviso-duplicado" role="alert" data-aviso-upgrade>
      <div className="aviso-duplicado__fila">
        <AlertTriangle size={16} aria-hidden />
        <span className="aviso-duplicado__texto">
          <strong>{quien} ya tiene Hackear AI</strong>: compró {compra.producto} el {fechaLarga(compra.fecha)}.
          <span className="t-subtle">
            {" "}«Upgrade AI» es para pasar de Hackear IT o del Downsell a Hackear AI.
            {masMeses ? ` Si le vendiste más meses de mentoría, es «${masMeses.nombre}» y en el próximo paso elegís por cuántos meses.` : ""}
          </span>
        </span>
      </div>
      {masMeses && (
        <div className="row-3">
          <Button variante="secondary" sm onClick={() => onCambiar(masMeses.id)}>Cambiar a {masMeses.nombre}</Button>
        </div>
      )}
    </div>
  );
}
