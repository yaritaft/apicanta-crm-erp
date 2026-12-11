import type { EstadoApp, ID, Venta } from "./types";
import { alumnoDeVenta, renuevaElPrograma } from "./alumnos";
import { diaDeNegocio } from "./dia-negocio";

/* ==================================================================
   Quiénes renovaron (Liliana, 11/12: «Renovaron: 0 no es real; hubo varios
   alumnos que hicieron upgrades o renovaciones de contrato, es decir, que
   tienen más de una compra»).

   Antes «Renovaron» contaba las llamadas de resell de ESTE mes que decían
   «renueva» o «upgrade»: dependía de que el closer cargara el estado de la
   llamada y se vaciaba el 1.º de cada mes. Ahora sale de las compras, que es
   lo que pasó de verdad: renovó quien, después de su primera compra de un
   programa, compró otra que renueva el programa (la misma regla con la que la
   ficha corre su inicio, lib/alumnos.ts → renuevaElPrograma: un principal o un
   upsell, como Hackear AI, Principals, Upgrade AI o la Resell Mentoría). No
   cuentan los eventos (Mastermind, cenas), la extensión del MID ni pasar a
   Downsell; sí cuenta pasar DEL Downsell al programa completo (es un upgrade).
   Las compras canceladas o reembolsadas no cuentan.
   ================================================================== */

export interface RenovacionesDeAlumno {
  alumnoId: ID;
  /* Sus compras de un programa, de la más vieja a la más nueva. */
  compras: Venta[];
  /* Las que renovaron (todas menos la primera que cuente), con su día. */
  renovaciones: { venta: Venta; dia: string }[];
}

const deUnPrograma = (e: Pick<EstadoApp, "productos">, v: Venta) => {
  const tipo = e.productos.find((p) => p.id === v.productoId)?.tipo;
  return v.estado === "activa" && (tipo === "principal" || tipo === "upsell" || tipo === "downsell");
};

/** Por alumno, sus compras y cuáles renovaron. Sólo trae a los que compraron algo. */
export function renovacionesPorAlumno(e: EstadoApp): Map<ID, RenovacionesDeAlumno> {
  const porAlumno = new Map<ID, Venta[]>();
  for (const v of e.ventas) {
    if (!deUnPrograma(e, v)) continue;
    const a = alumnoDeVenta(e, v);
    if (!a) continue;
    porAlumno.set(a.id, [...(porAlumno.get(a.id) ?? []), v]);
  }
  const res = new Map<ID, RenovacionesDeAlumno>();
  for (const [alumnoId, ventas] of porAlumno) {
    const compras = [...ventas].sort((x, y) => x.fecha.localeCompare(y.fecha) || x.id.localeCompare(y.id));
    const renovaciones = compras.slice(1).filter((v) => renuevaElPrograma(e, v)).map((venta) => ({ venta, dia: diaDeNegocio(venta.fecha) }));
    res.set(alumnoId, { alumnoId, compras, renovaciones });
  }
  return res;
}

export interface NumerosDeRenovacion {
  /* Alumnos que renovaron alguna vez (o hicieron un upgrade). */
  alumnos: number;
  /* Cuántas renovaciones en total (uno puede haber renovado dos veces). */
  veces: number;
  /* Renovaciones con fecha en el mes de `hoy`. */
  esteMes: number;
}

export function numerosDeRenovacion(porAlumno: ReadonlyMap<ID, RenovacionesDeAlumno>, hoy: string): NumerosDeRenovacion {
  const mes = hoy.slice(0, 7);
  let alumnos = 0, veces = 0, esteMes = 0;
  for (const r of porAlumno.values()) {
    if (!r.renovaciones.length) continue;
    alumnos += 1;
    veces += r.renovaciones.length;
    esteMes += r.renovaciones.filter((x) => x.dia.startsWith(mes)).length;
  }
  return { alumnos, veces, esteMes };
}
