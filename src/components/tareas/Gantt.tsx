"use client";

/* El Gantt de un proyecto, al estilo de la línea de tiempo de ClickUp y Notion (08/12).
   - Escala Día / Semana / Mes y «Hoy»; la grilla ocupa todo el ancho de la tarjeta.
   - Clic en la barra abre la tarea; arrastrarla la corre; los bordes estiran el inicio o el fin.
     Con el teclado: ← → la corren un día, ⇧← ⇧→ mueven el fin, Enter la abre.
   - El nombre va adentro de la barra si entra; si no, al lado, nunca cortado en «B…».
   - El hito es un rombo en su día.
   - Una tarea sin fecha muestra una barra fantasma al pasar el mouse por su renglón: un clic
     la agenda ese día.
   - Del puntito al final de una barra se arrastra hasta otra para decir «ésa espera a ésta».
   - «+ Agregar tarea» al pie, y las tareas con subtareas se pliegan.
   Correr una tarea NO corre sola a las que dependen de ella: se avisa. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import { diasEntre, estaAtrasada, estaCerrada, fechaCorta, haceCiclo, sumarDiasA, type Proyecto, type Tarea } from "@/lib/tareas/tipos";
import type { ID } from "@/lib/types";
import { useDatosTareas } from "./datos";
import { CarasResponsables, IconoTarea, TOKEN_ESTADO } from "./piezas";
import { useTareas } from "./TareasShell";
import { FilaAgregar } from "./campos-detalle";

type Escala = "dia" | "semana" | "mes";
const ANCHO: Record<Escala, number> = { dia: 36, semana: 16, mes: 5 };
const ALTO_FILA = 38;
const LETRA = ["D", "L", "M", "M", "J", "V", "S"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const CLAVE_ESCALA = "apicanta:gantt-escala";

const dow = (iso: string) => new Date(iso + "T12:00:00Z").getUTCDay();
const dia10 = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null);

type Arrastre = {
  id: ID; modo: "mover" | "inicio" | "fin" | "enlazar";
  x0: number; y0: number; dias: number; px: number; py: number; movio: boolean;
};

export function Gantt({ proyecto, verCompletadas, q }: { proyecto: Proyecto | null; verCompletadas: boolean; q: string }) {
  const d = useDatosTareas();
  const { abrir, avisar } = useTareas();
  const [escala, setEscala] = useState<Escala>("dia");
  const [plegadas, setPlegadas] = useState<Set<ID>>(new Set());
  const [arrastre, setArrastre] = useState<Arrastre | null>(null);
  const [encima, setEncima] = useState<{ fila: number; dia: number } | null>(null);
  const [anchoCaja, setAnchoCaja] = useState(0);
  /* La flecha tocada: «a» espera a «de». Se abre un menú chiquito para quitarla o abrir una de las dos. */
  const [flecha, setFlecha] = useState<{ de: ID; a: ID; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!flecha) return;
    const fuera = (e: MouseEvent) => { if (!(e.target instanceof Element && e.target.closest(".bt2g-menu-flecha"))) setFlecha(null); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setFlecha(null); } };
    /* El menú está fijo en la pantalla: si la grilla o la página se mueven, se cierra en vez de quedar flotando. */
    const mueve = () => setFlecha(null);
    const t = window.setTimeout(() => document.addEventListener("mousedown", fuera), 0);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", mueve, true);
    window.addEventListener("resize", mueve);
    return () => {
      window.clearTimeout(t); document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", mueve, true); window.removeEventListener("resize", mueve);
    };
  }, [flecha]);
  const caja = useRef<HTMLDivElement | null>(null);
  const pista = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const g = window.localStorage.getItem(CLAVE_ESCALA);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la preferencia guardada se lee una vez al montar
    if (g === "dia" || g === "semana" || g === "mes") setEscala(g);
  }, []);
  const ponerEscala = (e: Escala) => { setEscala(e); window.localStorage.setItem(CLAVE_ESCALA, e); };

  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAnchoCaja(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* Las filas: madres con sus hijas debajo, ordenadas por inicio. */
  const { filas, conHijas } = useMemo(() => {
    const del = d.tareas.filter((t) => (!proyecto || t.proyectoId === proyecto.id) && !t.porAprobar
      && (verCompletadas || !estaCerrada(t.estado)) && (!q || t.nombre.toLowerCase().includes(q.toLowerCase())));
    const ids = new Set(del.map((t) => t.id));
    const hijas = new Map<ID, Tarea[]>();
    for (const t of del) if (t.madreId && ids.has(t.madreId)) hijas.set(t.madreId, [...(hijas.get(t.madreId) ?? []), t]);
    const porInicio = (a: Tarea, b: Tarea) => (a.inicio ?? a.fecha ?? "9").localeCompare(b.inicio ?? b.fecha ?? "9") || a.orden - b.orden;
    const fuera: { t: Tarea; nivel: number }[] = [];
    const poner = (t: Tarea, nivel: number) => {
      fuera.push({ t, nivel });
      if (plegadas.has(t.id)) return;
      for (const h of (hijas.get(t.id) ?? []).sort(porInicio)) poner(h, nivel + 1);
    };
    for (const t of del.filter((x) => !x.madreId || !ids.has(x.madreId)).sort(porInicio)) poner(t, 0);
    return { filas: fuera, conHijas: hijas };
  }, [d.tareas, proyecto, verCompletadas, q, plegadas]);

  const W = ANCHO[escala];
  /* La columna de nombres se angosta en un teléfono para que se vea la grilla. */
  const ANCHO_NOMBRE = anchoCaja && anchoCaja < 700 ? 170 : 300;
  /* El rango: del primer inicio al último fin con aire, y estirado hasta llenar la tarjeta. */
  const fechas = filas.flatMap(({ t }) => [dia10(t.inicio), dia10(t.fecha)].filter((x): x is string => !!x));
  const aire = escala === "dia" ? 4 : escala === "semana" ? 10 : 30;
  let desde = sumarDiasA([...fechas, dia10(proyecto?.inicio) ?? d.hoy, d.hoy].sort()[0], -aire);
  if (escala !== "mes") { const w = dow(desde); desde = sumarDiasA(desde, -((w + 6) % 7)); } // arranca en lunes
  else desde = desde.slice(0, 8) + "01";
  const hasta = sumarDiasA([...fechas, dia10(proyecto?.fin) ?? d.hoy, d.hoy].sort().at(-1)!, aire * 2);
  const visibles = Math.ceil(Math.max(0, anchoCaja - ANCHO_NOMBRE) / W);
  const totalDias = Math.min(1200, Math.max((diasEntre(desde, hasta) ?? 30) + 1, visibles));
  const x = (iso: string) => (diasEntre(desde, iso.slice(0, 10)) ?? 0) * W;
  const dias = useMemo(() => Array.from({ length: totalDias }, (_, i) => sumarDiasA(desde, i)), [desde, totalDias]);
  const fila = new Map(filas.map((f, i) => [f.t.id, i] as const));
  const alto = Math.max(filas.length, 1) * ALTO_FILA;
  const xHoy = x(d.hoy) + W / 2;

  /* Hoy a la vista al abrir y al cambiar de escala. */
  const irAHoy = (suave = true) => {
    const el = caja.current;
    if (el) el.scrollTo({ left: Math.max(0, x(d.hoy) - (el.clientWidth - ANCHO_NOMBRE) / 3), behavior: suave ? "smooth" : "auto" });
  };
  const centrado = useRef<string>("");
  useEffect(() => {
    if (!anchoCaja || centrado.current === escala) return;
    centrado.current = escala;
    irAHoy(false);
  });

  const barra = (t: Tarea) => {
    const fin = dia10(t.fecha) ?? dia10(t.inicio);
    if (!fin) return null;
    const ini = dia10(t.inicio) ?? fin;
    const a = arrastre?.id === t.id ? arrastre : null;
    const mov = a?.modo === "mover" ? a.dias : 0;
    const dIni = a?.modo === "inicio" ? Math.min(a.dias, diasEntre(ini, fin) ?? 0) : 0;
    const dFin = a?.modo === "fin" ? Math.max(a.dias, -(diasEntre(ini, fin) ?? 0)) : 0;
    const left = x(ini) + (mov + dIni) * W;
    const width = Math.max(W, x(fin) - x(ini) + W + (dFin - dIni) * W);
    return { left, width };
  };

  const relativo = (e: { clientX: number; clientY: number }) => {
    const r = pista.current!.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };

  const empezar = (e: React.PointerEvent<HTMLElement>, t: Tarea, modo: Arrastre["modo"]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget.closest("[data-barra]") as HTMLElement ?? e.currentTarget).setPointerCapture(e.pointerId);
    setArrastre({ id: t.id, modo, x0: e.clientX, y0: e.clientY, dias: 0, ...relativo(e), movio: false });
  };

  const mover = (e: React.PointerEvent) => {
    if (arrastre) {
      const movio = arrastre.movio || Math.abs(e.clientX - arrastre.x0) > 3 || Math.abs(e.clientY - arrastre.y0) > 3;
      setArrastre({ ...arrastre, dias: Math.round((e.clientX - arrastre.x0) / W), ...relativo(e), movio });
      return;
    }
    if (!pista.current) return;
    const { px, py } = relativo(e);
    const f = Math.floor(py / ALTO_FILA), di = Math.floor(px / W);
    if (f < 0 || f >= filas.length || px < 0) { if (encima) setEncima(null); return; }
    if (!encima || encima.fila !== f || encima.dia !== di) setEncima({ fila: f, dia: di });
  };

  const guardarMovida = (t: Tarea, modo: "mover" | "inicio" | "fin", n: number) => {
    if (n === 0) return;
    if (modo === "mover") {
      A.editarTarea(t.id, { ...(t.inicio ? { inicio: sumarDiasA(t.inicio, n) } : {}), ...(t.fecha ? { fecha: sumarDiasA(t.fecha, n) } : {}) });
    } else if (modo === "inicio") {
      const base = dia10(t.inicio) ?? dia10(t.fecha)!;
      const fin = dia10(t.fecha) ?? base;
      const ini = sumarDiasA(base, n);
      A.editarTarea(t.id, { inicio: ini > fin ? fin : ini, ...(t.fecha ? {} : { fecha: fin }) });
    } else {
      const base = dia10(t.fecha) ?? dia10(t.inicio)!;
      const fin = sumarDiasA(base, n);
      const ini = dia10(t.inicio);
      A.editarTarea(t.id, { fecha: ini && fin < ini ? ini : fin });
    }
    const siguen = d.tareas.filter((x2) => x2.bloqueadaPor.includes(t.id) && !estaCerrada(x2.estado));
    if (siguen.length && n > 0 && modo !== "inicio") avisar(`Ojo: ${siguen.map((s) => `«${s.nombre}»`).join(", ")} espera${siguen.length === 1 ? "" : "n"} a esta tarea`);
  };

  const soltar = () => {
    const a = arrastre;
    if (!a) return;
    setArrastre(null);
    const t = d.porId.get(a.id);
    if (!t) return;
    if (a.modo === "enlazar") {
      const destino = filas[Math.floor(a.py / ALTO_FILA)]?.t;
      if (!destino || destino.id === t.id) return;
      if (destino.bloqueadaPor.includes(t.id)) { avisar(`«${destino.nombre}» ya espera a esta tarea`); return; }
      if (haceCiclo(destino.id, t.id, d.porId)) { avisar(`«${t.nombre}» ya espera a «${destino.nombre}»: se trabarían las dos`); return; }
      A.editarTarea(destino.id, { bloqueadaPor: [...destino.bloqueadaPor, t.id] });
      avisar(`«${destino.nombre}» ahora espera a «${t.nombre}»`);
      return;
    }
    if (!a.movio) { abrir(t.id); return; }
    guardarMovida(t, a.modo, a.dias);
  };

  const teclaBarra = (e: React.KeyboardEvent, t: Tarea) => {
    if (e.key === "Enter") { e.preventDefault(); abrir(t.id); return; }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    guardarMovida(t, e.shiftKey ? "fin" : "mover", e.key === "ArrowRight" ? 1 : -1);
  };

  const agendar = (t: Tarea, iso: string) => {
    A.editarTarea(t.id, { inicio: iso, fecha: iso });
    avisar(`«${t.nombre}» quedó para el ${fechaCorta(iso)}: estirala desde el borde`);
  };

  /* ── Encabezado ── */
  const tramosArriba: { iso: string; ancho: number; label: string }[] = [];
  const tramosAbajo: { iso: string; ancho: number; label: string; hoy?: boolean; finde?: boolean; letra?: string }[] = [];
  for (let i = 0; i < dias.length; i++) {
    const iso = dias[i];
    const nuevoMes = i === 0 || iso.endsWith("-01");
    const nuevoAnio = i === 0 || iso.endsWith("-01-01");
    if (escala === "mes" ? nuevoAnio : nuevoMes) {
      const prev = tramosArriba.at(-1);
      if (prev) prev.ancho = i * W - x(prev.iso);
      tramosArriba.push({ iso, ancho: 0, label: escala === "mes" ? iso.slice(0, 4) : `${MESES[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` });
    }
    if (escala === "dia") {
      const w = dow(iso);
      tramosAbajo.push({ iso, ancho: W, label: String(+iso.slice(8)), letra: LETRA[w], hoy: iso === d.hoy, finde: w === 0 || w === 6 });
    } else if (escala === "semana" ? dow(iso) === 1 || i === 0 : nuevoMes) {
      const prev = tramosAbajo.at(-1);
      if (prev) prev.ancho = i * W - x(prev.iso);
      const fin = sumarDiasA(iso, 6);
      tramosAbajo.push({
        iso, ancho: 0,
        label: escala === "semana"
          ? (iso.slice(5, 7) === fin.slice(5, 7) ? `${+iso.slice(8)}–${+fin.slice(8)} ${MESES[+iso.slice(5, 7) - 1].slice(0, 3)}` : `${+iso.slice(8)} ${MESES[+iso.slice(5, 7) - 1].slice(0, 3)} – ${+fin.slice(8)}`)
          : MESES[+iso.slice(5, 7) - 1].slice(0, 3),
        hoy: d.hoy >= iso && d.hoy < (escala === "semana" ? sumarDiasA(iso, 7) : sumarDiasA(iso, 31).slice(0, 8) + "01"),
      });
    }
  }
  const cerrarTramo = (arr: { iso: string; ancho: number }[]) => { const u = arr.at(-1); if (u && !u.ancho) u.ancho = totalDias * W - x(u.iso); };
  cerrarTramo(tramosArriba); cerrarTramo(tramosAbajo);

  const nombreAncho = (n: string) => n.length * 6.6 + 22;
  const enlace = arrastre?.modo === "enlazar" ? arrastre : null;
  const origenEnlace = enlace ? (() => { const t = d.porId.get(enlace.id); const b = t && barra(t); const i = fila.get(enlace.id); return b && i !== undefined ? { x: b.left + b.width, y: i * ALTO_FILA + ALTO_FILA / 2 } : null; })() : null;
  const destinoEnlace = enlace ? Math.floor(enlace.py / ALTO_FILA) : -1;

  return (
    <div className="bt2-card bt2g">
      <div className="bt2g-barra">
        <div className="bt2g-seg" role="tablist" aria-label="Escala">
          {(["dia", "semana", "mes"] as const).map((e) => (
            <button key={e} type="button" role="tab" aria-selected={escala === e} className={escala === e ? "on" : undefined} onClick={() => ponerEscala(e)}>
              {e === "dia" ? "Día" : e === "semana" ? "Semana" : "Mes"}
            </button>
          ))}
        </div>
        <button type="button" className="bt2g-hoy" onClick={() => irAHoy()}>Hoy</button>
        <span className="bt2g-ayuda">Clic abre · arrastrá para correr · bordes para estirar · del punto a otra barra para encadenar</span>
      </div>

      <div className="bt2g-scroll" ref={caja} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={() => setArrastre(null)}
        onPointerLeave={() => { if (!arrastre) setEncima(null); }}>
        <div className="bt2g-grilla" style={{ gridTemplateColumns: `${ANCHO_NOMBRE}px ${totalDias * W}px`, width: ANCHO_NOMBRE + totalDias * W, ["--bt2g-nombre" as string]: `${ANCHO_NOMBRE}px` }}>
          {/* Encabezado */}
          <div className="bt2g-esquina">Tarea</div>
          <div className="bt2g-cabecera">
            <div className="bt2g-cab-arriba">
              {tramosArriba.map((s) => <div key={s.iso} className="bt2g-tramo" style={{ left: x(s.iso), width: s.ancho }}>{s.ancho >= 90 && <span>{s.label}</span>}</div>)}
            </div>
            <div className="bt2g-cab-abajo">
              {tramosAbajo.map((s) => (
                <div key={s.iso} className={`bt2g-celda${s.finde ? " finde" : ""}${s.hoy ? " hoy" : ""}${escala !== "dia" ? " ancha" : ""}`} style={{ left: x(s.iso), width: s.ancho }}>
                  {s.letra && <span className="bt2g-letra">{s.letra}</span>}
                  <span className="bt2g-num">{s.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Nombres */}
          <div className="bt2g-nombres">
            {filas.map(({ t, nivel }, i) => {
              const tiene = (conHijas.get(t.id)?.length ?? 0) > 0;
              return (
                <div key={t.id} className={`bt2g-nombre${encima?.fila === i || arrastre?.id === t.id || destinoEnlace === i ? " encima" : ""}`} style={{ paddingLeft: 10 + nivel * 18 }}
                  onPointerEnter={() => setEncima({ fila: i, dia: encima?.dia ?? -1 })}>
                  {tiene ? (
                    <button type="button" className="bt2p-caret" aria-expanded={!plegadas.has(t.id)} aria-label={plegadas.has(t.id) ? `Desplegar ${t.nombre}` : `Plegar ${t.nombre}`}
                      onClick={() => setPlegadas((p) => { const n = new Set(p); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })}>
                      <svg width="10" height="10" viewBox="0 0 10 10" style={{ transform: plegadas.has(t.id) ? "rotate(-90deg)" : undefined }}><path d="M1.2 2.6h7.6L5 7.6Z" fill="currentColor" /></svg>
                    </button>
                  ) : <span className="bt2g-sin-caret" />}
                  <button type="button" className="bt2g-nombre-btn" onClick={() => abrir(t.id)} title={t.nombre}>
                    <IconoTarea tipo={t.tipo} estado={t.estado} esSub={nivel > 0} decorativo />
                    <span className={estaCerrada(t.estado) ? "hecha" : undefined}>{t.nombre}</span>
                  </button>
                  {t.responsables.length > 0 && <CarasResponsables ids={t.responsables} equipo={d.equipoTodo} fotos={d.fotos} tam={18} max={2} />}
                </div>
              );
            })}
            {proyecto && (
              <div className="bt2g-agregar">
                <FilaAgregar texto="Agregar tarea" placeholder="Nombre y Enter: después la agendás en la grilla"
                  onCrear={(n) => A.crearTarea(proyecto.id, n, { orden: filas.length }, d.yo ?? undefined)} />
              </div>
            )}
          </div>

          {/* La grilla con las barras */}
          <div className="bt2g-pista" ref={pista} style={{ height: alto + (proyecto ? ALTO_FILA : 0) }}>
            {escala === "dia" && dias.map((iso, i) => {
              const w = dow(iso);
              return w === 0 || w === 6 ? <div key={iso} className="bt2g-finde" style={{ left: i * W, width: W }} /> : null;
            })}
            {escala !== "dia" && tramosAbajo.map((s) => <div key={s.iso} className="bt2g-linea-v" style={{ left: x(s.iso) }} />)}
            {filas.map((f, i) => (
              <div key={f.t.id} className={`bt2g-fila${encima?.fila === i || arrastre?.id === f.t.id ? " encima" : ""}${destinoEnlace === i && enlace?.id !== f.t.id ? " destino" : ""}`}
                style={{ top: i * ALTO_FILA }} />
            ))}
            <div className="bt2g-hoy-linea" style={{ left: xHoy }} aria-hidden />

            {/* Flechas de dependencia: del fin de la que bloquea al inicio de la que espera. */}
            <svg className="bt2g-flechas" width={totalDias * W} height={alto} aria-hidden>
              <defs>
                <marker id="bt2g-punta" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 7 3.5 0 7Z" fill="var(--text-tertiary)" /></marker>
                <marker id="bt2g-punta-mal" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 7 3.5 0 7Z" fill="var(--negative)" /></marker>
              </defs>
              {filas.flatMap(({ t }) => t.bloqueadaPor.map((b) => {
                const bi = fila.get(b), ti = fila.get(t.id);
                const tb = d.porId.get(b);
                const bb = tb ? barra(tb) : null, bt = barra(t);
                if (bi === undefined || ti === undefined || !bb || !bt) return null;
                const x1 = tb!.tipo === "milestone" ? bb.left + bb.width - W / 2 + 10 : bb.left + bb.width, y1 = bi * ALTO_FILA + ALTO_FILA / 2;
                const x2 = t.tipo === "milestone" ? bt.left + bt.width - W / 2 - 10 : bt.left, y2 = ti * ALTO_FILA + ALTO_FILA / 2;
                /* Tarde es por FECHAS (la que espera arranca antes de que termine la otra); el mismo día no. */
                const finB = dia10(tb!.fecha) ?? dia10(tb!.inicio)!, iniT = dia10(t.inicio) ?? dia10(t.fecha)!;
                const tarde = finB > iniT;
                const r = 6, codo = x1 + 10;
                const dir = y2 > y1 ? 1 : -1;
                const camino = x2 < x1 + 16
                  ? `M${x1} ${y1} H${codo} V${y1 + dir * ALTO_FILA / 2} H${x2 - 10} V${y2} H${x2 - 2}`
                  : `M${x1} ${y1} H${Math.max(x1 + 6, x2 - 14) - r} q${r} 0 ${r} ${dir * r} V${y2 - dir * r} q0 ${dir * r} ${r} ${dir * r} H${x2 - 2}`;
                const elegida = flecha?.de === b && flecha.a === t.id;
                return (
                  <g key={`${b}-${t.id}`} className={`bt2g-flecha${elegida ? " elegida" : ""}`}>
                    <path d={camino} fill="none" stroke={tarde ? "var(--negative)" : "var(--text-tertiary)"} strokeWidth={elegida ? 2.2 : 1.4}
                      markerEnd={tarde ? "url(#bt2g-punta-mal)" : "url(#bt2g-punta)"} />
                    {/* Más ancha e invisible: para poder tocarla. */}
                    <path d={camino} fill="none" stroke="transparent" strokeWidth="12" className="bt2g-flecha-toque"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        /* Fijo en la pantalla (la grilla recorta lo que se sale): si no entra a la derecha o abajo, se abre del otro lado. */
                        const izq = e.clientX + 296 > window.innerWidth;
                        const arriba = e.clientY + 190 > window.innerHeight;
                        setFlecha({ de: b, a: t.id, x: izq ? e.clientX - 292 : e.clientX + 6, y: arriba ? e.clientY - 176 : e.clientY + 6 });
                      }}>
                      <title>{`«${t.nombre}» espera a «${tb!.nombre}» · clic para quitar`}</title>
                    </path>
                  </g>
                );
              }))}
              {origenEnlace && enlace && (
                <path d={`M${origenEnlace.x} ${origenEnlace.y} C${origenEnlace.x + 40} ${origenEnlace.y} ${enlace.px - 40} ${enlace.py} ${enlace.px} ${enlace.py}`}
                  fill="none" stroke="var(--border-strong)" strokeWidth="1.6" strokeDasharray="4 3" markerEnd="url(#bt2g-punta)" />
              )}
            </svg>

            {/* Fantasma para agendar una sin fecha */}
            {encima && !arrastre && encima.dia >= 0 && filas[encima.fila] && !barra(filas[encima.fila].t) && (
              <button type="button" className="bt2g-fantasma" style={{ top: encima.fila * ALTO_FILA + 7, left: encima.dia * W + 1, width: Math.max(W, escala === "dia" ? W : W * 7) - 2 }}
                onClick={() => agendar(filas[encima.fila].t, dias[encima.dia])} aria-label={`Agendar «${filas[encima.fila].t.nombre}» el ${fechaCorta(dias[encima.dia])}`}>
                {escala === "dia" ? "+" : `+ ${fechaCorta(dias[encima.dia])}`}
              </button>
            )}

            {filas.map(({ t }, i) => {
              const b = barra(t);
              if (!b) return null;
              const color = `var(${TOKEN_ESTADO[t.estado]})`;
              const atrasada = estaAtrasada(t, d.hoy);
              const cerrada = estaCerrada(t.estado);
              const etiqueta = `${t.nombre}: ${t.inicio && t.inicio !== t.fecha ? `del ${fechaCorta(t.inicio)} ` : ""}${t.fecha ? `al ${fechaCorta(t.fecha)}` : ""}`;
              const activo = arrastre?.id === t.id;
              if (t.tipo === "milestone") {
                const cx = b.left + b.width - W / 2;
                return (
                  <div key={t.id} data-barra role="button" tabIndex={0} aria-label={`Hito ${etiqueta}`} className={`bt2g-hito${activo ? " activo" : ""}`}
                    style={{ top: i * ALTO_FILA + ALTO_FILA / 2, left: cx, ["--c" as string]: color }}
                    onPointerDown={(e) => empezar(e, t, "mover")} onKeyDown={(e) => teclaBarra(e, t)}>
                    <span className="bt2g-rombo" />
                    <span className="bt2g-fuera">{t.nombre}</span>
                  </div>
                );
              }
              const entra = b.width >= nombreAncho(t.nombre);
              const hijas = conHijas.get(t.id) ?? [];
              const progreso = hijas.length ? hijas.filter((h) => estaCerrada(h.estado)).length / hijas.length : 0;
              return (
                <div key={t.id} data-barra role="button" tabIndex={0} aria-label={etiqueta}
                  className={`bt2g-barra-t${activo ? " activo" : ""}${cerrada ? " cerrada" : ""}${atrasada ? " atrasada" : ""}`}
                  style={{ top: i * ALTO_FILA + 7, left: b.left + 1, width: b.width - 2, ["--c" as string]: color }}
                  onPointerDown={(e) => empezar(e, t, "mover")} onKeyDown={(e) => teclaBarra(e, t)}>
                  {progreso > 0 && <span className="bt2g-progreso" style={{ width: `${progreso * 100}%` }} />}
                  <span className="bt2g-borde izq" onPointerDown={(e) => empezar(e, t, "inicio")} aria-hidden />
                  {entra && <span className="bt2g-txt">{t.nombre}</span>}
                  <span className="bt2g-borde der" onPointerDown={(e) => empezar(e, t, "fin")} aria-hidden />
                  <span className="bt2g-punto" onPointerDown={(e) => empezar(e, t, "enlazar")} title="Arrastrá hasta otra tarea: ésa va a esperar a ésta" aria-hidden />
                  {!entra && <span className="bt2g-fuera">{t.nombre}</span>}
                </div>
              );
            })}
            {flecha && (() => {
              const de = d.porId.get(flecha.de), a = d.porId.get(flecha.a);
              if (!de || !a) return null;
              return (
                <div className="bt2-pop bt2g-menu-flecha" role="dialog" aria-label="Dependencia" style={{ position: "fixed", left: Math.max(4, flecha.x), top: Math.max(4, flecha.y), width: 280, zIndex: 1300 }}>
                  <div className="bt2g-menu-tit">«{a.nombre}» espera a «{de.nombre}»</div>
                  <button type="button" className="bt2-opt" onClick={() => { abrir(de.id); setFlecha(null); }}><span style={{ flex: 1 }}>Abrir «{de.nombre}»</span></button>
                  <button type="button" className="bt2-opt" onClick={() => { abrir(a.id); setFlecha(null); }}><span style={{ flex: 1 }}>Abrir «{a.nombre}»</span></button>
                  <button type="button" className="bt2-opt" onClick={() => {
                    A.editarTarea(a.id, { bloqueadaPor: a.bloqueadaPor.filter((x2) => x2 !== de.id) });
                    avisar(`«${a.nombre}» ya no espera a «${de.nombre}»`); setFlecha(null);
                  }}><span className="bt2-dp-rojo" style={{ flex: 1 }}>Quitar la dependencia</span></button>
                </div>
              );
            })()}
            {arrastre && arrastre.modo !== "enlazar" && arrastre.movio && (() => {
              const t = d.porId.get(arrastre.id); const b = t && barra(t); const i = fila.get(arrastre.id);
              if (!t || !b || i === undefined) return null;
              const ini = sumarDiasA(desde, Math.round(b.left / W)), fin = sumarDiasA(desde, Math.round((b.left + b.width) / W) - 1);
              return <div className="bt2g-globo" style={{ top: i * ALTO_FILA - 22, left: b.left }}>{ini === fin ? fechaCorta(ini) : `${fechaCorta(ini)} → ${fechaCorta(fin)}`}</div>;
            })()}
          </div>
        </div>
        {!filas.length && (
          <div className="bt2g-vacio">Todavía no hay tareas en este proyecto. Agregá la primera abajo de «Tarea» y agendala tocando la grilla.</div>
        )}
      </div>
    </div>
  );
}
