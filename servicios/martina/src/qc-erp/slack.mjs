// GENERADO por scripts/armar-qc.mjs desde src/lib/qc/slack.ts. No editar acá: cambiar el original y volver a armar.
/* El mensaje de Slack de cada llamada analizada (07/12). Lo arma el ERP al terminar el análisis y lo deja en qc_llamadas.slack;
   Julieta (el agente del VPS, antes Martina, que ya está en el canal privado #qc-llamadas) lo publica y marca slackEnviadoEn. Así el formato vive
   en el repo y Julieta sólo manda: el mensaje es el resumen con la nota; el hilo, el informe largo partido en mensajes.
   Slack no dibuja tablas ni títulos de markdown: las tablas pasan a una línea por fila y los títulos a negrita. */
import { ETAPAS_QC, COLUMNA_NOTA } from "./prompt.mjs";
export const CANAL_QC_SLACK = process.env.QC_SLACK_CANAL || "C0CQFD8TA6Q";
const BASE_ERP = process.env.QC_BASE_URL || "https://apicanta-erp.vercel.app";
/* Slack corta un mensaje cerca de los 4.000 caracteres: cada parte del hilo queda debajo. */
const MAX_PARTE = 3500;
const nota = (n) => (typeof n === "number" ? (Math.round(n * 10) / 10).toLocaleString("es-AR") : "–");
/* **negrita** → *negrita*; [texto](url) → <url|texto>. Lo demás de markdown en línea Slack lo entiende parecido. */
function enLinea(t) {
    return t
        .replace(/\*\*([^*]+)\*\*/g, "*$1*")
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "<$2|$1>")
        .replace(/<br\s*\/?>/gi, " · ");
}
const celdas = (linea) => linea.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const esSeparador = (linea) => /^\s*\|?\s*:?-{2,}/.test(linea);
/** Markdown del informe → mrkdwn de Slack. Una tabla queda como una línea por fila: «• Encabezado1: valor · Encabezado2: valor». */
export function markdownASlack(md) {
    const out = [];
    const lineas = md.replace(/\r/g, "").split("\n");
    for (let i = 0; i < lineas.length; i++) {
        const l = lineas[i];
        if (/^\s*\|/.test(l) && i + 1 < lineas.length && esSeparador(lineas[i + 1])) {
            const enc = celdas(l);
            i += 1;
            while (i + 1 < lineas.length && /^\s*\|/.test(lineas[i + 1])) {
                i += 1;
                const fila = celdas(lineas[i]);
                const [primera, ...resto] = fila;
                out.push(`• *${enLinea(primera)}*${resto.length ? " — " + resto.map((c, k) => (enc[k + 1] ? `${enc[k + 1]}: ${enLinea(c)}` : enLinea(c))).join(" · ") : ""}`);
            }
            continue;
        }
        const titulo = /^(#{1,6})\s+(.*)$/.exec(l);
        if (titulo) {
            out.push(`*${enLinea(titulo[2].replace(/\*\*/g, ""))}*`);
            continue;
        }
        if (/^\s*[-*]\s+/.test(l)) {
            out.push(l.replace(/^(\s*)[-*]\s+/, "$1• ").replace(/^.*$/, (x) => enLinea(x)));
            continue;
        }
        if (/^\s*---+\s*$/.test(l))
            continue;
        out.push(enLinea(l));
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
/** Parte un texto largo en mensajes de menos de MAX_PARTE, cortando entre párrafos (o entre líneas si un párrafo solo no entra). */
export function partir(texto, max = MAX_PARTE) {
    const partes = [];
    let actual = "";
    const sumar = (bloque, sep) => {
        if (!actual) {
            actual = bloque;
            return;
        }
        if ((actual + sep + bloque).length <= max)
            actual += sep + bloque;
        else {
            partes.push(actual);
            actual = bloque;
        }
    };
    for (const p of texto.split(/\n{2,}/)) {
        if (p.length <= max) {
            sumar(p, "\n\n");
            continue;
        }
        for (const l of p.split("\n")) {
            if (l.length <= max)
                sumar(l, "\n");
            else
                for (let i = 0; i < l.length; i += max)
                    sumar(l.slice(i, i + max), "\n");
        }
    }
    if (actual)
        partes.push(actual);
    return partes;
}
/** El resumen (mensaje principal) y el informe largo (hilo) de una llamada. `cargado`: el estado que tiene en el CRM, si se sabe. */
export function mensajeSlackQc(q, informeLargo, extra = {}) {
    const etapas = ETAPAS_QC.map((e) => `${e.corto} ${nota(q[COLUMNA_NOTA[e.id]])}`).join(" · ");
    const peor = q.objeciones.find((o) => o.resuelta === "no") ?? q.objeciones.find((o) => o.resuelta === "parcial");
    const sugerido = q.resultadoSugerido ?? "—";
    const cargado = extra.cargado ?? "";
    const difiere = cargado && q.resultadoSugerido && cargado !== q.resultadoSugerido;
    const fecha = q.fecha ? new Date(q.fecha).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "short" }) : "";
    const links = [`<${BASE_ERP}/qc-llamadas?llamada=${encodeURIComponent(q.id)}|Ver en el ERP>`, extra.linkFathom ? `<${extra.linkFathom}|Grabación de Fathom>` : ""].filter(Boolean).join(" · ");
    const lineas = [
        `*${q.closer ?? "Sin closer"} · ${q.prospecto ?? "Prospecto"} · ${nota(q.notaGeneral)}/10*${fecha ? `  _${fecha}${q.duracionMin ? ` · ${q.duracionMin} min` : ""}_` : ""}`,
        etapas,
        q.resumen ? `> ${q.resumen.replace(/\n+/g, " ")}` : "",
        `Según la llamada: *${sugerido}* · En el CRM: *${cargado || "Sin cargar"}*${difiere ? " :warning: no coincide" : ""}`,
        peor ? `Peor objeción: *${peor.categoria}* — «${peor.cita}» (${peor.minuto})` : "",
        q.prioridades.length ? `Para la próxima: ${q.prioridades.slice(0, 3).map((p, i) => `${i + 1}. ${p.titulo}`).join(" · ")}` : "",
        links,
        informeLargo ? "_El informe completo va en el hilo._" : "",
    ].filter(Boolean);
    return { canal: CANAL_QC_SLACK, mensaje: lineas.join("\n"), hilo: informeLargo ? partir(markdownASlack(informeLargo)) : [] };
}
