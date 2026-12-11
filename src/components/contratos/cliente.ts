import { nube } from "@/lib/supabase";
import { cabeceras } from "@/components/webinars/useYoutube";
import { modalidadDeCuotas, modalidadDeReserva, type Contrato, type DatosContrato, type EventoContrato } from "@/lib/contratos";
import { alumnoDeVenta, personaDeVenta } from "@/lib/alumnos";
import { programaDeProducto, programasDe, type Programa } from "@/lib/programas";
import type { ConfigContratos, Cuota, EstadoApp, Venta } from "@/lib/types";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { nacimientoDeLaPersona } from "@/lib/persona";
import type { ContratoPendiente } from "@/lib/panel-servicio";

/* ==================================================================
   Los contratos desde el navegador: se LEEN directo de la base (las
   políticas de supabase/contratos-y-accesos.sql recortan lo que cada uno
   ve: el closer, sólo lo suyo) y se CAMBIAN pidiéndole al servidor
   (/api/contratos), que es el único que habla con PandaDoc.
   ================================================================== */

export interface ContratosLeidos { contratos: Contrato[]; eventos: EventoContrato[]; faltaTabla?: boolean; error?: string }

export async function leerContratos(f: { ventaId?: string; leadId?: string; alumnoId?: string }): Promise<ContratosLeidos> {
  if (!nube) return { contratos: [], eventos: [] };
  const filtros = [
    f.ventaId && `ventaId.eq.${f.ventaId}`, f.leadId && `leadId.eq.${f.leadId}`, f.alumnoId && `alumnoId.eq.${f.alumnoId}`,
  ].filter(Boolean).join(",");
  if (!filtros) return { contratos: [], eventos: [] };
  const r = await nube.from("contratos").select("*").or(filtros).order("creadoEn", { ascending: false });
  if (r.error) {
    const falta = /contratos|PGRST205|42P01/.test(`${r.error.code} ${r.error.message}`);
    return { contratos: [], eventos: [], faltaTabla: falta, error: falta ? undefined : r.error.message };
  }
  const contratos = (r.data ?? []) as Contrato[];
  if (!contratos.length) return { contratos, eventos: [] };
  const ev = await nube.from("contrato_eventos").select("*").in("contratoId", contratos.map((c) => c.id)).order("cuando", { ascending: true });
  return { contratos, eventos: (ev.data ?? []) as EventoContrato[] };
}

/** Los contratos de una persona por todos los ids con los que puede figurar (su lead, su contacto, sus ventas), del más nuevo al más
    viejo. Sin los eventos: es para mostrar el estado en la ficha; el historial se lee al abrir la tarjeta. */
export async function leerContratosDe(f: { leadIds?: string[]; ventaIds?: string[] }): Promise<Contrato[]> {
  if (!nube) return [];
  /* Los ids van dentro de un in.(…): sin comas, paréntesis ni comillas que lo rompan. */
  const limpios = (xs?: string[]) => [...new Set((xs ?? []).filter(Boolean).map((x) => x.replace(/[(),"\\]/g, "")))];
  const leads = limpios(f.leadIds), ventas = limpios(f.ventaIds);
  const filtros = [leads.length && `leadId.in.(${leads.join(",")})`, ventas.length && `ventaId.in.(${ventas.join(",")})`].filter(Boolean).join(",");
  if (!filtros) return [];
  const r = await nube.from("contratos").select("*").or(filtros).order("creadoEn", { ascending: false });
  return r.error ? [] : ((r.data ?? []) as Contrato[]);
}

/* Los contratos mandados y sin firmar, y los ya firmados, para «Contrato sin firmar» del panel de Servicio (lib/panel-servicio.ts): si
   está firmado se sabe por el contrato y no por un texto de la ficha. Los de prueba no cuentan. */
export async function leerContratosPendientes(): Promise<ContratoPendiente[]> {
  if (!nube) return [];
  const abiertos = await nube.from("contratos").select("alumnoId, ventaId, estado, enviadoEn, vistoEn")
    .in("estado", ["enviado", "visto"]).eq("modo", "produccion").order("enviadoEn", { ascending: false }).limit(500);
  /* Los firmados son más de mil: se leen de a páginas (la API corta cada pedido en 1.000). */
  const firmados: ContratoPendiente[] = [];
  for (let desde = 0; desde < 20000; desde += 1000) {
    const r = await nube.from("contratos").select("alumnoId, ventaId, estado, enviadoEn, vistoEn, reserva:datos->reserva")
      .eq("estado", "firmado").eq("modo", "produccion").order("id", { ascending: true }).range(desde, desde + 999);
    if (r.error) break;
    const pagina = (r.data ?? []) as unknown as (ContratoPendiente & { reserva?: unknown })[];
    firmados.push(...pagina.map((f) => ({ ...f, reserva: f.reserva === true })));
    if (pagina.length < 1000) break;
  }
  return [...(abiertos.error ? [] : ((abiertos.data ?? []) as ContratoPendiente[])), ...firmados];
}

export const CAMBIO_UN_CONTRATO = "apicanta:contrato";

export async function pedirContrato(cuerpo: Record<string, unknown>): Promise<Contrato> {
  return (await pedirContratoYRoadmap(cuerpo)).contrato;
}

/** Si al elegir el perfil (o con «Mandárselo por mail») le salió el mail con su roadmap (Juan Cruz, 26/10). */
export interface RoadmapPedido { mail: boolean; motivo?: string; yaEstaba?: boolean }

/** Si salió el reenvío del mail de bienvenida (Lili, 17/11). */
export interface BienvenidaPedida { mail: boolean; motivo?: string }

/** El mail de bienvenida tal como salió (`reconstruido`: Resend ya no lo tenía y se armó con el texto de hoy). */
export interface MailEnviado { asunto: string; texto: string; para: string; cuando: string | null; estado: string | null; reconstruido: boolean }

export async function pedirContratoYRoadmap(cuerpo: Record<string, unknown>): Promise<{ contrato: Contrato; roadmap?: RoadmapPedido; bienvenida?: BienvenidaPedida; estadoMail?: string | null; mailEnviado?: MailEnviado | null }> {
  const r = await fetch("/api/contratos", {
    method: "POST", cache: "no-store",
    headers: { ...(await cabeceras()), "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
  });
  const j = (await r.json().catch(() => ({}))) as { contrato?: Contrato; roadmap?: RoadmapPedido; bienvenida?: BienvenidaPedida; estadoMail?: string | null; mailEnviado?: MailEnviado | null; error?: string };
  if (!r.ok && !j.contrato) throw new Error(j.error ?? `Error ${r.status}`);
  if (j.contrato?.estado === "error") throw new Error(j.contrato.error ?? "El contrato no salió.");
  /* La tarjeta y la columna de la ficha se vuelven a leer: la acción pudo salir de otro lado («Eliminar venta»). */
  window.dispatchEvent(new Event(CAMBIO_UN_CONTRATO));
  return { contrato: j.contrato!, roadmap: j.roadmap, bienvenida: j.bienvenida, estadoMail: j.estadoMail, mailEnviado: j.mailEnviado };
}

/** Sube el PDF de un contrato firmado fuera de PandaDoc (ver api/contratos/subir). */
export async function subirContratoFirmado(campos: {
  archivo: File; ventaId?: string; alumnoId?: string; programa: string; fecha: string; datos: Partial<DatosContrato>; accesos: boolean;
}): Promise<Contrato> {
  const form = new FormData();
  form.set("archivo", campos.archivo);
  if (campos.ventaId) form.set("ventaId", campos.ventaId);
  if (campos.alumnoId) form.set("alumnoId", campos.alumnoId);
  form.set("programa", campos.programa);
  form.set("fecha", campos.fecha);
  form.set("datos", JSON.stringify(campos.datos));
  form.set("accesos", campos.accesos ? "1" : "0");
  const r = await fetch("/api/contratos/subir", { method: "POST", cache: "no-store", headers: await cabeceras(), body: form });
  const j = (await r.json().catch(() => ({}))) as { contrato?: Contrato; error?: string };
  if (!r.ok || !j.contrato) throw new Error(j.error ?? (r.status === 413 ? "El PDF es demasiado grande." : `Error ${r.status}`));
  return j.contrato;
}

export async function abrirPdf(id: string): Promise<void> {
  const r = await fetch(`/api/contratos/pdf?id=${encodeURIComponent(id)}`, { cache: "no-store", headers: await cabeceras() });
  const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!r.ok || !j.url) throw new Error(j.error ?? "No se pudo abrir el PDF.");
  window.open(j.url, "_blank", "noopener");
}

/** ¿Esta cuenta ve los contratos? Apagados, nadie; en prueba o sólo dueños, los dueños; encendidos, todos. */
export function contratosPrendidos(config: ConfigContratos | undefined, esDueno: boolean): boolean {
  const estado = config?.estado ?? "apagado";
  return estado === "encendido" || ((estado === "prueba" || estado === "duenos") && esDueno);
}

/** Los datos para arrancar el contrato de una venta: la persona, su ficha de servicio y el plan de cuotas. */
export function datosDeVenta(e: EstadoApp, venta: Pick<Venta, "id" | "contactoId" | "contactoNombre" | "productoId" | "moneda"> & Partial<Venta>, cuotas?: Pick<Cuota, "monto" | "esReserva">[]): {
  datos: DatosContrato; programa: Programa | null;
} {
  const persona = personaDeVenta(e, venta as Venta);
  const lead = venta.contactoId ? e.leads.find((l) => l.id === venta.contactoId) : undefined;
  const contacto = venta.contactoId ? e.contactos.find((c) => c.id === venta.contactoId) : undefined;
  const alumno = venta.id ? alumnoDeVenta(e, venta as Venta) : undefined;
  const seg = alumno ? (e.seguimientos ?? []).find((s) => s.alumnoId === alumno.id) : undefined;
  /* La que ya está en su ficha de alumno; si no, la que contestó al agendar en Calendly (el closer no se la vuelve a pedir). */
  const nacimiento = seg?.nacimiento || nacimientoDeLaPersona(e, venta.contactoId) || undefined;
  const plan = cuotas ?? e.cuotas.filter((c) => c.ventaId === venta.id && c.estado !== "cancelada").sort((a, b) => a.numero - b.numero);
  /* Una venta que es sólo la reserva lleva el contrato de la reserva, con el monto. Si el programa no tiene contrato de reserva
     (Ajustes → Programas), igual es «reserva»: antes caía al contrato del programa, que da los accesos al firmar (Ramiro Bogado,
     13/11). Sin plantilla, la ficha avisa que falta y no manda nada. */
  const programa = programaDeProducto(programasDe(e.ajustes), venta.productoId);
  const soloReserva = plan.length > 0 && plan.every((c) => c.esReserva);
  const moneda = venta.moneda || "USD";
  return {
    programa,
    datos: {
      nombre: persona.nombre,
      email: persona.email,
      telefono: (contacto as { telefono?: string } | undefined)?.telefono || lead?.telefono || seg?.telefono || "",
      documento: seg?.dni ?? "",
      domicilio: seg?.domicilio ?? "",
      ...(nacimiento ? { nacimiento } : {}),
      pais: persona.pais,
      modalidad: soloReserva ? modalidadDeReserva(plan.reduce((t, c) => t + c.monto, 0), moneda) : modalidadDeCuotas(plan, moneda),
      sesiones: seg?.sesionesMentor ?? 0,
      bonos: [],
      fecha: diaDeNegocio(new Date().toISOString()),
      ...(soloReserva ? { reserva: true } : {}),
    },
  };
}

/** Los datos de otro contrato armado sobre uno anterior (reenviar, mandar otro): los de la persona salen del anterior. Si la venta es sólo la
    reserva y el anterior era del programa (Ramiro Bogado, 13/11: le salió el del Downsell), lo que sale es la reserva con su monto, no la
    modalidad del anterior («Un pago único de 129 USD»). */
export function datosParaOtroContrato(delPlan: DatosContrato, previo: Partial<DatosContrato>): DatosContrato {
  const datos = { ...delPlan, ...previo, fecha: delPlan.fecha };
  if (delPlan.reserva && !previo.reserva) return { ...datos, reserva: true, modalidad: delPlan.modalidad };
  return datos;
}
