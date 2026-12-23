/* Los mensajes de los follow ups, escritos en el VPS (22/12, pedido de Mariano y Juan Cruz: que la IA lea la llamada que no cerró y
   escriba el mensaje de cada paso con lo que dijo la persona).

   La lógica NO está reescrita: src/follow-ups-erp/ es src/lib/follow-ups del ERP sin los tipos (scripts/armar-follow-ups.mjs). El ERP
   arma los planes, los cierra y los pone en el Google Calendar (/api/cron/follow-ups); acá sólo se escriben los que tienen `pedido`.
   Cada 2 min, hasta 3 por vuelta y FOLLOW_UPS_POR_DIA por día (60 por defecto), con la suscripción de Claude (motor-qc.mjs). */
import { createClient } from "@supabase/supabase-js";
import { config } from "./config.mjs";
import { pedidosFu, redactarFu } from "./follow-ups-erp/redactar.mjs";

const CADA_MS = 2 * 60_000;
const POR_VUELTA = 3;
const POR_DIA = Number(process.env.FOLLOW_UPS_POR_DIA || 60);

export function crearFollowUps({ log, db = null, pedidos = pedidosFu, redactar = redactarFu, porDia = POR_DIA }) {
  const base = db ?? (config.supabaseServicio && config.supabaseUrl
    ? createClient(config.supabaseUrl, config.supabaseServicio, { auth: { persistSession: false, autoRefreshToken: false } }) : null);
  let corriendo = false, dia = "", escritos = 0;

  async function vuelta() {
    if (!base) return "sin clave de servicio";
    if (corriendo) return "los follow ups ya se están escribiendo";
    corriendo = true;
    try {
      const hoy = new Date().toISOString().slice(0, 10);
      if (hoy !== dia) { dia = hoy; escritos = 0; }
      /* Se miran varios de más: los que esperan la grabación no le tapan el lugar a los que ya se pueden escribir. */
      const hechos = [];
      for (const id of await pedidos(base, 40)) {
        if (hechos.length >= POR_VUELTA) break;
        if (escritos >= porDia) { log(`Follow ups: tope del día (${porDia}); siguen mañana.`); break; }
        const r = await redactar(base, id);
        if (r.estado === "espera") continue;
        escritos++;
        hechos.push(r.estado === "escrito" ? `escrito con ${r.con}` : `error (${(r.error ?? "").slice(0, 80)})`);
      }
      if (hechos.length) log(`Follow ups: ${hechos.join(", ")}.`);
      return hechos.length ? hechos.join(", ") : "sin follow ups para escribir";
    } catch (e) {
      log(`Follow ups: ${e.message}`);
      return `error: ${e.message}`;
    } finally {
      corriendo = false;
    }
  }

  return {
    correr: vuelta,
    arrancar() {
      if (!base) return log("Follow ups: sin clave de servicio, no escribo mensajes.");
      if (!config.tieneIA) return log("Follow ups: sin clave de Claude, no escribo mensajes.");
      if (process.env.MARTINA_FOLLOW_UPS === "0") return log("Follow ups: apagado (MARTINA_FOLLOW_UPS=0).");
      log("Follow ups: escribo los mensajes de las llamadas que no cerraron, cada 2 min.");
      setTimeout(vuelta, 60_000);
      setInterval(vuelta, CADA_MS);
    },
  };
}
