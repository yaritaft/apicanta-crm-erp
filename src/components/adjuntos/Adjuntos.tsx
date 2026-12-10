"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, FileText, Loader2, Pause, Play, X } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { duracionLegible, normalizarPicos, tamanioLegible, urlDeAdjunto } from "@/lib/adjuntos-chat";
import type { Adjunto } from "@/lib/types";
import "@/components/ficha/chat.css";

/* ==================================================================
   Los archivos que se mandan en la app (fotos, videos, notas de voz y
   cualquier archivo) y la grabadora de notas de voz. Nacieron en el chat
   del equipo de la ficha (ChatEquipo) y los usan también las tareas
   (comentarios y «Archivos» de cada tarea): se ven y se graban igual en
   todos lados. Los estilos son los del chat (chatx-*, ficha/chat.css).
   ================================================================== */

/* ---------- Los archivos de un mensaje ---------- */

function useUrl(a: Adjunto): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    urlDeAdjunto(a).then((u) => { if (vivo) setUrl(u); }, () => undefined);
    return () => { vivo = false; };
  }, [a]);
  return url;
}

function Imagen({ a, onAbrir }: { a: Adjunto; onAbrir: () => void }) {
  const url = useUrl(a);
  const proporcion = a.ancho && a.alto ? `${a.ancho} / ${a.alto}` : "4 / 3";
  return (
    <button type="button" className="chatx-imagen" onClick={onAbrir} disabled={!url} title={`Ver ${a.nombre}`} aria-label={`Ver ${a.nombre}`} style={{ aspectRatio: proporcion }}>
      {url ? <img src={url} alt={a.nombre} loading="lazy" /> : <Loader2 size={18} className="chatx-gira" aria-hidden />}
    </button>
  );
}

/* Baja un archivo con su nombre. Con la URL firmada de la nube (otro dominio) el `download` del link no
   se respeta: se trae como blob y se guarda desde acá; si eso falla, se abre para guardarlo a mano. */
async function bajarArchivo(url: string, nombre: string) {
  try {
    const blob = await (await fetch(url)).blob();
    const local = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = local; link.download = nombre; link.rel = "noopener";
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(local), 4000);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

/* El visor de fotos AHÍ MISMO, sin otra pestaña (como MediaLightbox de Blue OS y WhatsApp): fondo oscuro,
   flechas entre las fotos del mensaje, «2 de 3», bajarla, y se cierra con Esc, la X o tocando afuera.
   Va a document.body (portal) para quedar encima de la ficha. Su Esc es SÓLO suyo: se escucha en `window`
   en captura (antes que el hilo y la ficha) y no sigue de largo, así no cierra la ficha entera. */
function VisorImagenes({ lista, inicio, onCerrar }: { lista: Adjunto[]; inicio: number; onCerrar: () => void }) {
  const [i, setI] = useState(inicio);
  const a = lista[i];
  const url = useUrl(a);
  const [bajando, setBajando] = useState(false);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const empezoEnElFondo = useRef(false);
  const hay = lista.length;
  const anterior = useCallback(() => setI((x) => (x - 1 + hay) % hay), [hay]);
  const siguiente = useCallback(() => setI((x) => (x + 1) % hay), [hay]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); onCerrar(); }
      else if (ev.key === "ArrowLeft" && hay > 1) { ev.preventDefault(); ev.stopImmediatePropagation(); anterior(); }
      else if (ev.key === "ArrowRight" && hay > 1) { ev.preventDefault(); ev.stopImmediatePropagation(); siguiente(); }
    };
    window.addEventListener("keydown", onKey, true);
    const antes = document.activeElement as HTMLElement | null;
    cerrarRef.current?.focus();
    return () => { window.removeEventListener("keydown", onKey, true); antes?.focus?.(); };
  }, [onCerrar, anterior, siguiente, hay]);

  return createPortal(
    <div className="chatx-visor" role="dialog" aria-modal="true" aria-label={`Foto: ${a.nombre}`} data-flotante-abierto
      onMouseDown={(ev) => { empezoEnElFondo.current = ev.target === ev.currentTarget; }}
      onClick={(ev) => { if (empezoEnElFondo.current && ev.target === ev.currentTarget) onCerrar(); }}>
      <div className="chatx-visor__arriba">
        <span className="chatx-visor__nombre">{hay > 1 && <b className="t-num">{i + 1} de {hay}</b>}<span className="truncate">{a.nombre}</span></span>
        <button type="button" className="chatx-visor__boton" disabled={!url || bajando} aria-label="Descargar" title="Descargar"
          onClick={async () => { if (!url) return; setBajando(true); await bajarArchivo(url, a.nombre); setBajando(false); }}>
          {bajando ? <Loader2 size={17} className="chatx-gira" /> : <Download size={17} />}
        </button>
        <button ref={cerrarRef} type="button" className="chatx-visor__boton" onClick={onCerrar} aria-label="Cerrar" title="Cerrar (Esc)"><X size={18} /></button>
      </div>
      {hay > 1 && <button type="button" className="chatx-visor__flecha chatx-visor__flecha--izq" onClick={anterior} aria-label="Foto anterior" title="Anterior (←)"><ChevronLeft size={22} /></button>}
      {url ? <img key={a.id} className="chatx-visor__img" src={url} alt={a.nombre} /> : <Loader2 size={26} className="chatx-gira chatx-visor__cargando" aria-hidden />}
      {hay > 1 && <button type="button" className="chatx-visor__flecha chatx-visor__flecha--der" onClick={siguiente} aria-label="Foto siguiente" title="Siguiente (→)"><ChevronRight size={22} /></button>}
    </div>,
    document.body,
  );
}

function Video({ a }: { a: Adjunto }) {
  const url = useUrl(a);
  return url
    ? <video className="chatx-video" src={url} controls preload="metadata" />
    : <div className="chatx-video chatx-video--cargando"><Loader2 size={18} className="chatx-gira" aria-hidden /></div>;
}

/* Una nota de voz (o un audio adjuntado), como la de Blue OS (components/chat/AudioMessage) y WhatsApp: el botón
   redondo, la onda (un clic salta a ese punto), el tiempo que corre, la velocidad 1×/1,5×/2× mientras suena y bajarlo.
   La onda usa los picos reales medidos al grabar; si no los hay, una onda estable sacada del nombre (no al azar:
   parpadearía en cada render). */
const BARRAS_AUDIO = 34;
const VELOCIDADES = [1, 1.5, 2] as const;

function ondaDe(a: Adjunto): number[] {
  if (a.picos?.length) {
    return Array.from({ length: BARRAS_AUDIO }, (_, i) => a.picos?.[Math.floor((i * (a.picos?.length ?? 1)) / BARRAS_AUDIO)] ?? 0.2);
  }
  let h = 0;
  for (const ch of a.nombre + a.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: BARRAS_AUDIO }, (_, i) => {
    h = (h * 1103515245 + 12345) >>> 0;
    const centro = 1 - Math.abs(i - BARRAS_AUDIO / 2) / (BARRAS_AUDIO / 2);
    return Math.max(0.12, Math.min(1, 0.25 + centro * 0.45 + ((h % 100) / 100) * 0.35));
  });
}

function NotaDeVoz({ a }: { a: Adjunto }) {
  const url = useUrl(a);
  const audio = useRef<HTMLAudioElement | null>(null);
  const cuadro = useRef<number | null>(null);
  const [sonando, setSonando] = useState(false);
  const [va, setVa] = useState(0);
  const [dura, setDura] = useState(a.duracion ?? 0);
  const [vel, setVel] = useState(0);
  const onda = useMemo(() => ondaDe(a), [a]);

  /* El avance con requestAnimationFrame: más parejo que `timeupdate`, que llega 4 veces por segundo. */
  useEffect(() => {
    if (!sonando) return;
    const paso = () => { if (audio.current) setVa(audio.current.currentTime); cuadro.current = requestAnimationFrame(paso); };
    cuadro.current = requestAnimationFrame(paso);
    return () => { if (cuadro.current) cancelAnimationFrame(cuadro.current); };
  }, [sonando]);

  const total = dura > 0 && Number.isFinite(dura) ? dura : (a.duracion ?? 0);
  const avance = total > 0 ? Math.min(1, va / total) : 0;

  const alternar = () => {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) { el.pause(); return; }
    /* play() devuelve una promesa: si el audio se va de pantalla mientras arranca, el navegador la rechaza (AbortError). No es un error. */
    el.play().catch((err: unknown) => {
      const n = err instanceof DOMException ? err.name : "";
      if (n !== "AbortError" && n !== "NotAllowedError") throw err;
    });
  };
  const saltar = (ev: React.MouseEvent<HTMLButtonElement>) => {
    const el = audio.current;
    if (!el || !total || ev.detail === 0) return;
    const r = ev.currentTarget.getBoundingClientRect();
    el.currentTime = Math.max(0, Math.min(total, ((ev.clientX - r.left) / r.width) * total));
    setVa(el.currentTime);
  };
  const cambiarVelocidad = () => {
    const sig = (vel + 1) % VELOCIDADES.length;
    setVel(sig);
    if (audio.current) audio.current.playbackRate = VELOCIDADES[sig];
  };
  const bajar = () => {
    if (!url) return;
    const link = document.createElement("a");
    link.href = url; link.download = a.nombre; link.rel = "noopener";
    document.body.appendChild(link); link.click(); link.remove();
  };

  return (
    <div className="chatx-audio">
      {url && (
        <audio
          ref={audio} src={url} preload="metadata"
          onLoadedMetadata={(ev) => { const d = ev.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDura(d); }}
          onPlay={() => setSonando(true)} onPause={() => setSonando(false)} onEnded={() => { setSonando(false); setVa(0); }}
        />
      )}
      <button type="button" className="chatx-audio__play" onClick={alternar} disabled={!url} aria-label={sonando ? "Pausar" : "Escuchar"}>
        {!url ? <Loader2 size={15} className="chatx-gira" /> : sonando ? <Pause size={15} fill="currentColor" strokeWidth={0} /> : <Play size={15} fill="currentColor" strokeWidth={0} style={{ marginLeft: 2 }} />}
      </button>
      <button type="button" className="chatx-onda" onClick={saltar} aria-label="Saltar a un punto del audio">
        {onda.map((h, i) => (
          <span key={i} className={i / BARRAS_AUDIO <= avance && (sonando || va > 0) ? "chatx-onda__barra chatx-onda__barra--hecha" : "chatx-onda__barra"} style={{ height: `${Math.round(h * 100)}%` }} />
        ))}
      </button>
      <span className="chatx-audio__t">{total > 0 || va > 0 ? duracionLegible(sonando || va > 0 ? va : total) : ""}</span>
      {(sonando || va > 0) && (
        <button type="button" className="chatx-audio__vel" onClick={cambiarVelocidad} aria-label="Cambiar la velocidad">{String(VELOCIDADES[vel]).replace(".", ",")}×</button>
      )}
      <button type="button" className="chatx-audio__bajar" onClick={bajar} disabled={!url} aria-label="Descargar el audio" title="Descargar"><Download size={15} /></button>
    </div>
  );
}

function Archivo({ a }: { a: Adjunto }) {
  const toast = useToast();
  async function abrir() {
    const ventana = window.open("about:blank", "_blank");
    try {
      const url = await urlDeAdjunto(a);
      if (ventana) { ventana.opener = null; ventana.location.href = url; } else window.location.assign(url);
    } catch (err) {
      ventana?.close();
      toast(err instanceof Error ? err.message : "No se pudo abrir el archivo.", "err");
    }
  }
  return (
    <button type="button" className="chatx-archivo" onClick={abrir} title={`Abrir ${a.nombre}`}>
      <span className="chatx-archivo__ico"><FileText size={18} /></span>
      <span className="chatx-archivo__txt"><span className="truncate">{a.nombre}</span><small>{tamanioLegible(a.bytes)}</small></span>
      <Download size={15} className="chatx-archivo__baja" aria-hidden />
    </button>
  );
}

/* Lo que dice una nota de voz (la transcribe Julieta): plegado, para que el audio siga siendo lo principal. */
function Transcripcion({ texto }: { texto: string }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div className="chatx-transcripcion">
      <button type="button" className="chatx-transcripcion__btn" aria-expanded={abierta} onClick={() => setAbierta((x) => !x)}>
        {abierta ? "Ocultar lo que dice" : "Ver lo que dice"}
      </button>
      {abierta && <p className="chatx-transcripcion__txt">{texto}</p>}
    </div>
  );
}

export function Adjuntos({ lista }: { lista: Adjunto[] }) {
  const imagenes = lista.filter((a) => a.tipo === "imagen");
  const resto = lista.filter((a) => a.tipo !== "imagen");
  const [viendo, setViendo] = useState<number | null>(null);
  const cerrar = useCallback(() => setViendo(null), []);
  return (
    <div className="chatx-adjuntos">
      {imagenes.length > 0 && (
        <div className={`chatx-galeria${imagenes.length > 1 ? " chatx-galeria--varias" : ""}`}>
          {imagenes.map((a, i) => <Imagen key={a.id} a={a} onAbrir={() => setViendo(i)} />)}
        </div>
      )}
      {resto.map((a) => a.tipo === "video" ? <Video key={a.id} a={a} />
        : a.tipo === "audio" ? <div key={a.id} className="chatx-audio-con-texto"><NotaDeVoz a={a} />{a.transcripcion && <Transcripcion texto={a.transcripcion} />}</div>
        : <Archivo key={a.id} a={a} />)}
      {viendo !== null && <VisorImagenes lista={imagenes} inicio={viendo} onCerrar={cerrar} />}
    </div>
  );
}

/* ---------- La grabadora de notas de voz ---------- */

export type EstadoGrabadora = "nada" | "pidiendo" | "grabando" | "pausada";

function elegirMime(): string {
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

/* El error real del micrófono, dicho de forma que se pueda hacer algo. */
function motivoMicrofono(err: { name?: string; message?: string }): string {
  switch (err?.name) {
    case "NotAllowedError": case "PermissionDeniedError":
      return "El navegador tiene bloqueado el micrófono para esta página: tocá el ícono a la izquierda de la dirección → Micrófono → Permitir, y probá de nuevo.";
    case "NotFoundError": case "DevicesNotFoundError":
      return "No encontré ningún micrófono conectado.";
    case "NotReadableError": case "TrackStartError":
      return "El micrófono lo está usando otra app (Zoom, Meet, Loom…) u otra pestaña. Cerrala y probá de nuevo.";
    case "SecurityError":
      return "El navegador bloqueó el micrófono por seguridad en esta página.";
    default:
      return `No pude abrir el micrófono${err?.message ? `: ${err.message}` : "."}`;
  }
}

export function useGrabadora(onError: (msg: string) => void) {
  const [estado, setEstado] = useState<EstadoGrabadora>("nada");
  const [segundos, setSegundos] = useState(0);
  const [barras, setBarras] = useState<number[]>([]);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const partes = useRef<Blob[]>([]);
  const niveles = useRef<number[]>([]);
  const reloj = useRef<number | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const analizador = useRef<AnalyserNode | null>(null);
  const tiempo = useRef({ inicio: 0, pausado: 0, pausaDesde: 0 });

  const limpiar = useCallback(() => {
    if (reloj.current) window.clearInterval(reloj.current);
    reloj.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    analizador.current = null;
    if (ctx.current) { void ctx.current.close(); ctx.current = null; }
  }, []);

  useEffect(() => () => {
    if (rec.current && rec.current.state !== "inactive") { rec.current.onstop = null; rec.current.stop(); }
    limpiar();
  }, [limpiar]);

  const muestrear = () => {
    const an = analizador.current;
    if (an && tiempo.current.pausaDesde === 0) {
      const buf = new Uint8Array(an.fftSize);
      an.getByteTimeDomainData(buf);
      let pico = 0;
      for (let i = 0; i < buf.length; i++) pico = Math.max(pico, Math.abs(buf[i] - 128));
      const nivel = Math.min(1, Math.max(0.06, (pico / 128) * 1.8));
      niveles.current.push(nivel);
      setBarras((b) => [...b.slice(-79), nivel]);
      const t = tiempo.current;
      setSegundos((Date.now() - t.inicio - t.pausado) / 1000);
    }
  };

  async function empezar() {
    if (estado !== "nada") return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      onError("Este navegador no puede grabar audio.");
      return;
    }
    setEstado("pidiendo");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = s;
      const mime = elegirMime();
      const r = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
      partes.current = [];
      niveles.current = [];
      r.ondataavailable = (ev) => { if (ev.data.size) partes.current.push(ev.data); };
      rec.current = r;
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        ctx.current = new AC();
        const fuente = ctx.current.createMediaStreamSource(s);
        analizador.current = ctx.current.createAnalyser();
        analizador.current.fftSize = 1024;
        fuente.connect(analizador.current);
      }
      tiempo.current = { inicio: Date.now(), pausado: 0, pausaDesde: 0 };
      setSegundos(0);
      setBarras([]);
      r.start(250);
      reloj.current = window.setInterval(muestrear, 100);
      setEstado("grabando");
    } catch (err) {
      limpiar();
      setEstado("nada");
      onError(motivoMicrofono(err as { name?: string; message?: string }));
    }
  }

  function pausar() {
    const r = rec.current;
    if (!r) return;
    if (r.state === "recording") { r.pause(); tiempo.current.pausaDesde = Date.now(); setEstado("pausada"); }
    else if (r.state === "paused") { tiempo.current.pausado += Date.now() - tiempo.current.pausaDesde; tiempo.current.pausaDesde = 0; r.resume(); setEstado("grabando"); }
  }

  function cancelar() {
    const r = rec.current;
    if (r && r.state !== "inactive") { r.onstop = null; r.stop(); }
    rec.current = null;
    limpiar();
    setEstado("nada");
  }

  /** Para y devuelve el audio grabado, o null si no se grabó nada. */
  function terminar(): Promise<{ archivo: File; duracion: number; picos: number[] } | null> {
    const r = rec.current;
    if (!r) return Promise.resolve(null);
    const t = tiempo.current;
    const duracion = (Date.now() - t.inicio - t.pausado - (t.pausaDesde ? Date.now() - t.pausaDesde : 0)) / 1000;
    return new Promise((ok) => {
      r.onstop = () => {
        const tipo = r.mimeType || "audio/webm";
        const blob = new Blob(partes.current, { type: tipo });
        const ext = tipo.includes("mp4") ? "m4a" : tipo.includes("ogg") ? "ogg" : "webm";
        const ahora = new Date();
        const nombre = `nota-de-voz-${ahora.toISOString().slice(0, 16).replace(/[:T]/g, "-")}.${ext}`;
        limpiar();
        rec.current = null;
        setEstado("nada");
        ok(blob.size ? { archivo: new File([blob], nombre, { type: tipo }), duracion, picos: normalizarPicos(niveles.current) } : null);
      };
      r.stop();
    });
  }

  return { estado, segundos, barras, empezar, pausar, cancelar, terminar };
}
