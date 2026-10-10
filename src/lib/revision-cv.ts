import { sinTildes } from "./crm";
import { textoNormal } from "./texto-parecido";
import { crearMotor, siNo, uno, type ColumnaCs, type OrdenCs } from "./tabla-cs";
import type { Alumno, EstadoApp, ID, RevisionCv } from "./types";

/* La revisión de CVs de Customer Success (supabase/revision-cv.sql): lo que Aldana llevaba en su base de Notion «REVISION DE CVS».
   Acá, lo que se guarda de cada revisión; la pantalla, el contador por estado y el importador de su Notion van encima de esto. */

/* Los estados de fábrica, en el orden del proceso: los seis de su Notion (con «Outboarding» escrito como ella lo escribe, que es
   como están cargados). Customer Success los ajusta; lo ya cargado no se reescribe si se cambia un nombre. */
export const ESTADOS_CV: readonly string[] = ["En proceso", "Esperando cliente", "Segunda ronda", "Con Yari", "Cerrado", "Outboarding"];

const textoLimpio = (x: unknown): string => (typeof x === "string" ? x.trim() : "");
const aBool = (x: unknown): boolean => x === true || x === "true" || x === "t" || x === 1;
/** «aaaa-mm-dd» (se descarta la hora si vino), o null: un día suelto se guarda como texto para que no se corra un día. */
const aDia = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);

/** Una revisión con todas sus columnas, limpia: lo que no viene queda vacío, no se inventa nada. */
export function revisionCvNormal(r: Partial<RevisionCv> & Pick<RevisionCv, "id">): RevisionCv {
  const ahora = new Date().toISOString();
  return {
    id: r.id,
    nombre: textoLimpio(r.nombre),
    telefono: textoLimpio(r.telefono),
    alumnoId: typeof r.alumnoId === "string" && r.alumnoId ? r.alumnoId : null,
    estado: textoLimpio(r.estado),
    cvRecibido: aBool(r.cvRecibido),
    correccion1: aBool(r.correccion1),
    correccion2: aBool(r.correccion2),
    fechaInicio: aDia(r.fechaInicio),
    linkCv: textoLimpio(r.linkCv),
    linkLinkedin: textoLimpio(r.linkLinkedin),
    linkCorreccion: textoLimpio(r.linkCorreccion),
    linkLoom: textoLimpio(r.linkLoom),
    notas: typeof r.notas === "string" ? r.notas : "",
    mensajes: typeof r.mensajes === "string" ? r.mensajes : "",
    origen: r.origen === "importado" ? "importado" : "manual",
    creadoEn: r.creadoEn ?? ahora,
    actualizadoEn: r.actualizadoEn ?? ahora,
    actualizadoPor: textoLimpio(r.actualizadoPor),
  };
}

/* ---------- De qué alumno es una revisión ---------- */

/* Aldana (15/12): los CVs que carga a mano no quedaban atados a la ficha de la persona (sólo los del importador). Ahora se elige el alumno
   de los cargados, y para no depender de eso se sugiere solo por el teléfono o el nombre. Lo dudoso no se ata: se ofrece. */

const digitos = (t: string | null | undefined): string => String(t ?? "").replace(/\D/g, "");
const palabrasDe = (t: string): string[] => textoNormal(t).split(/[^a-z0-9ñ]+/).filter(Boolean);

export interface CandidatoCv {
  alumno: Alumno;
  /* «telefono» y «nombre» (las mismas palabras, en cualquier orden) alcanzan para atarla sola si es la única; «parecido» sólo se ofrece. */
  motivo: "telefono" | "nombre" | "parecido";
}

/** Los alumnos que pueden ser de esa revisión, del más seguro al menos. Sin React ni base. */
export function candidatosParaCv(
  e: Pick<EstadoApp, "alumnos" | "leads" | "contactos">, d: { nombre: string; telefono?: string }, max = 4,
): CandidatoCv[] {
  const tel = digitos(d.telefono);
  const claveTel = tel.length >= 8 ? tel.slice(-8) : "";
  const buscadas = palabrasDe(d.nombre);
  if (!claveTel && buscadas.length < 2) return [];
  const leads = new Map((e.leads ?? []).map((l) => [l.id, l] as const));
  const contactos = new Map((e.contactos ?? []).map((c) => [c.id, c] as const));
  const salida: CandidatoCv[] = [];
  for (const a of e.alumnos) {
    const lead = a.leadId ? leads.get(a.leadId) : undefined;
    const contacto = lead?.contactoId ? contactos.get(lead.contactoId) : undefined;
    const tels = [lead?.telefono, contacto?.telefono].map(digitos).filter((t) => t.length >= 8);
    if (claveTel && tels.some((t) => t.slice(-8) === claveTel)) { salida.push({ alumno: a, motivo: "telefono" }); continue; }
    const suyas = palabrasDe(a.nombre);
    if (buscadas.length < 2 || suyas.length < 2) continue;
    const mismas = buscadas.length === suyas.length && buscadas.every((p) => suyas.includes(p));
    if (mismas) { salida.push({ alumno: a, motivo: "nombre" }); continue; }
    const [corta, larga] = buscadas.length <= suyas.length ? [buscadas, suyas] : [suyas, buscadas];
    if (corta.length >= 2 && corta.every((p) => larga.includes(p))) salida.push({ alumno: a, motivo: "parecido" });
  }
  const peso = { telefono: 0, nombre: 1, parecido: 2 } as const;
  return salida.sort((x, y) => peso[x.motivo] - peso[y.motivo]).slice(0, max);
}

/** El alumno al que se puede atar sola: el único con ese teléfono (el teléfono es de una persona), o, sin teléfono que coincida, el único con
 *  ese nombre completo y nadie más que se le parezca. Dos con el mismo nombre y sin teléfono: no se sabe cuál es, lo elige una persona. */
export function alumnoSeguroParaCv(candidatos: readonly CandidatoCv[]): Alumno | null {
  const porTelefono = candidatos.filter((c) => c.motivo === "telefono");
  if (porTelefono.length) return porTelefono.length === 1 ? porTelefono[0].alumno : null;
  return candidatos.length === 1 && candidatos[0].motivo === "nombre" ? candidatos[0].alumno : null;
}

/* ---------- La tabla ---------- */

/** El estado de una revisión que todavía no tiene ninguno. */
export const SIN_ESTADO_CV = "Sin estado";
/** Los estados en los que la corrección ya terminó: no se cuentan como pendientes (Aldana pidió contar sólo lo que falta). */
export const ESTADOS_FINALES_CV: readonly string[] = ["Cerrado", "Outboarding"];

/* Sin mayúsculas ni tildes: en la base de Notion los estados están escritos de varias maneras («Con yari», «Con Yari»). */
const clave = (t: string): string => sinTildes(t.trim()).toLowerCase();

export interface FilaRevisionCv {
  id: ID;
  revision: RevisionCv;
  /* El estado, o «Sin estado». */
  estado: string;
  /* El alumno de la app, si la revisión está atada a uno. */
  alumno?: Alumno;
}

export function filasRevisionesCv(e: Pick<EstadoApp, "revisionesCv" | "alumnos">): FilaRevisionCv[] {
  const alumnos = new Map(e.alumnos.map((a) => [a.id, a] as const));
  return (e.revisionesCv ?? []).map((r0) => {
    const r = revisionCvNormal(r0);
    return { id: r.id, revision: r, estado: r.estado || SIN_ESTADO_CV, alumno: r.alumnoId ? alumnos.get(r.alumnoId) : undefined };
  });
}

export type ClaveRevisionCv =
  | "nombre" | "telefono" | "alumno" | "estado" | "cvRecibido" | "correccion1" | "correccion2" | "fechaInicio"
  | "linkCv" | "linkLinkedin" | "linkCorreccion" | "linkLoom" | "mensajes" | "notas";

const conLink = (t: string): string[] => [t.trim() ? "Con link" : "Sin link"];

export const COLUMNAS_REVISIONES_CV: ColumnaCs<FilaRevisionCv, ClaveRevisionCv>[] = [
  { clave: "nombre", titulo: "Nombre", grupo: "Alumno", valores: (f) => uno(f.revision.nombre), orden: (f) => sinTildes(f.revision.nombre), ancho: 220 },
  { clave: "telefono", titulo: "Teléfono", grupo: "Alumno", valores: (f) => uno(f.revision.telefono), ancho: 150 },
  { clave: "alumno", titulo: "Alumno en la app", grupo: "Alumno", valores: (f) => uno(f.alumno?.nombre ?? "Sin atar"), orden: (f) => sinTildes(f.alumno?.nombre ?? ""), ancho: 180,
    ayuda: "El alumno de la app al que está atada la revisión, si se pudo saber de quién es." },
  { clave: "estado", titulo: "Estado", grupo: "Revisión", valores: (f) => [f.estado], ancho: 150 },
  { clave: "cvRecibido", titulo: "CV recibido", corto: "Recibido", grupo: "Revisión", valores: (f) => siNo(f.revision.cvRecibido), ancho: 110 },
  { clave: "correccion1", titulo: "1.ª corrección", corto: "Corr. 1", grupo: "Revisión", valores: (f) => siNo(f.revision.correccion1), ancho: 140 },
  { clave: "correccion2", titulo: "2.ª corrección", corto: "Corr. 2", grupo: "Revisión", valores: (f) => siNo(f.revision.correccion2), ancho: 140 },
  { clave: "fechaInicio", titulo: "Fecha de inicio", corto: "Inicio", grupo: "Revisión", valores: (f) => uno(f.revision.fechaInicio), orden: (f) => f.revision.fechaInicio ?? "", fecha: true, ancho: 130 },
  { clave: "linkCv", titulo: "CV (Drive)", grupo: "Links", valores: (f) => conLink(f.revision.linkCv), texto: (f) => f.revision.linkCv, ancho: 130 },
  { clave: "linkLinkedin", titulo: "LinkedIn", grupo: "Links", valores: (f) => conLink(f.revision.linkLinkedin), texto: (f) => f.revision.linkLinkedin, ancho: 130 },
  { clave: "linkCorreccion", titulo: "Documento de corrección", grupo: "Links", valores: (f) => conLink(f.revision.linkCorreccion), texto: (f) => f.revision.linkCorreccion, ancho: 170 },
  { clave: "linkLoom", titulo: "Loom de Yari", grupo: "Links", valores: (f) => conLink(f.revision.linkLoom), texto: (f) => f.revision.linkLoom, ancho: 130 },
  { clave: "mensajes", titulo: "Mensajes", grupo: "Seguimiento", valores: (f) => uno(f.revision.mensajes), ancho: 150 },
  { clave: "notas", titulo: "Notas", grupo: "Seguimiento", valores: (f) => [f.revision.notas.trim() ? "Con notas" : "Sin notas"], texto: (f) => f.revision.notas, ancho: 240 },
];

/* Las de su base de Notion más el alumno de la app al que está atada (Aldana, 15/12: que se vea cuáles faltan atar); el CV y el LinkedIn se suman desde «Columnas». */
export const VISIBLES_REVISIONES_CV: ClaveRevisionCv[] = [
  "nombre", "alumno", "estado", "cvRecibido", "correccion1", "correccion2", "fechaInicio", "linkCorreccion", "linkLoom", "telefono", "mensajes", "notas",
];
export const JUEGOS_REVISIONES_CV: { id: string; nombre: string; claves: readonly ClaveRevisionCv[] }[] = [
  { id: "avance", nombre: "Avance", claves: ["nombre", "alumno", "estado", "cvRecibido", "correccion1", "correccion2", "fechaInicio", "notas"] },
  { id: "links", nombre: "Links", claves: ["nombre", "linkCv", "linkLinkedin", "linkCorreccion", "linkLoom", "telefono"] },
  { id: "todas", nombre: "Todas", claves: VISIBLES_REVISIONES_CV },
];

export const ORDEN_REVISIONES_CV: OrdenCs<ClaveRevisionCv>[] = [{ clave: "fechaInicio", desc: true }];
export const MOTOR_REVISIONES_CV = crearMotor(COLUMNAS_REVISIONES_CV, "cvr");

export function coincideRevisionCv(f: FilaRevisionCv, q: string): boolean {
  const t = sinTildes(q.trim());
  if (!t) return true;
  const r = f.revision;
  return [r.nombre, r.telefono, r.notas, r.mensajes, r.linkCorreccion, r.linkLoom, f.alumno?.nombre].some((x) => sinTildes(x ?? "").includes(t));
}

/* ---------- Lo que se cuenta arriba de la tabla ---------- */

export interface ContadorCv {
  /* Como está escrito en la lista de estados. */
  estado: string;
  n: number;
  /* Cómo están escritos en las filas los estados que cuentan (para filtrar por ellos). */
  valores: string[];
}

/** Cuántas revisiones hay en cada estado pendiente de la lista (lo que ya terminó, «Cerrado» y «Outboarding», no se cuenta), y las que no tienen
 *  estado. Se compara sin mayúsculas ni tildes. «Segunda ronda» cuenta: la corrección todavía no terminó. */
export function contadoresCv(filas: readonly FilaRevisionCv[], lista: readonly string[]): ContadorCv[] {
  const finales = new Set(ESTADOS_FINALES_CV.map(clave));
  const por = new Map<string, string[]>();
  for (const f of filas) {
    const k = clave(f.estado);
    const escritos = por.get(k) ?? [];
    if (!escritos.includes(f.estado)) escritos.push(f.estado);
    por.set(k, escritos);
  }
  const cuenta = (estado: string): ContadorCv => {
    const k = clave(estado);
    return { estado, n: filas.filter((f) => clave(f.estado) === k).length, valores: por.get(k) ?? [estado] };
  };
  const pendientes = lista.filter((estado, i) => !finales.has(clave(estado)) && lista.findIndex((x) => clave(x) === clave(estado)) === i).map(cuenta);
  const sinEstado = cuenta(SIN_ESTADO_CV);
  return sinEstado.n > 0 ? [...pendientes, sinEstado] : pendientes;
}


/* ---------- Leer lo que viene de la base de Notion de Aldana ---------- */

const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

const diaDeVerdad = (a: number, m: number, d: number): string | null => {
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

/** El día de inicio como lo escribe su Notion, «aaaa-mm-dd» o null si no se entiende del todo. Acepta «24 de abril de 2026», «24/4/2026» (el día va
 *  primero: en su archivo hay fechas con el día mayor a 12 y ninguna con el mes mayor a 12), «2026-04-24» y el número de serie de Excel («46136»: así
 *  llega una fecha de un .xlsx; la parte con decimales es la hora y se descarta). Lo dudoso no se adivina: una barra de más («24//2026»), un año de
 *  cinco dígitos o de otra época («0206») dan null, y la revisión entra sin fecha. `hoy` («aaaa-mm-dd») pone el techo del año. */
export function leerDiaCv(texto: string, hoy: string): string | null {
  const t = texto.trim();
  if (!t) return null;
  const tope = Number(hoy.slice(0, 4)) + 1;
  const dentro = (a: number) => a >= 2015 && a <= tope;
  /* Un número de serie de Excel (días desde el 30/12/1899): sólo cinco cifras, para no confundirlo con un año ni con un teléfono. */
  const serie = /^(\d{5})(?:\.\d+)?$/.exec(t);
  if (serie) {
    const f = new Date(Date.UTC(1899, 11, 30) + Number(serie[1]) * 86_400_000);
    return dentro(f.getUTCFullYear()) ? diaDeVerdad(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate()) : null;
  }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(t);
  if (m) return dentro(+m[1]) ? diaDeVerdad(+m[1], +m[2], +m[3]) : null;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return dentro(+m[3]) ? diaDeVerdad(+m[3], +m[2], +m[1]) : null;
  m = /^(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})$/i.exec(t);
  if (m) {
    const mes = MESES[sinTildes(m[2]).toLowerCase()];
    return mes && dentro(+m[3]) ? diaDeVerdad(+m[3], mes, +m[1]) : null;
  }
  return null;
}

/** Un teléfono escrito de cualquier forma («+57 300 5550100», «tel:+5491155550001», «54 9 11 5555-0002»), tal cual lo escribieron pero sin el «tel:»; null si
 *  el texto no es un teléfono (tiene letras, o menos de 7 o más de 15 dígitos). En su Notion el teléfono está escrito en la columna de notas. */
export function leerTelefonoCv(texto: string): string | null {
  const t = texto.trim().replace(/^tel:/i, "").trim();
  if (!t || !/^[+()\d\s.\-]+$/.test(t)) return null;
  const digitos = t.replace(/\D/g, "").length;
  return digitos >= 7 && digitos <= 15 ? t : null;
}

export type ResultadoLinkCv =
  | { link: string; motivo?: undefined }
  /* «vacio»: no había nada. «sin-direccion»: el export de Notion trajo la etiqueta («🔗 Ver link») en vez de la dirección. «no-es-link»: otra cosa
     («#REF!», «no corresponde», «OUTBOARDING»). */
  | { link: ""; motivo: "vacio" | "sin-direccion" | "no-es-link" };

/** Un link de la revisión: sólo lo que es una dirección (http o https). También entiende «[texto](https://…)» de un export en Markdown. */
export function leerLinkCv(texto: string): ResultadoLinkCv {
  const t = texto.trim();
  if (!t) return { link: "", motivo: "vacio" };
  const md = /\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i.exec(t);
  if (md) return { link: md[1] };
  if (/^https?:\/\/\S+$/i.test(t)) return { link: t };
  if (/ver\s*link|🔗/i.test(t)) return { link: "", motivo: "sin-direccion" };
  return { link: "", motivo: "no-es-link" };
}
