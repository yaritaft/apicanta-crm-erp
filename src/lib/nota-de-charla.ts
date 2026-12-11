/* La nota de una charla de seguimiento (components/ficha/NotaDeCharla.tsx): qué fue, lo que hablaron y a quién del
   equipo avisarle, como un mensaje del chat de la ficha. Las menciones van al final como «@Nombre Apellido»: es lo que
   lee la base para dejarle el aviso a cada uno (supabase/avisos.sql). */

export const TIPOS_DE_NOTA = ["Charla", "Queja", "Sugerencia", "Agradecimiento", "Otro"] as const;
export type TipoDeNota = (typeof TIPOS_DE_NOTA)[number];

export function textoDeNota(tipo: TipoDeNota, texto: string, avisarA: readonly string[]): string {
  const cuerpo = texto.trim();
  const cabeza = `📞 ${tipo} de seguimiento${cuerpo ? `: ${cuerpo}` : ""}`;
  const menciones = [...new Set(avisarA.map((n) => n.trim()).filter(Boolean))].map((n) => `@${n}`).join(" ");
  return menciones ? `${cabeza}\n${menciones}` : cabeza;
}

export interface NotaDeSeguimiento { tipo: TipoDeNota; texto: string; avisados: string }

/** Si un mensaje del chat de la ficha es una nota de seguimiento (la escribió textoDeNota), qué fue, qué dice y a quién se avisó.
 *  Sirve para mostrar los comentarios de cada seguimiento con su fecha en la solapa Seguimiento y en el Historial (Lili, 10/12:
 *  «que me pueda dejar poner comentarios el día que le hago seguimiento», para que quien la cubra tenga el contexto). */
export function notaDeSeguimiento(texto: string): NotaDeSeguimiento | null {
  const m = /^📞 (\S+) de seguimiento(:\s?|\n|$)([\s\S]*)$/u.exec(texto ?? "");
  if (!m || !(TIPOS_DE_NOTA as readonly string[]).includes(m[1])) return null;
  const lineas = (m[2] === "\n" ? `\n${m[3]}` : m[3]).split("\n");
  const avisados = lineas.length > 1 && lineas[lineas.length - 1].trim().startsWith("@") ? lineas.pop()!.trim() : "";
  return { tipo: m[1] as TipoDeNota, texto: lineas.join("\n").trim(), avisados };
}

/* ---------- Los comentarios de cada seguimiento: las notas y lo que Servicio dejó en el chat (Liliana, 11/12) ----------
   «Antes de esta modificación yo dejaba las capturas y los comentarios directamente en el chat del equipo. ¿Es posible fusionar ese
   historial con los nuevos comentarios de seguimiento?» No hay nada que copiar: los dos viven en el mismo chat de la ficha. La sección
   mostraba sólo las notas de «Comentar el de hoy» (las que empiezan con 📞); ahora muestra también todo lo que escribió alguien de
   Servicio (Customer Success) en ese chat, con sus capturas. Una sola fuente: lo que se escriba en el chat aparece acá, y al revés. */

export interface ComentarioDeSeguimiento<C> {
  c: C;
  /* La nota de «Comentar el de hoy», o null si es un mensaje común del chat. */
  n: NotaDeSeguimiento | null;
}

interface MensajeDelChat { texto: string; autor: string; autorEmail?: string; creadoEn: string }
interface MiembroDelEquipo { nombre: string; email?: string | null; puesto?: string | null }

const deServicio = (m: MiembroDelEquipo) => /customer success|servicio|csm/i.test(m.puesto ?? "");
const clave = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Las notas de seguimiento (de quien sea) y los mensajes que escribió Servicio en el chat de la ficha, del más nuevo al más viejo. */
export function comentariosDeSeguimiento<C extends MensajeDelChat>(comentarios: readonly C[], equipo: readonly MiembroDelEquipo[]): ComentarioDeSeguimiento<C>[] {
  const servicio = equipo.filter(deServicio);
  const mails = new Set(servicio.map((m) => clave(m.email)).filter(Boolean));
  const nombres = new Set(servicio.map((m) => clave(m.nombre)).filter(Boolean));
  const esDeServicio = (c: C) => (c.autorEmail ? mails.has(clave(c.autorEmail)) : false) || nombres.has(clave(c.autor));
  return comentarios
    .flatMap((c) => { const n = notaDeSeguimiento(c.texto); return n || esDeServicio(c) ? [{ c, n }] : []; })
    .sort((a, b) => b.c.creadoEn.localeCompare(a.c.creadoEn));
}
