import type { BajaSoftware, EstadoApp, Gasto } from "./types";
import { diaDeNegocio } from "./dia-negocio";

/* ==================================================================
   Software: cada herramienta que se paga, si sigue activa o se dio de baja,
   y la alarma si vuelve a cobrar después de la baja.

   «Yari dio de baja un montón de cosas y estaría bueno que quede registrado
   que eso se dio de baja… y que el sistema nos alerte en caso de que vuelva a
   ingresar un movimiento de ese software» (Aldana, 15/12).

   El software no se carga a mano: lo trae la tarjeta de Mercury (Plaid) cargo
   por cargo, cada uno con el nombre como lo escribe el comercio. Por eso la
   herramienta sale de agrupar los gastos de Software por su nombre «limpio»
   (claveSoftware: «ZAPIER.COM/CHARGE» y «Zapier» son la misma) y la baja es
   lo único que se guarda (tabla bajas_software).

   La alarma está en dos lados, a propósito:
   - acá, para la pantalla y el número del menú;
   - en la base (supabase/bajas-software.sql), un disparador sobre gastos que
     escribe el aviso de la campanita apenas entra el cobro, aunque nadie
     tenga la app abierta. Las dos usan la MISMA limpieza del nombre: si se
     cambia una, se cambia la otra (pruebas/software.test.ts lo fija).

   Sin React ni base: lo usan la pantalla, el menú y las pruebas.
   ================================================================== */

export const CATEGORIA_SOFTWARE = "Software";

/* Cuántos meses para atrás se mira para armar la lista: una herramienta que no
   cobra hace más de un año ya no es parte del día a día. */
const MESES_LISTA = 12;
/* El «por mes» es el promedio de los últimos 3 meses completos más el actual. */
const DIAS_PROMEDIO = 90;

const r2 = (n: number) => Math.round(n * 100) / 100;

/* Nombres que no son una herramienta: los renglones resumidos de la planilla vieja (ene–ago 2026, «Software» con el total del
   mes) y los genéricos. Se ven en Gastos, pero acá no se pueden dar de baja. */
const GENERICAS = new Set(["software", "softwares", "suscripcion", "suscripciones", "licencias", "varios", "otros"]);

/** El nombre de una herramienta, limpio para comparar: sin mayúsculas, tildes, «.com», «/charge», «Pago - »,
    aclaraciones entre paréntesis ni espacios. «ZAPIER.COM/CHARGE» → «zapier», «Open AI» → «openai»,
    «PLUS.EXCALIDRAW.COM» → «excalidraw», «Pago - Nexus App» → «nexusapp». La misma cuenta que clave_software() en SQL. */
export function claveSoftware(nombre: string | undefined | null): string {
  let s = (nombre ?? "").toLowerCase()
    .replace(/[áàä]/g, "a").replace(/[éèë]/g, "e").replace(/[íìï]/g, "i").replace(/[óòö]/g, "o").replace(/[úùü]/g, "u").replace(/ñ/g, "n");
  s = s.replace(/\([^)]*\)/g, " ");
  s = s.replace(/^\s*pago\s*-\s*/, "");
  s = s.split("/")[0];
  s = s.trim().replace(/^(www|plus|app)\./, "");
  s = s.replace(/\.(com|io|ai|app|co|net|org|so|us)(\.[a-z]{2})?\b.*$/, "");
  return s.replace(/[^a-z0-9]/g, "");
}

/** La clave de un gasto: la de quién cobra o, si no está, la del concepto. */
export const claveDeGasto = (g: Pick<Gasto, "proveedor" | "concepto">): string => claveSoftware(g.proveedor || g.concepto);

/** El gasto es de esa herramienta (por quién cobra o por el concepto). */
const esDe = (g: Pick<Gasto, "proveedor" | "concepto">, clave: string): boolean =>
  Boolean(clave) && (claveSoftware(g.proveedor) === clave || claveSoftware(g.concepto) === clave);

/** El nombre que se muestra: el más usado, prefiriendo el que no está todo en mayúsculas ni con «.com». */
function nombreLindo(nombres: string[]): string {
  const cuenta = new Map<string, number>();
  for (const n of nombres) {
    const t = n.replace(/\s*\(pendiente de categor[ií]a\)\s*/i, "").trim();
    if (t) cuenta.set(t, (cuenta.get(t) ?? 0) + 1);
  }
  const feo = (n: string) => (n === n.toUpperCase() && /[A-Z]/.test(n) ? 2 : 0) + (/\.(com|io|ai)\b|\//i.test(n) ? 1 : 0);
  return [...cuenta.entries()].sort((a, b) => feo(a[0]) - feo(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0], "es"))[0]?.[0] ?? "";
}

export type EstadoSoftware = "activa" | "baja" | "volvio";

export interface Herramienta {
  /* La clave limpia (claveSoftware): sirve de id. */
  id: string;
  nombre: string;
  /* Todos sus cobros, del más nuevo al más viejo (de cualquier categoría, si el nombre coincide). */
  cobros: Gasto[];
  ultimo?: Gasto;
  /* Lo que cuesta por mes: el total de los últimos 90 días dividido 3. */
  porMes: number;
  /* Lo que se pagó en los últimos 12 meses. */
  anio: number;
  baja?: BajaSoftware;
  /* Los cobros que entraron DESPUÉS del día de la baja y nadie revisó. */
  cobrosDespues: Gasto[];
  estado: EstadoSoftware;
}

/** El día (aaaa-mm-dd, Argentina) en que se pagó un gasto. */
export const diaDelCobro = (g: Pick<Gasto, "fecha">): string => diaDeNegocio(g.fecha);

/** Los cobros de una herramienta dada de baja que entraron después del día de la baja y nadie marcó como vistos. */
export function cobrosDespuesDeLaBaja(gastos: readonly Gasto[], b: BajaSoftware): Gasto[] {
  const vistos = new Set(b.cobrosVistos ?? []);
  return gastos
    .filter((g) => esDe(g, b.clave) && diaDelCobro(g) > b.fecha && !vistos.has(g.id) && g.monto > 0)
    .sort((a, b2) => Date.parse(b2.fecha) - Date.parse(a.fecha));
}

/** La lista de herramientas: las que cobraron como Software en el último año, más las dadas de baja (aunque ya no cobren). */
export function herramientas(e: Pick<EstadoApp, "gastos"> & Partial<Pick<EstadoApp, "bajasSoftware">>, hoyIso: string): Herramienta[] {
  const hoy = Date.parse(hoyIso);
  const desdeLista = diaDeNegocio(new Date(hoy - MESES_LISTA * 30.44 * 86400000).toISOString());
  const desdePromedio = diaDeNegocio(new Date(hoy - DIAS_PROMEDIO * 86400000).toISOString());
  const bajas = new Map((e.bajasSoftware ?? []).map((b) => [b.clave, b] as const));

  /* Las claves: las de los gastos de Software del último año y las de las bajas. */
  const claves = new Set<string>(bajas.keys());
  for (const g of e.gastos) {
    if (g.categoria !== CATEGORIA_SOFTWARE || diaDelCobro(g) < desdeLista) continue;
    const k = claveDeGasto(g);
    if (k && !GENERICAS.has(k)) claves.add(k);
  }

  /* Los cobros de cada clave, de cualquier categoría: un cobro que entró como otra cosa igual cuenta para la alarma. */
  const porClave = new Map<string, Gasto[]>([...claves].map((k) => [k, []]));
  for (const g of e.gastos) {
    if (!(g.monto > 0)) continue;
    const kp = claveSoftware(g.proveedor);
    const kc = claveSoftware(g.concepto);
    const lista = porClave.get(kp) ?? (kc !== kp ? porClave.get(kc) : undefined);
    lista?.push(g);
  }

  return [...claves].map((id): Herramienta => {
    const cobros = (porClave.get(id) ?? []).sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
    const baja = bajas.get(id);
    const cobrosDespues = baja ? cobrosDespuesDeLaBaja(cobros, baja) : [];
    const suma = (desde: string) => r2(cobros.filter((g) => diaDelCobro(g) >= desde).reduce((s, g) => s + g.monto, 0));
    return {
      id,
      nombre: nombreLindo(cobros.map((g) => g.proveedor || g.concepto)) || baja?.nombre || id,
      cobros,
      ultimo: cobros[0],
      porMes: r2(suma(desdePromedio) / 3),
      anio: suma(desdeLista),
      baja,
      cobrosDespues,
      estado: !baja ? "activa" : cobrosDespues.length ? "volvio" : "baja",
    };
  }).sort((a, b) => (a.estado === "volvio" ? 0 : 1) - (b.estado === "volvio" ? 0 : 1) || b.porMes - a.porMes || a.nombre.localeCompare(b.nombre, "es"));
}

/** Cuántos cobros entraron después de una baja y nadie revisó: el número del menú y de la pestaña. */
export function cobrosTrasLaBaja(e: Pick<EstadoApp, "gastos"> & Partial<Pick<EstadoApp, "bajasSoftware">>): Gasto[] {
  return (e.bajasSoftware ?? []).flatMap((b) => cobrosDespuesDeLaBaja(e.gastos, b));
}

/** Lo que se ahorra por mes con lo dado de baja: lo que costaba cada una antes de la baja (90 días hasta ese día, dividido 3). */
export function ahorroPorMes(e: Pick<EstadoApp, "gastos"> & Partial<Pick<EstadoApp, "bajasSoftware">>): number {
  let total = 0;
  for (const b of e.bajasSoftware ?? []) {
    const hasta = b.fecha;
    const desde = diaDeNegocio(new Date(Date.parse(`${b.fecha}T15:00:00Z`) - DIAS_PROMEDIO * 86400000).toISOString());
    total += e.gastos.filter((g) => esDe(g, b.clave) && g.monto > 0 && diaDelCobro(g) >= desde && diaDelCobro(g) <= hasta).reduce((s, g) => s + g.monto, 0) / 3;
  }
  return r2(total);
}
