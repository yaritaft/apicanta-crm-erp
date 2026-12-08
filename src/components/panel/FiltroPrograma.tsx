"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Package } from "lucide-react";
import type { GrupoProgramas } from "@/lib/filtro-programa";

/* Qué se cuenta como cierre: todo, un tipo (mentorías, downsells, upsells)
   o un producto. Va al lado de FiltroSegmento y se combina con él
   (Hackear AI que entró por VSL YOUTUBE). Corta las ventas, no las
   llamadas: todas las llamadas son para la mentoría (lib/filtro-programa.ts). */
export function FiltroPrograma({ valor, nombre, grupos, onCambiar }: {
  valor: string | undefined;
  nombre: string | null;
  grupos: GrupoProgramas[];
  onCambiar: (v: string | null) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);

  useLayoutEffect(() => {
    if (!abierto) { setDx(0); return; }
    const r = pop.current?.getBoundingClientRect();
    if (!r) return;
    if (r.right > window.innerWidth - 8) setDx(window.innerWidth - 8 - r.right);
    else if (r.left < 8) setDx(8 - r.left);
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    const clicAfuera = (ev: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(ev.target as Node)) setAbierto(false);
    };
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", clicAfuera);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", clicAfuera); document.removeEventListener("keydown", esc); };
  }, [abierto]);

  const elegir = (v: string | null) => { onCambiar(v); setAbierto(false); };

  const Opcion = ({ activo, titulo, sub, onClick }: { activo: boolean; titulo: string; sub?: string; onClick: () => void }) => (
    <button type="button" role="option" aria-selected={activo} aria-pressed={activo} className="fw-item" onClick={onClick}>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span className="fw-titulo">{titulo}</span>
        {sub && <span className="fw-sub">{sub}</span>}
      </span>
      <span className="kpis-vista-check">{activo && <Check size={16} />}</span>
    </button>
  );

  return (
    <div ref={raiz} style={{ position: "relative" }} data-flotante-abierto={abierto ? "" : undefined}>
      <button
        type="button" className={`dp-pill${abierto ? " dp-pill--open" : ""}${valor ? " kpis-comparar--on" : ""}`}
        aria-expanded={abierto} aria-haspopup="listbox" onClick={() => setAbierto((v) => !v)}
        title="Qué ventas cuentan como cierre. Las llamadas son las mismas: todas son para la mentoría."
      >
        <Package size={14} />
        {nombre ?? "Todos los programas"}
        <span className="dp-caret">▾</span>
      </button>

      {abierto && (
        <div
          ref={pop} className="fw-pop kpis-vista-pop kpis-segmento-pop" role="listbox" aria-label="Programa"
          style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        >
          <div className="fw-lista kpis-segmento-lista">
            <Opcion activo={!valor} titulo="Todos los programas" sub="Cualquier venta cuenta como cierre" onClick={() => elegir(null)} />
            {grupos.map((g) => (
              <React.Fragment key={g.titulo}>
                <div className="kpis-vista-titulo">{g.titulo}</div>
                {g.opciones.map((o) => (
                  <Opcion key={o.valor} activo={valor === o.valor} titulo={o.titulo} sub={o.sub} onClick={() => elegir(o.valor)} />
                ))}
              </React.Fragment>
            ))}
            <p className="t-sm t-subtle" style={{ padding: "8px 10px" }}>
              Las llamadas no cambian: la que terminó en un downsell sigue contando como llamada, pero sólo es cierre si compró lo que elegiste.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
