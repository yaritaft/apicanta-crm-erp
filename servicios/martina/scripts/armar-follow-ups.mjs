// Copia los follow ups del ERP (src/lib/follow-ups, en TypeScript) a Julieta como .mjs, igual que armar-qc.mjs con el QC:
// el criterio, las fechas y el prompt tienen UNA sola fuente (la del ERP) y acá sólo se les sacan los tipos.
// Correr desde la raíz del repo después de cada cambio en src/lib/follow-ups:  node servicios/martina/scripts/armar-follow-ups.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const ts = createRequire(path.join(raiz, "package.json"))("typescript");
const destino = path.join(raiz, "servicios/martina/src/follow-ups-erp");
const ARCHIVOS = ["criterio", "calculo", "prompt", "redactar"];
/* Lo que se toma de otro lado: el compactador de transcripciones (ya copiado por armar-qc) y el motor con la suscripción de Claude. */
const AFUERA = { "@/lib/qc/analizar": "../qc-erp/analizar.mjs", "@anthropic-ai/sdk": "../motor-qc.mjs" };

fs.rmSync(destino, { recursive: true, force: true });
fs.mkdirSync(destino, { recursive: true });
for (const nombre of ARCHIVOS) {
  const rel = `src/lib/follow-ups/${nombre}.ts`;
  const js = ts.transpileModule(fs.readFileSync(path.join(raiz, rel), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false }, fileName: rel,
  }).outputText.replace(/from\s+["']([^"']+)["']/g, (_, mod) => {
    if (AFUERA[mod]) return `from "${AFUERA[mod]}"`;
    if (ARCHIVOS.includes(mod.replace("./", ""))) return `from "${mod}.mjs"`;
    throw new Error(`${rel} importa ${mod}: sumarlo a la lista o a Julieta`);
  });
  fs.writeFileSync(path.join(destino, `${nombre}.mjs`), `// GENERADO por scripts/armar-follow-ups.mjs desde ${rel}. No editar acá: cambiar el original y volver a armar.\n${js}`);
}
console.log(`listo: ${ARCHIVOS.length} archivos en ${path.relative(raiz, destino)}`);
