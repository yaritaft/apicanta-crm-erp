"use client";

import { useEffect, useState } from "react";
import { acciones, escrituraPendiente, estadoSync, leerDeLaNube, refrescarSiHaceRato } from "@/lib/store";
import { nube } from "@/lib/supabase";

/* Cómo se mantiene al día el Dashboard en vivo, sin recargar:
   - Las llamadas y los resells llegan al instante: la base avisa (Realtime,
     como el CRM) y se trae esa fila sola.
   - Las ventas, los cobros y las cuotas no avisan (no están publicadas en
     Realtime): mientras la pantalla está a la vista se trae todo cada
     REFRESCO ms, y al volver a la pestaña si pasó un rato.
   Devuelve si la conexión en vivo está prendida. */

const REFRESCO = 60_000;
const TABLAS = ["sesiones", "resells"] as const;

export function useEnVivo(): boolean {
  const [conectado, setConectado] = useState(false);

  useEffect(() => {
    const visible = () => document.visibilityState === "visible";
    const t = window.setInterval(() => { if (visible()) refrescarSiHaceRato(REFRESCO - 5_000); }, REFRESCO);
    const alVolver = () => { if (visible()) refrescarSiHaceRato(30_000); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", alVolver); };
  }, []);

  useEffect(() => {
    if (!nube) return;
    const db = nube;
    let vivo = true;
    const canal = db.channel(`en-vivo:${Math.random().toString(36).slice(2, 8)}`);
    for (const tabla of TABLAS) {
      canal.on(
        "postgres_changes" as never,
        { event: "*", schema: "public", table: tabla },
        async (p: { eventType: string; new?: Record<string, unknown>; old?: Record<string, unknown> }) => {
          if (p.eventType === "DELETE") {
            if (p.old?.id) acciones.recibirDeLaNube(tabla, [], [String(p.old.id)]);
            return;
          }
          const id = p.new?.id ? String(p.new.id) : "";
          if (!id || escrituraPendiente(tabla, id) || estadoSync() === "cargando") return;
          /* La fila entera, no la del aviso (en un UPDATE puede no traer las columnas grandes). */
          const { data } = await leerDeLaNube<{ id: string }>(tabla, () => db.from(tabla).select("*").eq("id", id).maybeSingle());
          if (vivo && data) acciones.recibirDeLaNube(tabla, [data]);
        },
      );
    }
    canal.subscribe((estado) => { if (vivo) setConectado(estado === "SUBSCRIBED"); });
    return () => { vivo = false; void db.removeChannel(canal); };
  }, []);

  return conectado;
}
