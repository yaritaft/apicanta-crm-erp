"use client";

import React, { useMemo } from "react";
import { Download, Search } from "lucide-react";
import { Badge, Button, Empty, Input } from "@/components/ui/ui";
import { DataTable, type Columna } from "@/components/ui/DataTable";
import { ConfigColumnas, useColumnas, type DefColumna } from "@/components/ui/ColumnasConfig";
import { CopiarLink } from "@/components/ui/Filtros";
import { EncabezadoExcel, PastillasExcel, useFiltrosExcel } from "@/components/ui/FiltrosExcel";
import { VistasGuardadas } from "@/components/ui/VistasGuardadas";
import { useToast } from "@/components/ui/Toast";
import { aLista } from "@/lib/compartirLink";
import { bajarCsv, csvDe } from "@/lib/csv";
import { num } from "@/lib/format";
import { paginaDeURL, useBusquedaURL } from "@/lib/useParamsURL";
import { diaAR } from "@/lib/follow-ups/calculo";
import { buscarFu, COLUMNAS_FU, COLUMNAS_FU_DE_ENTRADA, csvFu, ORDEN_FU, textoEstado, type FilaFu } from "@/lib/follow-ups/tabla";
import { CanalFu, cuandoTexto } from "./comunes";

/* Todos los follow ups como el CRM: cada columna con el menú de Excel, búsqueda, columnas a elección, vistas guardadas, link y CSV. */

const DEFS: DefColumna[] = Object.values(COLUMNAS_FU).map((c) => ({ clave: c.clave, titulo: c.titulo, fija: c.clave === "nombre" }));
const TONO: Record<string, "danger" | "warning" | "success" | "neutral"> = { Atrasado: "danger", Hoy: "warning", "Al día": "success" };
const FECHA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "short", year: "2-digit" });

export function TablaFollowUps({ filas, pagina, onPagina, abrir }: { filas: FilaFu[]; pagina: string; onPagina: (p: number) => void; abrir: (id: string) => void }) {
  const toast = useToast();
  const [q, setQ] = useBusquedaURL("q", ["pag"]);
  const cols = useColumnas("follow-ups", DEFS, COLUMNAS_FU_DE_ENTRADA);
  const busqueda = useMemo(() => buscarFu(filas, q), [filas, q]);
  const x = useFiltrosExcel(COLUMNAS_FU, busqueda.filas, ORDEN_FU);
  const hayAlgo = x.conFiltro.length > 0 || Boolean(q);
  const limpiar = () => { setQ(""); x.limpiarFiltros(); };
  const nada = <span className="t-subtle">—</span>;
  const celdas: Record<string, (f: FilaFu) => React.ReactNode> = {
    toca: (f) => <span className="t-num fu-nowrap">{f.toca ? cuandoTexto(f.toca.venceEn, Date.now()) : nada}</span>,
    nombre: (f) => <span className="t-strong truncate qc-t__nombre" title={f.nombre}>{f.nombre}</span>,
    closer: (f) => <span className="fu-nowrap">{f.closer || nada}</span>,
    estado: (f) => <Badge variante={TONO[textoEstado(f)] ?? "neutral"}>{textoEstado(f)}</Badge>,
    situacion: (f) => <span className="fu-nowrap">{f.situacion}</span>,
    paso: (f) => <span className="t-num fu-nowrap">{f.hechos} de {f.total}</span>,
    canal: (f) => (f.toca ? <CanalFu canal={f.toca.canal} /> : nada),
    contesto: (f) => (f.contesto ? <span className="fu-ok">Sí</span> : f.hechos ? "No" : nada),
    llamada: (f) => <span className="t-num fu-nowrap">{FECHA.format(new Date(f.llamadaEn))}</span>,
    crm: (f) => <span className="fu-nowrap">{f.estadoLlamada || nada}</span>,
    motivo: (f) => (f.plan.estado === "cerrado" && f.plan.motivo ? <span className="truncate" title={f.plan.motivo}>{f.plan.motivo}</span> : nada),
  };
  const columnas: Columna<FilaFu>[] = cols.visibles.map((k) => ({
    clave: k, titulo: COLUMNAS_FU[k].titulo, tipo: k === "nombre" ? "primary" : undefined, celda: celdas[k],
    encabezado: <EncabezadoExcel defs={COLUMNAS_FU} clave={k} base={busqueda.filas} filtros={x.filtros} ordenes={x.ordenes} onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} />,
  }));
  return (
    <>
      <div className="crm-t__barra">
        <VistasGuardadas pantalla="follow-ups" todas="Todos los follow ups" extra={{ "cols-follow-ups": aLista(cols.visibles.filter((k) => k !== "nombre")) }} />
        <div className="crm-t__buscar"><Input icono={<Search size={16} />} value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Buscar por nombre o teléfono" aria-label="Buscar follow ups" /></div>
        <div className="crm-t__acciones">
          <ConfigColumnas todas={DEFS} visibles={cols.visibles} alternar={cols.alternar} mover={cols.mover} restaurar={cols.restaurar} compacto />
          <CopiarLink />
          <Button sm variante="secondary" icono={<Download size={15} />} disabled={!x.ordenadas.length} title="Baja un CSV con los follow ups que se ven"
            onClick={() => { const c = csvFu(x.ordenadas); bajarCsv(`follow-ups-${diaAR(Date.now())}`, csvDe(c.cabecera, c.filas)); toast("Se bajó el CSV."); }}>Descargar CSV</Button>
        </div>
      </div>
      <PastillasExcel defs={COLUMNAS_FU} filtros={x.filtros} conFiltro={x.conFiltro} ordenes={x.ordenes} ordenDeSiempre={x.ordenDeSiempre} ordenPorDefecto={ORDEN_FU} onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} hayAlgo={hayAlgo} onLimpiar={limpiar}>
        <span className="t-sm t-subtle t-num crm-t__cuenta">{num(x.ordenadas.length)}{x.ordenadas.length !== filas.length ? ` de ${num(filas.length)}` : ""} follow ups{busqueda.parecidos ? " · parecidos a lo que buscaste" : ""}</span>
      </PastillasExcel>
      <DataTable filas={x.ordenadas} columnas={columnas} porPagina={50} alto={720} pagina={paginaDeURL(pagina) - 1} onPagina={onPagina} onFila={(f) => abrir(f.id)} etiquetaFila={(f) => `Abrir el follow up de ${f.nombre}`}
        vacio={<Empty icono={<Search size={22} />} titulo={filas.length ? "Ningún follow up coincide" : "Todavía no hay follow ups"} texto={filas.length ? "Probá sacando algún filtro." : "Se arman solos cuando una llamada queda en seguimiento."} accion={hayAlgo ? <Button onClick={limpiar}>Limpiar todo</Button> : undefined} />} />
    </>
  );
}
