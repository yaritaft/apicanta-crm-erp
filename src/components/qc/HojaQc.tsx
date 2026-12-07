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
import { CATEGORIAS_OBJECION, ETAPAS_QC, type EtapaQc, type QcLlamada } from "@/lib/qc/prompt";
import { filaEquipo, filasPorCloser, frasesNoCompra, matrizObjeciones, MIN_LLAMADAS, topObjeciones, type FilaCloser } from "@/lib/qc/calculo";
import { abrirQc, PanelQc, useAbrirDesdeURL } from "./PanelQc";
import { TablaQc } from "./TablaQc";
import { filasQc } from "@/lib/qc/tabla";
import { abrirCelda, DetalleCelda } from "./DetalleCelda";
import { estiloFrecuencia, estiloNota, estiloResolucion, LeyendaNotas, PCT, textoNota } from "./escala";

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


function enRango(lista: QcLlamada[], r: RangoFechas): QcLlamada[] {
  return lista.filter((q) => { const d = diaDeNegocio(q.fecha); return d >= r.desde && d <= r.hasta; });
}

export function HojaQc() {
  const { lista, estado, error } = useQc();
  /* Sólo en desarrollo: ?demo=2000 carga llamadas inventadas para estresar la pantalla (lib/qc/demo.ts). */
  const demo = useSearchParams().get("demo");
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || !demo) return;
    const { lista: l, informes, largos } = qcDemo(Math.min(5000, Number(demo) || 300));
    informes.forEach((inf, id) => ponerInformeDePrueba(id, inf, largos.get(id) ?? null));
    ponerQcDePrueba(l);
  }, [demo]);
  const e = useEstado();
  const [v, cambiar] = useParamsURL({ seccion: "llamadas", closer: "", vista: "resolucion", pag: "1" });
  useAbrirDesdeURL();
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
  const tablero = v.seccion === "tablero";
  const cargadoDe = useMemo(() => { const m = new Map(e.sesiones.map((s) => [s.id, s.estadoLlamada ?? ""])); return (id: string) => m.get(id); }, [e.sesiones]);
  const filasTodas = useMemo(() => filasQc(lista, cargadoDe), [lista, cargadoDe]);
  const filasPeriodo = useMemo(() => { const ids = new Set(delPeriodo.map((q) => q.id)); return filasTodas.filter((f) => ids.has(f.id)); }, [filasTodas, delPeriodo]);
  const pestanas = (
    <Tabs valor={tablero ? "tablero" : "llamadas"} onChange={(x) => cambiar({ seccion: x === "llamadas" ? null : x, pag: null })}
      opciones={[{ valor: "llamadas", texto: <>Llamadas <span className="t-num t-subtle">{delPeriodo.length}</span></> }, { valor: "tablero", texto: "Tablero" }]} />
  );
  const cabecera = <Cabecera rango={rango} limites={limites} aplicar={(r) => setRango(r)} pestanas={pestanas} />;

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
      {!tablero ? (
        <TablaQc delPeriodo={filasPeriodo} todas={filasTodas} pagina={v.pag} onPagina={(p) => cambiar({ pag: p ? String(p + 1) : null })} />
      ) : listos.length === 0 ? (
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
        </>
      )}
      {/* El detalle va antes que el informe: una llamada abierta desde el detalle queda encima. */}
      <DetalleCelda listos={listos} />
      <PanelQc />
    </div>
  );
}

function Cabecera({ rango, limites, aplicar, pestanas }: { rango: RangoFechas; limites: { min: string | null; max: string | null }; aplicar: (r: RangoFechas) => void; pestanas?: React.ReactNode }) {
  return (
    <>
      <PageHead
        titulo="QC de llamadas"
        acciones={<DateRangePicker value={rango} minDate={limites.min} maxDate={limites.max} onApply={aplicar} footerNota="Por el día de la llamada · hora de Argentina" />}
      />
      {pestanas}
    </>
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
