"use client";

/* Proyectos y tareas — «Mis tareas»: lo que cada uno abre a la mañana. Al molde de la de
   Blue OS (components/tareas/MisTareas.tsx): arriba las PRIORIDADES fijadas (se ordenan
   arrastrando y se sacan con la ✕; una fijada sigue saliendo abajo con el pin lleno) y
   abajo lo ASIGNADO A MÍ agrupado por cercanía contra el hoy del negocio: Atrasadas ·
   Hoy · Mañana · Esta semana · Semana siguiente · Más adelante · Sin fecha. Arrastrar
   una fila de abajo a Prioridades la fija. Suma lo del Gantt: la que está bloqueada lo
   dice, y arriba de todo va «Lo que viene» (lo próximo que se destraba). */
import { useMemo, useState } from "react";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import {
  CERCANIA, bloqueos, calendarioDe, cercaniaDe, estaCerrada, fechaRelativa, infoPrioridad, sinTildes, type Tarea,
} from "@/lib/tareas/tipos";
import type { ID } from "@/lib/types";
import { useDatosTareas } from "./datos";
import {
  Bandera, CandadoPrivada, IcoPin, IconoRepite, IconoTarea, NombreEnFila, Pop, PopEstado, PopObjetivo, PopPrioridad, SelectorFecha,
} from "./piezas";
import { useTareas } from "./TareasShell";

const TOPE = 20;
const MIME = "application/x-tarea-apicanta";
const ABIERTOS = new Set(["atrasadas", "hoy", "manana"]);
type Campo = "estado" | "prioridad" | "fecha" | "objetivo";

export function MisTareas({ miembroId }: { miembroId?: ID | null }) {
  const d = useDatosTareas();
  const { abrir, seleccionada, avisar } = useTareas();
  const quien = miembroId ?? d.yo;
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [verCompletadas, setVerCompletadas] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<{ id: ID; campo: Campo; ancla: HTMLElement } | null>(null);
  const [arrastrandoPin, setArrastrandoPin] = useState<ID | null>(null);
  const [sobrePri, setSobrePri] = useState(false);

  const proyectoDe = useMemo(() => new Map((d.e.proyectos ?? []).map((p) => [p.id, p] as const)), [d.e.proyectos]);
  const objetivoDe = useMemo(() => new Map(d.objetivos.map((o) => [o.id, o] as const)), [d.objetivos]);
  const mias = useMemo(() => (quien ? d.tareas.filter((t) => t.responsables.includes(quien) && !t.porAprobar) : []), [d.tareas, quien]);
  const pines = useMemo(() => (quien ? d.tareas.filter((t) => quien in t.fijadas).sort((a, b) => a.fijadas[quien] - b.fijadas[quien]) : []), [d.tareas, quien]);
  const fijadas = new Set(pines.map((t) => t.id));

  const grupos = useMemo(() => {
    const busca = sinTildes(q.trim());
    const lista = mias.filter((t) => (verCompletadas ? true : !estaCerrada(t.estado)) && (!busca || sinTildes(t.nombre).includes(busca)));
    const abiertas = lista.filter((t) => !estaCerrada(t.estado));
    const gs = CERCANIA.map((c) => ({
      id: c.id as string, label: c.label,
      tareas: abiertas.filter((t) => cercaniaDe(t.fecha, d.hoy) === c.id).sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? "") || infoPrioridad(a.prioridad).id.localeCompare(infoPrioridad(b.prioridad).id)),
    })).filter((g) => g.tareas.length);
    if (verCompletadas) {
      const hechas = lista.filter((t) => estaCerrada(t.estado)).sort((a, b) => (b.cerradaEn ?? "").localeCompare(a.cerradaEn ?? "")).slice(0, 100);
      if (hechas.length) gs.push({ id: "completadas", label: "Completadas", tareas: hechas });
    }
    return gs;
  }, [mias, verCompletadas, q, d.hoy]);

  const fijar = (t: Tarea, posicion?: number) => {
    if (!quien) return;
    if (!fijadas.has(t.id) && pines.length >= TOPE) { avisar("Ya tenés 20 prioridades fijadas. Sacá una para fijar otra: si son veinte, ya no son prioridades."); return; }
    if (posicion === undefined || !pines.length) { A.fijar(t.id, quien, true); return; }
    /* Reordenar: se reescriben los órdenes de las fijadas con la nueva posición. */
    const orden = pines.filter((p) => p.id !== t.id);
    orden.splice(Math.min(posicion, orden.length), 0, t);
    orden.forEach((p, i) => { if (p.fijadas[quien] !== i + 1) A.editarTarea(p.id, { fijadas: { ...p.fijadas, [quien]: i + 1 } }); });
  };
  const migaja = (t: Tarea) => {
    const p = proyectoDe.get(t.proyectoId);
    const area = p?.areas.find((a) => a.id === t.areaId);
    return `${p?.nombre ?? ""}${area && area.id !== "general" ? ` › ${area.nombre}` : ""}`;
  };
  const tEdit = edit ? d.porId.get(edit.id) : null;
  const estaAbierto = (id: string) => abiertos[id] ?? (q.trim() ? true : ABIERTOS.has(id));
  const colObjetivo = (t: Tarea) => {
    const obj = t.objetivoId ? objetivoDe.get(t.objetivoId) : null;
    return (
      <span className="bt2-mis-obj">
        <button type="button" className="bt2-celda" style={{ maxWidth: "100%" }} aria-label={`Cambiar el objetivo de ${t.nombre}`} data-tip={obj ? obj.nombre : undefined}
          onClick={(e) => setEdit({ id: t.id, campo: "objetivo", ancla: e.currentTarget })}>
          {obj ? <span className="bt2-chip obj">{obj.nombre}</span> : <span className="bt2-chip ninguno">Ninguno</span>}
        </button>
      </span>
    );
  };
  const nombreCelda = (t: Tarea) => (
    <span className="bt2-mis-nom" data-tarea-id={t.id}>
      <button type="button" className="bt2-celda bt2-mis-ico" aria-label={`Cambiar el estado de ${t.nombre}`} onClick={(e) => setEdit({ id: t.id, campo: "estado", ancla: e.currentTarget })}>
        <IconoTarea tipo={t.tipo} estado={t.estado} esSub={!!t.madreId} />
      </button>
      <span className="bt2-mis-textos">
        <span className="bt2-migaja">{migaja(t)}</span>
        {t.madreId && <span className="bt2-mis-madre">{d.porId.get(t.madreId)?.nombre}</span>}
        <span className="bt2-mis-nombre-fila">
          <NombreEnFila nombre={t.nombre} clase="bt2-mis-nombre" onAbrir={() => abrir(t.id)} onGuardar={(nombre) => A.editarTarea(t.id, { nombre })}
            extra={<>
              {t.privada && <CandadoPrivada />}
              {bloqueos(t, d.porId).length > 0 && !estaCerrada(t.estado) && <span className="bt2-chip" style={{ color: "var(--warning)", marginLeft: 6 }} title={`Espera a: ${bloqueos(t, d.porId).map((b) => b.nombre).join(", ")}`}>Bloqueada</span>}
            </>} />
        </span>
      </span>
    </span>
  );
  const prioridadCelda = (t: Tarea) => (
    <button type="button" className="bt2-celda bt2-pri-col-pri bt2-pri-pri" aria-label={`Cambiar la prioridad de ${t.nombre}`} onClick={(e) => setEdit({ id: t.id, campo: "prioridad", ancla: e.currentTarget })}>
      <Bandera prioridad={t.prioridad} tam={14} /><span>{infoPrioridad(t.prioridad).label}</span>
    </button>
  );
  const fechaCelda = (t: Tarea) => {
    const vence = cercaniaDe(t.fecha, d.hoy);
    return (
      <button type="button" className="bt2-celda num bt2-mis-fecha" aria-label={`Cambiar la fecha de ${t.nombre}`} onClick={(e) => setEdit({ id: t.id, campo: "fecha", ancla: e.currentTarget })}>
        {t.recurrencia && <IconoRepite tam={14} />}
        <span className={estaCerrada(t.estado) ? "cerrada" : vence === "atrasadas" ? "bt2-vencida" : vence === "hoy" ? "hoy" : undefined} style={t.fecha ? undefined : { color: "var(--text-tertiary)" }}>
          {fechaRelativa(t.fecha, d.hoy) || "Sin fecha"}{t.fecha && t.horaFin && <span className="bt2-hora">{t.horaFin}</span>}
        </span>
      </button>
    );
  };
  const calCelda = (t: Tarea) => (
    <span className="bt2-celda bt2-pri-col-cal" style={{ cursor: "default" }}>
      {t.fecha ? <span className="bt2-chip">{calendarioDe(t.fecha)}</span> : <span className="bt2-pri-sin-cal">—</span>}
    </span>
  );

  if (!quien) {
    return (
      <div className="bt2-card bt2-vacio">
        <div className="bt2-vacio-tit">Tu usuario no está en Equipo</div>
        <div className="bt2-vacio-sub">Para tener tareas asignadas, tu mail tiene que estar en tu ficha de Equipo.</div>
      </div>
    );
  }

  return (
    <>
      <section className={`bt2-card bt2-mis-card bt2-pri-card${sobrePri ? " destino" : ""}`} aria-label="Prioridades"
        onDragOver={(e) => { if (e.dataTransfer.types.includes(MIME)) { e.preventDefault(); setSobrePri(true); } }}
        onDragLeave={() => setSobrePri(false)}
        onDrop={(e) => { setSobrePri(false); const id = e.dataTransfer.getData(MIME); const t = id ? d.porId.get(id) : null; if (t) fijar(t, pines.length); }}
        style={sobrePri ? { outline: "2px dashed var(--accent)" } : undefined}>
        <h2 className="bt2-mis-tit" title="Arrastrá una tarea desde abajo o tocá el pin. Hasta 20.">Prioridades</h2>
        {pines.length > 0 && (
          <div className="bt2-pri-cols">
            <span>#</span><span>Nombre</span><span className="bt2-pri-col-obj">Objetivo</span><span className="bt2-pri-col-pri">Prioridad</span>
            <span>Fecha</span><span className="bt2-pri-col-cal">Calendario</span><span /><span />
          </div>
        )}
        {pines.map((t, i) => (
          <div key={t.id} draggable className={`bt2-pri-fila abrible${seleccionada === t.id ? " sel" : ""}${estaCerrada(t.estado) ? " cerrada" : ""}`}
            onDragStart={(e) => { e.dataTransfer.setData(MIME, t.id); setArrastrandoPin(t.id); }}
            onDragEnd={() => setArrastrandoPin(null)}
            onDragOver={(e) => { if (arrastrandoPin) e.preventDefault(); }}
            onDrop={(e) => { e.stopPropagation(); setSobrePri(false); const id = e.dataTransfer.getData(MIME); const x = id ? d.porId.get(id) : null; if (x) fijar(x, i); }}
            onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a, input, [role='dialog']")) abrir(t.id); }}>
            <span className="bt2-pri-num"><span className="num">{i + 1}</span></span>
            {nombreCelda(t)}
            <span className="bt2-pri-col-obj" style={{ display: "contents" }}>{colObjetivo(t)}</span>
            {prioridadCelda(t)}
            {fechaCelda(t)}
            {calCelda(t)}
            <button type="button" className="bt2-pri-x" aria-label={`Sacar de prioridades ${t.nombre}`} onClick={() => A.fijar(t.id, quien, false)}>×</button>
            <span />
          </div>
        ))}
        {pines.length === 0 && (
          <div style={{ fontSize: "var(--text-small)", color: "var(--text-tertiary)", padding: "6px 2px" }}>
            Fijá acá las 3 que hoy sí o sí tienen que salir: tocá el pin de una tarea de abajo o arrastrala.
          </div>
        )}
      </section>

      <section className="bt2-card bt2-mis-card bt2-asig-card" aria-label="Asignadas a mí">
        <div className="bt2-mis-card-head">
          <h2 className="bt2-mis-tit">{miembroId && miembroId !== d.yo ? `Asignadas a ${d.equipo.find((m) => m.id === miembroId)?.nombre ?? ""}` : "Asignadas a mí"}</h2>
          <span className="bt2-esp" />
          {buscando && (
            <input className="bt2-mis-buscar" autoFocus value={q} placeholder="Buscar" aria-label="Buscar en asignadas"
              onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); setBuscando(false); } }} />
          )}
          <button type="button" className={`bt2-mis-btn${verCompletadas ? " on" : ""}`} aria-pressed={verCompletadas} aria-label="Completadas"
            title={verCompletadas ? "Ocultar completadas" : "Ver completadas"} onClick={() => setVerCompletadas((v) => !v)}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="8.5" /><path d="m8.5 12 2.5 2.5 4.5-5" />
            </svg>
          </button>
          <button type="button" className={`bt2-mis-lupa${buscando ? " on" : ""}`} aria-label="Buscar" title="Buscar" aria-pressed={buscando}
            onClick={() => { if (buscando) setQ(""); setBuscando(!buscando); }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
          </button>
        </div>
        {grupos.length === 0 && (
          <div className="bt2-vacio" style={{ border: 0, padding: "28px 10px" }}>
            <div className="bt2-vacio-tit">{q.trim() ? "Ninguna tarea se llama así" : "No tenés nada asignado"}</div>
          </div>
        )}
        <div className="bt2-mis-grupos">
          {grupos.map((g) => {
            const abierto = estaAbierto(g.id);
            return (
              <div key={g.id}>
                <button type="button" className={`bt2-mis-grupo ${g.id}`} aria-expanded={abierto} onClick={() => setAbiertos((s) => ({ ...s, [g.id]: !abierto }))}>
                  <svg width="10" height="10" viewBox="0 0 10 10" style={{ transform: abierto ? "rotate(90deg)" : undefined, flex: "none" }} aria-hidden><path d="M2 1.5 8 5 2 8.5Z" fill="currentColor" /></svg>
                  <span className="bt2-mis-grupo-txt">{g.label}</span>
                  <span className="bt2-conteo num">{g.tareas.length}</span>
                </button>
                {abierto && (
                  <div className="bt2-mis-cuerpo">
                    <div className="bt2-mis-cols">
                      <span>Nombre</span><span>Objetivo</span><span className="bt2-pri-col-pri">Prioridad</span>
                      <span>Fecha</span><span className="bt2-pri-col-cal">Calendario</span><span /><span />
                    </div>
                    {g.tareas.map((t) => {
                      const fijada = fijadas.has(t.id);
                      const cerrada = estaCerrada(t.estado);
                      return (
                        <div key={t.id} data-tarea-id={t.id} draggable={!cerrada}
                          onDragStart={(e) => { e.dataTransfer.effectAllowed = "copy"; e.dataTransfer.setData(MIME, t.id); }}
                          onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a, input, select, textarea, [role='dialog']")) abrir(t.id); }}
                          className={`bt2-mis-fila abrible${seleccionada === t.id ? " sel" : ""}${cerrada ? " cerrada" : ""}`}>
                          {nombreCelda(t)}
                          {colObjetivo(t)}
                          {prioridadCelda(t)}
                          {fechaCelda(t)}
                          {calCelda(t)}
                          <button type="button" className={`bt2-mis-pin${fijada ? " on" : ""}`} aria-pressed={fijada}
                            aria-label={fijada ? `Sacar de prioridades ${t.nombre}` : `Fijar en prioridades ${t.nombre}`}
                            title={fijada ? "Sacar de prioridades" : "Fijar en prioridades"}
                            onClick={() => (fijada ? A.fijar(t.id, quien, false) : fijar(t))}
                            style={fijada ? { color: "var(--accent)" } : undefined}>{IcoPin}</button>
                          <span className="bt2-col-menu" />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {tEdit && edit?.campo === "estado" && <PopEstado ancla={edit.ancla} valor={tEdit.estado} onElegir={(estado) => A.editarTarea(tEdit.id, { estado })} onCerrar={() => setEdit(null)} />}
      {tEdit && edit?.campo === "prioridad" && <PopPrioridad ancla={edit.ancla} valor={tEdit.prioridad} onElegir={(prioridad) => A.editarTarea(tEdit.id, { prioridad })} onCerrar={() => setEdit(null)} />}
      {tEdit && edit?.campo === "objetivo" && (
        <PopObjetivo ancla={edit.ancla} objetivos={d.objetivos} proyectoId={tEdit.proyectoId} elegido={tEdit.objetivoId}
          onElegir={(objetivoId) => A.editarTarea(tEdit.id, { objetivoId })} onCerrar={() => setEdit(null)} />
      )}
      {tEdit && edit?.campo === "fecha" && (
        <Pop ancla={edit.ancla} ancho={480} alto={360} etiqueta="Fecha" onCerrar={() => setEdit(null)}>
          <SelectorFecha valor={tEdit.fecha ?? null} hoy={d.hoy} recurrencia={tEdit.recurrencia ?? null}
            hora={tEdit.horaFin ?? null} onHora={(horaFin) => A.editarTarea(tEdit.id, { horaFin })}
            onElegir={(fecha) => { A.editarTarea(tEdit.id, { fecha }); setEdit(null); }}
            onLimpiar={() => { A.editarTarea(tEdit.id, { fecha: null, horaFin: null }); setEdit(null); }}
            onRecurrencia={(recurrencia) => A.editarTarea(tEdit.id, { recurrencia })} />
        </Pop>
      )}
    </>
  );
}
