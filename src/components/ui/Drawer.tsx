"use client";

import React, { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, X } from "lucide-react";
import { IconButton } from "./ui";

/* Los Drawers abiertos, en el orden en que se abrieron: el último es el de arriba. */
const PILA: symbol[] = [];
let cuerpoAntes = "";

/* El ancho elegido de cada panel ampliable, recordado en este navegador. */
const claveAncho = (k: string) => `apicanta:panel-amplio:${k}`;
function leerAmplio(k?: string, deEntrada = false): boolean {
  if (!k || typeof window === "undefined") return false;
  try { const v = window.localStorage.getItem(claveAncho(k)); return v === null ? deEntrada : v === "1"; } catch { return deEntrada; }
}

export function Drawer({ abierto, onCerrar, titulo, sub, children, pie, cabecera, emergente, ampliable, amplioDeEntrada, clase }: {
  abierto: boolean; onCerrar: () => void; titulo: string; sub?: string;
  children: React.ReactNode; pie?: React.ReactNode; cabecera?: React.ReactNode;
  /* Como ventana en el medio de la pantalla y no como panel de costado (el
     detalle de un anuncio). Es la misma capa: una ficha que se abra desde
     adentro queda arriba, como con el panel. */
  emergente?: boolean;
  /* Con un nombre, el panel suma el botón para agrandarlo casi a toda la pantalla y se acuerda de cómo lo dejaste
     (el panel de una llamada del QC, que lleva la grabación arriba). */
  ampliable?: string;
  /* Si nunca se eligió el ancho, abre agrandado (el panel del QC, que se lee a dos columnas). */
  amplioDeEntrada?: boolean;
  /* Una clase más para el panel (su ancho normal, por ejemplo). */
  clase?: string;
}) {
  const [amplio, setAmplio] = useState(() => leerAmplio(ampliable, amplioDeEntrada));
  const alternarAmplio = () => setAmplio((a) => {
    try { if (ampliable) window.localStorage.setItem(claveAncho(ampliable), a ? "0" : "1"); } catch { /* sin almacenamiento: sólo por ahora */ }
    return !a;
  });
  /* El cierre va en una ref: muchas pantallas pasan una función nueva en cada render y, si fuera dependencia del efecto,
     el Drawer de abajo volvería a la cima de la pila con cualquier render. */
  const cerrarRef = useRef(onCerrar);
  useEffect(() => { cerrarRef.current = onCerrar; });
  useEffect(() => {
    if (!abierto) return;
    /* Con dos abiertos (el detalle de una celda y, encima, el informe de una llamada) Esc cierra sólo el de arriba, y no
       cierra nada mientras haya un calendario o menú flotante abierto (como el Modal). Antes cerraba todos de una (07/12). */
    const yo = Symbol("drawer");
    if (!PILA.length) cuerpoAntes = document.body.style.overflow;
    PILA.push(yo);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || PILA[PILA.length - 1] !== yo || document.querySelector("[data-flotante-abierto]")) return;
      cerrarRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      PILA.splice(PILA.indexOf(yo), 1);
      /* El scroll de la página vuelve cuando se cierra el último, en el orden que sea. */
      if (!PILA.length) document.body.style.overflow = cuerpoAntes;
    };
  }, [abierto]);

  if (!abierto) return null;

  return (
    <>
      <div className={`drawer-backdrop${emergente ? " drawer-backdrop--pop" : ""}`} onClick={onCerrar} />
      <aside className={`drawer${emergente ? " drawer--pop" : ""}${clase ? ` ${clase}` : ""}${amplio && ampliable ? " drawer--amplio" : ""}`} role="dialog" aria-modal="true" aria-label={titulo}>
        <div className="drawer__head">
          <div style={{ minWidth: 0, flex: 1 }}>
            {cabecera ?? (
              <>
                <h2 className="t-h2 truncate">{titulo}</h2>
                {sub && <p className="t-sm t-subtle" style={{ marginTop: 2 }}>{sub}</p>}
              </>
            )}
          </div>
          {ampliable && (
            <IconButton etiqueta={amplio ? "Achicar el panel" : "Agrandar el panel"} onClick={alternarAmplio} className="drawer__amplio">
              {amplio ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </IconButton>
          )}
          <IconButton etiqueta="Cerrar" onClick={onCerrar}><X size={18} /></IconButton>
        </div>
        <div className="drawer__body">{children}</div>
        {pie && <div className="drawer__foot">{pie}</div>}
      </aside>
    </>
  );
}

export function Dato({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children ?? "—"}</dd>
    </>
  );
}
