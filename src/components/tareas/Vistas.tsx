"use client";

/* Proyectos y tareas — el Tablero (columnas por estado, se arrastra la tarjeta para
   cambiarla de estado) y el Gantt, que es lo que tenía el Notion de Expansión y Blue
   Tasks no. El Gantt vive en Gantt.tsx. */
import { useState } from "react";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import {
  ESTADOS, ORDEN_PRIORIDAD, bloqueos, estaAtrasada, estaCerrada, fechaCorta, type EstadoTarea, type Proyecto,
} from "@/lib/tareas/tipos";
import { useDatosTareas } from "./datos";
import { Bandera, CarasResponsables, IconoTarea, TOKEN_ESTADO } from "./piezas";
import { useTareas } from "./TareasShell";

/* ───────────────────────────── Tablero ───────────────────────────── */

export function Tablero({ proyecto, verCompletadas, q }: { proyecto: Proyecto | null; verCompletadas: boolean; q: string }) {
  const d = useDatosTareas();
  const { abrir } = useTareas();
  const [sobre, setSobre] = useState<EstadoTarea | null>(null);
  /* Como la lista: las primeras 30 tarjetas por columna y «Ver más» (cientos de tarjetas por columna traban el arrastre). */
  const [tope, setTope] = useState<Record<string, number>>({});
  const tareas = d.tareas.filter((t) => (!proyecto || t.proyectoId === proyecto.id) && !t.porAprobar && !t.madreId
    && (!q || t.nombre.toLowerCase().includes(q.toLowerCase())));
  const columnas = ESTADOS.filter((s) => verCompletadas || s.id !== "completada");
  return (
    <div className="bt2-tablero" style={{ display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(250px, 1fr)", gap: 12, overflowX: "auto", flex: 1, minHeight: 0, paddingBottom: 8 }}>
      {columnas.map((s) => {
        const ts = tareas.filter((t) => t.estado === s.id)
          .sort((a, b) => (a.fecha ?? "9").localeCompare(b.fecha ?? "9") || ORDEN_PRIORIDAD[a.prioridad] - ORDEN_PRIORIDAD[b.prioridad]);
        return (
          <div key={s.id} className="bt2-card" aria-label={s.label}
            onDragOver={(e) => { e.preventDefault(); setSobre(s.id); }}
            onDragLeave={() => setSobre((x) => (x === s.id ? null : x))}
            onDrop={(e) => { e.preventDefault(); setSobre(null); const id = e.dataTransfer.getData("text/tarea"); if (id) A.editarTarea(id, { estado: s.id }); }}
            style={{ display: "flex", flexDirection: "column", minHeight: 0, padding: 10, gap: 8, outline: sobre === s.id ? "2px solid var(--accent)" : undefined, background: "var(--bg-2)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="bt2-pastilla" style={{ background: `var(${TOKEN_ESTADO[s.id]})`, color: "var(--bt2-pill-ink)" }}>{s.label}</span>
              <span className="bt2-conteo">{ts.length}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", minHeight: 40 }}>
              {ts.slice(0, tope[s.id] ?? 30).map((t) => (
                <button key={t.id} type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/tarea", t.id)} onClick={() => abrir(t.id)}
                  style={{ textAlign: "left", display: "flex", flexDirection: "column", gap: 6, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border-subtle)", background: "var(--bg-3)", cursor: "grab", color: "var(--text-primary)" }}>
                  <span style={{ display: "flex", gap: 6, alignItems: "flex-start", fontSize: "var(--text-small)", fontWeight: 500 }}>
                    <IconoTarea tipo={t.tipo} estado={t.estado} />{t.nombre}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>
                    <Bandera prioridad={t.prioridad} />
                    {t.fecha && <span className={estaAtrasada(t, d.hoy) ? "bt2-vencida" : undefined}>{fechaCorta(t.fecha, Number(d.hoy.slice(0, 4)))}</span>}
                    {bloqueos(t, d.porId).length > 0 && !estaCerrada(t.estado) && <span style={{ color: "var(--warning)" }}>Bloqueada</span>}
                    <span style={{ flex: 1 }} />
                    {t.responsables.length > 0 && <CarasResponsables ids={t.responsables} equipo={d.equipoTodo} fotos={d.fotos} tam={18} />}
                  </span>
                </button>
              ))}
              {ts.length > (tope[s.id] ?? 30) && (
                <button type="button" className="bt2-sub-add" onClick={() => setTope((x) => ({ ...x, [s.id]: (x[s.id] ?? 30) + 100 }))}>
                  Ver más · quedan {ts.length - (tope[s.id] ?? 30)}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
