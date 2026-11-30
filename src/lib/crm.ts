import { aniosDeTexto, ETIQUETA_CANAL, respuestaA } from "./calendly";
import { evaluarAgenda, pisoDeInversion } from "./calificacion";
import { conCorrecciones, corregidoDe, respuestaPerfil } from "./perfil";
import { claveDeFecha } from "./agendas-webinar";
import { claveEmail } from "./contactos";
import { money } from "./format";
import { diaDelWebinar, EVENTOS, leerUtm, NOMBRE_FUNNEL, type Funnel } from "./utm-estandar";
import type {
  Ajustes, CampoOpcionesCrm, ColorCrm, ConfigCrm, Contacto, EstadoApp, Lead, MiembroEquipo, OpcionCrm, Sesion, TablaCrm, Venta,
} from "./types";

/* ==================================================================
   El CRM de ventas: las agendas de Calendly como en el Airtable del
   equipo ("Booking Calls").

   Cada fila es UNA agenda (una llamada de venta), no una persona: si
   alguien agenda dos veces son dos filas, y la segunda dice «2da Agenda
   (auto)». Casi todas las columnas salen solas de la agenda — el nombre,
   la fecha, el closer, los UTMs y lo que contestó en el formulario — y
   el equipo carga cinco: Pre-Call, Estado de Llamada, Notas de llamada,
   Grabación y Estado Pre-Call.

   Acá está todo lo que no es pantalla: las columnas, los colores, cómo
   se arma cada fila, las vistas, los filtros y el orden.
   ================================================================== */

/* ---------- Colores: la paleta de Airtable ----------
   Los tonos 1 y 2 son los pasteles con letra oscura; 3 a 5, los fuertes
   con letra blanca (salvo el amarillo, que en Airtable lleva letra
   oscura). Los valores son los de las capturas del Airtable del equipo. */

const PALETA: Record<ColorCrm, string> = {
  azul1: "#d1e3ff", azul2: "#a3c7ff", azul3: "#2d7ff9", azul4: "#2750ae", azul5: "#1c3a7a",
  cian1: "#c4ecfe", cian2: "#77d1f3", cian3: "#18bfff", cian4: "#0b76b7", cian5: "#0a5480",
  turquesa1: "#c2f5e9", turquesa2: "#72ddc3", turquesa3: "#20d9d2", turquesa4: "#06a09b", turquesa5: "#05706c",
  verde1: "#cdf5d1", verde2: "#9be094", verde3: "#20c933", verde4: "#068a0b", verde5: "#05600a",
  amarillo1: "#fdeab6", amarillo2: "#fed769", amarillo3: "#ffba07", amarillo4: "#b87503", amarillo5: "#7d5003",
  naranja1: "#fee2d5", naranja2: "#ffb68f", naranja3: "#ff6f2c", naranja4: "#d44401", naranja5: "#ac2d01",
  rojo1: "#ffd4e0", rojo2: "#ffa7c1", rojo3: "#dd053c", rojo4: "#b11042", rojo5: "#7d0b2f",
  rosa1: "#ffdaf6", rosa2: "#f99de2", rosa3: "#ff08c2", rosa4: "#b2158b", rosa5: "#7c0f61",
  violeta1: "#ede2fe", violeta2: "#cdb0ff", violeta3: "#8b46ff", violeta4: "#6b1cb0", violeta5: "#4a137a",
  gris1: "#e6e9f1", gris2: "#cfd3dc", gris3: "#7c8391", gris4: "#42454d", gris5: "#26282d",
};

export const COLORES: ColorCrm[] = Object.keys(PALETA) as ColorCrm[];

/* `suave`: los pasteles, que en el tema oscuro se apagan sobre el fondo.
   El amarillo fuerte se queda fuerte, pero con letra oscura (como Airtable). */
export function estiloColor(color: ColorCrm | undefined): { fondo: string; texto: string; suave: boolean } {
  const c = color && PALETA[color] ? color : "gris1";
  const suave = Number(c.slice(-1)) <= 2;
  return { fondo: PALETA[c], texto: suave || c === "amarillo3" ? "#1d1f25" : "#ffffff", suave };
}

/* ---------- Las opciones de lo que carga el equipo ----------
   Las del Airtable, con sus colores. Se cambian desde el encabezado de la
   columna (Editar campo) y quedan en ajustes.crm. */

export const OPCIONES_POR_DEFECTO: Record<CampoOpcionesCrm, OpcionCrm[]> = {
  preCall: [
    { nombre: "1° Mje Enviado", color: "amarillo1" },
    { nombre: "1° Llamada", color: "amarillo2" },
    { nombre: "2° Mje Enviado", color: "amarillo3" },
    { nombre: "2° Llamada", color: "naranja4" },
    { nombre: "⚠️COMPLETAR🚩", color: "gris4" },
  ],
  estadoLlamada: [
    { nombre: "Compra Full", color: "verde4", llamada: "hecha", oportunidad: "compra-full" },
    { nombre: "Compra Cuotas", color: "verde2", llamada: "hecha", oportunidad: "compra-cuotas" },
    { nombre: "Reserva", color: "verde1", llamada: "hecha", oportunidad: "reserva" },
    { nombre: "Seguimiento de Pago", color: "verde1", llamada: "hecha" },
    { nombre: "Seguimiento Nutrición", color: "amarillo2", llamada: "hecha" },
    { nombre: "Califica Downsell", color: "naranja2", llamada: "hecha" },
    { nombre: "Compra Downsell", color: "naranja4", llamada: "hecha", oportunidad: "downsell" },
    { nombre: "Llamada Interrumpida", color: "azul2", llamada: "hecha" },
    { nombre: "Dejó de Contestar", color: "rojo2", llamada: "no-show" },
    { nombre: "Inasistió", color: "rojo2", llamada: "no-show", auto: "no-show" },
    /* Mariano (13/11): el closer también necesita dejar «Reagendó» donde carga cómo terminó: pidió otra fecha. No es hecha ni no vino
       (no mueve la agenda) y vale como «otra fecha» en el cierre del día: la agenda nueva entra sola desde Calendly. */
    { nombre: "Reagendó", color: "verde2" },
    { nombre: "Lead descartado", color: "rojo3", oportunidad: "perdida" },
    { nombre: "NO Calificado", color: "naranja5", llamada: "hecha", oportunidad: "perdida" },
    { nombre: "Devolución", color: "rojo4", oportunidad: "devolucion" },
    { nombre: "2da Agenda (auto)", color: "gris1", auto: "segunda" },
    { nombre: "Canceló (auto)", color: "gris2", auto: "cancelada" },
  ],
  /* Los de «Estado Pre-Call» del Airtable de Booking Calls, tal cual (16/10). «Reagendó» es de ahí: la persona ya pidió otra fecha. */
  estadoPreCall: [
    { nombre: "Confirmado", color: "verde4" },
    { nombre: "Reagendó", color: "verde2" },
    { nombre: "Reagendar", color: "amarillo3" },
    { nombre: "Sin Respuesta", color: "rojo2" },
    { nombre: "Canceló", color: "naranja5" },
    { nombre: "No Califica", color: "naranja5" },
    { nombre: "Lead descartado", color: "naranja5" },
    { nombre: "❌Núm inválido", color: "gris4" },
  ],
  /* Estado follow-up (Daniel, setter, 06/11): a quién se recontactó después de un no-show y a quién todavía no. «Sin recontactar» no es
     una opción: es lo que dice la celda vacía de una llamada en la que no vinieron (lib/crm-tabla.ts). */
  followUp: [
    { nombre: "1° Mje Enviado", color: "amarillo1" },
    { nombre: "2° Mje Enviado", color: "amarillo2" },
    { nombre: "Llamado", color: "naranja2" },
    { nombre: "Respondió", color: "azul2" },
    { nombre: "Reagendó", color: "verde4" },
    { nombre: "Sin respuesta", color: "rojo2" },
    { nombre: "No le interesa", color: "gris3" },
  ],
};

/* Todos los campos que se eligen de una lista: salen de OPCIONES_POR_DEFECTO, que el compilador obliga a completar cuando se suma uno a
   CampoOpcionesCrm. Las pantallas (grilla, tabla, Ajustes, vistas guardadas, orden y colores) recorren ESTA lista en vez de repetir los
   nombres: así una columna nueva de opciones no queda a medias en ninguna. */
export const CAMPOS_DE_OPCIONES = Object.keys(OPCIONES_POR_DEFECTO) as CampoOpcionesCrm[];

/* Cómo se llama cada uno donde se nombra (avisos, deshacer, el selector de la barra). */
export const TITULO_DE_OPCIONES: Record<CampoOpcionesCrm, string> = {
  preCall: "Pre-Call", estadoLlamada: "Estado de Llamada", estadoPreCall: "Estado Pre-Call", followUp: "Estado follow-up",
};

export function opcionesDe(a: Pick<Ajustes, "crm">, campo: CampoOpcionesCrm): OpcionCrm[] {
  const propias = a.crm?.opciones?.[campo];
  return propias && propias.length > 0 ? propias : OPCIONES_POR_DEFECTO[campo];
}

/* Un Estado de Llamada que es una compra: ofrece cargar la venta. */
export const esCompra = (o?: Pick<OpcionCrm, "oportunidad">) =>
  o?.oportunidad === "compra-full" || o?.oportunidad === "compra-cuotas" || o?.oportunidad === "reserva" || o?.oportunidad === "downsell";

/* ---------- Las tablas ----------
   Como en el Airtable: «Booking Calls» son las llamadas de asesoramiento
   (webinar, VSL, setter) y «Agendas Resells», las de auditoría con
   alumnos. Qué tipos de evento entran en cada una se elige en la barra de
   vistas; sin elegir, la regla de siempre. */

const REGLA_TABLA: Record<string, RegExp> = {
  /* «Próximos pasos» es el evento con el que se habla con alumnos: es de resell aunque diga «asesoramiento». */
  booking: /^(?!.*pr[oó]ximos pasos).*asesoramiento/i,
  resells: /auditor|resell|pr[oó]ximos pasos/i,
};

export const TABLAS_POR_DEFECTO: TablaCrm[] = [
  { id: "booking", nombre: "Booking Calls" },
  { id: "resells", nombre: "Agendas Resells" },
];

export function tablasDe(a: Ajustes): TablaCrm[] {
  const propias = a.crm?.tablas;
  if (!propias?.length) return TABLAS_POR_DEFECTO;
  /* Las de siempre no se pierden aunque se guarde sólo una. */
  return TABLAS_POR_DEFECTO.map((t) => propias.find((p) => p.id === t.id) ?? t)
    .concat(propias.filter((p) => !TABLAS_POR_DEFECTO.some((t) => t.id === p.id)));
}

export const reglaDeTabla = (tablaId: string, tipo: string): boolean => REGLA_TABLA[tablaId]?.test(tipo) ?? false;

export function entraEnTabla(s: Pick<Sesion, "tipo">, t: TablaCrm): boolean {
  if (t.excluir?.includes(s.tipo)) return false;
  if (t.incluir?.includes(s.tipo)) return true;
  return reglaDeTabla(t.id, s.tipo ?? "");
}

export function conConfig(a: Ajustes, cambios: Partial<ConfigCrm>): ConfigCrm {
  return { ...(a.crm ?? {}), ...cambios };
}

/* ---------- Las columnas ---------- */

export type TipoCampo =
  | "texto" | "texto-largo" | "seleccion" | "multiple" | "url" | "fecha"
  | "email" | "telefono" | "formula";

/* agenda: se llena sola desde Calendly · equipo: la carga el equipo ·
   calculado: una fórmula sobre lo demás. */
export type OrigenCampo = "agenda" | "equipo" | "calculado";

export type ClaveCampo =
  | "nombre" | "llamada" | "closer" | "telefono" | "email"
  | "preCall" | "estadoLlamada" | "notas" | "funnel"
  | "utmSource" | "utmMedium" | "utmContent" | "grabacion"
  | "anios" | "ingles" | "lenguajes" | "inversion" | "mes" | "id" | "estadoPreCall" | "followUp"
  | "formacion" | "ingreso" | "instagram" | "agendo" | "tipo" | "utmCampaign" | "calificada"
  | "lanzamiento";

export interface CampoCrm {
  clave: ClaveCampo;
  titulo: string;
  tipo: TipoCampo;
  origen: OrigenCampo;
  /* De dónde sale, en castellano: va en el encabezado al pasar el mouse. */
  fuente: string;
  ancho: number;
  /* Los del equipo que se eligen de una lista. */
  opciones?: CampoOpcionesCrm;
  /* Una fórmula que se muestra como etiqueta (Funnel, Mes). */
  etiqueta?: boolean;
}

export const CAMPOS: CampoCrm[] = [
  { clave: "nombre", titulo: "Nombre Completo", tipo: "texto", origen: "agenda", ancho: 225,
    fuente: "El nombre con el que agendó en Calendly." },
  { clave: "llamada", titulo: "Fecha de llamada", tipo: "fecha", origen: "agenda", ancho: 188,
    fuente: "El día y la hora de la llamada en Calendly, en hora de Argentina." },
  { clave: "closer", titulo: "Closer", tipo: "seleccion", origen: "agenda", ancho: 170,
    fuente: "Quién la atiende: el anfitrión del evento en Calendly." },
  { clave: "telefono", titulo: "WhatsApp", tipo: "telefono", origen: "agenda", ancho: 170,
    fuente: "El número que dejó en el formulario de Calendly." },
  { clave: "email", titulo: "Email", tipo: "email", origen: "agenda", ancho: 230,
    fuente: "El email con el que agendó." },
  { clave: "preCall", titulo: "Pre-Call", tipo: "seleccion", origen: "equipo", ancho: 180, opciones: "preCall",
    fuente: "El seguimiento antes de la llamada: los mensajes y llamados para que se presente." },
  { clave: "estadoLlamada", titulo: "Estado de Llamada", tipo: "seleccion", origen: "equipo", ancho: 180, opciones: "estadoLlamada",
    fuente: "Cómo salió la llamada. «Inasistió», «Canceló (auto)» y «2da Agenda (auto)» se ponen solos hasta que alguien cargue otro. Lo que se elige acá marca la llamada como hecha o como que no vino en la Agenda." },
  { clave: "notas", titulo: "Notas de llamada", tipo: "texto-largo", origen: "equipo", ancho: 360,
    fuente: "Lo que anota el closer de la llamada." },
  { clave: "funnel", titulo: "Funnel", tipo: "formula", origen: "calculado", ancho: 180, etiqueta: true,
    fuente: "Sale del tipo de evento de Calendly y del utm_source: Webinar, VSL, Setter, Resell." },
  { clave: "utmSource", titulo: "UTM Source", tipo: "seleccion", origen: "agenda", ancho: 180,
    fuente: "El utm_source del link con el que agendó (direct si llegó sin UTMs)." },
  { clave: "utmMedium", titulo: "UTM Medium", tipo: "seleccion", origen: "agenda", ancho: 180,
    fuente: "El utm_medium: paid, organic, email, outbound o referral (en los links viejos del webinar, la fecha: 23-09)." },
  { clave: "utmCampaign", titulo: "UTM Campaign", tipo: "seleccion", origen: "agenda", ancho: 200,
    fuente: "El utm_campaign: en el estándar arranca con el funnel (webinar_20260924, vsl_organica, setter_daniel)." },
  { clave: "utmContent", titulo: "UTM Content", tipo: "seleccion", origen: "agenda", ancho: 180,
    fuente: "El utm_content: vivo, replay o seguimiento en los eventos (EnVivo o PostWebinar en los links viejos)." },
  { clave: "grabacion", titulo: "Grabación", tipo: "url", origen: "equipo", ancho: 284,
    fuente: "El link a la grabación de la llamada (Fathom)." },
  { clave: "anios", titulo: "Años de trabajo", tipo: "seleccion", origen: "agenda", ancho: 172,
    fuente: "«¿Hace cuántos años trabajás en programación?», del formulario de Calendly." },
  { clave: "ingles", titulo: "Nivel de inglés", tipo: "seleccion", origen: "agenda", ancho: 232,
    fuente: "«¿Cuál es tu nivel de inglés?», del formulario de Calendly." },
  { clave: "lenguajes", titulo: "Lenguajes", tipo: "multiple", origen: "agenda", ancho: 259,
    fuente: "«¿Con qué lenguajes y frameworks trabajás o trabajaste?», del formulario de Calendly." },
  { clave: "inversion", titulo: "Capacidad de Inversión", tipo: "seleccion", origen: "agenda", ancho: 347,
    fuente: "Lo que contestó sobre cuánto puede invertir, en el formulario de Calendly." },
  { clave: "mes", titulo: "Mes", tipo: "formula", origen: "calculado", ancho: 180, etiqueta: true,
    fuente: "El mes de la llamada." },
  { clave: "id", titulo: "Record ID", tipo: "formula", origen: "calculado", ancho: 180,
    fuente: "El id de la agenda en el ERP." },
  { clave: "estadoPreCall", titulo: "Estado Pre-Call", tipo: "seleccion", origen: "equipo", ancho: 180, opciones: "estadoPreCall",
    fuente: "Si confirmó que se presenta a la llamada." },
  { clave: "followUp", titulo: "Estado follow-up", tipo: "seleccion", origen: "equipo", ancho: 190, opciones: "followUp",
    fuente: "El seguimiento de después: a quién se recontactó tras un no-show y a quién todavía no." },
  /* Ocultas de entrada: se prenden en «Ocultar campos». */
  { clave: "calificada", titulo: "Agenda calificada", tipo: "formula", origen: "calculado", ancho: 170, etiqueta: true,
    fuente: "Invierte 1000 USD o más, tiene inglés conversacional y carrera (la estrellita de la Agenda)." },
  { clave: "formacion", titulo: "Formación", tipo: "multiple", origen: "agenda", ancho: 260,
    fuente: "«¿Cuál es tu nivel de formación?», del formulario de Calendly." },
  { clave: "ingreso", titulo: "Gana por mes", tipo: "seleccion", origen: "agenda", ancho: 190,
    fuente: "«¿Cuánto ganás mensualmente en dólares?», del formulario de Calendly." },
  { clave: "instagram", titulo: "Instagram", tipo: "texto", origen: "agenda", ancho: 170,
    fuente: "El usuario de Instagram que dejó en el formulario." },
  { clave: "agendo", titulo: "Agendó el", tipo: "fecha", origen: "agenda", ancho: 180,
    fuente: "Cuándo agendó en Calendly." },
  { clave: "tipo", titulo: "Tipo de llamada", tipo: "seleccion", origen: "agenda", ancho: 290,
    fuente: "El tipo de evento de Calendly." },
];

export const CAMPO: Record<string, CampoCrm> = Object.fromEntries(CAMPOS.map((c) => [c.clave, c]));

/* Lo que se ve de entrada: las columnas del Airtable, en su orden. */
export const OCULTOS_POR_DEFECTO: ClaveCampo[] = ["calificada", "formacion", "ingreso", "instagram", "agendo", "tipo"];

/* Las agendas de auditoría de los resells no hacen las preguntas de
   calificación (son alumnos): esas columnas arrancan ocultas ahí. */
export const OCULTOS_DE_TABLA: Record<string, ClaveCampo[]> = {
  resells: [...OCULTOS_POR_DEFECTO, "anios", "ingles", "lenguajes", "inversion", "utmMedium", "utmCampaign", "utmContent"],
};
export const ocultosDeTabla = (tabla: string) => OCULTOS_DE_TABLA[tabla] ?? OCULTOS_POR_DEFECTO;

/* ---------- La fila ---------- */

export interface FilaCrm {
  id: string;
  sesion: Sesion;
  tabla: string;
  /* La persona: para contar segundas agendas y abrir su ficha. */
  personaId: string;
  nombre: string;
  llamada: string;
  closer: string;
  telefono: string;
  email: string;
  preCall: string;
  estadoLlamada: string;
  /* El estado lo puso el CRM (no-show, cancelada, segunda agenda). */
  estadoAuto: boolean;
  notas: string;
  funnel: string;
  utmSource: string;
  utmMedium: string;
  utmContent: string;
  utmCampaign: string;
  grabacion: string;
  anios: string;
  ingles: string;
  lenguajes: string[];
  inversion: string;
  mes: string;
  estadoPreCall: string;
  followUp: string;
  calificada: string;
  formacion: string[];
  ingreso: string;
  instagram: string;
  agendo: string;
  tipo: string;
  /* "23-09" si vino de un webinar: arma las vistas de Lanzamientos. */
  lanzamiento: string;
  /* La venta que salió de esta agenda, si ya se cargó (de esa persona,
     desde que agendó): "Mentoría · US$ 2.400". */
  venta?: VentaDeFila;
}

export interface VentaDeFila { id: string; texto: string; fecha: string }

export type ValorCampo = string | string[];

export function valorDe(f: FilaCrm, clave: ClaveCampo): ValorCampo {
  return (f as unknown as Record<string, ValorCampo>)[clave] ?? "";
}

export const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/* Las respuestas con varias opciones vienen una por renglón. */
export const partir = (s?: string) => (s ?? "").split(/\r?\n|;/).map((x) => x.trim()).filter(Boolean);

const FORMATO_DIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit",
});
const FORMATO_HORA = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hour12: false,
});

/* El día en Argentina, "2026-09-25": el mismo con el que se arman los períodos. */
export function diaAR(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : FORMATO_DIA.format(d);
}

/* "25/9/2026 12:00", como una fecha con hora de Airtable. */
export function fechaCrm(iso?: string | null): string {
  const dia = diaAR(iso);
  if (!dia) return "";
  const [a, m, d] = dia.split("-").map(Number);
  return `${d}/${m}/${a} ${FORMATO_HORA.format(new Date(iso!))}`;
}

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

/* "9. Septiembre": el número adelante para que ordene bien, como la
   fórmula del Airtable. */
export function mesDe(iso?: string | null): string {
  const dia = diaAR(iso);
  if (!dia) return "";
  const m = Number(dia.slice(5, 7));
  return `${m}. ${MESES[m - 1]}`;
}

/* ---------- Lanzamientos ----------
   De qué evento (webinar, clase cero, Q&A) es una agenda: "webinar_2026-09-24".
   En el estándar de UTMs (lib/utm-estandar.ts) la fecha viene entera en
   utm_campaign; en el formato viejo sólo el día y el mes (utm_medium=23-09),
   y el año sale del webinar cargado más cercano a cuando agendó. Así las
   agendas de un mismo webinar caen juntas, lleguen en el formato que
   lleguen.
   La clase cero y el Q&A van con el día de su webinar, que el link dice
   (clase0_webinar_20260924): "clase0_2026-09-24_webinar". Los links de
   antes traían la fecha de la clase: son del último webinar hasta ese día
   y, si no hay ninguno, quedan con la fecha de la clase. */
/* claveDeFecha arma un formateador de fechas en cada llamada: por cada
   agenda con link viejo se pedía la de todos los webinars, y con miles de
   agendas se llevaba casi todo el tiempo de cada cambio. Los webinars son
   pocos: se recuerda la clave de cada fecha. */
const CLAVES_DE_FECHA = new Map<string, string>();
function claveDe(iso: string): string {
  let c = CLAVES_DE_FECHA.get(iso);
  if (c === undefined) { c = claveDeFecha(iso); CLAVES_DE_FECHA.set(iso, c); }
  return c;
}

/* El día de cada webinar se recuerda, igual que su clave. */
const DIAS_DE_FECHA = new Map<string, string>();
function diaDe(iso: string): string {
  let d = DIAS_DE_FECHA.get(iso);
  if (d === undefined) { d = diaAR(iso); DIAS_DE_FECHA.set(iso, d); }
  return d;
}

export function lanzamientoDe(
  utm: Record<string, string> | null | undefined,
  webinars: { fecha: string }[] = [],
  agendo?: string,
): string {
  const l = leerUtm(utm);
  if (!l.funnel || !EVENTOS.includes(l.funnel)) return "";
  if (l.formato === "estandar" && l.funnel !== "webinar") {
    const dia = diaDelWebinar(l, l.fechaWebinar ? [] : webinars.map((w) => diaDe(w.fecha)));
    if (dia) return `${l.funnel}_${dia}_webinar`;
  }
  if (l.fecha) return `${l.funnel}_${l.fecha}`;
  if (!l.diaMes) return "";
  const ref = agendo ? Date.parse(agendo) : Date.now();
  const w = webinars.filter((x) => claveDe(x.fecha) === l.diaMes)
    .sort((a, b) => Math.abs(Date.parse(a.fecha) - ref) - Math.abs(Date.parse(b.fecha) - ref))[0];
  return `${l.funnel}_${w ? diaAR(w.fecha) : l.diaMes}`;
}

/* "Webinar 24-09-26", como las vistas de Lanzamientos del Airtable; "Clase
   cero del webinar 24-09-26". */
export function nombreLanzamiento(clave: string): string {
  const [funnel, fecha, deWebinar] = clave.split("_");
  const nombre = NOMBRE_FUNNEL[funnel as Funnel] ?? funnel;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha ?? "");
  const dia = m ? `${m[3]}-${m[2]}-${m[1].slice(2)}` : fecha ?? "";
  return (deWebinar === "webinar" ? `${nombre} del webinar ${dia}` : `${nombre} ${dia}`).trim();
}

/* El Funnel del Airtable: Webinar, VSL, Setter, Resell… En el estándar sale
   del prefijo de utm_campaign; en los links viejos, del utm_source y, si no
   alcanza, del tipo de evento de Calendly. */
export function funnelDe(s: Pick<Sesion, "utm" | "canal">): string {
  const l = leerUtm(s.utm);
  if (l.funnel) return l.funnel === "vsl-yt" ? "VSL" : NOMBRE_FUNNEL[l.funnel];
  const src = sinTildes(s.utm?.utm_source ?? "");
  if (/resell/.test(src)) return "Resell";
  if (/setter/.test(src) || s.canal === "setter") return "Setter";
  if (s.canal === "vsl" || /landing|vsl|youtube|^yt$/.test(src)) return "VSL";
  if (s.canal === "webinar") return "Webinar";
  if (/organic|instagram|^ig$/.test(src)) return "Orgánico";
  if (s.canal) return ETIQUETA_CANAL[s.canal];
  return src && src !== "direct" ? s.utm?.utm_source ?? "" : "";
}

const personaDe = (s: Sesion) => s.contactoId || s.leadId || claveEmail(s.email) || s.id;

/* Una agenda cancelada porque se reprogramó no es una fila: la reemplaza
   la agenda nueva, que sigue la historia. */
export function reprogramada(s: Pick<Sesion, "id" | "estado" | "motivoCancelacion">, reemplazadas: ReadonlySet<string> | ReadonlyMap<string, unknown>): boolean {
  return s.estado === "cancelada" && (s.motivoCancelacion === "Reprogramada" || reemplazadas.has(s.id));
}

export function estadoAutomatico(
  s: Pick<Sesion, "estado">, opciones: OpcionCrm[], segunda: boolean,
): string {
  const por = (a: NonNullable<OpcionCrm["auto"]>) => opciones.find((o) => o.auto === a)?.nombre ?? "";
  if (s.estado === "no-show") return por("no-show");
  if (s.estado === "cancelada") return por("cancelada");
  if (segunda) return por("segunda");
  return "";
}

export function filasCrm(
  e: Pick<EstadoApp, "sesiones" | "contactos" | "ajustes" | "webinars"> & Partial<Pick<EstadoApp, "ventas" | "productos" | "leads">>,
): FilaCrm[] {
  const tablas = tablasDe(e.ajustes);
  const estados = opcionesDe(e.ajustes, "estadoLlamada");
  const contactos = new Map<string, Contacto>(e.contactos.map((c) => [c.id, c]));
  const reemplazadas = new Set(e.sesiones.map((s) => s.reprogramadaDe).filter((x): x is string => Boolean(x)));

  /* Las ventas en pie de cada persona (la venta apunta a su lead, que en
     las agendas de Calendly tiene el mismo id que el contacto). */
  const ventasDe = new Map<string, Venta[]>();
  /* Las ventas que dicen de qué llamada salieron (`sesionId`, se guarda al
     cargarlas): ésas se atan a su llamada y a ninguna otra. */
  const ventaDeSesion = new Map<string, Venta>();
  for (const v of e.ventas ?? []) {
    if (v.estado === "cancelada") continue;
    if (v.sesionId) {
      const ya = ventaDeSesion.get(v.sesionId);
      if (!ya || antesQue(v, ya)) ventaDeSesion.set(v.sesionId, v);
      continue;
    }
    if (!v.contactoId) continue;
    const xs = ventasDe.get(v.contactoId);
    if (xs) xs.push(v); else ventasDe.set(v.contactoId, [v]);
  }
  const productos = new Map((e.productos ?? []).map((p) => [p.id, p.nombre]));
  /* La oportunidad de cada agenda: sus datos son el respaldo de los de la
     persona (hay personas que sólo tienen lead, sin contacto). */
  const leads = new Map((e.leads ?? []).map((l) => [l.id, l]));

  const entran: { s: Sesion; tabla: string }[] = [];
  for (const s of e.sesiones) {
    const t = tablas.find((x) => entraEnTabla(s, x));
    if (!t || reprogramada(s, reemplazadas)) continue;
    entran.push({ s, tabla: t.id });
  }

  /* La segunda agenda de la misma persona en la misma tabla. */
  const porPersona = new Map<string, Sesion[]>();
  for (const { s, tabla } of entran) {
    const k = `${tabla}|${personaDe(s)}`;
    const xs = porPersona.get(k);
    if (xs) xs.push(s); else porPersona.set(k, [s]);
  }
  const segundas = new Set<string>();
  for (const xs of porPersona.values()) {
    if (xs.length < 2) continue;
    xs.sort((a, b) => a.creadoEn.localeCompare(b.creadoEn)).slice(1).forEach((s) => segundas.add(s.id));
  }

  return entran.map(({ s, tabla }) => {
    const c = contactos.get(s.contactoId ?? "") ?? contactos.get(s.leadId ?? "");
    const l = leads.get(s.leadId ?? "");
    const segunda = segundas.has(s.id);
    const venta = ventaDeAgenda(s, ventasDe, ventaDeSesion, productos);
    const previa = FILAS.get(s);
    if (previa && previa.c === c && previa.l === l && previa.segunda === segunda && previa.tabla === tabla
      && previa.ajustes === e.ajustes && previa.webinars === e.webinars
      && previa.fila.venta?.id === venta?.id && previa.fila.venta?.texto === venta?.texto && previa.fila.venta?.fecha === venta?.fecha) return previa.fila;
    const fila: FilaCrm = { ...armarFila(s, tabla, c, l, estados, segunda, e.webinars), ...(venta ? { venta } : {}) };
    FILAS.set(s, { c, l, segunda, tabla, ajustes: e.ajustes, webinars: e.webinars, fila });
    return fila;
  });
}

/* Una venta sale de una llamada si se cerró desde el día antes de agendar
   hasta DIAS_VENTA días después de la llamada: la de un alumno de antes, o
   una compra de meses más tarde, es otra historia. */
export const DIAS_VENTA = 60;

export function ventaEsDeLlamada(s: Pick<Sesion, "creadoEn" | "inicia">, fechaVenta: string): boolean {
  const v = new Date(fechaVenta).getTime();
  const desde = new Date(s.creadoEn).getTime() - DIA_MS;
  const hasta = Math.max(new Date(s.inicia).getTime(), desde) + DIAS_VENTA * DIA_MS;
  return v >= desde && v <= hasta;
}

/* Entre dos ventas de la misma llamada, la que vale como «la venta»: la que sigue en pie antes que
   la reembolsada, y entre iguales la primera. Una reembolsada no tapa a la activa (sus cobros son los
   que hay que mirar). */
const antesQue = (a: Pick<Venta, "estado" | "fecha">, b: Pick<Venta, "estado" | "fecha">) => {
  const ra = a.estado === "reembolsada" ? 1 : 0, rb = b.estado === "reembolsada" ? 1 : 0;
  return ra !== rb ? ra < rb : a.fecha < b.fecha;
};

/* La venta que salió de una agenda: la que dice haber salido de ella
   (`sesionId`) o, si ninguna lo dice (las de antes), la primera de esa
   persona en su ventana. */
function ventaDeAgenda(
  s: Sesion, ventasDe: Map<string, Venta[]>, ventaDeSesion: Map<string, Venta>, productos: Map<string, string>,
): VentaDeFila | undefined {
  const suyas = [...new Set([...(ventasDe.get(s.leadId ?? "") ?? []), ...(ventasDe.get(s.contactoId ?? "") ?? [])])];
  const v = ventaDeSesion.get(s.id)
    ?? suyas.filter((x) => ventaEsDeLlamada(s, x.fecha)).sort((a, b) => (antesQue(a, b) ? -1 : antesQue(b, a) ? 1 : 0))[0];
  if (!v) return undefined;
  const producto = (v.productoId && productos.get(v.productoId)) || "Venta";
  return { id: v.id, texto: `${producto} · ${money(v.precioAcordado, v.moneda)}`, fecha: v.fecha };
}

/* La fila de cada agenda se recuerda mientras no cambie nada de lo que la
   arma (la agenda, su persona, si es la segunda, la tabla, la configuración,
   los webinars): cargar una celda no vuelve a leer las respuestas de las
   otras miles. El store nunca edita una agenda en el lugar, la reemplaza,
   así que alcanza con comparar los objetos. */
const FILAS = new WeakMap<Sesion, {
  c: Contacto | undefined; l: Lead | undefined; segunda: boolean; tabla: string;
  ajustes: EstadoApp["ajustes"]; webinars: EstadoApp["webinars"]; fila: FilaCrm;
}>();

function armarFila(
  s: Sesion, tabla: string, c: Contacto | undefined, l: Lead | undefined,
  estados: OpcionCrm[], segunda: boolean, webinars: EstadoApp["webinars"],
): FilaCrm {
  /* Lo que contestó al agendar, con lo que el equipo le corrigió a mano. */
  const qa = conCorrecciones(s.respuestas, corregidoDe(c, l));
  const auto = s.estadoLlamada ? "" : estadoAutomatico(s, estados, segunda);
  const u = s.utm ?? {};
  return {
    id: s.id, sesion: s, tabla, personaId: personaDe(s),
    nombre: s.invitado?.trim() || c?.nombre || l?.nombre || "",
    llamada: s.inicia,
    closer: s.anfitrion?.trim() ?? "",
    /* El de la persona primero: si se corrigió en la ficha, se ve corregido. */
    telefono: c?.telefono || l?.telefono || (respuestaA(qa, /(whatsapp|telefono|celular|numero)/) ?? ""),
    email: s.email || c?.email || l?.email || "",
    preCall: s.preCall ?? "",
    estadoLlamada: s.estadoLlamada || auto,
    estadoAuto: !s.estadoLlamada && Boolean(auto),
    notas: s.notas ?? "",
    funnel: funnelDe(s),
    utmSource: u.utm_source ?? "",
    utmMedium: u.utm_medium ?? "",
    utmContent: u.utm_content ?? "",
    utmCampaign: u.utm_campaign ?? "",
    grabacion: s.grabacion ?? "",
    anios: respuestaPerfil(qa, "experiencia") ?? "",
    ingles: respuestaPerfil(qa, "ingles") ?? "",
    lenguajes: partir(respuestaPerfil(qa, "tecnologias") ?? c?.tecnologias),
    inversion: respuestaPerfil(qa, "inversion") ?? "",
    mes: mesDe(s.inicia),
    estadoPreCall: s.estadoPreCall ?? "",
    followUp: s.followUp ?? "",
    calificada: evaluarAgenda(s, c ?? l).calificada ? "Sí" : "No",
    formacion: partir(respuestaPerfil(qa, "formacion") ?? c?.formacion),
    ingreso: respuestaPerfil(qa, "ingreso") ?? c?.sueldoUsd ?? "",
    instagram: respuestaA(qa, /instagram/) ?? c?.instagram ?? "",
    agendo: s.creadoEn,
    tipo: s.tipo ?? "",
    lanzamiento: lanzamientoDe(u, webinars, s.creadoEn),
  };
}

/* ---------- El color de cada valor ----------
   Las columnas del equipo usan el color de su opción. Las que llegan de
   la agenda se pintan por lo que dicen, como en el Airtable: verde oscuro
   lo mejor, rosa lo que no alcanza. */

function colorAnios(v: string): ColorCrm {
  const n = aniosDeTexto(v);
  if (n === undefined) return /mes/.test(sinTildes(v)) ? "rojo1" : "gris1";
  if (n >= 5) return "verde4";
  if (n >= 2) return "verde2";
  if (n >= 1) return "verde1";
  return "rojo1";
}

/* El orden importa: «Conversacional aunque cometo errores y no soy super
   fluido» es conversacional (no fluido), y «Muy bueno, ningún problema» no
   puede caer en «ninguno» por decir «ningún». */
function colorIngles(v: string): ColorCrm {
  const t = sinTildes(v);
  if (/no conversacional|basico|bajo|poco|principiante/.test(t)) return "verde1";
  if (/muy bueno|nativ|bilingu|avanzado|excelente/.test(t)) return "verde4";
  if (/conversacional|intermedio/.test(t)) return "verde2";
  if (/fluido|fluent/.test(t)) return "verde4";
  if (/nada|cero|\b0\b|ningun/.test(t)) return "rojo1";
  return "gris1";
}

/* 690 es lo mínimo que sale el programa ("parte desde los $690"). */
function colorInversion(v: string): ColorCrm {
  const p = pisoDeInversion(v);
  if (p === undefined) return "gris1";
  if (p >= 2000) return "verde4";
  if (p >= 690) return "verde2";
  if (p > 0) return "verde1";
  return "rojo1";
}

function colorFormacion(v: string): ColorCrm {
  const t = sinTildes(v);
  if (/universitaria completa|universitario completo|posgrado|master|ingenier/.test(t)) return "verde2";
  if (/universitari|terciari|tecnicatura|tecnico/.test(t)) return "verde1";
  return "gris1";
}

const COLOR_FUNNEL: Record<string, ColorCrm> = {
  Webinar: "cian1", VSL: "violeta1", Setter: "amarillo1", Resell: "verde1", "Orgánico": "turquesa1", Otro: "gris1",
  "Clase cero": "turquesa1", "Q&A": "rosa1", Referido: "naranja1",
};

/* Los closers, cada uno con su color: el mismo en la columna y en el
   puntito de sus vistas. Por orden de llegada (su primera agenda), así el
   que entra nuevo toma el color que sigue y a los demás no les cambia
   (Dante amarillo y Valentín rojo, como en el Airtable).

   Tiene sección en la barra de vistas quien está en el equipo o atiende
   seguido: un anfitrión de prueba con una agenda suelta no la llena (sus
   agendas siguen en Todas) ni le corre el color a los demás. */
const COLORES_CLOSER = ["amarillo", "azul", "rojo", "verde", "violeta", "naranja", "cian", "rosa", "turquesa"] as const;
type ColorCloser = (typeof COLORES_CLOSER)[number];

/* Las dos primeras palabras, sin tildes ni mayúsculas. Se recorta antes de
   partir, como la base (nombre_corto en supabase/tipos-cuenta.sql): un espacio
   al principio no puede correr las palabras. */
const nombreCorto = (n: string) => sinTildes(n).trim().split(/\s+/).slice(0, 2).join(" ");

/* Cada closer y cuándo agendaron con él por primera vez, del más viejo al
   más nuevo (a igual fecha, por nombre). */
function porLlegada(filas: FilaCrm[]): { closer: string; n: number }[] {
  const datos = new Map<string, { primera: string; n: number }>();
  for (const f of filas) {
    if (!f.closer) continue;
    const d = datos.get(f.closer);
    if (!d) datos.set(f.closer, { primera: f.agendo, n: 1 });
    else { d.n++; if (f.agendo < d.primera) d.primera = f.agendo; }
  }
  return [...datos.entries()]
    .sort((a, b) => a[1].primera.localeCompare(b[1].primera) || sinTildes(a[0]).localeCompare(sinTildes(b[0])))
    .map(([closer, d]) => ({ closer, n: d.n }));
}

type PosibleMiembro = Pick<MiembroEquipo, "nombre"> & Partial<Pick<MiembroEquipo, "id" | "activo">>;

/* De dos que encajan con el mismo anfitrión, el que elige la base (order by
   activo desc, id en miembro_de_nombre y son_mios, supabase/tipos-cuenta.sql):
   el activo y, a igual, el de menor id. Sin id o sin activo (quien llama con
   sólo el nombre), queda el que ya estaba. */
function elegidoPorLaBase<M extends PosibleMiembro>(actual: M | undefined, otro: M): M {
  if (!actual) return otro;
  const activo = (m: M) => m.activo !== false;
  if (activo(actual) !== activo(otro)) return activo(otro) ? otro : actual;
  return (otro.id ?? "") < (actual.id ?? "") ? otro : actual;
}

/* El miembro del equipo que es el anfitrión de Calendly ("Dante Barbieri"
   en Calendly puede ser "Dante" en Equipo): el mismo nombre o uno que
   empieza como el otro. Con más de uno, el mismo que elige la base: si no, el
   CRM, el cierre del día y los strikes pondrían la llamada en una cuenta y la
   base se la mostraría a otra. */
export function miembroDeCloser<M extends PosibleMiembro>(closer: string, equipo: M[]): M | undefined {
  const c = nombreCorto(closer);
  if (!c) return undefined;
  let igual: M | undefined, empieza: M | undefined;
  for (const m of equipo) {
    const n = nombreCorto(m.nombre);
    if (n === c) igual = elegidoPorLaBase(igual, m);
    else if (n && (c.startsWith(`${n} `) || n.startsWith(`${c} `))) empieza = elegidoPorLaBase(empieza, m);
  }
  return igual ?? empieza;
}

export function closersConSeccion(filas: FilaCrm[], equipo: Pick<MiembroEquipo, "nombre">[]): string[] {
  const delEquipo = equipo.map((m) => nombreCorto(m.nombre));
  return porLlegada(filas)
    .filter(({ closer, n }) => {
      const corto = nombreCorto(closer);
      return n >= 3 || delEquipo.some((m) => m === corto || (m.includes(" ") && corto.startsWith(m)));
    })
    .map((x) => x.closer);
}

export function coloresDeCloser(filas: FilaCrm[], equipo: Pick<MiembroEquipo, "nombre">[]): Map<string, ColorCloser> {
  const primeros = closersConSeccion(filas, equipo);
  const resto = porLlegada(filas).map((x) => x.closer).filter((c) => !primeros.includes(c));
  return new Map([...primeros, ...resto].map((n, i) => [n, COLORES_CLOSER[i % COLORES_CLOSER.length]]));
}

export interface Pintor {
  (clave: ClaveCampo, valor: string): ColorCrm;
}

export function pintor(a: Ajustes, filas: FilaCrm[], equipo: Pick<MiembroEquipo, "nombre">[] = []): Pintor {
  const opciones = Object.fromEntries(
    CAMPOS_DE_OPCIONES.map((c) => [c, new Map(opcionesDe(a, c).map((o) => [o.nombre, o.color]))]),
  ) as Record<CampoOpcionesCrm, Map<string, ColorCrm>>;
  const closers = coloresDeCloser(filas, equipo);
  return (clave, valor) => {
    switch (clave) {
      case "preCall": case "estadoLlamada": case "estadoPreCall": case "followUp":
        return opciones[clave].get(valor) ?? "gris1";
      case "anios": return colorAnios(valor);
      case "ingles": return colorIngles(valor);
      case "inversion": return colorInversion(valor);
      case "formacion": return colorFormacion(valor);
      case "funnel": return COLOR_FUNNEL[valor] ?? "gris1";
      case "closer": return `${closers.get(valor) ?? "gris"}1` as ColorCrm;
      case "calificada": return valor === "Sí" ? "verde4" : "gris1";
      case "tipo": return "violeta1";
      case "ingreso": return "cian1";
      default: return "azul1";
    }
  };
}

/* ---------- Filtros ---------- */

export type Periodo =
  | "hoy" | "ayer" | "manana" | "semana" | "semana-pasada" | "mes" | "mes-pasado"
  | "proximos-7" | "ultimos-7" | "ultimos-30" | "pasado" | "proximo";

export const PERIODOS: { valor: Periodo; texto: string }[] = [
  { valor: "hoy", texto: "hoy" },
  { valor: "ayer", texto: "ayer" },
  { valor: "manana", texto: "mañana" },
  { valor: "semana", texto: "esta semana" },
  { valor: "semana-pasada", texto: "la semana pasada" },
  { valor: "mes", texto: "este mes" },
  { valor: "mes-pasado", texto: "el mes pasado" },
  { valor: "proximos-7", texto: "los próximos 7 días" },
  { valor: "ultimos-7", texto: "los últimos 7 días" },
  { valor: "ultimos-30", texto: "los últimos 30 días" },
  { valor: "proximo", texto: "desde ahora" },
  { valor: "pasado", texto: "antes de ahora" },
];

export type Operador =
  | "contiene" | "no-contiene" | "es" | "no-es"
  | "alguno" | "ninguno" | "todos"
  | "vacio" | "no-vacio" | "periodo";

export interface Condicion {
  id: string;
  campo: ClaveCampo;
  op: Operador;
  valor?: string | string[];
}

/* Cómo se filtra un campo: las fórmulas que se ven como etiqueta (Funnel,
   Mes, Agenda calificada) se eligen de una lista, como un select. */
export function tipoDeFiltro(c: CampoCrm | undefined): TipoCampo {
  if (!c) return "texto";
  return c.tipo === "formula" && c.etiqueta ? "seleccion" : c.tipo;
}

export function operadoresDe(tipo: TipoCampo | "lanzamiento"): { valor: Operador; texto: string }[] {
  const vacios = [{ valor: "vacio" as const, texto: "está vacío" }, { valor: "no-vacio" as const, texto: "no está vacío" }];
  if (tipo === "fecha") return [{ valor: "periodo", texto: "es" }, ...vacios];
  if (tipo === "seleccion" || tipo === "lanzamiento") {
    return [{ valor: "alguno", texto: "es cualquiera de" }, { valor: "ninguno", texto: "no es ninguno de" }, ...vacios];
  }
  if (tipo === "multiple") {
    return [{ valor: "alguno", texto: "tiene alguno de" }, { valor: "todos", texto: "tiene todos" }, { valor: "ninguno", texto: "no tiene ninguno de" }, ...vacios];
  }
  return [
    { valor: "contiene", texto: "contiene" }, { valor: "no-contiene", texto: "no contiene" },
    { valor: "es", texto: "es" }, { valor: "no-es", texto: "no es" }, ...vacios,
  ];
}

const DIA_MS = 86_400_000;
const sumarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const lunesDe = (dia: string) => sumarDias(dia, -((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7));

export function enPeriodo(iso: string, p: Periodo, ahora = Date.now()): boolean {
  const dia = diaAR(iso);
  if (!dia) return false;
  const hoy = diaAR(new Date(ahora).toISOString());
  switch (p) {
    case "hoy": return dia === hoy;
    case "ayer": return dia === sumarDias(hoy, -1);
    case "manana": return dia === sumarDias(hoy, 1);
    case "semana": { const l = lunesDe(hoy); return dia >= l && dia <= sumarDias(l, 6); }
    case "semana-pasada": { const l = sumarDias(lunesDe(hoy), -7); return dia >= l && dia <= sumarDias(l, 6); }
    case "mes": return dia.slice(0, 7) === hoy.slice(0, 7);
    case "mes-pasado": return dia.slice(0, 7) === sumarDias(`${hoy.slice(0, 7)}-01`, -1).slice(0, 7);
    case "proximos-7": return dia >= hoy && dia <= sumarDias(hoy, 6);
    case "ultimos-7": return dia <= hoy && dia >= sumarDias(hoy, -6);
    case "ultimos-30": return dia <= hoy && dia >= sumarDias(hoy, -29);
    /* La llamada que está empezando sigue en «desde ahora» una hora. */
    case "proximo": return Date.parse(iso) >= ahora - 3_600_000;
    case "pasado": return Date.parse(iso) < ahora;
  }
}

const lista = (v: ValorCampo | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []);
const vacio = (v: ValorCampo) => (Array.isArray(v) ? v.length === 0 : !v);

export function cumple(f: FilaCrm, c: Condicion, ahora = Date.now()): boolean {
  const v = valorDe(f, c.campo);
  const buscado = lista(c.valor).map(sinTildes);
  const valores = lista(v).map(sinTildes);
  switch (c.op) {
    case "vacio": return vacio(v);
    case "no-vacio": return !vacio(v);
    case "contiene": return !buscado[0] || valores.join(" ").includes(buscado[0]);
    case "no-contiene": return !buscado[0] || !valores.join(" ").includes(buscado[0]);
    case "es": return !buscado[0] || valores.includes(buscado[0]);
    case "no-es": return !buscado[0] || !valores.includes(buscado[0]);
    case "alguno": return buscado.length === 0 || buscado.some((b) => valores.includes(b));
    case "ninguno": return !buscado.some((b) => valores.includes(b));
    case "todos": return buscado.every((b) => valores.includes(b));
    case "periodo": return !c.valor || enPeriodo(String(v), c.valor as Periodo, ahora);
  }
}

/* Una condición a medio armar (sin valor) no filtra: así no se vacía la
   grilla mientras se elige. */
export function completa(c: Condicion): boolean {
  if (c.op === "vacio" || c.op === "no-vacio") return true;
  return lista(c.valor).some((x) => x.trim() !== "");
}

export function pasa(f: FilaCrm, filtros: Condicion[], conjuncion: "y" | "o", ahora = Date.now()): boolean {
  const activas = filtros.filter(completa);
  if (activas.length === 0) return true;
  return conjuncion === "o" ? activas.some((c) => cumple(f, c, ahora)) : activas.every((c) => cumple(f, c, ahora));
}

/* Lo que busca la lupa: en cualquier columna que se vea. */
export function coincideBusqueda(f: FilaCrm, texto: string, claves: ClaveCampo[]): boolean {
  const t = sinTildes(texto.trim());
  if (!t) return true;
  return claves.some((k) => {
    const v = valorDe(f, k);
    const s = k === "llamada" || k === "agendo" ? fechaCrm(String(v)) : lista(v).join(" ");
    return sinTildes(s).includes(t);
  });
}

/* ---------- Orden ---------- */

export interface Orden { campo: ClaveCampo; desc: boolean }

export function ordenar(filas: FilaCrm[], orden: Orden[], a: Ajustes): FilaCrm[] {
  if (orden.length === 0) return filas;
  const posicion = (campo: CampoOpcionesCrm) => new Map(opcionesDe(a, campo).map((o, i) => [o.nombre, i]));
  const pos = Object.fromEntries(CAMPOS_DE_OPCIONES.map((c) => [c, posicion(c)])) as Record<CampoOpcionesCrm, Map<string, number>>;
  return [...filas].sort((x, y) => {
    for (const o of orden) {
      const vx = valorDe(x, o.campo), vy = valorDe(y, o.campo);
      const ex = vacio(vx), ey = vacio(vy);
      /* Lo vacío va siempre al final, se ordene para donde se ordene. */
      if (ex !== ey) return ex ? 1 : -1;
      if (ex) continue;
      let cmp: number;
      const opciones = CAMPO[o.campo]?.opciones;
      if (opciones) {
        const p = pos[opciones];
        cmp = (p.get(String(vx)) ?? 999) - (p.get(String(vy)) ?? 999);
      } else if (o.campo === "mes") {
        cmp = parseInt(String(vx), 10) - parseInt(String(vy), 10);
      } else {
        cmp = lista(vx).join(", ").localeCompare(lista(vy).join(", "), "es", { sensitivity: "base", numeric: true });
      }
      if (cmp !== 0) return o.desc ? -cmp : cmp;
    }
    return 0;
  });
}

/* ---------- Vistas ----------
   Las de la barra del Airtable, armadas con los datos: Todas; cada closer
   con Ayer, Hoy, Semana, Mes y Todas; el setter; y un Lanzamiento por
   webinar. Cada persona puede además crear las suyas. */

export interface VistaCrm {
  id: string;
  nombre: string;
  filtros: Condicion[];
  conjuncion: "y" | "o";
  orden: Orden[];
  ocultos: ClaveCampo[];
  /* El puntito o cuadradito de color que va antes del nombre. */
  marca?: { color: string; forma: "punto" | "cuadrado" };
  /* De quién es («Hoy» de qué closer): va al lado del nombre en la barra. */
  de?: string;
  /* Creada por la persona: se renombra y se borra. */
  propia?: boolean;
}

export interface SeccionVistas {
  id: string;
  titulo?: string;
  marca?: { color: string; forma: "punto" | "cuadrado" };
  vistas: VistaCrm[];
}

const slug = (s: string) => sinTildes(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
let nCond = 0;
export const nuevaCondicion = (c: Omit<Condicion, "id">): Condicion => ({ ...c, id: `c${Date.now().toString(36)}${(nCond++).toString(36)}` });

type CondicionSinId = Omit<Condicion, "id">;

/* Las condiciones de una vista armada llevan ids fijos: la vista se vuelve
   a armar con cada agenda nueva, y el filtro abierto no puede perderlas. */
const vistaBase = (
  v: Omit<VistaCrm, "conjuncion" | "ocultos" | "orden" | "filtros"> & Partial<Omit<VistaCrm, "filtros">> & { filtros: CondicionSinId[] },
): VistaCrm => ({
  conjuncion: "y", ocultos: OCULTOS_POR_DEFECTO, orden: [{ campo: "agendo", desc: true }], ...v,
  filtros: v.filtros.map((c, i) => ({ ...c, id: `${v.id}:${i}` })),
});

/* El color fuerte de cada nombre de la paleta, para los puntitos. */
export const colorMarca = (nombre: string) => PALETA[`${nombre}3` as ColorCrm] ?? PALETA.gris3;

export function vistasDe(
  filas: FilaCrm[],
  e: Pick<EstadoApp, "equipo" | "webinars" | "ajustes">,
  tabla = "booking",
): SeccionVistas[] {
  const ocultos = ocultosDeTabla(tabla);
  const vista = (v: Parameters<typeof vistaBase>[0]) => vistaBase({ ocultos, ...v });
  const secciones: SeccionVistas[] = [
    { id: "general", vistas: [vista({ id: "todas", nombre: "Todas", marca: { color: PALETA.azul3, forma: "punto" }, filtros: [] })] },
  ];

  /* Un closer por sección, con su color. Los períodos van por el día de la
     llamada, en orden de la primera a la última. Tiene sección quien está en
     el equipo o atiende seguido: un anfitrión de prueba con una agenda suelta
     no llena la barra (sus agendas siguen en Todas). */
  const colores = coloresDeCloser(filas, e.equipo);
  for (const closer of closersConSeccion(filas, e.equipo)) {
    const color = colores.get(closer) ?? "gris";
    const marca = { color: colorMarca(color), forma: "punto" as const };
    const base: CondicionSinId[] = [{ campo: "closer", op: "alguno", valor: [closer] }];
    const porDia = (id: string, nombre: string, periodo: Periodo) => vista({
      id: `closer-${slug(closer)}-${id}`, nombre, marca, de: closer,
      filtros: [...base, { campo: "llamada", op: "periodo", valor: periodo }],
      orden: [{ campo: "llamada", desc: false }],
    });
    secciones.push({
      id: `closer-${slug(closer)}`, titulo: closer, marca,
      vistas: [
        porDia("ayer", "Ayer", "ayer"),
        porDia("hoy", "Hoy", "hoy"),
        porDia("semana", "Semana", "semana"),
        porDia("mes", "Mes", "mes"),
        vista({ id: `closer-${slug(closer)}-todas`, nombre: "Todas", marca, de: closer, filtros: base, orden: [{ campo: "llamada", desc: true }] }),
      ],
    });
  }

  /* El setter: lo que agendó él y lo que tiene que perseguir. */
  const estadosPre = opcionesDe(e.ajustes, "estadoPreCall");
  const estados = opcionesDe(e.ajustes, "estadoLlamada");
  const opcion = (xs: OpcionCrm[], patron: RegExp) => xs.find((o) => patron.test(sinTildes(o.nombre)))?.nombre;
  const sinRespuesta = opcion(estadosPre, /sin respuesta/);
  const reagendar = opcion(estadosPre, /reagendar/);
  const inasistio = estados.find((o) => o.auto === "no-show")?.nombre;
  /* Todos los estados que dicen que no vino (Inasistió, Dejó de Contestar…): el follow-up se lleva sobre ellos. */
  const noVinieron = estados.filter((o) => o.llamada === "no-show").map((o) => o.nombre);
  for (const m of e.equipo.filter((x) => x.rol === "setter" && x.activo)) {
    const pila = m.nombre.split(/\s+/)[0];
    const marca = { color: PALETA.amarillo3, forma: "cuadrado" as const };
    const id = `setter-${slug(m.nombre)}`;
    const de = `Setter ${pila}`;
    const vistas = [
      vista({ id: `${id}-agendas`, nombre: "Agendas Setter", marca, de, filtros: [{ campo: "funnel", op: "alguno", valor: ["Setter"] }] }),
    ];
    if (sinRespuesta) vistas.push(vista({ id: `${id}-sin-respuesta`, nombre: "Sin Respuesta", marca, de, filtros: [{ campo: "estadoPreCall", op: "alguno", valor: [sinRespuesta] }], orden: [{ campo: "llamada", desc: false }] }));
    if (reagendar) vistas.push(vista({ id: `${id}-reagendar`, nombre: "Reagendar", marca, de, filtros: [{ campo: "estadoPreCall", op: "alguno", valor: [reagendar] }], orden: [{ campo: "llamada", desc: false }] }));
    /* El pedido de Daniel (06/11): los no-show que todavía nadie recontactó, primero los de más tiempo. */
    if (noVinieron.length) vistas.push(vista({
      id: `${id}-sin-recontactar`, nombre: "No-shows sin recontactar", marca, de,
      /* Los últimos 30 días: lo de antes (las 423 llamadas del Airtable viejo) no es para recontactar. */
      filtros: [
        { campo: "estadoLlamada", op: "alguno", valor: noVinieron }, { campo: "followUp", op: "vacio" },
        { campo: "llamada", op: "periodo", valor: "ultimos-30" },
      ],
      orden: [{ campo: "llamada", desc: false }],
    }));
    if (inasistio) vistas.push(vista({ id: `${id}-no-asistio`, nombre: "No asistió", marca, de, filtros: [{ campo: "estadoLlamada", op: "alguno", valor: [inasistio] }], orden: [{ campo: "llamada", desc: true }] }));
    secciones.push({ id, titulo: de, marca, vistas });
  }

  /* Un lanzamiento por evento (webinar, clase cero, Q&A) que trajo
     agendas, el último primero. Los que sólo tienen día y mes (links
     viejos de un webinar que no está cargado) van al final. */
  /* Cada webinar con su clase cero y su Q&A abajo: van con el día del webinar. */
  const fechaDe = (k: string) => k.split("_")[1] ?? "";
  const eventoDe = (k: string) => EVENTOS.indexOf(k.split("_")[0] as Funnel);
  const lanzamientos = [...new Set(filas.map((f) => f.lanzamiento).filter(Boolean))]
    .sort((a, b) => {
      const fa = fechaDe(a), fb = fechaDe(b);
      const la = fa.length === 10, lb = fb.length === 10;
      if (la !== lb) return la ? -1 : 1;
      return fb.localeCompare(fa) || eventoDe(a) - eventoDe(b) || a.localeCompare(b);
    });
  if (lanzamientos.length > 0) {
    secciones.push({
      id: "lanzamientos", titulo: "Lanzamientos",
      vistas: lanzamientos.map((clave) => vista({
        id: `lanz-${clave}`,
        nombre: nombreLanzamiento(clave),
        filtros: [{ campo: "lanzamiento", op: "alguno", valor: [clave] }],
      })),
    });
  }
  return secciones;
}

/* El texto de un valor para copiar o para el aviso de guardado. */
export function textoDe(f: FilaCrm, clave: ClaveCampo): string {
  const v = valorDe(f, clave);
  if (clave === "llamada" || clave === "agendo") return fechaCrm(String(v));
  return lista(v).join(", ");
}

/* Todos los valores distintos de una columna, para elegir en un filtro. */
export function valoresDe(filas: FilaCrm[], clave: ClaveCampo): string[] {
  const vistos = new Set<string>();
  for (const f of filas) for (const x of lista(valorDe(f, clave))) if (x) vistos.add(x);
  return [...vistos].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
}
