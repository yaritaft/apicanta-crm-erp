import type { SupabaseClient } from "@supabase/supabase-js";
import { partirNombre } from "./contratos";
import { PRODUCTOS_WISBOO } from "./accesos-alumnos";
import { PROGRAMAS_DOWNSELL, cambiarGrupoEnProgramas, esProgramaDownsell, mesesDeCorte, sumarMeses, type Programa } from "./programas";
import { marcaDeBaja } from "./baja-a-downsell";
import { idSeguimiento } from "./seguimiento";
import { completarMailsDeAlumnos, mailsDeAlumnoEnBase, sumarMailsAlAlumno } from "./mails-de-alumnos-servidor";
import { mailLimpio, mailsDelAlumno } from "./mails-de-alumnos";
import { DIAS_DEL_LINK_DE_TELEGRAM, necesitaLinkNuevo } from "./telegram-links";

/* ==================================================================
   El onboarding y el outboarding del Loom de Yari, del lado del servidor.

   darAccesos: al firmar el contrato (o a mano, desde la ficha) se le da al
   alumno lo de su programa:
   - Wisboo: se lo busca por mail (o se lo crea) y se le «regala» cada
     curso (el cobro va por otra pasarela). Un curso que ya tenía cuenta
     como dado.
   - Telegram: un bot no puede meter a nadie en un grupo por su número.
     Se genera un link de invitación de UN SOLO USO por grupo, con el nombre
     del alumno; cuando entra, el aviso del bot (api/telegram/webhook) anota
     su usuario, y con eso el outboarding lo puede sacar.
   - Zoom: se lo inscribe a cada reunión (hace falta el registro activado).
     Queda listo para cuando se cargue la app de Zoom.
   Cada acceso queda en `accesos_alumno` con lo que hace falta para sacarlo.
   Es idempotente: correrlo dos veces no da nada dos veces.

   quitarAccesos (outboarding, siempre a mano): todo o algo puntual. Wisboo
   no deja borrar al alumno por API: se le quita el acceso a cada curso.
   ================================================================== */

const ESPERA_MS = 15_000;

export interface Persona { nombre: string; email: string; telefono?: string }

export type Plataforma = "wisboo" | "telegram" | "zoom";
export type EstadoAcceso = "pendiente" | "dado" | "entro" | "fallo" | "quitado";

export interface Acceso {
  id: string; alumnoId: string; contratoId: string | null; programa: string;
  plataforma: Plataforma; recurso: string; recursoNombre: string; estado: EstadoAcceso;
  externo: Record<string, unknown>; error: string | null;
  dadoEn: string | null; quitadoEn: string | null; origen: "automatico" | "manual"; quien: string;
  /* Cuándo se corta solo (la mentoría grupal del Hackear IA MID, al mes). null: no se corta. */
  venceEn?: string | null;
  creadoEn?: string; actualizadoEn?: string;
}

export const idDeAcceso = (alumnoId: string, plataforma: Plataforma, recurso: string) =>
  `acc_${alumnoId}_${plataforma}_${recurso}`.replace(/[^\w-]/g, "_").slice(0, 180);

async function pedir(url: string, init: RequestInit = {}): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const r = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS) });
  const json = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: r.status, json };
}

/* Un error de red puede traer la dirección (la de Telegram lleva el token): hacia afuera, un texto propio. */
function textoDeFallo(servicio: string, e: unknown): string {
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return `${servicio} no contestó a tiempo.`;
  return e instanceof ErrorAcceso ? e.message : `No se pudo hablar con ${servicio}.`;
}
class ErrorAcceso extends Error {}

/* ---------- Wisboo ---------- */

export const hayWisboo = () => Boolean(process.env.WISBOO_API_KEY && process.env.WISBOO_STORE_ID);
const wisbooBase = () => `https://api.wisboo.com/v1/stores/${encodeURIComponent(process.env.WISBOO_STORE_ID ?? "")}`;
const wisbooCabeza = (extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${process.env.WISBOO_API_KEY}`, "Content-Type": "application/json", ...extra });

type UsuarioWisboo = { id?: string; email?: string };
const conMail = (filas: UsuarioWisboo[], email: string) => filas.find((u) => (u.email ?? "").trim().toLowerCase() === email)?.id ?? null;
const filasDe = (json: Record<string, unknown> | null) => (Array.isArray(json?.data) ? json!.data : []) as UsuarioWisboo[];
const totalDe = (json: Record<string, unknown> | null) => {
  const n = (json?.metadata as { total_record_count?: unknown } | undefined)?.total_record_count;
  return typeof n === "number" ? n : null;
};
const POR_PAGINA = 100;

/* Wisboo a veces tarda más de lo que se espera, y corta con 429 si se le piden muchas páginas seguidas (lo aprendió el cruce el 30/11).
   Buscar la cuenta de alguien que ya existe son ~20 páginas: con UNA que no contestara a tiempo, fallaban todos sus cursos con «Wisboo no
   contestó a tiempo» (Michelle, Mario, Jesús y Alexis; 02/12). Cada pedido se reintenta si no contestó, si pidió esperar o si se cayó. */
export const ESPERAS_WISBOO_MS = [1_500, 4_000, 8_000];
async function conReintentos(hacer: () => Promise<{ status: number; json: Record<string, unknown> | null }>): Promise<{ status: number; json: Record<string, unknown> | null }> {
  for (let intento = 0; ; intento++) {
    const espera = ESPERAS_WISBOO_MS[intento];
    try {
      const r = await hacer();
      if ((r.status === 429 || r.status >= 500) && espera !== undefined) { await new Promise((x) => setTimeout(x, espera)); continue; }
      return r;
    } catch (e) {
      const corte = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      if (!corte || espera === undefined) throw e;
      await new Promise((x) => setTimeout(x, espera));
    }
  }
}

/** La cuenta de Wisboo que ya se le conoce al alumno, sin preguntarle a Wisboo: la de otro curso suyo que la app ya dio (o que encontró que
    tenía), o la de CUALQUIERA de sus mails (el de su ficha, el de este alta y sus «Otros mails») en la última lectura completa de Wisboo (el
    cruce de Servicio, una vez por día). Si tiene más de una cuenta, la más vieja: ahí está su historia y su avance (Lili, 15/12: un alumno antiguo
    que al renovar se habilitó con otro mail quedaba con dos cuentas de Wisboo). Si no hay, null. */
export async function usuarioWisbooConocido(db: SupabaseClient, alumnoId: string, email: string): Promise<string | null> {
  try {
    const propios = ((await db.from("accesos_alumno").select("externo").eq("alumnoId", alumnoId).eq("plataforma", "wisboo")).data ?? []) as { externo?: Record<string, unknown> | null }[];
    const propio = propios.map((f) => f.externo?.usuarioId).find((x): x is string => typeof x === "string" && x !== "");
    if (propio) return propio;
    const mails = new Set([...mailsDelAlumno(email), ...(await mailsDeAlumnoEnBase(db, alumnoId))]);
    if (!mails.size) return null;
    const cruce = ((await db.from("wisboo_cruce").select("usuarios:datos->usuarios").eq("id", 1)).data ?? []) as { usuarios?: { id?: string; email?: string; creadoEn?: string }[] | null }[];
    const suyas = (cruce[0]?.usuarios ?? []).filter((u) => u.id && mails.has(mailLimpio(u.email)));
    return suyas.sort((x, y) => (x.creadoEn ?? "9").localeCompare(y.creadoEn ?? "9"))[0]?.id ?? null;
  } catch { return null; }
}

/** El acceso a ese curso que ya figura en la última lectura de Wisboo (para no recorrer páginas cuando ya lo tenía). */
async function accesoWisbooConocido(db: SupabaseClient | null, usuarioId: string, productoId: string): Promise<string | null> {
  if (!db) return null;
  try {
    const cruce = ((await db.from("wisboo_cruce").select("accesos:datos->accesos").eq("id", 1)).data ?? []) as { accesos?: { id?: string; usuarioId?: string; productoId?: string }[] | null }[];
    return cruce[0]?.accesos?.find((x) => x.usuarioId === usuarioId && x.productoId === productoId && x.id)?.id ?? null;
  } catch { return null; }
}

/** La cuenta de la tienda con ese mail, recorriendo la lista. Wisboo IGNORA el filtro por mail (23/10: con ?email= devolvía
    las mismas 20 de las 972 cuentas), así que se recorre de a 100, desde el final (las más nuevas están al final). */
async function recorrerUsuariosWisboo(email: string): Promise<string | null> {
  const pagina = async (n: number) => {
    const r = await conReintentos(() => pedir(`${wisbooBase()}/users?page=${n}&size=${POR_PAGINA}`, { headers: wisbooCabeza() }));
    if (r.status === 401) throw new ErrorAcceso("Wisboo no acepta la clave.");
    return r.json;
  };
  const primera = await pagina(1);
  const ya = conMail(filasDe(primera), email);
  if (ya) return ya;
  const total = totalDe(primera);
  /* Wisboo puede devolver menos de las pedidas por página: las páginas se cuentan con las que devolvió de verdad. */
  const porPagina = Math.max(1, filasDe(primera).length || POR_PAGINA);
  const ultima = total !== null ? Math.ceil(total / porPagina) : 50;
  for (let n = Math.min(ultima, 200); n >= 2; n--) {
    const json = await pagina(n);
    const id = conMail(filasDe(json), email);
    if (id) return id;
  }
  return null;
}

/** Lo que Wisboo dijo al negar algo (code y message, sin datos de la cuenta), para el error que ve el equipo. */
export function motivoWisboo(json: Record<string, unknown> | null): string {
  const partes = [json?.code, json?.message].filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim());
  return partes.length ? `: ${partes.join(" · ").slice(0, 160)}` : "";
}

/** El usuario de Wisboo del alumno: se lo crea y, si ya tiene cuenta (422: «Ya existe un usuario registrado con este
    email»), se la busca en la lista de la tienda. La clave de idempotencia por mail hace que volver a crear uno que
    creó la app devuelva el mismo usuario. */
async function usuarioWisboo(p: Persona): Promise<string> {
  const email = p.email.trim().toLowerCase();
  const { first_name, last_name } = partirNombre(p.nombre);
  /* La clave de idempotencia es fija por mail: reintentar no crea dos cuentas. */
  const crea = await conReintentos(() => pedir(`${wisbooBase()}/users`, {
    method: "POST", headers: wisbooCabeza({ "X-Idempotency-Key": `apicanta-usuario-${email}` }),
    body: JSON.stringify({ email, name: first_name || p.nombre, last_name: last_name || "-", ...(p.telefono ? { phone: p.telefono } : {}) }),
  }));
  if (crea.status === 401) throw new ErrorAcceso("Wisboo no acepta la clave.");
  const id = typeof crea.json?.id === "string" ? crea.json.id : null;
  if (id) return id;
  if (crea.status === 422) {
    const existente = await recorrerUsuariosWisboo(email);
    if (existente) return existente;
    console.error("[wisboo] 422 al crear el usuario y no está en la lista", JSON.stringify({ code: crea.json?.code, message: crea.json?.message, details: crea.json?.details }));
    throw new ErrorAcceso(`Wisboo no creó el usuario ni lo encuentro en la tienda${motivoWisboo(crea.json)}. Dale los cursos a mano desde Wisboo.`);
  }
  throw new ErrorAcceso(`Wisboo no creó el usuario (contestó ${crea.status}${motivoWisboo(crea.json)}).`);
}

/** El acceso que ya tenía (para poder sacarlo en el outboarding). Sólo vale uno de ESE usuario y ESE curso: si Wisboo
    ignorara los filtros (como el de mail en la lista de usuarios), el primero de la lista sería de otra persona y el
    outboarding le sacaría el curso a otro. Sin filtro que sirva, se recorren hasta 20 páginas; si no aparece, null. */
async function accesoWisbooExistente(usuarioId: string, productoId: string): Promise<string | null> {
  type Fila = { id?: string; user?: { id?: string }; product?: { id?: string } };
  const esEse = (f: Fila) => f.user?.id === usuarioId && f.product?.id === productoId;
  const base = `${wisbooBase()}/product_accesses?user_id[]=${encodeURIComponent(usuarioId)}&product_id[]=${encodeURIComponent(productoId)}&size=${POR_PAGINA}`;
  for (let n = 1; n <= 20; n++) {
    const r = await conReintentos(() => pedir(`${base}&page=${n}`, { headers: wisbooCabeza() }));
    const filas = (Array.isArray(r.json?.data) ? r.json!.data : []) as Fila[];
    const fila = filas.find(esEse);
    if (fila?.id) return fila.id;
    /* El filtro anduvo (todas las filas son de ese usuario y curso) o no hay más: no hay nada más que buscar. */
    if (filas.length === 0 || filas.every(esEse)) return null;
    const total = totalDe(r.json);
    if (total !== null && n * filas.length >= total) return null;
  }
  return null;
}

/* La clave de idempotencia cambia en cada alta: con una fija (usuario + curso), volver a dar un
   curso que se había quitado le devolvía la respuesta guardada del primer alta (el acceso ya
   borrado) y la ficha decía «Con acceso» sin que el alumno lo tuviera (Juan Cruz, 21/10). Los
   duplicados de verdad los frena Wisboo solo, con el 422 de abajo. */
export function claveAltaWisboo(usuarioId: string, productoId: string, ahora = Date.now()): string {
  return `apicanta-acceso-${usuarioId}-${productoId}-${ahora.toString(36)}`;
}

async function darCursoWisboo(usuarioId: string, productoId: string, db: SupabaseClient | null = null): Promise<{ accesoId: string | null; yaLoTenia: boolean }> {
  /* Una sola clave para los reintentos: si el primero llegó y no contestó, el segundo devuelve el mismo acceso y no da dos. */
  const clave = claveAltaWisboo(usuarioId, productoId);
  const r = await conReintentos(() => pedir(`${wisbooBase()}/product_accesses`, {
    method: "POST", headers: wisbooCabeza({ "X-Idempotency-Key": clave }),
    body: JSON.stringify({ user_id: usuarioId, product_id: productoId }),
  }));
  if (typeof r.json?.id === "string") return { accesoId: r.json.id, yaLoTenia: false };
  /* DUPLICATE_ERROR: ya lo tenía. La documentación dice 422; el 23/10 llegó como 400 («El usuario ya tiene accesso a este
     producto»). Se busca su acceso para poder sacarlo después. Si buscarlo falla, igual lo tiene: no es un error (02/12). */
  if (r.status === 422 || r.json?.code === "DUPLICATE_ERROR") {
    const accesoId = (await accesoWisbooConocido(db, usuarioId, productoId)) ?? (await accesoWisbooExistente(usuarioId, productoId).catch(() => null));
    return { accesoId, yaLoTenia: true };
  }
  if (r.status === 404) throw new ErrorAcceso("Wisboo no encuentra ese curso.");
  console.error("[wisboo] no dio el acceso", r.status, JSON.stringify({ code: r.json?.code, message: r.json?.message, details: r.json?.details }));
  throw new ErrorAcceso(`Wisboo no dio el acceso (contestó ${r.status}${motivoWisboo(r.json)}).`);
}

export async function linkMagicoWisboo(usuarioId: string): Promise<{ link: string; vence: string | null } | null> {
  if (!hayWisboo()) return null;
  try {
    const r = await pedir(`${wisbooBase()}/users/${encodeURIComponent(usuarioId)}/magic_links`, { method: "POST", headers: wisbooCabeza() });
    return typeof r.json?.link === "string" ? { link: r.json.link, vence: typeof r.json.expires_at === "string" ? r.json.expires_at : null } : null;
  } catch { return null; }
}

/* ---------- Telegram ---------- */

export const hayTelegram = () => Boolean(process.env.TELEGRAM_BOT_TOKEN);

type RespuestaTelegram = { ok: boolean; result?: unknown; description?: string; parameters?: { migrate_to_chat_id?: number } };

export async function telegram(metodo: string, cuerpo: Record<string, unknown> = {}): Promise<RespuestaTelegram> {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${metodo}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
    cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
  });
  const j = (await r.json().catch(() => ({ ok: false, description: `Telegram contestó ${r.status}` }))) as RespuestaTelegram;
  return j;
}

/** Sacar a alguien de un supergrupo desde Telegram (no con «Quitar» de la app, que expulsa y desbanea) le deja la entrada PROHIBIDA: queda en
    «Usuarios eliminados» y cualquier link de invitación, aunque esté nuevo, le dice «Este enlace de invitación expiró». Pasó el 01/12, cuando se
    sacó a mano a los alumnos sin identificar y al día siguiente los links de la app les salían vencidos a todos (Lili, 02/12). Si esta cuenta tiene la
    entrada prohibida en este grupo, se la levanta (sin sacarla si está adentro: `only_if_banned`). Devuelve si se la levantó. */
export async function levantarProhibicion(
  chat: string, usuario: number | string,
  tg: (metodo: string, cuerpo?: Record<string, unknown>) => Promise<{ ok: boolean; result?: unknown; description?: string }> = telegram,
): Promise<boolean> {
  const m = await tg("getChatMember", { chat_id: chat, user_id: Number(usuario) }).catch(() => null);
  if (!m?.ok || (m.result as { status?: string } | undefined)?.status !== "kicked") return false;
  const u = await tg("unbanChatMember", { chat_id: chat, user_id: Number(usuario), only_if_banned: true });
  if (!u.ok) throw new ErrorAcceso(`Telegram no le levantó la prohibición de entrar: ${u.description ?? "sin motivo"}.`);
  return true;
}

/** Levanta la prohibición de entrar a las cuentas de Telegram de un alumno en un grupo. Devuelve si se la levantó a alguna. Si Telegram no
    contesta, se anota y se sigue: el link se da igual. */
async function destrabarEnElGrupo(chat: string, cuentas: readonly { id: string }[]): Promise<boolean> {
  let alguna = false;
  for (const cuenta of cuentas) {
    try { if (await levantarProhibicion(chat, cuenta.id)) alguna = true; }
    catch (e) { console.error("[accesos] no se levantó la prohibición", chat, cuenta.id, e instanceof Error ? e.message : String(e)); }
  }
  return alguna;
}

type LlamarTelegramA = (metodo: string, cuerpo?: Record<string, unknown>) => Promise<{ ok: boolean; result?: unknown; description?: string }>;
const ADENTRO = new Set(["member", "restricted", "administrator", "creator"]);

export type ResultadoLinksAlDia = {
  /** Grupos donde se le dio un link nuevo y por qué (el anterior venció, no tenía, o había salido del grupo). */
  renovados: { recurso: string; motivo: "salio" | "vencido" | "sin-link" }[];
  /** Grupos donde se le levantó la prohibición de entrar (lo habían sacado a mano). */
  desbloqueados: string[];
  /** Los links de Telegram que hoy le sirven, para pasárselos. */
  links: { recurso: string; nombre: string; url: string }[];
};

/** Un link de un solo uso que dura 30 días, con el nombre del alumno (se ve en Telegram, en «Links de invitación»). */
async function crearLinkDeTelegram(tg: LlamarTelegramA, chat: string, nombre: string): Promise<string> {
  const r = await tg("createChatInviteLink", {
    chat_id: chat, name: nombreDeLink(nombre), member_limit: 1,
    expire_date: Math.floor(Date.now() / 1000) + DIAS_DEL_LINK_DE_TELEGRAM * 24 * 3600,
  });
  const link = (r.result as { invite_link?: string } | undefined)?.invite_link;
  if (!r.ok || !link) throw new ErrorAcceso(`Telegram no dio el link: ${r.description ?? "sin motivo"}. ¿El bot es administrador del grupo con permiso para invitar?`);
  return link;
}

/** Deja los links de Telegram de un alumno en condiciones de usarse, ANTES de mostrárselos o copiarlos (Lili, 07/12: Ramiro y David).
    Por cada grupo que la app le dio:
    - si alguna de sus cuentas ya está adentro, queda «entró» (y no se le da link);
    - si el link venció (dura 30 días) o no tiene, o había entrado y ya no está (el link de un uso quedó gastado), se le da uno nuevo y se
      anula el anterior;
    - si lo habían sacado a mano (entrada prohibida), se le levanta la prohibición: si no, Telegram le dice «expiró» a cualquier link.
    No decide si le corresponde volver: lo llama quien le está dando el acceso (la ficha, su página de bienvenida, el bot cuando se identifica).
    Quien está de baja no pasa por acá (ver telegram-identidades-servidor → linksAlDiaSiCorresponde). Si Telegram falla en un grupo, ese queda
    como estaba y se sigue con los otros. */
export async function linksDeTelegramAlDia(
  db: SupabaseClient, alumnoId: string,
  o: { tg?: LlamarTelegramA; ahora?: Date; nombre?: string; cuentas?: readonly string[]; soloRecursos?: readonly string[] } = {},
): Promise<ResultadoLinksAlDia> {
  const tg = o.tg ?? telegram;
  const ahora = o.ahora ?? new Date();
  const cuando = ahora.toISOString();
  const salida: ResultadoLinksAlDia = { renovados: [], desbloqueados: [], links: [] };
  const filas = ((await db.from("accesos_alumno").select("*").eq("alumnoId", alumnoId).eq("plataforma", "telegram")).data ?? []) as Acceso[];
  const vigentes = filas.filter((x) => (x.estado === "dado" || x.estado === "entro") && (!o.soloRecursos || o.soloRecursos.includes(x.recurso)));
  if (!vigentes.length) return salida;

  const personas = ((await db.from("telegram_personas").select("id").eq("alumnoId", alumnoId)).data ?? []) as { id: string }[];
  const cuentas = [...new Set([
    ...personas.map((p) => String(p.id)), ...(o.cuentas ?? []).map(String),
    ...vigentes.map((x) => x.externo?.telegramUserId).filter((v) => typeof v === "number" || typeof v === "string").map(String),
  ])].filter(Boolean);
  let nombre = o.nombre;
  if (!nombre) nombre = ((await db.from("alumnos").select("nombre").eq("id", alumnoId).maybeSingle()).data as { nombre?: string } | null)?.nombre ?? "";

  for (const fila of vigentes) {
    const externo = { ...(fila.externo ?? {}) } as Record<string, unknown>;
    /* Dónde está cada cuenta suya en este grupo. null: Telegram no contestó. */
    const estados: { cuenta: string; estado: string | null }[] = [];
    for (const cuenta of cuentas) {
      const r = await tg("getChatMember", { chat_id: fila.recurso, user_id: Number(cuenta) }).catch(() => null);
      estados.push({ cuenta, estado: r?.ok ? ((r.result as { status?: string } | undefined)?.status ?? null) : null });
    }
    const adentro = estados.find((e) => e.estado && ADENTRO.has(e.estado));
    if (adentro) {
      if (fila.estado !== "entro" || externo.salioEn) {
        delete externo.salioEn;
        await db.from("accesos_alumno").update({
          estado: "entro", externo: { ...externo, telegramUserId: Number(adentro.cuenta), revisadoEn: cuando }, error: null, actualizadoEn: cuando,
        }).eq("id", fila.id);
      }
      continue;
    }
    /* «Está afuera» sólo si Telegram contestó por TODAS sus cuentas: si no se sabe, no se le toca un acceso que anda. */
    const afuera = estados.length > 0 && estados.every((e) => e.estado === "left" || e.estado === "kicked");
    let motivo = necesitaLinkNuevo(fila, ahora);
    if (fila.estado === "entro") motivo = afuera ? "salio" : null;

    let desbloqueado = false;
    if (motivo || fila.estado === "dado") {
      for (const e of estados) {
        if (e.estado !== "kicked") continue;
        try { if (await levantarProhibicion(fila.recurso, e.cuenta, tg)) desbloqueado = true; }
        catch (err) { console.error("[accesos] no se levantó la prohibición", fila.recurso, e.cuenta, err instanceof Error ? err.message : String(err)); }
      }
    }
    if (desbloqueado) { salida.desbloqueados.push(fila.recurso); externo.desbloqueadoEn = cuando; }

    if (!motivo) {
      if (desbloqueado) await db.from("accesos_alumno").update({ externo, actualizadoEn: cuando }).eq("id", fila.id);
      if (fila.estado === "dado" && typeof externo.link === "string") salida.links.push({ recurso: fila.recurso, nombre: fila.recursoNombre, url: externo.link });
      continue;
    }
    try {
      const anterior = typeof externo.link === "string" ? externo.link : null;
      const link = await crearLinkDeTelegram(tg, fila.recurso, nombre || "Alumno");
      /* El anterior se anula: si quedó en un mail viejo y todavía andaba, que no lo use otro. */
      if (anterior) await tg("revokeChatInviteLink", { chat_id: fila.recurso, invite_link: anterior }).catch(() => null);
      delete externo.salioEn;
      const nuevo = { ...externo, link, linkCreadoEn: cuando, renovadoEn: cuando, renovadoPor: motivo };
      await db.from("accesos_alumno").update({ estado: "dado", externo: nuevo, error: null, actualizadoEn: cuando }).eq("id", fila.id);
      salida.renovados.push({ recurso: fila.recurso, motivo });
      salida.links.push({ recurso: fila.recurso, nombre: fila.recursoNombre, url: link });
    } catch (err) {
      console.error("[accesos] no se renovó el link", fila.recurso, err instanceof Error ? err.message : String(err));
      if (desbloqueado) await db.from("accesos_alumno").update({ externo, actualizadoEn: cuando }).eq("id", fila.id);
    }
  }
  return salida;
}

export type ChatTelegram = { id: number | string; title?: string; type?: string };
export type MiembroTelegram = {
  status?: string; user?: { id: number; username?: string; first_name?: string; is_bot?: boolean };
  can_invite_users?: boolean; can_restrict_members?: boolean;
};

/** Quien escribe /vincular es administrador del grupo (o un admin anónimo, que escribe como el grupo). Lili (23/10): los
    alumnos vieron su «/vincular» en el historial, lo copiaron y el bot les contestaba a todos. */
export async function esAdministradorDelGrupo(
  m: { chat: ChatTelegram; from?: { id: number }; sender_chat?: { id: number | string } },
  consultar: (metodo: string, cuerpo: Record<string, unknown>) => Promise<RespuestaTelegram> = telegram,
): Promise<boolean> {
  if (m.chat.type === "private") return false;
  if (m.sender_chat && String(m.sender_chat.id) === String(m.chat.id)) return true;
  if (!m.from?.id) return false;
  const r = await consultar("getChatMember", { chat_id: m.chat.id, user_id: m.from.id }).catch(() => null);
  const estado = (r?.result as { status?: string } | undefined)?.status;
  return Boolean(r?.ok) && (estado === "creator" || estado === "administrator");
}

/* Así contesta Telegram cuando el bot ya no está en el grupo o el grupo no existe más: se saca de la lista. */
const SIN_GRUPO = /chat not found|bot was kicked|bot is not a member|group chat was deactivated/i;

let idDelBot: number | null = null;
async function botId(): Promise<number | null> {
  if (idDelBot) return idDelBot;
  idDelBot = ((await telegram("getMe")).result as { id?: number } | undefined)?.id ?? null;
  return idDelBot;
}

/** Anota (o pone al día) un grupo donde está el bot, con sus permisos, para elegirlo en el programa. */
export async function anotarGrupoDeTelegram(db: SupabaseClient, chat: ChatTelegram, bot?: MiembroTelegram): Promise<"anotado" | "borrado" | "mudado" | "no es grupo" | "sin respuesta"> {
  if (chat.type !== "group" && chat.type !== "supergroup" && chat.type !== "channel") return "no es grupo";
  let m = bot;
  if (!m) {
    const id = await botId();
    if (!id) return "sin respuesta";
    const r = await telegram("getChatMember", { chat_id: chat.id, user_id: id });
    const nuevo = r.parameters?.migrate_to_chat_id;
    if (!r.ok && nuevo) {
      await mudarGrupoDeTelegram(db, String(chat.id), String(nuevo));
      await anotarGrupoDeTelegram(db, { id: nuevo, title: chat.title, type: "supergroup" });
      return "mudado";
    }
    if (!r.ok) {
      if (!SIN_GRUPO.test(r.description ?? "")) return "sin respuesta";
      await db.from("telegram_grupos").delete().eq("chatId", String(chat.id));
      return "borrado";
    }
    m = r.result as MiembroTelegram;
  }
  if (m?.status === "left" || m?.status === "kicked") {
    await db.from("telegram_grupos").delete().eq("chatId", String(chat.id));
    return "borrado";
  }
  const admin = m?.status === "administrator" || m?.status === "creator";
  await db.from("telegram_grupos").upsert({
    chatId: String(chat.id), titulo: chat.title ?? "", tipo: chat.type ?? "",
    botEsAdmin: admin, puedeInvitar: m?.status === "creator" || Boolean(admin && m?.can_invite_users),
    puedeExpulsar: m?.status === "creator" || Boolean(admin && m?.can_restrict_members), vistoEn: new Date().toISOString(),
  }, { onConflict: "chatId" });
  return "anotado";
}

/** Un grupo común que pasa a supergrupo cambia de id (Telegram lo hace solo, por ejemplo al hacer admin al bot):
    el id nuevo reemplaza al viejo en los programas y en los accesos ya dados, y el viejo sale de la lista. */
export async function mudarGrupoDeTelegram(db: SupabaseClient, viejo: string, nuevo: string): Promise<void> {
  if (viejo === nuevo) return;
  await db.from("telegram_grupos").delete().eq("chatId", viejo);
  await db.from("accesos_alumno").update({ recurso: nuevo, actualizadoEn: new Date().toISOString() })
    .eq("plataforma", "telegram").eq("recurso", viejo);
  const aj = await db.from("ajustes").select("programas").eq("id", 1).maybeSingle();
  const cambiados = cambiarGrupoEnProgramas(aj.data?.programas, viejo, nuevo);
  if (cambiados) await db.from("ajustes").update({ programas: cambiados }).eq("id", 1);
}

/** La pasada de cada hora: cada grupo anotado se vuelve a mirar (nombre, permisos, si pasó a supergrupo, si
    sacaron al bot). Devuelve un resumen para la respuesta del cron. */
export async function revisarGruposDeTelegram(db: SupabaseClient): Promise<string> {
  if (!hayTelegram()) return "sin bot";
  const r = await db.from("telegram_grupos").select('"chatId", titulo, tipo');
  if (r.error) return `no se pudo leer: ${r.error.message}`;
  const cuenta = new Map<string, number>();
  for (const g of (r.data ?? []) as { chatId: string; titulo: string; tipo: string }[]) {
    const c = await telegram("getChat", { chat_id: g.chatId });
    const chat: ChatTelegram = c.ok ? (c.result as ChatTelegram) : { id: g.chatId, title: g.titulo, type: g.tipo };
    const asi = await anotarGrupoDeTelegram(db, chat);
    cuenta.set(asi, (cuenta.get(asi) ?? 0) + 1);
  }
  return [...cuenta].map(([k, n]) => `${n} ${k}`).join(", ") || "sin grupos";
}

/* Telegram pide un nombre de link de hasta 32 caracteres. */
const nombreDeLink = (nombre: string) => nombre.trim().slice(0, 32) || "Alumno";

/* ---------- Zoom ---------- */

type RegistranteZoom = { id: string; email: string; joinUrl: string | null; estado: string };

/** La inscripción de una persona en la lista de Zoom: por su id si se sabe, si no por su mail. */
export function buscarRegistrante(lista: unknown, email: string, id: string | null): Omit<RegistranteZoom, "estado"> | null {
  const filas = Array.isArray(lista) ? (lista as Record<string, unknown>[]) : [];
  const mail = email.trim().toLowerCase();
  const x = filas.find((r) => (id && r.id === id) || (typeof r.email === "string" && r.email.trim().toLowerCase() === mail));
  return x && typeof x.id === "string" ? { id: x.id, email: String(x.email ?? ""), joinUrl: typeof x.join_url === "string" ? x.join_url : null } : null;
}

/** Su inscripción en una lista de Zoom (approved, denied o pending), recorriendo las páginas. */
async function buscarEnZoom(token: string, reunion: string, estado: string, email: string, id: string | null): Promise<Omit<RegistranteZoom, "estado"> | null> {
  let pagina = "";
  for (let vuelta = 0; vuelta < 20; vuelta++) {
    const r = await pedir(`https://api.zoom.us/v2/meetings/${encodeURIComponent(reunion)}/registrants?status=${estado}&page_size=300${pagina ? `&next_page_token=${encodeURIComponent(pagina)}` : ""}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (r.status >= 400) return null;
    const x = buscarRegistrante(r.json?.registrants, email, id);
    if (x) return x;
    pagina = typeof r.json?.next_page_token === "string" ? r.json.next_page_token : "";
    if (!pagina) return null;
  }
  return null;
}

/** Busca su inscripción (aprobada, rechazada o pendiente) y, si no está aprobada, la vuelve a aprobar. Su link personal
    sólo viene en la lista de aprobados: después de aprobarla se lo busca ahí. null: no estaba. */
async function reactivarEnZoom(token: string, reunion: string, email: string, id: string | null): Promise<RegistranteZoom | null> {
  for (const estado of ["approved", "denied", "pending"]) {
    const x = await buscarEnZoom(token, reunion, estado, email, id);
    if (!x) continue;
    if (estado === "approved") return { ...x, estado };
    const ok = await fetch(`https://api.zoom.us/v2/meetings/${encodeURIComponent(reunion)}/registrants/status`, {
      method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve", registrants: [{ id: x.id, email: x.email }] }), cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
    });
    if (!ok.ok) return null;
    const aprobado = await buscarEnZoom(token, reunion, "approved", email, x.id).catch(() => null);
    return { ...x, joinUrl: aprobado?.joinUrl ?? x.joinUrl, estado: "approved" };
  }
  return null;
}

/** El nombre de una reunión de Zoom («Simulacros y Taller Tema Nuevo - ZOOM»), o null si no se pudo leer. */
async function temaDeReunion(token: string, reunion: string): Promise<string | null> {
  const r = await pedir(`https://api.zoom.us/v2/meetings/${encodeURIComponent(reunion)}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  return r && typeof r.json?.topic === "string" && r.json.topic.trim() ? r.json.topic.trim() : null;
}

/** Por qué Zoom no inscribió a alguien, en castellano. 429 es su límite diario: no deja inscribir (ni volver a inscribir)
    muchas veces por día a la misma persona en la misma reunión. */
export function motivoZoom(status: number, json: Record<string, unknown> | null): string {
  if (status === 429) return "Zoom no deja inscribir otra vez a la misma persona en esta reunión hoy (es su límite por día). Reintentá mañana.";
  if (status === 404) return "Zoom no encuentra la reunión: ¿la borraron? Revisá el programa en Ajustes.";
  const msj = typeof json?.message === "string" ? json.message : "";
  if (/registration/i.test(msj)) return "La reunión no tiene la inscripción activada en Zoom: activale «Registro».";
  return `Zoom no lo inscribió (contestó ${status}${msj ? `: ${msj}` : ""}).`;
}

export const hayZoom = () => Boolean(process.env.ZOOM_ACCOUNT_ID && process.env.ZOOM_CLIENT_ID && process.env.ZOOM_CLIENT_SECRET);

async function tokenZoom(): Promise<string> {
  const basico = Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString("base64");
  const r = await pedir(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(process.env.ZOOM_ACCOUNT_ID ?? "")}`, {
    method: "POST", headers: { Authorization: `Basic ${basico}` },
  });
  const t = r.json?.access_token;
  if (typeof t !== "string" || !t) throw new ErrorAcceso("Zoom no acepta las credenciales de la app.");
  return t;
}

/* ---------- Dar ---------- */

export interface ResultadoAccesos {
  dados: number; fallaron: number; yaEstaban: number;
  /* Los que ya tenía con corte y se le sumó tiempo (programas de extensión). */
  extendidos: number;
  /* Grupos de Telegram donde tenía la entrada prohibida (lo sacaron a mano) y se le levantó para que el link le ande. */
  desbloqueados: number;
  accesos: Acceso[];
  /* Los links de Telegram y el de Wisboo, para mandarle al alumno. */
  links: { plataforma: Plataforma; nombre: string; url: string }[];
}

/** Da los accesos del programa. `nombres` traduce ids a nombres legibles (grupos y reuniones). */
export async function darAccesos(db: SupabaseClient, a: {
  alumnoId: string; persona: Persona; programa: Programa; contratoId?: string | null;
  origen: "automatico" | "manual"; quien: string;
  /* Sólo algunos (un reintento puntual). Sin esto, todos los del programa. */
  solo?: { plataforma: Plataforma; recurso: string }[];
  /* Cuándo arranca el servicio (el del contrato): si es después de hoy, los cortes automáticos cuentan desde ahí. */
  desde?: string | null;
}): Promise<ResultadoAccesos> {
  const ahora = new Date().toISOString();
  /* Lo que se corta solo cuenta los meses desde que se da, o desde el inicio del servicio si todavía no empezó. */
  const empieza = a.desde && !Number.isNaN(new Date(a.desde).getTime()) && a.desde > ahora ? a.desde : ahora;
  const corteDe = (pl: Plataforma, rec: string): string | null => {
    const meses = mesesDeCorte(a.programa, pl, rec);
    return meses ? sumarMeses(empieza, meses) : null;
  };
  /* El mail con el que se le abren Zoom y Wisboo es con el que va a entrar: queda entre sus «Otros mails» (si no, su asistencia a las clases y su
     cuenta de Wisboo no se le reconocían cuando renovaba con otro mail; Liliana, 10/12 y 15/12), junto con el de su lead y el de su contrato. */
  await sumarMailsAlAlumno(db, a.alumnoId, [a.persona.email], a.quien).catch((e) => console.error("[accesos] no se anotó el mail", e instanceof Error ? e.message : String(e)));
  await completarMailsDeAlumnos(db, "Automático (al darle los accesos)", [a.alumnoId]).catch((e) => console.error("[accesos] no se completaron los mails", e instanceof Error ? e.message : String(e)));
  const previos = await accesosDe(db, a.alumnoId);
  const previo = (pl: Plataforma, rec: string) => previos.find((x) => x.plataforma === pl && x.recurso === rec);
  const quiere = (pl: Plataforma, rec: string) => !a.solo || a.solo.some((s) => s.plataforma === pl && s.recurso === rec);
  const salida: ResultadoAccesos = { dados: 0, fallaron: 0, yaEstaban: 0, extendidos: 0, desbloqueados: 0, accesos: [], links: [] };
  const grupos = await nombresDeGrupos(db);

  const anotar = async (x: Omit<Acceso, "id" | "alumnoId" | "contratoId" | "programa" | "origen" | "quien">) => {
    const fila: Acceso = {
      id: idDeAcceso(a.alumnoId, x.plataforma, x.recurso), alumnoId: a.alumnoId, contratoId: a.contratoId ?? null,
      programa: a.programa.id, origen: a.origen, quien: a.quien, ...x,
      venceEn: x.estado === "dado" ? corteDe(x.plataforma, x.recurso) : null,
    };
    await db.from("accesos_alumno").upsert({ ...fila, actualizadoEn: new Date().toISOString() }, { onConflict: "id" });
    salida.accesos.push(fila);
    if (x.estado === "fallo") salida.fallaron++;
    else salida.dados++;
  };

  /* Lo que ya tenía (de un programa con corte, como el MID) y este programa da SIN corte: se le levanta. Si no, quien pasa del MID al
     programa completo perdería al mes la mentoría que acaba de pagar. Si este programa también lo corta, se deja el corte que ya tenía. */
  const sinCorte = async (ya: Acceso, pl: Plataforma) => {
    if (!ya.venceEn || mesesDeCorte(a.programa, pl, ya.recurso) !== null) return;
    await db.from("accesos_alumno").update({ venceEn: null, actualizadoEn: new Date().toISOString() }).eq("id", ya.id);
  };

  /* Lo que ya tenía de un downsell y este programa (el completo) también da pasa a ser de este programa (lanzamiento interno, 20/11: los de
     Downsell pasan a Hackear AI). Así la ficha muestra todo como de Hackear AI y lo que se haga con los accesos de un downsell (el tope de
     quien pasó a Downsell por falta de pago, un corte del contenido) no le toca lo que ahora es del programa. */
  /* Lo mismo con lo que tenía de un programa que este incluye (renovó de Hackear AI a Principals, 24/11): pasa a ser de Principals. */
  const pasaAlPrograma = async (ya: Acceso) => {
    if (ya.programa === a.programa.id) return;
    const deUnDownsell = esProgramaDownsell(ya.programa) && !esProgramaDownsell(a.programa.id);
    if (!deUnDownsell && !(a.programa.incluye ?? []).includes(ya.programa)) return;
    await db.from("accesos_alumno").update({ programa: a.programa.id, actualizadoEn: new Date().toISOString() }).eq("id", ya.id);
    ya.programa = a.programa.id;
  };

  /* Un programa de extensión (el MID con 2 meses más): lo que ya tiene vigente CON corte no se vuelve a dar, se le suma el tiempo al corte que
     tiene (o desde hoy / el inicio, si ya venció). Una vez por contrato: «Dar los accesos» dos veces no suma dos veces. Sin contrato (a mano
     desde la ficha) no suma nada. Lo que no tiene corte (el programa completo) ya lo tiene para siempre. */
  const extiende = async (ya: Acceso, pl: Plataforma): Promise<void> => {
    if (!a.programa.sumaTiempo || !a.contratoId || !ya.venceEn) return;
    const meses = mesesDeCorte(a.programa, pl, ya.recurso);
    if (!meses) return;
    const hechos = Array.isArray(ya.externo.extendidoPor) ? (ya.externo.extendidoPor as unknown[]).filter((x): x is string => typeof x === "string") : [];
    if (hechos.includes(a.contratoId)) return;
    const base = new Date(ya.venceEn).getTime() > new Date(empieza).getTime() ? ya.venceEn : empieza;
    const venceEn = sumarMeses(base, meses);
    await db.from("accesos_alumno").update({ venceEn, externo: { ...ya.externo, extendidoPor: [...hechos, a.contratoId] }, actualizadoEn: new Date().toISOString() }).eq("id", ya.id);
    ya.venceEn = venceEn;
    salida.extendidos++;
  };

  /* Wisboo: un usuario, un acceso por curso. */
  const cursos = a.programa.wisboo.filter((p) => quiere("wisboo", p));
  if (cursos.length) {
    let usuarioId: string | null = null;
    let errorUsuario: string | null = null;
    let conocido = false;
    if (!hayWisboo()) errorUsuario = "Falta la clave de Wisboo en Vercel.";
    else {
      /* La cuenta que ya se le conoce va primero: buscarla en Wisboo es recorrer más de mil cuentas, y eso era lo que no llegaba a tiempo (02/12). */
      usuarioId = await usuarioWisbooConocido(db, a.alumnoId, a.persona.email);
      if (!usuarioId) { try { usuarioId = await usuarioWisboo(a.persona); } catch (e) { errorUsuario = textoDeFallo("Wisboo", e); } }
      else conocido = true;
    }
    for (const producto of cursos) {
      const nombre = PRODUCTOS_WISBOO.find((p) => p.id === producto)?.nombre ?? producto;
      const ya = previo("wisboo", producto);
      if (ya && (ya.estado === "dado" || ya.estado === "entro")) { salida.yaEstaban++; salida.accesos.push(ya); await sinCorte(ya, "wisboo"); await extiende(ya, "wisboo"); await pasaAlPrograma(ya); continue; }
      if (!usuarioId) { await anotar({ plataforma: "wisboo", recurso: producto, recursoNombre: nombre, estado: "fallo", externo: {}, error: errorUsuario, dadoEn: null, quitadoEn: null }); continue; }
      try {
        let r: { accesoId: string | null; yaLoTenia: boolean };
        try { r = await darCursoWisboo(usuarioId, producto, db); }
        catch (e) {
          /* La cuenta conocida ya no sirve (la borraron a mano en Wisboo): se la busca de nuevo, una vez. */
          if (!conocido || !(e instanceof ErrorAcceso)) throw e;
          conocido = false;
          usuarioId = await usuarioWisboo(a.persona);
          r = await darCursoWisboo(usuarioId, producto, db);
        }
        await anotar({
          plataforma: "wisboo", recurso: producto, recursoNombre: nombre, estado: "dado",
          externo: { usuarioId, accesoId: r.accesoId, yaLoTenia: r.yaLoTenia }, error: null, dadoEn: ahora, quitadoEn: null,
        });
      } catch (e) {
        await anotar({ plataforma: "wisboo", recurso: producto, recursoNombre: nombre, estado: "fallo", externo: { usuarioId }, error: textoDeFallo("Wisboo", e), dadoEn: null, quitadoEn: null });
      }
    }
    if (usuarioId) {
      const magico = await linkMagicoWisboo(usuarioId);
      if (magico) salida.links.push({ plataforma: "wisboo", nombre: "Wisboo (entrar a los cursos)", url: magico.link });
    }
  }

  /* Telegram: un link de un solo uso por grupo. Si ya se sabe quién es en Telegram (identificado) y ya está en el grupo, se anota que
     está adentro y no se le manda un link que nunca va a usar: pasa con quien renueva (de Hackear AI a Principals, 24/11). */
  const chats = a.programa.telegram.filter((c) => quiere("telegram", c));
  const cuentas = chats.length && hayTelegram() ? await cuentasConUsuario(db, a.alumnoId) : [];
  const yaEstaEn = async (chat: string): Promise<{ id: string; usuario: string | null } | null> => {
    for (const cuenta of cuentas) {
      const r = await telegram("getChatMember", { chat_id: chat, user_id: Number(cuenta.id) }).catch(() => null);
      const estado = (r?.result as { status?: string } | undefined)?.status;
      if (r?.ok && (estado === "member" || estado === "restricted" || estado === "administrator" || estado === "creator")) return cuenta;
    }
    return null;
  };
  /* Lo que ya tenía: antes de volver a pasarle un link, que le sirva (Lili, 07/12): si se venció, si lo había usado y ya no está en el grupo, o si
     lo sacaron a mano, se le da uno nuevo o se le levanta la prohibición. Sin esto se le volvía a pasar el mismo link y Telegram le decía «expiró». */
  const yaTenia = chats.filter((c) => { const ya = previo("telegram", c); return ya && (ya.estado === "dado" || ya.estado === "entro"); });
  const alDia = yaTenia.length && hayTelegram()
    ? await linksDeTelegramAlDia(db, a.alumnoId, { nombre: a.persona.nombre, soloRecursos: yaTenia }).catch((e) => {
      console.error("[accesos] no se pusieron al día los links", a.alumnoId, e instanceof Error ? e.message : String(e));
      return null;
    })
    : null;
  if (alDia) {
    salida.desbloqueados += alDia.desbloqueados.length;
    for (const x of await accesosDe(db, a.alumnoId)) {
      const i = previos.findIndex((p) => p.id === x.id);
      if (i >= 0) previos[i] = x;
    }
  }
  for (const chat of chats) {
    const nombre = grupos.get(chat) ?? chat;
    const ya = previo("telegram", chat);
    if (ya && (ya.estado === "dado" || ya.estado === "entro")) {
      salida.yaEstaban++; salida.accesos.push(ya);
      await sinCorte(ya, "telegram");
      await extiende(ya, "telegram");
      await pasaAlPrograma(ya);
      const link = typeof ya.externo.link === "string" ? ya.externo.link : null;
      if (link && ya.estado === "dado") salida.links.push({ plataforma: "telegram", nombre, url: link });
      continue;
    }
    if (!hayTelegram()) { await anotar({ plataforma: "telegram", recurso: chat, recursoNombre: nombre, estado: "fallo", externo: {}, error: "Falta el token del bot de Telegram en Vercel.", dadoEn: null, quitadoEn: null }); continue; }
    const adentro = await yaEstaEn(chat);
    if (adentro) {
      await anotar({
        plataforma: "telegram", recurso: chat, recursoNombre: nombre, estado: "entro",
        externo: { telegramUserId: Number(adentro.id), ...(adentro.usuario ? { telegramUsuario: adentro.usuario } : {}), yaEstaba: true },
        error: null, dadoEn: ahora, quitadoEn: null,
      });
      /* Que «Cuenta de Telegram» cuente también este grupo (decía «está en 1 grupo» con 4 en verde). */
      await verEnElGrupo(db, adentro.id, chat, ahora);
      continue;
    }
    /* Lo sacaron a mano del grupo (tiene la entrada prohibida): sin esto, el link nuevo le dice «expiró». */
    const desbloqueado = await destrabarEnElGrupo(chat, cuentas);
    if (desbloqueado) salida.desbloqueados++;
    try {
      const r = await telegram("createChatInviteLink", {
        chat_id: chat, name: nombreDeLink(a.persona.nombre), member_limit: 1,
        expire_date: Math.floor(Date.now() / 1000) + 30 * 24 * 3600,
      });
      const link = (r.result as { invite_link?: string } | undefined)?.invite_link;
      if (!r.ok || !link) throw new ErrorAcceso(`Telegram no dio el link: ${r.description ?? "sin motivo"}. ¿El bot es administrador del grupo con permiso para invitar?`);
      await anotar({ plataforma: "telegram", recurso: chat, recursoNombre: nombre, estado: "dado", externo: { link, ...(desbloqueado ? { desbloqueadoEn: ahora } : {}) }, error: null, dadoEn: ahora, quitadoEn: null });
      salida.links.push({ plataforma: "telegram", nombre, url: link });
    } catch (e) {
      await anotar({ plataforma: "telegram", recurso: chat, recursoNombre: nombre, estado: "fallo", externo: {}, error: textoDeFallo("Telegram", e), dadoEn: null, quitadoEn: null });
    }
  }

  /* Zoom: una inscripción por reunión. */
  const reuniones = a.programa.zoom.filter((m) => quiere("zoom", m));
  if (reuniones.length) {
    let token: string | null = null;
    let errorToken: string | null = hayZoom() ? null : "Falta conectar Zoom (la app Server-to-Server OAuth).";
    if (!errorToken) { try { token = await tokenZoom(); } catch (e) { errorToken = textoDeFallo("Zoom", e); } }
    const { first_name, last_name } = partirNombre(a.persona.nombre);
    for (const reunion of reuniones) {
      const ya = previo("zoom", reunion);
      if (ya && (ya.estado === "dado" || ya.estado === "entro")) {
        salida.yaEstaban++; salida.accesos.push(ya);
        await sinCorte(ya, "zoom");
        await extiende(ya, "zoom");
        await pasaAlPrograma(ya);
        let joinUrl = typeof ya.externo.joinUrl === "string" ? ya.externo.joinUrl : null;
        /* Dado pero sin su link (se perdió en una reactivación): se lo busca en la lista de aprobados. */
        if (!joinUrl && token) {
          const x = await buscarEnZoom(token, reunion, "approved", a.persona.email, typeof ya.externo.registranteId === "string" ? ya.externo.registranteId : null).catch(() => null);
          if (x?.joinUrl) {
            joinUrl = x.joinUrl;
            await db.from("accesos_alumno").update({ externo: { ...ya.externo, registranteId: x.id, joinUrl }, actualizadoEn: new Date().toISOString() }).eq("id", ya.id);
          }
        }
        if (joinUrl) salida.links.push({ plataforma: "zoom", nombre: ya.recursoNombre, url: joinUrl });
        continue;
      }
      /* Si falla, la fila conserva el nombre de la reunión y la inscripción que ya tenía (para reactivarla después). */
      /* Una fila que falló antes de saber el nombre guardó el número: ese no cuenta como nombre. */
      const conNombre = Boolean(ya?.recursoNombre && ya.recursoNombre !== reunion);
      const nombreReunion = conNombre ? ya!.recursoNombre : reunion;
      const externoPrevio = ya?.externo ?? {};
      if (!token) { await anotar({ plataforma: "zoom", recurso: reunion, recursoNombre: nombreReunion, estado: "fallo", externo: externoPrevio, error: errorToken, dadoEn: null, quitadoEn: null }); continue; }
      /* Ya estuvo inscripto (se le quitó, o falló): se reactiva su inscripción en vez de crear otra. Zoom deja crear sólo
         3 por día para la misma persona en la misma reunión, y reactivar no cuenta. */
      if (ya) {
        const re = await reactivarEnZoom(token, reunion, a.persona.email, typeof externoPrevio.registranteId === "string" ? externoPrevio.registranteId : null).catch(() => null);
        if (re) {
          const joinUrl = re.joinUrl ?? (typeof externoPrevio.joinUrl === "string" ? externoPrevio.joinUrl : null);
          const tema = conNombre ? nombreReunion : ((await temaDeReunion(token, reunion)) ?? nombreReunion);
          await anotar({ plataforma: "zoom", recurso: reunion, recursoNombre: tema, estado: "dado", externo: { registranteId: re.id, joinUrl }, error: null, dadoEn: ahora, quitadoEn: null });
          if (joinUrl) salida.links.push({ plataforma: "zoom", nombre: tema, url: joinUrl });
          continue;
        }
      }
      try {
        const r = await pedir(`https://api.zoom.us/v2/meetings/${encodeURIComponent(reunion)}/registrants`, {
          method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ email: a.persona.email.trim(), first_name: first_name || a.persona.nombre, last_name: last_name || "-", auto_approve: true }),
        });
        const registrante = r.json?.registrant_id;
        if (typeof registrante !== "string") {
          /* Su mail ya estuvo inscripto (por ejemplo, otra venta de la misma persona a la que se le hizo el
             outboarding): Zoom no deja volver a crearla más de 3 veces por día, pero sí reactivar la que tiene. */
          const re = ya ? null : await reactivarEnZoom(token, reunion, a.persona.email, null).catch(() => null);
          if (re) {
            const tema = (await temaDeReunion(token, reunion)) ?? nombreReunion;
            await anotar({ plataforma: "zoom", recurso: reunion, recursoNombre: tema, estado: "dado", externo: { registranteId: re.id, joinUrl: re.joinUrl }, error: null, dadoEn: ahora, quitadoEn: null });
            if (re.joinUrl) salida.links.push({ plataforma: "zoom", nombre: tema, url: re.joinUrl });
            continue;
          }
          throw new ErrorAcceso(motivoZoom(r.status, r.json));
        }
        const tema = typeof r.json?.topic === "string" ? r.json.topic : reunion;
        await anotar({ plataforma: "zoom", recurso: reunion, recursoNombre: tema, estado: "dado", externo: { registranteId: registrante, joinUrl: r.json?.join_url ?? null }, error: null, dadoEn: ahora, quitadoEn: null });
        if (typeof r.json?.join_url === "string") salida.links.push({ plataforma: "zoom", nombre: tema, url: r.json.join_url });
      } catch (e) {
        /* Sin fila previa, el nombre de la reunión se le pide a Zoom (si no, quedaba el número). */
        const tema = conNombre ? nombreReunion : ((await temaDeReunion(token, reunion).catch(() => null)) ?? nombreReunion);
        await anotar({ plataforma: "zoom", recurso: reunion, recursoNombre: tema, estado: "fallo", externo: externoPrevio, error: textoDeFallo("Zoom", e), dadoEn: null, quitadoEn: null });
      }
    }
  }
  /* Pasó a Downsell por falta de pago (lib/baja-a-downsell.ts): lo que se le dé de un downsell, por el contrato o a mano, no pasa del fin del programa
     que pagó. Va acá para que ningún camino se lo saltee: dar un downsell le levantaría el corte a lo que conservó (`sinCorte`). */
  if (esProgramaDownsell(a.programa.id)) await topeDeLaBaja(db, a.alumnoId);
  await marcarEnLaFicha(db, a.alumnoId);
  return salida;
}

/** Si la venta del alumno pasó a Downsell por falta de pago, lo vigente de un downsell que no se corta, o se corta después del fin, se corta el día
    después del fin (como lo que conservó al pasar). Lo de otro programa que tenga (Hackear Biz) no se toca. */
export async function topeDeLaBaja(db: SupabaseClient, alumnoId: string): Promise<void> {
  try {
    const ventaId = ((await db.from("alumnos").select("ventaId").eq("id", alumnoId).maybeSingle()).data as { ventaId?: string | null } | null)?.ventaId;
    const baja = ventaId ? marcaDeBaja((await db.from("ventas").select("extra").eq("id", ventaId).maybeSingle()).data as { extra: Record<string, unknown> } | null) : null;
    if (!baja) return;
    await db.from("accesos_alumno").update({ venceEn: baja.venceEn, actualizadoEn: new Date().toISOString() })
      .eq("alumnoId", alumnoId).in("estado", ["dado", "entro"]).in("programa", [...PROGRAMAS_DOWNSELL]).or(`venceEn.is.null,venceEn.gt.${baja.venceEn}`);
  } catch (e) { console.error("[accesos] no se le puso el tope del downsell", alumnoId, e instanceof Error ? e.message : String(e)); }
}

/* ---------- Quitar ---------- */

/** Las cuentas de Telegram atadas a un alumno (lib/telegram-identidades-servidor.ts). Si la tabla todavía no existe, ninguna. */
async function cuentasDeTelegramDelAlumno(db: SupabaseClient, alumnoId: string): Promise<string[]> {
  const r = await db.from("telegram_personas").select("id").eq("alumnoId", alumnoId);
  return r.error ? [] : ((r.data ?? []) as { id: string }[]).map((p) => p.id);
}

/** Las cuentas de Telegram atadas a un alumno con su @usuario (para anotar «entró como @…»). */
async function cuentasConUsuario(db: SupabaseClient, alumnoId: string): Promise<{ id: string; usuario: string | null }[]> {
  const r = await db.from("telegram_personas").select("id, usuario").eq("alumnoId", alumnoId);
  return r.error ? [] : ((r.data ?? []) as { id: string; usuario: string | null }[]);
}

/** Está en ese grupo: se suma a los grupos donde se la ve adentro (lo que cuenta «Cuenta de Telegram» en la ficha). Si falla, no importa. */
async function verEnElGrupo(db: SupabaseClient, personaId: string, chatId: string, cuando: string): Promise<void> {
  try {
    const p = (await db.from("telegram_personas").select("grupos").eq("id", personaId).maybeSingle()).data as { grupos?: Record<string, string> | null } | null;
    if (!p || (p.grupos && chatId in p.grupos)) return;
    await db.from("telegram_personas").update({ grupos: { ...(p.grupos ?? {}), [chatId]: cuando } }).eq("id", personaId);
  } catch { /* nada */ }
}

/** Ya no está en ese grupo: sale de los grupos donde se la veía adentro. Es sólo un dato para mostrar: si falla, no importa. */
async function dejarDeVerEnElGrupo(db: SupabaseClient, personaId: string, chatId: string): Promise<void> {
  try {
    const p = (await db.from("telegram_personas").select("grupos").eq("id", personaId).maybeSingle()).data as { grupos?: Record<string, string> } | null;
    if (!p?.grupos || !(chatId in p.grupos)) return;
    const resto = { ...p.grupos };
    delete resto[chatId];
    await db.from("telegram_personas").update({ grupos: resto }).eq("id", personaId);
  } catch { /* nada */ }
}

/** Saca los accesos pedidos (o todos los que tiene). Lo que no se pudo sacar queda como estaba, con el error. */
export async function quitarAccesos(db: SupabaseClient, a: {
  alumnoId: string; ids?: string[]; quien: string;
}): Promise<{ quitados: number; fallaron: number; accesos: Acceso[] }> {
  const todos = await accesosDe(db, a.alumnoId);
  const elegidos = todos.filter((x) => (a.ids ? a.ids.includes(x.id) : true) && x.estado !== "quitado");
  const salida = { quitados: 0, fallaron: 0, accesos: [] as Acceso[] };
  let tokenZ: string | null = null;
  for (const x of elegidos) {
    let error: string | null = null;
    try {
      if (x.plataforma === "wisboo") {
        const accesoId = typeof x.externo.accesoId === "string" ? x.externo.accesoId : null;
        if (x.estado === "fallo" || !accesoId) { /* Nunca se dio: no hay nada que sacar en Wisboo. */ }
        else {
          if (!hayWisboo()) throw new ErrorAcceso("Falta la clave de Wisboo en Vercel.");
          const r = await fetch(`${wisbooBase()}/product_accesses/${encodeURIComponent(accesoId)}`, {
            method: "DELETE", headers: wisbooCabeza(), cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
          });
          if (!r.ok && r.status !== 404) throw new ErrorAcceso(`Wisboo no quitó el acceso (contestó ${r.status}).`);
        }
      } else if (x.plataforma === "telegram") {
        if (!hayTelegram()) throw new ErrorAcceso("Falta el token del bot de Telegram en Vercel.");
        const link = typeof x.externo.link === "string" ? x.externo.link : null;
        const delAcceso = typeof x.externo.telegramUserId === "number" || typeof x.externo.telegramUserId === "string" ? x.externo.telegramUserId : null;
        if (link) await telegram("revokeChatInviteLink", { chat_id: x.recurso, invite_link: link });
        /* Sin el id en el acceso (se dio un link y nadie vio entrar a quien lo usó), las cuentas de Telegram que el equipo o el bot ataron a este alumno. */
        const usuarios: (number | string)[] = delAcceso !== null ? [delAcceso] : await cuentasDeTelegramDelAlumno(db, a.alumnoId);
        for (const usuario of usuarios) {
          /* Expulsar = banear y desbanear: sale del grupo y puede volver con otro link si algún día vuelve. */
          const b = await telegram("banChatMember", { chat_id: x.recurso, user_id: usuario, revoke_messages: false });
          if (!b.ok) throw new ErrorAcceso(`Telegram no lo sacó del grupo: ${b.description ?? "sin motivo"}.`);
          await telegram("unbanChatMember", { chat_id: x.recurso, user_id: usuario, only_if_banned: true });
          await dejarDeVerEnElGrupo(db, String(usuario), x.recurso);
        }
        if (usuarios.length === 0 && x.estado === "entro") {
          throw new ErrorAcceso("No sabemos quién es en Telegram: buscalo en su ficha (Accesos → Telegram → «Buscar en los grupos») o sacalo a mano del grupo.");
        }
      } else if (x.plataforma === "zoom") {
        const registrante = typeof x.externo.registranteId === "string" ? x.externo.registranteId : null;
        if (registrante) {
          if (!hayZoom()) throw new ErrorAcceso("Falta conectar Zoom.");
          tokenZ ??= await tokenZoom();
          const r = await fetch(`https://api.zoom.us/v2/meetings/${encodeURIComponent(x.recurso)}/registrants/status`, {
            method: "PUT", headers: { Authorization: `Bearer ${tokenZ}`, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cancel", registrants: [{ id: registrante }] }), cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
          });
          if (!r.ok) throw new ErrorAcceso(`Zoom no canceló la inscripción (contestó ${r.status}).`);
        }
      }
    } catch (e) { error = textoDeFallo(x.plataforma === "wisboo" ? "Wisboo" : x.plataforma === "telegram" ? "Telegram" : "Zoom", e); }
    const cambio = error
      ? { error, actualizadoEn: new Date().toISOString() }
      : { estado: "quitado" as const, quitadoEn: new Date().toISOString(), error: null, quien: a.quien, actualizadoEn: new Date().toISOString() };
    await db.from("accesos_alumno").update(cambio).eq("id", x.id);
    salida.accesos.push({ ...x, ...cambio } as Acceso);
    if (error) salida.fallaron++; else salida.quitados++;
  }
  await marcarEnLaFicha(db, a.alumnoId);
  return salida;
}

/* ---------- La ficha de Customer Success ---------- */

/** Lo que hizo la app queda también en las marcas de la ficha (las del Airtable de Lili): «Acceso» (Completos, Downsell o
    Sin acceso) y las casillas de Wisboo y Zoom. Así nadie ve «Falta» en un alumno que ya tiene todo. */
export async function marcarEnLaFicha(db: SupabaseClient, alumnoId: string): Promise<void> {
  try { await cambiarFicha(db, alumnoId, marcasDeLaFicha(await accesosDe(db, alumnoId))); }
  catch (e) { console.error("[accesos] no se marcó la ficha", alumnoId, e instanceof Error ? e.message : String(e)); }
}

/** Cambia la ficha de Customer Success del alumno y, si todavía no tenía (un alumno recién vendido), la crea con el mismo id
    que le da la app (seg_<alumno>): el resto de la ficha nace vacío, con los valores por defecto de la tabla. */
export async function cambiarFicha(db: SupabaseClient, alumnoId: string, cambios: Record<string, unknown>): Promise<void> {
  const r = await db.from("seguimiento_alumnos").update(cambios).eq("alumnoId", alumnoId).select("id");
  if (r.error) throw new Error(r.error.message);
  if ((r.data ?? []).length > 0) return;
  const n = await db.from("seguimiento_alumnos").insert({ id: idSeguimiento(alumnoId), alumnoId, ...cambios, actualizadoPor: "Apicanta" });
  if (n.error && !/duplicate key/i.test(n.error.message)) throw new Error(n.error.message);
}

export function marcasDeLaFicha(accesos: Pick<Acceso, "plataforma" | "estado" | "programa">[]): { acceso: string; accesoWibo: boolean; accesoZoom: boolean } {
  const vigentes = accesos.filter((x) => x.estado === "dado" || x.estado === "entro");
  return {
    acceso: vigentes.length === 0 ? "Sin acceso" : vigentes.every((x) => esProgramaDownsell(x.programa)) ? "Downsell" : "Completos",
    accesoWibo: vigentes.some((x) => x.plataforma === "wisboo"),
    accesoZoom: vigentes.some((x) => x.plataforma === "zoom"),
  };
}

/* ---------- Lectura ---------- */

export async function accesosDe(db: SupabaseClient, alumnoId: string): Promise<Acceso[]> {
  const r = await db.from("accesos_alumno").select("*").eq("alumnoId", alumnoId);
  return (r.data ?? []) as Acceso[];
}

async function nombresDeGrupos(db: SupabaseClient): Promise<Map<string, string>> {
  const r = await db.from("telegram_grupos").select('"chatId", titulo');
  return new Map(((r.data ?? []) as { chatId: string; titulo: string }[]).map((g) => [g.chatId, g.titulo || g.chatId]));
}

/* El mensaje para WhatsApp vive en accesos-alumnos.ts (también lo arma la ficha). */
export { mensajeDeBienvenida } from "./accesos-alumnos";
