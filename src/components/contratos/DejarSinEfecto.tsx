"use client";

import React, { useState } from "react";
import { ModalForm } from "@/components/ui/Modal";
import { Field, Input } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import type { Contrato } from "@/lib/contratos";
import { pedirContrato } from "./cliente";

/* ==================================================================
   Un contrato que no va más (Manuel, 01/12): el que todavía no firmó se anula en PandaDoc; el firmado, que PandaDoc no deja anular, queda
   «Sin efecto» en la app. Lo usan la tarjeta del contrato y «Eliminar venta».
   ================================================================== */

export function DejarSinEfecto({ contrato, nombre, motivoInicial = "", onCerrar, onListo }: {
  contrato: Contrato; nombre: string; motivoInicial?: string; onCerrar: () => void; onListo: () => void;
}) {
  const toast = useToast();
  const [motivo, setMotivo] = useState(motivoInicial);
  const [guardando, setGuardando] = useState(false);
  const firmado = contrato.estado === "firmado";

  async function guardar() {
    if (guardando) return;
    setGuardando(true);
    try {
      await pedirContrato({ accion: firmado ? "sin-efecto" : "anular", id: contrato.id, motivo: motivo.trim() });
      toast(firmado ? "El contrato quedó sin efecto." : "Contrato anulado.");
      onListo();
      onCerrar();
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo.", "err");
      setGuardando(false);
    }
  }

  return (
    <ModalForm
      abierto onCerrar={onCerrar} onGuardar={() => void guardar()}
      titulo={firmado ? "¿Dejar el contrato sin efecto?" : "¿Anular el contrato?"}
      sub={nombre}
      guardarTexto={guardando ? "Guardando…" : firmado ? "Dejar sin efecto" : "Anular contrato"}
      puedeGuardar={!guardando && motivo.trim().length >= 3}
    >
      <p className="t-sm t-muted">
        {firmado
          ? "Ya está firmado y PandaDoc no deja anularlo: acá deja de contar y figura «Sin efecto», con su PDF y quién lo hizo. Al cliente no le llega nada y sus accesos no se tocan (se sacan en Servicio → Accesos)."
          : "Queda vencido en PandaDoc y el link deja de servir. Si hace falta, después se manda uno nuevo."}
      </p>
      <Field label="Motivo" ayuda="Queda en el historial del contrato.">
        <Input value={motivo} onChange={(ev) => setMotivo(ev.target.value)} placeholder="Ej.: salió el de otro programa" maxLength={200} autoFocus />
      </Field>
    </ModalForm>
  );
}
