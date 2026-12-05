import { claveEmail } from "./contactos";
import { personaDeVenta, etapaInicialDeServicio, planDeVenta } from "./alumnos";
import { diaAInstante, diaDeNegocio } from "./dia-negocio";
import { leerFecha } from "./registros-webinar";
import { lunesDe, lunesDelDia } from "./reportes";
import { sinTildes } from "./crm";
import { leerDiaCv, leerLinkCv, leerTelefonoCv, revisionCvNormal } from "./revision-cv";
import {
  aNumero, ENTRE, estadosDeResell, listasCs, programasDeTexto, resellNormal, seguimientoCompleto, sumarMeses, testimonioNormal, valorDeLista, CONTRATOS,
} from "./clientes-cs";
import { configSeguimiento, terminoElServicio } from "./seguimiento";
import type { Alumno, EstadoApp, ID, Lead, Reporte, Resell, RevisionCv, SeguimientoAlumno, Testimonio, Venta } from "./types";

/* ==================================================================
   Importar el Airtable de Customer Success.

   Lili lleva hoy tres tablas en su Airtable (Clientes, Testimonios y Agenda
   de resells) y los reportes semanales de los alumnos. Se bajan como CSV o
   Excel y esto las pasa a la app: detecta de qué tabla es cada hoja por sus
   encabezados, adivina qué columna es cada dato (se puede corregir), y arma
   el plan —qué entra, qué ya estaba, qué se descarta y por qué— antes de
   escribir nada.

   Reimportar el mismo archivo no duplica: cada fila cae siempre en el mismo
   id (el alumno por su mail, su N.º o su nombre; el testimonio, el resell y
   el reporte por lo que los identifica). Por defecto sólo completa lo que
   está vacío en la app y no pisa lo que el equipo ya cargó; se puede elegir
   que el archivo mande.

   Todo acá es puro (sin React ni base) para poder probarlo.
   ================================================================== */

export type TipoTablaCs = "clientes" | "testimonios" | "resells" | "reportes" | "cvs";

export const NOMBRE_TABLA_CS: Record<TipoTablaCs, string> = {
  clientes: "Clientes", testimonios: "Testimonios", resells: "Agenda de resells", reportes: "Reportes semanales", cvs: "Revisión de CVs",
};

export interface CampoCs { campo: string; titulo: string; alias: string[]; ayuda?: string }

const c = (campo: string, titulo: string, alias: string[], ayuda?: string): CampoCs => ({ campo, titulo, alias, ayuda });

export const CAMPOS_CLIENTES: CampoCs[] = [
  c("numero", "N.º de alumno", ["n de alumno", "numero de alumno", "nro de alumno", "nro alumno", "numero alumno", "id alumno", "n alumno", "numero"]),
  c("nombre", "Nombre y apellido", ["nombre y apellido", "nombre completo", "apellido y nombre", "alumno", "nombre", "name"], "Obligatorio."),
  c("inicio", "Fecha de inicio", ["fecha de inicio", "fecha inicio", "fecha de ingreso", "inicio", "start date"]),
  c("egreso", "Fecha de egreso", ["fecha de egreso", "fecha egreso", "egreso", "fecha de fin", "fin"]),
  c("edad", "Edad", ["edad", "age"]),
  c("stack", "Stack", ["stack"]),
  c("telefono", "Teléfono", ["telefono", "celular", "whatsapp", "phone", "movil", "numero de telefono"]),
  c("dni", "DNI", ["dni", "dni - idmex", "dni idmex", "documento", "documento de identidad"]),
  c("domicilio", "Domicilio", ["domicilio", "direccion", "address"]),
  c("email", "Mail", ["mail", "email", "email cliente", "e-mail", "correo", "correo electronico"], "Con el mail se reconoce al alumno que ya está en la app."),
  c("programa", "Programa", ["programa", "programas", "servicio"]),
  c("plan", "Plan de pago", ["plan de pago", "plan pago", "forma de pago", "plan"]),
  c("duracion", "Duración", ["duracion", "duracion meses", "meses"]),
  c("mentor", "Sesión con el mentor", ["sesion con el mentor", "sesiones con el mentor", "sesion con mentor", "sesiones con mentor", "mentor"]),
  c("comentarios", "Comentarios", ["comentarios", "comentario", "notas", "observaciones"]),
  c("contactoInicial", "Contacto inicial", ["contacto inicial", "primer contacto", "onboarding"]),
  c("contactoSemana", "Contacto semana", ["contacto semana", "contacto de la semana", "contacto 1 semana", "contacto semanal"]),
  c("acceso", "Acceso", ["acceso", "tipo de acceso"]),
  c("followUp", "Follow-up", ["follow up", "follow-up", "followup", "seguimiento"]),
  c("reporte", "Reporte semanal", ["reporte semanal", "reporte", "reportes"]),
  c("ultimoContacto", "Último contacto", ["ultimo contacto", "ultima comunicacion", "ultimo contacto fecha"]),
  c("garantia", "Garantía", ["garantia"]),
  c("wpp", "Acceso WhatsApp", ["acceso whatsapp", "acceso wpp", "acceso a wpp", "acceso a whatsapp", "grupo whatsapp", "whatsapp acceso"]),
  c("zoom", "Acceso Zoom", ["acceso zoom", "invitacion zoom", "zoom"]),
  c("wibo", "Acceso Wibo", ["acceso wibo", "habilitar wisboo", "habilitar wibo", "wisboo", "wibo"]),
  c("contrato", "Contrato firmado", ["contrato firmado", "contrato"]),
  c("pais", "País", ["pais", "country"]),
  c("closer", "Closer", ["closer", "vendedor", "cerrado por"]),
  c("estadoContrato", "Estado del contrato", ["estado del contrato", "estado de contrato", "estado contrato"]),
  c("cv", "CV", ["cv corregido", "estado del cv", "estado cv", "cv", "curriculum"]),
  c("linkedin", "LinkedIn", ["linkedin corregido", "estado de linkedin", "estado linkedin", "linkedin"]),
  c("responsableCv", "Responsable del CV y LinkedIn", ["responsable del cv y linkedin", "responsable cv", "responsable"]),
];

export const CAMPOS_TESTIMONIOS: CampoCs[] = [
  c("alumno", "Alumno", ["alumno", "nombre y apellido", "nombre completo", "nombre"], "Obligatorio: con el mail, el teléfono o el nombre se busca al alumno."),
  c("email", "Mail", ["mail", "email", "e-mail", "correo"]),
  c("edad", "Edad", ["edad"]),
  c("inicio", "Fecha de inicio", ["fecha de inicio", "fecha inicio", "inicio"]),
  c("telefono", "Teléfono", ["telefono", "celular", "whatsapp"]),
  c("followUp", "Follow-up", ["follow up", "follow-up", "followup"]),
  c("fechaGrabacion", "Fecha de grabación", ["fecha de grabacion", "fecha grabacion", "grabacion", "fecha"]),
  c("conQuien", "Con quién grabó", ["con quien grabo", "quien grabo?", "quien grabo", "con quien", "grabo con", "entrevistador"]),
  c("resell", "Resell", ["resell"]),
  c("estadoVideo", "Estado del video", ["estado del video", "estado video", "video", "estado"]),
  c("link", "Link del video", ["link del video", "link video", "video de testimonio", "link", "url"]),
  c("tecnologias", "Tecnologías", ["tecnologias", "tecnologia"]),
  c("stack", "Stack", ["stack"]),
  c("situacionPrevia", "Situación previa", ["situacion previa", "situcion previa", "antes"]),
  c("situacionActual", "Situación actual", ["situacion actual", "ahora"]),
  c("notas", "Notas", ["notas", "comentarios", "observaciones"]),
  c("pais", "País", ["pais"]),
];

export const CAMPOS_RESELLS: CampoCs[] = [
  c("fechaHora", "Fecha y hora de agenda", ["fecha y hora de agenda", "fecha y hora", "fecha de agenda", "agenda", "fecha"], "Obligatoria."),
  c("nombre", "Nombre completo", ["nombre completo", "nombre y apellido", "nombre", "alumno"]),
  c("email", "Mail", ["mail", "email", "e-mail", "correo"]),
  c("telefono", "Teléfono", ["telefono", "celular", "whatsapp"]),
  c("closer", "Closer", ["closer", "anfitrion", "host"]),
  c("estado", "Estado", ["estado"]),
  c("cash", "Cash Collect", ["cash collect", "cash collected", "cash", "monto cobrado", "cobrado"]),
  c("caso", "Caso de éxito", ["caso de exito", "caso exito", "caso"]),
  c("notas", "Notas", ["notas", "comentarios", "observaciones"]),
];

export const CAMPOS_REPORTES: CampoCs[] = [
  c("email", "Mail", ["mail", "email", "e-mail", "correo"]),
  c("alumno", "Alumno", ["alumno", "nombre y apellido", "nombre completo", "nombre"]),
  c("semana", "Semana", ["semana", "semana del", "fecha", "fecha del reporte", "created time", "marca temporal", "timestamp"], "Obligatoria: el día de la semana que se reporta."),
  c("horas", "Horas de estudio", ["horas de estudio", "horas estudiadas", "horas"]),
  c("entrevistas", "Entrevistas", ["entrevistas"]),
  c("postulaciones", "Postulaciones", ["postulaciones", "aplicaciones"]),
  c("bloqueo", "Bloqueo", ["bloqueo", "bloqueos", "comentarios", "notas"]),
];

/* La base de Notion de Aldana, «REVISION DE CVS»: nombre, CV recibido, corrección 1 y 2, estado, fecha de inicio, link de corrección, Loom, notas (donde está el teléfono) y mensajes. */
export const CAMPOS_CVS: CampoCs[] = [
  c("nombre", "Nombre", ["nombre", "nombre y apellido", "nombre completo", "alumno"], "Obligatorio."),
  c("cvRecibido", "CV recibido", ["cv recibido", "recibido"]),
  c("correccion1", "Corrección 1 enviada", ["correccion 1 enviada", "correccion 1", "1 correccion", "primera correccion"]),
  c("correccion2", "Corrección 2 enviada", ["correccion 2 enviada", "correccion 2", "2 correccion", "segunda correccion"]),
  c("estado", "Estado", ["estado", "etapa"]),
  c("inicio", "Fecha de inicio", ["fecha de inicio", "fecha inicio", "inicio"], "Acepta «24 de abril de 2026» y día/mes/año."),
  c("linkCorreccion", "Documento de corrección", ["link correccion", "link de correccion", "documento de correccion", "doc de correccion", "link del documento"]),
  c("linkLoom", "Loom de Yari", ["link loom", "link de loom", "loom de yari", "loom"]),
  c("linkCv", "CV (Drive)", ["link cv", "link del cv", "link de cv", "cv drive", "curriculum drive"]),
  c("linkLinkedin", "LinkedIn", ["link linkedin", "link de linkedin", "perfil de linkedin", "linkedin"]),
  c("telefono", "Teléfono", ["numero de telefono", "telefono", "celular", "whatsapp", "phone"], "Si no hay columna, se busca en «Notas»: en su Notion está ahí."),
  c("notas", "Notas", ["notas", "nota", "comentarios", "observaciones"]),
  c("mensajes", "Mensajes", ["mensajes", "mensaje", "avisos"]),
];

export const CAMPOS_DE: Record<TipoTablaCs, CampoCs[]> = {
  clientes: CAMPOS_CLIENTES, testimonios: CAMPOS_TESTIMONIOS, resells: CAMPOS_RESELLS, reportes: CAMPOS_REPORTES, cvs: CAMPOS_CVS,
};

/* ---------- Encabezados ---------- */

const sinAcentos = (s: string) => sinTildes(s).replace(/[^a-z0-9_ ]+/g, " ").replace(/\s+/g, " ").trim();

export type MapeoCs = Record<string, number | undefined>;

/** Qué columna de la hoja es cada dato, por el nombre del encabezado: primero los nombres exactos, después los que contienen el alias. */
export function adivinarMapeoCs(campos: readonly CampoCs[], encabezados: readonly string[]): MapeoCs {
  const heads = encabezados.map(sinAcentos);
  const usadas = new Set<number>();
  const mapeo: MapeoCs = {};
  for (const exacto of [true, false]) {
    for (const { campo, alias } of campos) {
      if (mapeo[campo] !== undefined) continue;
      for (const a of alias.map(sinAcentos)) {
        const i = heads.findIndex((h, j) => !usadas.has(j) && h !== "" && (exacto ? h === a : h.includes(a) && a.length >= 6));
        if (i >= 0) { mapeo[campo] = i; usadas.add(i); break; }
      }
    }
  }
  return mapeo;
}

/** De qué tabla de Customer Success es una hoja, por sus encabezados (y por su nombre si empata). */
export function detectarTipo(encabezados: readonly string[], nombre = ""): { tipo: TipoTablaCs | null; puntos: Record<TipoTablaCs, number> } {
  const puntos = { clientes: 0, testimonios: 0, resells: 0, reportes: 0, cvs: 0 } as Record<TipoTablaCs, number>;
  for (const t of Object.keys(CAMPOS_DE) as TipoTablaCs[]) {
    puntos[t] = Object.values(adivinarMapeoCs(CAMPOS_DE[t], encabezados)).filter((v) => v !== undefined).length;
  }
  /* El nombre de la hoja desempata: «Testimonios», «Agenda de resells», «Clientes», «Results»/«Reportes». */
  const n = sinAcentos(nombre);
  if (/testimon/.test(n)) puntos.testimonios += 2;
  if (/resell/.test(n)) puntos.resells += 2;
  if (/cliente|alumno/.test(n)) puntos.clientes += 2;
  if (/report|result/.test(n)) puntos.reportes += 2;
  if (/\bcvs?\b|curricul|revision/.test(n)) puntos.cvs += 2;
  const orden = (Object.keys(puntos) as TipoTablaCs[]).sort((a, b) => puntos[b] - puntos[a]);
  const mejor = orden[0];
  return { tipo: puntos[mejor] >= 3 && puntos[mejor] > puntos[orden[1]] ? mejor : null, puntos };
}

/** Los encabezados de una hoja: la primera fila con al menos tres celdas con texto (Airtable y Excel a veces dejan renglones arriba). */
export function filaDeEncabezados(filas: readonly (readonly string[])[]): number {
  const i = filas.findIndex((f) => f.filter((x) => x.trim()).length >= 3);
  return i < 0 ? 0 : i;
}

/* ---------- Valores ---------- */

/** Dos objetos con lo mismo, sin importar el orden de las claves. */
const mismoObjeto = (a: object, b: object): boolean => {
  const orden = (o: object) => JSON.stringify(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)));
  return orden(a) === orden(b);
};

const hashCorto = (s: string): string => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

const SI_TEXTO = /^(si|s|yes|y|true|verdadero|checked|marcado|tildado|1|x|ok|tiene|con acceso|firmado|corregido|hecho|listo|completo|completado|activo)$/;
const NO_TEXTO = /^(no|n|false|falso|unchecked|0|pendiente|sin acceso|falta|sin firmar|incompleto)$/;

/** «Sí», «x», «Tiene»… como verdadero; vacío, «No», «Pendiente»… como falso. null si no se entiende. */
export function leerSiNo(texto: string): boolean | null {
  const t = sinAcentos(texto);
  if (!t) return false;
  if (SI_TEXTO.test(t)) return true;
  if (NO_TEXTO.test(t)) return false;
  return null;
}

/** «Caso de Éxito» / «No es Caso de Éxito» (las dos opciones del Airtable de resells), además de sí y no. null si es otro texto
    (un link al caso, por ejemplo: el importador lo toma como caso y lo deja en las notas).
    Antes «No es Caso de Éxito» no se entendía y, por traer texto, quedaba como SÍ: 56 de 79 resells del 10/10 (21/10). */
export function leerCasoDeExito(texto: string): boolean | null {
  const t = sinAcentos(texto);
  if (!t) return false;
  const siNo = leerSiNo(texto);
  if (siNo !== null) return siNo;
  if (/^(no|sin)\b/.test(t)) return false;
  if (/^(es )?caso( de)? exito$/.test(t)) return true;
  return null;
}

/** El orden de las fechas de una tabla: «dm» (día/mes, la planilla argentina) o «md» (mes/día, como exporta el Airtable:
    «10/19/2026»). Se mira el archivo entero: si alguna fecha con barras tiene el SEGUNDO número mayor a 12 y ninguna el primero, es
    mes/día; ante la duda (todo hasta 12, o mezcla), día/mes, como siempre. Antes se leía todo como día/mes y el CSV del Airtable
    perdía 493 de 752 fechas de ingreso y daba vuelta las otras (21/10). */
export type OrdenFechas = "dm" | "md";
const FECHA_CON_BARRAS = /^\s*(\d{1,2})([/.-])(\d{1,2})\2(\d{2,4})\b/;
export function ordenDeFechas(filas: readonly (readonly string[])[]): OrdenFechas {
  let dm = 0, md = 0;
  for (const fila of filas) for (const celda of fila) {
    const m = FECHA_CON_BARRAS.exec(celda);
    if (!m) continue;
    if (+m[1] > 12) dm++;
    else if (+m[3] > 12) md++;
  }
  return md > 0 && dm === 0 ? "md" : "dm";
}

/** Una fecha de la tabla leída en su orden: con «md», «10/19/2026» es el 19 de octubre. */
export function leerFechaEn(orden: OrdenFechas, texto: string | null | undefined, anio?: number): string | undefined {
  const t = (texto ?? "").trim();
  const m = orden === "md" ? FECHA_CON_BARRAS.exec(t) : null;
  return leerFecha(m ? `${m[3]}/${m[1]}/${m[4]}${t.slice(m[0].length)}` : t, anio);
}

/** «Contacto Inicial» y «Contacto 1 semana» del Airtable son CASILLAS («checked»): dicen que se hizo, no cuándo, y la app guarda
    una fecha. Con una fecha escrita, vale ésa; con la casilla marcada, el día de ingreso más `dias` (0 el inicial, 7 el de la
    semana), sin pasar de hoy. Sin ingreso conocido o sin marcar: null (no se inventa). Antes la casilla se perdía al importar:
    leerFecha("checked") no es una fecha (Juan Cruz, 21/10). */
export function fechaDeContacto(texto: string, inicio: string, dias: number, hoy: string, orden: OrdenFechas = "dm"): string | null {
  const fecha = leerFechaEn(orden, texto);
  if (fecha) return fecha;
  if (!texto || leerSiNo(texto) !== true || !/^\d{4}-\d{2}-\d{2}$/.test(inicio)) return null;
  const [a, m, d] = inicio.split("-").map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
  return dia > hoy ? hoy : dia;
}

/** Un monto escrito de cualquier forma: «US$ 1.200,50», «$1,200.50», «1200». */
export function leerMontoCs(texto: string): number | null {
  let t = texto.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(t)) return null;
  const punto = t.lastIndexOf("."), coma = t.lastIndexOf(",");
  if (punto >= 0 && coma >= 0) {
    t = punto > coma ? t.replace(/,/g, "") : t.replace(/\./g, "").replace(",", ".");
  } else if (coma >= 0 || punto >= 0) {
    const sep = coma >= 0 ? "," : ".";
    const partes = t.split(sep);
    const ultima = partes[partes.length - 1];
    /* «1.200» o «1,200,000»: miles; «1,5» o «12.50»: decimales. */
    t = partes.length > 2 || (ultima.length === 3 && partes[0].replace("-", "").length <= 3 && partes[0] !== "0")
      ? partes.join("") : `${partes.slice(0, -1).join("")}.${ultima}`;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Una fecha con hora, de un Airtable (ISO con zona) o de un Excel («12/9/2026 15:30»): el instante, tomando la hora de Argentina si no dice otra. */
export function leerFechaHora(texto: string, anio = new Date().getFullYear(), orden: OrdenFechas = "dm"): string | null {
  const t = texto.trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t)) {
    const d = new Date(t.includes("Z") || /[+-]\d{2}:?\d{2}$/.test(t) ? t : `${t}-03:00`);
    return Number.isNaN(+d) ? null : d.toISOString();
  }
  const dia = leerFechaEn(orden, t, anio);
  if (!dia) return null;
  const hm = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/i.exec(t);
  let h = hm ? Number(hm[1]) : 12;
  const m = hm ? Number(hm[2]) : 0;
  const ampm = hm?.[3]?.toLowerCase().replace(/[^ap]/g, "");
  if (ampm === "p" && h < 12) h += 12;
  if (ampm === "a" && h === 12) h = 0;
  if (h > 23 || m > 59) return null;
  const d = new Date(`${dia}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00-03:00`);
  return Number.isNaN(+d) ? null : d.toISOString();
}

const digitos = (s: string) => s.replace(/\D/g, "");
/** Para comparar teléfonos: los últimos 9 dígitos (sin país ni el 9 de los celulares de Argentina). */
const claveTelefono = (s: string) => { const d = digitos(s); return d.length >= 8 ? d.slice(-9) : ""; };

/* ---------- Lo que entra ---------- */

export interface TablaImport {
  nombre: string;
  tipo: TipoTablaCs;
  /* Los encabezados y las filas de datos, tal cual vinieron. */
  encabezados: string[];
  filas: string[][];
  mapeo: MapeoCs;
}

export interface OpcionesImport {
  /* «completar»: sólo lo que está vacío en la app. «pisar»: lo del archivo manda. */
  modo: "completar" | "pisar";
  /* Un testimonio, un reporte o una agenda de un alumno que no está: crear al alumno (egresado) en vez de descartarlo. */
  crearFaltantes: boolean;
  hoy: string;
  /* Cuándo se importa (para las marcas de actualización). */
  ahora: string;
  quien: string;
}

export interface Descartada { tabla: TipoTablaCs; fila: number; motivo: string }

export interface PlanImportCs {
  porTabla: Record<TipoTablaCs, { filas: number; nuevas: number; actualizadas: number; iguales: number; descartadas: number }>;
  alumnos: Alumno[];
  seguimientos: SeguimientoAlumno[];
  testimonios: Testimonio[];
  resells: Resell[];
  reportes: Reporte[];
  revisionesCv: RevisionCv[];
  /* Cosas a mirar que no impiden importar (un N.º repetido, un alumno elegido por el nombre). */
  avisos: string[];
  descartadas: Descartada[];
  /* Alumnos que se crearon sólo porque otra tabla los nombra. */
  alumnosCreadosPorOtraTabla: number;
}

const vacio = () => ({ filas: 0, nuevas: 0, actualizadas: 0, iguales: 0, descartadas: 0 });

/** Un valor de una fila según el mapeo, sin espacios. */
function valorDe(fila: readonly string[], mapeo: MapeoCs, campo: string): string {
  const i = mapeo[campo];
  return i === undefined ? "" : (fila[i] ?? "").trim();
}

export function planificarImportacionCs(e: EstadoApp, tablas: readonly TablaImport[], op: OpcionesImport): PlanImportCs {
  const cfg = configSeguimiento(e.ajustes.seguimiento);
  const listas = listasCs(e.ajustes.seguimiento);
  const plan: PlanImportCs = {
    porTabla: { clientes: vacio(), testimonios: vacio(), resells: vacio(), reportes: vacio(), cvs: vacio() },
    alumnos: [], seguimientos: [], testimonios: [], resells: [], reportes: [], revisionesCv: [], avisos: [], descartadas: [], alumnosCreadosPorOtraTabla: 0,
  };
  const descartar = (tabla: TipoTablaCs, fila: number, motivo: string) => {
    plan.descartadas.push({ tabla, fila, motivo });
    plan.porTabla[tabla].descartadas++;
  };

  /* Lo que ya hay y lo que va entrando, por si el archivo repite a alguien o una tabla nombra a quien otra trajo. */
  const alumnos = new Map<ID, Alumno>(e.alumnos.map((a) => [a.id, a]));
  const segs = new Map<ID, SeguimientoAlumno>((e.seguimientos ?? []).map((s) => [s.alumnoId, seguimientoCompleto(s, cfg)]));
  const nuevosAlumnos = new Set<ID>();
  const tocados = new Set<ID>();
  const tocadosSeg = new Set<ID>();
  const porMail = new Map<string, ID>();
  const porTelefono = new Map<string, ID[]>();
  const porNombre = new Map<string, ID[]>();
  const numeros = new Map<number, ID>();
  const indexar = (a: Alumno, s?: SeguimientoAlumno) => {
    const k = claveEmail(a.email);
    if (k && !porMail.has(k)) porMail.set(k, a.id);
    const n = sinAcentos(a.nombre);
    if (n) porNombre.set(n, [...(porNombre.get(n) ?? []).filter((x) => x !== a.id), a.id]);
    const t = claveTelefono(s?.telefono ?? "");
    if (t) porTelefono.set(t, [...(porTelefono.get(t) ?? []).filter((x) => x !== a.id), a.id]);
    if (s?.numero != null) numeros.set(s.numero, a.id);
  };
  for (const a of e.alumnos) indexar(a, segs.get(a.id));
  /* El teléfono de la persona también sirve para reconocerla. */
  const telDeContacto = new Map<string, string>();
  for (const ct of e.contactos) if (claveEmail(ct.email) && ct.telefono) telDeContacto.set(claveEmail(ct.email), ct.telefono);
  for (const a of e.alumnos) {
    const t = claveTelefono(telDeContacto.get(claveEmail(a.email)) ?? "");
    if (t) porTelefono.set(t, [...(porTelefono.get(t) ?? []).filter((x) => x !== a.id), a.id]);
  }
  let proximoNumero = Math.max(0, ...[...numeros.keys()]) + 1;

  /* La persona de cada alumno en la app: sus leads se buscan por mail y, si el mail no está o no aparece, por teléfono (sólo si ese
     teléfono es de una sola persona). De los leads salen sus ventas. */
  const palabras = (n: string) => new Set(sinAcentos(n).split(" ").filter((x) => x.length > 2));
  const leadsDe = (email: string, telefono: string, nombre: string): Lead[] => {
    const k = claveEmail(email);
    const porMailLeads = k ? e.leads.filter((l) => claveEmail(l.email) === k) : [];
    if (porMailLeads.length) return porMailLeads;
    const t = claveTelefono(telefono);
    if (!t) return [];
    /* Un teléfono lo pueden compartir dos personas (una familia, una pareja): además del teléfono tiene que coincidir una palabra del nombre. */
    const mias = palabras(nombre);
    const porTel = e.leads.filter((l) => claveTelefono(l.telefono ?? "") === t && [...palabras(l.nombre)].some((x) => mias.has(x)));
    return new Set(porTel.map((l) => claveEmail(l.email) || l.id)).size === 1 ? porTel : [];
  };
  const emailDeVenta = new Map<ID, string>(e.ventas.map((vt) => [vt.id, claveEmail(personaDeVenta(e, vt).email)]));
  /* La venta que le corresponde a una persona: activa, que no sea de otro alumno, por su mail o por su lead. Si compró más de una,
     la del programa que cursa (IA → Upgrade AI, Downsell → Downsell, lo demás → Mentoría) y, a igualdad, la más reciente. */
  const ventaPara = (email: string, telefono: string, nombre: string, programas: readonly string[]): Venta | undefined => {
    const k = claveEmail(email);
    const leadIds = new Set(leadsDe(email, telefono, nombre).map((l) => l.id));
    const tomadas = new Set<ID>();
    for (const x of alumnos.values()) if (x.ventaId) tomadas.add(x.ventaId);
    const candidatas = e.ventas.filter((vt) => vt.estado === "activa" && !tomadas.has(vt.id)
      && ((k !== "" && emailDeVenta.get(vt.id) === k) || (vt.contactoId !== undefined && leadIds.has(vt.contactoId))));
    if (candidatas.length < 2) return candidatas[0];
    const cursa = sinAcentos(programas.join(" "));
    const quiere = /\bia\b|\bai\b/.test(cursa) ? /\bai\b|upgrade/ : /downsell/.test(cursa) ? /downsell/ : /mentoria/;
    const puntos = (vt: Venta) => (quiere.test(sinAcentos(planDeVenta(e, vt))) ? 0 : 1);
    return [...candidatas].sort((x, y) => puntos(x) - puntos(y) || +new Date(y.fecha) - +new Date(x.fecha))[0];
  };

  const guardarAlumno = (a: Alumno, nuevo: boolean) => {
    alumnos.set(a.id, a);
    tocados.add(a.id);
    if (nuevo) nuevosAlumnos.add(a.id);
  };
  const guardarSeg = (s: SeguimientoAlumno) => { segs.set(s.alumnoId, s); tocadosSeg.add(s.alumnoId); };

  /* ¿De qué alumno es esta fila? Por mail; si no, por N.º o por teléfono (si la fila no trae mail o el nombre es el mismo); y sólo si
     nada de eso hay, por un nombre que sea de uno solo. */
  function buscarAlumno(d: { email: string; numero: number | null; telefono: string; nombre: string }): { id?: ID; por?: string; ambiguo?: boolean; mailDistinto?: boolean } {
    const k = claveEmail(d.email);
    if (k && porMail.has(k)) return { id: porMail.get(k), por: "mail" };
    const mismoNombre = (id: ID) => sinAcentos(alumnos.get(id)?.nombre ?? "") === sinAcentos(d.nombre);
    if (d.numero !== null && numeros.has(d.numero)) {
      const id = numeros.get(d.numero)!;
      if (!k || mismoNombre(id)) return { id, por: "N.º", mailDistinto: Boolean(k) };
    }
    const t = claveTelefono(d.telefono);
    if (t && (porTelefono.get(t)?.length ?? 0) === 1) {
      const id = porTelefono.get(t)![0];
      if (!k || mismoNombre(id)) return { id, por: "teléfono", mailDistinto: Boolean(k) };
    }
    if (!k) {
      const n = sinAcentos(d.nombre);
      const ids = n ? porNombre.get(n) ?? [] : [];
      if (ids.length === 1) return { id: ids[0], por: "nombre" };
      if (ids.length > 1) return { ambiguo: true };
    }
    return {};
  }

  /* El alumno que falta, creado con lo poco que se sabe (egresado: viene de un testimonio, un reporte o una agenda). */
  function crearAlumno(d: { nombre: string; email: string; telefono: string; pais: string; inicio: string; numero?: number | null }, estado: Alumno["estado"], clave: string): Alumno {
    const k = claveEmail(d.email);
    const lead = leadsDe(d.email, d.telefono, d.nombre)[0];
    const id = `alu_cs_${hashCorto(k || clave || sinAcentos(d.nombre))}`;
    const a: Alumno = {
      id, nombre: d.nombre, email: d.email, pais: d.pais || undefined, cohorte: "", plan: "", cuotaMensual: 0, moneda: "USD",
      estado, inicio: diaAInstante(d.inicio || op.hoy), progreso: 0,
      /* Sólo el id de un lead: `alumnos.leadId` tiene clave foránea a `leads`, y el id de un contacto sin lead la rompería. */
      leadId: lead?.id, notas: "", creadoEn: op.ahora, extra: {},
      etapaServicioId: etapaInicialDeServicio(e),
    };
    guardarAlumno(a, true);
    const s = seguimientoCompleto({ alumnoId: id, telefono: d.telefono }, cfg);
    guardarSeg(s);
    indexar(a, s);
    return a;
  }

  const segDe = (id: ID) => segs.get(id) ?? seguimientoCompleto({ alumnoId: id }, cfg);

  /* ---------- Clientes ---------- */
  /* Cada tabla con el orden de fechas que trae (el Airtable, mes/día): se avisa cuando no es el de siempre. */
  const ordenDe = (t: TablaImport): OrdenFechas => {
    const orden = ordenDeFechas(t.filas);
    if (orden === "md") plan.avisos.push(`«${t.nombre}»: las fechas vienen como mes/día/año (así exporta el Airtable) y se leyeron así.`);
    return orden;
  };

  for (const t of tablas.filter((x) => x.tipo === "clientes")) {
    const orden = ordenDe(t);
    t.filas.forEach((fila, i) => {
      const n = i + 2;
      const v = (campo: string) => valorDe(fila, t.mapeo, campo);
      const fecha = (campo: string) => leerFechaEn(orden, v(campo));
      if (fila.every((x) => !x.trim())) return;
      plan.porTabla.clientes.filas++;
      const nombre = v("nombre");
      if (!nombre) return descartar("clientes", n, "No tiene nombre.");
      let email = v("email");
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { plan.avisos.push(`Clientes, fila ${n}: «${email}» no parece un mail; se ignoró.`); email = ""; }
      const numArchivo = aNumero(v("numero"));
      const numero = numArchivo !== null && Number.isInteger(numArchivo) && numArchivo >= 1 ? numArchivo : null;
      const telefono = v("telefono");

      const hallado = buscarAlumno({ email, numero, telefono, nombre });
      if (hallado.ambiguo) return descartar("clientes", n, `Hay más de un alumno que se llama «${nombre}» y la fila no trae mail: no se sabe cuál es.`);
      if (hallado.por === "nombre") plan.avisos.push(`Clientes, fila ${n}: «${nombre}» se tomó por su nombre (la fila no trae mail): revisalo.`);
      if (hallado.por === "N.º") plan.avisos.push(`Clientes, fila ${n}: «${nombre}» se tomó por su N.º ${numero}${hallado.mailDistinto ? ": el mail del archivo no es el que tiene en la app" : " (la fila no trae mail)"}.`);

      /* Lo que dice la fila. */
      const inicio = fecha("inicio") ?? "";
      const egresoTxt = fecha("egreso") ?? null;
      const programasTxt = v("programa");
      const programas = programasTxt
        ? [...new Set(programasTxt.split(/[,;+/\n]| y /i).map((x) => x.trim()).filter(Boolean)
          .map((x) => { const l = valorDeLista(x, listas.programas); return listas.programas.includes(l) ? l : programasDeTexto(x, listas.programas)[0] ?? l; }))]
        : [];
      const numOk = (campo: string, [min, max]: readonly [number, number]): number | null => {
        const m = /-?\d+([.,]\d+)?/.exec(v(campo));
        const x = m ? aNumero(m[0]) : null;
        if (x !== null && Number.isInteger(x) && x >= min && x <= max) return x;
        if (v(campo)) plan.avisos.push(`Clientes, fila ${n}: «${v(campo)}» no sirve como ${campo === "edad" ? "edad" : campo === "duracion" ? "duración" : "sesiones con el mentor"}; se ignoró.`);
        return null;
      };
      /* Lo que dice la fila, campo por campo: sólo entra lo que se entiende. */
      const campos: Partial<SeguimientoAlumno> = {};
      /* Lo que se dedujo y no se leyó (la fecha de una casilla de contacto): llena lo vacío, pero no pisa una fecha que ya tiene. */
      const deducidos = new Set<keyof SeguimientoAlumno>();
      const poner = <K extends keyof SeguimientoAlumno>(k: K, x: SeguimientoAlumno[K] | null | undefined) => {
        if (x !== null && x !== undefined) campos[k] = x;
      };
      const texto = (campo: string) => v(campo) || undefined;
      poner("numero", numero);
      poner("telefono", texto("telefono"));
      if (v("edad")) poner("edad", numOk("edad", ENTRE.edad));
      if (v("stack")) poner("stack", valorDeLista(v("stack"), listas.stacks));
      poner("dni", texto("dni"));
      poner("domicilio", texto("domicilio"));
      if (programas.length) poner("programas", programas);
      poner("planDePago", texto("plan"));
      if (v("duracion")) poner("duracionMeses", numOk("duracion", ENTRE.duracion));
      poner("fechaEgreso", egresoTxt);
      /* El fin del Airtable vale para el inicio del Airtable: si en la app el alumno ya renovó, no pisa el ciclo nuevo (24/11). */
      if (egresoTxt && inicio) poner("egresoDelInicio", inicio);
      if (v("mentor")) poner("sesionesMentor", numOk("mentor", [0, 10]));
      poner("notas", texto("comentarios"));
      for (const [k, dias] of [["contactoInicial", 0], ["contactoSemana", 7]] as const) {
        if (v(k) && !fecha(k)) deducidos.add(k);
        poner(k, fechaDeContacto(v(k), inicio, dias, op.hoy, orden));
      }
      poner("ultimoContacto", fecha("ultimoContacto"));
      if (v("acceso")) poner("acceso", valorDeLista(v("acceso"), listas.accesos));
      if (v("followUp")) poner("followUp", valorDeLista(v("followUp"), listas.followUps));
      if (v("garantia")) poner("garantia", valorDeLista(v("garantia"), listas.garantias));
      const siNoDe = (campo: string): boolean | null => {
        if (!v(campo)) return null;
        const x = leerSiNo(v(campo));
        if (x === null) plan.avisos.push(`Clientes, fila ${n}: «${v(campo)}» no se entendió como sí o no (${campo}); se ignoró.`);
        return x;
      };
      poner("accesoWhatsapp", siNoDe("wpp"));
      poner("accesoZoom", siNoDe("zoom"));
      poner("accesoWibo", siNoDe("wibo"));
      if (v("contrato")) {
        const ct = sinAcentos(v("contrato"));
        poner("contratoFirmado", /firmad/.test(ct) || SI_TEXTO.test(ct) ? "Firmado" : /pendiente|falta|sin firmar/.test(ct) || NO_TEXTO.test(ct) ? "Pendiente" : valorDeLista(v("contrato"), CONTRATOS));
      }
      if (v("estadoContrato")) poner("estadoContrato", valorDeLista(v("estadoContrato"), listas.estadosContrato));
      poner("cvCorregido", siNoDe("cv"));
      poner("linkedinCorregido", siNoDe("linkedin"));
      poner("responsableCv", texto("responsableCv"));
      poner("closerNombre", texto("closer"));
      const reporteTxt = sinAcentos(v("reporte"));
      if (reporteTxt) {
        poner("reporteManual", {
          completo: /(al dia|complet|si\b|ok|entreg)/.test(reporteTxt) && !/no complet|incomplet/.test(reporteTxt),
          activo: !/inactiv/.test(reporteTxt),
          semanasSin: Math.max(0, Number(/(\d+)\s*sem/.exec(reporteTxt)?.[1] ?? 0)),
          en: op.hoy,
        });
      }

      let alumno = hallado.id ? alumnos.get(hallado.id) : undefined;
      const eraNuevo = !alumno;
      if (!alumno) {
        const egreso = egresoTxt ?? (inicio && campos.duracionMeses ? sumarMeses(inicio, campos.duracionMeses) : null);
        /* Outboarding es baja aunque la fecha de egreso ya haya pasado (Liliana, 27/11: el 19/10 entraron 83 así como «egresados»). */
        const estado = terminoElServicio(v("followUp")) ? "baja" : egreso && egreso < op.hoy ? "graduado" : "activo";
        alumno = crearAlumno({ nombre, email, telefono, pais: v("pais"), inicio, numero }, estado, `n${numero ?? ""}|${nombre}`);
        /* Un alumno nuevo del archivo con un servicio comprado: se le enlaza la venta (mismo mail), para el closer y el plan de pago. */
        const venta = ventaPara(email, telefono, nombre, programas);
        if (venta) alumnos.set(alumno.id, { ...alumno, ventaId: venta.id, plan: planDeVenta(e, venta), inicio: inicio ? diaAInstante(inicio) : venta.fecha });
        else if (programas[0]) alumnos.set(alumno.id, { ...alumno, plan: programas[0] });
        alumno = alumnos.get(alumno.id)!;
      } else if (op.modo === "pisar" || !alumno.pais || !alumno.email) {
        /* Lo del alumno: sólo se completa lo que le falta (o se pisa, si se pidió). */
        const cambios: Partial<Alumno> = {};
        if (v("pais") && (op.modo === "pisar" || !alumno.pais)) cambios.pais = v("pais");
        if (email && (op.modo === "pisar" || !alumno.email)) cambios.email = email;
        if (op.modo === "pisar" && inicio) cambios.inicio = diaAInstante(inicio);
        if (Object.keys(cambios).length) { alumno = { ...alumno, ...cambios }; guardarAlumno(alumno, false); }
      }

      /* La ficha: en «completar», sólo los campos que todavía están vacíos. */
      const base = segDe(alumno.id);
      /* Un alumno sin ficha todavía: la ficha entera sale del archivo. */
      const sinFicha = !segs.has(alumno.id);
      /* Un «no» de la app es un dato, no un vacío: Lili saca el WhatsApp, el Zoom o el Wisboo a quien se da de baja, y en
         «completar» el Airtable viejo (que decía «sí») se los volvía a poner (05/12, al cerrar el Airtable: 28 fichas). */
      const vacioEn = (k: keyof SeguimientoAlumno) => {
        const x = base[k];
        return x === null || x === "" || x === undefined || (Array.isArray(x) && x.length === 0);
      };
      const aplicar: Partial<SeguimientoAlumno> = {};
      for (const [k, x] of Object.entries(campos) as [keyof SeguimientoAlumno, unknown][]) {
        if (x === null || x === undefined) continue;
        if (eraNuevo || sinFicha || vacioEn(k) || (op.modo === "pisar" && !deducidos.has(k))) (aplicar as Record<string, unknown>)[k] = x;
      }
      /* El inicio al que corresponde el egreso va con el egreso: si la fecha de egreso de la app no se toca, tampoco su
         inicio (05/12: se llenaba en 292 fichas que ya tenían su egreso, con el inicio del Airtable). */
      if (!("fechaEgreso" in aplicar)) delete aplicar.egresoDelInicio;
      /* El N.º: si ya lo tiene otro alumno, no se repite. */
      if (aplicar.numero != null && numeros.has(aplicar.numero) && numeros.get(aplicar.numero) !== alumno.id) {
        plan.avisos.push(`Clientes, fila ${n}: el N.º ${aplicar.numero} ya lo tiene otro alumno; «${nombre}» queda con el siguiente libre.`);
        delete aplicar.numero;
      }
      const resultado = seguimientoCompleto({ ...base, ...aplicar, actualizadoEn: op.ahora, actualizadoPor: op.quien }, cfg);
      if (resultado.numero === null) { resultado.numero = proximoNumero++; }
      if (resultado.numero >= proximoNumero) proximoNumero = resultado.numero + 1;
      const igual = !eraNuevo && JSON.stringify({ ...resultado, actualizadoEn: "", actualizadoPor: "" }) === JSON.stringify({ ...base, actualizadoEn: "", actualizadoPor: "" });
      /* Sólo se escribe lo que cambió: reimportar el mismo archivo no toca nada. */
      if (igual) segs.set(resultado.alumnoId, resultado); else guardarSeg(resultado);
      indexar(alumno, resultado);
      if (igual) plan.porTabla.clientes.iguales++;
      else if (eraNuevo) plan.porTabla.clientes.nuevas++;
      else plan.porTabla.clientes.actualizadas++;
    });
  }

  /* ---------- Un alumno que nombra otra tabla ---------- */
  function alumnoDeFila(tabla: TipoTablaCs, n: number, d: { nombre: string; email: string; telefono: string; pais: string; inicio: string }): Alumno | null {
    const hallado = buscarAlumno({ email: d.email, numero: null, telefono: d.telefono, nombre: d.nombre });
    if (hallado.ambiguo) { descartar(tabla, n, `Hay más de un alumno que se llama «${d.nombre}» y la fila no trae mail ni teléfono: no se sabe cuál es.`); return null; }
    if (hallado.id) {
      if (hallado.por === "nombre") plan.avisos.push(`${NOMBRE_TABLA_CS[tabla]}, fila ${n}: «${d.nombre}» se tomó por su nombre: revisalo.`);
      return alumnos.get(hallado.id) ?? null;
    }
    if (!d.nombre) { descartar(tabla, n, "No dice de qué alumno es."); return null; }
    if (!op.crearFaltantes) { descartar(tabla, n, `«${d.nombre}» no está entre los alumnos (se puede pedir que se cree).`); return null; }
    plan.alumnosCreadosPorOtraTabla++;
    const nuevo = crearAlumno(d, "graduado", `${tabla}|${d.nombre}`);
    const venta = ventaPara(d.email, d.telefono, d.nombre, []);
    if (!venta) return nuevo;
    alumnos.set(nuevo.id, { ...nuevo, ventaId: venta.id, plan: planDeVenta(e, venta) });
    return alumnos.get(nuevo.id)!;
  }

  /* ---------- Testimonios ---------- */
  const vistosDeAlumno = new Map<ID, number>();
  const tomados = new Set<ID>();
  for (const t of tablas.filter((x) => x.tipo === "testimonios")) {
    const orden = ordenDe(t);
    t.filas.forEach((fila, i) => {
      const n = i + 2;
      const v = (campo: string) => valorDe(fila, t.mapeo, campo);
      if (fila.every((x) => !x.trim())) return;
      plan.porTabla.testimonios.filas++;
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v("email")) ? v("email") : "";
      const alumno = alumnoDeFila("testimonios", n, { nombre: v("alumno"), email, telefono: v("telefono"), pais: v("pais"), inicio: leerFechaEn(orden, v("inicio")) ?? "" });
      if (!alumno) return;
      const k = (vistosDeAlumno.get(alumno.id) ?? 0) + 1;
      vistosDeAlumno.set(alumno.id, k);
      const id = `tes_cs_${alumno.id}_${k}`;
      const tec = v("tecnologias");
      const nuevo: Testimonio = {
        id, alumnoId: alumno.id,
        followUp: valorDeLista(v("followUp"), listas.followUpsTestimonio), fechaGrabacion: leerFechaEn(orden, v("fechaGrabacion")) ?? null,
        conQuien: valorDeLista(v("conQuien"), listas.quienGraba), resell: valorDeLista(v("resell"), listas.resellsTestimonio),
        estadoVideo: valorDeLista(v("estadoVideo"), listas.estadosVideo), link: v("link"), tecnologias: tec,
        situacionPrevia: v("situacionPrevia"), situacionActual: v("situacionActual"), notas: v("notas"), creadoEn: op.ahora,
      };
      /* El que ya tiene el alumno aunque se haya cargado en la app (otro id): el primero suyo que ninguna otra fila tomó,
         por orden de alta (los del importador los toma su propia fila, por el id). Antes se
         buscaba sólo por el id del importador y a quien Lili le había cargado el testimonio a mano se le hacía otro
         (05/12: 5 repetidos). */
      const ya = (e.testimonios ?? []).find((x) => x.id === id)
        ?? (e.testimonios ?? [])
          .filter((x) => x.alumnoId === alumno.id && !tomados.has(x.id) && !x.id.startsWith(`tes_cs_${alumno.id}_`))
          .sort((a, b) => String(a.creadoEn).localeCompare(String(b.creadoEn)))[0];
      if (ya) tomados.add(ya.id);
      const resultado = ya && op.modo === "completar"
        ? { ...nuevo, id: ya.id, ...Object.fromEntries(Object.entries(ya).filter(([kk, vv]) => vv !== "" && vv !== null && vv !== undefined && kk !== "creadoEn" && kk !== "estado" && kk !== "fecha")), creadoEn: ya.creadoEn } as Testimonio
        : { ...nuevo, id: ya?.id ?? id, creadoEn: ya?.creadoEn ?? nuevo.creadoEn };
      if (ya && mismoObjeto(resultado, testimonioNormal(ya))) {
        plan.porTabla.testimonios.iguales++;
      } else {
        if (ya) plan.porTabla.testimonios.actualizadas++; else plan.porTabla.testimonios.nuevas++;
        plan.testimonios.push(resultado);
      }
      /* Lo que el testimonio sabe del alumno (edad, stack, teléfono) completa su ficha si está vacío. */
      const s = segDe(alumno.id);
      const completa: Partial<SeguimientoAlumno> = {};
      const edad = aNumero(v("edad"));
      if (s.edad === null && edad !== null && edad >= ENTRE.edad[0] && edad <= ENTRE.edad[1]) completa.edad = edad;
      if (!s.stack && v("stack")) completa.stack = valorDeLista(v("stack"), listas.stacks);
      if (!s.telefono && v("telefono")) completa.telefono = v("telefono");
      if (Object.keys(completa).length) { const r = seguimientoCompleto({ ...s, ...completa, actualizadoEn: op.ahora, actualizadoPor: op.quien }, cfg); guardarSeg(r); indexar(alumno, r); }
    });
  }

  /* ---------- Agenda de resells ---------- */
  const resellsActuales = (e.resells ?? []).map((r) => resellNormal(r));
  for (const t of tablas.filter((x) => x.tipo === "resells")) {
    const orden = ordenDe(t);
    t.filas.forEach((fila, i) => {
      const n = i + 2;
      const v = (campo: string) => valorDe(fila, t.mapeo, campo);
      if (fila.every((x) => !x.trim())) return;
      plan.porTabla.resells.filas++;
      const fechaHora = leerFechaHora(v("fechaHora"), undefined, orden);
      if (!fechaHora) return descartar("resells", n, v("fechaHora") ? `«${v("fechaHora")}» no se entendió como fecha.` : "No tiene fecha.");
      const email = v("email");
      const mail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : "";
      const dia = diaDeNegocio(fechaHora);
      /* La que ya trajo Calendly (el mismo mail ese mismo día) se completa; si no, es una nueva, siempre con el mismo id. */
      const idImportado = `rs_imp_${hashCorto(`${claveEmail(mail) || sinAcentos(v("nombre"))}|${fechaHora}`)}`;
      /* Sin mail (el Airtable de resells casi nunca lo traía), la de ese mismo día con el mismo teléfono o con el nombre:
         «Juan Gaviria» es «Juan David Gaviria Correa» de Calendly. Antes se creaba otra y quedaba repetida (05/12: 7). */
      const telK = claveTelefono(v("telefono"));
      const mias = palabras(v("nombre"));
      const mismoNombre = (n: string) => {
        const suyas = palabras(n);
        const comunes = [...mias].filter((x) => suyas.has(x)).length;
        return comunes >= 2 || (comunes >= 1 && (mias.size === 1 || suyas.size === 1));
      };
      const delDia = resellsActuales.filter((r) => diaDeNegocio(r.fechaHora) === dia);
      /* Con el mismo mail o teléfono vale hasta dos días antes o después: la que se reprogramó (Marcos Aguilo, del 14/10
         en el Airtable al 15/10 en Calendly). Por el nombre, sólo el mismo día. */
      const cerca = resellsActuales.filter((r) => Math.abs(Date.parse(`${diaDeNegocio(r.fechaHora)}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) <= 2 * 86_400_000);
      const masCerca = (c: Resell[]) => c.sort((a, b) => Math.abs(Date.parse(a.fechaHora) - Date.parse(fechaHora)) - Math.abs(Date.parse(b.fechaHora) - Date.parse(fechaHora)))[0];
      const existente = resellsActuales.find((r) => r.id === idImportado)
        ?? (mail ? masCerca(cerca.filter((r) => claveEmail(r.email) === claveEmail(mail))) : undefined)
        ?? (telK ? masCerca(cerca.filter((r) => claveTelefono(r.telefono ?? "") === telK)) : undefined)
        ?? (mias.size ? (() => { const c = delDia.filter((r) => mismoNombre(r.nombre)); return c.length === 1 ? c[0] : undefined; })() : undefined);
      const id = existente?.id ?? idImportado;
      const cash = v("cash") ? leerMontoCs(v("cash")) : null;
      if (v("cash") && cash === null) plan.avisos.push(`Resells, fila ${n}: «${v("cash")}» no se entendió como monto; se ignoró.`);
      const caso = leerCasoDeExito(v("caso"));
      const estadoTxt = v("estado");
      const archivo = resellNormal({
        id, sesionId: existente?.sesionId ?? null, fechaHora: existente?.fechaHora ?? fechaHora,
        nombre: v("nombre"), email: mail, telefono: v("telefono"), closer: v("closer"),
        /* El Estado del Airtable es de selección múltiple: «No quiere renovar,Outbording» son dos estados. */
        estado: estadosDeResell(estadoTxt).map((x) => valorDeLista(x, listas.estadosResell)).join(", "),
        /* Otro texto (el link al caso, por ejemplo) cuenta como caso, y queda en las notas. */
        cashCollect: cash, casoDeExito: caso === true || (caso === null && Boolean(v("caso"))),
        notas: caso === null && v("caso") ? `${v("notas")}${v("notas") ? " · " : ""}Caso de éxito: ${v("caso")}`.trim() : v("notas"),
        cancelada: false, origen: existente?.origen ?? "importado",
        creadoEn: existente?.creadoEn ?? op.ahora, actualizadoEn: op.ahora, actualizadoPor: op.quien,
      });
      let resultado = archivo;
      if (existente) {
        /* Lo de Calendly (quién, cuándo, el contacto) manda; lo que lleva Customer Success se completa. */
        const sigue = op.modo === "pisar";
        resultado = resellNormal({
          ...existente,
          estado: sigue || !existente.estado ? archivo.estado || existente.estado : existente.estado,
          cashCollect: sigue || existente.cashCollect === null ? archivo.cashCollect ?? existente.cashCollect : existente.cashCollect,
          casoDeExito: sigue ? archivo.casoDeExito : existente.casoDeExito || archivo.casoDeExito,
          notas: sigue || !existente.notas ? archivo.notas || existente.notas : existente.notas,
          nombre: existente.nombre || archivo.nombre, telefono: existente.telefono || archivo.telefono, closer: existente.closer || archivo.closer,
          actualizadoEn: op.ahora, actualizadoPor: op.quien,
        });
        const igual = JSON.stringify({ ...resultado, actualizadoEn: "", actualizadoPor: "" }) === JSON.stringify({ ...existente, actualizadoEn: "", actualizadoPor: "" });
        if (igual) { plan.porTabla.resells.iguales++; return; }
        plan.porTabla.resells.actualizadas++;
      } else {
        plan.porTabla.resells.nuevas++;
      }
      plan.resells.push(resultado);
    });
  }

  /* ---------- Reportes semanales ---------- */
  const reportesActuales = new Set(e.reportes.map((r) => `${r.alumnoId}|${lunesDe(r.semanaDel)}`));
  const reportesNuevos = new Set<string>();
  for (const t of tablas.filter((x) => x.tipo === "reportes")) {
    const orden = ordenDe(t);
    t.filas.forEach((fila, i) => {
      const n = i + 2;
      const v = (campo: string) => valorDe(fila, t.mapeo, campo);
      if (fila.every((x) => !x.trim())) return;
      plan.porTabla.reportes.filas++;
      const dia = leerFechaEn(orden, v("semana"));
      if (!dia) return descartar("reportes", n, v("semana") ? `«${v("semana")}» no se entendió como fecha.` : "No dice de qué semana es.");
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v("email")) ? v("email") : "";
      const hallado = buscarAlumno({ email, numero: null, telefono: "", nombre: v("alumno") });
      if (hallado.ambiguo) return descartar("reportes", n, `Hay más de un alumno que se llama «${v("alumno")}» y la fila no trae mail.`);
      let alumno = hallado.id ? alumnos.get(hallado.id) : undefined;
      if (!alumno) {
        if (!v("alumno") && !email) return descartar("reportes", n, "No dice de qué alumno es.");
        if (!op.crearFaltantes) return descartar("reportes", n, `«${v("alumno") || email}» no está entre los alumnos.`);
        plan.alumnosCreadosPorOtraTabla++;
        alumno = crearAlumno({ nombre: v("alumno") || email, email, telefono: "", pais: "", inicio: "" }, "graduado", `reportes|${v("alumno")}|${email}`);
      }
      /* Las semanas van de lunes a domingo: un reporte del domingo es de la semana que termina ese día. */
      const semana = lunesDelDia(dia);
      const clave = `${alumno.id}|${semana}`;
      if (reportesActuales.has(clave) || reportesNuevos.has(clave)) { plan.porTabla.reportes.iguales++; return; }
      reportesNuevos.add(clave);
      /* Las horas, las entrevistas y las postulaciones son enteros en la base: 7,5 horas se redondea a 8. */
      const num = (campo: string) => { const x = aNumero(v(campo)); return x !== null && x >= 0 ? Math.round(x) : undefined; };
      plan.reportes.push({
        id: `rep_cs_${alumno.id}_${semana}`, alumnoId: alumno.id, semanaDel: diaAInstante(semana), estado: "completado", completadoEn: diaAInstante(dia),
        horasEstudio: num("horas"), entrevistas: num("entrevistas"), postulaciones: num("postulaciones"), bloqueo: v("bloqueo") || undefined,
      });
      plan.porTabla.reportes.nuevas++;
    });
  }


  /* ---------- Revisión de CVs (la base de Notion de Aldana) ---------- */
  const revisionesActuales = (e.revisionesCv ?? []).map((r) => revisionCvNormal(r));
  const revisionesUsadas = new Set<ID>();
  const vecesEnElArchivo = new Map<string, number>();
  for (const t of tablas.filter((x) => x.tipo === "cvs")) {
    const filasTxt = (xs: number[]) => `${xs.length === 1 ? "fila" : "filas"} ${xs.length <= 6 ? xs.join(", ") : `${xs.slice(0, 6).join(", ")} y ${xs.length - 6} más`}`;
    const cuantas = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
    const tituloDe = (campo: string) => CAMPOS_CVS.find((x) => x.campo === campo)?.titulo ?? campo;
    const fechasRaras: number[] = [];
    const sinDireccion = new Map<string, number[]>();
    const linksRotos = new Map<string, number[]>();
    const casillasRaras: number[] = [];
    const estadosFuera = new Map<string, number>();
    const sinAtar: number[] = [];
    const repetidos = new Map<string, number[]>();
    let telefonoDeNotas = 0;
    t.filas.forEach((fila, i) => {
      const n = i + 2;
      const v = (campo: string) => valorDe(fila, t.mapeo, campo);
      if (fila.every((x) => !x.trim())) return;
      plan.porTabla.cvs.filas++;
      const nombre = v("nombre").replace(/\s+/g, " ");
      if (!nombre) return descartar("cvs", n, "No tiene nombre.");
      /* El día de inicio: sólo lo que se entiende del todo; lo dudoso entra sin fecha y se avisa. */
      const fechaTxt = v("inicio");
      const fecha = fechaTxt ? leerDiaCv(fechaTxt, op.hoy) : null;
      if (fechaTxt && !fecha) fechasRaras.push(n);
      /* El teléfono: en su Notion está escrito en la columna de notas; si ahí no hay más que un teléfono, pasa a su campo. */
      let telefono = v("telefono") ? (leerTelefonoCv(v("telefono")) ?? v("telefono")) : "";
      let notas = v("notas");
      if (!telefono && notas) {
        const tel = leerTelefonoCv(notas);
        if (tel) { telefono = tel; notas = ""; telefonoDeNotas++; }
      }
      /* Los links: sólo direcciones. Lo que el export de Notion dejó como etiqueta («Ver link») o como error se avisa y queda vacío. */
      const links: Record<"linkCv" | "linkLinkedin" | "linkCorreccion" | "linkLoom", string> = { linkCv: "", linkLinkedin: "", linkCorreccion: "", linkLoom: "" };
      for (const campo of ["linkCorreccion", "linkLoom", "linkCv", "linkLinkedin"] as const) {
        const r = leerLinkCv(v(campo));
        links[campo] = r.link;
        if (r.motivo === "sin-direccion") sinDireccion.set(campo, [...(sinDireccion.get(campo) ?? []), n]);
        else if (r.motivo === "no-es-link") {
          const k = `${tituloDe(campo)}: «${v(campo).slice(0, 30)}»`;
          linksRotos.set(k, [...(linksRotos.get(k) ?? []), n]);
        }
      }
      const estadoTxt = v("estado");
      const estado = estadoTxt ? valorDeLista(estadoTxt, listas.estadosCv) : "";
      if (estado && !listas.estadosCv.includes(estado)) estadosFuera.set(estado, (estadosFuera.get(estado) ?? 0) + 1);
      const casilla = (campo: string): boolean => {
        const x = v(campo);
        if (!x) return false;
        const b = leerSiNo(x);
        if (b === null) { casillasRaras.push(n); return false; }
        return b;
      };
      /* El mismo id cada vez que se importa la misma fila (por su nombre y su día), y distinto si el nombre se repite el mismo día. */
      const base = `${sinAcentos(nombre)}|${fecha ?? ""}`;
      const veces = (vecesEnElArchivo.get(base) ?? 0) + 1;
      vecesEnElArchivo.set(base, veces);
      const nombreK = sinAcentos(nombre);
      repetidos.set(nombreK, [...(repetidos.get(nombreK) ?? []), n]);
      const idImportado = `cv_imp_${hashCorto(veces > 1 ? `${base}|${veces}` : base)}`;
      const telK = claveTelefono(telefono);
      const libre = (r: RevisionCv) => !revisionesUsadas.has(r.id);
      const existente = revisionesActuales.find((r) => r.id === idImportado && libre(r))
        ?? (telK ? revisionesActuales.find((r) => libre(r) && sinAcentos(r.nombre) === nombreK && claveTelefono(r.telefono) === telK) : undefined)
        ?? (fecha ? revisionesActuales.find((r) => libre(r) && sinAcentos(r.nombre) === nombreK && r.fechaInicio === fecha) : undefined);
      const id = existente?.id ?? idImportado;
      revisionesUsadas.add(id);
      /* El alumno de la app, sólo si se sabe de quién es: por el teléfono o por el nombre si es uno solo. No se crea ninguno. */
      const alumnoBuscado = buscarAlumno({ email: "", numero: null, telefono, nombre });
      if (alumnoBuscado.ambiguo && !existente?.alumnoId) sinAtar.push(n);
      const archivo = revisionCvNormal({
        id, nombre, telefono, alumnoId: existente?.alumnoId ?? alumnoBuscado.id ?? null, estado,
        cvRecibido: casilla("cvRecibido"), correccion1: casilla("correccion1"), correccion2: casilla("correccion2"), fechaInicio: fecha,
        ...links, notas, mensajes: v("mensajes"), origen: existente?.origen ?? "importado",
        creadoEn: existente?.creadoEn ?? op.ahora, actualizadoEn: op.ahora, actualizadoPor: op.quien,
      });
      let resultado = archivo;
      if (existente) {
        /* Por defecto sólo se completa lo que está vacío; con «el archivo manda», lo del archivo (si trae algo) gana. */
        const pisar = op.modo === "pisar";
        const texto = (viejo: string, nuevo: string) => (pisar || !viejo ? nuevo || viejo : viejo);
        resultado = revisionCvNormal({
          ...existente,
          telefono: texto(existente.telefono, archivo.telefono), estado: texto(existente.estado, archivo.estado),
          cvRecibido: pisar ? archivo.cvRecibido : existente.cvRecibido || archivo.cvRecibido,
          correccion1: pisar ? archivo.correccion1 : existente.correccion1 || archivo.correccion1,
          correccion2: pisar ? archivo.correccion2 : existente.correccion2 || archivo.correccion2,
          fechaInicio: pisar || !existente.fechaInicio ? archivo.fechaInicio ?? existente.fechaInicio : existente.fechaInicio,
          linkCv: texto(existente.linkCv, archivo.linkCv), linkLinkedin: texto(existente.linkLinkedin, archivo.linkLinkedin),
          linkCorreccion: texto(existente.linkCorreccion, archivo.linkCorreccion), linkLoom: texto(existente.linkLoom, archivo.linkLoom),
          notas: texto(existente.notas, archivo.notas), mensajes: texto(existente.mensajes, archivo.mensajes),
          alumnoId: existente.alumnoId ?? archivo.alumnoId, actualizadoEn: op.ahora, actualizadoPor: op.quien,
        });
        const igual = JSON.stringify({ ...resultado, actualizadoEn: "", actualizadoPor: "" }) === JSON.stringify({ ...existente, actualizadoEn: "", actualizadoPor: "" });
        if (igual) { plan.porTabla.cvs.iguales++; return; }
        plan.porTabla.cvs.actualizadas++;
      } else {
        plan.porTabla.cvs.nuevas++;
      }
      plan.revisionesCv.push(resultado);
    });
    /* Lo que hay que mirar, junto y con las filas, para no llenar la pantalla de un renglón por cada una. */
    if (fechasRaras.length) plan.avisos.push(`Revisión de CVs: ${fechasRaras.length === 1 ? "1 fecha de inicio no se entendió" : `${fechasRaras.length} fechas de inicio no se entendieron`} (${filasTxt(fechasRaras)}): ${fechasRaras.length === 1 ? "esa revisión entra" : "esas revisiones entran"} sin fecha.`);
    for (const [campo, filas] of sinDireccion) {
      plan.avisos.push(`Revisión de CVs: en ${cuantas(filas.length, "fila", "filas")} «${tituloDe(campo)}» viene como «Ver link» y no como la dirección (el export de Notion no la incluye): ${filas.length === 1 ? "quedó sin ese link" : "quedaron sin ese link"} (${filasTxt(filas)}). Hay que exportar de nuevo o cargarlo a mano.`);
    }
    for (const [que, filas] of linksRotos) plan.avisos.push(`Revisión de CVs: ${que} no es una dirección (${filasTxt(filas)}): quedó vacío.`);
    if (casillasRaras.length) plan.avisos.push(`Revisión de CVs: en ${filasTxt(casillasRaras)} una casilla no se entendió (ni Sí ni No): quedó en No.`);
    for (const [estado, veces] of estadosFuera) plan.avisos.push(`Revisión de CVs: «${estado}» no está en la lista de estados (${cuantas(veces, "fila", "filas")}): se importó tal cual; se puede sumar en Alumnos → Clientes → Ajustar.`);
    if (sinAtar.length) plan.avisos.push(`Revisión de CVs: ${sinAtar.length === 1 ? "1 revisión no se ató" : `${sinAtar.length} revisiones no se ataron`} a un alumno porque hay más de uno con ese nombre o teléfono (${filasTxt(sinAtar)}).`);
    const dobles = [...repetidos.values()].filter((xs) => xs.length > 1);
    if (dobles.length) plan.avisos.push(`Revisión de CVs: ${dobles.length === 1 ? "1 nombre aparece" : `${dobles.length} nombres aparecen`} más de una vez (${filasTxt(dobles.flat())}): se importaron como revisiones distintas.`);
    if (telefonoDeNotas) plan.avisos.push(`Revisión de CVs: ${telefonoDeNotas === 1 ? "el teléfono de 1 fila estaba escrito" : `el teléfono de ${telefonoDeNotas} filas estaba escrito`} en «Notas»: pasó a «Teléfono».`);
  }

  /* Lo que se escribe: los alumnos y las fichas que se tocaron (y las de los que se crearon). */
  plan.alumnos = [...tocados].map((id) => alumnos.get(id)!).filter(Boolean);
  plan.seguimientos = [...tocadosSeg].map((id) => segs.get(id)!).filter(Boolean);
  /* Un alumno que sólo se completó (sin cambios en su ficha) no hace falta escribirlo. */
  return plan;
}

/* ---------- Lectura de un archivo ya leído a tablas ---------- */

/** Arma una tabla del importador a partir de las filas de una hoja: detecta su tipo y adivina el mapeo. */
export function tablaDeHoja(nombre: string, filas: readonly (readonly string[])[]): TablaImport | null {
  const h = filaDeEncabezados(filas);
  const encabezados = [...(filas[h] ?? [])].map((x) => (x ?? "").trim());
  if (encabezados.filter(Boolean).length < 3) return null;
  const { tipo } = detectarTipo(encabezados, nombre);
  if (!tipo) return null;
  return {
    nombre, tipo, encabezados, filas: filas.slice(h + 1).map((f) => [...f]),
    mapeo: adivinarMapeoCs(CAMPOS_DE[tipo], encabezados),
  };
}

/** Lo que falta para poder importar una tabla (el dato obligatorio sin columna). */
export function faltaParaImportar(t: Pick<TablaImport, "tipo" | "mapeo">): string | null {
  const exige: Record<TipoTablaCs, string[]> = { clientes: ["nombre"], testimonios: ["alumno"], resells: ["fechaHora"], reportes: ["semana"], cvs: ["nombre"] };
  const falta = exige[t.tipo].filter((k) => t.mapeo[k] === undefined).map((k) => CAMPOS_DE[t.tipo].find((x) => x.campo === k)?.titulo ?? k);
  return falta.length ? `Elegí qué columna es ${falta.join(" y ")}.` : null;
}

