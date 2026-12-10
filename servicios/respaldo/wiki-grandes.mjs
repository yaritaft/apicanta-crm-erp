#!/usr/bin/env node
/* Lector de archivos grandes de la wiki (10/12). Corre en el servidor de la copia como el usuario `respaldo`.

   La app (Vercel) lee el texto de cada PDF y Word del Drive para que se pueda buscar, pero no baja archivos de más
   de 30 MB: esos quedan con «El archivo es muy grande para traer su texto.». Este lector los busca cada 10 minutos,
   los baja acá (hasta TOPE_MB), les saca el texto y lo guarda en la fila. Así un PDF grande que suban mañana también
   se encuentra, sin que nadie haga nada.

   - El Drive: usa el mismo acceso de sólo lectura que la copia semanal (se lo pide al ERP con RESPALDO_SECRETO).
   - La base: entra con un usuario propio (wiki_lector_grandes) que sólo puede llamar a dos funciones:
     wiki_grandes_pendientes() y wiki_grandes_guardar(), que sólo tocan filas marcadas «muy grande».
   - Un PDF de sólo imágenes (escaneado) no trae texto: lo lee Claude (OCR), de a pedazos de pocas páginas y con un
     tope de páginas por archivo. La clave de Claude va en /etc/apicanta-respaldo/claude.env. */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const DIR = path.dirname(new URL(import.meta.url).pathname);
const TEMPORAL = "/opt/apicanta-respaldo/wiki-temporal";
const TOPE_MB = 300;
const POR_PASADA = 5;
const TIEMPO_MS = 8 * 60_000;
const TOPE_TEXTO = 400_000;
const MUY_GRANDE = "El archivo es muy grande para traer su texto.";
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const SOLO_LECTURA = "https://www.googleapis.com/auth/drive.readonly";
/* OCR con Claude para los escaneados: tope de páginas por archivo (lo que pase de ahí no se lee) y de páginas por
   pedido. Cada pedido a Claude manda un pedazo del PDF de hasta MB_POR_PEDIDO (el límite de un pedido es 32 MB). */
const MODELO_OCR = "claude-opus-5-5";
const TOPE_PAGINAS_OCR = 150;
const PAGINAS_POR_PEDIDO = 20;
const MB_POR_PEDIDO = 18;
const MODULOS = path.join(DIR, "wiki-grandes-modulos/node_modules");

function leerEnv(archivo) {
  const env = {};
  for (const l of fs.readFileSync(archivo, "utf8").split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(l.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}

const base = leerEnv("/etc/apicanta-respaldo/wiki.env");
const g = leerEnv("/etc/apicanta-respaldo/drive.env");

/** Corre SQL en Supabase con el usuario de la wiki; el SQL va por la entrada (los textos pueden ser largos). */
function sql(consulta) {
  const r = spawnSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], {
    input: consulta, env: { ...process.env, ...base }, encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`Supabase: ${(r.stderr || "").trim().slice(0, 300)}`);
  return r.stdout;
}

/** Un texto como literal de SQL con comillas de dólar, con una marca que no aparece en el texto. */
function literal(s) {
  let marca;
  do marca = `t${randomBytes(6).toString("hex")}`; while (s.includes(`$${marca}$`));
  return `$${marca}$${s}$${marca}$`;
}

function guardar(id, texto, error) {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`id raro: ${id}`);
  const t = texto == null ? "null" : literal(texto);
  const e = error == null ? "null" : literal(error);
  return sql(`select wiki_grandes_guardar('${id}', ${t}, ${e});`).trim() === "t";
}

function pendientes() {
  const out = sql(`select json_agg(p) from wiki_grandes_pendientes(${POR_PASADA}) p;`).trim();
  return out ? JSON.parse(out) ?? [] : [];
}

/* ---------- Google (sólo lectura) ---------- */

let acceso = null;
let venceEn = 0;
async function token() {
  if (acceso && Date.now() < venceEn - 60_000) return acceso;
  const r = await fetch(`${g.ERP_URL.replace(/\/$/, "")}/api/respaldo/acceso`, { method: "POST", headers: { Authorization: `Bearer ${g.RESPALDO_SECRETO}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.acceso) throw new Error(`el ERP no dio el acceso al Drive (${j.error ?? r.status})`);
  if (!String(j.permisos ?? "").split(/\s+/).includes(SOLO_LECTURA)) throw new Error("el permiso del Drive no es el de sólo lectura");
  acceso = j.acceso;
  venceEn = Date.now() + (j.venceEnSegundos ?? 3600) * 1000;
  return acceso;
}

/** Baja el archivo a disco (no a memoria). Devuelve la ruta o un error para anotar. */
async function bajar(driveId) {
  const meta = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?fields=size,mimeType&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${await token()}` },
  });
  if (meta.status === 404) return { error: "El archivo ya no está en el Drive." };
  if (!meta.ok) return { reintentar: `Drive respondió ${meta.status}` };
  const { size } = await meta.json();
  if (Number(size) > TOPE_MB * 1_000_000) return { error: `Pesa más de ${TOPE_MB} MB: no se lee su texto.` };
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(5 * 60_000),
  });
  if (r.status === 403) return { error: "El dueño del archivo no deja bajarlo." };
  if (!r.ok) return { reintentar: `Drive respondió ${r.status}` };
  fs.mkdirSync(TEMPORAL, { recursive: true });
  const ruta = path.join(TEMPORAL, `${randomBytes(8).toString("hex")}`);
  const { Readable } = await import("node:stream");
  const { pipeline } = await import("node:stream/promises");
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(ruta));
  return { ruta };
}

async function leer(ruta, mime) {
  if (mime === DOCX) {
    const mammoth = (await import(path.join(MODULOS, "mammoth/lib/index.js"))).default;
    return (await mammoth.extractRawText({ path: ruta })).value;
  }
  const { getDocumentProxy } = await import(path.join(MODULOS, "unpdf/dist/index.mjs"));
  const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(ruta)));
  const partes = [];
  let largo = 0;
  /* Página por página, cortando al llegar al tope: un libro enorme no llena la memoria. */
  for (let n = 1; n <= pdf.numPages && largo < TOPE_TEXTO; n += 1) {
    const pagina = await pdf.getPage(n);
    const c = await pagina.getTextContent();
    const t = c.items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : " ") : "")).join("");
    partes.push(t);
    largo += t.length;
    pagina.cleanup();
  }
  await pdf.cleanup?.();
  return partes.join("\n\n");
}

/* ---------- OCR con Claude (PDF escaneado) ---------- */

/** Parte el PDF en pedazos de pocas páginas y le pide a Claude que transcriba el texto de cada uno, en orden.
    Devuelve el texto y cuántas páginas leyó; si no hay clave de Claude, null. */
async function ocrConClaude(ruta) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const { PDFDocument } = await import(path.join(MODULOS, "pdf-lib/dist/pdf-lib.esm.js"));
  const Anthropic = (await import(path.join(MODULOS, "@anthropic-ai/sdk/index.mjs"))).default;
  const claude = new Anthropic();
  const original = await PDFDocument.load(fs.readFileSync(ruta), { ignoreEncryption: true });
  const total = Math.min(original.getPageCount(), TOPE_PAGINAS_OCR);
  const partes = [];
  let largo = 0;
  for (let desde = 0; desde < total && largo < TOPE_TEXTO; ) {
    /* Un pedazo de hasta PAGINAS_POR_PEDIDO páginas; si pesa demasiado, se achica a la mitad. */
    let cuantas = Math.min(PAGINAS_POR_PEDIDO, total - desde);
    let bytes;
    for (;;) {
      const pedazo = await PDFDocument.create();
      const paginas = await pedazo.copyPages(original, Array.from({ length: cuantas }, (_, i) => desde + i));
      paginas.forEach((p) => pedazo.addPage(p));
      bytes = await pedazo.save();
      if (bytes.byteLength <= MB_POR_PEDIDO * 1_000_000 || cuantas === 1) break;
      cuantas = Math.max(1, Math.floor(cuantas / 2));
    }
    if (bytes.byteLength > MB_POR_PEDIDO * 1_000_000) { desde += cuantas; continue; } // una sola página enorme: se saltea
    const r = await claude.beta.messages.stream({
      model: MODELO_OCR,
      max_tokens: 64000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(bytes).toString("base64") } },
          { type: "text", text: "Es un documento escaneado. Transcribí todo el texto que se lee en estas páginas, en el orden en que aparece, tal cual está escrito (sin traducir, resumir ni corregir). Separá cada página con una línea en blanco. Respondé sólo con el texto transcripto, sin comentarios; si una página no tiene texto, no pongas nada por ella." },
        ],
      }],
    }).finalMessage();
    if (r.stop_reason === "refusal") throw new Error("Claude no quiso leer este documento");
    const t = r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    partes.push(t);
    largo += t.length;
    desde += cuantas;
  }
  return { texto: partes.join("\n\n"), paginas: total, deMas: original.getPageCount() > TOPE_PAGINAS_OCR };
}

/* ---------- La pasada ---------- */

const empezo = Date.now();
let leidos = 0, conTexto = 0, ocrPaginas = 0;
const errores = [];
try {
  for (const f of pendientes()) {
    if (Date.now() - empezo > TIEMPO_MS) break;
    if (f.driveMime !== PDF && f.driveMime !== DOCX) { guardar(f.id, null, "Este formato no se lee para buscar."); continue; }
    let ruta = null;
    try {
      const b = await bajar(f.driveId);
      if (b.error) { guardar(f.id, null, b.error); leidos += 1; continue; }
      if (b.reintentar) { guardar(f.id, null, MUY_GRANDE); errores.push(`${f.titulo}: ${b.reintentar}`); continue; }
      ruta = b.ruta;
      const texto = (await leer(ruta, f.driveMime)).replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").trim().slice(0, TOPE_TEXTO);
      leidos += 1;
      if (f.driveMime === PDF && texto.replace(/\s+/g, "").length < 40) {
        /* Escaneado: lo lee Claude. */
        const ocr = await ocrConClaude(ruta);
        const leido = ocr ? ocr.texto.replace(/\u0000/g, "").trim().slice(0, TOPE_TEXTO) : "";
        if (!ocr) guardar(f.id, null, "Es un PDF grande de imágenes (escaneado) y falta la clave de Claude para leerlo.");
        else if (leido.replace(/\s+/g, "").length < 40) guardar(f.id, null, "Es un PDF de imágenes: Claude no encontró texto para leer.");
        else {
          guardar(f.id, ocr.deMas ? `${leido}\n\n[Se leyeron las primeras ${TOPE_PAGINAS_OCR} páginas.]` : leido, null);
          conTexto += 1;
          ocrPaginas += ocr.paginas;
        }
      } else {
        guardar(f.id, texto, null);
        conTexto += 1;
      }
    } catch (e) {
      errores.push(`${f.titulo}: ${e instanceof Error ? e.message : e}`);
      try { guardar(f.id, null, MUY_GRANDE); } catch { /* queda para la próxima */ }
    } finally {
      if (ruta) fs.rmSync(ruta, { force: true });
    }
  }
} catch (e) {
  console.error("FALLÓ:", e instanceof Error ? e.message : e);
  process.exit(1);
}
console.log(JSON.stringify({ leidos, conTexto, ocrPaginas, errores, segundos: Math.round((Date.now() - empezo) / 1000) }));
