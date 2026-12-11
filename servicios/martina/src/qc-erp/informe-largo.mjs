// GENERADO por scripts/armar-qc.mjs desde src/lib/qc/informe-largo.ts. No editar acá: cambiar el original y volver a armar.
/* El informe largo de una llamada (07/12): el análisis por secciones estilo Marcos (prompt-informe.ts), en markdown, que se lee en el
   panel de la llamada y va al hilo de Slack. Sólo servidor. Corre DESPUÉS del QC corto (analizar.ts) y aparte, en su propio cron,
   porque tarda varios minutos: escribe ~20 mil tokens. Al terminar deja armado el mensaje de Slack (slack.ts) para que Julieta lo
   publique en #qc-llamadas. Reintenta hasta 3 veces si falla. */
import Anthropic from "../motor-qc.mjs";
import { MODELO_QC, QC_DESDE, transcripcionCompacta } from "./analizar.mjs";
import { SISTEMA_INFORME, VERSION_INFORME, mensajeInforme } from "./prompt-informe.mjs";
import { mensajeSlackQc } from "./slack.mjs";
import { ETAPAS_QC } from "./prompt.mjs";
import { agregarPorQue, calcularNotas, forzarNotasEnInforme, notasParaInforme, porQueCadaNota } from "./pasos.mjs";
import { partesInforme } from "./partes.mjs";
export { partesInforme };
const PRECIO = { entrada: 4, salida: 20, cacheLectura: 0.4, cacheEscritura: 5 };
const MAX_INTENTOS = 3;
function costo(u) {
    return ((u.input_tokens || 0) * PRECIO.entrada + (u.output_tokens || 0) * PRECIO.salida
        + (u.cache_read_input_tokens || 0) * PRECIO.cacheLectura + (u.cache_creation_input_tokens || 0) * PRECIO.cacheEscritura) / 1e6;
}
/** Las llamadas con QC listo que todavía no tienen informe largo (desde QC_DESDE, menos de 3 intentos). */
export async function pendientesInforme(nube, limite, desde = QC_DESDE) {
    const { data, error } = await nube
        .from("qc_llamadas")
        .select("id")
        .eq("estado", "listo")
        .is("informeLargo", null)
        .lt("intentosInforme", MAX_INTENTOS)
        .gte("fecha", desde)
        .order("fecha", { ascending: false })
        .limit(limite);
    if (error)
        throw new Error(error.message);
    return (data ?? []).map((r) => r.id);
}
export async function generarInformeLargo(nube, id, opciones = {}) {
    const { data: q, error: eq } = await nube.from("qc_llamadas").select("*").eq("id", id).maybeSingle();
    if (eq || !q)
        return { id, estado: "error", error: eq?.message || "No hay QC de esta llamada" };
    if (q.estado !== "listo")
        return { id, estado: "salteado", error: `El QC está «${q.estado}»` };
    if (q.informeLargo && !opciones.forzar)
        return { id, estado: "salteado" };
    const clave = process.env.ANTHROPIC_API_KEY;
    if (!clave)
        return { id, estado: "error", error: "Falta ANTHROPIC_API_KEY" };
    const intentos = (q.intentosInforme ?? 0) + 1;
    await nube.from("qc_llamadas").update({ intentosInforme: intentos, errorInforme: null }).eq("id", id);
    try {
        const { data: g } = await nube.from("grabaciones").select("id, titulo, empieza, transcripcion").eq("id", q.grabacionId).maybeSingle();
        if (!g)
            throw new Error("No existe la grabación");
        const { data: s } = q.sesionId
            ? await nube.from("sesiones").select("\"estadoLlamada\", grabacion").eq("id", q.sesionId).maybeSingle()
            : { data: null };
        /* Las 3 prioridades del informe anterior del mismo closer: el informe nuevo dice si las ejecutó. */
        const { data: prev } = q.closer
            ? await nube.from("qc_llamadas").select("prioridades").eq("closer", q.closer).eq("estado", "listo").lt("fecha", q.fecha).order("fecha", { ascending: false }).limit(1)
            : { data: [] };
        const previas = (prev?.[0]?.prioridades ?? [])
            .map((p) => [p.titulo, p.fraseSugerida].filter(Boolean).join(" — "));
        const fecha = g.empieza ? new Date(g.empieza).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }) : "";
        const frases = Array.isArray(g.transcripcion) ? g.transcripcion : [];
        /* Los pasos marcados y las notas calculadas del análisis (desde qc-2026-12-11): el informe las explica, no las inventa. */
        const inf = (q.informe ?? null);
        const conPasos = !!inf?.pasos?.length;
        const calc = conPasos ? calcularNotas(inf.pasos, inf.fallas ?? [], ETAPAS_QC.map((e) => e.id)) : null;
        const notas = conPasos ? notasParaInforme(inf.pasos, inf.fallas ?? [], ETAPAS_QC) : undefined;
        const cliente = new Anthropic({ apiKey: clave, maxRetries: 2 });
        const msg = await cliente.messages.stream({
            model: MODELO_QC,
            max_tokens: 64000,
            thinking: { type: "adaptive" },
            output_config: { effort: "medium" },
            system: [{ type: "text", text: SISTEMA_INFORME, cache_control: { type: "ephemeral" } }],
            messages: [{
                    role: "user",
                    content: mensajeInforme({
                        closer: q.closer ?? null, prospecto: q.prospecto ?? null, fecha, duracionMin: q.duracionMin ?? 0, titulo: g.titulo ?? null,
                        prioridadesAnteriores: previas, transcripcion: transcripcionCompacta(frases), notas,
                    }),
                }],
        }).finalMessage();
        const usd = Math.round(costo(msg.usage) * 10000) / 10000;
        if (msg.stop_reason === "refusal")
            throw new Error("El modelo no quiso analizar esta llamada");
        if (msg.stop_reason === "max_tokens")
            throw new Error("El informe se cortó por largo");
        const crudo = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
        const md = calc
            ? agregarPorQue(forzarNotasEnInforme(crudo, calc, ETAPAS_QC), porQueCadaNota(inf.pasos, inf.fallas ?? [], ETAPAS_QC))
            : crudo;
        if (md.length < 500)
            throw new Error("El informe salió vacío");
        const fila = { ...q, objeciones: q.objeciones ?? [], prioridades: q.prioridades ?? [], frasesNoCompra: q.frasesNoCompra ?? [] };
        const slack = mensajeSlackQc(fila, partesInforme(md).informe, { cargado: s?.estadoLlamada ?? null, linkFathom: s?.grabacion ?? null });
        const { error: eu } = await nube.from("qc_llamadas").update({
            informeLargo: md, informeLargoEn: new Date().toISOString(), versionInforme: VERSION_INFORME, costoInformeUsd: usd, errorInforme: null,
            /* Si ya se mandó (se regeneró a mano), no se vuelve a mandar. */
            ...(q.slackEnviadoEn ? {} : { slack }),
        }).eq("id", id);
        if (eu)
            throw new Error(eu.message);
        return { id, estado: "listo", costoUsd: usd };
    }
    catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        await nube.from("qc_llamadas").update({ errorInforme: m.slice(0, 500) }).eq("id", id);
        return { id, estado: "error", error: m };
    }
}
