"use client";

import { useEffect } from "react";
import { nube } from "@/lib/supabase";
import { useSesion } from "@/lib/auth";
import { escrituraPendiente, estadoSync, leerDeLaNube } from "@/lib/store";
import { accionesTareas, type TablaDeTareas } from "@/lib/tareas/acciones";
import type { ID } from "@/lib/types";

/* ==================================================================
   Proyectos y tareas al día sin recargar, como Blue Tasks: lo que cambia otro (una tarea
   que te asignan, un comentario, lo que propone Julieta desde un audio o Slack, lo que
   arma un disparador) entra a la memoria apenas pasa. Como ResellsEnVivo: se escucha cada
   tabla por Realtime (la publicación la suma supabase/proyectos.sql) y al conectarse o
   volver a la pestaña se trae todo, por lo que llegó con la pantalla dormida. Lo que
   todavía se está escribiendo desde acá no se pisa con el eco.
   ================================================================== */

const TABLAS: TablaDeTareas[] = ["proyectos", "tareas", "tarea_comentarios", "objetivos", "plantillas"];

export function TareasEnVivo() {
  const { email } = useSesion();
  useEffect(() => {
    if (!nube || !email) return;
    const db = nube;
    let vivo = true;
    const ponerseAlDia = async () => {
      for (const tabla of TABLAS) {
        if (!vivo || estadoSync() === "cargando") return;
        const r = await leerDeLaNube<{ id: ID }[]>(tabla, () => db.from(tabla).select("*"), { completa: true });
        if (!vivo || r.error || estadoSync() === "cargando") continue;
        const filas = (r.data ?? []).filter((x) => !escrituraPendiente(tabla, x.id));
        accionesTareas.recibir(tabla, filas);
      }
    };
    const canal = db.channel(`tareas:${Math.random().toString(36).slice(2, 8)}`);
    for (const tabla of TABLAS) {
      canal.on("postgres_changes" as never, { event: "*", schema: "public", table: tabla },
        (p: { eventType: string; new?: Record<string, unknown>; old?: Record<string, unknown> }) => {
          if (!vivo || estadoSync() === "cargando") return;
          if (p.eventType === "DELETE") {
            const id = p.old?.id ? String(p.old.id) : "";
            if (id && !escrituraPendiente(tabla, id)) accionesTareas.recibir(tabla, [], [id]);
            return;
          }
          const fila = p.new as { id?: ID } | undefined;
          if (!fila?.id || escrituraPendiente(tabla, fila.id)) return;
          accionesTareas.recibir(tabla, [fila as { id: ID }]);
        });
    }
    canal.subscribe((s) => { if (vivo && s === "SUBSCRIBED") void ponerseAlDia(); });
    const alVolver = () => { if (document.visibilityState === "visible") void ponerseAlDia(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      vivo = false;
      void db.removeChannel(canal);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [email]);
  return null;
}
