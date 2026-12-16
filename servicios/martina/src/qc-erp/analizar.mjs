// GENERADO por scripts/armar-qc.mjs desde src/lib/qc/analizar.ts. No editar acá: cambiar el original y volver a armar.
/* El analizador del QC de llamadas (07/12). Sólo servidor: usa la clave de Claude y escribe con service role.
   Una grabación de Fathom atada a una llamada (sesionId) entra a la cola si es de un closer, dura lo suficiente y es desde
   QC_DESDE; se analiza una sola vez (reintenta hasta 3 si falla). Cada análisis guarda tokens y costo en dólares. */
import Anthropic from "../motor-qc.mjs";
import { COLUMNA_NOTA, ESQUEMA_QC, ESQUEMA_REVISION, ETAPAS_QC, SISTEMA_QC, SISTEMA_REVISION, VERSION_PROMPT, mensajeRevision } from "./prompt.mjs";
import { PASOS_GUION, ajustarPasos, aplicarRevision, calcularNotas, filtrarFallas, monologosValidos } from "./pasos.mjs";
export const MODELO_QC = process.env.QC_MODELO || "claude-opus-5-5";
/* Precio por millón de tokens (Opus 5.5). Si se cambia el modelo, ajustar. */
const PRECIO = { entrada: 4, salida: 20, cacheLectura: 0.4, cacheEscritura: 5 };
/* Sólo llamadas desde esta fecha entran solas: lo anterior (el histórico) se analiza a mano y con el OK del costo. */
export const QC_DESDE = process.env.QC_DESDE || "2026-12-01";
const MIN_FRASES = 60;
const MIN_MINUTOS = 12;
const MAX_INTENTOS = 3;
/* «00:04:44» → «04:44»; «01:02:03» queda igual. */
function minuto(t) {
    if (!t)
        return "--:--";
    const p = t.split(":");
    if (p.length === 3 && p[0] === "00")
        return `${p[1]}:${p[2]}`;
    return t;
}
/* La transcripción en texto plano y corto: une los turnos seguidos de la misma persona. */
export function transcripcionCompacta(frases) {
    const lineas = [];
    let quien = "";
    let buf = "";
    let t = "";
    for (const f of frases) {
        const q = (f.quien || "?").trim();
        const tx = (f.texto || "").replace(/\s+/g, " ").trim();
        if (!tx)
            continue;
        if (q === quien) {
            buf += " " + tx;
            continue;
        }
        if (buf)
            lineas.push(`${minuto(t)} ${quien}: ${buf}`);
        quien = q;
        buf = tx;
        t = f.t || "";
    }
    if (buf)
        lineas.push(`${minuto(t)} ${quien}: ${buf}`);
    return lineas.join("\n");
}
function duracionMin(frases) {
    const ult = frases[frases.length - 1]?.t;
    if (!ult)
        return 0;
    const p = ult.split(":").map(Number);
    const s = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + (p[1] || 0);
    return Math.round(s / 60);
}
function costo(u) {
    const e = u.input_tokens || 0;
    const s = u.output_tokens || 0;
    const cl = u.cache_read_input_tokens || 0;
    const ce = u.cache_creation_input_tokens || 0;
    return (e * PRECIO.entrada + s * PRECIO.salida + cl * PRECIO.cacheLectura + ce * PRECIO.cacheEscritura) / 1e6;
}
const nota = (n) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(10, Math.round(n * 10) / 10)) : null);
const numero = (n) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);
/* El esquema no admite null (tope de la API): los textos vacíos llegan como "" y los números sin dato como 0. Acá vuelven a null. */
function vaciosANull(v) {
    if (v === "")
        return null;
    if (Array.isArray(v))
        return v.map(vaciosANull);
    if (v && typeof v === "object")
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, vaciosANull(x)]));
    return v;
}
function normalizar(inf) {
    const i = vaciosANull(inf);
    i.notaGeneral = null;
    i.etapas = (i.etapas ?? []).map((e) => ({ ...e, nota: null }));
    i.pasos = i.pasos ?? [];
    i.fallas = i.fallas ?? [];
    i.resultado = { ...i.resultado, montoTotal: numero(i.resultado.montoTotal), pagadoEnLlamada: numero(i.resultado.pagadoEnLlamada), cuotas: numero(i.resultado.cuotas) };
    i.habloCloserPct = numero(i.habloCloserPct);
    return i;
}
/* Las grabaciones que faltan analizar: atadas a una llamada de un closer, desde QC_DESDE, sin fila lista u omitida. */
export async function pendientesQc(nube, limite, desde = QC_DESDE) {
    const { data: grabs, error } = await nube
        .from("grabaciones")
        .select("id, empieza, \"sesionId\"")
        .not("sesionId", "is", null)
        .gte("empieza", desde)
        .order("empieza", { ascending: false })
        .limit(400);
    if (error)
        throw new Error(error.message);
    const ids = (grabs ?? []).map((g) => g.id);
    if (!ids.length)
        return [];
    const { data: hechas } = await nube.from("qc_llamadas").select("id, estado, intentos").in("id", ids);
    const saltar = new Set((hechas ?? []).filter((h) => h.estado === "listo" || h.estado === "omitida" || (h.intentos ?? 0) >= MAX_INTENTOS).map((h) => h.id));
    return ids.filter((id) => !saltar.has(id)).slice(0, limite);
}
/**
 * El análisis de una transcripción, sin tocar la base: la primera pasada marca los pasos del guion, la revisión rescata los que
 * parecían faltar y las notas salen de la cuenta de lib/qc/pasos.ts. Lo usa analizarGrabacion y las pruebas con llamadas reales.
 */
export async function analizarTranscripcion(cliente, contexto, transcripcion) {
    const pedir = async (system, schema, content, maxTokens) => {
        const msg = await cliente.messages.stream({
            model: MODELO_QC,
            max_tokens: maxTokens,
            system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
            output_config: { effort: "medium", format: { type: "json_schema", schema } },
            messages: [{ role: "user", content }],
        }).finalMessage();
        if (msg.stop_reason === "refusal")
            throw new Error("El modelo no quiso analizar esta llamada");
        if (msg.stop_reason === "max_tokens")
            throw new Error("La respuesta se cortó por largo");
        const texto = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
        return { json: JSON.parse(texto), usage: msg.usage };
    };
    const uso = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const sumar = (u) => {
        uso.input_tokens += u.input_tokens || 0;
        uso.output_tokens += u.output_tokens || 0;
        uso.cache_read_input_tokens += u.cache_read_input_tokens || 0;
        uso.cache_creation_input_tokens += u.cache_creation_input_tokens || 0;
    };
    const primera = await pedir(SISTEMA_QC, ESQUEMA_QC, `${contexto}\n\n<transcripcion>\n${transcripcion}\n</transcripcion>`, 32000);
    sumar(primera.usage);
    const inf = normalizar(primera.json);
    if (inf.tipoLlamada === "venta") {
        /* Todos los pasos, en el orden del guion: el que el modelo no marcó cuenta como «no». */
        const marcados = new Map((inf.pasos ?? []).map((p) => [p.paso, p]));
        let pasos = PASOS_GUION.map((d) => marcados.get(d.id) ?? { paso: d.id, estado: "no", minuto: null, cita: null, porque: "No lo marcó el análisis" });
        /* «El prospecto habla» no se revisa: lo decide la lista de monólogos. */
        const dudosos = pasos.filter((p) => (p.estado === "no" || p.estado === "parcial") && p.paso !== "de_escucha");
        const marcadas = inf.fallas ?? [];
        let fallasRevisadas = [];
        if (dudosos.length || marcadas.length) {
            try {
                const rev = await pedir(SISTEMA_REVISION, ESQUEMA_REVISION, mensajeRevision(dudosos, transcripcion, marcadas), 16000);
                sumar(rev.usage);
                const r = vaciosANull(rev.json);
                pasos = aplicarRevision(pasos, r.pasos ?? [], transcripcion);
                fallasRevisadas = r.fallas ?? [];
            }
            catch {
                /* Si la revisión falla, quedan los pasos de la primera pasada: mejor una nota un poco dura que ninguna. */
            }
        }
        inf.monologos = monologosValidos(inf.monologos ?? [], transcripcion, inf.minutoPrecio);
        pasos = ajustarPasos(pasos, { inicioCortado: inf.inicioCortado === true, minutoPrecio: inf.minutoPrecio, monologos: inf.monologos });
        inf.pasos = pasos;
        inf.fallas = filtrarFallas(marcadas, fallasRevisadas, transcripcion);
        const calc = calcularNotas(pasos, inf.fallas ?? [], ETAPAS_QC.map((e) => e.id));
        inf.etapas = ETAPAS_QC.map((e) => ({
            ...(inf.etapas.find((x) => x.etapa === e.id) ?? { etapa: e.id, minuto: null, bien: null, mal: null, cita: null, fraseSugerida: null }),
            nota: calc.etapas[e.id],
        }));
        inf.notaGeneral = calc.general;
    }
    return { inf, uso };
}
export async function analizarGrabacion(nube, grabacionId, opciones = {}) {
    const { data: g, error: eg } = await nube
        .from("grabaciones")
        .select("id, \"sesionId\", titulo, empieza, transcripcion, \"grabadoPorNombre\", invitados")
        .eq("id", grabacionId)
        .maybeSingle();
    if (eg || !g)
        return { id: grabacionId, estado: "error", error: eg?.message || "No existe la grabación" };
    const { data: s } = g.sesionId
        ? await nube.from("sesiones").select("id, anfitrion, \"leadId\"").eq("id", g.sesionId).maybeSingle()
        : { data: null };
    let prospecto = null;
    if (s?.leadId) {
        const { data: l } = await nube.from("leads").select("nombre").eq("id", s.leadId).maybeSingle();
        prospecto = l?.nombre ?? null;
    }
    const closer = s?.anfitrion || g.grabadoPorNombre || null;
    const frases = Array.isArray(g.transcripcion) ? g.transcripcion : [];
    const dur = duracionMin(frases);
    const base = {
        id: g.id, grabacionId: g.id, sesionId: g.sesionId ?? null, closer, prospecto,
        fecha: g.empieza ?? null, duracionMin: dur, actualizadoEn: new Date().toISOString(),
    };
    const { data: previa } = await nube.from("qc_llamadas").select("estado, intentos").eq("id", g.id).maybeSingle();
    if (!opciones.forzar && previa && (previa.estado === "listo" || previa.estado === "omitida"))
        return { id: g.id, estado: previa.estado };
    if (frases.length < MIN_FRASES || dur < MIN_MINUTOS) {
        await nube.from("qc_llamadas").upsert({ ...base, estado: "omitida", motivoOmitida: `Transcripción corta (${frases.length} frases, ${dur} min)` });
        return { id: g.id, estado: "omitida" };
    }
    const intentos = (previa?.intentos ?? 0) + 1;
    await nube.from("qc_llamadas").upsert({ ...base, estado: "analizando", intentos, error: null });
    const clave = process.env.ANTHROPIC_API_KEY;
    if (!clave) {
        await nube.from("qc_llamadas").upsert({ ...base, estado: "error", intentos, error: "Falta ANTHROPIC_API_KEY" });
        return { id: g.id, estado: "error", error: "Falta ANTHROPIC_API_KEY" };
    }
    const fecha = g.empieza ? new Date(g.empieza).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }) : "";
    const contexto = `Closer: ${closer ?? "sin dato"}\nProspecto: ${prospecto ?? "la otra persona"}\nFecha: ${fecha}\nDuración: ${dur} min\nTítulo en Fathom: ${g.titulo ?? ""}`;
    const transcripcion = transcripcionCompacta(frases);
    try {
        const cliente = new Anthropic({ apiKey: clave, maxRetries: 2 });
        const { inf, uso } = await analizarTranscripcion(cliente, contexto, transcripcion);
        const msg = { usage: uso };
        const usd = costo(uso);
        const fila = {
            ...base,
            prospecto: prospecto || inf.prospecto || null,
            modelo: MODELO_QC, versionPrompt: VERSION_PROMPT,
            tokensEntrada: (msg.usage.input_tokens || 0) + (msg.usage.cache_read_input_tokens || 0) + (msg.usage.cache_creation_input_tokens || 0),
            tokensSalida: msg.usage.output_tokens || 0,
            costoUsd: Math.round(usd * 10000) / 10000,
            intentos, error: null, informe: inf, resumen: inf.resumen,
        };
        if (inf.tipoLlamada === "no_venta") {
            await nube.from("qc_llamadas").upsert({ ...fila, estado: "omitida", motivoOmitida: inf.motivoNoVenta || "No es una llamada de venta", resultadoSugerido: "No es de venta" });
            return { id: g.id, estado: "omitida", costoUsd: usd };
        }
        for (const e of inf.etapas)
            fila[COLUMNA_NOTA[e.etapa]] = nota(e.nota);
        Object.assign(fila, {
            estado: "listo",
            notaGeneral: nota(inf.notaGeneral),
            resultadoSugerido: inf.resultado.sugerido,
            resultadoMinuto: inf.resultado.minuto,
            resultadoDetalle: inf.resultado.detalle,
            pago: {
                programa: inf.resultado.programa, montoTotal: inf.resultado.montoTotal, moneda: inf.resultado.moneda,
                pagadoEnLlamada: inf.resultado.pagadoEnLlamada, metodo: inf.resultado.metodo, cuotas: inf.resultado.cuotas,
                proximoPaso: inf.resultado.proximoPaso,
            },
            objeciones: inf.objeciones ?? [],
            frasesNoCompra: inf.frasesNoCompra ?? [],
            prioridades: (inf.prioridades ?? []).slice(0, 3),
            habloCloserPct: typeof inf.habloCloserPct === "number" ? Math.max(0, Math.min(100, Math.round(inf.habloCloserPct))) : null,
        });
        const { error: eu } = await nube.from("qc_llamadas").upsert(fila);
        if (eu)
            throw new Error(eu.message);
        return { id: g.id, estado: "listo", costoUsd: usd };
    }
    catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        await nube.from("qc_llamadas").upsert({ ...base, estado: "error", intentos, error: m.slice(0, 500) });
        return { id: g.id, estado: "error", error: m };
    }
}
