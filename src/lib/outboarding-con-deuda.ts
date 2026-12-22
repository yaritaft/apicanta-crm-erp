import type { Alumno, Cuota, EstadoApp, ID, Pago, SeguimientoAlumno, Venta } from "./types";
import { esOutboarding } from "./outboarding";
import { cubiertoPorCuota } from "./vuelve-a-pagar";

/* ==================================================================
   Alumnos que se fueron debiendo (Aldana, 15/12: «cuando se haga
   outboarding a un alumno que tiene deuda, que me llegue una notificación,
   así la marco incobrable»).

   Pasa a Outboarding quien Servicio da de baja (el Follow Up), pero sus
   cuotas sin pagar seguían «pendientes»: figuraban en lo que falta cobrar,
   en la mora y en la comisión, y nadie de Finanzas se enteraba.

   Esta es LA regla, en los dos lugares que la usan:
     · la base le avisa a Finanzas en la campanita apenas se pasa a
       Outboarding con deuda (supabase/outboarding-con-deuda.sql);
     · Finanzas → Cobros muestra la lista hasta que las cuotas se dan por
       incobrables o se pagan.
   Sus ventas: la enlazada al alumno y las activas de su mismo lead. La deuda:
   cada cuota pendiente de esas ventas con saldo (lo que no se pagó).
   ================================================================== */

export const MOTIVO_OUTBOARDING = "Se dio de baja (Outboarding) sin terminar de pagar";

export interface CuotaAdeudada { cuota: Cuota; saldo: number }
export interface AlumnoConDeuda {
  alumnoId: ID;
  nombre: string;
  followUp: string;
  ventas: Venta[];
  cuotas: CuotaAdeudada[];
  saldo: number;
}

type Datos = Pick<EstadoApp, "ventas" | "cuotas"> & {
  alumnos: readonly Pick<Alumno, "id" | "nombre" | "ventaId" | "leadId">[];
  seguimientos?: readonly Pick<SeguimientoAlumno, "alumnoId" | "followUp">[];
  pagos: readonly Pick<Pago, "cuotaId" | "monto">[];
  devoluciones?: EstadoApp["devoluciones"];
};

const red = (n: number) => Math.round(n * 100) / 100;

/** Los alumnos en Outboarding que todavía deben cuotas, del que más debe al que menos. */
export function alumnosConDeudaEnOutboarding(e: Datos): AlumnoConDeuda[] {
  const followUp = new Map((e.seguimientos ?? []).map((s) => [s.alumnoId, s.followUp] as const));
  const pagado = cubiertoPorCuota(e.pagos, e.devoluciones);
  const cuotasDe = new Map<ID, Cuota[]>();
  for (const c of e.cuotas) if (c.estado === "pendiente") cuotasDe.set(c.ventaId, [...(cuotasDe.get(c.ventaId) ?? []), c]);

  const out: AlumnoConDeuda[] = [];
  for (const a of e.alumnos) {
    const fu = followUp.get(a.id);
    if (!esOutboarding(fu)) continue;
    const ventas = e.ventas.filter((v) => v.estado === "activa" && (v.id === a.ventaId || (a.leadId && v.contactoId === a.leadId)));
    const cuotas: CuotaAdeudada[] = [];
    for (const v of ventas) for (const c of cuotasDe.get(v.id) ?? []) {
      const saldo = red(c.monto - (pagado.get(c.id) ?? 0));
      if (saldo > 0.01) cuotas.push({ cuota: c, saldo });
    }
    if (!cuotas.length) continue;
    cuotas.sort((x, y) => (x.cuota.vence ?? "").localeCompare(y.cuota.vence ?? ""));
    out.push({ alumnoId: a.id, nombre: a.nombre, followUp: fu ?? "", ventas, cuotas, saldo: red(cuotas.reduce((s, c) => s + c.saldo, 0)) });
  }
  return out.sort((x, y) => y.saldo - x.saldo);
}
