import type { Webinar } from "./types";

/* ==================================================================
   Pre-webinar o del webinar (Daniel, 18/11).

   «Estamos haciendo una estrategia con leads ANTES de que empiece el webinar y en el CRM figuran como si fueran del webinar: queríamos
   diferenciar los que son pre de los que son del webinar como tal». Un lead que entró el 18/11 tenía en la ficha «Webinar · seguimiento,
   Taller 21/10» (el link con el que agendó era el de seguimiento de ese taller): nada decía que en realidad esperaba el del 25/11.

   La regla sale sola de las fechas, sin links nuevos ni nada que cargar:
     · el webinar de una persona es el PRIMERO que empieza después de que entró (para el que se anotó o al que iba a ir);
     · si ese webinar todavía no empezó, es «Pre-webinar»: la gente que hay que trabajar antes del vivo;
     · si ya empezó, es «Del webinar»: pasó por ese evento (asistió o no, eso lo dicen otras columnas).
   Cuando pasa el vivo, los «pre» de ese webinar pasan solos a «del webinar», sin tocar a nadie.

   Una persona que entró después del último webinar programado (no hay ninguno por delante) queda sin momento.

   Santi (02/12): Pedro Ariel Dominguez agendó con el link del vivo del 25/11 a las 20:17, una hora después de que empezó, y la
   ficha decía «Pre-webinar» (del 09/12): «entró después de que empezó» no alcanza, el vivo dura y la gente agenda mientras lo ve.
   Así que si entró por el link de un webinar que ya había empezado y es el último que empezó (no un link viejo reutilizado,
   como el de seguimiento del 21/10 con que se agendaron los pre del 25/11), ése es su webinar: «Del webinar».

   Y la llamada tiene el suyo (la Agenda), con la misma regla y la hora en que se agendó: «Del webinar» si vino por el link del
   último que ya había empezado; si no, «Pre-webinar» del próximo. Lo sigue siendo después del vivo (lo que se ve en una llamada
   vieja es cómo llegó, no dónde está hoy la persona).
   ================================================================== */

export type MomentoId = "pre" | "webinar";

export interface MomentoWebinar {
  id: MomentoId;
  /* «Pre-webinar» / «Del webinar»: lo que dice la columna y el filtro. */
  texto: string;
  webinarId: string;
  titulo: string;
  /* El día y la hora del vivo, tal cual está en el webinar. */
  fecha: string;
}

export const MOMENTOS: { id: MomentoId; texto: string }[] = [
  { id: "pre", texto: "Pre-webinar" },
  { id: "webinar", texto: "Del webinar" },
];

export const textoDeMomento = (id: MomentoId): string => MOMENTOS.find((m) => m.id === id)?.texto ?? "";

type Evento = Pick<Webinar, "id" | "titulo" | "fecha" | "estado">;

/** Los webinars que cuentan (sin borradores), del más viejo al más nuevo, con la fecha ya leída. Se arma una vez y se usa para muchas personas. */
export function webinarsPorFecha(webinars: readonly Evento[]): { w: Evento; t: number }[] {
  return webinars
    .filter((w) => w.estado !== "borrador")
    .map((w) => ({ w, t: Date.parse(w.fecha) }))
    .filter((x) => !Number.isNaN(x.t))
    .sort((a, b) => a.t - b.t);
}

/** El webinar que le toca a alguien que entró en `entro`: el primero que empieza después, salvo que haya entrado por el link
    (`delLink`, el id del webinar de su link) del último que ya había empezado, que entonces es ése. */
export function webinarQueLeToca(
  entro: string | null | undefined,
  ordenados: { w: Evento; t: number }[],
  delLink?: string | null,
): { w: Evento; t: number } | null {
  if (!entro) return null;
  const t = Date.parse(entro);
  if (Number.isNaN(t)) return null;
  if (delLink) {
    const ultimo = [...ordenados].reverse().find((x) => x.t <= t);
    if (ultimo?.w.id === delLink) return ultimo;
  }
  return ordenados.find((x) => x.t > t) ?? null;
}

const armar = (id: MomentoId, x: { w: Evento }): MomentoWebinar =>
  ({ id, texto: textoDeMomento(id), webinarId: x.w.id, titulo: x.w.titulo, fecha: x.w.fecha });

/** El momento de alguien que entró en `entro` (ISO), o null si no se sabe cuándo entró o no hay un webinar que le toque. */
export function momentoDeEntrada(
  entro: string | null | undefined,
  ordenados: { w: Evento; t: number }[],
  ahora = Date.now(),
  delLink?: string | null,
): MomentoWebinar | null {
  const x = webinarQueLeToca(entro, ordenados, delLink);
  return x ? armar(x.t > ahora ? "pre" : "webinar", x) : null;
}

/** Lo mismo, partiendo de la lista de webinars tal cual (para una sola persona, como la ficha). */
export const momentoDe = (entro: string | null | undefined, webinars: readonly Evento[], ahora = Date.now(), delLink?: string | null): MomentoWebinar | null =>
  momentoDeEntrada(entro, webinarsPorFecha(webinars), ahora, delLink);

/** El momento de una llamada agendada en `agendadaEn` con el link del webinar `delLink`: «Del webinar» si es el link del último
    webinar que ya había empezado (la agendó durante el vivo o después, con el link de ese lanzamiento); si no, «Pre-webinar» del
    próximo, el que todavía no había empezado (un link viejo reusado, o el del webinar antes de que arranque). Lo sigue siendo
    después del vivo: la llamada dice cómo llegó. */
export function momentoDeLlamada(
  agendadaEn: string | null | undefined,
  ordenados: { w: Evento; t: number }[],
  delLink?: string | null,
): MomentoWebinar | null {
  const a = Date.parse(agendadaEn ?? "");
  if (Number.isNaN(a)) return null;
  const x = webinarQueLeToca(agendadaEn, ordenados, delLink);
  return x ? armar(a < x.t ? "pre" : "webinar", x) : null;
}
