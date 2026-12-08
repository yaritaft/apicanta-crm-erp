"use client";

/* Proyectos y tareas — los archivos y las notas de voz (Juan, 08/12: «adjuntos y notas de voz dentro de las tareas»).

   Dos lugares, con las mismas piezas que el chat de la ficha (components/adjuntos/Adjuntos.tsx):
     · «Archivos» de la tarea: el brief, una captura, el audio de donde salió (Martina lo deja acá). Se suben con el
       clip, soltándolos encima de la sección o grabando una nota de voz; cada uno se puede sacar (con confirmación).
     · La caja de comentarios: texto, archivos y notas de voz, como el chat. ⌘ Enter manda. Pegar una captura la adjunta.
   Los archivos van al bucket privado `tareas`, en la carpeta de la tarea: sólo los ve quien puede ver la tarea.
   Las notas de voz las transcribe Martina y el texto queda debajo del audio («Ver lo que dice»). */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Check, FileText, Loader2, Mic, Paperclip, Pause, Trash2, X } from "lucide-react";
import { Adjuntos, useGrabadora } from "@/components/adjuntos/Adjuntos";
import { Confirmar } from "@/components/ui/Modal";
import {
  ADJUNTOS_POR_MENSAJE, BUCKET_TAREAS, descartarAdjunto, duracionLegible, problemaDeAdjunto, subirAdjunto, tamanioLegible, tipoDeArchivo,
} from "@/lib/adjuntos-chat";
import { relativo } from "@/lib/format";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import type { Adjunto, ID } from "@/lib/types";

interface Pendiente {
  clave: string; archivo: File; vista?: string; estado: "subiendo" | "listo" | "error"; adjunto?: Adjunto; error?: string; extra?: Partial<Adjunto>;
}

/** Los archivos que se están subiendo para una tarea. Si alguien se va sin mandarlos, se borran del bucket. */
function useSubidas(tareaId: ID, avisar: (m: string) => void) {
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const ref = useRef(pendientes);
  useEffect(() => { ref.current = pendientes; }, [pendientes]);
  useEffect(() => () => {
    for (const p of ref.current) {
      if (p.vista) URL.revokeObjectURL(p.vista);
      if (p.adjunto) void descartarAdjunto(p.adjunto);
    }
  }, []);

  const sumar = useCallback((archivo: File, extra?: Partial<Adjunto>, alTerminar?: (a: Adjunto) => void) => {
    const clave = crypto.randomUUID();
    const vista = tipoDeArchivo(archivo.type, archivo.name) === "imagen" ? URL.createObjectURL(archivo) : undefined;
    setPendientes((xs) => [...xs, { clave, archivo, vista, estado: "subiendo", extra }]);
    subirAdjunto(archivo, tareaId, extra, BUCKET_TAREAS).then(
      (adjunto) => {
        if (alTerminar) {
          alTerminar(adjunto);
          if (vista) URL.revokeObjectURL(vista);
          setPendientes((xs) => xs.filter((p) => p.clave !== clave));
        } else {
          setPendientes((xs) => xs.map((p) => (p.clave === clave ? { ...p, estado: "listo", adjunto } : p)));
        }
      },
      (err: Error) => {
        setPendientes((xs) => xs.map((p) => (p.clave === clave ? { ...p, estado: "error", error: err.message } : p)));
        avisar(err.message);
      },
    );
  }, [tareaId, avisar]);

  /** La puerta única de un archivo: el clip, pegar o soltar. `tope`: cuántos entran (los de un comentario). */
  const agregar = useCallback((archivos: File[], alTerminar?: (a: Adjunto) => void, tope = Infinity) => {
    const lugar = tope - ref.current.length;
    if (archivos.length > lugar) avisar(`Entran hasta ${ADJUNTOS_POR_MENSAJE} archivos por comentario.`);
    for (const archivo of archivos.slice(0, Math.max(0, lugar))) {
      const problema = problemaDeAdjunto(archivo);
      if (problema) { avisar(problema); continue; }
      sumar(archivo, undefined, alTerminar);
    }
  }, [sumar, avisar]);

  const sacar = useCallback((p: Pendiente) => {
    if (p.vista) URL.revokeObjectURL(p.vista);
    if (p.adjunto) void descartarAdjunto(p.adjunto);
    setPendientes((xs) => xs.filter((x) => x.clave !== p.clave));
  }, []);

  const vaciar = useCallback(() => {
    for (const p of ref.current) if (p.vista) URL.revokeObjectURL(p.vista);
    setPendientes([]);
  }, []);

  return { pendientes, sumar, agregar, sacar, vaciar, ref };
}

function Fichitas({ lista, onSacar }: { lista: Pendiente[]; onSacar: (p: Pendiente) => void }) {
  if (lista.length === 0) return null;
  return (
    <div className="chatx-fichitas">
      {lista.map((p) => (
        <div key={p.clave} className={`chatx-fichita${p.estado === "error" ? " chatx-fichita--error" : ""}`} title={p.error ?? p.archivo.name}>
          {p.vista ? <img src={p.vista} alt="" /> : <span className="chatx-fichita__ico">{p.extra?.notaDeVoz ? <Mic size={16} /> : <FileText size={16} />}</span>}
          <span className="chatx-fichita__txt">
            <span className="truncate">{p.extra?.notaDeVoz ? "Nota de voz" : p.archivo.name}</span>
            <small>{p.estado === "subiendo" ? "Subiendo…" : p.estado === "error" ? "No se pudo subir" : p.extra?.notaDeVoz ? duracionLegible(p.extra.duracion) : tamanioLegible(p.archivo.size)}</small>
          </span>
          {p.estado === "subiendo" && <Loader2 size={14} className="chatx-gira" aria-hidden />}
          <button type="button" className="chatx-fichita__x" onClick={() => onSacar(p)} aria-label={`Sacar ${p.archivo.name}`}><X size={13} /></button>
        </div>
      ))}
    </div>
  );
}

/** La barra de grabación («todo audio»): descartar, pausar, la onda en vivo, el tiempo y terminar. */
function Grabando({ grabadora, ocupado, onTerminar, etiqueta }: {
  grabadora: ReturnType<typeof useGrabadora>; ocupado: boolean; onTerminar: () => void; etiqueta: string;
}) {
  const pidiendo = grabadora.estado === "pidiendo";
  return (
    <div className="chatx-caja chatx-caja--grabando" aria-live="polite">
      <button type="button" className="chatx-boton" onClick={grabadora.cancelar} disabled={ocupado} aria-label="Descartar la nota de voz" title="Descartar"><Trash2 size={17} /></button>
      {!pidiendo && (
        <button type="button" className="chatx-boton" onClick={grabadora.pausar} disabled={ocupado} aria-label={grabadora.estado === "pausada" ? "Seguir grabando" : "Pausar"}>
          {grabadora.estado === "pausada" ? <Mic size={17} /> : <Pause size={17} />}
        </button>
      )}
      <div className="chatx-vivo">
        {pidiendo ? <span className="chatx-vivo__txt">Pidiendo permiso para el micrófono…</span> : (
          <>
            <span className={`chatx-rec${grabadora.estado === "pausada" ? " chatx-rec--pausa" : ""}`} aria-hidden />
            <div className="chatx-vivo__onda">{grabadora.barras.map((b, i) => <span key={i} style={{ height: `${Math.round(b * 100)}%` }} />)}</div>
            <span className="chatx-vivo__t">{duracionLegible(grabadora.segundos)}</span>
          </>
        )}
      </div>
      <button type="button" className="chatx-enviar" onClick={onTerminar} disabled={pidiendo || ocupado} aria-label={etiqueta} title={etiqueta}>
        {ocupado ? <Loader2 size={17} className="chatx-gira" /> : <Check size={18} />}
      </button>
    </div>
  );
}

const archivosDeLaTarea = (lista: unknown[] | undefined) => (lista ?? []).filter((a): a is Adjunto => !!a && typeof a === "object" && "ruta" in a);

/* ---------- «Archivos» de la tarea ---------- */

export function ArchivosDeTarea({ tareaId, adjuntos, yoNombre, avisar }: { tareaId: ID; adjuntos: unknown[]; yoNombre: string; avisar: (m: string) => void }) {
  const lista = archivosDeLaTarea(adjuntos);
  const subidas = useSubidas(tareaId, avisar);
  const grabadora = useGrabadora(avisar);
  const [guardandoNota, setGuardandoNota] = useState(false);
  const [encima, setEncima] = useState(false);
  const [sacando, setSacando] = useState<Adjunto | null>(null);
  const elegir = useRef<HTMLInputElement>(null);

  const firmar = useCallback((a: Adjunto): Adjunto => ({ ...a, subidoPor: yoNombre, subidoEn: new Date().toISOString() }), [yoNombre]);
  const alTerminar = useCallback((a: Adjunto) => A.adjuntar(tareaId, [firmar(a)]), [tareaId, firmar]);
  const subir = (archivos: File[]) => subidas.agregar(archivos, alTerminar);

  async function terminarNota() {
    setGuardandoNota(true);
    try {
      const nota = await grabadora.terminar();
      if (!nota) { avisar("No se grabó nada."); return; }
      subidas.sumar(nota.archivo, { duracion: nota.duracion, picos: nota.picos, notaDeVoz: true }, alTerminar);
    } finally {
      setGuardandoNota(false);
    }
  }

  return (
    <div className={`bt2-seccion bt2-archivos${encima ? " bt2-archivos--encima" : ""}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setEncima(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false); }}
      onDrop={(e) => { e.preventDefault(); setEncima(false); subir(Array.from(e.dataTransfer.files)); }}>
      <div className="bt2-sub-head" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <strong style={{ fontSize: "var(--text-small)" }}>Archivos</strong>
        {lista.length > 0 && <span className="bt2-sub-cuenta">{lista.length}</span>}
        <span style={{ flex: 1 }} />
        <button type="button" className="bt2-sub-add" onClick={() => elegir.current?.click()} title="También podés soltarlos acá">
          <Paperclip size={14} aria-hidden /> Adjuntar
        </button>
        <button type="button" className="bt2-sub-add" onClick={grabadora.empezar} disabled={grabadora.estado !== "nada"}>
          <Mic size={14} aria-hidden /> Nota de voz
        </button>
        <input ref={elegir} type="file" multiple hidden onChange={(e) => { subir(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>

      {(grabadora.estado !== "nada" || guardandoNota) && (
        <Grabando grabadora={grabadora} ocupado={guardandoNota} onTerminar={terminarNota} etiqueta="Guardar la nota de voz en la tarea" />
      )}
      <Fichitas lista={subidas.pendientes} onSacar={subidas.sacar} />

      {lista.length === 0 && subidas.pendientes.length === 0 && grabadora.estado === "nada" && (
        <div className="bt2-archivos-vacio">{encima ? "Soltalos para sumarlos a la tarea" : "Sin archivos. Soltá acá un brief, una captura o grabá una nota de voz."}</div>
      )}
      {lista.length > 0 && (
        <ul className="bt2-archivos-lista">
          {lista.map((a) => (
            <li key={a.id} className="bt2-archivo-fila">
              <div className="bt2-archivo-cont"><Adjuntos lista={[a]} /></div>
              <div className="bt2-archivo-pie">
                {a.subidoPor && <span>{a.subidoPor}{a.subidoEn ? ` · ${relativo(a.subidoEn)}` : ""}</span>}
                <button type="button" className="bt2-com-accion" onClick={() => setSacando(a)} aria-label={`Sacar ${a.nombre} de la tarea`}>Sacar</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {encima && lista.length > 0 && <div className="bt2-archivos-vacio">Soltalos para sumarlos a la tarea</div>}

      <Confirmar
        abierto={!!sacando}
        onCerrar={() => setSacando(null)}
        onConfirmar={() => {
          if (!sacando) return;
          A.sacarAdjunto(tareaId, sacando.id);
          void descartarAdjunto(sacando);
          avisar(`«${sacando.nombre}» ya no está en la tarea`);
          setSacando(null);
        }}
        titulo="¿Sacar el archivo?"
        texto={sacando ? `«${sacando.notaDeVoz ? "Nota de voz" : sacando.nombre}» se borra de la tarea y no se puede recuperar.` : ""}
        confirmarTexto="Sacar"
      />
    </div>
  );
}

/* ---------- La caja de comentarios ---------- */

export function CajaComentario({ tareaId, autor, avisar }: { tareaId: ID; autor: { id?: ID | null; nombre: string }; avisar: (m: string) => void }) {
  const [texto, setTexto] = useState("");
  const subidas = useSubidas(tareaId, avisar);
  const grabadora = useGrabadora(avisar);
  const [mandandoNota, setMandandoNota] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const elegir = useRef<HTMLInputElement>(null);

  const subiendo = subidas.pendientes.some((p) => p.estado === "subiendo");
  const listos = subidas.pendientes.filter((p) => p.estado === "listo" && p.adjunto).map((p) => p.adjunto as Adjunto);
  const puedeMandar = !subiendo && (texto.trim().length > 0 || listos.length > 0);
  const sumaAlMensaje = texto.trim().length > 0 || subidas.pendientes.length > 0;
  const agregar = (archivos: File[]) => subidas.agregar(archivos, undefined, ADJUNTOS_POR_MENSAJE);

  function mandar() {
    if (!puedeMandar) return;
    if (A.comentar(tareaId, texto, autor, null, listos)) {
      setTexto("");
      subidas.vaciar();
      area.current?.focus();
    }
  }

  /* Con la caja vacía la nota de voz sale sola al toque (como en el chat); si ya hay algo escrito, se suma. */
  async function terminarNota() {
    setMandandoNota(true);
    try {
      const nota = await grabadora.terminar();
      if (!nota) { avisar("No se grabó nada."); return; }
      const extra: Partial<Adjunto> = { duracion: nota.duracion, picos: nota.picos, notaDeVoz: true };
      if (sumaAlMensaje) {
        if (subidas.ref.current.length >= ADJUNTOS_POR_MENSAJE) { avisar(`Entran hasta ${ADJUNTOS_POR_MENSAJE} archivos por comentario.`); return; }
        subidas.sumar(nota.archivo, extra);
        window.setTimeout(() => area.current?.focus(), 0);
        return;
      }
      const adjunto = await subirAdjunto(nota.archivo, tareaId, extra, BUCKET_TAREAS);
      A.comentar(tareaId, "", autor, null, [adjunto]);
    } catch (err) {
      avisar(err instanceof Error ? err.message : "No se pudo mandar la nota de voz.");
    } finally {
      setMandandoNota(false);
    }
  }

  if (grabadora.estado !== "nada" || mandandoNota) {
    return (
      <div style={{ marginTop: 10 }}>
        <Grabando grabadora={grabadora} ocupado={mandandoNota} onTerminar={terminarNota}
          etiqueta={sumaAlMensaje ? "Sumar la nota de voz al comentario" : "Mandar la nota de voz como comentario"} />
      </div>
    );
  }

  return (
    <div className="bt2-composer" style={{ marginTop: 10 }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={(e) => { e.preventDefault(); agregar(Array.from(e.dataTransfer.files)); }}>
      <Fichitas lista={subidas.pendientes} onSacar={subidas.sacar} />
      <textarea ref={area} className="bt2-campo bt2-composer-campo" rows={2} value={texto}
        placeholder="Escribí un comentario… (⌘ Enter para mandar)" aria-label="Nuevo comentario" style={{ width: "100%", resize: "vertical" }}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); mandar(); } }}
        onPaste={(e) => { const archivos = Array.from(e.clipboardData.files); if (archivos.length) { e.preventDefault(); agregar(archivos); } }} />
      <div className="bt2-composer-barra">
        <button type="button" className="chatx-boton" onClick={() => elegir.current?.click()} aria-label="Adjuntar archivos al comentario" title="Adjuntar (también podés pegar o soltar)"><Paperclip size={16} /></button>
        <button type="button" className="chatx-boton" onClick={grabadora.empezar} aria-label="Grabar una nota de voz"
          title={sumaAlMensaje ? "Grabar una nota de voz (se suma a este comentario)" : "Grabar una nota de voz"}><Mic size={16} /></button>
        <input ref={elegir} type="file" multiple hidden onChange={(e) => { agregar(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        <span style={{ flex: 1 }} />
        <button type="button" className="bt2-btn-primario" disabled={!puedeMandar} onClick={mandar}
          title={subiendo ? "Esperá a que terminen de subir los archivos" : undefined}>
          {subiendo ? <Loader2 size={14} className="chatx-gira" aria-hidden /> : <ArrowUp size={14} aria-hidden />} Comentar
        </button>
      </div>
    </div>
  );
}
