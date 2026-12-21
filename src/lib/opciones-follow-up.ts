/* Las opciones del Follow Up de los clientes y las recomendaciones del seguimiento, agrupadas como las pidió Liliana (21/12).

   Son más de 80 opciones: en el desplegable van por grupo (Hackear IT, Hackear AI, Hackear Biz, CV y LinkedIn, entrevistas,
   resultados…) y con buscador. Lili suma las que falten desde el mismo desplegable («Agregar … como opción nueva»). La lista que se usa es la de Ajustes → Servicio si alguien la cambió (lib/clientes-cs.ts → listasCs);
   esta es la de siempre. Una opción que alguien sume desde Ajustes y no esté acá cae en el grupo que diga su texto
   («Módulo 13 - Hackear IT» va a Hackear IT) o en «Otras»: nunca desaparece. */

import { sinTildes } from "./crm";

const modulos = (desde: number, hasta: number, programa: string) =>
  Array.from({ length: hasta - desde + 1 }, (_, i) => `Módulo ${desde + i} - ${programa}`);

export interface GrupoDeOpciones { grupo: string; opciones: readonly string[] }

/* En el orden en que se muestran. «Sin programa» son los módulos de antes de separar por programa: se conservan porque hay
   alumnos con esos valores (Módulo 2: 28 alumnos). */
export const GRUPOS_FOLLOW_UP: readonly GrupoDeOpciones[] = [
  {
    grupo: "Estado",
    opciones: [
      "Onboarding", "Avanzando", "Avanza lento", "No avanzando", "No contesta", "No aplica recomendaciones", "Roadmap",
      "Take Home Challenge",
      /* Lili, 22/10: la reserva pagada por fuera de la app; mientras diga esto, no entra al seguimiento (lib/reservas.ts). */
      "Reserva",
    ],
  },
  {
    /* Lili, 21/12: «son follow up de hoy y se utilizan seguido». */
    grupo: "Pausas y llamadas",
    opciones: [
      "Pausó la mentoría", "Retomó después de la pausa", "Inicia luego de la demora",
      "Agendó llamada con el mentor", "Agendó llamada con el closer", "Agendó llamada con Lili",
    ],
  },
  { grupo: "Hackear IT", opciones: modulos(0, 12, "Hackear IT") },
  { grupo: "Hackear AI", opciones: [...modulos(1, 8, "Hackear AI"), "Contenido Hackear AI"] },
  {
    grupo: "Hackear Biz",
    opciones: [...Array.from({ length: 24 }, (_, i) => `Clase ${i + 1} - Hackear Biz`), "Clases de espiritualidad - Hackear Biz"],
  },
  { grupo: "CV y LinkedIn", opciones: ["Envié contacto de Aldana", "Se encuentra en revisión de CV y LinkedIn"] },
  {
    grupo: "Procesos de entrevistas",
    opciones: [
      "Se encuentra con entrevistas de RR. HH.", "Se encuentra con entrevistas técnicas", "Se encuentra con entrevistas culturales",
      "Con entrevistas",
    ],
  },
  {
    grupo: "Resultados y búsqueda laboral",
    opciones: [
      "Vio todo el contenido y no tiene resultados", "Vio todo el contenido y se encuentra con entrevistas",
      "Vio todo no tiene resultados", "Caso de éxito",
    ],
  },
  {
    grupo: "Renovación y cierre",
    /* Lili, 23/10: el que ya hay que llamar para venderle la renovación. «Outboarding» es el que deja «No renueva» y saca al alumno del servicio. */
    opciones: ["Agendar para resell", "Outboarding"],
  },
  { grupo: "Módulos sin programa", opciones: [...Array.from({ length: 13 }, (_, i) => `Módulo ${i}`), "Módulo IA"] },
];

export const GRUPO_OTRAS = "Otras";

export const FOLLOW_UPS_POR_DEFECTO: readonly string[] = GRUPOS_FOLLOW_UP.flatMap((g) => g.opciones);

/* Las recomendaciones que se le dan en un seguimiento (Liliana, 21/12): «qué orientación recibió cada alumno, qué recursos le
   recomendamos aprovechar y con quién debe comunicarse». Se eligen varias a la vez y quedan en el historial del seguimiento. */
export const RECOMENDACIONES_POR_DEFECTO: readonly string[] = [
  "Se recomienda inscribirse al simulacro de entrevistas",
  "Se recomienda participar en las clases de consulta",
  "Se recomienda escribirle a Nahuel por consultas técnicas",
  "Se recomienda escribirle a Aldana por consultas sobre CV y LinkedIn",
  "Se recomienda escribirle a Yari por consultas puntuales",
  "Se recomienda comunicarse con el closer",
];

const clave = (s: string) => sinTildes(s).replace(/[^a-z0-9]+/g, " ").trim();
const DE_LAS_DE_SIEMPRE = new Map<string, string>(GRUPOS_FOLLOW_UP.flatMap((g) => g.opciones.map((o) => [clave(o), g.grupo] as const)));

/** El grupo de una opción del Follow Up: el de la lista de siempre o, si la sumaron en Ajustes, el que diga su texto. */
export function grupoDeFollowUp(texto: string): string {
  const k = clave(texto ?? "");
  if (!k) return GRUPO_OTRAS;
  const fijo = DE_LAS_DE_SIEMPRE.get(k);
  if (fijo) return fijo;
  if (/hackear it$/.test(k)) return "Hackear IT";
  if (/hackear (ai|ia)$/.test(k)) return "Hackear AI";
  if (/hackear biz$/.test(k)) return "Hackear Biz";
  if (/\b(cv|linkedin|likendin)\b/.test(k)) return "CV y LinkedIn";
  if (/entrevista/.test(k)) return "Procesos de entrevistas";
  if (/\bpaus|\bdemora\b|\bagend\w* (una )?llamada\b/.test(k)) return "Pausas y llamadas";
  if (/resultado|caso de exito/.test(k)) return "Resultados y búsqueda laboral";
  if (/^modulo \d+$/.test(k)) return "Módulos sin programa";
  return GRUPO_OTRAS;
}

export interface OpcionAgrupada { valor: string; texto: string; grupo: string }

/** Las opciones de una lista, por grupo y en el orden de los grupos; adentro de cada grupo, en el orden de la lista.
 *  `actual` se suma si no está (un valor viejo del Airtable): elegir otro no lo hace desaparecer de la vista hasta cambiarlo. */
export function opcionesDeFollowUp(lista: readonly string[], actual?: string | null): OpcionAgrupada[] {
  const todas = actual?.trim() && !lista.includes(actual) ? [...lista, actual] : [...lista];
  const orden = [...GRUPOS_FOLLOW_UP.map((g) => g.grupo), GRUPO_OTRAS];
  return todas
    .map((o, i) => ({ valor: o, texto: o, grupo: grupoDeFollowUp(o), i }))
    .sort((a, b) => orden.indexOf(a.grupo) - orden.indexOf(b.grupo) || a.i - b.i)
    .map(({ valor, texto, grupo }) => ({ valor, texto, grupo }));
}
