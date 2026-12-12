import type { SupabaseClient } from "@supabase/supabase-js";
import { anular, programasGuardados } from "./contratos-servidor";
import { anularUno, avisar } from "./contratos-de-baja-servidor";
import { avisoDeLaReservaIncobrable, avisoParaQuienLoDioPorIncobrable, contratoAnulable, MOTIVO_RESERVA_INCOBRABLE } from "./contratos-de-baja";
import { programaPorId } from "./programas";
import { reservaCerradaPorIncobrable } from "./reservas";
import type { Contrato } from "./contratos";
import type { Cuota } from "./types";

/* ==================================================================
   Una reserva dada por incobrable anula su contrato sin firmar (Liliana, 11/12; la regla y el porqué: lib/contratos-de-baja.ts).

   anularPorIncobrable: si la venta es sólo la reserva pagada y lo que faltaba quedó cancelado como incobrable, anula en PandaDoc los contratos
   de esa venta que no se firmaron y le avisa a Customer Success. La llaman /api/contratos/incobrable (apenas se marca, desde la pantalla) y la
   pasada de cada hora (api/cron/contratos). Sólo los contratos atados a esa venta: los mandados a mano desde PandaDoc sin venta no se tocan
   (podrían ser de una compra nueva). Sin accesos que sacar: con sólo la reserva no se dan.
   ================================================================== */

type Anular = typeof anular;
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface ResultadoIncobrable {
  ventaId: string;
  anulados: string[];
  noAnulados: { id: string; error: string }[];
  avisado: boolean;
  aviso: { texto: string; error: boolean } | null;
}

export async function anularPorIncobrable(db: SupabaseClient, ventaId: string, opciones: { quien: string; anularFn?: Anular }): Promise<ResultadoIncobrable | null> {
  const anularFn = opciones.anularFn ?? anular;
  const v = await db.from("ventas").select('id, estado, "contactoId", "contactoNombre"').eq("id", ventaId).maybeSingle();
  if (v.error) throw new Error(`ventas: ${v.error.message}`);
  const venta = v.data as { id: string; estado: string; contactoId: string | null; contactoNombre: string | null } | null;
  /* La venta dada de baja ya la resuelve la baja (contratos-de-baja-servidor.ts). */
  if (!venta || venta.estado !== "activa") return null;
  const cu = await db.from("cuotas").select("monto, esReserva, estado, notas").eq("ventaId", ventaId);
  if (cu.error) throw new Error(`cuotas: ${cu.error.message}`);
  if (!reservaCerradaPorIncobrable((cu.data ?? []) as Pick<Cuota, "monto" | "esReserva" | "estado" | "notas">[])) return null;

  const r = await db.from("contratos").select("*").eq("ventaId", ventaId);
  if (r.error) throw new Error(`contratos: ${r.error.message}`);
  const abiertos = ((r.data ?? []) as Contrato[]).filter((c) => contratoAnulable(c.estado));
  const salida: ResultadoIncobrable = { ventaId, anulados: [], noAnulados: [], avisado: false, aviso: null };
  if (!abiertos.length) return salida;

  const al = await db.from("alumnos").select('id, nombre, "leadId"').eq("ventaId", ventaId).limit(1);
  const alumno = ((al.data ?? []) as { id: string; nombre: string | null; leadId: string | null }[])[0] ?? null;
  const nombre = alumno?.nombre || venta.contactoNombre || "la persona";
  const { programas } = await programasGuardados(db);
  const programaDe = (c: Contrato) => programaPorId(programas, c.programa)?.nombre ?? c.plantillaNombre ?? c.programa;
  const anuladosProgramas: string[] = [], noAnuladosProgramas: string[] = [];
  for (const c of abiertos) {
    const error = await anularUno(db, c, MOTIVO_RESERVA_INCOBRABLE, opciones.quien, anularFn);
    if (error) { salida.noAnulados.push({ id: c.id, error }); noAnuladosProgramas.push(programaDe(c)); }
    else { salida.anulados.push(c.id); anuladosProgramas.push(programaDe(c)); }
  }

  const aviso = avisoDeLaReservaIncobrable({ nombre, anulados: anuladosProgramas, noAnulados: noAnuladosProgramas });
  if (aviso) {
    salida.avisado = await avisar(db, { ventaId, contactoId: alumno?.leadId ?? venta.contactoId ?? alumno?.id ?? null, nombre, ...aviso });
    if (anuladosProgramas.length) {
      await db.from("actividad").insert({
        id: `act_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, accion: "actualizo", actor: "Incobrable automático",
        entidad: "transaccion", entidadId: ventaId, titulo: nombre, fecha: new Date().toISOString(),
        detalle: `${MOTIVO_RESERVA_INCOBRABLE}: se anuló su contrato sin firmar (${anuladosProgramas.join(", ")}).`,
      });
    }
  }
  salida.aviso = avisoParaQuienLoDioPorIncobrable({ anulados: salida.anulados.length, noAnulados: salida.noAnulados.length, avisado: salida.avisado });
  return salida;
}

/** La pasada de cada hora: las ventas con un contrato todavía abierto, por si el pedido de la pantalla no salió. Una venta que no es una reserva
 *  incobrable no se toca (anularPorIncobrable lo mira en la base). */
export async function pasarIncobrables(db: SupabaseClient, deps: { anularFn?: Anular } = {}): Promise<{ revisadas: number; hechas: ResultadoIncobrable[] }> {
  const r = await db.from("contratos").select("ventaId, estado").in("estado", ["creando", "borrador", "enviado", "visto", "error"]).limit(1000);
  if (r.error) throw new Error(`contratos: ${r.error.message}`);
  const ids = [...new Set(((r.data ?? []) as { ventaId: string | null }[]).map((c) => c.ventaId).filter((x): x is string => Boolean(x)))];
  const hechas: ResultadoIncobrable[] = [];
  for (const id of ids) {
    try {
      const x = await anularPorIncobrable(db, id, { quien: "pasada de cada hora", ...deps });
      if (x && (x.anulados.length || x.noAnulados.length)) hechas.push(x);
    } catch (e) {
      console.error("[incobrable]", id, mensajeDe(e));
    }
  }
  return { revisadas: ids.length, hechas };
}
