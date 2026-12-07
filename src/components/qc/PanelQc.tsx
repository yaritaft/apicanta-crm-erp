"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import { Check, ChevronRight, Copy, ExternalLink, Flag, ListChecks, MessageSquareQuote, ShieldQuestion, Sparkles, Target, X } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Button, IconButton } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import { useCambiarEstado } from "@/components/estados/EstadoLlamada";
import { useEstado } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { traerInforme, useQc } from "@/lib/qc/cliente";
import { ETAPAS_QC, PUNTOS_CHECKLIST, type InformeQc, type QcLlamada } from "@/lib/qc/prompt";
import { estiloNota, NotaPill, textoNota } from "./escala";

/* ==================================================================
   El informe de una llamada, como una página de Notion: arriba la nota y
   la lectura de 90 segundos; después cómo terminó (lo que muestra la
   llamada al lado de lo que se cargó, con un botón para cargarlo), las 3
   cosas a corregir con la frase para decir, las etapas una por una, las
   objeciones, el descubrimiento y las frases del prospecto.
   Se abre desde la celda del CRM y desde la hoja global: abrirQc(id).
   ================================================================== */

let abierto: string | null = null;
const oyentes = new Set<() => void>();
export function abrirQc(id: string | null) { abierto = id; oyentes.forEach((f) => f()); }
const useAbierto = () => useSyncExternalStore((cb) => { oyentes.add(cb); return () => oyentes.delete(cb); }, () => abierto, () => null);

const FECHA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const MONEDA = (n: number, m?: string | null) => `${m && m.toUpperCase() !== "USD" ? m.toUpperCase() : "US$"} ${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(n)}`;
const TEXTO_RESUELTA = { si: "Resuelta", parcial: "Parcial", no: "No resuelta" } as const;
const TEXTO_VEREDICTO = { CALIFICADO: "Calificado", NO_VERIFICADO: "No verificado", NO_CALIFICADO: "No calificado" } as const;

/* Va una sola vez por pantalla: la del CRM y la hoja global. */
export function PanelQc() {
  const id = useAbierto();
  const { lista } = useQc();
  const q = id ? lista.find((x) => x.id === id) ?? null : null;
  return (
    <Drawer
      abierto={Boolean(id)} onCerrar={() => abrirQc(null)} titulo={q ? `QC · ${q.prospecto ?? "Llamada"}` : "QC de la llamada"}
      cabecera={q ? <Cabecera q={q} /> : undefined}
    >
      {id && (q ? <Informe key={q.id} q={q} /> : <p className="t-sm t-subtle">No se encontró el análisis de esta llamada.</p>)}
    </Drawer>
  );
}

function Cabecera({ q }: { q: QcLlamada }) {
  const e = useEstado();
  const link = q.sesionId ? e.sesiones.find((s) => s.id === q.sesionId)?.grabacion : undefined;
  return (
    <div className="qc-inf__cab">
      <NotaPill n={q.notaGeneral} grande titulo="Nota general de la llamada" />
      <div style={{ minWidth: 0 }}>
        <h2 className="t-h2 truncate">{q.prospecto || "Sin nombre"}</h2>
        <div className="qc-inf__meta">
          <span>{q.closer ?? "Sin closer"}</span>
          {q.fecha && <span className="t-num">{FECHA.format(new Date(q.fecha))}</span>}
          {q.duracionMin ? <span className="t-num">{q.duracionMin} min</span> : null}
          <LinkFathom url={link} />
        </div>
      </div>
    </div>
  );
}

function Informe({ q }: { q: QcLlamada }) {
  const [inf, setInf] = useState<InformeQc | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    traerInforme(q.id).then((i) => { if (vivo) setInf(i); }).catch((e: Error) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [q.id]);

  if (q.estado !== "listo") {
    const t = q.estado === "omitida" ? `No se analizó: ${q.motivoOmitida ?? "no es una llamada de venta"}.`
      : q.estado === "error" ? `El análisis falló: ${q.error ?? "error desconocido"}. Se reintenta solo.`
      : "Se está analizando. Tarda un par de minutos.";
    return <p className="t-sm t-muted">{t}</p>;
  }
  if (error) return <p className="t-sm" style={{ color: "var(--danger)" }}>No se pudo traer el informe: {error}</p>;

  return (
    <div className="qc-inf">
      {q.resumen && <p className="qc-inf__lectura">{q.resumen}</p>}
      <Resultado q={q} />
      {q.prioridades.length > 0 && (
        <section className="qc-inf__sec">
          <h3 className="qc-inf__h"><Target size={16} strokeWidth={1.5} />Las 3 cosas para la próxima</h3>
          <ol className="qc-prio">
            {q.prioridades.map((p, i) => (
              <li key={i}>
                <div style={{ minWidth: 0 }}>
                  <div className="qc-prio__t">{p.titulo} {p.minuto && <span className="qc-min">{p.minuto}</span>}</div>
                  <p className="qc-prio__p">{p.porque}</p>
                  <Decir texto={p.fraseSugerida} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {inf === undefined ? <Cargando /> : inf && (
        <>
          <Etapas inf={inf} />
          <Objeciones inf={inf} />
          <Checklist inf={inf} />
          {inf.frasesNoCompra.length > 0 && (
            <section className="qc-inf__sec">
              <h3 className="qc-inf__h"><MessageSquareQuote size={16} strokeWidth={1.5} />Lo que dijo el prospecto al dudar</h3>
              {inf.frasesNoCompra.map((f, i) => (
                <p key={i} className="qc-cita"><span className="qc-min">{f.minuto}</span> <q>{f.cita}</q> · {f.tema}</p>
              ))}
            </section>
          )}
          <section className="qc-inf__sec">
            <h3 className="qc-inf__h"><ShieldQuestion size={16} strokeWidth={1.5} />Calificación: {TEXTO_VEREDICTO[inf.calificacion.veredicto]}</h3>
            <p className="qc-cita">{inf.calificacion.porque}</p>
          </section>
          {inf.fortalezas.length > 0 && (
            <section className="qc-inf__sec">
              <h3 className="qc-inf__h"><Sparkles size={16} strokeWidth={1.5} />Lo que salió bien</h3>
              {inf.fortalezas.map((f, i) => <p key={i} className="qc-cita">{f}</p>)}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Cargando() {
  return <div className="qc-cargando" aria-label="Cargando el informe"><span style={{ width: "70%" }} /><span /><span style={{ width: "85%" }} /><span style={{ width: "55%" }} /></div>;
}

function Decir({ texto }: { texto: string }) {
  const toast = useToast();
  return (
    <div className="qc-decir">
      <span className="qc-decir__txt">{texto}</span>
      <IconButton etiqueta="Copiar la frase" onClick={() => { void navigator.clipboard?.writeText(texto); toast("Frase copiada."); }}><Copy size={14} /></IconButton>
    </div>
  );
}

/* Cómo terminó: lo que muestra la llamada y lo que está cargado. Si no hay nada cargado (o es distinto), se carga con un toque. */
function Resultado({ q }: { q: QcLlamada }) {
  const e = useEstado();
  const { acceso } = useAcceso();
  const cambiar = useCambiarEstado();
  const s = q.sesionId ? e.sesiones.find((x) => x.id === q.sesionId) : undefined;
  const cargado = s?.estadoLlamada ?? "";
  const sugerido = q.resultadoSugerido ?? "";
  const difiere = Boolean(cargado && sugerido && cargado !== sugerido);
  const puede = Boolean(s) && puedeEditar(acceso, "sesiones") && sugerido && sugerido !== "No es de venta" && sugerido !== cargado;
  const pago = q.pago as { montoTotal?: number | null; moneda?: string | null; pagadoEnLlamada?: number | null; metodo?: string | null; cuotas?: number | null; proximoPaso?: string | null } | null;
  return (
    <section className="qc-inf__sec">
      <h3 className="qc-inf__h"><Flag size={16} strokeWidth={1.5} />Cómo terminó</h3>
      <div className="qc-res">
        <div className="qc-res__caja">
          <span className="qc-res__label">En la llamada {q.resultadoMinuto && <span className="qc-min">{q.resultadoMinuto}</span>}</span>
          <span className="qc-res__valor">{sugerido || "—"}</span>
          {q.resultadoDetalle && <span className="qc-res__det">{q.resultadoDetalle}</span>}
          {pago?.montoTotal ? (
            <span className="qc-res__det t-num">
              {MONEDA(pago.montoTotal, pago.moneda)}{pago.cuotas && pago.cuotas > 1 ? ` en ${pago.cuotas} pagos` : ""}{pago.metodo ? ` · ${pago.metodo}` : ""}
              {pago.pagadoEnLlamada ? ` · pagó ${MONEDA(pago.pagadoEnLlamada, pago.moneda)} en la llamada` : ""}
            </span>
          ) : null}
          {pago?.proximoPaso && <span className="qc-res__det">Próximo paso: {pago.proximoPaso}</span>}
        </div>
        <div className="qc-res__caja" data-difiere={difiere ? "1" : "0"}>
          <span className="qc-res__label">Cargado en el CRM</span>
          <span className="qc-res__valor">{cargado || "Sin cargar"}</span>
          {difiere && <span className="qc-res__det">No coincide con la llamada. Puede ser que haya pagado después: revisalo.</span>}
          {puede && s && (
            <div style={{ marginTop: 6 }}>
              <Button sm variante={cargado ? "secondary" : "primary"} icono={<Check size={14} />} onClick={() => cambiar(s, "estadoLlamada", sugerido)}>
                {cargado ? `Cambiar a «${sugerido}»` : `Cargar «${sugerido}»`}
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Etapas({ inf }: { inf: InformeQc }) {
  const por = new Map(inf.etapas.map((e) => [e.etapa, e]));
  return (
    <section className="qc-inf__sec">
      <h3 className="qc-inf__h"><ListChecks size={16} strokeWidth={1.5} />Etapa por etapa</h3>
      <div>
        {ETAPAS_QC.map((et) => {
          const x = por.get(et.id);
          const n = x?.nota ?? null;
          return (
            <details key={et.id} className="qc-acor">
              <summary>
                <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <span className="t-sm" style={{ color: "var(--ink)", fontWeight: 500 }}>{et.titulo}</span>
                  {x?.minuto && <span className="qc-min">{x.minuto}</span>}
                </span>
                <span className="qc-nota" style={estiloNota(n)}>{textoNota(n)}</span>
                <ChevronRight size={16} />
              </summary>
              <div className="qc-acor__body">
                {n === null && <span>No aplicaba en esta llamada.</span>}
                {x?.bien && <span><b>Bien:</b> {x.bien}</span>}
                {x?.mal && <span><b>A corregir:</b> {x.mal}</span>}
                {x?.cita && <span className="qc-cita"><q>{x.cita}</q></span>}
                {x?.fraseSugerida && <Decir texto={x.fraseSugerida} />}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

function Objeciones({ inf }: { inf: InformeQc }) {
  if (!inf.objeciones.length) return null;
  return (
    <section className="qc-inf__sec">
      <h3 className="qc-inf__h"><ShieldQuestion size={16} strokeWidth={1.5} />Objeciones ({inf.objeciones.length})</h3>
      {inf.objeciones.map((o, i) => (
        <div key={i} className="qc-obj">
          <div className="qc-obj__fila">
            <span className="qc-pill qc-pill--neutro">{o.categoria}</span>
            <span className={`qc-pill qc-pill--${o.resuelta}`}>{TEXTO_RESUELTA[o.resuelta]}</span>
            <span className={`qc-pill ${o.siguioMarco ? "qc-pill--si" : "qc-pill--no"}`}>{o.siguioMarco ? <Check size={12} /> : <X size={12} />}Marco</span>
            <span className="qc-min">{o.minuto}</span>
          </div>
          <p className="qc-cita"><q>{o.cita}</q></p>
          <p className="qc-cita"><b style={{ color: "var(--ink)" }}>Qué hizo:</b> {o.respuesta}</p>
          {o.mejorRespuesta && <Decir texto={o.mejorRespuesta} />}
        </div>
      ))}
    </section>
  );
}

function Checklist({ inf }: { inf: InformeQc }) {
  const por = new Map(inf.checklist.map((c) => [c.punto, c]));
  const hechos = inf.checklist.filter((c) => c.cubierto).length;
  return (
    <section className="qc-inf__sec">
      <h3 className="qc-inf__h"><ListChecks size={16} strokeWidth={1.5} />Descubrimiento: {hechos} de {PUNTOS_CHECKLIST.length}</h3>
      <div className="qc-check">
        {PUNTOS_CHECKLIST.map((p) => {
          const c = por.get(p.id);
          const ok = Boolean(c?.cubierto);
          return (
            <span key={p.id} className="qc-check__item" data-ok={ok ? "1" : "0"} title={c?.cita ? `${c.minuto ?? ""} «${c.cita}»` : ok ? "" : "No lo preguntó"}>
              {ok ? <Check size={14} /> : <X size={14} />}<span>{p.titulo}</span>
            </span>
          );
        })}
      </div>
    </section>
  );
}

export function LinkFathom({ url }: { url?: string | null }) {
  if (!url) return null;
  return <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver en Fathom</a>;
}
