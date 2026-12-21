/* Los pasos del Guion de venta Apicanta v1 y la cuenta de la nota (11/12, pedido de Juan Cruz: «que esté bien calibrado cada paso y
   que el resumen de todos esos pasos dé la nota final; si no, el puntaje es mentiroso»).
   El modelo ya no pone notas: marca cada paso como hecho / parcial / no / no_aplica con su cita, y una segunda pasada revisa los
   «no» y «parcial» barriendo toda la transcripción sin fiarse de la etiqueta de quién habla (Fathom mezcla los turnos: el 11/12 la
   pregunta de la plata del closer quedó en boca del prospecto y el QC dijo que no la había hecho). La nota de cada etapa y la
   general salen de acá, con una cuenta fija que se puede leer y discutir. Funciones puras: las usan el análisis, el informe y las
   pruebas. Si cambia el guion, se cambian estos pasos y se sube VERSION_PROMPT. */

import type { EtapaQc } from "./prompt";

export type EstadoPaso = "hecho" | "parcial" | "no" | "no_aplica";
export const ESTADOS_PASO: EstadoPaso[] = ["hecho", "parcial", "no", "no_aplica"];

export interface PasoGuion {
  id: string;
  etapa: EtapaQc;
  titulo: string;
  /** Qué cuenta como hecho (lo lee el modelo). */
  cuenta: string;
  /** Cuándo va no_aplica (si no se dice, el paso siempre aplica). */
  noAplica?: string;
  nuevo?: boolean;
  /** Cuánto pesa en su etapa (1 si no se dice). Acordado con Santi y Mariano el 21/12: la consecuencia de inacción vale 3 y el
      seguimiento con día y hora 0,3. */
  peso?: number;
}

export const pesoDe = (id: string): number => PASOS_GUION.find((p) => p.id === id)?.peso ?? 1;

export const PASOS_GUION: PasoGuion[] = [
  // 1 · Apertura y marco
  { id: "ap_marco", etapa: "apertura", titulo: "Tiempo y marco", nuevo: true,
    cuenta: "chequea que el prospecto tenga el tiempo libre y deja el marco: cómo sigue la llamada y que al final decide sí o no." },
  { id: "ap_ficha", etapa: "apertura", titulo: "Confirma la ficha",
    cuenta: "repasa con preguntas cortas al menos tres de: edad, años de experiencia, si trabaja, cuánto cobra en dólares, entrevistas de los últimos meses." },
  { id: "ap_ingles", etapa: "apertura", titulo: "Prueba de inglés en vivo",
    cuenta: "le habla o le hace hablar en inglés en la llamada y le da un veredicto sobre su nivel." },
  { id: "ap_potencial", etapa: "apertura", titulo: "Número de potencial",
    cuenta: "le pone un número de sueldo posible con su perfil y le pregunta si entra en sus expectativas (o cuánto tenía pensado)." },
  { id: "ap_webinar", etapa: "apertura", titulo: "Videos y webinar",
    cuenta: "pregunta si vio los videos o casos que se le mandaron, o qué le llamó la atención del webinar." },

  // 2 · Descubrimiento (A · Estrella polar + plata, tiempo y quién decide)
  { id: "de_objetivo", etapa: "descubrimiento", titulo: "Objetivo con número",
    cuenta: "le hace decir qué busca concretamente, con un número de sueldo o un puesto." },
  { id: "de_historia", etapa: "descubrimiento", titulo: "Hace cuánto y qué hizo",
    cuenta: "pregunta hace cuánto lo quiere y qué hizo hasta ahora para lograrlo." },
  { id: "de_siguiendo_asi", etapa: "descubrimiento", titulo: "¿Siguiendo así llegás?",
    cuenta: "le pregunta si haciendo lo mismo, o solo, va a llegar tan rápido como quiere." },
  { id: "de_motivo", etapa: "descubrimiento", titulo: "Motivo profundo",
    cuenta: "pregunta por qué es importante para él y repregunta («¿hay algo más?», «¿por qué?») hasta llegar a algo personal." },
  { id: "de_por_que_ahora", etapa: "descubrimiento", titulo: "¿Por qué ahora?",
    cuenta: "pregunta qué lo hace importante ahora, qué lo detonó o por qué no lo pospone." },
  { id: "de_plata", etapa: "descubrimiento", titulo: "Con qué plata cuenta", nuevo: true,
    cuenta: "antes del precio, pregunta por su situación de plata para invertir: ahorros, tarjeta, si cubre los gastos, si tendría que organizarse. Cualquier pregunta del closer sobre ahorros o finanzas del hogar es válida, aunque la haga por otro motivo («¿cuánto tenés ahorrado?» para un viaje o una boda). Citá la PRIMERA que haga en la llamada: si fue antes o después del precio lo decide el sistema con «minutoPrecio»." },
  { id: "de_escucha", etapa: "descubrimiento", titulo: "El prospecto habla",
    cuenta: "en el descubrimiento el prospecto habla la mayor parte: preguntas abiertas, sin charlas largas del closer ni motivos que el prospecto no dijo. Este paso lo decide el sistema con la lista «monologos»: marcalo como te parezca, no cuenta." },

  // 3 · Meta y brecha (B · Visualización, C · Consecuencia de inacción)
  { id: "me_visualizacion", etapa: "meta", titulo: "Visualización (B)",
    cuenta: "antes del precio, le hace imaginar el resultado logrado («imaginate que te llega la propuesta…», «¿cómo te va a impactar?») y pregunta qué va a sentir o cómo cambia su vida." },
  { id: "me_emocion", etapa: "meta", titulo: "Se queda en la emoción",
    cuenta: "sobre la respuesta de la visualización, repregunta o la valida (el «ack»), o corrige el condicional («si llegara» → «cuando llegue»).",
    noAplica: "no hubo visualización (ya se descuenta en ese paso)." },
  { id: "me_consecuencia", etapa: "meta", titulo: "Consecuencia de inacción (C)", peso: 3,
    cuenta: "le hace decir cómo se ve seguir igual («si no hacés nada y pasan seis meses / un año…», «¿te ves con el mismo sueldo?») y si se conformaría. Vale en cualquier momento de la llamada: antes del precio o al final, cuando el prospecto no quiere pagar. Es el paso que más pesa." },
  { id: "me_responsabilidad", etapa: "meta", titulo: "Responsabilidad y decisión",
    cuenta: "le hace decir que el cambio depende de él («¿quién es el único que puede cambiarlo?», «¿estás dispuesto a…?») o marca una línea en la arena." },

  // 4 · Presentación en 3 pasos
  { id: "pr_transicion", etapa: "presentacion", titulo: "Transición con permiso",
    cuenta: "pide permiso para mostrar cómo trabaja Yari y deja claro que después decide si se suma." },
  { id: "pr_yari", etapa: "presentacion", titulo: "Historia de Yari",
    cuenta: "cuenta la historia de Yari (de dónde arrancó y a dónde llegó).",
    noAplica: "la saltea a propósito porque con ese prospecto juega en contra: por ejemplo, no tiene inglés o título y pasar de 700 a 7.000 lo alejaría en vez de acercarlo. Tiene que verse en la llamada que la presentación se armó para él." },
  { id: "pr_que_es", etapa: "presentacion", titulo: "Qué no es y qué sí",
    cuenta: "dice qué no es (curso genérico, bootcamp, videos sueltos) y qué sí (mentoría personalizada)." },
  { id: "pr_casos", etapa: "presentacion", titulo: "Casos parecidos",
    cuenta: "muestra casos de alumnos parecidos al prospecto (edad, inglés, experiencia o rol). Parcial si los casos no se parecen o no los conecta con él." },
  { id: "pr_personaliza", etapa: "presentacion", titulo: "Personaliza con lo que dijo",
    cuenta: "la presentación retoma lo que más le pesa al prospecto de lo que contó en el descubrimiento (su objetivo, su motivo, su miedo, su perfil) y hace foco ahí, en vez de contarla igual que a cualquiera. No hace falta usar todo: alcanza con lo que más pesa. Parcial si sólo lo nombra de pasada." },
  { id: "pr_ancla", etapa: "presentacion", titulo: "Ancla el precio y lo pausa",
    cuenta: "dice el valor y lo pone en pausa para explicar la metodología («se recupera con el primer sueldo», «después vemos números»). Decir el precio en la presentación y pausarlo es lo que pide el guion: no es una falla." },
  { id: "pr_tres_pasos", etapa: "presentacion", titulo: "Los 3 pasos con un sí",
    cuenta: "explica alineación (roadmap, perfil), volumen de entrevistas y acompañamiento (clases, comunidad) y pide confirmación («¿hasta acá está claro?», «¿qué creés que te genera?»). Parcial si explica sin pedir confirmación o saltea un paso." },
  { id: "pr_compromiso", etapa: "presentacion", titulo: "Compromiso",
    cuenta: "plantea que el resultado pide compromiso de su parte (ejemplo del gimnasio o equivalente) y le pregunta si lo tiene." },
  { id: "pr_doble_certeza", etapa: "presentacion", titulo: "Doble certeza",
    cuenta: "pregunta si ve con claridad cómo lo logra. La segunda pregunta («¿ves algún motivo por el cual no lo lograríamos?») es opcional: el closer la hace según la certeza que ve. Parcial si busca la señal sin preguntarla (lo da por entendido)." },

  // 5 · Precio y formas de pago
  { id: "in_permiso", etapa: "inversion", titulo: "Permiso y total",
    cuenta: "pide permiso para ir a números y repite el total y que se recupera con el primer sueldo." },
  { id: "in_opciones", etapa: "inversion", titulo: "Opciones y elegir",
    cuenta: "presenta las opciones de pago de la más conveniente a la más larga (contado, pagos, tarjeta) y le hace elegir cuál es realizable. Parcial si da una sola opción o las opciones salen sólo porque el prospecto preguntó." },
  { id: "in_escalera", etapa: "inversion", titulo: "Escalera si no alcanza",
    cuenta: "si la opción elegida no le alcanza, ofrece de a una: entrada con saldo con fecha, reserva o downsell, a cambio de avanzar hoy.",
    noAplica: "el prospecto pudo pagar una opción sin pedir otra cosa." },
  { id: "in_sin_concesiones", etapa: "inversion", titulo: "Sin concesiones gratis",
    cuenta: "no baja el precio sin que el prospecto avance a cambio y no repite escasez armada («que quede entre nosotros», «un descuento que elijo aplicarlo con vos»). Hecho = no lo hizo.",
    noAplica: "la llamada no llegó al precio." },

  // 6 · Objeciones (por cada objeción, los cuatro pasos)
  { id: "ob_bajar", etapa: "objeciones", titulo: "Baja la presión y reconoce",
    cuenta: "ante la objeción, primero baja la presión y la reconoce («es normal», «gracias por decírmelo»), sin discutirla de entrada.",
    noAplica: "no hubo objeciones." },
  { id: "ob_aclarar", etapa: "objeciones", titulo: "Aclara sin suponer",
    cuenta: "pregunta qué hay detrás de la objeción en vez de suponerlo o etiquetarlo.", noAplica: "no hubo objeciones." },
  { id: "ob_aislar", etapa: "objeciones", titulo: "Aísla",
    cuenta: "pregunta si es lo único que lo frena («si le encontramos la vuelta, ¿avanzás?»); con terceros, aísla dos veces.",
    noAplica: "no hubo objeciones." },
  { id: "ob_resolver", etapa: "objeciones", titulo: "Resuelve con sus palabras y una opción",
    cuenta: "la resuelve con lo que el prospecto dijo en el descubrimiento y, si es plata, con una opción concreta (otra forma de pago, entrada, reserva). Parcial si sólo reencuadra sin opción.",
    noAplica: "no hubo objeciones." },

  // 7 · Cierre y próximo paso
  { id: "ci_pide", etapa: "cierre", titulo: "Pide la decisión",
    cuenta: "pide la decisión de avanzar con el compromiso («¿estás para dar el paso?») y repregunta si la respuesta es floja.",
    noAplica: "la llamada se cortó antes de poder pedirla." },
  { id: "ci_cobro", etapa: "cierre", titulo: "Cobra en la llamada",
    cuenta: "concreta el pago en la llamada (link o transferencia, espera, comprobante) y, si el banco bloquea, busca otra vía en el momento.",
    noAplica: "el prospecto no pagó nada en la llamada. Una reserva que se paga otro día («mañana te pago los 200») no es venta: es posible reserva y la llamada se mide como que no cerró." },
  { id: "ci_bienvenida", etapa: "cierre", titulo: "Datos y bienvenida",
    cuenta: "pide documento y dirección para el contrato y da la bienvenida: accesos por mail, Liliana le escribe, próximos pasos.",
    noAplica: "el prospecto no pagó nada en la llamada (una posible reserva tampoco cuenta)." },
  { id: "ci_opciones_escrito", etapa: "cierre", titulo: "Opciones por escrito",
    cuenta: "si no cierra, le deja las opciones de pago por escrito o la reserva si el freno es la plata del día.",
    noAplica: "el prospecto pagó en la llamada (compra o reserva pagada). Si quedó una posible reserva para otro día, aplica." },
  { id: "ci_seguimiento", etapa: "cierre", titulo: "Seguimiento con día y hora", peso: 0.3,
    cuenta: "si no cierra, agenda el próximo contacto con día y hora concretos, y con quien decide si decide con otra persona. «Espero tu respuesta» o «cualquier cosa me escribís» = no. Pesa poco: muchos closers hacen el seguimiento a su ritmo.",
    noAplica: "el prospecto pagó en la llamada (compra o reserva pagada). Si quedó una posible reserva para otro día, aplica." },
];

/** Fallas que restan en la etapa donde pasan (una vez cada una: un error, un castigo). */
export const FALLAS_QC = [
  { id: "tono", titulo: "Tono", resta: 3,
    que: "humilla, insulta o pone calificativos sobre la persona (cobarde, cagón, nada sobre su capacidad), frases de género, usa su situación familiar para avergonzarlo, groserías dirigidas a él, sarcasmo ante una duda (p. ej. «te vas a quedar comiendo arroz o en la calle por invertir…»). Confrontar con permiso o incluyéndose («a mí también me pasó», «estás muy en escasez» sobre algo que él mismo nombró) NO es falla. Decirle que viene procrastinando o preguntarle si quiere seguir procrastinando tampoco (sobre todo si él contó que lo viene posponiendo): es parte del método." },
  { id: "promesa", titulo: "Promesa", resta: 2,
    que: "promete sueldo o plazo («en dos meses conseguís trabajo y lo cubrís», «no hay chance de que no lo ganes», «te garantizamos»). Nombrar la garantía extendida oficial (acompañarlo sin cargo hasta lograrlo con el reporte semanal) NO es promesa." },
  { id: "cuidado", titulo: "Cuidado", resta: 3,
    que: "el prospecto contó algo delicado (depresión, salud, una crisis) y el closer lo usó para presionar, o siguió vendiendo ante una señal de riesgo." },
] as const;
export type FallaQc = (typeof FALLAS_QC)[number]["id"];

export interface PasoMarcado { paso: string; estado: EstadoPaso; minuto: string | null; cita: string | null; porque: string | null; revisado?: boolean }
export interface FallaMarcada { tipo: FallaQc; etapa: EtapaQc; minuto: string | null; cita: string | null; porque?: string | null }

const VALOR: Record<EstadoPaso, number | null> = { hecho: 1, parcial: 0.5, no: 0, no_aplica: null };
/** Una etapa con menos pasos que se puedan evaluar queda sin nota: con un solo paso, la nota es 10 o 1 y no dice nada (16/12, Roldán
    tenía 10 en cierre porque la llamada se cortó y sólo quedó «pide la decisión»). */
export const MIN_PASOS_ETAPA = 2;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface NotasCalculadas {
  etapas: Record<EtapaQc, number | null>;
  general: number | null;
  /** Por etapa: pasos cumplidos sobre los que aplican y lo que restaron las fallas (para mostrar la cuenta). */
  detalle: Record<EtapaQc, { hechos: number; aplican: number; resta: number; pasos: number }>;
}

/**
 * La nota de cada etapa = 10 × (puntos sumados) / (puntos posibles de los pasos que aplican), menos lo que restan las fallas de esa
 * etapa (mínimo 1). Cada paso vale su peso (1 si no se dice): hecho = peso, parcial = la mitad, no = 0.
 * Una etapa con menos de MIN_PASOS_ETAPA pasos que apliquen queda sin nota (N/A). La nota general = el promedio de las etapas con nota.
 * Un paso que falta en la lista del modelo cuenta como «no»: si no está marcado, no se hizo.
 */
export function calcularNotas(pasos: PasoMarcado[], fallas: FallaMarcada[], etapasIds: readonly EtapaQc[]): NotasCalculadas {
  const porId = new Map(pasos.map((p) => [p.paso, p]));
  const etapas = {} as NotasCalculadas["etapas"];
  const detalle = {} as NotasCalculadas["detalle"];
  for (const e of etapasIds) {
    let suma = 0;
    let aplican = 0;
    let pasosQueCuentan = 0;
    for (const def of PASOS_GUION.filter((p) => p.etapa === e)) {
      const v = VALOR[porId.get(def.id)?.estado ?? "no"];
      if (v === null) continue;
      const peso = def.peso ?? 1;
      suma += v * peso;
      aplican += peso;
      pasosQueCuentan += 1;
    }
    const vistos = new Set<string>();
    let resta = 0;
    for (const f of fallas) {
      if (f.etapa !== e || vistos.has(f.tipo)) continue;
      vistos.add(f.tipo);
      resta += FALLAS_QC.find((x) => x.id === f.tipo)?.resta ?? 0;
    }
    suma = r2(suma);
    aplican = r2(aplican);
    detalle[e] = { hechos: suma, aplican, resta, pasos: pasosQueCuentan };
    etapas[e] = pasosQueCuentan >= MIN_PASOS_ETAPA ? r1(Math.max(1, Math.min(10, (10 * suma) / aplican - resta))) : null;
  }
  const conNota = Object.values(etapas).filter((n): n is number => typeof n === "number");
  return { etapas, general: conNota.length ? r1(conNota.reduce((a, b) => a + b, 0) / conNota.length) : null, detalle };
}

/** Para comparar una cita con la transcripción: minúsculas, sin acentos ni signos, espacios simples. */
export function normalizarTexto(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
}

/** ¿La cita está en la transcripción? Literal (normalizada) o, si es larga, con al menos 6 palabras seguidas iguales. */
export function citaEnTranscripcion(cita: string | null, transcripcionNormalizada: string): boolean {
  if (!cita) return false;
  const c = normalizarTexto(cita.replace(/^[«"“]|[»"”]$/g, ""));
  if (!c) return false;
  if (transcripcionNormalizada.includes(c)) return true;
  const w = c.split(" ");
  if (w.length < 6) return false;
  for (let i = 0; i + 6 <= w.length; i++) if (transcripcionNormalizada.includes(w.slice(i, i + 6).join(" "))) return true;
  return false;
}

/**
 * Junta la primera pasada con la revisión de faltantes: un «no» o «parcial» sube sólo si la revisión trae una cita que está en la
 * transcripción. Nunca baja un paso (la revisión es para encontrar lo que se escapó, no para castigar de nuevo).
 */
export function aplicarRevision(pasos: PasoMarcado[], revision: PasoMarcado[], transcripcion: string): PasoMarcado[] {
  const tx = normalizarTexto(transcripcion);
  const rev = new Map(revision.map((r) => [r.paso, r]));
  const orden: Record<EstadoPaso, number> = { no: 0, parcial: 1, hecho: 2, no_aplica: 3 };
  return pasos.map((p) => {
    const r = rev.get(p.paso);
    if (!r || (p.estado !== "no" && p.estado !== "parcial")) return p;
    if (r.estado === "no_aplica" && p.estado === "no") return { ...p, estado: "no_aplica", porque: r.porque ?? p.porque, revisado: true };
    if (orden[r.estado] <= orden[p.estado] || r.estado === "no_aplica") return p;
    if (!citaEnTranscripcion(r.cita, tx)) return p;
    return { ...p, estado: r.estado, minuto: r.minuto ?? p.minuto, cita: r.cita, porque: r.porque ?? p.porque, revisado: true };
  });
}

/** «mm:ss» o «h:mm:ss» → segundos; null si no se puede leer («15:xx», vacío). */
export function segundos(m: string | null | undefined): number | null {
  const p = (m ?? "").trim().split(":");
  if (p.length < 2 || p.length > 3 || p.some((x) => !/^\d{1,2}$/.test(x))) return null;
  const n = p.map(Number);
  return n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n[0] * 60 + n[1];
}

/** Un tramo en que el closer habla de corrido antes de presentar, o le pone al prospecto un motivo que no dijo. */
export interface Monologo { minuto: string | null; cita: string | null }

/** Lo que el sistema decide con datos y no con el criterio del modelo (16/12: con criterio, el modelo daba ½ siempre o cambiaba de regla). */
export interface DatosAjuste {
  inicioCortado?: boolean;
  /** Minuto en que el closer dice el precio por primera vez (null si no llegó al precio). */
  minutoPrecio?: string | null;
  /** Monólogos del closer antes de presentar, con la cita ya comprobada. Sin la lista, «El prospecto habla» queda como lo marcó el modelo. */
  monologos?: Monologo[];
}

/**
 * Lo que no se puede o no corresponde descontar, y lo que sale de una regla fija:
 * - si la grabación arranca con la charla ya empezada, un paso de la apertura que no aparece no es «no»: no quedó grabado;
 * - sin visualización no hay emoción en la que quedarse: se descuenta una sola vez;
 * - «Con qué plata cuenta»: cualquier pregunta por la plata antes del precio es 1; después del precio es 0, porque el paso es saberlo
 *   antes de decir el precio (preguntar por medios de pago al cobrar lo hacen todos). Lo decide el minuto, no el modelo;
 * - «El prospecto habla»: sin monólogos del closer antes de presentar es 1, con uno es ½ y con dos o más es 0.
 */
export function ajustarPasos(pasos: PasoMarcado[], datos: DatosAjuste | boolean = {}): PasoMarcado[] {
  const d: DatosAjuste = typeof datos === "boolean" ? { inicioCortado: datos } : datos;
  const apertura = new Set(PASOS_GUION.filter((x) => x.etapa === "apertura").map((x) => x.id));
  const sinVisualizacion = pasos.some((p) => p.paso === "me_visualizacion" && p.estado === "no");
  const precio = segundos(d.minutoPrecio);
  return pasos.map((p) => {
    if (p.paso === "de_plata" && (p.estado === "hecho" || p.estado === "parcial") && precio !== null) {
      const s = segundos(p.minuto);
      if (s === null) return p;
      return s < precio
        ? { ...p, estado: "hecho", porque: `Pregunta por la plata antes del precio (el precio llega en el ${d.minutoPrecio}).` }
        : { ...p, estado: "no", porque: `Pregunta por la plata recién después del precio${p.cita ? ` («${p.cita}», ${p.minuto})` : ` (${p.minuto})`}; el precio llega en el ${d.minutoPrecio}. El paso es saberlo antes.` };
    }
    if (p.paso === "de_escucha" && d.monologos) {
      const m = d.monologos;
      const donde = m.map((x) => x.minuto).filter(Boolean).join(", ");
      if (!m.length) return { ...p, estado: "hecho", minuto: null, cita: null, porque: "Antes de presentar, el closer no hace monólogos ni le pone motivos que el prospecto no dijo." };
      return { ...p, estado: m.length === 1 ? "parcial" : "no", minuto: m[0].minuto, cita: m[0].cita,
        porque: `Antes de presentar, el closer ${m.length === 1 ? "tiene un monólogo" : `tiene ${m.length} monólogos`} o le pone motivos que el prospecto no dijo${donde ? ` (${donde})` : ""}. Con uno vale ½; con dos o más, 0.` };
    }
    if (p.estado !== "no") return p;
    if (d.inicioCortado && apertura.has(p.paso)) {
      return { ...p, estado: "no_aplica", porque: "La grabación arranca con la charla ya empezada: no se puede saber si lo hizo." };
    }
    if (sinVisualizacion && p.paso === "me_emocion") {
      return { ...p, estado: "no_aplica", porque: "No hubo visualización: ya se descuenta en ese paso." };
    }
    return p;
  });
}

/** Los monólogos que cuentan: con la cita en la transcripción y, si se sabe el precio, antes de él. */
export function monologosValidos(monologos: Monologo[], transcripcion: string, minutoPrecio?: string | null): Monologo[] {
  const tx = normalizarTexto(transcripcion);
  const precio = segundos(minutoPrecio);
  return monologos.filter((m) => {
    if (!citaEnTranscripcion(m.cita, tx)) return false;
    const s = segundos(m.minuto);
    return precio === null || s === null || s < precio;
  });
}

/** Lo que dijo la revisión de cada falla: «indice» es su lugar en la lista que se le pasó. */
export interface FallaRevisada { indice: number; confirmada: boolean; porque: string | null }

/** Una falla resta sólo si su cita está en la transcripción y la revisión no la descartó. */
export function filtrarFallas(fallas: FallaMarcada[], revision: FallaRevisada[], transcripcion: string): FallaMarcada[] {
  const tx = normalizarTexto(transcripcion);
  const rev = new Map(revision.map((r) => [r.indice, r]));
  return fallas.flatMap((f, i) => {
    const r = rev.get(i);
    if (!citaEnTranscripcion(f.cita, tx) || r?.confirmada === false) return [];
    return [r?.porque ? { ...f, porque: r.porque } : f];
  });
}

const COMA = (n: number) => String(n).replace(".", ",");

/**
 * «Por qué cada nota»: la cuenta de cada etapa y qué pasó con cada paso, con su minuto. Sale de los datos, no del modelo: es lo que
 * se muestra cuando alguien pregunta por qué tal etapa tiene tal nota.
 */
export function porQueCadaNota(
  pasos: PasoMarcado[], fallas: FallaMarcada[], etapas: readonly { id: EtapaQc; titulo: string }[],
): string {
  const calc = calcularNotas(pasos, fallas, etapas.map((e) => e.id));
  const porId = new Map(pasos.map((p) => [p.paso, p]));
  const celda = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
  const NOMBRE: Record<EstadoPaso, string> = { hecho: "✔ 1", parcial: "½", no: "✘ 0", no_aplica: "No cuenta" };
  const punto = (est: EstadoPaso, peso: number) => peso === 1 || est === "no_aplica" ? NOMBRE[est]
    : est === "hecho" ? `✔ ${COMA(peso)}` : est === "parcial" ? `½ (${COMA(r2(peso / 2))} de ${COMA(peso)})` : `✘ 0 de ${COMA(peso)}`;
  const bloques = etapas.map((e) => {
    const d = calc.detalle[e.id];
    const n = calc.etapas[e.id];
    const suyas = fallas.filter((f) => f.etapa === e.id);
    const cuenta = n === null
      ? (d.pasos ? `Sin nota: sólo ${d.pasos} paso se podía evaluar, y con uno solo la nota sería 10 o 1 sin decir nada.` : "Sin nota: ningún paso de esta etapa se podía evaluar.")
      : `${COMA(d.hechos)} de ${COMA(d.aplican)} puntos = ${COMA(r1((10 * d.hechos) / d.aplican))}${d.resta ? ` − ${d.resta} por fallas` : ""}${(10 * d.hechos) / d.aplican - d.resta < 1 ? " (el mínimo es 1)" : ""}.`;
    const filas = PASOS_GUION.filter((p) => p.etapa === e.id).map((def) => {
      const p = porId.get(def.id);
      const cita = p?.cita && p.estado !== "no" && p.estado !== "no_aplica" ? `«${p.cita}»` : "";
      const porque = p?.estado === "hecho" ? cita || (p.porque ?? "") : [p?.porque ?? "No apareció en la llamada.", cita].filter(Boolean).join(" ");
      const min = p?.minuto && p.estado !== "no" && p.estado !== "no_aplica" ? ` [${p.minuto}]` : "";
      return `| ${def.titulo}${def.nuevo ? " (Nuevo)" : ""}${def.peso && def.peso !== 1 ? ` (vale ${COMA(def.peso)})` : ""} | ${punto(p?.estado ?? "no", def.peso ?? 1)} | ${celda(porque)}${min} |`;
    });
    const restas = suyas.map((f) => {
      const t = FALLAS_QC.find((x) => x.id === f.tipo);
      return `- Falla de ${t?.titulo.toLowerCase() ?? f.tipo} (−${t?.resta ?? 0}): «${f.cita ?? ""}»${f.minuto ? ` [${f.minuto}]` : ""}${f.porque ? `. ${f.porque}` : ""}`;
    });
    return [`**${e.titulo}: ${n === null ? "N/A" : `${COMA(n)}/10`}.** ${cuenta}`, "", "| Paso del guion | Punto | Por qué |", "|---|---|---|", ...filas, ...(restas.length ? ["", ...restas] : [])].join("\n");
  });
  const conNota = etapas.map((e) => calc.etapas[e.id]).filter((x): x is number => x !== null);
  const general = calc.general === null ? "" : `\n\n**Nota general: ${COMA(calc.general)}/10.** Es el promedio de las etapas con nota: (${conNota.map(COMA).join(" + ")}) / ${conNota.length}.`;
  return `**Por qué cada nota**\n\nCada paso del guion vale 1 si lo hizo, ½ si lo hizo a medias o tarde y 0 si no apareció. La consecuencia de inacción vale 3 y el seguimiento con día y hora 0,3. Los que no se podían evaluar no cuentan.\n\n${bloques.join("\n\n")}${general}`;
}

/** Mete «Por qué cada nota» en el informe, justo después de la tabla de etapas (o al final si no la encuentra). */
export function agregarPorQue(md: string, porQue: string): string {
  const ini = md.search(/^\*\*Etapas\b/m);
  const rel = ini < 0 ? -1 : md.slice(ini + 2).search(/^\*\*[^*]/m);
  if (rel < 0) return `${md.trimEnd()}\n\n${porQue}\n`;
  const corte = ini + 2 + rel;
  return `${md.slice(0, corte).trimEnd()}\n\n${porQue}\n\n${md.slice(corte)}`;
}

/** El texto de los pasos para el prompt (una sola fuente: esta lista). */
export function pasosParaPrompt(titulosEtapa: Record<EtapaQc, string>): string {
  const etapas = [...new Set(PASOS_GUION.map((p) => p.etapa))];
  return etapas.map((e, i) => {
    const filas = PASOS_GUION.filter((p) => p.etapa === e).map((p) =>
      `- ${p.id} · ${p.titulo}${p.nuevo ? " (Nuevo)" : ""}: hecho si ${p.cuenta}${p.noAplica ? ` no_aplica si ${p.noAplica}` : ""}`);
    return `${i + 1}. ${titulosEtapa[e]} (${e})\n${filas.join("\n")}`;
  }).join("\n");
}

/** El bloque que recibe el informe largo: notas calculadas y cada paso con su estado y su cita. */
export function notasParaInforme(
  pasos: PasoMarcado[], fallas: FallaMarcada[], etapas: readonly { id: EtapaQc; titulo: string }[],
): string {
  const calc = calcularNotas(pasos, fallas, etapas.map((e) => e.id));
  const porId = new Map(pasos.map((p) => [p.paso, p]));
  const bloques = etapas.map((e) => {
    const d = calc.detalle[e.id];
    const n = calc.etapas[e.id];
    const cab = `${e.titulo}: ${n === null ? "N/A" : `${n}/10`} (${d.hechos} de ${d.aplican} puntos${d.resta ? `, menos ${d.resta} por fallas` : ""})`;
    const filas = PASOS_GUION.filter((p) => p.etapa === e.id).map((def) => {
      const p = porId.get(def.id);
      const est = p?.estado ?? "no";
      const ev = p?.cita ? ` «${p.cita}»${p.minuto ? ` [${p.minuto}]` : ""}` : p?.porque ? ` — ${p.porque}` : "";
      return `  - ${def.titulo}: ${est}${ev}`;
    });
    return [cab, ...filas].join("\n");
  });
  const f = fallas.length
    ? `Fallas:\n${fallas.map((x) => `  - ${x.tipo} en ${x.etapa}: «${x.cita ?? ""}»${x.minuto ? ` [${x.minuto}]` : ""}`).join("\n")}`
    : "Fallas: ninguna.";
  return `NOTAS CALCULADAS (copialas tal cual):\nNota general: ${calc.general === null ? "N/A" : `${calc.general}/10`}\n${bloques.join("\n")}\n${f}`;
}

/**
 * Por si el modelo igual cambió algún número: en el informe, la tabla de etapas y la nota general quedan con las notas calculadas.
 * Toca sólo la columna «Nota» de las filas de etapa y la línea «## Nota general de la llamada».
 */
export function forzarNotasEnInforme(
  md: string, notas: { etapas: Record<EtapaQc, number | null>; general: number | null }, etapas: readonly { id: EtapaQc; titulo: string }[],
): string {
  const fmt = (n: number | null) => (n === null ? "N/A" : `${n}/10`);
  let out = md.replace(/^(##\s*Nota general de la llamada:\s*)[^\n]*/im, (_m, pre) => `${pre}${fmt(notas.general)}`);
  /* Sólo dentro del bloque «**Etapas…**» (hasta el próximo título en negrita): la línea de tiempo tiene las mismas filas. */
  const ini = out.search(/^\*\*Etapas\b/m);
  if (ini < 0) return out;
  const resto = out.slice(ini + 2);
  const finRel = resto.search(/^\*\*[^*]/m);
  const fin = finRel < 0 ? out.length : ini + 2 + finRel;
  let bloque = out.slice(ini, fin);
  for (const e of etapas) {
    const titulo = e.titulo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`^(\\|\\s*${titulo}\\s*\\|\\s*)([^|]*?)(\\s*\\|)`, "gim");
    bloque = bloque.replace(re, (_m, a, _n, c) => `${a}${fmt(notas.etapas[e.id])}${c}`);
  }
  return out.slice(0, ini) + bloque + out.slice(fin);
}
