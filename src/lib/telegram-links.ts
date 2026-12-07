/* ==================================================================
   Si un link de Telegram de los accesos todavía le sirve al alumno (puro: lo usan el servidor y la ficha).

   Lili, 07/12: a Ramiro y a David los sacaron de los grupos por no tener nombre y apellido; cuando lo arreglaron, el link del mail de
   bienvenida les decía «Este enlace de invitación expiró». Y era cierto, de dos maneras que la app no miraba:
   - el link dura 30 días (`expire_date`): el de David era del 29/10 y la app lo seguía mostrando en diciembre;
   - el link es de UN uso (`member_limit: 1`): Ramiro ya había entrado con el suyo, así que gastado; la app lo seguía viendo «en el grupo».
   La app ahora renueva el link en esos casos (lib/accesos-servidor.ts → linksDeTelegramAlDia) antes de mostrarlo o copiarlo.
   ================================================================== */

/** Lo que dura un link de Telegram que da la app (el `expire_date` con que se crea). */
export const DIAS_DEL_LINK_DE_TELEGRAM = 30;
/** Un link al que le quedan menos de 2 días se cambia por uno nuevo: el alumno quizás lo usa recién mañana. */
const MARGEN_MS = 2 * 24 * 3600_000;

type AccesoConLink = { estado?: string; dadoEn?: string | null; externo?: Record<string, unknown> | null };

const fechaValida = (x: unknown): Date | null => {
  if (typeof x !== "string" || !x) return null;
  const d = new Date(x);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Cuándo se creó el link (los de antes del 07/12 no lo guardaban: se toma el día en que se dio el acceso). */
export function creadoDelLink(x: AccesoConLink): Date | null {
  return fechaValida(x.externo?.linkCreadoEn) ?? fechaValida(x.dadoEn);
}

/** Cuándo vence el link, o null si no hay link o no se sabe de cuándo es. */
export function venceDelLink(x: AccesoConLink): Date | null {
  if (typeof x.externo?.link !== "string") return null;
  const creado = creadoDelLink(x);
  return creado ? new Date(creado.getTime() + DIAS_DEL_LINK_DE_TELEGRAM * 24 * 3600_000) : null;
}

/** El link que tiene guardado le sirve para entrar: existe y le quedan más de 2 días. Sin fecha conocida, se lo da por vencido. */
export function linkDeTelegramSirve(x: AccesoConLink, ahora: Date = new Date()): boolean {
  const vence = venceDelLink(x);
  return Boolean(vence && vence.getTime() - ahora.getTime() > MARGEN_MS);
}

/** Estaba en el grupo y se fue (o lo sacaron): lo anota el aviso de Telegram y la revisión de cada hora (`externo.salioEn`). */
export function salioDelGrupo(x: AccesoConLink): boolean {
  return x.estado === "entro" && Boolean(fechaValida(x.externo?.salioEn));
}

/** A este acceso hay que darle (o renovarle) el link antes de pasárselo: no tiene, se venció, o salió del grupo. */
export function necesitaLinkNuevo(x: AccesoConLink, ahora: Date = new Date()): "salio" | "vencido" | "sin-link" | null {
  if (x.estado === "entro") return salioDelGrupo(x) ? "salio" : null;
  if (x.estado !== "dado") return null;
  if (typeof x.externo?.link !== "string") return "sin-link";
  return linkDeTelegramSirve(x, ahora) ? null : "vencido";
}
