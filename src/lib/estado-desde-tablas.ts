/* El estado de la app (EstadoApp) armado con las filas de la base. Es LA forma de armarlo: la usa el navegador al entrar (store.ts)
   y el servidor cuando alguien de afuera necesita un número de la app (Julieta, /api/martina/metricas). Así los dos parten de lo
   mismo y las cuentas (kpis.ts, finanzas.ts…) dan igual en la pantalla y en Slack (Juan, 10/12: Julieta calculó el cash collected
   a mano y no contó la retención de Hotmart). Sin nada del navegador: sirve en los dos lados. */

import { pasoNormal } from "./historial-seguimiento";
import type { PasoSeguimiento } from "./types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Actividad, Ajustes, Alumno, Campania, CampoPersonalizado, ChatLectura, EstadoApp, Etapa, EtapaServicio, FotoPerfil, GastoRecurrente,
  GrupoWppResumen, Lead, Meta, Reporte, Resell, RevisionCv, SeguimientoAlumno, Sesion, Testimonio, TipoCuenta, Webinar,
} from "./types";
import { construirSemilla } from "./seed";
import { TIPOS_POR_DEFECTO } from "./permisos";

/* PostgREST corta en 1000 filas por defecto y NO avisa: devuelve 200 con
   menos datos. Medido en produccion: la base tenia 2.751 anuncios y la app
   cargaba exactamente 1000, sin un solo error.

   Es la misma clase de falla que RLS escondiendo filas — el sistema informa
   exito y trae menos — y muerde a cualquier tabla que pase las mil: hoy `ads`,
   manana `leads` o `pagos`. Se pide por paginas hasta que una venga incompleta,
   que es la senal de que no hay mas. */
const PAGINA = 1000;

export async function traerTabla(db: SupabaseClient, tabla: string) {
  const filas: unknown[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const r = await db.from(tabla).select("*").range(desde, desde + PAGINA - 1);
    if (r.error) return { data: null, error: r.error };
    filas.push(...(r.data ?? []));
    if ((r.data?.length ?? 0) < PAGINA) return { data: filas, error: null };
  }
}

/* Lo que el lector de WhatsApp suma por webinar (vista whatsapp_resumen_webinar, supabase/whatsapp-resumen-webinar.sql):
   de ahí sale «Se unieron al grupo». No es una tabla de la app —no se escribe ni se respalda—, así que se pide aparte y
   nunca corta la carga: sin la vista creada, sin permiso o sin red, la app sigue como estaba (undefined = no cambiar nada). */
export async function traerGruposWpp(db: SupabaseClient): Promise<GrupoWppResumen[] | undefined> {
  try {
    const r = await db.from("whatsapp_resumen_webinar").select("*");
    if (r.error) return undefined;
    return ((r.data ?? []) as Record<string, unknown>[]).map((x) => ({
      webinarId: String(x.webinarId), grupos: Number(x.grupos ?? 0), entraron: Number(x.entraron ?? 0), dentro: Number(x.dentro ?? 0),
      salieron: Number(x.salieron ?? 0), sinTelefono: Number(x.sinTelefono ?? 0), ultimaFoto: (x.ultimaFoto as string | null) ?? undefined,
    }));
  } catch { return undefined; }
}

/* Cuántos se registraron en la landing para cada webinar (vista registros_webinar_resumen): el «Formularios» de los webinars sin pauta de Meta.
   Lo lee sólo quien ve los Webinars (RLS): para el resto vuelve vacío y no cambia nada. Igual que los grupos, nunca corta la carga. */
export async function traerRegistrosPorWebinar(db: SupabaseClient): Promise<{ webinarId: string; registros: number }[] | undefined> {
  try {
    const r = await db.from("registros_webinar_resumen").select("webinarId, registros");
    if (r.error) return undefined;
    return ((r.data ?? []) as Record<string, unknown>[])
      .filter((x) => x.webinarId)
      .map((x) => ({ webinarId: String(x.webinarId), registros: Number(x.registros ?? 0) }));
  } catch { return undefined; }
}

/* Lo que cobró WhatsApp por los mensajes de la API, por día y en USD (tabla whatsapp_costos, que llena el cron de Meta). Se pide aparte y
   nunca corta la carga: sin la tabla, sin permiso o sin red, el costo sigue siendo el que se cargó a mano (undefined = no cambiar nada). */
export async function traerCostosWpp(db: SupabaseClient): Promise<{ dia: string; costo: number }[] | undefined> {
  try {
    const r = await db.from("whatsapp_costos").select("dia, costo, moneda");
    if (r.error) return undefined;
    const porDia = new Map<string, number>();
    for (const x of (r.data ?? []) as { dia: string; costo: number | string; moneda?: string }[]) {
      if ((x.moneda ?? "USD").toUpperCase() !== "USD") continue;
      porDia.set(String(x.dia).slice(0, 10), (porDia.get(String(x.dia).slice(0, 10)) ?? 0) + Number(x.costo ?? 0));
    }
    return [...porDia].map(([dia, costo]) => ({ dia, costo: Math.round(costo * 1e6) / 1e6 })).sort((a, b) => a.dia.localeCompare(b.dia));
  } catch { return undefined; }
}

export interface ExtrasDeLaBase {
  gruposWpp?: GrupoWppResumen[];
  registrosPorWebinar?: { webinarId: string; registros: number }[];
  costosWpp?: { dia: string; costo: number }[];
}

/** El estado con las filas de cada tabla (`porTabla`), la fila de ajustes y lo que se pide aparte (vistas de WhatsApp y registros). */
export function estadoDesdeTablas(porTabla: Record<string, unknown[]>, ajustes: Partial<Ajustes>, extras: ExtrasDeLaBase = {},
  base: EstadoApp = construirSemilla()): EstadoApp {
  const { gruposWpp, registrosPorWebinar, costosWpp } = extras;
  return {
    version: 1,
    ...(gruposWpp ? { gruposWpp } : {}),
    ...(registrosPorWebinar?.length ? { registrosPorWebinar } : {}),
    ...(costosWpp?.length ? { costosWpp } : {}),
    ajustes: { ...base.ajustes, ...ajustes },
    etapas: porTabla.etapas as Etapa[],
    /* Opcional: sin el SQL corrido (o con la tabla vacía) el pipeline de
       alumnos usa las etapas de siempre en vez de quedarse sin columnas. */
    etapasServicio: porTabla.etapas_servicio?.length
      ? (porTabla.etapas_servicio as EtapaServicio[])
      : base.etapasServicio,
    /* Opcional: sin supabase/tipos-cuenta.sql, los de siempre. */
    tiposCuenta: porTabla.tipos_cuenta?.length ? (porTabla.tipos_cuenta as TipoCuenta[]) : TIPOS_POR_DEFECTO,
    webinars: porTabla.webinars as Webinar[],
    productos: porTabla.productos as EstadoApp["productos"],
    procesadores: porTabla.procesadores as EstadoApp["procesadores"],
    embudos: porTabla.embudos as EstadoApp["embudos"],
    equipo: porTabla.equipo as EstadoApp["equipo"],
    ventas: porTabla.ventas as EstadoApp["ventas"],
    cuotas: porTabla.cuotas as EstadoApp["cuotas"],
    pagos: porTabla.pagos as EstadoApp["pagos"],
    gastos: porTabla.gastos as EstadoApp["gastos"],
    movimientos: (porTabla.movimientos ?? []) as EstadoApp["movimientos"],
    leads: porTabla.leads as Lead[],
    alumnos: porTabla.alumnos as Alumno[],
    sesiones: porTabla.sesiones as Sesion[],
    reportes: porTabla.reportes as Reporte[],
    contactos: (porTabla.contactos ?? []) as EstadoApp["contactos"],
    comentarios: ((porTabla.comentarios ?? []) as EstadoApp["comentarios"])
      .sort((a, b) => +new Date(a.creadoEn) - +new Date(b.creadoEn)),
    arqueos: ((porTabla.arqueos ?? []) as EstadoApp["arqueos"])
      .sort((a, b) => +new Date(a.fecha) - +new Date(b.fecha)),
    /* Opcional: sin supabase/traspasos.sql, ninguno. */
    traspasos: (porTabla.traspasos ?? []) as EstadoApp["traspasos"],
    /* Opcional: sin supabase/devoluciones.sql, ninguna. */
    devoluciones: (porTabla.devoluciones ?? []) as EstadoApp["devoluciones"],
    /* Opcionales: sin supabase/customer-success.sql, ninguno. */
    seguimientos: (porTabla.seguimiento_alumnos ?? []) as SeguimientoAlumno[],
    testimonios: (porTabla.testimonios ?? []) as Testimonio[],
    /* Opcional: sin supabase/customer-success-lili.sql, ninguno. */
    resells: (porTabla.resells ?? []) as Resell[],
    /* Opcional: sin supabase/revision-cv.sql, ninguna. */
    revisionesCv: (porTabla.revisiones_cv ?? []) as RevisionCv[],
    /* Opcional: sin supabase/historial-follow-up.sql, ninguno (y el Follow Up sigue andando sin historia). */
    historialSeguimiento: ((porTabla.seguimiento_historial ?? []) as PasoSeguimiento[]).map(pasoNormal),
    /* Opcionales: sin supabase/proyectos.sql, ninguno. */
    proyectos: (porTabla.proyectos ?? []) as EstadoApp["proyectos"],
    tareas: (porTabla.tareas ?? []) as EstadoApp["tareas"],
    tareaComentarios: (porTabla.tarea_comentarios ?? []) as EstadoApp["tareaComentarios"],
    objetivos: (porTabla.objetivos ?? []) as EstadoApp["objetivos"],
    plantillas: (porTabla.plantillas ?? []) as EstadoApp["plantillas"],
    /* Opcional: sin la tabla de supabase/chat-adjuntos.sql, el chat queda sin tildes de leído. */
    chatLecturas: (porTabla.chat_lecturas ?? []) as ChatLectura[],
    /* Opcional: sin supabase/fotos-perfil.sql, todos con sus iniciales. */
    fotosPerfil: (porTabla.fotos_perfil ?? []) as FotoPerfil[],
    /* Opcional: sin supabase/gastos-recurrentes.sql, ninguno. */
    gastosRecurrentes: (porTabla.gastos_recurrentes ?? []) as GastoRecurrente[],
    /* Opcional: sin supabase/bajas-software.sql, ninguna. */
    bajasSoftware: (porTabla.bajas_software ?? []) as EstadoApp["bajasSoftware"],
    /* Vacías para quien no es dueño: RLS las esconde. */
    honorarios: (porTabla.honorarios ?? []) as EstadoApp["honorarios"],
    liquidaciones: (porTabla.liquidaciones ?? []) as EstadoApp["liquidaciones"],
    /* Opcional: si la tabla no existe, sin el ?? [] la app rompe al mapear. */
    campanias: (porTabla.campanias ?? []) as Campania[],
    campaigns: (porTabla.campaigns ?? []) as EstadoApp["campaigns"],
    adsets: (porTabla.adsets ?? []) as EstadoApp["adsets"],
    ads: (porTabla.ads ?? []) as EstadoApp["ads"],
    adInsights: (porTabla.ad_insights ?? []) as EstadoApp["adInsights"],
    metas: porTabla.metas as Meta[],
    campos: porTabla.campos as CampoPersonalizado[],
    actividad: (porTabla.actividad as Actividad[])
      .sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha)),
  };
}
