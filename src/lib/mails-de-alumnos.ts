import { claveEmail } from "./contactos";

/* ==================================================================
   Todos los mails de un alumno (Liliana, 10/12 y 15/12).

   Una persona entra a Zoom y a Wisboo con el mail con el que se registró, que no siempre es el de su ficha: el del contrato, el de cuando
   agendó la llamada, el de la compra. Si la app sólo conoce uno, la asistencia a las clases de quien entra con otro «no existe» (una alumna
   iba a casi todas las clases de Hackear Biz y figuraba sin ingresos) y, al renovar, se le abre una segunda cuenta en Wisboo.

   Los «Otros mails» de la ficha (seguimiento_alumnos.otrosMails) son el único lugar donde la app los junta. Antes los cargaba a mano
   Servicio; ahora se completan solos con lo que ya se sabe de seguro de esa persona, sin adivinar nada por el nombre:
     · el mail de su lead o contacto (el mismo del que salió su ficha);
     · el mail con el que firmó su contrato (el que recibió los accesos).
   Los que no se saben de seguro (sólo el nombre se parece) los confirma una persona: lib/zoom-sin-atar.ts.

   Puro: lo usan el servidor, la pasada de cada hora y las pruebas.
   ================================================================== */

const DEL_EQUIPO = /@apicanta\.com$/;
const PARECE_MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface AlumnoConMails { id: string; email: string; leadId: string | null; otrosMails: readonly string[] }
/* Un lead o un contacto con todos los mails que se le conocen. */
export interface PersonaConMails { id: string; mails: readonly string[] }
export interface ContratoConMail { alumnoId: string | null; leadId: string | null; estado: string; email: string }

export type OrigenDeMail = "su lead o contacto" | "su contrato firmado";
export interface MailPorSumar { mail: string; origen: OrigenDeMail }
export interface MailsPorSumar { alumnoId: string; nuevos: MailPorSumar[] }

/** Un mail como se compara y se guarda: sin invisibles, espacios ni mayúsculas. Vacío si no parece un mail. */
export function mailLimpio(m: string | null | undefined): string {
  const k = claveEmail(m);
  return PARECE_MAIL.test(k) ? k : "";
}

/** Todos los mails con los que puede entrar un alumno: el de su ficha y sus «otros mails», sin repetir. */
export function mailsDelAlumno(principal: string | null | undefined, otros: readonly (string | null | undefined)[] = []): string[] {
  return [...new Set([principal, ...otros].map(mailLimpio).filter(Boolean))];
}

/** Lo que le falta a cada alumno en sus «otros mails» (sólo los que tienen algo para sumar). Un mail no se suma si:
 *  ya lo tiene, es del equipo, o es el mail principal de OTRO alumno que no es la misma persona (no se sabe de quién es). */
export function mailsQueFaltan(d: {
  alumnos: readonly AlumnoConMails[];
  personas: readonly PersonaConMails[];
  contratos: readonly ContratoConMail[];
  equipo?: ReadonlySet<string>;
}): MailsPorSumar[] {
  const persona = new Map(d.personas.map((p) => [p.id, p] as const));
  const principalDe = new Map<string, AlumnoConMails[]>();
  for (const a of d.alumnos) {
    const k = mailLimpio(a.email);
    if (k) (principalDe.get(k) ?? principalDe.set(k, []).get(k)!).push(a);
  }
  const firmados = d.contratos.filter((c) => c.estado === "firmado");
  const out: MailsPorSumar[] = [];
  for (const a of d.alumnos) {
    const ya = new Set(mailsDelAlumno(a.email, a.otrosMails));
    const candidatos: [string, OrigenDeMail][] = [];
    const p = a.leadId ? persona.get(a.leadId) : undefined;
    for (const m of p?.mails ?? []) candidatos.push([m, "su lead o contacto"]);
    for (const c of firmados) if (c.alumnoId === a.id || (a.leadId && c.leadId === a.leadId)) candidatos.push([c.email, "su contrato firmado"]);
    const nuevos = new Map<string, OrigenDeMail>();
    for (const [m, origen] of candidatos) {
      const k = mailLimpio(m);
      if (!k || ya.has(k) || nuevos.has(k) || DEL_EQUIPO.test(k) || d.equipo?.has(k)) continue;
      const duenos = (principalDe.get(k) ?? []).filter((x) => x.id !== a.id);
      if (duenos.some((x) => !(x.leadId && x.leadId === a.leadId))) continue;
      nuevos.set(k, origen);
    }
    if (nuevos.size) out.push({ alumnoId: a.id, nuevos: [...nuevos].map(([mail, origen]) => ({ mail, origen })) });
  }
  return out;
}
