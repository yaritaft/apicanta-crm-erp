"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { sinTildes } from "@/lib/crm";
import { ofrecidas } from "@/lib/estados";
import type { OpcionCrm } from "@/lib/types";
import { Chip, Flotante } from "./piezas";

/* ==================================================================
   Los editores de una celda: la lista de opciones (con el buscador
   «Encuentra una opción», como Airtable) y el texto largo, que se abre
   en una caja más grande encima de la celda.
   ================================================================== */

export function SelectorOpciones({
  ancla, opciones, valor, onElegir, onCerrar, inicial = "", ancho, cubrir, multiple,
}: {
  ancla: HTMLElement | null;
  opciones: OpcionCrm[];
  valor: string;
  onElegir: (nombre: string) => void;
  onCerrar: () => void;
  /* La tecla con la que se abrió: arranca buscando eso. */
  inicial?: string;
  ancho?: number;
  cubrir?: boolean;
  /* Se pueden tener varias a la vez: `valor` trae las elegidas separadas por coma, cada clic suma o saca una y la lista
     queda abierta (se cierra al hacer clic afuera). */
  multiple?: boolean;
}) {
  const [q, setQ] = useState(inicial);
  const elegidas = multiple ? valor.split(",").map((x) => x.trim()).filter(Boolean) : [valor];
  /* Un estado oculto no se ofrece (Ajustes → CRM), salvo el que la celda ya
     tiene: se sigue viendo y sigue elegido. */
  const visibles = ofrecidas(opciones, valor);
  const lista = visibles.filter((o) => sinTildes(o.nombre).includes(sinTildes(q.trim())) || Boolean(o.grupo && sinTildes(o.grupo).includes(sinTildes(q.trim()))));
  /* Abierta escribiendo, la resaltada es la primera que coincide; si no, la
     que ya tenía la celda. */
  const [i, setI] = useState(() => (inicial ? 0 : Math.max(0, visibles.findIndex((o) => elegidas.includes(o.nombre)))));
  const listaRef = useRef<HTMLDivElement>(null);
  const k = Math.min(i, Math.max(0, lista.length - 1));

  useEffect(() => {
    listaRef.current?.querySelector<HTMLElement>(`[data-i="${k}"]`)?.scrollIntoView({ block: "nearest" });
  }, [k]);

  return (
    <Flotante ancla={ancla} onCerrar={onCerrar} ancho={ancho} className="crm-selector" arriba={0} cubrir={cubrir}>
      <input
        autoFocus className="crm-selector__buscar" placeholder="Encuentra una opción"
        value={q} aria-label="Buscar una opción"
        onChange={(ev) => { setQ(ev.target.value); setI(0); }}
        onKeyDown={(ev) => {
          if (ev.key === "ArrowDown") { ev.preventDefault(); setI(Math.min(k + 1, lista.length - 1)); }
          else if (ev.key === "ArrowUp") { ev.preventDefault(); setI(Math.max(k - 1, 0)); }
          else if (ev.key === "Enter") { ev.preventDefault(); if (lista[k]) onElegir(lista[k].nombre); }
          else if (ev.key === "Tab") { ev.preventDefault(); onCerrar(); }
        }}
      />
      <div className="crm-selector__lista" role="listbox" ref={listaRef}>
        {lista.map((o, n) => (
          <React.Fragment key={o.nombre}>
          {o.grupo && o.grupo !== lista[n - 1]?.grupo && <div className="crm-selector__grupo" role="presentation">{o.grupo}</div>}
          <div
            data-i={n} role="option" aria-selected={elegidas.includes(o.nombre)}
            className={`crm-selector__op${n === k ? " crm-selector__op--activa" : ""}`}
            onMouseEnter={() => setI(n)}
            onMouseDown={(ev) => { ev.preventDefault(); onElegir(o.nombre); }}
          >
            <Chip texto={o.nombre} color={o.color} />
            {elegidas.includes(o.nombre) && <Check size={14} className="crm-selector__check" aria-hidden />}
          </div>
          </React.Fragment>
        ))}
        {lista.length === 0 && <div className="crm-selector__vacio">Ninguna opción coincide</div>}
      </div>
    </Flotante>
  );
}

/* El texto largo se edita en una caja que tapa la celda y se estira hacia
   abajo, como el de Airtable. Esc y el clic afuera guardan: no hay botón
   Guardar, igual que en una planilla. */
export function EditorTextoLargo({ ancla, valor, inicial, onGuardar, onCerrar, titulo }: {
  ancla: HTMLElement | null;
  valor: string;
  inicial?: string;
  onGuardar: (texto: string) => void;
  onCerrar: () => void;
  titulo: string;
}) {
  const [t, setT] = useState(inicial !== undefined ? valor + inicial : valor);
  const hecho = useRef(false);
  const ultimo = useRef(t);
  ultimo.current = t;
  const ref = useRef<HTMLTextAreaElement>(null);
  const cerrar = () => {
    if (hecho.current) return;
    hecho.current = true;
    if (t !== valor) onGuardar(t);
    onCerrar();
  };
  /* Si se cierra desde afuera (se scrolleó la grilla), lo escrito se guarda. */
  useEffect(() => () => {
    if (!hecho.current && ultimo.current !== valor) onGuardar(ultimo.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const ancho = Math.max(360, ancla?.offsetWidth ?? 0);
  return (
    <Flotante ancla={ancla} onCerrar={cerrar} ancho={ancho} className="crm-largo" cubrir>
      <textarea
        ref={ref} value={t} aria-label={titulo} rows={7}
        onChange={(ev) => setT(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); cerrar(); }
          if (ev.key === "Tab") { ev.preventDefault(); cerrar(); }
        }}
      />
      <div className="crm-largo__pie">⌘ Enter o Esc para guardar</div>
    </Flotante>
  );
}
