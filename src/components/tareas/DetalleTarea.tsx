"use client";

/* Proyectos y tareas — el panel de detalle, al molde del de Blue OS
   (components/tareas/DetalleTarea.tsx): arriba dónde vive (proyecto › área) y a qué
   objetivo empuja; el nombre que se guarda al salir; los chips de tipo, estado,
   prioridad y responsables; la fecha en una línea; la descripción; las subtareas; y
   los comentarios. Lo que suma el Gantt de Expansión: inicio → fin, «Depende de» /
   «Bloquea a» y las horas estimadas. Lo que propone Martina se aprueba desde acá. */
import { useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/ui/ui";
import { relativo } from "@/lib/format";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import {
  TIPOS, bloqueaA, bloqueos, calendarioDe, diasEntre, estaAtrasada, estaCerrada, fechaLarga, fechaRelativa, haceCiclo, infoPrioridad,
  sinTildes, textoRecurrencia, type Tarea, type TipoTarea,
} from "@/lib/tareas/tipos";
import type { Recurrencia } from "@/lib/tareas/tipos";
import type { ID } from "@/lib/types";
import { useDatosTareas } from "./datos";
import {
  Bandera, CandadoPrivada, CarasResponsables, IcoCalendarioMas, IcoCerrar, IcoMas, IcoPin, IconoRepite, IconoTarea, OpcionPop, Pop,
  PopEstado, PopObjetivo, PopPersonas, PopPrioridad, SelectorFecha,
} from "./piezas";
import { useTareas } from "./TareasShell";

type Campo = "estado" | "prioridad" | "responsable" | "fecha" | "inicio" | "tipo" | "objetivo" | "proyecto" | "menu" | "depende";
const claseEstado = (e: string) => e.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/g, "-");
const ORIGEN: Record<string, string> = { audio: "un audio", reunion: "una reunión", martina: "Martina", slack: "Slack", plantilla: "la plantilla" };

const Chevron = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
);

export function DetalleTarea({ id, onCerrar }: { id: ID; onCerrar: () => void }) {
  const d = useDatosTareas();
  const { abrir, avisar } = useTareas();
  const t = d.porId.get(id);
  const [edit, setEdit] = useState<{ campo: Campo; ancla: HTMLElement } | null>(null);
  const [nombre, setNombre] = useState<string | null>(null);
  const [desc, setDesc] = useState<string | null>(null);
  const [nuevaSub, setNuevaSub] = useState<string | null>(null);
  const [comentario, setComentario] = useState("");
  const [verSub, setVerSub] = useState(true);
  const descRef = useRef<HTMLTextAreaElement | null>(null);

  const hijas = useMemo(() => d.tareas.filter((x) => x.madreId === id).sort((a, b) => a.orden - b.orden), [d.tareas, id]);
  const coms = useMemo(() => d.comentarios.filter((c) => c.tareaId === id).sort((a, b) => a.creadoEn.localeCompare(b.creadoEn)), [d.comentarios, id]);

  if (!t) {
    return (
      <>
        <button type="button" className="bt2-scrim" aria-label="Cerrar" onClick={onCerrar} />
        <aside className="bt2-detalle" aria-label="La tarea no está">
          <div className="bt2-detalle-top">
            <span style={{ flex: 1, fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>Tarea</span>
            <button type="button" className="bt2-ico-btn" aria-label="Cerrar" onClick={onCerrar}>{IcoCerrar}</button>
          </div>
          <div className="bt2-detalle-cuerpo">
            <div className="bt2-vacio" style={{ border: 0 }}>
              <div className="bt2-vacio-tit">Esta tarea ya no está o no la podés ver</div>
            </div>
          </div>
        </aside>
      </>
    );
  }

  const proyecto = d.proyectos.find((p) => p.id === t.proyectoId) ?? d.e.proyectos?.find((p) => p.id === t.proyectoId);
  const area = proyecto?.areas.find((a) => a.id === t.areaId);
  const objetivo = t.objetivoId ? d.objetivos.find((o) => o.id === t.objetivoId) : null;
  const madre = t.madreId ? d.porId.get(t.madreId) : null;
  const fijada = !!d.yo && d.yo in t.fijadas;
  const cambiar = (c: Partial<Tarea>) => A.editarTarea(t.id, c);
  const abrirCampo = (campo: Campo) => (e: React.MouseEvent<HTMLElement>) => setEdit({ campo, ancla: e.currentTarget });
  const cerrarEdit = () => setEdit(null);
  const espera = bloqueos(t, d.porId);
  const bloquea = bloqueaA(t.id, d.tareas);
  const responsables = t.responsables;
  const unoSolo = responsables.length === 1 ? d.equipo.find((m) => m.id === responsables[0]) : undefined;
  const nombreVisible = nombre ?? t.nombre;
  const duracion = t.inicio && t.fecha ? (diasEntre(t.inicio, t.fecha) ?? 0) + 1 : null;

  const guardarDesc = () => {
    if (desc !== null && desc !== t.descripcion) cambiar({ descripcion: desc });
    setDesc(null);
  };

  return (
    <>
      <button type="button" className="bt2-scrim" aria-label="Cerrar el detalle" onClick={() => { guardarDesc(); onCerrar(); }} />
      <aside className="bt2-detalle" aria-label={`Detalle de ${t.nombre}`}>
        <div className="bt2-detalle-top">
          <button type="button" className="bt2-chip bt2-chip-dato bt2-detalle-area" onClick={abrirCampo("proyecto")}
            aria-label={`Proyecto ${proyecto?.nombre ?? ""}${area ? ` › ${area.nombre}` : ""}. Mover`}>
            <span className="bt2-punto" style={{ background: area?.color ?? proyecto?.color ?? "var(--text-disabled)" }} aria-hidden />
            {proyecto?.nombre ?? "Sin proyecto"}{area ? ` › ${area.nombre}` : ""}
            <Chevron />
          </button>
          <button type="button" className={`bt2-chip bt2-chip-dato bt2-detalle-obj${objetivo ? " obj" : ""}`} onClick={abrirCampo("objetivo")}
            title={objetivo ? `Objetivo ${objetivo.nombre}` : "Sin objetivo"}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" />
            </svg>
            <span className="bt2-detalle-obj-txt">{objetivo ? objetivo.nombre : "Sin objetivo"}</span>
            <Chevron />
          </button>
          <span className="bt2-esp" />
          {d.yo && (
            <button type="button" className={`bt2-ico-btn${fijada ? " on" : ""}`} aria-pressed={fijada}
              title={fijada ? "Sacar de mis prioridades" : "Fijar en mis prioridades"} onClick={() => A.fijar(t.id, d.yo!, !fijada)}
              style={fijada ? { color: "var(--accent)" } : undefined}>{IcoPin}</button>
          )}
          <button type="button" className="bt2-ico-btn" aria-label="Más acciones" onClick={abrirCampo("menu")}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
          </button>
          <button type="button" className="bt2-ico-btn" aria-label="Cerrar el detalle" onClick={() => { guardarDesc(); onCerrar(); }}>{IcoCerrar}</button>
        </div>

        <div className="bt2-detalle-cuerpo">
          {t.porAprobar && (
            <div className="bt2-aviso" role="status" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <span style={{ flex: 1 }}>
                Propuesta de Martina{t.origen in ORIGEN ? `, sacada de ${ORIGEN[t.origen]}` : ""}{t.propuestaDe ? ` (${t.propuestaDe})` : ""}. No cuenta hasta que alguien la apruebe.
              </span>
              <button type="button" className="bt2-btn" onClick={() => { A.descartar([t.id]); avisar("Propuesta descartada"); onCerrar(); }}>Descartar</button>
              <button type="button" className="bt2-btn-primario" onClick={() => { A.aprobar([t.id]); avisar("Aprobada: ya está en la lista de su responsable"); }}>Aprobar</button>
            </div>
          )}

          {madre && (
            <div className="bt2-subtarea-de">
              <span>{madre.tipo === "milestone" ? "Tarea de" : "Subtarea de"}</span>
              <button type="button" onClick={() => abrir(madre.id)} title={`Abrir ${madre.nombre}`}>
                <IconoTarea tipo={madre.tipo} estado="sin iniciar" tam={14} decorativo />
                <span>{madre.nombre}</span>
              </button>
            </div>
          )}

          {nombre !== null ? (
            <input autoFocus className="bt2-nombre-edit" value={nombre} aria-label="Nombre de la tarea"
              onChange={(e) => setNombre(e.target.value)}
              onBlur={() => { if (nombre.trim() && nombre !== t.nombre) cambiar({ nombre }); setNombre(null); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") { e.preventDefault(); setNombre(null); }
              }} />
          ) : (
            <button type="button" onClick={() => setNombre(t.nombre)} aria-label="Editar el nombre de la tarea" className="bt2-nombre-ver">
              <h2>{nombreVisible}{t.privada && <CandadoPrivada tam={17} />}</h2>
            </button>
          )}

          <div className="bt2-detalle-chips">
            <button type="button" className="bt2-chip-tipo" onClick={abrirCampo("tipo")} aria-haspopup="listbox">
              <IconoTarea tipo={t.tipo} estado="sin iniciar" tam={13} decorativo />
              {TIPOS.find((x) => x.id === t.tipo)?.label}
              <Chevron />
            </button>
            <button type="button" className={`bt2-chip-estado st-${claseEstado(t.estado)}`} onClick={abrirCampo("estado")} aria-haspopup="listbox">
              <IconoTarea tipo={t.tipo} estado={t.estado} tam={13} decorativo />
              {t.estado}
              <Chevron />
            </button>
            <button type="button" className="bt2-chip-prio" onClick={abrirCampo("prioridad")} aria-haspopup="listbox"
              aria-label={`Prioridad ${infoPrioridad(t.prioridad).label}. Cambiar`}>
              <Bandera prioridad={t.prioridad} tam={16} />
              <span>{infoPrioridad(t.prioridad).label}</span>
            </button>
            <button type="button" className="bt2-chip-resp" onClick={abrirCampo("responsable")}
              title={responsables.map((r) => d.equipo.find((m) => m.id === r)?.nombre ?? "").join(", ") || "Responsable"}>
              {responsables.length === 0
                ? <span className="bt2-falta">Falta responsable</span>
                : unoSolo
                  ? <><Avatar nombre={unoSolo.nombre} size={22} foto={d.fotos[unoSolo.id]} />{unoSolo.nombre}</>
                  : <CarasResponsables ids={responsables} equipo={d.equipoTodo} fotos={d.fotos} />}
            </button>
          </div>

          <div className="bt2-datos-linea">
            <button type="button" className="bt2-dato-btn" onClick={abrirCampo("inicio")} data-tip={t.inicio ? `Arranca ${fechaLarga(t.inicio)}` : undefined}
              aria-label={t.inicio ? `Inicio ${fechaLarga(t.inicio)}. Cambiar` : "Sin inicio. Elegir"}>
              {t.inicio ? <span>{fechaRelativa(t.inicio, d.hoy)}</span> : <span style={{ color: "var(--text-tertiary)" }}>Inicio</span>}
            </button>
            <span aria-hidden style={{ color: "var(--text-tertiary)" }}>→</span>
            <button type="button" className="bt2-dato-btn" onClick={abrirCampo("fecha")} data-tip={t.fecha ? fechaLarga(t.fecha) : undefined}
              aria-label={t.fecha ? `Fecha ${fechaLarga(t.fecha)}. Cambiar` : "Falta la fecha. Elegir"}>
              {t.fecha
                ? <span className={estaAtrasada(t, d.hoy) ? "bt2-vencida" : undefined} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {IcoCalendarioMas}{fechaRelativa(t.fecha, d.hoy)}
                  </span>
                : <span className="bt2-falta">Falta fecha</span>}
            </button>
            {duracion !== null && duracion > 1 && <span className="bt2-chip" title="Duración">{duracion} días</span>}
            {t.fecha && <span className="bt2-chip" title="Calendario">{calendarioDe(t.fecha)}</span>}
            {t.recurrencia && (
              <button type="button" className="bt2-chip bt2-chip-dato" onClick={abrirCampo("fecha")} title="Se repite">
                <IconoRepite />{textoRecurrencia(t.recurrencia as Recurrencia)}
              </button>
            )}
            <label className="bt2-chip" title="Horas estimadas: con esto se mide la carga de cada uno" style={{ gap: 4 }}>
              <input type="number" min={0} step={0.5} className="bt2-campo" aria-label="Horas estimadas"
                style={{ width: 54, padding: "0 4px", height: 22 }} value={t.estimacionHoras ?? ""}
                onChange={(e) => cambiar({ estimacionHoras: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })} />
              h
            </label>
            {t.creadoEn && <span className="bt2-datos-edad" data-tip={fechaLarga(t.creadoEn)}>creada {relativo(t.creadoEn)}</span>}
          </div>

          {/* Depende de / Bloquea a: lo del Gantt de Expansión. Una tarea bloqueada no
              arranca hasta que terminan las de antes; al cerrarse la última, la base le
              avisa a su responsable «Ya podés arrancar». */}
          <div className="bt2-seccion">
            <div className="bt2-sub-head" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <strong style={{ fontSize: "var(--text-small)" }}>Depende de</strong>
              {espera.some((x) => x.estado !== "completada") && <span className="bt2-chip" style={{ color: "var(--warning)" }}>Bloqueada</span>}
              <span className="bt2-esp" style={{ flex: 1 }} />
              <button type="button" className="bt2-sub-add" onClick={abrirCampo("depende")}>{IcoMas} Agregar</button>
            </div>
            {espera.length === 0 && <div style={{ fontSize: "var(--text-dense)", color: "var(--text-tertiary)", padding: "4px 0" }}>Puede arrancar cuando quiera</div>}
            {espera.map((x) => (
              <div key={x.id} className="bt2-sub-fila" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <IconoTarea tipo={x.tipo} estado={x.estado} />
                <button type="button" className="bt2-sub-nombre" onClick={() => abrir(x.id)} style={{ flex: 1, textAlign: "left" }}>{x.nombre}</button>
                <span style={{ fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>{x.fecha ? fechaRelativa(x.fecha, d.hoy) : ""}</span>
                <button type="button" className="bt2-ico-btn" aria-label={`Ya no depende de ${x.nombre}`}
                  onClick={() => cambiar({ bloqueadaPor: t.bloqueadaPor.filter((b) => b !== x.id) })}>{IcoCerrar}</button>
              </div>
            ))}
            {bloquea.length > 0 && (
              <div style={{ fontSize: "var(--text-dense)", color: "var(--text-tertiary)", paddingTop: 6 }}>
                Bloquea a: {bloquea.map((x, i) => (
                  <span key={x.id}>{i > 0 && ", "}<button type="button" className="bt2-migaja-btn" onClick={() => abrir(x.id)}>{x.nombre}</button></span>
                ))}
              </div>
            )}
          </div>

          <div className="bt2-seccion bt2-descripcion">
            <textarea ref={descRef} className="bt2-campo bt2-desc-edit" rows={Math.min(14, Math.max(3, (desc ?? t.descripcion).split("\n").length + 1))}
              placeholder="Agregá una descripción, el alcance, los recursos o un link…" aria-label="Descripción"
              value={desc ?? t.descripcion} onChange={(e) => setDesc(e.target.value)} onBlur={guardarDesc}
              style={{ width: "100%", resize: "vertical", lineHeight: 1.5 }} />
          </div>

          <div className="bt2-seccion bt2-subtareas">
            <div className="bt2-sub-head">
              <button type="button" className="bt2-caret" aria-expanded={verSub} onClick={() => setVerSub((v) => !v)}
                aria-label={verSub ? "Plegar las subtareas" : "Desplegar las subtareas"}>
                <svg width="10" height="10" viewBox="0 0 10 10" style={{ transform: verSub ? undefined : "rotate(-90deg)" }}><path d="M1.2 2.6h7.6L5 7.6Z" fill="currentColor" /></svg>
              </button>
              <strong>{t.tipo === "milestone" ? "Tareas" : "Subtareas"}</strong>
              <span className="bt2-sub-cuenta">{hijas.filter((h) => h.estado === "completada").length}/{hijas.length}</span>
              <span style={{ flex: 1 }} />
              <button type="button" className="bt2-sub-add" onClick={() => { setVerSub(true); setNuevaSub(""); }}>{IcoMas} Agregar</button>
            </div>
            {verSub && hijas.map((h) => (
              <div key={h.id} className="bt2-sub-fila" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button type="button" className="bt2-celda" style={{ padding: 0, width: 20, height: 20 }} aria-label={`Completar ${h.nombre}`}
                  onClick={() => A.editarTarea(h.id, { estado: h.estado === "completada" ? "sin iniciar" : "completada" })}>
                  {/* Ya está en «Subtareas»: el ícono muestra el estado (el círculo), no la flechita de subtarea. */}
                  <IconoTarea tipo={h.tipo} estado={h.estado} esSub={false} />
                </button>
                <button type="button" className="bt2-sub-nombre" style={{ flex: 1, textAlign: "left" }} onClick={() => abrir(h.id)}>
                  <span className="bt2-sub-nombre-txt" style={estaCerrada(h.estado) ? { textDecoration: "line-through", color: "var(--text-tertiary)" } : undefined}>{h.nombre}</span>
                </button>
                {h.responsables.length > 0 && <CarasResponsables ids={h.responsables} equipo={d.equipoTodo} fotos={d.fotos} tam={18} />}
                <span style={{ fontSize: "var(--text-dense)", color: estaAtrasada(h, d.hoy) ? "var(--negative)" : "var(--text-tertiary)", minWidth: 56, textAlign: "right" }}>
                  {h.fecha ? fechaRelativa(h.fecha, d.hoy) : ""}
                </span>
              </div>
            ))}
            {nuevaSub !== null && (
              <input autoFocus className="bt2-campo bt2-sub-campo" value={nuevaSub} placeholder="Nombre de la subtarea y Enter"
                aria-label="Nueva subtarea" style={{ width: "100%", marginTop: 6 }}
                onChange={(e) => setNuevaSub(e.target.value)}
                onBlur={() => setNuevaSub(null)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") { e.preventDefault(); setNuevaSub(null); }
                  if (e.key === "Enter" && nuevaSub.trim()) {
                    A.crearTarea(t.proyectoId, nuevaSub, { madreId: t.id, areaId: t.areaId, privada: t.privada, responsables: t.responsables, orden: hijas.length }, d.yo ?? undefined);
                    setNuevaSub("");
                  }
                }} />
            )}
          </div>

          <div className="bt2-seccion">
            <strong style={{ fontSize: "var(--text-small)" }}>Comentarios</strong>
            <div className="bt2-hilo" style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
              {coms.length === 0 && <div style={{ fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>Todavía nadie comentó. Con @nombre le avisás a alguien.</div>}
              {coms.map((c) => (
                <div key={c.id} className="bt2-com" style={{ display: "flex", gap: 8 }}>
                  <Avatar nombre={c.autor} size={24} foto={c.autorId ? d.fotos[c.autorId] : undefined} />
                  <div className="bt2-com-cuerpo" style={{ flex: 1, minWidth: 0 }}>
                    <div className="bt2-com-meta" style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
                      <strong>{c.autor}</strong>
                      <span style={{ fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>{relativo(c.creadoEn)}{c.editadoEn ? " · editado" : ""}</span>
                      {c.autorId === d.yo && (
                        <button type="button" className="bt2-com-accion" style={{ marginLeft: "auto" }} onClick={() => A.borrarComentario(c.id)}>Borrar</button>
                      )}
                    </div>
                    <div className="bt2-com-txt" style={{ whiteSpace: "pre-wrap" }}>{c.texto}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="bt2-composer" style={{ marginTop: 10 }}>
              <textarea className="bt2-campo bt2-composer-campo" rows={2} value={comentario} placeholder="Escribí un comentario… (⌘ Enter para mandar)"
                aria-label="Nuevo comentario" style={{ width: "100%", resize: "vertical" }}
                onChange={(e) => setComentario(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    if (A.comentar(t.id, comentario, { id: d.yo, nombre: d.nombre })) setComentario("");
                  }
                }} />
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
                <button type="button" className="bt2-btn-primario" disabled={!comentario.trim()}
                  onClick={() => { if (A.comentar(t.id, comentario, { id: d.yo, nombre: d.nombre })) setComentario(""); }}>Comentar</button>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {edit?.campo === "estado" && <PopEstado ancla={edit.ancla} valor={t.estado} onElegir={(estado) => cambiar({ estado })} onCerrar={cerrarEdit} />}
      {edit?.campo === "prioridad" && <PopPrioridad ancla={edit.ancla} valor={t.prioridad} onElegir={(prioridad) => cambiar({ prioridad })} onCerrar={cerrarEdit} />}
      {edit?.campo === "responsable" && (
        <PopPersonas ancla={edit.ancla} equipo={d.equipo} fotos={d.fotos} elegidos={t.responsables} yo={d.yo}
          onCambiar={(responsables) => cambiar({ responsables })} onCerrar={cerrarEdit} />
      )}
      {(edit?.campo === "fecha" || edit?.campo === "inicio") && (
        <Pop ancla={edit.ancla} ancho={edit.campo === "fecha" ? 480 : 300} alto={360} etiqueta={edit.campo === "fecha" ? "Fecha" : "Inicio"} onCerrar={cerrarEdit}>
          {edit.campo === "fecha" ? (
            <SelectorFecha valor={t.fecha ?? null} hoy={d.hoy} recurrencia={(t.recurrencia as Recurrencia) ?? null}
              onElegir={(fecha) => { cambiar({ fecha, ...(t.inicio && t.inicio > fecha ? { inicio: fecha } : {}) }); cerrarEdit(); }}
              onLimpiar={() => { cambiar({ fecha: null }); cerrarEdit(); }}
              onRecurrencia={(r) => cambiar({ recurrencia: r, ...(r && t.tipo === "tarea" ? { tipo: "recurrente" as TipoTarea } : !r && t.tipo === "recurrente" ? { tipo: "tarea" as TipoTarea } : {}) })} />
          ) : (
            <SelectorFecha valor={t.inicio ?? null} hoy={d.hoy}
              onElegir={(inicio) => { cambiar({ inicio, ...(t.fecha && t.fecha < inicio ? { fecha: inicio } : {}) }); cerrarEdit(); }}
              onLimpiar={() => { cambiar({ inicio: null }); cerrarEdit(); }} />
          )}
        </Pop>
      )}
      {edit?.campo === "tipo" && (
        <Pop ancla={edit.ancla} ancho={190} etiqueta="Tipo" onCerrar={cerrarEdit}>
          {TIPOS.map((x) => (
            <OpcionPop key={x.id} grande sel={x.id === t.tipo} onClick={() => { cambiar({ tipo: x.id }); cerrarEdit(); }}>
              <IconoTarea tipo={x.id} estado="sin iniciar" decorativo /><span style={{ flex: 1 }}>{x.label}</span>
            </OpcionPop>
          ))}
        </Pop>
      )}
      {edit?.campo === "objetivo" && (
        <PopObjetivo ancla={edit.ancla} objetivos={d.objetivos} proyectoId={t.proyectoId} elegido={t.objetivoId}
          onElegir={(objetivoId) => cambiar({ objetivoId })} onCerrar={cerrarEdit} />
      )}
      {edit?.campo === "proyecto" && (
        <Pop ancla={edit.ancla} ancho={280} alto={420} etiqueta="Mover a" onCerrar={cerrarEdit}>
          {d.proyectos.map((p) => (
            <div key={p.id}>
              <OpcionPop sel={p.id === t.proyectoId && !t.areaId} onClick={() => { A.editarTareas([t.id, ...hijas.map((h) => h.id)], { proyectoId: p.id, areaId: null }); cerrarEdit(); }}>
                <span className="bt2-punto" style={{ background: p.color }} aria-hidden /><span style={{ flex: 1 }}>{p.nombre}</span>
              </OpcionPop>
              {p.areas.filter((a) => a.id !== "general").map((a) => (
                <OpcionPop key={a.id} sel={p.id === t.proyectoId && t.areaId === a.id}
                  onClick={() => { A.editarTareas([t.id, ...hijas.map((h) => h.id)], { proyectoId: p.id, areaId: a.id }); cerrarEdit(); }}>
                  <span style={{ width: 14 }} /><span className="bt2-punto" style={{ background: a.color }} aria-hidden /><span style={{ flex: 1 }}>{a.nombre}</span>
                </OpcionPop>
              ))}
            </div>
          ))}
        </Pop>
      )}
      {edit?.campo === "depende" && (
        <PopDepende ancla={edit.ancla} tarea={t} candidatas={d.tareas} porId={d.porId} onCerrar={cerrarEdit} avisar={avisar} />
      )}
      {edit?.campo === "menu" && (
        <Pop ancla={edit.ancla} ancho={230} alinear="derecha" etiqueta="Acciones" onCerrar={cerrarEdit}>
          <OpcionPop onClick={() => { void navigator.clipboard?.writeText(window.location.href); avisar("Link copiado"); cerrarEdit(); }}><span>Copiar link</span></OpcionPop>
          {d.yo && (
            <OpcionPop onClick={() => { A.seguir(t.id, d.yo!, !t.seguidores.includes(d.yo!)); cerrarEdit(); }}>
              <span>{t.seguidores.includes(d.yo) ? "Dejar de seguir" : "Seguir (me avisa cuando se complete)"}</span>
            </OpcionPop>
          )}
          <OpcionPop onClick={() => { cambiar({ privada: !t.privada }); cerrarEdit(); }}>
            <span>{t.privada ? "Hacerla visible para el equipo" : "Hacerla privada"}</span>
          </OpcionPop>
          <span className="bt2-menu-sep" />
          <OpcionPop onClick={() => {
            if (!window.confirm(`¿Borrar «${t.nombre}»${hijas.length ? ` y sus ${hijas.length} subtareas` : ""}? No se puede deshacer.`)) return;
            A.borrarTareas([t.id]); avisar("Tarea borrada"); onCerrar();
          }}><span className="bt2-dp-rojo">Borrar tarea</span></OpcionPop>
        </Pop>
      )}
    </>
  );
}

/** Elegir de qué tarea depende: las del mismo proyecto primero; las que armarían un
    círculo (A espera a B que espera a A) no se ofrecen. */
function PopDepende({ ancla, tarea, candidatas, porId, onCerrar, avisar }: {
  ancla: HTMLElement; tarea: Tarea; candidatas: Tarea[]; porId: ReadonlyMap<ID, Tarea>; onCerrar: () => void; avisar: (m: string) => void;
}) {
  const [q, setQ] = useState("");
  const lista = candidatas
    .filter((x) => x.id !== tarea.id && !tarea.bloqueadaPor.includes(x.id) && !x.porAprobar)
    .filter((x) => !q.trim() || sinTildes(x.nombre).includes(sinTildes(q.trim())))
    .sort((a, b) => Number(b.proyectoId === tarea.proyectoId) - Number(a.proyectoId === tarea.proyectoId) || (a.fecha ?? "9").localeCompare(b.fecha ?? "9"))
    .slice(0, 40);
  return (
    <Pop ancla={ancla} ancho={320} alto={380} etiqueta="Depende de" onCerrar={onCerrar}>
      <div style={{ position: "sticky", top: 0, background: "var(--bg-2)", padding: 6 }}>
        <input autoFocus className="bt2-campo bt2-buscar" placeholder="Buscar tarea" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%" }} aria-label="Buscar tarea" />
      </div>
      {lista.length === 0 && <div className="bt2-vacio-pop">No hay otra tarea con ese nombre</div>}
      {lista.map((x) => (
        <OpcionPop key={x.id} onClick={() => {
          if (haceCiclo(tarea.id, x.id, porId)) { avisar(`«${x.nombre}» ya espera a esta tarea: depender de ella las trabaría a las dos`); return; }
          A.editarTarea(tarea.id, { bloqueadaPor: [...tarea.bloqueadaPor, x.id] });
          onCerrar();
        }}>
          <IconoTarea tipo={x.tipo} estado={x.estado} decorativo />
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.nombre}</span>
        </OpcionPop>
      ))}
    </Pop>
  );
}
