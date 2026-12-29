/* La base del ERP (Supabase), siempre CON LA SESIÓN DE QUIEN PREGUNTA.

   Julieta no lee la base «como sistema». Para cada persona le pide a Supabase una sesión real
   de esa persona (el mismo mecanismo del link mágico, pero sin mandar ningún mail) y consulta con
   ese token. Así la base le aplica exactamente las mismas reglas que en la app: áreas del tipo
   de cuenta, permisos de más, «sólo lo suyo» de los closers, tareas privadas. Si un closer
   pregunta por finanzas, la base no le devuelve nada, igual que en la pantalla.

   La clave de servicio se usa SÓLO para dos cosas: ver si el mail de Slack tiene cuenta en el ERP
   (usuarios_permitidos) y pedir la sesión. Nunca llega a la IA ni se usa para leer datos. */
import { config } from "./config.mjs";

const URL = () => config.supabaseUrl.replace(/\/$/, "");

function servicio(extra = {}) {
  return { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}`, ...extra };
}

export function hayBase() {
  return Boolean(config.supabaseUrl && config.supabaseServicio && config.supabasePublica);
}

/* ---------- quién es quién ---------- */

const cuentas = new Map(); // mail → { email, nombre, rol } | null, por 10 min
/** La cuenta del ERP de un mail de Slack (o null si no tiene). */
export async function cuentaDe(mail) {
  const m = String(mail ?? "").trim().toLowerCase();
  if (!m) return null;
  const c = cuentas.get(m);
  if (c && Date.now() - c.en < 10 * 60_000) return c.cuenta;
  const alias = config.mailsSlack?.[m]; // por si alguien usa otro mail en Slack que en el ERP
  const buscar = alias ?? m;
  const r = await fetch(`${URL()}/rest/v1/usuarios_permitidos?select=email,nombre,rol&email=ilike.${encodeURIComponent(buscar)}&limit=1`, { headers: servicio() });
  if (!r.ok) throw new Error(`No pude ver las cuentas del ERP (${r.status})`);
  const cuenta = (await r.json())[0] ?? null;
  cuentas.set(m, { cuenta, en: Date.now() });
  return cuenta;
}

/* ---------- la sesión de cada persona ---------- */

const sesiones = new Map(); // email → { access, refresh, vence }

/* De a una y con reintento: con varios escribiendo a la vez al abrir, Supabase contesta 429 (o 403 si un link nuevo pisó al
   anterior) y la persona se quedaba sin su dato (prueba del 29/12). */
let turno = Promise.resolve();
const ESPERAS = [500, 1500, 4000, 8000];
function sesionNueva(email) {
  const mia = turno.then(async () => {
    for (let i = 0; ; i++) {
      try { return await pedirSesion(email); }
      catch (e) { if (i >= ESPERAS.length || ![403, 429, 500, 502, 503, 504].includes(e.estado)) throw e; await new Promise((ok) => setTimeout(ok, ESPERAS[i])); }
    }
  });
  turno = mia.catch(() => {});
  return mia;
}
async function pedirSesion(email) {
  const link = await fetch(`${URL()}/auth/v1/admin/generate_link`, {
    method: "POST", headers: servicio({ "Content-Type": "application/json" }),
    body: JSON.stringify({ type: "magiclink", email }),
  });
  const l = await link.json().catch(() => ({}));
  const hash = l.hashed_token ?? l.properties?.hashed_token;
  if (!link.ok || !hash) throw Object.assign(new Error(`No pude abrir la sesión de ${email} (${link.status})`), { estado: link.status });
  const v = await fetch(`${URL()}/auth/v1/verify`, {
    method: "POST", headers: { apikey: config.supabasePublica, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "magiclink", token_hash: hash }),
  });
  const s = await v.json().catch(() => ({}));
  if (!v.ok || !s.access_token) throw Object.assign(new Error(`No pude abrir la sesión de ${email} (verificación ${v.status})`), { estado: v.status });
  return s;
}

async function refrescar(refresh) {
  const r = await fetch(`${URL()}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST", headers: { apikey: config.supabasePublica, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: refresh }),
  });
  const s = await r.json().catch(() => ({}));
  return r.ok && s.access_token ? s : null;
}

/* Una sola sesión en curso por persona: cada link mágico nuevo anula al anterior, así que si tres consultas en paralelo
   abrían sesión a la vez, dos fallaban con 403. */
const enCurso = new Map();
function tokenDe(email) {
  const e = email.toLowerCase();
  if (!enCurso.has(e)) enCurso.set(e, tokenDeUnaVez(e).finally(() => enCurso.delete(e)));
  return enCurso.get(e);
}
async function tokenDeUnaVez(e) {
  const s = sesiones.get(e);
  if (s && s.vence - Date.now() > 60_000) return s.access;
  let nueva = s?.refresh ? await refrescar(s.refresh) : null;
  if (!nueva) nueva = await sesionNueva(e);
  sesiones.set(e, { access: nueva.access_token, refresh: nueva.refresh_token, vence: Date.now() + (nueva.expires_in ?? 3600) * 1000 });
  return nueva.access_token;
}

/** Un cliente de la API de la base que actúa como esa persona. */
export function comoPersona(email) {
  async function pedir(ruta, { method = "GET", body, prefer, query } = {}) {
    const token = await tokenDe(email);
    const qs = query ? `?${query}` : "";
    const r = await fetch(`${URL()}/rest/v1/${ruta}${qs}`, {
      method,
      headers: {
        apikey: config.supabasePublica, Authorization: `Bearer ${token}`,
        "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const texto = await r.text();
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch { datos = texto; }
    return { ok: r.ok, status: r.status, datos, total: r.headers.get("content-range")?.split("/")[1] ?? null };
  }
  /* La sesión de la persona, para pedirle al ERP algo con sus permisos (/api/martina/metricas). */
  return { email, pedir, token: () => tokenDe(email) };
}

/* ---------- el catálogo de tablas (nombres y columnas, no datos) ---------- */

let catalogo = null;
/** { tabla: [columnas] } de lo que expone la API. Supabase sólo entrega el esquema
 *  (nombres de tablas y columnas, sin datos) a la clave de servicio; los datos se
 *  siguen pidiendo con la sesión de quien pregunta, así que los permisos no cambian. */
export async function catalogoDeTablas(_email) {
  if (catalogo) return catalogo;
  const k = config.supabaseServicio;
  const r = await fetch(`${URL()}/rest/v1/`, { headers: { apikey: k, Authorization: `Bearer ${k}`, Accept: "application/openapi+json" } });
  const spec = await r.json().catch(() => ({}));
  const defs = spec.definitions ?? spec.components?.schemas ?? {};
  const leido = Object.fromEntries(Object.entries(defs).map(([t, d]) => [t, Object.keys(d.properties ?? {})]));
  if (!Object.keys(leido).length) { console.error(`Catálogo vacío (HTTP ${r.status}).`); return leido; }
  catalogo = leido;
  return catalogo;
}
