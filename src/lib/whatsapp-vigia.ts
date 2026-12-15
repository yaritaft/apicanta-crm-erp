import { cuandoPasoTexto, duracionTexto, estadoDelLector, type LatidoLector } from "./whatsapp";

/* ==================================================================
   El vigía del lector de WhatsApp: avisa solo cuando deja de leer.

   El 14/12/2026 WhatsApp desvinculó el número del lector a la 01:27 y la
   única señal era un cartel en pantallas que nadie estaba mirando: pasaron
   21 horas hasta que Manuel lo vio en Formularios. Ahora un cron (cada 10
   minutos) mira el último latido y, si el lector lleva más de 15 minutos
   sin leer, les manda a los dueños un aviso en la campanita (y un mail, si
   está Resend). Mientras siga caído se repite cada 12 horas; cuando vuelve,
   los avisos quedan leídos.

   Acá vive lo puro (qué se avisa, a quién, con qué id para no repetir);
   la base y el mail están en whatsapp-vigia-servidor.ts.
   ================================================================== */

/** El tipo de aviso en la campanita: lleva a Ajustes → WhatsApp. */
export const TIPO_AVISO_LECTOR = "whatsapp-lector";
export const PREFIJO_AVISO_LECTOR = "av_wpp_lector_";
/** Cada cuánto se vuelve a avisar mientras siga caído. */
export const REPETIR_AVISO_CADA_H = 12;

export interface AvisoDelLector {
  id: string;
  para: string;
  tipo: typeof TIPO_AVISO_LECTOR;
  titulo: string;
  cuerpo: string;
  de: string;
  contactoId: null;
  persona: null;
}

/** Los mails de los dueños, en minúsculas y sin repetir. */
export const mailsValidos = (xs: readonly (string | null | undefined)[]): string[] =>
  [...new Set(xs.map((x) => (x ?? "").trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+$/.test(x)))];

/** El texto del aviso, o null si el lector está bien (o todavía no se lo dio por caído). */
export function textoDelAviso(l: LatidoLector | null, ahora: number): { titulo: string; cuerpo: string; episodio: number } | null {
  const e = estadoDelLector(l, ahora);
  if (!l || !e.alarma) return null;
  /* El episodio: desde cuándo está mal. Con WhatsApp cortado, la última vez que estuvo conectado; sin latidos, el último latido. */
  const marca = e.tipo === "caido" ? l.ultimoLatido : (l.ultimaConexion ?? l.desde ?? l.ultimoLatido);
  const episodio = Number.isFinite(Date.parse(marca)) ? Date.parse(marca) : Date.parse(l.ultimoLatido) || 0;
  const desde = Number.isFinite(Date.parse(marca)) ? cuandoPasoTexto(marca, ahora) : "hace un rato";
  const hace = e.minutos !== null && e.tipo === "caido" ? duracionTexto(e.minutos) : "";
  const consecuencia = "Mientras tanto «quién entró al grupo» (Formularios y Webinars) queda desactualizado.";

  if (e.tipo === "esperando-qr") {
    return {
      episodio,
      titulo: "El lector de WhatsApp perdió la vinculación: hay que escanear el código de nuevo",
      cuerpo: `WhatsApp desvinculó el número del lector ${desde}. ${consecuencia} Lo arregla quien tenga el teléfono de ese número dedicado: entrá a Ajustes → WhatsApp y escaneá el código con WhatsApp → Dispositivos vinculados.`,
    };
  }
  if (e.tipo === "cerrado") {
    return {
      episodio,
      titulo: "El lector de WhatsApp perdió la sesión",
      cuerpo: `WhatsApp cerró la sesión del lector ${desde} y no pudo empezar otra sola. ${consecuencia} Hay que revisar el servidor del lector (puede haber otra copia usando el mismo número).`,
    };
  }
  if (e.tipo === "reconectando") {
    return {
      episodio,
      titulo: "El lector de WhatsApp no logra reconectarse",
      cuerpo: `Desde ${desde} el servidor está prendido pero WhatsApp no lo deja conectar. ${consecuencia} Mirá Ajustes → WhatsApp: si pide un código, hay que escanearlo con el teléfono del número del lector.`,
    };
  }
  return {
    episodio,
    titulo: `El lector de WhatsApp no da señal hace ${hace || "un rato"}`,
    cuerpo: `El servidor del lector no avisa desde ${desde}. ${consecuencia} Hay que revisar que el servidor (Hostinger) esté prendido.`,
  };
}

/** Un aviso por dueño, por episodio y por bloque de 12 horas: el mismo id no se vuelve a insertar, así que el cron de cada 10 minutos
    no repite nada, y mientras siga caído se recuerda dos veces por día. */
export function avisosDelLector(
  l: LatidoLector | null, duenos: readonly (string | null | undefined)[], ahora: number, hash: (s: string) => string,
): AvisoDelLector[] {
  const t = textoDelAviso(l, ahora);
  if (!t) return [];
  const bloque = Math.floor(ahora / (REPETIR_AVISO_CADA_H * 3_600_000));
  return mailsValidos(duenos).map((para) => ({
    id: `${PREFIJO_AVISO_LECTOR}${Math.floor(t.episodio / 60_000)}_${bloque}_${hash(para)}`,
    para, tipo: TIPO_AVISO_LECTOR, titulo: t.titulo, cuerpo: t.cuerpo, de: "Apicanta", contactoId: null, persona: null,
  }));
}

/** El mail con lo mismo que la campanita (por si nadie abre la app). Texto plano y un HTML mínimo. */
export function mailDelAviso(a: Pick<AvisoDelLector, "titulo" | "cuerpo">, urlDeLaApp: string): { asunto: string; texto: string; html: string } {
  const link = `${urlDeLaApp.replace(/\/+$/, "")}/ajustes?seccion=whatsapp`;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    asunto: a.titulo,
    texto: `${a.cuerpo}\n\nAbrilo acá: ${link}`,
    html: `<p>${esc(a.cuerpo)}</p><p><a href="${esc(link)}">Abrir Ajustes → WhatsApp</a></p>`,
  };
}
