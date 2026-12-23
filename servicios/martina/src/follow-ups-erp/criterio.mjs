// GENERADO por scripts/armar-follow-ups.mjs desde src/lib/follow-ups/criterio.ts. No editar acá: cambiar el original y volver a armar.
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
export const CANALES = [
    { valor: "whatsapp", texto: "WhatsApp", verbo: "Escribirle a" },
    { valor: "audio", texto: "Audio", verbo: "Mandarle un audio a" },
    { valor: "llamada", texto: "Llamada", verbo: "Llamar a" },
];
export const textoCanal = (c) => CANALES.find((x) => x.valor === c)?.texto ?? "WhatsApp";
export const verboCanal = (c) => CANALES.find((x) => x.valor === c)?.verbo ?? "Escribirle a";
const p = (dia, canal, objetivo, base, pactada) => ({ dia, canal, objetivo, base, ...(pactada === undefined ? {} : { pactada }) });
export const SITUACIONES = [
    {
        id: "pensarlo", titulo: "Lo quiere pensar",
        cuando: "Le interesó y no dijo que no, pero se fue con dudas o pidió tiempo. No hay una fecha ni un problema de plata claro.",
        pasos: [
            p(0, "whatsapp", "Preguntarle cómo se quedó y dejar por escrito, en dos líneas, lo que quiere lograr y en qué quedaron.", "{nombre}, ¿cómo te quedaste después de la charla?"),
            p(1, "audio", "Volver a lo que más le pesa de su situación, con las palabras que usó, y qué cambia si lo resuelve.", "{nombre}, me quedé pensando en lo que me contaste. ¿Qué es lo que más te gustaría que cambie de acá a unos meses?"),
            p(3, "whatsapp", "Darle algo útil para decidir: un caso real parecido o la respuesta a su duda principal.", "{nombre}, ¿qué parte te quedó sin responder? Así te contesto justo eso."),
            p(5, "llamada", "Hablar de lo que lo frena de verdad. Ir a escuchar, no a repetir la presentación.", "{nombre}, ¿tenés diez minutos hoy o mañana? No hace falta que vengas con una decisión, traeme las dudas."),
            p(10, "whatsapp", "Cerrar el tema con respeto: avanzar, dejarlo o ponerle fecha.", "{nombre}, no quiero ser pesado. ¿Lo retomamos, lo dejamos acá o preferís que te escriba más adelante?"),
        ],
    },
    {
        id: "plata", titulo: "Quiere, pero le falta la plata",
        cuando: "Quiere entrar y lo que falta es el dinero o la forma de pago: espera un cobro, una tarjeta, un préstamo o juntar una parte.",
        pasos: [
            p(0, "whatsapp", "Dejar por escrito lo que va a resolver, cuánto y para cuándo, y que lo confirme.", "{nombre}, te dejo por escrito lo que hablamos. ¿Para qué día calculás tenerlo resuelto?"),
            p(2, "whatsapp", "Preguntar cómo va lo que iba a resolver y ayudarlo si se trabó.", "{nombre}, ¿cómo te fue con el pago? Si se trabó algo, lo vemos.", -1),
            p(5, "llamada", "Repasar juntos las formas de pago que existen de verdad y elegir una.", "{nombre}, ¿hablamos cinco minutos y vemos qué forma de pago te sirve?", 0),
            p(14, "audio", "Recordarle para qué lo quería hacer y pedirle una fecha nueva.", "{nombre}, ¿sigue en pie? Decime qué fecha es realista y te escribo ese día.", 7),
            p(30, "whatsapp", "Ver si cambió su situación. Si no, dejarlo para más adelante.", "{nombre}, pasó un mes desde que hablamos. ¿Cambió algo de lo que te faltaba?", 25),
        ],
    },
    {
        id: "decisor", titulo: "Lo decide con otra persona",
        cuando: "Tiene que hablarlo con su pareja, un familiar o un socio antes de decidir.",
        pasos: [
            p(0, "whatsapp", "Mandarle un resumen corto y claro que pueda mostrarle a la otra persona.", "{nombre}, ¿te mando un resumen corto para que lo puedan ver juntos?"),
            p(1, "whatsapp", "Preguntar si ya lo hablaron y qué dudas aparecieron.", "{nombre}, ¿pudieron hablarlo? ¿Qué preguntas aparecieron?"),
            p(3, "llamada", "Ofrecer una llamada con los dos: que la otra persona pregunte directo.", "{nombre}, ¿y si lo hablamos los tres? Así le contesto yo lo que quiera saber."),
            p(6, "audio", "Ayudarlo a contar para qué lo quiere hacer, con lo que dijo en la llamada.", "{nombre}, ¿cómo lo viene viendo la otra persona? Si hay algo que no le cierra, contame."),
            p(10, "whatsapp", "Cerrar el tema: avanzar, dejarlo o ponerle fecha.", "{nombre}, ¿llegaron a una decisión o preferís que lo retomemos más adelante?"),
        ],
    },
    {
        id: "reserva", titulo: "Dejó una reserva",
        cuando: "Pagó una seña y falta completar el pago.",
        pasos: [
            p(0, "whatsapp", "Darle la bienvenida y dejar claro el próximo paso: qué falta y para cuándo.", "{nombre}, ¡qué bueno que diste el paso! Te dejo claro lo que sigue. ¿Para qué día completamos?"),
            p(1, "audio", "Reafirmar por qué tomó una buena decisión, con sus propios motivos.", "{nombre}, me quedé contento con la decisión que tomaste. ¿Cómo te sentís hoy?"),
            p(3, "whatsapp", "Preguntar cómo viene con lo que falta, con tiempo para resolver si algo se trabó.", "{nombre}, ¿cómo venís con lo que falta? Si se complica algo, mejor verlo ahora.", -2),
            p(6, "llamada", "Completar el pago juntos en la llamada.", "{nombre}, ¿te llamo y lo completamos juntos?", 0),
        ],
    },
    {
        id: "cortada", titulo: "La llamada quedó a medias",
        cuando: "Se cortó, tuvo que irse o no se llegó a la propuesta.",
        pasos: [
            p(0, "whatsapp", "Retomar enseguida: dónde quedaron y dos horarios concretos.", "{nombre}, se nos cortó justo en lo mejor. ¿Seguimos hoy o mañana?"),
            p(1, "llamada", "Llamar para terminar la conversación o fijar el horario.", "{nombre}, ¿cuándo te queda cómodo que terminemos la charla?"),
            p(3, "whatsapp", "Último intento de fecha, sin reproche.", "{nombre}, ¿lo retomamos esta semana o preferís dejarlo para más adelante?"),
        ],
    },
    {
        id: "fantasma", titulo: "Dejó de contestar",
        cuando: "Venía hablando y dejó de responder, sin decir que no.",
        pasos: [
            p(0, "whatsapp", "Un mensaje muy corto y liviano, fácil de contestar con una palabra.", "{nombre}, ¿todo bien por ahí?"),
            p(2, "audio", "Que sienta que hay una persona del otro lado: retomar algo propio de él, sin pedir nada.", "{nombre}, me acordé de lo que me contaste y quise saber cómo seguías."),
            p(5, "whatsapp", "Preguntar si cambió algo y darle una salida cómoda.", "{nombre}, ¿cambió algo desde que hablamos? Si no es el momento, decime y está todo bien."),
            p(10, "whatsapp", "Despedirse y dejar la puerta abierta.", "{nombre}, no te escribo más por ahora. Si lo querés retomar, acá estoy."),
        ],
    },
    {
        id: "no_ahora", titulo: "Ahora no es el momento",
        cuando: "Dijo que no por ahora y dio un motivo o una fecha: un viaje, un trabajo nuevo, un tema personal.",
        pasos: [
            p(0, "whatsapp", "Respetar el no, y acordar cuándo volver a hablar.", "{nombre}, te entiendo. ¿Cuándo te parece bien que lo retomemos?"),
            p(30, "whatsapp", "Volver con lo que él dijo que iba a pasar, y preguntar cómo salió.", "{nombre}, ¿cómo te fue con lo que tenías pendiente?", 0),
            p(60, "whatsapp", "Último contacto: ver si es ahora.", "{nombre}, ¿es mejor momento que cuando hablamos?", 21),
        ],
    },
];
export const REGLAS = [
    "Un mensaje, una sola idea y una sola pregunta al final.",
    "Corto: hasta tres renglones por WhatsApp. Un audio, hasta 40 segundos.",
    "Usar algo que esa persona dijo en la llamada, con sus palabras. Si el mensaje le sirve a cualquiera, no va.",
    "Cada mensaje trae algo: una respuesta, una idea o un recuerdo de lo que quiere lograr. Nunca «¿pudiste pensarlo?» solo.",
    "Las objeciones no se discuten por escrito: se invita a hablar.",
    "Sin apuro inventado: nada de cupos, vencimientos o descuentos que no existan.",
    "Sin prometer trabajo, sueldo ni plazos.",
    "Si contesta, se frena la secuencia y se sigue la conversación.",
    "Si dice que no, se le agradece y no se insiste.",
];
export const CRITERIO = {
    situaciones: SITUACIONES, reglas: REGLAS, ofrecer: "", casos: "", closers: [], horaDesde: 9, horaHasta: 20,
};
export const MAX_PASOS = 10;
const texto = (v, tope) => (typeof v === "string" ? v.trim().slice(0, tope) : "");
const entero = (v, min, max) => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : null;
};
function pasoLimpio(v) {
    const x = (v ?? {});
    const dia = entero(x.dia, 0, 365);
    const objetivo = texto(x.objetivo, 400);
    if (dia === null || !objetivo)
        return null;
    const pactada = entero(x.pactada, -30, 365);
    const canal = CANALES.some((c) => c.valor === x.canal) ? x.canal : "whatsapp";
    return { dia, canal, objetivo, base: texto(x.base, 1200) || "{nombre}, ¿cómo venís?", ...(pactada === null ? {} : { pactada }) };
}
/** El criterio de la app con lo que cambió el equipo. Lo guardado que no sirva se ignora: nunca queda una situación sin pasos. */
export function criterioCon(guardado) {
    const g = (guardado && typeof guardado === "object" ? guardado : {});
    const cambios = new Map((Array.isArray(g.situaciones) ? g.situaciones : []).map((s) => [s?.id, s]));
    const situaciones = SITUACIONES.map((s) => {
        const c = cambios.get(s.id);
        if (!c)
            return s;
        const pasos = (Array.isArray(c.pasos) ? c.pasos : []).map(pasoLimpio).filter((x) => x !== null).sort((a, b) => a.dia - b.dia).slice(0, MAX_PASOS);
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
export const situacionDe = (c, id) => c.situaciones.find((s) => s.id === id) ?? c.situaciones[0];
