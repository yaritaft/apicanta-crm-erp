/* ==================================================================
   El Google de la empresa (pedido de Juan, 08/12).

   Yari tiene el Drive, los Docs, las planillas y el calendario en un
   Workspace nuevo, distinto del de YouTube. Ahí crea su propio proyecto
   de Google Cloud con su cliente OAuth (guía «Conectar tu Google») y lo
   carga en Vercel:
     GOOGLE_EMPRESA_CLIENT_ID / GOOGLE_EMPRESA_CLIENT_SECRET
   con esta URL de vuelta autorizada:
     https://<dominio>/api/google/callback

   Con ese cliente la conexión pide permiso para todo lo de la empresa de
   una vez (Drive, Docs, Sheets y Slides para editar; Calendar, Gmail,
   Forms y contactos sólo lectura): el mismo refresh token sirve para lo que se sume
   después sin volver a conectar. Mientras no esté cargado, el Drive de la
   wiki sigue usando el cliente de YouTube (GOOGLE_CLIENT_ID) y sólo pide
   el Drive.
   ================================================================== */

const TOKEN = "https://oauth2.googleapis.com/token";
const ESPERA_MS = 15_000;

/** De qué cliente salió un permiso: con ése se renueva. */
export type ClienteGoogleId = "empresa" | "youtube";

export interface ClienteGoogle { cual: ClienteGoogleId; id: string; secreto: string }

function leer(cual: ClienteGoogleId): ClienteGoogle | null {
  const id = (cual === "empresa" ? process.env.GOOGLE_EMPRESA_CLIENT_ID : process.env.GOOGLE_CLIENT_ID)?.trim();
  const secreto = (cual === "empresa" ? process.env.GOOGLE_EMPRESA_CLIENT_SECRET : process.env.GOOGLE_CLIENT_SECRET)?.trim();
  return id && secreto ? { cual, id, secreto } : null;
}

/** El cliente para conectar algo nuevo: el de la empresa si está cargado; si no, el de YouTube. */
export function clienteParaConectar(): ClienteGoogle | null {
  return leer("empresa") ?? leer("youtube");
}

/** El cliente con el que se renueva un permiso guardado (los de antes del 08/12 no dicen nada: son de YouTube). */
export function clienteDe(cual: string | null | undefined): ClienteGoogle | null {
  return leer(cual === "empresa" ? "empresa" : "youtube");
}

export function vueltaDe(cliente: ClienteGoogle, origen: string): string {
  return cliente.cual === "empresa" ? `${origen}/api/google/callback` : `${origen}/api/youtube/callback`;
}

const G = "https://www.googleapis.com/auth/";
/** Todo lo de la empresa. Desde el 08/12 (pedido de Juan) los documentos con permiso de EDICIÓN, para que Martina
    proponga cambios y, cuando alguien los aprueba, los escriba en el Drive. Correo, calendario, formularios y
    contactos siguen de sólo lectura. */
export const PERMISO_EDITAR_DRIVE = `${G}drive`;
export const PERMISOS_EMPRESA = [
  "openid", "email",
  PERMISO_EDITAR_DRIVE, `${G}documents`, `${G}spreadsheets`, `${G}presentations`,
  `${G}calendar.readonly`, `${G}calendar.events`, `${G}gmail.readonly`, `${G}forms.body.readonly`, `${G}forms.responses.readonly`, `${G}contacts.readonly`,
];

/** La copia semanal del Drive (pedido de Yari, 09/12) usa un permiso aparte que SÓLO puede leer: si la copia o el
    servidor donde vive se comprometen, con ese permiso no se puede cambiar ni borrar nada del Drive. */
export const PERMISOS_RESPALDO = ["openid", "email", `${G}drive.readonly`];

/** ¿Lo que dio Google es sólo lectura? (nada más que lo de PERMISOS_RESPALDO y los datos de la cuenta). */
export function esSoloLectura(permisos: string | null | undefined): boolean {
  const dados = (permisos ?? "").split(/\s+/).filter(Boolean);
  const permitidos = new Set([...PERMISOS_RESPALDO, `${G}userinfo.email`]);
  return dados.includes(`${G}drive.readonly`) && dados.every((p) => permitidos.has(p));
}

/** Lo que pide «Conectar mi calendario» (cada persona, 10/12): leer su calendario y, desde el 10/12 a la tarde (Juan:
    «que Julieta pueda agregar eventos»), crear, mover y borrar EVENTOS (no los calendarios ni quién los ve). */
export const PERMISO_AGENDAR = `${G}calendar.events`;
export const PERMISOS_CALENDARIO = ["openid", "email", `${G}calendar.readonly`, PERMISO_AGENDAR];
/** ¿Con ese permiso se pueden crear y mover eventos? */
export const puedeAgendar = (permisos: string | null | undefined): boolean => (permisos ?? "").split(/\s+/).includes(PERMISO_AGENDAR);
/** Al reconectar el Google de la empresa, ¿se puede guardar lo que volvió de Google? (11/12). Con otra cuenta o con permisos
    destildados se pisaría una conexión que anda, y la app perdería el Drive, el correo o el calendario. null = se guarda. */
export function reparoAlReconectar(antes: { cuenta: string | null; cliente: string | null } | null, cuenta: string | null, permisos: string | null | undefined): "otra-cuenta" | "permiso-incompleto" | null {
  if (antes?.cliente !== "empresa") return null;
  if (antes.cuenta && cuenta?.toLowerCase() !== antes.cuenta.toLowerCase()) return "otra-cuenta";
  const dados = new Set((permisos ?? "").split(/\s+/));
  return PERMISOS_EMPRESA.some((p) => p.startsWith(G) && !dados.has(p)) ? "permiso-incompleto" : null;
}
/** El calendario tiene que ser de la cuenta de la empresa (Juan, 10/12). */
export const DOMINIO_CALENDARIO = "apicanta.com";

/** El mail de la cuenta de Google que dio el permiso. */
export async function cuentaDeGoogle(acceso: string): Promise<string | null> {
  const r = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS) }).catch(() => null);
  if (!r?.ok) return null;
  const j = (await r.json().catch(() => ({}))) as { email?: string };
  return j.email?.toLowerCase() ?? null;
}

/** ¿El permiso guardado deja editar los documentos? (los de antes del 08/12 eran de sólo lectura). */
export function permiteEditar(permisos: string | null | undefined): boolean {
  return (permisos ?? "").split(/\s+/).includes(PERMISO_EDITAR_DRIVE);
}

/** Los permisos que se piden con cada cliente: con el de YouTube, sólo el Drive (como hasta ahora). */
export function permisosPara(cliente: ClienteGoogle, soloDrive: string): string {
  return cliente.cual === "empresa" ? PERMISOS_EMPRESA.join(" ") : soloDrive;
}

/** La URL de Google para dar el permiso. offline + consent: sin eso Google no repite el refresh token. */
/* sumarAnteriores: Google suma al permiso nuevo lo que la cuenta ya había dado. Para la copia va en false: si no,
   el permiso «de sólo lectura» vendría con el de edición adentro. */
export function urlDePermiso(cliente: ClienteGoogle, origen: string, permisos: string, estado: string, sumarAnteriores = true, cuentaSugerida?: string | null): string {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", cliente.id);
  u.searchParams.set("redirect_uri", vueltaDe(cliente, origen));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", permisos);
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("include_granted_scopes", sumarAnteriores ? "true" : "false");
  u.searchParams.set("prompt", "consent select_account");
  u.searchParams.set("state", estado);
  if (cuentaSugerida) u.searchParams.set("login_hint", cuentaSugerida);
  /* El de cada persona: Google ofrece primero las cuentas de la empresa (igual se controla a la vuelta). */
  if (permisos === PERMISOS_CALENDARIO.join(" ")) u.searchParams.set("hd", DOMINIO_CALENDARIO);
  return u.toString();
}

export async function canjearConCliente(cliente: ClienteGoogle, code: string, origen: string): Promise<{ refresh?: string; acceso?: string; permisos?: string; error?: string }> {
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: cliente.id, client_secret: cliente.secreto, redirect_uri: vueltaDe(cliente, origen), grant_type: "authorization_code" }),
    cache: "no-store",
    signal: AbortSignal.timeout(ESPERA_MS),
  }).catch(() => null);
  if (!r) return { error: "Google no contestó a tiempo." };
  const j = (await r.json().catch(() => ({}))) as { refresh_token?: string; access_token?: string; scope?: string; error?: string };
  if (!r.ok) return { error: j.error ?? `Google respondió ${r.status}` };
  return { refresh: j.refresh_token, acceso: j.access_token, permisos: j.scope };
}

/** Renueva el acceso de un permiso guardado con el cliente del que salió. */
export async function renovarConCliente(cliente: ClienteGoogle, refresh: string): Promise<{ acceso: string; vence: number } | { error: string; vencido?: boolean }> {
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refresh, client_id: cliente.id, client_secret: cliente.secreto, grant_type: "refresh_token" }),
    cache: "no-store",
    signal: AbortSignal.timeout(ESPERA_MS),
  }).catch(() => null);
  if (!r) return { error: "Google no contestó a tiempo." };
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!r.ok || !j.access_token) return { error: j.error ?? `Google respondió ${r.status}`, vencido: j.error === "invalid_grant" };
  return { acceso: j.access_token, vence: Date.now() + (j.expires_in ?? 3600) * 1000 };
}
