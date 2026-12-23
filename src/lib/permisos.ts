import type { SeccionKpi } from "./kpis";
import type { AreaId, AreasDeTipo, NivelArea, TipoCuenta } from "./types";

export type { AreaId, AreasDeTipo, NivelArea, TipoCuenta } from "./types";

/* ==================================================================
   Qué ve y qué edita cada tipo de cuenta (Yari 29/09: "falta el apartado
   de ajustes para ir asignando los distintos tipos de cuentas a la gente
   que usa el sistema").

   Un tipo dice, por área de la app, si la ve o la edita, y si en las
   llamadas, las ventas y la gente ve sólo lo suyo (el closer). Los tipos
   viven en la tabla `tipos_cuenta` y los dueños los cambian en Equipo →
   Tipos de cuenta. El de Dueño es fijo: todo.

   Lo que protege los datos es la base (supabase/tipos-cuenta.sql): LEEN y
   EDITAN son las mismas listas que areas_que_leen() y areas_que_editan(),
   y una prueba compara las dos. Acá se usan para el menú, las pantallas y
   para no mandar a la base algo que va a rechazar.
   ================================================================== */

export const AREAS: { id: AreaId; nombre: string; pantallas: string }[] = [
  { id: "panel", nombre: "Dashboard", pantallas: "Dashboard & KPIs: sólo las partes de las áreas que ve" },
  { id: "leads", nombre: "Leads", pantallas: "Leads" },
  { id: "crm", nombre: "CRM y Agenda", pantallas: "CRM, cierre del día y Agenda" },
  { id: "ventas", nombre: "Ventas", pantallas: "Ventas, cuotas y cobros. Quien ve Ventas ve también Clientes" },
  /* Clientes se puede dar solo (Customer Success: F2-06). Quien ya ve o edita
     Ventas lo sigue viendo igual: ver nivelDeAreas(). */
  { id: "clientes", nombre: "Clientes", pantallas: "Clientes: lo que compró cada uno, cuánto pagó y si está al día" },
  { id: "webinars", nombre: "Webinars", pantallas: "Webinars" },
  { id: "marketing", nombre: "Marketing", pantallas: "Marketing (Meta)" },
  { id: "alumnos", nombre: "Alumnos", pantallas: "Alumnos, Pipeline de servicio y Reportes" },
  { id: "finanzas", nombre: "Finanzas", pantallas: "Finanzas, Caja y Conciliación: incluye gastos, saldos de las cuentas, el P&L con honorarios y la liquidación" },
  /* Santiago (12/11): «nada más quiere ver los números de ventas y el cash collected». Finanzas era todo o nada (con «Ve Finanzas» le
     llegaron hasta los 588 gastos), así que lo que se vende y lo que se cobra tiene su propio permiso: una sola pantalla, sin gastos, sin
     cuentas, sin caja y sin honorarios. Quien ve Finanzas ya la ve (ver nivelDeAreas). Sólo se mira: «editar» no cambia nada. */
  { id: "cash", nombre: "Ventas y cash", pantallas: "Ventas y cash: lo vendido, lo cobrado (Cash Collected) y lo que falta cobrar. Sólo se mira, y sin gastos, cuentas, caja ni honorarios" },
  { id: "ajustes", nombre: "Ajustes", pantallas: "Ajustes" },
  /* Aldana (26/10): hacer el cierre de comisiones sola, sin ser dueña. Ve la liquidación del mes (lo que se le paga a cada uno) y, con «editar», la
     carga y la cierra y marca quién cobró. Lo que cobra cada uno, los accesos y los tipos de cuenta siguen siendo sólo de los dueños. */
  { id: "liquidacion", nombre: "Liquidación", pantallas: "Equipo y honorarios → Liquidación del mes y Comisiones (para mirar). No cambia lo que cobra cada uno ni los accesos" },
];

const TODO: AreasDeTipo = Object.fromEntries(AREAS.map((a) => [a.id, "editar"])) as AreasDeTipo;
/* «Todo menos honorarios»: la liquidación es justamente lo que no entra. */
const TODO_MENOS_LIQUIDACION: AreasDeTipo = Object.fromEntries(AREAS.filter((a) => a.id !== "liquidacion").map((a) => [a.id, "editar"])) as AreasDeTipo;

/* Customer Success (Lili y las chicas): los alumnos —seguimiento, CV y
   LinkedIn, testimonios— y los clientes, y sólo eso. Lo siembra
   supabase/customer-success.sql y se puede crear con un clic en Equipo →
   Tipos de cuenta (F2-06). */
export const CUSTOMER_SUCCESS: TipoCuenta = {
  id: "customer_success", nombre: "Customer Success", orden: 7, soloLoSuyo: false,
  descripcion: "Alumnos (seguimiento, CV y LinkedIn, testimonios) y Clientes. Sólo eso.",
  areas: { alumnos: "editar", clientes: "ver" },
};

/* Los mismos que siembra supabase/tipos-cuenta.sql. */
export const TIPOS_POR_DEFECTO: TipoCuenta[] = [
  { id: "dueno", nombre: "Dueño", descripcion: "Todo, incluido lo que cobra cada uno y los accesos a la app.", areas: TODO, soloLoSuyo: false, orden: 0 },
  { id: "equipo", nombre: "Todo menos honorarios", descripcion: "Toda la app menos Equipo y honorarios.", areas: TODO_MENOS_LIQUIDACION, soloLoSuyo: false, orden: 1 },
  {
    id: "director", nombre: "Director comercial", orden: 2, soloLoSuyo: false,
    descripcion: "Leads, CRM, Agenda, Ventas y Clientes de todos los closers. Ve los webinars y el Dashboard, sin Finanzas.",
    areas: { panel: "ver", leads: "editar", crm: "editar", ventas: "editar", webinars: "ver" },
  },
  {
    id: "closer", nombre: "Closer", orden: 3, soloLoSuyo: true,
    descripcion: "Sus llamadas en el CRM y la Agenda, su cierre del día, sus ventas y sus clientes.",
    areas: { crm: "editar", ventas: "editar" },
  },
  {
    id: "setter", nombre: "Setter", orden: 4, soloLoSuyo: false,
    descripcion: "Los leads y la Agenda, sin montos de venta.",
    areas: { leads: "editar", crm: "ver" },
  },
  {
    id: "admin", nombre: "Administración", orden: 5, soloLoSuyo: false,
    descripcion: "Finanzas, Caja, Conciliación, Ventas y Clientes. En el Dashboard, cobranza y rentabilidad.",
    areas: { panel: "ver", ventas: "editar", finanzas: "editar" },
  },
  {
    id: "marketing", nombre: "Marketing", orden: 6, soloLoSuyo: false,
    descripcion: "Webinars y Marketing; ve los leads y el CRM. En el Dashboard, adquisición y el webinar.",
    areas: { panel: "ver", leads: "ver", crm: "ver", webinars: "editar", marketing: "editar" },
  },
  CUSTOMER_SUCCESS,
];

/* ---------- lo que una persona tiene de más ----------
   Manuel, 10/11: quiso que Santiago (Director comercial) viera Finanzas y lo único que había era cambiarle el tipo, con lo que perdía lo
   de director. Cada acceso lleva ahora áreas de más sobre su tipo (`usuarios_permitidos."areasExtra"`, supabase/permisos-por-persona.sql).
   Sólo suman: por área vale lo más alto entre el tipo y la persona. Es la misma cuenta que areas_con_extra() en la base. */

const VALOR: Record<NivelArea, 1 | 2> = { ver: 1, editar: 2 };

/** Las áreas de más, limpias: sólo áreas que existen, con «ver» o «editar». */
export function extraLimpio(extra: unknown): AreasDeTipo {
  const limpio: AreasDeTipo = {};
  if (!extra || typeof extra !== "object") return limpio;
  for (const a of AREAS) {
    const n = (extra as Record<string, unknown>)[a.id];
    if (n === "ver" || n === "editar") limpio[a.id] = n;
  }
  return limpio;
}

/** Lo que da el tipo más lo de la persona: por área, lo más alto de los dos. */
export function areasConExtra(base: AreasDeTipo | undefined, extra: AreasDeTipo | undefined): AreasDeTipo {
  const junto: AreasDeTipo = { ...(base ?? {}) };
  for (const [area, n] of Object.entries(extraLimpio(extra)) as [AreaId, NivelArea][]) {
    if (VALOR[n] > (junto[area] ? VALOR[junto[area]!] : 0)) junto[area] = n;
  }
  return junto;
}

/** De lo que tiene de más, lo que de verdad le suma a ese tipo (lo que el tipo ya da, o da más alto, no cuenta). */
export function extraQueSuma(tipo: Pick<TipoCuenta, "id" | "areas"> | undefined, extra: AreasDeTipo | undefined): AreasDeTipo {
  const suma: AreasDeTipo = {};
  if (tipo?.id === "dueno") return suma;
  for (const [area, n] of Object.entries(extraLimpio(extra)) as [AreaId, NivelArea][]) {
    if (VALOR[n] > nivelDeAreas(tipo?.areas, area)) suma[area] = n;
  }
  return suma;
}

/** «Ve Finanzas» · «Edita Alumnos; ve Finanzas». Vacío si no tiene nada de más. */
export function resumenDeExtra(extra: AreasDeTipo | undefined): string {
  const de = (n: NivelArea) => AREAS.filter((a) => extra?.[a.id] === n).map((a) => a.nombre).join(", ");
  const edita = de("editar"), ve = de("ver");
  return [edita ? `Edita ${edita}` : "", ve ? `${edita ? "ve" : "Ve"} ${ve}` : ""].filter(Boolean).join("; ");
}

/* ---------- quién está usando la app ---------- */

export interface MiAcceso {
  tipo: string;
  nombre: string;
  /* Lo que puede: lo de su tipo MÁS lo que tiene de más como persona (ya viene sumado de la base). */
  areas: AreasDeTipo;
  /* Sólo lo de más, para mostrarlo. */
  areasExtra?: AreasDeTipo;
  soloLoSuyo: boolean;
  /* «Sólo lo suyo» en ventas y cobros, pero con los leads, las llamadas y el chat de todos abiertos (ver TipoCuenta.veTodosLosLeads). */
  veTodosLosLeads?: boolean;
  /* Quién es en Equipo (por su correo): con eso se sabe qué es "lo suyo". */
  miembroId?: string;
  /* Documentación en prueba (07/12): la ve sólo quien está en `wiki_previa` (wiki_abierta() en la base; vacía = todos). */
  wikiAbierta?: boolean;
  /* QC de llamadas en prueba (08/12): lo ve sólo quien está en `qc_previa` (qc_abierto() en la base; vacía = quien ve las grabaciones). */
  qcAbierto?: boolean;
  /* Follow ups en prueba (22/12): lo ve sólo quien está en `follow_ups_previa` (follow_ups_abierto() en la base; vacía = todos los que venden). */
  followUpsAbierto?: boolean;
}

export const ACCESO_DUENO: MiAcceso = { tipo: "dueno", nombre: "Dueño", areas: TODO, soloLoSuyo: false, wikiAbierta: true, qcAbierto: true, followUpsAbierto: true };

export const esDueno = (a: MiAcceso | null | undefined) => a?.tipo === "dueno";

/** La liquidación del mes: 0 no la ve · 1 la mira · 2 la carga, la cierra y marca quién cobró. Los dueños, siempre 2. */
export const nivelDeLiquidacion = (a: MiAcceso | null | undefined): 0 | 1 | 2 => (esDueno(a) ? 2 : nivelEn(a, "liquidacion"));
/** Armar el equipo (altas, bajas, lo que cobra cada uno): los dueños y quien tiene «Liquidación: editar». Los accesos a la app, sólo los dueños. */
export const puedeArmarElEquipo = (a: MiAcceso | null | undefined): boolean => nivelDeLiquidacion(a) >= 2;

/** ¿Puede ver la liquidación (y los pasos de Finanzas que dependen de ella)? Un dueño, o quien tiene el permiso «Liquidación». */
/** Fijar el % del setter en una venta (Venta.comisionSetter): lo hace quien liquida, los dueños y «Liquidación: editar». */
export const puedeFijarComisionDeSetter = (a: MiAcceso | null | undefined): boolean => nivelDeLiquidacion(a) >= 2;

export const veLaLiquidacion = (a: MiAcceso | null | undefined): boolean => nivelDeLiquidacion(a) >= 1;

/** Una cuenta que ve sólo lo suyo (el closer): su menú es el mínimo, «Mis
 *  llamadas», «Cerrar el día» y «Cargar venta», cada una si su tipo la puede
 *  usar (components/shell/nav.ts). Un tipo de «sólo lo suyo» sin CRM ni Ventas
 *  no se queda sin menú: usa el de siempre. Lo demás sigue abierto por link:
 *  lo que ve ya lo recorta la base, así que no hay nada de otros que esconder
 *  (Yari, 02/10: «tan simple que no se pueda equivocar»). */
export const esCuentaDeCloser = (a: MiAcceso | null | undefined) => Boolean(a?.soloLoSuyo) && !esDueno(a);
/** ¿La base ya le recortó las llamadas, los leads y las personas a lo suyo? Un closer sí, salvo el que ve los leads de todos: a ése le llega
 *  todo y la pantalla tiene que separar «las mías» (como con el director). */
export const laBaseLeRecortaLlamadas = (a: MiAcceso | null | undefined) => Boolean(a?.soloLoSuyo) && !a?.veTodosLosLeads;
/** Qué puede hacer esta cuenta con el closer de una llamada. «pasar»: dársela a cualquiera (un dueño, el director, quien edita las
 *  llamadas y ve todo). «tomar»: sólo ponerla a su nombre: el closer que ve las llamadas de todos y atendió una que Calendly le había
 *  asignado a otro (Mariano, 17/11: «esta llamada la tomé yo y la cerré, ¿cómo cambio el propietario?»). Repartirlas sigue siendo del
 *  director. Al closer de «sólo lo suyo» a secas la base no le muestra las de otros: no hay nada que tomar. */
export function paseDeLlamadas(a: MiAcceso | null | undefined): "pasar" | "tomar" | null {
  if (!puedeEditar(a, "sesiones")) return null;
  if (!a?.soloLoSuyo) return "pasar";
  return a.veTodosLosLeads ? "tomar" : null;
}
/** ¿La ficha le muestra el servicio de una persona que compró? Quien ve Alumnos, y el closer: el servicio de SUS alumnos, para
 *  mirar (Juan Cruz, 26/10: «que el closer también vea esa parte de sus clientes»; la base se lo abre en
 *  supabase/servicio-del-closer.sql y no le deja cambiar nada). */
export const veElServicio = (a: MiAcceso | null | undefined, compro: boolean): boolean =>
  nivelEn(a, "alumnos") >= 1 || (compro && esCuentaDeCloser(a) && nivelEn(a, "ventas") >= 1);

/** El nivel de un área según lo que dice un tipo: 0 no la ve, 1 la ve, 2 la edita.
    Clientes cuelga de Ventas desde siempre: lo que da Ventas, lo da también
    Clientes (un tipo de antes no pierde la pantalla), y Clientes se puede dar
    solo, más alto o más bajo, para Customer Success. */
export function nivelDeAreas(areas: AreasDeTipo | undefined, area: AreaId): 0 | 1 | 2 {
  const de = (x: AreaId) => (areas?.[x] === "editar" ? 2 : areas?.[x] === "ver" ? 1 : 0);
  if (area === "clientes") return Math.max(de("clientes"), de("ventas")) as 0 | 1 | 2;
  /* Ventas y cash es un pedazo de Finanzas: quien ve Finanzas ya ve esa pantalla (y al revés no). */
  if (area === "cash") return Math.max(de("cash"), de("finanzas")) as 0 | 1 | 2;
  return de(area);
}

/** 0: no la ve · 1: la ve · 2: la edita. */
export function nivelEn(a: MiAcceso | null | undefined, area: AreaId): 0 | 1 | 2 {
  if (!a) return 0;
  if (esDueno(a)) return 2;
  return nivelDeAreas(a.areas, area);
}

/* ---------- qué tablas lee y edita cada área ----------
   Iguales a areas_que_leen() y areas_que_editan() de la base. Lo que no
   está en LEEN lo lee cualquiera (configuración, catálogos, webinars); lo
   que no está en EDITAN, sólo un dueño (equipo, tipos_cuenta, accesos,
   honorarios, liquidaciones). */

const PERSONAS: AreaId[] = ["leads", "crm", "ventas", "clientes", "webinars", "alumnos", "finanzas", "marketing"];
const VENTAS: AreaId[] = ["ventas", "clientes", "finanzas", "webinars", "marketing", "alumnos"];
/* Lo único de la plata que lee «Ventas y cash»: las ventas, sus cuotas y lo que se cobró. Nada de gastos, movimientos ni cuentas. */
export const TABLAS_DE_CASH = ["ventas", "cuotas", "pagos"] as const;
const YOUTUBE: AreaId[] = ["webinars", "marketing"];

export const LEEN: Record<string, AreaId[]> = {
  leads: PERSONAS,
  contactos: PERSONAS,
  comentarios: ["leads", "crm", "ventas", "clientes", "alumnos", "finanzas"],
  sesiones: ["crm", "leads", "webinars", "marketing", "ventas"],
  ventas: [...VENTAS, "cash"],
  cuotas: [...VENTAS, "cash"],
  pagos: [...VENTAS, "cash"],
  alumnos: ["alumnos"],
  reportes: ["alumnos"],
  /* Customer Success (supabase/customer-success.sql). */
  seguimiento_alumnos: ["alumnos"],
  testimonios: ["alumnos"],
  /* Los closers también (por Ventas, que el setter no tiene: lleva el Cash Collect): sus resells viven en Mis llamadas (supabase/resells-closers.sql); «sólo lo suyo» los recorta. */
  resells: ["alumnos", "ventas"],
  revisiones_cv: ["alumnos"],
  /* El historial del Follow Up: lo mismo que el seguimiento (supabase/historial-follow-up.sql usa ve/edita de seguimiento_alumnos). */
  seguimiento_historial: ["alumnos"],
  gastos: ["finanzas"],
  movimientos: ["finanzas"],
  arqueos: ["finanzas"],
  traspasos: ["finanzas"],
  /* Las devoluciones las ve quien ve las ventas (el closer, sólo las de sus
     ventas): sin ellas, los números de cada área no darían igual. */
  devoluciones: [...VENTAS, "cash"],
  gastos_recurrentes: ["finanzas"],
  bajas_software: ["finanzas"],
  transacciones: ["finanzas"],
  ad_insights: ["marketing", "webinars", "finanzas"],
  campanias: ["marketing", "webinars"],
  yt_analytics: YOUTUBE,
  yt_chat: YOUTUBE,
  yt_estado: YOUTUBE,
  yt_muestras: YOUTUBE,
  /* El lector de WhatsApp (supabase/whatsapp-lector.sql y whatsapp-lector-permisos.sql): lo ve quien ve los
     Webinars y no está limitado a lo suyo (traen los teléfonos de todos); el código QR no lo lee nadie desde acá,
     lo entrega el servidor. Las políticas son propias, no pasan por areas_que_leen(). */
  whatsapp_lector: ["webinars"],
  whatsapp_grupos: ["webinars"],
  whatsapp_miembros: ["webinars"],
  whatsapp_qr: [],
  /* Sólo los dueños. */
  honorarios: [],
  liquidaciones: [],
  usuarios_permitidos: [],
};

export const EDITAN: Record<string, AreaId[]> = {
  leads: ["leads", "crm", "ventas"],
  contactos: ["leads", "crm", "ventas", "clientes"],
  comentarios: ["leads", "crm", "ventas", "clientes", "alumnos", "finanzas"],
  sesiones: ["crm", "leads"],
  ventas: ["ventas", "finanzas"],
  cuotas: ["ventas", "finanzas"],
  pagos: ["ventas", "finanzas"],
  alumnos: ["alumnos"],
  reportes: ["alumnos"],
  etapas_servicio: ["alumnos"],
  seguimiento_alumnos: ["alumnos"],
  testimonios: ["alumnos"],
  resells: ["alumnos", "ventas"],
  revisiones_cv: ["alumnos"],
  /* El historial del Follow Up: lo mismo que el seguimiento (supabase/historial-follow-up.sql usa ve/edita de seguimiento_alumnos). */
  seguimiento_historial: ["alumnos"],
  webinars: ["webinars"],
  campaigns: ["marketing"],
  adsets: ["marketing"],
  ads: ["marketing"],
  ad_insights: ["marketing"],
  campanias: ["marketing"],
  gastos: ["finanzas"],
  movimientos: ["finanzas"],
  arqueos: ["finanzas"],
  traspasos: ["finanzas"],
  /* Las devoluciones se cargan con Finanzas editable o con Ventas editable
     SIN «sólo lo suyo» (el director): el closer no las carga. Ver
     puedeCargarDevolucion; la base lo dice igual (supabase/devoluciones.sql). */
  devoluciones: ["finanzas", "ventas"],
  gastos_recurrentes: ["finanzas"],
  bajas_software: ["finanzas"],
  transacciones: ["finanzas"],
  /* Las tablas del lector las escribe sólo el servidor, con la clave de servicio: nadie desde la app. */
  whatsapp_lector: [],
  whatsapp_grupos: [],
  whatsapp_miembros: [],
  whatsapp_qr: [],
  ajustes: ["ajustes"],
  campos: ["ajustes"],
  etapas: ["ajustes"],
  embudos: ["ajustes"],
  productos: ["ajustes"],
  /* Las cuentas recaudadoras («medios de pago») también las edita Finanzas (Aldana, 20/11: «podrás agregar como medio de pago Financiera Capital
     ARS y USD»: sumar una cuenta no tiene por qué pasar por un dueño). Lo demás de Ajustes sigue siendo de quien edita Ajustes. */
  procesadores: ["ajustes", "finanzas"],
  metas: ["ajustes"],
};

/* Lo que cualquiera que entra escribe: lo que hizo (actividad) y sus
   preferencias. Y el servicio que nace de una venta lo crea quien la carga
   (la base lo deja con Ventas editable, aunque no vea Alumnos). */
/* `chat_lecturas`: hasta dónde leyó cada uno el chat de una ficha (los tildes). Cada uno escribe sólo la suya y sólo de
   lo que ve: lo cuida la base (supabase/chat-adjuntos.sql), así que cualquiera que vea una ficha puede marcarla leída. */
/* `fotos_perfil`: cada uno pone la suya (los dueños, la de cualquiera); lo cuida la base (supabase/fotos-perfil.sql). */
/* Proyectos y tareas: las usa todo el equipo; qué tarea ve y borra cada uno lo decide la base (supabase/proyectos.sql). */
const LIBRES = new Set(["actividad", "preferencias", "chat_lecturas", "fotos_perfil", "proyectos", "tareas", "tarea_comentarios", "objetivos", "plantillas"]);

/* Lo del lector de WhatsApp: el servidor lo escribe (nadie desde la app), el código QR tampoco lo lee nadie
   (ni un dueño: lo entrega el servidor), y los teléfonos de los grupos no los ve quien está limitado a lo suyo. */
const SOLO_EL_SERVIDOR = new Set(["whatsapp_lector", "whatsapp_grupos", "whatsapp_miembros", "whatsapp_qr"]);
const SIN_SOLO_LO_SUYO = new Set(["whatsapp_lector", "whatsapp_grupos", "whatsapp_miembros"]);

export function puedeLeer(a: MiAcceso | null | undefined, tabla: string): boolean {
  if (!a) return false;
  if (tabla === "whatsapp_qr") return false;
  if (esDueno(a)) return true;
  /* Los esquemas y la liquidación: los dueños y quien tiene el permiso «Liquidación» (ver o editar). */
  if (tabla === "honorarios" || tabla === "liquidaciones") return nivelDeLiquidacion(a) >= 1;
  if (a.soloLoSuyo && SIN_SOLO_LO_SUYO.has(tabla)) return false;
  const areas = LEEN[tabla];
  return !areas || areas.some((x) => nivelEn(a, x) >= 1);
}

/** Quién carga, corrige y borra una devolución: el dueño, quien edita
 *  Finanzas (el asistente de finanzas) y quien edita Ventas y no ve sólo lo
 *  suyo (el director comercial). El closer sólo la ve (Yari y Angelo, 02/10:
 *  «que no se pueda equivocar»). */
export function puedeCargarDevolucion(a: MiAcceso | null | undefined): boolean {
  if (!a) return false;
  if (esDueno(a)) return true;
  return nivelEn(a, "finanzas") === 2 || (nivelEn(a, "ventas") === 2 && !a.soloLoSuyo);
}

/** Quién puede cancelar una venta, darla de baja o reactivarla: lo mismo que
 *  edita Ventas, menos quien ve sólo lo suyo (el closer no cancela ni marca
 *  una venta como reembolsada). */
export function puedeDarDeBaja(a: MiAcceso | null | undefined): boolean {
  if (!a) return false;
  if (esDueno(a)) return true;
  return nivelEn(a, "ventas") === 2 && !a.soloLoSuyo;
}

export function puedeEditar(a: MiAcceso | null | undefined, tabla: string): boolean {
  if (!a) return false;
  if (SOLO_EL_SERVIDOR.has(tabla)) return false;
  if (esDueno(a) || LIBRES.has(tabla)) return true;
  /* La liquidación: cargarla, cerrarla y marcar quién cobró es de quien tiene «Liquidación: editar» (Aldana, 26/10: «Tu tipo de cuenta no
     puede cambiar la liquidación» al querer descontarle un monto a un closer). Los esquemas (honorarios) siguen siendo sólo de los dueños. */
  if (tabla === "liquidaciones") return nivelDeLiquidacion(a) >= 2;
  /* Quien liquida también arma el equipo y lo que cobra cada uno (Aldana, 11/11: altas, bajas y esquemas); la base le impide cambiar lo suyo
     (supabase/equipo-liquidacion-edita.sql). Los accesos a la app y los tipos de cuenta siguen siendo de los dueños. */
  if (tabla === "equipo" || tabla === "honorarios") return nivelDeLiquidacion(a) >= 2;
  if (tabla === "devoluciones") return puedeCargarDevolucion(a);
  if (tabla === "alumnos" && nivelEn(a, "ventas") === 2) return true;
  /* Quien registra pagos concilia el cobro con el pago de la pasarela: la base le deja ver los
     movimientos sin conciliar y marcarlos conciliados, y nada más (supabase/cobros-de-closers.sql). */
  if (tabla === "movimientos" && nivelEn(a, "ventas") === 2) return true;
  return (EDITAN[tabla] ?? []).some((x) => nivelEn(a, x) === 2);
}

/* ---------- las pantallas ---------- */

/* Pantallas que, además de su área, ve quien ve otra: «Mi panel» es del CRM para los closers y de Alumnos para Customer Success
   (adentro, cada uno ve el panel que le toca según su puesto en Equipo). */
const RUTAS_TAMBIEN: Record<string, AreaId[]> = {
  "/mi-panel": ["alumnos"],
  /* Ajustes → Catálogo → Cuentas recaudadoras lo usa también Finanzas; el resto de las secciones las filtra la propia pantalla. */
  "/ajustes": ["finanzas"],
  /* Documentación (la wiki, 07/12): la lee cualquiera que vea algo de la app; la base esconde las secciones que no le tocan (wiki_ve) y
     editar es sólo de los dueños y de quien edita Ajustes (wiki_edita), no de este nivel. */
  "/documentacion": ["panel", "leads", "crm", "ventas", "clientes", "webinars", "marketing", "alumnos", "finanzas", "cash", "liquidacion"],
};

/* Pantallas que piden, además de su área, ver otra: el QC de llamadas es de quien dirige la venta, que ve Ventas Y el CRM
   (Administración ve Ventas sin el CRM; Marketing, el CRM sin Ventas: ninguno de los dos lo necesita). Con el nivel más bajo de las dos. */
const RUTAS_PIDEN_TAMBIEN: Record<string, AreaId[]> = {
  "/qc-llamadas": ["crm"],
  /* Los follow ups son de quien vende: ve las llamadas Y las ventas (el setter y Marketing, no). */
  "/follow-ups": ["ventas"],
};

/* De qué área es cada pantalla, por el comienzo de la ruta. "equipo" es
   Equipo y honorarios: sólo los dueños, no se reparte. */
const RUTAS: [string, AreaId | "equipo" | "comun"][] = [
  ["/panel", "panel"],
  ["/leads", "leads"],
  ["/crm", "crm"],
  /* La cuenta del closer: sus llamadas, el cierre del día y cargar una venta. */
  ["/mis-llamadas", "crm"],
  /* QC de llamadas (07/12): de quien dirige la venta (y, por RUTAS_PIDEN_TAMBIEN, también ve el CRM). */
  ["/qc-llamadas", "ventas"],
  /* Follow ups (22/12): a quién le toca seguimiento hoy, con el mensaje. El closer ve lo suyo; quien dirige, lo de todos. */
  ["/follow-ups", "crm"],
  /* Mi panel: lo de cada uno. Lo ve quien ve las llamadas (closer, setter, director y los dueños) y, por RUTAS_TAMBIEN,
     quien ve Alumnos (Customer Success: su panel es el del servicio). */
  ["/mi-panel", "crm"],
  ["/cerrar-el-dia", "crm"],
  ["/cargar-venta", "ventas"],
  ["/agenda", "crm"],
  ["/pipeline", "crm"],
  ["/ventas", "ventas"],
  ["/clientes", "clientes"],
  ["/webinars", "webinars"],
  ["/formularios", "webinars"],
  ["/grupos-whatsapp", "webinars"],
  ["/marketing", "marketing"],
  ["/alumnos", "alumnos"],
  ["/reportes", "alumnos"],
  ["/simulacros", "alumnos"],
  ["/consultas", "alumnos"],
  ["/mensajes-automaticos", "alumnos"],
  /* Antes que «/finanzas»: se busca por el comienzo de la ruta y gana la primera. */
  ["/finanzas/ventas-y-cash", "cash"],
  ["/finanzas", "finanzas"],
  ["/conciliacion", "finanzas"],
  ["/equipo", "equipo"],
  ["/ajustes", "ajustes"],
  ["/documentacion", "ajustes"],
  /* Proyectos y tareas (Julieta, 12/2026): de todo el equipo, no de un área. "comun" = la usa entera quien entra a la app con
     alguna área; un tipo que no ve nada, tampoco ve esto. Qué tareas ve cada uno lo decide la tarea: quien participa, los del proyecto y los dueños (lib/tareas/tipos.ts veLaTarea). */
  ["/tareas", "comun"],
];

/** Todas las áreas que dejan ver una pantalla: la suya y, si las tiene, las de `RUTAS_TAMBIEN`. */
export function areasDeRuta(ruta: string): AreaId[] {
  const area = areaDeRuta(ruta);
  return [...(area && area !== "equipo" && area !== "comun" ? [area] : []), ...(RUTAS_TAMBIEN[ruta.split("?")[0]] ?? [])];
}

export function areaDeRuta(ruta: string): AreaId | "equipo" | "comun" | null {
  const r = ruta.split("?")[0];
  return RUTAS.find(([p]) => r === p || r.startsWith(`${p}/`))?.[1] ?? null;
}

/** 0: no la ve · 1: sólo mirar · 2: la usa entera. */
export function nivelDeRuta(a: MiAcceso | null | undefined, ruta: string): 0 | 1 | 2 {
  /* Documentación todavía en prueba: ni el menú ni la pantalla para quien no está en la lista (la base, además, no le da nada). */
  if (/^\/documentacion(\/|\?|$)/.test(ruta) && a?.wikiAbierta !== true) return 0;
  /* QC de llamadas, igual: en prueba, sólo para quien está en la lista (la base tampoco le da las filas). */
  if (/^\/qc-llamadas(\/|\?|$)/.test(ruta) && a?.qcAbierto !== true) return 0;
  if (/^\/follow-ups(\/|\?|$)/.test(ruta) && a?.followUpsAbierto !== true) return 0;
  const area = areaDeRuta(ruta);
  if (area === null) return 2;
  /* Equipo y honorarios: entera, sólo los dueños; quien tiene «Liquidación» entra a la liquidación (la página decide qué solapas). */
  if (area === "equipo") return nivelDeLiquidacion(a);
  if (area === "comun") return esDueno(a) || AREAS.some((x) => nivelEn(a, x.id) >= 1) ? 2 : 0;
  let nivel: 0 | 1 | 2 = 0;
  for (const x of areasDeRuta(ruta)) {
    /* Mi panel es de quien trabaja las llamadas; mirar el CRM no alcanza (Marketing lo ve desde el 26/10 y no tiene nada ahí). */
    if (x === "crm" && esMiPanel(ruta) && !trabajaLlamadas(a)) continue;
    nivel = Math.max(nivel, nivelEn(a, x)) as 0 | 1 | 2;
  }
  for (const x of RUTAS_PIDEN_TAMBIEN[ruta.split("?")[0]] ?? []) nivel = Math.min(nivel, nivelEn(a, x)) as 0 | 1 | 2;
  return nivel;
}

const esMiPanel = (ruta: string) => /^\/mi-panel(\/|$)/.test(ruta.split("?")[0]);
/** Tiene llamadas propias: edita el CRM (closer, director) o los leads (setter), o ve sólo lo suyo. */
const trabajaLlamadas = (a: MiAcceso | null | undefined) => nivelEn(a, "crm") === 2 || nivelEn(a, "leads") === 2 || Boolean(a?.soloLoSuyo);

/* Las secciones del Dashboard y las áreas que necesita cada una: se ve la
   sección si el tipo ve alguna (y el Dashboard). Adquisición sale de Meta;
   el webinar y la agenda, de los webinars o del CRM; lo demás, de ventas,
   finanzas o alumnos. */
export const AREAS_DE_SECCION: Record<SeccionKpi, AreaId[]> = {
  adquisicion: ["marketing"],
  agenda: ["webinars", "crm"],
  ventas: ["ventas"],
  cobranza: ["ventas", "finanzas"],
  rentabilidad: ["finanzas"],
  servicio: ["alumnos"],
};

export function veSeccion(a: MiAcceso | null | undefined, s: SeccionKpi): boolean {
  if (esDueno(a)) return true;
  return nivelEn(a, "panel") >= 1 && AREAS_DE_SECCION[s].some((x) => nivelEn(a, x) >= 1);
}

/* ---------- los tipos que se editan ---------- */

/** Un tipo válido para guardar: nombre, y áreas con 'ver' o 'editar'. */
export function tipoLimpio(t: TipoCuenta): TipoCuenta {
  const areas: AreasDeTipo = {};
  for (const a of AREAS) {
    const n = t.areas[a.id];
    if (n === "ver" || n === "editar") areas[a.id] = n;
  }
  return { ...t, nombre: t.nombre.trim() || "Sin nombre", descripcion: t.descripcion.trim(), areas };
}

/** Lo que ve un tipo, en una línea: «Edita CRM y Agenda, Ventas y Clientes; ve Webinars». */
export function resumenDeTipo(t: Pick<TipoCuenta, "id" | "areas" | "soloLoSuyo" | "veTodosLosLeads">): string {
  if (t.id === "dueno") return "Todo, incluidos Equipo y honorarios.";
  const edita = AREAS.filter((a) => nivelDeAreas(t.areas, a.id) === 2).map((a) => a.nombre);
  const ve = AREAS.filter((a) => nivelDeAreas(t.areas, a.id) === 1).map((a) => a.nombre);
  /* «CRM y Agenda, Ventas y Clientes»: si algún nombre ya lleva «y», con comas. */
  const lista = (xs: string[]) => (xs.length <= 1 ? xs.join("")
    : xs.some((x) => x.includes(" y ")) ? xs.join(", ") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);
  const partes = [edita.length ? `Edita ${lista(edita)}` : "", ve.length ? `${edita.length ? "ve" : "Ve"} ${lista(ve)}` : ""].filter(Boolean);
  if (partes.length === 0) return "No ve nada todavía.";
  return `${partes.join("; ")}.${t.soloLoSuyo ? (t.veTodosLosLeads ? " Sólo sus ventas y cobros; los leads, llamadas (con su grabación) y chat de todos." : " Sólo lo suyo.") : ""}`;
}

/* Para el aviso cuando la base no deja guardar algo: «no puede cambiar las ventas». */
const QUE_ES: Record<string, string> = {
  ventas: "las ventas", cuotas: "las cuotas", pagos: "los cobros", leads: "los leads", contactos: "las personas",
  sesiones: "las llamadas", comentarios: "los comentarios", alumnos: "los alumnos", reportes: "los reportes",
  etapas_servicio: "las etapas del servicio", seguimiento_alumnos: "el seguimiento de alumnos", testimonios: "los testimonios", resells: "la agenda de resells", revisiones_cv: "las revisiones de CV", seguimiento_historial: "el historial del seguimiento", webinars: "los webinars", gastos: "los gastos",
  movimientos: "la conciliación", arqueos: "la caja", traspasos: "los movimientos entre cuentas", gastos_recurrentes: "los gastos fijos", bajas_software: "las bajas de software",
  devoluciones: "las devoluciones",
  transacciones: "las transacciones", ajustes: "los Ajustes",
  etapas: "las etapas", embudos: "las estrategias", productos: "los servicios", procesadores: "las cuentas recaudadoras",
  campos: "los campos", metas: "las metas", equipo: "el equipo", tipos_cuenta: "los tipos de cuenta",
  campaigns: "Marketing", adsets: "Marketing", ads: "Marketing", ad_insights: "Marketing", campanias: "Marketing",
  honorarios: "los honorarios", liquidaciones: "la liquidación",
};
export const queEsTabla = (tabla: string) => QUE_ES[tabla] ?? "esto";
