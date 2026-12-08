/* Las notas de voz de las tareas, en texto (Juan, 08/12: «adjuntos y notas de voz dentro de las tareas»).

   Cada 5 minutos busca audios de tareas y comentarios sin transcribir (sql/notas-de-voz.sql), los baja del bucket
   privado `tareas`, los pasa por el Whisper local (audio.mjs: gratis, en el VPS) y guarda el texto en el mismo adjunto.
   En la app queda debajo del audio («Ver lo que dice»). De a 3 por vuelta para no tapar a Martina cuando le hablan;
   si uno falla 3 veces, se deja. MARTINA_NOTAS_DE_VOZ=0 lo apaga. */
import { rpcServicio } from "./archivo-fathom.mjs";
import { bajarDeTareas } from "./erp-tareas.mjs";
import { transcribir } from "./audio.mjs";

export function crearNotasDeVoz({ log }) {
  let corriendo = false;

  async function correr() {
    if (corriendo) return null;
    corriendo = true;
    let hechas = 0;
    try {
      const lista = (await rpcServicio("martina_audios_sin_transcribir", { p_limite: 3 })) ?? [];
      for (const { tabla, id, adjunto } of lista) {
        try {
          const bytes = await bajarDeTareas(adjunto.ruta);
          const texto = String(await transcribir(bytes, adjunto.nombre || "nota.webm")).trim();
          await rpcServicio("martina_poner_transcripcion", { p_tabla: tabla, p_id: id, p_adjunto: adjunto.id, p_texto: texto || "(sin palabras)" });
          hechas++;
        } catch (e) {
          log(`Notas de voz: no pude transcribir ${adjunto?.nombre} de ${tabla} ${id}: ${e.message}`);
          await rpcServicio("martina_poner_transcripcion", { p_tabla: tabla, p_id: id, p_adjunto: adjunto.id, p_texto: null }).catch(() => {});
        }
      }
      if (hechas) log(`Notas de voz: ${hechas} transcriptas.`);
      return hechas ? `${hechas} notas de voz transcriptas` : null;
    } catch (e) {
      log(`Notas de voz: ${e.message}`);
      return null;
    } finally {
      corriendo = false;
    }
  }

  function arrancar() {
    if (process.env.MARTINA_NOTAS_DE_VOZ === "0") return;
    setTimeout(() => correr(), 90_000);
    setInterval(() => correr(), 5 * 60_000);
  }

  return { correr, arrancar };
}
