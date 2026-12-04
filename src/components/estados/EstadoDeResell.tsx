"use client";

import React, { useMemo, useState } from "react";
import { useEstado } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { faltaDeLaLlamada, filasResells, resellAbierto, tonoDelResultadoAlumno, type FilaResell } from "@/lib/clientes-cs";
import { colorDeResell, estadoVisible, POR_VENIR, type EstadoVisible } from "@/lib/estados";
import { CerrarLlamada } from "@/components/mi-panel/CerrarLlamada";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { fechaHora } from "@/lib/format";
import type { Sesion } from "@/lib/types";
import { EstadoDeLlamada, PastillaEstado } from "./EstadoLlamada";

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
  const pastilla = <PastillasDeResell ver={ver} grande={grande} />;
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

/** Lo que se cargó en Resell, cada cosa en su casillero (Santi, 04/12): en la de testimonio, si grabó y, aparte, el estado de la llamada,
    porque siempre se le ofrece renovar. Antes iban juntos («Grabó · Alumno vige…») y en la ficha el estado quedaba cortado. Mientras no se
    cargó nada, una sola pastilla (Por venir / Sin cargar). */
export function PastillasDeResell({ ver, grande }: { ver: EstadoVisible; grande?: boolean }) {
  const r = ver.resell;
  const testimonio = ver.clase === "testimonio" || Boolean(ver.testimonio);
  /* Cómo le fue en la mentoría (Santi, 04/12), si se cargó: en la de testimonio no se repite el «Caso de éxito» que ya dice la marca. */
  const mentoria = r?.resultadoAlumno || "";
  if (!r || (!ver.testimonio && !ver.estadoResell && !mentoria) || (!testimonio && !mentoria)) return <EstadoDeLlamada ver={ver} grande={grande} />;
  const futura = Date.parse(r.fechaHora) > Date.now();
  return (
    <span className="estados-resell">
      {testimonio && (
        <span title={ver.testimonio ? `Testimonio: ${ver.testimonio}` : "Falta cargar si grabó el testimonio"}>
          {ver.testimonio
            ? <PastillaEstado texto={ver.testimonio} color={colorDeResell([ver.testimonio])} grande={grande} />
            : <PastillaEstado texto={futura ? POR_VENIR : "¿Grabó?"} color={futura ? "azul1" : "amarillo1"} tenue={futura} grande={grande} />}
        </span>
      )}
      <span title={ver.estadoResell ? `Estado de la llamada: ${ver.estadoResell}` : "Falta cargar el estado de la llamada (si renueva)"}>
        {ver.estadoResell
          ? <PastillaEstado texto={ver.estadoResell} color={colorDeResell(ver.estadoResell.split(" · "))} grande={grande} />
          : <PastillaEstado texto={futura ? POR_VENIR : "Estado sin cargar"} color={futura ? "azul1" : "amarillo1"} tenue={futura} grande={grande} />}
      </span>
      {mentoria && (
        <span title={`Cómo le fue en la mentoría: ${mentoria}`}>
          <PastillaEstado texto={mentoria} color={COLOR_MENTORIA[tonoDelResultadoAlumno(mentoria)]} grande={grande} />
        </span>
      )}
    </span>
  );
}

const COLOR_MENTORIA = { ok: "verde1", malo: "rojo1", aviso: "naranja1" } as const;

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
