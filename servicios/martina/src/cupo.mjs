/* Cuántos Claude corren a la vez. Cada uno ocupa unos 200 MB y el servidor es compartido: con once personas escribiendo junto
   (la apertura) se quedaba sin memoria. Hasta 4; lo de fondo (canales, QC) usa como mucho 2, así siempre hay lugar para contestar. */
const TOPE = Math.max(1, Number(process.env.MARTINA_CLAUDES || 4));
const FONDO = Math.max(1, Math.min(TOPE, 2));
export function crearCupo({ tope = TOPE, fondo = FONDO } = {}) {
  let activos = 0, deFondo = 0;
  const espera = { charla: [], fondo: [] };
  const seguir = () => {
    while (activos < tope) {
      const tipo = espera.charla.length ? "charla" : espera.fondo.length && deFondo < fondo ? "fondo" : null;
      if (!tipo) return;
      activos++; if (tipo === "fondo") deFondo++;
      espera[tipo].shift()();
    }
  };
  return async function conCupo(tipo, hacer) {
    await new Promise((ok) => { espera[tipo].push(ok); seguir(); });
    try { return await hacer(); } finally { activos--; if (tipo === "fondo") deFondo--; seguir(); }
  };
}
export const conCupo = crearCupo();
