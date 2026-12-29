/* Archivos de estado: se escriben enteros o no se escriben (un corte a mitad los dejaba vacíos y Julieta repetía la rutina),
   y si uno aparece roto se aparta como .roto en vez de pisarlo. */
import fs from "node:fs";
import path from "node:path";

export function escribirJson(archivo, dato, sangria = 0) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const tmp = `${archivo}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(dato, null, sangria));
  fs.renameSync(tmp, archivo);
}
export function leerJson(archivo, siNo) {
  let t;
  try { t = fs.readFileSync(archivo, "utf8"); } catch { return siNo; }
  try { return JSON.parse(t); } catch {
    try { fs.renameSync(archivo, `${archivo}.roto`); } catch { /* sigue igual */ }
    console.log(`${new Date().toISOString()} ${path.basename(archivo)} estaba roto: lo aparté y arranco de cero.`);
    return siNo;
  }
}
