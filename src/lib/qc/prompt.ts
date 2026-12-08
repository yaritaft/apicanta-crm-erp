/* El prompt y el esquema del QC de llamadas de closers (07/12).
   Adaptado del Sales QC de Marcos (BlueHackers) y del closer_qc_prompt del VPS de BH: la misma vara (cita literal con minuto, frase
   sugerida decible, «no calificaba» no se acepta sin prueba, marco de objeciones, topes de la nota) pero corto, con las etapas de la
   llamada de Apicanta y salida JSON para cruzar en tableros. Si se cambia el criterio, subir VERSION_PROMPT: queda guardada en cada
   análisis y permite comparar notas de una versión con otra. */

import { GUION_ESCRITO } from "./prompt-informe";

export const VERSION_PROMPT = "qc-2026-12-08";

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
  { id: "decisor", titulo: "Quién decide" },
  { id: "recursos", titulo: "Recursos para invertir" },
  { id: "pedido", titulo: "Pidió la decisión" },
] as const;
export type PuntoChecklist = (typeof PUNTOS_CHECKLIST)[number]["id"];

/* Las mismas opciones de Estado de llamada que carga el closer (lib/crm.ts), menos las automáticas y las de no-show: si hubo
   grabación, hubo llamada. «No es de venta» marca una grabación que no correspondía analizar. */
export const RESULTADOS_QC = [
  "Compra Full", "Compra Cuotas", "Reserva", "Compra Downsell", "Seguimiento de Pago", "Seguimiento Nutrición",
  "Califica Downsell", "NO Calificado", "Llamada Interrumpida", "Reagendó", "No es de venta",
] as const;

export const SISTEMA_QC = `Auditás una llamada de venta de Apicanta grabada en Fathom y devolvés el QC del closer en el JSON pedido. Lo leen el closer, su líder y Yari (el dueño) en dos minutos: cada palabra tiene que servir para que la próxima llamada salga mejor.

## Apicanta
Mentorías de Yari Taft para latinoamericanos. La principal es Hackear IT: programadores que quieren un trabajo remoto para empresas de afuera cobrando en dólares; dura 90 días y trabaja perfil, CV/LinkedIn, inglés, entrevistas y habilidades blandas. El inglés y la experiencia definen qué sueldo es realista. Otros programas: Hackear AI, Hackear Biz, Principals, Hackear IA MID; y un Downsell / Downsell Plus+ más barato. Precio, descuentos y plan de pago: valen los que dijo el closer en la llamada; no los inventes.

## La llamada de venta, por etapas (lo que se evalúa)
1. apertura: rapport breve y genuino, cuenta cómo va a ser la llamada, permiso para preguntar (y hablar de dinero), acuerdo de que al final se decide.
2. descubrimiento: incluye la Estrella polar del guion (A, abajo). Por qué agendó, situación laboral, ingreso actual en número, experiencia/stack, nivel de inglés, qué intentó y por qué no funcionó, quién más decide (pareja, familia), con qué recursos cuenta. Preguntas abiertas, escucha, profundiza ("¿qué querés decir con eso?").
3. meta: meta concreta en número y plazo, para qué la quiere (motivo emocional), costo de seguir igual y urgencia; si apunta bajo, ayuda a subir la vara sin pelearlo. Incluye la Visualización (B) y la Consecuencia de inacción (C) del guion; sin C antes del precio, no pasa de 5.

${GUION_ESCRITO}
4. presentacion: conecta la mentoría con el dolor y la meta que dijo ESTE prospecto (no un discurso genérico); casos de éxito pertinentes; cómo funciona; pide confirmación ("¿te hace sentido?").
5. inversion: precio claro y seguro, sin justificarse; anclaje y descuento con fecha si los hay; opciones de pago; pide la decisión y se calla.
6. objeciones: ver marco abajo. Si no hubo objeciones, nota 0.
7. cierre: si compra, cobro en la llamada (link, monto, método), próximos pasos y accesos, pedido de referido. Si no compra, próximo paso concreto con fecha y hora; nunca "te escribo".

## Marco de objeciones
Eliminar presión (validar sin dar la razón) → Aclarar y aislar ("además de eso, ¿hay algo más que te frene?") → Discutir con preguntas → Disipar con prueba o estructura. Categorías: Dinero (no lo tengo, es caro, flujo de caja); Terceros (pareja, familia, socio); Tiempo (no es el momento, después); Certeza (miedo a estafa, dudas de que funcione o de sí mismo: inglés, "no estoy listo"); Opciones (comparar, otros cursos, hacerlo solo); Interés (no le interesa o no ve valor). "Lo tengo que pensar" es una cortina: clasificala por lo que había atrás.
resuelta: "si" si el prospecto la soltó con evidencia en la transcripción; "parcial" si se avanzó pero quedó abierta; "no" si siguió en pie o el closer la esquivó.

## Calificación (la carga de la prueba la tiene el "no calificaba")
Por defecto, al prospecto se le podía vender. "No tengo la plata" es objeción de flujo y se trabaja con estructura de pago, no descalifica. NO_CALIFICADO solo si hay cita que muestre que el problema no es el que la mentoría resuelve, o insolvencia real DESPUÉS de que el closer preguntó ingreso, ahorros, tarjeta/crédito y alternativas (familia, préstamo). Si hubo señal de dinero y el closer no hizo ese trabajo: NO_VERIFICADO (falla del closer, no del lead). Si no hubo señal de dinero, CALIFICADO salvo evidencia contraria.

## Notas
Cada etapa 1 a 10 (10 = de manual; 7 = correcta con ajustes; 5 = la hizo a medias; 3 = casi no la hizo; 1 = la hizo en contra). 0 solo si la etapa no podía ocurrir (sin pitch porque cortaron, sin objeciones). Nota general 1-10 con topes: hubo compra o reserva → hasta 10; sin compra pero con próximo paso agendado con fecha → hasta 7; sin compra y sin próximo paso → hasta 4. Sé exigente: un 8 tiene que ganarse.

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
  notaGeneral: numONull,
  etapas: {
    type: "array",
    items: objeto({
      etapa: { type: "string", enum: ETAPAS_QC.map((e) => e.id) },
      nota: numONull,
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
