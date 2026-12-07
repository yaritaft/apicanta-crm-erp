"use client";

import React, { useMemo } from "react";
import { Download, Search } from "lucide-react";
import { Button, Empty, Input } from "@/components/ui/ui";
import { DataTable, type Columna } from "@/components/ui/DataTable";
import { ConfigColumnas, useColumnas, type DefColumna } from "@/components/ui/ColumnasConfig";
import { CopiarLink } from "@/components/ui/Filtros";
import { EncabezadoExcel, PastillasExcel, useFiltrosExcel } from "@/components/ui/FiltrosExcel";
import { VistasGuardadas } from "@/components/ui/VistasGuardadas";
import { useToast } from "@/components/ui/Toast";
import { aLista } from "@/lib/compartirLink";
import { bajarCsv, csvDe } from "@/lib/csv";
import { num } from "@/lib/format";
import { ETAPAS_QC, COLUMNA_NOTA } from "@/lib/qc/prompt";
import { buscarQc, COLUMNAS_QC, COLUMNAS_QC_POR_DEFECTO, csvQc, ORDEN_QC_POR_DEFECTO, TEXTO_ESTADO, type FilaQc } from "@/lib/qc/tabla";
import { useBusquedaURL, paginaDeURL } from "@/lib/useParamsURL";
import { abrirQc } from "./PanelQc";
import { MiniEtapas, NotaPill } from "./escala";

/* ==================================================================
   Las llamadas analizadas como un CRM: cada columna con el menú de Excel
   (ordenar por una o varias, tildar valores con su cuenta, contiene,
   desde/hasta), la búsqueda tolerante del CRM, columnas a elección, vistas
   guardadas, link y CSV. Todo va en el link. Una fila abre el panel de la
   llamada con la grabación y el informe.
   La búsqueda no mira el período (como el CRM): si buscás a alguien,
   aparece aunque su llamada sea de otro mes.
   ================================================================== */

const FECHA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "short", year: "2-digit" });

/* «etapas» es la tira de calor de las 7 etapas: se ve pero no filtra (para filtrar por una etapa se suma su columna). */
const DEFS: DefColumna[] = [
  ...["fecha", "prospecto"].map((k) => ({ clave: k, titulo: COLUMNAS_QC[k].titulo, fija: k === "prospecto" })),
  { clave: "closer", titulo: "Closer" }, { clave: "nota", titulo: "Nota" }, { clave: "etapas", titulo: "Etapas (las 7)" },
  ...ETAPAS_QC.map((e) => ({ clave: `n-${e.id}`, titulo: e.titulo })),
  ...["segun", "cargado", "coincide", "peor", "objeciones", "duracion", "estado"].map((k) => ({ clave: k, titulo: COLUMNAS_QC[k].titulo })),
];
const TODAS = DEFS.map((d) => d.clave);

export function TablaQc({ delPeriodo, todas, pagina, onPagina, extra }: {
  /* Las del período y de los closers actuales; `todas`, sin recortar: es donde busca el buscador. */
  delPeriodo: FilaQc[]; todas: FilaQc[]; pagina: string; onPagina: (p: number) => void; extra?: React.ReactNode;
}) {
  const toast = useToast();
  const [q, setQ] = useBusquedaURL("q", ["pag"]);
  const cols = useColumnas("qc-llamadas", DEFS, COLUMNAS_QC_POR_DEFECTO.filter((k) => TODAS.includes(k)));
  const busqueda = useMemo(() => (q.trim() ? buscarQc(todas, q) : { filas: delPeriodo, parecidos: false }), [q, todas, delPeriodo]);
  const x = useFiltrosExcel(COLUMNAS_QC, busqueda.filas, ORDEN_QC_POR_DEFECTO);
  const hayAlgo = x.conFiltro.length > 0 || Boolean(q);
  const limpiar = () => { setQ(""); x.limpiarFiltros(); };

  const celdas: Record<string, { celda: (f: FilaQc) => React.ReactNode; tipo?: Columna<FilaQc>["tipo"] }> = {
    fecha: { celda: (f) => <span className="t-num" style={{ whiteSpace: "nowrap" }}>{f.q.fecha ? FECHA.format(new Date(f.q.fecha)) : "—"}</span> },
    prospecto: { celda: (f) => <span className="t-strong truncate qc-t__nombre" title={f.q.prospecto ?? ""}>{f.q.prospecto || "Sin nombre"}</span>, tipo: "primary" },
    closer: { celda: (f) => <span style={{ whiteSpace: "nowrap" }}>{f.q.closer || "—"}</span> },
    nota: { celda: (f) => <NotaPill n={f.q.notaGeneral} />, tipo: "num" },
    etapas: { celda: (f) => (f.q.estado === "listo" ? <MiniEtapas q={f.q} clase="qc-lista__mini" /> : <span className="t-subtle">—</span>) },
    ...Object.fromEntries(ETAPAS_QC.map((e) => [`n-${e.id}`, { celda: (f: FilaQc) => <NotaPill n={f.q[COLUMNA_NOTA[e.id]] as number | null} />, tipo: "num" as const }])),
    segun: { celda: (f) => <span style={{ whiteSpace: "nowrap" }}>{f.q.resultadoSugerido || "—"}</span> },
    cargado: {
      celda: (f) => (
        <span style={{ whiteSpace: "nowrap", color: f.coincide === "No coincide" ? "var(--warning)" : f.cargado ? "var(--ink)" : "var(--ink-subtle)" }}
          title={f.coincide === "No coincide" ? "No coincide con lo que muestra la llamada" : undefined}>{f.cargado || "Sin cargar"}</span>
      ),
    },
    coincide: { celda: (f) => <span style={{ whiteSpace: "nowrap", color: f.coincide === "No coincide" ? "var(--warning)" : f.coincide === "Coincide" ? "var(--success)" : "var(--ink-subtle)" }}>{f.coincide}</span> },
    peor: { celda: (f) => <span style={{ whiteSpace: "nowrap" }}>{f.peorObjecion || <span className="t-subtle">—</span>}</span> },
    objeciones: { celda: (f) => <span className="truncate qc-t__obj" title={f.categorias.join(", ")}>{f.q.objeciones.length ? `${f.q.objeciones.length} · ${f.categorias.join(", ")}` : <span className="t-subtle">Ninguna</span>}</span> },
    duracion: { celda: (f) => (f.q.duracionMin ? `${f.q.duracionMin} min` : "—"), tipo: "num" },
    estado: { celda: (f) => <span style={{ whiteSpace: "nowrap", color: f.q.estado === "error" ? "var(--danger)" : f.q.estado === "listo" ? "var(--ink)" : "var(--ink-subtle)" }}>{TEXTO_ESTADO[f.q.estado]}</span> },
  };
  const columnas: Columna<FilaQc>[] = cols.visibles.map((k) => ({
    clave: k, titulo: DEFS.find((d) => d.clave === k)?.titulo ?? k, tipo: celdas[k]?.tipo, celda: celdas[k]?.celda ?? (() => null),
    encabezado: COLUMNAS_QC[k]
      ? <EncabezadoExcel defs={COLUMNAS_QC} clave={k} base={busqueda.filas} filtros={x.filtros} ordenes={x.ordenes} onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} />
      : undefined,
  }));

  function bajar() {
    const c = csvQc(x.ordenadas);
    bajarCsv(`qc-llamadas-${new Date().toISOString().slice(0, 10)}`, csvDe(c.cabecera, c.filas));
    toast(`Se bajó el CSV con ${num(x.ordenadas.length)} ${x.ordenadas.length === 1 ? "llamada" : "llamadas"}.`);
  }

  return (
    <>
      <div className="crm-t__barra">
        <VistasGuardadas pantalla="qc-llamadas" todas="Todas las llamadas" extra={{ "cols-qc-llamadas": aLista(cols.visibles.filter((k) => k !== "prospecto")) }} />
        <div className="crm-t__buscar">
          <Input icono={<Search size={16} />} value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Buscar prospecto o closer" aria-label="Buscar llamadas" />
        </div>
        <div className="crm-t__acciones">
          {extra}
          <ConfigColumnas todas={DEFS} visibles={cols.visibles} alternar={cols.alternar} mover={cols.mover} restaurar={cols.restaurar} compacto />
          <CopiarLink />
          <Button sm variante="secondary" icono={<Download size={15} />} onClick={bajar} disabled={x.ordenadas.length === 0} title="Baja un CSV con las llamadas que se ven">Descargar CSV</Button>
        </div>
      </div>
      <PastillasExcel
        defs={COLUMNAS_QC} filtros={x.filtros} conFiltro={x.conFiltro} ordenes={x.ordenes} ordenDeSiempre={x.ordenDeSiempre} ordenPorDefecto={ORDEN_QC_POR_DEFECTO}
        onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} hayAlgo={hayAlgo} onLimpiar={limpiar}
      >
        <span className="t-sm t-subtle t-num crm-t__cuenta">
          {num(x.ordenadas.length)}{x.ordenadas.length !== busqueda.filas.length ? ` de ${num(busqueda.filas.length)}` : ""} {busqueda.filas.length === 1 ? "llamada" : "llamadas"}
          {q.trim() ? (busqueda.parecidos ? " · parecidas a lo que buscaste, en todo el historial" : " · en todo el historial") : ""}
        </span>
      </PastillasExcel>
      <DataTable
        filas={x.ordenadas} columnas={columnas} porPagina={50} alto={720}
        pagina={paginaDeURL(pagina) - 1} onPagina={onPagina}
        onFila={(f) => abrirQc(f.id)} etiquetaFila={(f) => `Abrir la llamada con ${f.q.prospecto ?? "el prospecto"}`}
        vacio={<Empty icono={<Search size={22} />} titulo="Ninguna llamada coincide" texto={q ? "Probá con otra parte del nombre o sacá algún filtro." : "Probá sacando algún filtro o ampliando el período."} accion={hayAlgo ? <Button onClick={limpiar}>Limpiar todo</Button> : undefined} />}
      />
    </>
  );
}
