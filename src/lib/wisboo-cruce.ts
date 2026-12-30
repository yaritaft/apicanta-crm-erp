import { claveEmail } from "./contactos";
import { textoNormal } from "./texto-parecido";
import type { SituacionAlumno } from "./situacion-alumno";

/* ==================================================================
   Quién tiene acceso en Wisboo y cómo está en la app (Liliana, 30/11: «434
   activos en la app y 540 en Wisboo: 106 no están registrados»).

   Los accesos de Wisboo se dieron a mano hasta octubre y los alumnos viejos no
   se cargaron nunca en la app: dos listas que nadie comparaba. Esto las cruza,
   persona por persona, con todo lo que las ata:
     1. el usuario de Wisboo que la app ya conoce (accesos_alumno);
     2. el mail (el del alumno, sus «otros mails», los de su contacto o lead);
     3. el teléfono (los últimos 9 números);
   y, si nada ata pero hay UNO que se llama igual (o con un nombre de más:
   «Luciano Mazzetti» y «Marco Luciano Mazzetti»), «parecido»: lo confirma una
   persona (dos alumnos pueden llamarse igual). Las cuentas del equipo no cuentan.

   Puro: lo usan la ruta, el cron y las pruebas.
   ================================================================== */

export interface UsuarioWisboo { id: string; nombre: string; email: string; telefono: string; pais: string; creadoEn: string }
export interface AccesoWisboo { id: string; usuarioId: string; productoId: string; producto: string; creadoEn: string; vence: string | null; estado: string; progreso: number | null }
/* Cómo salió la lectura, en números: lo que Wisboo dice que hay contra lo que se leyó de verdad.
   - repetidos: filas con el MISMO acceso que otra.
   - sinId: accesos que Wisboo lista sin su número (30/11: 132 de 1.354, todos de Hackear IT y Bonos, los dos cursos viejos). Son accesos de
     verdad: se cuentan por persona y curso. Descartarlos era lo que hacía que la app leyera 489 donde el panel decía 541.
   - sinUsuario: accesos que vienen sin la persona (una cuenta borrada): no son de nadie.
   - personas: los accesos pedidos persona por persona, que no dependen de las páginas; `nuevos`, los que no habían aparecido. */
export interface DiagnosticoWisboo {
  cuentas: { total: number | null; leidas: number };
  accesos: { total: number | null; filas: number; leidos: number; repetidos: number; sinId: number; sinUsuario: number };
  personas: { pedidas: number; filtra: boolean; nuevos: number } | null;
  productos: { id: string; nombre: string; total: number | null; filas: number; leidos: number; sinId: number; sinUsuario: number; sinAcceso: number }[];
}
export interface LecturaWisboo { usuarios: UsuarioWisboo[]; accesos: AccesoWisboo[]; /* Lo que no se pudo leer entero. */ incompleta?: string; diagnostico?: DiagnosticoWisboo }

export interface AlumnoDelCruce {
  id: string; nombre: string; email: string; leadId: string | null; inicio: string; plan: string;
  situacion: SituacionAlumno; followUp: string; telefono: string; otrosMails: string[];
}
/** Un contacto o un lead de la app: de ahí salen otros mails y el teléfono. */
export interface PersonaDelCruce { id: string; nombre: string; email: string; telefono: string; otrosMails?: string[]; /* Un contacto suelto, sin lead: la ficha del alumno no se puede atar a él. */ soloContacto?: boolean }

/** no-esta: tiene acceso y no hay ficha · parecido: hay una ficha con su nombre y otro mail · revisar: se sumó desde acá y todavía no se
 *  definió si sigue (Follow Up «Revisar acceso Wisboo») · afuera: su ficha es baja o egresado y sigue con
 *  acceso · reserva: sólo reservó · ok: alumno activo (o pausado) · no-es-alumno: el equipo dijo que no lo es. */
export type GrupoWisboo = "no-esta" | "parecido" | "revisar" | "afuera" | "reserva" | "ok" | "no-es-alumno";

/* El Follow Up con el que entran los que se suman: Lili los tiene que contactar para saber si siguen o se van. */
export const FOLLOW_UP_WISBOO = "Revisar acceso Wisboo";

export interface FilaWisboo {
  usuarioId: string; nombre: string; email: string; pais: string;
  telefono: string; telefonoDe: "Wisboo" | "La app" | "Formulario" | "";
  /* Los cursos con acceso vigente, y desde cuándo (el más viejo). `aMano`: los que hay que sacar desde Wisboo (vienen sin número). */
  productos: string[]; aMano: string[]; desde: string; progreso: number | null;
  grupo: GrupoWisboo;
  alumno?: { id: string; nombre: string; email: string; situacion: SituacionAlumno; followUp: string };
  /* Por qué se lo ató: «mail», «usuario de Wisboo», «teléfono», «mismo nombre». */
  por: string;
  /* Si está como lead o contacto (agendó, se anotó a un webinar, compró) aunque no sea alumno. */
  personaId: string | null; compro: boolean;
  /* Su lead, si lo tiene: a él se ata la ficha (la base no acepta un contacto suelto). */
  leadId: string | null;
  /* La última clase de Zoom a la que entró con ese mail (aaaa-mm-dd), y a cuántas: dice si sigue cursando. */
  ultimaClase: string | null; clases: number;
  /* Se llama como alguien del equipo (con su mail personal): no se suma en tanda, lo decide una persona. */
  comoDelEquipo: string;
}

export interface ResultadoCruce {
  filas: FilaWisboo[];
  /* Activos de la app que no tienen ningún curso vigente en Wisboo. */
  sinWisboo: { id: string; nombre: string; email: string; plan: string; inicio: string; followUp: string }[];
  cuentas: number; conAcceso: number;
  porProducto: { producto: string; personas: number }[];
  porGrupo: Record<GrupoWisboo, number>;
  activosApp: number;
  /* De lo que dice Wisboo a lo que dice la app, paso a paso y con nombres (Liliana, 02/12). */
  cuadre: CuadreWisboo;
}

/* ---------- El cuadre: de Wisboo a la app, sin diferencias sin explicar ----------
   Liliana, 02/12: «Wisboo 442 (432 sin las 10 del equipo), la app 429, Alumnos 426 y Mi panel 395: que tengamos el mismo número en todos
   lados». Cada pantalla contaba otra cosa y ninguna decía qué. Wisboo cuenta a todo el que está inscripto en un curso, aunque se le haya
   cortado el acceso; la app, a cada persona una vez (hay alumnos con dos cuentas de Wisboo, una por mail). Acá se arma la cuenta entera:

     inscriptos en Wisboo − acceso cortado − equipo − segundas cuentas − reservas − bajas − pausados − sin ficha = activos con Wisboo
     activos con Wisboo + activos sin Wisboo = activos de la app (el mismo número de Alumnos, del menú y de Mi panel)

   Las dos igualdades se cumplen siempre (pruebas/numeros-alumnos-02-12.test.ts): si un número no coincide, la diferencia tiene nombre. */
export interface PersonaDelCuadre { nombre: string; email: string; detalle: string; alumnoId?: string }
export interface CuadreWisboo {
  /* Cuentas inscriptas en algún curso, con acceso o sin él: el número del panel de Wisboo. */
  inscriptos: number;
  sinAcceso: PersonaDelCuadre[];
  equipo: PersonaDelCuadre[];
  /* Otra cuenta (otro mail) de un alumno que ya se contó con la primera. */
  segundas: PersonaDelCuadre[];
  reservas: PersonaDelCuadre[];
  bajas: PersonaDelCuadre[];
  pausados: PersonaDelCuadre[];
  /* No están en la app, o está alguien con su nombre y otro mail (a confirmar). */
  sinFicha: PersonaDelCuadre[];
  activosConWisboo: number;
}

const ultimos9 = (t: string | null | undefined): string => { const n = String(t ?? "").replace(/\D/g, ""); return n.length >= 9 ? n.slice(-9) : ""; };
const correo = (x: string | null | undefined): string => claveEmail(x ?? "") || "";
const nombreCompleto = (n: string): string => { const t = textoNormal(n); return t.split(" ").length >= 2 ? t : ""; };
const VENCIDO = /(without|no_access|expir|venc|revok|cancel|inactiv|block|bloque|disabled|finish_access)/i;

/** ¿Ese acceso está vigente? */
export const accesoVigente = (a: Pick<AccesoWisboo, "vence" | "estado">, ahoraMs: number): boolean =>
  !VENCIDO.test(a.estado ?? "") && !(a.vence && Date.parse(a.vence) < ahoraMs);

export interface DatosDelCruce {
  lectura: LecturaWisboo;
  alumnos: readonly AlumnoDelCruce[];
  personas: readonly PersonaDelCruce[];
  /* Los usuarios de Wisboo que la app ya sabe de quién son. */
  usuarioDe: ReadonlyMap<string, string>;
  /* Los contactos o leads que compraron alguna vez. */
  compraron: ReadonlySet<string>;
  /* Teléfonos de los formularios, por mail. */
  telefonoDeFormulario?: ReadonlyMap<string, string>;
  noSonAlumnos: ReadonlySet<string>;
  /* Los mails del equipo: sus cuentas de Wisboo no son alumnos. */
  equipo?: ReadonlySet<string>;
  /* Y sus nombres: el mail personal de uno del equipo no está en ningún lado. */
  nombresDelEquipo?: readonly string[];
  /* Por mail, las clases de Zoom a las que entró. */
  clases?: ReadonlyMap<string, { ultima: string; n: number }>;
  ahoraMs: number;
}

const DEL_EQUIPO = /@apicanta\.com$/;
const tokens = (n: string): string[] => textoNormal(n).split(/[^a-zñ]+/).filter((x) => x.length > 2);
/** ¿Un nombre está entero adentro del otro? «Luciano Mazzetti» en «Marco Luciano Mazzetti»: al menos dos palabras, una larga. */
export function nombreAdentro(a: string, b: string): boolean {
  const [x, y] = [tokens(a), tokens(b)];
  const [corto, largo] = x.length <= y.length ? [x, y] : [y, x];
  return corto.length >= 2 && corto.some((t) => t.length >= 5) && corto.every((t) => largo.includes(t));
}

export function cruzarConWisboo(d: DatosDelCruce): ResultadoCruce {
  const persona = new Map(d.personas.map((p) => [p.id, p] as const));
  /* De cada alumno, todo lo que lo identifica. */
  const porMail = new Map<string, AlumnoDelCruce>();
  const porTelefono = new Map<string, AlumnoDelCruce | null>();
  const porNombre = new Map<string, AlumnoDelCruce | null>();
  const peso = (a: AlumnoDelCruce) => (a.situacion === "activo" ? 3 : a.situacion === "pausado" ? 2 : a.situacion === "reserva" ? 1 : 0);
  /* Con dos fichas de la misma persona vale la que cursa hoy. */
  const orden = [...d.alumnos].sort((a, b) => peso(b) - peso(a) || b.inicio.localeCompare(a.inicio));
  for (const a of orden) {
    const p = a.leadId ? persona.get(a.leadId) : undefined;
    for (const m of [a.email, ...a.otrosMails, p?.email, ...(p?.otrosMails ?? [])]) { const k = correo(m); if (k && !porMail.has(k)) porMail.set(k, a); }
    for (const t of [a.telefono, p?.telefono]) {
      const k = ultimos9(t);
      if (!k) continue;
      const ya = porTelefono.get(k);
      /* Un teléfono de dos personas distintas no identifica a nadie. */
      if (ya === undefined) porTelefono.set(k, a);
      else if (ya && ya.id !== a.id && nombreCompleto(ya.nombre) !== nombreCompleto(a.nombre)) porTelefono.set(k, null);
    }
    const n = nombreCompleto(a.nombre);
    if (n) { const ya = porNombre.get(n); if (ya === undefined) porNombre.set(n, a); else if (ya && correo(ya.email) !== correo(a.email) && !(ya.leadId && ya.leadId === a.leadId)) porNombre.set(n, null); }
  }
  const alumnoPorId = new Map(d.alumnos.map((a) => [a.id, a] as const));
  const personaPorMail = new Map<string, PersonaDelCruce>();
  for (const p of d.personas) for (const m of [p.email, ...(p.otrosMails ?? [])]) { const k = correo(m); if (k && !personaPorMail.has(k)) personaPorMail.set(k, p); }

  const vigentes = new Map<string, AccesoWisboo[]>();
  const inscripto = new Map<string, AccesoWisboo[]>();
  for (const x of d.lectura.accesos) {
    if (!x.usuarioId) continue;
    const ys = inscripto.get(x.usuarioId);
    if (ys) ys.push(x); else inscripto.set(x.usuarioId, [x]);
    if (!accesoVigente(x, d.ahoraMs)) continue;
    const xs = vigentes.get(x.usuarioId);
    if (xs) xs.push(x); else vigentes.set(x.usuarioId, [x]);
  }

  const filas: FilaWisboo[] = [];
  for (const u of d.lectura.usuarios) {
    const suyos = vigentes.get(u.id);
    if (!suyos?.length) continue;
    const mail = correo(u.email);
    const p = personaPorMail.get(mail);
    let alumno: AlumnoDelCruce | undefined, por = "";
    const conocido = d.usuarioDe.get(u.id);
    if (conocido && alumnoPorId.has(conocido)) { alumno = alumnoPorId.get(conocido); por = "usuario de Wisboo"; }
    /* El mismo mail le gana si esa ficha cursa hoy y la conocida no (quien renovó con otra ficha). */
    const deMail = mail ? porMail.get(mail) : undefined;
    if (deMail && (!alumno || (peso(deMail) > peso(alumno)))) { alumno = deMail; por = "mail"; }
    if (!alumno) { const t = porTelefono.get(ultimos9(u.telefono) || "-"); if (t) { alumno = t; por = "teléfono"; } }
    let parecido = false;
    if (!alumno) { const n = porNombre.get(nombreCompleto(u.nombre) || "-"); if (n) { alumno = n; por = "mismo nombre"; parecido = true; } }
    if (!alumno) {
      const parecidos = orden.filter((a) => nombreAdentro(a.nombre, u.nombre));
      /* Más de uno no dice nada, salvo dos fichas de la misma persona (mismo mail o mismo contacto): vale la que cursa. */
      const [primero] = parecidos;
      const esElPrimero = (a: AlumnoDelCruce) => a.id === primero.id || (correo(a.email) !== "" && correo(a.email) === correo(primero.email)) || Boolean(a.leadId && a.leadId === primero.leadId);
      if (primero && parecidos.every(esElPrimero)) { alumno = parecidos[0]; por = "nombre parecido"; parecido = true; }
    }

    const deFormulario = d.telefonoDeFormulario?.get(mail) ?? "";
    /* De la ficha sólo si es seguro que es esa persona: en un «parecido» sería el teléfono de otro. */
    const deLaFicha = parecido ? "" : alumno?.telefono || (alumno?.leadId ? persona.get(alumno.leadId)?.telefono ?? "" : "");
    const telefono = u.telefono || p?.telefono || deLaFicha || deFormulario;
    const delEquipo = DEL_EQUIPO.test(mail) || Boolean(d.equipo?.has(mail));
    const clases = d.clases?.get(mail);
    const grupo: GrupoWisboo = d.noSonAlumnos.has(u.id) || delEquipo ? "no-es-alumno"
      : !alumno ? "no-esta"
      : parecido ? "parecido"
      : alumno.situacion === "graduado" && alumno.followUp === FOLLOW_UP_WISBOO ? "revisar"
      : alumno.situacion === "baja" || alumno.situacion === "graduado" ? "afuera"
      : alumno.situacion === "reserva" ? "reserva" : "ok";
    filas.push({
      usuarioId: u.id, nombre: u.nombre.trim() || u.email, email: u.email, pais: u.pais,
      telefono, telefonoDe: !telefono ? "" : u.telefono ? "Wisboo" : telefono === deFormulario && !p?.telefono && !deLaFicha ? "Formulario" : "La app",
      productos: [...new Set(suyos.map((x) => x.producto).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")),
      aMano: [...new Set(suyos.filter(esSinNumero).map((x) => x.producto).filter(Boolean))],
      desde: suyos.map((x) => x.creadoEn).filter(Boolean).sort()[0] ?? u.creadoEn,
      progreso: suyos.reduce<number | null>((m, x) => (x.progreso === null ? m : Math.max(m ?? 0, x.progreso)), null),
      grupo, por,
      ...(alumno ? { alumno: { id: alumno.id, nombre: alumno.nombre, email: alumno.email, situacion: alumno.situacion, followUp: alumno.followUp } } : {}),
      personaId: p?.id ?? (parecido ? null : alumno?.leadId ?? null), compro: Boolean(p && d.compraron.has(p.id)), leadId: p ? (p.soloContacto ? null : p.id) : null,
      ultimaClase: clases?.ultima ?? null, clases: clases?.n ?? 0,
      comoDelEquipo: d.nombresDelEquipo?.find((n) => nombreAdentro(n, u.nombre)) ?? "",
    });
  }
  filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  const porGrupo: Record<GrupoWisboo, number> = { "no-esta": 0, parecido: 0, revisar: 0, afuera: 0, reserva: 0, ok: 0, "no-es-alumno": 0 };
  const producto = new Map<string, number>();
  for (const f of filas) { porGrupo[f.grupo] += 1; for (const x of f.productos) producto.set(x, (producto.get(x) ?? 0) + 1); }
  const activos = d.alumnos.filter((a) => a.situacion === "activo");

  /* El cuadre. Cada cuenta va a un solo renglón; la primera cuenta de cada alumno dice dónde está él y las otras son «segundas». */
  const quien = (f: FilaWisboo, detalle: string): PersonaDelCuadre => ({ nombre: f.nombre, email: f.email, detalle, ...(f.alumno ? { alumnoId: f.alumno.id } : {}) });
  const cuadre: CuadreWisboo = { inscriptos: 0, sinAcceso: [], equipo: [], segundas: [], reservas: [], bajas: [], pausados: [], sinFicha: [], activosConWisboo: 0 };
  const usuarioPorId = new Map(d.lectura.usuarios.map((u) => [u.id, u] as const));
  for (const [id, xs] of inscripto) {
    if (vigentes.has(id)) continue;
    const u = usuarioPorId.get(id);
    cuadre.sinAcceso.push({ nombre: u?.nombre.trim() || u?.email || id, email: u?.email ?? "", detalle: `Inscripto en ${[...new Set(xs.map((x) => x.producto).filter(Boolean))].join(", ") || "un curso"}, sin acceso` });
  }
  const contado = new Map<string, FilaWisboo>();
  const conWisbooActivo = new Set<string>();
  for (const f of filas) {
    if (f.grupo === "no-es-alumno") { cuadre.equipo.push(quien(f, "Cuenta del equipo o de prueba")); continue; }
    if (!f.alumno || f.grupo === "no-esta" || f.grupo === "parecido") { cuadre.sinFicha.push(quien(f, f.grupo === "parecido" ? `Se llama como ${f.alumno?.nombre ?? "un alumno"}, con otro mail: a confirmar` : "Tiene acceso y no está en la app")); continue; }
    const primera = contado.get(f.alumno.id);
    if (primera) { cuadre.segundas.push(quien(f, `Otra cuenta de ${f.alumno.nombre} (ya contado con ${primera.email})`)); continue; }
    contado.set(f.alumno.id, f);
    const s = f.alumno.situacion;
    if (s === "activo") conWisbooActivo.add(f.alumno.id);
    else if (s === "reserva") cuadre.reservas.push(quien(f, `Sólo pagó la reserva${f.alumno.followUp ? ` · ${f.alumno.followUp}` : ""}`));
    else if (s === "equipo") cuadre.equipo.push(quien(f, "Es del equipo: conserva el acceso"));
    else if (s === "pausado") cuadre.pausados.push(quien(f, "Pausado en su ficha"));
    else cuadre.bajas.push(quien(f, `${s === "graduado" ? "Egresado" : "De baja"}${f.alumno.followUp ? ` · ${f.alumno.followUp}` : ""}: sigue con acceso`));
  }
  cuadre.inscriptos = inscripto.size;
  cuadre.activosConWisboo = conWisbooActivo.size;
  for (const xs of Object.values(cuadre)) if (Array.isArray(xs)) xs.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  return {
    filas, cuadre,
    /* Los activos sin una cuenta de Wisboo que sea seguro que es suya (una que se llama igual con otro mail no alcanza). */
    sinWisboo: activos.filter((a) => !conWisbooActivo.has(a.id)).map((a) => ({ id: a.id, nombre: a.nombre, email: a.email, plan: a.plan, inicio: a.inicio, followUp: a.followUp }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    cuentas: d.lectura.usuarios.length, conAcceso: filas.length,
    porProducto: [...producto.entries()].map(([x, personas]) => ({ producto: x, personas })).sort((a, b) => b.personas - a.personas),
    porGrupo, activosApp: activos.length,
  };
}

/* ---------- Sumar a la app a quien no está ---------- */

/* De qué programa es cada curso, del más completo al más chico. «Bonos» no dice de cuál. */
const PROGRAMA_DE_CURSO: [RegExp, string][] = [
  [/principals/i, "Principals"], [/hackear\s*a\.?i|hackear\s*ia/i, "Hackear AI"], [/hackear\s*biz/i, "Hackear Biz"], [/hackear\s*it/i, "Hackear IT"],
];
export function programaDeCursos(productos: readonly string[]): string {
  for (const [re, nombre] of PROGRAMA_DE_CURSO) if (productos.some((x) => re.test(x))) return nombre;
  return "";
}

export const idAlumnoDeWisboo = (usuarioId: string): string => `alu_wis_${usuarioId.replace(/^USR-/i, "").replace(/[^\w]/g, "").slice(-20)}`;

/** Un acceso que Wisboo lista sin su número: existe, pero por la API no se puede sacar (hace falta el número). */
export const esSinNumero = (a: Pick<AccesoWisboo, "id">): boolean => a.id.startsWith("sin-id:");

/** Los accesos vigentes de una cuenta, como los guarda la ficha: con lo que hace falta para poder sacarlos. Los que vienen sin número no van:
 *  quedarían como «quitados» sin haberse sacado. */
export function accesosParaLaFicha(alumnoId: string, usuarioId: string, accesos: readonly AccesoWisboo[], o: { quien: string; cuando: string; ahoraMs: number }) {
  return accesos.filter((x) => x.usuarioId === usuarioId && accesoVigente(x, o.ahoraMs) && !esSinNumero(x)).map((x) => ({
    id: `acc_${alumnoId}_wisboo_${x.productoId}`.replace(/[^\w-]/g, "_").slice(0, 180), alumnoId, contratoId: null, programa: "", plataforma: "wisboo", recurso: x.productoId, recursoNombre: x.producto,
    estado: "dado", externo: { usuarioId, accesoId: x.id, yaLoTenia: true }, error: null, dadoEn: x.creadoEn || o.cuando, quitadoEn: null, origen: "manual", quien: o.quien,
    creadoEn: o.cuando, actualizadoEn: o.cuando, venceEn: null,
  }));
}

/** Las filas que se escriben para sumar a uno: su alumno (egresado: terminó o no se sabe, no cuenta como activo), su ficha de seguimiento
 *  (Follow Up «Revisar acceso Wisboo») y los accesos que ya tiene, para poder sacárselos desde la ficha. */
export function altaDesdeWisboo(f: FilaWisboo, accesos: readonly AccesoWisboo[], o: { quien: string; cuando: string; etapaServicioId: string | null; paisNombre: string; ahoraMs: number }) {
  const id = idAlumnoDeWisboo(f.usuarioId);
  const plan = programaDeCursos(f.productos);
  const alumno = {
    id, nombre: f.nombre, email: f.email.trim().toLowerCase(), pais: o.paisNombre, cohorte: "", plan, cuotaMensual: 0, moneda: "USD", estado: "graduado" as const,
    inicio: f.desde, progreso: 0, leadId: f.leadId, notas: "", creadoEn: o.cuando, etapaServicioId: o.etapaServicioId, ventaId: null,
    extra: { wisboo: { usuarioId: f.usuarioId, en: o.cuando, por: o.quien } },
  };
  const seguimiento = {
    id: `seg_${id}`, alumnoId: id, followUp: FOLLOW_UP_WISBOO, telefono: f.telefono, programas: plan ? [plan] : [], accesoWibo: true,
    notas: `Estaba en Wisboo y no en la app (cruce del ${o.cuando.slice(0, 10)}). Cursos: ${f.productos.join(", ") || "—"}.${f.aMano.length ? ` Para sacarle el acceso a ${f.aMano.join(" y ")} hay que ir al panel de Wisboo: es un acceso viejo y la app no puede.` : ""}`,
    actualizadoEn: o.cuando, actualizadoPor: o.quien,
  };
  const suyos = accesosParaLaFicha(id, f.usuarioId, accesos, o);
  return { alumno, seguimiento, accesos: suyos };
}

/** El CSV para buscarlos en la planilla vieja o mandarles un mail. */
export function csvDeWisboo(filas: readonly FilaWisboo[]): string[][] {
  return [
    ["Nombre", "Mail", "Teléfono", "De dónde sale el teléfono", "País", "Cursos", "Con acceso desde", "Avance", "Última clase de Zoom", "Se saca a mano en Wisboo", "En la app", "Ficha", "Follow Up"],
    ...filas.map((f) => [
      f.nombre, f.email, f.telefono, f.telefonoDe, f.pais, f.productos.join(" · "), f.desde.slice(0, 10), f.progreso === null ? "" : `${f.progreso}%`, f.ultimaClase ?? "", f.aMano.join(" · "),
      f.grupo === "no-esta" ? (f.personaId ? (f.compro ? "Compró, sin ficha de alumno" : "Está como lead, sin ficha de alumno") : "No está") : f.grupo === "parecido" ? "Hay uno con su nombre y otro mail" : f.grupo === "revisar" ? "Por revisar" : f.alumno?.situacion ?? "",
      f.alumno?.nombre ?? "", f.alumno?.followUp ?? "",
    ]),
  ];
}
