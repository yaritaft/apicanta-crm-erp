/* Traer una tabla entera de la base.

   PostgREST corta en 1000 filas por defecto y NO avisa: devuelve 200 con menos datos. Medido en produccion: la base tenia 2.751
   anuncios y la app cargaba exactamente 1000, sin un solo error. Es la misma clase de falla que RLS escondiendo filas (informa exito y
   trae menos), y muerde a cualquier tabla que pase las mil. Se pide por paginas hasta que una venga incompleta.

   Hasta el 29/12/2026 las paginas se pedian de a una: los anuncios eran 21 pedidos en fila y los datos al dia tardaban 15 segundos en
   llegar. Ahora la primera trae tambien cuantas filas hay, y las demas se piden juntas. */

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

export const PAGINA = 1000;

/* Cuantas paginas (sin contar la primera de cada tabla) puede haber en viaje, entre todas las tablas: la base la usan todos a la vez. */
export const PAGINAS_A_LA_VEZ = 16;
let enViaje = 0;
const esperando: (() => void)[] = [];
async function conLugar<T>(pedir: () => PromiseLike<T>): Promise<T> {
  if (enViaje < PAGINAS_A_LA_VEZ) enViaje++;
  else await new Promise<void>((pasa) => { esperando.push(pasa); });
  /* Al terminar, el lugar pasa derecho al que sigue. */
  try { return await pedir(); } finally { const sigue = esperando.shift(); if (sigue) sigue(); else enViaje--; }
}

type Pagina = { data: unknown[] | null; error: PostgrestError | null };
const idDe = (f: unknown) => (f as { id?: unknown }).id;

export async function traerTabla(db: SupabaseClient, tabla: string): Promise<Pagina> {
  const primera = await db.from(tabla).select("*", { count: "exact" }).range(0, PAGINA - 1);
  if (primera.error) return { data: null, error: primera.error };
  const filas: unknown[] = primera.data ?? [];
  if (filas.length < PAGINA) return { data: filas, error: null };

  const total = primera.count ?? 0;
  const r = await lasDemas(db, tabla, filas, total, false);
  if (!r.data || idDe(filas[0]) === undefined) return r;

  /* Sin ORDER BY la base no promete el mismo orden de una pagina a otra: si justo se modifica una fila, cambia de lugar, viene dos veces
     y otra se queda afuera. Se nota porque hay una repetida, o menos de las que habia. Ahi se trae de nuevo, ordenada por id. (No se pide
     siempre ordenada para no cambiarle a las pantallas el orden en que les llegan las filas.) */
  if (r.data.length >= total && new Set(r.data.map(idDe)).size === r.data.length) return r;
  const o = await lasDemas(db, tabla, [], total, true);
  return o.data ? { data: [...new Map(o.data.map((f) => [idDe(f), f])).values()], error: null } : o;
}

/** Las paginas que siguen a `traidas`: las que faltan para `total`, juntas; y si la ultima vino llena, de a una hasta que no haya mas. */
async function lasDemas(db: SupabaseClient, tabla: string, traidas: unknown[], total: number, ordenada: boolean): Promise<Pagina> {
  const pedir = (desde: number) => conLugar<Pagina>(() => {
    const q = db.from(tabla).select("*");
    return (ordenada ? q.order("id") : q).range(desde, desde + PAGINA - 1);
  });
  const desdes: number[] = [];
  for (let d = traidas.length; d < total; d += PAGINA) desdes.push(d);
  const paginas = await Promise.all(desdes.map(pedir));
  const filas = [...traidas];
  let ultima = PAGINA;
  for (const p of paginas) {
    if (p.error) return { data: null, error: p.error };
    ultima = p.data?.length ?? 0;
    for (const f of p.data ?? []) filas.push(f);
  }
  for (let desde = traidas.length + desdes.length * PAGINA; ultima === PAGINA; desde += PAGINA) {
    const p = await pedir(desde);
    if (p.error) return { data: null, error: p.error };
    ultima = p.data?.length ?? 0;
    for (const f of p.data ?? []) filas.push(f);
  }
  return { data: filas, error: null };
}
