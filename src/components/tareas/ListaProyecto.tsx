"use client";

/* Proyectos y tareas — la lista de un proyecto o departamento, al molde de la de Blue OS
   (components/tareas/ListaDepartamento.tsx): grupos plegables (por estado, responsable,
   prioridad o área), columnas Nombre · Responsable · Fecha · Calendario · Prioridad ·
   Edad · Objetivo, cada celda se edita ahí mismo, TODA la fila abre la tarea (salvo que
   el clic caiga en un control), subtareas desplegables, casillas para elegir varias y la
   barra de lote. La fila de creación escribe el nombre y Enter. */
import { useMemo, useState } from "react";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import {
  ESTADOS, ORDEN_ESTADO, ORDEN_PRIORIDAD, PRIORIDADES, bloqueos, calendarioDe, diasEntre, estaAtrasada, estaCerrada, fechaCorta,
  infoPrioridad, sinTildes, type EstadoTarea, type Proyecto, type Tarea,
} from "@/lib/tareas/tipos";
import type { ID } from "@/lib/types";
import { aplanar, useDatosTareas } from "./datos";
import {
  Bandera, CandadoPrivada, CarasResponsables, IcoCalendarioMas, IcoMas, IcoPersonaMas, IconoRepite, IconoTarea, NombreEnFila,
  OpcionPop, Pop, PopEstado, PopObjetivo, PopPersonas, PopPrioridad, SelectorFecha, TOKEN_ESTADO, TOKEN_PRIORIDAD,
} from "./piezas";
import { useTareas } from "./TareasShell";

const FILAS_POR_GRUPO = 50;
const FILAS_MAS = 200;

export type Agrupado = "estado" | "responsable" | "prioridad" | "area";
const AGRUPADOS: { id: Agrupado; label: string }[] = [
  { id: "estado", label: "Estado" }, { id: "responsable", label: "Responsable" }, { id: "prioridad", label: "Prioridad" }, { id: "area", label: "Área" },
];
type Campo = "estado" | "responsable" | "fecha" | "prioridad" | "objetivo";
type Grupo = { clave: string; label: string; color?: string; tareas: Tarea[]; nueva: Partial<Tarea> };

const edad = (creado: string | undefined, hoy: string) => {
  const dias = creado ? diasEntre(creado.slice(0, 10), hoy) : null;
  if (dias === null) return "";
  if (dias < 1) return "hoy";
  if (dias < 30) return `${dias} d`;
  if (dias < 365) return `${Math.floor(dias / 30)} m`;
  return `${Math.floor(dias / 365)} a`;
};

export function ListaProyecto({ proyecto, agrupado, verCompletadas, q }: {
  proyecto: Proyecto | null; agrupado: Agrupado; verCompletadas: boolean; q: string;
}) {
  const d = useDatosTareas();
  const { abrir, seleccionada, avisar } = useTareas();
  const [plegados, setPlegados] = useState<Record<string, boolean>>({ completada: true });
  const [abiertas, setAbiertas] = useState<Record<ID, boolean>>({});
  /* Cuántas filas se dibujan por grupo: con miles de tareas, dibujarlas todas traba la pantalla (3000 tareas = 70.000 nodos y casi 2 s
     para abrir la lista). Se ven las primeras FILAS_POR_GRUPO y «Ver más» suma de a FILAS_MAS, como ClickUp. */
  const [tope, setTope] = useState<Record<string, number>>({});
  const [edit, setEdit] = useState<{ id: ID; campo: Campo; ancla: HTMLElement } | null>(null);
  const [nueva, setNueva] = useState<{ grupo: string; nombre: string } | null>(null);
  const [sel, setSel] = useState<Set<ID>>(new Set());
  const [lote, setLote] = useState<{ campo: "responsable" | "fecha" | "prioridad" | "estado"; ancla: HTMLElement } | null>(null);

  const delProyecto = useMemo(() => d.tareas.filter((t) => (!proyecto || t.proyectoId === proyecto.id) && !t.porAprobar), [d.tareas, proyecto]);
  const raices = useMemo(() => {
    const ids = new Set(delProyecto.map((t) => t.id));
    const busca = sinTildes(q.trim());
    return delProyecto
      .filter((t) => !t.madreId || !ids.has(t.madreId))
      .filter((t) => verCompletadas || !estaCerrada(t.estado) || agrupado === "estado")
      .filter((t) => !busca || sinTildes(`${t.nombre} ${t.descripcion}`).includes(busca));
  }, [delProyecto, q, verCompletadas, agrupado]);

  const grupos = useMemo<Grupo[]>(() => {
    const ordenar = (ts: Tarea[]) => [...ts].sort((a, b) =>
      (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999") || ORDEN_PRIORIDAD[a.prioridad] - ORDEN_PRIORIDAD[b.prioridad] || a.orden - b.orden);
    if (agrupado === "estado") {
      return ESTADOS.filter((s) => verCompletadas || s.id !== "completada" || raices.some((t) => t.estado === "completada"))
        .map((s) => ({ clave: s.id, label: s.label, color: `var(${TOKEN_ESTADO[s.id]})`, tareas: ordenar(raices.filter((t) => t.estado === s.id)), nueva: { estado: s.id } }))
        .filter((g) => g.tareas.length > 0 || g.clave === "sin iniciar");
    }
    if (agrupado === "prioridad") {
      return PRIORIDADES.map((p) => ({ clave: p.id, label: p.label, color: `var(${TOKEN_PRIORIDAD[p.id]})`, tareas: ordenar(raices.filter((t) => t.prioridad === p.id)), nueva: { prioridad: p.id } }))
        .filter((g) => g.tareas.length > 0);
    }
    if (agrupado === "area") {
      const areas = proyecto?.areas ?? [];
      const gs: Grupo[] = areas.map((a) => ({ clave: a.id, label: a.nombre, color: a.color, tareas: ordenar(raices.filter((t) => (t.areaId ?? "general") === a.id)), nueva: { areaId: a.id } }));
      const sinArea = raices.filter((t) => !areas.some((a) => a.id === (t.areaId ?? "general")));
      if (sinArea.length) gs.push({ clave: "_sin", label: "Sin área", tareas: ordenar(sinArea), nueva: {} });
      return gs.filter((g) => g.tareas.length > 0 || g.clave === "general");
    }
    const porPersona = new Map<string, Tarea[]>();
    for (const t of raices) for (const r of t.responsables.length ? t.responsables : ["_nadie"]) porPersona.set(r, [...(porPersona.get(r) ?? []), t]);
    return [...porPersona.entries()]
      .map(([id, ts]) => ({ clave: id, label: id === "_nadie" ? "Sin responsable" : d.equipo.find((m) => m.id === id)?.nombre ?? "Alguien que ya no está", tareas: ordenar(ts), nueva: id === "_nadie" ? { responsables: [] } : { responsables: [id] } }))
      .sort((a, b) => Number(b.clave === d.yo) - Number(a.clave === d.yo) || Number(a.clave === "_nadie") - Number(b.clave === "_nadie") || a.label.localeCompare(b.label));
  }, [agrupado, raices, verCompletadas, proyecto, d.equipo, d.yo]);

  const objetivoDe = useMemo(() => new Map(d.objetivos.map((o) => [o.id, o] as const)), [d.objetivos]);
  const tEdit = edit ? d.porId.get(edit.id) : null;
  const crear = (g: Grupo, nombre: string) => {
    if (!nombre.trim()) return;
    if (!proyecto) { avisar("Elegí un proyecto para crear la tarea"); return; }
    A.crearTarea(proyecto.id, nombre, { areaId: proyecto.areas[0]?.id ?? null, ...g.nueva }, d.yo ?? undefined);
  };
  const marcar = (id: ID) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const hay = grupos.some((g) => g.tareas.length);

  return (
    <section className={`bt2-card bt2-lista-card${sel.size ? " eligiendo" : ""}`} style={{ flex: 1, minHeight: 0 }}>
      <div className="bt2-lista-scroll">
        {!hay && (
          <div className="bt2-vacio">
            <div className="bt2-vacio-tit">{q ? "Ninguna tarea con ese texto" : "Todavía no hay tareas"}</div>
            {proyecto && !q && (
              <button type="button" className="bt2-btn-primario" onClick={() => setNueva({ grupo: grupos[0]?.clave ?? "sin iniciar", nombre: "" })}>Nueva tarea</button>
            )}
          </div>
        )}
        {grupos.map((g) => {
          const plegado = !!plegados[g.clave];
          const filas = aplanar(g.tareas, abiertas, delProyecto.filter((t) => verCompletadas || !estaCerrada(t.estado) || !t.madreId));
          return (
            <div className="bt2-grupo" key={g.clave}>
              <div className="bt2-grupo-head">
                <Casilla marcada={g.tareas.length > 0 && g.tareas.every((t) => sel.has(t.id))}
                  etiqueta={`Seleccionar las tareas de ${g.label}`}
                  onClick={() => setSel((s) => {
                    const n = new Set(s);
                    const todas = g.tareas.every((t) => n.has(t.id));
                    for (const t of g.tareas) { if (todas) n.delete(t.id); else n.add(t.id); }
                    return n;
                  })} />
                <button type="button" className="bt2-caret" aria-expanded={!plegado} aria-label={`${plegado ? "Desplegar" : "Plegar"} ${g.label}`}
                  onClick={() => setPlegados((s) => ({ ...s, [g.clave]: !plegado }))}>
                  <svg width="10" height="10" viewBox="0 0 10 10" style={{ transform: plegado ? "rotate(-90deg)" : undefined }}><path d="M1.2 2.6h7.6L5 7.6Z" fill="currentColor" /></svg>
                </button>
                <span className="bt2-pastilla" style={{ background: g.color ?? "var(--bg-4)", color: g.color ? "var(--bt2-pill-ink)" : "var(--text-secondary)" }}>{g.label}</span>
                <span className="bt2-conteo">{g.tareas.length}</span>
                {proyecto && (
                  <button type="button" className="bt2-add" aria-label={`Nueva tarea en ${g.label}`} style={{ marginLeft: 6 }}
                    onClick={() => { setPlegados((s) => ({ ...s, [g.clave]: false })); setNueva({ grupo: g.clave, nombre: "" }); }}>{IcoMas}</button>
                )}
              </div>
              {!plegado && (
                <div className="bt2-grupo-cuerpo">
                  <div className="bt2-cols-head">
                    <span>Nombre</span><span>Responsable</span><span>Fecha</span><span>Calendario</span>
                    <span>Prioridad</span><span>Edad</span><span>Objetivo</span><span aria-hidden />
                  </div>
                  {filas.slice(0, tope[g.clave] ?? FILAS_POR_GRUPO).map(({ t, nivel, hijas }) => {
                    const cerrada = estaCerrada(t.estado);
                    const obj = t.objetivoId ? objetivoDe.get(t.objetivoId) : null;
                    const frenada = bloqueos(t, d.porId).length > 0 && !cerrada;
                    return (
                      <div key={t.id} data-tarea-id={t.id}
                        onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a, input, select, textarea, [role='dialog']")) abrir(t.id); }}
                        className={`bt2-fila abrible${cerrada ? " cerrada" : ""}${t.tipo === "milestone" ? " milestone" : ""}${seleccionada === t.id ? " sel" : ""}${sel.has(t.id) ? " marcada" : ""}`}>
                        <span className="bt2-nombre" style={{ paddingLeft: nivel * 24 }}>
                          <Casilla marcada={sel.has(t.id)} etiqueta={`Seleccionar ${t.nombre}`} onClick={() => marcar(t.id)} />
                          {hijas > 0 ? (
                            <button type="button" className="bt2-caret" style={{ width: 14, height: 18 }} aria-expanded={!!abiertas[t.id]}
                              aria-label={`${abiertas[t.id] ? "Cerrar" : "Abrir"} ${t.nombre}`} onClick={() => setAbiertas((s) => ({ ...s, [t.id]: !s[t.id] }))}>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                                style={{ transform: abiertas[t.id] ? "rotate(90deg)" : undefined }}><path d="m9 6 6 6-6 6" /></svg>
                            </button>
                          ) : <span style={{ width: 14, flex: "none" }} />}
                          <button type="button" className="bt2-celda" style={{ width: 20, height: 20, flex: "none", padding: 0 }}
                            aria-label={`Cambiar el estado de ${t.nombre}`} onClick={(e) => setEdit({ id: t.id, campo: "estado", ancla: e.currentTarget })}>
                            <IconoTarea tipo={t.tipo} estado={t.estado} esSub={nivel > 0} />
                          </button>
                          <NombreEnFila nombre={t.nombre} clase="bt2-nombre-txt" onAbrir={() => abrir(t.id)} onGuardar={(nombre) => A.editarTarea(t.id, { nombre })}
                            extra={<>
                              {t.privada && <CandadoPrivada />}
                              {frenada && <span className="bt2-chip" title="Espera a otra tarea" style={{ color: "var(--warning)", marginLeft: 6 }}>Bloqueada</span>}
                            </>} />
                          {hijas > 0 && !abiertas[t.id] && (
                            <span className="bt2-hijas" title={`${hijas} subtareas`}>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="6.5" cy="5.5" r="2.3" /><path d="M6.5 7.8V12a4.5 4.5 0 0 0 4.5 4.5h4.7" /><circle cx="18" cy="16.5" r="2.3" /></svg>
                              {hijas}
                            </span>
                          )}
                        </span>
                        <button type="button" className={`bt2-celda${edit?.id === t.id && edit.campo === "responsable" ? " abierta" : ""}`}
                          aria-label={`Cambiar el responsable de ${t.nombre}`} onClick={(e) => setEdit({ id: t.id, campo: "responsable", ancla: e.currentTarget })}>
                          {t.responsables.length ? <CarasResponsables ids={t.responsables} equipo={d.equipoTodo} fotos={d.fotos} /> : <span className="bt2-hueco">{IcoPersonaMas}</span>}
                        </button>
                        <button type="button" className={`bt2-celda bt2-celda-fecha${edit?.id === t.id && edit.campo === "fecha" ? " abierta" : ""}`}
                          aria-label={`Cambiar la fecha de ${t.nombre}`} onClick={(e) => setEdit({ id: t.id, campo: "fecha", ancla: e.currentTarget })}>
                          {t.recurrencia && <IconoRepite />}
                          {t.fecha ? <span className={estaAtrasada(t, d.hoy) ? "bt2-vencida" : undefined}>{fechaCorta(t.fecha, Number(d.hoy.slice(0, 4)))}{t.horaFin && <span className="bt2-hora">{t.horaFin}</span>}</span> : <span className="bt2-hueco">{IcoCalendarioMas}</span>}
                        </button>
                        <span className="bt2-celda" style={{ cursor: "default" }}>
                          {t.fecha ? <span className="bt2-chip">{calendarioDe(t.fecha)}</span> : null}
                        </span>
                        <button type="button" className={`bt2-celda${edit?.id === t.id && edit.campo === "prioridad" ? " abierta" : ""}`}
                          aria-label={`Cambiar la prioridad de ${t.nombre}`} onClick={(e) => setEdit({ id: t.id, campo: "prioridad", ancla: e.currentTarget })}>
                          <Bandera prioridad={t.prioridad} /><span>{infoPrioridad(t.prioridad).label}</span>
                        </button>
                        <span className="bt2-celda" style={{ cursor: "default" }}>{edad(t.creadoEn, d.hoy)}</span>
                        <button type="button" className={`bt2-celda${edit?.id === t.id && edit.campo === "objetivo" ? " abierta" : ""}`}
                          aria-label={`Cambiar el objetivo de ${t.nombre}`} data-tip={obj ? obj.nombre : undefined}
                          onClick={(e) => setEdit({ id: t.id, campo: "objetivo", ancla: e.currentTarget })}>
                          {obj ? <span className="bt2-chip bt2-obj-chip" style={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{obj.nombre}</span> : <span className="bt2-ninguno">Ninguno</span>}
                        </button>
                        <span aria-hidden />
                      </div>
                    );
                  })}
                  {filas.length > (tope[g.clave] ?? FILAS_POR_GRUPO) && (
                    <button type="button" className="bt2-sub-add" style={{ margin: "6px 0 0 34px" }}
                      onClick={() => setTope((x) => ({ ...x, [g.clave]: (x[g.clave] ?? FILAS_POR_GRUPO) + FILAS_MAS }))}>
                      Ver {Math.min(FILAS_MAS, filas.length - (tope[g.clave] ?? FILAS_POR_GRUPO))} más · quedan {filas.length - (tope[g.clave] ?? FILAS_POR_GRUPO)}
                    </button>
                  )}
                  {nueva?.grupo === g.clave && (
                    <div className="bt2-fila bt2-nueva">
                      <span className="bt2-nombre" style={{ gridColumn: "1 / -1" }}>
                        <span style={{ width: 34, flex: "none" }} />
                        <IconoTarea tipo="tarea" estado={(g.nueva.estado as EstadoTarea) ?? "sin iniciar"} />
                        <input autoFocus className="bt2-campo bt2-nueva-nombre" value={nueva.nombre} placeholder="Nombre de la tarea y Enter (Esc para cancelar)"
                          aria-label="Nombre de la nueva tarea" style={{ flex: 1 }}
                          onChange={(e) => setNueva({ grupo: g.clave, nombre: e.target.value })}
                          onBlur={() => { if (!nueva.nombre.trim()) setNueva(null); }}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") { e.preventDefault(); setNueva(null); }
                            if (e.key === "Enter") { crear(g, nueva.nombre); setNueva({ grupo: g.clave, nombre: "" }); }
                          }} />
                      </span>
                    </div>
                  )}
                  {proyecto && nueva?.grupo !== g.clave && (
                    <button type="button" className="bt2-sub-add" style={{ margin: "4px 0 0 34px" }} onClick={() => setNueva({ grupo: g.clave, nombre: "" })}>
                      {IcoMas} Agregar tarea
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {sel.size > 0 && (
        <div className="bt2-lote" role="toolbar" aria-label="Acciones sobre las tareas elegidas">
          <span className="bt2-lote-cuenta">{sel.size} elegida{sel.size === 1 ? "" : "s"}</span>
          <span className="bt2-lote-sep" />
          <button type="button" className="bt2-lote-btn" onClick={(e) => setLote({ campo: "estado", ancla: e.currentTarget })}>Estado</button>
          <button type="button" className="bt2-lote-btn" onClick={(e) => setLote({ campo: "responsable", ancla: e.currentTarget })}>Responsable</button>
          <button type="button" className="bt2-lote-btn" onClick={(e) => setLote({ campo: "fecha", ancla: e.currentTarget })}>Fecha</button>
          <button type="button" className="bt2-lote-btn" onClick={(e) => setLote({ campo: "prioridad", ancla: e.currentTarget })}>Prioridad</button>
          <button type="button" className="bt2-lote-btn" onClick={() => {
            if (!window.confirm(`¿Borrar ${sel.size} tarea${sel.size === 1 ? "" : "s"} (con sus subtareas)? No se puede deshacer.`)) return;
            A.borrarTareas([...sel]); avisar(`${sel.size} borrada${sel.size === 1 ? "" : "s"}`); setSel(new Set());
          }}><span className="bt2-dp-rojo">Borrar</span></button>
          <button type="button" className="bt2-lote-x" aria-label="Soltar la selección" onClick={() => setSel(new Set())}>×</button>
        </div>
      )}

      {tEdit && edit?.campo === "estado" && <PopEstado ancla={edit.ancla} valor={tEdit.estado} onElegir={(estado) => A.editarTarea(tEdit.id, { estado })} onCerrar={() => setEdit(null)} />}
      {tEdit && edit?.campo === "prioridad" && <PopPrioridad ancla={edit.ancla} valor={tEdit.prioridad} onElegir={(prioridad) => A.editarTarea(tEdit.id, { prioridad })} onCerrar={() => setEdit(null)} />}
      {tEdit && edit?.campo === "responsable" && (
        <PopPersonas ancla={edit.ancla} equipo={d.equipo} fotos={d.fotos} elegidos={tEdit.responsables} yo={d.yo}
          onCambiar={(responsables) => A.editarTarea(tEdit.id, { responsables })} onCerrar={() => setEdit(null)} />
      )}
      {tEdit && edit?.campo === "objetivo" && (
        <PopObjetivo ancla={edit.ancla} objetivos={d.objetivos} proyectoId={tEdit.proyectoId} elegido={tEdit.objetivoId}
          onElegir={(objetivoId) => A.editarTarea(tEdit.id, { objetivoId })} onCerrar={() => setEdit(null)} />
      )}
      {tEdit && edit?.campo === "fecha" && (
        <Pop ancla={edit.ancla} ancho={480} alto={360} etiqueta="Fecha" onCerrar={() => setEdit(null)}>
          <SelectorFecha valor={tEdit.fecha ?? null} hoy={d.hoy} recurrencia={tEdit.recurrencia ?? null}
            hora={tEdit.horaFin ?? null} onHora={(horaFin) => A.editarTarea(tEdit.id, { horaFin })}
            onElegir={(fecha) => { A.editarTarea(tEdit.id, { fecha, ...(tEdit.inicio && tEdit.inicio > fecha ? { inicio: fecha } : {}) }); setEdit(null); }}
            onLimpiar={() => { A.editarTarea(tEdit.id, { fecha: null, horaFin: null }); setEdit(null); }}
            onRecurrencia={(recurrencia) => A.editarTarea(tEdit.id, { recurrencia })} />
        </Pop>
      )}
      {lote?.campo === "estado" && <PopEstado ancla={lote.ancla} valor="sin iniciar" onElegir={(estado) => A.editarTareas([...sel], { estado })} onCerrar={() => setLote(null)} />}
      {lote?.campo === "prioridad" && <PopPrioridad ancla={lote.ancla} valor={null} onElegir={(prioridad) => A.editarTareas([...sel], { prioridad })} onCerrar={() => setLote(null)} />}
      {lote?.campo === "responsable" && (
        <PopPersonas ancla={lote.ancla} equipo={d.equipo} fotos={d.fotos} elegidos={[]} yo={d.yo} uno etiqueta="Responsable para todas"
          onCambiar={(ids) => A.editarTareas([...sel], { responsables: ids })} onCerrar={() => setLote(null)} />
      )}
      {lote?.campo === "fecha" && (
        <Pop ancla={lote.ancla} ancho={480} alto={360} etiqueta="Fecha para todas" onCerrar={() => setLote(null)}>
          <SelectorFecha valor={null} hoy={d.hoy} onElegir={(fecha) => { A.editarTareas([...sel], { fecha }); setLote(null); }} onLimpiar={() => { A.editarTareas([...sel], { fecha: null }); setLote(null); }} />
        </Pop>
      )}
    </section>
  );
}

/* El menú «Ordenar por» del encabezado. */
export function MenuAgrupar({ valor, onElegir, verCompletadas, onVerCompletadas }: {
  valor: Agrupado; onElegir: (a: Agrupado) => void; verCompletadas: boolean; onVerCompletadas: (v: boolean) => void;
}) {
  const [ancla, setAncla] = useState<HTMLElement | null>(null);
  return (
    <>
      <button type="button" className={`bt2-btn${ancla ? " on" : ""}`} onClick={(e) => setAncla(ancla ? null : e.currentTarget)} aria-haspopup="listbox">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M7 4v16M4 17l3 3 3-3" /><path d="M14 6h7M14 11h5M14 16h3" />
        </svg>
        Agrupar por <strong style={{ color: "var(--text-primary)" }}>{AGRUPADOS.find((a) => a.id === valor)?.label}</strong>
      </button>
      {ancla && (
        <Pop ancla={ancla} ancho={220} etiqueta="Agrupar por" onCerrar={() => setAncla(null)}>
          {AGRUPADOS.map((a) => <OpcionPop key={a.id} sel={a.id === valor} onClick={() => { onElegir(a.id); setAncla(null); }}><span style={{ flex: 1 }}>{a.label}</span></OpcionPop>)}
          <span className="bt2-menu-sep" />
          <OpcionPop sel={verCompletadas} onClick={() => onVerCompletadas(!verCompletadas)}><span style={{ flex: 1 }}>Mostrar completadas</span></OpcionPop>
        </Pop>
      )}
    </>
  );
}

export function Casilla({ marcada, etiqueta, onClick }: { marcada: boolean; etiqueta: string; onClick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={marcada} aria-label={etiqueta} className={`bt2-check${marcada ? " on" : ""}`}
      onClick={(e) => { e.stopPropagation(); onClick(); }}>
      {marcada && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden><path d="m5 12 5 5L20 7" /></svg>}
    </button>
  );
}

export const ordenEstado = (a: Tarea, b: Tarea) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado];
