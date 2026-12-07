/* El informe largo en sus dos partes (sirve en el navegador y en el servidor): la PARTE 1 son las notas de trabajo del modelo
   (datos del prospecto); el informe que se lee es la PARTE 2. */
export function partesInforme(md: string): { notas: string | null; informe: string } {
  const i = md.search(/^##\s*PARTE 2\b.*$/m);
  if (i < 0) return { notas: null, informe: md.trim() };
  const notas = md.slice(0, i).replace(/^##\s*PARTE 1\b.*$/m, "").trim();
  const informe = md.slice(i).replace(/^##\s*PARTE 2\b.*$/m, "").trim();
  return { notas: notas || null, informe };
}
