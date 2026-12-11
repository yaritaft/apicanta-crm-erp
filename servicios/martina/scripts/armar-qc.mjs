// Copia el QC de llamadas del ERP (src/lib/qc, en TypeScript) a Julieta como .mjs, sin reescribirlo a mano:
// los prompts y las reglas siguen teniendo UNA sola fuente (la del ERP) y acá sólo se les sacan los tipos.
// Correr desde la raíz del repo después de cada cambio en src/lib/qc:  node servicios/martina/scripts/armar-qc.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const ts = createRequire(path.join(raiz, "package.json"))("typescript");
const destino = path.join(raiz, "servicios/martina/src/qc-erp");

// lo que usa el análisis corto y el informe largo (y nada de pantalla)
const ARCHIVOS = {
  "analizar": "src/lib/qc/analizar.ts",
  "informe-largo": "src/lib/qc/informe-largo.ts",
  "prompt": "src/lib/qc/prompt.ts",
  "prompt-informe": "src/lib/qc/prompt-informe.ts",
  "pasos": "src/lib/qc/pasos.ts",
  "slack": "src/lib/qc/slack.ts",
  "partes": "src/lib/qc/partes.ts",
  "dia-negocio": "src/lib/dia-negocio.ts",
};

fs.rmSync(destino, { recursive: true, force: true });
fs.mkdirSync(destino, { recursive: true });
for (const [nombre, rel] of Object.entries(ARCHIVOS)) {
  const fuente = fs.readFileSync(path.join(raiz, rel), "utf8");
  let js = ts.transpileModule(fuente, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
    fileName: rel,
  }).outputText;
  js = js.replace(/from\s+["'](\.\/|@\/lib\/)([\w-]+)["']/g, (m, _pre, mod) => {
    if (!ARCHIVOS[mod]) throw new Error(`${rel} importa ${mod}, que no está en la lista`);
    return `from "./${mod}.mjs"`;
  });
  /* El SDK lo pone Julieta (src/motor-qc.mjs): corre con la suscripción de Claude y, si falla, con la API. */
  js = js.replace(/from\s+["']@anthropic-ai\/sdk["']/g, 'from "../motor-qc.mjs"');
  const quedan = [...js.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]).filter((m) => !m.startsWith("./") && m !== "../motor-qc.mjs");
  if (quedan.length) throw new Error(`${rel} importa ${quedan.join(", ")}: sumarlo a la lista o a Julieta`);
  fs.writeFileSync(path.join(destino, `${nombre}.mjs`),
    `// GENERADO por scripts/armar-qc.mjs desde ${rel}. No editar acá: cambiar el original y volver a armar.\n${js}`);
}
console.log(`listo: ${Object.keys(ARCHIVOS).length} archivos en ${path.relative(raiz, destino)}`);
