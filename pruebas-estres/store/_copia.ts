/* Un IndexedDB mínimo para las pruebas (no es una prueba): el mismo contrato que src/lib/copia-local.ts, en memoria.
   Lo que entra y sale se clona, como en el navegador: nada queda compartido con la memoria de la app. */
import { queEscribir, type AlmacenDeCopia, type Copia, type MetaCopia } from "@/lib/copia-local";
import { nube } from "@/lib/supabase";

export class CopiaFalsa implements AlmacenDeCopia {
  copia: Copia | null = null;
  /** Con true, todo falla (sin lugar, modo privado). */
  roto = false;
  /** Para frenar la lectura. */
  compuerta: Promise<void> | null = null;
  /** Las colecciones escritas cada vez. */
  escrituras: string[][] = [];

  async leer(sirve: (m: MetaCopia) => boolean): Promise<Copia | null> {
    if (this.roto) throw new Error("denegado");
    await this.compuerta;
    if (this.copia && !sirve(this.copia.meta)) this.copia = null;
    return structuredClone(this.copia);
  }
  async escribir(meta: MetaCopia, anterior: string | null, todo: Copia["datos"], cambio: (k: string) => boolean): Promise<boolean> {
    if (this.roto) throw new Error("QuotaExceededError");
    const que = queEscribir(this.copia?.meta, meta, anterior);
    if (que === "nada") return false;
    const claves = Object.keys(todo).filter((k) => que === "todo" || cambio(k));
    this.escrituras.push(claves);
    const datos = que === "todo" ? {} : { ...this.copia!.datos };
    for (const k of claves) (datos as Record<string, unknown>)[k] = structuredClone((todo as Record<string, unknown>)[k]);
    this.copia = { meta, datos };
    return true;
  }
  async borrar(): Promise<void> {
    if (this.roto) throw new Error("denegado");
    this.copia = null;
  }
}

/** Quién tiene la sesión abierta (null: nadie). */
export function entrar(uid: string | null): void {
  nube!.auth.getSession = (async () => ({ data: { session: uid ? { user: { id: uid } } : null }, error: null })) as never;
}
