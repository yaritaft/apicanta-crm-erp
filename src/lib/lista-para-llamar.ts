import { claveEmail } from "./contactos";
import { csvDe } from "./csv";
import { telefonoParaImportar } from "./grupos-whatsapp";
import { isoDePais, type RegistroForm } from "./registros-webinar";
import { clavesDeTelefono } from "./telefonos-wpp";
import type { Contacto, Lead, Sesion, Venta } from "./types";
import type { UnionDePersona } from "./whatsapp";

/* ==================================================================
   La lista para el call caller de un webinar.

   Santi (17/12): «quiero todos los números del grupo de WhatsApp del último
   webinar, descargarlos, después descargo todas las agendas, cruzo las bases
   y le doy una base limpia a un call caller para que llame y agende».

   Antes eso eran tres pantallas y una planilla: Formularios sólo lista a los
   que se anotaron (en el taller del 16/12, 58 de los 296 números del grupo
   no estaban ahí: entraron con otro número o sin anotarse), Grupos de
   WhatsApp lista los números sin saber quién agendó, y las agendas se bajan
   aparte. Acá se cruza todo de una vez:

   - Entran todos los números que hoy están en el grupo (o grupos) del
     webinar, se hayan anotado o no; con el interruptor, también los que se
     anotaron con teléfono y no entraron.
   - Salen los que ya agendaron una llamada desde 30 días antes del webinar
     (cualquier estado: si agendó, ya es del closer) y los que ya compraron
     alguna vez (son alumnos).
   - El nombre y el mail salen del formulario; si no se anotó, de su ficha
     (alguien que ya pasó por la app con ese teléfono). Si no hay, va sólo
     el número.
   - Los que WhatsApp muestra con el número oculto no se pueden bajar: se
     cuentan aparte para que el total cierre con lo que dice WhatsApp.
   - Salen los números que no son de un lead (17/12, primera descarga): los del
     equipo y sus cuentas de prueba, que están en los grupos de 10 webinars o
     más (el servidor los marca: supabase/whatsapp-habituales.sql), y los
     números gratuitos de empresas de EE.UU./Canadá (+1 800, 833, 844, 855,
     866, 877, 888), que no son de una persona.

   Todo puro (sin React ni base): lo usan Formularios y las pruebas.
   ================================================================== */

/** Desde cuántos días antes del webinar una agenda cuenta como «ya agendó para este webinar». */
export const DIAS_AGENDA_ANTES = 30;

export interface FilaParaLlamar {
  /** La clave del teléfono (país + número, sin 9 ni 15). */
  clave: string;
  /** Como se marca: con «+» y, en un celular argentino, con el 9. */
  telefono: string;
  nombre: string;
  email: string;
  pais: string;
  enGrupo: boolean;
  seAnoto: boolean;
}

export interface ResumenParaLlamar {
  /** Números con teléfono adentro del grupo hoy. */
  enGrupo: number;
  /** Anotados con teléfono que no están en el grupo (sólo se suman con el interruptor). */
  anotadosFuera: number;
  /** Los que se sacan porque ya agendaron. */
  agendaron: number;
  /** Los que se sacan porque ya compraron. */
  compraron: number;
  /** Los que se sacan porque no son de un lead: del equipo (en muchos webinars) o de una empresa (0800). */
  noSonLeads: number;
  /** Los que quedan para llamar. */
  quedan: number;
  /** En el grupo con el número oculto: no se pueden bajar. */
  ocultos: number;
}

export interface DatosParaLlamar {
  webinarFecha: string;
  /** Claves de los teléfonos adentro del grupo (lo que manda el lector). */
  dentro: readonly string[];
  ocultos: number;
  /** Los de adentro que están en los grupos de muchos webinars: el equipo (RespuestaWebinar.habituales). */
  habituales?: readonly string[];
  registros: readonly RegistroForm[];
  uniones: ReadonlyMap<string, UnionDePersona>;
  contactos: readonly Pick<Contacto, "id" | "nombre" | "email" | "telefono" | "pais">[];
  leads: readonly Pick<Lead, "id" | "contactoId" | "nombre" | "email" | "telefono" | "pais">[];
  sesiones: readonly Pick<Sesion, "contactoId" | "leadId" | "creadoEn" | "inicia">[];
  ventas: readonly Pick<Venta, "contactoId" | "estado">[];
  /** Sumar a los que se anotaron (con teléfono) y no entraron al grupo. */
  incluirAnotados: boolean;
}

/** Un número gratuito de EE.UU. o Canadá (+1 800, 833, 844, 855, 866, 877, 888): es de una empresa, no de una persona. */
export const esNumeroDeEmpresa = (clave: string): boolean => /^1(800|833|844|855|866|877|888)\d{7}$/.test(clave);

type Ficha = { nombre?: string; email?: string; pais?: string; ids: string[] };

const lleno = (s?: string | null) => (s && s.trim() ? s.trim() : undefined);

export function listaParaLlamar(d: DatosParaLlamar): { filas: FilaParaLlamar[]; resumen: ResumenParaLlamar } {
  const desde = Date.parse(d.webinarFecha) - DIAS_AGENDA_ANTES * 86_400_000;

  /* Quién agendó para este webinar y quién compró, por id de contacto o de oportunidad. */
  const agendo = new Set<string>();
  for (const s of d.sesiones) {
    const cuando = Date.parse(s.creadoEn || s.inicia);
    if (!(cuando >= desde)) continue;
    if (s.contactoId) agendo.add(s.contactoId);
    if (s.leadId) agendo.add(s.leadId);
  }
  const compro = new Set<string>();
  for (const v of d.ventas) if (v.estado !== "cancelada" && v.contactoId) compro.add(v.contactoId);

  /* Las fichas de la app por teléfono y por mail: una oportunidad lleva también el id de su persona. */
  const porTelefono = new Map<string, Ficha[]>();
  const porMail = new Map<string, Ficha[]>();
  const indexar = (f: Ficha, telefono?: string, pais?: string, email?: string) => {
    for (const k of clavesDeTelefono(telefono, isoDePais(pais))) porTelefono.set(k, [...(porTelefono.get(k) ?? []), f]);
    const m = claveEmail(email);
    if (m) porMail.set(m, [...(porMail.get(m) ?? []), f]);
  };
  for (const c of d.contactos) indexar({ nombre: lleno(c.nombre), email: lleno(c.email), pais: lleno(c.pais), ids: [c.id] }, c.telefono, c.pais, c.email);
  for (const l of d.leads) {
    indexar({ nombre: lleno(l.nombre), email: lleno(l.email), pais: lleno(l.pais), ids: [l.id, ...(l.contactoId ? [l.contactoId] : [])] }, l.telefono, l.pais, l.email);
  }

  const dentro = new Set(d.dentro);
  /* Cada número del grupo con el registro que lo dejó (si alguien se anotó con él). */
  const registroDe = new Map<string, RegistroForm>();
  const anotadosFuera: { clave: string; r: RegistroForm; u: UnionDePersona }[] = [];
  for (const r of d.registros) {
    const u = d.uniones.get(r.id);
    if (!u?.clave) continue;
    if (u.estado === "unida" && dentro.has(u.clave)) { if (!registroDe.has(u.clave)) registroDe.set(u.clave, r); }
    else if (u.estado === "no-unida" && u.numero) anotadosFuera.push({ clave: u.clave, r, u });
  }

  const resumen: ResumenParaLlamar = { enGrupo: dentro.size, anotadosFuera: 0, agendaron: 0, compraron: 0, noSonLeads: 0, quedan: 0, ocultos: d.ocultos };
  const filas: FilaParaLlamar[] = [];
  const vistos = new Set<string>();
  const delEquipo = new Set(d.habituales ?? []);

  const evaluar = (clave: string, enGrupo: boolean, r?: RegistroForm, telefonoEscrito?: string) => {
    if (vistos.has(clave)) return;
    vistos.add(clave);
    if (delEquipo.has(clave) || esNumeroDeEmpresa(clave)) { resumen.noSonLeads++; return; }
    const fichas = [...(porTelefono.get(clave) ?? []), ...(r ? porMail.get(claveEmail(r.email)) ?? [] : [])];
    const ids = fichas.flatMap((f) => f.ids);
    if (r?.contactoId) ids.push(r.contactoId);
    if (ids.some((id) => compro.has(id))) { resumen.compraron++; return; }
    /* El registro cruzado con una agenda (Formularios → «Con agenda») suma su persona: si esa persona agendó, sale. */
    if (ids.some((id) => agendo.has(id))) { resumen.agendaron++; return; }
    const ficha = fichas.find((f) => f.nombre) ?? fichas[0];
    const pais = lleno(r?.pais) ?? ficha?.pais ?? "";
    filas.push({
      clave,
      telefono: telefonoParaImportar(telefonoEscrito ?? `+${clave}`, telefonoEscrito ? pais : undefined) || `+${clave}`,
      nombre: lleno(r?.nombre) ?? ficha?.nombre ?? "",
      email: lleno(r?.email) ?? ficha?.email ?? "",
      pais, enGrupo, seAnoto: Boolean(r),
    });
  };

  for (const clave of [...dentro].sort()) evaluar(clave, true, registroDe.get(clave));
  if (d.incluirAnotados) {
    for (const x of anotadosFuera) {
      if (vistos.has(x.clave)) continue;
      resumen.anotadosFuera++;
      evaluar(x.clave, false, x.r, x.u.completo ? `+${x.u.numero}` : x.r.telefono);
    }
  } else {
    resumen.anotadosFuera = new Set(anotadosFuera.map((x) => x.clave)).size;
  }
  resumen.quedan = filas.length;
  /* Primero los que tienen nombre (se llama mejor sabiendo a quién), después por nombre. */
  filas.sort((a, b) => Number(Boolean(b.nombre)) - Number(Boolean(a.nombre)) || a.nombre.localeCompare(b.nombre, "es"));
  return { filas, resumen };
}

export function csvParaLlamar(filas: readonly FilaParaLlamar[]): string {
  return csvDe(
    ["Nombre", "Teléfono", "Email", "País", "Está en el grupo", "Se anotó en el formulario"],
    filas.map((f) => [f.nombre, f.telefono, f.email, f.pais, f.enGrupo ? "Sí" : "No", f.seAnoto ? "Sí" : "No"]),
  );
}
