"use client";

import React, { useMemo, useSyncExternalStore } from "react";
import { Search } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { DataTable, type Columna } from "@/components/ui/DataTable";
import { EncabezadoExcel, PastillasExcel, useFiltrosExcelLocal } from "@/components/ui/FiltrosExcel";
import { Button, Empty } from "@/components/ui/ui";
import { VACIAS } from "@/lib/crm-tabla";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { useEstado } from "@/lib/store";
import type { ColumnasDe, OrdenDe } from "@/lib/tabla-filtros";
import { COLUMNA_NOTA, ETAPAS_QC, type CategoriaObjecion, type EtapaQc, type QcLlamada } from "@/lib/qc/prompt";
import { abrirQc } from "./PanelQc";
import { NotaPill, PCT, textoNota } from "./escala";

/* ==================================================================
   El detalle de una celda de los mapas de calor: tocar un número abre
   las llamadas que lo forman (Juan, 07/12: «si toco un puntaje debería
   salirme algo, que todo sea granular»; y después: «lo de arriba no se
   entiende» y «que se pueda elegir por qué se ordena, tipo mini CRM»).
   - Arriba, tres casilleros que se leen solos (Mal / Regular / Bien, o
     Resueltas / Parciales / Sin resolver): tocar uno filtra la tabla.
   - Abajo, la tabla con el menú de columna del CRM (ordenar y filtrar
     como en Excel), por fecha de la más nueva a la más vieja.
   Cada fila abre el informe completo de la llamada encima.
   ================================================================== */

export type Celda =
  | { tipo: "etapa"; closer: string | null; etapa: EtapaQc | "general" }
  | { tipo: "objecion"; closer: string | null; categoria: CategoriaObjecion };

let actual: Celda | null = null;
const oyentes = new Set<() => void>();
export function abrirCelda(c: Celda | null) { actual = c; oyentes.forEach((f) => f()); }
const suscribir = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; };

/* «4 dic», y con el año sólo si no es el de hoy: «4 dic 25». */
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
function fecha(iso: string | null | undefined): string {
  const d = diaDeNegocio(iso);
  if (!d) return "—";
  const [a, m, dia] = d.split("-");
  return `${Number(dia)} ${MESES[Number(m) - 1]}${a === diaDeNegocio(new Date().toISOString()).slice(0, 4) ? "" : ` ${a.slice(2)}`}`;
}
const RESUELTA = { si: "Resuelta", parcial: "Parcial", no: "Sin resolver" } as const;
const SIN_CARGAR = "Sin cargar";
const POR_FECHA: OrdenDe[] = [{ clave: "fecha", desc: true }];

/* Tres niveles que se entienden sin leyenda. Los cortes siguen a la escala de colores: debajo de 6 es rojo, 6 es el neutro, 7 o más es verde. */
const NIVELES = [
  { id: "Mal", sub: "nota menor a 6", paso: "n2", entra: (n: number) => n < 6 },
  { id: "Regular", sub: "nota de 6 a 6,9", paso: "0", entra: (n: number) => n >= 6 && n < 7 },
  { id: "Bien", sub: "nota de 7 o más", paso: "p3", entra: (n: number) => n >= 7 },
] as const;
const nivelDe = (n: number | null | undefined) => (typeof n === "number" ? NIVELES.find((x) => x.entra(n))?.id ?? VACIAS : VACIAS);

function notaDe(q: QcLlamada, etapa: EtapaQc | "general"): number | null {
  const v = etapa === "general" ? q.notaGeneral : q[COLUMNA_NOTA[etapa]];
  return typeof v === "number" ? v : null;
}

export function DetalleCelda({ listos }: { listos: QcLlamada[] }) {
  const celda = useSyncExternalStore(suscribir, () => actual, () => null);
  if (!celda) return null;
  /* Otra celda arranca sin filtros ni orden: la clave rearma la tabla. */
  return <Detalle key={JSON.stringify(celda)} celda={celda} listos={listos} />;
}

function Detalle({ celda, listos }: { celda: Celda; listos: QcLlamada[] }) {
  const e = useEstado();
  const cargado = useMemo(() => new Map(e.sesiones.map((s) => [s.id, s.estadoLlamada ?? ""])), [e.sesiones]);
  const delCloser = useMemo(
    () => (celda.closer ? listos.filter((q) => (q.closer || "Sin closer") === celda.closer) : listos),
    [celda, listos],
  );
  const quien = celda.closer ?? "Todo el equipo";
  const cerrar = () => abrirCelda(null);

  return celda.tipo === "etapa"
    ? <DetalleEtapa celda={celda} delCloser={delCloser} quien={quien} cerrar={cerrar} cargado={cargado} />
    : <DetalleObjecion celda={celda} delCloser={delCloser} quien={quien} cerrar={cerrar} />;
}

/* Los casilleros de arriba: cuántas hay de cada nivel; tocar uno filtra la tabla por ese nivel. */
function Casilleros({ items, total, activo, onElegir, etiqueta }: {
  items: { id: string; nombre: string; sub: string; paso: string; c: number }[];
  total: number; activo: string | null; onElegir: (id: string | null) => void; etiqueta: string;
}) {
  return (
    <div className="qc-det__niveles" role="group" aria-label={etiqueta}>
      {items.map((it) => {
        const on = activo === it.id;
        return (
          <button key={it.id} type="button" className="qc-det__nivel" aria-pressed={on} disabled={!it.c && !on}
            style={{ "--qc-nivel": `var(--qc-${it.paso})`, "--qc-nivel-t": `var(--qc-${it.paso}-t)` } as React.CSSProperties}
            onClick={() => onElegir(on ? null : it.id)}
            title={on ? "Volver a ver todas" : `Ver sólo ${it.nombre.toLowerCase()}`}>
            <span className="qc-det__nivel-top">
              <span className="qc-det__nivel-n t-num">{it.c}</span>
              <span className="qc-det__nivel-pct t-num">{PCT.format(total ? it.c / total : 0)}</span>
            </span>
            <span className="qc-det__nivel-nombre">{it.nombre}</span>
            <span className="qc-det__nivel-sub">{it.sub}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Etapa ---------- */

type FilaEtapa = { id: string; q: QcLlamada; n: number; crm: string };

function DetalleEtapa({ celda, delCloser, quien, cerrar, cargado }: {
  celda: Extract<Celda, { tipo: "etapa" }>; delCloser: QcLlamada[]; quien: string; cerrar: () => void; cargado: Map<string, string>;
}) {
  const titulo = celda.etapa === "general" ? "Nota general" : ETAPAS_QC.find((x) => x.id === celda.etapa)?.titulo ?? "";
  const equipo = !celda.closer;
  const filas = useMemo<FilaEtapa[]>(
    () => delCloser
      .map((q) => ({ id: q.id, q, n: notaDe(q, celda.etapa), crm: (q.sesionId && cargado.get(q.sesionId)) || SIN_CARGAR }))
      .filter((x): x is FilaEtapa => x.n !== null),
    [delCloser, celda.etapa, cargado],
  );
  const defs = useMemo<ColumnasDe<FilaEtapa>>(() => {
    const d: ColumnasDe<FilaEtapa> = {
      fecha: { clave: "fecha", titulo: "Fecha", fecha: true, valores: (f) => [diaDeNegocio(f.q.fecha) || VACIAS], orden: (f) => f.q.fecha ?? "" },
      nota: { clave: "nota", titulo: "Nota", numerica: true, valores: (f) => [nivelDe(f.n)], orden: (f) => f.n },
    };
    if (celda.etapa !== "general") d.general = { clave: "general", titulo: "General", numerica: true, valores: (f) => [nivelDe(f.q.notaGeneral)], orden: (f) => f.q.notaGeneral ?? -1 };
    d.prospecto = { clave: "prospecto", titulo: "Prospecto", valores: (f) => [f.q.prospecto || VACIAS] };
    if (equipo) d.closer = { clave: "closer", titulo: "Closer", valores: (f) => [f.q.closer || VACIAS] };
    d.sugerido = { clave: "sugerido", titulo: "Según la llamada", valores: (f) => [f.q.resultadoSugerido || VACIAS] };
    d.crm = { clave: "crm", titulo: "En el CRM", valores: (f) => [f.crm] };
    return d;
  }, [equipo, celda.etapa]);
  const x = useFiltrosExcelLocal(defs, filas, POR_FECHA);

  const prom = filas.length ? filas.reduce((s, f) => s + f.n, 0) / filas.length : null;
  const sinNota = delCloser.length - filas.length;
  const activo = x.filtros.nota?.modo === "solo" && x.filtros.nota.valores.length === 1 ? x.filtros.nota.valores[0] : null;

  const celdas: Record<string, Pick<Columna<FilaEtapa>, "celda" | "tipo">> = {
    fecha: { celda: (f) => <span className="t-num qc-det__fecha">{fecha(f.q.fecha)}</span> },
    prospecto: { celda: (f) => <span className="t-strong truncate qc-det__celda" title={f.q.prospecto ?? ""}>{f.q.prospecto || "Sin nombre"}</span>, tipo: "primary" },
    closer: { celda: (f) => <span className="truncate qc-det__celda">{f.q.closer ?? "Sin closer"}</span> },
    nota: { celda: (f) => <NotaPill n={f.n} /> },
    general: { celda: (f) => <NotaPill n={f.q.notaGeneral} /> },
    sugerido: { celda: (f) => f.q.resultadoSugerido || <span className="t-subtle">—</span> },
    crm: {
      celda: (f) => {
        const difiere = f.crm !== SIN_CARGAR && Boolean(f.q.resultadoSugerido) && f.crm !== f.q.resultadoSugerido;
        return <span style={{ color: difiere ? "var(--warning)" : f.crm === SIN_CARGAR ? "var(--ink-subtle)" : undefined }} title={difiere ? "No coincide con lo que muestra la llamada" : undefined}>{f.crm}</span>;
      },
    },
  };
  const columnas: Columna<FilaEtapa>[] = Object.keys(defs).map((k) => ({
    clave: k, titulo: defs[k].titulo, ...celdas[k],
    encabezado: <EncabezadoExcel defs={defs} clave={k} base={filas} filtros={x.filtros} ordenes={x.ordenes} onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} />,
  }));

  return (
    <Drawer emergente abierto onCerrar={cerrar} titulo={titulo}
      sub={filas.length ? `${quien} · ${textoNota(prom)} de promedio en ${filas.length} ${filas.length === 1 ? "llamada" : "llamadas"}${sinNota ? ` · en ${sinNota} no aplicaba` : ""}` : `${quien} · sin llamadas con nota en esta etapa`}>
      {filas.length > 0 && (
        <Casilleros etiqueta="Filtrar por nota" total={filas.length} activo={activo}
          items={NIVELES.map((nv) => ({ id: nv.id, nombre: nv.id, sub: nv.sub, paso: nv.paso, c: filas.filter((f) => nv.entra(f.n)).length }))}
          onElegir={(id) => x.cambiarFiltro("nota", id ? { modo: "solo", valores: [id] } : null)} />
      )}
      <Tabla x={x} defs={defs} columnas={columnas} total={filas.length} unidad={["llamada", "llamadas"]} />
    </Drawer>
  );
}

/* ---------- Objeción ---------- */

type FilaObj = { id: string; q: QcLlamada; o: QcLlamada["objeciones"][number] };

const CASILLEROS_OBJ = [
  { k: "si", nombre: "Resueltas", paso: "p3", sub: "la objeción quedó resuelta" },
  { k: "parcial", nombre: "Parciales", paso: "0", sub: "se respondió a medias" },
  { k: "no", nombre: "Sin resolver", paso: "n2", sub: "quedó sin respuesta" },
] as const;

function DetalleObjecion({ celda, delCloser, quien, cerrar }: {
  celda: Extract<Celda, { tipo: "objecion" }>; delCloser: QcLlamada[]; quien: string; cerrar: () => void;
}) {
  const equipo = !celda.closer;
  const filas = useMemo<FilaObj[]>(
    () => delCloser.flatMap((q) => (q.objeciones ?? []).filter((o) => o.categoria === celda.categoria).map((o, i) => ({ id: `${q.id}-${i}`, q, o }))),
    [delCloser, celda.categoria],
  );
  const defs = useMemo<ColumnasDe<FilaObj>>(() => {
    const d: ColumnasDe<FilaObj> = {
      fecha: { clave: "fecha", titulo: "Fecha", fecha: true, valores: (f) => [diaDeNegocio(f.q.fecha) || VACIAS], orden: (f) => f.q.fecha ?? "" },
      frase: { clave: "frase", titulo: "Lo que dijo", valores: (f) => [f.o.cita || VACIAS] },
      resuelta: { clave: "resuelta", titulo: "Resolución", valores: (f) => [RESUELTA[f.o.resuelta]], orden: (f) => ({ si: 2, parcial: 1, no: 0 })[f.o.resuelta] },
      marco: { clave: "marco", titulo: "Marco", valores: (f) => [f.o.siguioMarco ? "Con marco" : "Sin marco"] },
      prospecto: { clave: "prospecto", titulo: "Prospecto", valores: (f) => [f.q.prospecto || VACIAS] },
    };
    if (equipo) d.closer = { clave: "closer", titulo: "Closer", valores: (f) => [f.q.closer || VACIAS] };
    return d;
  }, [equipo]);
  const x = useFiltrosExcelLocal(defs, filas, POR_FECHA);

  const cuenta = { si: 0, parcial: 0, no: 0 };
  for (const f of filas) cuenta[f.o.resuelta]++;
  const conMarco = filas.filter((f) => f.o.siguioMarco).length;
  const resol = filas.length ? (cuenta.si + cuenta.parcial * 0.5) / filas.length : 0;
  const activa = x.filtros.resuelta?.modo === "solo" && x.filtros.resuelta.valores.length === 1 ? x.filtros.resuelta.valores[0] : null;

  const celdas: Record<string, Pick<Columna<FilaObj>, "celda" | "tipo">> = {
    fecha: { celda: (f) => <span className="t-num qc-det__fecha">{fecha(f.q.fecha)}{f.o.minuto ? <small className="t-subtle"> · {f.o.minuto}</small> : null}</span> },
    prospecto: { celda: (f) => <span className="t-strong truncate qc-det__celda" title={f.q.prospecto ?? ""}>{f.q.prospecto || "Sin nombre"}</span>, tipo: "primary" },
    closer: { celda: (f) => <span className="truncate qc-det__celda">{f.q.closer ?? "Sin closer"}</span> },
    frase: { celda: (f) => <q className="qc-det__cita">{f.o.cita}</q> },
    resuelta: { celda: (f) => <span className={`qc-pill qc-pill--${f.o.resuelta}`}>{RESUELTA[f.o.resuelta]}</span> },
    marco: { celda: (f) => <span className={`qc-pill qc-pill--${f.o.siguioMarco ? "si" : "neutro"}`}>{f.o.siguioMarco ? "Con marco" : "Sin marco"}</span> },
  };
  const columnas: Columna<FilaObj>[] = Object.keys(defs).map((k) => ({
    clave: k, titulo: defs[k].titulo, ...celdas[k],
    encabezado: <EncabezadoExcel defs={defs} clave={k} base={filas} filtros={x.filtros} ordenes={x.ordenes} onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} />,
  }));

  return (
    <Drawer emergente abierto onCerrar={cerrar} titulo={celda.categoria}
      sub={filas.length ? `${quien} · ${filas.length} ${filas.length === 1 ? "vez" : "veces"} · ${PCT.format(resol)} resuelta · ${PCT.format(conMarco / filas.length)} con el marco` : `${quien} · no apareció en el período`}>
      {filas.length > 0 && (
        <Casilleros etiqueta="Filtrar por resolución" total={filas.length} activo={activa}
          items={CASILLEROS_OBJ.map((cs) => ({ id: RESUELTA[cs.k], nombre: cs.nombre, sub: cs.sub, paso: cs.paso, c: cuenta[cs.k] }))}
          onElegir={(id) => x.cambiarFiltro("resuelta", id ? { modo: "solo", valores: [id] } : null)} />
      )}
      <Tabla x={x} defs={defs} columnas={columnas} total={filas.length} unidad={["vez", "veces"]} />
    </Drawer>
  );
}

/* ---------- La tabla común ---------- */

function Tabla<F extends { id: string; q: QcLlamada }>({ x, defs, columnas, total, unidad }: {
  x: ReturnType<typeof useFiltrosExcelLocal<F>>; defs: ColumnasDe<F>; columnas: Columna<F>[]; total: number; unidad: [string, string];
}) {
  if (!total) return null;
  const hayAlgo = x.conFiltro.length > 0 || !x.ordenDeSiempre;
  return (
    <div className="qc-det__tabla">
      <PastillasExcel defs={defs} filtros={x.filtros} conFiltro={x.conFiltro} ordenes={x.ordenes} ordenDeSiempre={x.ordenDeSiempre} ordenPorDefecto={POR_FECHA}
        onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} hayAlgo={hayAlgo} onLimpiar={x.limpiarFiltros}>
        <span className="t-sm t-subtle t-num crm-t__cuenta">
          {x.ordenadas.length}{x.ordenadas.length !== total ? ` de ${total}` : ""} {total === 1 ? unidad[0] : unidad[1]}
        </span>
      </PastillasExcel>
      <DataTable
        filas={x.ordenadas} columnas={columnas} porPagina={50}
        onFila={(f) => abrirQc(f.q.id)} etiquetaFila={(f) => `Abrir el informe de la llamada con ${f.q.prospecto || "el prospecto"}`}
        vacio={<Empty icono={<Search size={22} />} titulo="Ninguna coincide" texto="Probá sacando algún filtro." accion={<Button onClick={x.limpiarFiltros}>Limpiar todo</Button>} />}
      />
    </div>
  );
}
