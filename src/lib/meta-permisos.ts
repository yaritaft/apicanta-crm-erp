/* ==================================================================
   Qué permisos necesita el token de Meta, y cuáles tiene (10/12).

   Por qué existe: el token de ApicantaSoftware (META_SYSTEM_TOKEN) se
   volvió a generar para sumarle los permisos de WhatsApp, y en la nueva
   tanda no se marcaron leads_retrieval ni pages_manage_metadata. Los
   formularios dejaron de entrar y lo único que lo decía era un error de
   Meta en inglés en Ajustes; Manuel lo vio el 10/12. En Meta, generar un
   token es marcar a mano la lista de permisos cada vez: si no hay una
   lista escrita, siempre se cae alguno.

   De acá en adelante:
   - La lista de lo que necesita el token vive en un solo lugar
     (REQUISITOS). Una función nueva que pida otro permiso lo suma acá.
   - Ajustes → Formularios de Meta muestra la lista con ✓ y ✗, y los pasos
     para arreglarlo, en castellano.
   - El cron de Meta lo revisa una vez por día y, si falta algo, avisa a
     los dueños por la campanita (lib/meta-permisos-servidor.ts).
   - scripts/meta-token.sh no carga en Vercel un token al que le falte un
     permiso o que sea de otra app (por ejemplo, el de WhatsApp de Yari).

   Acá, lo que no toca la red: se prueba en pruebas/meta-permisos.test.ts.
   ================================================================== */

/** La app «Apicanta» de Meta (del BM Yari Taft BM). Si META_APP_ID está, manda ese. */
export const APP_APICANTA = "1027918420076913";
/** El usuario del sistema que usa el ERP en el Business Manager. */
export const USUARIO_DEL_SISTEMA = "ApicantaSoftware";

export type ParaQue = "anuncios" | "formularios" | "whatsapp";

export const NOMBRE_DE: Record<ParaQue, string> = { anuncios: "los anuncios", formularios: "los formularios", whatsapp: "el costo de WhatsApp" };

export interface Requisito { permiso: string; para: ParaQue; que: string }

export const REQUISITOS: readonly Requisito[] = [
  { permiso: "ads_read", para: "anuncios", que: "leer el gasto y los anuncios" },
  { permiso: "business_management", para: "anuncios", que: "ver las cuentas publicitarias del negocio" },
  /* Si no hay META_CAPI_TOKEN, las ventas se mandan al píxel con este mismo token (lib/meta-capi.ts). */
  { permiso: "ads_management", para: "anuncios", que: "mandar las ventas al píxel (Conversions API)" },
  { permiso: "leads_retrieval", para: "formularios", que: "leer quién se anotó en cada formulario" },
  { permiso: "pages_show_list", para: "formularios", que: "ver la página de Yari Taft" },
  { permiso: "pages_read_engagement", para: "formularios", que: "leer los formularios de la página" },
  { permiso: "pages_manage_metadata", para: "formularios", que: "que la página avise al instante cada inscripción" },
  { permiso: "pages_manage_ads", para: "formularios", que: "leer los formularios de los anuncios" },
  /* El cron de Meta también trae lo que cobra Meta por los mensajes de la API de WhatsApp (lib/meta-whatsapp.ts). */
  { permiso: "whatsapp_business_management", para: "whatsapp", que: "leer cuánto cobra Meta por los mensajes de WhatsApp" },
];

export const PERMISOS_REQUERIDOS = REQUISITOS.map((r) => r.permiso);

/** Lo que devuelve /debug_token de Meta, sólo lo que se usa. */
export interface DebugToken {
  is_valid?: boolean;
  type?: string;
  app_id?: string;
  application?: string;
  user_id?: string;
  expires_at?: number;
  scopes?: string[];
  error?: { message?: string };
}

export interface PermisoRevisado extends Requisito { tiene: boolean }

export interface DiagnosticoMeta {
  /* ISO: cuándo se le preguntó a Meta. */
  revisado: string;
  token: {
    valido: boolean;
    /* «SYSTEM_USER», «USER», «PAGE»… */
    tipo?: string;
    appId?: string;
    app?: string;
    /* Es de otra app que no es Apicanta: no sirve, aunque tenga permisos. */
    deOtraApp: boolean;
    /* null: no vence. */
    vence: string | null;
    error?: string;
  };
  permisos: PermisoRevisado[];
  /* Los nombres de los permisos que faltan, en el orden de REQUISITOS. */
  faltan: string[];
  /* Las páginas que el usuario del sistema tiene asignadas. */
  paginas: string[];
  /* Todo bien: anuncios, formularios y costo de WhatsApp. */
  ok: boolean;
}

/** Arma el diagnóstico con lo que dijo Meta. */
export function armarDiagnostico(
  d: DebugToken | null, paginas: string[], appEsperada: string, ahora: Date = new Date(), errorPaginas?: string,
): DiagnosticoMeta {
  const scopes = new Set(d?.scopes ?? []);
  const valido = Boolean(d?.is_valid);
  const deOtraApp = Boolean(valido && d?.app_id && d.app_id !== appEsperada);
  const permisos = REQUISITOS.map((r) => ({ ...r, tiene: valido && !deOtraApp && scopes.has(r.permiso) }));
  const faltan = permisos.filter((p) => !p.tiene).map((p) => p.permiso);
  const vence = d?.expires_at ? new Date(d.expires_at * 1000).toISOString() : null;
  return {
    revisado: ahora.toISOString(),
    token: {
      valido, tipo: d?.type, appId: d?.app_id, app: d?.application, deOtraApp, vence,
      error: d?.error?.message ?? (valido ? undefined : "Meta no reconoce el token: venció o lo revocaron."),
    },
    permisos,
    faltan,
    paginas,
    ok: valido && !deOtraApp && faltan.length === 0 && paginas.length > 0 && !errorPaginas,
  };
}

/** Lo que falta, en una línea, para la campanita y el encabezado de Ajustes. */
export function resumenDeProblemas(dx: DiagnosticoMeta): string[] {
  const out: string[] = [];
  if (!dx.token.valido) out.push(dx.token.error ?? "El token de Meta no sirve.");
  else if (dx.token.deOtraApp) out.push(`El token cargado es de la app «${dx.token.app ?? dx.token.appId}», no de Apicanta.`);
  else {
    const f = dx.permisos.filter((p) => !p.tiene);
    if (f.length) out.push(`Al token le ${f.length === 1 ? "falta el permiso" : `faltan ${f.length} permisos`}: ${f.map((p) => p.permiso).join(", ")}.`);
    if (dx.paginas.length === 0) out.push(`${USUARIO_DEL_SISTEMA} no tiene ninguna página asignada.`);
  }
  return out;
}

/** Qué se rompe con lo que falta: los anuncios, los formularios, el costo de WhatsApp. */
export function queSeRompe(dx: DiagnosticoMeta): ParaQue[] {
  if (!dx.token.valido || dx.token.deOtraApp) return ["anuncios", "formularios", "whatsapp"];
  const out = new Set<ParaQue>();
  for (const p of dx.permisos) if (!p.tiene) out.add(p.para);
  if (dx.paginas.length === 0) out.add("formularios");
  return [...out];
}

/** Los permisos que nombra un error de Meta («(#200) Requires pages_manage_metadata permission…»). */
export function permisosNombrados(mensaje: string): string[] {
  return PERMISOS_REQUERIDOS.filter((p) => new RegExp(`\\b${p}\\b`).test(mensaje));
}

/** Revisión de un token antes de cargarlo (scripts/meta-token.sh): null si sirve, o por qué no. */
export function porQueNoSirve(d: DebugToken | null, appEsperada: string): string | null {
  if (!d || d.error) return `Meta no lo reconoce${d?.error?.message ? ` (${d.error.message})` : ""}.`;
  if (!d.is_valid) return "Meta dice que no es válido: venció o lo revocaron.";
  if (d.app_id !== appEsperada) return `Es de la app «${d.application ?? d.app_id}», no de Apicanta (${appEsperada}). Hay que generarlo eligiendo la app Apicanta.`;
  if (d.type && d.type !== "SYSTEM_USER") return `Es un token de tipo ${d.type}: tiene que ser de un usuario del sistema (${USUARIO_DEL_SISTEMA}), así no vence.`;
  const faltan = PERMISOS_REQUERIDOS.filter((p) => !(d.scopes ?? []).includes(p));
  if (faltan.length) return `Le ${faltan.length === 1 ? "falta" : "faltan"} ${faltan.join(", ")}. Generalo de nuevo marcando los ${PERMISOS_REQUERIDOS.length} permisos.`;
  return null;
}

/* ---------- El aviso de la campanita ---------- */

export interface AvisoMetaFila {
  id: string; para: string; tipo: "meta"; titulo: string; cuerpo: string; de: string; contactoId: null; persona: null;
}

/** Un aviso por dueño y por día cuando al token le falta algo. Sin repetir: el id lleva el día. */
export function avisosDeMeta(dx: DiagnosticoMeta, dueños: string[], dia: string, hash: (s: string) => string): AvisoMetaFila[] {
  if (dx.ok) return [];
  const rompe = queSeRompe(dx).map((x) => NOMBRE_DE[x]);
  const que = rompe.length > 1 ? `${rompe.slice(0, -1).join(", ")} y ${rompe[rompe.length - 1]}` : rompe[0] ?? "la conexión";
  const titulo = !dx.token.valido || dx.token.deOtraApp ? "Meta: el token no sirve" : `Meta: ${dx.faltan.length ? "faltan permisos" : "falta la página"} para ${que}`;
  const cuerpo = `${resumenDeProblemas(dx).join(" ")} Hay que generar un token nuevo para ${USUARIO_DEL_SISTEMA} con los ${PERMISOS_REQUERIDOS.length} permisos: los pasos están en Ajustes → Integraciones → Formularios de Meta.`;
  return [...new Set(dueños.map((x) => x.trim().toLowerCase()).filter((x) => /@/.test(x)))].map((mail) => ({
    id: `av_meta_permisos_${dia}_${hash(mail)}`, para: mail, tipo: "meta" as const, de: "Meta", contactoId: null, persona: null,
    titulo, cuerpo: cuerpo.slice(0, 400),
  }));
}
