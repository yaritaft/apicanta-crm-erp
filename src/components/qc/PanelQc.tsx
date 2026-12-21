"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { Check, CheckCircle2, ChevronDown, Copy, ExternalLink, FileText, History, NotebookText, Target, Video, X, XCircle, CircleDot } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Markdown } from "@/components/ui/Markdown";
import { Button, IconButton } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import { useCambiarEstado } from "@/components/estados/EstadoLlamada";
import { useEstado, useSync } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { traerInforme, useQc, type InformesQc } from "@/lib/qc/cliente";
import { partesInforme } from "@/lib/qc/partes";
import { leerInforme, tonoResultado, type InformeLeido, type TonoResultado } from "@/lib/qc/leer-informe";
import { idDeShare } from "@/lib/fathom";
import { useEscribirURL } from "@/lib/useParamsURL";
import { COLUMNA_NOTA, ETAPAS_QC, PUNTOS_CHECKLIST, type EtapaQc, type InformeQc, type QcLlamada } from "@/lib/qc/prompt";

/* ==================================================================
   El panel de una llamada analizada (rehecho el 08/12 con el diseño que
   aprobó Juan, traspaso/propuesta-panel-qc.html):
   arriba a la izquierda la grabación de Fathom, debajo cómo terminó
   (badge verde, ámbar o rojo) y cómo se repartió la llamada; a la
   derecha quién, la nota, el resumen, cuatro datos y lo del CRM.
   Abajo, a todo el ancho, las 7 etapas (abre sola la más floja), las
   notas del prospecto y lo de la próxima llamada.
   Todo sale del informe largo (leerInforme): no se genera nada aparte.
   Si el largo todavía no está, usa el análisis corto.
   Se abre desde la celda del CRM, la tabla de llamadas y la hoja global
   (abrirQc(id)), y por link: ?llamada=<id> (el que va en Slack).
   ================================================================== */

let abierto: string | null = null;
const oyentes = new Set<() => void>();
export function abrirQc(id: string | null) { abierto = id; oyentes.forEach((f) => f()); }
const useAbierto = () => useSyncExternalStore((cb) => { oyentes.add(cb); return () => oyentes.delete(cb); }, () => abierto, () => null);

/** En la página del QC: ?llamada=<id> abre esa llamada (el link de Slack) y la llamada abierta queda en el link para compartirla. */
export function useAbrirDesdeURL() {
  const params = useSearchParams();
  const escribir = useEscribirURL();
  const id = useAbierto();
  const enURL = params.get("llamada");
  /* El link manda al entrar (y si cambia por atrás/adelante); después, abrir o cerrar escribe el link. Se compara con el
     valor anterior y no con «la primera vez»: en desarrollo los efectos corren dos veces y eso borraba el link. */
  useEffect(() => { if (enURL && enURL !== abierto) abrirQc(enURL); }, [enURL]);
  const antes = useRef(id);
  useEffect(() => {
    if (antes.current === id) return;
    antes.current = id;
    if ((id ?? null) !== (enURL ?? null)) escribir({ llamada: id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
}

const FECHA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const MONEDA = (n: number, m?: string | null) => `${m && m.toUpperCase() !== "USD" ? m.toUpperCase() : "US$"} ${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(n)}`;
const UNA = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

/* Va una sola vez por pantalla: la del CRM y la hoja global. */
export function PanelQc() {
  const id = useAbierto();
  const { lista } = useQc();
  const q = id ? lista.find((x) => x.id === id) ?? null : null;
  return (
    <Drawer
      abierto={Boolean(id)} onCerrar={() => abrirQc(null)} titulo={q ? `QC · ${q.prospecto ?? "Llamada"}` : "QC de la llamada"}
      ampliable="qc-llamada" amplioDeEntrada clase="drawer--qc"
    >
      {id && (q ? <Panel key={q.id} q={q} /> : <p className="t-sm t-subtle">{lista.length ? "No se encontró el análisis de esta llamada." : "Cargando…"}</p>)}
    </Drawer>
  );
}

/* ---------- utilidades ---------- */

/** La escala del panel, la de la leyenda: 8 a 10 bien hecha, 5 a 7 a medias, 1 a 4 floja o no la hizo. */
type Tono = "bien" | "med" | "mal" | "na";
export function tonoNota(n: number | null | undefined): Tono {
  if (typeof n !== "number" || !Number.isFinite(n)) return "na";
  return n >= 7.5 ? "bien" : n >= 4.5 ? "med" : "mal";
}
const COLOR: Record<Tono, string> = { bien: "var(--success)", med: "var(--warning)", mal: "var(--danger)", na: "var(--surface-300)" };
const notaTxt = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? UNA.format(n) : "—");

/** El texto del modelo, sin negritas ni <br>. */
const limpio = (s: string | null | undefined) => (s ?? "").replace(/<br\s*\/?>/gi, " ").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

/** Un texto con sus minutos («[38:01]») como chips. */
function ConMinutos({ texto }: { texto: string }) {
  const partes = limpio(texto).split(/\[(\d{1,2}:\d{2}(?:[^\]]{0,40})?)\]/);
  return <>{partes.map((p, i) => (i % 2 ? <span key={i} className="qc-min">{p}</span> : <React.Fragment key={i}>{p}</React.Fragment>))}</>;
}

/** La cita de una evidencia: lo que está entre «» más largo y su minuto. */
function citaDe(s: string): { texto: string; cita: string | null; minuto: string | null } {
  const t = limpio(s);
  let mejor: [number, number] | null = null;
  let prof = 0, ini = -1;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "«") { if (prof === 0) ini = i; prof++; }
    else if (t[i] === "»" && prof > 0) { prof--; if (prof === 0 && (!mejor || i - ini > mejor[1] - mejor[0])) mejor = [ini, i]; }
  }
  if (!mejor || mejor[1] - mejor[0] < 12) return { texto: t, cita: null, minuto: null };
  const despues = t.slice(mejor[1] + 1);
  const minuto = despues.match(/^\s*\[(\d{1,2}:\d{2})[^\]]*\]/)?.[1] ?? null;
  const resto = (t.slice(0, mejor[0]) + (minuto ? despues.replace(/^\s*\[[^\]]*\]/, "") : despues)).replace(/\s*[:—–-]\s*$/, "").replace(/\s+/g, " ").trim();
  return { texto: resto, cita: t.slice(mejor[0] + 1, mejor[1]).trim(), minuto };
}

/** El resumen sin las frases del «tope» (la regla interna de la nota): Juan no las entiende y no suman. */
export function sinTope(s: string | null | undefined): string {
  return limpio(s).split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿«])/).filter((f) => !/\btope\b/i.test(f)).join(" ").trim();
}

const primerNombre = (s: string | null | undefined) => (s ?? "").trim().split(/\s+/)[0] || "el closer";

/* ---------- el panel ---------- */

/* La grabación de Fathom, embebida. Sin link de Fathom en la llamada, no hay nada que mostrar. */
function Grabacion({ url }: { url?: string | null }) {
  const id = idDeShare(url);
  /* Abierto por link, las agendas (de donde sale el link de Fathom) pueden no haber llegado todavía: hasta que lleguen,
     no se dice que no hay grabación (08/12: Juan vio el cartel en una llamada que sí la tenía). */
  const { estado } = useSync();
  if (!id && estado === "cargando") {
    return <div className="qc-video qc-video--vacio" aria-label="Cargando la grabación"><Video size={20} strokeWidth={1.5} /><span>Cargando la grabación…</span></div>;
  }
  if (!id) {
    return <div className="qc-video qc-video--vacio"><Video size={20} strokeWidth={1.5} /><span>Esta llamada no tiene la grabación de Fathom atada.</span></div>;
  }
  return (
    <div className="qc-video">
      <iframe src={`https://fathom.video/embed/${id}`} title="Grabación de la llamada en Fathom" loading="lazy" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
    </div>
  );
}

function Panel({ q }: { q: QcLlamada }) {
  const e = useEstado();
  const link = q.sesionId ? e.sesiones.find((s) => s.id === q.sesionId)?.grabacion : undefined;
  const [datos, setDatos] = useState<InformesQc | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    traerInforme(q.id).then((i) => { if (vivo) setDatos(i); }).catch((err: Error) => { if (vivo) setError(err.message); });
    return () => { vivo = false; };
  }, [q.id]);
  const L = useMemo(() => leerInforme(datos?.largo), [datos?.largo]);
  const inf = datos?.informe ?? null;

  if (q.estado !== "listo") {
    const t = q.estado === "omitida" ? `No se analizó: ${q.motivoOmitida ?? "no es una llamada de venta"}.`
      : q.estado === "error" ? `El análisis falló: ${q.error ?? "error desconocido"}. Se reintenta solo.`
      : "Se está analizando. Tarda un par de minutos.";
    return (
      <div className="qcp">
        <div className="qcp__arriba">
          <div className="qcp__col"><Grabacion url={link} /></div>
          <div className="qcp__col"><Quien q={q} link={link} nota={null} /><p className="t-sm t-muted">{t}</p></div>
        </div>
      </div>
    );
  }

  /* Del mismo informe largo que todo lo demás; sin largo, la del análisis corto. */
  const nota = L?.nota ?? q.notaGeneral ?? null;
  const resumen = sinTope(L?.notaTexto || q.resumen);
  return (
    <div className="qcp">
      <div className="qcp__arriba">
        <div className="qcp__col">
          <Grabacion url={link} />
          <BadgeResultado q={q} L={L} />
          <Reparto q={q} L={L} />
        </div>
        <div className="qcp__col">
          <Quien q={q} link={link} nota={nota} />
          {resumen && <p className="qcp__resumen">{resumen}</p>}
          <Datos q={q} L={L} inf={inf} />
          <Resultado q={q} />
        </div>
      </div>
      <div className="qcp__abajo">
        {error ? <p className="t-sm" style={{ color: "var(--danger)" }}>No se pudo traer el informe: {error}</p>
          : datos === undefined ? <Cargando />
          : (
            <>
              {!L && <p className="qcp__aviso">{q.errorInforme ? `El informe largo falló: ${q.errorInforme}. Se reintenta solo; mientras, esto es el análisis corto.` : "El informe largo se está armando (sale unos minutos después del análisis). Mientras, esto es el análisis corto."}</p>}
              {L && <Seguimiento L={L} />}
              <Etapas q={q} L={L} inf={inf} />
              <Notas L={L} md={datos.largo} />
              <Proxima q={q} L={L} />
              {datos.largo && <InformeCompleto md={datos.largo} />}
            </>
          )}
      </div>
    </div>
  );
}

function Cargando() {
  return <div className="qc-cargando" aria-label="Cargando el informe"><span style={{ width: "70%" }} /><span /><span style={{ width: "85%" }} /><span style={{ width: "55%" }} /></div>;
}

/* Quién, con la nota en un anillo chico al lado del nombre. */
function Quien({ q, link, nota }: { q: QcLlamada; link?: string | null; nota: number | null }) {
  return (
    <div className="qcp__quien">
      <div style={{ minWidth: 0 }}>
        <h2 className="qcp__nombre">{q.prospecto || "Sin nombre"}</h2>
        <div className="qcp__meta">
          <span>{q.closer ?? "Sin closer"}</span>
          {q.fecha && <span className="t-num">{FECHA.format(new Date(q.fecha))}</span>}
          {q.duracionMin ? <span className="t-num">{q.duracionMin} min</span> : null}
          <LinkFathom url={link} />
        </div>
      </div>
      {nota !== null && <Anillo n={nota} />}
    </div>
  );
}

function Anillo({ n }: { n: number }) {
  const r = 30, c = 2 * Math.PI * r;
  const color = COLOR[tonoNota(n)];
  return (
    <div className="qcp__anillo" role="img" aria-label={`Nota general: ${notaTxt(n)} de 10`}>
      <svg viewBox="0 0 72 72" aria-hidden>
        <circle cx="36" cy="36" r={r} stroke="var(--surface-300)" strokeWidth="7" fill="none" />
        <circle cx="36" cy="36" r={r} stroke={color} strokeWidth="7" fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(10, Math.max(0, n)) / 10)} />
      </svg>
      <div className="qcp__anillo-c"><span className="t-num" style={{ color }}>{notaTxt(n)}</span><small>de 10</small></div>
    </div>
  );
}

const TEXTO_TONO: Record<TonoResultado, string> = { si: "Compró", seguimiento: "Seguimiento", no: "No compró" };
function BadgeResultado({ q, L }: { q: QcLlamada; L: InformeLeido | null }) {
  const tono = tonoResultado(L?.resultado, q.resultadoSugerido);
  if (!tono) return null;
  const sug = q.resultadoSugerido ?? "";
  /* «Posible reserva» (21/12): quedó en pagar la seña otro día; no es venta todavía. */
  const texto = /posible reserva/i.test(sug) ? "Posible reserva"
    : tono === "seguimiento" && /reserv/i.test(`${L?.resultado ?? ""} ${sug}`) ? "Reservó" : TEXTO_TONO[tono];
  const Icono = tono === "si" ? CheckCircle2 : tono === "no" ? XCircle : CircleDot;
  return (
    <div className={`qcp__badge qcp__badge--${tono}`}>
      <Icono size={22} strokeWidth={2} aria-hidden />{texto}
    </div>
  );
}

/* Cómo se repartió la llamada: un tramo por etapa, del ancho de sus minutos y del color de su nota. */
function Reparto({ q, L }: { q: QcLlamada; L: InformeLeido | null }) {
  const tramos = (L?.linea ?? []).filter((t) => t.etapa && t.duracion && t.duracion > 0);
  if (!tramos.length) return null;
  const notaDe = (id: EtapaQc) => L?.etapas.find((x) => x.etapa === id)?.nota ?? (q[COLUMNA_NOTA[id]] as number | null | undefined) ?? null;
  const total = q.duracionMin ?? Math.round(tramos.reduce((a, t) => a + (t.duracion ?? 0), 0));
  const marcas = [...tramos].sort((a, b) => (b.duracion ?? 0) - (a.duracion ?? 0)).slice(0, 3)
    .filter((t) => t.desde).sort((a, b) => (a.desde ?? "").localeCompare(b.desde ?? "", undefined, { numeric: true }));
  return (
    <section>
      <h3 className="qcp__h">Cómo se repartió la llamada{total ? <span className="qcp__h-sub t-num">{total} min</span> : null}</h3>
      <div className="qcp__linea" role="img" aria-label="Minutos y nota de cada etapa">
        {tramos.map((t, i) => {
          const titulo = ETAPAS_QC.find((x) => x.id === t.etapa)?.titulo ?? t.nombre;
          const n = notaDe(t.etapa as EtapaQc);
          return <span key={i} style={{ flex: t.duracion ?? 1, background: COLOR[tonoNota(n)] }} title={`${titulo} · ${UNA.format(t.duracion ?? 0)} min · ${notaTxt(n)}`} />;
        })}
      </div>
      <div className="qcp__linea-et t-num">
        <span>00:00</span>
        {marcas.map((t, i) => <span key={i}>{(ETAPAS_QC.find((x) => x.id === t.etapa)?.titulo ?? t.nombre).split(" ")[0]} {t.desde}</span>)}
        {total ? <span>{total}:00</span> : <span />}
      </div>
      <div className="qcp__leyenda">
        <span><i style={{ background: COLOR.bien }} />8 a 10 · bien hecha</span>
        <span><i style={{ background: COLOR.med }} />5 a 7 · a medias</span>
        <span><i style={{ background: COLOR.mal }} />1 a 4 · floja o no la hizo</span>
      </div>
    </section>
  );
}

/* Los cuatro datos de un vistazo. */
function Datos({ q, L, inf }: { q: QcLlamada; L: InformeLeido | null; inf: InformeQc | null }) {
  const precio = L?.presentoPrecio?.si ?? null;
  const calif = L?.programa.calificaba ?? (inf ? (inf.calificacion.veredicto === "CALIFICADO" ? true : inf.calificacion.veredicto === "NO_CALIFICADO" ? false : null) : null);
  const pago = q.pago as { proximoPaso?: string | null } | null;
  const prox = limpio(L?.notas.find((n) => /pr[oó]ximo paso/i.test(n.clave))?.texto ?? pago?.proximoPaso ?? inf?.resultado?.proximoPaso ?? "");
  const sinProx = !prox || /^(ninguno|no hay|no qued|sin pr[oó]ximo|no se acord)/i.test(prox);
  const pct = L?.descubrimiento.prospectoPct ?? (typeof q.habloCloserPct === "number" ? 100 - q.habloCloserPct : null);
  return (
    <div className="qcp__datos">
      <Dato rotulo="Presentó el precio" valor={precio} />
      <Dato rotulo="Calificaba" valor={calif} />
      <div className={`qcp__dato${prox ? (sinProx ? " qcp__dato--mal" : " qcp__dato--bien") : ""}`} title={prox || undefined}>
        <span className="qcp__dato-rot">Próximo paso</span>
        <span className="qcp__dato-val">{!prox ? "—" : sinProx ? <><XCircle size={16} />Ninguno</> : <><CheckCircle2 size={16} />Acordado</>}</span>
      </div>
      <div className="qcp__dato">
        <span className="qcp__dato-rot">Habló el prospecto</span>
        <span className="qcp__dato-val t-num">{pct === null ? "—" : `${Math.round(pct)} %`}</span>
        {pct !== null && <span className="qcp__mini"><i style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} /></span>}
      </div>
    </div>
  );
}
function Dato({ rotulo, valor }: { rotulo: string; valor: boolean | null }) {
  return (
    <div className={`qcp__dato${valor === true ? " qcp__dato--bien" : valor === false ? " qcp__dato--mal" : ""}`}>
      <span className="qcp__dato-rot">{rotulo}</span>
      <span className="qcp__dato-val">{valor === null ? "—" : valor ? <><CheckCircle2 size={16} />Sí</> : <><XCircle size={16} />No</>}</span>
    </div>
  );
}

/* Cómo terminó: lo que muestra la llamada y lo que está cargado. Sin cargar, sólo el botón para cargarlo. */
function Resultado({ q }: { q: QcLlamada }) {
  const e = useEstado();
  const { acceso } = useAcceso();
  const cambiar = useCambiarEstado();
  const { estado: sync } = useSync();
  const s = q.sesionId ? e.sesiones.find((x) => x.id === q.sesionId) : undefined;
  const esperando = !s && Boolean(q.sesionId) && sync === "cargando";
  const cargado = s?.estadoLlamada ?? "";
  const sugerido = q.resultadoSugerido ?? "";
  const difiere = Boolean(cargado && sugerido && cargado !== sugerido);
  const puede = Boolean(s) && puedeEditar(acceso, "sesiones") && Boolean(sugerido) && sugerido !== "No es de venta" && sugerido !== cargado;
  const pago = q.pago as { montoTotal?: number | null; moneda?: string | null; pagadoEnLlamada?: number | null; metodo?: string | null; cuotas?: number | null } | null;
  return (
    <section>
      <h3 className="qcp__h">Cómo terminó</h3>
      <div className="qcp__termino">
        <div className="qcp__caja">
          <span className="qcp__rot">En la llamada {q.resultadoMinuto && <span className="qc-min">{q.resultadoMinuto}</span>}</span>
          <span className="qcp__valor">{sugerido || "—"}</span>
          {q.resultadoDetalle && <span className="qcp__det">{q.resultadoDetalle}</span>}
          {pago?.montoTotal ? (
            <span className="qcp__det t-num">
              {MONEDA(pago.montoTotal, pago.moneda)}{pago.cuotas && pago.cuotas > 1 ? ` en ${pago.cuotas} pagos` : ""}{pago.metodo ? ` · ${pago.metodo}` : ""}
              {pago.pagadoEnLlamada ? ` · pagó ${MONEDA(pago.pagadoEnLlamada, pago.moneda)} en la llamada` : ""}
            </span>
          ) : null}
        </div>
        <div className="qcp__caja" data-difiere={difiere ? "1" : "0"}>
          <span className="qcp__rot">En el CRM</span>
          {esperando ? <span className="qcp__valor t-subtle">Cargando…</span> : cargado ? <span className="qcp__valor">{cargado}</span> : !puede ? <span className="qcp__valor">Sin cargar</span> : null}
          {difiere && <span className="qcp__det">No coincide con la llamada. Puede ser que haya pagado después: revisalo.</span>}
          {puede && s && (
            <Button sm variante={cargado ? "secondary" : "primary"} icono={<Check size={14} />} onClick={() => cambiar(s, "estadoLlamada", sugerido)} className="qcp__cargar">
              {cargado ? `Cambiar a «${sugerido}»` : `Cargar «${sugerido}»`}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

/* La tira del seguimiento del informe anterior: una línea; se abre para ver cada prioridad. */
function Seguimiento({ L }: { L: InformeLeido }) {
  const { filas, texto, alarma } = L.seguimiento;
  if (!filas.length && !texto) return null;
  const estado = (e: string) => (/^\s*no aplic/i.test(e) ? "na" : /no ejecut|no cumpl|^\s*no\b/i.test(e) ? "no" : /parcial/i.test(e) ? "med" : /cumplid|ejecutad/i.test(e) ? "si" : "na");
  const aplican = filas.filter((f) => estado(f.estado) !== "na");
  const cumplidas = aplican.filter((f) => estado(f.estado) === "si").length;
  const linea = filas.length && !aplican.length ? "las prioridades anteriores no aplicaban en esta llamada" : filas.length ? `${cumplidas} de ${aplican.length} ${aplican.length === 1 ? "prioridad cumplida" : "prioridades cumplidas"}` : limpio(texto).replace(/^Seguimiento del informe anterior:?\s*/i, "");
  if (!filas.length) return <div className="qcp__seg"><History size={16} /><span><b>Seguimiento del informe anterior:</b> {linea}</span></div>;
  return (
    <details className="qcp__seg qcp__seg--abre">
      <summary><History size={16} /><span><b>Seguimiento del informe anterior:</b> {linea}{alarma ? ` · ${limpio(alarma)}` : ""}</span><ChevronDown size={16} className="qcp__chev" /></summary>
      <div className="qcp__seg-filas">
        {filas.map((f, i) => (
          <div key={i} className="qcp__seg-fila">
            <span className={`qcp__estado qcp__estado--${estado(f.estado)}`}>{limpio(f.estado)}</span>
            <div><div style={{ color: "var(--ink)" }}>{limpio(f.prioridad)}</div><div className="qcp__det"><ConMinutos texto={f.evidencia} /></div></div>
          </div>
        ))}
      </div>
    </details>
  );
}

/* ---------- las 7 etapas ---------- */

interface EtapaVista {
  id: EtapaQc; titulo: string; nota: number | null; na: boolean;
  desde: string | null; duracion: number | null;
  paso: string; cita: string | null; citaMin: string | null;
  frase: string | null; fraseNota: string;
}

function armarEtapas(q: QcLlamada, L: InformeLeido | null, inf: InformeQc | null): EtapaVista[] {
  return ETAPAS_QC.map((et) => {
    const le = L?.etapas.find((x) => x.etapa === et.id);
    const tr = L?.linea.find((x) => x.etapa === et.id);
    const de = L?.decir.find((x) => x.etapa === et.id);
    const corta = inf?.etapas.find((x) => x.etapa === et.id);
    const nota = le?.nota ?? (q[COLUMNA_NOTA[et.id]] as number | null | undefined) ?? corta?.nota ?? null;
    const ev = citaDe(le?.evidencia ?? "");
    const paso = limpio(de?.paso) || ev.texto || [corta?.bien, corta?.mal].filter(Boolean).join(" ");
    return {
      id: et.id, titulo: et.titulo, nota, na: Boolean(le?.na),
      desde: tr?.desde ?? corta?.minuto ?? null, duracion: tr?.duracion ?? null,
      paso, cita: ev.cita ?? corta?.cita ?? null, citaMin: ev.cita ? ev.minuto : corta?.minuto ?? null,
      frase: de?.frase ? limpio(de.frase) : corta?.fraseSugerida ?? null, fraseNota: limpio(de?.resto),
    };
  });
}

function Etapas({ q, L, inf }: { q: QcLlamada; L: InformeLeido | null; inf: InformeQc | null }) {
  const etapas = useMemo(() => armarEtapas(q, L, inf), [q, L, inf]);
  const peor = useMemo(() => {
    const con = etapas.filter((x) => x.nota !== null);
    return con.length ? con.reduce((a, b) => ((b.nota ?? 99) < (a.nota ?? 99) ? b : a)).id : null;
  }, [etapas]);
  const [abiertas, setAbiertas] = useState<Set<EtapaQc>>(() => new Set(peor ? [peor] : []));
  const alternar = (id: EtapaQc) => setAbiertas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <section>
      <h3 className="qcp__h">Las 7 etapas<span className="qcp__h-sub">contra el guion de Apicanta</span></h3>
      <div className="qcp__etapas">
        {etapas.map((x, i) => {
          const abierta = abiertas.has(x.id);
          const tono = tonoNota(x.nota);
          return (
            <div key={x.id} className={`qcp__etapa${abierta ? " qcp__etapa--abierta" : ""}`}>
              <button type="button" className="qcp__cabeza" aria-expanded={abierta} onClick={() => alternar(x.id)}>
                <span className="qcp__n t-num">{i + 1}</span>
                <span className="qcp__etapa-nombre">{x.titulo}{x.id === peor && <span className="qcp__peor">la más floja</span>}</span>
                <span className="qcp__tiempo t-num">{[x.desde, x.duracion !== null ? `${UNA.format(x.duracion)} min` : null].filter(Boolean).join(" · ")}</span>
                <span className="qcp__barrita"><i style={{ width: `${(x.nota ?? 0) * 10}%`, background: COLOR[tono] }} /></span>
                <span className={`qcp__pastilla qcp__pastilla--${tono} t-num`}>{x.nota === null ? "N/A" : notaTxt(x.nota)}</span>
                <ChevronDown size={16} className="qcp__chev" aria-hidden />
              </button>
              {abierta && (
                <div className="qcp__contenido">
                  <div className="qcp__col-a">
                    <div className="qcp__bloque">
                      <h4>Qué pasó</h4>
                      {x.paso ? <p><ConMinutos texto={x.paso} /></p> : <p>{x.nota === null ? "No aplicaba en esta llamada." : "Sin detalle."}</p>}
                      {x.cita && <p className="qcp__cita">«{x.cita}»{x.citaMin && <span className="qc-min">{x.citaMin}</span>}</p>}
                    </div>
                    <Extras id={x.id} L={L} inf={inf} />
                  </div>
                  <div className="qcp__col-b">
                    <div className="qcp__bloque">
                      <h4>Lo que tenía que decir</h4>
                      {x.frase ? <Decir texto={x.frase} nota={x.fraseNota} /> : <p>{x.nota !== null && x.nota >= 7.5 ? "Bien hecha: nada para cambiar." : "Sin frase para esta etapa."}</p>}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* Lo de más que lleva cada etapa abierta. */
function Extras({ id, L, inf }: { id: EtapaQc; L: InformeLeido | null; inf: InformeQc | null }) {
  if (id === "descubrimiento") return <ExtraDescubrimiento L={L} inf={inf} />;
  if (id === "inversion") return <ExtraPrograma L={L} />;
  if (id === "objeciones") return <ExtraObjeciones L={L} inf={inf} />;
  if (id === "cierre" && L?.referido) return <div className="qcp__bloque"><h4>Referido</h4><p><ConMinutos texto={L.referido} /></p></div>;
  return null;
}

function ExtraDescubrimiento({ L, inf }: { L: InformeLeido | null; inf: InformeQc | null }) {
  const puntos = L?.descubrimiento.puntos.length
    ? L.descubrimiento.puntos.map((p) => ({ titulo: limpio(p.punto), ok: p.ok, cita: limpio(p.cita) }))
    : inf ? PUNTOS_CHECKLIST.map((p) => { const c = inf.checklist.find((x) => x.punto === p.id); return { titulo: p.titulo, ok: Boolean(c?.cubierto), cita: c?.cita ?? "" }; }) : [];
  const pct = L?.descubrimiento.prospectoPct ?? (typeof inf?.habloCloserPct === "number" ? 100 - inf.habloCloserPct : null);
  const hechos = puntos.filter((p) => p.ok).length;
  return (
    <>
      {puntos.length > 0 && (
        <div className="qcp__bloque">
          <h4>Puntos del guion · {hechos} de {puntos.length}</h4>
          <div className="qcp__checklist">
            {puntos.map((p, i) => (
              <span key={i} className={`qcp__check qcp__check--${p.ok === true ? "si" : p.ok === false ? "no" : "na"}`} title={p.cita || undefined}>
                {p.ok === false ? <X size={14} /> : <Check size={14} />}{p.titulo}
              </span>
            ))}
          </div>
        </div>
      )}
      {pct !== null && (
        <div className="qcp__bloque">
          <h4>Quién habló{L?.descubrimiento.preguntas ? ` · ${limpio(L.descubrimiento.preguntas)} preguntas del closer` : ""}</h4>
          <div className="qcp__habla"><span style={{ flex: pct, background: "var(--success)" }} /><span style={{ flex: 100 - pct, background: "var(--surface-300)" }} /></div>
          <div className="qcp__habla-ref t-num"><span>Prospecto {Math.round(pct)} %</span><span>Closer {Math.round(100 - pct)} %</span></div>
        </div>
      )}
    </>
  );
}

function ExtraPrograma({ L }: { L: InformeLeido | null }) {
  const campos = (L?.programa.campos ?? []).filter((c) => !/para su perfil/i.test(c.clave));
  if (!campos.length) return null;
  return (
    <div className="qcp__bloque">
      <h4>Programa y pago</h4>
      <div className="qcp__pago">
        {campos.map((c, i) => <div key={i} className="qcp__pago-c"><span className="qcp__rot">{limpio(c.clave)}</span><span className="qcp__pago-v"><ConMinutos texto={c.texto} /></span></div>)}
      </div>
    </div>
  );
}

const MAX_OBJ = 4;
function ExtraObjeciones({ L, inf }: { L: InformeLeido | null; inf: InformeQc | null }) {
  const filas = L?.objeciones.filas.length
    ? L.objeciones.filas.map((o) => { const c = citaDe(o.cita); return { cat: limpio(o.categoria), cita: c.cita ?? limpio(o.cita), min: c.minuto, manejo: limpio(o.manejo), ok: /^s[ií]/i.test(limpio(o.resuelta)) ? "si" : /parcial/i.test(o.resuelta) ? "med" : "no", estado: limpio(o.resuelta).split(/[.,—–(]/)[0] }; })
    : (inf?.objeciones ?? []).map((o) => ({ cat: o.categoria, cita: o.cita, min: o.minuto, manejo: o.respuesta, ok: o.resuelta === "si" ? "si" : o.resuelta === "parcial" ? "med" : "no", estado: o.resuelta === "si" ? "Resuelta" : o.resuelta === "parcial" ? "Parcial" : "No" }));
  if (!filas.length) return null;
  const peor = L?.objeciones.peor ?? null;
  const iPeor = peor ? filas.findIndex((f) => f.cat.toLowerCase() === limpio(peor.categoria).toLowerCase() && f.ok !== "si") : -1;
  /* Se muestran las primeras y, si la peor quedaba afuera, va también. */
  const vistas = filas.map((f, i) => ({ ...f, i })).filter((f) => f.i < MAX_OBJ || f.i === iPeor).slice(0, MAX_OBJ + (iPeor >= MAX_OBJ ? 1 : 0));
  const resto = filas.filter((_, i) => !vistas.some((v) => v.i === i));
  const total = L?.objeciones.total ?? filas.length;
  /* Las que el modelo listó fuera de la tabla («Además de las cuatro de la tabla hubo otras…»). */
  const sueltas = (L?.objeciones.texto ?? "").split("\n").filter((l) => /^\s*[-*]\s+/.test(l)).map((l) => limpio(l.replace(/^\s*[-*]\s+/, "")).replace(/[;.]\s*$/, ""));
  const mas = [...resto.map((o) => `«${o.cita.length > 60 ? `${o.cita.slice(0, 58)}…` : o.cita}»${o.min ? ` ${o.min}` : ""}`), ...sueltas];
  const nMas = Math.max(mas.length, total - vistas.length);
  return (
    <>
      <div className="qcp__bloque">
        <h4>Las objeciones · {total} en total</h4>
        <div className="qcp__objs">
          {vistas.map((o) => (
            <div key={o.i} className={`qcp__obj${o.i === iPeor ? " qcp__obj--peor" : ""}`}>
              <span className="qcp__cat" title={o.cat.includes("(") ? o.cat : undefined}>{o.cat.split("(")[0].trim()}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ color: "var(--ink)" }}>«{o.cita}»{o.min && <span className="qc-min">{o.min}</span>}</div>
                {o.manejo && <div className="qcp__det"><ConMinutos texto={o.manejo} /></div>}
              </div>
              <span className={`qcp__estado qcp__estado--${o.ok}`}>{o.estado || "—"}</span>
            </div>
          ))}
        </div>
        {nMas > 0 && mas.length > 0 && <p className="qcp__mas">Y {nMas} más: <ConMinutos texto={mas.join(" · ")} /></p>}
      </div>
      {peor?.texto && (
        <div className="qcp__bloque">
          <h4>Por qué se le escapó la de {limpio(peor.categoria).toLowerCase()}</h4>
          <p><ConMinutos texto={peor.texto} /></p>
        </div>
      )}
    </>
  );
}

function Decir({ texto, nota }: { texto: string; nota?: string }) {
  const toast = useToast();
  return (
    <div className="qc-decir">
      <span className="qc-decir__txt">{texto}{nota ? <span className="qcp__decir-nota"> ({nota})</span> : null}</span>
      <IconButton etiqueta="Copiar la frase" onClick={() => { void navigator.clipboard?.writeText(texto); toast("Frase copiada."); }}><Copy size={14} /></IconButton>
    </div>
  );
}

/* ---------- abajo de todo ---------- */

function Notas({ L, md }: { L: InformeLeido | null; md: string | null }) {
  const notas = L?.notas ?? [];
  const crudas = !notas.length && md ? partesInforme(md).notas : null;
  if (!notas.length && !crudas) return null;
  return (
    <details className="qcp__notas">
      <summary><NotebookText size={16} />Notas del prospecto<span className="qcp__h-sub">para la próxima llamada y Servicio</span><ChevronDown size={16} className="qcp__chev" /></summary>
      {notas.length ? (
        <dl>{notas.map((n, i) => <React.Fragment key={i}><dt>{limpio(n.clave)}</dt><dd><ConMinutos texto={n.texto} /></dd></React.Fragment>)}</dl>
      ) : <div className="qcp__notas-md"><Markdown texto={crudas ?? ""} className="qc-md" /></div>}
    </details>
  );
}

function Proxima({ q, L }: { q: QcLlamada; L: InformeLeido | null }) {
  const prios = L?.prioridades.length
    ? L.prioridades.map((p) => ({ titulo: limpio(p.titulo), texto: p.texto, frase: p.frase ? limpio(p.frase) : null }))
    : q.prioridades.map((p) => ({ titulo: p.titulo, texto: `${p.porque}${p.minuto ? ` [${p.minuto}]` : ""}`, frase: p.fraseSugerida || null }));
  if (!prios.length) return null;
  return (
    <section className="qcp__proxima">
      <h3 className="qcp__h"><Target size={16} strokeWidth={1.5} />Para la próxima llamada de {primerNombre(q.closer ?? L?.closer)}</h3>
      <div className="qcp__prios">
        {prios.slice(0, 3).map((p, i) => (
          <div key={i} className="qcp__prio">
            <span className="qcp__prio-n t-num">{i + 1}</span>
            <h4>{p.titulo}</h4>
            {p.texto && <p><ConMinutos texto={p.texto} /></p>}
            {p.frase && <Decir texto={p.frase} />}
          </div>
        ))}
      </div>
    </section>
  );
}

function InformeCompleto({ md }: { md: string }) {
  const [ver, setVer] = useState(false);
  const { informe } = useMemo(() => partesInforme(md), [md]);
  return (
    <div className="qcp__completo">
      <button type="button" className="qcp__link" aria-expanded={ver} onClick={() => setVer((v) => !v)}>
        <FileText size={14} />{ver ? "Ocultar el informe completo" : "Ver informe completo"}
      </button>
      {ver && <div className="qc-largo"><Markdown texto={informe} className="qc-md" /></div>}
    </div>
  );
}

export function LinkFathom({ url }: { url?: string | null }) {
  if (!url) return null;
  return <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver en Fathom</a>;
}
