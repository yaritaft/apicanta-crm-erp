/* ==================================================================
   Cómo Julieta encuentra el contrato de un cliente (Juan, 10/12: Mariano
   preguntó en Slack «¿dónde puedo ver el contrato de este cliente?» y
   Lili le contestó con el PDF; que Julieta pueda hacer lo mismo).

   Lógica pura: qué alumno es el que se pregunta y qué archivo es su
   contrato, comparando nombres sin tildes ni mayúsculas. El archivo lo
   busca /api/martina/contrato en los contratos de la app, en el Drive de
   la empresa y en PandaDoc.
   ================================================================== */

const CORTAS = new Set(["de", "del", "la", "las", "los", "y", "da", "dos", "van", "von"]);

export function normal(s: string): string {
  return (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9@.]+/g, " ").trim();
}

/** Las palabras de un nombre que sirven para reconocerlo (sin «de», «del»…). */
export function palabras(nombre: string): string[] {
  return [...new Set(normal(nombre).split(" ").filter((p) => p.length >= 2 && !CORTAS.has(p) && !p.includes("@")))];
}

/** Cuántas palabras del nombre aparecen en el título de un archivo. */
export function coincidencias(titulo: string, nombre: string): number {
  const enTitulo = new Set(normal(titulo).split(" "));
  return palabras(nombre).filter((p) => enTitulo.has(p)).length;
}

/** Si un archivo es el contrato de esa persona: dice «contrato» y tiene al menos dos palabras de su nombre (o la única que tiene). */
export function esSuContrato(titulo: string, nombre: string): boolean {
  if (!/contrato/.test(normal(titulo))) return false;
  const total = palabras(nombre).length;
  return total > 0 && coincidencias(titulo, nombre) >= Math.min(2, total);
}

/** De varios archivos, el que más se parece a su nombre (y, a igualdad, el más nuevo). */
export function mejorContrato<T extends { titulo: string; fecha?: string | null }>(archivos: readonly T[], nombre: string): T | null {
  const suyos = archivos.filter((a) => esSuContrato(a.titulo, nombre));
  suyos.sort((a, b) => coincidencias(b.titulo, nombre) - coincidencias(a.titulo, nombre) || String(b.fecha ?? "").localeCompare(String(a.fecha ?? "")));
  return suyos[0] ?? null;
}

/** Qué alumnos coinciden con lo que se busca (un nombre, parte de él o un mail). Si uno se llama exactamente así, sólo ese. */
export function alumnosQueCoinciden<T extends { nombre: string; email?: string | null }>(lista: readonly T[], buscado: string): T[] {
  const b = normal(buscado);
  if (!b) return [];
  if (b.includes("@")) return lista.filter((a) => normal(a.email ?? "") === b);
  const exactos = lista.filter((a) => normal(a.nombre) === b);
  if (exactos.length) return exactos;
  const quiero = palabras(buscado);
  return lista.filter((a) => { const tiene = new Set(palabras(a.nombre)); return quiero.length > 0 && quiero.every((p) => tiene.has(p)); });
}
