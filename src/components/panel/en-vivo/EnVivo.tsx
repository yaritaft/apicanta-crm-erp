"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown, ArrowUp, ChartLine, DollarSign, Expand, Filter, LayoutGrid, Minimize, Phone, Receipt, Repeat, Share2,
  LifeBuoy, Sparkles, Target, Trophy,
} from "lucide-react";
import { useCopiaALaVista, useEstado, ultimaCargaDeLaNube } from "@/lib/store";
import { deCuandoSon } from "@/lib/de-cuando";
import { iniciales, money, num, pct } from "@/lib/format";
import type { Moneda } from "@/lib/types";
import {
  acumuladoDelMes, DIAS_DEL_MAPA, DIAS_MAPA, DIAS_MAPA_LARGO, embudoVivo, equipoEn, HORAS_MAPA, hoyVivo,
  mapaDeHoras, mapaDeOrigen, numerosVivo, PERIODOS_VIVO, rangoElegido, resellsVivo, SIN_FUENTE, ticketVivo, ventasPorEmbudo,
  type Acumulado, type FilaCloser, type IdNumero, type NumeroVivo, type PeriodoVivo, type RangoVivo, type ResultadoMentoria,
} from "@/lib/en-vivo";
import { rangoDePreset, type RangoFechas } from "@/components/ui/DateRangePicker";
import type { FiltroKpi } from "@/lib/kpis";
import { plataCorta } from "@/components/panel/graficos/comun";
import { useEnVivo } from "./useEnVivo";
import "./en-vivo.css";

/* El Dashboard en vivo (Santi, 07/12): hoy, la semana o el mes del equipo
   comercial en una pantalla que se actualiza sola. Todas las cuentas son las
   de siempre (lib/en-vivo.ts dice de dónde sale cada una). */

const ICONO = { size: 15, strokeWidth: 1.5, "aria-hidden": true } as const;

export function EnVivo({ moneda, rango, onRango, filtro, segmento, verCobranza, verVentas, puedeVerPanel, actualizando }: {
  moneda: Moneda;
  /* Las fechas del selector de arriba (el de todo el Dashboard) y sus atajos Hoy, Semana y Mes. */
  rango: RangoFechas;
  onRango: (r: RangoFechas) => void;
  /* El embudo o webinar de arriba, y su nombre. */
  filtro: FiltroKpi;
  segmento: string;
  /* Sin cobranza no se ve la plata cobrada; sin ventas, lo facturado. */
  verCobranza: boolean;
  verVentas: boolean;
  /* Un dueño puede abrir el panel de cada closer. */
  puedeVerPanel: boolean;
  actualizando: boolean;
}) {
  const e = useEstado();
  const conectado = useEnVivo();
  /* El reloj corre cada minuto: lo que ya pasó (una llamada, el día) no se queda atrás. */
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setAhora(Date.now()), 60_000); return () => window.clearInterval(t); }, []);

  const hoy = hoyVivo(ahora);
  const rv = useMemo(() => rangoElegido(rango.desde, rango.hasta, hoy), [rango.desde, rango.hasta, hoy]);
  const periodo = rv.periodo;
  const general = !filtro.embudoId && !filtro.webinarId && !filtro.programa;
  const d = useMemo(() => {
    const equipo = equipoEn(e, rv, ahora, filtro);
    const miembros = equipo.closers.map((c) => c.miembro);
    return {
      nums: numerosVivo(e, rv, ahora, filtro),
      embudo: embudoVivo(e, rv, ahora, filtro),
      ticket: ticketVivo(e, rv, ahora, filtro),
      equipo,
      acum: acumuladoDelMes(e, hoy, ahora, filtro),
      horas: mapaDeHoras(e, hoy, ahora, filtro),
      origen: mapaDeOrigen(e, rv, miembros, ahora, filtro),
      /* De qué embudo vienen las ventas y los resells (que no tienen embudo) sólo se miran con todo el negocio. */
      embudos: general ? ventasPorEmbudo(e, rv, ahora) : [],
      deResell: general ? resellsVivo(e, rv, miembros, ahora) : null,
    };
  }, [e, rv, hoy, ahora, filtro, general]);

  const M = (n: number) => money(n, moneda, 0);
  const caja = useRef<HTMLDivElement>(null);
  const [completa, setCompleta] = useState(false);
  useEffect(() => {
    const f = () => setCompleta(document.fullscreenElement === caja.current);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const pantallaCompleta = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void caja.current?.requestFullscreen?.();
  };

  const fechas = periodo === "hoy" ? `Hoy, ${fechaLarga(hoy)}` : periodo === "semana" ? `Del lunes ${diaMes(rv.desde)} a hoy` : periodo === "mes" ? `${rv.titulo}, del 1 al ${Number(hoy.slice(8))}` : rv.titulo;
  const subtitulo = `${fechas}${general ? "" : ` · ${segmento}`}${rv.hasta === hoy ? " · se actualiza solo" : ""}`;
  const atajo = (p: PeriodoVivo) => { const r = rangoDePreset(p, null); if (r) onRango(r); };

  return (
    <div className="ev" ref={caja}>
      <div className="ev-barra">
        <div className="ev-barra__izq">
          <Actualizado conectado={conectado} actualizando={actualizando} />
          <span className="ev-sub">{subtitulo}</span>
        </div>
        <div className="ev-barra__der">
          {/* Atajos al selector de fechas de arriba; con otras fechas no queda ninguno marcado. */}
          <div className="gr-selector" role="radiogroup" aria-label="Atajos de fechas">
            {PERIODOS_VIVO.map((p, i) => (
              <button
                key={p.id} type="button" className="gr-selector__op" role="radio" aria-checked={p.id === periodo}
                tabIndex={p.id === periodo || (periodo === "rango" && i === 0) ? 0 : -1} onClick={() => atajo(p.id)}
              >
                {p.titulo}
              </button>
            ))}
          </div>
          <button type="button" className="dp-pill" onClick={pantallaCompleta} title="Para dejarlo en una tele o un monitor aparte">
            {completa ? <Minimize {...ICONO} /> : <Expand {...ICONO} />}
            {completa ? "Salir" : "Pantalla completa"}
          </button>
        </div>
      </div>

      <Numeros nums={d.nums} rv={rv} hoy={hoy} M={M} verCobranza={verCobranza} verVentas={verVentas} ticket={d.ticket} embudo={d.embudo} acum={periodo === "mes" ? d.acum : null} />

      <div className={verCobranza ? "ev-fila" : ""}>
        {verCobranza && <CashDelMes acum={d.acum} hoy={hoy} moneda={moneda} />}
        <Embudo d={d.embudo} cobrado={d.equipo.total.r.cobrado} verCobranza={verCobranza} titulo={rv.titulo} M={M} />
      </div>

      <Closers filas={d.equipo.closers} total={d.equipo.total} conResells={general} titulo={rv.titulo} M={M} verCobranza={verCobranza} verVentas={verVentas} puedeVerPanel={puedeVerPanel} />

      <div className="ev-fila ev-fila--mitad">
        <MapaHoras m={d.horas} />
        <MapaOrigen m={d.origen} />
      </div>

      {d.deResell && (
        <div className="ev-fila ev-fila--par">
          <DeDonde xs={d.embudos} M={M} verCobranza={verCobranza} />
          <Resells r={d.deResell} M={M} verCobranza={verCobranza} titulo={rv.titulo} />
        </div>
      )}
    </div>
  );
}

/* ---------- «En vivo · actualizado hace…» ---------- */

function Actualizado({ conectado, actualizando }: { conectado: boolean; actualizando: boolean }) {
  const [, tic] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tic((x) => x + 1), 5_000); return () => window.clearInterval(t); }, []);
  const cuando = ultimaCargaDeLaNube();
  const hace = cuando ? haceCuanto(Date.now() - cuando) : null;
  const copia = useCopiaALaVista();
  /* La copia del navegador no es «en vivo» ni «al día»: se dice de cuándo es. */
  if (copia) {
    return (
      <span className="ev-vivo" role="status"><span className="ev-pulso" aria-hidden />Datos de {deCuandoSon(copia.traidoEn, new Date())}{actualizando ? " · Actualizando…" : ""}</span>
    );
  }
  const texto = actualizando ? "Actualizando…" : hace ? `actualizado ${hace}` : "";
  return (
    <span className={`ev-vivo${conectado ? " ev-vivo--on" : ""}`} role="status" aria-live="polite" title="Las llamadas llegan al instante; las ventas y los cobros, cada minuto">
      <span className="ev-pulso" aria-hidden />
      {conectado ? "En vivo" : "Al día"}{texto ? ` · ${texto}` : ""}
    </span>
  );
}

function haceCuanto(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 10) return "recién";
  if (s < 60) return `hace ${Math.floor(s / 5) * 5} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`;
}

/* ---------- Los números de arriba ---------- */

const TITULO_NUM: Record<IdNumero, { titulo: string; icono: React.ReactNode }> = {
  cash: { titulo: "Cash collected", icono: <DollarSign {...ICONO} /> },
  facturado: { titulo: "Facturado", icono: <Receipt {...ICONO} /> },
  ventas: { titulo: "Ventas", icono: <Target {...ICONO} /> },
  cierre: { titulo: "Cierre mentoría", icono: <Trophy {...ICONO} /> },
  downsell: { titulo: "Cierre downsell", icono: <LifeBuoy {...ICONO} /> },
  show: { titulo: "Show rate", icono: <Phone {...ICONO} /> },
};

type Delta = { texto: string; clase: "sube" | "baja" | "igual" };

function deltaDe(id: IdNumero, v: number | null, p: number | null): Delta | null {
  if (v === null || p === null) return null;
  if (id === "cierre" || id === "downsell" || id === "show") {
    const dif = Math.round((v - p) * 10) / 10;
    return { texto: `${num(Math.abs(dif), 1)} pp`, clase: dif > 0 ? "sube" : dif < 0 ? "baja" : "igual" };
  }
  if (id === "ventas") {
    const dif = v - p;
    return { texto: `${dif > 0 ? "+" : dif < 0 ? "−" : ""}${num(Math.abs(dif))}`, clase: dif > 0 ? "sube" : dif < 0 ? "baja" : "igual" };
  }
  if (p === 0) return null;
  const c = Math.round(((v - p) / Math.abs(p)) * 100);
  return { texto: `${num(Math.abs(c))}%`, clase: c > 0 ? "sube" : c < 0 ? "baja" : "igual" };
}

function Numeros({ nums, rv, hoy, M, verCobranza, verVentas, ticket, embudo, acum }: {
  nums: NumeroVivo[];
  rv: RangoVivo;
  hoy: string;
  M: (n: number) => string;
  verCobranza: boolean;
  verVentas: boolean;
  ticket: number | null;
  embudo: ReturnType<typeof embudoVivo>;
  acum: Acumulado | null;
}) {
  const visibles = nums.filter((n) => (n.id === "cash" ? verCobranza : n.id === "facturado" || n.id === "ventas" ? verVentas : true));
  const fmt = (id: IdNumero, v: number | null) => (v === null ? "—" : id === "cash" || id === "facturado" ? M(v) : id === "ventas" ? num(v) : pct(v, 1));
  const r = embudo.r;
  const cp = embudo.cierre;
  const detalle: Record<IdNumero, string> = {
    cash: `Cobrado ${rv.periodo === "hoy" ? "hoy" : rv.periodo === "semana" ? "esta semana" : rv.periodo === "mes" ? `en ${rv.titulo.toLowerCase()}` : rv.titulo[0].toLowerCase() + rv.titulo.slice(1)}`,
    facturado: ticket !== null ? `Ticket promedio ${M(ticket)}` : "Sin ventas todavía",
    ventas: r.showUps > 0 ? `De ${num(r.showUps)} llamadas que se hicieron` : "Ninguna llamada hecha todavía",
    cierre: r.showUps > 0 ? `${num(cp.mentorias)} de ${num(r.showUps)} que vinieron` : "Ninguna llamada hecha todavía",
    downsell: r.showUps > 0
      ? `${num(cp.downsells)} de ${num(r.showUps)}${cp.pctRescate !== null && cp.downsells > 0 ? ` · ${pct(cp.pctRescate, 0)} de los que no compraron` : ""}`
      : "Ninguna llamada hecha todavía",
    show: r.pasaron > 0 ? `${num(r.showUps)} de ${num(r.pasaron)} vinieron a la llamada` : "Ninguna llamada pasó todavía",
  };
  const terminaHoy = rv.periodo !== "rango" || rv.hasta === hoy;
  const etiquetaDia = (dia: string, i: number, n: number) => {
    if (i === n - 1 && terminaHoy) return "Hoy";
    if (n > 14) { const x = Number(dia.slice(8)); return x === 1 || (x % 5 === 0 && x < 30) ? String(x) : ""; }
    return DIAS_MAPA[(new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7];
  };
  return (
    <div className="ev-kpis" style={{ "--ev-n": visibles.length } as React.CSSProperties}>
      {visibles.map((n) => {
        /* Hoy va por la mitad: contra el día entero de la semana pasada daría «−100%» a la mañana. Se muestra el número, sin flecha. */
        const dt = rv.periodo === "hoy" ? null : deltaDe(n.id, n.valor, n.previo);
        const tope = Math.max(0, ...n.porDia.map((x) => x ?? 0));
        const hoyV = n.porDia[n.porDia.length - 1];
        const cols = { gridTemplateColumns: `repeat(${n.porDia.length}, minmax(0, 1fr))` };
        const objetivo = n.id === "cash" && acum?.objetivo ? acum.objetivo : null;
        return (
          <div key={n.id} className={`ev-card ev-kpi${n.id === "cash" ? " ev-kpi--heroe" : ""}`}>
            <div className="ev-kpi__et" title={TITULO_NUM[n.id].titulo}>{TITULO_NUM[n.id].icono}{TITULO_NUM[n.id].titulo}</div>
            <div className="ev-kpi__val" title={fmt(n.id, n.valor)}>{fmt(n.id, n.valor)}</div>
            <div className="ev-kpi__det" title={detalle[n.id]}>{detalle[n.id]}</div>
            {objetivo !== null && n.valor !== null && (
              <>
                <div className="ev-meta"><i style={{ width: `${Math.min(100, (n.valor / objetivo) * 100)}%` }} /></div>
                <div className="ev-meta-txt"><span>{pct((n.valor / objetivo) * 100, 0)} del objetivo</span><span>{M(objetivo)}</span></div>
              </>
            )}
            <div className="ev-cmp" title={`${rv.previo.titulo}: ${fmt(n.id, n.previo)}`}>
              {dt ? (
                <span className={`ev-delta ev-delta--${dt.clase}`}>
                  {dt.clase === "sube" ? <ArrowUp size={12} aria-hidden /> : dt.clase === "baja" ? <ArrowDown size={12} aria-hidden /> : null}
                  {dt.texto}
                </span>
              ) : null}
              <span>{rv.periodo === "hoy" ? `${rv.previo.titulo[0].toUpperCase()}${rv.previo.titulo.slice(1)}, el día entero` : `vs. ${rv.previo.titulo}`}{n.previo !== null ? `: ${fmt(n.id, n.previo)}` : ""}</span>
            </div>
            {rv.dias.length > 0 && <div className="ev-dias">
              <div className="ev-dias__t"><span>Día por día</span><b>{terminaHoy ? "Hoy" : `El ${diaMes(rv.dias[rv.dias.length - 1])}`}: {fmt(n.id, hoyV ?? null)}</b></div>
              <div className="ev-bars" style={cols}>
                {n.porDia.map((x, i) => (
                  <i
                    key={rv.dias[i]} className={i === n.porDia.length - 1 && terminaHoy ? "ev-hoy" : x === null ? "ev-nada" : undefined}
                    style={{ height: x === null || tope === 0 ? "2px" : `${Math.max(6, (x / tope) * 100)}%` }}
                    title={`${diaMes(rv.dias[i])}: ${fmt(n.id, x)}`}
                  />
                ))}
              </div>
              <div className="ev-ejes" style={cols} aria-hidden>
                {rv.dias.map((dia, i) => <span key={dia} className={i === rv.dias.length - 1 && terminaHoy ? "ev-hoy" : undefined}>{etiquetaDia(dia, i, rv.dias.length)}</span>)}
              </div>
            </div>}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Cash acumulado del mes ---------- */

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const NOMBRE_MES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

function escalaLinda(max: number): number[] {
  if (max <= 0) return [0];
  const paso0 = max / 4;
  const pot = 10 ** Math.floor(Math.log10(paso0));
  const paso = [1, 2, 2.5, 5, 10].map((k) => k * pot).find((k) => k >= paso0) ?? 10 * pot;
  return Array.from({ length: Math.ceil(max / paso) + 1 }, (_, i) => i * paso);
}

function CashDelMes({ acum, hoy, moneda }: { acum: Acumulado; hoy: string; moneda: Moneda }) {
  const [sobre, setSobre] = useState<number | null>(null);
  const m = Number(hoy.slice(5, 7));
  const mp = m === 1 ? 12 : m - 1;
  const nHoy = acum.actual.length;
  const va = acum.actual[nHoy - 1] ?? 0;
  const proy = acum.proyeccion;
  const tope = Math.max(...acum.actual, ...acum.anterior, proy ?? 0, acum.objetivo ?? 0, 1);
  const ticks = escalaLinda(tope * 1.05);
  const max = ticks[ticks.length - 1];
  const W = 700, H = 270, L = 64, R = 14, T = 16, B = 26;
  const N = Math.max(acum.diasDelMes, acum.anterior.length);
  const x = (dia: number) => L + ((dia - 1) * (W - L - R)) / Math.max(1, N - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const linea = (xs: number[], desde = 1) => xs.map((v, i) => `${i ? "L" : "M"}${x(i + desde).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const proyeccion = proy !== null && nHoy < acum.diasDelMes
    ? Array.from({ length: acum.diasDelMes - nHoy + 1 }, (_, i) => va + ((proy - va) * i) / (acum.diasDelMes - nHoy))
    : [];
  const anteriorAlDia = acum.anterior[Math.min(nHoy, acum.anterior.length) - 1] ?? 0;
  const contra = anteriorAlDia > 0 ? Math.round(((va - anteriorAlDia) / anteriorAlDia) * 100) : null;
  const P = (n: number) => money(n, moneda, 0);
  const PC = (n: number) => plataCorta(n, moneda);
  const marcas = [1, 5, 10, 15, 20, 25, acum.diasDelMes].filter((v, i, a) => a.indexOf(v) === i);

  const mover = (ev: React.MouseEvent<SVGRectElement>) => {
    const r = ev.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) * W) / r.width;
    setSobre(Math.max(1, Math.min(N, Math.round(((sx - L) * (N - 1)) / (W - L - R)) + 1)));
  };
  const tip = sobre !== null ? {
    izq: `${Math.min(70, Math.max(0, (x(sobre) / W) * 100))}%`,
    actual: acum.actual[sobre - 1],
    proy: sobre > nHoy && proyeccion.length ? proyeccion[sobre - nHoy] : undefined,
    antes: acum.anterior[sobre - 1],
  } : null;

  return (
    <div className="ev-card">
      <div className="ev-cab">
        <h2><ChartLine {...ICONO} />Cash acumulado del mes</h2>
        <div className="ev-leyenda">
          <span><i />{NOMBRE_MES[m - 1]}</span>
          {proyeccion.length > 0 && <span><i className="ev-l-proy" />Proyección</span>}
          <span><i className="ev-l-prev" />{NOMBRE_MES[mp - 1]}</span>
          {acum.objetivo && <span><i className="ev-l-obj" />Objetivo</span>}
        </div>
      </div>
      <div className="ev-chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Cash acumulado de ${NOMBRE_MES[m - 1].toLowerCase()}: ${P(va)} al día ${nHoy}`}>
          <defs>
            <linearGradient id="ev-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--success)" stopOpacity=".22" />
              <stop offset="1" stopColor="var(--success)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth={1} strokeDasharray={v ? "2 4" : undefined} />
              <text x={L - 8} y={y(v) + 4} fill="var(--ink-subtle)" fontSize={11} textAnchor="end">{v ? PC(v) : "0"}</text>
            </g>
          ))}
          {marcas.map((dia) => (
            <text key={dia} x={x(dia)} y={H - 6} fill="var(--ink-subtle)" fontSize={11} textAnchor="middle">{dia} {MESES_CORTOS[m - 1]}</text>
          ))}
          {acum.objetivo && (
            <>
              <line x1={L} x2={W - R} y1={y(acum.objetivo)} y2={y(acum.objetivo)} stroke="var(--warning)" strokeWidth={1} strokeDasharray="6 4" />
              <text x={L + 6} y={y(acum.objetivo) - 6} fill="var(--warning)" fontSize={11}>Objetivo del mes · {PC(acum.objetivo)}</text>
            </>
          )}
          {acum.anterior.length > 0 && <path d={linea(acum.anterior)} fill="none" stroke="var(--ink-subtle)" strokeWidth={2} strokeDasharray="4 3" />}
          {nHoy > 0 && <path d={`${linea(acum.actual)} L${x(nHoy)} ${y(0)} L${x(1)} ${y(0)} Z`} fill="url(#ev-area)" />}
          {proyeccion.length > 0 && <path d={linea(proyeccion, nHoy)} fill="none" stroke="var(--success)" strokeWidth={2} strokeDasharray="3 3" opacity={0.7} />}
          {nHoy > 0 && <path d={linea(acum.actual)} fill="none" stroke="var(--success)" strokeWidth={2.5} strokeLinejoin="round" />}
          {nHoy > 0 && (
            <>
              <circle cx={x(nHoy)} cy={y(va)} r={5} fill="var(--success)" stroke="var(--surface-100)" strokeWidth={2} />
              <text x={x(nHoy) + (nHoy > N * 0.7 ? -10 : 10)} y={y(va) - 10} fill="var(--ink)" fontSize={12} fontWeight={600} textAnchor={nHoy > N * 0.7 ? "end" : "start"}>Hoy · {PC(va)}</text>
            </>
          )}
          {proyeccion.length > 0 && proy !== null && (
            <text x={x(acum.diasDelMes)} y={y(proy) + (y(proy) < T + 20 ? 16 : -8)} fill="var(--success)" fontSize={11} textAnchor="end">{PC(proy)}</text>
          )}
          {sobre !== null && <line x1={x(sobre)} x2={x(sobre)} y1={T} y2={H - B} stroke="var(--ink-muted)" strokeWidth={1} opacity={0.5} />}
          <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent" onMouseMove={mover} onMouseLeave={() => setSobre(null)} />
        </svg>
        {tip && sobre !== null && (
          <div className="ev-tip" style={{ left: tip.izq }}>
            <b>{sobre} de {MESES_CORTOS[m - 1]}</b><br />
            {NOMBRE_MES[m - 1]}: {tip.actual !== undefined ? P(tip.actual) : "—"}
            {tip.proy !== undefined && <><br />Proyección: {P(tip.proy)}</>}
            <br /><span>{NOMBRE_MES[mp - 1]}: {tip.antes !== undefined ? P(tip.antes) : "—"}</span>
          </div>
        )}
      </div>
      <div className="ev-minis">
        <div>
          <div className="ev-mini__n">{contra === null ? "—" : `${contra > 0 ? "+" : contra < 0 ? "−" : ""}${num(Math.abs(contra))}%`}</div>
          <div className="ev-mini__t">Contra {NOMBRE_MES[mp - 1].toLowerCase()} al día {nHoy} ({P(anteriorAlDia)})</div>
        </div>
        <div>
          <div className="ev-mini__n">{proy !== null ? P(proy) : "—"}</div>
          <div className="ev-mini__t">{proy !== null ? "Cierre del mes si sigue este ritmo" : "La proyección sale desde el día 3"}</div>
        </div>
        <div>
          <div className="ev-mini__n">{nHoy > 0 ? P(va / nHoy) : "—"}</div>
          <div className="ev-mini__t">Cash promedio por día</div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Embudo ---------- */

function Embudo({ d, cobrado, verCobranza, titulo, M }: {
  d: ReturnType<typeof embudoVivo>; cobrado: number; verCobranza: boolean; titulo: string; M: (n: number) => string;
}) {
  const r = d.r;
  const base = Math.max(1, r.agendas);
  const pasos = [
    { t: "Llamadas agendadas", n: r.agendas },
    { t: "Vinieron", n: r.showUps, conv: r.pctShowUp, texto: "vino (de las que ya pasaron)" },
    { t: "Calificadas", n: d.calificadas, conv: r.showUps ? (d.calificadas / r.showUps) * 100 : null, texto: "calificaba" },
    { t: "Compraron la mentoría", n: d.cierre.mentorias, conv: d.cierre.pctMentoria, texto: "compró la mentoría (de las que vinieron)" },
    { t: "Se llevaron un downsell", n: d.cierre.downsells, conv: d.cierre.pctRescate, texto: "de los que no compraron la mentoría" },
  ];
  return (
    <div className="ev-card">
      <div className="ev-cab"><h2><Filter {...ICONO} />Embudo · {titulo.toLowerCase()}</h2><span className="ev-ayuda">De la agenda a la venta</span></div>
      <div className="ev-emb">
        {pasos.map((p, i) => (
          <React.Fragment key={p.t}>
            {i > 0 && (
              <div className="ev-conv"><ArrowDown size={12} aria-hidden /><b>{p.conv === null || p.conv === undefined ? "—" : pct(p.conv, 1)}</b> {p.texto}</div>
            )}
            <div>
              <div className="ev-paso__r"><span>{p.t}</span><b>{num(p.n)}</b></div>
              <div className="ev-barra-h"><i style={{ width: `${Math.min(100, (p.n / base) * 100)}%` }} /></div>
            </div>
          </React.Fragment>
        ))}
      </div>
      <div className="ev-minis" style={{ "--ev-n": verCobranza ? 2 : 1 } as React.CSSProperties}>
        <div><div className="ev-mini__n">{r.agendas ? pct((d.cierre.mentorias / r.agendas) * 100, 1) : "—"}</div><div className="ev-mini__t">De agendada a mentoría</div></div>
        {verCobranza && <div><div className="ev-mini__n">{r.agendas ? M(cobrado / r.agendas) : "—"}</div><div className="ev-mini__t">Cash de los closers por llamada agendada</div></div>}
      </div>
    </div>
  );
}

/* ---------- Closers ---------- */

type Col = {
  id: string; titulo: string; grupo?: string; sep?: boolean;
  valor: (c: FilaCloser) => number | null;
  texto: (c: FilaCloser) => React.ReactNode;
  /* Verde el mejor y rojo el más flojo (sólo en lo que es mejor alto). */
  marcar?: boolean;
  plata?: "cobranza" | "ventas";
};

function Closers({ filas, total, conResells, titulo, M, verCobranza, verVentas, puedeVerPanel }: {
  filas: FilaCloser[]; total: FilaCloser; conResells: boolean; titulo: string; M: (n: number) => string; verCobranza: boolean; verVentas: boolean; puedeVerPanel: boolean;
}) {
  const P = (v: number | null) => (v === null ? "—" : pct(v, 1));
  const columnas: Col[] = useMemo(() => ([
    { id: "agendas", grupo: "Agenda", sep: true, titulo: "Agendadas", valor: (c) => c.r.agendas, texto: (c) => num(c.r.agendas) },
    { id: "vinieron", titulo: "Vinieron", valor: (c) => c.r.showUps, texto: (c) => num(c.r.showUps) },
    { id: "show", titulo: "Show", valor: (c) => c.r.pctShowUp, texto: (c) => P(c.r.pctShowUp), marcar: true },
    { id: "calif", grupo: "Calidad", sep: true, titulo: "Calificadas", valor: (c) => c.calificadas, texto: (c) => num(c.calificadas) },
    { id: "ventas", grupo: "Cierre", sep: true, titulo: "Ventas", valor: (c) => c.r.ventas, texto: (c) => num(c.r.ventas) },
    { id: "cierre", titulo: "Mentoría", valor: (c) => c.cierre.pctMentoria, texto: (c) => <>{P(c.cierre.pctMentoria)}{c.cierre.mentorias > 0 && c.r.showUps > 0 && <span className="ev-de">{num(c.cierre.mentorias)} de {num(c.r.showUps)}</span>}</>, marcar: true },
    { id: "cierreDw", titulo: "Downsell", valor: (c) => c.cierre.pctDownsell, texto: (c) => <>{P(c.cierre.pctDownsell)}{c.cierre.downsells > 0 && c.r.showUps > 0 && <span className="ev-de">{num(c.cierre.downsells)} de {num(c.r.showUps)}</span>}</> },
    { id: "cierreCalif", titulo: "Mentoría calif.", valor: (c) => c.pctCierreCalificadas, texto: (c) => P(c.pctCierreCalificadas), marcar: true },
    { id: "facturado", grupo: "Plata", sep: true, titulo: "Facturado", valor: (c) => c.r.facturado, texto: (c) => M(c.r.facturado), plata: "ventas" },
    { id: "cobrado", titulo: "Cash", valor: (c) => c.r.cobrado, texto: (c) => <b>{M(c.r.cobrado)}</b>, plata: "cobranza" },
    { id: "ticket", titulo: "Ticket", valor: (c) => c.r.ticket, texto: (c) => (c.r.ticket === null ? "—" : M(c.r.ticket)), plata: "ventas" },
    { id: "cashAgenda", titulo: "Cash / agenda", valor: (c) => c.cashPorAgenda, texto: (c) => (c.cashPorAgenda === null ? "—" : M(c.cashPorAgenda)), marcar: true, plata: "cobranza" },
    { id: "resells", grupo: "Resell", sep: true, titulo: "Cerrados", valor: (c) => c.resells, texto: (c) => <>{num(c.resells)}{c.llamadasResell > 0 && <span className="ev-de">de {num(c.llamadasResell)}</span>}</> },
  ] as Col[]).filter((c) => (c.id === "resells" ? conResells : c.plata === "cobranza" ? verCobranza : c.plata === "ventas" ? verVentas : true)), [M, verCobranza, verVentas, conResells]);

  const porDefecto = verCobranza ? "cobrado" : "ventas";
  const [orden, setOrden] = useState<{ id: string; asc: boolean }>({ id: porDefecto, asc: false });
  const colOrden = columnas.find((c) => c.id === orden.id) ?? columnas.find((c) => c.id === porDefecto)!;
  const ordenadas = useMemo(() => [...filas].sort((a, b) => {
    const va = colOrden.valor(a) ?? -Infinity, vb = colOrden.valor(b) ?? -Infinity;
    return (orden.asc ? va - vb : vb - va) || a.miembro.nombre.localeCompare(b.miembro.nombre, "es");
  }), [filas, colOrden, orden.asc]);

  /* El mejor y el más flojo de cada columna marcada, si hay con quién comparar. */
  const extremos = useMemo(() => {
    const m = new Map<string, { max: number; min: number }>();
    for (const c of columnas) {
      if (!c.marcar) continue;
      const vs = filas.map(c.valor).filter((v): v is number => v !== null);
      if (vs.length >= 2 && Math.max(...vs) !== Math.min(...vs)) m.set(c.id, { max: Math.max(...vs), min: Math.min(...vs) });
    }
    return m;
  }, [columnas, filas]);

  /* Al podio sólo sube quien vendió o cobró algo: a la mañana, nadie es MVP con cero. */
  const podio = filas.filter((c) => c.r.ventas > 0 || (verCobranza && c.r.cobrado > 0))
    .sort((a, b) => (verCobranza ? b.r.cobrado - a.r.cobrado : 0) || b.r.ventas - a.r.ventas).slice(0, 3);
  const nombre = (c: FilaCloser) => (puedeVerPanel
    ? <Link href={`/mi-panel?persona=${encodeURIComponent(c.miembro.id)}`} title="Ver su panel">{c.miembro.nombre}</Link>
    : c.miembro.nombre);

  return (
    <section className="ev-card" aria-label="Closers">
      <div className="ev-cab">
        <h2><Trophy {...ICONO} />Closers · {titulo.toLowerCase()}</h2>
        <span className="ev-ayuda">Tocá una columna para ordenar{puedeVerPanel ? " · tocá un closer para ver su panel" : ""}</span>
      </div>
      {filas.length === 0 ? (
        <div className="ev-vacio">Todavía no hay llamadas ni ventas de closers en este período.</div>
      ) : (
        <>
          {podio.length > 0 && <div className="ev-podio">
            {podio.map((c, i) => (
              <div key={c.miembro.id} className={`ev-pod${i === 0 ? " ev-pod--1" : ""}`}>
                <span className="ev-pod__pos">#{i + 1}</span>
                <span className="ev-av" aria-hidden>{iniciales(c.miembro.nombre)}</span>
                <div className="ev-pod__nm">
                  {nombre(c)}{i === 0 && <span className="ev-mvp">MVP</span>}
                  <small>{num(c.r.ventas)} {c.r.ventas === 1 ? "venta" : "ventas"}{c.cierre.pctMentoria !== null ? ` · mentoría ${pct(c.cierre.pctMentoria, 1)}` : ""}</small>
                </div>
                <div className="ev-pod__cash">
                  {verCobranza ? M(c.r.cobrado) : num(c.r.ventas)}
                  <small>{verCobranza ? "cash" : "ventas"}</small>
                </div>
              </div>
            ))}
          </div>}
          <div className="ev-tw">
            <table className="ev-tabla">
              <thead>
                <tr>
                  <th scope="col">Closer</th>
                  {columnas.map((c) => (
                    <th key={c.id} scope="col" className={c.sep ? "ev-sep" : undefined} aria-sort={c.id === colOrden.id ? (orden.asc ? "ascending" : "descending") : undefined}>
                      {c.grupo && <span className="ev-grp">{c.grupo}</span>}
                      <button type="button" onClick={() => setOrden((o) => ({ id: c.id, asc: o.id === c.id ? !o.asc : false }))}>{c.titulo}</button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ordenadas.map((f) => (
                  <tr key={f.miembro.id}>
                    <td><div className="ev-quien">{nombre(f)}</div></td>
                    {columnas.map((c) => {
                      const ex = extremos.get(c.id), v = c.valor(f);
                      const clase = ex && v !== null ? (v === ex.max ? "ev-mejor" : v === ex.min ? "ev-flojo" : "") : "";
                      return <td key={c.id} className={c.sep ? "ev-sep" : undefined}>{clase ? <span className={clase}>{c.texto(f)}</span> : c.texto(f)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
              {filas.length > 1 && (
                <tfoot>
                  <tr>
                    <td>Equipo</td>
                    {columnas.map((c) => <td key={c.id} className={c.sep ? "ev-sep" : undefined}>{c.texto(total)}</td>)}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="ev-leyt">
            <span><b className="ev-mejor">Verde</b>: el mejor del equipo en ese %</span>
            <span><b className="ev-flojo">Rojo</b>: el más flojo</span>
            {verCobranza && <span>El cash es el de las ventas de cada closer; el total del negocio incluye también lo que no tiene closer.</span>}
          </div>
        </>
      )}
    </section>
  );
}

/* ---------- Mapas de calor ---------- */

const tinte = (v: number, tope: number) => `color-mix(in srgb, var(--brand) ${12 + Math.round((v / Math.max(1, tope)) * 76)}%, transparent)`;

function MapaHoras({ m }: { m: ReturnType<typeof mapaDeHoras> }) {
  const tope = Math.max(1, ...m.celdas.flat().map((c) => c.ventas));
  const cols = { gridTemplateColumns: `40px repeat(${HORAS_MAPA.length}, minmax(0, 1fr))` };
  return (
    <div className="ev-card">
      <div className="ev-cab"><h2><LayoutGrid {...ICONO} />Cuándo se vende</h2><span className="ev-ayuda">Ventas por día y hora de la llamada · últimos {DIAS_DEL_MAPA} días</span></div>
      <div className="ev-hm-scroll">
        <div className="ev-hm" style={cols}>
          <span />
          {HORAS_MAPA.map((h) => <span key={h} className="ev-hm__h">{h} h</span>)}
          {m.celdas.map((fila, i) => {
            const mx = Math.max(...fila.map((c) => c.ventas));
            const jx = mx > 0 ? fila.findIndex((c) => c.ventas === mx) : -1;
            return (
              <React.Fragment key={DIAS_MAPA[i]}>
                <span className="ev-hm__f">{DIAS_MAPA[i]}</span>
                {fila.map((c, j) => {
                  const t = `${DIAS_MAPA_LARGO[i]} ${HORAS_MAPA[j]} h: ${c.ventas === 1 ? "1 venta" : `${num(c.ventas)} ventas`} de ${c.llamadas === 1 ? "1 llamada" : `${num(c.llamadas)} llamadas`}`;
                  return c.ventas > 0
                    ? <span key={j} className={`ev-hm__c${j === jx ? " ev-hm__c--mx" : ""}`} style={{ background: tinte(c.ventas, tope) }} title={t}>{c.ventas}</span>
                    : <span key={j} className="ev-hm__c ev-hm__c--cero" title={t}>{c.llamadas > 0 ? "·" : ""}</span>;
                })}
              </React.Fragment>
            );
          })}
        </div>
      </div>
      <div className="ev-escala">Menos<i aria-hidden />Más · el recuadro marca la mejor hora de cada día · hora de Argentina</div>
      <div className="ev-hallazgo">
        <Sparkles {...ICONO} />
        {m.mejorFranja ? (
          <span>El <b>{pct(m.mejorFranja.pctVentas, 0)}</b> de las ventas sale de llamadas <b>entre las {m.mejorFranja.desde} y las {m.mejorFranja.hasta} h</b>, que son el {pct(m.mejorFranja.pctLlamadas, 0)} de las llamadas.</span>
        ) : (
          <span>Con {m.ventas === 1 ? "1 venta" : `${num(m.ventas)} ventas`} en {DIAS_DEL_MAPA} días todavía no se puede decir qué horario vende más.</span>
        )}
      </div>
    </div>
  );
}

function MapaOrigen({ m }: { m: ReturnType<typeof mapaDeOrigen> }) {
  const filas = m.filas.filter((f) => f.celdas.some((c) => c.vinieron > 0));
  const tope = Math.max(1, ...filas.flatMap((f) => f.celdas.map((c) => c.pct ?? 0)));
  const cols = { gridTemplateColumns: `minmax(64px, 96px) repeat(${m.fuentes.length}, minmax(0, 1fr))` };
  /* La fuente que más se despega del promedio, con al menos 5 llamadas. */
  const destacada = m.promedio === null ? null : m.fuentes
    .map((f, i) => ({ f, c: m.porFuente[i] }))
    .filter((x) => x.f !== SIN_FUENTE && x.c.vinieron >= 5 && x.c.pct !== null)
    .sort((a, b) => (b.c.pct ?? 0) - (a.c.pct ?? 0))[0];
  return (
    <div className="ev-card">
      <div className="ev-cab"><h2><LayoutGrid {...ICONO} />Cierre por origen</h2><span className="ev-ayuda">% de las llamadas que vinieron que compró la mentoría</span></div>
      {filas.length === 0 || m.fuentes.length === 0 ? (
        <div className="ev-vacio">Todavía no hay llamadas hechas en este período.</div>
      ) : (
        <>
          <div className="ev-hm-scroll">
            <div className="ev-hm" style={cols}>
              <span />
              {m.fuentes.map((f) => <span key={f} className="ev-hm__h" title={f}>{f}</span>)}
              {filas.map((f) => (
                <React.Fragment key={f.miembro.id}>
                  <span className="ev-hm__f" title={f.miembro.nombre}>{nombreCorto(f.miembro.nombre)}</span>
                  {f.celdas.map((c, j) => {
                    const t = `${f.miembro.nombre} · ${m.fuentes[j]}: ${c.pct === null ? "sin llamadas" : `${pct(c.pct, 0)} (${num(c.ventas)} de ${num(c.vinieron)})`}`;
                    return c.vinieron === 0
                      ? <span key={j} className="ev-hm__c ev-hm__c--cero ev-hm__c--alto" title={t}>—</span>
                      : (
                        <span key={j} className="ev-hm__c ev-hm__c--alto" style={{ background: tinte(c.pct ?? 0, tope) }} title={t}>
                          {pct(c.pct ?? 0, 0)}<small>{c.vinieron === 1 ? "1 llam." : `${num(c.vinieron)} llam.`}</small>
                        </span>
                      );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
          <div className="ev-escala">0%<i aria-hidden />{pct(tope, 0)} · el número chico es cuántas llamadas hizo</div>
          {destacada && m.promedio !== null && (
            <div className="ev-hallazgo">
              <Sparkles {...ICONO} />
              <span><b>{destacada.f}</b> es lo que mejor cierra: <b>{pct(destacada.c.pct ?? 0, 0)}</b> contra {pct(m.promedio, 0)} de promedio.</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- De dónde vienen las ventas ---------- */

function DeDonde({ xs, M, verCobranza }: { xs: ReturnType<typeof ventasPorEmbudo>; M: (n: number) => string; verCobranza: boolean }) {
  const valor = (x: (typeof xs)[number]) => (verCobranza ? x.cash : x.ventas);
  const tope = Math.max(1, ...xs.map(valor));
  const orden = [...xs].sort((a, b) => valor(b) - valor(a));
  return (
    <div className="ev-card">
      <div className="ev-cab"><h2><Share2 {...ICONO} />De dónde vienen las ventas</h2><span className="ev-ayuda">Por estrategia · {verCobranza ? "ventas y cash" : "ventas"}</span></div>
      {orden.length === 0 ? (
        <div className="ev-vacio">Todavía no hay ventas en este período.</div>
      ) : (
        <div className="ev-org">
          {orden.map((x) => (
            <div key={x.id ?? "sin"}>
              <div className="ev-og__r">
                <b>{x.nombre}</b>
                <span className="ev-ayuda">{x.ventas === 1 ? "1 venta" : `${num(x.ventas)} ventas`}</span>
                {verCobranza && <span className="ev-d"><strong>{M(x.cash)}</strong> cobrado</span>}
              </div>
              <div className="ev-bb"><i style={{ width: `${Math.max(1, (valor(x) / tope) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Resells ---------- */

const COLOR_MENTORIA: Record<ResultadoMentoria, string> = {
  "Caso de éxito": "var(--success)",
  "No logró resultado": "var(--warning)",
  "No hizo la mentoría": "var(--ink-subtle)",
  "Sin cargar": "var(--border-strong)",
};

function Resells({ r, M, verCobranza, titulo }: { r: ReturnType<typeof resellsVivo>; M: (n: number) => string; verCobranza: boolean; titulo: string }) {
  const totalMentoria = r.mentoria.reduce((a, x) => a + x.llamadas, 0);
  return (
    <div className="ev-card">
      <div className="ev-cab"><h2><Repeat {...ICONO} />Resells · {titulo.toLowerCase()}</h2></div>
      {r.llamadas === 0 && totalMentoria === 0 ? (
        <div className="ev-vacio">No hubo llamadas de resell en este período.</div>
      ) : (
        <>
          <div className="ev-resgrid" style={{ "--ev-n": verCobranza ? 3 : 2 } as React.CSSProperties}>
            <div><div className="ev-n">{num(r.llamadas)}</div><div className="ev-t">Llamadas de resell</div></div>
            <div><div className="ev-n">{num(r.cierres)}</div><div className="ev-t">Cerrados{r.pct !== null ? ` · ${pct(r.pct, 0)}` : ""}</div></div>
            {verCobranza && <div><div className="ev-n">{M(r.cash)}</div><div className="ev-t">Cash de resells</div></div>}
          </div>
          {totalMentoria > 0 && (
            <>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Cómo les fue en la mentoría a los que llamamos</div>
              <div className="ev-apilada" role="img" aria-label={r.mentoria.map((x) => `${x.resultado}: ${x.llamadas}`).join(", ")}>
                {r.mentoria.map((x) => <i key={x.resultado} style={{ width: `${(x.llamadas / totalMentoria) * 100}%`, background: COLOR_MENTORIA[x.resultado] }} />)}
              </div>
              <div className="ev-ley2">
                {r.mentoria.map((x) => (
                  <div key={x.resultado}>
                    <span className="ev-sw" style={{ background: COLOR_MENTORIA[x.resultado] }} aria-hidden />
                    {x.resultado}
                    <span className="ev-v">{num(x.llamadas)}<small>{x.pct === null ? "" : `cierran ${pct(x.pct, 0)}`}</small></span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- Fechas ---------- */

const DIAS_LARGOS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const diaMes = (dia: string) => `${Number(dia.slice(8))}/${Number(dia.slice(5, 7))}`;
const fechaLarga = (dia: string) => `${DIAS_LARGOS[new Date(`${dia}T12:00:00Z`).getUTCDay()]} ${Number(dia.slice(8))} de ${NOMBRE_MES[Number(dia.slice(5, 7)) - 1].toLowerCase()}`;
/* «Valentin Abadia» → «Valentin A.»: los nombres largos no entran en la columna del mapa. */
const nombreCorto = (n: string) => { const [a, b] = n.trim().split(/\s+/); return b ? `${a} ${b[0]}.` : a; };

