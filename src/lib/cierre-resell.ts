import {
  alternarEstadoResell, ESTADO_NO_SE_PRESENTO, esDeTestimonio, estadosDeResell, RESELL_DE_TESTIMONIO, resellNoSePresento, resellResuelto,
  resultadoDelAlumno, type ResultadoAlumno,
} from "./clientes-cs";
import { sinTildes } from "./crm";
import { diaDeNegocio } from "./dia-negocio";
import { yaEstaLaNota } from "./eod";
import { leerMontoCs } from "./importar-cs";
import type { Resell, Testimonio } from "./types";

/* ==================================================================
   Cerrar una llamada de resell o de testimonio: qué se pregunta, qué falta y
   qué se guarda. UNA sola regla para las dos pantallas que la cierran:
   - «Cerrar la llamada» (Mi panel, la solapa Resell, la Agenda y la ficha),
     de a una pregunta por pantalla;
   - «Cerrar el día» (Dante, 23/12: «¿podemos tener un cerrar el día también
     para las llamadas de resell, igual que con las normales?»), todo en una
     pantalla, entre las demás llamadas del día.

   Hasta el 23/12 esto vivía adentro del asistente de Mi panel y el cierre del
   día mandaba a cerrarlas a otra pantalla. Puro, sin React.
   ================================================================== */

export type ResultadoResell = "si" | "activo" | "outboarding" | "seguimiento" | "no-se-presento";
/* «no-era»: un «Próximos pasos» que fue sólo para el resell: deja de ser caso de éxito. «no-se-presento»: no hubo llamada, así que
   tampoco testimonio (la base lo devuelve a «Pendiente de agendar»). */
export type RespuestaTestimonio = NonNullable<Resell["testimonio"]> | "no-era" | "no-se-presento";

export interface RespuestaResell {
  testimonio: RespuestaTestimonio;
  linkTestimonio: string;
  resultado: ResultadoResell | null;
  /* Qué compró, si compró. */
  programa: string;
  /* El cash collect, como se escribe. */
  cash: string;
  mentoria: ResultadoAlumno | "";
  pitch: string;
  /* Sólo en el cierre del día: algo para sumar a las notas y la salida de la puerta de la venta. */
  nota?: string;
  ventaPorOtro?: boolean;
}

export const PROGRAMAS_RESELL = ["Upgrade a Hackear IA", "Renueva"];

const esLink = (t: string) => /^https?:\/\/\S+\.\S+/.test(t.trim());

export const estadoDeResultado = (r: ResultadoResell, programa: string): string =>
  r === "si" ? programa : r === "activo" ? "Alumno vigente" : r === "outboarding" ? "No quiere renovar, Outbording" : r === "no-se-presento" ? ESTADO_NO_SE_PRESENTO : "Seguimiento";

/** El resultado que ya tiene cargado la fila (Mariano, 20/11: había puesto «No quiere renovar» y «Outbording» en la tabla y sólo faltaba el
    testimonio): viene elegido, así se pregunta sólo lo que falta. «Seguimiento» no se elige solo: es justo lo que hay que definir. */
export function resultadoDeEstado(estado: string | null | undefined): ResultadoResell | null {
  if (resellNoSePresento(estado)) return "no-se-presento";
  const xs = estadosDeResell(estado).map((x) => sinTildes(x).trim());
  if (xs.some((x) => x === "upgrade a hackear ia" || x === "renueva")) return "si";
  if (xs.includes("alumno vigente")) return "activo";
  if (xs.some((x) => ["no quiere renovar", "outbording", "outboarding", "no renueva"].includes(x))) return "outboarding";
  return null;
}

/** El programa que ya dice la fila, si compró. */
const programaDeEstado = (estado: string | null | undefined): string => PROGRAMAS_RESELL.find((p) => estadosDeResell(estado).includes(p)) ?? "";

/** Si la llamada pregunta por el testimonio. */
export const preguntaTestimonio = (r: Pick<Resell, "fechaHora" | "casoDeExito">): boolean => esDeTestimonio(r) || Boolean(r.casoDeExito);

/** Lo que ya tiene cargado la fila, para seguir desde ahí. */
export const respuestaDelResell = (r: Resell): RespuestaResell => ({
  testimonio: r.testimonio || "", linkTestimonio: r.linkTestimonio ?? "", resultado: resultadoDeEstado(r.estado), programa: programaDeEstado(r.estado),
  cash: r.cashCollect === null ? "" : String(r.cashCollect), mentoria: resultadoDelAlumno(r), pitch: r.linkPitch ?? "",
});

/** Lo mismo, para el cierre del día: la que ya estaba en «Seguimiento», «2da Agenda» o «No responde» viene con «Todavía no» elegido. Si
    sigue igual se pasa de largo; si se definió, se cambia. */
export function respuestaParaElCierre(r: Resell): RespuestaResell {
  const x = respuestaDelResell(r);
  return x.resultado === null && estadosDeResell(r.estado).length > 0 ? { ...x, resultado: "seguimiento" } : x;
}

/* ---------- Qué se pregunta ---------- */

export type PreguntaResell = "testimonio" | "link" | "resell" | "compro" | "mentoria" | "pitch";

/** Las preguntas de esta llamada, en orden, según lo contestado: sin llamada (se reagenda, no se presentó) no hay nada más que contar. */
export function preguntasDelResell(r: Pick<Resell, "fechaHora" | "casoDeExito">, x: Pick<RespuestaResell, "testimonio" | "resultado">): PreguntaResell[] {
  const corta = x.testimonio === "Se reagenda" || x.testimonio === "no-se-presento";
  const huboLlamada = !corta && x.resultado !== "no-se-presento";
  return [
    ...(preguntaTestimonio(r) ? (["testimonio"] as const) : []),
    ...(x.testimonio === "Grabó" ? (["link"] as const) : []),
    ...(corta ? [] : (["resell"] as const)),
    ...(!corta && x.resultado === "si" ? (["compro"] as const) : []),
    ...(huboLlamada ? (["mentoria", "pitch"] as const) : []),
  ];
}

/** Lo que falta en una pregunta, dicho; null si está. */
export function faltaEnPregunta(p: PreguntaResell, x: RespuestaResell): string | null {
  switch (p) {
    case "testimonio": return x.testimonio ? null : "Elegí si grabó.";
    case "link": return esLink(x.linkTestimonio) ? null : "Pegá el link de la grabación (empieza con https://).";
    case "resell": return x.resultado ? null : "Elegí si compró.";
    case "compro": return !x.programa ? "Elegí qué compró." : !x.cash.trim() || (leerMontoCs(x.cash) ?? -1) >= 0 ? null : "El cash collect tiene que ser un monto.";
    case "mentoria": return x.mentoria ? null : "Elegí cómo le fue en la mentoría.";
    case "pitch": return !x.pitch.trim() || esLink(x.pitch) ? null : "El link del pitch tiene que empezar con https://.";
  }
}

/** Lo primero que falta para dar por cargada la llamada. Con `puerta`, una compra pide su venta cargada o avisar que la carga otra
    persona, igual que una llamada de venta (lib/eod.ts, faltaEnRespuesta). */
export function faltaEnResell(r: Pick<Resell, "fechaHora" | "casoDeExito">, x: RespuestaResell, puerta?: { tieneVenta: boolean }): string | null {
  for (const p of preguntasDelResell(r, x)) {
    const falta = faltaEnPregunta(p, x);
    if (falta) return falta;
  }
  return compro(x) && puerta && !puerta.tieneVenta && !x.ventaPorOtro ? "Cargá la venta o avisá que la carga otra persona" : null;
}

/** Si, con lo contestado, es una compra. */
export const compro = (x: Pick<RespuestaResell, "testimonio" | "resultado">): boolean =>
  x.resultado === "si" && x.testimonio !== "Se reagenda" && x.testimonio !== "no-se-presento";

/* ---------- Qué se guarda ---------- */

/** Lo contestado hasta ahora, para guardarlo aunque falte algo (el cierre del día guarda al pasar de llamada y al cerrar a la mitad): un
    link a medio escribir no pisa el que ya había. */
export const sinLoIncompleto = (r: Pick<Resell, "linkTestimonio" | "linkPitch">, x: RespuestaResell): RespuestaResell => ({
  ...x,
  linkTestimonio: esLink(x.linkTestimonio) ? x.linkTestimonio : r.linkTestimonio ?? "",
  pitch: !x.pitch.trim() || esLink(x.pitch) ? x.pitch : r.linkPitch ?? "",
});

/** La fila de Resell con lo contestado. Lo que ya decía se respeta tal cual si no se cambió: no se pisa «2da Agenda» ni el programa. */
export function resellCerrado(r: Resell, x: RespuestaResell): Resell {
  const sinLlamada = x.testimonio === "no-se-presento";
  const reagenda = x.testimonio === "Se reagenda";
  const noEra = x.testimonio === "no-era";
  const noVino = sinLlamada || x.resultado === "no-se-presento";
  const testimonio = noEra || sinLlamada ? "" : x.testimonio as Resell["testimonio"];
  const yaCargado = resultadoDeEstado(r.estado);
  const sigueAbierta = x.resultado === "seguimiento" && !resellResuelto(r.estado) && estadosDeResell(r.estado).length > 0;
  const estado = noVino ? (resellNoSePresento(r.estado) ? r.estado : alternarEstadoResell(r.estado, ESTADO_NO_SE_PRESENTO))
    : reagenda || !x.resultado || sigueAbierta || (x.resultado === "si" && !x.programa) ? r.estado
      : x.resultado === yaCargado && (x.resultado !== "si" || estadosDeResell(r.estado).includes(x.programa)) ? r.estado
        : estadoDeResultado(x.resultado, x.programa);
  const cash = compro(x) && x.cash.trim() ? leerMontoCs(x.cash) : null;
  const nota = x.nota?.trim();
  return {
    ...r, estado, cashCollect: cash ?? r.cashCollect, testimonio, casoDeExito: !noEra && (r.casoDeExito || Boolean(testimonio)),
    linkTestimonio: x.testimonio === "Grabó" ? x.linkTestimonio.trim() : r.linkTestimonio ?? "", linkPitch: x.pitch.trim(),
    /* Lo que ya decía se respeta si no se llegó a preguntar (no se presentó, se reagenda). */
    resultadoAlumno: noVino || reagenda ? r.resultadoAlumno ?? "" : x.mentoria,
    notas: nota && !yaEstaLaNota(r.notas, nota) ? (r.notas.trim() ? `${r.notas.trim()}\n${nota}` : nota) : r.notas,
  };
}

/** Lo que cambia en el testimonio del alumno (su ficha), para verlo al instante: lo mismo que escribe la base, la cierre quien la cierre
    (supabase/resells-testimonio.sql). null: no hay nada que cambiar. */
export function testimonioCerrado(base: Testimonio, r: Pick<Resell, "fechaHora" | "closer">, x: RespuestaResell): Testimonio | null {
  if (!x.testimonio || x.testimonio === "no-era" || x.testimonio === "no-se-presento") return null;
  if (x.testimonio === "Se reagenda") return { ...base, followUp: "Pendiente de agendar" };
  /* «Sigue como alumno activo» se guardaba como «No renueva» (Lili, 19/11: tres testimonios de la semana son alumnos activos). */
  const resell = x.resultado === "si" ? RESELL_DE_TESTIMONIO.renueva : x.resultado === "seguimiento" ? RESELL_DE_TESTIMONIO.seguimiento
    : x.resultado === "activo" ? RESELL_DE_TESTIMONIO.activo : x.resultado === "outboarding" ? RESELL_DE_TESTIMONIO.noRenueva : base.resell;
  if (x.testimonio === "No quiso grabar") return { ...base, followUp: "No quiere grabar", estadoVideo: "No quiso grabar", resell };
  return {
    ...base, followUp: "Llamada agendada", fechaGrabacion: diaDeNegocio(r.fechaHora), conQuien: r.closer.split(" ")[0] || base.conQuien,
    link: x.linkTestimonio.trim() || base.link, estadoVideo: !base.estadoVideo || base.estadoVideo === "No quiso grabar" ? "Pendiente de subir" : base.estadoVideo, resell,
  };
}
