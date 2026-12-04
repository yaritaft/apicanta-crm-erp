import type { Ajustes, CampoOpcionesCrm, ColorCrm, EstadoApp, EstadoSesion, OpcionCrm, OportunidadCrm, Resell, ResultadoLlamada, Sesion, TablaCrm } from "./types";
import { entraEnTabla, esCompra, estadoAutomatico, filasCrm, opcionesDe, reprogramada, sinTildes, tablasDe, type FilaCrm } from "./crm";
import { estadosDeResell, resellNoSePresento, resellResuelto } from "./resell-estado";
import { esLlamadaDeResell } from "./resells";
import { tonoDeResell } from "./resell-tono";
import { claseDeLlamada, type ClaseDeLlamada } from "./clase-de-llamada";

/* ==================================================================
   Los estados de una llamada de venta: una sola fuente.

   Son dos, los del Airtable de ventas que se copiaron a la grilla:
   - Estado Pre-Call: lo que pasó antes (Confirmado, Reagendar, Sin
     Respuesta).
   - Estado de Llamada: cómo terminó (Compra Full, Seguimiento Nutrición,
     Inasistió, Lead descartado…).
   Las opciones se editan desde la grilla y quedan en Ajustes. El CRM, la
   grilla, la Agenda, la ficha, el cierre del día, el Dashboard y Webinars
   muestran y cambian estos dos con lo de este archivo: lo que se cambia
   en un lugar aparece en todos.

   Lo demás no se carga, se deduce del Estado de Llamada:
   - si la llamada se hizo, no vino o se canceló, que es lo que cuenta la
     asistencia del Dashboard (estadoDeAgenda);
   - si cerró o no, para el Informe del CRM (desenlaceDe);
   - en qué etapa queda su oportunidad (lib/etapas-auto.ts).

   Sin nada cargado, dice «Por venir» si todavía no fue y «Sin cargar» si
   ya pasó: no son estados, son el aviso de que falta.

   Y «sin nada cargado» se mira en TODOS los lugares donde se carga (Santi,
   30/11: «hay llamadas que el closer carga bien, pero en la Agenda aparecen
   sin cargar o en el estado anterior»). Eran dos casos:
   - Una llamada de resell o de testimonio se carga en la solapa Resell (o en
     Mi panel), no acá: la Agenda decía «Sin cargar» con el testimonio grabado.
     Su estado es el de su fila de Resell.
   - La agenda que se reprogramó quedaba con su último estado («Canceló»),
     como si la persona no hubiera vuelto: dice «Reprogramó» y cuál la
     reemplaza, con cómo terminó esa.
   ================================================================== */

export const SIN_CARGAR = "Sin cargar";
export const POR_VENIR = "Por venir";

/* Las llamadas que se trajeron del Airtable de Booking Calls (21/10: 1.883, de marzo a septiembre) y allá tampoco
   decían cómo terminaron. No son tarea de nadie: a Mariano el cierre del día le pedía cargar llamadas de marzo con
   leads que nunca tuvo (28/10). Se ven con lo que decía el Airtable («Airtable: No compra») o «Sin dato (Airtable)»,
   y no cuentan como sin cargar en el cierre del día, en Mi panel ni en el CRM. Si alguien les carga un estado, vale
   ése. Las de Calendly (las de la app) siguen pidiéndose todas. */
export const SIN_DATO_AIRTABLE = "Sin dato (Airtable)";

/** Una llamada traída del Airtable nunca es una pendiente, diga lo que diga: sin estado o con el «2da Agenda (auto)» que
    se le pone sola. Mariano (02/11) seguía viendo 34 por ese segundo caso. Es la única regla: la usan el Estado de Llamada
    y los strikes del cierre del día. */
export const esImportada = (s: { origen?: string }) => s.origen === "airtable";

/** Lo que se lee de una llamada importada del Airtable sin estado, o null si no es una. */
export function avisoDeImportada(s: { origen?: string; extra?: Record<string, unknown> }): string | null {
  if (!esImportada(s)) return null;
  const at = s.extra?.airtable as { estadoAirtable?: unknown } | undefined;
  /* «❌ NO USAR (No compra)» era una opción vieja del Airtable: queda lo de adentro. */
  const limpio = String(at?.estadoAirtable ?? "").replace(/^[❌\s]*NO USAR\s*\(?/i, "").replace(/\)\s*$/, "").trim();
  return limpio ? `Airtable: ${limpio}` : SIN_DATO_AIRTABLE;
}
/* Una sesión que no es de venta (una 1 a 1, un testimonio) y se hizo: las
   de venta dicen cómo terminó. */
export const HECHA = "Hecha";

/* Cómo terminó, para las cuentas del Informe. */
export const CON_CIERRE = "Con cierre";
export const SIN_CIERRE = "Sin cierre";
export const NO_SE_PRESENTO = "No se presentó";
export const REPROGRAMO = "Reprogramó";
export const CANCELADA = "Cancelada";
export type Desenlace =
  | typeof CON_CIERRE | typeof SIN_CIERRE | typeof NO_SE_PRESENTO | typeof REPROGRAMO | typeof CANCELADA
  | typeof SIN_CARGAR | typeof POR_VENIR;

/* Lo que cargaba el cierre del día antes de que los estados fueran uno
   solo: vale mientras la llamada no tenga su Estado de Llamada. */
const DE_RESULTADO: Record<ResultadoLlamada, Desenlace> = {
  compro: CON_CIERRE, "no-compro": SIN_CIERRE, "no-vino": NO_SE_PRESENTO, reprogramo: REPROGRAMO,
};

/** «Reagendar»: la persona pidió otra fecha; la agenda nueva entra sola
    de Calendly. */
export const esReagendar = (estadoPreCall?: string | null) => /reagend|reprogram/.test(sinTildes(estadoPreCall ?? ""));

/* ---------- Qué dice de la agenda ---------- */

const agendaDe = (o?: OpcionCrm): EstadoSesion | undefined => o?.llamada ?? (o?.auto === "cancelada" ? "cancelada" : undefined);

const AGENDAS: readonly EstadoSesion[] = ["agendada", "hecha", "no-show", "cancelada"];

/** Cómo estaba la agenda antes de que el Estado de Llamada la moviera (o la
    confirmara): la anota el store al cargar el estado, en `extra.agendaAntes`
    (sin columna nueva, sin SQL), y vaciar el estado vuelve a eso. Una marca
    que no es un estado de la agenda no cuenta. */
export function agendaAntesDe(s: { extra?: Record<string, unknown> | null }): EstadoSesion | undefined {
  const a = s.extra?.agendaAntes;
  return AGENDAS.includes(a as EstadoSesion) ? (a as EstadoSesion) : undefined;
}

/** Cómo queda la agenda (hecha, no vino, cancelada) cuando el Estado de
    Llamada pasa a `nuevo`; undefined si no la mueve. Una opción de compra
    o de seguimiento la da por hecha; «Inasistió», por que no vino;
    «Canceló», por cancelada.

    Vaciar el estado la devuelve a como estaba, si era ese estado el que la
    había marcado: a lo que dice `extra.agendaAntes`, que sabe si Calendly la
    había cancelado o dado por no-show, o si el equipo ya la había marcado
    hecha a mano. Sin esa marca (los estados cargados antes de que existiera)
    se supone que estaba agendada, salvo lo que canceló Calendly
    (`canceladaEn`), que sigue cancelado. Si después alguien movió la agenda a
    mano, no se toca. */
export function estadoDeAgenda(
  s: Pick<Sesion, "estado" | "estadoLlamada" | "canceladaEn"> & { extra?: Record<string, unknown> | null },
  nuevo: string | undefined | null, opciones: OpcionCrm[],
): EstadoSesion | undefined {
  const de = (n?: string | null) => (n ? opciones.find((o) => o.nombre === n) : undefined);
  const quiere = agendaDe(de(nuevo));
  if (quiere) return quiere === s.estado ? undefined : quiere;
  if (!nuevo && s.estadoLlamada) {
    const antes = agendaDe(de(s.estadoLlamada));
    if (antes && antes === s.estado) {
      const vuelve = agendaAntesDe(s) ?? (s.canceladaEn ? "cancelada" : "agendada");
      return vuelve === s.estado ? undefined : vuelve;
    }
  }
  return undefined;
}

/** Qué hacer con la marca `extra.agendaAntes` cuando el Estado de Llamada
    pasa a `nuevo`: la agenda de antes, para anotarla; `null`, para borrarla;
    undefined, para dejarla como está. La marca es la agenda que no es de
    ningún estado: la que había antes de cargar el primero.

    - De vacío a cargado (cualquier estado, aunque no toque la agenda): se
      anota la agenda tal como está. Así vaciar uno que no la movió no la toca.
    - De un estado a otro: sigue valiendo, salvo que la agenda ya no diga lo
      que decía el de antes. Entonces la movió otro —Calendly la dio por
      no-show, el equipo la marcó hecha— y la de ahora es la que se anota.
      Un estado cargado antes de la marca no se reconstruye: no se inventa.
    - Vaciar el estado la borra. */
export function marcaDeAgenda(
  s: Pick<Sesion, "estado" | "estadoLlamada"> & { extra?: Record<string, unknown> | null },
  nuevo: string | undefined | null, opciones: OpcionCrm[],
): EstadoSesion | null | undefined {
  if (!nuevo) return agendaAntesDe(s) ? null : undefined;
  if (!s.estadoLlamada) return s.estado;
  const dijo = agendaDe(opciones.find((o) => o.nombre === s.estadoLlamada));
  return dijo && dijo !== s.estado ? s.estado : undefined;
}

/* ---------- Qué pregunta el cierre del día ---------- */

/** Lo que falta saber según el Estado de Llamada: de una compra, la venta;
    de una que quedó en seguimiento, por qué no cerró, si hubo oferta y
    para cuándo; de una que se perdió, por qué y si hubo oferta. De una
    que no vino o se canceló, nada. */
export type PreguntaEod = "venta" | "seguimiento" | "perdida" | "nada";

export function preguntaDe(o?: OpcionCrm): PreguntaEod {
  if (!o) return "nada";
  if (esCompra(o)) return "venta";
  if (o.oportunidad === "perdida") return "perdida";
  if (o.llamada === "hecha" && !o.oportunidad) return "seguimiento";
  return "nada";
}

/* ---------- Cómo terminó ---------- */

/** Con cierre, sin cierre, no se presentó… deducido de sus estados.
    `cargada` es la opción del Estado de Llamada que alguien cargó (no la
    automática). */
export function desenlaceDe(
  s: Pick<Sesion, "estado" | "estadoPreCall" | "resultado">, cargada: OpcionCrm | undefined, o: { venta: boolean; paso: boolean },
): Desenlace {
  if (o.venta || esCompra(cargada)) return CON_CIERRE;
  if (s.estado === "cancelada") return CANCELADA;
  if (s.estado === "no-show" || cargada?.llamada === "no-show") return NO_SE_PRESENTO;
  if (cargada && (cargada.llamada === "hecha" || cargada.oportunidad === "perdida" || cargada.oportunidad === "devolucion")) return SIN_CIERRE;
  if (s.resultado) return DE_RESULTADO[s.resultado];
  /* «Reagendar» del Pre-Call o «Reagendó» cargado como Estado de Llamada: pidió otra fecha. Va en el mismo lugar de la prioridad: una agenda que
     Calendly ya dio por no-show o cancelada sigue contando como tal. */
  if (esReagendar(s.estadoPreCall) || (cargada && esReagendar(cargada.nombre))) return REPROGRAMO;
  return o.paso ? SIN_CARGAR : POR_VENIR;
}

/* ---------- Cómo se ve ---------- */

export interface EstadoVisible {
  /* Lo que se lee: la opción o, sin opción, «Sin cargar» / «Por venir».
     Vacío si no hay nada que decir (pidió otra fecha: lo dice su Estado
     Pre-Call, «Reagendar», y la agenda nueva entra sola). */
  texto: string;
  /* La opción del Estado de Llamada, cargada o automática. */
  opcion?: OpcionCrm;
  color: ColorCrm;
  /* La puso la app sola (no vino, canceló, segunda agenda). */
  auto: boolean;
  /* No hay opción: `texto` es sólo el aviso. */
  vacio: boolean;
  desenlace: Desenlace;
  /* Ya pasó y nadie cargó cómo terminó. */
  sinCargar: boolean;
  /* Es una llamada de venta: lleva los dos estados del Airtable. */
  deVenta: boolean;
  /* Es de resell o de testimonio: la fila de Resell donde se carga cómo terminó (de ahí sale `texto`, si ya se cargó). */
  resell?: Resell;
  /* Se reprogramó: la agenda que hoy vale en su lugar (la última, si se movió más de una vez). */
  pasoA?: Sesion;
  /* Venta, resell, testimonio o 1 a 1 (lib/clase-de-llamada.ts): la pone estadoVisible. */
  clase?: ClaseDeLlamada;
  /* De resell o de testimonio, por separado (Santi, 04/12: en la ficha se leía «Grabó · Alumno vige…» y no se veía el estado):
     `testimonio` es si grabó y `estadoResell` el estado de la llamada (lo de Resell), cada uno en su casillero. */
  testimonio?: string;
  estadoResell?: string;
}

/* Una llamada de resell cuya fila de Resell esta cuenta no ve (el setter, o un closer con la de otro): no se sabe si se cargó, así que no
   se dice que falta. */
export const EN_RESELL = "Se carga en Resell";

const COLOR_DE_RESELL: Record<ReturnType<typeof tonoDeResell>, ColorCrm> = { ok: "verde2", malo: "rojo1", aviso: "amarillo2", neutra: "gris1" };

/** El color de lo que se cargó en Resell: verde si algo salió bien, rojo si salió mal, si no ámbar. */
export function colorDeResell(dice: readonly string[]): ColorCrm {
  const tonos = dice.map(tonoDeResell);
  return COLOR_DE_RESELL[tonos.includes("ok") ? "ok" : tonos.includes("malo") ? "malo" : "aviso"];
}

/* El color de los avisos (no son opciones: no tienen el suyo). */
export const COLOR_AVISO: Record<string, ColorCrm> = {
  [SIN_CARGAR]: "amarillo1", [POR_VENIR]: "azul1", [HECHA]: "verde2", [CON_CIERRE]: "verde2", [SIN_CIERRE]: "naranja1",
  [NO_SE_PRESENTO]: "rojo1", [REPROGRAMO]: "gris1", [CANCELADA]: "gris2",
};

/** El Estado de Llamada tal cual se ve. `auto` es el que pone la app
    mientras nadie cargue otro (lib/crm: estadoAutomatico). */
export function estadoDe(
  s: Pick<Sesion, "estado" | "estadoLlamada" | "estadoPreCall" | "resultado" | "inicia"> & { origen?: string; extra?: Record<string, unknown> },
  o: { opciones: OpcionCrm[]; auto?: string; deVenta?: boolean; venta?: boolean; ahora?: number },
): EstadoVisible {
  const deVenta = o.deVenta ?? true;
  const paso = Date.parse(s.inicia) <= (o.ahora ?? Date.now());
  const cargada = s.estadoLlamada ? o.opciones.find((x) => x.nombre === s.estadoLlamada) : undefined;
  const desenlace = desenlaceDe(s, cargada, { venta: Boolean(o.venta), paso });
  const nombre = s.estadoLlamada || o.auto || "";
  const base = { desenlace, sinCargar: desenlace === SIN_CARGAR && !esImportada(s), deVenta };
  if (nombre) {
    const opcion = cargada ?? o.opciones.find((x) => x.nombre === nombre);
    return { ...base, texto: nombre, opcion, color: opcion?.color ?? "gris1", auto: !s.estadoLlamada, vacio: false };
  }
  /* Una que no es de venta y se marcó hecha: no hay más que decir. */
  const texto = !deVenta && s.estado === "hecha" ? HECHA : desenlace === REPROGRAMO ? "" : desenlace;
  /* Una del Airtable de antes sin estado: lo que decía allá, y no es una pendiente (ver avisoDeImportada). */
  const importada = texto === SIN_CARGAR ? avisoDeImportada(s) : null;
  if (importada) return { ...base, sinCargar: false, texto: importada, color: "gris2", auto: true, vacio: true };
  return { ...base, sinCargar: texto === SIN_CARGAR, texto, color: COLOR_AVISO[texto] ?? "gris1", auto: true, vacio: true };
}

/* ---------- De cualquier llamada de la app ---------- */

type EstadoParaLlamadas = Pick<EstadoApp, "sesiones" | "contactos" | "ajustes" | "webinars"> & Partial<Pick<EstadoApp, "ventas" | "productos" | "leads" | "resells">>;

/* Las filas del CRM se arman una vez por versión del estado (el store lo
   reemplaza entero en cada cambio): cada pastilla lo consulta sin volver
   a recorrer las llamadas. */
const POR_APP = new WeakMap<object, {
  filas: Map<string, FilaCrm>; opciones: OpcionCrm[]; tablas: TablaCrm[];
  /* La fila de Resell de cada llamada, y la agenda que reemplazó a cada una que se movió. */
  deResell: Map<string, Resell>; siguiente: Map<string, Sesion>;
}>();

function contexto(e: EstadoParaLlamadas) {
  let c = POR_APP.get(e);
  if (!c) {
    c = {
      filas: new Map(filasCrm(e).map((f) => [f.id, f])),
      opciones: opcionesDe(e.ajustes, "estadoLlamada"),
      tablas: tablasDe(e.ajustes),
      deResell: new Map((e.resells ?? []).flatMap((r) => (r.sesionId ? [[r.sesionId, r] as const] : []))),
      siguiente: new Map(e.sesiones.flatMap((s) => (s.reprogramadaDe ? [[s.reprogramadaDe, s] as const] : []))),
    };
    POR_APP.set(e, c);
  }
  return c;
}

/** Si es una llamada de venta (entra en una tabla del CRM): las demás (una
    1 a 1, un testimonio) sólo dicen si se hicieron. */
export function esDeVenta(e: EstadoParaLlamadas, s: Pick<Sesion, "tipo">): boolean {
  return contexto(e).tablas.some((t) => entraEnTabla(s, t));
}

/** La agenda que hoy vale en lugar de una que se movió: la última de la cadena (se puede mover más de una vez). */
function ultimaDe(id: string, siguiente: Map<string, Sesion>): Sesion | undefined {
  const vistas = new Set<string>([id]);
  let s = siguiente.get(id);
  while (s && !vistas.has(s.id)) {
    vistas.add(s.id);
    const otra = siguiente.get(s.id);
    if (!otra || vistas.has(otra.id)) return s;
    s = otra;
  }
  return s;
}

/** Cómo terminó una llamada de resell o de testimonio, con lo que se cargó en su fila de Resell. */
function desenlaceDeResell(r: Pick<Resell, "estado" | "testimonio">, deLaLlamada: Desenlace): Desenlace {
  if (resellNoSePresento(r.estado)) return NO_SE_PRESENTO;
  if (r.testimonio === "Se reagenda") return REPROGRAMO;
  if (deLaLlamada === CON_CIERRE || estadosDeResell(r.estado).some((x) => tonoDeResell(x) === "ok")) return CON_CIERRE;
  /* «Seguimiento», «2da Agenda»: ya se dijo algo, pero todavía no cerró. Resuelto o no, hoy está sin cierre. */
  return resellResuelto(r.estado) || estadosDeResell(r.estado).length > 0 || r.testimonio ? SIN_CIERRE : deLaLlamada;
}

/** El estado de una llamada, igual en toda la app. */
export function estadoVisible(e: EstadoParaLlamadas, s: Sesion, ahora = Date.now()): EstadoVisible {
  const c = contexto(e);
  const fila = c.filas.get(s.id);
  const auto = fila ? (fila.estadoAuto ? fila.estadoLlamada : "") : estadoAutomatico(s, c.opciones, false);
  const ver = estadoDe(s, {
    opciones: c.opciones, auto, ahora,
    deVenta: Boolean(fila) || c.tablas.some((t) => entraEnTabla(s, t)),
    venta: Boolean(fila?.venta),
  });

  /* De resell o de testimonio: manda lo que se cargó en Resell (varios estados y, si grabó, el testimonio). */
  const r = c.deResell.get(s.id);
  const clase = claseDeLlamada(s, r);
  if (r) {
    const estados = estadosDeResell(r.estado);
    const dice = [...(r.testimonio ? [r.testimonio] : []), ...estados];
    const partes = { clase, testimonio: r.testimonio || undefined, estadoResell: estados.join(" · ") || undefined };
    if (!dice.length) return { ...ver, ...partes, resell: r };
    return {
      ...ver, ...partes, resell: r, texto: dice.join(" · "), opcion: undefined, color: colorDeResell(dice), auto: false, vacio: false,
      sinCargar: false, desenlace: desenlaceDeResell(r, ver.desenlace),
    };
  }

  /* La que se movió: no está sin cargar ni cancelada, es otra la que vale. Si alguien le cargó un estado a mano, se sigue viendo ése
     (y también a cuál pasó). */
  if (reprogramada(s, c.siguiente)) {
    const pasoA = ultimaDe(s.id, c.siguiente);
    return s.estadoLlamada
      ? { ...ver, clase, pasoA }
      : { ...ver, clase, pasoA, texto: REPROGRAMO, opcion: undefined, color: COLOR_AVISO[REPROGRAMO], auto: true, vacio: true, sinCargar: false };
  }

  if (ver.sinCargar && esLlamadaDeResell(s)) return { ...ver, clase, texto: EN_RESELL, color: "gris1", sinCargar: false };
  return { ...ver, clase };
}

/* ==================================================================
   Ocultar un estado (F2-05: «hay una banda», Santi marca cuáles usa).

   Un estado oculto no se ofrece al cargar (SelectorOpciones lo saca de la
   lista), pero no se borra: las llamadas que ya lo tienen lo siguen
   mostrando con su color, y lo que pone la app sola (los «auto» y el estado
   de compra de una venta) sigue andando. Antes de ocultar uno se revisa qué
   mueve: la Agenda, la etapa del lead y lo que pregunta el cierre del día.
   ================================================================== */

/** Las opciones que se ofrecen al cargar: las que no están ocultas, y la que
 *  la llamada ya tiene aunque lo esté (se sigue viendo y sigue elegida). */
export const ofrecidas = (opciones: OpcionCrm[], actual?: string): OpcionCrm[] =>
  opciones.filter((o) => !o.oculta || o.nombre === actual);

/** El estado de compra que corresponde a una venta: el de su tipo (al
 *  contado, en cuotas, con reserva, downsell) o, si no hay, el primero de
 *  compra. Prefiere los que no están ocultos. */
export function opcionDeCompraPara(opciones: OpcionCrm[], tipo: OportunidadCrm): OpcionCrm | undefined {
  const visibles = opciones.filter((o) => !o.oculta);
  return visibles.find((o) => o.oportunidad === tipo) ?? visibles.find((o) => esCompra(o))
    ?? opciones.find((o) => o.oportunidad === tipo) ?? opciones.find((o) => esCompra(o));
}

const DE_COMPRA: Partial<Record<OportunidadCrm, string>> = {
  "compra-full": "al contado", "compra-cuotas": "en cuotas", reserva: "con reserva", downsell: "de downsell",
};

const DE_OPORTUNIDAD: Partial<Record<OportunidadCrm, string>> = {
  perdida: "de oportunidad perdida", devolucion: "de devolución",
};

/** Lo que mueve un estado, en castellano: la Agenda, la etapa del lead y lo
 *  que pregunta el cierre del día. */
export function queMueve(o: OpcionCrm, campo: CampoOpcionesCrm): string[] {
  const out: string[] = [];
  if (campo === "estadoPreCall") {
    if (esReagendar(o.nombre)) out.push("En el cierre del día vale como «pidió otra fecha»: la agenda nueva entra sola");
    return out;
  }
  if (campo !== "estadoLlamada") return out;
  if (esReagendar(o.nombre)) out.push("Vale como «pidió otra fecha»: no cuenta como hecha ni como que no vino, y la agenda nueva entra sola");
  if (o.llamada === "hecha") out.push("Marca la llamada como hecha en la Agenda");
  if (o.llamada === "no-show") out.push("Marca que no vino en la Agenda");
  if (o.auto === "cancelada") out.push("Se pone sola si la llamada se canceló y no volvió a agendar (la marca cancelada)");
  if (o.auto === "no-show") out.push("Se pone sola cuando la llamada queda como que no vino");
  if (o.auto === "segunda") out.push("Se pone sola si la persona ya había agendado antes");
  switch (o.oportunidad) {
    case "compra-full": case "compra-cuotas": case "reserva": case "downsell":
      out.push(`Es una compra ${DE_COMPRA[o.oportunidad]}: el cierre del día pide cargar la venta y, con la venta, el lead pasa a Inscripto`);
      break;
    case "perdida": out.push("Pasa el lead a Perdido (salvo que ya haya comprado)"); break;
    case "devolucion": out.push("Pasa el lead a Perdido aunque haya comprado"); break;
  }
  const que = preguntaDe(o);
  if (que === "seguimiento") out.push("El cierre del día pregunta por qué no cerró, si hizo la oferta y para cuándo lo estima");
  if (que === "perdida") out.push("El cierre del día pregunta por qué se perdió y si hizo la oferta");
  return out;
}

/** Lo mismo que `queMueve`, en etiquetas de dos o tres palabras para la lista de Ajustes (la frase entera va en el
 *  globito). En una fila, «Marca la llamada como hecha en la Agenda» más «El cierre del día pregunta por qué no cerró…»
 *  eran tres renglones por estado (05/11). */
export function queMueveCorto(o: OpcionCrm, campo: CampoOpcionesCrm): string[] {
  const out: string[] = [];
  if (campo === "estadoPreCall") {
    if (esReagendar(o.nombre)) out.push("Vale como otra fecha");
    return out;
  }
  if (campo !== "estadoLlamada") return out;
  if (esReagendar(o.nombre)) out.push("Vale como otra fecha");
  if (o.llamada === "hecha") out.push("Agenda: hecha");
  if (o.llamada === "no-show") out.push("Agenda: no vino");
  if (o.auto === "cancelada") out.push("Solo, si se canceló");
  if (o.auto === "no-show") out.push("Solo, si no vino");
  if (o.auto === "segunda") out.push("Solo, si ya había agendado");
  switch (o.oportunidad) {
    case "compra-full": case "compra-cuotas": case "reserva": case "downsell":
      out.push("Pide la venta", "Lead → Inscripto");
      break;
    case "perdida": out.push("Lead → Perdido"); break;
    case "devolucion": out.push("Lead → Perdido, aunque compró"); break;
  }
  const que = preguntaDe(o);
  if (que === "seguimiento") out.push("Pregunta por qué no cerró");
  if (que === "perdida") out.push("Pregunta por qué se perdió");
  return out;
}

export interface RevisionOcultar {
  /* Lo que mueve hoy el estado (queMueve). */
  mueve: string[];
  /* Por qué no se puede ocultar: ocultarlo dejaría al cierre del día sin
     algo que necesita. null: se puede. */
  bloquea: string | null;
  /* Lo que cambia si se oculta, para confirmar. */
  avisos: string[];
  /* Cuántas llamadas lo tienen hoy. */
  usos: number;
}

/** Qué pasa si se oculta un estado: qué mueve, si rompe algo y qué cambia.
 *  `usos`: cuántas llamadas lo tienen cargado. */
export function revisarOcultar(a: Pick<Ajustes, "crm">, campo: CampoOpcionesCrm, nombre: string, usos = 0): RevisionOcultar {
  const lista = opcionesDe(a, campo);
  const o = lista.find((x) => x.nombre === nombre);
  if (!o) return { mueve: [], bloquea: null, avisos: [], usos };
  const otras = lista.filter((x) => x.nombre !== nombre && !x.oculta);
  const queda = (f: (x: OpcionCrm) => boolean) => otras.some(f);
  const avisos: string[] = [];
  let bloquea: string | null = null;

  if (campo === "estadoLlamada") {
    if (esCompra(o)) {
      if (!queda((x) => esCompra(x))) {
        bloquea = "Es el último estado de compra que queda a la vista: sin uno, el cierre del día no puede ofrecer «Cargar la venta». Dejá visible por lo menos uno.";
      } else if (o.oportunidad && DE_COMPRA[o.oportunidad] && !queda((x) => x.oportunidad === o.oportunidad)) {
        const en = opcionDeCompraPara(lista.map((x) => (x.nombre === nombre ? { ...x, oculta: true } : x)), o.oportunidad);
        avisos.push(`Las ventas ${DE_COMPRA[o.oportunidad]} van a dejar la llamada como «${en?.nombre ?? "—"}»: ya no hay un estado de compra propio para ellas.`);
      }
    }
    if (preguntaDe(o) === "seguimiento" && !queda((x) => preguntaDe(x) === "seguimiento")) {
      bloquea = "Es el último estado de seguimiento que queda a la vista: sin uno, el cierre del día no tiene cómo dejar una llamada en seguimiento (por qué no cerró, la oferta y para cuándo).";
    }
    for (const op of ["perdida", "devolucion"] as const) {
      if (o.oportunidad === op && !queda((x) => x.oportunidad === op)) {
        avisos.push(`Ya no habría ningún estado ${DE_OPORTUNIDAD[op]}: nadie podría marcar así una llamada y pasar el lead a Perdido.`);
      }
    }
    for (const llamada of ["hecha", "no-show"] as const) {
      if (o.llamada === llamada && !queda((x) => x.llamada === llamada)) {
        avisos.push(llamada === "hecha"
          ? "Ya no habría ningún estado que marque la llamada como hecha en la Agenda."
          : "Ya no habría ningún estado que marque a mano que no vino: sólo quedaría el que pone solo Calendly.");
      }
    }
    if (o.auto) avisos.push("Se sigue poniendo sola cuando corresponde; lo que cambia es que nadie podrá elegirla a mano.");
  }
  if (campo === "estadoPreCall" && esReagendar(o.nombre) && !queda((x) => esReagendar(x.nombre))) {
    bloquea = "El cierre del día usa «Reagendar» para las llamadas en las que la persona pidió otra fecha: sin ese estado no hay cómo dejarlas. Dejalo a la vista.";
  }
  if (usos > 0) avisos.push(`${usos === 1 ? "Una llamada lo tiene" : `${usos} llamadas lo tienen`} cargado: siguen mostrándolo igual, con su color.`);
  return { mueve: queMueve(o, campo), bloquea, avisos, usos };
}
