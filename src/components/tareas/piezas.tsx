"use client";

/* Proyectos y tareas — las piezas chicas que usan todas las pantallas.
   Copiadas de Blue OS (Blue Tasks v2, components/tareas/piezas.tsx) el 07/12/2026:
   el ícono de la fila, la bandera, el nombre editable, las opciones de los menús y el
   selector de fecha con recurrencia van TAL CUAL. Lo propio de Apicanta: el menú
   flotante (portal en <body> con la clase .bt2, así le llegan los colores) y el
   selector de personas, que lee el equipo del store en vez de pedirlo al servidor.

   El ícono de adelante DICE DÓNDE ESTÁ LA FILA EN EL ÁRBOL: rombo = milestone ·
   círculo = tarea · rama = subtarea · flecha circular = recurrente. Toma el color
   del ESTADO. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "@/components/ui/ui";
import type { ID, MiembroEquipo } from "@/lib/types";
import { armarRecurrencia, diaSemanaDe, opcionesDelMes, vueltasEntre } from "@/lib/tareas/recurrencia";
import {
  ATAJOS_RECURRENCIA, DIAS_SEMANA_CORTO, DIAS_SEMANA_LARGO, ESTADOS, NOMBRE_SEMANA, PRIORIDADES, infoPrioridad, mismaRecurrencia,
  normalizarHora, sinTildes, textoRecurrencia,
  type EstadoTarea, type Objetivo, type Prioridad, type Recurrencia, type TipoTarea,
} from "@/lib/tareas/tipos";

export { sinTildes };

/** El color de cada estado y prioridad sale del CSS de Blue Tasks (bt2.css), que tiene su
    versión clara y oscura. */
export const TOKEN_ESTADO: Record<EstadoTarea, string> = {
  "idea": "--bt2-st-idea", "sin iniciar": "--bt2-st-sin", "en progreso": "--bt2-st-prog",
  "en revisión": "--bt2-st-rev", "corregir": "--bt2-st-corr", "completada": "--bt2-st-comp",
};
export const TOKEN_PRIORIDAD: Record<Prioridad, string> = {
  urgent: "--bt2-pri-urgente", high: "--bt2-pri-alta", normal: "--bt2-pri-media", low: "--bt2-pri-baja",
};
const labelPrioridad = (p: Prioridad | null) => (p ? infoPrioridad(p).label : "Sin prioridad");
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const MES_CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DOW = ["L", "M", "X", "J", "V", "S", "D"];

/* ── El ícono de la fila ─────────────────────────────────────────────────────────── */

/* ── El ícono de la fila ─────────────────────────────────────────────────────────── */

export function IconoTarea({ tipo, estado, esSub, tam = 14, decorativo }: {
  tipo: TipoTarea; estado: EstadoTarea; esSub?: boolean; tam?: number;
  /** Sin anuncio para lectores de pantalla: va al lado de un texto que ya dice lo mismo
      (el botón y el menú de tipo y de estado). Sin esto se leía «SIN INICIAR Milestone»
      o «EN PROGRESO en progreso» (medido el 21 sep). */
  decorativo?: boolean;
}) {
  const color = `var(${TOKEN_ESTADO[estado]})`;
  const completada = estado === "completada";
  const sinIniciar = estado === "sin iniciar";
  const titulo = estado.toUpperCase();

  /* «IDEA» GANA SOBRE EL ÍCONO DEL ÁRBOL, y es la única que lo hace. El resto del
     tiempo la forma dice dónde está la fila (rombo, círculo, rama, flecha) y el color
     dice el estado; acá el estado se come la forma a propósito, porque una idea todavía
     no es trabajo y eso pesa más que si cuelga de algo. La lamparita va antes que el
     `esSub` por eso mismo. */
  if (estado === "idea") {
    return (
      <svg width={tam + 1} height={tam + 1} viewBox="0 0 24 24" fill="none" stroke={color}
        strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
        <title>{titulo}</title>
        <path d="M9 17.2h6" /><path d="M10 20.2h4" />
        <path d="M12 2.8a6.2 6.2 0 0 0-3.6 11.25c.5.36.8.94.8 1.55h5.6c0-.61.3-1.19.8-1.55A6.2 6.2 0 0 0 12 2.8Z" />
      </svg>
    );
  }
  /* LA SUBTAREA QUE SE REPITE (Marcos, 22 sep): la misma rama, pero la punta no termina en
     un nodo sino que se enrolla en la flecha circular de la recurrente. Antes ganaba la rama
     sola y lo de «se repite» quedaba escondido en el ⟳ chiquito de la fecha, que en la
     columna angosta ni se ve. La flecha gira igual que la del ícono de recurrente (hacia la
     izquierda) para que se lea como la misma familia. Se probó a 14 y 15 px contra tres
     variantes (rama en T contra el círculo, flecha hacia la derecha): ésta es la única en la
     que la rama y la vuelta se leen como UNA línea y no como dos dibujos pegados. */
  if (esSub && tipo === "recurrente") {
    return (
      <svg aria-hidden={decorativo || undefined} width={tam + 1} height={tam + 1} viewBox="0 0 24 24" fill="none" stroke={color}
        strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
        {!decorativo && <title>{titulo}</title>}
        <circle cx="5" cy="5" r="2.2" />
        <path d="M5 7.2v6.3a3 3 0 0 0 3 3h2.4" />
        <path d="M10.4 16.5a5.6 5.6 0 1 0 5.6-5.6" />
        <path d="m18.2 8.7-2.2 2.2 2.2 2.2" />
      </svg>
    );
  }
  if (esSub) {
    return (
      <svg aria-hidden={decorativo || undefined} width={tam + 1} height={tam + 1} viewBox="0 0 24 24" fill="none" stroke={color}
        strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
        {!decorativo && <title>{titulo}</title>}
        <circle cx="6.5" cy="5.5" r="2.3" /><path d="M6.5 7.8V12a4.5 4.5 0 0 0 4.5 4.5h4.7" />
        <circle cx="18" cy="16.5" r="2.3" />
      </svg>
    );
  }
  if (tipo === "recurrente") {
    return (
      <svg aria-hidden={decorativo || undefined} width={tam + 1} height={tam + 1} viewBox="0 0 24 24" fill="none" stroke={color}
        strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
        {!decorativo && <title>{titulo}</title>}
        <path d="M3.5 12a8.5 8.5 0 1 0 8.5-8.5 9.2 9.2 0 0 0-6.4 2.6L3.5 8.2" />
        <path d="M3.5 3.5v4.7h4.7" />
      </svg>
    );
  }
  if (tipo === "milestone") {
    /* El rombo va SIEMPRE con línea continua, aunque esté sin iniciar (decisión de
       Marcos, 19 sep: el punteado del círculo es para la tarea, no para el hito). */
    return (
      <svg aria-hidden={decorativo || undefined} width={tam} height={tam} viewBox="0 0 14 14" style={{ flex: "none" }}>
        {!decorativo && <title>{titulo}</title>}
        <path d="M7 1.2 12.8 7 7 12.8 1.2 7Z" fill={completada ? color : "none"} stroke={color} strokeWidth="1.5" />
        {!completada && !sinIniciar && <path d="M7 4.6 9.4 7 7 9.4 4.6 7Z" fill={color} />}
        {completada && <path d="m4.6 7 1.7 1.7 3.2-3.3" fill="none" stroke="var(--bg-2)" strokeWidth="1.6" />}
      </svg>
    );
  }
  return (
    <svg aria-hidden={decorativo || undefined} width={tam} height={tam} viewBox="0 0 14 14" style={{ flex: "none" }}>
      {!decorativo && <title>{titulo}</title>}
      <circle cx="7" cy="7" r="5.6" fill={completada ? color : "none"} stroke={color} strokeWidth="1.5"
        strokeDasharray={sinIniciar ? "2.2 1.8" : undefined} />
      {!completada && !sinIniciar && <circle cx="7" cy="7" r="2.7" fill={color} />}
      {completada && <path d="m4.6 7 1.7 1.7 3.2-3.3" fill="none" stroke="var(--bg-2)" strokeWidth="1.6" />}
    </svg>
  );
}

/** El ⟳ que dice «esto se repite», al lado de la fecha. */
export function IconoRepite({ tam = 13 }: { tam?: number }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", opacity: 0.75 }} aria-label="Se repite">
      <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5" /><path d="M20 4v4.5h-4.5" />
      <path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5" /><path d="M4 20v-4.5h4.5" />
    </svg>
  );
}

/** El candado al final del nombre de una tarea PRIVADA (Marcos, 25 sep 2026: «pone que las
    tareas privadas tengan un icono de candado al final del nombre»). Va en la lista, en Mis
    tareas, en las subtareas y en el título del detalle. No va en Personales, donde son todas
    privadas y el candado estaría en cada fila diciendo lo mismo. */
export function CandadoPrivada({ tam = 13 }: { tam?: number }) {
  return (
    <svg className="bt2-candado" width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Privada">
      <title>Privada</title>
      <rect x="5" y="10.5" width="14" height="10" rx="2.2" /><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
    </svg>
  );
}

/** ✏️ EL NOMBRE SE EDITA AHÍ MISMO (Marcos, 25 sep 2026: «al poner el mouse sobre una tarea, que
    aparezca un icono de lápiz para editar el nombre ahí mismo sin abrirla»). El lápiz va pegado
    al final del nombre y aparece al pasar el mouse por la fila (siempre en pantallas táctiles,
    como el pin). Tocarlo cambia el nombre por un campo con el texto elegido: Enter o salir del
    campo guarda, y Escape deja lo que había. Tocar el nombre sigue abriendo la tarea.
    El candado va en `extra`, entre el nombre y el lápiz: el lápiz escondido igual ocupa su
    lugar, y puesto antes dejaba el candado despegado del nombre. */
export function NombreEnFila({ nombre, clase, extra, onAbrir, onGuardar }: {
  nombre: string;
  extra?: ReactNode;
  /** La clase del nombre en esa lista: el campo la hereda para tener la misma letra. */
  clase: string;
  onAbrir: () => void;
  onGuardar: (nombre: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(nombre);
  /* 💬 EL NOMBRE ENTERO EN UN GLOBO, SÓLO SI SE CORTA (Marcos, 1 oct 2026: «suma un hoover pop up
     para mostrar el nombre si se acorta»). Es el globo oscuro del objetivo (`data-tip`), pero como
     elemento y no como `::after`: el botón recorta con `overflow: hidden` para los «…» y el globo
     saldría recortado con él. Va absoluto contra el mismo ancestro que el botón (`offsetLeft` y
     `offsetTop`), que en las tres listas es la fila. Reemplaza al `title` del navegador, que tardaba
     un segundo y salía aunque el nombre se leyera entero. Sólo con mouse: en una pantalla táctil el
     toque abre la tarea y el globo quedaría colgado. */
  const [globo, setGlobo] = useState<{ left: number; top: number } | null>(null);
  const cancelado = useRef(false);
  if (editando) {
    return (
      <input autoFocus className={`${clase} bt2-nombre-campo`} value={valor} aria-label="Nombre de la tarea"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValor(e.target.value)}
        onBlur={() => {
          const v = valor.trim();
          if (!cancelado.current && v && v !== nombre.trim()) onGuardar(v);
          setEditando(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
          /* `preventDefault` avisa al detalle abierto que este Escape ya se usó: sin eso, el
             detalle sacaba el foco del campo y ese blur guardaba lo que se quería descartar. */
          if (e.key === "Escape") { e.preventDefault(); cancelado.current = true; e.currentTarget.blur(); }
        }} />
    );
  }
  return (<>
    <button type="button" className={clase} onClick={onAbrir}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        const b = e.currentTarget;
        setGlobo(b.scrollWidth > b.clientWidth + 1 ? { left: b.offsetLeft, top: b.offsetTop } : null);
      }}
      onPointerLeave={() => setGlobo(null)}>{nombre}</button>
    {globo && <span className="bt2-globo-nombre" role="tooltip" style={{ left: globo.left, top: globo.top }}>{nombre}</span>}
    {extra}
    <button type="button" className="bt2-lapiz" aria-label={`Renombrar ${nombre}`} title="Renombrar"
      onClick={() => { cancelado.current = false; setValor(nombre); setGlobo(null); setEditando(true); }}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4.5 19.5h3.8L19 8.8a2.2 2.2 0 0 0-3.1-3.1L5.2 16.4l-.7 3.1Z" /><path d="m14.2 7.4 3.1 3.1" />
      </svg>
    </button>
  </>);
}

/* ── La bandera de prioridad ─────────────────────────────────────────────────────── */

export function Bandera({ prioridad, tam = 13 }: { prioridad: Prioridad | null; tam?: number }) {
  const token = prioridad ? TOKEN_PRIORIDAD[prioridad] : undefined;
  const color = token ? `var(${token})` : "var(--text-disabled)";
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" style={{ flex: "none" }} aria-hidden>
      <path d="M5 21V4h11l-1.8 4L16 12H5" fill={prioridad ? color : "none"} stroke={color}
        strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/* ── Menú flotante ───────────────────────────────────────────────────────────────
   Fijo y en un portal en <body>: así no lo recorta el scroll de la lista. Se mide al
   montar contra el botón que lo abrió; si la página scrollea, se cierra (quedaría
   señalando otra fila). Lleva la clase .bt2 para que le lleguen los colores. */
export function Pop({ ancla, ancho = 220, alto = 340, alinear = "izquierda", onCerrar, children, etiqueta, clase }: {
  ancla: HTMLElement | null;
  ancho?: number;
  alto?: number;
  alinear?: "izquierda" | "derecha";
  onCerrar: () => void;
  children: ReactNode;
  etiqueta: string;
  clase?: string;
}) {
  const caja = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxAlto: number } | null>(null);
  useLayoutEffect(() => {
    if (!ancla) return;
    const r = ancla.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, m = 8;
    const left = Math.max(m, Math.min(alinear === "derecha" ? r.right - ancho : r.left, vw - ancho - m));
    const abajo = vh - r.bottom - 6 - m, arriba = r.top - 6 - m;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- se mide una sola vez contra el botón ya dibujado
    setPos(abajo >= Math.min(alto, 260) || abajo >= arriba
      ? { left, top: r.bottom + 6, maxAlto: Math.max(160, abajo) }
      : { left, bottom: vh - r.top + 6, maxAlto: Math.max(160, arriba) });
  }, [ancla, ancho, alto, alinear]);

  useEffect(() => {
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (caja.current?.contains(t) || ancla?.contains(t)) return;
      onCerrar();
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onCerrar(); } };
    const rueda = (e: Event) => { if (!caja.current?.contains(e.target as Node)) onCerrar(); };
    document.addEventListener("mousedown", fuera, true);
    document.addEventListener("keydown", tecla, true);
    document.addEventListener("scroll", rueda, true);
    return () => {
      document.removeEventListener("mousedown", fuera, true);
      document.removeEventListener("keydown", tecla, true);
      document.removeEventListener("scroll", rueda, true);
    };
  }, [ancla, onCerrar]);

  if (!pos || typeof document === "undefined") return null;
  return createPortal(
    <div className="bt2" style={{ display: "contents" }}>
      <div ref={caja} className={`bt2-pop${clase ? ` ${clase}` : ""}`} role="dialog" aria-label={etiqueta} onClick={(e) => e.stopPropagation()}
        style={{ position: "fixed", zIndex: 1300, left: pos.left, width: ancho, maxHeight: pos.maxAlto, overflowY: "auto",
          ...(pos.bottom !== undefined ? { bottom: pos.bottom } : { top: pos.top }) }}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function OpcionPop({ sel, onClick, children, id, grande, activo }: {
  sel?: boolean; onClick: () => void; children: ReactNode; id?: string;
  /** El renglón de 34 px de la maqueta del detalle (punto 13), para los menús de Tipo y de
      Estado. Es un modificador y no el tamaño de base a propósito: los demás menús (orden,
      prioridad, objetivo, área) quedan en 32 y no se mueven con este cambio. */
  grande?: boolean;
  /** El renglón que marca el teclado (↑ ↓) en los menús con buscador. */
  activo?: boolean;
}) {
  return (
    <button type="button" role="option" aria-selected={!!sel} data-id={id}
      className={`bt2-opt${sel ? " sel" : ""}${grande ? " grande" : ""}${activo ? " activo" : ""}`} onClick={onClick}>
      {children}
      {sel && (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent-ink)" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }} aria-hidden>
          <path d="m5 12 5 5L20 7" />
        </svg>
      )}
    </button>
  );
}

/* ── El buscador de arriba de los menús ──────────────────────────────────────────────
   El mismo para el de personas, el de buscar tareas y el de «Mover» del menú de cada
   tarea: una caja con borde redondeado y el foco en azul, como la de ClickUp. Se queda
   pegada arriba mientras la lista scrollea. */
function isoDe(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
function masDias(iso: string, n: number): string {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return isoDe(d);
}
/** «4 mar». Es la pista de los atajos largos, donde el día de la semana no dice nada. */
function diaCorto(iso: string): string {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  return Number.isNaN(d.getTime()) ? "" : `${d.getUTCDate()} ${MES_CORTO[d.getUTCMonth()]}`;
}
function mesDe(iso: string): { anio: number; mes: number } {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  return { anio: d.getUTCFullYear(), mes: d.getUTCMonth() };
}

/** Los atajos, calculados contra el HOY de la empresa (nunca contra el reloj del
    navegador de quien mira: si no, «Hoy» significa cosas distintas según el país). */
function atajos(hoy: string): { label: string; pista: string; iso: string }[] {
  const d = new Date(hoy + "T12:00:00Z");
  const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  const lunesQueViene = masDias(hoy, 8 - dow);
  /* El sábado QUE VIENE. Con `6 - dow`, un sábado daba 0 días → «próximo fin de semana»
     era hoy mismo, que no es lo que nadie entiende por esa frase. */
  const sabado = masDias(hoy, dow >= 6 ? 6 - dow + 7 : 6 - dow);
  const nom = (iso: string) => ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"][new Date(iso + "T12:00:00Z").getUTCDay()];
  return [
    { label: "Hoy", pista: nom(hoy), iso: hoy },
    { label: "Mañana", pista: nom(masDias(hoy, 1)), iso: masDias(hoy, 1) },
    { label: "Próxima semana", pista: nom(lunesQueViene), iso: lunesQueViene },
    { label: "Próximo fin de semana", pista: nom(sabado), iso: sabado },
    { label: "2 semanas", pista: diaCorto(masDias(hoy, 14)), iso: masDias(hoy, 14) },
    { label: "4 semanas", pista: diaCorto(masDias(hoy, 28)), iso: masDias(hoy, 28) },
    { label: "8 semanas", pista: diaCorto(masDias(hoy, 56)), iso: masDias(hoy, 56) },
  ];
}

const Flecha = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

/** Las cuatro unidades del armador «Personalizada», con la regla que guarda cada una. */
const UNIDADES: { id: "diaria" | "semanal" | "mensual" | "anual"; uno: string; varios: string }[] = [
  { id: "diaria", uno: "día", varios: "días" },
  { id: "semanal", uno: "semana", varios: "semanas" },
  { id: "mensual", uno: "mes", varios: "meses" },
  { id: "anual", uno: "año", varios: "años" },
];
const INICIAL_DIA = ["L", "M", "M", "J", "V", "S", "D"];

/** «El día 30», «El último día», «El último miércoles», «El cuarto jueves». */
function textoOpcionMes(o: ReturnType<typeof opcionesDelMes>[number]): string {
  if (o.modo === "ultimo_dia") return "El último día";
  if (o.modo === "dia_semana") return `El ${NOMBRE_SEMANA[o.semana ?? 1]} ${DIAS_SEMANA_LARGO[(o.dia_semana ?? 1) - 1]}`;
  return `El día ${o.dia}`;
}

/** La pista de cada atajo, sacada de la fecha de la tarea: «Semanal · jue», «Mensual · día 30». */
function pistaAtajo(id: string, iso: string): string {
  const ds = diaSemanaDe(iso);
  if (id === "semanal" && ds) return DIAS_SEMANA_CORTO[ds - 1];
  if (id === "habiles") return "lun a vie";
  if (id === "mensual") return `día ${Number(iso.slice(8, 10))}`;
  if (id === "anual") return diaCorto(iso);
  return "";
}

export function SelectorFecha({ valor, hoy, onElegir, onLimpiar, recurrencia, onRecurrencia, hora, onHora }: {
  valor: string | null;
  hoy: string;
  /** La hora (HH:MM) de esta fecha, si se puede poner (Juan, 10/12). Sin `onHora` no aparece el campo. */
  hora?: string | null;
  onHora?: (h: string | null) => void;
  onElegir: (iso: string) => void;
  onLimpiar: () => void;
  recurrencia?: Recurrencia | null;
  /** Se llama con la regla ENTERA elegida, o con `null` para dejar de repetir.
      🔁 Versión 2 (24 sep 2026): antes llegaban sueltos `(regla, dias, detalle)` y cada uno
      de los tres receptores armaba el objeto a mano; así se había perdido el texto de
      «Personalizada» (el tercer argumento que nadie leía). Ahora la regla viaja armada y
      limpia (`armarRecurrencia`), con sus días de la semana, su «cada» y su modo del mes. */
  onRecurrencia?: (r: Recurrencia | null) => void;
}) {
  const [vista, setVista] = useState<"cal" | "rec" | "perso">("cal");
  const [mes, setMes] = useState(() => mesDe(valor ?? hoy));
  /** La fecha que arma las opciones (el día de la semana, «el último miércoles»): la de la
      tarea, o hoy si todavía no tiene. */
  const fechaRef = (valor ?? hoy).slice(0, 10);

  /* ── El armador de «Personalizada» ─────────────────────────────────────────────────
     Se carga AL ABRIRLO (no al montar el selector): el popover queda abierto después de
     elegir un atajo o cambiar la fecha, y el armador tiene que arrancar con lo de ese
     momento, no con lo que había cuando se abrió el popover. Arranca con la regla que ya
     tiene la tarea (así se corrige) y, si no tiene, con «cada 1 semana» el día de la fecha.
     `cadaTxt` es el texto del campo tal cual se escribe: si el campo se corrigiera a 1 en
     cada tecla, borrar el «1» para poner un 3 daría «13». */
  const [borrador, setBorrador] = useState<Recurrencia>({ regla: "semanal" });
  const [cadaTxt, setCadaTxt] = useState("1");
  const abrirPerso = () => {
    const dsFecha = diaSemanaDe(fechaRef) ?? 1;
    const r = recurrencia && recurrencia.regla !== "personalizada" && recurrencia.regla !== "dias" ? { ...recurrencia } : null;
    const b: Recurrencia = r ?? { regla: "semanal", dias_semana: [dsFecha] };
    /* Una semanal sin días (la de siempre) se repite el día de la fecha: se muestra ése
       marcado, así tocar otro día lo SUMA en vez de reemplazarlo. */
    if (b.regla === "semanal" && !b.dias_semana?.length) b.dias_semana = [dsFecha];
    setBorrador(b);
    setCadaTxt(String(b.cada && b.cada > 1 ? b.cada : 1));
    setVista("perso");
  };
  /** Guarda, salvo que no haya cambiado nada: volver a guardar la misma mensual le borraría
      el ancla del día (el 31 que en septiembre cae 30), porque el ancla la pone el servidor. */
  const guardarRegla = (r: Recurrencia | null) => {
    if (onRecurrencia && !mismaRecurrencia(r, recurrencia)) onRecurrencia(r);
    setVista("cal");
  };

  if (vista === "perso" && onRecurrencia) {
    const unidad = UNIDADES.find((u) => u.id === borrador.regla) ?? UNIDADES[1];
    const cada = borrador.cada && borrador.cada > 1 ? borrador.cada : 1;
    const dsFecha = diaSemanaDe(fechaRef);
    /* «Cada semana, el día de la fecha» ES la «Semanal» de siempre: se guarda así, así el
       atajo queda marcado y la regla sigue a la fecha si la fecha cambia. */
    const bruto = armarRecurrencia(borrador);
    const limpio: Recurrencia | null = bruto?.regla === "semanal" && !bruto.cada
      && bruto.dias_semana?.length === 1 && bruto.dias_semana[0] === dsFecha
      ? { regla: "semanal" } : bruto;
    const poner = (cambio: Partial<Recurrencia>) => setBorrador((b) => ({ ...b, ...cambio }));
    const elegirUnidad = (id: typeof UNIDADES[number]["id"]) => setBorrador((b) => ({
      regla: id, ...(b.cada && b.cada > 1 ? { cada: b.cada } : {}),
      ...(id === "semanal" ? { dias_semana: [diaSemanaDe(fechaRef) ?? 1] } : {}),
    }));
    const dias = borrador.dias_semana ?? [];
    const alternarDia = (d: number) => {
      const set = new Set(dias);
      if (set.has(d)) set.delete(d); else set.add(d);
      /* Nunca queda sin días: sacar el último es volver al día de la fecha, que es lo mismo
         que una semanal a secas. */
      poner({ dias_semana: set.size ? [...set].sort((a, b) => a - b) : [diaSemanaDe(fechaRef) ?? d] });
    };
    const opcionesMes = opcionesDelMes(fechaRef);
    const modoActual = (o: ReturnType<typeof opcionesDelMes>[number]) =>
      (borrador.modo_mes ?? "dia") === o.modo
      && (o.modo !== "dia_semana" || (borrador.semana === o.semana && borrador.dia_semana === o.dia_semana));
    return (
      <div className="bt2-dp-rec">
        <div className="bt2-dp-rec-head">
          <button type="button" className="bt2-dp-flecha" onClick={() => setVista("rec")} aria-label="Volver">
            <Flecha d="m15 6-6 6 6 6" />
          </button>
          <span>Personalizada</span>
        </div>
        <div className="bt2-dp-cada">
          <span>Cada</span>
          <input className="bt2-campo bt2-dp-num" type="number" min={1} max={99} inputMode="numeric"
            aria-label="Cada cuántos" value={cadaTxt}
            onChange={(e) => {
              setCadaTxt(e.target.value);
              const n = Math.round(Number(e.target.value));
              if (e.target.value !== "" && Number.isFinite(n) && n >= 1) poner({ cada: Math.min(99, n) });
            }}
            onBlur={() => setCadaTxt(String(cada))} />
          <div className="bt2-dp-seg" role="radiogroup" aria-label="Unidad">
            {UNIDADES.map((u) => (
              <button key={u.id} type="button" role="radio" aria-checked={unidad.id === u.id}
                className={unidad.id === u.id ? "on" : ""} onClick={() => elegirUnidad(u.id)}>
                {cada === 1 ? u.uno : u.varios}
              </button>
            ))}
          </div>
        </div>
        {unidad.id === "semanal" && (
          <div className="bt2-dp-dsem" role="group" aria-label="Qué días">
            {INICIAL_DIA.map((l, i) => (
              <button key={i} type="button" aria-pressed={dias.includes(i + 1)} title={DIAS_SEMANA_LARGO[i]}
                className={dias.includes(i + 1) ? "on" : ""} onClick={() => alternarDia(i + 1)}>{l}</button>
            ))}
          </div>
        )}
        {unidad.id === "mensual" && opcionesMes.map((o) => (
          <OpcionPop key={`${o.modo}${o.semana ?? ""}`} sel={modoActual(o)}
            onClick={() => poner(o.modo === "dia_semana"
              ? { modo_mes: "dia_semana", semana: o.semana, dia_semana: o.dia_semana }
              : { modo_mes: o.modo, semana: undefined, dia_semana: undefined })}>
            <span>{textoOpcionMes(o)}</span>
          </OpcionPop>
        ))}
        <div className="bt2-dp-resumen">
          <span>{textoRecurrencia(limpio)}</span>
          <button type="button" className="bt2-dp-guardar" disabled={!limpio}
            onClick={() => guardarRegla(limpio)}>
            Guardar
          </button>
        </div>
      </div>
    );
  }

  if (vista === "rec" && onRecurrencia) {
    const esAtajo = ATAJOS_RECURRENCIA.some((a) => mismaRecurrencia(a.regla, recurrencia));
    return (
      <div className="bt2-dp-rec">
        <div className="bt2-dp-rec-head">
          <button type="button" className="bt2-dp-flecha" onClick={() => setVista("cal")} aria-label="Volver al calendario">
            <Flecha d="m15 6-6 6 6 6" />
          </button>
          <span>Se repite</span>
        </div>
        {/* Los atajos salen del catálogo y no de una lista escrita acá. */}
        {ATAJOS_RECURRENCIA.map((a) => (
          <OpcionPop key={a.id} sel={mismaRecurrencia(a.regla, recurrencia)}
            onClick={() => guardarRegla(armarRecurrencia(a.regla))}>
            <span>{a.label}</span>
            <span className="bt2-dp-pista">{pistaAtajo(a.id, fechaRef)}</span>
          </OpcionPop>
        ))}
        {/* «Personalizada» abre el armador: cada cuántos días, semanas, meses o años, qué días
            de la semana y qué día del mes. Si la regla actual no es un atajo, se ve acá. */}
        <OpcionPop sel={!!recurrencia && !esAtajo} onClick={abrirPerso}>
          <span>Personalizada…</span>
          {recurrencia && !esAtajo && (
            <span className="bt2-dp-pista largo" title={textoRecurrencia(recurrencia)}>{textoRecurrencia(recurrencia)}</span>
          )}
        </OpcionPop>
        {recurrencia && (
          <OpcionPop onClick={() => { onRecurrencia(null); setVista("cal"); }}>
            <span className="bt2-dp-rojo">No repetir</span>
          </OpcionPop>
        )}
      </div>
    );
  }

  /* La grilla del mes: arranca el lunes de la semana del día 1 y llega a 42 celdas,
     así ningún mes cambia de alto y el popover no salta al pasar de mes. */
  const primero = new Date(Date.UTC(mes.anio, mes.mes, 1, 12));
  const dowPrimero = primero.getUTCDay() === 0 ? 7 : primero.getUTCDay();
  const arranque = new Date(primero);
  arranque.setUTCDate(primero.getUTCDate() - (dowPrimero - 1));
  const dias = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(arranque);
    d.setUTCDate(arranque.getUTCDate() + i);
    return { iso: isoDe(d), n: d.getUTCDate(), delMes: d.getUTCMonth() === mes.mes };
  });
  const elegido = valor?.slice(0, 10) ?? null;
  /* 📅 Las próximas vueltas de una recurrente, en celeste (Marcos, 24 sep 2026). */
  const proximas = new Set(recurrencia && elegido ? vueltasEntre(elegido, recurrencia, dias[0].iso, dias[dias.length - 1].iso) : []);
  const mover = (n: number) => setMes((m) => {
    const t = m.mes + n;
    return { anio: m.anio + Math.floor(t / 12), mes: ((t % 12) + 12) % 12 };
  });

  return (
    <div className="bt2-dp">
      <div className="bt2-dp-atajos">
        {atajos(hoy).map((a) => (
          <button key={a.label} type="button" className="bt2-opt" onClick={() => onElegir(a.iso)}>
            <span>{a.label}</span>
            <span className="bt2-dp-pista">{a.pista}</span>
          </button>
        ))}
        <span className="bt2-sep" />
        {onRecurrencia && (
          <button type="button" className="bt2-opt" onClick={() => setVista("rec")}>
            {/* Con una regla puesta dice «Se repite» y no «Definir recurrencia»: en los 185 px
                del renglón las dos cosas no entraban y se cortaba la etiqueta («Definir re…»),
                que es justo lo que no se puede perder. La etiqueta no se achica; la que se
                corta con puntos es la regla. */}
            <span className="bt2-dp-lbl">{recurrencia ? "Se repite" : "Definir recurrencia"}</span>
            {/* Lo que ya tiene va a la derecha, como la pista de los atajos: así se ve si
                la tarea se repite sin tener que entrar. */}
            {recurrencia && (
              <span className="bt2-dp-pista largo" title={textoRecurrencia(recurrencia)}>{textoRecurrencia(recurrencia)}</span>
            )}
            <span className="bt2-dp-pista" aria-hidden><Flecha d="m9 6 6 6-6 6" /></span>
          </button>
        )}
        {valor && (
          <button type="button" className="bt2-opt" onClick={onLimpiar}>
            <span className="bt2-dp-rojo">Sacar la fecha</span>
          </button>
        )}
      </div>
      <div className="bt2-dp-cal">
        <div className="bt2-dp-mes">
          <span className="bt2-dp-mes-txt">{MESES[mes.mes]} {mes.anio}</span>
          {/* «Hoy» de acá MUEVE el calendario al mes de hoy; el «Hoy» de los atajos ELIGE
              el día. Son dos cosas y por eso hay dos botones. */}
          <button type="button" className="bt2-dp-hoy" onClick={() => setMes(mesDe(hoy))} title="Ir al mes de hoy">Hoy</button>
          <button type="button" className="bt2-dp-flecha" aria-label="Mes anterior" onClick={() => mover(-1)}>
            <Flecha d="m6 15 6-6 6 6" />
          </button>
          <button type="button" className="bt2-dp-flecha" aria-label="Mes siguiente" onClick={() => mover(1)}>
            <Flecha d="m6 9 6 6 6-6" />
          </button>
        </div>
        <div className="bt2-dp-grid">
          {DOW.map((d) => <span key={d} className="bt2-dp-dow">{d}</span>)}
          {dias.map((d) => (
            <button key={d.iso} type="button"
              className={`bt2-dp-dia${d.delMes ? "" : " otro"}${d.iso === hoy ? " hoy" : ""}${elegido === d.iso ? " elegido" : ""}${proximas.has(d.iso) ? " proxima" : ""}`}
              aria-label={`${d.n} de ${MESES[Number(d.iso.slice(5, 7)) - 1].toLowerCase()}`} onClick={() => onElegir(d.iso)}>
              {d.n}
            </button>
          ))}
        </div>
        {onHora && <CampoHora valor={hora ?? null} onCambiar={onHora} />}
      </div>
    </div>
  );
}

/** «Hora»: se escribe como sale («21», «2130», «9.30», «21hs») y se guarda con Enter o al salir. Si no es una hora, el
    casillero se pinta en rojo y no se guarda nada. Opcional: vacío = sin hora. */
export function CampoHora({ valor, onCambiar }: { valor: string | null; onCambiar: (h: string | null) => void }) {
  const [txt, setTxt] = useState(valor ?? "");
  const [mal, setMal] = useState(false);
  useEffect(() => { setTxt(valor ?? ""); setMal(false); }, [valor]);
  const guardar = () => {
    if (!txt.trim()) { setMal(false); if (valor) onCambiar(null); return; }
    const h = normalizarHora(txt);
    if (!h) { setMal(true); return; }
    setMal(false); setTxt(h);
    if (h !== valor) onCambiar(h);
  };
  return (
    <div className="bt2-dp-hora">
      <span className="bt2-dp-hora-lbl">Hora</span>
      <input className={`bt2-dp-hora-campo${mal ? " mal" : valor ? " lleno" : ""}`} value={txt} placeholder="hh:mm" inputMode="numeric"
        aria-label="Hora (opcional)" aria-invalid={mal} maxLength={7}
        onChange={(e) => { setTxt(e.target.value); setMal(false); }} onBlur={guardar}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); guardar(); } }} />
      {mal ? <span className="bt2-dp-hora-pista mal">Así: 21:30</span>
        : valor ? <button type="button" className="bt2-dp-hora-sacar" onClick={() => { setTxt(""); onCambiar(null); }}>Sacar hora</button>
        : <span className="bt2-dp-hora-pista">opcional</span>}
    </div>
  );
}

/* ── Avisos ──────────────────────────────────────────────────────────────────────── */

/** Un cartel que dice lo que pasó y se va solo. Los errores de escritura de este
    módulo se cuentan ACÁ y nunca con un `throw`: en producción Next reemplaza el
    mensaje de un error de server action por uno en inglés que no explica nada. */
export function useAviso() {
  const [texto, setTexto] = useState<string | null>(null);
  useEffect(() => {
    if (!texto) return;
    const t = setTimeout(() => setTexto(null), 6000);
    return () => clearTimeout(t);
  }, [texto]);
  const nodo = texto ? <div className="bt2-toast" role="status">{texto}</div> : null;
  return { avisar: setTexto, nodo };
}

/* ── El selector «¿A qué objetivo empuja?» ───────────────────────────────────────────

/* ── Lo propio de Apicanta ─────────────────────────────────────────────────────── */

/** El menú de estado: los seis, agrupados como en Blue OS. */
export function PopEstado({ ancla, valor, onElegir, onCerrar }: {
  ancla: HTMLElement | null; valor: EstadoTarea; onElegir: (e: EstadoTarea) => void; onCerrar: () => void;
}) {
  return (
    <Pop ancla={ancla} ancho={210} etiqueta="Estado" onCerrar={onCerrar}>
      {ESTADOS.map((s) => (
        <OpcionPop key={s.id} grande sel={s.id === valor} onClick={() => { onElegir(s.id); onCerrar(); }}>
          <IconoTarea tipo="tarea" estado={s.id} decorativo />
          <span style={{ flex: 1 }}>{s.label}</span>
        </OpcionPop>
      ))}
    </Pop>
  );
}

export function PopPrioridad({ ancla, valor, onElegir, onCerrar }: {
  ancla: HTMLElement | null; valor: Prioridad | null; onElegir: (p: Prioridad) => void; onCerrar: () => void;
}) {
  return (
    <Pop ancla={ancla} ancho={180} etiqueta="Prioridad" onCerrar={onCerrar}>
      {PRIORIDADES.map((p) => (
        <OpcionPop key={p.id} sel={p.id === valor} onClick={() => { onElegir(p.id); onCerrar(); }}>
          <Bandera prioridad={p.id} />
          <span style={{ flex: 1 }}>{p.label}</span>
        </OpcionPop>
      ))}
    </Pop>
  );
}

/** Las caras apiladas, hasta 3 y «+N». */
export function CarasResponsables({ ids, equipo, fotos, max = 3, tam = 22 }: {
  ids: ID[]; equipo: MiembroEquipo[]; fotos?: Record<ID, string | null | undefined>; max?: number; tam?: number;
}) {
  const quienes = ids.map((id) => equipo.find((m) => m.id === id)).filter((m): m is MiembroEquipo => !!m);
  const ver = quienes.slice(0, max);
  return (
    <span className="bt2-caras" title={quienes.map((m) => m.nombre).join(", ")}>
      {ver.map((m) => <Avatar key={m.id} nombre={m.nombre} size={tam} foto={fotos?.[m.id]} />)}
      {quienes.length > max && <span className="bt2-caras-mas">+{quienes.length - max}</span>}
    </span>
  );
}

/** Elegir responsables: buscador arriba y la lista del equipo activo, con el puesto. Varios
    a la vez (hasta 10); `uno` para elegir una sola persona (dueño de un objetivo). */
export function PopPersonas({ ancla, equipo, fotos, elegidos, yo, uno, onCambiar, onCerrar, etiqueta = "Responsables" }: {
  ancla: HTMLElement | null; equipo: MiembroEquipo[]; fotos?: Record<ID, string | null | undefined>;
  elegidos: ID[]; yo?: ID | null; uno?: boolean; onCambiar: (ids: ID[]) => void; onCerrar: () => void; etiqueta?: string;
}) {
  const [q, setQ] = useState("");
  const activos = equipo.filter((m) => m.activo || elegidos.includes(m.id));
  /* Yo primero, después los elegidos, después el resto por nombre. */
  const orden = [...activos].sort((a, b) =>
    Number(b.id === yo) - Number(a.id === yo) || Number(elegidos.includes(b.id)) - Number(elegidos.includes(a.id)) || a.nombre.localeCompare(b.nombre));
  const lista = q.trim() ? orden.filter((m) => sinTildes(`${m.nombre} ${m.puesto ?? ""}`).includes(sinTildes(q.trim()))) : orden;
  const alternar = (id: ID) => {
    if (uno) { onCambiar(elegidos.includes(id) ? [] : [id]); onCerrar(); return; }
    onCambiar(elegidos.includes(id) ? elegidos.filter((x) => x !== id) : [...elegidos, id]);
  };
  return (
    <Pop ancla={ancla} ancho={270} alto={380} etiqueta={etiqueta} onCerrar={onCerrar} clase="bt2-pp">
      {/* La banda pegada arriba es `.bt2-buscar` (tapa lo que scrollea por debajo); el campo va adentro. Con la clase
          puesta en el input, el campo mismo se corría 6 px y la lista asomaba por arriba (Juan, 10/12). */}
      <div className="bt2-buscar">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input autoFocus value={q} placeholder="Buscar persona o puesto" aria-label="Buscar persona"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && lista[0]) alternar(lista[0].id); }} style={{ width: "100%" }} />
      </div>
      {lista.length === 0 && <div className="bt2-vacio-pop">Nadie con ese nombre</div>}
      {lista.map((m) => (
        <OpcionPop key={m.id} sel={elegidos.includes(m.id)} onClick={() => alternar(m.id)}>
          <Avatar nombre={m.nombre} size={22} foto={fotos?.[m.id]} />
          <span className="bt2-pp-nombre">
            <span className="bt2-pp-linea">{m.nombre}{m.id === yo ? " (yo)" : ""}</span>
            {m.puesto && <span className="bt2-pp-puesto">{m.puesto}</span>}
          </span>
        </OpcionPop>
      ))}
    </Pop>
  );
}

/** «¿A qué objetivo empuja?»: los objetivos activos, los del mismo proyecto primero. */
export function PopObjetivo({ ancla, objetivos, proyectoId, elegido, onElegir, onCerrar }: {
  ancla: HTMLElement | null; objetivos: Objetivo[]; proyectoId?: ID | null; elegido?: ID | null;
  onElegir: (id: ID | null) => void; onCerrar: () => void;
}) {
  const activos = objetivos.filter((o) => o.estado === "activo" || o.id === elegido)
    .sort((a, b) => Number(b.proyectoId === proyectoId) - Number(a.proyectoId === proyectoId) || a.orden - b.orden);
  return (
    <Pop ancla={ancla} ancho={280} etiqueta="Objetivo" onCerrar={onCerrar}>
      {activos.length === 0 && <div className="bt2-vacio-pop">Todavía no hay objetivos cargados</div>}
      {activos.map((o) => (
        <OpcionPop key={o.id} sel={o.id === elegido} onClick={() => { onElegir(o.id); onCerrar(); }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.nombre}</span>
        </OpcionPop>
      ))}
      {elegido && <OpcionPop onClick={() => { onElegir(null); onCerrar(); }}><span className="bt2-dp-rojo">Sacar el objetivo</span></OpcionPop>}
    </Pop>
  );
}

const ico = (d: ReactNode, tam = 14) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
export const IcoMas = ico(<path d="M12 5v14M5 12h14" />);
export const IcoCerrar = ico(<path d="M18 6 6 18M6 6l12 12" />, 17);
export const IcoPersonaMas = ico(<><circle cx="10" cy="8" r="3.5" /><path d="M3.5 20a6.5 6.5 0 0 1 13 0" /><path d="M19 8v6M16 11h6" /></>);
export const IcoCalendarioMas = ico(<><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>);
export const IcoPin = ico(<><path d="M9 4h6l-1 6 3 3H7l3-3-1-6Z" /><path d="M12 13v7" /></>);
export const IcoCandado = ico(<><rect x="5" y="10.5" width="14" height="10" rx="2.2" /><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" /></>);
