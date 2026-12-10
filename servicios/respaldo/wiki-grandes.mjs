#!/usr/bin/env node
/* Lector de archivos grandes de la wiki (10/12). Corre en el servidor de la copia como el usuario `respaldo`.

   La app (Vercel) lee el texto de cada PDF y Word del Drive para que se pueda buscar, pero no baja archivos de más
   de 30 MB: esos quedan con «El archivo es muy grande para traer su texto.». Este lector los busca cada 10 minutos,
   los baja acá (hasta TOPE_MB), les saca el texto y lo guarda en la fila. Así un PDF grande que suban mañana también
   se encuentra, sin que nadie haga nada.

   - El Drive: usa el mismo acceso de sólo lectura que la copia semanal (se lo pide al ERP con RESPALDO_SECRETO).
   - La base: entra con un usuario propio (wiki_lector_grandes) que sólo puede llamar a dos funciones:
     wiki_grandes_pendientes() y wiki_grandes_guardar(), que sólo tocan filas marcadas «muy grande».
   - Un PDF de sólo imágenes (escaneado) no trae texto: lo lee Claude Code con la suscripción, que corre como el
     usuario `claude` (servicio apicanta-wiki-ocr). Este lector no ve esa sesión: parte el escaneo en pedazos de pocas
     páginas y los deja en OCR/entrada; el otro servicio deja el texto de cada pedazo en OCR/salida, y en la pasada
     siguiente este lector lo junta y lo guarda. Tope de páginas por archivo: TOPE_PAGINAS_OCR. */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const DIR = path.dirname(new URL(import.meta.url).pathname);
const TEMPORAL = "/opt/apicanta-respaldo/wiki-temporal";
const TOPE_MB = 300;
const POR_PASADA = 20;
const TIEMPO_MS = 8 * 60_000;
const TOPE_TEXTO = 400_000;
const MUY_GRANDE = "El archivo es muy grande para traer su texto.";
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const SOLO_LECTURA = "https://www.googleapis.com/auth/drive.readonly";
/* OCR de los escaneados con Claude Code: tope de páginas por archivo (lo que pase de ahí no se lee) y tamaño de cada
   pedazo que lee Claude de una vez. */
const OCR = "/var/lib/apicanta-wiki-ocr";
const TOPE_PAGINAS_OCR = 150;
const PAGINAS_POR_PEDAZO = 10;
const MB_POR_PEDAZO = 18;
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

/* ---------- OCR con Claude Code (PDF escaneado) ---------- */

const entrada = (id) => fs.readdirSync(path.join(OCR, "entrada")).filter((n) => n.startsWith(`${id}.`));
const salida = (id) => fs.readdirSync(path.join(OCR, "salida")).filter((n) => n.startsWith(`${id}.`));
function limpiarOcr(id) {
  for (const n of entrada(id)) fs.rmSync(path.join(OCR, "entrada", n), { force: true });
  for (const n of salida(id)) fs.rmSync(path.join(OCR, "salida", n), { force: true });
}

/** En qué anda el OCR de un archivo: nada, esperando a Claude, listo (con el texto) o con error. */
function estadoOcr(id) {
  const ent = entrada(id);
  const total = ent.find((n) => n.endsWith(".partes"));
  if (!total) return { estado: "nada" };
  const sal = salida(id);
  const err = sal.find((n) => n.endsWith(".err"));
  if (err) return { estado: "error", motivo: fs.readFileSync(path.join(OCR, "salida", err), "utf8").trim().slice(0, 200) };
  const { partes, deMas } = JSON.parse(fs.readFileSync(path.join(OCR, "entrada", total), "utf8"));
  const textos = partes.map((p) => path.join(OCR, "salida", `${p}.txt`));
  if (!textos.every((t) => fs.existsSync(t))) return { estado: "esperando" };
  return { estado: "listo", texto: textos.map((t) => fs.readFileSync(t, "utf8").trim()).join("\n\n"), paginas: partes.length, deMas };
}

/** Parte el escaneo en pedazos chicos y los deja para que los lea Claude Code. */
async function encolarOcr(id, ruta) {
  const { PDFDocument } = await import(path.join(MODULOS, "pdf-lib/dist/pdf-lib.esm.js"));
  const original = await PDFDocument.load(fs.readFileSync(ruta), { ignoreEncryption: true });
  const total = Math.min(original.getPageCount(), TOPE_PAGINAS_OCR);
  const partes = [];
  for (let desde = 0; desde < total; ) {
    let cuantas = Math.min(PAGINAS_POR_PEDAZO, total - desde);
    let bytes;
    for (;;) {
      const pedazo = await PDFDocument.create();
      (await pedazo.copyPages(original, Array.from({ length: cuantas }, (_, i) => desde + i))).forEach((p) => pedazo.addPage(p));
      bytes = await pedazo.save();
      if (bytes.byteLength <= MB_POR_PEDAZO * 1_000_000 || cuantas === 1) break;
      cuantas = Math.max(1, Math.floor(cuantas / 2));
    }
    if (bytes.byteLength <= MB_POR_PEDAZO * 1_000_000) { // una sola página enorme se saltea
      const nombre = `${id}.p${String(desde + 1).padStart(4, "0")}`;
      fs.writeFileSync(path.join(OCR, "entrada", `${nombre}.pdf`), bytes, { mode: 0o640 });
      partes.push(nombre);
    }
    desde += cuantas;
  }
  /* El índice va último: el otro servicio sólo toma un archivo cuando su índice ya está. */
  fs.writeFileSync(path.join(OCR, "entrada", `${id}.partes`), JSON.stringify({ partes, deMas: original.getPageCount() > TOPE_PAGINAS_OCR }), { mode: 0o640 });
  return partes.length;
}

/* ---------- La pasada ---------- */

const empezo = Date.now();
let leidos = 0, conTexto = 0, ocrPaginas = 0, encolados = 0;
const errores = [];
try {
  for (const f of pendientes()) {
    if (Date.now() - empezo > TIEMPO_MS) break;
    if (f.driveMime !== PDF && f.driveMime !== DOCX) { guardar(f.id, null, "Este formato no se lee para buscar."); continue; }
    let ruta = null;
    try {
      /* Un escaneo que ya está con Claude: se espera, se guarda lo que leyó o se anota que no pudo. */
      const ocr = estadoOcr(f.id);
      if (ocr.estado === "esperando") { guardar(f.id, null, MUY_GRANDE); continue; }
      if (ocr.estado === "error") { guardar(f.id, null, `Claude no pudo leer el escaneo: ${ocr.motivo}`); limpiarOcr(f.id); leidos += 1; continue; }
      if (ocr.estado === "listo") {
        const leido = ocr.texto.replace(/\u0000/g, "").trim().slice(0, TOPE_TEXTO);
        if (leido.replace(/\s+/g, "").length < 40) guardar(f.id, null, "Es un PDF de imágenes: Claude no encontró texto para leer.");
        else { guardar(f.id, ocr.deMas ? `${leido}\n\n[Se leyeron las primeras ${TOPE_PAGINAS_OCR} páginas.]` : leido, null); conTexto += 1; ocrPaginas += ocr.paginas; }
        limpiarOcr(f.id);
        leidos += 1;
        continue;
      }
      const b = await bajar(f.driveId);
      if (b.error) { guardar(f.id, null, b.error); leidos += 1; continue; }
      if (b.reintentar) { guardar(f.id, null, MUY_GRANDE); errores.push(`${f.titulo}: ${b.reintentar}`); continue; }
      ruta = b.ruta;
      const texto = (await leer(ruta, f.driveMime)).replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").trim().slice(0, TOPE_TEXTO);
      leidos += 1;
      if (f.driveMime === PDF && texto.replace(/\s+/g, "").length < 40) {
        /* Escaneado: se parte y queda para que lo lea Claude Code; el texto se guarda en una pasada siguiente. */
        const n = await encolarOcr(f.id, ruta);
        if (n === 0) guardar(f.id, null, "Es un PDF de imágenes con páginas demasiado pesadas para leer.");
        else { guardar(f.id, null, MUY_GRANDE); encolados += 1; }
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
console.log(JSON.stringify({ leidos, conTexto, ocrPaginas, encolados, errores, segundos: Math.round((Date.now() - empezo) / 1000) }));
