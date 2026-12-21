"use client";

import React from "react";
import { Copy, ExternalLink, Link2 } from "lucide-react";
import { Button } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import { copiarTexto } from "@/components/ui/Telefono";
import type { LinkUnoAUno } from "@/lib/links-uno-a-uno";
import { FilaServicio } from "./FilaServicio";

/* El link para que el alumno agende su 1 a 1 (lib/links-uno-a-uno.ts), con copiar y abrir. Dice si lo que agenda llega solo a
   la ficha o hay que anotarlo: Calendly avisa, Google Calendar no. */
export function LinkParaAgendar({ link }: { link: LinkUnoAUno }) {
  const toast = useToast();
  const copiar = async () => {
    const ok = await copiarTexto(link.url);
    toast(ok ? `Link de ${link.con} copiado: pegalo en su WhatsApp.` : "No se pudo copiar.", ok ? "ok" : "err");
  };
  return (
    <FilaServicio icono={<Link2 size={15} />} rotulo={`Link para agendar con ${link.con}`}
      detalle={link.llegaSolo ? "Lo que agenda llega solo a esta ficha" : "No llega solo: anotá la sesión abajo"}>
      <Button sm variante="ghost" icono={<Copy size={13} />} onClick={() => void copiar()} title={link.url}>Copiar link</Button>
      <a className="hk-btn hk-btn--ghost hk-btn--sm" style={{ padding: 0, width: 32 }} href={link.url} target="_blank" rel="noopener noreferrer" title={`Abrir: ${link.url}`} aria-label={`Abrir la agenda de ${link.con}`}>
        <ExternalLink size={13} aria-hidden />
      </a>
    </FilaServicio>
  );
}
