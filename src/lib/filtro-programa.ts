import type { EstadoApp, ID, Producto, Venta } from "./types";

/* El filtro «Programa» del Dashboard (Yari, llamada del 08/12).

   Todas las llamadas son para vender la mentoría: no hay llamadas de
   downsell. El downsell es el «manotazo de ahogado» cuando la persona no
   compra la mentoría. Por eso el programa NO divide las llamadas ni los
   leads: divide los cierres. Con «Hackear AI», la llamada que terminó en
   un downsell sigue contando como llamada, pero no como cierre. Así la
   tasa de cierre es la de la mentoría y no la inflan los downsells de 500.

   Un valor del filtro es un producto (su id) o un tipo entero: «tipo:principal»
   (todas las mentorías), «tipo:downsell», «tipo:upsell». */

const TIPO = "tipo:";
type TipoGrupo = "principal" | "downsell" | "upsell";
const GRUPOS: { tipo: TipoGrupo; titulo: string; sub: string }[] = [
  { tipo: "principal", titulo: "Todas las mentorías", sub: "Cualquier programa principal: sin downsells ni upsells" },
  { tipo: "downsell", titulo: "Todos los downsells", sub: "Lo que se vendió cuando no compró la mentoría" },
  { tipo: "upsell", titulo: "Todos los upsells", sub: "Upgrades y extensiones" },
];

export interface OpcionPrograma {
  valor: string;
  titulo: string;
  sub?: string;
}
export interface GrupoProgramas {
  titulo: string;
  opciones: OpcionPrograma[];
}

const TITULO_TIPO: Record<TipoGrupo, string> = { principal: "Mentorías", downsell: "Downsells", upsell: "Upsells" };

/** Las opciones del filtro: los tres grupos y, debajo de cada tipo, los productos que alguna vez se vendieron (el más vendido primero). */
export function opcionesDePrograma(e: EstadoApp): GrupoProgramas[] {
  const vendidas = new Map<ID, number>();
  for (const v of e.ventas) if (v.productoId && v.estado !== "cancelada") vendidas.set(v.productoId, (vendidas.get(v.productoId) ?? 0) + 1);
  const grupos: GrupoProgramas[] = [{ titulo: "Programa", opciones: GRUPOS.map((g) => ({ valor: TIPO + g.tipo, titulo: g.titulo, sub: g.sub })) }];
  for (const tipo of ["principal", "downsell", "upsell"] as const) {
    const ps = e.productos
      .filter((p) => p.tipo === tipo && vendidas.has(p.id))
      .sort((a, b) => (vendidas.get(b.id) ?? 0) - (vendidas.get(a.id) ?? 0) || a.orden - b.orden);
    if (ps.length === 0) continue;
    grupos.push({
      titulo: TITULO_TIPO[tipo],
      opciones: ps.map((p) => ({ valor: p.id, titulo: p.nombre, sub: `${vendidas.get(p.id)} ${vendidas.get(p.id) === 1 ? "venta" : "ventas"} en total` })),
    });
  }
  return grupos;
}

/** Si el valor del filtro existe (un tipo de los tres o un producto que está). */
export function programaValido(e: EstadoApp, valor: string | undefined): boolean {
  if (!valor) return false;
  if (valor.startsWith(TIPO)) return GRUPOS.some((g) => TIPO + g.tipo === valor);
  return e.productos.some((p) => p.id === valor);
}

/** Cómo se llama lo elegido, para el botón y los títulos. */
export function nombreDePrograma(e: EstadoApp, valor: string | undefined): string | null {
  if (!valor) return null;
  if (valor.startsWith(TIPO)) return GRUPOS.find((g) => TIPO + g.tipo === valor)?.titulo ?? null;
  return e.productos.find((p) => p.id === valor)?.nombre ?? null;
}

/** Si la venta es del programa elegido. Sin programa, todas. */
export function ventaDelPrograma(tipoDe: (productoId: ID) => Producto["tipo"] | string | undefined, v: Venta, valor: string | undefined): boolean {
  if (!valor) return true;
  if (!v.productoId) return false;
  if (valor.startsWith(TIPO)) return tipoDe(v.productoId) === valor.slice(TIPO.length);
  return v.productoId === valor;
}
