"use client";

/* Proyectos y tareas — el cascarón: abre y cierra el detalle con `?tarea=<id>` en la URL
   (un link a una tarea se pega en el chat o llega por la campanita y abre lo mismo) y da
   el aviso de abajo. Como el de Blue OS (components/tareas/TareasShell.tsx), cambia la URL
   con `history.replaceState`, sin ir al servidor. Acá no hay que pedir el detalle a una
   API: la tarea ya está en memoria (store local-first), así que abrir es instantáneo. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { ID } from "@/lib/types";
import { useAviso } from "./piezas";
import { DetalleTarea } from "./DetalleTarea";
import "./bt2.css";

type Ctx = { abrir: (id: ID) => void; cerrar: () => void; seleccionada: ID | null; avisar: (m: string) => void };
const TareasCtx = createContext<Ctx>({ abrir: () => {}, cerrar: () => {}, seleccionada: null, avisar: () => {} });
export const useTareas = () => useContext(TareasCtx);

function ponerTareaEnUrl(id: ID | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("tarea", id); else url.searchParams.delete("tarea");
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export function TareasShell({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  const enUrl = params.get("tarea");
  /* Lo pedido con un clic gana mientras la URL no se movió; apenas cambia, manda la URL. */
  const [pedida, setPedida] = useState<{ id: ID | null; desde: string | null } | null>(null);
  const abierta = pedida && pedida.desde === enUrl ? pedida.id : enUrl;
  if (pedida && pedida.desde !== enUrl) setPedida(null);
  const { avisar, nodo: aviso } = useAviso();

  const abrir = useCallback((id: ID) => { setPedida({ id, desde: enUrl }); ponerTareaEnUrl(id); }, [enUrl]);
  const cerrar = useCallback(() => { setPedida({ id: null, desde: enUrl }); ponerTareaEnUrl(null); }, [enUrl]);

  /* Esc cierra el panel (salvo que un menú o un campo ya lo haya usado). */
  useEffect(() => {
    if (!abierta) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("input, textarea, [role='dialog']")) return;
      cerrar();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [abierta, cerrar]);

  const ctx = useMemo<Ctx>(() => ({ abrir, cerrar, seleccionada: abierta, avisar }), [abrir, cerrar, abierta, avisar]);
  return (
    <TareasCtx.Provider value={ctx}>
      <div className="bt2 bt2-erp">
        <div className="bt2-main">{children}</div>
        {abierta && <DetalleTarea key={abierta} id={abierta} onCerrar={cerrar} />}
        {aviso}
      </div>
    </TareasCtx.Provider>
  );
}
