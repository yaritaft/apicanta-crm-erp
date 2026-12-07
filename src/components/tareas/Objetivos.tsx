"use client";

/* Proyectos y tareas — Objetivos, al molde de los de Blue OS (components/tareas/Objetivos.tsx):
   cada objetivo con su DDC (qué cuenta como cumplido), su meta, lo que va y el semáforo de
   avance contra tiempo. El «actual» sale de tres lados:
   · KPI: un número EN VIVO del catálogo de la app (lib/kpis.ts: facturación, cash, ROAS,
     agendas…), medido en el período del objetivo. Es lo que pidió Juan Cruz: tareas y
     objetivos atados a los KPIs reales.
   · Tareas: cuántas de sus tareas están completadas.
   · Manual: lo carga alguien.
   Los 3 objetivos clave de cada persona (el Gantt de Expansión) salen de filtrar por
   responsable. */
import { useMemo, useState } from "react";
import { Avatar } from "@/components/ui/ui";
import { catalogo, Contexto, valorEn, type DefKpi, type FormatoKpi } from "@/lib/kpis";
import { nuevoId } from "@/lib/store";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import {
  TEXTO_SEMAFORO, avancePct, estadoObjetivo, estaCerrada, formatearMeta, periodoDe, sumaAlAvance, tiempoTranscurridoPct,
  type Objetivo, type Semaforo, type UnidadObjetivo,
} from "@/lib/tareas/tipos";
import type { EstadoApp, ID } from "@/lib/types";
import { useDatosTareas } from "./datos";
import { IcoMas, OpcionPop, Pop, PopPersonas } from "./piezas";
import { useTareas } from "./TareasShell";

const UNIDAD_DE: Record<FormatoKpi, UnidadObjetivo> = { moneda: "moneda", cantidad: "numero", pct: "porcentaje", x: "multiplo", dias: "numero", resultado: "moneda" };
const COLOR_SEMAFORO: Record<Semaforo, string> = {
  on: "var(--bt2-st-comp)", off: "var(--bt2-st-corr)", done: "var(--bt2-st-comp)", sinmeta: "var(--text-disabled)", sindato: "var(--text-disabled)",
};

/** Lo que va de un objetivo, con su origen. */
export function actualDe(o: Objetivo, e: EstadoApp, defs: DefKpi[], hoy: string): { actual: number | null; meta: number | null; detalle: string } {
  if (o.origen === "manual") return { actual: o.actualManual ?? null, meta: o.meta ?? null, detalle: "Cargado a mano" };
  if (o.origen === "tareas") {
    const ts = (e.tareas ?? []).filter((t) => t.objetivoId === o.id && !t.porAprobar && sumaAlAvance(t));
    const hechas = ts.filter((t) => estaCerrada(t.estado)).length;
    return { actual: hechas, meta: o.meta ?? (ts.length || null), detalle: `${hechas} de ${ts.length} tareas completadas` };
  }
  const def = defs.find((x) => x.id === o.kpiId);
  if (!def) return { actual: null, meta: o.meta ?? null, detalle: "El KPI ya no existe" };
  const { desde, hasta } = periodoDe(o);
  const corte = { clave: o.id, titulo: o.nombre, desde, hasta: hasta < hoy ? hasta : hoy, foto: !!def.foto };
  try {
    return { actual: valorEn(def, new Contexto(e, corte)), meta: o.meta ?? null, detalle: `${def.etiqueta}, del ${desde.slice(8)}/${desde.slice(5, 7)} al ${corte.hasta.slice(8)}/${corte.hasta.slice(5, 7)}` };
  } catch {
    return { actual: null, meta: o.meta ?? null, detalle: "No se pudo medir el KPI" };
  }
}

export function Objetivos({ proyectoId }: { proyectoId?: ID | null }) {
  const d = useDatosTareas();
  const { avisar } = useTareas();
  const defs = useMemo(() => catalogo(d.e), [d.e]);
  const anio = Number(d.hoy.slice(0, 4));
  const trimestre = Math.floor((Number(d.hoy.slice(5, 7)) - 1) / 3) + 1;
  const [editando, setEditando] = useState<Objetivo | null>(null);
  const [filtro, setFiltro] = useState<{ responsable: ID | null; ancla: HTMLElement | null }>({ responsable: null, ancla: null });
  const [verCerrados, setVerCerrados] = useState(false);

  const lista = d.objetivos
    .filter((o) => (verCerrados || o.estado === "activo") && (!proyectoId || o.proyectoId === proyectoId) && (!filtro.responsable || o.responsableId === filtro.responsable))
    .sort((a, b) => a.anio - b.anio || (a.trimestre ?? 0) - (b.trimestre ?? 0) || a.orden - b.orden);
  const porProyecto = new Map<string, Objetivo[]>();
  for (const o of lista) porProyecto.set(o.proyectoId ?? "_", [...(porProyecto.get(o.proyectoId ?? "_") ?? []), o]);

  const nuevo = (): Objetivo => ({
    id: nuevoId("obj"), anio, trimestre, proyectoId: proyectoId ?? d.proyectos[0]?.id ?? null, responsableId: d.yo, nombre: "", ddc: "",
    meta: null, unidad: "numero", origen: "kpi", kpiId: null, sentido: "subir", estado: "activo", orden: d.objetivos.length,
  });

  return (
    <>
      <header className="bt2-head">
        <h1>Objetivos</h1>
        <span className="bt2-esp" />
        <button type="button" className={`bt2-btn${filtro.responsable ? " on" : ""}`} onClick={(e) => setFiltro({ ...filtro, ancla: e.currentTarget })}>
          {filtro.responsable ? `De ${d.equipo.find((m) => m.id === filtro.responsable)?.nombre}` : "De todos"}
        </button>
        <button type="button" className={`bt2-btn${verCerrados ? " on" : ""}`} onClick={() => setVerCerrados((v) => !v)}>{verCerrados ? "Ocultar cerrados" : "Ver cerrados"}</button>
        <button type="button" className="bt2-btn-primario" onClick={() => setEditando(nuevo())}>{IcoMas} Nuevo objetivo</button>
      </header>

      {editando && <EditorObjetivo o={editando} defs={defs} onCerrar={() => setEditando(null)} onGuardar={(o) => {
        if (!o.nombre.trim()) { avisar("Ponele un nombre al objetivo"); return; }
        if (o.origen === "kpi" && !o.kpiId) { avisar("Elegí de qué KPI sale el número"); return; }
        A.guardarObjetivo(o); setEditando(null); avisar("Objetivo guardado");
      }} />}

      {lista.length === 0 && !editando && (
        <div className="bt2-card bt2-vacio">
          <div className="bt2-vacio-tit">Todavía no hay objetivos</div>
          <div className="bt2-vacio-sub">Un objetivo medible (SMART) con su meta: el número sale solo de un KPI de la app, de sus tareas o se carga a mano.</div>
          <button type="button" className="bt2-btn-primario" onClick={() => setEditando(nuevo())}>Crear el primero</button>
        </div>
      )}

      {[...porProyecto.entries()].map(([pid, objs]) => {
        const p = d.e.proyectos?.find((x) => x.id === pid);
        return (
          <section key={pid} className="bt2-card" style={{ overflow: "hidden" }}>
            <div className="bt2-depto-banda" style={{ background: p?.color ?? "var(--bg-4)", color: "var(--bt2-pill-ink)" }}>
              <strong>{p?.nombre ?? "Sin proyecto"}</strong><span className="num" style={{ opacity: 0.78 }}>{objs.length}</span>
            </div>
            <div className="bt2-obj-lista">
              {objs.map((o) => {
                const { actual, meta, detalle } = actualDe(o, d.e, defs, d.hoy);
                const conMeta = { ...o, meta };
                const sem = estadoObjetivo(conMeta, actual, d.hoy);
                const avance = avancePct(actual, meta, o.sentido);
                const tiempo = tiempoTranscurridoPct(o, d.hoy);
                const resp = o.responsableId ? d.equipo.find((m) => m.id === o.responsableId) : null;
                return (
                  <div key={o.id} className="bt2-obj-fila" role="button" tabIndex={0} onClick={() => setEditando(o)} onKeyDown={(e) => { if (e.key === "Enter") setEditando(o); }}
                    style={{ display: "grid", gridTemplateColumns: "minmax(220px, 2fr) 120px 1fr 1fr 150px 110px", gap: 12, alignItems: "center", cursor: "pointer", padding: "10px 14px" }}>
                    <span style={{ minWidth: 0 }}>
                      <span className="bt2-obj-nombre" style={{ display: "block", fontWeight: 500 }}>{o.nombre}</span>
                      <span className="bt2-obj-ddc" style={{ display: "block", fontSize: "var(--text-dense)", color: "var(--text-tertiary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={detalle}>
                        {o.trimestre ? `Q${o.trimestre} ${o.anio}` : o.anio} · {o.origen === "kpi" ? "KPI en vivo" : o.origen === "tareas" ? "Por tareas" : "Manual"} · {detalle}
                      </span>
                    </span>
                    <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      {resp ? <><Avatar nombre={resp.nombre} size={20} foto={d.fotos[resp.id]} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "var(--text-small)" }}>{resp.nombre.split(" ")[0]}</span></> : <span className="bt2-falta">Sin dueño</span>}
                    </span>
                    <span className="num" style={{ fontSize: "var(--text-small)" }}><span style={{ color: "var(--text-tertiary)" }}>Va </span>{formatearMeta(actual, o.unidad)}</span>
                    <span className="num" style={{ fontSize: "var(--text-small)" }}><span style={{ color: "var(--text-tertiary)" }}>Meta </span>{formatearMeta(meta, o.unidad)}{o.sentido === "bajar" ? " ↓" : ""}</span>
                    <span title={`Avance ${avance}% · tiempo transcurrido ${tiempo}%`} style={{ position: "relative", height: 8, borderRadius: 4, background: "var(--bg-4)" }}>
                      <span style={{ position: "absolute", inset: 0, width: `${Math.min(100, avance)}%`, borderRadius: 4, background: COLOR_SEMAFORO[sem] }} />
                      <span aria-hidden style={{ position: "absolute", top: -3, bottom: -3, left: `${Math.min(100, tiempo)}%`, width: 2, background: "var(--text-secondary)" }} />
                    </span>
                    <span className="bt2-semaforo" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "var(--text-small)" }}>
                      <span style={{ width: 9, height: 9, borderRadius: 5, background: COLOR_SEMAFORO[sem] }} aria-hidden />{TEXTO_SEMAFORO[sem]}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {filtro.ancla && (
        <PopPersonas ancla={filtro.ancla} equipo={d.equipo} fotos={d.fotos} elegidos={filtro.responsable ? [filtro.responsable] : []} yo={d.yo} uno etiqueta="Objetivos de"
          onCambiar={(ids) => setFiltro({ responsable: ids[0] ?? null, ancla: null })} onCerrar={() => setFiltro((f) => ({ ...f, ancla: null }))} />
      )}
    </>
  );
}

function EditorObjetivo({ o: inicial, defs, onCerrar, onGuardar }: { o: Objetivo; defs: DefKpi[]; onCerrar: () => void; onGuardar: (o: Objetivo) => void }) {
  const d = useDatosTareas();
  const [o, setO] = useState(inicial);
  const [pop, setPop] = useState<{ que: "kpi" | "resp" | "proyecto"; ancla: HTMLElement } | null>(null);
  const [q, setQ] = useState("");
  const poner = (c: Partial<Objetivo>) => setO((x) => ({ ...x, ...c }));
  const def = defs.find((x) => x.id === o.kpiId);
  const resp = o.responsableId ? d.equipo.find((m) => m.id === o.responsableId) : null;
  const proyecto = d.e.proyectos?.find((p) => p.id === o.proyectoId);
  const campo = { display: "flex", flexDirection: "column" as const, gap: 4, fontSize: "var(--text-dense)", color: "var(--text-tertiary)" };
  return (
    <section className="bt2-card bt2-card-pad" style={{ padding: 18, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
      <label style={{ ...campo, gridColumn: "1 / -1" }}>Objetivo (medible: qué número, para cuándo)
        <input autoFocus className="bt2-campo" value={o.nombre} placeholder="Ej.: Facturar US$ 300.000 en el Q1" onChange={(e) => poner({ nombre: e.target.value })} />
      </label>
      <label style={{ ...campo, gridColumn: "1 / -1" }}>Qué cuenta como cumplido (DDC)
        <input className="bt2-campo" value={o.ddc} placeholder="Ej.: cash cobrado, sin contar reservas" onChange={(e) => poner({ ddc: e.target.value })} />
      </label>
      <div style={campo}>De dónde sale el número
        <div className="bt2-dp-seg" role="radiogroup" style={{ display: "flex" }}>
          {(["kpi", "tareas", "manual"] as const).map((x) => (
            <button key={x} type="button" role="radio" aria-checked={o.origen === x} className={o.origen === x ? "on" : ""} onClick={() => poner({ origen: x })}>
              {x === "kpi" ? "KPI en vivo" : x === "tareas" ? "Sus tareas" : "A mano"}
            </button>
          ))}
        </div>
      </div>
      {o.origen === "kpi" && (
        <div style={campo}>KPI
          <button type="button" className="bt2-btn" onClick={(e) => setPop({ que: "kpi", ancla: e.currentTarget })} style={{ justifyContent: "flex-start" }}>{def ? def.etiqueta : "Elegir KPI…"}</button>
        </div>
      )}
      {o.origen === "manual" && (
        <label style={campo}>Lo que va
          <input className="bt2-campo" type="number" value={o.actualManual ?? ""} onChange={(e) => poner({ actualManual: e.target.value === "" ? null : Number(e.target.value) })} />
        </label>
      )}
      <label style={campo}>Meta {o.origen === "tareas" ? "(vacía: todas sus tareas)" : ""}
        <input className="bt2-campo" type="number" value={o.meta ?? ""} onChange={(e) => poner({ meta: e.target.value === "" ? null : Number(e.target.value) })} />
      </label>
      <label style={campo}>Unidad
        <select className="bt2-campo" value={o.unidad} onChange={(e) => poner({ unidad: e.target.value as UnidadObjetivo })}>
          <option value="numero">Número</option><option value="moneda">US$</option><option value="porcentaje">%</option><option value="multiplo">Múltiplo (x)</option>
        </select>
      </label>
      <label style={campo}>Mejor si
        <select className="bt2-campo" value={o.sentido} onChange={(e) => poner({ sentido: e.target.value as "subir" | "bajar" })}>
          <option value="subir">Sube (facturación, ventas)</option><option value="bajar">Baja (CAC, costo, churn)</option>
        </select>
      </label>
      <label style={campo}>Período
        <span style={{ display: "flex", gap: 6 }}>
          <select className="bt2-campo" value={o.trimestre ?? 0} onChange={(e) => poner({ trimestre: Number(e.target.value) || null })}>
            <option value={0}>Todo el año</option><option value={1}>Q1</option><option value={2}>Q2</option><option value={3}>Q3</option><option value={4}>Q4</option>
          </select>
          <input className="bt2-campo" type="number" value={o.anio} style={{ width: 80 }} onChange={(e) => poner({ anio: Number(e.target.value) || o.anio })} />
        </span>
      </label>
      <div style={campo}>Dueño
        <button type="button" className="bt2-btn" onClick={(e) => setPop({ que: "resp", ancla: e.currentTarget })} style={{ justifyContent: "flex-start" }}>{resp?.nombre ?? "Elegir…"}</button>
      </div>
      <div style={campo}>Proyecto o área
        <button type="button" className="bt2-btn" onClick={(e) => setPop({ que: "proyecto", ancla: e.currentTarget })} style={{ justifyContent: "flex-start" }}>{proyecto?.nombre ?? "Elegir…"}</button>
      </div>
      <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
        {inicial.creadoEn && (
          <>
            <button type="button" className="bt2-btn" onClick={() => onGuardar({ ...o, estado: o.estado === "activo" ? "completado" : "activo" })}>{o.estado === "activo" ? "Marcar cerrado" : "Reabrir"}</button>
            <button type="button" className="bt2-btn" onClick={() => { if (window.confirm(`¿Borrar «${o.nombre}»? Sus tareas quedan, sin objetivo.`)) { A.borrarObjetivo(o.id); onCerrar(); } }}><span className="bt2-dp-rojo">Borrar</span></button>
          </>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className="bt2-btn" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="bt2-btn-primario" onClick={() => onGuardar(o)}>Guardar</button>
      </div>

      {pop?.que === "kpi" && (
        <Pop ancla={pop.ancla} ancho={360} alto={420} etiqueta="KPI" onCerrar={() => setPop(null)}>
          <div style={{ position: "sticky", top: 0, background: "var(--bg-2)", padding: 6 }}>
            <input autoFocus className="bt2-campo bt2-buscar" placeholder="Buscar KPI" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%" }} />
          </div>
          {defs.filter((x) => !q || x.etiqueta.toLowerCase().includes(q.toLowerCase()) || x.grupo.toLowerCase().includes(q.toLowerCase())).map((x) => (
            <OpcionPop key={x.id} sel={x.id === o.kpiId} onClick={() => { poner({ kpiId: x.id, unidad: UNIDAD_DE[x.formato], sentido: x.mejor === "baja" ? "bajar" : "subir" }); setPop(null); }}>
              <span style={{ flex: 1, minWidth: 0 }} title={x.ayuda}>{x.etiqueta}<span style={{ display: "block", fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>{x.grupo}</span></span>
            </OpcionPop>
          ))}
        </Pop>
      )}
      {pop?.que === "resp" && (
        <PopPersonas ancla={pop.ancla} equipo={d.equipo} fotos={d.fotos} elegidos={o.responsableId ? [o.responsableId] : []} yo={d.yo} uno etiqueta="Dueño"
          onCambiar={(ids) => poner({ responsableId: ids[0] ?? null })} onCerrar={() => setPop(null)} />
      )}
      {pop?.que === "proyecto" && (
        <Pop ancla={pop.ancla} ancho={260} etiqueta="Proyecto" onCerrar={() => setPop(null)}>
          {d.proyectos.map((p) => (
            <OpcionPop key={p.id} sel={p.id === o.proyectoId} onClick={() => { poner({ proyectoId: p.id }); setPop(null); }}>
              <span className="bt2-punto" style={{ background: p.color }} aria-hidden /><span style={{ flex: 1 }}>{p.nombre}</span>
            </OpcionPop>
          ))}
        </Pop>
      )}
    </section>
  );
}
