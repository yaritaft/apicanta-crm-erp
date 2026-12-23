"use client";

import React from "react";
import { Mic, Phone, MessageCircle } from "lucide-react";
import { copiarTexto } from "@/components/ui/Telefono";
import { useToast } from "@/components/ui/Toast";
import { guardarToque, type Guardado } from "@/lib/follow-ups/cliente";
import { diaAR, horaAR, sumarDias, type Toque } from "@/lib/follow-ups/calculo";
import { textoCanal, type Canal } from "@/lib/follow-ups/criterio";

export function IconoCanal({ canal, size = 15 }: { canal: Canal; size?: number }) {
  const I = canal === "audio" ? Mic : canal === "llamada" ? Phone : MessageCircle;
  return <I size={size} aria-hidden />;
}
export const CanalFu = ({ canal }: { canal: Canal }) => <span className="fu-canal"><IconoCanal canal={canal} size={14} /> {textoCanal(canal)}</span>;

const DIA_CORTO = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "short", day: "numeric", month: "short" });
/** «Hoy 18:00», «Mañana 10:30», «Ayer», «jue 24 dic 10:30». */
export function cuandoTexto(iso: string, ahora: number): string {
  const ms = Date.parse(iso), dia = diaAR(ms), hoy = diaAR(ahora);
  const cual = dia === hoy ? "Hoy" : dia === sumarDias(hoy, 1) ? "Mañana" : dia === sumarDias(hoy, -1) ? "Ayer" : DIA_CORTO.format(ms).replace(/[.,]/g, "");
  return `${cual} ${horaAR(ms)}`;
}

/** Los avisos y las acciones de un paso: las mismas en la lista y en el panel. */
export function useAccionesFu() {
  const toast = useToast();
  const avisar = (r: Guardado, bien?: string) => { if (!r.ok) toast(r.error, "err"); else if (bien) toast(bien); return r.ok; };
  return {
    toast, avisar,
    copiar: async (t: Pick<Toque, "mensaje" | "canal">) => {
      if (await copiarTexto(t.mensaje)) toast(t.canal === "audio" ? "Guion copiado." : "Mensaje copiado.");
      else toast("No se pudo copiar.", "err");
    },
    hecho: async (t: Toque) => avisar(await guardarToque(t, { estado: "hecho" }), "Listo: queda anotado como hecho."),
    saltear: async (t: Toque) => avisar(await guardarToque(t, { estado: "salteado" }), "Paso salteado."),
  };
}
