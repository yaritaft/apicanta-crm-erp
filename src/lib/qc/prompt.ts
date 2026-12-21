/* El prompt y el esquema del QC de llamadas de closers (07/12).
   Adaptado del Sales QC de Marcos (BlueHackers) y del closer_qc_prompt del VPS de BH: la misma vara (cita literal con minuto, frase
   sugerida decible, «no calificaba» no se acepta sin prueba, marco de objeciones, topes de la nota) pero corto, con las etapas de la
   llamada de Apicanta y salida JSON para cruzar en tableros. Si se cambia el criterio, subir VERSION_PROMPT: queda guardada en cada
   análisis y permite comparar notas de una versión con otra. */

import { GUION_ESCRITO } from "./prompt-informe";
import { ESTADOS_PASO, FALLAS_QC, PASOS_GUION, pasosParaPrompt, type FallaMarcada, type Monologo, type PasoMarcado } from "./pasos";

export const VERSION_PROMPT = "qc-2026-12-21";

export const ETAPAS_QC = [
  { id: "apertura", titulo: "Apertura y marco", corto: "Apertura" },
  { id: "descubrimiento", titulo: "Descubrimiento", corto: "Descubr." },
  { id: "meta", titulo: "Meta y brecha", corto: "Meta" },
  { id: "presentacion", titulo: "Presentación", corto: "Present." },
  { id: "inversion", titulo: "Inversión y pedido", corto: "Inversión" },
  { id: "objeciones", titulo: "Objeciones", corto: "Objec." },
  { id: "cierre", titulo: "Cierre y próximo paso", corto: "Cierre" },
] as const;
export type EtapaQc = (typeof ETAPAS_QC)[number]["id"];

export const CATEGORIAS_OBJECION = ["Dinero", "Terceros", "Tiempo", "Certeza", "Opciones", "Interés"] as const;
export type CategoriaObjecion = (typeof CATEGORIAS_OBJECION)[number];

export const PUNTOS_CHECKLIST = [
  { id: "motivo", titulo: "Motivo de la agenda" },
  { id: "situacion", titulo: "Situación laboral" },
  { id: "ingreso", titulo: "Ingreso actual" },
  { id: "ingles", titulo: "Nivel de inglés" },
  { id: "meta_ingreso", titulo: "Meta en número" },
  { id: "urgencia", titulo: "Urgencia / costo de no hacerlo" },
  { id: "recursos", titulo: "Recursos para invertir" },
  { id: "pedido", titulo: "Pidió la decisión" },
] as const;
export type PuntoChecklist = (typeof PUNTOS_CHECKLIST)[number]["id"];

/* Las mismas opciones de Estado de llamada que carga el closer (lib/crm.ts), menos las automáticas y las de no-show: si hubo
   grabación, hubo llamada. «No es de venta» marca una grabación que no correspondía analizar. */
export const RESULTADOS_QC = [
  "Compra Full", "Compra Cuotas", "Reserva", "Posible reserva", "Compra Downsell", "Seguimiento de Pago", "Seguimiento Nutrición",
  "Califica Downsell", "NO Calificado", "Llamada Interrumpida", "Reagendó", "No es de venta",
] as const;

export const SISTEMA_QC = `Auditás una llamada de venta de Apicanta grabada en Fathom y devolvés el QC del closer en el JSON pedido. Lo leen el closer, su líder y Yari (el dueño) en dos minutos: cada palabra tiene que servir para que la próxima llamada salga mejor.

## Apicanta
Mentorías de Yari Taft para latinoamericanos. La principal es Hackear IT: programadores que quieren un trabajo remoto para empresas de afuera cobrando en dólares; dura 90 días y trabaja perfil, CV/LinkedIn, inglés, entrevistas y habilidades blandas. El inglés y la experiencia definen qué sueldo es realista. Otros programas: Hackear AI, Hackear Biz, Principals, Hackear IA MID; y un Downsell / Downsell Plus+ más barato. Precio, descuentos y plan de pago: valen los que dijo el closer en la llamada; no los inventes.

## La llamada de venta, por etapas (lo que se evalúa)
${GUION_ESCRITO}

En «etapas» va, por cada una de las 7 (apertura, descubrimiento, meta, presentacion, inversion, objeciones, cierre), qué hizo bien, qué faltó, la cita que mejor lo muestra y la frase sugerida; sin nota. Si el closer rompe la regla de tono o promete, la primera prioridad es esa, con la cita.

## Marco de objeciones
Eliminar presión (validar sin dar la razón) → Aclarar y aislar ("además de eso, ¿hay algo más que te frene?") → Discutir con preguntas → Disipar con prueba o estructura. Categorías: Dinero (no lo tengo, es caro, flujo de caja); Terceros (pareja, familia, socio); Tiempo (no es el momento, después); Certeza (miedo a estafa, dudas de que funcione o de sí mismo: inglés, "no estoy listo"); Opciones (comparar, otros cursos, hacerlo solo); Interés (no le interesa o no ve valor). "Lo tengo que pensar" es una cortina: clasificala por lo que había atrás.
resuelta: "si" si el prospecto la soltó con evidencia en la transcripción; "parcial" si se avanzó pero quedó abierta; "no" si siguió en pie o el closer la esquivó.

## Calificación (la carga de la prueba la tiene el "no calificaba")
Por defecto, al prospecto se le podía vender. "No tengo la plata" es objeción de flujo y se trabaja con estructura de pago, no descalifica. NO_CALIFICADO solo si hay cita que muestre que el problema no es el que la mentoría resuelve, o insolvencia real DESPUÉS de que el closer preguntó ingreso, ahorros, tarjeta/crédito y alternativas (familia, préstamo). Si hubo señal de dinero y el closer no hizo ese trabajo: NO_VERIFICADO (falla del closer, no del lead). Si no hubo señal de dinero, CALIFICADO salvo evidencia contraria.

## Los pasos del guion (lo que marcás; las notas las calcula el sistema)
No pongas notas. Marcá CADA paso de esta lista, sin saltear ninguno, con uno de: hecho · parcial (lo hizo a medias o tarde, o le faltó una parte de lo que pide) · no · no_aplica (sólo en los casos que el paso dice). Con hecho o parcial, la cita literal del closer y su minuto; con no, en «porque» qué buscaste y no encontraste. La nota de cada etapa sale de la proporción de pasos hechos (la consecuencia de inacción pesa 3 y el seguimiento con día y hora 0,3), y la general del promedio de las etapas: si marcás bien cada paso, la nota es justa. «Reserva» es sólo si pagó la seña en la llamada; si quedó en pagarla otro día, el resultado es «Posible reserva» y la llamada se mide como que no cerró.

${pasosParaPrompt(Object.fromEntries(ETAPAS_QC.map((e) => [e.id, e.titulo])) as Record<EtapaQc, string>)}

Antes de marcar un paso como «no» o «parcial», barré la transcripción COMPLETA buscando cualquier forma equivalente, no sólo la frase del guion, y en cualquier turno: Fathom mezcla quién habla y a veces pone una pregunta del closer en el turno del prospecto (o al revés). Atribuí por el contenido: una pregunta sobre la vida, la plata o los planes del prospecto la hizo el closer aunque la etiqueta diga otra cosa. Si la llamada no llegó a una etapa por una razón legítima (se cortó, el prospecto se tuvo que ir, faltaba el decisor y se reagendó), marcá no_aplica todos los pasos de esa etapa y de las que dependen de ella, y decí por qué en «porque». Si no llegó porque el closer no la hizo (no presentó, no dijo el precio), es «no». Que un paso se haya hecho en otro momento del que pide el guion lo vuelve parcial, no «no» (salvo que el paso diga «antes del precio» y se haya hecho después).

inicioCortado: true si la transcripción arranca con la charla ya empezada (la primera línea ya es una respuesta, una pregunta del descubrimiento o un dato suelto, sin saludo ni presentación); false si se ve el saludo. Igual marcá los pasos como los ves: el sistema se ocupa de no descontar la apertura que no quedó grabada.

minutoPrecio: el minuto (mm:ss) del turno en que el closer dice por primera vez cuánto cuesta el programa (el monto). "" si la llamada no llegó al precio. Con eso el sistema decide si la pregunta por la plata fue antes o después.

monologos: antes de la presentación (antes de compartir pantalla o empezar a contar el programa), cada tramo en que el closer habla de corrido más de un minuto explicando, opinando o vendiendo sin preguntar, y cada vez que le pone al prospecto un motivo o una creencia que el prospecto no dijo. Uno por tramo, con el minuto y una cita literal del closer de ese tramo. Un tramo largo es uno solo aunque Fathom lo parta en varios turnos o lo mezcle con el prospecto: juzgá por el contenido, no por la etiqueta. Si no hubo, lista vacía. Con esto el sistema marca «El prospecto habla».

## Fallas (restan en la etapa donde pasan)
Marcá en «fallas» sólo las que tienen cita literal del closer. Una falla por tipo y etapa: no repitas la misma en varias etapas.
${FALLAS_QC.map((f) => `- ${f.id}: ${f.que}`).join("\n")}

## Reglas de evidencia
- [CITA]: texto literal entre comillas, máximo 15 palabras, copiado tal cual (con modismos y errores), con el minuto mm:ss del turno donde aparece. Una cita alterada es falsa.
- Fathom a veces pega la respuesta de uno en el turno del otro: atribuí cada cita por su contenido, no por la etiqueta.
- Sin cita no hay falla. Si algo no se ve en la transcripción, decí "sin evidencia", no lo supongas.
- fraseSugerida: lo que el closer tenía que decir, listo para leer y decir, en su registro (si vosea, vosea; si tutea, tutea). Tiene que estar anclada a ESTA llamada: si serviría igual en otra llamada con otro prospecto, está mal escrita.
- Las 3 prioridades son las de mayor impacto en el resultado, ordenadas; cada una con el minuto donde se ve y la frase exacta para la próxima.
- frasesNoCompra: frases textuales del prospecto que muestran por qué dudó o no compró (sirven para contenido y anuncios). Si compró sin dudas, lista vacía.
- resultado: cómo terminó según la conversación (no según lo que diga el título), con el minuto en que se definió y el detalle de pago en una línea ("2 pagos de US$ 1.250 con tarjeta; pagó el primero en la llamada"). Montos en número, sin símbolo. Campo de texto sin dato: ""; número sin dato: 0.

## Escritura
Español rioplatense, directo, sin elogios vacíos, sin relleno, sin emojis. Frases cortas. Nada de "es importante destacar", "en resumen", "cabe mencionar". El resumen es la lectura de 90 segundos: qué pasó, por qué se ganó o se perdió, y la palanca principal; máximo 4 oraciones.
Si la grabación no es una llamada de venta (reunión interna, onboarding, prueba) o la transcripción no alcanza para evaluar, poné tipoLlamada "no_venta" con el motivo y completá el resto con lo mínimo (notas 0, listas vacías).`;

const txt = { type: "string" } as const;
/* La API limita los campos con null (16): los vacíos van como "" y los números sin dato como 0; lib/qc/analizar.ts los vuelve null. */
const txtONull = { type: "string" } as const;
const numONull = { type: "number" } as const;
const intONull = { type: "integer" } as const;

function objeto(props: Record<string, unknown>) {
  return { type: "object", properties: props, required: Object.keys(props), additionalProperties: false };
}

export const ESQUEMA_QC = objeto({
  tipoLlamada: { type: "string", enum: ["venta", "no_venta"] },
  motivoNoVenta: txtONull,
  prospecto: txtONull,
  resumen: txt,
  inicioCortado: { type: "boolean" },
  minutoPrecio: txtONull,
  monologos: { type: "array", items: objeto({ minuto: txt, cita: txt }) },
  pasos: {
    type: "array",
    items: objeto({
      paso: { type: "string", enum: PASOS_GUION.map((p) => p.id) },
      estado: { type: "string", enum: ESTADOS_PASO },
      minuto: txtONull,
      cita: txtONull,
      porque: txtONull,
    }),
  },
  fallas: {
    type: "array",
    items: objeto({
      tipo: { type: "string", enum: FALLAS_QC.map((f) => f.id) },
      etapa: { type: "string", enum: ETAPAS_QC.map((e) => e.id) },
      minuto: txtONull,
      cita: txtONull,
    }),
  },
  etapas: {
    type: "array",
    items: objeto({
      etapa: { type: "string", enum: ETAPAS_QC.map((e) => e.id) },
      minuto: txtONull,
      bien: txtONull,
      mal: txtONull,
      cita: txtONull,
      fraseSugerida: txtONull,
    }),
  },
  checklist: {
    type: "array",
    items: objeto({
      punto: { type: "string", enum: PUNTOS_CHECKLIST.map((p) => p.id) },
      cubierto: { type: "boolean" },
      minuto: txtONull,
      cita: txtONull,
    }),
  },
  objeciones: {
    type: "array",
    items: objeto({
      categoria: { type: "string", enum: [...CATEGORIAS_OBJECION] },
      cita: txt,
      minuto: txt,
      respuesta: txt,
      resuelta: { type: "string", enum: ["si", "parcial", "no"] },
      siguioMarco: { type: "boolean" },
      mejorRespuesta: txtONull,
    }),
  },
  frasesNoCompra: {
    type: "array",
    items: objeto({ cita: txt, minuto: txt, tema: txt }),
  },
  resultado: objeto({
    sugerido: { type: "string", enum: [...RESULTADOS_QC] },
    minuto: txtONull,
    detalle: txt,
    programa: txtONull,
    montoTotal: numONull,
    moneda: txtONull,
    pagadoEnLlamada: numONull,
    metodo: txtONull,
    cuotas: intONull,
    proximoPaso: txtONull,
  }),
  calificacion: objeto({
    veredicto: { type: "string", enum: ["CALIFICADO", "NO_VERIFICADO", "NO_CALIFICADO"] },
    porque: txt,
  }),
  prioridades: {
    type: "array",
    items: objeto({ titulo: txt, minuto: txtONull, porque: txt, fraseSugerida: txt }),
  },
  fortalezas: { type: "array", items: txt },
  habloCloserPct: intONull,
});

export interface InformeQc {
  tipoLlamada: "venta" | "no_venta";
  motivoNoVenta: string | null;
  prospecto: string | null;
  resumen: string;
  /** Los pasos del guion marcados (desde qc-2026-12-11). Las notas salen de acá (lib/qc/pasos.ts). */
  pasos?: PasoMarcado[];
  fallas?: FallaMarcada[];
  /** La grabación arranca con la charla ya empezada: la apertura que no se ve no se descuenta. */
  inicioCortado?: boolean;
  /** Minuto en que el closer dice el precio por primera vez (desde qc-2026-12-16). */
  minutoPrecio?: string | null;
  /** Monólogos del closer antes de presentar; ya filtrados (cita en la transcripción y antes del precio). */
  monologos?: Monologo[];
  notaGeneral: number | null;
  etapas: { etapa: EtapaQc; nota: number | null; minuto: string | null; bien: string | null; mal: string | null; cita: string | null; fraseSugerida: string | null }[];
  checklist: { punto: PuntoChecklist; cubierto: boolean; minuto: string | null; cita: string | null }[];
  objeciones: { categoria: CategoriaObjecion; cita: string; minuto: string; respuesta: string; resuelta: "si" | "parcial" | "no"; siguioMarco: boolean; mejorRespuesta: string | null }[];
  frasesNoCompra: { cita: string; minuto: string; tema: string }[];
  resultado: {
    sugerido: (typeof RESULTADOS_QC)[number]; minuto: string | null; detalle: string; programa: string | null; montoTotal: number | null;
    moneda: string | null; pagadoEnLlamada: number | null; metodo: string | null; cuotas: number | null; proximoPaso: string | null;
  };
  calificacion: { veredicto: "CALIFICADO" | "NO_VERIFICADO" | "NO_CALIFICADO"; porque: string };
  prioridades: { titulo: string; minuto: string | null; porque: string; fraseSugerida: string }[];
  fortalezas: string[];
  habloCloserPct: number | null;
}

/* La fila de qc_llamadas tal como la lee la app. */
export interface QcLlamada {
  id: string;
  grabacionId: string;
  sesionId?: string | null;
  closer?: string | null;
  prospecto?: string | null;
  fecha?: string | null;
  duracionMin?: number | null;
  estado: "pendiente" | "analizando" | "listo" | "error" | "omitida";
  motivoOmitida?: string | null;
  error?: string | null;
  notaGeneral?: number | null;
  notaApertura?: number | null;
  notaDescubrimiento?: number | null;
  notaMeta?: number | null;
  notaPresentacion?: number | null;
  notaInversion?: number | null;
  notaObjeciones?: number | null;
  notaCierre?: number | null;
  resultadoSugerido?: string | null;
  resultadoMinuto?: string | null;
  resultadoDetalle?: string | null;
  pago?: Record<string, unknown> | null;
  objeciones: InformeQc["objeciones"];
  frasesNoCompra: InformeQc["frasesNoCompra"];
  prioridades: InformeQc["prioridades"];
  habloCloserPct?: number | null;
  resumen?: string | null;
  informe?: InformeQc | null;
  /* El informe largo por secciones (markdown): no viene en la lista, se trae al abrir la llamada. */
  informeLargoEn?: string | null;
  errorInforme?: string | null;
  costoUsd?: number | null;
  creadoEn?: string;
  actualizadoEn?: string;
}

export const COLUMNA_NOTA: Record<EtapaQc, keyof QcLlamada> = {
  apertura: "notaApertura",
  descubrimiento: "notaDescubrimiento",
  meta: "notaMeta",
  presentacion: "notaPresentacion",
  inversion: "notaInversion",
  objeciones: "notaObjeciones",
  cierre: "notaCierre",
};

/* La revisión de faltantes (11/12): una segunda pasada que sólo mira los pasos marcados «no» o «parcial» y barre toda la
   transcripción buscándolos, sin fiarse de quién dice Fathom que habló. Sólo puede subir un paso, y con una cita que el código
   verifica contra la transcripción (lib/qc/pasos.ts → aplicarRevision). */
export const SISTEMA_REVISION = `Revisás un control de calidad de una llamada de venta de Apicanta. Otro analista marcó algunos pasos del guion como «no» o «parcial». Tu único trabajo es buscar en la transcripción COMPLETA si el closer sí los hizo y se le escaparon.

Reglas:
- Leé toda la transcripción, de principio a fin, para cada paso.
- Fathom mezcla quién habla: a veces pone una pregunta del closer en el turno del prospecto (o une la pregunta de uno y la respuesta del otro en el mismo turno). Atribuí por el contenido: una pregunta sobre la vida, el trabajo, la plata, la familia o los planes del prospecto la hizo el closer, diga lo que diga la etiqueta.
- Cuenta cualquier forma equivalente, no sólo la frase del guion.
- Si lo encontrás: estado «hecho» (o «parcial» si fue a medias o tarde) con la cita LITERAL copiada tal cual de la transcripción (máximo 20 palabras, sin corregir nada) y su minuto. Una cita que no esté textual se descarta.
- Si de verdad no está: dejá el estado que tenía y explicá en «porque» qué buscaste.
- «no_aplica» sólo si el paso lo permite (lo dice su definición) y la situación no se dio.
- Devolvé un elemento por cada paso que te paso, y nada más.

Si te paso fallas, además revisá cada una en su contexto (varios turnos antes y después) contra la definición, y devolvé su «indice» con confirmada true o false y, en «porque», una frase que lo explique. Confirmala sólo si la dijo el closer y cumple la definición al pie de la letra. No es falla:
- tono: enumerar lo que falta trabajar («falta enfoque, falta práctica»), hablar del mercado o de terceros, o confrontar una idea sin calificar a la persona.
- promesa: hablar de mejorar, ser más atractivo o tener más entrevistas sin asegurar un sueldo, un plazo o un resultado; o un cálculo de probabilidades que no asegura nada.
Ante la duda, confirmada false.

${FALLAS_QC.map((f) => `- ${f.id}: ${f.que}`).join("\n")}`;

export const ESQUEMA_REVISION = objeto({
  pasos: {
    type: "array",
    items: objeto({
      paso: { type: "string", enum: PASOS_GUION.map((p) => p.id) },
      estado: { type: "string", enum: ESTADOS_PASO },
      minuto: txtONull,
      cita: txtONull,
      porque: txtONull,
    }),
  },
  fallas: {
    type: "array",
    items: objeto({ indice: { type: "integer" }, confirmada: { type: "boolean" }, porque: txtONull }),
  },
});

/** El mensaje de la revisión: los pasos a revisar con su definición y lo que dijo la primera pasada, y la transcripción. */
export function mensajeRevision(pasos: PasoMarcado[], transcripcion: string, fallas: FallaMarcada[] = []): string {
  const lista = pasos.map((p) => {
    const d = PASOS_GUION.find((x) => x.id === p.paso);
    return `- ${p.paso} · ${d?.titulo ?? p.paso}: hecho si ${d?.cuenta ?? ""}${d?.noAplica ? ` no_aplica si ${d.noAplica}` : ""}\n  Primera pasada: ${p.estado}${p.porque ? ` — ${p.porque}` : ""}`;
  }).join("\n");
  const listaFallas = fallas.map((f, i) => `- indice ${i} · ${f.tipo} en ${f.etapa}${f.minuto ? ` [${f.minuto}]` : ""}: «${f.cita ?? ""}»`).join("\n");
  return `Pasos a revisar:\n${lista || "ninguno"}\n\nFallas a confirmar:\n${listaFallas || "ninguna"}\n\n<transcripcion>\n${transcripcion}\n</transcripcion>`;
}
