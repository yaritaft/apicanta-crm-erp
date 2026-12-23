"use client";

import React from "react";
import { Check, ShoppingBag, UserRoundCheck } from "lucide-react";
import { Button } from "@/components/ui/ui";
import { diaDeNegocio } from "@/lib/dia-negocio";
import type { Sesion } from "@/lib/types";
import { textoFecha } from "./FiltroColumna";
import { HORA, nombreDePila } from "./eod-textos";

/** La puerta de la venta en el cierre del día: una compra (de una llamada de venta o de un resell) pide su venta cargada, o avisar que la
    carga otra persona. `conPuerta` falso: se ofrece cargarla, sin pedirla. */
export function VentaDelCierre({ nombre, venta, conPuerta, porOtro, avisadaPor, puedeAvisar = true, onVender, onPorOtro }: {
  nombre: string;
  /* La venta que ya está cargada, dicha. */
  venta?: string;
  conPuerta: boolean;
  porOtro: boolean;
  /* Quién avisó que la carga otra persona, y cuándo (ya guardado en la llamada). */
  avisadaPor?: Sesion["ventaPorOtro"];
  puedeAvisar?: boolean;
  onVender: () => void;
  onPorOtro: (v: boolean) => void;
}) {
  return (
    <div className="crm-eod__bloque">
      {venta ? (
        <p className="crm-eod__ok"><Check size={16} /> La venta ya está cargada: {venta}. Ya es cliente.</p>
      ) : conPuerta && porOtro ? (
        <>
          <p className="crm-eod__ok crm-eod__ok--aviso">
            <UserRoundCheck size={16} aria-hidden /> La venta la carga otra persona.
          </p>
          <p className="t-sm t-subtle">
            Quedó anotado{avisadaPor ? ` (${avisadaPor.por}, ${textoFecha(diaDeNegocio(avisadaPor.en))} ${HORA.format(new Date(avisadaPor.en))} hs)` : ": al pasar a la siguiente se guarda quién lo avisó y cuándo"}.
            Mientras no esté cargada, la llamada sigue figurando como compra sin venta en el CRM.
          </p>
          <div className="row-wrap" style={{ gap: 12 }}>
            <Button variante="secondary" sm icono={<ShoppingBag size={15} />} onClick={() => { onPorOtro(false); onVender(); }}>Mejor la cargo yo</Button>
            <button type="button" className="link t-sm" onClick={() => onPorOtro(false)}>Deshacer el aviso</button>
          </div>
        </>
      ) : (
        <>
          <Button variante="primary" icono={<ShoppingBag size={16} />} onClick={onVender}>Cargar la venta</Button>
          <p className="t-sm t-subtle">
            Se abre el asistente de venta con {nombreDePila(nombre)} y el closer ya elegidos. Al guardarla pasa a cliente.
            {conPuerta ? " Para pasar a la siguiente llamada tiene que estar cargada." : " Si la carga otra persona, seguí."}
          </p>
          {conPuerta && puedeAvisar && (
            <>
              <button type="button" className="link t-sm" onClick={() => onPorOtro(true)}>La carga otra persona</button>
              <p className="t-sm t-subtle" style={{ marginTop: -4 }}>Es la única salida, y queda anotado quién lo avisó y cuándo.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
