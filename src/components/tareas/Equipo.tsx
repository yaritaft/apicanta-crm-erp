"use client";

/* Proyectos y tareas — la carga de cada persona (el «capacity» del método de PM):
   cuántas tareas abiertas tiene, cuántas atrasadas, para hoy, bloqueadas, las horas
   estimadas de las próximas dos semanas, su ritmo (cerradas por semana en las últimas 4)
   y sus objetivos activos (la regla de 3 objetivos clave por persona). Con esto un
   dueño, o Martina, sabe a quién darle la próxima tarea sin preguntar. */
import { Avatar } from "@/components/ui/ui";
import { cargaDe } from "@/lib/tareas/tipos";
import type { ID } from "@/lib/types";
import { useDatosTareas } from "./datos";

/** Más de 40 h en dos semanas, o más de una atrasada cada cinco abiertas: va justo. */
const HORAS_TOPE = 40;

export function EquipoTareas({ onVer }: { onVer: (miembroId: ID) => void }) {
  const d = useDatosTareas();
  const filas = d.equipo
    .map((m) => ({ m, c: cargaDe(m.id, d.tareas, d.hoy), objetivos: d.objetivos.filter((o) => o.estado === "activo" && o.responsableId === m.id).length }))
    .sort((a, b) => b.c.abiertas - a.c.abiertas || a.m.nombre.localeCompare(b.m.nombre));
  const col = "minmax(200px, 2fr) repeat(6, 90px) 110px";
  return (
    <>
      <header className="bt2-head">
        <h1>Equipo</h1>
        <span className="bt2-head-sub" style={{ color: "var(--text-tertiary)", fontSize: "var(--text-small)" }}>La carga de cada uno, para repartir lo que viene</span>
      </header>
      <section className="bt2-card" style={{ overflowX: "auto" }}>
        <div role="row" style={{ display: "grid", gridTemplateColumns: col, gap: 8, padding: "8px 14px", fontSize: "var(--text-dense)", color: "var(--text-tertiary)", borderBottom: "1px solid var(--border-1)", minWidth: 860 }}>
          <span>Persona</span><span className="num">Abiertas</span><span className="num">Atrasadas</span><span className="num">Para hoy</span><span className="num">Bloqueadas</span>
          <span className="num" title="Horas estimadas de lo que vence en los próximos 14 días">Horas 14 d</span><span className="num" title="Tareas cerradas por semana (últimas 4)">Ritmo</span><span>Objetivos</span>
        </div>
        {filas.map(({ m, c, objetivos }) => {
          const justo = c.horasProximas > HORAS_TOPE || (c.abiertas >= 5 && c.atrasadas * 5 > c.abiertas);
          return (
            <div key={m.id} role="button" tabIndex={0} onClick={() => onVer(m.id)} onKeyDown={(e) => { if (e.key === "Enter") onVer(m.id); }}
              className="bt2-fila-equipo"
              style={{ display: "grid", gridTemplateColumns: col, gap: 8, padding: "9px 14px", alignItems: "center", cursor: "pointer", borderBottom: "1px solid var(--border-1)", minWidth: 860 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <Avatar nombre={m.nombre} size={24} foto={d.fotos[m.id]} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.nombre}</span>
                {justo && <span className="bt2-chip-estado" style={{ background: "var(--warning-soft)", color: "var(--warning)", fontSize: "var(--text-dense)", padding: "1px 6px", borderRadius: 4 }}>Va justo</span>}
              </span>
              <span className="num">{c.abiertas}</span>
              <span className="num" style={{ color: c.atrasadas ? "var(--negative)" : undefined }}>{c.atrasadas}</span>
              <span className="num">{c.paraHoy}</span>
              <span className="num" style={{ color: c.bloqueadas ? "var(--warning)" : undefined }}>{c.bloqueadas}</span>
              <span className="num">{c.horasProximas ? `${c.horasProximas} h` : "—"}</span>
              <span className="num">{c.ritmoSemanal ? `${c.ritmoSemanal}/sem` : "—"}</span>
              <span style={{ fontSize: "var(--text-small)", color: objetivos > 3 ? "var(--warning)" : objetivos ? undefined : "var(--text-disabled)" }} title={objetivos > 3 ? "Más de 3 objetivos clave: se diluye el foco" : undefined}>
                {objetivos ? `${objetivos} de 3` : "Sin objetivos"}
              </span>
            </div>
          );
        })}
        {filas.length === 0 && <div className="bt2-vacio" style={{ padding: 24 }}>No hay nadie en el equipo todavía.</div>}
      </section>
    </>
  );
}
