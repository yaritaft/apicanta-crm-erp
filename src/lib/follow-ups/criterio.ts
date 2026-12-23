/* ==================================================================
   El criterio de los follow ups (22/12): qué se hace con cada llamada que
   no cerró. Es LO QUE HAY POR DEFECTO; lo que el equipo cambia desde la
   pestaña Criterio queda en la base (follow_up_criterio) y manda sobre
   esto (criterioCon).

   Dos partes separadas a propósito:
   - las reglas fijas (qué pasos, qué día, por dónde): las decide el equipo
     y las aplica el código, siempre igual;
   - el mensaje de cada paso: lo escribe Julieta leyendo la llamada, con
     las reglas de abajo, y lo corrige el closer.

   Sin React y sin nada del navegador: también corre en el VPS de Julieta.
   ================================================================== */

export type Canal = "whatsapp" | "audio" | "llamada";
export const CANALES: { valor: Canal; texto: string; verbo: string }[] = [
  { valor: "whatsapp", texto: "WhatsApp", verbo: "Escribirle a" },
  { valor: "audio", texto: "Audio", verbo: "Mandarle un audio a" },
  { valor: "llamada", texto: "Llamada", verbo: "Llamar a" },
];
export const textoCanal = (c: string) => CANALES.find((x) => x.valor === c)?.texto ?? "WhatsApp";
export const verboCanal = (c: string) => CANALES.find((x) => x.valor === c)?.verbo ?? "Escribirle a";

export interface PasoCriterio {
  /* Días después de la llamada (0 = el mismo día, un rato después). */
  dia: number;
  /* Si se pactó una fecha (el cierre estimado), el paso va tantos días respecto de ella: -1 = el día antes. Sin fecha, vale `dia`. */
  pactada?: number;
  canal: Canal;
  /* Qué tiene que lograr: es lo que lee Julieta para escribirlo y el closer para entenderlo. */
  objetivo: string;
  /* El mensaje si todavía no hay uno escrito para esa persona. {nombre} se reemplaza. */
  base: string;
}

export interface Situacion {
  id: string;
  titulo: string;
  /* Cuándo es ésta y no otra: con esto elige Julieta leyendo la llamada. */
  cuando: string;
  pasos: PasoCriterio[];
}

export interface Criterio {
  situaciones: Situacion[];
  reglas: string[];
  /* Lo que el closer puede ofrecer de verdad (cuotas, reserva, Downsell…). Vacío: los mensajes no ofrecen nada. */
  ofrecer: string;
  /* Casos reales de alumnos que se pueden contar. Vacío: ningún mensaje nombra un caso. */
  casos: string;
  /* A qué closers se les arma el plan solo. Vacío: a todos. */
  closers: string[];
  /* Entre qué horas de Argentina caen los pasos. */
  horaDesde: number;
  horaHasta: number;
}

const p = (dia: number, canal: Canal, objetivo: string, base: string, pactada?: number): PasoCriterio =>
  ({ dia, canal, objetivo, base, ...(pactada === undefined ? {} : { pactada }) });

/* Lo que cambió el 22/12 con el audio de Mariano: lo que la persona dijo que la frenó (el banco, la tarjeta, «lo tengo que pensar») casi siempre es
   una cortina de humo. Preguntar por eso la deja hablando de eso. Todos los pasos vuelven al ANCLA: lo que quiere lograr o lo que le duele, con la
   imagen concreta que contó. De la forma de pago se habla en la llamada, cuando ya volvió a querer. */
export const SITUACIONES: Situacion[] = [
  {
    id: "pensarlo", titulo: "Lo quiere pensar",
    cuando: "Le interesó y no dijo que no, pero se fue con dudas o pidió tiempo. No hay una fecha ni un problema de plata claro.",
    pasos: [
      p(0, "whatsapp", "Volver a lo que lo mueve: la imagen más concreta de lo que quiere lograr. Sin preguntar si lo pensó.", "{nombre}, me quedó dando vueltas lo que me contaste que querés lograr. ¿Sigue en pie?"),
      p(3, "audio", "El dolor: qué sigue igual hoy si no cambia nada, dicho de su lado y con sus palabras.", "{nombre}, me acordé de lo que me contaste de cómo venís hoy. ¿Eso cómo sigue?"),
      p(6, "llamada", "Invitarlo a hablar de lo que quiere lograr, sin nombrar la objeción.", "{nombre}, ¿te llamo un rato? Quiero que hablemos de lo que querés lograr."),
      p(10, "whatsapp", "El empujón: no dejar que abandone lo que dijo que quería. Cortito y con confianza.", "{nombre}, no me digas que lo que me contaste lo vamos a dejar ahí nomás."),
      p(16, "whatsapp", "Soltar sin reproche: el sueño queda nombrado y la puerta abierta.", "{nombre}, te dejo tranquilo. Lo que querés lograr sigue ahí, y yo también."),
    ],
  },
  {
    id: "plata", titulo: "Quiere, pero dijo que es la plata",
    cuando: "Quiere entrar y lo que puso adelante es el dinero o la forma de pago: espera un cobro, una tarjeta, un préstamo o juntar una parte.",
    pasos: [
      p(0, "whatsapp", "Volver a lo que lo mueve: para qué lo quiere hacer. Ni una palabra del banco, la tarjeta o el pago.", "{nombre}, me quedó dando vueltas para qué lo querés hacer. ¿Sigue en pie?"),
      p(3, "audio", "El dolor: qué sigue igual hoy si esto se estira, dicho de su lado y con sus palabras.", "{nombre}, me acordé de lo que me contaste de cómo venís hoy. ¿Eso cómo sigue?", -1),
      p(6, "llamada", "Pedirle un rato para verlo juntos, desde lo que quiere lograr. La forma de pago se habla ahí, no por escrito.", "{nombre}, ¿te llamo un rato y vemos cómo hacemos para que esto pase?", 1),
      p(10, "whatsapp", "El empujón: no dejar que abandone lo que dijo que quería. Cortito y con confianza.", "{nombre}, no me digas que lo que me contaste lo vamos a dejar ahí nomás.", 5),
      p(30, "whatsapp", "Volver al mes con el sueño, como quien se acordó de él.", "{nombre}, me acordé de vos. ¿Cómo va lo que querías lograr?", 25),
    ],
  },
  {
    id: "decisor", titulo: "Lo decide con otra persona",
    cuando: "Tiene que hablarlo con su pareja, un familiar o un socio antes de decidir.",
    pasos: [
      p(0, "whatsapp", "Volver a lo que lo mueve y darle con qué contarlo: para qué lo quiere, en una frase que pueda repetir en su casa.", "{nombre}, cuando lo cuentes en tu casa arrancá por lo que me dijiste a mí: para qué lo querés."),
      p(3, "audio", "Qué cambia para los dos si lo logra, con lo que contó en la llamada.", "{nombre}, me acordé de lo que me contaste. ¿Se lo contaste así, con esas ganas?"),
      p(5, "llamada", "Ofrecer hablarlo los tres, desde lo que quieren lograr juntos.", "{nombre}, ¿y si lo hablamos los tres un rato?"),
      p(10, "whatsapp", "El empujón: no dejar que abandone lo que dijo que quería. Cortito y con confianza.", "{nombre}, no me digas que lo que me contaste lo vamos a dejar ahí nomás."),
      p(16, "whatsapp", "Soltar sin reproche: el sueño queda nombrado y la puerta abierta.", "{nombre}, te dejo tranquilo. Lo que querés lograr sigue ahí, y yo también."),
    ],
  },
  {
    id: "reserva", titulo: "Dejó una reserva",
    cuando: "Pagó una seña y falta completar el pago.",
    pasos: [
      p(0, "whatsapp", "Festejar el paso que ya dio, atado a lo que quiere lograr.", "{nombre}, ya diste el primer paso para lo que me contaste. ¿Cómo te sentís?"),
      p(3, "audio", "Hacerle ver lo que se viene: lo que lo mueve, y que empezar de verdad está cerca.", "{nombre}, me acordé de para qué te metiste en esto. ¿Con qué tenés más ganas de arrancar?"),
      p(6, "whatsapp", "Preguntar qué día arrancamos con lo que quiere lograr. Es el único paso que puede nombrar que falta completar.", "{nombre}, ¿qué día completamos y arrancamos?", -1),
      p(9, "llamada", "Completar juntos en la llamada para arrancar.", "{nombre}, ¿te llamo, lo completamos juntos y arrancamos?", 0),
    ],
  },
  {
    id: "cortada", titulo: "La llamada quedó a medias",
    cuando: "Se cortó, tuvo que irse o no se llegó a la propuesta.",
    pasos: [
      p(0, "whatsapp", "Retomar por lo más fuerte que alcanzó a contar y pedir un rato para seguir.", "{nombre}, se nos cortó justo en lo mejor. ¿Seguimos hoy o mañana?"),
      p(2, "llamada", "Llamar para terminar la conversación o fijar el horario.", "{nombre}, ¿cuándo te queda cómodo que terminemos la charla?"),
      p(6, "whatsapp", "El empujón: que lo que contó no quede por la mitad. Sin reproche.", "{nombre}, no me digas que lo dejamos por la mitad."),
    ],
  },
  {
    id: "fantasma", titulo: "Dejó de contestar",
    cuando: "Venía hablando y dejó de responder, sin decir que no.",
    pasos: [
      p(0, "whatsapp", "Volver a lo que lo mueve, en una línea, fácil de contestar. Sin mencionar que no contestó.", "{nombre}, me acordé de vos. ¿Cómo va lo que querías lograr?"),
      p(4, "audio", "Que sienta que hay una persona del otro lado: retomar algo propio, sin pedir nada.", "{nombre}, me acordé de lo que charlamos y quise saber cómo andabas."),
      p(10, "whatsapp", "El empujón: no dejar que abandone lo que dijo que quería. Cortito y con confianza.", "{nombre}, no me digas que lo que me contaste lo vamos a dejar ahí nomás."),
      p(16, "whatsapp", "Soltar sin reproche: el sueño queda nombrado y la puerta abierta.", "{nombre}, te dejo tranquilo. Lo que querés lograr sigue ahí, y yo también."),
    ],
  },
  {
    id: "no_ahora", titulo: "Ahora no es el momento",
    cuando: "Dijo que no por ahora y dio un motivo o una fecha: un viaje, un trabajo nuevo, un tema personal.",
    pasos: [
      p(0, "whatsapp", "Respetar el no y dejar nombrado lo que quiere lograr, para cuando vuelva.", "{nombre}, te banco. Lo que me contaste queda anotado para cuando vuelvas."),
      p(30, "whatsapp", "Volver con lo que lo mueve, como quien se acordó de él.", "{nombre}, me acordé de vos. ¿Cómo va lo que querías lograr?", 0),
      p(60, "whatsapp", "El empujón final, con confianza y la puerta abierta.", "{nombre}, ¿este año sí vamos por lo que me contaste?", 21),
    ],
  },
];

export const REGLAS: string[] = [
  "Se vuelve a lo que mueve a esa persona: lo que más quiere lograr o lo que más le duele, con la imagen concreta que contó (quién, dónde, qué).",
  "Lo que dijo que lo frenó no se persigue: nada de preguntar por el banco, la tarjeta, el pago o si ya lo pensó. Casi siempre es una cortina de humo.",
  "Una idea por mensaje. Corto: uno o dos renglones. Un audio, hasta 30 segundos.",
  "Tono de confianza: como alguien que ya lo conoce y no lo quiere dejar aflojar. Puede provocar con cariño, nunca con culpa.",
  "Hablar en plural cuando salga natural: «lo vamos a lograr», no «tenés que decidir».",
  "Si el mensaje le sirve a cualquiera, no va.",
  "Sin apuro inventado: nada de cupos, vencimientos o descuentos que no existan. Sin prometer trabajo, sueldo ni plazos.",
  "Se usa lo que quiere lograr, no la herida: una enfermedad, un duelo o una deuda no se nombran.",
  "Si contesta, se frena la secuencia y se sigue la conversación. Si dice que no, se le agradece y no se insiste.",
];

export const CRITERIO: Criterio = {
  situaciones: SITUACIONES, reglas: REGLAS, ofrecer: "", casos: "", closers: [], horaDesde: 9, horaHasta: 20,
};

export const MAX_PASOS = 10;
const texto = (v: unknown, tope: number) => (typeof v === "string" ? v.trim().slice(0, tope) : "");
const entero = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : null;
};

function pasoLimpio(v: unknown): PasoCriterio | null {
  const x = (v ?? {}) as Partial<PasoCriterio>;
  const dia = entero(x.dia, 0, 365);
  const objetivo = texto(x.objetivo, 400);
  if (dia === null || !objetivo) return null;
  const pactada = entero(x.pactada, -30, 365);
  const canal = CANALES.some((c) => c.valor === x.canal) ? (x.canal as Canal) : "whatsapp";
  return { dia, canal, objetivo, base: texto(x.base, 1200) || "{nombre}, ¿cómo venís?", ...(pactada === null ? {} : { pactada }) };
}

/** El criterio de la app con lo que cambió el equipo. Lo guardado que no sirva se ignora: nunca queda una situación sin pasos. */
export function criterioCon(guardado: unknown): Criterio {
  const g = (guardado && typeof guardado === "object" ? guardado : {}) as Partial<Criterio>;
  const cambios = new Map((Array.isArray(g.situaciones) ? g.situaciones : []).map((s) => [s?.id, s]));
  const situaciones = SITUACIONES.map((s) => {
    const c = cambios.get(s.id);
    if (!c) return s;
    const pasos = (Array.isArray(c.pasos) ? c.pasos : []).map(pasoLimpio).filter((x): x is PasoCriterio => x !== null).sort((a, b) => a.dia - b.dia).slice(0, MAX_PASOS);
    return { ...s, titulo: texto(c.titulo, 80) || s.titulo, cuando: texto(c.cuando, 400) || s.cuando, pasos: pasos.length ? pasos : s.pasos };
  });
  const reglas = Array.isArray(g.reglas) ? g.reglas.map((r) => texto(r, 400)).filter(Boolean).slice(0, 30) : [];
  const desde = entero(g.horaDesde, 6, 20) ?? CRITERIO.horaDesde;
  const hasta = entero(g.horaHasta, 8, 23) ?? CRITERIO.horaHasta;
  return {
    situaciones, reglas: reglas.length ? reglas : REGLAS,
    ofrecer: texto(g.ofrecer, 3000), casos: texto(g.casos, 6000),
    closers: Array.isArray(g.closers) ? g.closers.map((c) => texto(c, 120)).filter(Boolean) : [],
    ...(hasta > desde + 1 ? { horaDesde: desde, horaHasta: hasta } : { horaDesde: CRITERIO.horaDesde, horaHasta: CRITERIO.horaHasta }),
  };
}

export const situacionDe = (c: Criterio, id: string | null | undefined): Situacion =>
  c.situaciones.find((s) => s.id === id) ?? c.situaciones[0];
