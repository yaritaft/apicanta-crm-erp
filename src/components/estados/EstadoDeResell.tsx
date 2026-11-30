"use client";

import React, { useMemo, useState } from "react";
import { useEstado } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { faltaDeLaLlamada, filasResells, resellAbierto, type FilaResell } from "@/lib/clientes-cs";
import { estadoVisible, type EstadoVisible } from "@/lib/estados";
import { CerrarLlamada } from "@/components/mi-panel/CerrarLlamada";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { fechaHora } from "@/lib/format";
import type { Sesion } from "@/lib/types";
import { EstadoDeLlamada } from "./EstadoLlamada";

/* ==================================================================
   El estado de una llamada que no se carga acá (Santi, 30/11: «hay llamadas
   que el closer carga bien, pero aparecen sin cargar o en el estado anterior»):

   - EstadoDeResell: la de resell o de testimonio. Muestra lo que se cargó en
     Resell y, con un clic, abre el mismo «Cerrar la llamada» de Mi panel: se
     carga una sola vez y se ve igual en todos lados.
   - PasoA: la que se reprogramó. Dice a cuándo pasó y cómo terminó esa, y la
     abre.
   ================================================================== */

export function EstadoDeResell({ sesion, ver, grande }: { sesion: Sesion; ver: EstadoVisible; grande?: boolean }) {
  const e = useEstado();
  const { acceso } = useAcceso();
  const [cerrando, setCerrando] = useState<FilaResell | null>(null);
  const r = ver.resell;
  const ahora = Date.now();
  const abierto = Boolean(r && resellAbierto(r, ahora));
  const falta = r && abierto ? faltaDeLaLlamada(r).join(", ") : "";
  const puede = Boolean(r) && puedeEditar(acceso, "resells") && Date.parse(sesion.inicia) <= ahora && !r?.cancelada;
  const pastilla = <EstadoDeLlamada ver={ver} grande={grande} />;
  const titulo = falta ? `Falta: ${falta}. Se carga acá o en la solapa Resell.` : "Lo que se cargó en la solapa Resell";
  if (!puede) return <span className="estado-fijo" title={titulo}>{pastilla}</span>;
  return (
    <>
      <button type="button" className="estado-boton" aria-label={`Resell: ${ver.texto}. Cambiar`} title={titulo}
        onClick={(ev) => { ev.stopPropagation(); setCerrando(filasResells(e).find((f) => f.id === r!.id) ?? null); }}
        onKeyDown={(ev) => ev.stopPropagation()}>
        {pastilla}
      </button>
      {cerrando && <CerrarLlamada fila={cerrando} onCerrar={() => setCerrando(null)} onListo={() => setCerrando(null)} />}
    </>
  );
}

export function PasoA({ ver }: { ver: EstadoVisible }) {
  const e = useEstado();
  const abrirFicha = useAbrirFicha();
  const s = ver.pasoA;
  const como = useMemo(() => (s ? estadoVisible(e, s).texto : ""), [e, s]);
  if (!s) return null;
  return (
    <button type="button" className="link t-sm estado-paso" title="Abrir la llamada que la reemplazó"
      onClick={(ev) => { ev.stopPropagation(); abrirFicha(s.id, "llamadas"); }} onKeyDown={(ev) => ev.stopPropagation()}>
      Pasó al {fechaHora(s.inicia)}{como ? ` · ${como}` : ""}
    </button>
  );
}
