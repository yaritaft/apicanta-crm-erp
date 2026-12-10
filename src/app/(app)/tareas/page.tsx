"use client";

/* Proyectos y tareas (el Blue Tasks de Blue OS, con la paleta de Apicanta): Mis tareas, cada
   proyecto o departamento en Lista, Tablero o Gantt, Objetivos atados a los KPIs, la carga
   del Equipo, las Plantillas (SOP) y lo que propuso Julieta por aprobar. Todo vive en la
   URL (?seccion, ?p, ?modo, ?agrupar, ?q, ?tarea; ?tarea es de un uso: no queda en la última vista), así que un link abre lo mismo. */
import { useState } from "react";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import { estaCerrada } from "@/lib/tareas/tipos";
import { useBusquedaURL, useParamsURL } from "@/lib/useParamsURL";
import { useDatosTareas } from "@/components/tareas/datos";
import { EquipoTareas } from "@/components/tareas/Equipo";
import { ListaProyecto, MenuAgrupar, type Agrupado } from "@/components/tareas/ListaProyecto";
import { MisTareas } from "@/components/tareas/MisTareas";
import { Objetivos } from "@/components/tareas/Objetivos";
import { IcoMas } from "@/components/tareas/piezas";
import { Plantillas } from "@/components/tareas/Plantillas";
import { PorAprobar } from "@/components/tareas/PorAprobar";
import { TareasShell, useTareas } from "@/components/tareas/TareasShell";
import { Tablero } from "@/components/tareas/Vistas";
import { Gantt } from "@/components/tareas/Gantt";

type Vista = "mis" | "proyecto" | "objetivos" | "equipo" | "plantillas" | "aprobar";

export default function TareasPage() {
  return (
    <TareasShell>
      <Tareas />
    </TareasShell>
  );
}

function Tareas() {
  const d = useDatosTareas();
  const { abrir, avisar } = useTareas();
  const [u, cambiar] = useParamsURL({ seccion: "mis", p: "", modo: "lista", agrupar: "estado", completadas: "", de: "" });
  const [q, setQ] = useBusquedaURL("q");
  const vista = u.seccion as Vista;
  const proyecto = d.proyectos.find((p) => p.slug === u.p) ?? (vista === "proyecto" ? d.proyectos[0] ?? null : null);
  const porAprobar = d.tareas.filter((t) => t.porAprobar).length;
  const de = u.de ? d.equipoTodo.find((m) => m.id === u.de) : null;
  const [creandoProyecto, setCreandoProyecto] = useState<string | null>(null);

  const TABS: { id: Vista; texto: string; n?: number }[] = [
    { id: "mis", texto: "Mis tareas" }, { id: "proyecto", texto: "Proyectos" }, { id: "objetivos", texto: "Objetivos" },
    { id: "equipo", texto: "Equipo" }, { id: "plantillas", texto: "Plantillas" }, { id: "aprobar", texto: "Por aprobar", n: porAprobar },
  ];

  const nuevaTarea = () => {
    const destino = vista === "proyecto" ? proyecto : d.proyectos.find((p) => p.tipo === "departamento") ?? d.proyectos[0];
    if (!destino) { avisar("Primero creá un proyecto"); return; }
    const t = A.crearTarea(destino.id, "", { responsables: vista === "mis" && d.yo ? [d.yo] : [] }, d.yo ?? undefined);
    abrir(t.id);
  };
  const crearProyecto = () => {
    const nombre = (creandoProyecto ?? "").trim();
    if (!nombre) { setCreandoProyecto(null); return; }
    const p = A.crearProyecto(nombre, { duenoId: d.yo, miembros: d.yo ? [d.yo] : [] });
    setCreandoProyecto(null);
    cambiar({ seccion: "proyecto", p: p.slug });
  };

  return (
    <>
      <nav className="bt2-tabs" aria-label="Secciones de tareas" style={{ alignSelf: "flex-start", flexWrap: "wrap" }}>
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`bt2-tab${vista === t.id ? " on" : ""}`} aria-current={vista === t.id ? "page" : undefined}
            onClick={() => cambiar({ seccion: t.id, de: null })}>
            {t.texto}{t.n ? <span className="num" style={{ marginLeft: 6, background: "var(--accent)", color: "var(--text-on-accent)", borderRadius: 9, padding: "0 6px", fontSize: 11 }}>{t.n}</span> : null}
          </button>
        ))}
      </nav>

      {vista === "mis" && (
        <>
          <header className="bt2-head">
            <h1>{de && de.id !== d.yo ? `Tareas de ${de.nombre.split(" ")[0]}` : "Mis tareas"}</h1>
            {de && de.id !== d.yo && <button type="button" className="bt2-btn" onClick={() => cambiar({ de: null })}>Ver las mías</button>}
            <span className="bt2-esp" />
            <button type="button" className="bt2-btn-primario" onClick={nuevaTarea}>{IcoMas} Nueva tarea</button>
          </header>
          {!d.yo && !de ? (
            <div className="bt2-card bt2-vacio">
              <div className="bt2-vacio-tit">Tu cuenta no está atada a nadie del equipo</div>
              <div className="bt2-vacio-sub">Para tener tareas propias, un dueño tiene que poner tu mail en tu ficha de Equipo y honorarios.</div>
            </div>
          ) : <MisTareas miembroId={de?.id ?? d.yo} />}
        </>
      )}

      {vista === "proyecto" && (
        <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }} role="tablist" aria-label="Proyectos">
            {d.proyectos.map((p) => {
              const abiertas = d.tareas.filter((t) => t.proyectoId === p.id && !t.porAprobar && !estaCerrada(t.estado)).length;
              const on = p.id === proyecto?.id;
              return (
                <button key={p.id} type="button" role="tab" aria-selected={on} className={`bt2-btn${on ? " on" : ""}`} onClick={() => cambiar({ p: p.slug })}
                  style={on ? { borderColor: p.color, background: "var(--bg-3)" } : undefined}>
                  <span className="bt2-punto" style={{ background: p.color, width: 8, height: 8, borderRadius: 4, display: "inline-block" }} aria-hidden />
                  {p.nombre}{abiertas ? <span className="num" style={{ color: "var(--text-tertiary)" }}>{abiertas}</span> : null}
                </button>
              );
            })}
            {creandoProyecto === null ? (
              <button type="button" className="bt2-btn" onClick={() => setCreandoProyecto("")} style={{ color: "var(--text-tertiary)" }}>{IcoMas} Proyecto</button>
            ) : (
              <input autoFocus className="bt2-campo" placeholder="Nombre y Enter" value={creandoProyecto} onChange={(e) => setCreandoProyecto(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") crearProyecto(); if (e.key === "Escape") setCreandoProyecto(null); }} onBlur={crearProyecto} style={{ height: 32 }} />
            )}
          </div>

          {proyecto ? (
            <>
              <header className="bt2-head">
                <span aria-hidden style={{ width: 12, height: 12, borderRadius: 4, background: proyecto.color }} />
                <h1>{proyecto.nombre}</h1>
                <div className="bt2-tabs" role="tablist" aria-label="Vista">
                  {(["lista", "tablero", "gantt"] as const).map((v) => (
                    <button key={v} type="button" role="tab" aria-selected={u.modo === v} className={`bt2-tab${u.modo === v ? " on" : ""}`} onClick={() => cambiar({ modo: v })}>
                      {v === "lista" ? "Lista" : v === "tablero" ? "Tablero" : "Gantt"}
                    </button>
                  ))}
                </div>
                <span className="bt2-esp" />
                <label className="bt2-buscar" style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid var(--border-1)", borderRadius: 10, padding: "0 10px", height: 38 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar tareas" style={{ border: 0, background: "none", outline: "none", color: "inherit", width: 140 }} />
                </label>
                {u.modo === "lista" && <MenuAgrupar valor={u.agrupar as Agrupado} onElegir={(a) => cambiar({ agrupar: a })} verCompletadas={!!u.completadas} onVerCompletadas={(v) => cambiar({ completadas: v ? "1" : null })} />}
                {u.modo !== "lista" && (
                  <button type="button" className={`bt2-btn${u.completadas ? " on" : ""}`} onClick={() => cambiar({ completadas: u.completadas ? null : "1" })}>
                    {u.completadas ? "Ocultar completadas" : "Ver completadas"}
                  </button>
                )}
                <button type="button" className="bt2-btn-primario" onClick={nuevaTarea}>{IcoMas} Nueva tarea</button>
              </header>
              {u.modo === "tablero" ? <Tablero proyecto={proyecto} verCompletadas={!!u.completadas} q={q} />
                : u.modo === "gantt" ? <Gantt proyecto={proyecto} verCompletadas={!!u.completadas} q={q} />
                : <ListaProyecto proyecto={proyecto} agrupado={u.agrupar as Agrupado} verCompletadas={!!u.completadas} q={q} />}
            </>
          ) : (
            <div className="bt2-card bt2-vacio">
              <div className="bt2-vacio-tit">Todavía no hay proyectos</div>
              <div className="bt2-vacio-sub">Creá uno con «+ Proyecto» o desde una plantilla (un webinar, un lanzamiento).</div>
            </div>
          )}
        </>
      )}

      {vista === "objetivos" && <Objetivos />}
      {vista === "equipo" && <EquipoTareas onVer={(id) => cambiar({ seccion: "mis", de: id })} />}
      {vista === "plantillas" && <Plantillas />}
      {vista === "aprobar" && <PorAprobar />}
    </>
  );
}
