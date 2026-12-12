"use client";

import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle, BookOpen, ChevronRight, CloudOff, ExternalLink, FileText, Folder, FolderOpen, FolderSync, HardDrive, KeyRound, Link2, Lock, NotebookText, Pencil,
  Plus, RefreshCw, Search, ShieldCheck, Trash2, X,
} from "lucide-react";
import type { DocNativo } from "@/lib/wiki-doc";
import { DocumentoNativo } from "./DocNativo";
import { Badge, Button, Input } from "@/components/ui/ui";
import { Confirmar } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useAcceso } from "@/lib/acceso";
import { useSesion } from "@/lib/auth";
import { relativo } from "@/lib/format";
import { AVISO_VACIO,
  arbolDe, buscarNodo, caminoDelDoc, embebibleDe, gruposDe, MAX_PDF_BYTES, ordenAlFinal, ordenarDocumentos, pesoLegible, plano, puedeEditarWiki, trozosResaltados,
  type DocumentoWiki, type NodoCarpeta, type PasoClave, type SeccionWiki,
} from "@/lib/wiki";
import {
  actualizarDesdeDrive, actualizarDesdeNotion, agregarCarpeta, borrarDocumento, borrarPdf, buscarAdentro, conectarDrive, conectarNotion, contenidoDe,
  conectarRespaldo, crearDocumento, desconectarDrive, desconectarNotion, estadoDrive, estadoNotion, guardarDocumento, quitarCarpeta, subirPdf, urlDelArchivo, urlDelPdf, useWiki,
  type CopiaSemanal, type EstadoDrive, type EstadoNotion, type ResultadoNotion, type Resultado,
} from "./wiki-nube";
import "./wiki.css";

/* ==================================================================
   Documentación — la wiki del equipo (07/12/2026).

   Traída de Blue OS (components/documentacion/DocumentacionShell.tsx) y
   adaptada al design system de Apicanta. Un ÍNDICE, no un editor: a la
   izquierda lo que hay, a la derecha el documento de verdad —el Google Doc
   o el PDF— adentro de la app. Los documentos viven en Drive; acá se
   encuentran y se leen al día (el visor muestra el documento vivo: lo que
   se cambia en Google se ve acá).

   Lo que suma sobre Blue OS:
     · Buscar ADENTRO de los documentos («¿dónde dice garantía?»): el texto
       lo trae el Drive cada vez que un documento cambia. Es lo que Yari
       pidió el 25/11: saber todos los lugares donde está algo antes de
       cambiarlo, para que la página, el contrato y el guión digan lo mismo.
     · Las carpetas del Drive de la empresa se siguen solas (cada 15 min):
       lo nuevo aparece sin cargarlo a mano.
     · El BOS de Notion también (cada 15 min): cada área es una sección con
       la visibilidad que definió Manu, y sus SOPs y recursos se leen con la
       cara de la app (lib/wiki-notion.ts).

   Sin «Editar» la pantalla es para leer. Editan los dueños y quien edita
   Ajustes (la base lo cuida: wiki_edita()).
   ================================================================== */

type Destino = { id: string; antes: boolean } | { grupo: string; seccionId: string };

export function Wiki() {
  const d = useWiki();
  const { acceso } = useAcceso();
  const sesion = useSesion();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const quien = sesion.email ?? "";
  const puedeEditar = d.local || puedeEditarWiki(acceso);

  /* El documento abierto viaja en el link (?doc=), para poder pasarlo por chat. */
  const docDelLink = params.get("doc");
  const driveDelLink = params.get("drive");
  const [abiertoId, setAbiertoId] = useState<string | null>(docDelLink);
  const [pedido, setPedido] = useState<string | null>(docDelLink);
  if (docDelLink !== pedido) { setPedido(docDelLink); if (docDelLink) setAbiertoId(docDelLink); }

  /* La carpeta abierta también viaja en el link (?carpeta=<sección>|<carpeta>): «volver» a una carpeta es un link más. */
  const carpetaDelLink = params.get("carpeta");
  const [vista, setVista] = useState<"doc" | "carpeta" | "agregar" | "drive" | "notion">(driveDelLink ? "drive" : carpetaDelLink ? "carpeta" : "doc");
  const [carpetaPedida, setCarpetaPedida] = useState<string | null>(carpetaDelLink);
  if (carpetaDelLink !== carpetaPedida) { setCarpetaPedida(carpetaDelLink); if (carpetaDelLink) setVista("carpeta"); }
  const [agregarEn, setAgregarEn] = useState<string | null>(null);
  const [modoEditar, setModoEditar] = useState(false);
  const [q, setQ] = useState("");
  /* «Limpiar la búsqueda» vacía el campo armándolo de nuevo: el buscador es dueño de lo que se escribe. */
  const [vueltaBuscador, setVueltaBuscador] = useState(0);
  const limpiarBusqueda = () => { setQ(""); setVueltaBuscador((v) => v + 1); };
  const [plegado, setPlegado] = useState<Record<string, boolean>>({});
  const [renombrando, setRenombrando] = useState<{ id: string; titulo: string } | null>(null);
  const [aBorrar, setABorrar] = useState<DocumentoWiki | null>(null);
  const [arrastrando, setArrastrando] = useState<string | null>(null);
  const [soltarEn, setSoltarEn] = useState<Destino | null>(null);
  const [railAbierto, setRailAbierto] = useState(true);

  /* Al volver de Google (?drive=conectado), se avisa y se limpia el link. */
  useEffect(() => {
    if (!driveDelLink) return;
    const texto: Record<string, string> = {
      conectado: "Drive conectado. Ahora elegí qué carpetas seguir.",
      cancelado: "No se conectó el Drive: se canceló en Google.",
      "otra-cuenta": "No se cambió nada: elegiste otra cuenta de Google. Tiene que ser la misma que ya estaba conectada.",
      "permiso-incompleto": "No se cambió nada: faltó tildar algún permiso en Google. Probá de nuevo y aceptá todos.",
      "sin-permiso-largo": "Google no dio el permiso permanente. Probá de nuevo y aceptá todo.",
      "respaldo-conectado": "Listo: la copia semanal del Drive ya tiene su permiso de sólo lectura.",
      "respaldo-con-edicion": "Google mandó el permiso con edición incluida y la copia sólo acepta lectura: no se guardó. Probá de nuevo.",
    };
    toast(texto[driveDelLink] ?? `No se pudo conectar el Drive (${driveDelLink}).`, driveDelLink === "conectado" || driveDelLink === "respaldo-conectado" ? "ok" : "err");
    const u = new URLSearchParams(params.toString());
    u.delete("drive");
    router.replace(`/documentacion${u.toString() ? `?${u}` : ""}`);
  }, [driveDelLink, params, router, toast]);

  const ordenados = useMemo(() => ordenarDocumentos(d.documentos), [d.documentos]);
  const seccionDe = useCallback((id: string | null | undefined) => d.secciones.find((s) => s.id === id) ?? null, [d.secciones]);

  /* ---------- Buscar: por nombre (al instante) y adentro (en la base) ---------- */
  const limpio = plano(q.trim());
  const textoDe = useMemo(() => new Map(ordenados.map((x) => [x.id, plano(`${x.titulo}\n${x.grupo ?? ""}\n${x.archivoNombre ?? ""}`)])), [ordenados]);
  const porNombre = useMemo(
    () => (limpio ? ordenados.filter((x) => textoDe.get(x.id)!.includes(limpio)) : ordenados),
    [ordenados, limpio, textoDe],
  );
  const [adentro, setAdentro] = useState<{ q: string; resultados: Resultado[]; error: string | null; buscando: boolean }>({ q: "", resultados: [], error: null, buscando: false });
  useEffect(() => {
    const t = q.trim();
    if (t.length < 3) return;
    let vivo = true;
    const espera = setTimeout(() => {
      setAdentro((a) => ({ ...a, buscando: true }));
      buscarAdentro(t, d.documentos)
        .then((resultados) => { if (vivo) setAdentro({ q: t, resultados, error: null, buscando: false }); })
        .catch((e: unknown) => { if (vivo) setAdentro({ q: t, resultados: [], error: e instanceof Error ? e.message : String(e), buscando: false }); });
    }, 300);
    return () => { vivo = false; clearTimeout(espera); };
  }, [q, d.documentos]);
  const buscandoAdentro = q.trim().length >= 3;
  const resultadosAdentro = buscandoAdentro && adentro.q === q.trim()
    ? adentro.resultados.map((r) => ({ r, doc: d.documentos.find((x) => x.id === r.id) })).filter((x) => x.doc)
    : [];

  const porSeccion = useMemo(() => {
    const m = new Map<string, DocumentoWiki[]>();
    for (const x of porNombre) { const l = m.get(x.seccionId); if (l) l.push(x); else m.set(x.seccionId, [x]); }
    return m;
  }, [porNombre]);

  /* Lo primero que se abre: el primer documento publicado, en el orden del índice. */
  const primero = useMemo(() => {
    const enOrden = d.secciones.flatMap((s) => ordenados.filter((x) => x.seccionId === s.id));
    return enOrden.find((x) => x.estado === "publicado" && !x.quitadoDelDrive) ?? enOrden[0] ?? null;
  }, [d.secciones, ordenados]);
  const abierto = useMemo(() => d.documentos.find((x) => x.id === abiertoId) ?? null, [d.documentos, abiertoId]);
  const noEncontrado = !!docDelLink && abiertoId === docDelLink && !abierto && !d.cargando && !d.error;
  const mostrado = abierto ?? primero;

  const abrir = useCallback((id: string) => {
    setAbiertoId(id);
    setVista("doc");
    const u = new URLSearchParams(params.toString());
    u.set("doc", id);
    u.delete("carpeta");
    router.replace(`/documentacion?${u}`, { scroll: false });
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 860px)").matches) setRailAbierto(false);
  }, [params, router]);

  /* ---------- Las carpetas: un árbol por sección, como en el Drive ---------- */
  const arboles = useMemo(() => new Map([...porSeccion].map(([sid, docs]) => [sid, arbolDe(docs)])), [porSeccion]);
  /* La carpeta abierta se busca en el índice entero: buscar algo achica el índice, no lo que se está mirando. */
  const arbolesTodos = useMemo(() => {
    const m = new Map<string, DocumentoWiki[]>();
    for (const x of ordenados) { const l = m.get(x.seccionId); if (l) l.push(x); else m.set(x.seccionId, [x]); }
    return new Map([...m].map(([sid, docs]) => [sid, arbolDe(docs)]));
  }, [ordenados]);
  /* Las carpetas donde está lo que se ve (el documento o la carpeta abierta): se abren solas en el índice. */
  const [seccionCarpeta, claveCarpeta] = (carpetaDelLink ?? "").split("|");
  const carpetaAbierta = useMemo(() => {
    if (vista !== "carpeta" || !seccionCarpeta) return null;
    const arbol = arbolesTodos.get(seccionCarpeta);
    return arbol ? buscarNodo(arbol, claveCarpeta ?? "") : null;
  }, [vista, seccionCarpeta, claveCarpeta, arbolesTodos]);
  const caminoAbierto = useMemo(() => {
    if (vista === "carpeta") return carpetaAbierta ? { seccionId: seccionCarpeta, claves: new Set(carpetaAbierta.camino.map((p) => p.clave)) } : null;
    return mostrado ? { seccionId: mostrado.seccionId, claves: new Set(caminoDelDoc(mostrado).map((p) => p.clave)) } : null;
  }, [vista, carpetaAbierta, seccionCarpeta, mostrado]);

  /* Al abrir un documento por link o desde la búsqueda, el índice baja hasta él (ya con sus carpetas abiertas). */
  const mostradoId = vista === "doc" ? mostrado?.id ?? null : null;
  useEffect(() => {
    if (!mostradoId) return;
    const t = requestAnimationFrame(() => document.querySelector(".wiki-rail__lista .wiki-doc.is-activo")?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(t);
  }, [mostradoId]);

  const abrirCarpeta = useCallback((seccionId: string, clave: string) => {
    setVista("carpeta");
    const u = new URLSearchParams(params.toString());
    u.set("carpeta", `${seccionId}|${clave}`);
    router.replace(`/documentacion?${u}`, { scroll: false });
    /* Que se vea en el índice: se abren todas las de arriba (aunque las hayan cerrado a mano) y se lleva hasta ahí. */
    const arbol = arbolesTodos.get(seccionId);
    const nodo = arbol ? buscarNodo(arbol, clave) : null;
    if (nodo) setPlegado((p) => ({ ...p, ...Object.fromEntries(nodo.camino.map((x) => [`${seccionId}|${x.clave}`, true])) }));
    requestAnimationFrame(() => document.querySelector(`[data-carpeta="${CSS.escape(`${seccionId}|${clave}`)}"]`)?.scrollIntoView({ block: "nearest" }));
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 860px)").matches) setRailAbierto(false);
  }, [params, router, arbolesTodos]);

  const alGuardar = useCallback((doc: DocumentoWiki) => {
    d.setDocumentos((prev) => (prev.some((x) => x.id === doc.id) ? prev.map((x) => (x.id === doc.id ? doc : x)) : [...prev, doc]));
  }, [d]);

  /* ---------- Mover (arrastrar) ---------- */
  const mover = useCallback(async (id: string, destino: Destino) => {
    const doc = ordenados.find((x) => x.id === id);
    if (!doc) return;
    const resto = ordenados.filter((x) => x.seccionId === doc.seccionId && x.id !== id);
    let ins: number; let grupo: string | null;
    if ("grupo" in destino) {
      grupo = destino.grupo;
      const ult = resto.map((x) => x.grupo).lastIndexOf(grupo);
      ins = ult === -1 ? resto.length : ult + 1;
    } else {
      const k = resto.findIndex((x) => x.id === destino.id);
      if (k === -1) return;
      grupo = resto[k].grupo;
      ins = destino.antes ? k : k + 1;
    }
    const prev = resto[ins - 1]; const next = resto[ins];
    const cambios = new Map<string, { orden: number; grupo?: string | null }>();
    if (prev && next && next.orden - prev.orden < 2) {
      [...resto.slice(0, ins), doc, ...resto.slice(ins)].forEach((x, i) => {
        const o = (i + 1) * 10;
        if (x.id === id) cambios.set(id, { orden: o, grupo });
        else if (x.orden !== o) cambios.set(x.id, { orden: o });
      });
    } else {
      const o = prev && next ? Math.floor((prev.orden + next.orden) / 2) : prev ? prev.orden + 10 : next ? next.orden - 10 : 10;
      cambios.set(id, { orden: o, grupo });
    }
    const antes = d.documentos;
    d.setDocumentos((ds) => ds.map((x) => { const c = cambios.get(x.id); return c ? { ...x, ...c } : x; }));
    try {
      await Promise.all([...cambios].map(([cid, c]) => { const x = antes.find((y) => y.id === cid)!; return guardarDocumento(x, c, quien); }));
    } catch (e) {
      d.setDocumentos(() => antes);
      toast(`No se movió: ${e instanceof Error ? e.message : "no se pudo guardar."}`, "err");
    }
  }, [d, ordenados, quien, toast]);

  const soltar = (e: React.DragEvent) => {
    e.preventDefault();
    const id = arrastrando; const destino = soltarEn;
    setArrastrando(null); setSoltarEn(null);
    if (id && destino && !("id" in destino && destino.id === id)) void mover(id, destino);
  };
  const mismaSeccion = (seccionId: string) => !!arrastrando && d.documentos.find((x) => x.id === arrastrando)?.seccionId === seccionId;

  const guardarNombre = async () => {
    const r = renombrando;
    if (!r) return;
    setRenombrando(null);
    const doc = d.documentos.find((x) => x.id === r.id);
    const nuevo = r.titulo.trim();
    if (!doc || !nuevo || nuevo === doc.titulo) return;
    d.setDocumentos((ds) => ds.map((x) => (x.id === doc.id ? { ...x, titulo: nuevo } : x)));
    try { alGuardar(await guardarDocumento(doc, { titulo: nuevo }, quien)); }
    catch (e) {
      d.setDocumentos((ds) => ds.map((x) => (x.id === doc.id ? { ...x, titulo: doc.titulo } : x)));
      toast(`No se cambió el nombre: ${e instanceof Error ? e.message : ""}`, "err");
    }
  };

  /* ---------- Una fila del índice ---------- */
  const filaDoc = (x: DocumentoWiki, editable: boolean) => {
    const activo = vista === "doc" && x.id === mostrado?.id;
    const marca = soltarEn && "id" in soltarEn && soltarEn.id === x.id && arrastrando !== x.id ? soltarEn : null;
    if (renombrando?.id === x.id) {
      return (
        <div key={x.id} className="wiki-fila wiki-fila--editando">
          <Input
            autoFocus aria-label="Nombre del documento" value={renombrando.titulo} maxLength={200}
            onChange={(e) => { const v = e.currentTarget.value; setRenombrando((r) => (r ? { ...r, titulo: v } : r)); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); void guardarNombre(); }
              if (e.key === "Escape") { e.preventDefault(); setRenombrando(null); }
            }}
            onBlur={() => void guardarNombre()}
          />
        </div>
      );
    }
    /* Lo que viene del Drive no se arrastra: la carpeta la manda el Drive y la próxima pasada lo devolvería. */
    const arrastrable = editable && !renombrando && !x.carpetaId;
    return (
      <div key={x.id} className="wiki-fila">
        <button
          type="button"
          className={`wiki-doc${activo ? " is-activo" : ""}${arrastrando === x.id ? " is-arrastrando" : ""}${marca ? (marca.antes ? " cae-arriba" : " cae-abajo") : ""}`}
          aria-current={activo ? "page" : undefined}
          onClick={() => abrir(x.id)}
          title={x.titulo}
          draggable={arrastrable}
          onDragStart={arrastrable ? (e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", x.id); setArrastrando(x.id); } : undefined}
          onDragEnd={() => { setArrastrando(null); setSoltarEn(null); }}
          onDragOver={(e) => {
            if (!mismaSeccion(x.seccionId)) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            const antes = e.clientY < r.top + r.height / 2;
            if (!marca || marca.antes !== antes) setSoltarEn({ id: x.id, antes });
          }}
          onDrop={soltar}
        >
          <span className="wiki-doc__ico" aria-hidden>{x.archivoPath ? <FileText size={14} /> : x.notionId ? <NotebookText size={14} /> : <Link2 size={14} />}</span>
          <span className="wiki-doc__titulo">{x.titulo}</span>
          {/* Una sola etiqueta, la que más importa: con dos, el nombre no entra. */}
          {x.quitadoDelDrive ? (x.notionId
            ? <span className="wiki-chip wiki-chip--alerta" title="Ya no está en el BOS de Notion">Fuera de Notion</span>
            : <span className="wiki-chip wiki-chip--alerta" title="Ya no está en la carpeta del Drive">Fuera del Drive</span>)
            : x.estado === "borrador" && <span className="wiki-chip">Borrador</span>}
        </button>
        {editable && (
          <>
            <button type="button" className="wiki-accion" title="Cambiar el nombre" aria-label={`Cambiar el nombre de ${x.titulo}`}
              onClick={() => setRenombrando({ id: x.id, titulo: x.titulo })}><Pencil size={13} /></button>
            <button type="button" className="wiki-accion wiki-accion--peligro" title="Quitar de la documentación" aria-label={`Quitar ${x.titulo}`}
              onClick={() => setABorrar(x)}><X size={14} /></button>
          </>
        )}
      </div>
    );
  };

  const filtrando = !!q.trim();

  /* Lo de adentro de una carpeta, como en el Drive: primero las carpetas y después los documentos. Sólo se dibuja lo
     abierto (con todo el Drive son ~900 carpetas y 3000 documentos). */
  const contenidoCarpeta = (seccionId: string, nodo: NodoCarpeta<DocumentoWiki>, editable: boolean): React.ReactNode => (
    <>
      {nodo.hijas.map((h) => {
        const clave = `${seccionId}|${h.clave}`;
        const enCamino = caminoAbierto?.seccionId === seccionId && caminoAbierto.claves.has(h.clave);
        const esLaAbierta = vista === "carpeta" && carpetaAbierta?.clave === h.clave && seccionCarpeta === seccionId;
        const abiertoG = filtrando || (plegado[clave] ?? enCamino);
        const cae = soltarEn && "grupo" in soltarEn && soltarEn.grupo === h.grupo && soltarEn.seccionId === seccionId;
        return (
          <div key={h.clave} className="wiki-nodo">
            <div className={`wiki-grupo${enCamino && vista === "doc" ? " is-activo" : ""}${esLaAbierta ? " is-abierta" : ""}${cae ? " cae" : ""}`} data-carpeta={clave}
              onDragOver={(e) => { if (!mismaSeccion(seccionId)) return; e.preventDefault(); if (!cae) setSoltarEn({ grupo: h.grupo, seccionId }); }}
              onDrop={soltar}>
              <button type="button" className="wiki-grupo__plegar" aria-expanded={abiertoG}
                aria-label={abiertoG ? `Cerrar la carpeta ${h.nombre}` : `Abrir la carpeta ${h.nombre}`}
                onClick={() => setPlegado((p) => ({ ...p, [clave]: !abiertoG }))}>
                <ChevronRight size={13} className={`wiki-grupo__flecha${abiertoG ? " is-abierta" : ""}`} aria-hidden />
              </button>
              <button type="button" className="wiki-grupo__ir" title={h.camino.map((x) => x.nombre).join(" › ")} aria-current={esLaAbierta ? "page" : undefined}
                onClick={() => { abrirCarpeta(seccionId, h.clave); if (!abiertoG) setPlegado((p) => ({ ...p, [clave]: true })); }}>
                {abiertoG ? <FolderOpen size={14} className="wiki-grupo__ico" aria-hidden /> : <Folder size={14} className="wiki-grupo__ico" aria-hidden />}
                <span className="wiki-grupo__nombre">{h.nombre}</span>
                <span className="wiki-grupo__n">{h.total.toLocaleString("es-AR")}</span>
              </button>
            </div>
            {abiertoG && <div className="wiki-grupo__docs">{contenidoCarpeta(seccionId, h, editable)}</div>}
          </div>
        );
      })}
      {nodo.docs.map((x) => filaDoc(x, editable))}
    </>
  );
  const seccionesConResultado = d.secciones.filter((s) => (porSeccion.get(s.id) ?? []).length > 0).length;

  return (
    <div className={`wiki${railAbierto ? "" : " wiki--rail-cerrado"}`}>
      <Confirmar
        abierto={!!aBorrar}
        onCerrar={() => setABorrar(null)}
        titulo={aBorrar ? `¿Quitar «${aBorrar.titulo}» de la documentación?` : ""}
        texto={aBorrar?.archivoPath
          ? "Se borra también el PDF guardado acá. Deja de estar en el índice para todo el equipo y no se puede deshacer."
          : aBorrar?.notionId
            ? "Se quita del índice. La página de Notion no se toca. Ojo: si sigue en el BOS, vuelve a aparecer en la próxima actualización; para sacarla para siempre, sacala de Notion."
          : aBorrar?.carpetaId
            ? "Se quita del índice. El documento original no se toca. Ojo: si sigue en una carpeta del Drive que se sigue, vuelve a aparecer en la próxima actualización."
            : "Se quita del índice para todo el equipo. El documento original no se toca: sigue donde esté."}
        confirmarTexto="Quitar"
        onConfirmar={() => {
          const x = aBorrar;
          if (!x) return;
          void borrarDocumento(x)
            .then(() => { d.setDocumentos((prev) => prev.filter((y) => y.id !== x.id)); if (abiertoId === x.id) setAbiertoId(null); toast("Quitado de la documentación."); })
            .catch((e: unknown) => toast(e instanceof Error ? e.message : "No se quitó.", "err"));
        }}
      />

      <aside className="wiki-rail" aria-label="Índice de la documentación">
        <div className="wiki-rail__cabeza">
          <span className="wiki-rail__logo" aria-hidden><BookOpen size={16} /></span>
          <h2 className="wiki-rail__titulo">Documentación</h2>
          {puedeEditar && (
            <button type="button" className={`wiki-link${modoEditar ? " is-on" : ""}`} aria-pressed={modoEditar}
              onClick={() => { setModoEditar((v) => !v); setRenombrando(null); if (vista === "agregar") setVista("doc"); }}>
              {modoEditar ? "Listo" : "Editar"}
            </button>
          )}
          <button type="button" className="wiki-link wiki-rail__plegar" onClick={() => setRailAbierto((v) => !v)} aria-expanded={railAbierto}>
            {railAbierto ? "Ocultar" : "Índice"}
          </button>
        </div>

        <div className="wiki-rail__buscar">
          <Buscador key={vueltaBuscador} inicial={q} onCambio={setQ} />
        </div>

        {modoEditar && puedeEditar && (
          <div className="wiki-rail__drive">
            <Button sm variante="secondary" icono={<HardDrive size={14} />} onClick={() => setVista("drive")}>Drive de la empresa</Button>
            <Button sm variante="secondary" icono={<NotebookText size={14} />} onClick={() => setVista("notion")}>Notion del BOS</Button>
          </div>
        )}

        <nav className="wiki-rail__lista">
          {d.cargando && <p className="wiki-nota">Cargando…</p>}
          {!d.cargando && d.error && <p className="wiki-nota wiki-nota--error" role="alert">No se pudo cargar: {d.error}</p>}

          {!d.cargando && !d.error && filtrando && <p className="wiki-seccion__nombre wiki-seccion__nombre--suelto">Por nombre</p>}

          {!d.cargando && !d.error && d.secciones.map((s) => {
            const suyos = porSeccion.get(s.id) ?? [];
            /* Una sección vacía sólo la ve quien puede llenarla: al resto no le dice nada. */
            if ((filtrando || !puedeEditar) && suyos.length === 0) return null;
            const editable = modoEditar && puedeEditar && !filtrando;
            const arbol = arboles.get(s.id);
            return (
              <div key={s.id} className="wiki-seccion">
                <p className="wiki-seccion__nombre">
                  {s.nombre}
                  {s.areas && s.areas.length > 0 && <span title="Sólo la ven las áreas que la tienen" className="wiki-seccion__candado"><Lock size={11} /></span>}
                </p>
                {suyos.length === 0 && <p className="wiki-nota">{puedeEditar ? "Todavía vacía." : "Todavía no hay nada acá."}</p>}
                {arbol && contenidoCarpeta(s.id, arbol, editable)}
                {editable && (
                  <button type="button" className={`wiki-agregar${vista === "agregar" && agregarEn === s.id ? " is-activo" : ""}`}
                    onClick={() => { setAgregarEn(s.id); setVista("agregar"); }}>
                    <Plus size={13} aria-hidden /> Agregar documento
                  </button>
                )}
              </div>
            );
          })}

          {!d.cargando && !d.error && filtrando && seccionesConResultado === 0 && (
            <div className="wiki-vacio-filtro">
              <p className="t-sm">Ningún nombre coincide con «{q.trim()}».</p>
              <Button sm variante="ghost" onClick={limpiarBusqueda}>Limpiar la búsqueda</Button>
            </div>
          )}
          {/* Adentro de los documentos: lo que dice el texto, con el pedazo donde aparece. */}
          {!d.cargando && !d.error && buscandoAdentro && (
            <div className="wiki-seccion">
              <p className="wiki-seccion__nombre">Lo dicen adentro</p>
              {adentro.buscando && adentro.q !== q.trim() && <p className="wiki-nota">Buscando…</p>}
              {adentro.error && <p className="wiki-nota wiki-nota--error">{adentro.error}</p>}
              {!adentro.buscando && adentro.q === q.trim() && !adentro.error && resultadosAdentro.length === 0 && (
                <p className="wiki-nota">{d.local ? "En la app local se busca sólo por nombre." : "Ningún documento lo dice (de los que ya tienen su texto)."}</p>
              )}
              {resultadosAdentro.map(({ r, doc }) => (
                <button key={r.id} type="button" className={`wiki-resultado${vista === "doc" && mostrado?.id === r.id ? " is-activo" : ""}`} onClick={() => abrir(r.id)}>
                  <span className="wiki-resultado__titulo">{doc!.titulo}</span>
                  <span className="wiki-resultado__donde">{[seccionDe(doc!.seccionId)?.nombre ?? "", ...caminoDelDoc(doc!).map((p) => p.nombre)].filter(Boolean).join(" › ")}</span>
                  {r.fragmento && r.fragmento !== doc!.titulo && (
                    <span className="wiki-resultado__fragmento">
                      {trozosResaltados(r.fragmento).map((t, i) => (t.marcado ? <mark key={i}>{t.texto}</mark> : <React.Fragment key={i}>{t.texto}</React.Fragment>))}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {!d.cargando && !d.error && d.secciones.length === 0 && <p className="wiki-nota">Todavía no hay secciones.</p>}
          {d.truncado && <p className="wiki-nota">Se muestran los primeros 20.000 documentos.</p>}
        </nav>
      </aside>

      <section className="wiki-main" aria-live="polite">
        {vista === "agregar" && agregarEn ? (
          <FormNuevo
            key={agregarEn}
            seccion={seccionDe(agregarEn)}
            docsSeccion={ordenados.filter((x) => x.seccionId === agregarEn)}
            quien={quien}
            onListo={(doc) => { alGuardar(doc); abrir(doc.id); toast("Documento agregado."); }}
            onCancelar={() => setVista("doc")}
          />
        ) : vista === "drive" && puedeEditar ? (
          <PanelDrive local={d.local} secciones={d.secciones} quien={quien} onCerrar={() => setVista("doc")} onCambio={d.releer} />
        ) : vista === "notion" && puedeEditar ? (
          <PanelNotion local={d.local} quien={quien} onCerrar={() => setVista("doc")} onCambio={d.releer} />
        ) : vista === "carpeta" ? (
          carpetaAbierta ? (
            <VistaCarpeta
              seccion={seccionDe(seccionCarpeta)} seccionId={seccionCarpeta} nodo={carpetaAbierta}
              onAbrirCarpeta={abrirCarpeta} onAbrirDoc={abrir}
            />
          ) : (
            <div className="wiki-aviso" role="status">
              <AlertTriangle size={15} aria-hidden /> {d.cargando ? "Cargando…" : "No encontré esa carpeta. Puede que no tengas acceso a su sección o que ya no esté en el Drive."}
            </div>
          )
        ) : (
          <>
            {noEncontrado && (
              <div className="wiki-aviso" role="status">
                <AlertTriangle size={15} aria-hidden /> No encontré ese documento. Puede que no tengas acceso a su sección o que lo hayan quitado.
              </div>
            )}
            {mostrado ? (
              <Visor
                key={mostrado.id}
                doc={mostrado}
                seccion={seccionDe(mostrado.seccionId)}
                editable={modoEditar && puedeEditar}
                quien={quien}
                onGuardado={alGuardar}
                onBorrar={() => setABorrar(mostrado)}
                onAbrirDoc={abrir}
                onAbrirCarpeta={abrirCarpeta}
              />
            ) : (
              <SinDocumentos cargando={d.cargando} error={!!d.error} puedeEditar={puedeEditar} onEditar={() => setModoEditar(true)} />
            )}
          </>
        )}
      </section>
    </div>
  );
}

/* ---------- Las migas: dónde está, carpeta por carpeta, y cada una lleva ahí ----------
   «Antes de tocar cualquier documento, tener dónde va, todas las carpetas, y poder ir para atrás». */
function Migas({ seccion, seccionId, camino, onAbrirCarpeta, actual }: {
  seccion: SeccionWiki | null; seccionId: string; camino: PasoClave[];
  onAbrirCarpeta: (seccionId: string, clave: string) => void;
  /** La carpeta que se está mirando: va al final, sin link. */
  actual?: string;
}) {
  const pasos = actual ? camino.slice(0, -1) : camino;
  return (
    <nav className="wiki-migas" aria-label="Dónde está">
      <button type="button" className="wiki-migas__paso" onClick={() => onAbrirCarpeta(seccionId, "")}>{seccion?.nombre ?? "Sin sección"}</button>
      {pasos.map((p) => (
        <React.Fragment key={p.clave}>
          <ChevronRight size={12} className="wiki-migas__sep" aria-hidden />
          <button type="button" className="wiki-migas__paso" title={p.nombre} onClick={() => onAbrirCarpeta(seccionId, p.clave)}>{p.nombre}</button>
        </React.Fragment>
      ))}
      {actual && (
        <>
          <ChevronRight size={12} className="wiki-migas__sep" aria-hidden />
          <span className="wiki-migas__paso wiki-migas__paso--actual" aria-current="page" title={actual}>{actual}</span>
        </>
      )}
    </nav>
  );
}

/* ---------- Una carpeta abierta: lo que tiene adentro, como en el Drive ---------- */
function VistaCarpeta({ seccion, seccionId, nodo, onAbrirCarpeta, onAbrirDoc }: {
  seccion: SeccionWiki | null; seccionId: string; nodo: NodoCarpeta<DocumentoWiki>;
  onAbrirCarpeta: (seccionId: string, clave: string) => void; onAbrirDoc: (id: string) => void;
}) {
  const esSeccion = nodo.clave === "";
  const nombre = esSeccion ? seccion?.nombre ?? "Sin sección" : nodo.nombre;
  const cuenta = [
    nodo.hijas.length ? `${nodo.hijas.length.toLocaleString("es-AR")} ${nodo.hijas.length === 1 ? "carpeta" : "carpetas"}` : "",
    nodo.docs.length ? `${nodo.docs.length.toLocaleString("es-AR")} ${nodo.docs.length === 1 ? "documento" : "documentos"}` : "",
  ].filter(Boolean).join(" · ");
  return (
    <div className="wiki-carpeta-vista">
      <header className="wiki-visor__cabeza">
        {!esSeccion && <Migas seccion={seccion} seccionId={seccionId} camino={nodo.camino} onAbrirCarpeta={onAbrirCarpeta} actual={nodo.nombre} />}
        <div className="wiki-visor__datos">
          <h1 className="wiki-visor__titulo" title={nombre}>{nombre}</h1>
          <p className="wiki-visor__meta">
            {cuenta || "Vacía"}
            {nodo.total > nodo.docs.length && ` · ${nodo.total.toLocaleString("es-AR")} documentos contando las de adentro`}
          </p>
        </div>
      </header>
      <div className="wiki-carpeta-vista__lista">
        {nodo.hijas.map((h) => (
          <button key={h.clave} type="button" className="wiki-item" onClick={() => onAbrirCarpeta(seccionId, h.clave)}>
            <Folder size={16} className="wiki-item__ico wiki-item__ico--carpeta" aria-hidden />
            <span className="wiki-item__nombre">{h.nombre}</span>
            <span className="wiki-item__n">{h.total.toLocaleString("es-AR")} {h.total === 1 ? "documento" : "documentos"}</span>
            <ChevronRight size={14} className="wiki-item__flecha" aria-hidden />
          </button>
        ))}
        {nodo.docs.map((x) => (
          <button key={x.id} type="button" className="wiki-item" onClick={() => onAbrirDoc(x.id)}>
            <span className="wiki-item__ico" aria-hidden>{x.archivoPath ? <FileText size={16} /> : x.notionId ? <NotebookText size={16} /> : <Link2 size={16} />}</span>
            <span className="wiki-item__nombre">{x.titulo}</span>
            {x.quitadoDelDrive && <span className="wiki-chip wiki-chip--alerta">{x.notionId ? "Fuera de Notion" : "Fuera del Drive"}</span>}
            {x.estado === "borrador" && <span className="wiki-chip">Borrador</span>}
          </button>
        ))}
        {!nodo.total && <p className="wiki-nota">Esta carpeta no tiene documentos.</p>}
      </div>
    </div>
  );
}

/* ---------- El buscador ----------
   Con mil documentos, filtrar y redibujar el índice lleva su tiempo (medido: ~1 s por tecla con 1.500, en desarrollo). El campo guarda lo
   que escribís al instante y el índice se actualiza detrás, sin trabar el teclado. */
function Buscador({ inicial, onCambio }: { inicial: string; onCambio: (v: string) => void }) {
  const [texto, setTexto] = useState(inicial);
  return (
    <Input
      icono={<Search size={15} />} value={texto} type="search"
      onChange={(e) => { const v = e.currentTarget.value; setTexto(v); startTransition(() => onCambio(v)); }}
      placeholder="Buscar en los documentos" aria-label="Buscar en la documentación"
    />
  );
}

/* ---------- Sin nada que abrir ---------- */
function SinDocumentos({ cargando, error, puedeEditar, onEditar }: { cargando: boolean; error: boolean; puedeEditar: boolean; onEditar: () => void }) {
  return (
    <div className="wiki-hoja">
      <div className="wiki-hoja__cuerpo">
        <h1 className="wiki-h1">Documentación</h1>
        {cargando && <p className="t-sm t-subtle">Cargando…</p>}
        {!cargando && !error && (
          <div className="wiki-tarjeta">
            <h2 className="wiki-h2">Todavía no hay ningún documento.</h2>
            <p className="t-sm t-muted">
              {puedeEditar
                ? "Tocá «Editar» para conectar el Drive de la empresa y elegir qué carpetas seguir, o para pegar el enlace de un documento."
                : "Cuando los dueños agreguen el primero, va a aparecer acá."}
            </p>
            {puedeEditar && <Button variante="brand" icono={<Pencil size={15} />} onClick={onEditar}>Editar</Button>}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- El visor ---------- */
function Visor({ doc, seccion, editable, quien, onGuardado, onBorrar, onAbrirDoc, onAbrirCarpeta }: {
  doc: DocumentoWiki; seccion: SeccionWiki | null; editable: boolean; quien: string;
  onGuardado: (d: DocumentoWiki) => void; onBorrar: () => void; onAbrirDoc: (id: string) => void;
  onAbrirCarpeta: (seccionId: string, clave: string) => void;
}) {
  const toast = useToast();
  const [editando, setEditando] = useState(false);
  const [urlPdf, setUrlPdf] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!doc.archivoPath) return;
    let vivo = true;
    urlDelPdf(doc.archivoPath).then((u) => { if (vivo) setUrlPdf(u); }).catch(() => { if (vivo) setUrlPdf(null); });
    return () => { vivo = false; };
  }, [doc.archivoPath]);
  const emb = useMemo(() => embebibleDe(doc.enlace), [doc.enlace]);
  /* Un PDF o una imagen subidos a Drive se traen con el Drive de la empresa: el visor de Google le pide a cada persona
     acceso al archivo en su cuenta y, si no lo tiene, muestra un link o «Necesitás acceso». */
  const propio = !doc.archivoPath && !!doc.driveId && !!doc.driveMime && /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(doc.driveMime);
  const [archivo, setArchivo] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!propio) return;
    let vivo = true;
    urlDelArchivo(doc.id).then((u) => { if (vivo) setArchivo({ id: doc.id, url: u }); }).catch(() => { if (vivo) setArchivo({ id: doc.id, url: null }); });
    return () => { vivo = false; };
  }, [propio, doc.id]);
  const urlArchivo = propio && archivo?.id === doc.id ? archivo.url : undefined;
  const href = doc.archivoPath ? urlPdf ?? undefined : doc.enlace ?? undefined;

  /* Un Google Doc o una página de Notion se leen con la cara de la app (los trae la pasada); si todavía no está, se ve el de Google. */
  const deNotion = !!doc.notionId;
  const esDoc = !doc.archivoPath && (deNotion || emb?.tipo === "documento");
  const claveDoc = `${doc.id}|${doc.textoEn ?? ""}|${doc.driveModificado ?? ""}|${doc.notionEditado ?? ""}`;
  const [nativo, setNativo] = useState<{ clave: string; doc: DocNativo | null } | null>(null);
  useEffect(() => {
    if (!esDoc) return;
    let vivo = true;
    contenidoDe(doc).then((x) => { if (vivo) setNativo({ clave: claveDoc, doc: x }); }).catch(() => { if (vivo) setNativo({ clave: claveDoc, doc: null }); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la clave ya junta lo que cambia el contenido
  }, [esDoc, claveDoc]);
  const contenido = esDoc && nativo?.clave === claveDoc ? nativo.doc : undefined;
  const cargandoDoc = esDoc && nativo?.clave !== claveDoc;
  const mostrarNativo = esDoc && contenido;

  const publicar = async () => {
    try { onGuardado(await guardarDocumento(doc, { estado: "publicado" }, quien)); toast("Publicado: ya lo ve el equipo."); }
    catch (e) { toast(e instanceof Error ? e.message : "No se pudo publicar.", "err"); }
  };

  const tipo = doc.archivoPath ? `PDF · ${pesoLegible(doc.archivoTamano)}` : deNotion ? "Notion" : emb?.nombre ?? "Enlace";
  const cambio = doc.notionEditado ?? doc.driveModificado ?? doc.actualizadoEn;
  const dondeCambio = doc.notionEditado ? "cambiado en Notion" : doc.driveModificado ? "cambiado en Drive" : "actualizado";

  return (
    <>
      <header className="wiki-visor__cabeza">
        <Migas seccion={seccion} seccionId={doc.seccionId} camino={caminoDelDoc(doc)} onAbrirCarpeta={onAbrirCarpeta} />
        <div className="wiki-visor__datos">
          <h1 className="wiki-visor__titulo" title={doc.titulo}>{doc.titulo}</h1>
          <p className="wiki-visor__meta">
            {tipo}{` · ${dondeCambio} ${relativo(cambio)}`}
            {doc.carpetaId && " · se sigue desde el Drive"}
            {deNotion && " · se sigue desde el BOS"}
            {doc.estado === "borrador" && " · borrador: sólo lo ven quienes editan"}
          </p>
        </div>
        <div className="wiki-visor__acciones">
          {doc.quitadoDelDrive && <Badge variante="warning" icono={<CloudOff size={13} />}>{deNotion ? "Ya no está en Notion" : "Ya no está en el Drive"}</Badge>}
          {deNotion && doc.enlace && (
            <a className="hk-btn hk-btn--secondary hk-btn--sm" href={doc.enlace} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} aria-hidden /> Abrir en Notion
            </a>
          )}
          {!deNotion && href && (doc.archivoPath || emb?.embed) && (
            <a className="hk-btn hk-btn--secondary hk-btn--sm" href={href} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} aria-hidden /> {doc.archivoPath ? "Abrir en otra pestaña" : "Abrir en Google"}
            </a>
          )}
          {editable && <Button sm variante="ghost" icono={<Pencil size={14} />} onClick={() => setEditando((v) => !v)}>{editando ? "Cerrar" : "Editar"}</Button>}
          {editable && doc.estado !== "publicado" && <Button sm variante="brand" onClick={() => void publicar()}>Publicar</Button>}
        </div>
      </header>

      {/* 11/12: por qué la búsqueda no mira adentro de este documento (antes sólo lo sabía la base). */}
      {doc.textoError && !cargandoDoc && (
        <div className="wiki-aviso" role="note">
          <AlertTriangle size={15} aria-hidden />
          <span>{doc.textoError === AVISO_VACIO ? AVISO_VACIO.replace("Está vacío", "Este documento está vacío") : `La búsqueda no mira adentro de este documento. ${doc.textoError}`}</span>
        </div>
      )}
      {editando && editable && deNotion && (
        <div className="wiki-editar">
          <p className="t-sm t-muted wiki-editar__campo--ancho">El nombre, la sección y el estado salen de Notion: se cambian ahí y llegan solos en la próxima actualización.</p>
          <div className="wiki-editar__botones"><Button sm variante="ghost" icono={<Trash2 size={14} />} onClick={onBorrar}>Quitar</Button></div>
        </div>
      )}
      {editando && editable && !deNotion && <PanelEditar doc={doc} quien={quien} onGuardado={(x) => { onGuardado(x); setEditando(false); }} onBorrar={onBorrar} />}

      <div className="wiki-visor__marco">
        {cargandoDoc ? (
          <div className="wiki-lectura-cargando" aria-label="Abriendo el documento" role="status"><span /><span /><span /><span /><span /><span /></div>
        ) : mostrarNativo ? (
          <DocumentoNativo doc={contenido} origen={deNotion ? "Notion" : "Google Docs"} onAbrirDoc={onAbrirDoc} />
        ) : deNotion ? (
          <div className="wiki-hoja__cuerpo">
            <h2 className="wiki-h2">Todavía no se trajo de Notion.</h2>
            <p className="t-sm t-muted">La próxima actualización (cada 15 minutos) lo trae para leerlo acá con la cara de la app. Mientras tanto se puede abrir en Notion, arriba a la derecha.</p>
          </div>
        ) : doc.archivoPath ? (
          urlPdf === undefined ? <p className="wiki-nota wiki-nota--centro">Abriendo el PDF…</p>
            : urlPdf === null ? (
              <div className="wiki-hoja__cuerpo">
                <h2 className="wiki-h2">No se pudo abrir el PDF.</h2>
                <p className="t-sm t-muted">Puede ser la conexión, o que ya no tengas acceso a esta sección. El archivo sigue guardado.</p>
              </div>
            ) : <iframe src={urlPdf} title={doc.titulo} className="wiki-iframe" />
        ) : propio && urlArchivo !== null ? (
          urlArchivo === undefined ? <div className="wiki-lectura-cargando" aria-label="Abriendo el archivo" role="status"><span /><span /><span /><span /><span /><span /></div>
            : doc.driveMime?.startsWith("image/") ? <div className="wiki-imagen"><img src={urlArchivo} alt={doc.titulo} /></div>
            : <iframe src={urlArchivo} title={doc.titulo} className="wiki-iframe" />
        ) : emb?.embed ? (
          <>
            {/* Sin `sandbox`: Google no se dibuja en un marco restringido, y lo hace en silencio (medido en Blue OS). */}
            <iframe
              src={emb.embed} title={doc.titulo} className="wiki-iframe"
              allow="autoplay; fullscreen; clipboard-write" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
            />
            <p className="wiki-visor__pie">
              ¿Ves «Necesitás acceso»? El documento no está compartido con tu cuenta de Google: pedíselo al dueño del documento o abrilo en Google.
            </p>
          </>
        ) : (
          <div className="wiki-hoja__cuerpo">
            <h2 className="wiki-h2">Este documento se abre en otra pestaña.</h2>
            <p className="t-sm t-muted">Su sitio no deja mostrarlo adentro de la app. Los de Google (documentos, hojas, presentaciones y archivos de Drive) y los PDF sí se ven acá.</p>
            {doc.enlace && <p className="wiki-enlace-crudo">{doc.enlace}</p>}
            {doc.enlace && (
              <a className="hk-btn hk-btn--primary" href={doc.enlace} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={15} aria-hidden /> Abrir el documento
              </a>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/* ---------- Editar: el nombre y de dónde sale ---------- */
function PanelEditar({ doc, quien, onGuardado, onBorrar }: { doc: DocumentoWiki; quien: string; onGuardado: (d: DocumentoWiki) => void; onBorrar: () => void }) {
  const toast = useToast();
  const [titulo, setTitulo] = useState(doc.titulo);
  const [enlace, setEnlace] = useState(doc.enlace ?? "");
  const [guardando, setGuardando] = useState(false);
  const [reemplazando, setReemplazando] = useState(false);
  const esEnlace = !doc.archivoPath;
  const enlaceMal = esEnlace && !/^https?:\/\/\S+$/.test(enlace.trim());
  const cambioTitulo = titulo.trim() !== "" && titulo.trim() !== doc.titulo;
  const cambioEnlace = esEnlace && enlace.trim() !== (doc.enlace ?? "");

  const guardar = async () => {
    setGuardando(true);
    try {
      onGuardado(await guardarDocumento(doc, { ...(cambioTitulo ? { titulo: titulo.trim() } : {}), ...(cambioEnlace ? { enlace: enlace.trim() } : {}) }, quien));
      toast("Guardado.");
    } catch (e) { toast(e instanceof Error ? e.message : "No se pudo guardar.", "err"); }
    finally { setGuardando(false); }
  };

  /* Sube el nuevo, apunta el documento al nuevo y recién ahí borra el viejo: si algo falla en el medio, nunca queda apuntando a la nada. */
  const reemplazarPdf = async (file: File) => {
    setReemplazando(true);
    const viejo = doc.archivoPath;
    try {
      const sub = await subirPdf(doc.seccionId, file);
      onGuardado(await guardarDocumento(doc, { enlace: null, archivoPath: sub.path, archivoNombre: sub.nombre, archivoTamano: sub.tamano }, quien));
      if (viejo && viejo !== sub.path) await borrarPdf(viejo);
      toast("PDF reemplazado.");
    } catch (e) { toast(e instanceof Error ? e.message : "No se pudo reemplazar el PDF.", "err"); }
    finally { setReemplazando(false); }
  };

  return (
    <div className="wiki-editar">
      <label className="wiki-editar__campo">
        <span className="hk-label">Cómo se llama en el índice</span>
        <Input value={titulo} onChange={(e) => setTitulo(e.currentTarget.value)} maxLength={200} />
      </label>
      {esEnlace && (
        <label className="wiki-editar__campo wiki-editar__campo--ancho">
          <span className="hk-label">Dirección del documento</span>
          <Input value={enlace} onChange={(e) => setEnlace(e.currentTarget.value)} inputMode="url" error={enlaceMal} />
        </label>
      )}
      <div className="wiki-editar__botones">
        <Button sm variante="brand" cargando={guardando} disabled={enlaceMal || (!cambioTitulo && !cambioEnlace)} onClick={() => void guardar()}>Guardar</Button>
        {doc.archivoPath && (
          <label className="hk-btn hk-btn--secondary hk-btn--sm">
            {reemplazando ? "Subiendo…" : "Reemplazar el PDF"}
            <input type="file" accept="application/pdf" hidden disabled={reemplazando}
              onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) void reemplazarPdf(f); }} />
          </label>
        )}
        <Button sm variante="ghost" icono={<Trash2 size={14} />} onClick={onBorrar}>Quitar</Button>
      </div>
      {enlaceMal && <p className="hk-help hk-help--error">La dirección tiene que empezar con http:// o https://.</p>}
    </div>
  );
}

/* ---------- Agregar: un enlace o un PDF ---------- */
function FormNuevo({ seccion, docsSeccion, quien, onListo, onCancelar }: {
  seccion: SeccionWiki | null; docsSeccion: DocumentoWiki[]; quien: string;
  onListo: (d: DocumentoWiki) => void; onCancelar: () => void;
}) {
  const grupos = useMemo(() => gruposDe(docsSeccion), [docsSeccion]);
  const [grupo, setGrupo] = useState<string | null>(null);
  const [modo, setModo] = useState<"enlace" | "pdf">("enlace");
  const [titulo, setTitulo] = useState("");
  const [enlace, setEnlace] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const urlMal = modo === "enlace" && enlace.trim().length > 0 && !/^https?:\/\/\S+$/.test(enlace.trim());
  const pesaDeMas = !!archivo && archivo.size > MAX_PDF_BYTES;
  const tituloFinal = titulo.trim() || (modo === "pdf" && archivo ? archivo.name.replace(/\.pdf$/i, "") : "");
  const listo = !!seccion && tituloFinal.length > 0 && !urlMal && !pesaDeMas && (modo === "enlace" ? enlace.trim().length > 0 : !!archivo);

  const guardar = async () => {
    if (!seccion || !listo) return;
    setGuardando(true); setError(null);
    const lugar = { grupo, orden: ordenAlFinal(docsSeccion, grupo) };
    try {
      if (modo === "pdf" && archivo) {
        const sub = await subirPdf(seccion.id, archivo);
        try { onListo(await crearDocumento(seccion.id, { titulo: tituloFinal, archivo: sub, ...lugar }, quien)); }
        catch (e) { await borrarPdf(sub.path); throw e; }
      } else {
        onListo(await crearDocumento(seccion.id, { titulo: tituloFinal, enlace: enlace.trim(), ...lugar }, quien));
      }
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo agregar."); }
    finally { setGuardando(false); }
  };

  return (
    <div className="wiki-hoja">
      <div className="wiki-hoja__cuerpo wiki-hoja__cuerpo--form">
        <p className="wiki-visor__donde">{seccion?.nombre ?? "Sin sección"}</p>
        <h1 className="wiki-h1">Agregar un documento</h1>
        <p className="t-sm t-muted">Los documentos no se escriben acá: se enlazan o se suben. Lo que está en Drive se pega como enlace; un PDF suelto se sube.</p>

        {grupos.length > 0 && (
          <div className="wiki-form__bloque">
            <span className="hk-label">Subsección</span>
            <div className="wiki-pastillas">
              <button type="button" className={`wiki-pastilla${grupo === null ? " is-on" : ""}`} onClick={() => setGrupo(null)}>Sin subsección</button>
              {grupos.map((g) => <button key={g} type="button" className={`wiki-pastilla${grupo === g ? " is-on" : ""}`} onClick={() => setGrupo(g)}>{g}</button>)}
            </div>
          </div>
        )}

        <div className="wiki-form__bloque"><div className="wiki-pastillas" role="tablist" aria-label="De dónde sale el documento">
          <button type="button" role="tab" aria-selected={modo === "enlace"} className={`wiki-pastilla${modo === "enlace" ? " is-on" : ""}`} onClick={() => setModo("enlace")}>Pegar un enlace</button>
          <button type="button" role="tab" aria-selected={modo === "pdf"} className={`wiki-pastilla${modo === "pdf" ? " is-on" : ""}`} onClick={() => setModo("pdf")}>Subir un PDF</button>
        </div></div>

        {modo === "enlace" ? (
          <label className="wiki-form__bloque">
            <span className="hk-label">Dirección del documento</span>
            <Input value={enlace} onChange={(e) => setEnlace(e.currentTarget.value)} placeholder="https://docs.google.com/document/d/…" inputMode="url" autoFocus error={urlMal} />
            <span className={`hk-help${urlMal ? " hk-help--error" : ""}`}>{urlMal ? "Tiene que empezar con http:// o https://." : "Los de Google y los de Drive se ven acá adentro. El resto se abre en otra pestaña."}</span>
          </label>
        ) : (
          <div className="wiki-form__bloque">
            <span className="hk-label">El archivo</span>
            <div className="wiki-archivo">
              <label className="hk-btn hk-btn--secondary hk-btn--sm">
                {archivo ? "Elegir otro" : "Elegir un PDF"}
                <input type="file" accept="application/pdf" hidden onChange={(e) => { const f = e.currentTarget.files?.[0] ?? null; e.currentTarget.value = ""; setArchivo(f); }} />
              </label>
              <span className={`t-sm ${archivo ? "" : "t-subtle"}`}>{archivo ? `${archivo.name} · ${pesoLegible(archivo.size)}` : "Todavía no elegiste ninguno."}</span>
            </div>
            <span className={`hk-help${pesaDeMas ? " hk-help--error" : ""}`}>{pesaDeMas ? "Pasa los 100 MB: subilo a Drive y pegá el enlace." : "Sólo PDF, hasta 100 MB. Lo ve quien vea esta sección."}</span>
          </div>
        )}

        <label className="wiki-form__bloque">
          <span className="hk-label">Cómo se llama en el índice{modo === "pdf" && archivo ? " (opcional)" : ""}</span>
          <Input value={titulo} onChange={(e) => setTitulo(e.currentTarget.value)} maxLength={200}
            placeholder={modo === "pdf" && archivo ? archivo.name.replace(/\.pdf$/i, "") : "Oferta vigente: precios y garantía"} />
        </label>

        {error && <p className="hk-help hk-help--error" role="alert">{error}</p>}
        <div className="wiki-form__botones">
          <Button variante="primary" cargando={guardando} disabled={!listo} onClick={() => void guardar()}>Agregar</Button>
          <Button variante="ghost" onClick={onCancelar} disabled={guardando}>Cancelar</Button>
        </div>
      </div>
    </div>
  );
}

/* ---------- El Drive de la empresa ---------- */
/** Cómo salió la última copia: el estado va en el casillero (verde, rojo o gris), con el resumen al pasar el mouse. */
function EstadoCopia({ nombre, copia }: { nombre: string; copia: CopiaSemanal | null }) {
  if (!copia) return <Badge variante="neutral">{nombre}: todavía sin copia</Badge>;
  return (
    <span title={copia.resumen}>
      <Badge variante={copia.ok ? "success" : "danger"}>{nombre}: {copia.ok ? "copiada" : "falló"} {relativo(copia.terminoEn)}</Badge>
    </span>
  );
}

function PanelDrive({ local, secciones, quien, onCerrar, onCambio }: {
  local: boolean; secciones: SeccionWiki[]; quien: string; onCerrar: () => void; onCambio: () => void;
}) {
  const toast = useToast();
  const [estado, setEstado] = useState<EstadoDrive | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const [link, setLink] = useState("");
  const [seccionId, setSeccionId] = useState<string>(secciones[0]?.id ?? "");
  const [ocupado, setOcupado] = useState<null | "conectar" | "agregar" | "actualizar" | "desconectar" | "respaldo">(null);
  const [aQuitar, setAQuitar] = useState<{ id: string; nombre: string } | null>(null);
  const [desconectar, setDesconectar] = useState(false);
  const primera = useRef(true);

  useEffect(() => {
    if (local) return;
    let vivo = true;
    estadoDrive().then((e) => { if (vivo) { setEstado(e); setError(null); } }).catch((e: unknown) => { if (vivo) setError(e instanceof Error ? e.message : String(e)); });
    return () => { vivo = false; };
  }, [local, vuelta]);
  useEffect(() => { if (primera.current && secciones[0] && !seccionId) { primera.current = false; setSeccionId(secciones[0].id); } }, [secciones, seccionId]);

  const resumen = (r: { nuevos: number; renombrados: number; textos: number; quitados: number; errores: string[] }) =>
    [r.nuevos && `${r.nuevos} nuevos`, r.renombrados && `${r.renombrados} renombrados`, r.textos && `${r.textos} textos al día`, r.quitados && `${r.quitados} ya no están`]
      .filter(Boolean).join(" · ") || (r.errores.length ? "" : "Todo estaba al día");

  const correr = async (cual: NonNullable<typeof ocupado>, fn: () => Promise<void>) => {
    setOcupado(cual);
    try { await fn(); } catch (e) { toast(e instanceof Error ? e.message : String(e), "err"); }
    finally { setOcupado(null); setVuelta((v) => v + 1); }
  };

  const nombreSeccion = (id: string) => secciones.find((s) => s.id === id)?.nombre ?? "Sección que ya no está";

  return (
    <div className="wiki-hoja">
      <Confirmar
        abierto={!!aQuitar} onCerrar={() => setAQuitar(null)} confirmarTexto="Dejar de seguir"
        titulo={aQuitar ? `¿Dejar de seguir «${aQuitar.nombre}»?` : ""}
        texto="Los documentos que ya trajo se quedan en la documentación; sólo deja de traer lo nuevo y los cambios de nombre."
        onConfirmar={() => { const c = aQuitar; if (c) void correr("agregar", async () => { await quitarCarpeta(c.id); toast("Ya no se sigue esa carpeta."); }); }}
      />
      <Confirmar
        abierto={desconectar} onCerrar={() => setDesconectar(false)} confirmarTexto="Desconectar"
        titulo="¿Desconectar el Drive?"
        texto="La documentación deja de actualizarse sola y de traer el texto para buscar. Los documentos que ya están se quedan y el visor los sigue mostrando."
        onConfirmar={() => void correr("desconectar", async () => { await desconectarDrive(); toast("Drive desconectado."); })}
      />
      <div className="wiki-hoja__cuerpo wiki-hoja__cuerpo--form">
        <div className="wiki-drive__cabeza">
          <h1 className="wiki-h1">Drive de la empresa</h1>
          <Button sm variante="ghost" icono={<X size={14} />} onClick={onCerrar}>Cerrar</Button>
        </div>
        <p className="t-sm t-muted">
          Se conecta una vez con la cuenta de Google que tiene el Drive de Apicanta (permiso de sólo lectura). Después elegís qué carpetas seguir:
          cada 15 minutos aparece lo nuevo, se actualizan los nombres y se trae el texto para poder buscar adentro de todos los documentos.
        </p>

        {local && <div className="wiki-aviso"><AlertTriangle size={15} aria-hidden /> Esta es la app local, sin base: el Drive se conecta en la app de verdad.</div>}
        {error && <div className="wiki-aviso wiki-aviso--error" role="alert"><AlertTriangle size={15} aria-hidden /> {error}</div>}
        {!local && !estado && !error && <p className="wiki-nota">Mirando la conexión…</p>}

        {estado && (
          <>
            <div className="wiki-tarjeta wiki-drive__conexion">
              <div>
                <h2 className="wiki-h2">{estado.conectado ? "Conectado" : "Sin conectar"}</h2>
                <p className="t-sm t-muted">
                  {!estado.configurado ? "Falta el cliente de Google de la empresa en el proyecto (GOOGLE_EMPRESA_CLIENT_ID y GOOGLE_EMPRESA_CLIENT_SECRET)."
                    : estado.conectado && estado.clienteEmpresa && estado.conectadoCon !== "empresa" ? `Con ${estado.cuenta ?? "una cuenta de Google"}, por el cliente de YouTube (sólo el Drive). Ya está el de la empresa: volvé a conectar con la cuenta de la empresa para sumar Docs, Planillas, Calendario y Gmail.`
                    : estado.conectado && estado.conectadoCon === "empresa" && estado.puedeEditar === false ? `Con ${estado.cuenta ?? "una cuenta de Google"}, sólo para leer. Para que Julieta pueda aplicar los cambios que se aprueban, volvé a conectar y aceptá el permiso de edición.`
                    : estado.conectado && estado.conectadoCon === "empresa" && estado.puedeAgendar === false ? `Con ${estado.cuenta ?? "una cuenta de Google"}. Falta un permiso: el calendario está sólo para leer. Para que Julieta pueda agendar, volvé a conectar con esa misma cuenta y aceptá todo.`
                    : estado.conectado ? `Con ${estado.cuenta ?? "una cuenta de Google"}${estado.conectadoEn ? `, ${relativo(estado.conectadoEn)}` : ""}${estado.conectadoPor ? ` (lo conectó ${estado.conectadoPor})` : ""}.`
                      : "Entrá con la cuenta de Google que tiene las carpetas de la empresa."}
                </p>
              </div>
              {estado.configurado && (estado.conectado ? (
                <div className="wiki-drive__botones">
                  <Button sm variante="secondary" icono={<RefreshCw size={14} />} cargando={ocupado === "actualizar"}
                    onClick={() => void correr("actualizar", async () => { const r = await actualizarDesdeDrive(); toast(r.resultado.errores[0] ?? resumen(r.resultado), r.resultado.errores.length ? "err" : "ok"); onCambio(); })}>
                    Actualizar ahora
                  </Button>
                  {estado.clienteEmpresa && (estado.conectadoCon !== "empresa" || estado.puedeEditar === false || estado.puedeAgendar === false) && (
                    <Button sm variante="brand" icono={<HardDrive size={14} />} cargando={ocupado === "conectar"}
                      onClick={() => void correr("conectar", async () => { const r = await conectarDrive(quien); window.location.href = r.url; })}>
                      {estado.conectadoCon !== "empresa" ? "Conectar con la empresa" : estado.puedeEditar === false ? "Dar permiso para editar" : "Dar permiso para agendar"}
                    </Button>
                  )}
                  <Button sm variante="ghost" onClick={() => setDesconectar(true)} disabled={!!ocupado}>Desconectar</Button>
                </div>
              ) : (
                <Button variante="brand" icono={<HardDrive size={15} />} cargando={ocupado === "conectar"}
                  onClick={() => void correr("conectar", async () => { const r = await conectarDrive(quien); window.location.href = r.url; })}>
                  Conectar el Drive
                </Button>
              ))}
            </div>

            {estado.configurado && estado.clienteEmpresa && estado.respaldo && (
              <div className="wiki-tarjeta wiki-drive__conexion">
                <div>
                  <h2 className="wiki-h2">Copia de seguridad semanal</h2>
                  <p className="t-sm t-muted">
                    Todos los domingos se copian la base y el Drive a un servidor aparte y se prueba restaurarlos. Para el Drive usa un
                    permiso propio que sólo puede leer: con él no se puede cambiar ni borrar nada.
                  </p>
                  <div className="wiki-drive__botones">
                    <EstadoCopia nombre="Base" copia={estado.respaldo.base} />
                    <EstadoCopia nombre="Drive" copia={estado.respaldo.drive} />
                    {estado.respaldo.conectado && estado.respaldo.soloLectura && (
                      <Badge variante="success" icono={<ShieldCheck size={13} />}>Permiso de sólo lectura{estado.respaldo.cuenta ? ` (${estado.respaldo.cuenta})` : ""}</Badge>
                    )}
                  </div>
                </div>
                {(!estado.respaldo.conectado || !estado.respaldo.soloLectura) && (
                  <Button sm variante="brand" icono={<ShieldCheck size={14} />} cargando={ocupado === "respaldo"}
                    onClick={() => void correr("respaldo", async () => { const r = await conectarRespaldo(quien); window.location.href = r.url; })}>
                    Dar permiso de sólo lectura
                  </Button>
                )}
              </div>
            )}

            {estado.conectado && (
              <div className="wiki-tarjeta">
                <h2 className="wiki-h2">Carpetas que se siguen</h2>
                {estado.carpetas.length === 0 && <p className="t-sm t-muted">Todavía ninguna. Pegá el link de una carpeta del Drive y elegí en qué sección van sus documentos.</p>}
                {estado.carpetas.length > 0 && (
                  <ul className="wiki-carpetas">
                    {estado.carpetas.map((c) => (
                      <li key={c.id} className="wiki-carpeta">
                        <FolderSync size={16} aria-hidden className="wiki-carpeta__ico" />
                        <div className="wiki-carpeta__datos">
                          <span className="t-strong">{c.nombre || c.id}</span>
                          <span className="t-sm t-subtle">
                            {nombreSeccion(c.seccionId)} · {c.documentos} {c.documentos === 1 ? "documento" : "documentos"} · {c.ultimaPasada ? `revisada ${relativo(c.ultimaPasada)}` : "todavía no se revisó"}
                          </span>
                          {c.ultimoError && <span className="t-sm wiki-carpeta__error">{c.ultimoError}</span>}
                        </div>
                        <a className="wiki-accion" href={`https://drive.google.com/drive/folders/${c.id}`} target="_blank" rel="noopener noreferrer" title="Abrir en Drive" aria-label={`Abrir ${c.nombre} en Drive`}><ExternalLink size={14} /></a>
                        <button type="button" className="wiki-accion wiki-accion--peligro" title="Dejar de seguir" aria-label={`Dejar de seguir ${c.nombre}`} onClick={() => setAQuitar({ id: c.id, nombre: c.nombre || c.id })}><X size={14} /></button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="wiki-drive__agregar">
                  <label className="wiki-editar__campo wiki-editar__campo--ancho">
                    <span className="hk-label">Link de la carpeta</span>
                    <Input value={link} onChange={(e) => setLink(e.currentTarget.value)} placeholder="https://drive.google.com/drive/folders/…" inputMode="url" />
                  </label>
                  <label className="wiki-editar__campo">
                    <span className="hk-label">Va en la sección</span>
                    <select className="wiki-select" value={seccionId} onChange={(e) => setSeccionId(e.currentTarget.value)}>
                      {secciones.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                    </select>
                  </label>
                  <Button variante="primary" icono={<Plus size={15} />} cargando={ocupado === "agregar"} disabled={!link.trim() || !seccionId}
                    onClick={() => void correr("agregar", async () => {
                      const r = await agregarCarpeta(link, seccionId);
                      setLink("");
                      toast(`«${r.carpeta?.nombre ?? "Carpeta"}» agregada. ${resumen(r.resultado)}`.trim());
                      onCambio();
                    })}>
                    Seguir la carpeta
                  </Button>
                </div>
                <p className="t-sm t-subtle">Cada subcarpeta queda como subsección. Entran documentos, hojas y presentaciones de Google, PDFs y Word; no imágenes ni videos.</p>
                {estado.ultimaPasada && <p className="t-sm t-subtle">Última revisión: {relativo(estado.ultimaPasada)}.</p>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- El BOS de Notion ----------
   Se conecta con la clave de una integración interna de Notion (la crea un dueño del espacio). La clave se guarda sólo en la base
   (notion_conexion, sin políticas: la lee el servidor) y nunca vuelve al navegador. */
const BOS_POR_DEFECTO = "https://www.notion.so/9b7263d65a7383edbf1501f97f86fecd";

function PanelNotion({ local, quien, onCerrar, onCambio }: { local: boolean; quien: string; onCerrar: () => void; onCambio: () => void }) {
  const toast = useToast();
  const [estado, setEstado] = useState<EstadoNotion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const [clave, setClave] = useState("");
  const [base, setBase] = useState(BOS_POR_DEFECTO);
  const [ocupado, setOcupado] = useState<null | "conectar" | "actualizar" | "desconectar">(null);
  const [desconectar, setDesconectar] = useState(false);

  useEffect(() => {
    if (local) return;
    let vivo = true;
    estadoNotion().then((e) => { if (vivo) { setEstado(e); setError(null); } }).catch((e: unknown) => { if (vivo) setError(e instanceof Error ? e.message : String(e)); });
    return () => { vivo = false; };
  }, [local, vuelta]);

  const claveMal = !!clave.trim() && !/^[A-Za-z0-9_-]{20,}$/.test(clave.trim());
  const resumen = (r: ResultadoNotion) =>
    [r.areas && `${r.areas} áreas`, r.nuevos && `${r.nuevos} nuevos`, r.actualizados && `${r.actualizados} cambiados`, r.contenidos && `${r.contenidos} traídos`,
      r.quitados && `${r.quitados} ya no están`, r.pendientes && `faltan ${r.pendientes} (siguen en la próxima)`]
      .filter(Boolean).join(" · ") || (r.errores.length ? "" : "Todo estaba al día");

  const correr = async (cual: NonNullable<typeof ocupado>, fn: () => Promise<void>) => {
    setOcupado(cual);
    try { await fn(); } catch (e) { toast(e instanceof Error ? e.message : String(e), "err"); }
    finally { setOcupado(null); setVuelta((v) => v + 1); }
  };

  return (
    <div className="wiki-hoja">
      <Confirmar
        abierto={desconectar} onCerrar={() => setDesconectar(false)} confirmarTexto="Desconectar"
        titulo="¿Desconectar Notion?"
        texto="Se borra la clave y la documentación deja de actualizarse desde el BOS. Lo que ya se trajo se queda y se sigue leyendo."
        onConfirmar={() => void correr("desconectar", async () => { await desconectarNotion(); toast("Notion desconectado."); })}
      />
      <div className="wiki-hoja__cuerpo wiki-hoja__cuerpo--form">
        <div className="wiki-drive__cabeza">
          <h1 className="wiki-h1">Notion del BOS</h1>
          <Button sm variante="ghost" icono={<X size={14} />} onClick={onCerrar}>Cerrar</Button>
        </div>
        <p className="t-sm t-muted">
          Cada área del BOS es una sección, con quién la ve según lo que definió Manu. Entran la página del área, sus subpáginas y las tablas
          «Sistemas y SOPs» y «Recursos»; no las reuniones ni el semáforo. Lo que se cambia en Notion llega solo cada 15 minutos.
        </p>

        {local && <div className="wiki-aviso"><AlertTriangle size={15} aria-hidden /> Esta es la app local, sin base: Notion se conecta en la app de verdad.</div>}
        {error && <div className="wiki-aviso wiki-aviso--error" role="alert"><AlertTriangle size={15} aria-hidden /> {error}</div>}
        {!local && !estado && !error && <p className="wiki-nota">Mirando la conexión…</p>}

        {estado?.conectado && (
          <div className="wiki-tarjeta wiki-drive__conexion">
            <div>
              <h2 className="wiki-h2">Conectado</h2>
              <p className="t-sm t-muted">
                {`Con ${estado.espacio ?? "el espacio de Notion"}${estado.conectadoEn ? `, ${relativo(estado.conectadoEn)}` : ""}${estado.conectadoPor ? ` (lo conectó ${estado.conectadoPor})` : ""}.`}
              </p>
              <p className="t-sm t-subtle">
                {estado.documentos} {estado.documentos === 1 ? "documento" : "documentos"}
                {estado.sinTraer ? ` · ${estado.sinTraer} por traer` : ""}
                {estado.ultimaPasada ? ` · última revisión ${relativo(estado.ultimaPasada)}` : ""}
              </p>
            </div>
            <div className="wiki-drive__botones">
              <Button sm variante="secondary" icono={<RefreshCw size={14} />} cargando={ocupado === "actualizar"} disabled={!!ocupado && ocupado !== "actualizar"}
                onClick={() => void correr("actualizar", async () => { const r = await actualizarDesdeNotion(); toast(r.resultado.errores[0] ?? resumen(r.resultado), r.resultado.errores.length ? "err" : "ok"); onCambio(); })}>
                Actualizar ahora
              </Button>
              <Button sm variante="ghost" onClick={() => setDesconectar(true)} disabled={!!ocupado}>Desconectar</Button>
            </div>
          </div>
        )}

        {(local || (estado && !estado.conectado)) && (
          <>
            <div className="wiki-tarjeta">
              <h2 className="wiki-h2">Cómo se conecta</h2>
              <ol className="wiki-pasos">
                <li>Un dueño del espacio de Notion (Yari o Manu) entra a <a href="https://www.notion.so/profile/integrations" target="_blank" rel="noopener noreferrer">notion.so/profile/integrations</a> y crea una integración <strong>interna</strong> llamada «Apicanta ERP», con permiso de sólo leer contenido.</li>
                <li>Copia la clave secreta (empieza con <code className="wiki-lectura__code">ntn_</code>). También sirve un token de acceso personal de alguien que vea todo el BOS.</li>
                <li>En Notion abre la página <strong>BOS</strong>, toca <strong>⋯ → Conexiones</strong> y agrega «Apicanta ERP». Con eso ve todas las áreas.</li>
                <li>Pega la clave acá abajo y toca «Conectar».</li>
              </ol>
            </div>
            <div className="wiki-tarjeta">
              <div className="wiki-drive__agregar">
                <label className="wiki-editar__campo wiki-editar__campo--ancho">
                  <span className="hk-label">Clave de la integración</span>
                  <Input type="password" value={clave} onChange={(e) => setClave(e.currentTarget.value)} placeholder="Clave de Notion" autoComplete="off" spellCheck={false}
                    icono={<KeyRound size={14} />} error={claveMal} />
                </label>
                <label className="wiki-editar__campo wiki-editar__campo--ancho">
                  <span className="hk-label">Link del BOS</span>
                  <Input value={base} onChange={(e) => setBase(e.currentTarget.value)} inputMode="url" spellCheck={false} />
                </label>
                <Button variante="brand" icono={<NotebookText size={15} />} cargando={ocupado === "conectar"} disabled={local || !clave.trim() || claveMal || !base.trim()}
                  onClick={() => void correr("conectar", async () => {
                    const r = await conectarNotion(clave.trim(), base.trim(), quien);
                    setClave("");
                    toast(r.resultado.errores[0] ?? `Notion conectado. ${resumen(r.resultado)}`.trim(), r.resultado.errores.length ? "err" : "ok");
                    onCambio();
                  })}>
                  Conectar
                </Button>
              </div>
              {claveMal && <p className="hk-help hk-help--error">Pegá la clave entera, sin espacios.</p>}
              <p className="t-sm t-subtle">La primera vez trae todo el BOS y puede tardar un par de minutos; lo que no llegue a traer sigue en la próxima actualización.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
