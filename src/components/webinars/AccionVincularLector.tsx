"use client";

import React from "react";
import Link from "next/link";
import { Lock, QrCode } from "lucide-react";
import { useAcceso } from "@/lib/acceso";
import { puedeVincularWhatsapp, type EstadoLector } from "@/lib/whatsapp";

/* ==================================================================
   Qué hacer cuando el lector perdió la vinculación con WhatsApp, a la vista
   de quien lo ve (Formularios, Webinars, Dashboard): quién lo arregla y adónde ir.

   El 14/12/2026 Manuel vio «Esperando que lo escaneen» en Formularios y no había
   forma de saber quién tenía que hacer qué, ni desde qué número se lee. Ahora:
   - quien edita Ajustes tiene el botón que abre el código QR;
   - los demás ven que sólo un dueño puede abrirlo;
   - para todos, quién lo escanea: quien tenga el teléfono del número del lector.
   ================================================================== */

export function AccionVincularLector({ estado }: { estado: EstadoLector }) {
  const { acceso } = useAcceso();
  const puede = puedeVincularWhatsapp(acceso);
  const hayQueVincular = estado.tipo === "esperando-qr";
  const hayQueMirar = !hayQueVincular && estado.alarma && (estado.tipo === "cerrado" || estado.tipo === "reconectando" || estado.tipo === "caido");
  if (!hayQueVincular && !hayQueMirar) return null;

  return (
    <div className="wa-accion" data-testid="accion-vincular-lector">
      {puede ? (
        <Link href="/ajustes?seccion=whatsapp" className="hk-btn hk-btn--secondary hk-btn--sm">
          <QrCode size={14} aria-hidden /> {hayQueVincular ? "Abrir el código para vincular" : "Ver el estado del lector"}
        </Link>
      ) : (
        <span className="t-sm t-subtle wa-accion__sin-permiso"><Lock size={14} aria-hidden /> El código sólo lo ve un dueño: avisale que abra Ajustes → WhatsApp.</span>
      )}
      {hayQueVincular && (
        <span className="t-sm t-subtle">
          Lo escanea quien tenga el teléfono del número del lector: WhatsApp → Dispositivos vinculados → Vincular un dispositivo. Si no está a mano, se puede compartir la pantalla en una videollamada.
        </span>
      )}
    </div>
  );
}
