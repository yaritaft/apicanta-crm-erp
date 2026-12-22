import { mesesDePrograma } from "./clientes-cs";
import { mesesValidos, textoMeses } from "./contratos";
import { esProgramaDownsell, programaDeProducto, type Programa } from "./programas";
import type { ID } from "./types";

/* ==================================================================
   Los meses de servicio son de la VENTA, no del programa (Liliana, 22/12).

   Rafael Landa terminó sus 3 meses de Hackear AI el 15/12 y el 22/12 Dante
   le vendió más mentoría por US$ 500. No había dónde decir por cuánto
   tiempo: el programa decía 3 meses (Hackear AI 3, Biz 6, Principals 12),
   la ficha le reinició 3 meses y el contrato tenía «3 (tres) meses» escrito
   a mano en la plantilla. Lili no podía mandarle el contrato correcto y
   Manuel y ella leyeron dos cosas distintas de la misma venta.

   Ahora:
   - la venta guarda sus meses (`extra.meses`) cuando no son los del
     programa; sin dato, valen los del programa (las ventas de siempre no
     cambian);
   - de ahí salen la «Duración» de la ficha (la base: supabase/
     meses-de-la-venta-22-12.sql) y [Venta.Meses] del contrato;
   - un contrato con meses distintos de los del programa no sale si la
     plantilla no tiene [Venta.Meses]: saldría diciendo otra duración.
   ================================================================== */

/** Los meses guardados en la venta, o null si no se eligieron (valen los del programa). */
export function mesesGuardados(extra: Record<string, unknown> | null | undefined): number | null {
  const n = extra?.meses;
  return mesesValidos(n) ? n : null;
}

/** ¿El programa se vende por meses? Los Downsell (contenido grabado, el MID con su mes fijo) y las extensiones no: su contrato no lleva duración. */
export const programaPorMeses = (programa: Pick<Programa, "id"> | null | undefined): programa is Programa =>
  Boolean(programa) && !esProgramaDownsell(programa!.id);

/** Los meses que dura el programa vendido (los de la plantilla del contrato), o null si no se vende por meses. */
export function mesesDelPrograma(programa: Pick<Programa, "id" | "nombre"> | null | undefined): number | null {
  return programaPorMeses(programa) ? mesesDePrograma(programa.nombre) : null;
}

/** Los meses de esa venta: los elegidos o, sin elegir, los del programa. Null si el servicio no se vende por meses. */
export function mesesDeLaVenta(
  venta: { productoId?: ID | null; extra?: Record<string, unknown> | null },
  programas: Programa[],
): number | null {
  const programa = programaDeProducto(programas, venta.productoId ?? null);
  const delPrograma = mesesDelPrograma(programa);
  if (delPrograma === null) return null;
  return mesesGuardados(venta.extra) ?? delPrograma;
}

/** Lo que se guarda en `extra` al elegir los meses: nada si son los del programa (la venta queda como siempre). */
export function extraConMeses(extra: Record<string, unknown> | null | undefined, meses: number | null, delPrograma: number | null): Record<string, unknown> {
  const { meses: _antes, ...resto } = extra ?? {};
  return mesesValidos(meses) && delPrograma !== null && meses !== delPrograma ? { ...resto, meses } : resto;
}

/** «1 mes», «3 meses» (para la pantalla). */
export const mesesCorto = (n: number): string => `${n} ${n === 1 ? "mes" : "meses"}`;

/** Por qué no puede salir el contrato con esos meses, o null si puede. `tieneVariable`: si la plantilla tiene [Venta.Meses]
    (null: no se pudo leer la plantilla). Con los meses del programa sale siempre: la plantilla ya dice esos. */
export function frenoPorMeses(p: { meses: number | null; delPrograma: number | null; programa: string; plantilla: string; tieneVariable: boolean | null }): string | null {
  if (p.meses === null || p.delPrograma === null || p.meses === p.delPrograma || p.tieneVariable === true) return null;
  if (p.tieneVariable === null) {
    return `La venta es por ${mesesCorto(p.meses)} y no pudimos leer la plantilla «${p.plantilla}» para ver si lo dice. Probá de nuevo en un momento.`;
  }
  return `La venta es por ${mesesCorto(p.meses)} y la plantilla «${p.plantilla}» dice ${mesesCorto(p.delPrograma)} escritos a mano: el contrato saldría `
    + `con otra duración. Hasta que en PandaDoc se cambie ese «${textoMeses(p.delPrograma)}» por la variable [Venta.Meses], este contrato no sale desde la app.`;
}
