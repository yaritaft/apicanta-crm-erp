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
