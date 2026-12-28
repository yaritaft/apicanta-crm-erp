/* ==================================================================
   La copia de los datos que queda en este navegador (con la nube).

   Sirve para una sola cosa: que al abrir la app haya algo para mirar
   mientras la base contesta. Hasta el 28/12/2026 vivía en localStorage,
   que da unos 5 MB; los datos ya pesaban 26 y no se guardaba nunca: cada
   apertura empezaba vacía y tardaba más de 10 segundos. Va en IndexedDB,
   que no tiene ese límite.

   Reglas:
   - Hay UNA copia, con el usuario, los permisos con los que se trajo y la
     hora de los datos. Si entra otra persona, o a la misma le cambiaron
     los permisos, no se muestra: se borra.
   - Lo que cobra cada uno, las liquidaciones y las claves de otros
     servicios no se escriben nunca (ver sinLoReservado).
   - Mejor sin copia que con una a medias: se escribe todo en una sola
     transacción, y si algo falla se borra.
   ================================================================== */

import type { MiAcceso } from "./permisos";
import type { EstadoApp } from "./types";

/* Subirlo cuando una copia de antes ya no se pueda leer con el código nuevo. Una colección que se agrega no hace falta: se completa. */
export const VERSION_COPIA = 1;
/* Con más de un día no se muestra: se espera a la base, como la primera vez. */
export const EDAD_MAXIMA = 24 * 60 * 60_000;

export interface MetaCopia {
  version: number;
  /* El id del usuario de Supabase. */
  uid: string;
  /* firmaDePermisos() de cuando se trajeron los datos. */
  permisos: string;
  /* Cuándo se trajeron de la base (ms): es lo que se le dice a quien mira. */
  traidoEn: number;
  /* Quién escribió por última vez: con dos pestañas, para saber si lo que hay es lo que dejó ésta. */
  escritura: string;
}

export interface Copia { meta: MetaCopia; datos: Partial<EstadoApp> }

export interface AlmacenDeCopia {
  /** La copia, si `sirve` acepta su ficha. Si no la acepta, la borra. */
  leer(sirve: (m: MetaCopia) => boolean): Promise<Copia | null>;
  /** Escribe lo que diga queEscribir. Devuelve si quedó escrita. */
  escribir(meta: MetaCopia, anterior: string | null, todo: Partial<EstadoApp>, cambio: (clave: string) => boolean): Promise<boolean>;
  borrar(): Promise<void>;
}

/** Los permisos como un texto que cambia si cambia cualquier cosa de lo que la cuenta ve (sin importar el orden de las claves). */
export function firmaDePermisos(a: MiAcceso): string {
  const ordenado = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(ordenado)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, ordenado(x)]))
        : v;
  return JSON.stringify(ordenado(a));
}

/** ¿Se puede leer esta copia? Falta comparar los permisos, que llegan después. */
export function copiaSirve(m: MetaCopia | undefined, uid: string, ahora: number): boolean {
  if (!m || m.version !== VERSION_COPIA || m.uid !== uid) return false;
  const edad = ahora - m.traidoEn;
  /* Una hora adelantada (el reloj de la compu cambió) tampoco: no se sabe de cuándo es. */
  return edad >= -60_000 && edad <= EDAD_MAXIMA;
}

/** Qué escribir según lo que ya hay. «nada»: otra pestaña del mismo usuario tiene datos más nuevos. «cambios»: lo que hay lo dejó ésta. */
export function queEscribir(hay: MetaCopia | undefined, nueva: MetaCopia, anterior: string | null): "todo" | "cambios" | "nada" {
  if (!hay || hay.version !== nueva.version || hay.uid !== nueva.uid || hay.permisos !== nueva.permisos) return "todo";
  if (hay.traidoEn > nueva.traidoEn) return "nada";
  return anterior !== null && hay.escritura === anterior ? "cambios" : "todo";
}

/** Lo que nunca queda en una compu: lo que cobra cada uno, las liquidaciones y las claves de otros servicios. */
export function sinLoReservado(e: EstadoApp): Partial<EstadoApp> {
  const { honorarios: _h, liquidaciones: _l, ...resto } = e;
  void _h; void _l;
  return { ...resto, ajustes: { ...e.ajustes, metaToken: "", calendlyToken: "" } };
}

/* ---------- IndexedDB ---------- */

const BASE = "apicanta-erp";
const TABLA = "copia";
const META = "meta";

function abrir(): Promise<IDBDatabase> {
  return new Promise((listo, mal) => {
    const p = indexedDB.open(BASE, 1);
    p.onupgradeneeded = () => { p.result.createObjectStore(TABLA); };
    p.onsuccess = () => {
      /* Si otra pestaña con una versión más nueva quiere cambiar la base, ésta no la traba. */
      p.result.onversionchange = () => p.result.close();
      listo(p.result);
    };
    p.onerror = () => mal(p.error);
    p.onblocked = () => mal(new Error("La copia está en uso por otra pestaña."));
  });
}

/** El almacén de verdad. null si este navegador no lo tiene (o no lo deja usar): la app anda igual, sin copia. */
export function almacenDelNavegador(): AlmacenDeCopia | null {
  try { if (typeof indexedDB === "undefined" || !indexedDB) return null; } catch { return null; }

  const con = async <T>(modo: IDBTransactionMode, f: (t: IDBObjectStore, listo: (v: T) => void) => void): Promise<T> => {
    const db = await abrir();
    try {
      return await new Promise<T>((bien, mal) => {
        const tx = db.transaction(TABLA, modo);
        let valor: T;
        tx.oncomplete = () => bien(valor);
        tx.onabort = () => mal(tx.error ?? new Error("No se pudo usar la copia."));
        f(tx.objectStore(TABLA), (v) => { valor = v; });
      });
    } finally { db.close(); }
  };

  const borrar = () => con<void>("readwrite", (t, listo) => { t.clear(); listo(undefined); });

  return {
    borrar,

    async leer(sirve) {
      const r = await con<Copia | "no-sirve" | null>("readonly", (t, listo) => {
        const m = t.get(META);
        m.onsuccess = () => {
          const meta = m.result as MetaCopia | undefined;
          if (!meta) { listo(null); return; }
          if (!sirve(meta)) { listo("no-sirve"); return; }
          const claves = t.getAllKeys(), valores = t.getAll();
          valores.onsuccess = () => {
            const datos = Object.fromEntries((claves.result as string[]).map((k, i) => [k, valores.result[i]]).filter(([k]) => k !== META));
            listo({ meta, datos: datos as Partial<EstadoApp> });
          };
        };
      });
      if (r === "no-sirve") { await borrar(); return null; }
      return r;
    },

    async escribir(meta, anterior, todo, cambio) {
      return con<boolean>("readwrite", (t, listo) => {
        const m = t.get(META);
        m.onsuccess = () => {
          const que = queEscribir(m.result as MetaCopia | undefined, meta, anterior);
          if (que === "nada") { listo(false); return; }
          if (que === "todo") t.clear();
          const claves = Object.keys(todo).filter((k) => que === "todo" || cambio(k));
          /* De a una: copiar todo de un saque traba la pantalla; así el navegador respira entre colección y colección. */
          const seguir = () => {
            const k = claves.shift();
            if (k === undefined) { t.put(meta, META); listo(true); return; }
            try { t.put(todo[k as keyof EstadoApp], k).onsuccess = seguir; } catch { t.transaction.abort(); }
          };
          seguir();
        };
      });
    },
  };
}
