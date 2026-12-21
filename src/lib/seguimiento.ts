import { claveEmail } from "./contactos";
import { diaDeNegocio } from "./dia-negocio";
import { indiceDeReservas, precioDeLista, ventasDeReservaIncobrable } from "./reservas";
import { esVentaDeBaja } from "./contratos-de-baja";
import { inicioReal } from "./pausas";
import { situacionDelAlumno } from "./situacion-alumno";
import type { Alumno, ConfigSeguimiento, Contacto, EstadoApp, ID, ListasCs, SeguimientoAlumno } from "./types";

/* ==================================================================
   Customer Success: el seguimiento de los alumnos (F2-09, reunión del 02/10).

   Manu: «no sería una ficha por alumno, sino una lista general, un checklist:
   cuáles faltan contactar, cuáles no contestaron, a quién hablar hoy».

   Cada alumno tiene una cadencia (cada 7, 15 o 20 días). Después de cada
   contacto, el próximo toca a los tantos días. Si no contestó, se vuelve a
   intentar a los pocos días, y después de varios intentos seguidos se
   sugiere marcarlo como «dejó de contestar». Todo eso se ajusta
   (CONFIG_POR_DEFECTO o Ajustes.seguimiento). Lo que Lili contó el 09/10 de
   cómo lo lleva en su Airtable (las columnas de Clientes, el onboarding, la
   semana y los ~20 días, y después una vez al mes) está en lib/clientes-cs.ts.

   Todo acá es puro (sin React ni base) para poder probarlo. Los días son
   «2026-10-07», del día del negocio (Argentina): no se mezclan con la hora.
   ================================================================== */

export const CONFIG_POR_DEFECTO: ConfigSeguimiento = {
  cadencias: [7, 15, 20],
  /* Día 1 (bienvenida), día 7 y después cada 20 días (Lili, 13/11: en 15 días «suele ser poco el avance que podemos evaluar»). */
  cadenciaPorDefecto: 20,
  reintentoDias: 3,
  intentosHastaDejar: 3,
};

/* Las listas de opciones de Customer Success que se pueden ajustar (lib/clientes-cs.ts trae las de siempre). */
export const CLAVES_DE_LISTAS: (keyof ListasCs)[] = [
  "stacks", "programas", "accesos", "followUps", "estadosContrato", "garantias",
  "followUpsTestimonio", "estadosVideo", "quienGraba", "resellsTestimonio", "estadosResell", "estadosCv", "recomendaciones",
];

/** Las listas que alguien ajustó, limpias: sin repetidos ni vacíos, de hasta 100 opciones de 60 caracteres. Una lista vacía no es un ajuste (vale la de siempre). */
export const LARGO_MAXIMO_DE_OPCION = 120;
export const OPCIONES_MAXIMAS_POR_LISTA = 300;

export function listasPropias(l: unknown): Partial<ListasCs> | undefined {
  if (!l || typeof l !== "object") return undefined;
  const out: Partial<ListasCs> = {};
  for (const k of CLAVES_DE_LISTAS) {
    const v = (l as Record<string, unknown>)[k];
    if (!Array.isArray(v)) continue;
    const vistos = new Set<string>();
    const lista: string[] = [];
    for (const x of v) {
      /* Topes holgados: una recomendación («Se recomienda escribirle a Aldana por consultas sobre CV y LinkedIn») pasa los 60
         caracteres y el Follow Up ya tiene más de 80 opciones. Con los topes viejos (60 y 100) se cortaban sin avisar. */
      const s = typeof x === "string" ? x.trim().slice(0, LARGO_MAXIMO_DE_OPCION) : "";
      if (s && !vistos.has(s.toLowerCase())) { vistos.add(s.toLowerCase()); lista.push(s); }
      if (lista.length >= OPCIONES_MAXIMAS_POR_LISTA) break;
    }
    if (lista.length) out[k] = lista;
  }
  return Object.keys(out).length ? out : undefined;
}

/* Sumar una opción a una lista de Servicio desde el mismo desplegable (Liliana, 21/12: «en vez de pedirte que se agregue determinada
   opción, que yo la pueda agregar fácilmente»). Si ya está escrita de otra forma («pauso mentoria» y «Pausó mentoría»), se usa la
   que hay: no se duplica. */
export type OpcionNueva =
  | { tipo: "ya-esta"; valor: string }
  | { tipo: "nueva"; valor: string; lista: string[] }
  | { tipo: "no"; motivo: string };

const claveDeOpcion = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function listaConOpcionNueva(lista: readonly string[], texto: string): OpcionNueva {
  const valor = (texto ?? "").replace(/\s+/g, " ").trim();
  if (!claveDeOpcion(valor)) return { tipo: "no", motivo: "Escribí la opción nueva." };
  const igual = lista.find((x) => claveDeOpcion(x) === claveDeOpcion(valor));
  if (igual) return { tipo: "ya-esta", valor: igual };
  if (valor.length > LARGO_MAXIMO_DE_OPCION) return { tipo: "no", motivo: `Muy larga: hasta ${LARGO_MAXIMO_DE_OPCION} letras.` };
  if (lista.length >= OPCIONES_MAXIMAS_POR_LISTA) return { tipo: "no", motivo: `La lista ya tiene ${OPCIONES_MAXIMAS_POR_LISTA} opciones: sacá alguna en Clientes → Más → Ajustar listas.` };
  return { tipo: "nueva", valor, lista: [...lista, valor] };
}

/** La configuración que se usa: la de Ajustes, saneada, o la de siempre. */
export function configSeguimiento(c?: Partial<ConfigSeguimiento> | null): ConfigSeguimiento {
  const cadencias = [...new Set((c?.cadencias ?? []).map((n) => Math.round(Number(n))).filter((n) => n >= 1 && n <= 365))]
    .sort((a, b) => a - b);
  const lista = cadencias.length ? cadencias : CONFIG_POR_DEFECTO.cadencias;
  const entero = (n: unknown, min: number, max: number, defecto: number) => {
    const x = Math.round(Number(n));
    return Number.isFinite(x) && x >= min && x <= max ? x : defecto;
  };
  const porDefecto = entero(c?.cadenciaPorDefecto, 1, 365, CONFIG_POR_DEFECTO.cadenciaPorDefecto);
  const listas = listasPropias(c?.listas);
  const contarDesde = typeof c?.contarDesde === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.contarDesde) ? c.contarDesde : undefined;
  return {
    cadencias: lista,
    /* La cadencia de arranque tiene que ser una de las que se pueden elegir. */
    cadenciaPorDefecto: lista.includes(porDefecto) ? porDefecto : lista[0],
    reintentoDias: entero(c?.reintentoDias, 1, 60, CONFIG_POR_DEFECTO.reintentoDias),
    intentosHastaDejar: entero(c?.intentosHastaDejar, 1, 20, CONFIG_POR_DEFECTO.intentosHastaDejar),
    ...(listas ? { listas } : {}),
    ...(contarDesde ? { contarDesde } : {}),
  };
}

/* ---------- días ---------- */

const MS_DIA = 86_400_000;
const comoUTC = (dia: string) => {
  const [a, m, d] = dia.slice(0, 10).split("-").map(Number);
  return Date.UTC(a, (m || 1) - 1, d || 1);
};

/** «2026-10-07» más n días (n puede ser negativo). */
export function sumarDias(dia: string, n: number): string {
  return new Date(comoUTC(dia) + n * MS_DIA).toISOString().slice(0, 10);
}

/** Cuántos días pasaron entre dos días (hasta − desde). */
export const diasEntre = (desde: string, hasta: string) => Math.round((comoUTC(hasta) - comoUTC(desde)) / MS_DIA);

/** El día de hoy en el negocio. */
export const hoyDelNegocio = (ahora: Date = new Date()) => diaDeNegocio(ahora.toISOString());

/* ---------- el seguimiento de un alumno ---------- */

export const idSeguimiento = (alumnoId: ID) => `seg_${alumnoId}`;

/** El seguimiento de un alumno al que todavía no se le cargó nada. */
export function seguimientoVacio(alumnoId: ID, cfg: ConfigSeguimiento, cuando = new Date().toISOString()): SeguimientoAlumno {
  return {
    id: idSeguimiento(alumnoId), alumnoId,
    cadenciaDias: cfg.cadenciaPorDefecto,
    ultimoContacto: null, proximoContacto: null,
    intentosSinRespuesta: 0, ultimoIntento: null, dejoDeContestar: false,
    cvCorregido: false, cvCorregidoEn: null, linkedinCorregido: false, linkedinCorregidoEn: null,
    notas: "", actualizadoEn: cuando, actualizadoPor: "",
    /* La ficha del cliente (lib/clientes-cs.ts): vacía hasta que Customer Success la cargue. */
    numero: null, telefono: "", edad: null, nacimiento: null, otrosMails: [], stack: "", dni: "", domicilio: "", programas: [], planDePago: "",
    duracionMeses: null, fechaEgreso: null, sesionesMentor: null, contactoInicial: null, contactoSemana: null,
    acceso: "", followUp: "", garantia: "", accesoWhatsapp: false, accesoZoom: false, accesoWibo: false,
    contratoFirmado: "", estadoContrato: "", closerNombre: "", responsableCv: "", reporteManual: null,
  };
}

/** Desde cuándo se cuenta la cadencia: el último contacto o, si nunca lo hubo, cuando entró; y nunca antes de `contarDesde` (ver `ConfigSeguimiento.contarDesde`). */
export const baseDeCadencia = (s: Pick<SeguimientoAlumno, "ultimoContacto">, alumno: Pick<Alumno, "inicio">, contarDesde?: string): string => {
  const base = s.ultimoContacto ?? diaDeNegocio(alumno.inicio);
  return contarDesde && contarDesde > base ? contarDesde : base;
};

/** Cuándo toca el próximo contacto: el que se cargó o, si no hay, base + cadencia. */
export function proximoDe(s: Pick<SeguimientoAlumno, "ultimoContacto" | "proximoContacto" | "cadenciaDias">, alumno: Pick<Alumno, "inicio">, contarDesde?: string): string {
  return s.proximoContacto ?? sumarDias(baseDeCadencia(s, alumno, contarDesde), s.cadenciaDias);
}

/** El próximo contacto con la demora de inicio y las pausas (lib/pausas.ts): mientras no cursa no le toca el contacto, el próximo es
 *  el día en que retoma. Vale la que corre hoy (empuja cualquier contacto anterior a su fin) y también las que vienen: si el que tocaba
 *  cae adentro de una pausa que todavía no empezó, pasa al día en que termina (Lili, 13/11: Marco Mazzetti, demora hasta el 21/11 y
 *  pausa del 22/11 al 22/12, y la ficha decía «en 15 días lo tenés que contactar»: sólo miraba la demora que corría hoy). Si ese día
 *  cae en otra pausa, al fin de ésa. `hasta` es el día en que retoma. */
export function proximoConPausas(proximo: string, pausas: readonly { desde: string; hasta: string }[], hoy: string): string {
  const bloques = [...pausas].filter((b) => b.desde && b.hasta).sort((a, b) => a.desde.localeCompare(b.desde));
  let p = proximo;
  for (let vuelta = 0; vuelta <= bloques.length; vuelta++) {
    const antes = p;
    for (const b of bloques) {
      const correHoy = b.desde <= hoy && hoy < b.hasta;
      if ((b.desde <= p && p < b.hasta) || (correHoy && p < b.hasta)) p = b.hasta;
    }
    if (p === antes) break;
  }
  return p;
}

/** Por qué el próximo contacto no es «último + cadencia»: todavía no arranca, o está en una pausa. */
export type MotivoDelProximo = "arranca" | "retoma";

export interface ProximoContacto {
  dia: string;
  motivo: MotivoDelProximo | null;
}

/** LA regla del próximo contacto (Lili, 30/11): lo que tocaba por la cadencia, pero nunca antes de que arranque el programa ni adentro
 *  de una pausa. Matias Musso firmó el 30/11 un contrato que empieza el 15/03/27, Lili lo contactó ese día y la ficha decía «20 dic»:
 *  se miraban la demora y las pausas, no la fecha de inicio. Cuando la demora se carga aparte el inicio es el día de la compra y la
 *  demora empuja; cuando la fecha viene en el contrato, al firmar pasa a ser el inicio del alumno y no hay ninguna demora cargada.
 *  El día que arranca le toca, y sigue tocándole hasta que se lo contacta. La usan Clientes, la ficha, los paneles, «A contactar hoy»
 *  y lo que dicen los avisos: el valor guardado no se toca, así que si la fecha de inicio cambia, esto cambia solo. */
export function proximoContactoDe(
  s: Pick<SeguimientoAlumno, "ultimoContacto" | "proximoContacto" | "cadenciaDias" | "pausas">,
  alumno: Pick<Alumno, "inicio">, hoy: string, contarDesde?: string,
): ProximoContacto {
  const pausas = s.pausas ?? [];
  const inicio = diaDeNegocio(alumno.inicio) || "";
  const arranca = inicio ? inicioReal(inicio, pausas) : "";
  const tocaba = proximoDe(s, alumno, contarDesde);
  const dia = proximoConPausas(arranca > tocaba ? arranca : tocaba, pausas, hoy);
  return { dia, motivo: dia === tocaba ? null : dia === arranca ? "arranca" : "retoma" };
}

/* ---------- Los dos primeros contactos del alumno nuevo (Lili, 13/11) ----------
   Día 1 (el día que entra): bienvenida y primer contacto. Día 7: contacto semanal. Después, cada 20 días desde el último.
   Los dos primeros son los que no se pueden dejar pasar: tienen su lista propia en Mi panel (lib/panel-servicio.ts).
   «Ingreso» es el día de la venta; con demora de inicio, la semana se cuenta desde que arranca de verdad. */

/** A los cuántos días de empezar toca el contacto semanal. */
export const DIA_CONTACTO_SEMANAL = 7;
/** Hasta cuántos días después de entrar se lo busca en las listas del ingreso: de ahí en más sigue el seguimiento de cada 20 días. */
export const DIAS_DEL_INGRESO = 20;

export interface ContactosDeIngreso {
  /** Falta la bienvenida / primer contacto. */
  inicial: boolean;
  /** Cumplió la semana y falta el contacto semanal. */
  semanal: boolean;
  /** Días desde que entró (negativo si todavía no empezó). */
  desdeElIngreso: number;
  /** Días desde que arrancó de verdad. */
  desdeElInicio: number;
}

/** Qué contactos del ingreso faltan. Un contacto cargado en la ficha vale, y también cualquier «Último contacto» posterior al día
 *  que correspondía (Lili marcaba el último contacto y la lista seguía diciendo que faltaba el primero: 13/11).
 *  `completoReserva`: el día que pagó lo que le faltaba a su reserva (lib/reservas.ts → diaQueCompletoLaReserva). Ese día entra de verdad y
 *  lleva la bienvenida al programa: la que se le dio al reservar no vale (Lili, 30/11: Fabiola Tapara reservó en diciembre de 2025, completó
 *  el 30/11/26 y no aparecía en ningún lado). */
export function contactosDeIngreso(
  x: { inicio: string; inicioReal?: string; contactoInicial: string | null; contactoSemana: string | null; ultimoContacto: string | null; completoReserva?: string | null },
  hoy: string,
): ContactosDeIngreso {
  const completo = (x.completoReserva ?? "").slice(0, 10);
  const ingreso = completo || x.inicio.slice(0, 10);
  const arranque = (x.inicioReal || x.inicio).slice(0, 10);
  const uc = (x.ultimoContacto ?? "").slice(0, 10);
  if (!ingreso) return { inicial: false, semanal: false, desdeElIngreso: 0, desdeElInicio: 0 };
  const desdeElIngreso = diasEntre(ingreso, hoy);
  const desdeElInicio = diasEntre(arranque, hoy);
  const inicialHecho = (completo ? (x.contactoInicial ?? "").slice(0, 10) >= completo : Boolean(x.contactoInicial)) || (uc !== "" && uc >= ingreso);
  const semanalHecho = Boolean(x.contactoSemana) || (uc !== "" && diasEntre(arranque, uc) >= DIA_CONTACTO_SEMANAL);
  return {
    inicial: !inicialHecho && desdeElIngreso >= 0 && desdeElIngreso <= DIAS_DEL_INGRESO,
    semanal: !semanalHecho && desdeElInicio >= DIA_CONTACTO_SEMANAL && desdeElInicio <= DIAS_DEL_INGRESO,
    desdeElIngreso, desdeElInicio,
  };
}

/** «Lo contacté»: queda como último contacto hoy y el próximo toca a la cadencia. Corta la racha de «no contestó». Con el día de
 *  ingreso del alumno (`inicio`), si es de las primeras semanas también deja marcado el contacto inicial o el semanal. */
export function aplicarContacto(s: SeguimientoAlumno, hoy: string, quien = "", cuando = new Date().toISOString(), inicio?: string): SeguimientoAlumno {
  const k = inicio ? diasEntre(inicio.slice(0, 10), hoy) : -1;
  const delIngreso: Partial<SeguimientoAlumno> = {};
  if (k >= 0 && k <= DIAS_DEL_INGRESO) {
    if (!s.contactoInicial) delIngreso.contactoInicial = hoy;
    /* Con el primero ya hecho, un contacto de la semana 1 en adelante es el semanal (dos días de margen: no esperar al día justo). */
    else if (!s.contactoSemana && k >= DIA_CONTACTO_SEMANAL - 2) delIngreso.contactoSemana = hoy;
  }
  return {
    ...s, ...delIngreso, ultimoContacto: hoy, proximoContacto: sumarDias(hoy, s.cadenciaDias),
    intentosSinRespuesta: 0, ultimoIntento: null, dejoDeContestar: false,
    actualizadoEn: cuando, actualizadoPor: quien,
  };
}

/* ---------- Cada contacto queda en su día (Liliana, 11/12) ----------
   «Si ayer contacté a 30 alumnos y hoy vuelvo a contactar a algunos, el sistema los suma hoy pero los descuenta de ayer.» Pasaba porque
   el único dato era `ultimoContacto`, que cada contacto pisa. Ahora cada contacto suma su día a `diasDeContacto` y nada lo borra; los
   «Contactados el día…» del panel y el historial cuentan de ahí. */

const esDiaValido = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.slice(0, 10));

/** Todos los días en que se contactó a un alumno: los anotados, más el último, el inicial y el semanal (que son contactos también, y en
 *  las filas de antes de la lista son lo único que hay). Sin repetir, de más viejo a más nuevo. */
export function diasDeContactoDe(s: Partial<Pick<SeguimientoAlumno, "diasDeContacto" | "ultimoContacto" | "contactoInicial" | "contactoSemana">> | null | undefined): string[] {
  if (!s) return [];
  const todos = [...(Array.isArray(s.diasDeContacto) ? s.diasDeContacto : []), s.ultimoContacto, s.contactoInicial, s.contactoSemana];
  return [...new Set(todos.filter(esDiaValido).map((d) => d.slice(0, 10)))].sort();
}

/** ¿Se lo contactó ese día? */
export const contactadoElDia = (s: Parameters<typeof diasDeContactoDe>[0], dia: string): boolean => diasDeContactoDe(s).includes(dia);

/** Después de un cambio en el seguimiento: si el cambio trae un contacto nuevo (el último, el inicial o el semanal cambiaron), su día
 *  queda anotado. Lo que ya estaba anotado no se borra nunca: corregir la fecha del último contacto no saca el día de antes. Lo llama
 *  el store en TODO guardado del seguimiento, venga de «Lo contacté», de la ficha o de la tabla de Clientes. */
export function conDiasDeContacto(antes: Partial<SeguimientoAlumno> | null | undefined, despues: SeguimientoAlumno): SeguimientoAlumno {
  const lista = [...new Set([
    ...diasDeContactoDe(antes),
    ...diasDeContactoDe(despues),
  ])].sort();
  const ya = despues.diasDeContacto ?? [];
  const igual = lista.length === ya.length && lista.every((d, i) => d === ya[i]);
  return igual ? despues : { ...despues, diasDeContacto: lista };
}

/** «No contestó»: cuenta un intento y se vuelve a probar a los pocos días. No cuenta como contacto. */
export function aplicarNoContesto(s: SeguimientoAlumno, hoy: string, cfg: ConfigSeguimiento, quien = "", cuando = new Date().toISOString()): SeguimientoAlumno {
  return {
    ...s, intentosSinRespuesta: s.intentosSinRespuesta + 1, ultimoIntento: hoy,
    proximoContacto: sumarDias(hoy, cfg.reintentoDias),
    actualizadoEn: cuando, actualizadoPor: quien,
  };
}

/** Cambiar la cadencia recalcula el próximo desde el último contacto (o el ingreso). */
export function aplicarCadencia(s: SeguimientoAlumno, dias: number, alumno: Pick<Alumno, "inicio">, quien = "", cuando = new Date().toISOString(), contarDesde?: string): SeguimientoAlumno {
  const cambiada = { ...s, cadenciaDias: dias };
  return { ...cambiada, proximoContacto: sumarDias(baseDeCadencia(cambiada, alumno, contarDesde), dias), actualizadoEn: cuando, actualizadoPor: quien };
}

/** «Dejó de contestar»: sale de la lista del día. Al volver a marcarlo como contactado, vuelve. */
export function aplicarDejoDeContestar(s: SeguimientoAlumno, dejo: boolean, quien = "", cuando = new Date().toISOString()): SeguimientoAlumno {
  return { ...s, dejoDeContestar: dejo, actualizadoEn: cuando, actualizadoPor: quien };
}

/** Marcar o desmarcar el CV o el LinkedIn corregido; guarda el día en que se corrigió. */
export function aplicarCorreccion(
  s: SeguimientoAlumno, que: "cv" | "linkedin", corregido: boolean, hoy: string, quien = "", cuando = new Date().toISOString(),
): SeguimientoAlumno {
  return que === "cv"
    ? { ...s, cvCorregido: corregido, cvCorregidoEn: corregido ? hoy : null, actualizadoEn: cuando, actualizadoPor: quien }
    : { ...s, linkedinCorregido: corregido, linkedinCorregidoEn: corregido ? hoy : null, actualizadoEn: cuando, actualizadoPor: quien };
}

/* ---------- la lista ---------- */

export type SituacionSeguimiento =
  /* Ya pasó el día en que tocaba. */
  | "vencido"
  /* Toca hoy. */
  | "hoy"
  /* Todavía falta. */
  | "al-dia"
  /* Marcado como «dejó de contestar»: no se lo persigue. */
  | "no-contesta"
  /* Sólo pagó la reserva (o su Follow Up dice «Reserva»): el programa todavía no arrancó, no entra al seguimiento. */
  | "reserva"
  /* Pausado, egresado o dado de baja: no entra al seguimiento. */
  | "fuera";

export interface FilaSeguimiento {
  id: ID;
  alumno: Alumno;
  /* Null si todavía no se le cargó nada: se muestra con la cadencia de arranque. */
  seguimiento: SeguimientoAlumno | null;
  contacto?: Contacto;
  pais: string;
  aniosExperiencia?: number;
  tecnologias: string;
  cadenciaDias: number;
  ultimoContacto: string | null;
  proximoContacto: string;
  /* Días de atraso: más de 0 es vencido, 0 es hoy y menos de 0, lo que falta. */
  atraso: number;
  situacion: SituacionSeguimiento;
  intentosSinRespuesta: number;
  /* Ya van varios intentos seguidos sin respuesta: se sugiere marcarlo como «dejó de contestar». */
  sugerirDejoDeContestar: boolean;
  dejoDeContestar: boolean;
  cvCorregido: boolean;
  linkedinCorregido: boolean;
}

export const seguimientoDelAlumno = (e: Pick<EstadoApp, "seguimientos">, alumnoId: ID) =>
  (e.seguimientos ?? []).find((s) => s.alumnoId === alumnoId) ?? null;

/* La persona detrás de cada alumno, por todos los caminos que hay (el lead, el
   contacto o, como último recurso, el mail), armada una sola vez para toda la
   lista: con cientos de alumnos y miles de leads, buscar uno por uno se nota. */
export function indiceDeContactos(e: Pick<EstadoApp, "contactos" | "leads">) {
  const porId = new Map(e.contactos.map((c) => [c.id, c] as const));
  const lead = new Map(e.leads.map((l) => [l.id, l] as const));
  const porMail = new Map<string, Contacto>();
  for (const c of e.contactos) {
    const k = claveEmail(c.email);
    if (k && !porMail.has(k)) porMail.set(k, c);
  }
  return (a: Alumno): Contacto | undefined => {
    if (a.leadId) {
      const l = lead.get(a.leadId);
      const c = (l ? porId.get(l.contactoId ?? l.id) : undefined) ?? porId.get(a.leadId);
      if (c) return c;
    }
    const k = claveEmail(a.email);
    return k ? porMail.get(k) : undefined;
  };
}

/* Quién terminó el servicio (Follow Up en Outboarding) y en qué está cada alumno: la regla única vive en lib/situacion-alumno.ts. */
export { terminoElServicio } from "./situacion-alumno";

/** La situación de un alumno según cuándo le toca el próximo contacto. */
export function situacionDe(estado: Alumno["estado"], dejoDeContestar: boolean, atraso: number, followUp?: string | null, enReserva = false, ventaDeBaja = false, reservaIncobrable = false): SituacionSeguimiento {
  /* La misma regla que cuenta los activos en toda la app (lib/situacion-alumno.ts): la reserva todavía no arrancó; outboarding, una
     venta cancelada o reembolsada y lo marcado a mano (pausado, egresado, baja) quedan fuera del seguimiento. */
  const s = situacionDelAlumno({ estado, followUp, enReserva, ventaDeBaja, reservaIncobrable });
  if (s === "reserva") return "reserva";
  if (s !== "activo") return "fuera";
  if (dejoDeContestar) return "no-contesta";
  return atraso > 0 ? "vencido" : atraso === 0 ? "hoy" : "al-dia";
}

/** Una fila por alumno, con lo del contacto, el seguimiento y el último testimonio. */
export function filasDeSeguimiento(e: EstadoApp, hoy: string): FilaSeguimiento[] {
  const cfg = configSeguimiento(e.ajustes.seguimiento);
  const contactoDe = indiceDeContactos(e);
  const seg = new Map((e.seguimientos ?? []).map((s) => [s.alumnoId, s] as const));
  const esReserva = indiceDeReservas(e.cuotas ?? [], precioDeLista(e));
  const ventasDeBaja = new Set((e.ventas ?? []).filter((v) => esVentaDeBaja(v.estado)).map((v) => v.id));
  const reservasIncobrables = ventasDeReservaIncobrable(e.cuotas ?? []);
  return e.alumnos.map((a): FilaSeguimiento => {
    const s = seg.get(a.id) ?? null;
    const base = s ?? seguimientoVacio(a.id, cfg);
    const contacto = contactoDe(a);
    /* En pausa o antes de arrancar no toca el contacto: lo mismo que en Clientes y en el panel de Servicio. */
    const proximo = proximoContactoDe(base, a, hoy, cfg.contarDesde).dia;
    const atraso = diasEntre(proximo, hoy);
    return {
      id: a.id, alumno: a, seguimiento: s, contacto,
      pais: (contacto?.pais || a.pais || "").trim(),
      aniosExperiencia: contacto?.aniosExperiencia,
      tecnologias: (contacto?.tecnologias ?? "").trim(),
      cadenciaDias: base.cadenciaDias,
      ultimoContacto: base.ultimoContacto,
      proximoContacto: proximo,
      atraso,
      situacion: situacionDe(a.estado, base.dejoDeContestar, atraso, base.followUp, esReserva(a, base.followUp), Boolean(a.ventaId && ventasDeBaja.has(a.ventaId)), Boolean(a.ventaId && reservasIncobrables.has(a.ventaId))),
      intentosSinRespuesta: base.intentosSinRespuesta,
      sugerirDejoDeContestar: !base.dejoDeContestar && base.intentosSinRespuesta >= cfg.intentosHastaDejar,
      dejoDeContestar: base.dejoDeContestar,
      cvCorregido: base.cvCorregido,
      linkedinCorregido: base.linkedinCorregido,
    };
  });
}

/** A quién contactar hoy: los que ya les toca (o se pasaron), con lo más vencido arriba. */
export function aContactarHoy(filas: FilaSeguimiento[]): FilaSeguimiento[] {
  return filas
    .filter((f) => f.situacion === "vencido" || f.situacion === "hoy")
    .sort((x, y) => y.atraso - x.atraso
      /* A igual atraso, primero el que más intentos sin respuesta lleva, y después por nombre. */
      || y.intentosSinRespuesta - x.intentosSinRespuesta
      || x.alumno.nombre.localeCompare(y.alumno.nombre, "es"));
}

export interface ResumenSeguimiento {
  /* Alumnos activos en seguimiento. */
  activos: number;
  vencidos: number;
  hoy: number;
  alDia: number;
  noContestan: number;
  sinCv: number;
  sinLinkedin: number;
}

export function resumenDeSeguimiento(filas: FilaSeguimiento[]): ResumenSeguimiento {
  const activas = filas.filter((f) => f.situacion !== "fuera" && f.situacion !== "reserva");
  const cuenta = (p: (f: FilaSeguimiento) => boolean) => activas.filter(p).length;
  return {
    activos: activas.length,
    vencidos: cuenta((f) => f.situacion === "vencido"),
    hoy: cuenta((f) => f.situacion === "hoy"),
    alDia: cuenta((f) => f.situacion === "al-dia"),
    noContestan: cuenta((f) => f.situacion === "no-contesta"),
    sinCv: cuenta((f) => !f.cvCorregido),
    sinLinkedin: cuenta((f) => !f.linkedinCorregido),
  };
}

/* ---------- cómo se lee en pantalla ---------- */

/** «Hace 3 días», «Hoy», «En 5 días» para el atraso de un próximo contacto. */
export function textoDeAtraso(atraso: number): string {
  if (atraso === 0) return "Hoy";
  if (atraso > 0) return atraso === 1 ? "Venció ayer" : `Vencido hace ${atraso} días`;
  return atraso === -1 ? "Mañana" : `En ${-atraso} días`;
}

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** El próximo contacto como se dice en un aviso: «15 mar 2027, cuando arranca». */
export function textoDelProximo(p: ProximoContacto, hoy: string = hoyDelNegocio()): string {
  return `${formatoDia(p.dia, hoy)}${p.motivo === "arranca" ? ", cuando arranca" : p.motivo === "retoma" ? ", cuando retoma" : ""}`;
}

/** «2026-10-07» como «7 oct» (con el año si no es el de hoy). Un día vacío, «—». */
export function formatoDia(dia: string | null | undefined, hoy: string = hoyDelNegocio()): string {
  if (!dia) return "—";
  const [a, m, d] = dia.slice(0, 10).split("-").map(Number);
  if (!a || !m || !d) return "—";
  return `${d} ${MESES_CORTOS[m - 1]}${a === Number(hoy.slice(0, 4)) ? "" : ` ${a}`}`;
}
