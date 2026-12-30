"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Clock, GraduationCap, Pencil, Plus, Search, Settings2, Trash2,
} from "lucide-react";
import {
  Badge, Button, Card, Chip, Empty, IconButton, Input, Tabs, Tag,
} from "@/components/ui/ui";
import { Columna, DataTable } from "@/components/ui/DataTable";
import { Confirmar } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { AsistenteAlumno } from "@/components/alumnos/AsistenteAlumno";
import { EditarAlumno } from "@/components/alumnos/Servicio";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { PipelineServicio } from "@/components/alumnos/PipelineServicio";
import { CambioDeTablero, TableroFollowUp } from "@/components/alumnos/TableroFollowUp";
import { ContactarHoy } from "@/components/alumnos/Seguimiento";
import { ClientesCs } from "@/components/cs/ClientesCs";
import { ResellsCs } from "@/components/cs/ResellsCs";
import { RevisionCvCs } from "@/components/cs/RevisionCvCs";
import { SesionesZoomGeneral } from "@/components/alumnos/SesionesZoomGeneral";
import { TestimoniosCs } from "@/components/cs/TestimoniosCs";
import { indiceDeSituaciones, SITUACION_ALUMNO, SITUACIONES_ALUMNO, type SituacionAlumno } from "@/lib/situacion-alumno";
import { acciones, useEstado } from "@/lib/store";
import { useAbrirDesdeURL } from "@/lib/useQuery";
import { CopiarLink } from "@/components/ui/Filtros";
import { ordenAURL, ordenDeURL, paginaDeURL, useBusquedaURL, useParamsURL } from "@/lib/useParamsURL";
import { ETAPAS_DEL_ALUMNO, panelDeServicio } from "@/lib/panel-servicio";
import { familiasParaFiltrar, opcionesDePrograma } from "@/lib/clientes-cs";
import { FiltroPrograma } from "@/components/alumnos/FiltroPrograma";
import { CruceWisboo } from "@/components/alumnos/CruceWisboo";
import { formatoDia, hoyDelNegocio } from "@/lib/seguimiento";
import { rachasAHoy } from "@/lib/reportes";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { num } from "@/lib/format";
import type { Alumno } from "@/lib/types";

type Vista = "lista" | "pipeline" | "clientes" | "hoy" | "testimonios" | "resells" | "cvs" | "zoom" | "wisboo";
const VISTAS: Vista[] = ["lista", "pipeline", "clientes", "hoy", "testimonios", "resells", "cvs", "zoom", "wisboo"];

/* Lo que se está mirando vive en la URL (lib/useParamsURL): el menú lateral
   entra directo al pipeline (/alumnos?seccion=pipeline), y el link se puede
   guardar o mandar y se ve tal cual.
   - seccion: lista (por defecto), pipeline o, para Customer Success, clientes
     (la lista con las columnas de Lili), hoy (a quién contactar), testimonios y
     resells (la agenda), cvs (la revisión de CVs de Aldana) y zoom (la asistencia a las clases). No va en ?vista, que es de la ficha de una persona:
     abrir una desde el pipeline pasaba el fondo a la lista. Un link viejo con
     ?vista=pipeline o ?seccion=seguimiento se sigue entendiendo.
   - estado: activo, reserva, pausado, graduado o baja: la situación de verdad (lib/situacion-alumno.ts), no el campo crudo. Liliana,
     27/11: «Activos» traía 701 con los de Outboarding y las reservas adentro; un link viejo con ?estado=activo ahora trae los de verdad.
   - programa: el programa contratado (Hackear IT, Hackear AI, Downsell…; lib/clientes-cs.ts, familiaDePrograma)
   - q: nombre, correo, cohorte, plan o país
   - orden: la columna, con "-" adelante si va de mayor a menor. Sin orden,
     los que entraron último van arriba.
   - pag: la página, desde 1 */
const VISTA_ALUMNOS = { seccion: "lista", vista: "", estado: "todos", programa: "", orden: "", pag: "1", tablero: "follow", base: "servicio", etapa: "" };
const COLUMNAS_QUE_ORDENAN = ["nombre", "inicio", "plan", "follow", "contacto", "reporte"];
const SIN_ORDEN = { clave: "", desc: false };

/* Sin mayúsculas ni tildes: "benitez" encuentra a "Benítez". */
const normal = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export default function Alumnos() {
  const e = useEstado();
  const toast = useToast();
  const url = useAbrirDesdeURL();
  const abrirFicha = useAbrirFicha();

  const [enURL, setEnURL] = useParamsURL(VISTA_ALUMNOS);
  /* La ficha nunca escribe "pipeline" en ?vista: si está, es un link viejo. */
  const seccion = enURL.seccion === "seguimiento" ? "clientes" : enURL.seccion;
  const vista: Vista = enURL.vista === "pipeline" ? "pipeline" : VISTAS.includes(seccion as Vista) ? (seccion as Vista) : "lista";
  const cambiarVista = (v: Vista) => setEnURL({ seccion: v }, enURL.vista === "pipeline" ? { vista: null } : {});
  useEffect(() => {
    if (enURL.vista === "pipeline") setEnURL({ seccion: "pipeline", vista: null });
  }, [enURL.vista, setEnURL]);
  const [q, setQ] = useBusquedaURL("q", ["pag"]);
  const estado: "todos" | SituacionAlumno = SITUACIONES_ALUMNO.includes(enURL.estado as SituacionAlumno) ? (enURL.estado as SituacionAlumno) : "todos";
  const setEstado = (v: "todos" | SituacionAlumno) => setEnURL({ estado: v, pag: null });
  const programa = enURL.programa;
  const setPrograma = (v: string) => setEnURL({ programa: v || null, pag: null, etapa: null });
  const orden = ordenDeURL(enURL.orden, COLUMNAS_QUE_ORDENAN, SIN_ORDEN);
  const [asistente, setAsistente] = useState(false);
  const [form, setForm] = useState<Alumno | null>(null);
  const [borrar, setBorrar] = useState<Alumno | null>(null);

  useEffect(() => {
    if (url.nuevo) { setAsistente(true); url.limpiar(); }
    /* ?ver=<alumno> abre la ficha de la persona en la pestaña Servicio. */
    else if (url.ver) abrirFicha(url.ver, "servicio");
  }, [url]);

  const hoy = hoyDelNegocio();
  /* El Follow Up y el último contacto de cada alumno: la misma cuenta que el panel de Lili. */
  const cartera = useMemo(() => (vista === "lista" || vista === "pipeline" ? panelDeServicio(e, hoy, new Date(), []).cartera : []), [e, hoy, vista]);
  const carteraDe = useMemo(() => new Map(cartera.map((f) => [f.id, f])), [cartera]);
  /* La misma cuenta que Reportes: una semana que se debía y no tiene reporte
     también es una semana sin reportar. */
  const rachas = useMemo(() => rachasAHoy(e), [e]);
  /* En qué está cada uno de verdad (activo, reserva, baja…): la misma regla que el menú, el Dashboard y Clientes. */
  const situacionDe = useMemo(() => indiceDeSituaciones(e), [e]);
  const sinReportar = (a: Alumno) => (situacionDe(a) === "activo" ? rachas.get(a.id) ?? 0 : 0);

  /* Los programas del alumno con su nombre de siempre: el de su ficha de Customer Success (que ya mira la cartera) o, sin él, su plan. */
  const programasDe = (a: Alumno) => familiasParaFiltrar(carteraDe.get(a.id)?.programa || a.plan);
  const opcionesPrograma = useMemo(
    () => opcionesDePrograma(e.alumnos.filter((a) => estado === "todos" || situacionDe(a) === estado).map((a) => carteraDe.get(a.id)?.programa || a.plan)),
    [e.alumnos, estado, carteraDe, situacionDe],
  );
  const filtrados = useMemo(() => {
    const t = normal(q.trim());
    return e.alumnos
      .filter((a) => {
        if (estado !== "todos" && situacionDe(a) !== estado) return false;
        if (programa && !programasDe(a).includes(programa)) return false;
        if (!t) return true;
        return [a.nombre, a.email, a.cohorte, a.plan, a.pais].some((x) => x && normal(x).includes(t));
      })
      /* Los que entraron último, arriba: con cada venta nace un alumno, y los
         recién llegados son los que hay que atender primero. */
      .sort((x, y) => +new Date(y.inicio) - +new Date(x.inicio));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.alumnos, q, estado, programa, carteraDe, situacionDe]);

  const porSituacion = useMemo(() => {
    const n: Record<SituacionAlumno, number> = { activo: 0, reserva: 0, pausado: 0, graduado: 0, baja: 0, equipo: 0 };
    for (const a of e.alumnos) n[situacionDe(a)] += 1;
    return n;
  }, [e.alumnos, situacionDe]);

  const hayFiltros = q.trim() !== "" || estado !== "todos" || programa !== "";
  const limpiarFiltros = () => { setQ(""); setEnURL({ estado: null, programa: null, pag: null }, { q: null }); };

  function guardar() {
    if (!form) return;
    const nombre = form.nombre.trim();
    if (!nombre) { toast("Poné al menos el nombre.", "err"); return; }
    const { id, ...cambios } = form;
    const antes = e.alumnos.find((a) => a.id === id);
    acciones.actualizar<Alumno>("alumnos", id, { ...cambios, nombre }, nombre);
    /* El nombre y el mail son de la persona: se corrigen en todos lados. */
    acciones.corregirPersona(antes?.leadId ?? id, {
      nombre: nombre !== antes?.nombre ? nombre : undefined,
      email: cambios.email !== antes?.email ? cambios.email : undefined,
    });
    toast("Alumno actualizado.");
    setForm(null);
  }

  const columnas: Columna<Alumno>[] = [
    { clave: "nombre", titulo: "Alumno", tipo: "primary", orden: (a) => a.nombre, celda: (a) => a.nombre },
    {
      /* Lili, 22/10: «acomodar a los alumnos por fecha de ingreso del más nuevo al más antiguo». La lista ya viene así;
         la columna lo deja a la vista. */
      clave: "inicio", titulo: "Ingreso", orden: (a) => a.inicio,
      celda: (a) => (a.inicio ? <span className="t-num">{formatoDia(diaDeNegocio(a.inicio), hoy)}</span> : <span className="t-subtle">—</span>),
    },
    {
      clave: "plan", titulo: "Programa", tipo: "secondary", orden: (a) => carteraDe.get(a.id)?.programa || a.plan,
      celda: (a) => carteraDe.get(a.id)?.programa || a.plan || "Sin plan",
    },
    {
      /* En qué anda: el Follow Up, y el estado sólo cuando no es el de siempre. */
      clave: "follow", titulo: "Follow up",
      orden: (a) => { const f = carteraDe.get(a.id); return `${ETAPAS_DEL_ALUMNO.findIndex((x) => x.id === f?.etapa)} ${f?.followUp ?? ""}`; },
      celda: (a) => {
        const f = carteraDe.get(a.id);
        return (
          <span className="row" style={{ gap: 6 }}>
            {f?.followUp ? <span className={`ps-follow ps-follow--${f.etapa}`}>{f.followUp}</span> : <span className="t-subtle">—</span>}
            {situacionDe(a) !== "activo" && <Tag>{SITUACION_ALUMNO[situacionDe(a)].texto}</Tag>}
          </span>
        );
      },
    },
    {
      clave: "contacto", titulo: "Último contacto", orden: (a) => carteraDe.get(a.id)?.ultimoContacto ?? "",
      celda: (a) => { const d = carteraDe.get(a.id)?.ultimoContacto; return d ? <span className="t-num">{formatoDia(d, hoy)}</span> : <span className="t-subtle">—</span>; },
    },
    {
      clave: "reporte", titulo: "Reportes", orden: (a) => sinReportar(a),
      celda: (a) => {
        if (situacionDe(a) !== "activo") return <span className="t-sm t-subtle">—</span>;
        const s = sinReportar(a);
        /* Estar al día es lo normal: sólo se marca el que se atrasó. */
        return s === 0
          ? <span className="t-sm t-subtle">Al día</span>
          : <Badge variante={s >= 3 ? "danger" : "warning"} icono={<Clock size={13} />}>{s} sem.</Badge>;
      },
    },
  ];

  const filtrosBarra = (
    <>
      <Input
        icono={<Search size={18} />} value={q} onChange={(ev) => setQ(ev.target.value)}
        placeholder="Buscá por nombre, cohorte o plan…" aria-label="Buscar alumnos"
      />
      <FiltroPrograma valor={programa} onCambiar={setPrograma} opciones={opcionesPrograma} />
    </>
  );
  /* En qué está cada uno, en su propia fila (como los atajos de Clientes): con Reservas y Bajas a la vista ya no entran al lado del buscador. */
  const filtrosSituacion = (abajo: string | number) => (
    <div className="row" role="group" aria-label="Filtrar por situación" style={{ gap: 6, flexWrap: "wrap", marginBottom: abajo }}>
      <Chip activo={estado === "todos"} onClick={() => setEstado("todos")} count={e.alumnos.length}>Todos</Chip>
      {SITUACIONES_ALUMNO.map((k) => {
        const n = porSituacion[k];
        return n > 0 || estado === k
          ? <Chip key={k} activo={estado === k} onClick={() => setEstado(k)} count={n} title={SITUACION_ALUMNO[k].ayuda}>{SITUACION_ALUMNO[k].plural}</Chip>
          : null;
      })}
    </div>
  );

  const vacio = (
    <Empty
      icono={<GraduationCap size={22} />}
      titulo={hayFiltros ? "Ningún alumno coincide" : "Todavía no hay alumnos"}
      texto={hayFiltros
        ? "Probá con otro texto o sacá los filtros."
        : "Cada venta que registres crea su alumno sola, en la primera etapa del servicio. También podés cargar uno a mano."}
      accion={hayFiltros
        ? <Button variante="secondary" onClick={limpiarFiltros}>Limpiar filtros</Button>
        : <Button variante="brand" icono={<Plus size={16} />} onClick={() => setAsistente(true)}>Cargar un alumno</Button>}
    />
  );

  const botones = (antes?: React.ReactNode) => (
    <span className="toolbar__fin">
      {antes}
      <CopiarLink variante="ghost" />
      <Button sm variante="primary" icono={<Plus size={15} />} onClick={() => setAsistente(true)}>Nuevo alumno</Button>
    </span>
  );

  return (
    <div className="stack-5">
      {/* Sin título grande: «Alumnos» ya está en la barra de la app (como Formularios). Cada solapa trae sus botones en su barra. */}
      <Tabs
        valor={vista} onChange={cambiarVista}
        opciones={[
          { valor: "lista", texto: `Lista · ${num(filtrados.length)}` },
          { valor: "pipeline", texto: "Pipeline" },
          /* Customer Success (F2-09): el seguimiento de los alumnos, como lo lleva Lili. */
          { valor: "hoy", texto: "A contactar hoy" },
          { valor: "clientes", texto: "Clientes" },
          { valor: "testimonios", texto: "Testimonios" },
          { valor: "resells", texto: "Resells" },
          { valor: "cvs", texto: "CVs" },
          /* Las clases de Zoom: cuánta gente entra y qué alumnos vienen (Juan Cruz, 23/10). */
          { valor: "zoom", texto: "Sesiones Zoom" },
          /* Quién tiene acceso en Wisboo y cómo está en la app (Liliana, 30/11). */
          { valor: "wisboo", texto: "Wisboo" },
        ]}
      />

      {vista === "lista" && (
        <Card className="cs-t" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "var(--space-4) var(--space-4) 0" }}>
            <div className="toolbar" style={{ marginBottom: "var(--space-3)" }}>{filtrosBarra}{botones()}</div>
            {filtrosSituacion("var(--space-4)")}
          </div>
          <DataTable
            filas={filtrados} columnas={columnas} alto={620} porPagina={50}
            orden={orden.clave ? orden : null} onOrden={(o) => setEnURL({ orden: ordenAURL(o), pag: null })}
            pagina={paginaDeURL(enURL.pag) - 1} onPagina={(p) => setEnURL({ pag: String(p + 1) })}
            onFila={(a) => abrirFicha(a.id, "servicio")} etiquetaFila={(a) => `Ver la ficha de ${a.nombre}`}
            acciones={(a) => (
              <>
                <IconButton etiqueta="Editar" onClick={() => setForm({ ...a })}><Pencil size={15} /></IconButton>
                <IconButton etiqueta="Eliminar" onClick={() => setBorrar(a)}><Trash2 size={15} /></IconButton>
              </>
            )}
            vacio={vacio}
          />
        </Card>
      )}

      {vista === "hoy" && <ContactarHoy />}
      {vista === "clientes" && <ClientesCs onNuevo={() => setAsistente(true)} />}
      {vista === "testimonios" && <TestimoniosCs />}
      {vista === "resells" && <ResellsCs />}
      {vista === "cvs" && <RevisionCvCs />}
      {vista === "zoom" && <SesionesZoomGeneral />}
      {vista === "wisboo" && <CruceWisboo />}

      {vista === "pipeline" && enURL.tablero !== "mano" && (
        <TableroFollowUp
          cartera={cartera} hoy={hoy} q={q} setQ={setQ} programa={programa} setPrograma={setPrograma}
          base={enURL.base === "todos" ? "todos" : "servicio"} setBase={(v) => setEnURL({ base: v, etapa: null })}
          etapa={ETAPAS_DEL_ALUMNO.find((x) => x.id === enURL.etapa)?.id} setEtapa={(x) => setEnURL({ etapa: x })}
          onAbrir={(id) => abrirFicha(id, "servicio")}
          cambio={<CambioDeTablero valor="follow" onCambiar={(v) => setEnURL({ tablero: v })} />}
          botones={botones()}
        />
      )}

      {vista === "pipeline" && enURL.tablero === "mano" && (
        <div className="stack-4">
          <div className="toolbar" style={{ marginBottom: 0 }}>
            {filtrosBarra}
            {botones(
              <>
                <CambioDeTablero valor="mano" onCambiar={(v) => setEnURL({ tablero: v })} />
                <Link href="/ajustes?seccion=pipeline&pipeline=servicio" className="hk-btn hk-btn--ghost hk-btn--sm">
                  <Settings2 size={15} />Editar etapas
                </Link>
              </>,
            )}
          </div>
          {filtrosSituacion(0)}
          {filtrados.length === 0
            ? <Card>{vacio}</Card>
            : <PipelineServicio alumnos={filtrados} onAbrir={(id) => abrirFicha(id, "servicio")} />}
        </div>
      )}

      {asistente && (
        <AsistenteAlumno
          onCerrar={() => setAsistente(false)}
          onListo={(id, nombre) => { setAsistente(false); abrirFicha(id, "servicio"); toast(`${nombre} ya está en el programa.`); }}
          onAbrirAlumno={(id) => { setAsistente(false); abrirFicha(id, "servicio"); }}
        />
      )}

      {form && <EditarAlumno form={form} setForm={setForm} onGuardar={guardar} />}
      <Confirmar
        abierto={borrar !== null} onCerrar={() => setBorrar(null)}
        titulo={`¿Eliminar a ${borrar?.nombre}?`}
        texto="Se borra el alumno y sus reportes dejan de contar. La venta y los pagos quedan en Ventas y Finanzas."
        onConfirmar={() => { if (borrar) { acciones.eliminar("alumnos", borrar.id, borrar.nombre); toast(`Se eliminó a ${borrar.nombre}.`); } }}
      />
    </div>
  );
}
