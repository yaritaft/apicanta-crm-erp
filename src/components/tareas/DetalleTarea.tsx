"use client";

/* Proyectos y tareas — el panel de detalle, al molde del de Blue OS
   (components/tareas/DetalleTarea.tsx): arriba dónde vive (proyecto › área) y a qué
   objetivo empuja; el nombre que se guarda al salir; los chips de tipo, estado,
   prioridad y responsables; la fecha en una línea; la descripción; las subtareas; y
   los comentarios. Lo que suma el Gantt de Expansión: inicio → fin, «Depende de» /
   «Bloquea a» y las horas estimadas. Lo que propone Julieta se aprueba desde acá. */
import { useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/ui/ui";
import { relativo } from "@/lib/format";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import {
  TIPOS, bloqueaA, bloqueos, calendarioDe, diasEntre, estaAtrasada, estaCerrada, fechaLarga, fechaRelativa, haceCiclo, infoEstado, infoPrioridad,
  quienesLaVen, sinTildes, textoRecurrencia, type Tarea, type TipoTarea,
} from "@/lib/tareas/tipos";
import type { Recurrencia } from "@/lib/tareas/tipos";
import type { Adjunto, Comentario, ID } from "@/lib/types";
import { useDatosTareas } from "./datos";
import {
  Bandera, CandadoPrivada, CarasResponsables, IcoCerrar, IcoPin, IconoTarea, OpcionPop, Pop,
  PopEstado, PopObjetivo, PopPersonas, PopPrioridad, SelectorFecha,
} from "./piezas";
import { useTareas } from "./TareasShell";
import { ArchivosDeTarea } from "./ArchivosTarea";
import { ChatEquipo, type CanalChat } from "@/components/ficha/ChatEquipo";
import { CampoEstimacion, FilaAgregar, IcoProp, Propiedad, Vacio } from "./campos-detalle";
import { BUCKET_TAREAS } from "@/lib/adjuntos-chat";
import { useUsuarioActual } from "@/lib/usuario";

type Campo = "estado" | "prioridad" | "responsable" | "fecha" | "inicio" | "tipo" | "objetivo" | "proyecto" | "menu" | "depende" | "bloquea";
const claseEstado = (e: string) => e.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/g, "-");
const ORIGEN: Record<string, string> = { audio: "un audio", reunion: "una reunión", martina: "Julieta", slack: "Slack", plantilla: "la plantilla" };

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
  const [verSub, setVerSub] = useState(true);
  const descRef = useRef<HTMLTextAreaElement | null>(null);

  const hijas = useMemo(() => d.tareas.filter((x) => x.madreId === id).sort((a, b) => a.orden - b.orden), [d.tareas, id]);
  const coms = useMemo(() => d.comentarios.filter((c) => c.tareaId === id).sort((a, b) => a.creadoEn.localeCompare(b.creadoEn)), [d.comentarios, id]);
  /* Los comentarios son el mismo chat de la ficha (ChatEquipo): se le pasan con su forma y un canal que guarda en la tarea. */
  const usuario = useUsuarioActual();
  const chat = useMemo((): Comentario[] => coms.map((c) => ({
    id: c.id, contactoId: c.tareaId, autor: c.autor, texto: c.texto, creadoEn: c.creadoEn,
    /* Los viejos no guardaban el mail: si es mío por el id del equipo, va el mío (así puedo borrarlo y veo mi foto). */
    autorEmail: c.autorEmail ?? (c.autorId && c.autorId === d.yo ? usuario.email ?? undefined : undefined),
    adjuntos: c.adjuntos as Adjunto[], respondeA: c.madreId ?? undefined, reacciones: c.reacciones ?? [], citaA: c.citaA ?? undefined,
  })), [coms, d.yo, usuario.email]);
  const canal = useMemo((): CanalChat => ({
    carpeta: id, bucket: BUCKET_TAREAS,
    comentar: (texto, adjuntos, respondeA, citaA) => { A.comentar(id, texto, { id: d.yo, nombre: d.nombre, email: usuario.email }, respondeA, adjuntos, citaA); },
    reaccionar: (cid, emoji) => A.reaccionarComentario(cid, emoji, d.nombre, usuario.email),
    borrar: (cid) => A.borrarComentario(cid),
    vacio: "Con @nombre le avisás a alguien. Podés mandar archivos, capturas y notas de voz.",
  }), [id, d.yo, d.nombre, usuario.email]);

  if (!t) {
    return (
      <>
        <button type="button" className="bt2-scrim" aria-label="Cerrar" onClick={onCerrar} />
        <aside className="bt2-detalle" aria-label={d.cargando ? "Cargando la tarea" : "La tarea no está"} aria-busy={d.cargando || undefined}>
          <div className="bt2-detalle-top">
            <span style={{ flex: 1, fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>Tarea</span>
            <button type="button" className="bt2-ico-btn" aria-label="Cerrar" onClick={onCerrar}>{IcoCerrar}</button>
          </div>
          <div className="bt2-detalle-cuerpo">
            {d.cargando ? (
              <div className="bt2-cargando-tarea" role="status">
                <span className="skeleton" style={{ height: 30, width: "70%" }} />
                <span className="skeleton" style={{ height: 14, width: "45%" }} />
                {[0, 1, 2, 3].map((i) => <span key={i} className="skeleton" style={{ height: 18, width: `${60 - i * 8}%` }} />)}
                <span className="bt2-cargando-texto">Cargando la tarea…</span>
              </div>
            ) : (
              <div className="bt2-vacio" style={{ border: 0 }}>
                <div className="bt2-vacio-tit">Esta tarea ya no está o no la podés ver</div>
                <div className="bt2-vacio-sub">Si te la pasaron, pedile a quien la creó que te sume como seguidor o responsable.</div>
              </div>
            )}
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
  /* Todas de las que depende, también las cerradas (tachadas): si no, una ya hecha no se podía sacar. */
  const espera = t.bloqueadaPor.map((b) => d.porId.get(b)).filter((x): x is Tarea => !!x);
  const trabada = bloqueos(t, d.porId).length > 0;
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
                Propuesta de Julieta{t.origen in ORIGEN ? `, sacada de ${ORIGEN[t.origen]}` : ""}{t.propuestaDe ? ` (${t.propuestaDe})` : ""}. No cuenta hasta que alguien la apruebe.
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
          {/* Quién la ve, dicho siempre (Manu, 11/12: no se sabía que la del pony la veía todo el equipo). */}
          <p className="bt2-quien-ve"><CandadoPrivada tam={12} />{quienesLaVen(t, proyecto)}</p>

          <div className="bt2p-lista">
            <Propiedad icono={IcoProp.estado} etiqueta="Estado">
              <button type="button" className={`bt2p-btn bt2p-estado st-${claseEstado(t.estado)}`} onClick={abrirCampo("estado")} aria-haspopup="listbox"
                aria-label={`Estado ${infoEstado(t.estado).label}. Cambiar`}>
                <IconoTarea tipo="tarea" estado={t.estado} tam={13} decorativo />
                {infoEstado(t.estado).label}
              </button>
            </Propiedad>
            <Propiedad icono={IcoProp.persona} etiqueta="Responsables">
              <button type="button" className="bt2p-btn" onClick={abrirCampo("responsable")}
                aria-label={responsables.length ? `Responsables ${responsables.map((r) => d.equipoTodo.find((m) => m.id === r)?.nombre ?? "").join(", ")}. Cambiar` : "Falta responsable. Elegir"}>
                {responsables.length === 0
                  ? <Vacio falta>Falta responsable</Vacio>
                  : unoSolo
                    ? <><Avatar nombre={unoSolo.nombre} size={20} foto={d.fotos[unoSolo.id]} /><span>{unoSolo.nombre}</span></>
                    : <><CarasResponsables ids={responsables} equipo={d.equipoTodo} fotos={d.fotos} tam={20} />
                        <span className="bt2p-recorte">{responsables.map((r) => d.equipoTodo.find((m) => m.id === r)?.nombre.split(" ")[0] ?? "").join(", ")}</span></>}
              </button>
            </Propiedad>
            <Propiedad icono={IcoProp.fecha} etiqueta="Fechas">
              <button type="button" className="bt2p-btn" onClick={abrirCampo("inicio")}
                aria-label={t.inicio ? `Inicio ${fechaLarga(t.inicio)}. Cambiar` : "Sin inicio. Elegir"}>
                {t.inicio ? <span>{fechaRelativa(t.inicio, d.hoy)}{t.horaInicio && <span className="bt2-hora">{t.horaInicio}</span>}</span> : <Vacio>Inicio</Vacio>}
              </button>
              <span className="bt2p-flecha" aria-hidden>→</span>
              <button type="button" className="bt2p-btn" onClick={abrirCampo("fecha")}
                aria-label={t.fecha ? `Vence ${fechaLarga(t.fecha)}. Cambiar` : "Falta la fecha. Elegir"}>
                {t.fecha
                  ? <span className={estaAtrasada(t, d.hoy) ? "bt2-vencida" : undefined}>{fechaRelativa(t.fecha, d.hoy)}{t.horaFin && <span className="bt2-hora">{t.horaFin}</span>}</span>
                  : <Vacio falta>Falta fecha</Vacio>}
              </button>
              {(duracion ?? 0) > 1 && <span className="bt2p-meta">{duracion} días</span>}
              {t.fecha && <span className="bt2p-meta">{calendarioDe(t.fecha)}</span>}
            </Propiedad>
            {t.recurrencia && (
              <Propiedad icono={IcoProp.repite} etiqueta="Se repite">
                <button type="button" className="bt2p-btn" onClick={abrirCampo("fecha")}>{textoRecurrencia(t.recurrencia as Recurrencia)}</button>
              </Propiedad>
            )}
            <Propiedad icono={IcoProp.prioridad} etiqueta="Prioridad">
              <button type="button" className="bt2p-btn" onClick={abrirCampo("prioridad")} aria-haspopup="listbox"
                aria-label={`Prioridad ${t.prioridad ? infoPrioridad(t.prioridad).label : "vacía"}. Cambiar`}>
                {t.prioridad ? <><Bandera prioridad={t.prioridad} tam={14} /><span>{infoPrioridad(t.prioridad).label}</span></> : <Vacio />}
              </button>
            </Propiedad>
            <Propiedad icono={IcoProp.reloj} etiqueta="Estimación">
              <CampoEstimacion valor={t.estimacionHoras} onCambiar={(estimacionHoras) => cambiar({ estimacionHoras })} />
            </Propiedad>
            <Propiedad icono={IcoProp.tipo} etiqueta="Tipo">
              <button type="button" className="bt2p-btn" onClick={abrirCampo("tipo")} aria-haspopup="listbox">
                <IconoTarea tipo={t.tipo} estado="sin iniciar" tam={13} decorativo />
                <span>{TIPOS.find((x) => x.id === t.tipo)?.label}</span>
              </button>
            </Propiedad>
            {t.creadoEn && (
              <Propiedad icono={IcoProp.creada} etiqueta="Creada">
                <span className="bt2p-fijo" title={fechaLarga(t.creadoEn)}>{relativo(t.creadoEn)}{t.origen in ORIGEN ? `, desde ${ORIGEN[t.origen]}` : ""}</span>
              </Propiedad>
            )}
          </div>

          {/* Depende de / Bloquea a: lo del Gantt de Expansión. Una tarea bloqueada no
              arranca hasta que terminan las de antes; al cerrarse la última, la base le
              avisa a su responsable «Ya podés arrancar». */}
          <div className="bt2-seccion bt2p-seccion">
            <div className="bt2p-titulo">
              <span>Depende de</span>
              {trabada && <span className="bt2p-etiqueta aviso">Bloqueada</span>}
              {espera.length > 0 && <span className="bt2p-cuenta">{espera.filter((x) => estaCerrada(x.estado)).length}/{espera.length} listas</span>}
            </div>
            {espera.map((x) => (
              <FilaRelacion key={x.id} tarea={x} hoy={d.hoy} onAbrir={() => abrir(x.id)} quitar={`Ya no depende de ${x.nombre}`}
                onQuitar={() => { cambiar({ bloqueadaPor: t.bloqueadaPor.filter((b) => b !== x.id) }); avisar(`Ya no espera a «${x.nombre}»`); }} />
            ))}
            <FilaAgregar texto="Agregar una tarea de la que depende" onClick={abrirCampo("depende")} />
          </div>

          <div className="bt2-seccion bt2p-seccion">
            <div className="bt2p-titulo">
              <span>Bloquea a</span>
              {bloquea.length > 0 && <span className="bt2p-cuenta">{bloquea.length} {bloquea.length === 1 ? "espera" : "esperan"} a esta</span>}
            </div>
            {bloquea.map((x) => (
              <FilaRelacion key={x.id} tarea={x} hoy={d.hoy} onAbrir={() => abrir(x.id)} quitar={`${x.nombre} ya no espera a esta tarea`}
                onQuitar={() => { A.editarTarea(x.id, { bloqueadaPor: x.bloqueadaPor.filter((b) => b !== t.id) }); avisar(`«${x.nombre}» ya no espera a esta tarea`); }} />
            ))}
            <FilaAgregar texto="Agregar una tarea que espera a esta" onClick={abrirCampo("bloquea")} />
          </div>

          <div className="bt2-seccion bt2p-seccion">
            <div className="bt2p-titulo"><span>Descripción</span></div>
            <textarea ref={descRef} className="bt2p-desc" rows={3}
              placeholder="Escribí el alcance, los recursos o pegá un link…" aria-label="Descripción"
              value={desc ?? t.descripcion} onChange={(e) => setDesc(e.target.value)} onBlur={guardarDesc} />
          </div>

          <ArchivosDeTarea tareaId={t.id} adjuntos={t.adjuntos} yoNombre={d.nombre} avisar={avisar} />

          <div className="bt2-seccion bt2p-seccion">
            <div className="bt2p-titulo">
              <button type="button" className="bt2p-caret" aria-expanded={verSub} onClick={() => setVerSub((v) => !v)}
                aria-label={verSub ? "Plegar las subtareas" : "Desplegar las subtareas"}>
                <svg width="10" height="10" viewBox="0 0 10 10" style={{ transform: verSub ? undefined : "rotate(-90deg)" }}><path d="M1.2 2.6h7.6L5 7.6Z" fill="currentColor" /></svg>
              </button>
              <span>{t.tipo === "milestone" ? "Tareas" : "Subtareas"}</span>
              {hijas.length > 0 && <span className="bt2p-cuenta">{hijas.filter((h) => h.estado === "completada").length}/{hijas.length}</span>}
            </div>
            {verSub && hijas.map((h) => (
              <div key={h.id} className="bt2p-item">
                <button type="button" className="bt2p-item-ico boton" aria-label={estaCerrada(h.estado) ? `Reabrir ${h.nombre}` : `Completar ${h.nombre}`}
                  onClick={() => A.editarTarea(h.id, { estado: h.estado === "completada" ? "sin iniciar" : "completada" })}>
                  {/* Ya está en «Subtareas»: el ícono muestra el estado (el círculo), no la flechita de subtarea. */}
                  <IconoTarea tipo={h.tipo} estado={h.estado} esSub={false} decorativo />
                </button>
                <button type="button" className="bt2p-item-nombre" onClick={() => abrir(h.id)}>
                  <span className={estaCerrada(h.estado) ? "hecha" : undefined}>{h.nombre}</span>
                </button>
                {h.responsables.length > 0 && <CarasResponsables ids={h.responsables} equipo={d.equipoTodo} fotos={d.fotos} tam={18} />}
                <span className={`bt2p-item-meta${estaAtrasada(h, d.hoy) ? " vencida" : ""}`}>{h.fecha ? fechaRelativa(h.fecha, d.hoy) : ""}</span>
              </div>
            ))}
            {verSub && (
              <FilaAgregar texto={t.tipo === "milestone" ? "Agregar tarea" : "Agregar subtarea"} placeholder="Nombre y Enter"
                abierta={nuevaSub !== null} onAbrir={() => setNuevaSub("")} onCerrar={() => setNuevaSub(null)}
                onCrear={(n) => A.crearTarea(t.proyectoId, n, { madreId: t.id, areaId: t.areaId, privada: t.privada, responsables: t.responsables, orden: hijas.reduce((m, h) => Math.max(m, h.orden), -1) + 1 }, d.yo ?? undefined)} />
            )}
          </div>

          <div className="bt2-seccion bt2-chat">
            <ChatEquipo contactoId={t.id} comentarios={chat} titulo="Comentarios" canal={canal} />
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
        <Pop ancla={edit.ancla} ancho={edit.campo === "fecha" ? 480 : 300} alto={410} etiqueta={edit.campo === "fecha" ? "Fecha" : "Inicio"} onCerrar={cerrarEdit}>
          {edit.campo === "fecha" ? (
            <SelectorFecha valor={t.fecha ?? null} hoy={d.hoy} recurrencia={(t.recurrencia as Recurrencia) ?? null}
              hora={t.horaFin ?? null} onHora={(horaFin) => cambiar({ horaFin })}
              onElegir={(fecha) => { cambiar({ fecha, ...(t.inicio && t.inicio > fecha ? { inicio: fecha } : {}) }); cerrarEdit(); }}
              onLimpiar={() => { cambiar({ fecha: null, horaFin: null }); cerrarEdit(); }}
              onRecurrencia={(r) => cambiar({ recurrencia: r, ...(r && t.tipo === "tarea" ? { tipo: "recurrente" as TipoTarea } : !r && t.tipo === "recurrente" ? { tipo: "tarea" as TipoTarea } : {}) })} />
          ) : (
            <SelectorFecha valor={t.inicio ?? null} hoy={d.hoy}
              hora={t.horaInicio ?? null} onHora={(horaInicio) => cambiar({ horaInicio })}
              onElegir={(inicio) => { cambiar({ inicio, ...(t.fecha && t.fecha < inicio ? { fecha: inicio } : {}) }); cerrarEdit(); }}
              onLimpiar={() => { cambiar({ inicio: null, horaInicio: null }); cerrarEdit(); }} />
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
      {(edit?.campo === "depende" || edit?.campo === "bloquea") && (
        <PopDepende ancla={edit.ancla} tarea={t} sentido={edit.campo} candidatas={d.tareas} porId={d.porId} onCerrar={cerrarEdit} avisar={avisar} />
      )}
      {edit?.campo === "menu" && (
        <Pop ancla={edit.ancla} ancho={230} alinear="derecha" etiqueta="Acciones" onCerrar={cerrarEdit}>
          <OpcionPop onClick={() => {
            const link = window.location.href;
            cerrarEdit();
            if (!navigator.clipboard) { avisar("El navegador no deja copiar: copiá el link de la barra de direcciones"); return; }
            navigator.clipboard.writeText(link).then(() => avisar("Link copiado"), () => avisar("El navegador no deja copiar: copiá el link de la barra de direcciones"));
          }}><span>Copiar link</span></OpcionPop>
          {d.yo && (
            <OpcionPop onClick={() => { A.seguir(t.id, d.yo!, !t.seguidores.includes(d.yo!)); cerrarEdit(); }}>
              <span>{t.seguidores.includes(d.yo) ? "Dejar de seguir" : "Seguir (me avisa cuando se complete)"}</span>
            </OpcionPop>
          )}
          <OpcionPop onClick={() => { cambiar({ privada: !t.privada }); cerrarEdit(); }}>
            <span>{t.privada ? "Abrirla al proyecto" : "Hacerla privada"}</span>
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

/** Un renglón de «Depende de» o «Bloquea a»: abre la tarea y tiene su ✕ siempre a la vista. */
function FilaRelacion({ tarea: x, hoy, onAbrir, onQuitar, quitar }: { tarea: Tarea; hoy: string; onAbrir: () => void; onQuitar: () => void; quitar: string }) {
  return (
    <div className="bt2p-item">
      <span className="bt2p-item-ico"><IconoTarea tipo={x.tipo} estado={x.estado} decorativo /></span>
      <button type="button" className="bt2p-item-nombre" onClick={onAbrir} title={`Abrir ${x.nombre}`}>
        <span className={estaCerrada(x.estado) ? "hecha" : undefined}>{x.nombre}</span>
      </button>
      <span className="bt2p-item-meta">{x.fecha ? fechaRelativa(x.fecha, hoy) : ""}</span>
      <button type="button" className="bt2p-item-x siempre" aria-label={quitar} title={quitar} onClick={onQuitar}>{IcoCerrar}</button>
    </div>
  );
}

/** Elegir una tarea para relacionar: «depende» = esta espera a la elegida; «bloquea» = la elegida
    espera a esta. Las del mismo proyecto primero; las que armarían un círculo se avisan y no se guardan. */
function PopDepende({ ancla, tarea, sentido, candidatas, porId, onCerrar, avisar }: {
  ancla: HTMLElement; tarea: Tarea; sentido: "depende" | "bloquea"; candidatas: Tarea[]; porId: ReadonlyMap<ID, Tarea>; onCerrar: () => void; avisar: (m: string) => void;
}) {
  const [q, setQ] = useState("");
  const ya = (x: Tarea) => sentido === "depende" ? tarea.bloqueadaPor.includes(x.id) : x.bloqueadaPor.includes(tarea.id);
  /* Las que armarían un círculo (cada una esperando a la otra) se ven, pero en gris y con el motivo. */
  const traba = (x: Tarea) => sentido === "depende" ? haceCiclo(tarea.id, x.id, porId) : haceCiclo(x.id, tarea.id, porId);
  const lista = candidatas
    .filter((x) => x.id !== tarea.id && !ya(x) && !x.porAprobar)
    .filter((x) => !q.trim() || sinTildes(x.nombre).includes(sinTildes(q.trim())))
    .sort((a, b) => Number(traba(a)) - Number(traba(b)) || Number(b.proyectoId === tarea.proyectoId) - Number(a.proyectoId === tarea.proyectoId) || (a.fecha ?? "9").localeCompare(b.fecha ?? "9"))
    .slice(0, 40);
  const primera = lista.find((x) => !traba(x));
  const elegir = (x: Tarea) => {
    if (sentido === "depende") {
      if (haceCiclo(tarea.id, x.id, porId)) { avisar(`«${x.nombre}» ya espera a esta tarea: depender de ella las trabaría a las dos`); return; }
      A.editarTarea(tarea.id, { bloqueadaPor: [...tarea.bloqueadaPor, x.id] });
    } else {
      if (haceCiclo(x.id, tarea.id, porId)) { avisar(`Esta tarea ya espera a «${x.nombre}»: se trabarían las dos`); return; }
      A.editarTarea(x.id, { bloqueadaPor: [...x.bloqueadaPor, tarea.id] });
    }
    onCerrar();
  };
  return (
    <Pop ancla={ancla} ancho={340} alto={380} etiqueta={sentido === "depende" ? "Depende de" : "Bloquea a"} onCerrar={onCerrar}>
      <div className="bt2p-pop-campo">
        <input autoFocus className="bt2p-input" placeholder="Buscar tarea" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar tarea"
          onKeyDown={(e) => { if (e.key === "Enter" && primera) { e.preventDefault(); elegir(primera); } }} />
      </div>
      {lista.length === 0 && <div className="bt2-vacio-pop">No hay otra tarea con ese nombre</div>}
      {lista.map((x) => (
        <OpcionPop key={x.id} onClick={() => elegir(x)}>
          <IconoTarea tipo={x.tipo} estado={x.estado} decorativo />
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", opacity: traba(x) ? 0.5 : 1 }}>{x.nombre}</span>
          {traba(x) && <span className="bt2p-meta">{sentido === "depende" ? "ya espera a ésta" : "ésta ya la espera"}</span>}
        </OpcionPop>
      ))}
    </Pop>
  );
}
