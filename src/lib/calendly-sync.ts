/* ==================================================================
   Entrada de Calendly a nuestra base, del lado del SERVIDOR.

   Usa la clave de servicio (saltea RLS): nunca importar esto desde un
   componente de cliente. Lo llaman el webhook de Calendly y el cron que
   repesca lo que un webhook haya perdido.

   Cada agenda deja tres cosas:
   - el CONTACTO: la persona, por email. Si ya existía, se completan los
     huecos con lo del formulario sin pisar lo que ya había (mismas reglas
     que el formulario de Leads, en `contactos.ts`);
   - un LEAD en "Sesión agendada" si la persona no tenía ninguna
     oportunidad; si ya tenía, esa pasa a Sesión agendada cuando estaba
     antes o se había perdido (lib/etapas-auto.ts);
   - la LLAMADA, con canal, UTMs, respuestas del formulario y anfitrión.

   Lo que el equipo cargó en la Agenda no se pisa: si una llamada ya se
   marcó como hecha, que Calendly la vuelva a mandar no la devuelve a
   "agendada". Calendly sólo decide si se canceló o si fue no-show. Tampoco
   se pisan el nombre y el mail corregidos, ni lo que otras pantallas
   guardaron en `extra`, ni el closer que alguien eligió a mano: una llamada
   que se pasó a otro closer sigue con él aunque el invitado cancele, no
   vaya o reprograme (lib/pasada-closer.ts).
   ================================================================== */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  anfitrionDe, aniosDeTexto, calendly, canalDeEvento, enlaceDe, estadoDe, ETIQUETA_CANAL,
  idPersonaCalendly, idSesionCalendly, nivelDeIngles, respuestaA, respuestasDe, utmDe, webinarDeUtm,
  type EventoCalendly, type InvitadoCalendly,
} from "./calendly";
import { createHash } from "node:crypto";
import { completar } from "./contactos";
import { avisosDePreguntasNuevas } from "./calendly-alertas";
import { preguntasNuevas } from "./perfil";
import { buscarContactoEnLaBase } from "./duplicados-servidor";
import { nubeServidor } from "./servidor";
import { etapaPorEvento } from "./etapas-auto";
import { anfitrionTrasCalendly } from "./pasada-closer";
import { entraComoCasoDeExito, esLlamadaDeResell, esLlamadaDeTestimonio, registrarResell } from "./resells";
import { literalParaIlike } from "./links-alumno";
import type { Contacto, Etapa, Lead, Sesion } from "./types";

/* "Sesión agendada" en las etapas de la base. */
const ETAPA_SESION = "et_sesion";
/* El mismo valor inicial que usa el alta de un lead a mano (VACIO en
   leads/page.tsx): el ticket del programa. */
const MONTO_INICIAL = 2400;

export interface ResultadoIngreso {
  sesionId: string;
  contactoId: string;
  leadId?: string;
  contactoNuevo: boolean;
  leadNuevo: boolean;
  estado: Sesion["estado"];
  /* Era una llamada de resell: también quedó en la agenda de Customer Success. */
  resell?: boolean;
}

/* Lo que se consulta una vez por corrida y no por cada agenda. */
interface Contexto {
  db: SupabaseClient;
  webinars?: { id: string; fecha: string }[];
  etapaSesion?: string | null;
  etapas?: EtapaBase[];
}

type EtapaBase = Pick<Etapa, "id" | "nombre" | "orden" | "esGanada" | "esPerdida">;

export function contextoCalendly(): Contexto {
  const db = nubeServidor();
  if (!db) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY: la entrada de Calendly no puede escribir.");
  return { db };
}

async function webinarsDe(ctx: Contexto) {
  if (!ctx.webinars) {
    const r = await ctx.db.from("webinars").select("id,fecha");
    ctx.webinars = (r.data ?? []) as { id: string; fecha: string }[];
  }
  return ctx.webinars;
}

async function etapasDe(ctx: Contexto): Promise<EtapaBase[]> {
  if (!ctx.etapas) {
    const r = await ctx.db.from("etapas").select("id,nombre,orden,esGanada,esPerdida");
    ctx.etapas = (r.data ?? []) as EtapaBase[];
  }
  return ctx.etapas;
}

async function etapaSesionDe(ctx: Contexto): Promise<string | null> {
  if (ctx.etapaSesion !== undefined) return ctx.etapaSesion;
  const etapas = await etapasDe(ctx);
  ctx.etapaSesion = etapas.find((x) => x.id === ETAPA_SESION)?.id
    ?? etapas.find((x) => /sesi.n agendada/i.test(x.nombre))?.id
    ?? null;
  return ctx.etapaSesion;
}

/* PostgREST: undefined no es "dejalo como está", es "no lo mandes". */
const limpio = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;


/**
 * Guarda una agenda de Calendly.
 *
 * `desdeLaApi`: el invitado y el evento vinieron de la API (el cron los
 * listó). Si vinieron en el cuerpo de un webhook, se vuelven a pedir: un
 * cuerpo HTTP lo puede escribir cualquiera, la API no.
 */
export async function ingresarInvitado(
  invitadoUri: string,
  datos: { invitado?: InvitadoCalendly; evento?: EventoCalendly; desdeLaApi?: boolean } = {},
  ctx: Contexto = contextoCalendly(),
): Promise<ResultadoIngreso> {
  const { db } = ctx;

  let inv = datos.desdeLaApi ? datos.invitado : undefined;
  if (!inv) inv = (await calendly<{ resource: InvitadoCalendly }>(invitadoUri)).resource;
  let ev = datos.desdeLaApi ? datos.evento : undefined;
  if (!ev) ev = (await calendly<{ resource: EventoCalendly }>(inv.event)).resource;

  const ahora = new Date().toISOString();
  const qa = respuestasDe(inv);
  /* Sin UTMs, lo que dice el estándar: llegó sola, sin un link nuestro. */
  const utm = utmDe(inv.tracking) ?? { utm_source: "direct", utm_medium: "none" };
  const canal = canalDeEvento(ev.name);
  const anfitrion = anfitrionDe(ev);
  const webinarId = webinarDeUtm(utm, await webinarsDe(ctx), inv.created_at);
  const telefono = inv.text_reminder_number
    || respuestaA(qa, /(whatsapp|telefono|celular|numero)/);
  const del = {
    telefono: telefono || undefined,
    inglesNivel: nivelDeIngles(respuestaA(qa, /ingles/)),
    aniosExperiencia: aniosDeTexto(respuestaA(qa, /(anos.*program|program.*anos)/)),
    tecnologias: respuestaA(qa, /(lenguaje|framework|tecnolog)/),
    formacion: respuestaA(qa, /(formacion|estudio)/),
    sueldoUsd: respuestaA(qa, /(ganas|sueldo|salario)/),
    instagram: respuestaA(qa, /instagram/),
  };

  /* ---------- 1. El contacto: el mismo email es la misma persona ----------
     Y con otro mail, el mismo teléfono y nombre también (lib/duplicados.ts): antes nacía otra ficha y la historia
     quedaba partida en dos (Lili, 22/10). El mail nuevo queda como otro mail de la persona. */
  const previo = await buscarContactoEnLaBase(db, { email: inv.email, nombre: inv.name, telefono: del.telefono });
  /* Un alumno que vino del Airtable sin persona en la app (Daniel Arroyo, 26/10: agendó su resell como «Daniel» y Lili lo
     buscaba como «Daniel Arroyo Mendoza»): la persona nueva lleva su nombre de alumno, y el alumno queda atado a ella. */
  const alumnoSuelto = previo ? null : await alumnoSinPersona(db, inv.email);

  const contacto: Contacto = previo
    ? {
        ...previo,
        telefono: completar(previo.telefono, del.telefono),
        inglesNivel: completar(previo.inglesNivel, del.inglesNivel),
        aniosExperiencia: completar(previo.aniosExperiencia, del.aniosExperiencia),
        tecnologias: completar(previo.tecnologias, del.tecnologias),
        formacion: completar(previo.formacion, del.formacion),
        sueldoUsd: completar(previo.sueldoUsd, del.sueldoUsd),
        instagram: completar(previo.instagram, del.instagram),
        origenCanal: completar(previo.origenCanal, canal),
        origenWebinarId: completar(previo.origenWebinarId, webinarId),
        utm: completar(previo.utm, utm),
      }
    : {
        id: idPersonaCalendly(inv.uri),
        nombre: alumnoSuelto?.nombre?.trim() || inv.name, email: inv.email,
        ...(alumnoSuelto?.pais?.trim() ? { pais: alumnoSuelto.pais.trim() } : {}),
        ...del,
        origenCanal: canal, origenWebinarId: webinarId, utm,
        creadoEn: inv.created_at, extra: {},
      };

  const rc = await db.from("contactos").upsert(limpio(contacto), { defaultToNull: false });
  if (rc.error) throw new Error(`contactos: ${rc.error.message}`);

  /* ---------- 2. La oportunidad: sólo si no tenía ninguna ---------- */
  const suya = await db.from("leads").select("id,etapaId").eq("contactoId", contacto.id)
    .order("actualizadoEn", { ascending: false, nullsFirst: false }).limit(1);
  if (suya.error) throw new Error(`leads: ${suya.error.message}`);
  const leadPrevio = suya.data?.[0] as { id: string; etapaId?: string | null } | undefined;
  let leadId = leadPrevio?.id;
  let leadNuevo = false;

  if (!leadId && inv.status === "active") {
    const lead: Lead = {
      id: contacto.id, contactoId: contacto.id,
      nombre: contacto.nombre, email: contacto.email, telefono: contacto.telefono, pais: contacto.pais,
      fuente: ETIQUETA_CANAL[canal], inglesNivel: contacto.inglesNivel, aniosExperiencia: contacto.aniosExperiencia,
      etapaId: (await etapaSesionDe(ctx)) ?? "", monto: MONTO_INICIAL, moneda: "USD",
      responsable: anfitrion ?? "", etiquetas: [], webinarId,
      creadoEn: inv.created_at, actualizadoEn: ahora, extra: {},
    };
    const rl = await db.from("leads").upsert(limpio({ ...lead, etapaId: lead.etapaId || undefined }), { defaultToNull: false });
    if (rl.error) throw new Error(`leads: ${rl.error.message}`);
    leadId = lead.id;
    leadNuevo = true;
  }
  if (alumnoSuelto && leadId) {
    /* Sólo si sigue sin persona: no pisa un vínculo que alguien hizo mientras tanto. */
    const ra = await db.from("alumnos").update({ leadId }).eq("id", alumnoSuelto.id).is("leadId", null);
    if (ra.error) console.warn(`alumnos: no se ató ${alumnoSuelto.id} a su persona: ${ra.error.message}`);
  }

  /* ---------- 3. La llamada ---------- */
  const sesionId = idSesionCalendly(inv.uri);
  const ya = await db.from("sesiones").select("estado,titulo,tipo,notas,invitado,email,extra,anfitrion,inicia").eq("id", sesionId).limit(1);
  if (ya.error) throw new Error(`sesiones: ${ya.error.message}`);
  const antes = ya.data?.[0] as Pick<Sesion, "estado" | "titulo" | "tipo" | "notas" | "invitado" | "email" | "extra" | "anfitrion" | "inicia"> | undefined;

  /* Una reprogramación sigue la historia de la agenda de antes: lo que el
     closer y el setter ya habían cargado (las notas y el Pre-Call) pasa a
     la nueva, que es la que muestra el CRM (la vieja queda cancelada y no se
     ve). El Estado Pre-Call no: «Reagendar» ya se resolvió al reprogramar y
     «Confirmado» era para el horario viejo; la nueva se confirma de nuevo.
     Y el closer que alguien eligió a mano para la vieja: sigue con él.
     Con `*`: si la base todavía no tiene las columnas del CRM, no falla. */
  let deAntes: Pick<Sesion, "notas" | "preCall"> = {};
  let closerDeAntes: Pick<Sesion, "anfitrion" | "extra"> | undefined = antes;
  if (!antes && inv.old_invitee) {
    const vieja = await db.from("sesiones").select("*").eq("id", idSesionCalendly(inv.old_invitee)).limit(1);
    const v = vieja.data?.[0] as Partial<Sesion> | undefined;
    deAntes = { notas: v?.notas || undefined, preCall: v?.preCall || undefined };
    closerDeAntes = v ? { anfitrion: v.anfitrion, extra: v.extra ?? {} } : undefined;
  }
  /* Calendly dice quién es el anfitrión, salvo en una llamada que se pasó a
     otro closer a mano: ahí manda lo elegido (lib/pasada-closer.ts). */
  const closer = anfitrionTrasCalendly(anfitrion, closerDeAntes);

  const estado = estadoDe(inv) ?? antes?.estado ?? "agendada";
  const minutos = Math.max(1, Math.round((+new Date(ev.end_time) - +new Date(ev.start_time)) / 60000));

  const sesion: Sesion = {
    id: sesionId,
    titulo: antes?.titulo || ev.name,
    tipo: antes?.tipo || ev.name,
    notas: antes ? antes.notas : deAntes.notas,
    ...(antes ? {} : { preCall: deAntes.preCall }),
    leadId, contactoId: contacto.id,
    /* La persona tiene un solo nombre: si ya estaba (o se corrigió en la
       ficha), las agendas nuevas usan ése, y volver a traer una agenda no
       pisa la corrección. */
    invitado: antes?.invitado || previo?.nombre || alumnoSuelto?.nombre?.trim() || inv.name,
    email: antes?.email || inv.email,
    /* Una llamada que el closer pasó a otro día u hora a mano (extra.inicioManual: reagendó por fuera de Calendly) conserva lo que
       eligió: Calendly seguiría diciendo el horario de antes cada vez que se vuelve a traer. */
    inicia: antes?.extra?.inicioManual && antes.inicia ? antes.inicia : ev.start_time, duracionMin: minutos,
    estado, enlace: enlaceDe(ev), origen: "calendly",
    /* Lo que otras pantallas guardan en extra (la atribución a un webinar
       corregida a mano) no se borra al volver a traerla. */
    creadoEn: inv.created_at, extra: { ...(antes?.extra ?? {}), ...(closer.pasada ? { pasada: closer.pasada } : {}), ...quienCancelo(inv) },
    canal, utm, respuestas: qa.length ? qa : undefined, anfitrion: closer.anfitrion,
    calendlyEventoUri: ev.uri, calendlyInvitadoUri: inv.uri,
    reprogramadaDe: inv.old_invitee ? idSesionCalendly(inv.old_invitee) : undefined,
    canceladaEn: inv.status === "canceled" ? (inv.cancellation?.created_at || inv.updated_at) : undefined,
    motivoCancelacion: inv.status === "canceled"
      ? (inv.rescheduled ? "Reprogramada" : inv.cancellation?.reason || undefined)
      : undefined,
  };

  /* ---------- 4. La etapa de la oportunidad que ya tenía ----------
     Agendar la pasa a Sesión agendada si estaba antes (o se había perdido);
     a quien ya compró o ya tuvo la llamada no lo mueve (lib/etapas-auto.ts).
     Antes de guardar la llamada: Realtime avisa al CRM cuando entra la
     llamada, y el CRM trae en ese momento la oportunidad ya movida. */
  if (!antes && !leadNuevo && leadPrevio && inv.status === "active") {
    const destino = etapaPorEvento(leadPrevio.etapaId ?? undefined, "agendo", await etapasDe(ctx));
    if (destino) {
      const rl = await db.from("leads").update({ etapaId: destino, actualizadoEn: ahora }).eq("id", leadPrevio.id);
      if (rl.error) throw new Error(`leads: ${rl.error.message}`);
    }
  }

  const rs = await db.from("sesiones").upsert(limpio(sesion), { defaultToNull: false });
  if (rs.error) throw new Error(`sesiones: ${rs.error.message}`);
  await avisarPreguntasNuevas(db, qa, { id: contacto.id, nombre: contacto.nombre });

  /* ---------- 5. La agenda de resells ----------
     Una llamada de «auditoría» o «resell» también va a la agenda de Customer Success (lib/resells.ts), que no lee las
     llamadas de venta. Si la tabla todavía no existe o falla, la entrada de la agenda sigue: es un agregado, no la llamada. */
  let resell = false;
  if (esLlamadaDeResell({ tipo: sesion.tipo, titulo: sesion.titulo, utm })) {
    const r = await registrarResell(db as never, {
      sesionId, fechaHora: sesion.inicia, nombre: sesion.invitado, email: sesion.email ?? "", telefono: contacto.telefono ?? "",
      closer: sesion.anfitrion ?? "", cancelada: inv.status === "canceled",
      reprogramadaDe: !antes && inv.old_invitee ? idSesionCalendly(inv.old_invitee) : undefined, ahora,
      testimonio: entraComoCasoDeExito({ tipo: sesion.tipo, titulo: sesion.titulo },
        esLlamadaDeTestimonio({ tipo: sesion.tipo, titulo: sesion.titulo }) && await testimonioPendiente(db, contacto.email)),
    });
    resell = r.hecho;
    if (!r.hecho) console.warn(`resells: no se guardó la agenda de ${sesionId}: ${r.motivo ?? "sin motivo"}`);
    /* Una llamada reprogramada o cancelada deja dos agendas de la misma persona: se unen en una (supabase/resells-grabacion-y-repetidos.sql).
       Si la función todavía no está, o la base es la de las pruebas, no pasa nada: el cron la corre cada 30 minutos. */
    if (r.hecho) {
      try {
        const rpc = (db as unknown as { rpc?: (nombre: string) => PromiseLike<unknown> }).rpc;
        if (typeof rpc === "function") await rpc.call(db, "unir_resells_repetidos");
      } catch { /* lo repasa el cron */ }
    }
  }

  return { sesionId, contactoId: contacto.id, leadId, contactoNuevo: !previo, leadNuevo, estado, resell };
}

/** Quién canceló, si Calendly lo dice (16/12, Lili: «saber si el alumno desistió»): el aviso de resell cancelado lo cuenta
    (supabase/resells-avisos-cancelacion-16-12.sql). */
export function quienCancelo(inv: Pick<InvitadoCalendly, "status" | "cancellation">): { canceladaPor?: string; canceloElInvitado?: boolean } {
  const c = inv.status === "canceled" ? inv.cancellation : null;
  if (!c) return {};
  const por = String(c.canceled_by ?? "").trim();
  return {
    ...(por ? { canceladaPor: por } : {}),
    ...(c.canceler_type === "invitee" || c.canceler_type === "host" ? { canceloElInvitado: c.canceler_type === "invitee" } : {}),
  };
}

const hashCorto = (t: string) => createHash("sha1").update(t).digest("hex").slice(0, 10);

/** Si el formulario trae una pregunta que la app no reconoce (lib/perfil.ts), la campanita se lo dice a los dueños, una vez por pregunta.
    Es un aviso, no parte de la agenda: nunca la frena. */
async function avisarPreguntasNuevas(db: SupabaseClient, qa: { pregunta: string; respuesta: string }[], persona: { id: string; nombre: string }): Promise<void> {
  try {
    const nuevas = preguntasNuevas(qa);
    if (nuevas.length === 0) return;
    const duenos = await db.from("usuarios_permitidos").select("email").eq("rol", "dueno");
    const filas = avisosDePreguntasNuevas(nuevas, ((duenos.data ?? []) as { email?: string | null }[]).map((d) => d.email ?? ""), persona, hashCorto);
    if (filas.length === 0) return;
    const g = await db.from("avisos").upsert(filas, { onConflict: "id", ignoreDuplicates: true });
    if (g.error) console.error("[calendly] no se pudo avisar de la pregunta nueva:", g.error.message);
  } catch (err) {
    console.error("[calendly] no se pudo avisar de la pregunta nueva:", err instanceof Error ? err.message : String(err));
  }
}

/** ¿El alumno de ese mail tiene un testimonio por grabar (sin llamada agendada ni grabado)? Nunca frena la agenda. */
async function testimonioPendiente(db: SupabaseClient, email: string | null | undefined): Promise<boolean> {
  const e = (email ?? "").trim();
  if (!e) return false;
  try {
    const a = await db.from("alumnos").select("id").ilike("email", literalParaIlike(e));
    const ids = a.error ? [] : ((a.data ?? []) as { id: string }[]).map((x) => x.id);
    /* También el alumno que tiene ese mail entre sus «Otros mails» (17/12, Ignacio y su hotmail). */
    if (!ids.length) {
      try {
        const r = await db.rpc("alumno_de_resell", { p_email: e });
        if (!r.error && typeof r.data === "string") ids.push(r.data);
      } catch { /* sin la función, como antes */ }
    }
    if (!ids.length) return false;
    const t = await db.from("testimonios").select("followUp,estadoVideo").in("alumnoId", ids);
    if (t.error) return false;
    return ((t.data ?? []) as { followUp?: string | null; estadoVideo?: string | null }[])
      .some((x) => ["", "Pendiente de agendar", "No agendada", "Llamada agendada"].includes((x.followUp ?? "").trim()) && !["Subido a Drive", "Subido a YouTube", "No quiso grabar"].includes((x.estadoVideo ?? "").trim()));
  } catch {
    return false;
  }
}

/** El alumno de ese mail que todavía no está atado a una persona de la app (los que vinieron del Airtable). Nunca frena la agenda. */
async function alumnoSinPersona(db: SupabaseClient, email: string | null | undefined): Promise<{ id: string; nombre: string; pais?: string | null } | null> {
  const e = (email ?? "").trim();
  if (!e) return null;
  try {
    const r = await db.from("alumnos").select("id, nombre, pais").ilike("email", literalParaIlike(e)).is("leadId", null).limit(1);
    return r.error ? null : ((r.data?.[0] as { id: string; nombre: string; pais?: string | null } | undefined) ?? null);
  } catch {
    return null;
  }
}

/**
 * Repesca: lista las agendas de la organización en una ventana y guarda las
 * que no tenemos o cuyo estado cambió (una cancelación, una reprogramación).
 *
 * `limite` corta cuántos eventos nuevos procesa por corrida: la primera vez
 * hay semanas de agendas por delante y todo junto no entra en el tiempo de
 * una función. Lo que queda, lo toma la corrida siguiente.
 */
export async function sincronizarCalendly(
  { atras = 2, adelante = 60, limite = 60 }: { atras?: number; adelante?: number; limite?: number } = {},
) {
  const ctx = contextoCalendly();
  const yo = await calendly<{ resource: { current_organization: string } }>("/users/me");
  const org = yo.resource.current_organization;

  const params = new URLSearchParams({
    organization: org, count: "100", sort: "start_time:asc",
    min_start_time: new Date(Date.now() - atras * 864e5).toISOString(),
    max_start_time: new Date(Date.now() + adelante * 864e5).toISOString(),
  });
  const eventos: EventoCalendly[] = [];
  let siguiente: string | null = `/scheduled_events?${params}`;
  for (let pagina = 0; siguiente && pagina < 30; pagina++) {
    const r: { collection: EventoCalendly[]; pagination: { next_page?: string | null } } = await calendly(siguiente);
    eventos.push(...r.collection);
    siguiente = r.pagination.next_page ?? null;
  }

  /* Lo que ya tenemos, por evento, en tandas (un `in` con 300 URLs no entra en la URL). */
  const conocidos = new Map<string, string>();
  for (let i = 0; i < eventos.length; i += 50) {
    const r = await ctx.db.from("sesiones").select("calendlyEventoUri,estado")
      .in("calendlyEventoUri", eventos.slice(i, i + 50).map((e) => e.uri));
    if (r.error) throw new Error(`sesiones: ${r.error.message}`);
    for (const s of (r.data ?? []) as { calendlyEventoUri: string; estado: string }[]) {
      conocidos.set(s.calendlyEventoUri, s.estado);
    }
  }

  const pendientes = eventos.filter((ev) => {
    const nuestro = conocidos.get(ev.uri);
    return !nuestro || (ev.status === "canceled" && nuestro !== "cancelada");
  });

  let nuevas = 0, actualizadas = 0;
  const errores: string[] = [];
  for (const ev of pendientes.slice(0, limite)) {
    try {
      const invs = await calendly<{ collection: InvitadoCalendly[] }>(`${ev.uri}/invitees?count=100`);
      for (const inv of invs.collection) {
        await ingresarInvitado(inv.uri, { invitado: inv, evento: ev, desdeLaApi: true }, ctx);
        if (conocidos.has(ev.uri)) actualizadas++; else nuevas++;
      }
    } catch (e) {
      errores.push(`${ev.uri.split("/").pop()}: ${e instanceof Error ? e.message : "error"}`);
    }
  }

  return {
    eventos: eventos.length, pendientes: pendientes.length,
    nuevas, actualizadas, quedan: Math.max(0, pendientes.length - limite),
    errores: errores.slice(0, 5),
  };
}
