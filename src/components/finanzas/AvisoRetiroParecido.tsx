"use client";

import React from "react";
import { Copy } from "lucide-react";
import { Switch } from "@/components/ui/ui";
import { fechaLarga, money } from "@/lib/format";
import { fechaDePago } from "@/lib/gastos";
import { cuentaDelRetiro } from "@/lib/retiros";
import type { EstadoApp, Gasto } from "@/lib/types";

/* «Ya hay un retiro igual cargado» al registrar un retiro (Aldana, 12/12: el de US$ 50.000 quedó cargado en Financiera ARS y en
   Financiera USD). Es un aviso y no una prohibición: a veces es de verdad otro retiro. Para guardarlo hay que marcar «es otro retiro»,
   igual que en una venta idéntica (components/ventas/AvisoVentaIdentica.tsx). */

export function AvisoRetiroParecido({ e, parecidos, confirmado, onConfirmar }: {
  e: EstadoApp; parecidos: Gasto[];
  confirmado: boolean; onConfirmar: (si: boolean) => void;
}) {
  if (parecidos.length === 0) return null;
  const r = parecidos[0];
  return (
    <div className="aviso-duplicado" role="alert">
      <div className="aviso-duplicado__fila">
        <Copy size={16} aria-hidden />
        <span className="aviso-duplicado__texto">
          <strong>Ya hay un retiro igual cargado: </strong>
          {money(r.monto, e.ajustes.monedaBase, 2)} · {fechaLarga(fechaDePago(r))} · {cuentaDelRetiro(r, e.procesadores)}
          <span className="t-subtle">
            {parecidos.length > 1 ? ` y ${parecidos.length - 1} más` : ""}.
            {" "}Si es el mismo, no lo cargues de nuevo: si lo cargaste en otra cuenta, corregilo desde la tabla de retiros.
          </span>
        </span>
      </div>
      <div className="row-3">
        <Switch checked={confirmado} onChange={onConfirmar} etiqueta="Es otro retiro: registrarlo igual" />
        <span className="t-body"><strong>Es otro retiro</strong> — registrarlo igual</span>
      </div>
    </div>
  );
}
