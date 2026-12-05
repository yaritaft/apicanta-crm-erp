/* ==================================================================
   Archivo de las herramientas que se dieron de baja (Manuel, 05/12/2026:
   «estamos por dar de baja Airtable definitivamente; que no nos quede nada
   pendiente»).

   Lo que se usa de una herramienta vieja vive en sus tablas de la app. Pero
   un import nunca trae todo —columnas que la app no tiene, tablas que nadie
   migró, filas que una vista filtrada dejó afuera— y eso se perdía el día que
   se cerraba la cuenta. public.archivo_externo (supabase/archivo-externo.sql)
   guarda la copia entera, tal cual; se carga con scripts/archivar-externo.py
   y se ve en Ajustes → Datos.

   Cada fila es una lista de valores en el orden de las columnas, que vienen
   en la fila 0 de su tabla. `enApp` dice dónde quedó en la app.
   ================================================================== */

export type TipoEnApp = "alumno" | "llamada" | "venta" | "resell" | "lead";
export interface EnApp { tipo: TipoEnApp; id: string; nombre: string }

export interface FilaArchivoDb {
  id: string; fuente: string; base: string; tabla: string; fila: number;
  datos: unknown[]; enApp: EnApp | null; guardadoEn: string; guardadoPor: string;
}

/** Una fila lista para mostrar: los valores por columna y dónde quedó en la app. */
export interface FilaArchivo { id: string; n: number; valores: string[]; enApp: EnApp | null }

export interface TablaArchivo { tabla: string; columnas: string[]; filas: FilaArchivo[] }

const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** Arma la tabla con lo que vino de la base (la fila 0 son las columnas; sin ella se numeran). */
export function tablaDelArchivo(tabla: string, filas: readonly FilaArchivoDb[]): TablaArchivo {
  const cab = filas.find((f) => f.fila === 0);
  const cuerpo = filas.filter((f) => f.fila > 0).sort((a, b) => a.fila - b.fila);
  const ancho = Math.max(cab?.datos.length ?? 0, ...cuerpo.map((f) => f.datos.length), 0);
  const columnas = Array.from({ length: ancho }, (_, i) => texto(cab?.datos[i]).trim() || `Columna ${i + 1}`);
  return {
    tabla, columnas,
    filas: cuerpo.map((f) => ({ id: f.id, n: f.fila, valores: columnas.map((_, i) => texto(f.datos[i])), enApp: f.enApp ?? null })),
  };
}

const plano = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Las filas donde aparece todo lo buscado (cada palabra, sin importar tildes ni mayúsculas), en cualquier columna o en
    el nombre con el que quedó en la app. Con la búsqueda vacía, todas. */
export function buscarEnArchivo(filas: readonly FilaArchivo[], busqueda: string): FilaArchivo[] {
  const palabras = plano(busqueda).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [...filas];
  return filas.filter((f) => {
    const todo = plano(`${f.valores.join(" ")} ${f.enApp?.nombre ?? ""}`);
    /* Un teléfono se busca por sus números aunque esté escrito con espacios o guiones. */
    const numeros = todo.replace(/[^\d]/g, "");
    return palabras.every((p) => todo.includes(p) || (/^\+?[\d\s()-]{6,}$/.test(p) && numeros.includes(p.replace(/[^\d]/g, ""))));
  });
}

const NOMBRE_TIPO: Record<TipoEnApp, string> = { alumno: "Alumno", llamada: "Llamada", venta: "Venta", resell: "Resell", lead: "Lead" };

/** «Alumno · Juan Pérez», o «No está en la app». */
export function textoEnApp(e: EnApp | null): string {
  return e ? `${NOMBRE_TIPO[e.tipo] ?? e.tipo} · ${e.nombre || e.id}` : "No está en la app";
}

/** Se abre la ficha: la de un alumno, una llamada, una venta o un lead la resuelve persona.ts; un resell, no. */
export const abreFicha = (e: EnApp | null): e is EnApp => Boolean(e && e.tipo !== "resell");

/** Las columnas que más dicen, para la tabla (el resto se ve al abrir la fila): las primeras que tienen algo. */
export function columnasVisibles(t: TablaArchivo, cuantas = 5): number[] {
  const conDato = t.columnas.map((_, i) => t.filas.filter((f) => f.valores[i]?.trim()).length);
  return t.columnas.map((_, i) => i).filter((i) => conDato[i] > 0).slice(0, cuantas);
}

/** El CSV de la tabla entera (o de lo filtrado), con la columna de dónde quedó en la app al final. */
export function filasParaCsv(t: TablaArchivo, filas: readonly FilaArchivo[]): { cabecera: string[]; filas: string[][] } {
  return { cabecera: [...t.columnas, "En la app"], filas: filas.map((f) => [...f.valores, f.enApp ? textoEnApp(f.enApp) : ""]) };
}

/** «☎️ Booking Calls» → «booking-calls», para el nombre del archivo. */
export function nombreDeArchivo(fuente: string, tabla: string): string {
  const limpio = plano(tabla).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `${fuente}-${limpio || "tabla"}`;
}
