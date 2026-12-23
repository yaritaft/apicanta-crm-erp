"use client";

import React, { useState } from "react";
import { SelectorOpciones } from "@/components/crm/Editores";
import type { OpcionCrm } from "@/lib/types";
import { PastillaEstado } from "./EstadoLlamada";

/** Un casillero con opciones de color que todavía no se guarda solo: a lo ancho, como un campo de formulario, igual que EstadoEditable pero
    para lo que no es un estado de la llamada de venta (los resells, en el cierre del día). */
export function Casillero<V extends string>({ titulo, valor, opciones, vacio, onElegir }: {
  titulo: string; valor: V | "" | null; opciones: { valor: V; nombre: string; color: OpcionCrm["color"] }[]; vacio: string; onElegir: (v: V) => void;
}) {
  const [ancla, setAncla] = useState<HTMLButtonElement | null>(null);
  const [abierto, setAbierto] = useState(false);
  const elegida = opciones.find((o) => o.valor === valor);
  return (
    <>
      <button
        ref={setAncla} type="button" className={`estado-boton estado-boton--bloque${abierto ? " estado-boton--abierto" : ""}`}
        aria-haspopup="listbox" aria-expanded={abierto} aria-label={`${titulo}: ${elegida?.nombre ?? "sin cargar"}. Cambiar`} title={`Cambiar ${titulo.toLowerCase()}`}
        onClick={(ev) => { ev.stopPropagation(); setAbierto((v) => !v); }} onKeyDown={(ev) => ev.stopPropagation()}
      >
        {elegida ? <PastillaEstado texto={elegida.nombre} color={elegida.color} grande /> : <span className="estado__vacio">{vacio}</span>}
      </button>
      {abierto && (
        <SelectorOpciones
          ancla={ancla} opciones={opciones.map((o) => ({ nombre: o.nombre, color: o.color }))} valor={elegida?.nombre ?? ""} ancho={Math.max(230, ancla?.offsetWidth ?? 0)}
          onElegir={(n) => { setAbierto(false); const o = opciones.find((x) => x.nombre === n); if (o) onElegir(o.valor); }} onCerrar={() => setAbierto(false)}
        />
      )}
    </>
  );
}
