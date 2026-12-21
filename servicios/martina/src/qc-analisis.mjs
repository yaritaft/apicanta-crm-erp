/* El QC de las llamadas de los closers, generado en el VPS (08/12, pedido de Juan Cruz: «para generar los informes usemos el VPS, y
   guardemos todo siempre en Supabase al cerebro»). Antes corría en dos crons de Vercel (/api/cron/qc y /api/cron/qc-informe).

   La lógica NO está reescrita: src/qc-erp/ es src/lib/qc del ERP sin los tipos (scripts/armar-qc.mjs), así los prompts y las reglas
   tienen una sola fuente. Acá sólo está el ciclo:
   - cada 5 min (antes 15), hasta 2 grabaciones nuevas → análisis corto (qc_llamadas, estado «listo»);
   - después, 1 informe largo por vuelta (~3 min) con su mensaje de Slack armado, que publica qc-slack.mjs;
   - desde el 08/12 corre con el plan Max de Juan en Sonnet 5.5 (motor-qc.mjs), sin costo por llamada; si falla, por la API;
   - cada informe va al cerebro como documento PRIVADO de Juan (test@apicanta.com y ceo@tumetamorfosis.com): el QC lo ve sólo él
     hasta que diga otra cosa.
   Tope de gasto mensual compartido (QC_TOPE_MENSUAL_USD, 60 por defecto) y sólo desde QC_DESDE: el histórico no entra solo. */
import { createClient } from "@supabase/supabase-js";
import { config } from "./config.mjs";
import { trozar } from "./cerebro.mjs";
import { pendientesQc, analizarGrabacion } from "./qc-erp/analizar.mjs";
import { pendientesInforme, generarInformeLargo } from "./qc-erp/informe-largo.mjs";
import { MOTOR_QC, logMotorQc } from "./motor-qc.mjs";

const CADA_MS = 5 * 60_000; /* 21/12: cada 5 min, para que la llamada se analice apenas entra la grabación (antes 15) */
const POR_VUELTA = 2;
const QUIENES_VEN = (process.env.QC_VEN || "test@apicanta.com,ceo@tumetamorfosis.com").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
const ERP = (process.env.QC_BASE_URL || config.erpUrl || "https://apicanta-erp.vercel.app").replace(/\/$/, "");

const fechaAR = (f) => (f ? new Date(f).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }) : "");

/** El documento del cerebro de un informe: un encabezado con lo principal y después el informe entero. */
export function docDeQc(q) {
  const titulo = `QC · ${q.closer ?? "closer"} con ${q.prospecto ?? "lead"} · ${fechaAR(q.fecha)}`;
  const cabeza = [
    `Closer: ${q.closer ?? "sin dato"} · Prospecto: ${q.prospecto ?? "sin dato"} · Fecha: ${fechaAR(q.fecha)} · Duración: ${q.duracionMin ?? "?"} min`,
    `Nota general: ${q.notaGeneral ?? "sin nota"} · Resultado: ${q.resultadoSugerido ?? "sin dato"}${q.resultadoDetalle ? ` (${q.resultadoDetalle})` : ""}`,
    q.resumen ? `Resumen: ${q.resumen}` : "",
    ...(q.prioridades ?? []).map((p, i) => `Prioridad ${i + 1}: ${[p.titulo, p.fraseSugerida].filter(Boolean).join(" — ")}`),
    ...(q.objeciones ?? []).map((o) => `Objeción (${o.categoria ?? "?"}${o.minuto ? `, ${o.minuto}` : ""}, resuelta: ${o.resuelta ?? "?"}): ${[o.cita, o.respuesta && `respuesta: ${o.respuesta}`, o.mejorRespuesta && `mejor: ${o.mejorRespuesta}`].filter(Boolean).join(" · ")}`),
  ].filter(Boolean);
  const lineas = [...cabeza, "", ...String(q.informeLargo ?? "").split("\n")];
  return {
    id: `qc:${q.id}`, fuente: "qc", ref: q.id, titulo, url: `${ERP}/qc-llamadas?llamada=${encodeURIComponent(q.id)}`,
    fecha: q.fecha, areas: null, privado: true, emails: QUIENES_VEN, texto: lineas.join("\n"),
    meta: { closer: q.closer, prospecto: q.prospecto, nota: q.notaGeneral, resultado: q.resultadoSugerido, version: q.versionInforme },
    trozos: trozar(lineas, titulo),
  };
}

export function crearQcAnalisis({ log, cerebro }) {
  const db = config.supabaseServicio && config.supabaseUrl
    ? createClient(config.supabaseUrl, config.supabaseServicio, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  let corriendo = false;

  async function gastadoDelMes() {
    const ini = new Date(); ini.setUTCDate(1); ini.setUTCHours(0, 0, 0, 0);
    const { data, error } = await db.from("qc_llamadas").select('costoUsd, "costoInformeUsd"').gte("actualizadoEn", ini.toISOString());
    if (error) throw new Error(error.message);
    return (data ?? []).reduce((a, g) => a + Number(g.costoUsd || 0) + Number(g.costoInformeUsd || 0), 0);
  }

  /** Los informes largos que todavía no están (o cambiaron) en el cerebro. cerebro_guardar compara el hash: lo igual no se toca. */
  async function alCerebro(limite = 30) {
    if (!cerebro?.guardar) return 0;
    const { data, error } = await db.from("qc_llamadas")
      .select('id, closer, prospecto, fecha, "duracionMin", "notaGeneral", "resultadoSugerido", "resultadoDetalle", resumen, prioridades, objeciones, "informeLargo", "versionInforme"')
      .not("informeLargo", "is", null).order("informeLargoEn", { ascending: false }).limit(limite);
    if (error) throw new Error(error.message);
    let n = 0;
    for (const q of data ?? []) if ((await cerebro.guardar(docDeQc(q))) !== "igual") n++;
    return n;
  }

  async function vuelta() {
    if (!db || corriendo) return "el QC ya está corriendo";
    corriendo = true;
    try {
      const tope = Number(process.env.QC_TOPE_MENSUAL_USD || 60);
      let gastado = await gastadoDelMes();
      const hechos = [];
      if (gastado < tope) {
        for (const id of await pendientesQc(db, POR_VUELTA)) {
          const r = await analizarGrabacion(db, id);
          hechos.push(`${r.estado}${r.costoUsd ? ` US$${r.costoUsd.toFixed(2)}` : ""}${r.error ? ` (${r.error.slice(0, 80)})` : ""}`);
          gastado += r.costoUsd ?? 0;
          if (gastado >= tope) break;
        }
      }
      if (gastado < tope) {
        const [id] = await pendientesInforme(db, 1);
        if (id) {
          const r = await generarInformeLargo(db, id);
          hechos.push(`informe ${r.estado}${r.costoUsd ? ` US$${r.costoUsd.toFixed(2)}` : ""}${r.error ? ` (${r.error.slice(0, 80)})` : ""}`);
          gastado += r.costoUsd ?? 0;
        }
      } else log(`QC: tope del mes alcanzado (US$ ${gastado.toFixed(2)} de ${tope}); sigue el mes que viene.`);
      const alCer = await alCerebro();
      if (hechos.length || alCer) log(`QC: ${hechos.join(", ") || "sin llamadas nuevas"}${alCer ? `; ${alCer} informe(s) al cerebro` : ""} · mes US$ ${gastado.toFixed(2)}/${tope}.`);
      return hechos.length ? hechos.join(", ") : "sin llamadas nuevas";
    } catch (e) {
      log(`QC: ${e.message}`);
      return `error: ${e.message}`;
    } finally {
      corriendo = false;
    }
  }

  return {
    correr: vuelta,
    arrancar() {
      if (!db) return log("QC: sin clave de servicio, no analizo llamadas.");
      if (!config.tieneIA) return log("QC: sin clave de Claude, no analizo llamadas.");
      if (process.env.MARTINA_QC_ANALISIS === "0") return log("QC: apagado (MARTINA_QC_ANALISIS=0).");
      logMotorQc(log);
      log(`QC: analizo las llamadas nuevas de los closers cada 5 min (${MOTOR_QC === "suscripcion" ? `suscripción de Claude, ${process.env.QC_MODELO}` : "API de Anthropic"}) y guardo los informes en el cerebro.`);
      setTimeout(vuelta, 3 * 60_000);
      setInterval(vuelta, CADA_MS);
    },
  };
}
