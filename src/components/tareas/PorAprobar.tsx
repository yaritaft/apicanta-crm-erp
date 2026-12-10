"use client";

/* Proyectos y tareas — lo que propone Julieta (de un audio de Yari, una reunión de Fathom
   o Slack) queda «por aprobar»: no le aparece a nadie en Mis tareas hasta que un dueño
   o el responsable lo aprueba. Acá se revisan, se corrige responsable o fecha y se
   aprueban o descartan de a muchas. */
import { useState } from "react";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import { fechaCorta } from "@/lib/tareas/tipos";
import type { ID } from "@/lib/types";
import { useDatosTareas } from "./datos";
import { Casilla } from "./ListaProyecto";
import { CarasResponsables, Pop, PopPersonas, SelectorFecha } from "./piezas";
import { useTareas } from "./TareasShell";

const ORIGEN: Record<string, string> = { audio: "Audio", reunion: "Reunión", slack: "Slack", martina: "Julieta", manual: "A mano", plantilla: "Plantilla" };

export function PorAprobar() {
  const d = useDatosTareas();
  const { abrir, avisar } = useTareas();
  const [sel, setSel] = useState<Set<ID>>(new Set());
  const [pop, setPop] = useState<{ id: ID; que: "resp" | "fecha"; ancla: HTMLElement } | null>(null);
  const lista = d.tareas.filter((t) => t.porAprobar).sort((a, b) => (b.creadoEn ?? "").localeCompare(a.creadoEn ?? ""));
  const elegidas = lista.filter((t) => sel.has(t.id)).map((t) => t.id);
  const todas = elegidas.length > 0 && elegidas.length === lista.length;
  const cambiar = (id: ID) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const hacer = (ids: ID[], aprobar: boolean) => {
    if (!ids.length) return;
    if (aprobar) A.aprobar(ids); else A.descartar(ids);
    setSel(new Set());
    avisar(aprobar ? (ids.length === 1 ? "Aprobada: ya está en Mis tareas" : `${ids.length} aprobadas: ya están en Mis tareas`) : `${ids.length === 1 ? "Descartada" : `${ids.length} descartadas`}`);
  };
  const tarea = pop ? lista.find((t) => t.id === pop.id) : null;
  const col = "28px minmax(240px, 3fr) 150px 120px 120px 100px 170px";

  return (
    <>
      <header className="bt2-head">
        <h1>Por aprobar</h1>
        <span style={{ color: "var(--text-tertiary)", fontSize: "var(--text-small)" }}>Lo que propuso Julieta: nadie lo ve hasta que lo aprobás</span>
        <span className="bt2-esp" />
        {elegidas.length > 0 && (
          <>
            <button type="button" className="bt2-btn" onClick={() => hacer(elegidas, false)}>Descartar {elegidas.length}</button>
            <button type="button" className="bt2-btn-primario" onClick={() => hacer(elegidas, true)}>Aprobar {elegidas.length}</button>
          </>
        )}
      </header>

      {lista.length === 0 ? (
        <div className="bt2-card bt2-vacio">
          <div className="bt2-vacio-tit">Nada por aprobar</div>
          <div className="bt2-vacio-sub">Cuando Julieta saque tareas de un audio, una reunión o Slack, aparecen acá con el responsable que sugiere.</div>
        </div>
      ) : (
        <section className="bt2-card bt2-aprobar" style={{ overflowX: "auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: col, gap: 8, padding: "8px 14px", alignItems: "center", fontSize: "var(--text-dense)", color: "var(--text-tertiary)", borderBottom: "1px solid var(--border-1)", minWidth: 900 }}>
            <Casilla marcada={todas} onClick={() => setSel(todas ? new Set() : new Set(lista.map((t) => t.id)))} etiqueta="Elegir todas" />
            <span>Tarea</span><span>Proyecto</span><span>Responsable</span><span>Fecha</span><span>De</span><span />
          </div>
          {lista.map((t) => {
            const p = d.e.proyectos?.find((x) => x.id === t.proyectoId);
            return (
              <div key={t.id} style={{ display: "grid", gridTemplateColumns: col, gap: 8, padding: "8px 14px", alignItems: "center", borderBottom: "1px solid var(--border-1)", minWidth: 900 }}>
                <Casilla marcada={sel.has(t.id)} onClick={() => cambiar(t.id)} etiqueta={`Elegir ${t.nombre}`} />
                <button type="button" className="bt2-link-fila" onClick={() => abrir(t.id)} style={{ textAlign: "left", minWidth: 0, background: "none", border: 0, padding: 0, color: "inherit", cursor: "pointer" }}>
                  <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.nombre}</span>
                  {t.propuestaDe && <span style={{ display: "block", fontSize: "var(--text-dense)", color: "var(--text-tertiary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.propuestaDe}>{t.propuestaDe}</span>}
                </button>
                <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, fontSize: "var(--text-small)" }}>
                  <span className="bt2-punto" style={{ background: p?.color }} aria-hidden /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p?.nombre ?? "—"}</span>
                </span>
                <button type="button" className="bt2-btn-celda" onClick={(e) => setPop({ id: t.id, que: "resp", ancla: e.currentTarget })} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", justifySelf: "start" }}>
                  {t.responsables.length ? <CarasResponsables ids={t.responsables} equipo={d.equipoTodo} fotos={d.fotos} max={3} tam={22} /> : <span className="bt2-falta">Sin sugerir</span>}
                </button>
                <button type="button" className="bt2-btn-celda" onClick={(e) => setPop({ id: t.id, que: "fecha", ancla: e.currentTarget })} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", justifySelf: "start", color: t.fecha ? "inherit" : "var(--text-disabled)", fontSize: "var(--text-small)" }}>
                  {t.fecha ? fechaCorta(t.fecha) : "Sin fecha"}
                </button>
                <span style={{ fontSize: "var(--text-small)", color: "var(--text-secondary)" }}>{ORIGEN[t.origen] ?? t.origen}</span>
                <span style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <button type="button" className="bt2-btn" onClick={() => hacer([t.id], false)}>Descartar</button>
                  <button type="button" className="bt2-btn-primario" onClick={() => hacer([t.id], true)}>Aprobar</button>
                </span>
              </div>
            );
          })}
        </section>
      )}

      {pop?.que === "resp" && tarea && (
        <PopPersonas ancla={pop.ancla} equipo={d.equipo} fotos={d.fotos} elegidos={tarea.responsables} yo={d.yo}
          onCambiar={(ids) => A.editarTarea(tarea.id, { responsables: ids })} onCerrar={() => setPop(null)} />
      )}
      {pop?.que === "fecha" && tarea && (
        <Pop ancla={pop.ancla} ancho={480} alto={360} etiqueta="Fecha" onCerrar={() => setPop(null)}>
          <SelectorFecha valor={tarea.fecha ?? null} hoy={d.hoy}
            onElegir={(fecha) => { A.editarTarea(tarea.id, { fecha }); setPop(null); }}
            onLimpiar={() => { A.editarTarea(tarea.id, { fecha: null }); setPop(null); }} />
        </Pop>
      )}
    </>
  );
}
