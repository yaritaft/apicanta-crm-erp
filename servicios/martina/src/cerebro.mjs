/* El segundo cerebro de Martina (Juan, 07/12: «que tenga acceso a absolutamente todo y se vaya actualizando
   constantemente, respetando los accesos»).

   Vive en Supabase (cerebro_docs + cerebro_trozos, ver sql/cerebro.sql): cada cosa que la empresa dice o escribe,
   partida en trozos con su vector (multilingual-e5-large) y su índice de palabras. Martina busca ahí con la sesión de
   quien pregunta, así que la base sólo le devuelve lo que esa persona puede ver (un closer no encuentra llamadas de
   servicio; un canal sólo lo encuentran sus miembros y los dueños).

   Qué lo mantiene al día (todo desde acá, salvo YouTube, que bloquea al servidor y se sube desde la Mac):
   - cada 10 min, lo que ya está en la base del ERP: llamadas de venta, reuniones de Fathom (las trae archivo-fathom),
     la wiki (Notion y Drive) y los webinars (cerebro_sincronizar_erp, en SQL);
   - cada 30 min, los canales de Slack (un documento por canal y por día);
   - una vez por día, la página web;
   - cada minuto, los vectores de lo nuevo (el embebedor local, embed/embebedor.py, en 127.0.0.1:8913).
   La academia (los videos de los programas) se subió una vez desde la Mac (scripts/subir-academia.py). */
import crypto from "node:crypto";
import { config } from "./config.mjs";
import { rpcServicio } from "./archivo-fathom.mjs";

const EMBED = () => (process.env.MARTINA_EMBED_URL || "http://127.0.0.1:8913").replace(/\/$/, "");
const WEB = (process.env.MARTINA_WEB_PAGINAS || "https://apicantait.com/,https://apicantait.com/v1,https://apicantait.com/v2,https://apicantait.com/v3,https://vsl.apicantait.com/")
  .split(",").map((x) => x.trim()).filter(Boolean);

export const FUENTES = {
  venta: "llamadas de venta (closers con leads, grabadas en Fathom)",
  reunion: "reuniones y llamadas de Fathom que no son de venta: internas del equipo y de servicio con alumnos",
  wiki: "la wiki del ERP: documentos de Notion y Drive (procesos, guiones, políticas)",
  webinar: "cada webinar con sus números (registrados, asistentes, llamadas, inversión) y su replay",
  youtube: "transcripciones de los videos y replays de YouTube",
  academia: "las clases de los programas (Hackear IT, IA, Biz, Principals…), transcriptas",
  web: "lo que dice la página web y las landings",
  slack: "lo que se habló en los canales de Slack (sólo los canales donde está quien pregunta)",
  persona: "cómo trabaja cada persona del equipo: su ritmo real (días y horario en el ERP, tareas a tiempo, atrasos) y lo que Martina aprendió de ella (sólo dueños)",
  biblioteca: "libros y métodos de gestión y coaching: el Sistema de Alto Rendimiento de Marcos Razzetti (OKRTs, reunión semanal, rendición de cuentas, delegación), Conversaciones Cruciales, Liderazgo y Cultura, y la obra de José Luis Parise (sólo dueños)",
  correo: "los mails de la cuenta de Google de la empresa (yari@apicanta.com): con quién se escribió, qué se acordó, pagos y proveedores (sólo Yari, Manu y Juan)",
  calendario: "los eventos del calendario de la cuenta de Google de la empresa: reuniones, invitados y horarios (sólo Yari, Manu y Juan)",
  qc: "los informes de calidad (QC) de las llamadas de los closers: notas por etapa, objeciones, qué mejorar (sólo quien tiene acceso al QC)",
};

/** Vectores de e5 (query o passage) del embebedor local. */
export async function embeber(textos, tipo = "query") {
  const r = await fetch(`${EMBED()}/embed`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ textos, tipo }), signal: AbortSignal.timeout(120_000),
  });
  if (!r.ok) throw new Error(`embebedor ${r.status}`);
  return (await r.json()).vectores;
}

const hash = (s) => crypto.createHash("md5").update(s).digest("hex");

/** Trozos de ~1.500 caracteres sin cortar líneas, con el título adelante (como en la base). */
export function trozar(lineas, titulo) {
  const out = [];
  let actual = [], largo = 0;
  for (const l of lineas.map((x) => String(x ?? "").trim()).filter(Boolean)) {
    if (largo + l.length > 1500 && actual.length) { out.push(actual); actual = []; largo = 0; }
    actual.push(l); largo += l.length + 1;
  }
  if (actual.length) out.push(actual);
  return out.map((ls, n) => ({ n, texto: `[${titulo}]\n${ls.join("\n")}` }));
}

function htmlATexto(h) {
  return String(h)
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/li|\/h\d|\/div|\/section|\/button|\/a)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 1)
    .filter((l, i, a) => a.indexOf(l) === i);
}

// La base es chica (Micro, 2 núcleos compartidos con el ERP): más de 3 búsquedas a la vez no salen
// antes, sólo se pisan, agotan el tiempo (500) y frenan la app del equipo. Las demás esperan turno.
const MAX_A_LA_VEZ = Number(process.env.MARTINA_CEREBRO_PARALELO || 3);
let activas = 0;
const cola = [];
async function conTurno(fn) {
  if (activas >= MAX_A_LA_VEZ) await new Promise((ok) => cola.push(ok));
  activas++;
  try { return await fn(); } finally { activas--; cola.shift()?.(); }
}

export function crearCerebro({ log, canales }) {
  const ocupado = new Set();
  const una = (nombre, fn) => async () => {
    if (ocupado.has(nombre)) return;
    ocupado.add(nombre);
    try { await fn(); } catch (e) { log(`Cerebro (${nombre}): ${e.message}`); } finally { ocupado.delete(nombre); }
  };

  async function guardar(doc) {
    const texto = doc.trozos.map((t) => t.texto).join("\n");
    return rpcServicio("cerebro_guardar", { p: { ...doc, hash: hash(`${doc.titulo}|${texto}|${(doc.emails ?? []).join(",")}`) } });
  }

  const vectores = una("vectores", async () => {
    const filas = (await rpcServicio("cerebro_sin_vector", { p_limite: 24, p_partes: 1, p_parte: 0, p_nuevos: true })) ?? [];
    if (!filas.length) return;
    const vs = await embeber(filas.map((f) => f.texto), "passage");
    await rpcServicio("cerebro_poner_vectores", { p: filas.map((f, i) => ({ id: f.id, v: vs[i] })) });
  });

  const erp = una("erp", async () => {
    const r = await rpcServicio("cerebro_sincronizar_erp", { p_limite: 150 });
    const n = Object.values(r ?? {}).reduce((a, b) => a + Number(b || 0), 0);
    if (n) log(`Cerebro: del ERP entraron ${JSON.stringify(r)}.`);
  });

  const slack = una("slack", async () => {
    if (!canales) return;
    let n = 0;
    for (const d of await canales.diasParaCerebro(2)) {
      const titulo = `${d.nombre} · ${d.dia}`;
      const res = await guardar({ id: `slack:${d.canal}:${d.dia}`, fuente: "slack", ref: `${d.canal}:${d.dia}`, titulo,
        fecha: `${d.dia}T12:00:00-03:00`, areas: null, privado: true, emails: d.emails, texto: d.lineas.join("\n"),
        meta: { canal: d.nombre }, trozos: trozar(d.lineas, titulo) });
      if (res !== "igual") n++;
    }
    if (n) log(`Cerebro: ${n} día(s) de canales actualizados.`);
  });

  const web = una("web", async () => {
    let n = 0;
    for (const url of WEB) {
      const r = await fetch(url, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (!r?.ok) continue;
      const html = await r.text();
      const titulo = (html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? url).trim();
      const lineas = htmlATexto(html);
      if (lineas.join(" ").length < 200) continue;
      const res = await guardar({ id: `web:${url}`, fuente: "web", ref: url, titulo: `Web: ${titulo} (${url.replace(/^https?:\/\//, "")})`,
        url, fecha: new Date().toISOString(), areas: null, privado: false, emails: [], texto: lineas.join("\n"),
        trozos: trozar(lineas, `Web ${url.replace(/^https?:\/\//, "")}`) });
      if (res !== "igual") n++;
    }
    if (n) log(`Cerebro: ${n} página(s) de la web actualizadas.`);
  });

  /** Busca con la sesión de quien pregunta. Varias consultas a la vez (sinónimos, otra forma de decirlo) y se fusionan. */
  async function buscar(yo, { consultas = [], fuentes = null, desde = null, hasta = null, cantidad = 12 } = {}) {
    const qs = [...new Set(consultas.map((q) => String(q ?? "").trim()).filter(Boolean))].slice(0, 4);
    // una fecha mal escrita no debe tumbar la búsqueda: se ignora
    const fecha = (x) => (/^\d{4}-\d{2}-\d{2}/.test(String(x ?? "")) ? String(x).slice(0, 10) : null);
    desde = fecha(desde); hasta = fecha(hasta);
    if (!qs.length) return { error: "Decime qué buscar." };
    let vs = [];
    try { vs = await embeber(qs, "query"); } catch (e) { log(`Cerebro: sin embebedor (${e.message}), busco sólo por palabras.`); }
    const juntos = new Map();
    // las consultas van en paralelo; un 5xx suelto (base fría, corte) se reintenta una vez
    const pedirUna = async (i) => {
      const body = { p_texto: qs[i], p_vector: vs[i] ? JSON.stringify(vs[i]) : null, p_fuentes: fuentes?.length ? fuentes : null,
        p_desde: desde || null, p_hasta: hasta || null, p_limite: 20 };
      const una = () => conTurno(() => yo.pedir("rpc/cerebro_buscar", { method: "POST", body }));
      let r = await una();
      if (!r.ok && r.status >= 500) r = await una();
      return r;
    };
    const respuestas = await Promise.all(qs.map((_, i) => pedirUna(i)));
    for (const r of respuestas) {
      if (!r.ok) return { error: r.status === 401 || r.status === 403 ? "La base no lo permite con los permisos de esta persona." : `Error ${r.status}` };
      (r.datos ?? []).forEach((f, rango) => {
        const k = `${f.doc_id}#${f.n}`;
        const prev = juntos.get(k);
        const puntos = 1 / (60 + rango) + (prev?.puntos ?? 0);
        juntos.set(k, { ...f, puntos });
      });
    }
    const top = [...juntos.values()].sort((a, b) => b.puntos - a.puntos).slice(0, Math.min(Math.max(cantidad, 1), 25));
    return {
      resultados: top.map((f) => ({
        doc: f.doc_id, trozo: f.n, fuente: f.fuente, titulo: f.titulo, fecha: String(f.fecha ?? "").slice(0, 10), link: f.url,
        minuto: f.desde_seg != null ? `${Math.floor(f.desde_seg / 60)}:${String(f.desde_seg % 60).padStart(2, "0")}` : null,
        texto: String(f.texto ?? "").slice(0, 1800),
      })),
      nota: "Las transcripciones son automáticas (los nombres pueden venir mal escritos). Si no aparece algo, puede que no exista o que esta persona no tenga acceso: nunca supongas cuál de las dos.",
    };
  }

  /** Un documento entero (o los trozos alrededor de uno), con la sesión de quien pregunta. */
  async function leer(yo, { doc, trozo = null, desde = 0 } = {}) {
    if (!doc) return { error: "Decime qué documento (doc)." };
    if (trozo != null) {
      const r = await yo.pedir("rpc/cerebro_contexto", { method: "POST", body: { p_doc: doc, p_n: trozo, p_radio: 3 } });
      if (!r.ok) return { error: `Error ${r.status}` };
      if (!(r.datos ?? []).length) return { error: "No lo encuentro (o esta persona no tiene acceso)." };
      return { doc, trozos: r.datos.map((t) => ({ n: t.n, texto: t.texto })) };
    }
    const r = await yo.pedir("cerebro_docs", { query: `select=id,fuente,titulo,url,fecha,resumen,texto,meta&id=eq.${encodeURIComponent(doc)}` });
    if (!r.ok) return { error: `Error ${r.status}` };
    const d = (r.datos ?? [])[0];
    if (!d) return { error: "No lo encuentro (o esta persona no tiene acceso)." };
    const t = String(d.texto ?? "");
    const ini = Math.max(0, Number(desde) || 0);
    return { doc: d.id, fuente: d.fuente, titulo: d.titulo, fecha: String(d.fecha ?? "").slice(0, 10), link: d.url, datos: d.meta,
      resumen: d.resumen, texto: t.slice(ini, ini + 40_000), sigue: t.length > ini + 40_000 ? ini + 40_000 : null };
  }

  return {
    buscar, leer, guardar,
    correr: async () => { await erp(); await slack(); await web(); await vectores(); return "cerebro al día"; },
    arrancar() {
      if (!config.supabaseServicio) return;
      log("Cerebro: sincronizo el ERP, los canales y la web, y embebo lo nuevo.");
      setTimeout(erp, 90_000);
      setInterval(erp, 10 * 60_000);
      setTimeout(slack, 3 * 60_000);
      setInterval(slack, 30 * 60_000);
      setTimeout(web, 5 * 60_000);
      setInterval(web, 24 * 3600_000);
      setInterval(vectores, 60_000);
    },
  };
}
