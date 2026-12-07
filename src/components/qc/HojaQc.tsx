"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bot, MessageSquareQuote } from "lucide-react";
import { PageHead } from "@/components/shell/PageHead";
import { Button, Empty, Tabs } from "@/components/ui/ui";
import { DateRangePicker, rangoMax, type RangoFechas } from "@/components/ui/DateRangePicker";
import { useEstado } from "@/lib/store";
import { useParamsURL } from "@/lib/useParamsURL";
import { useRangoURL } from "@/lib/useRango";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { miembroDeCloser } from "@/lib/crm";
import { vende } from "@/lib/vendedores";
import { ponerInformeDePrueba, ponerQcDePrueba, useQc } from "@/lib/qc/cliente";
import { qcDemo } from "@/lib/qc/demo";
import { CATEGORIAS_OBJECION, ETAPAS_QC, type EtapaQc, type QcLlamada, COLUMNA_NOTA } from "@/lib/qc/prompt";
import { filaEquipo, filasPorCloser, frasesNoCompra, matrizObjeciones, MIN_LLAMADAS, topObjeciones, type FilaCloser } from "@/lib/qc/calculo";
import { abrirQc, PanelQc } from "./PanelQc";
import { abrirCelda, DetalleCelda } from "./DetalleCelda";
import { Desplegable } from "@/components/ui/Campos";
import { estiloFrecuencia, estiloNota, estiloResolucion, LeyendaNotas, MiniEtapas, NotaPill, PCT, textoNota } from "./escala";

/* ==================================================================
   QC de llamadas: el tablero de todos los closers.
   Sin titulares ni subtítulos (Juan, 07/12: «más minimalista, que se
   entienda cada título»). El período es el selector de fechas de todo el
   ERP y sólo figuran los closers ACTUALES (activos y que venden, la regla
   de lib/vendedores.ts) con llamadas analizadas en ese período. Mapa
   closer × etapa, mapa de objeciones, top 5, frases de los que no
   compraron y la lista. Toda llamada, cita o frase abre su informe.
   Período y closer van en el link.
   ================================================================== */

const FECHA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "short" });

function enRango(lista: QcLlamada[], r: RangoFechas): QcLlamada[] {
  return lista.filter((q) => { const d = diaDeNegocio(q.fecha); return d >= r.desde && d <= r.hasta; });
}

export function HojaQc() {
  const { lista, estado, error } = useQc();
  /* Sólo en desarrollo: ?demo=2000 carga llamadas inventadas para estresar la pantalla (lib/qc/demo.ts). */
  const demo = useSearchParams().get("demo");
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || !demo) return;
    const { lista: l, informes } = qcDemo(Math.min(5000, Number(demo) || 300));
    informes.forEach((inf, id) => ponerInformeDePrueba(id, inf));
    ponerQcDePrueba(l);
  }, [demo]);
  const e = useEstado();
  const [v, cambiar] = useParamsURL({ closer: "", vista: "resolucion" });
  const limites = useMemo(() => {
    let min: string | null = null;
    for (const q of lista) { const d = diaDeNegocio(q.fecha); if (d && (!min || d < min)) min = d; }
    return { min, max: null };
  }, [lista]);
  const [rango, setRango] = useRangoURL("u30", { limites });

  /* Sólo los closers de hoy: los que siguen activos y venden. Si el equipo
     no cargó (o no hay ninguno que venda, como en el modo sin nube), no se
     recorta, para no dejar la hoja vacía por un dato que falta. */
  const actuales = useMemo(() => {
    const venden = e.equipo.filter((m) => m.activo && vende(m));
    return venden.length ? venden : null;
  }, [e.equipo]);
  const esActual = useMemo(() => {
    const memo = new Map<string, boolean>();
    return (c: string | null | undefined) => {
      if (!actuales) return true;
      const k = c ?? "";
      if (!memo.has(k)) memo.set(k, Boolean(k && miembroDeCloser(k, actuales)));
      return memo.get(k)!;
    };
  }, [actuales]);

  const delPeriodo = useMemo(() => enRango(lista, rango).filter((q) => esActual(q.closer)), [lista, rango, esActual]);
  const listos = useMemo(() => delPeriodo.filter((q) => q.estado === "listo"), [delPeriodo]);
  const filas = useMemo(() => filasPorCloser(listos), [listos]);
  const equipo = useMemo(() => filaEquipo(listos), [listos]);
  const closer = v.closer && filas.some((f) => f.closer === v.closer) ? v.closer : "";
  const deCloser = useMemo(() => (closer ? listos.filter((q) => (q.closer || "Sin closer") === closer) : listos), [listos, closer]);
  const cabecera = <Cabecera rango={rango} limites={limites} aplicar={(r) => setRango(r)} />;

  if (estado === "error") {
    return (
      <div className="qc-page">
        {cabecera}
        <Empty icono={<Bot size={22} />} titulo="No se pudo leer el QC" texto={error?.includes("does not exist") ? "Falta crear la tabla qc_llamadas en la base." : (error ?? "Probá de nuevo en un rato.")} />
      </div>
    );
  }
  if (estado !== "listo") {
    return (
      <div className="qc-page">
        {cabecera}
        <div className="qc-cargando" aria-label="Cargando"><span style={{ height: 96 }} /><span style={{ height: 280 }} /></div>
      </div>
    );
  }

  return (
    <div className="qc-page">
      {cabecera}
      {listos.length === 0 ? (
        <Empty icono={<Bot size={22} />} titulo="Todavía no hay llamadas analizadas en este período"
          texto={delPeriodo.length ? `Hay ${delPeriodo.length} en proceso o que no correspondía analizar.` : "Cada grabación de Fathom de un closer se analiza sola, unos minutos después de la llamada."}
          accion={rango.preset !== "max" ? <Button sm onClick={() => setRango(rangoMax(limites.min))}>Ver todo el historial</Button> : undefined} />
      ) : (
        <>
          <MapaEtapas filas={filas} equipo={equipo} closer={closer} elegir={(c) => cambiar({ closer: c === closer ? "" : c })} />
          {/* Uno arriba del otro y a todo el ancho: lado a lado, el más bajo quedaba con aire muerto o con celdas estiradas. */}
          <MapaObjeciones listos={listos} vista={v.vista === "frecuencia" ? "frecuencia" : "resolucion"} cambiarVista={(x) => cambiar({ vista: x })} />
          <TopObjeciones listos={deCloser} closer={closer} />
          <Frases listos={deCloser} closer={closer} />
          <Llamadas listos={deCloser} closer={closer} filas={filas} elegir={(c) => cambiar({ closer: c || null })} />
        </>
      )}
      {/* El detalle va antes que el informe: una llamada abierta desde el detalle queda encima. */}
      <DetalleCelda listos={listos} />
      <PanelQc />
    </div>
  );
}

function Cabecera({ rango, limites, aplicar }: { rango: RangoFechas; limites: { min: string | null; max: string | null }; aplicar: (r: RangoFechas) => void }) {
  return (
    <PageHead
      titulo="QC de llamadas"
      acciones={<DateRangePicker value={rango} minDate={limites.min} maxDate={limites.max} onApply={aplicar} footerNota="Por el día de la llamada · hora de Argentina" />}
    />
  );
}

/* ---------- Mapa de calor: closer × etapa ---------- */

function MapaEtapas({ filas, equipo, closer, elegir }: { filas: FilaCloser[]; equipo: FilaCloser; closer: string; elegir: (c: string) => void }) {
  return (
    <section className="qc-card">
      <div className="qc-card__head">
        <div>
          <h2 className="qc-card__titulo">Nota promedio de cada closer, etapa por etapa</h2>
        </div>
        <LeyendaNotas />
      </div>
      <div className="qc-heat">
        <table>
          <thead>
            <tr>
              <th />
              <th>General</th>
              <td className="qc-heat__sep" />
              {ETAPAS_QC.map((e) => <th key={e.id} title={e.titulo}>{e.titulo}</th>)}
            </tr>
          </thead>
          <tbody data-hay-activa={closer ? "1" : "0"}>
            {filas.map((f) => <FilaMapa key={f.closer} f={f} activa={closer === f.closer} onClick={() => elegir(f.closer)} />)}
            {filas.length > 1 && <><tr className="qc-heat__aire" aria-hidden><td colSpan={ETAPAS_QC.length + 3} /></tr><FilaMapa f={equipo} equipo /></>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function FilaMapa({ f, equipo, activa, onClick }: { f: FilaCloser; equipo?: boolean; activa?: boolean; onClick?: () => void }) {
  const poco = !equipo && f.n < MIN_LLAMADAS;
  const quien = equipo ? null : f.closer;
  /* Cada número abre las llamadas que lo forman; el nombre del closer filtra la página entera. */
  const celda = (n: number | null, etapa: EtapaQc | "general", titulo: string, general?: boolean) => (
    <td className={`qc-cel${general ? " qc-cel--general" : ""}`} style={estiloNota(n)} data-vacio={n === null ? "1" : "0"} data-poco={poco ? "1" : "0"}>
      {n !== null
        ? <button type="button" onClick={() => abrirCelda({ tipo: "etapa", closer: quien, etapa })} title={`${f.closer} · ${titulo}: ${textoNota(n)}. Ver las llamadas`}>{textoNota(n)}</button>
        : <span title={`${titulo}: sin datos`}>{textoNota(n)}</span>}
    </td>
  );
  const sub = <small className="t-num">{f.n} {f.n === 1 ? "llamada" : "llamadas"}{f.tendencia !== null && Math.abs(f.tendencia) >= 0.3 ? ` · ${f.tendencia > 0 ? "▲" : "▼"} ${textoNota(Math.abs(f.tendencia))}` : ""}</small>;
  return (
    <tr className={equipo ? "qc-heat__equipo" : undefined} data-activa={activa ? "1" : "0"}>
      <th className="qc-heat__fila" scope="row" title={f.closer}>
        {onClick
          ? <button type="button" className="qc-heat__nombre" onClick={onClick} aria-pressed={activa} title={activa ? "Ver todo el equipo" : `Ver sólo a ${f.closer}`}><span className="truncate">{f.closer}</span>{sub}</button>
          : <>{f.closer}{sub}</>}
      </th>
      {celda(f.notaGeneral, "general", "General", true)}
      <td className="qc-heat__sep" />
      {ETAPAS_QC.map((e) => <React.Fragment key={e.id}>{celda(f.etapas[e.id], e.id, e.titulo)}</React.Fragment>)}
    </tr>
  );
}

/* ---------- Mapa de calor: closer × objeción ---------- */

function MapaObjeciones({ listos, vista, cambiarVista }: { listos: QcLlamada[]; vista: "resolucion" | "frecuencia"; cambiarVista: (v: string) => void }) {
  const { closers, celdas, totales } = useMemo(() => matrizObjeciones(listos), [listos]);
  const max = Math.max(1, ...[...celdas.values()].map((c) => c.total));
  const maxTot = Math.max(1, ...Object.values(totales).map((c) => c.total));
  const hay = Object.values(totales).some((c) => c.total > 0);
  return (
    <section className="qc-card">
      <div className="qc-card__head">
        <div>
          <h2 className="qc-card__titulo">{vista === "resolucion" ? "Qué % de cada objeción resuelve cada closer" : "Cuántas objeciones de cada tipo recibe cada closer"}</h2>
        </div>
        <Tabs valor={vista} onChange={cambiarVista} opciones={[{ valor: "resolucion", texto: "Resolución" }, { valor: "frecuencia", texto: "Frecuencia" }]} />
      </div>
      {!hay ? <p className="t-sm t-subtle">No hubo objeciones en el período.</p> : (
        <div className="qc-heat qc-heat--obj">
          <table>
            <thead><tr><th />{CATEGORIAS_OBJECION.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>
              {[...closers, "Equipo"].map((c) => {
                const eq = c === "Equipo";
                return (
                  <tr key={c} className={eq ? "qc-heat__equipo" : undefined}>
                    <th className="qc-heat__fila" scope="row" title={c}>{c}</th>
                    {CATEGORIAS_OBJECION.map((cat) => {
                      const x = eq ? totales[cat] : celdas.get(`${c}|${cat}`);
                      if (!x || !x.total) return <td key={cat} className="qc-cel" data-vacio="1"><span title={`${c} · ${cat}: no apareció`}>·</span></td>;
                      const estilo = vista === "resolucion" ? estiloResolucion(x.resolucion) : estiloFrecuencia(x.total, eq ? maxTot : max);
                      const titulo = `${c} · ${cat}: ${x.total} ${x.total === 1 ? "vez" : "veces"}, ${x.resueltas} resueltas, ${x.parciales} parciales`;
                      return (
                        <td key={cat} className="qc-cel" style={estilo} data-poco={!eq && x.total < 2 && vista === "resolucion" ? "1" : "0"}>
                          <button type="button" title={`${titulo}. Ver cada una`} aria-label={`${titulo}. Ver cada una`} onClick={() => abrirCelda({ tipo: "objecion", closer: eq ? null : c, categoria: cat })}>
                            {vista === "resolucion" ? PCT.format(x.resolucion ?? 0) : x.total}
                            {vista === "resolucion" && <small>{x.total}</small>}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------- Top 5 ---------- */

function TopObjeciones({ listos, closer }: { listos: QcLlamada[]; closer: string }) {
  const top = useMemo(() => topObjeciones(listos, 5), [listos]);
  return (
    <section className="qc-card">
      <div className="qc-card__head">
        <div>
          <h2 className="qc-card__titulo">Las 5 objeciones que más aparecen{closer ? ` · ${closer}` : ""}</h2>
        </div>
      </div>
      {top.length === 0 ? <p className="t-sm t-subtle">No hubo objeciones.</p> : (
        <div className="qc-top" style={{ "--qc-top-n": top.length } as React.CSSProperties}>
          {top.map((o, i) => {
            const no = o.total ? 1 - (o.resolucion ?? 0) : 0;
            return (
              <div key={o.categoria} className="qc-top__item">
                <span className="qc-top__pos">{i + 1}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="qc-top__fila">
                    <span className="qc-top__nombre">{o.categoria}</span>
                    <span className="qc-top__datos">{o.total} {o.total === 1 ? "vez" : "veces"} · {PCT.format(o.resolucion ?? 0)} resuelta</span>
                  </div>
                  <div className="qc-top__barra" role="img" aria-label={`${PCT.format(o.resolucion ?? 0)} resuelta`}>
                    <span style={{ width: `${(o.resolucion ?? 0) * 100}%`, background: "var(--qc-p3)" }} />
                    <span style={{ width: `${no * 100}%`, background: "var(--qc-n2)" }} />
                  </div>
                  <ul className="qc-top__citas">
                    {o.citas.slice(0, 2).map((c, j) => (
                      <li key={j}>
                        <button type="button" onClick={() => abrirQc(c.qcId)} title={`${c.closer} · ${c.minuto}`}>
                          <q>{c.cita}</q>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ---------- Frases de los que no compraron ---------- */

function Frases({ listos, closer }: { listos: QcLlamada[]; closer: string }) {
  const [todas, setTodas] = useState(false);
  const todasLasFrases = useMemo(() => frasesNoCompra(listos, todas ? 60 : 9), [listos, todas]);
  /* De a 4: la grilla tiene 4, 2 o 1 columnas y así nunca queda un hueco al final. */
  const frases = todasLasFrases.length >= 4 ? todasLasFrases.slice(0, Math.floor(Math.min(todasLasFrases.length, todas ? 60 : 8) / 4) * 4) : todasLasFrases;
  if (!frases.length) return null;
  return (
    <section className="qc-card">
      <div className="qc-card__head">
        <div>
          <h2 className="qc-card__titulo"><MessageSquareQuote size={16} strokeWidth={1.5} />Frases textuales de los que no compraron{closer ? ` · ${closer}` : ""}</h2>
        </div>
        {(todasLasFrases.length > 8 || todas) && <Button sm variante="ghost" onClick={() => setTodas((x) => !x)}>{todas ? "Ver menos" : "Ver más"}</Button>}
      </div>
      <div className="qc-frases">
        {frases.map((f, i) => (
          <button key={i} type="button" className="qc-frase" onClick={() => abrirQc(f.qcId)}>
            <q>{f.cita}</q>
            <span>{f.tema} · {f.prospecto || "Prospecto"} con {f.closer}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ---------- Lista de llamadas ---------- */

function Llamadas({ listos, closer, filas, elegir }: { listos: QcLlamada[]; closer: string; filas: FilaCloser[]; elegir: (c: string) => void }) {
  const e = useEstado();
  const [orden, setOrden] = useState<"fecha" | "peor" | "mejor" | EtapaQc>("fecha");
  const [cuantas, setCuantas] = useState(25);
  const cargado = useMemo(() => new Map(e.sesiones.map((s) => [s.id, s.estadoLlamada ?? ""])), [e.sesiones]);
  const ordenadas = useMemo(() => {
    const xs = [...listos];
    const nota = (q: QcLlamada, k: keyof QcLlamada) => (typeof q[k] === "number" ? (q[k] as number) : 99);
    if (orden === "fecha") xs.sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
    else if (orden === "peor") xs.sort((a, b) => nota(a, "notaGeneral") - nota(b, "notaGeneral"));
    else if (orden === "mejor") xs.sort((a, b) => nota(b, "notaGeneral") % 99 - nota(a, "notaGeneral") % 99);
    else xs.sort((a, b) => nota(a, COLUMNA_NOTA[orden]) - nota(b, COLUMNA_NOTA[orden]));
    return xs;
  }, [listos, orden]);
  /* Ordenada por una etapa, la columna de la nota muestra la de esa etapa: si no, no se ve por qué quedó ese orden. */
  const etapaOrden = ETAPAS_QC.find((et) => et.id === orden) ?? null;
  return (
    <section className="qc-card">
      <div className="qc-card__head">
        <div>
          <h2 className="qc-card__titulo">Llamadas analizadas <span className="t-num t-subtle">{listos.length}</span></h2>
        </div>
        <div className="qc-lista__filtros">
          <Desplegable aria-label="Closer" value={closer} onChange={(ev) => elegir(ev.target.value)} placeholder="Todos los closers"
            opciones={[...filas].sort((a, b) => a.closer.localeCompare(b.closer, "es")).map((f) => ({ valor: f.closer, texto: `${f.closer} (${f.n})` }))} />
          <Desplegable aria-label="Ordenar llamadas" value={orden} onChange={(ev) => setOrden(ev.target.value as typeof orden)}
            opciones={[{ valor: "fecha", texto: "Más nuevas" }, { valor: "peor", texto: "Peor nota" }, { valor: "mejor", texto: "Mejor nota" },
              ...ETAPAS_QC.map((et) => ({ valor: et.id, texto: `Peor en ${et.titulo.toLowerCase()}` }))]} />
        </div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="qc-lista">
          <thead>
            <tr><th>Fecha</th><th>Prospecto</th><th>Closer</th><th>{etapaOrden ? etapaOrden.titulo : "Nota"}</th><th>Etapas</th><th>Según la llamada</th><th>Cargado</th></tr>
          </thead>
          <tbody>
            {ordenadas.slice(0, cuantas).map((q) => {
              const c = q.sesionId ? cargado.get(q.sesionId) ?? "" : "";
              const difiere = c && q.resultadoSugerido && c !== q.resultadoSugerido;
              return (
                <tr key={q.id} data-click tabIndex={0} onClick={() => abrirQc(q.id)} onKeyDown={(ev) => { if (ev.key === "Enter") abrirQc(q.id); }}>
                  <td className="t-num" style={{ whiteSpace: "nowrap" }}>{q.fecha ? FECHA.format(new Date(q.fecha)) : "—"}</td>
                  <td style={{ maxWidth: 220 }}><span className="truncate" style={{ display: "block" }} title={q.prospecto ?? ""}>{q.prospecto || "—"}</span></td>
                  <td style={{ whiteSpace: "nowrap" }}>{q.closer || "—"}</td>
                  <td><NotaPill n={etapaOrden ? (q[COLUMNA_NOTA[etapaOrden.id]] as number | null) : q.notaGeneral} /></td>
                  <td><MiniEtapas q={q} clase="qc-lista__mini" /></td>
                  <td style={{ whiteSpace: "nowrap" }}>{q.resultadoSugerido || "—"}</td>
                  <td style={{ whiteSpace: "nowrap", color: difiere ? "var(--warning)" : c ? "var(--ink)" : "var(--ink-subtle)" }} title={difiere ? "No coincide con lo que muestra la llamada" : undefined}>{c || "Sin cargar"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {ordenadas.length > cuantas && (
        <div style={{ marginTop: 12, display: "flex", justifyContent: "center" }}>
          <Button sm onClick={() => setCuantas((n) => n + 50)}>Ver {Math.min(50, ordenadas.length - cuantas)} más</Button>
        </div>
      )}
    </section>
  );
}
