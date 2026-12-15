import { mailLimpio, mailsDelAlumno } from "./mails-de-alumnos";
import { textoNormal } from "./texto-parecido";
import { diaDeNegocio } from "./dia-negocio";

/* ==================================================================
   Los mails de Zoom que no son de ningún alumno (Liliana, 10/12: «una alumna figura como si nunca hubiera asistido y participa en casi todas
   las clases»). Zoom dice con qué mail entró cada uno; si ese mail no está en la ficha de nadie (ni en sus «Otros mails»), esa asistencia no
   cuenta para nadie. Lo que se sabe de seguro lo completa lib/mails-de-alumnos.ts; esto es lo que queda: cada mail con las clases a las que
   entró y, si hay un alumno que se llama parecido, quién puede ser. Lo confirma una persona (dos alumnos pueden llamarse igual, y la
   asistencia cuenta para la garantía extendida: no se ata sola por el nombre).

   Puro: lo usan la ruta, la pantalla y las pruebas.
   ================================================================== */

export interface AsistenciaParaAtar { email: string; nombre: string; instancia: string; inicio: string }
export interface AlumnoParaAtar { id: string; nombre: string; email: string; otrosMails?: readonly string[]; estado: string }

export interface SugerenciaDeAlumno { alumnoId: string; nombre: string; estado: string }
export interface MailDeZoomSinAtar {
  email: string;
  /* Como lo escribió quien entró (el nombre de su cuenta de Zoom). */
  nombre: string;
  /* A cuántas reuniones de Zoom entró y la última vez (aaaa-mm-dd). */
  clases: number;
  ultima: string;
  /* Alumnos con un nombre parecido, los que cursan primero. Vacío: no se sabe de quién es. */
  sugeridos: SugerenciaDeAlumno[];
}

/** Las palabras de un nombre que sirven para comparar: sin tildes, de tres letras o más («Ma» es una inicial). */
const palabras = (n: string): string[] => textoNormal(n).split(/[^a-zñ]+/).filter((x) => x.length >= 3);

/** «Romi» es «Romina»: la misma palabra, o una que empieza igual (cuatro letras como mínimo). */
const mismaPalabra = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** ¿Un nombre está entero adentro del otro? «Diego Gomez» en «Diego Alejandro Gomez Lara», «Romi Peralta» en «Romina Sofia Peralta». Al menos dos
 *  palabras en el más corto y una de cinco letras (con «Juan Cruz» no se sabe de quién se habla). */
export function nombreParecido(zoom: string, alumno: string): boolean {
  const [x, y] = [palabras(zoom), palabras(alumno)];
  const [corto, largo] = x.length <= y.length ? [x, y] : [y, x];
  return corto.length >= 2 && corto.some((t) => t.length >= 5) && corto.every((t) => largo.some((u) => mismaPalabra(t, u)));
}

const PESO: Record<string, number> = { activo: 3, pausado: 2, reserva: 1 };

/** Los mails de Zoom que ningún alumno tiene, con quién puede ser. Más clases primero. */
export function mailsDeZoomSinAtar(
  asistencias: readonly AsistenciaParaAtar[],
  alumnos: readonly AlumnoParaAtar[],
  { equipo, ignorados }: { equipo?: ReadonlySet<string>; ignorados?: ReadonlySet<string> } = {},
): MailDeZoomSinAtar[] {
  const conocidos = new Set(alumnos.flatMap((a) => mailsDelAlumno(a.email, a.otrosMails)));
  const por = new Map<string, { nombre: string; instancias: Set<string>; ultima: string }>();
  for (const a of asistencias) {
    const k = mailLimpio(a.email);
    if (!k || conocidos.has(k) || equipo?.has(k) || ignorados?.has(k) || k.endsWith("@apicanta.com")) continue;
    const x = por.get(k) ?? por.set(k, { nombre: "", instancias: new Set(), ultima: "" }).get(k)!;
    x.instancias.add(a.instancia);
    const dia = a.inicio ? diaDeNegocio(a.inicio) : "";
    if (dia > x.ultima) x.ultima = dia;
    if (!x.nombre && a.nombre?.trim()) x.nombre = a.nombre.trim();
  }
  const orden = [...alumnos].sort((a, b) => (PESO[b.estado] ?? 0) - (PESO[a.estado] ?? 0));
  return [...por].map(([email, x]) => ({
    email, nombre: x.nombre, clases: x.instancias.size, ultima: x.ultima,
    sugeridos: x.nombre ? orden.filter((al) => nombreParecido(x.nombre, al.nombre)).slice(0, 3).map((al) => ({ alumnoId: al.id, nombre: al.nombre, estado: al.estado })) : [],
  })).sort((a, b) => b.clases - a.clases || a.email.localeCompare(b.email));
}
