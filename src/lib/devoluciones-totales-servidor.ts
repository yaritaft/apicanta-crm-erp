import type { SupabaseClient } from "@supabase/supabase-js";
import { devolvibleDeVenta } from "./devoluciones";
import {
  CLAVE_BAJA_POR_DEVOLUCION, CLAVE_CUOTAS_DE_LA_BAJA, CLAVE_ESTADO_ANTES_DE_LA_BAJA,
} from "./contratos-de-baja";
import { avisar, salidaPorBaja, type ResultadoBaja } from "./contratos-de-baja-servidor";
import type { Devolucion, EstadoApp } from "./types";
import { vuelveAPagarDe, cubiertoPorCuota } from "./vuelve-a-pagar";

/* ==================================================================
   Devolver todo = dar de baja (Liliana, 15/12: un alumno que entró, firmó, recibió sus accesos y a las horas pidió el reembolso).

   Lo que pasó: Whop informó el reembolso, Aldana lo confirmó en la pantalla de devoluciones y la devolución quedó registrada, pero la
   venta siguió «activa» (el switch «Dar de baja la venta» estaba apagado) y nadie le avisó a Servicio: el alumno conservó todos sus
   accesos hasta que Lili se enteró por Slack y se los sacó a mano.

   Dos defensas del lado del servidor, para que no dependa de que alguien se acuerde de un switch:

   1. pasarDevolucionesTotales (la pasada de cada hora): una venta activa a la que ya se le devolvió TODO lo cobrado se da de baja sola,
      como si se hubiera marcado «Dar de baja la venta» (venta reembolsada, cuotas pendientes canceladas, alumno en baja) y sigue la
      salida de siempre: contrato sin firmar anulado, accesos de la app sacados y aviso a Customer Success. Sólo mira devoluciones
      posteriores a la publicación y una venta se da de baja sola UNA vez: si alguien la reactiva a propósito, no se vuelve a bajar.
   2. avisarReembolsosDePasarela: apenas la pasarela informa un reembolso de una venta con alumno, Customer Success recibe el aviso
      («está por salir plata, revisá sus accesos») sin esperar a que Finanzas lo confirme.
   ================================================================== */

/* Las devoluciones anteriores a esto no se miran: lo viejo se resolvió a mano y no se toca solo. */
export const DESDE_BAJAS_POR_DEVOLUCION = "2026-12-15T00:00:00.000Z";

const VIGENTES = ["pendiente", "dado", "entro"];
const ahoraIso = () => new Date().toISOString();
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const idActividad = () => `act_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

interface VentaFila { id: string; estado: string; contactoId: string | null; contactoNombre: string | null; fecha: string | null; extra: Record<string, unknown> | null }

/** Lo que haría falta para dar de baja una venta con todo devuelto; null si no corresponde. Puro: lo prueban los tests. */
export function bajaQueCorresponde(
  venta: Pick<VentaFila, "id" | "estado" | "extra">,
  e: Pick<EstadoApp, "pagos" | "cuotas"> & { devoluciones: Devolucion[] },
  hastaIso: string = ahoraIso(),
): { devolucionIds: string[]; cuotasACancelar: string[] } | null {
  if (venta.estado !== "activa") return null;
  /* Ya se dio de baja sola alguna vez y alguien la reactivó: es una decisión de una persona, no se pisa. */
  if (venta.extra?.[CLAVE_BAJA_POR_DEVOLUCION]) return null;
  /* Se devolvió para que vuelva a pagar de otra forma (lib/vuelve-a-pagar.ts): no se va, se le vuelve a cobrar. */
  if (e.devoluciones.some((x) => x.ventaId === venta.id && (x.estado ?? "confirmada") === "confirmada" && vuelveAPagarDe(x))) return null;
  const d = devolvibleDeVenta(e, venta.id, hastaIso);
  if (!(d.cobrado > 0) || !(d.devuelto > 0) || d.queda > 0.009) return null;
  const pagado = cubiertoPorCuota(e.pagos, e.devoluciones);
  return {
    devolucionIds: e.devoluciones.filter((x) => x.ventaId === venta.id && (x.estado ?? "confirmada") === "confirmada").map((x) => x.id),
    cuotasACancelar: e.cuotas.filter((c) => c.ventaId === venta.id && c.estado === "pendiente" && (pagado.get(c.id) ?? 0) < 0.01).map((c) => c.id),
  };
}

export interface ResultadoDeTotales { ventaId: string; baja: ResultadoBaja | null }

async function darDeBajaLaVenta(
  db: SupabaseClient, venta: VentaFila, plan: { devolucionIds: string[]; cuotasACancelar: string[] }, nombre: string,
): Promise<boolean> {
  const bajaEn = ahoraIso();
  /* Sólo si sigue activa: si otro proceso la dio de baja un instante antes, no se pisa. */
  const up = await db.from("ventas").update({
    estado: "reembolsada",
    extra: { ...(venta.extra ?? {}), [CLAVE_CUOTAS_DE_LA_BAJA]: plan.cuotasACancelar, bajaEn, [CLAVE_BAJA_POR_DEVOLUCION]: plan.devolucionIds },
  }).eq("id", venta.id).eq("estado", "activa").select("id");
  if (up.error) throw new Error(`ventas: ${up.error.message}`);
  if (!(up.data ?? []).length) return false;

  if (plan.cuotasACancelar.length) {
    const c = await db.from("cuotas").update({ estado: "cancelada" }).in("id", plan.cuotasACancelar);
    if (c.error) throw new Error(`cuotas: ${c.error.message}`);
  }

  /* El servicio de la persona: si tiene OTRA venta activa pasa a esa (como efectoDeBaja en la pantalla); si no, a baja. */
  const alumnos = await db.from("alumnos").select("id, estado, extra").eq("ventaId", venta.id);
  if (alumnos.error) throw new Error(`alumnos: ${alumnos.error.message}`);
  let vigente: { id: string } | null = null;
  if (venta.contactoId) {
    const o = await db.from("ventas").select("id, fecha").eq("contactoId", venta.contactoId).eq("estado", "activa").neq("id", venta.id)
      .order("fecha", { ascending: false }).limit(1);
    if (o.error) throw new Error(`ventas: ${o.error.message}`);
    vigente = ((o.data ?? []) as { id: string }[])[0] ?? null;
  }
  for (const a of (alumnos.data ?? []) as { id: string; estado: string; extra: Record<string, unknown> | null }[]) {
    const extra = a.extra ?? {};
    if (vigente) {
      const r = await db.from("alumnos").update({ ventaId: vigente.id, extra: { ...extra, ventaAntesDeLaBaja: venta.id } }).eq("id", a.id);
      if (r.error) throw new Error(`alumnos: ${r.error.message}`);
    } else if (a.estado !== "baja") {
      const r = await db.from("alumnos").update({ estado: "baja", extra: { ...extra, [CLAVE_ESTADO_ANTES_DE_LA_BAJA]: a.estado } }).eq("id", a.id);
      if (r.error) throw new Error(`alumnos: ${r.error.message}`);
    }
  }

  await db.from("actividad").insert({
    id: idActividad(), accion: "actualizo", actor: "Baja automática", entidad: "transaccion", entidadId: venta.id, titulo: nombre, fecha: bajaEn,
    detalle: "Se le devolvió todo lo cobrado: la venta pasó a reembolsada, sus cuotas pendientes se cancelaron y el alumno quedó de baja.",
  });
  return true;
}

/** La pasada de cada hora: las ventas activas a las que ya se les devolvió todo. */
export async function pasarDevolucionesTotales(
  db: SupabaseClient, ahora = new Date(), deps: Parameters<typeof salidaPorBaja>[2] extends infer O ? Partial<Omit<NonNullable<O>, "quien">> : never = {},
): Promise<{ revisadas: number; hechas: ResultadoDeTotales[] }> {
  const mes = new Date(ahora.getTime() - 31 * 24 * 3600 * 1000).toISOString();
  const desde = mes > DESDE_BAJAS_POR_DEVOLUCION ? mes : DESDE_BAJAS_POR_DEVOLUCION;
  const r = await db.from("devoluciones").select("ventaId").eq("estado", "confirmada").not("ventaId", "is", null).gte("creadoEn", desde);
  if (r.error) throw new Error(`devoluciones: ${r.error.message}`);
  const ids = [...new Set(((r.data ?? []) as { ventaId: string }[]).map((x) => x.ventaId))];
  const hechas: ResultadoDeTotales[] = [];
  for (const id of ids) {
    try {
      const v = await db.from("ventas").select('id, estado, "contactoId", "contactoNombre", fecha, extra').eq("id", id).maybeSingle();
      if (v.error) throw new Error(`ventas: ${v.error.message}`);
      const venta = v.data as VentaFila | null;
      if (!venta || venta.estado !== "activa" || venta.extra?.[CLAVE_BAJA_POR_DEVOLUCION]) continue;
      const cuotas = await db.from("cuotas").select("id, ventaId, estado").eq("ventaId", id);
      if (cuotas.error) throw new Error(`cuotas: ${cuotas.error.message}`);
      const cuotaIds = ((cuotas.data ?? []) as { id: string }[]).map((c) => c.id);
      const pagos = cuotaIds.length ? await db.from("pagos").select("cuotaId, monto, fecha").in("cuotaId", cuotaIds) : { data: [], error: null };
      if (pagos.error) throw new Error(`pagos: ${pagos.error.message}`);
      const devs = await db.from("devoluciones").select("id, ventaId, monto, fecha, estado, creadoEn, extra").eq("ventaId", id);
      if (devs.error) throw new Error(`devoluciones: ${devs.error.message}`);
      const plan = bajaQueCorresponde(venta, {
        pagos: (pagos.data ?? []) as never, cuotas: (cuotas.data ?? []) as never, devoluciones: (devs.data ?? []) as never,
      }, ahora.toISOString());
      if (!plan) continue;
      const nombre = venta.contactoNombre || "la persona";
      if (!(await darDeBajaLaVenta(db, venta, plan, nombre))) continue;
      const baja = await salidaPorBaja(db, id, { quien: "devolución total", ...deps });
      hechas.push({ ventaId: id, baja });
    } catch (e) {
      console.error("[devolución total]", id, mensajeDe(e));
    }
  }
  return { revisadas: ids.length, hechas };
}

const plata = (n: number, moneda: string) => `${moneda} ${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

/** Apenas la pasarela informa un reembolso (todavía propuesta): Customer Success se entera de que a ese alumno le están devolviendo la plata. */
export async function avisarReembolsosDePasarela(db: SupabaseClient, nuevas: Pick<Devolucion, "ventaId" | "monto" | "moneda" | "proveedor">[]): Promise<number> {
  let avisados = 0;
  for (const n of nuevas) {
    try {
      if (!n.ventaId) continue;
      const v = await db.from("ventas").select('id, estado, "contactoId", "contactoNombre"').eq("id", n.ventaId).maybeSingle();
      if (v.error || !v.data) continue;
      const venta = v.data as Pick<VentaFila, "id" | "estado" | "contactoId" | "contactoNombre">;
      if (venta.estado !== "activa") continue;
      const al = await db.from("alumnos").select('id, nombre, estado, "leadId"').eq("ventaId", venta.id).limit(1);
      const alumno = ((al.data ?? []) as { id: string; nombre: string | null; estado: string; leadId: string | null }[])[0];
      if (!alumno || alumno.estado === "baja") continue;
      const acc = await db.from("accesos_alumno").select("id").eq("alumnoId", alumno.id).in("estado", VIGENTES);
      const conAccesos = (acc.data ?? []).length;
      const nombre = alumno.nombre || venta.contactoNombre || "el alumno";
      const quien = n.proveedor ? `La pasarela (${n.proveedor})` : "La pasarela";
      const ok = await avisar(db, {
        ventaId: venta.id, contactoId: alumno.leadId ?? venta.contactoId ?? alumno.id, nombre,
        titulo: `Le están devolviendo la plata a ${nombre}`,
        cuerpo: `${quien} informó un reembolso de ${plata(n.monto, n.moneda)} de ${nombre}. Todavía lo tiene que confirmar Finanzas. `
          + (conAccesos ? `Tiene ${conAccesos === 1 ? "1 acceso dado" : `${conAccesos} accesos dados`} por la app: si se devuelve todo, la app lo da de baja y se los saca sola. Revisalo por si hay accesos que se dieron a mano.`
            : "No tiene accesos dados por la app; si se dieron a mano, revisalos."),
      });
      if (ok) avisados++;
    } catch (e) {
      console.error("[reembolso de pasarela] no se pudo avisar", mensajeDe(e));
    }
  }
  return avisados;
}
