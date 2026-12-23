/* Dónde está PGlite (Postgres en memoria), para todas las pruebas que corren el SQL de supabase/ de verdad.

   No es una dependencia del proyecto: se usa la copia que ya haya en el disco. Antes cada prueba tenía escrita la carpeta de UNA computadora
   y en cualquier otra se salteaban todas sin que nadie se enterara: así quedaron viejas cuatro pruebas de permisos (23/12/2026). Ahora se busca acá,
   y si no está se avisa a los gritos. Si se eligió una carpeta a mano (PGLITE_DIR) y ahí no hay nada, falla: es un error, no un «no lo tengo». */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const PAQUETE = "node_modules/@electric-sql/pglite";
const estaEn = (dir: string) => existsSync(`${dir}/dist/index.js`);

export const COMO_CONSEGUIRLO = "PGLITE_DIR=/ruta/a/node_modules/@electric-sql/pglite (o `npm i --no-save @electric-sql/pglite` en el proyecto)";

/** Las carpetas donde se busca, en orden: la del proyecto y la copia de menlab-app en la carpeta de quien corre las pruebas. */
export const CANDIDATAS = [`${RAIZ}${PAQUETE}`, ...["MenLab", "Menlab"].map((m) => `${homedir()}/${m}/menlab-app/${PAQUETE}`)];

/** La carpeta de PGlite, o null si no está en el disco. */
export function dirPglite(elegida: string | undefined = process.env.PGLITE_DIR, candidatas: string[] = CANDIDATAS): string | null {
  if (elegida) {
    if (!estaEn(elegida)) throw new Error(`PGLITE_DIR apunta a ${elegida} y ahí no está PGlite (falta dist/index.js).`);
    return elegida;
  }
  return candidatas.find(estaEn) ?? null;
}

let avisado = false;
/** El constructor de PGlite, o null (con un aviso) si no está en el disco. */
export async function importarPglite<T>(): Promise<T | null> {
  const dir = dirPglite();
  if (!dir) {
    if (!avisado) console.error(`\n⚠️  NO SE PROBARON los permisos ni el SQL de la base en ${process.argv[1] ?? "esta prueba"}: falta PGlite. Correr con ${COMO_CONSEGUIRLO}\n`);
    avisado = true;
    return null;
  }
  const especificador: string = pathToFileURL(`${dir}/dist/index.js`).href;
  return ((await import(especificador)) as { PGlite: T }).PGlite;
}
