import { sinTildes } from "./crm";
import { ESTADOS_CV } from "./revision-cv";
import { paisCon } from "./pais-de-telefono";
import { diaAInstante, diaDeNegocio } from "./dia-negocio";
import { rachasAHoy } from "./reportes";
import { edadDeDia, nacimientoDeRespuestas, RANGO_EDAD, respuestaPerfil } from "./perfil";
import {
  aplicarCorreccion, CLAVES_DE_LISTAS, configSeguimiento, diasEntre, indiceDeContactos, listasPropias, proximoContactoDe, seguimientoVacio,
  situacionDe, type SituacionSeguimiento,
} from "./seguimiento";
import { crearMotor, numeroComoValor, siNo, SI, NO, uno, varios, type ColumnaCs, type OrdenCs } from "./tabla-cs";
import { finConPausas, inicioReal, pausaEnCurso, pausasDelCiclo, pausasNormales } from "./pausas";
import { followUpDeReserva, precioDeLista, reservaSinCompletar, ventasDeReservaIncobrable } from "./reservas";
import { esVentaDeBaja } from "./contratos-de-baja";
import { indiceDeSituaciones, SITUACION_ALUMNO, situacionDelAlumno, terminoElServicio, type SituacionAlumno } from "./situacion-alumno";
import { alumnoDeResell, indiceDeAlumnos } from "./resell-alumno";
import { estadosDeResell, resellNoSePresento, resellResuelto } from "./resell-estado";
import { eleccionDeVigencia, estadoDelContrato, GARANTIA_EXTENDIDA, SEGUIMIENTO_PARA_LLAMADA, vigenciaAMano, type EstadoDelContrato } from "./vigencia-contrato";
import type {
  Alumno, ConfigSeguimiento, Contacto, Cuota, EstadoApp, ID, ListasCs, PausaServicio, Resell, SeguimientoAlumno, SesionUnoAUno, Testimonio, Venta,
} from "./types";

/* ==================================================================
   Customer Success según Lili (respuesta del 09/10): la lista de Clientes con
   las 29 columnas que ella lleva hoy en su Airtable, sus Testimonios y la
   Agenda de resells.

   Todo acá es puro (sin React ni base) para poder probarlo. Lo que ya sabe
   el alumno (nombre, mail, inicio) o su venta (closer, programa, plan de
   pago) no se vuelve a cargar: sale de donde está. Lo que sólo Customer
   Success lleva vive en `seguimiento_alumnos` (una fila por alumno), en
   `testimonios` y en `resells`.
   ================================================================== */

/* ---------- Las listas de opciones ---------- */

export const LISTAS_POR_DEFECTO: ListasCs = {
  stacks: ["Frontend", "Backend", "Full Stack", "Data Engineer", "Mobile Developer", "AI Engineer"],
  /* Lili, 22/10: «Hackear IT ahora es Hackear AI (incluye ambos + bonos)» y falta «Downsell». Los alumnos que ya tienen
     «Hackear IT» lo conservan (es lo que compraron) y se sigue viendo en su ficha. */
  programas: ["Hackear AI", "Downsell", "Hackear Biz", "Principals", "Principal Mastermind"],
  accesos: ["Completos", "Downsell", "Sin acceso"],
  followUps: [
    "Onboarding", ...Array.from({ length: 13 }, (_, i) => `Módulo ${i}`), "Módulo IA", "Take Home Challenge",
    "Avanzando", "No avanzando", "No contesta",
    /* Lili, 23/10: el que ya hay que llamar para venderle la renovación (etapa «Renovación», lib/panel-servicio.ts). */
    "Agendar para resell",
    /* Lili, 22/10. «Outboarding» también: es el que deja «No renueva» y saca al alumno del servicio. */
    "Roadmap", "Contenido Hackear AI", "Con entrevistas", "Caso de éxito", "No aplica recomendaciones", "Avanza lento",
    "Vio todo no tiene resultados", "Outboarding",
    /* Lili, 22/10: la reserva pagada por fuera de la app; mientras diga esto, no entra al seguimiento (lib/reservas.ts). */
    "Reserva",
  ],
  estadosContrato: ["Enviado", "Falta firma", "Firmado y subido a Drive"],
  garantias: [],
  /* «No se graba, porque no se concretó» (Lili, 19/11): la llamada de testimonio no se hizo y no se va a hacer; no es que no quiera. */
  followUpsTestimonio: ["Llamada agendada", "No agendada", "Pendiente de agendar", "No quiere grabar", "No se graba, porque no se concretó"],
  estadosVideo: ["Pendiente de subir", "Subido a Drive", "No quiso grabar", "Subido a YouTube"],
  quienGraba: ["Yari", "Mariano"],
  /* Cómo salió el pitch de renovación después del testimonio (Lili, 19/11): «Alumno activo» (no corresponde reventa: logró el objetivo con el
     contrato vigente), «Seguimiento» (no sabe si renueva y se le dan 24 hs para pensar), «No renueva / Outbording» (terminó el contrato; si es
     un alumno automatizado se le da de baja solo) y «Reservó» (dejó una reserva). «Renueva» se queda: es lo que pasa cuando compra. Vacío:
     todavía no se cargó (es lo que lo deja pendiente). */
  resellsTestimonio: ["Alumno activo", "Seguimiento", "No renueva / Outbording", "Reservó", "Renueva"],
  /* Los de «Estado» de la tabla «Agendas Resells» del Airtable (export del 09/10) más «No responde» (Mariano, 21/10) y «No se presentó» (Lili, 20/11):
     se eligen varios a la vez («No quiere renovar» + «Outbording»). */
  estadosResell: ["2da Agenda", "Upgrade a Hackear IA", "No quiere renovar", "Outbording", "Seguimiento", "Garantía Extendida", "Alumno vigente", "No responde", "No se presentó"],
  estadosCv: [...ESTADOS_CV],
};

/* Un testimonio que ya no se va a grabar: dijo que no, o la llamada de grabación no se concretó (Lili, 19/11). No queda nada para agendar,
   ni para pedirle el link: sale de «Testimonios por agendar» y de «Falta el link». */
export const FOLLOW_UP_NO_SE_CONCRETO = "No se graba, porque no se concretó";
/* «No quiere grabar» en el estado del video es como vino del Airtable; en la app se dice «No quiso grabar». */
const VIDEO_NO_QUIERE = ["no quiso grabar", "no quiere grabar"];
export function testimonioNoSeGraba(followUp: string | null | undefined, estadoVideo?: string | null): { motivo: "no-quiere" | "no-se-concreto" | "de-baja" } | null {
  const f = sinTildes(textoLimpio(followUp)).trim();
  if (f === sinTildes(FOLLOW_UP_NO_SE_CONCRETO)) return { motivo: "no-se-concreto" };
  if (f === sinTildes(FOLLOW_UP_DE_BAJA)) return { motivo: "de-baja" };
  if (f === "no quiere grabar" || VIDEO_NO_QUIERE.includes(sinTildes(textoLimpio(estadoVideo)).trim())) return { motivo: "no-quiere" };
  return null;
}

/* ---------- El testimonio de quien se dio de baja sin grabar (Lili, 30/11) ----------
   «Todos los testimonios outboarding sin agendar que ya queden como "no se grabó, está dado de baja" (hay muchos alumnos viejos que no
   grabaron y están de baja), así no quedan pendientes». No se escribe nada en la base: sale de la situación del alumno
   (lib/situacion-alumno.ts), como los activos. Así vale para los de antes y para los que pasen a Outboarding mañana, y si alguien vuelve
   al programa (renueva, se le reanudan los accesos) su testimonio vuelve solo a lo que decía («Pendiente de agendar»). */
export const FOLLOW_UP_DE_BAJA = "No se grabó, está dado de baja";

type DatosDeTestimonio = Pick<Testimonio, "followUp"> & Partial<Pick<Testimonio, "link" | "fechaGrabacion" | "estadoVideo">>;

/** ¿La llamada de grabación está agendada? («Agendado» es como vino del Airtable.) */
export const testimonioAgendado = (followUp: string | null | undefined): boolean => ["llamada agendada", "agendado"].includes(sinTildes(textoLimpio(followUp)).trim());

/** Sin agendar: ni se grabó (sin link, sin fecha y sin estado de video), ni se agendó, ni se sabe que no se va a grabar. */
export function testimonioSinAgendar(t: DatosDeTestimonio): boolean {
  return !textoLimpio(t.link) && !textoLimpio(t.fechaGrabacion) && !textoLimpio(t.estadoVideo)
    && !testimonioNoSeGraba(t.followUp, t.estadoVideo) && !testimonioAgendado(t.followUp);
}

/** Quedó sin agendar y el alumno se dio de baja: no queda nada pendiente. */
export const testimonioDeBaja = (t: DatosDeTestimonio, alumnoDeBaja: boolean): boolean => alumnoDeBaja && testimonioSinAgendar(t);

/** El Follow-up del testimonio como se muestra en todos lados. */
export const followUpDelTestimonio = (t: DatosDeTestimonio, alumnoDeBaja: boolean): string => (testimonioDeBaja(t, alumnoDeBaja) ? FOLLOW_UP_DE_BAJA : textoLimpio(t.followUp));

/* Qué guarda el testimonio cuando el closer cierra la llamada (y la base, al cargar el estado del resell: supabase/testimonio-completo.sql). */
export const RESELL_DE_TESTIMONIO = { activo: "Alumno activo", seguimiento: "Seguimiento", noRenueva: "No renueva / Outbording", reservo: "Reservó", renueva: "Renueva" } as const;

/* Las dos que no se ajustan: Firmado o Pendiente, y las sesiones con el mentor (0 a 3). */
/* «No se realizaba contrato» (Lili, 22/10): a las reservas y al Downsell de antes del 22/09 no se les hacía; hoy no tiene sentido
   hacérselo. No es un contrato pendiente: no entra en «Contrato sin firmar». */
export const NO_SE_HACIA_CONTRATO = "No se realizaba contrato";
export const CONTRATOS = ["Firmado", "Pendiente", NO_SE_HACIA_CONTRATO];
/* Desde cuándo se hace contrato a las reservas y al Downsell (Lili, 22/10: «de un mes para atrás no se hacían»). */
export const CONTRATO_RESERVA_DOWNSELL_DESDE = "2026-09-22";
export const SESIONES_MENTOR = [0, 1, 2, 3];
/* Lo que dura cada programa (Lili): es lo que se sugiere al cargar uno y lo que la base le pone a la ficha cuando una compra nueva pasa a
   ser el servicio del alumno (26/11: «todos los que renuevan Principals, el contrato es por 12 meses»; la misma tabla está en
   supabase/renovacion-deja-la-ficha-26-11.sql → meses_de_programa, y pruebas/renovacion-deja-la-ficha-26-11.test.ts las compara). */
export const DURACION_POR_PROGRAMA: Record<string, number> = {
  "Hackear IT": 3, "Hackear Biz": 6, Principals: 12, "Principal Mastermind": 12,
};
export const DURACION_POR_DEFECTO = 3;
/** Los meses de un programa, se haya escrito como se haya escrito («PRINCIPALS», «Principals Mastermind»). */
export const mesesDePrograma = (programa: string): number => DURACION_POR_PROGRAMA[familiaDePrograma(programa)] ?? DURACION_POR_DEFECTO;
/* Desde cuántas semanas sin reportar se lo da por inactivo. */
export const SEMANAS_PARA_INACTIVO = 3;

const textoLimpio = (x: unknown): string => (typeof x === "string" ? x.trim() : "");

/** Las listas que se usan: las de Ajustes (las que tengan algo) y, de las demás, las de Lili. */
export function listasCs(c?: Pick<ConfigSeguimiento, "listas"> | null): ListasCs {
  const propias = listasPropias(c?.listas) ?? {};
  const out = {} as Record<string, string[]>;
  for (const k of CLAVES_DE_LISTAS) out[k] = propias[k] ?? [...LISTAS_POR_DEFECTO[k]];
  return out as unknown as ListasCs;
}

/** El valor de una lista que corresponde a un texto cualquiera («full stack» → «Full Stack»), o el texto tal cual. */
export function valorDeLista(texto: string, lista: readonly string[]): string {
  const t = textoLimpio(texto);
  if (!t) return "";
  const clave = (s: string) => sinTildes(s).replace(/[^a-z0-9]+/g, "");
  const k = clave(t);
  const exacta = lista.find((x) => clave(x) === k);
  if (exacta) return exacta;
  /* «Full Stack Developer» es «Full Stack»; «no quiere» es «No quiere grabar»: si una sola opción contiene al texto
     (o está contenida en él) es esa; si son varias, no se adivina y queda el texto tal cual. */
  if (k.length >= 4) {
    const cerca = lista.filter((x) => clave(x).includes(k) || (clave(x).length >= 4 && k.includes(clave(x))));
    if (cerca.length === 1) return cerca[0];
  }
  return t;
}

/* ---------- Números, días y textos que llegan de la base o de un archivo ---------- */

export function aNumero(x: unknown): number | null {
  if (x === null || x === undefined || x === "") return null;
  const n = typeof x === "number" ? x : Number(String(x).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
const aDia = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);
const aBool = (x: unknown): boolean => x === true || x === "true" || x === "t" || x === 1;
/* Las sesiones 1 a 1 como vinieron de la base (jsonb): sólo las que tienen día; lo demás, texto limpio. */
function sesionesNormales(x: unknown): SesionUnoAUno[] {
  if (!Array.isArray(x)) return [];
  return x.filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === "object" && typeof (s as { fecha?: unknown }).fecha === "string")
    .map((s) => ({
      id: String(s.id ?? ""), fecha: String(s.fecha).slice(0, 10), con: String(s.con ?? ""), notas: String(s.notas ?? ""),
      grabacion: String(s.grabacion ?? ""), creadoEn: String(s.creadoEn ?? ""), creadoPor: String(s.creadoPor ?? ""),
      /* La de Calendly dice de qué llamada salió: sin esto, guardar la ficha la soltaba de su llamada. */
      ...(typeof s.sesionId === "string" && s.sesionId ? { sesionId: s.sesionId } : {}),
    }));
}

function aListaDeTextos(x: unknown): string[] {
  let v = x;
  if (typeof v === "string" && v.trim().startsWith("[")) { try { v = JSON.parse(v); } catch { v = []; } }
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const s of v) { const t = textoLimpio(s); if (t && !out.includes(t)) out.push(t); }
  return out;
}

/* Cuántos meses se pueden poner de duración; las sesiones con el mentor; la edad: fuera de eso es un error de carga. */
export const ENTRE = { duracion: [1, 60], mentor: [0, 10], edad: RANGO_EDAD } as const;
const dentro = (n: number | null, [min, max]: readonly [number, number]) => (n !== null && n >= min && n <= max ? n : null);

/** Los otros mails de un alumno: una lista (o un texto con comas, espacios o renglones), sin repetir y en minúscula; lo que no parece un mail se descarta. */
export function otrosMailsDe(x: unknown, principal = ""): string[] {
  const crudo = Array.isArray(x) ? x.map(String) : typeof x === "string" ? x.split(/[,;\s]+/) : [];
  const ya = principal.trim().toLowerCase();
  return [...new Set(crudo.map((t) => t.trim().toLowerCase()).filter((t) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t) && t !== ya))];
}

/** La ficha de un alumno completa: lo que falte (una fila de antes, o una base sin el SQL nuevo) queda vacío. */
export function seguimientoCompleto(
  s: Partial<SeguimientoAlumno> & Pick<SeguimientoAlumno, "alumnoId">, cfg: ConfigSeguimiento,
): SeguimientoAlumno {
  const base = seguimientoVacio(s.alumnoId, cfg, s.actualizadoEn);
  const dado = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as Partial<SeguimientoAlumno>;
  const m = { ...base, ...dado } as SeguimientoAlumno;
  const rm = (dado.reporteManual ?? null) as Partial<NonNullable<SeguimientoAlumno["reporteManual"]>> | null;
  return {
    ...m,
    id: m.id || base.id,
    numero: aNumero(m.numero), edad: aNumero(m.edad), nacimiento: aDia(m.nacimiento), otrosMails: otrosMailsDe(m.otrosMails),
    telefono: textoLimpio(m.telefono), stack: textoLimpio(m.stack), dni: textoLimpio(m.dni), domicilio: textoLimpio(m.domicilio),
    programas: aListaDeTextos(m.programas), planDePago: textoLimpio(m.planDePago),
    duracionMeses: aNumero(m.duracionMeses), fechaEgreso: aDia(m.fechaEgreso), sesionesMentor: aNumero(m.sesionesMentor),
    ...(m.egresoDelInicio !== undefined ? { egresoDelInicio: aDia(m.egresoDelInicio) } : {}),
    sesionesUnoAUno: sesionesNormales(m.sesionesUnoAUno),
    pausas: pausasNormales(m.pausas),
    contactoInicial: aDia(m.contactoInicial), contactoSemana: aDia(m.contactoSemana),
    acceso: textoLimpio(m.acceso), followUp: textoLimpio(m.followUp), garantia: textoLimpio(m.garantia),
    accesoWhatsapp: aBool(m.accesoWhatsapp), accesoZoom: aBool(m.accesoZoom), accesoWibo: aBool(m.accesoWibo),
    contratoFirmado: textoLimpio(m.contratoFirmado), estadoContrato: textoLimpio(m.estadoContrato),
    closerNombre: textoLimpio(m.closerNombre), responsableCv: textoLimpio(m.responsableCv),
    notas: typeof m.notas === "string" ? m.notas : "",
    reporteManual: rm && typeof rm === "object"
      ? {
          completo: aBool(rm.completo), activo: rm.activo === undefined ? true : aBool(rm.activo),
          semanasSin: Math.max(0, Math.round(aNumero(rm.semanasSin) ?? 0)), en: aDia(rm.en) ?? "",
        }
      : null,
  };
}

/** Un testimonio con todas sus columnas: los del primer modelo (pedido / grabado / publicado) pasan a las nuevas. */
export function testimonioNormal(t: Partial<Testimonio> & Pick<Testimonio, "id" | "alumnoId">): Testimonio {
  const viejo = t.estado;
  const followUp = textoLimpio(t.followUp) || (viejo ? (viejo === "pedido" ? "Pendiente de agendar" : "Llamada agendada") : "");
  const estadoVideo = textoLimpio(t.estadoVideo) || (viejo === "grabado" ? "Pendiente de subir" : viejo === "publicado" ? "Subido a YouTube" : "");
  const fechaGrabacion = aDia(t.fechaGrabacion) ?? (viejo === "grabado" || viejo === "publicado" ? aDia(t.fecha) : null);
  return {
    id: t.id, alumnoId: t.alumnoId, followUp, fechaGrabacion,
    conQuien: textoLimpio(t.conQuien), resell: textoLimpio(t.resell), estadoVideo, link: textoLimpio(t.link),
    tecnologias: textoLimpio(t.tecnologias), situacionPrevia: typeof t.situacionPrevia === "string" ? t.situacionPrevia : "",
    situacionActual: typeof t.situacionActual === "string" ? t.situacionActual : "",
    notas: typeof t.notas === "string" ? t.notas : "", creadoEn: t.creadoEn ?? new Date().toISOString(),
  };
}

/** Un resell con todas sus columnas. */
export function resellNormal(r: Partial<Resell> & Pick<Resell, "id">): Resell {
  return {
    id: r.id, sesionId: r.sesionId ?? null, fechaHora: typeof r.fechaHora === "string" ? r.fechaHora : new Date().toISOString(),
    nombre: textoLimpio(r.nombre), email: textoLimpio(r.email), telefono: textoLimpio(r.telefono), closer: textoLimpio(r.closer),
    estado: textoLimpio(r.estado), cashCollect: aNumero(r.cashCollect), casoDeExito: aBool(r.casoDeExito),
    notas: typeof r.notas === "string" ? r.notas : "", grabacion: textoLimpio(r.grabacion), cancelada: aBool(r.cancelada),
    testimonio: RESULTADOS_TESTIMONIO.includes(r.testimonio as (typeof RESULTADOS_TESTIMONIO)[number]) ? r.testimonio : "",
    linkTestimonio: textoLimpio(r.linkTestimonio), linkPitch: textoLimpio(r.linkPitch),
    resultadoAlumno: RESULTADOS_ALUMNO.includes(r.resultadoAlumno as (typeof RESULTADOS_ALUMNO)[number]) ? r.resultadoAlumno : "",
    origen: r.origen === "calendly" || r.origen === "importado" ? r.origen : "manual",
    /* Sólo si lo trae: sin el dato no se manda, y guardar la agenda no lo borra en la base. */
    ...(typeof r.agendadoEn === "string" && r.agendadoEn ? { agendadoEn: r.agendadoEn } : {}),
    /* El vínculo con la persona lo pone la base: se conserva tal cual viene y no se manda vacío. */
    ...(typeof r.alumnoId === "string" && r.alumnoId ? { alumnoId: r.alumnoId } : {}),
    ...(typeof r.contactoId === "string" && r.contactoId ? { contactoId: r.contactoId } : {}),
    creadoEn: r.creadoEn ?? new Date().toISOString(), actualizadoEn: r.actualizadoEn ?? new Date().toISOString(),
    actualizadoPor: textoLimpio(r.actualizadoPor),
  };
}

/* ---------- Lo que se calcula de la venta y de los días ---------- */

/** El programa que sugiere el nombre de un servicio («Mentoría» es Hackear IT). Sólo una sugerencia: Customer Success la confirma. */
export function programasDeTexto(texto: string, lista: readonly string[] = LISTAS_POR_DEFECTO.programas): string[] {
  const t = sinTildes(textoLimpio(texto));
  if (!t) return [];
  const exacto = lista.find((p) => sinTildes(p) === t);
  if (exacto) return [exacto];
  const elegir = (re: RegExp, nombre: string) => (re.test(t) ? [lista.find((p) => sinTildes(p) === sinTildes(nombre)) ?? nombre] : []);
  return [
    ...elegir(/mastermind/, "Principal Mastermind"),
    ...(/mastermind/.test(t) ? [] : elegir(/principal/, "Principals")),
    ...elegir(/\bbiz\b|business/, "Hackear Biz"),
    ...elegir(/hackear\s*it|mentoria/, "Hackear IT"),
  ];
}

/* ---------- El programa contratado, con un solo nombre (Lili, 19/11) ----------
   El programa es un texto libre de la ficha y llegó escrito de muchas formas: «HACKEAR IA» (220 alumnos), «Hackear AI» (40), «DOWNSELL»
   y «Downsell», «Hackear IA MID»… Para FILTRAR y para dividir las listas del panel hace falta un solo nombre por programa, sin tocar lo
   que cada alumno tiene cargado. Lili separa a los alumnos viejos (Hackear IT, con su contemplación y su garantía extendida) de los
   nuevos (Hackear AI) y del Downsell, que no las tienen: no son el mismo programa aunque el formulario semanal sea el mismo. */

/** El nombre de siempre de un programa: «HACKEAR IA» y «Hackear AI» son «Hackear AI»; «DOWNSELL», «Downsell». Lo que no se reconoce queda como se escribió. */
export function familiaDePrograma(texto: string): string {
  const original = textoLimpio(texto);
  const t = sinTildes(original).replace(/\s+/g, " ");
  if (!t) return "";
  if (/downsell/.test(t)) return /plus/.test(t) ? "Downsell Plus+" : "Downsell";
  if (/\bmid\b/.test(t)) return "Hackear IA MID";
  if (/mastermind/.test(t)) return "Principal Mastermind";
  if (/principal/.test(t)) return "Principals";
  if (/\bbiz\b|business/.test(t)) return "Hackear Biz";
  if (/\bia\b|\bai\b/.test(t)) return "Hackear AI";
  if (/\bit\b|mentoria/.test(t)) return "Hackear IT";
  return original;
}

/** Los programas de un alumno con su nombre de siempre, sin repetir y en el orden en que están cargados («Hackear Biz · HACKEAR IA» → Hackear Biz, Hackear AI). */
export function familiasDePrograma(programas: string | readonly string[] | null | undefined): string[] {
  const lista = typeof programas === "string" ? programas.split(" · ") : programas ?? [];
  return [...new Set(lista.map(familiaDePrograma).filter(Boolean))];
}

/** Sin programa cargado: el grupo de los que no se pudo saber. */
export const SIN_PROGRAMA = "Sin programa";

/** Los programas de un alumno para filtrar: los suyos con su nombre de siempre o, si no tiene ninguno, «Sin programa». */
export const familiasParaFiltrar = (programas: string | readonly string[] | null | undefined): string[] => {
  const f = familiasDePrograma(programas);
  return f.length ? f : [SIN_PROGRAMA];
};

/* El orden en que se ofrecen: primero los de siempre (como los nombra Lili), después lo que haya escrito alguien, y al final «Sin programa». */
const ORDEN_DE_PROGRAMAS = ["Hackear IT", "Hackear AI", "Downsell", "Downsell Plus+", "Hackear IA MID", "Hackear Biz", "Principals", "Principal Mastermind"];

/** Cuántos alumnos hay de cada programa (uno que cursa dos cuenta en los dos), para ofrecerlos en el filtro. Cada alumno trae sus programas. */
export function opcionesDePrograma(porAlumno: readonly (string | readonly string[] | null | undefined)[]): { programa: string; n: number }[] {
  const n = new Map<string, number>();
  for (const programas of porAlumno) for (const f of familiasParaFiltrar(programas)) n.set(f, (n.get(f) ?? 0) + 1);
  const peso = (p: string) => (p === SIN_PROGRAMA ? 1e6 : ORDEN_DE_PROGRAMAS.includes(p) ? ORDEN_DE_PROGRAMAS.indexOf(p) : 1000);
  return [...n].map(([programa, cuantos]) => ({ programa, n: cuantos }))
    .sort((a, b) => peso(a.programa) - peso(b.programa) || a.programa.localeCompare(b.programa, "es"));
}

/** Los programas y la duración de un alumno: los de su ficha o, si no están, los que sugiere su venta (el producto o el plan). */
export function programasYDuracion(
  seg: Pick<SeguimientoAlumno, "programas" | "duracionMeses">, productoOPlan: string, lista: readonly string[],
): { programas: string[]; programasSug: string[]; duracion: number | null; duracionSug: number | null } {
  const programasSug = seg.programas.length ? [] : programasDeTexto(productoOPlan, lista);
  const programas = seg.programas.length ? seg.programas : programasSug;
  const duracionSug = seg.duracionMeses === null && programas.length ? mesesDePrograma(programas[0]) : null;
  return { programas, programasSug, duracion: seg.duracionMeses ?? duracionSug, duracionSug };
}

/** El fin del programa de un alumno, el mismo de «Fecha de egreso» en Clientes (sin el caso de la reserva, que no arrancó):
 *  lo usa también la pasada que le saca los accesos en el outboarding (lib/outboarding-servidor.ts). */
export function finDelPrograma(inicio: string, seg: SeguimientoAlumno, productoOPlan: string, lista: readonly string[]): string | null {
  return egresoDelPrograma(inicio, egresoDeEsteCiclo(inicio, seg), programasYDuracion(seg, productoOPlan, lista).duracion, seg.pausas ?? []);
}

/** El fin guardado, si es de ESTE ciclo; null si se escribió para otro inicio. LA RAÍZ del 24/11: al renovar, el inicio pasa a la fecha de
    la compra pero el fin del programa anterior quedaba guardado y, si caía después del inicio nuevo (Juan Ignacio: Upgrade AI hasta el 18/12,
    Principals desde el 24/11), la app lo tomaba como escrito a mano y el outboarding le iba a sacar los accesos ese día. Ahora cada fin lleva
    el inicio para el que se escribió (`egresoDelInicio`) y la base sella como del ciclo anterior el que no lo tenga cuando el inicio avanza
    (supabase/egreso-de-cada-ciclo-24-11.sql). */
export function egresoDeEsteCiclo(inicio: string, seg: Pick<SeguimientoAlumno, "fechaEgreso" | "egresoDelInicio">): string | null {
  const de = seg.egresoDelInicio ? seg.egresoDelInicio.slice(0, 10) : null;
  return de && inicio && de !== inicio.slice(0, 10) ? null : seg.fechaEgreso;
}

/** Lo que se guarda al escribir el fin del programa: la fecha y el inicio para el que vale (vacía, sin marca). */
export function conEgresoEscrito(fecha: string | null, inicio: string): Pick<SeguimientoAlumno, "fechaEgreso" | "egresoDelInicio"> {
  return { fechaEgreso: fecha, egresoDelInicio: fecha && inicio ? inicio.slice(0, 10) : null };
}

/** El fin que calcula la app solo: el inicio más la duración, sin demoras ni pausas (null si falta alguno de los dos). */
export const egresoAutomatico = (inicio: string, duracion: number | null): string | null =>
  inicio && duracion !== null ? sumarMeses(inicio, duracion) : null;

/** ¿El egreso guardado lo escribió una persona? Sí cuando no es el que calcula la app (inicio + duración). Uno igual al calculado es
    el automático y se corre con la demora y las pausas; uno distinto es la fecha definitiva (Lili, 28/10: Javier Hernández, inicio
    5/8 con 60 días de demora y 45 de pausa, termina el 20/02; ella escribió «20/02» y la app lo corría otros 106 días). */
export function egresoEscritoAMano(inicio: string, egresoPropio: string | null, duracion: number | null): boolean {
  const auto = egresoAutomatico(inicio, duracion);
  return egresoPropio !== null && auto !== null && egresoPropio !== auto && !egresoDeOtroCiclo(inicio, egresoPropio);
}

/** Un egreso guardado que cae antes (o el mismo día) del inicio es del programa anterior: el alumno renovó y el inicio pasó a la
    fecha de la renovación (lib/alumnos.ts → alumnoRenovadoPor). No es la fecha definitiva del programa nuevo. */
const egresoDeOtroCiclo = (inicio: string, egresoPropio: string | null): boolean => Boolean(inicio && egresoPropio && egresoPropio <= inicio);

/** El fin del programa: la fecha escrita a mano tal cual (es la definitiva) o, si no, el inicio más la duración corrido por la demora de
 *  inicio y las pausas (lib/pausas.ts); calculado, la demora corre los meses enteros. */
export function egresoDelPrograma(inicio: string, egresoGuardado: string | null, duracion: number | null, todasLasPausas: readonly PausaServicio[]): string | null {
  const egresoPropio = egresoDeOtroCiclo(inicio, egresoGuardado) ? null : egresoGuardado;
  if (egresoEscritoAMano(inicio, egresoPropio, duracion)) return egresoPropio;
  const base = egresoPropio ?? egresoAutomatico(inicio, duracion);
  const pausas = pausasDelCiclo(todasLasPausas, inicio);
  if (!inicio || !pausas.length) return base;
  return finConPausas(inicio, base, pausas, egresoPropio === null && duracion !== null ? (desde) => sumarMeses(desde, duracion) : undefined);
}

/** «2026-09-30» más n meses, sin pasarse del fin de mes (30/09 + 5 meses = 28/02). */
export function sumarMeses(dia: string, n: number): string {
  const [a, m, d] = dia.slice(0, 10).split("-").map(Number);
  const mes0 = (m - 1) + n;
  const anio = a + Math.floor(mes0 / 12);
  const mes = ((mes0 % 12) + 12) % 12;
  const finDeMes = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(d, finDeMes))).toISOString().slice(0, 10);
}

/** Cómo paga, según las cuotas de su venta: «Pago único» o «3 cuotas» (con «+ reserva» si dejó una seña). */
export function planDePagoDe(cuotas: readonly { esReserva: boolean; estado: string }[]): string {
  const regulares = cuotas.filter((c) => !c.esReserva && c.estado !== "cancelada").length;
  const reserva = cuotas.some((c) => c.esReserva && c.estado !== "cancelada");
  if (regulares === 0) return reserva ? "Reserva" : "";
  return `${regulares === 1 ? "Pago único" : `${regulares} cuotas`}${reserva ? " + reserva" : ""}`;
}

/** El próximo N.º de alumno: el más alto que hay más uno. */
export function siguienteNumero(seguimientos: readonly Pick<SeguimientoAlumno, "numero">[]): number {
  let max = 0;
  for (const s of seguimientos) { const n = aNumero(s.numero); if (n !== null && n > max) max = Math.floor(n); }
  return max + 1;
}

/** El reporte semanal de un alumno: de sus reportes si los tiene; si no, lo que se marcó a mano; si no, sin datos. */
export type EstadoReporte = "Al día" | "Atrasado" | "Inactivo" | "Sin datos";
export const ORDEN_REPORTE: EstadoReporte[] = ["Inactivo", "Atrasado", "Al día", "Sin datos"];
export interface ReporteDeCliente { estado: EstadoReporte; semanasSin: number | null; origen: "reportes" | "manual" | "sin-datos" }

export function reporteDeCliente(
  alumno: Pick<Alumno, "estado">, seg: Pick<SeguimientoAlumno, "reporteManual">, tuvoReportes: boolean, racha: number | undefined,
): ReporteDeCliente {
  if (tuvoReportes) {
    /* La racha sólo existe para quien debe reportar (activos y pausados). */
    if (racha === undefined) return { estado: "Sin datos", semanasSin: null, origen: "reportes" };
    return {
      estado: racha === 0 ? "Al día" : racha >= SEMANAS_PARA_INACTIVO ? "Inactivo" : "Atrasado",
      semanasSin: racha, origen: "reportes",
    };
  }
  const m = seg.reporteManual;
  if (!m) return { estado: "Sin datos", semanasSin: null, origen: "sin-datos" };
  /* Del Airtable vienen 583 con «completo» sin marcar y 0 semanas sin reportar: decía «Atrasado» con «0 semanas»
     al lado (stress test del 20/10). Si no le falta ninguna semana, está al día. */
  const debe = m.completo ? 0 : m.semanasSin ?? 0;
  return {
    estado: !m.activo ? "Inactivo" : debe === 0 ? "Al día" : "Atrasado",
    semanasSin: debe, origen: "manual",
  };
}

/* ---------- La fila de un cliente ---------- */

export interface FilaCliente {
  /* El id del alumno. */
  id: ID;
  alumno: Alumno;
  seg: SeguimientoAlumno;
  /* ¿Ya tiene su fila de seguimiento en la base? */
  tieneSeg: boolean;
  contacto?: Contacto;
  venta?: Venta;

  numero: number | null;
  nombre: string;
  email: string;
  telefono: string;
  pais: string;
  edad: number | null;
  edadSugerida: boolean;
  /* La fecha de nacimiento: si está, la edad sale de ahí. */
  nacimiento: string | null;
  otrosMails: string[];
  stack: string;
  dni: string;
  domicilio: string;
  inicio: string;
  egreso: string | null;
  egresoSugerido: boolean;
  /* Sólo pagó la reserva, o su Follow Up dice «Reserva» (lib/reservas.ts): todavía no arrancó. */
  enReserva: boolean;
  /* El contrato no se cargó y es una reserva o un Downsell de antes de que se hiciera contrato: se sugiere «No se realizaba contrato». */
  contratoSugerido: boolean;
  /* El día en que arranca de verdad: el ingreso o, con demora de inicio, el día en que termina la demora (lib/pausas.ts). */
  inicioReal: string;
  /* Todavía no empezó a cursar (demora de inicio, o un contrato que arranca más adelante). Una reserva va aparte: `enReserva`. */
  porArrancar: boolean;
  /* La demora o la pausa en curso, si hay. */
  pausa: PausaServicio | null;
  programas: string[];
  programasSugeridos: boolean;
  plan: string;
  planSugerido: boolean;
  duracion: number | null;
  duracionSugerida: boolean;
  mentor: number | null;
  comentarios: string;
  contactoInicial: string | null;
  contactoSemana: string | null;
  acceso: string;
  followUp: string;
  garantia: string;
  wpp: boolean;
  zoom: boolean;
  wibo: boolean;
  contrato: string;
  estadoContrato: string;
  closer: string;
  /* El closer sale de la venta: se cambia desde la venta, no acá. */
  closerDeVenta: boolean;
  reporte: ReporteDeCliente;
  ultimoContacto: string | null;
  proximo: string;
  atraso: number;
  situacion: SituacionSeguimiento;
  cadencia: number;
  intentos: number;
  cv: boolean;
  linkedin: boolean;
  responsableCv: string;
  estadoAlumno: string;
  /* En qué está de verdad (lib/situacion-alumno.ts): la regla única con la que se cuentan los activos en toda la app. */
  situacionAlumno: SituacionAlumno;
  /* El estado del contrato hoy: vigente, garantía extendida, en seguimiento para agendar llamada, vencido o finalizado (lib/vigencia-contrato.ts). */
  vigencia: EstadoDelContrato;
  etapa: string;
  /* Cómo viene su testimonio: el estado del video, o dónde va la llamada, o «Sin testimonio». */
  testimonio: string;
}

export const ESTADO_ALUMNO_TEXTO: Record<Alumno["estado"], string> = {
  activo: "Activo", pausado: "Pausado", graduado: "Egresado", baja: "Baja",
};
export const SIN_TESTIMONIO = "Sin testimonio";

/** La edad hoy de quien nació en `nacimiento` (aaaa-mm-dd). null si no hay fecha o no es creíble (ENTRE.edad). */
export function edadDeNacimiento(nacimiento: string | null | undefined, hoy: string): number | null {
  return edadDeDia(nacimiento, hoy);
}

/** Lo que falta en una fecha de nacimiento, en palabras (o null). */
export function problemaDeNacimiento(v: string, hoy: string): string | null {
  /* Un día que existe: «1993-02-30» tiene la forma pero no es un día. */
  const real = esDia(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
  if (!real) return "La fecha de nacimiento tiene que ser un día válido.";
  if (v > hoy) return "La fecha de nacimiento no puede ser en el futuro.";
  if (edadDeNacimiento(v, hoy) === null) return `Con esa fecha tendría una edad fuera de ${ENTRE.edad[0]} a ${ENTRE.edad[1]} años: revisala.`;
  return null;
}

const edadDeTexto = (t: string | undefined): number | null => {
  const m = /\d{1,3}/.exec(t ?? "");
  return dentro(m ? Number(m[0]) : null, ENTRE.edad);
};

/** Una fila por alumno, con todo lo que Customer Success lleva (y lo que se sabe de su venta y de la persona). */
export function filasClientes(e: EstadoApp, hoy: string): FilaCliente[] {
  const cfg = configSeguimiento(e.ajustes.seguimiento);
  const listas = listasCs(e.ajustes.seguimiento);
  const contactoDe = indiceDeContactos(e);
  const segPorAlumno = new Map((e.seguimientos ?? []).map((s) => [s.alumnoId, s] as const));
  const ventas = new Map(e.ventas.map((v) => [v.id, v] as const));
  const equipo = new Map(e.equipo.map((m) => [m.id, m.nombre] as const));
  const productos = new Map(e.productos.map((p) => [p.id, p.nombre] as const));
  const etapas = new Map((e.etapasServicio ?? []).map((x) => [x.id, x.nombre] as const));
  const primeraEtapa = [...(e.etapasServicio ?? [])].sort((a, b) => a.orden - b.orden)[0]?.nombre ?? "";
  const rachas = rachasAHoy(e);
  const conReportes = new Set(e.reportes.map((r) => r.alumnoId));

  const precioDe = precioDeLista(e);
  const reservasIncobrables = ventasDeReservaIncobrable(e.cuotas);
  const cuotasDe = new Map<ID, Pick<Cuota, "monto" | "esReserva" | "estado" | "notas">[]>();
  for (const c of e.cuotas) {
    const l = cuotasDe.get(c.ventaId);
    if (l) l.push(c); else cuotasDe.set(c.ventaId, [c]);
  }
  /* La edad que contestó al agendar, si la cuenta puede leer las llamadas (Customer Success no): la última de cada persona. */
  const ultimaLlamada = new Map<ID, { inicia: string; respuestas?: { pregunta: string; respuesta: string }[] }>();
  for (const s of e.sesiones) {
    if (!s.contactoId || !s.respuestas?.length) continue;
    const antes = ultimaLlamada.get(s.contactoId);
    if (!antes || s.inicia > antes.inicia) ultimaLlamada.set(s.contactoId, s);
  }
  const testimonioDe = new Map<ID, Testimonio>();
  for (const t0 of e.testimonios ?? []) {
    const t = testimonioNormal(t0);
    const antes = testimonioDe.get(t.alumnoId);
    if (!antes || t.creadoEn > antes.creadoEn) testimonioDe.set(t.alumnoId, t);
  }

  return e.alumnos.map((a): FilaCliente => {
    const guardado = segPorAlumno.get(a.id);
    const seg = seguimientoCompleto(guardado ?? { alumnoId: a.id }, cfg);
    const contacto = contactoDe(a);
    const venta = a.ventaId ? ventas.get(a.ventaId) : undefined;
    const inicio = diaDeNegocio(a.inicio) || "";
    const producto = venta?.productoId ? productos.get(venta.productoId) ?? "" : "";

    const { programas, programasSug, duracion, duracionSug } = programasYDuracion(seg, producto || a.plan, listas.programas);
    /* Sólo una reserva (lib/reservas.ts): no entra al seguimiento hasta que pague lo que falta. */
    const enReserva = Boolean(venta && reservaSinCompletar(cuotasDe.get(venta.id) ?? [], precioDe(venta.id))) || followUpDeReserva(seg.followUp);
    const egresoPropio = egresoDeEsteCiclo(inicio, seg);
    /* La reserva todavía no arrancó: no se le calcula el fin (inicio más duración) hasta que pague lo que falta. Las
       reservas de junio y julio figuraban «se les terminó el contrato» (Lili, 23/10). Un egreso cargado a mano se respeta. */
    const egreso = enReserva && egresoPropio === null ? null : egresoDelPrograma(inicio, egresoPropio, duracion, seg.pausas ?? []);
    const arranca = inicio ? inicioReal(inicio, seg.pausas ?? []) : "";
    const pausa = pausaEnCurso(seg.pausas ?? [], hoy);

    /* «Reserva» a secas en el Plan de pago, con la reserva ya completada, es de cuando era sólo la reserva (Lili, 13/11: Fernando Cabrera
       reservó el 12/9, pagó todo el 27/9 y el plan seguía diciendo «Reserva»): se muestra lo que dicen sus cuotas. Un plan escrito de otra
       forma («Reserva + 3 cuotas de 500») no se toca. */
    const planDeReservaVencido = !enReserva && /^reserva[\s.]*$/.test(seg.planDePago.trim().toLowerCase());
    const planSug = seg.planDePago && !planDeReservaVencido ? "" : venta ? planDePagoDe(cuotasDe.get(venta.id) ?? []) : "";
    const planActualizado = planDeReservaVencido && planSug !== "" && planSug.toLowerCase() !== "reserva";
    const llamada = contacto ? ultimaLlamada.get(contacto.id) : undefined;
    const edadNac = edadDeNacimiento(seg.nacimiento, hoy);
    const edadSug = edadNac === null && seg.edad === null ? (edadDeTexto(respuestaPerfil(llamada?.respuestas, "edad")) ?? edadDeNacimiento(nacimientoDeRespuestas(llamada?.respuestas), hoy)) : null;

    const closerVenta = venta?.closerId ? equipo.get(venta.closerId) ?? "" : "";
    /* A las reservas y al Downsell de antes del 22/09 no se les hacía contrato: no es un contrato pendiente. */
    const esDownsell = /downsell/i.test(producto || a.plan || "");
    const contratoSug = !seg.contratoFirmado && inicio !== "" && inicio < CONTRATO_RESERVA_DOWNSELL_DESDE && (enReserva || esDownsell)
      ? NO_SE_HACIA_CONTRATO : "";
    /* Antes de arrancar o en pausa no toca el contacto de seguimiento: el próximo es el día en que arranca o retoma (la regla, en
       seguimiento.ts → proximoContactoDe). */
    const proximo = proximoContactoDe(seg, a, hoy, cfg.contarDesde).dia;
    const atraso = diasEntre(proximo, hoy);
    const testimonio = testimonioDe.get(a.id);
    const ventaDeBaja = Boolean(venta && esVentaDeBaja(venta.estado));
    const reservaIncobrable = Boolean(a.ventaId && reservasIncobrables.has(a.ventaId));
    const situacionAlumno = situacionDelAlumno({ estado: a.estado, followUp: seg.followUp, enReserva, ventaDeBaja, reservaIncobrable });

    return {
      id: a.id, alumno: a, seg, tieneSeg: Boolean(guardado), contacto, venta,
      numero: seg.numero, nombre: a.nombre, email: a.email,
      telefono: (contacto?.telefono ?? "").trim() || seg.telefono,
      pais: paisCon((a.pais ?? "").trim() || (contacto?.pais ?? "").trim(), (contacto?.telefono ?? "").trim() || seg.telefono),
      edad: edadNac ?? seg.edad ?? edadSug, edadSugerida: edadNac === null && seg.edad === null && edadSug !== null, nacimiento: seg.nacimiento,
      otrosMails: seg.otrosMails, stack: seg.stack, dni: seg.dni, domicilio: seg.domicilio,
      inicio, egreso, egresoSugerido: egresoPropio === null && egreso !== null, inicioReal: arranca, porArrancar: !enReserva && arranca > hoy, pausa,
      programas, programasSugeridos: programasSug.length > 0,
      plan: planActualizado ? planSug : seg.planDePago || planSug, planSugerido: (!seg.planDePago || planActualizado) && planSug !== "",
      duracion, duracionSugerida: duracionSug !== null,
      mentor: seg.sesionesMentor, comentarios: seg.notas,
      contactoInicial: seg.contactoInicial, contactoSemana: seg.contactoSemana,
      acceso: seg.acceso, followUp: seg.followUp, garantia: seg.garantia,
      wpp: seg.accesoWhatsapp, zoom: seg.accesoZoom, wibo: seg.accesoWibo,
      contrato: seg.contratoFirmado || contratoSug, contratoSugerido: contratoSug !== "", estadoContrato: seg.estadoContrato,
      closer: closerVenta || seg.closerNombre, closerDeVenta: closerVenta !== "",
      reporte: reporteDeCliente(a, seg, conReportes.has(a.id), rachas.get(a.id)),
      ultimoContacto: seg.ultimoContacto, proximo, atraso,
      situacion: situacionDe(a.estado, seg.dejoDeContestar, atraso, seg.followUp, enReserva, ventaDeBaja, reservaIncobrable), enReserva,
      cadencia: seg.cadenciaDias, intentos: seg.intentosSinRespuesta,
      cv: seg.cvCorregido, linkedin: seg.linkedinCorregido, responsableCv: seg.responsableCv,
      /* Lo que se ve y se filtra es la situación de verdad (Outboarding o la venta de baja dicen «Baja», la reserva dice «Reserva»):
         así el atajo «Activos» trae lo mismo que cuenta. Elegir un estado en la celda sigue escribiendo el campo del alumno. */
      estadoAlumno: SITUACION_ALUMNO[situacionAlumno].texto, situacionAlumno,
      vigencia: estadoDelContrato({ situacion: situacionAlumno, egreso: enReserva ? null : egreso, seg }, hoy),
      etapa: (a.etapaServicioId ? etapas.get(a.etapaServicioId) : undefined) ?? primeraEtapa,
      testimonio: testimonio ? testimonio.estadoVideo || followUpDelTestimonio(testimonio, situacionAlumno === "baja") || SIN_TESTIMONIO : SIN_TESTIMONIO,
    };
  });
}

/* ---------- Las columnas de Clientes ---------- */

export type ClaveCliente =
  | "numero" | "nombre" | "inicio" | "egreso" | "edad" | "nacimiento" | "stack" | "telefono" | "dni" | "domicilio" | "email" | "otrosMails"
  | "programa" | "plan" | "duracion" | "mentor" | "comentarios" | "contactoInicial" | "contactoSemana" | "acceso"
  | "followUp" | "reporte" | "ultimoContacto" | "garantia" | "wpp" | "zoom" | "wibo" | "contrato" | "pais" | "closer"
  | "estadoContrato" | "cv" | "linkedin" | "responsableCv" | "semanasSin" | "proximo" | "cadencia" | "estadoAlumno"
  | "etapa" | "testimonio" | "vigencia";

const meses = (n: number | null) => (n === null ? "" : `${n} ${n === 1 ? "mes" : "meses"}`);
const sesiones = (n: number | null) => (n === null ? "" : `${n} ${n === 1 ? "sesión" : "sesiones"}`);
const comentarios = (f: FilaCliente) => (f.comentarios.trim() ? "Con comentarios" : "Sin comentarios");

export const COLUMNAS_CLIENTES: ColumnaCs<FilaCliente, ClaveCliente>[] = [
  { clave: "numero", titulo: "N.º de alumno", corto: "N.º", grupo: "Datos", valores: (f) => numeroComoValor(f.numero), orden: (f) => f.numero ?? "", numerica: true, ancho: 90 },
  { clave: "nombre", titulo: "Nombre y apellido", corto: "Alumno", grupo: "Datos", valores: (f) => uno(f.nombre), orden: (f) => sinTildes(f.nombre), ancho: 190 },
  { clave: "inicio", titulo: "Fecha de inicio", grupo: "Programa", valores: (f) => uno(f.inicio), fecha: true, ancho: 120 },
  { clave: "egreso", titulo: "Fecha de egreso", corto: "Egreso", grupo: "Programa", valores: (f) => uno(f.egreso), fecha: true, ancho: 120,
    ayuda: "Si no se cargó, es el inicio más la duración del programa." },
  { clave: "edad", titulo: "Edad", grupo: "Datos", valores: (f) => numeroComoValor(f.edad), orden: (f) => f.edad ?? "", numerica: true, ancho: 80,
    ayuda: "Si tiene fecha de nacimiento, se calcula de ahí." },
  { clave: "nacimiento", titulo: "Fecha de nacimiento", grupo: "Datos", valores: (f) => uno(f.nacimiento ?? ""), fecha: true, ancho: 130 },
  { clave: "stack", titulo: "Stack", grupo: "Programa", valores: (f) => uno(f.stack), ancho: 140 },
  { clave: "telefono", titulo: "Teléfono", grupo: "Datos", valores: (f) => uno(f.telefono), ancho: 150 },
  { clave: "dni", titulo: "DNI", grupo: "Datos", valores: (f) => uno(f.dni), ancho: 110 },
  { clave: "domicilio", titulo: "Domicilio", grupo: "Datos", valores: (f) => uno(f.domicilio), ancho: 220 },
  { clave: "email", titulo: "Mail", grupo: "Datos", valores: (f) => uno(f.email), ancho: 220 },
  { clave: "otrosMails", titulo: "Otros mails", grupo: "Datos", valores: (f) => varios(f.otrosMails), orden: (f) => f.otrosMails.join(", "), ancho: 220,
    ayuda: "Los demás mails con los que entra a Wisboo, Zoom o Telegram: hace falta para sacarlo de todos en el outboarding." },
  { clave: "programa", titulo: "Programa", grupo: "Programa", valores: (f) => varios(f.programas), ancho: 190,
    ayuda: "Puede estar en más de un programa. Si no se cargó, se sugiere el que corresponde al servicio que compró." },
  { clave: "plan", titulo: "Plan de pago", grupo: "Programa", valores: (f) => uno(f.plan), ancho: 150,
    ayuda: "Lo acordado con el closer. Si no se cargó, sale de las cuotas de su venta." },
  { clave: "duracion", titulo: "Duración", grupo: "Programa", valores: (f) => uno(meses(f.duracion)), orden: (f) => f.duracion ?? "", numerica: true, ancho: 100 },
  { clave: "mentor", titulo: "Sesión con el mentor", grupo: "Programa", valores: (f) => uno(sesiones(f.mentor)), orden: (f) => f.mentor ?? "", numerica: true, ancho: 130 },
  { clave: "comentarios", titulo: "Comentarios", grupo: "Seguimiento", valores: (f) => [comentarios(f)], texto: (f) => f.comentarios, ancho: 260 },
  { clave: "contactoInicial", titulo: "Contacto inicial", grupo: "Seguimiento", valores: (f) => uno(f.contactoInicial), fecha: true, ancho: 120 },
  { clave: "contactoSemana", titulo: "Contacto semana", grupo: "Seguimiento", valores: (f) => uno(f.contactoSemana), fecha: true, ancho: 120 },
  { clave: "acceso", titulo: "Acceso", grupo: "Programa", valores: (f) => uno(f.acceso), ancho: 120 },
  { clave: "followUp", titulo: "Follow-up", grupo: "Seguimiento", valores: (f) => uno(f.followUp), ancho: 150 },
  { clave: "reporte", titulo: "Reporte semanal", corto: "Reporte", grupo: "Seguimiento", valores: (f) => [f.reporte.estado], ancho: 130,
    ayuda: "Sale de los reportes semanales del alumno; si todavía no tiene ninguno cargado, de lo que se marcó a mano en su ficha." },
  { clave: "ultimoContacto", titulo: "Último contacto", corto: "Contacto", grupo: "Seguimiento", valores: (f) => uno(f.ultimoContacto), fecha: true, ancho: 120 },
  { clave: "garantia", titulo: "Garantía", grupo: "Programa", valores: (f) => uno(f.garantia), ancho: 140 },
  { clave: "wpp", titulo: "Acceso WhatsApp", grupo: "Accesos", valores: (f) => siNo(f.wpp), ancho: 110 },
  { clave: "zoom", titulo: "Acceso Zoom", grupo: "Accesos", valores: (f) => siNo(f.zoom), ancho: 100 },
  { clave: "wibo", titulo: "Acceso Wibo", grupo: "Accesos", valores: (f) => siNo(f.wibo), ancho: 100 },
  { clave: "contrato", titulo: "Contrato firmado", grupo: "Contrato", valores: (f) => uno(f.contrato), ancho: 130 },
  { clave: "pais", titulo: "País", grupo: "Datos", valores: (f) => uno(f.pais), ancho: 130 },
  { clave: "closer", titulo: "Closer", grupo: "Programa", valores: (f) => uno(f.closer), ancho: 140,
    ayuda: "Quién lo cerró: sale de la venta del alumno." },
  /* «Estado del contrato» es el de su vigencia (abajo, Liliana 11/12); este es dónde quedó la firma (enviado, Drive, PandaDoc). */
  { clave: "estadoContrato", titulo: "Firma del contrato", grupo: "Contrato", valores: (f) => uno(f.estadoContrato), ancho: 170,
    ayuda: "Dónde quedó el contrato firmado: enviado, subido a Drive, firmado en PandaDoc." },
  { clave: "cv", titulo: "CV", grupo: "CV y LinkedIn", valores: (f) => [f.cv ? "Corregido" : "Pendiente"], ancho: 100 },
  { clave: "linkedin", titulo: "LinkedIn", grupo: "CV y LinkedIn", valores: (f) => [f.linkedin ? "Corregido" : "Pendiente"], ancho: 100 },
  { clave: "responsableCv", titulo: "Responsable del CV y LinkedIn", grupo: "CV y LinkedIn", valores: (f) => uno(f.responsableCv), ancho: 150 },
  { clave: "semanasSin", titulo: "Semanas sin reportar", grupo: "Seguimiento", valores: (f) => numeroComoValor(f.reporte.semanasSin),
    orden: (f) => f.reporte.semanasSin ?? "", numerica: true, ancho: 120 },
  { clave: "proximo", titulo: "Próximo contacto", corto: "Próximo", grupo: "Seguimiento", valores: (f) => uno(f.situacion === "fuera" ? "" : f.proximo), fecha: true, ancho: 130,
    ayuda: "Último contacto (o el ingreso) más la cadencia del alumno. Si todavía no arrancó o está en pausa, el día en que arranca o retoma." },
  { clave: "cadencia", titulo: "Cadencia", grupo: "Seguimiento", valores: (f) => [`Cada ${f.cadencia} días`], orden: (f) => f.cadencia, numerica: true, ancho: 110 },
  { clave: "estadoAlumno", titulo: "Estado del alumno", grupo: "Seguimiento", valores: (f) => [f.estadoAlumno], ancho: 120 },
  { clave: "etapa", titulo: "Etapa del servicio", grupo: "Seguimiento", valores: (f) => uno(f.etapa), ancho: 150 },
  { clave: "testimonio", titulo: "Testimonio", grupo: "Seguimiento", valores: (f) => [f.testimonio], ancho: 150 },
  { clave: "vigencia", titulo: "Estado del contrato", grupo: "Contrato", valores: (f) => [f.vigencia.texto], orden: (f) => `${f.vigencia.id} ${f.vigencia.hasta ?? ""}`, ancho: 210,
    ayuda: "Vigente hasta el fin del programa; ya vencido: garantía extendida, en seguimiento para agendar llamada o sin definir; Finalizado cuando se hizo el outboarding." },
];

/* Las que se ven de entrada: las 29 de Lili, en su orden, y al final el CV y el LinkedIn. */
export const VISIBLES_CLIENTES: ClaveCliente[] = [
  "numero", "nombre", "inicio", "egreso", "edad", "stack", "telefono", "dni", "domicilio", "email", "programa", "plan", "duracion", "mentor",
  "comentarios", "contactoInicial", "contactoSemana", "acceso", "followUp", "reporte", "ultimoContacto", "garantia", "wpp", "zoom", "wibo",
  "contrato", "pais", "closer", "estadoContrato", "cv", "linkedin", "responsableCv",
];
/* Las columnas de a una tarea: se ve lo de cada cosa sin correr la tabla. «Todas» son las 32 de la planilla de Lili. */
export const JUEGOS_CLIENTES: { id: string; nombre: string; claves: readonly ClaveCliente[] }[] = [
  { id: "seguimiento", nombre: "Seguimiento", claves: ["numero", "nombre", "programa", "followUp", "ultimoContacto", "proximo", "reporte", "telefono"] },
  { id: "accesos", nombre: "Accesos y contrato", claves: ["numero", "nombre", "programa", "vigencia", "acceso", "wpp", "zoom", "wibo", "contrato", "estadoContrato"] },
  { id: "datos", nombre: "Datos", claves: ["numero", "nombre", "pais", "edad", "stack", "dni", "domicilio", "email", "telefono"] },
  { id: "todas", nombre: "Todas", claves: VISIBLES_CLIENTES },
];

export const ORDEN_CLIENTES: OrdenCs<ClaveCliente>[] = [{ clave: "inicio", desc: true }];

export const MOTOR_CLIENTES = crearMotor(COLUMNAS_CLIENTES, "cli");

export function coincideCliente(f: FilaCliente, q: string): boolean {
  const t = sinTildes(q.trim());
  if (!t) return true;
  return [f.nombre, f.email, f.telefono, f.dni, f.pais, f.closer, f.comentarios, f.numero === null ? "" : String(f.numero)]
    .some((x) => sinTildes(x ?? "").includes(t));
}

/* ---------- Corregir en la celda ---------- */

export type EditorCliente = "texto" | "largo" | "fecha" | "opciones" | "sugerencias" | "si-no" | "ficha";

/* Cómo se corrige cada columna. Las que no están no se tocan desde la tabla (salen de los reportes, de la venta o de los días). */
export const EDITOR_CLIENTE: Partial<Record<ClaveCliente, EditorCliente>> = {
  numero: "texto", nombre: "texto", inicio: "fecha", egreso: "fecha", edad: "texto", nacimiento: "fecha", stack: "opciones", telefono: "texto", dni: "texto",
  domicilio: "texto", email: "texto", otrosMails: "texto", programa: "ficha", plan: "sugerencias", duracion: "texto", mentor: "opciones", comentarios: "largo",
  contactoInicial: "fecha", contactoSemana: "fecha", acceso: "opciones", followUp: "opciones", reporte: "ficha", ultimoContacto: "fecha",
  garantia: "sugerencias", wpp: "si-no", zoom: "si-no", wibo: "si-no", contrato: "opciones", pais: "sugerencias", closer: "sugerencias",
  estadoContrato: "opciones", cv: "si-no", linkedin: "si-no", responsableCv: "sugerencias", estadoAlumno: "opciones", vigencia: "opciones",
};

/* Por qué una columna no se corrige a mano: lo dice al pasar el mouse. */
export const POR_QUE_NO_CLIENTE: Partial<Record<ClaveCliente, string>> = {
  semanasSin: "Se calcula con los reportes semanales (o con lo que se marcó a mano en la ficha).",
  proximo: "Se calcula: último contacto más la cadencia (o el día en que arranca o retoma). Se corrige con «Lo contacté» y «No contestó».",
  cadencia: "Se elige en «A contactar hoy» o en la ficha del cliente.",
  etapa: "Se cambia en el pipeline de servicio.",
  testimonio: "Se carga en la pestaña Testimonios.",
};

export type EscrituraCliente =
  | { tipo: "seguimiento"; cambios: Partial<SeguimientoAlumno>; detalle: string }
  | { tipo: "alumno"; cambios: Partial<Alumno>; detalle: string }
  /* El nombre, el mail o el teléfono son de la persona: se corrigen en todos lados (acciones.corregirPersona). */
  | { tipo: "persona"; id: ID; cambios: { nombre?: string; email?: string; telefono?: string }; alumno: Partial<Alumno>; detalle: string }
  | { tipo: "correccion"; que: "cv" | "linkedin"; corregido: boolean }
  | { tipo: "no"; motivo: string };

export const OPCIONES_ESTADO_ALUMNO: { valor: Alumno["estado"]; texto: string }[] = [
  { valor: "activo", texto: "Activo" }, { valor: "pausado", texto: "Pausado" },
  { valor: "graduado", texto: "Egresado" }, { valor: "baja", texto: "Baja" },
];

const esDia = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const esMail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

/** Qué se guarda al corregir una celda. `valor` es lo que escribió la persona (o la opción elegida). */
export function escrituraCliente(f: FilaCliente, clave: ClaveCliente, valor: string, listas: ListasCs): EscrituraCliente {
  const v = valor.trim();
  const hoyDeEdicion = diaDeNegocio(new Date().toISOString());
  const titulo = MOTOR_CLIENTES.columna[clave].titulo;
  const seg = (cambios: Partial<SeguimientoAlumno>, texto = v): EscrituraCliente =>
    ({ tipo: "seguimiento", cambios, detalle: `${titulo}: ${texto || "vacío"}.` });
  const numero = (rango: readonly [number, number], campo: keyof SeguimientoAlumno, nombre: string, texto = v): EscrituraCliente => {
    if (!texto) return seg({ [campo]: null } as Partial<SeguimientoAlumno>);
    const n = aNumero(texto);
    if (n === null || !Number.isInteger(n) || n < rango[0] || n > rango[1]) return { tipo: "no", motivo: `${nombre}: poné un número entre ${rango[0]} y ${rango[1]}.` };
    return seg({ [campo]: n } as Partial<SeguimientoAlumno>, String(n));
  };
  const dia = (campo: keyof SeguimientoAlumno): EscrituraCliente => {
    if (!v) return seg({ [campo]: null } as Partial<SeguimientoAlumno>);
    if (!esDia(v)) return { tipo: "no", motivo: `${titulo}: la fecha tiene que ser un día válido.` };
    return seg({ [campo]: v } as Partial<SeguimientoAlumno>, v);
  };

  switch (clave) {
    case "nombre":
      if (!v) return { tipo: "no", motivo: "El alumno tiene que tener nombre." };
      return { tipo: "persona", id: f.alumno.leadId ?? f.id, cambios: { nombre: v }, alumno: { nombre: v }, detalle: `Nombre: ${v}.` };
    case "email":
      if (v && !esMail(v)) return { tipo: "no", motivo: "Ese mail no parece válido." };
      return { tipo: "persona", id: f.alumno.leadId ?? f.id, cambios: { email: v }, alumno: { email: v }, detalle: `Mail: ${v || "vacío"}.` };
    case "otrosMails": {
      const malos = v.split(/[,;\s]+/).map((t) => t.trim()).filter(Boolean).filter((t) => !esMail(t));
      if (malos.length) return { tipo: "no", motivo: `«${malos[0]}» no parece un mail.` };
      const lista = otrosMailsDe(v, f.email);
      return seg({ otrosMails: lista }, lista.join(", ") || "vacío");
    }
    case "telefono":
      /* Si la persona tiene contacto en la app, el teléfono es suyo; si no (un alumno importado), de la ficha. */
      return f.contacto
        ? { tipo: "persona", id: f.contacto.id, cambios: { telefono: v }, alumno: {}, detalle: `Teléfono: ${v || "vacío"}.` }
        : seg({ telefono: v });
    case "inicio":
      if (!v) return { tipo: "no", motivo: "La fecha de inicio no se puede dejar vacía." };
      if (!esDia(v)) return { tipo: "no", motivo: "La fecha de inicio tiene que ser un día válido." };
      return { tipo: "alumno", cambios: { inicio: diaAInstante(v) }, detalle: `Fecha de inicio: ${v}.` };
    case "pais": return { tipo: "alumno", cambios: { pais: v || undefined }, detalle: `País: ${v || "vacío"}.` };
    case "estadoAlumno": {
      const o = OPCIONES_ESTADO_ALUMNO.find((x) => x.texto === v || x.valor === v);
      if (!o) return { tipo: "no", motivo: "Elegí uno de los estados." };
      /* Con el Follow Up en Outboarding es baja, diga lo que diga el campo (Liliana, 27/11): para cambiarlo se cambia el Follow Up. */
      if (o.valor !== "baja" && terminoElServicio(f.followUp)) return { tipo: "no", motivo: `Su Follow Up dice «${f.followUp}»: cuenta como baja. Para que figure ${o.texto.toLowerCase()}, cambiá primero el Follow Up.` };
      /* «Activo» no alcanza si lo que lo saca es otra cosa (lib/situacion-alumno.ts): se dice qué hay que cambiar en vez de guardar algo
         que no se va a ver. */
      if (o.valor === "activo" && f.situacionAlumno !== "activo") {
        if (f.venta && esVentaDeBaja(f.venta.estado)) return { tipo: "no", motivo: `Su venta está ${f.venta.estado}: para que vuelva a contar como activo, Finanzas tiene que reactivarla.` };
        if (f.situacionAlumno === "reserva" && f.alumno.estado === "activo") return { tipo: "no", motivo: "Es una reserva: pasa a activo solo cuando paga lo que falta (o cuando le sacás «Reserva» del Follow Up)." };
      }
      return { tipo: "alumno", cambios: { estado: o.valor }, detalle: `Estado del alumno: ${o.texto}.` };
    }
    case "numero": {
      /* No se vacía: cada alumno tiene el suyo («Numerar» se lo da a los que todavía no tienen). */
      if (!v) return { tipo: "no", motivo: "El N.º de alumno no se deja vacío: cada alumno tiene el suyo (el botón «Numerar» se lo da a los que no tienen)." };
      if (!Number.isInteger(Number(v)) || Number(v) < 1) return { tipo: "no", motivo: "El N.º de alumno tiene que ser un número entero desde 1." };
      return seg({ numero: Number(v) });
    }
    case "edad":
      if (f.nacimiento) return { tipo: "no", motivo: "La edad se calcula de la fecha de nacimiento: corregí esa." };
      return numero(ENTRE.edad, "edad", "Edad");
    case "nacimiento": {
      if (!v) return seg({ nacimiento: null });
      const problema = problemaDeNacimiento(v, hoyDeEdicion);
      return problema ? { tipo: "no", motivo: problema } : seg({ nacimiento: v }, v);
    }
    case "duracion": return numero(ENTRE.duracion, "duracionMeses", "Duración (meses)");
    case "mentor": {
      /* Se elige «2 sesiones»; también sirve escribir «2». */
      const n = /\d+/.exec(v);
      return numero(ENTRE.mentor, "sesionesMentor", "Sesiones con el mentor", n ? n[0] : v);
    }
    case "egreso": {
      /* El fin escrito lleva el inicio para el que vale: si después renueva, deja de contar solo. */
      const r = dia("fechaEgreso");
      return r.tipo === "seguimiento" ? { ...r, cambios: { ...r.cambios, ...conEgresoEscrito((r.cambios.fechaEgreso as string | null) ?? null, f.inicio) } } : r;
    }
    case "contactoInicial": return dia("contactoInicial");
    case "contactoSemana": return dia("contactoSemana");
    case "ultimoContacto": {
      const r = dia("ultimoContacto");
      /* Corregir el último contacto recalcula el próximo (sale del último más la cadencia) y corta la racha de «no contestó». */
      return r.tipo === "seguimiento" ? { ...r, cambios: { ...r.cambios, proximoContacto: null, intentosSinRespuesta: 0, ultimoIntento: null } } : r;
    }
    case "stack": return seg({ stack: valorDeLista(v, listas.stacks) });
    case "dni": return seg({ dni: v });
    case "domicilio": return seg({ domicilio: v });
    case "plan": return seg({ planDePago: v });
    case "comentarios": return seg({ notas: valor }, v ? "con texto" : "vacío");
    case "acceso": return seg({ acceso: valorDeLista(v, listas.accesos) });
    case "followUp": return seg({ followUp: valorDeLista(v, listas.followUps) });
    case "garantia": return seg({ garantia: valorDeLista(v, listas.garantias) });
    case "contrato": {
      const c = valorDeLista(v, CONTRATOS);
      return !v || CONTRATOS.includes(c) ? seg({ contratoFirmado: c }) : { tipo: "no", motivo: "El contrato está «Firmado», «Pendiente» o «No se realizaba contrato»." };
    }
    case "estadoContrato": return seg({ estadoContrato: valorDeLista(v, listas.estadosContrato) });
    case "vigencia": {
      /* Vigente y Finalizado salen solos (fechas y outboarding): a mano se elige sólo qué pasa con uno ya vencido (lib/vigencia-contrato.ts). */
      if (!f.vigencia.aMano) return { tipo: "no", motivo: f.vigencia.id === "finalizado" ? "Finalizado sale solo del outboarding (o de la baja)." : f.vigencia.id === "vigente" ? `Está vigente hasta el ${f.vigencia.hasta}: se elige qué pasa recién cuando vence.` : "Se elige cuando el contrato ya venció." };
      const elegido = vigenciaAMano(v);
      if (v && !elegido) return { tipo: "no", motivo: `Elegí «${GARANTIA_EXTENDIDA}» o «${SEGUIMIENTO_PARA_LLAMADA}».` };
      return seg(eleccionDeVigencia(elegido, f.egreso), elegido ?? "sin definir");
    }
    case "responsableCv": return seg({ responsableCv: v });
    case "wpp": return seg({ accesoWhatsapp: v === SI }, v === SI ? "Sí" : "No");
    case "zoom": return seg({ accesoZoom: v === SI }, v === SI ? "Sí" : "No");
    case "wibo": return seg({ accesoWibo: v === SI }, v === SI ? "Sí" : "No");
    case "cv": return { tipo: "correccion", que: "cv", corregido: v === SI || v === "Corregido" };
    case "linkedin": return { tipo: "correccion", que: "linkedin", corregido: v === SI || v === "Corregido" };
    case "closer":
      return f.closerDeVenta
        ? { tipo: "no", motivo: "El closer sale de la venta del alumno: se cambia desde la venta." }
        : seg({ closerNombre: v });
    default:
      return { tipo: "no", motivo: POR_QUE_NO_CLIENTE[clave] ?? "Esta columna no se corrige acá." };
  }
}

/** El texto que se edita de una celda. */
export function valorEditableCliente(f: FilaCliente, clave: ClaveCliente): string {
  switch (clave) {
    case "numero": return f.numero === null ? "" : String(f.numero);
    case "edad": return f.edad === null || f.edadSugerida ? "" : String(f.edad);
    case "nacimiento": return f.nacimiento ?? "";
    case "otrosMails": return f.otrosMails.join(", ");
    case "duracion": return f.seg.duracionMeses === null ? "" : String(f.seg.duracionMeses);
    case "mentor": return f.mentor === null ? "" : sesiones(f.mentor);
    case "inicio": return f.inicio;
    case "egreso": return f.seg.fechaEgreso ?? "";
    case "plan": return f.seg.planDePago;
    case "comentarios": return f.comentarios;
    case "telefono": return f.telefono;
    case "pais": return f.pais;
    case "closer": return f.closer;
    case "estadoAlumno": return f.estadoAlumno;
    case "vigencia": return f.vigencia.id === "garantia" || f.vigencia.id === "seguimiento" ? f.vigencia.texto : "";
    case "wpp": return f.wpp ? SI : NO;
    case "zoom": return f.zoom ? SI : NO;
    case "wibo": return f.wibo ? SI : NO;
    case "cv": return f.cv ? SI : NO;
    case "linkedin": return f.linkedin ? SI : NO;
    default: {
      const x = (f as unknown as Record<string, unknown>)[clave];
      return typeof x === "string" ? x : "";
    }
  }
}

/** Aplica una escritura de `seguimiento` o una corrección a la ficha, dejando quién y cuándo. */
export function aplicarEscritura(s: SeguimientoAlumno, w: EscrituraCliente, hoy: string, quien: string, cuando: string): SeguimientoAlumno {
  if (w.tipo === "seguimiento") return { ...s, ...w.cambios, actualizadoEn: cuando, actualizadoPor: quien };
  if (w.tipo === "correccion") return aplicarCorreccion(s, w.que, w.corregido, hoy, quien, cuando);
  return s;
}

/* ---------- Testimonios ---------- */

export interface FilaTestimonio {
  /* El id del testimonio. */
  id: ID;
  testimonio: Testimonio;
  /* El Follow-up como se muestra: lo cargado o, si quedó sin agendar y el alumno está de baja, «No se grabó, está dado de baja». */
  followUp: string;
  /* Quedó sin agendar y el alumno está de baja (testimonioDeBaja). */
  deBaja: boolean;
  alumno?: Alumno;
  cliente?: FilaCliente;
  nombre: string;
  edad: number | null;
  inicio: string;
  telefono: string;
  stack: string;
  pais: string;
  tecnologias: string;
}

export function filasTestimonios(e: Pick<EstadoApp, "testimonios">, clientes: readonly FilaCliente[]): FilaTestimonio[] {
  const porAlumno = new Map(clientes.map((c) => [c.id, c] as const));
  return [...(e.testimonios ?? [])].map((t0) => {
    const t = testimonioNormal(t0);
    const c = porAlumno.get(t.alumnoId);
    const alumnoDeBaja = c?.situacionAlumno === "baja";
    return {
      id: t.id, testimonio: t, followUp: followUpDelTestimonio(t, alumnoDeBaja), deBaja: testimonioDeBaja(t, alumnoDeBaja), alumno: c?.alumno, cliente: c,
      nombre: c?.nombre ?? "", edad: c?.edad ?? null, inicio: c?.inicio ?? "", telefono: c?.telefono ?? "",
      stack: c?.stack ?? "", pais: c?.pais ?? "",
      tecnologias: t.tecnologias || (c?.contacto?.tecnologias ?? "").trim(),
    };
  });
}

export type ClaveTestimonio =
  | "alumno" | "edad" | "inicio" | "telefono" | "followUp" | "fechaGrabacion" | "conQuien" | "resell" | "estadoVideo" | "link"
  | "tecnologias" | "stack" | "previa" | "actual" | "notas" | "pais";

const conTexto = (t: string, con: string, sin: string) => (t.trim() ? con : sin);

export const COLUMNAS_TESTIMONIOS: ColumnaCs<FilaTestimonio, ClaveTestimonio>[] = [
  { clave: "alumno", titulo: "Alumno", grupo: "Alumno", valores: (f) => uno(f.nombre || "Alumno borrado"), orden: (f) => sinTildes(f.nombre), ancho: 220 },
  { clave: "edad", titulo: "Edad", grupo: "Alumno", valores: (f) => numeroComoValor(f.edad), orden: (f) => f.edad ?? "", numerica: true, ancho: 80,
    ayuda: "Sale de la ficha del cliente." },
  { clave: "inicio", titulo: "Fecha de inicio", grupo: "Alumno", valores: (f) => uno(f.inicio), fecha: true, ancho: 120, ayuda: "Sale de la ficha del cliente." },
  { clave: "telefono", titulo: "Teléfono", grupo: "Alumno", valores: (f) => uno(f.telefono), ancho: 150, ayuda: "Sale de la ficha del cliente." },
  { clave: "followUp", titulo: "Follow-up", grupo: "Testimonio", valores: (f) => uno(f.followUp), ancho: 170,
    ayuda: "Si ya se agendó la llamada de grabación, si no se agendó, si está pendiente de agendar o si no quiere grabar. Si quedó sin agendar y el alumno está dado de baja, lo dice solo." },
  { clave: "fechaGrabacion", titulo: "Fecha de grabación", corto: "Grabación", grupo: "Testimonio", valores: (f) => uno(f.testimonio.fechaGrabacion), fecha: true, ancho: 130 },
  { clave: "conQuien", titulo: "Con quién grabó", corto: "Con quién", grupo: "Testimonio", valores: (f) => uno(f.testimonio.conQuien), ancho: 130 },
  { clave: "resell", titulo: "Resell", grupo: "Testimonio", valores: (f) => uno(f.testimonio.resell), ancho: 120,
    ayuda: "Cómo salió el pitch de renovación que se hace después de la llamada del testimonio." },
  { clave: "estadoVideo", titulo: "Estado del video", corto: "Video", grupo: "Testimonio", valores: (f) => uno(f.testimonio.estadoVideo), ancho: 160 },
  { clave: "link", titulo: "Link del video", corto: "Link", grupo: "Testimonio", valores: (f) => [conTexto(f.testimonio.link, "Con link", "Sin link")], texto: (f) => f.testimonio.link, ancho: 120 },
  { clave: "tecnologias", titulo: "Tecnologías", grupo: "Perfil", valores: (f) => uno(f.tecnologias), ancho: 180 },
  { clave: "stack", titulo: "Stack", grupo: "Perfil", valores: (f) => uno(f.stack), ancho: 140, ayuda: "Sale de la ficha del cliente." },
  { clave: "previa", titulo: "Situación previa", grupo: "Perfil", valores: (f) => [conTexto(f.testimonio.situacionPrevia, "Con texto", "Sin texto")], texto: (f) => f.testimonio.situacionPrevia, ancho: 240 },
  { clave: "actual", titulo: "Situación actual", grupo: "Perfil", valores: (f) => [conTexto(f.testimonio.situacionActual, "Con texto", "Sin texto")], texto: (f) => f.testimonio.situacionActual, ancho: 240 },
  { clave: "notas", titulo: "Notas", grupo: "Perfil", valores: (f) => [conTexto(f.testimonio.notas, "Con notas", "Sin notas")], texto: (f) => f.testimonio.notas, ancho: 240 },
  { clave: "pais", titulo: "País", grupo: "Alumno", valores: (f) => uno(f.pais), ancho: 130, ayuda: "Sale de la ficha del cliente." },
];

export const VISIBLES_TESTIMONIOS: ClaveTestimonio[] = COLUMNAS_TESTIMONIOS.map((c) => c.clave);
export const JUEGOS_TESTIMONIOS: { id: string; nombre: string; claves: readonly ClaveTestimonio[] }[] = [
  { id: "video", nombre: "El video", claves: ["alumno", "followUp", "fechaGrabacion", "conQuien", "estadoVideo", "link", "resell"] },
  { id: "historia", nombre: "Su historia", claves: ["alumno", "pais", "stack", "tecnologias", "previa", "actual", "notas"] },
  { id: "todas", nombre: "Todas", claves: VISIBLES_TESTIMONIOS },
];

export const ORDEN_TESTIMONIOS: OrdenCs<ClaveTestimonio>[] = [{ clave: "fechaGrabacion", desc: true }];
export const MOTOR_TESTIMONIOS = crearMotor(COLUMNAS_TESTIMONIOS, "tes");

export function coincideTestimonio(f: FilaTestimonio, q: string): boolean {
  const t = sinTildes(q.trim());
  if (!t) return true;
  return [f.nombre, f.telefono, f.tecnologias, f.testimonio.notas, f.testimonio.situacionPrevia, f.testimonio.situacionActual, f.testimonio.link]
    .some((x) => sinTildes(x ?? "").includes(t));
}

/* ---------- Agenda de resells ---------- */

export interface FilaResell {
  /* El id del resell. */
  id: ID;
  resell: Resell;
  /* El día de la agenda en Argentina («2026-10-07»). */
  dia: string;
  /* «Agendada», «Cancelada» o lo que se cargó. */
  estado: string;
  /* El link de la grabación de la llamada. */
  grabacion: string;
  /* Si el mail es de un alumno de la app. */
  alumno?: Alumno;
  /* Si ese alumno sigue activo o ya es baja (Lili, 16/12), con la regla de toda la app (lib/situacion-alumno.ts). */
  situacion?: SituacionAlumno;
}

/* Los estados de un resell viven en lib/resell-estado.ts (los usa también el estado de la llamada: lib/estados.ts). */
export { ESTADO_NO_SE_PRESENTO, estadosDeResell, RESELL_RESUELTO, resellNoSePresento, resellResuelto } from "./resell-estado";

/** Una semana: pasada la llamada de resell, el closer tiene que decir en qué quedó (Lili, 19/10). */
export const DIAS_PARA_CERRAR_RESELL = 7;

/* ---------- La llamada de testimonio (Lili, 24/10) ----------
   Los casos de éxito graban su testimonio (con Mariano si compraron menos de 5K, con Yari si más) y en la misma llamada se les hace
   el pitch para renovar. Una agenda es de testimonio si está marcada «Caso de éxito» (el evento «Testimonio» de Yari la marca sola).
   Desde octubre (antes no se pedía) no se cierra hasta que se carga si grabó y, si grabó, el link. */
export const RESULTADOS_TESTIMONIO = ["Grabó", "Se reagenda", "No quiso grabar"] as const;

/** Cómo le fue al alumno en la mentoría (Santi, 04/12), para analizar los resells: quién renueva según cómo le fue. Igual que el CHECK de
    supabase/resells-resultado-alumno-04-12.sql. */
export const RESULTADOS_ALUMNO = ["Caso de éxito", "No logró resultado", "No hizo la mentoría"] as const;
export type ResultadoAlumno = (typeof RESULTADOS_ALUMNO)[number];

/** Lo cargado y, si no se cargó, «Caso de éxito» para la de testimonio (Customer Success ya la marcó así). Vacío: sin cargar. */
export const resultadoDelAlumno = (r: Partial<Pick<Resell, "resultadoAlumno" | "casoDeExito">>): ResultadoAlumno | "" =>
  r.resultadoAlumno || (r.casoDeExito ? "Caso de éxito" : "");

/** El tono de la pastilla: verde el caso de éxito, rojo el que no logró resultado, ámbar el que no hizo la mentoría. */
export const tonoDelResultadoAlumno = (x: string): "ok" | "malo" | "aviso" => (x === "Caso de éxito" ? "ok" : x === "No logró resultado" ? "malo" : "aviso");
export const TESTIMONIO_DESDE = "2026-10-01";
/** Desde cuándo se reclama completar un testimonio grabado (faltaDelTestimonio, y recordar_testimonio en la base). */
export const TESTIMONIO_A_COMPLETAR_DESDE = "2026-09-01";

type LlamadaParaCerrar = Pick<Resell, "fechaHora" | "estado"> & Partial<Pick<Resell, "casoDeExito" | "testimonio" | "linkTestimonio" | "cancelada">>;

/* Por el día de Argentina, como la base (una llamada del 30/09 a las 22 h no es de octubre aunque en UTC ya sea 01/10). */
export const esDeTestimonio = (r: Pick<Resell, "fechaHora"> & Partial<Pick<Resell, "casoDeExito">>): boolean =>
  Boolean(r.casoDeExito) && (diaDeNegocio(r.fechaHora) || r.fechaHora.slice(0, 10)) >= TESTIMONIO_DESDE;

/** El testimonio que corresponde a una llamada: el que se grabó (o se iba a grabar) ese día y, si no hay, el más nuevo. Igual que
    resell_testimonio_a_ficha (supabase/sesiones-1a1-y-avisos-de-resell.sql): Jean Camacho tenía dos testimonios creados en el mismo
    momento (del Airtable) y se elegía cualquiera. */
export function testimonioDeLaLlamada<T extends Pick<Testimonio, "alumnoId" | "fechaGrabacion" | "creadoEn" | "id">>(lista: readonly T[], alumnoId: string, dia: string): T | undefined {
  const delDia = (t: T) => String(t.fechaGrabacion ?? "").slice(0, 10) === dia;
  return lista.filter((t) => t.alumnoId === alumnoId)
    .sort((a, b) => Number(delDia(b)) - Number(delDia(a)) || b.creadoEn.localeCompare(a.creadoEn) || b.id.localeCompare(a.id))[0];
}

/** Lo que hay que retirar del testimonio de un alumno cuando una llamada deja de ser «caso de éxito» (Lili, 10/11: Darío Vargas). La
    agenda de una llamada de caso de éxito deja su testimonio en «Llamada agendada» el día de la llamada (resell_agenda_a_testimonio);
    si después se aclara que no era para testimonio, eso se retira. Igual que la base (supabase/testimonio-se-desescribe.sql), que es la
    que manda: esto sólo hace que se vea al instante en la pantalla de quien lo cambia.
      · borrar: lo creó la agenda («tes_rs_…») y nadie le cargó nada más;
      · volver: ya existía (o se le cargó algo): vuelve a «Pendiente de agendar» y sin fecha;
      · null: no se toca (con link, con estado de video, o no es el de esa llamada). */
export type RetiroDeTestimonio = { tipo: "borrar" | "volver"; id: ID } | null;
export function retiroDelTestimonioAgendado(
  lista: readonly Pick<Testimonio, "id" | "alumnoId" | "followUp" | "fechaGrabacion" | "link" | "estadoVideo" | "resell" | "tecnologias" | "situacionPrevia" | "situacionActual" | "notas" | "creadoEn">[],
  alumnoId: string, dia: string,
): RetiroDeTestimonio {
  const t = lista.filter((x) => x.alumnoId === alumnoId && x.followUp === "Llamada agendada" && String(x.fechaGrabacion ?? "").slice(0, 10) === dia
    && !String(x.link ?? "").trim() && !String(x.estadoVideo ?? "").trim())
    .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn) || b.id.localeCompare(a.id))[0];
  if (!t) return null;
  const sinNada = [t.resell, t.tecnologias, t.situacionPrevia, t.situacionActual, t.notas].every((x) => !String(x ?? "").trim());
  return { tipo: t.id.startsWith("tes_rs_") && sinNada ? "borrar" : "volver", id: t.id };
}

/** Lo que le falta a un testimonio para estar completo, en palabras (vacío: está completo, o todavía no toca, o no se va a grabar). Toca desde el día
    de la grabación, desde septiembre (lo de antes viene del Airtable y no se reclama; Lili, 19/11: el de Mauricio Santos es del 23/9). Es lo que lo deja como tarea pendiente en el panel de Lili y lo que
    dice el recordatorio (supabase/testimonio-completo.sql, recordar_testimonio, usa la misma lista). */
export function faltaDelTestimonio(
  t: Pick<Testimonio, "followUp" | "fechaGrabacion" | "estadoVideo" | "link" | "resell" | "situacionPrevia" | "situacionActual">, hoy: string,
): string[] {
  if (testimonioNoSeGraba(t.followUp, t.estadoVideo)) return [];
  const dia = String(t.fechaGrabacion ?? "").slice(0, 10);
  if (!dia || dia > hoy || dia < TESTIMONIO_A_COMPLETAR_DESDE) return [];
  const hay = (x: unknown) => textoLimpio(x) !== "";
  const falta: string[] = [];
  if (!hay(t.link)) falta.push("el link de la grabación");
  if (!hay(t.resell)) falta.push("el resultado del resell");
  if (!hay(t.situacionPrevia) && !hay(t.situacionActual)) falta.push("su situación previa y actual");
  else if (!hay(t.situacionPrevia)) falta.push("su situación previa");
  else if (!hay(t.situacionActual)) falta.push("su situación actual");
  if (!hay(t.followUp)) falta.push("el follow-up");
  return falta;
}

/** Cada cosa que falta para cerrar una llamada: `corto` es lo que se ve en la fila (la columna «Falta» de la solapa Resell y el cierre del
    día), `largo` la frase (Mi panel, el panel de Lili y el recordatorio). Mariano (20/11) puso «No quiere renovar» + «Outbording» y la llamada
    le seguía «por cerrar» sin saber por qué: era de testimonio y faltaba decir si grabó, algo que su vista no mostraba. Desde ahora, cada lista
    que muestra una llamada abierta dice qué le falta. */
export type FaltaDeLlamada = { clave: "testimonio" | "link" | "resultado"; corto: string; largo: string };
export function queFaltaDeLaLlamada(r: LlamadaParaCerrar): FaltaDeLlamada[] {
  if (r.testimonio === "Se reagenda" || resellNoSePresento(r.estado)) return [];
  const falta: FaltaDeLlamada[] = [];
  if (esDeTestimonio(r)) {
    if (!r.testimonio) falta.push({ clave: "testimonio", corto: "Si grabó el testimonio", largo: "si grabó el testimonio" });
    else if (r.testimonio === "Grabó" && !r.linkTestimonio?.trim()) falta.push({ clave: "link", corto: "Link del testimonio", largo: "el link de la grabación" });
  }
  if (!resellResuelto(r.estado)) {
    falta.push(estadosDeResell(r.estado).length
      ? { clave: "resultado", corto: "En qué terminó", largo: `en qué terminó el resell (está en «${r.estado}»)` }
      : { clave: "resultado", corto: "Cómo salió", largo: "si compró (el resell)" });
  }
  return falta;
}

/** Lo que falta cargar de una llamada para cerrarla, en palabras (vacío: no falta nada). Igual que falta_de_la_llamada en la base. */
export const faltaDeLaLlamada = (r: LlamadaParaCerrar): string[] => queFaltaDeLaLlamada(r).map((x) => x.largo);

/** Un resell ABIERTO: la llamada ya pasó, no se canceló y le falta algo para cerrarla: el resultado del resell (sin estado, o
    sólo «Seguimiento» o «2da Agenda») y, si es de testimonio, si grabó y el link (faltaDeLaLlamada). «Se reagenda» y «No se presentó»
    la cierran: la nueva agenda entra sola. Es la misma regla para el panel de Lili, el «por cerrar» de la solapa Resell, Mi panel de quien la
    tomó (y de Manu y el director) y el cierre del día: antes el closer contaba sólo los que no tenían NINGÚN estado y Lili los que
    no estaban resueltos, y un resell en «Seguimiento» le figuraba cargado a él y abierto a ella (24/10). */
export const resellAbierto = (r: LlamadaParaCerrar, ahoraMs: number): boolean =>
  !r.cancelada && Date.parse(r.fechaHora) <= ahoraMs && faltaDeLaLlamada(r).length > 0;

/** Suma o saca un estado de los de un resell (el texto que se guarda). `Vaciar` los deja en blanco. */
export function alternarEstadoResell(texto: string | null | undefined, estado: string): string {
  if (estado === "Vaciar") return "";
  const hay = estadosDeResell(texto);
  return (hay.includes(estado) ? hay.filter((x) => x !== estado) : [...hay, estado]).join(", ");
}

export function filasResells(e: Pick<EstadoApp, "resells" | "alumnos"> & Partial<Pick<EstadoApp, "sesiones" | "contactos" | "leads" | "seguimientos" | "cuotas" | "ventas" | "productos">>): FilaResell[] {
  const grabacionDeSesion = new Map<string, string>();
  for (const x of e.sesiones ?? []) if (x.grabacion) grabacionDeSesion.set(x.id, x.grabacion);
  /* El alumno de cada llamada: el vínculo que guarda la base, el mail de su ficha o la persona con ese mail (lib/resell-alumno.ts). */
  const indice = indiceDeAlumnos(e);
  const situacionDe = indiceDeSituaciones(e);
  return (e.resells ?? []).map((r0) => {
    const r = resellNormal(r0);
    const alumno = alumnoDeResell(indice, r);
    return {
      id: r.id, resell: r, dia: diaDeNegocio(r.fechaHora) || "",
      estado: r.estado || (r.cancelada ? "Cancelada" : "Agendada"),
      /* La que cargaron a mano y, si no, la que trajo Fathom a la llamada. */
      grabacion: r.grabacion || (r.sesionId ? grabacionDeSesion.get(r.sesionId) ?? "" : ""),
      alumno,
      situacion: alumno ? situacionDe(alumno) : undefined,
    };
  });
}

export type ClaveResell = "fechaHora" | "agendado" | "nombre" | "alumno" | "email" | "telefono" | "closer" | "estado" | "mentoria" | "falta" | "cash" | "caso" | "grabacion" | "notas"
  | "testimonio" | "linkTestimonio" | "linkPitch";

/** Lo que le falta a la llamada de una fila, si ya pasó y no se canceló (la columna «Falta»). */
export const faltaDeLaFila = (f: Pick<FilaResell, "resell">, ahoraMs: number = Date.now()): FaltaDeLlamada[] =>
  !f.resell.cancelada && Date.parse(f.resell.fechaHora) <= ahoraMs ? queFaltaDeLaLlamada(f.resell) : [];

export const COLUMNAS_RESELLS: ColumnaCs<FilaResell, ClaveResell>[] = [
  { clave: "fechaHora", titulo: "Fecha y hora de agenda", corto: "Fecha", grupo: "Agenda", valores: (f) => uno(f.dia), orden: (f) => f.resell.fechaHora, fecha: true, ancho: 170 },
  /* Cuándo se reservó (Lili, 26/10). El mes de los resells agendados lo decide la llamada (lib/resells-agendados.ts). */
  { clave: "agendado", titulo: "Agendado el", grupo: "Agenda", ayuda: "El día en que se reservó la llamada (la reserva original, si se reprogramó). Los importados del Airtable no lo tienen.",
    valores: (f) => uno(f.resell.agendadoEn ? diaDeNegocio(f.resell.agendadoEn) : ""), orden: (f) => f.resell.agendadoEn ?? "", fecha: true, ancho: 130 },
  { clave: "nombre", titulo: "Nombre completo", corto: "Nombre", grupo: "Agenda", valores: (f) => uno(f.resell.nombre), orden: (f) => sinTildes(f.resell.nombre), ancho: 220 },
  /* Lili, 16/12: «si el alumno me confirma que no va a renovar, verificar rápido si ya fue dado de baja». */
  { clave: "alumno", titulo: "Estado del alumno", corto: "Alumno", grupo: "Agenda",
    ayuda: "Si sigue activo o ya es baja, con la misma regla que «Alumnos activos» (Outboarding o venta cancelada/reembolsada = baja).",
    valores: (f) => [f.situacion ? SITUACION_ALUMNO[f.situacion].texto : "No es alumno"], ancho: 140 },
  { clave: "email", titulo: "Mail", grupo: "Agenda", valores: (f) => uno(f.resell.email), ancho: 220 },
  { clave: "telefono", titulo: "Teléfono", grupo: "Agenda", valores: (f) => uno(f.resell.telefono), ancho: 150 },
  { clave: "closer", titulo: "Closer", grupo: "Agenda", valores: (f) => uno(f.resell.closer), ancho: 140 },
  { clave: "estado", titulo: "Estado", grupo: "Resultado", valores: (f) => estadosDeResell(f.estado), ancho: 220 },
  /* Santi, 04/12: «caso de éxito, no logró resultado, no hizo la mentoría… para analizar eso también». */
  { clave: "mentoria", titulo: "Cómo le fue en la mentoría", corto: "Mentoría", grupo: "Resultado",
    ayuda: "Caso de éxito, no logró resultado o no hizo la mentoría. Filtrala junto con el Estado para ver quién renueva según cómo le fue.",
    valores: (f) => [resultadoDelAlumno(f.resell) || "Sin cargar"], ancho: 180 },
  /* Qué le falta para cerrarse (Mariano, 20/11): la misma regla que «Incompletos» (resellAbierto), a la vista en cada fila. */
  { clave: "falta", titulo: "Falta para cerrarla", corto: "Falta", grupo: "Resultado",
    ayuda: "Lo que hay que cargar para que la llamada deje de estar incompleta. Tocalo para completarlo.",
    valores: (f) => {
      if (f.resell.cancelada) return ["Cancelada"];
      if (Date.parse(f.resell.fechaHora) > Date.now()) return ["Todavía no pasó"];
      const falta = faltaDeLaFila(f);
      return falta.length ? falta.map((x) => x.corto) : ["Nada"];
    }, ancho: 190 },
  { clave: "cash", titulo: "Cash Collect", grupo: "Resultado", valores: (f) => numeroComoValor(f.resell.cashCollect), orden: (f) => f.resell.cashCollect ?? "", numerica: true, ancho: 120 },
  { clave: "caso", titulo: "Caso de éxito", grupo: "Resultado", valores: (f) => siNo(f.resell.casoDeExito), ancho: 110 },
  { clave: "grabacion", titulo: "Grabación", grupo: "Resultado", valores: (f) => [f.grabacion ? "Con grabación" : "Sin grabación"], texto: (f) => f.grabacion, ancho: 150 },
  /* La llamada de testimonio de los casos de éxito (Lili, 24/10). */
  { clave: "testimonio", titulo: "Testimonio", grupo: "Testimonio", ayuda: "Si es caso de éxito: si grabó el testimonio en la llamada",
    valores: (f) => [f.resell.testimonio || (esDeTestimonio(f.resell) ? "Sin cargar" : "—")], ancho: 140 },
  { clave: "linkTestimonio", titulo: "Link del testimonio", grupo: "Testimonio", valores: (f) => [f.resell.linkTestimonio ? "Con link" : "Sin link"], texto: (f) => f.resell.linkTestimonio ?? "", ancho: 150 },
  { clave: "linkPitch", titulo: "Link del pitch", grupo: "Testimonio", ayuda: "La grabación de la parte de la venta", valores: (f) => [f.resell.linkPitch ? "Con link" : "Sin link"], texto: (f) => f.resell.linkPitch ?? "", ancho: 140 },
  { clave: "notas", titulo: "Notas", grupo: "Resultado", valores: (f) => [conTexto(f.resell.notas, "Con notas", "Sin notas")], texto: (f) => f.resell.notas, ancho: 260 },
];

/* Columnas que se sumaron después: quien ya guardó las suyas las recibe una sola vez (ColumnasConfig.useColumnas). */
export const COLUMNAS_SUMADAS_RESELLS: { id: string; despuesDe: string; claves: string[] }[] = [
  { id: "grabacion-2110", despuesDe: "caso", claves: ["grabacion"] },
  { id: "testimonio-2410", despuesDe: "grabacion", claves: ["testimonio", "linkTestimonio", "linkPitch"] },
  { id: "agendado-2610", despuesDe: "fechaHora", claves: ["agendado"] },
  { id: "falta-2011", despuesDe: "estado", claves: ["falta"] },
  { id: "mentoria-0412", despuesDe: "estado", claves: ["mentoria"] },
  { id: "alumno-1612", despuesDe: "nombre", claves: ["alumno"] },
];

export const VISIBLES_RESELLS: ClaveResell[] = COLUMNAS_RESELLS.map((c) => c.clave);
export const JUEGOS_RESELLS: { id: string; nombre: string; claves: readonly ClaveResell[] }[] = [
  { id: "agenda", nombre: "Agenda", claves: ["fechaHora", "nombre", "alumno", "closer", "estado", "mentoria", "falta", "cash", "telefono"] },
  { id: "testimonio", nombre: "Testimonio", claves: ["fechaHora", "nombre", "caso", "testimonio", "linkTestimonio", "linkPitch", "falta", "grabacion"] },
  { id: "todas", nombre: "Todas", claves: VISIBLES_RESELLS },
];

export const ORDEN_RESELLS: OrdenCs<ClaveResell>[] = [{ clave: "fechaHora", desc: true }];
export const MOTOR_RESELLS = crearMotor(COLUMNAS_RESELLS, "res");

export function coincideResell(f: FilaResell, q: string): boolean {
  const t = sinTildes(q.trim());
  if (!t) return true;
  return [f.resell.nombre, f.resell.email, f.resell.telefono, f.resell.closer, f.resell.notas].some((x) => sinTildes(x ?? "").includes(t));
}

/* Cuáles llamadas de Calendly son de resell y cómo se llama su fila: viven en lib/resells.ts (lo usa también el servidor). */
export { esLlamadaDeResell, idResell } from "./resells";

/* ---------- Lo que se cuenta arriba de la tabla ---------- */

export interface ResumenClientes {
  activos: number;
  vencidos: number;
  cvPendiente: number;
  linkedinPendiente: number;
  sinNumero: number;
}

export function resumenClientes(filas: readonly FilaCliente[]): ResumenClientes {
  /* Los activos de verdad (lib/situacion-alumno.ts): los mismos que trae el atajo «Activos» y que cuenta Alumnos. */
  const activas = filas.filter((f) => f.situacionAlumno === "activo");
  return {
    activos: activas.length,
    vencidos: activas.filter((f) => f.situacion === "vencido").length,
    cvPendiente: activas.filter((f) => !f.cv).length,
    linkedinPendiente: activas.filter((f) => !f.linkedin).length,
    sinNumero: filas.filter((f) => f.numero === null).length,
  };
}

