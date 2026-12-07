"use client";

/* Proyectos y tareas — el Tablero (columnas por estado, se arrastra la tarjeta para
   cambiarla de estado) y el Gantt, que es lo que tenía el Notion de Expansión y Blue
   Tasks no: cada tarea de su inicio a su fin, la línea de hoy, las flechas de quién
   espera a quién, y se arrastra la barra para correrla (o su borde derecho para
   estirarla). Correr una tarea NO corre sola a las que dependen de ella: se avisa. */
import { useMemo, useRef, useState } from "react";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import {
  ESTADOS, ORDEN_PRIORIDAD, bloqueos, diasEntre, estaAtrasada, estaCerrada, fechaCorta, sumarDiasA, type EstadoTarea, type Proyecto, type Tarea,
} from "@/lib/tareas/tipos";
import type { ID } from "@/lib/types";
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

/* ───────────────────────────── Gantt ───────────────────────────── */

const ANCHO_DIA = 28;
const ALTO_FILA = 34;
const ANCHO_NOMBRE = 280;
const DIAS = ["D", "L", "M", "M", "J", "V", "S"];

export function Gantt({ proyecto, verCompletadas, q }: { proyecto: Proyecto | null; verCompletadas: boolean; q: string }) {
  const d = useDatosTareas();
  const { abrir, avisar } = useTareas();
  const [arrastre, setArrastre] = useState<{ id: ID; modo: "mover" | "estirar"; x0: number; dias: number } | null>(null);
  const caja = useRef<HTMLDivElement | null>(null);

  const filas = useMemo(() => {
    const del = d.tareas.filter((t) => (!proyecto || t.proyectoId === proyecto.id) && !t.porAprobar
      && (verCompletadas || !estaCerrada(t.estado)) && (!q || t.nombre.toLowerCase().includes(q.toLowerCase())));
    const ids = new Set(del.map((t) => t.id));
    const hijas = new Map<ID, Tarea[]>();
    for (const t of del) if (t.madreId && ids.has(t.madreId)) hijas.set(t.madreId, [...(hijas.get(t.madreId) ?? []), t]);
    const porInicio = (a: Tarea, b: Tarea) => (a.inicio ?? a.fecha ?? "9").localeCompare(b.inicio ?? b.fecha ?? "9") || a.orden - b.orden;
    const fuera: { t: Tarea; nivel: number }[] = [];
    const poner = (t: Tarea, nivel: number) => { fuera.push({ t, nivel }); for (const h of (hijas.get(t.id) ?? []).sort(porInicio)) poner(h, nivel + 1); };
    for (const t of del.filter((x) => !x.madreId || !ids.has(x.madreId)).sort(porInicio)) poner(t, 0);
    return fuera;
  }, [d.tareas, proyecto, verCompletadas, q]);

  /* El rango: del primer inicio (o el del proyecto) al último fin, con aire a los costados. */
  const fechas = filas.flatMap(({ t }) => [t.inicio, t.fecha].filter((x): x is string => !!x).map((x) => x.slice(0, 10)));
  const desde = sumarDiasA([...fechas, proyecto?.inicio ?? d.hoy, d.hoy].sort()[0], -3);
  const hasta = sumarDiasA([...fechas, proyecto?.fin ?? d.hoy, d.hoy].sort().at(-1)!, 7);
  const totalDias = Math.min(400, (diasEntre(desde, hasta) ?? 30) + 1);
  const x = (iso: string) => (diasEntre(desde, iso.slice(0, 10)) ?? 0) * ANCHO_DIA;
  const fila = new Map(filas.map((f, i) => [f.t.id, i] as const));
  const desplazado = (t: Tarea) => (arrastre?.id === t.id ? arrastre.dias : 0);
  const barra = (t: Tarea) => {
    const fin = t.fecha?.slice(0, 10) ?? t.inicio?.slice(0, 10);
    if (!fin) return null;
    const ini = t.inicio?.slice(0, 10) ?? fin;
    const mov = arrastre?.id === t.id && arrastre.modo === "mover" ? desplazado(t) : 0;
    const est = arrastre?.id === t.id && arrastre.modo === "estirar" ? desplazado(t) : 0;
    const left = x(ini) + mov * ANCHO_DIA;
    const width = Math.max(ANCHO_DIA, x(fin) - x(ini) + ANCHO_DIA + est * ANCHO_DIA);
    return { left, width };
  };

  const soltar = () => {
    if (!arrastre) return;
    const t = d.porId.get(arrastre.id);
    const n = arrastre.dias;
    setArrastre(null);
    if (!t || n === 0) return;
    if (arrastre.modo === "mover") {
      A.editarTarea(t.id, { ...(t.inicio ? { inicio: sumarDiasA(t.inicio, n) } : {}), ...(t.fecha ? { fecha: sumarDiasA(t.fecha, n) } : {}) });
    } else if (t.fecha) {
      const fecha = sumarDiasA(t.fecha, n);
      A.editarTarea(t.id, { fecha: t.inicio && fecha < t.inicio ? t.inicio : fecha });
    }
    const siguen = d.tareas.filter((x2) => x2.bloqueadaPor.includes(t.id) && !estaCerrada(x2.estado));
    if (siguen.length && n > 0) avisar(`Ojo: ${siguen.map((s) => `«${s.nombre}»`).join(", ")} espera${siguen.length === 1 ? "" : "n"} a esta tarea`);
  };

  if (!filas.length) {
    return <div className="bt2-card bt2-vacio"><div className="bt2-vacio-tit">No hay tareas con fecha para dibujar</div></div>;
  }
  const dias = Array.from({ length: totalDias }, (_, i) => sumarDiasA(desde, i));
  const alto = filas.length * ALTO_FILA;
  const xHoy = x(d.hoy) + ANCHO_DIA / 2;

  return (
    <div className="bt2-card bt2-gantt" style={{ flex: 1, minHeight: 0, overflow: "auto", position: "relative", background: "var(--bg-2)" }} ref={caja}
      onPointerMove={(e) => { if (arrastre) setArrastre({ ...arrastre, dias: Math.round((e.clientX - arrastre.x0) / ANCHO_DIA) }); }}
      onPointerUp={soltar} onPointerLeave={soltar}>
      <div style={{ display: "grid", gridTemplateColumns: `${ANCHO_NOMBRE}px ${totalDias * ANCHO_DIA}px`, minWidth: ANCHO_NOMBRE + totalDias * ANCHO_DIA }}>
        {/* Encabezado: mes y día */}
        <div style={{ position: "sticky", top: 0, left: 0, zIndex: 4, background: "var(--bg-2)", borderBottom: "1px solid var(--border-subtle)", height: 58, display: "flex", alignItems: "flex-end", padding: "0 12px 6px", fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>Tarea</div>
        <div style={{ position: "sticky", top: 0, zIndex: 3, background: "var(--bg-2)", borderBottom: "1px solid var(--border-subtle)", height: 58, display: "flex" }}>
          {dias.map((iso) => {
            const dow = new Date(iso + "T12:00:00Z").getUTCDay();
            /* El mes se rotula el día 1, y en el primer día visible sólo si al mes le quedan 4 días o más:
               si no, «Nov 2026» y «Dic 2026» se pisaban (Gantt que arranca el 30/11). */
            const quedan = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate() - Number(iso.slice(8)) + 1;
            const primero = iso.endsWith("-01") || (iso === desde && quedan >= 4);
            return (
              <div key={iso} style={{ width: ANCHO_DIA, flex: "none", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", paddingBottom: 6, fontSize: 12, lineHeight: "16px",
                color: iso === d.hoy ? "var(--accent)" : dow === 0 || dow === 6 ? "var(--text-disabled)" : "var(--text-tertiary)", position: "relative" }}>
                {primero && <span style={{ position: "absolute", top: 3, left: 4, lineHeight: "14px", whiteSpace: "nowrap", fontWeight: 600, color: "var(--text-secondary)" }}>{fechaCorta(iso).replace(/^\d+\s*/, "")} {iso.slice(0, 4)}</span>}
                <span>{DIAS[dow]}</span><span style={{ fontWeight: iso === d.hoy ? 700 : 400 }}>{Number(iso.slice(8))}</span>
              </div>
            );
          })}
        </div>

        {/* Columna de nombres */}
        <div style={{ position: "sticky", left: 0, zIndex: 2, background: "var(--bg-2)", borderRight: "1px solid var(--border-subtle)" }}>
          {filas.map(({ t, nivel }) => (
            <button key={t.id} type="button" onClick={() => abrir(t.id)} title={t.nombre}
              style={{ height: ALTO_FILA, width: "100%", display: "flex", alignItems: "center", gap: 6, padding: `0 10px 0 ${12 + nivel * 16}px`, border: 0, borderBottom: "1px solid var(--border-subtle)", background: "transparent", color: "var(--text-primary)", textAlign: "left", fontSize: "var(--text-small)", cursor: "pointer" }}>
              <IconoTarea tipo={t.tipo} estado={t.estado} esSub={nivel > 0} />
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: estaCerrada(t.estado) ? "line-through" : undefined, opacity: estaCerrada(t.estado) ? 0.6 : 1 }}>{t.nombre}</span>
              {t.responsables.length > 0 && <CarasResponsables ids={t.responsables} equipo={d.equipoTodo} fotos={d.fotos} tam={16} max={2} />}
            </button>
          ))}
        </div>

        {/* La grilla con las barras */}
        <div style={{ position: "relative", height: alto }}>
          {dias.map((iso, i) => {
            const dow = new Date(iso + "T12:00:00Z").getUTCDay();
            return (dow === 0 || dow === 6) ? <div key={iso} style={{ position: "absolute", left: i * ANCHO_DIA, top: 0, width: ANCHO_DIA, height: alto, background: "color-mix(in srgb, var(--bg-4) 35%, transparent)" }} /> : null;
          })}
          {filas.map((_, i) => <div key={i} style={{ position: "absolute", left: 0, right: 0, top: (i + 1) * ALTO_FILA - 1, height: 1, background: "var(--border-subtle)" }} />)}
          <div aria-hidden style={{ position: "absolute", left: xHoy, top: 0, width: 2, height: alto, background: "var(--accent)", opacity: 0.8, zIndex: 1 }} />

          {/* Las flechas de dependencia: del fin de la que bloquea al inicio de la que espera. */}
          <svg width={totalDias * ANCHO_DIA} height={alto} style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 1 }} aria-hidden>
            <defs><marker id="gantt-punta" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8Z" fill="var(--text-tertiary)" /></marker></defs>
            {filas.flatMap(({ t }) => t.bloqueadaPor.map((b) => {
              const bi = fila.get(b), ti = fila.get(t.id);
              const tb = d.porId.get(b);
              const bb = tb ? barra(tb) : null, bt = barra(t);
              if (bi === undefined || ti === undefined || !bb || !bt) return null;
              const x1 = bb.left + bb.width, y1 = bi * ALTO_FILA + ALTO_FILA / 2;
              const x2 = bt.left, y2 = ti * ALTO_FILA + ALTO_FILA / 2;
              const medio = Math.max(x1 + 8, Math.min(x2 - 8, x1 + 12));
              const tarde = x2 < x1;
              return <path key={`${b}-${t.id}`} d={`M${x1} ${y1} H${medio} V${y2} H${x2 - 2}`} fill="none" stroke={tarde ? "var(--negative)" : "var(--text-tertiary)"} strokeWidth="1.4" markerEnd="url(#gantt-punta)" />;
            }))}
          </svg>

          {filas.map(({ t }, i) => {
            const b = barra(t);
            if (!b) return null;
            const color = `var(${TOKEN_ESTADO[t.estado]})`;
            const atrasada = estaAtrasada(t, d.hoy);
            return (
              <div key={t.id} role="button" tabIndex={0} aria-label={`${t.nombre}: ${t.inicio ? `del ${fechaCorta(t.inicio)} ` : ""}al ${fechaCorta(t.fecha)}`}
                onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setArrastre({ id: t.id, modo: "mover", x0: e.clientX, dias: 0 }); }}
                onDoubleClick={() => abrir(t.id)}
                onKeyDown={(e) => { if (e.key === "Enter") abrir(t.id); }}
                title={`${t.nombre} · doble clic para abrir · arrastrá para correrla`}
                style={{ position: "absolute", top: i * ALTO_FILA + 7, left: b.left + 2, width: b.width - 4, height: ALTO_FILA - 14, borderRadius: t.tipo === "milestone" ? 4 : 7,
                  background: `color-mix(in srgb, ${color} ${estaCerrada(t.estado) ? 35 : 75}%, transparent)`, border: `1px solid ${atrasada ? "var(--negative)" : color}`,
                  cursor: arrastre?.id === t.id ? "grabbing" : "grab", zIndex: 2, display: "flex", alignItems: "center", overflow: "hidden", touchAction: "none",
                  boxShadow: arrastre?.id === t.id ? "var(--shadow-2)" : undefined }}>
                <span style={{ padding: "0 8px", fontSize: 11, fontWeight: 600, color: "var(--bt2-pill-ink)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.nombre}</span>
                {t.fecha && (
                  <span aria-label="Estirar" onPointerDown={(e) => { e.stopPropagation(); if (e.button !== 0) return; (e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId); setArrastre({ id: t.id, modo: "estirar", x0: e.clientX, dias: 0 }); }}
                    style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 8, cursor: "ew-resize" }} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
