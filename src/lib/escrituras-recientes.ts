/* ==================================================================
   Un cambio no vuelve atrás por una lectura vieja.

   Aldana (19/12): en CVs cambiaba el estado, «se cambia por un segundo pero
   luego vuelve al estado anterior». Liliana, lo mismo con el Follow Up.

   Una lectura de la base contesta con lo que había al PEDIRLA. Si mientras
   viaja alguien cambia una ficha, la respuesta llega con el dato de antes:
   ponerla tal cual en la pantalla deshace el cambio, aunque ya esté guardado.
   Mirar si queda algo en la cola no alcanza: el cambio pudo terminar de
   guardarse antes de que llegara la lectura.

   Acá se anota cada escritura. Al llegar una lectura se le pone encima lo que
   no pudo ver: lo que sigue sin guardarse y lo que se guardó después de que
   la lectura salió. Lo demás (lo que cambiaron otros) queda como vino.
   ================================================================== */

type Fila = Record<string, unknown>;
export type Escritura =
  | { tipo: "upsert"; tabla: string; filas: unknown[] }
  | { tipo: "update"; tabla: string; ids: string[]; cambios: Fila }
  | { tipo: "delete"; tabla: string; ids: string[] };

/** Una lectura en viaje: lo guardado después de `desde` no lo vio. */
export interface Lectura { desde: number }

export class EscriturasRecientes {
  private reloj = 0;
  private anotadas: { op: Escritura; guardadaEn: number | null }[] = [];
  private lecturas = new Set<Lectura>();

  empezarLectura(): Lectura {
    const l = { desde: ++this.reloj };
    this.lecturas.add(l);
    return l;
  }
  terminarLectura(l: Lectura): void {
    this.lecturas.delete(l);
    this.limpiar();
  }

  anotar(op: Escritura): void { this.anotadas.push({ op, guardadaEn: null }); }
  /** La base la aceptó. */
  guardada(op: Escritura): void {
    const a = this.anotadas.find((x) => x.op === op);
    if (a) a.guardadaEn = ++this.reloj;
    this.limpiar();
  }
  /** La base la rechazó: lo que vale es lo que diga la lectura. */
  descartada(op: Escritura): void { this.anotadas = this.anotadas.filter((x) => x.op !== op); }
  /** Algo más nuevo que ya se sabe que está en la base (llegó por Realtime). */
  recibida(op: Escritura): void {
    if (this.lecturas.size) this.anotadas.push({ op, guardadaEn: ++this.reloj });
  }

  /** Las filas de la lectura con lo más nuevo encima. `completa`: la lectura trae la tabla entera, así que se suman las altas que no vio. */
  ponerEncima<T>(l: Lectura, tabla: string, filas: T[], completa: boolean): T[] {
    const ops = this.anotadas.filter((a) => a.op.tabla === tabla && (a.guardadaEn === null || a.guardadaEn > l.desde));
    if (!ops.length) return filas;
    const porId = new Map(filas.map((f) => [String((f as Fila).id), f as Fila] as const));
    for (const { op } of ops) {
      if (op.tipo === "delete") { for (const id of op.ids) porId.delete(String(id)); continue; }
      if (op.tipo === "update") {
        for (const id of op.ids) { const f = porId.get(String(id)); if (f) porId.set(String(id), { ...f, ...op.cambios }); }
        continue;
      }
      for (const f of op.filas as Fila[]) {
        const antes = porId.get(String(f.id));
        if (antes || completa) porId.set(String(f.id), { ...antes, ...sinVacios(f) });
      }
    }
    return [...porId.values()] as T[];
  }

  private limpiar(): void {
    const masVieja = Math.min(...[...this.lecturas].map((l) => l.desde));
    this.anotadas = this.anotadas.filter((a) => a.guardadaEn === null || a.guardadaEn > masVieja);
  }
}

/* Lo que no viaja a la base (undefined) tampoco pisa lo que vino de ella. */
const sinVacios = (f: Fila): Fila => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined));

/* ==================================================================
   A la base va sólo lo que cambió.

   Estas fichas las tocan varias personas (y el servidor). Mandar la ficha
   entera con la copia de una pantalla vieja le pisaba a otro lo que acababa
   de cambiar: si Aldana pasaba un CV a «Esperando cliente» y otra pestaña le
   agregaba una nota, el estado volvía a «En proceso», y en la base también.
   ================================================================== */
export const TABLAS_POR_CAMPO: ReadonlySet<string> = new Set([
  "revisiones_cv", "seguimiento_alumnos", "testimonios", "resells", "alumnos", "leads",
]);

/** Lo último que esta pestaña sabe de cada ficha de esas tablas: contra eso se ve qué cambió. */
export class FichasConocidas {
  private porTabla = new Map<string, Map<string, Fila>>();

  olvidarTodo(): void { this.porTabla.clear(); }
  olvidar(tabla: string, ids: string[]): void { for (const id of ids) this.porTabla.get(tabla)?.delete(String(id)); }
  /** La tabla entera, recién traída. */
  traidas(tabla: string, filas: unknown[]): void {
    if (TABLAS_POR_CAMPO.has(tabla)) this.porTabla.set(tabla, new Map((filas as Fila[]).map((f) => [String(f.id), f])));
  }
  /** Algo que se está mandando, o que llegó de la base. */
  aplicar(op: Escritura): void {
    if (!TABLAS_POR_CAMPO.has(op.tabla)) return;
    if (op.tipo === "delete") { this.olvidar(op.tabla, op.ids); return; }
    const t = this.porTabla.get(op.tabla) ?? new Map<string, Fila>();
    this.porTabla.set(op.tabla, t);
    if (op.tipo === "update") {
      for (const id of op.ids) { const f = t.get(String(id)); if (f) t.set(String(id), { ...f, ...op.cambios }); }
    } else for (const f of op.filas as Fila[]) t.set(String(f.id), { ...t.get(String(f.id)), ...sinVacios(f) });
  }
  /** Los campos que cambiaron, o null si la ficha no se conoce (es nueva): ahí va entera. */
  cambiosDe(tabla: string, fila: Fila): Fila | null {
    const antes = this.porTabla.get(tabla)?.get(String(fila.id));
    if (!antes) return null;
    return Object.fromEntries(Object.entries(fila).filter(([k, v]) =>
      v !== undefined && JSON.stringify(v) !== JSON.stringify(antes[k] ?? null)));
  }
}
