"use client";

import React, { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ExternalLink, FileDown, Link2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, Chip, Field, IconButton, Input, Select, Textarea } from "@/components/ui/ui";
import { Confirmar, ModalForm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { CeldaEditable } from "@/components/crm-tabla/CeldaEditable";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { acciones, nuevoId, useEstado } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { useEscribirURL } from "@/lib/useParamsURL";
import { sinTildes } from "@/lib/crm";
import { formatoDia, hoyDelNegocio } from "@/lib/seguimiento";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { listasCs } from "@/lib/clientes-cs";
import { SelectorAlumno } from "@/components/alumnos/SelectorAlumno";
import {
  alumnoSeguroParaCv, candidatosParaCv, coincideRevisionCv, contadoresCv, filasRevisionesCv, JUEGOS_REVISIONES_CV, MOTOR_REVISIONES_CV, ORDEN_REVISIONES_CV, revisionCvNormal,
  type ClaveRevisionCv, type FilaRevisionCv,
} from "@/lib/revision-cv";
import { Check } from "lucide-react";
import { ResumenCs } from "./ResumenCs";
import type { ColorCrm, OpcionCrm, RevisionCv } from "@/lib/types";
import { ImportarCs } from "./ImportarCs";
import { Pastilla, type TonoPastilla } from "./pastillas";
import { NADA, Recorte, TablaCs } from "./TablaCs";

/* ==================================================================
   La revisión de CVs de Customer Success: la base de Notion de Aldana («REVISION DE CVS») adentro de la app. Una fila por alumno con en qué
   etapa va (el estado), si el CV llegó y si ya mandó la primera y la segunda corrección, el documento de corrección que se le manda al alumno
   y el Loom de Yari. Arriba, cuántos hay en cada estado pendiente: un clic filtra la tabla (Cerrado y Outboarding ya terminaron: no se cuentan).
   ================================================================== */

const opciones = (xs: readonly string[], color: ColorCrm = "gris1"): OpcionCrm[] => xs.map((nombre) => ({ nombre, color }));

/* El color de cada etapa: lo que ya terminó, en verde; lo que espera al alumno, en ámbar; el resto, en azul. */
function tonoDeEstado(estado: string): TonoPastilla {
  const t = sinTildes(estado).toLowerCase();
  if (/cerrad/.test(t)) return "ok";
  if (/esperando/.test(t)) return "aviso";
  if (/outboard|offboard|sin estado/.test(t)) return "neutra";
  return "info";
}

const esLink = (t: string) => /^https?:\/\/\S+$/i.test(t.trim());
const diaValido = (t: string) => /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(`${t}T12:00:00Z`));

type Editor = "texto" | "largo" | "opciones" | "fecha" | "si-no";
const EDITOR: Partial<Record<ClaveRevisionCv, Editor>> = {
  estado: "opciones", cvRecibido: "si-no", correccion1: "si-no", correccion2: "si-no", fechaInicio: "fecha",
  telefono: "texto", mensajes: "texto", notas: "largo", linkCv: "texto", linkLinkedin: "texto", linkCorreccion: "texto", linkLoom: "texto",
};
const LINKS: ClaveRevisionCv[] = ["linkCv", "linkLinkedin", "linkCorreccion", "linkLoom"];
const ETIQUETA_LINK: Partial<Record<ClaveRevisionCv, string>> = { linkCv: "CV", linkLinkedin: "LinkedIn", linkCorreccion: "Documento", linkLoom: "Loom" };

export function RevisionCvCs() {
  const e = useEstado();
  const toast = useToast();
  const { acceso } = useAcceso();
  const params = useSearchParams();
  const escribir = useEscribirURL();
  const abrirFicha = useAbrirFicha();
  const puede = puedeEditar(acceso, "revisiones_cv");
  const hoy = hoyDelNegocio();
  const listas = useMemo(() => listasCs(e.ajustes.seguimiento), [e.ajustes.seguimiento]);
  const filas = useMemo(() => filasRevisionesCv(e), [e]);
  const contadores = useMemo(() => contadoresCv(filas, listas.estadosCv), [filas, listas]);
  const [editando, setEditando] = useState<{ id: string; clave: ClaveRevisionCv } | null>(null);
  const [form, setForm] = useState<{ r?: RevisionCv } | null>(null);
  const [borrar, setBorrar] = useState<RevisionCv | null>(null);
  const [importando, setImportando] = useState(false);
  const [atarTodas, setAtarTodas] = useState(false);
  const ordenValores = useMemo(() => ({ estado: listas.estadosCv }), [listas]);

  const enCurso = contadores.reduce((n, c) => n + c.n, 0);

  /* Las que todavía no tienen alumno y se saben de quién son (su teléfono o su nombre completo, y nadie más igual de posible). */
  const parejas = useMemo(() => filas.flatMap((f) => {
    if (f.alumno || f.revision.alumnoId) return [];
    const alumno = alumnoSeguroParaCv(candidatosParaCv(e, { nombre: f.revision.nombre, telefono: f.revision.telefono }));
    return alumno ? [{ revision: f.revision, alumno }] : [];
  }), [filas, e]);
  const atarLasQueCoinciden = () => {
    for (const p of parejas) acciones.cambiarRevisionCv(p.revision.id, { alumnoId: p.alumno.id });
    toast(`${parejas.length === 1 ? "Quedó atada 1 revisión" : `Quedaron atadas ${parejas.length} revisiones`} a su alumno.`, "ok", {
      texto: "Deshacer", onClick: () => { for (const p of parejas) acciones.cambiarRevisionCv(p.revision.id, { alumnoId: p.revision.alumnoId }); },
    });
  };

  /* ---------- Corregir en la celda ---------- */
  const guardar = (r: RevisionCv, cambios: Partial<RevisionCv>, titulo: string, texto: string) => {
    acciones.cambiarRevisionCv(r.id, cambios);
    const antes = Object.fromEntries(Object.keys(cambios).map((k) => [k, r[k as keyof RevisionCv]])) as Partial<RevisionCv>;
    toast(`${titulo} de ${r.nombre || "la revisión"}: ${texto || "vacío"}.`, "ok", { texto: "Deshacer", onClick: () => acciones.cambiarRevisionCv(r.id, antes) });
  };

  const guardarCelda = (f: FilaRevisionCv, clave: ClaveRevisionCv, valor: string) => {
    const r = f.revision;
    const v = valor.trim();
    const titulo = MOTOR_REVISIONES_CV.columna[clave].titulo;
    switch (clave) {
      case "estado": return guardar(r, { estado: v }, titulo, v);
      case "cvRecibido": return guardar(r, { cvRecibido: v === "Sí" }, titulo, v === "Sí" ? "Sí" : "No");
      case "correccion1": return guardar(r, { correccion1: v === "Sí" }, titulo, v === "Sí" ? "Sí" : "No");
      case "correccion2": return guardar(r, { correccion2: v === "Sí" }, titulo, v === "Sí" ? "Sí" : "No");
      case "fechaInicio":
        if (v && !diaValido(v)) { toast("Esa fecha no es válida.", "err"); return; }
        return guardar(r, { fechaInicio: v || null }, titulo, v ? formatoDia(v, hoy) : "");
      case "telefono": return guardar(r, { telefono: v }, titulo, v);
      case "mensajes": return guardar(r, { mensajes: v }, titulo, v);
      case "notas": return guardar(r, { notas: valor }, titulo, v ? "con texto" : "");
      case "linkCv": case "linkLinkedin": case "linkCorreccion": case "linkLoom": {
        if (v && !esLink(v)) { toast("El link tiene que empezar con http:// o https://.", "err"); return; }
        return guardar(r, { [clave]: v } as Partial<RevisionCv>, titulo, v ? "con link" : "");
      }
      default: return;
    }
  };

  const valorDe = (clave: ClaveRevisionCv, f: FilaRevisionCv): string => {
    const r = f.revision;
    switch (clave) {
      case "estado": return r.estado;
      case "cvRecibido": return r.cvRecibido ? "Sí" : "No";
      case "correccion1": return r.correccion1 ? "Sí" : "No";
      case "correccion2": return r.correccion2 ? "Sí" : "No";
      case "fechaInicio": return r.fechaInicio ?? "";
      case "telefono": return r.telefono;
      case "mensajes": return r.mensajes;
      case "notas": return r.notas;
      case "linkCv": return r.linkCv;
      case "linkLinkedin": return r.linkLinkedin;
      case "linkCorreccion": return r.linkCorreccion;
      case "linkLoom": return r.linkLoom;
      default: return "";
    }
  };

  const contenido = (clave: ClaveRevisionCv, f: FilaRevisionCv): React.ReactNode => {
    const r = f.revision;
    switch (clave) {
      case "nombre": return <Recorte texto={r.nombre} />;
      case "telefono": return <Recorte texto={r.telefono} />;
      case "alumno": return f.alumno ? <Recorte texto={f.alumno.nombre} /> : <span className="t-subtle">{puede ? "Atar a un alumno" : "Sin atar"}</span>;
      case "estado": return <Pastilla texto={f.estado} tono={tonoDeEstado(f.estado)} />;
      case "cvRecibido": case "correccion1": case "correccion2": {
        const si = clave === "cvRecibido" ? r.cvRecibido : clave === "correccion1" ? r.correccion1 : r.correccion2;
        /* Un paso hecho o por hacer: se lee de un vistazo cuánto le falta a cada uno. */
        return <span className="cs-paso" data-hecho={si || undefined} role="img" aria-label={si ? "Sí" : "No"}>{si && <Check size={13} strokeWidth={2.5} aria-hidden />}</span>;
      }
      case "fechaInicio": return r.fechaInicio ? <span className="t-num">{formatoDia(r.fechaInicio, hoy)}</span> : NADA;
      case "linkCv": case "linkLinkedin": case "linkCorreccion": case "linkLoom": {
        const link = valorDe(clave, f).trim();
        if (!link) return NADA;
        if (!esLink(link)) return <Recorte texto={link} />;
        return (
          <a className="cs-link-cv" href={link} target="_blank" rel="noopener noreferrer" title={link} onClick={(ev) => ev.stopPropagation()}>
            Abrir <ExternalLink size={12} />
          </a>
        );
      }
      case "mensajes": return <Recorte texto={r.mensajes} />;
      case "notas": return <Recorte texto={r.notas} />;
      default: return NADA;
    }
  };

  const celda = (col: { clave: ClaveRevisionCv }, f: FilaRevisionCv): React.ReactNode => {
    const clave = col.clave;
    const r = f.revision;
    const titulo = MOTOR_REVISIONES_CV.columna[clave].titulo;
    if (clave === "nombre") {
      return (
        <span className="crm-t__persona">
          {/* El nombre abre la ficha del alumno en su solapa CV; sin alumno atado, queda como texto. El lápiz edita la revisión. */}
          {f.alumno
            ? <button type="button" className="crm-t__abrir truncate" onClick={() => abrirFicha(f.alumno!.id, "servicio", { hoja: "cv" })} title={`Abrir el CV en la ficha de ${f.alumno.nombre}`}>{r.nombre || f.alumno.nombre}</button>
            : <span className="crm-t__fija" title="Todavía no está atada a un alumno de la app">{contenido(clave, f)}</span>}
          {puede && (
            <button type="button" className="crm-t__lapiz" onClick={() => setForm({ r })} aria-label={`Editar la revisión de ${r.nombre || "este alumno"}`} title="Editar la revisión"><Pencil size={12} /></button>
          )}
        </span>
      );
    }
    /* Atar la revisión a un alumno de las fichas (o cambiarlo): un clic abre el formulario en ese campo. */
    if (clave === "alumno" && puede) {
      return (
        <button type="button" className="cs-si-no" title={f.alumno ? "Cambiar el alumno atado" : "Atarla a un alumno de las fichas"}
          onClick={(ev) => { ev.stopPropagation(); setForm({ r }); }}>
          {contenido(clave, f)}
        </button>
      );
    }
    const editor = EDITOR[clave];
    if (!editor || !puede) return <span className="crm-t__fija">{contenido(clave, f)}</span>;
    if (editor === "si-no") {
      const si = valorDe(clave, f) === "Sí";
      return (
        <button type="button" className="cs-si-no" aria-pressed={si} title={`${titulo}: clic para cambiar`}
          onClick={(ev) => { ev.stopPropagation(); guardarCelda(f, clave, si ? "No" : "Sí"); }}>
          {contenido(clave, f)}
        </button>
      );
    }
    const abierta = editando?.id === f.id && editando.clave === clave;
    const lista = clave === "estado" ? (r.estado && !listas.estadosCv.includes(r.estado) ? [r.estado, ...listas.estadosCv] : listas.estadosCv) : undefined;
    return (
      <CeldaEditable
        editor={editor} valor={valorDe(clave, f)} titulo={titulo} abierta={abierta}
        onAbrir={() => setEditando({ id: f.id, clave })} onCerrar={() => setEditando((x) => (x?.id === f.id && x.clave === clave ? null : x))}
        onGuardar={(v) => guardarCelda(f, clave, v)} opciones={lista ? opciones(lista) : undefined} vaciable
      >
        {contenido(clave, f)}
      </CeldaEditable>
    );
  };

  return (
    <>
      <TablaCs
        motor={MOTOR_REVISIONES_CV} pantalla="revision-cv" filas={filas} coincide={coincideRevisionCv}
        visiblesPorDefecto={JUEGOS_REVISIONES_CV[0].claves} juegos={JUEGOS_REVISIONES_CV}
        resumen={(
          <ResumenCs
            etiqueta="CVs en curso" valor={enCurso} sub={`de ${filas.length} en total`}
            ayuda="Dónde está cada CV que todavía no se cerró. Tocá un estado para filtrar la tabla."
            motor={MOTOR_REVISIONES_CV} columna="estado" filas={filas}
            grupos={contadores.map((c) => ({ id: c.estado, nombre: c.estado, es: (f: FilaRevisionCv) => c.valores.includes(f.estado), valores: () => c.valores }))}
          />
        )}
        ordenPorDefecto={ORDEN_REVISIONES_CV} fija="nombre" ordenValores={ordenValores}
        celda={(col, f) => celda(col, f)}
        filaAcciones={puede ? (f) => <IconButton etiqueta="Borrar" onClick={() => setBorrar(f.revision)}><Trash2 size={15} /></IconButton> : undefined}
        excel={{ nombre: "Revisión de CVs", hoy, valor: (col, f) => {
          const r = f.revision;
          switch (col.clave) {
            case "estado": return f.estado;
            case "cvRecibido": return r.cvRecibido ? "Sí" : "No";
            case "correccion1": return r.correccion1 ? "Sí" : "No";
            case "correccion2": return r.correccion2 ? "Sí" : "No";
            case "fechaInicio": return r.fechaInicio;
            case "alumno": return f.alumno?.nombre ?? "";
            case "linkCv": case "linkLinkedin": case "linkCorreccion": case "linkLoom": return valorDe(col.clave, f);
            default: return MOTOR_REVISIONES_CV.textoDeColumna(f, col);
          }
        } }}
        singular="revisión" plural="revisiones" placeholder="Buscar por nombre, teléfono o notas"
        acciones={puede ? (
          <>
            {parejas.length > 0 && (
              <Button sm variante="secondary" icono={<Link2 size={15} />} onClick={() => setAtarTodas(true)}
                title="Revisiones que todavía no tienen alumno y coinciden con una ficha por teléfono o por nombre completo">
                Atar a su alumno ({parejas.length})
              </Button>
            )}
            <Button sm variante="ghost" icono={<FileDown size={15} />} onClick={() => setImportando(true)} title="Trae la tabla de Notion (un CSV o un Excel): se ve qué entra antes de escribir">Importar</Button>
            <Button sm variante="primary" icono={<Plus size={15} />} onClick={() => setForm({})}>Nuevo CV</Button>
          </>
        ) : undefined}
        vacio={{
          titulo: "Todavía no hay CVs en revisión",
          texto: "Cada CV que llega para corregir tiene su fila: en qué etapa va, si ya se mandó la corrección, el documento y el Loom de Yari. Se puede traer la tabla de Notion con «Importar».",
          accion: puede ? (
            <>
              <Button variante="brand" icono={<FileDown size={16} />} onClick={() => setImportando(true)}>Importar de Notion</Button>
              <Button variante="secondary" icono={<Plus size={16} />} onClick={() => setForm({})}>Cargar el primero</Button>
            </>
          ) : undefined,
        }}
      />
      {form && <FormRevisionCv revision={form.r} onCerrar={() => setForm(null)} />}
      {importando && <ImportarCs onCerrar={() => setImportando(false)} />}
      <Confirmar
        abierto={atarTodas} onCerrar={() => setAtarTodas(false)} variante="primary" confirmarTexto="Atarlas"
        titulo={`¿Atar ${parejas.length === 1 ? "1 revisión" : `${parejas.length} revisiones`} a su alumno?`}
        texto={`Coinciden por teléfono o por nombre completo con una sola ficha: ${parejas.slice(0, 4).map((p) => `${p.revision.nombre || "sin nombre"} → ${p.alumno.nombre}`).join("; ")}${parejas.length > 4 ? `; y ${parejas.length - 4} más` : ""}. Se pueden deshacer.`}
        onConfirmar={atarLasQueCoinciden}
      />
      <Confirmar
        abierto={borrar !== null} onCerrar={() => setBorrar(null)}
        titulo="¿Borrar esta revisión?" texto={`Se borra la fila de ${borrar?.nombre || "este alumno"} de la revisión de CVs. El documento de corrección y el CV no se tocan.`}
        onConfirmar={() => { if (borrar) { acciones.borrarRevisionCv(borrar.id); toast("Revisión borrada."); } }}
      />
    </>
  );
}

/* El formulario de una revisión: nueva o una existente. */
function FormRevisionCv({ revision, onCerrar }: { revision?: RevisionCv; onCerrar: () => void }) {
  const e = useEstado();
  const toast = useToast();
  const listas = useMemo(() => listasCs(e.ajustes.seguimiento), [e.ajustes.seguimiento]);
  const r0 = revision ? revisionCvNormal(revision) : undefined;
  const [b, setB] = useState({
    nombre: r0?.nombre ?? "", telefono: r0?.telefono ?? "", estado: r0 ? r0.estado : (listas.estadosCv[0] ?? ""),
    fechaInicio: r0 ? (r0.fechaInicio ?? "") : diaDeNegocio(new Date().toISOString()),
    cvRecibido: r0 ? r0.cvRecibido : true, correccion1: r0?.correccion1 ?? false, correccion2: r0?.correccion2 ?? false,
    linkCv: r0?.linkCv ?? "", linkLinkedin: r0?.linkLinkedin ?? "", linkCorreccion: r0?.linkCorreccion ?? "", linkLoom: r0?.linkLoom ?? "",
    mensajes: r0?.mensajes ?? "", notas: r0?.notas ?? "", alumnoId: r0?.alumnoId ?? null as string | null,
  });
  const set = <K extends keyof typeof b>(k: K, v: (typeof b)[K]) => setB((x) => ({ ...x, [k]: v }));
  const linkOk = (t: string) => !t.trim() || esLink(t);
  const todosLosLinksOk = LINKS.every((k) => linkOk(b[k as "linkCv"]));
  const fechaOk = !b.fechaInicio || diaValido(b.fechaInicio);
  const puedeGuardar = Boolean(b.nombre.trim()) && todosLosLinksOk && fechaOk;
  /* A quién se parece: sin alumno elegido se sugiere por teléfono o nombre; lo seguro se ata solo al guardar. */
  const candidatos = useMemo(() => (b.alumnoId ? [] : candidatosParaCv(e, { nombre: b.nombre, telefono: b.telefono })), [e, b.alumnoId, b.nombre, b.telefono]);
  const elegido = b.alumnoId ? e.alumnos.find((a) => a.id === b.alumnoId) : undefined;
  const estados = b.estado && !listas.estadosCv.includes(b.estado) ? [b.estado, ...listas.estadosCv] : listas.estadosCv;

  return (
    <ModalForm
      abierto onCerrar={onCerrar} titulo={revision ? "Editar la revisión de CV" : "Nuevo CV para revisar"} ancho puedeGuardar={puedeGuardar}
      sub={r0?.origen === "importado" ? "Viene de la base de Notion de Aldana." : "Cargada a mano."}
      onGuardar={() => {
        const solo = b.alumnoId ? null : alumnoSeguroParaCv(candidatos);
        const queda = revisionCvNormal({
          ...(r0 ?? {}), id: r0?.id ?? nuevoId("cv"), alumnoId: b.alumnoId ?? solo?.id ?? null,
          nombre: b.nombre, telefono: b.telefono, estado: b.estado, fechaInicio: b.fechaInicio || null,
          cvRecibido: b.cvRecibido, correccion1: b.correccion1, correccion2: b.correccion2,
          linkCv: b.linkCv, linkLinkedin: b.linkLinkedin, linkCorreccion: b.linkCorreccion, linkLoom: b.linkLoom,
          mensajes: b.mensajes, notas: b.notas, origen: r0?.origen ?? "manual", creadoEn: r0?.creadoEn, actualizadoEn: r0?.actualizadoEn,
        });
        /* Al editar va sólo lo que se tocó: lo que otra persona cambió con el formulario abierto queda (19/12). */
        if (r0) acciones.cambiarRevisionCv(r0.id, Object.fromEntries(Object.entries(queda).filter(([k, v]) => v !== r0[k as keyof RevisionCv])));
        else acciones.guardarRevisionCv(queda);
        toast(`${revision ? "Revisión actualizada" : "CV cargado para revisar"}${solo ? `, atado a ${solo.nombre}` : ""}.`);
        onCerrar();
      }}
    >
      <div className="form-grid">
        <Field label="Nombre" span2><Input value={b.nombre} onChange={(ev) => set("nombre", ev.target.value)} autoFocus /></Field>
        <Field label="Teléfono"><Input value={b.telefono} onChange={(ev) => set("telefono", ev.target.value)} /></Field>
        <Field label="Alumno en la app" span2 ayuda="Elegilo de los cargados en las fichas: así el CV queda en su ficha y se ve en Servicio.">
          <SelectorAlumno
            value={b.alumnoId} ariaLabel="Alumno en la app" vacio="Sin atar"
            onChange={(id) => setB((x) => {
              const a = id ? e.alumnos.find((y) => y.id === id) : undefined;
              return { ...x, alumnoId: id, nombre: x.nombre.trim() || a?.nombre || "" };
            })}
          />
          {candidatos.length > 0 && (
            <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 8 }} role="group" aria-label="Alumnos que se le parecen">
              <span className="t-subtle">¿Es alguno de estos?</span>
              {candidatos.map((c) => (
                <Chip key={c.alumno.id} activo={false} onClick={() => set("alumnoId", c.alumno.id)}
                  title={c.motivo === "telefono" ? "Tiene el mismo teléfono" : c.motivo === "nombre" ? "Tiene el mismo nombre" : "Tiene un nombre parecido"}>
                  {c.alumno.nombre}
                </Chip>
              ))}
            </div>
          )}
          {elegido && <div className="t-subtle" style={{ marginTop: 6 }}>Atado a la ficha de {elegido.nombre}.</div>}
        </Field>
        <Field label="Fecha de inicio" error={fechaOk ? undefined : "Esa fecha no es válida."}>
          <Input type="date" value={b.fechaInicio} onChange={(ev) => set("fechaInicio", ev.target.value)} error={!fechaOk} />
        </Field>
        <Field label="Estado" ayuda="En qué etapa va la revisión">
          <Select value={b.estado} aria-label="Estado" placeholder="Sin estado" opciones={estados} onChange={(ev) => set("estado", ev.target.value)} />
        </Field>
        <Field label="Lo que ya está hecho">
          <div className="stack-2">
            <label className="row" style={{ gap: 8, cursor: "pointer" }}><input type="checkbox" checked={b.cvRecibido} onChange={(ev) => set("cvRecibido", ev.target.checked)} /><span>CV recibido</span></label>
            <label className="row" style={{ gap: 8, cursor: "pointer" }}><input type="checkbox" checked={b.correccion1} onChange={(ev) => set("correccion1", ev.target.checked)} /><span>Corrección 1 enviada</span></label>
            <label className="row" style={{ gap: 8, cursor: "pointer" }}><input type="checkbox" checked={b.correccion2} onChange={(ev) => set("correccion2", ev.target.checked)} /><span>Corrección 2 enviada</span></label>
          </div>
        </Field>
        {LINKS.map((k) => {
          const clave = k as "linkCv" | "linkLinkedin" | "linkCorreccion" | "linkLoom";
          const ok = linkOk(b[clave]);
          return (
            <Field key={k} label={MOTOR_REVISIONES_CV.columna[k].titulo} error={ok ? undefined : "Tiene que empezar con http:// o https://."}>
              <Input value={b[clave]} onChange={(ev) => set(clave, ev.target.value)} placeholder="https://…" error={!ok} aria-label={ETIQUETA_LINK[k]} />
            </Field>
          );
        })}
        <Field label="Mensajes" ayuda="«msj 9/9», «pedido a lili»…" span2><Input value={b.mensajes} onChange={(ev) => set("mensajes", ev.target.value)} /></Field>
        <Field label="Notas" span2><Textarea rows={3} value={b.notas} onChange={(ev) => set("notas", ev.target.value)} /></Field>
      </div>
    </ModalForm>
  );
}
