import type { Gasto, ID, MiembroEquipo } from "./types";

/* ==================================================================
   Un gasto de la empresa que alguien pagó de SU bolsillo.

   Aldana (29/12): Yari pagó el estudio de grabación con su plata y ella pagó
   otro con sus pesos y Yari se lo devolvió por Mercury. Ninguno de los dos se
   podía cargar: la app sólo sabía preguntar «¿de qué cuenta de la empresa
   salió?», y de una cuenta de la empresa no salió.

   El gasto es de la empresa igual (resta en su categoría y en su mes). Lo que
   cambia es quién puso la plata y cómo se le devuelve:

     · honorarios  no se le transfiere nada: se descuenta de lo que ya gastó en
                   «Honorarios del CEO». Es lo del CEO. No mueve ninguna cuenta.
     · devuelto    ya se le transfirió: la plata salió de la caja, pero el día y
                   de la cuenta de la DEVOLUCIÓN, y por lo que se le devolvió.
                   Para la caja es un gasto como cualquier otro.
     · a-devolver  todavía no: resta en el estado de resultados, no mueve la caja
                   y queda dicho que se le debe.

   Vive en `extra.bolsillo` del gasto. El descuento en honorarios es una segunda
   fila, negativa, atada a la primera (`extra.bolsilloDe`): nace, cambia y se
   borra con el gasto (lib/store.ts), nunca suelta.

   Sin React ni red.
   ================================================================== */

export type ComoSeDevuelve = "honorarios" | "devuelto" | "a-devolver";

export interface Bolsillo {
  miembroId?: ID;
  nombre: string;
  como: ComoSeDevuelve;
}

type ConExtra = { extra?: Record<string, unknown> };

const COMO: readonly ComoSeDevuelve[] = ["honorarios", "devuelto", "a-devolver"];

/** Quién puso la plata de este gasto y cómo se le devuelve; null si salió de una cuenta de la empresa. */
export function bolsilloDe(g: ConExtra): Bolsillo | null {
  const b = g.extra?.bolsillo as Partial<Bolsillo> | undefined;
  if (!b || typeof b !== "object" || !COMO.includes(b.como as ComoSeDevuelve)) return null;
  return { nombre: typeof b.nombre === "string" ? b.nombre : "", como: b.como as ComoSeDevuelve, ...(typeof b.miembroId === "string" ? { miembroId: b.miembroId } : {}) };
}

/** El gasto del que esta fila es el descuento en honorarios (undefined: no es un descuento). */
export const descuentoDe = (g: ConExtra): ID | undefined =>
  (typeof g.extra?.bolsilloDe === "string" && g.extra.bolsilloDe) || undefined;

export const esDescuentoDeBolsillo = (g: ConExtra): boolean => Boolean(descuentoDe(g));

/** ¿Este gasto no movió ninguna cuenta de la empresa? Lo pagó alguien de su bolsillo y no se le devolvió (todavía, o porque baja sus honorarios).
 *  Es la única regla: la usan la caja, el arqueo, los avisos de «sin cuenta» y Transacciones. */
export function noSalioDeLaCaja(g: ConExtra): boolean {
  if (esDescuentoDeBolsillo(g)) return true;
  const b = bolsilloDe(g);
  return Boolean(b) && b!.como !== "devuelto";
}

/** Cómo se le devuelve si no se dice otra cosa: al CEO se le descuenta de sus honorarios; a cualquier otro se le transfiere. */
export const comoPorDefecto = (m: Pick<MiembroEquipo, "rol"> | undefined): ComoSeDevuelve => (m?.rol === "ceo" ? "honorarios" : "devuelto");

/** Las maneras de devolvérselo a esa persona. Sólo el CEO tiene honorarios de los que descontar. Si la plata ya salió del banco, sólo queda «ya se le devolvió». */
export function manerasDeDevolver(m: Pick<MiembroEquipo, "rol"> | undefined, yaSalioDelBanco = false): ComoSeDevuelve[] {
  if (yaSalioDelBanco) return ["devuelto"];
  return m?.rol === "ceo" ? ["honorarios", "devuelto", "a-devolver"] : ["devuelto", "a-devolver"];
}

export const CATEGORIA_HONORARIOS_CEO = "Honorarios del CEO";
export const idDelDescuento = (gastoId: ID): ID => `${gastoId}_bolsillo`;

/** La fila que baja lo gastado en honorarios del CEO por lo que puso; null si a este gasto no le corresponde. */
export function descuentoEnHonorarios(g: Gasto): Gasto | null {
  const b = bolsilloDe(g);
  if (!b || b.como !== "honorarios") return null;
  const { montoOriginal, monedaOriginal, tipoCambio } = g.extra ?? {};
  return {
    id: idDelDescuento(g.id),
    categoria: CATEGORIA_HONORARIOS_CEO, grupo: "dueno",
    concepto: `Lo puso ${b.nombre || "el CEO"} de su bolsillo: ${g.concepto}`,
    monto: -g.monto, moneda: g.moneda,
    fecha: g.fecha,
    /* null y no undefined: si el gasto vuelve a tener una sola fecha, la base tiene que borrar la otra. */
    fechaPago: (g.fechaPago ?? null) as unknown as undefined,
    recurrente: false,
    proveedor: b.nombre || undefined,
    notas: "Se descuenta de los honorarios porque lo pagó con su plata. Cambia y se borra junto con ese gasto.",
    creadoEn: g.creadoEn,
    extra: {
      bolsilloDe: g.id,
      ...(b.miembroId ? { proveedorEquipoId: b.miembroId } : {}),
      ...(montoOriginal !== undefined ? { montoOriginal, monedaOriginal, tipoCambio } : {}),
    },
  };
}

/** Deja el descuento de cada gasto tocado como tiene que estar: lo crea, lo corrige o lo saca. Devuelve la lista y lo que hay que escribir. */
export function sincronizarDescuentos(gastos: readonly Gasto[], tocados: readonly ID[]): { gastos: Gasto[]; guardar: Gasto[]; borrar: ID[] } {
  const ids = new Set(tocados);
  const quiero = new Map<ID, Gasto>();
  for (const g of gastos) {
    if (!ids.has(g.id)) continue;
    const d = descuentoEnHonorarios(g);
    if (d) quiero.set(d.id, d);
  }
  const borrar = gastos.filter((g) => { const de = descuentoDe(g); return de !== undefined && ids.has(de) && !quiero.has(g.id); }).map((g) => g.id);
  if (quiero.size === 0 && borrar.length === 0) return { gastos: gastos as Gasto[], guardar: [], borrar: [] };
  const fuera = new Set(borrar);
  const habia = new Set<ID>();
  const lista = gastos.filter((g) => !fuera.has(g.id)).map((g) => {
    const d = quiero.get(g.id);
    if (d) habia.add(g.id);
    return d ?? g;
  });
  const nuevos = [...quiero.values()].filter((d) => !habia.has(d.id));
  return { gastos: [...nuevos, ...lista], guardar: [...quiero.values()], borrar };
}

/** El gasto que se edita o se borra al tocar esta fila: el descuento en honorarios lleva al gasto del que sale. */
export const gastoQueManda = (gastos: readonly Gasto[], g: Gasto): Gasto => {
  const de = descuentoDe(g);
  return (de && gastos.find((x) => x.id === de)) || g;
};

/** Lo que se le debe a quien puso plata y todavía no se le devolvió, del más viejo al más nuevo. */
export function porDevolver(gastos: readonly Gasto[]): Gasto[] {
  return gastos.filter((g) => bolsilloDe(g)?.como === "a-devolver").sort((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha));
}

/** Cómo se dice en una fila de Transacciones: «Lo puso Yari», «Baja los honorarios». */
export function estadoDeBolsillo(g: ConExtra): string | null {
  if (esDescuentoDeBolsillo(g)) return "Baja los honorarios";
  const b = bolsilloDe(g);
  if (!b) return null;
  const quien = b.nombre.split(" ")[0] || "alguien";
  return b.como === "honorarios" ? `Lo puso ${quien}` : b.como === "devuelto" ? `Se le devolvió a ${quien}` : `Falta devolvérselo a ${quien}`;
}

/** Lo que hace este gasto con la plata, dicho en una línea. */
export function explicacionDeBolsillo(g: ConExtra): string | null {
  const b = bolsilloDe(g);
  if (!b) return null;
  const quien = b.nombre || "alguien del equipo";
  if (b.como === "honorarios") return `Lo pagó ${quien} con su plata: no salió de ninguna cuenta de la empresa y se descuenta de los honorarios del CEO.`;
  if (b.como === "devuelto") return `Lo pagó ${quien} con su plata y ya se le devolvió: de la caja salió la devolución. No es un pago de sueldo.`;
  return `Lo pagó ${quien} con su plata y todavía no se le devolvió: cuenta como gasto, pero de la caja no salió nada.`;
}

/** Lo que se dice antes de borrar un gasto: con uno que se descontaba de los honorarios se va también ese descuento. */
export const textoDeBorrarGasto = (g: Pick<Gasto, "concepto" | "extra"> | null): string => {
  const que = `Se borra «${g?.concepto ?? ""}» y el estado de resultados se recalcula.`;
  return g && bolsilloDe(g)?.como === "honorarios" ? `${que} También se va lo que bajaba de los honorarios de ${bolsilloDe(g)?.nombre || "el CEO"}.` : que;
};
