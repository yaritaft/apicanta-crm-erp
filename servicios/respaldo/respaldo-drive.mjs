#!/usr/bin/env node
/* Copia semanal del Drive (pedido de Yari, 09/12). Corre en el servidor de la copia como el usuario `respaldo`.

   - Usa un permiso de Google que SÓLO puede leer (drive.readonly, se da desde Documentación → Drive → «Copia de
     seguridad semanal»). Si el permiso que tiene puede escribir, no corre: así la copia nunca puede borrar nada.
   - Baja todo lo que la cuenta ve en el Drive: los Docs, Planillas y Presentaciones como Word, Excel y PowerPoint
     (se abren sin Google), y los archivos subidos tal cual. Los videos y audios, y lo de más de TOPE_MB, no se bajan:
     quedan anotados en el inventario.
   - La copia se guarda en el Storage de Supabase (bucket privado `copia-drive`), no en el disco del servidor. Los
     nombres van sin tildes ni signos raros (Supabase no los acepta); `inventario.json` dice el nombre real de cada uno.
   - Es incremental: sólo baja lo que cambió desde la última vez. Lo que se borró del Drive NO se borra de la copia
     (queda marcado). Antes de pisar un archivo que cambió, la versión vieja se guarda en `anteriores/<fecha>/` y se
     conserva SEMANAS semanas.
   - Ensayo de recuperación: revisa que cada archivo bajado esté entero (los de Office son zip: se valida su índice)
     y que en Supabase estén todos los que tenían que estar, con el mismo tamaño y la misma firma.
   - Anota el resultado en public.respaldos (Martina lo avisa en #martina-cambios). */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { cliente, listarTodo, claveLibre, subir, copiar, borrar, firmaDe, mismaFirma } from "./supabase-s3.mjs";

const RAIZ = "/opt/apicanta-respaldo/drive";
const BUCKET = "copia-drive";
const INVENTARIO = path.join(RAIZ, "inventario.json");
const SEMANAS = 8;
const TOPE_MB = 300;
const A_LA_VEZ = 4;
const SOLO_LECTURA = "https://www.googleapis.com/auth/drive.readonly";
const PERMITIDOS = new Set(["openid", "email", "https://www.googleapis.com/auth/userinfo.email", SOLO_LECTURA]);

/* Cómo se baja cada tipo de Google: a qué formato y con qué extensión. */
const EXPORTAR = {
  "application/vnd.google-apps.document": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
  "application/vnd.google-apps.spreadsheet": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"],
  "application/vnd.google-apps.presentation": ["application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"],
  "application/vnd.google-apps.drawing": ["application/pdf", ".pdf"],
  "application/vnd.google-apps.script": ["application/vnd.google-apps.script+json", ".json"],
};
const CARPETA = "application/vnd.google-apps.folder";

function leerEnv(archivo) {
  const env = {};
  for (const l of fs.readFileSync(archivo, "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}

const empezo = new Date().toISOString();
const base = leerEnv("/etc/apicanta-respaldo/base.env");

function anotar(ok, resumen, detalle) {
  const sql = "insert into public.respaldos (tipo, \"empezoEn\", ok, resumen, detalle) values ('drive', :'empezo', :'ok', :'resumen', :'detalle'::jsonb);";
  const r = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-v", `empezo=${empezo}`, "-v", `ok=${ok}`, "-v", `resumen=${resumen}`, "-v", `detalle=${JSON.stringify(detalle)}`], {
    input: sql, env: { ...process.env, ...base }, encoding: "utf8",
  });
  if (r.status !== 0) console.error("no pude anotar el resultado en Supabase:", r.stderr);
}

function fallo(motivo, detalle = {}) {
  console.error("FALLÓ:", motivo);
  anotar(false, `La copia del Drive falló: ${motivo}`, detalle);
  process.exit(1);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Google ---------- */

/* El servidor de la copia no guarda el permiso de Google: le pide al ERP un acceso de una hora, de sólo lectura,
   con una clave propia (RESPALDO_SECRETO) que no sirve para nada más. */
const g = (() => { try { return leerEnv("/etc/apicanta-respaldo/drive.env"); } catch { return null; } })();
if (!g?.RESPALDO_SECRETO || !g?.ERP_URL) fallo("falta la clave de la copia en el servidor (/etc/apicanta-respaldo/drive.env)");

let acceso = null;
let venceEn = 0;
async function token() {
  if (acceso && Date.now() < venceEn - 60_000) return acceso;
  const r = await fetch(`${g.ERP_URL.replace(/\/$/, "")}/api/respaldo/acceso`, { method: "POST", headers: { Authorization: `Bearer ${g.RESPALDO_SECRETO}` } }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok || !j.acceso) fallo(`el ERP no dio el acceso al Drive (${j.error ?? r?.status ?? "sin respuesta"})`);
  const permisos = String(j.permisos ?? "").split(/\s+/).filter(Boolean);
  /* La regla de Yari: la copia no puede tener permisos de más. Si el permiso escribe, no se usa. */
  if (!permisos.includes(SOLO_LECTURA) || permisos.some((p) => !PERMITIDOS.has(p))) {
    fallo("el permiso guardado no es de sólo lectura: no lo uso", { permisos });
  }
  acceso = j.acceso;
  venceEn = Date.now() + (j.venceEnSegundos ?? 3600) * 1000;
  return acceso;
}

async function pedir(url, { comoTexto = false } = {}) {
  for (let intento = 0; intento < 6; intento += 1) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${await token()}` } }).catch((e) => ({ ok: false, status: 0, error: e }));
    if (r.ok) return comoTexto ? r : r.json();
    if ([0, 403, 429, 500, 502, 503, 504].includes(r.status) && intento < 5) {
      const cuerpo = r.text ? await r.text().catch(() => "") : "";
      if (r.status === 403 && !/rate|quota|limit/i.test(cuerpo)) return { error: `403 ${cuerpo.slice(0, 200)}` };
      await esperar(2 ** intento * 1000 + Math.random() * 500);
      continue;
    }
    return { error: `${r.status}` };
  }
  return { error: "sin respuesta" };
}

/* ---------- Qué hay en el Drive ---------- */

async function listar() {
  const campos = "nextPageToken, files(id, name, mimeType, modifiedTime, size, md5Checksum, parents, exportLinks, shortcutDetails, owners(emailAddress))";
  const todos = [];
  let pagina = null;
  do {
    const q = new URLSearchParams({ q: "trashed = false", pageSize: "1000", fields: campos, includeItemsFromAllDrives: "true", supportsAllDrives: "true", corpora: "allDrives" });
    if (pagina) q.set("pageToken", pagina);
    const j = await pedir(`https://www.googleapis.com/drive/v3/files?${q}`);
    if (j.error) fallo(`no pude listar el Drive (${j.error})`);
    todos.push(...j.files);
    pagina = j.nextPageToken;
  } while (pagina);
  return todos;
}

const limpio = (s) => String(s).replace(/[\/\\\0]/g, "-").replace(/[\x00-\x1f]/g, "").trim().slice(0, 150) || "sin nombre";

/** La ruta legible de cada archivo (carpetas de arriba a abajo); lo que no cuelga de nada visible va a «Compartido conmigo». */
function rutas(archivos) {
  const porId = new Map(archivos.map((a) => [a.id, a]));
  const memo = new Map();
  const deCarpeta = (id, visto = new Set()) => {
    if (memo.has(id)) return memo.get(id);
    const c = porId.get(id);
    if (!c || visto.has(id)) return null;
    visto.add(id);
    const padre = c.parents?.[0];
    const arriba = padre ? deCarpeta(padre, visto) : null;
    const r = arriba ? path.join(arriba, limpio(c.name)) : (padre ? path.join("Mi unidad", limpio(c.name)) : limpio(c.name));
    memo.set(id, r);
    return r;
  };
  return (a) => {
    const padre = a.parents?.[0];
    const carpeta = padre ? deCarpeta(padre) : null;
    return carpeta ?? (a.owners?.length ? "Compartido conmigo" : "Mi unidad");
  };
}

/* ---------- Ensayo: ¿el archivo está entero? ---------- */

function entero(nombre, buf) {
  if (buf.length === 0) return "vacío";
  /* Un zip entero termina con su índice (firma PK\x05\x06 en los últimos 64 KB). */
  if (/\.(docx|xlsx|pptx)$/i.test(nombre) && buf.subarray(-65_557).lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) === -1) return "zip roto";
  if (/\.pdf$/i.test(nombre) && buf.subarray(0, 5).toString() !== "%PDF-") return "pdf roto";
  return null;
}

/* ---------- La copia ---------- */

async function bajar(url) {
  const r = await pedir(url, { comoTexto: true });
  if (r.error) return { error: r.error };
  return { buf: Buffer.from(await r.arrayBuffer()) };
}

async function main() {
  let claveS3 = null;
  try { claveS3 = leerEnv("/etc/apicanta-respaldo/supabase-s3.env"); } catch { /* se avisa abajo */ }
  if (!claveS3?.S3_SECRET_ACCESS_KEY) fallo("falta la clave de Supabase Storage en el servidor (/etc/apicanta-respaldo/supabase-s3.env)");
  const s3 = cliente(claveS3);
  const enSupabase = async () => new Map((await listarTodo(s3, BUCKET)).map((o) => [o.clave, o]));
  const fecha = empezo.slice(0, 10);

  fs.mkdirSync(RAIZ, { recursive: true });
  const inventario = fs.existsSync(INVENTARIO) ? JSON.parse(fs.readFileSync(INVENTARIO, "utf8")) : {};
  const antes = await enSupabase();

  const archivos = await listar();
  const rutaDe = rutas(archivos);
  const tareas = [];
  const salteados = [];
  const errores = [];
  const vistos = new Set();
  const usados = new Set(Object.values(inventario).filter((x) => !x.borradoDelDrive).map((x) => x.archivo));
  const claves = new Set(Object.values(inventario).filter((x) => x.clave).map((x) => x.clave.toLowerCase()));

  for (const a of archivos) {
    if (a.mimeType === CARPETA || a.mimeType === "application/vnd.google-apps.shortcut") continue;
    vistos.add(a.id);
    const exp = EXPORTAR[a.mimeType];
    const mb = Number(a.size ?? 0) / 1e6;
    let motivo = null;
    if (a.mimeType.startsWith("application/vnd.google-apps.") && !exp) motivo = "tipo de Google sin exportación (formulario, sitio, mapa…)";
    else if (!exp && /^(video|audio)\//.test(a.mimeType)) motivo = "video o audio";
    else if (!exp && mb > TOPE_MB) motivo = `más de ${TOPE_MB} MB`;
    if (motivo) { salteados.push({ id: a.id, nombre: a.name, mime: a.mimeType, mb: Math.round(mb), motivo }); continue; }

    const ext = exp ? exp[1] : "";
    const nombre = limpio(a.name) + (ext && !a.name.toLowerCase().endsWith(ext) ? ext : "");
    const previo = inventario[a.id];
    let archivo = previo && !previo.borradoDelDrive ? previo.archivo : null;
    const deseado = path.join(rutaDe(a), nombre);
    if (!archivo || archivo !== deseado) {
      /* Dos archivos con el mismo nombre en la misma carpeta: se le suma el id al segundo. */
      archivo = usados.has(deseado) && previo?.archivo !== deseado ? path.join(rutaDe(a), `${path.parse(nombre).name} (${a.id.slice(0, 6)})${path.parse(nombre).ext}`) : deseado;
    }
    usados.add(archivo);
    const guardado = Boolean(previo?.clave) && antes.get(previo.clave)?.bytes === previo.bytes;
    const igual = previo && previo.modificado === a.modifiedTime && !previo.borradoDelDrive && guardado;
    let clave = previo?.clave && previo.archivo === archivo ? previo.clave : claveLibre(archivo, claves);
    /* Mismo contenido pero con otro nombre o en otra carpeta: se muda dentro de Supabase sin volver a bajarlo. */
    if (igual && clave !== previo.clave) {
      const e = await copiar(s3, BUCKET, previo.clave, clave);
      if (e) { errores.push({ id: a.id, nombre: a.name, error: `no pude mudarlo: ${e}` }); clave = previo.clave; archivo = previo.archivo; }
      else await borrar(s3, BUCKET, previo.clave);
    }
    const url = exp
      ? (a.exportLinks?.[exp[0]] ?? `https://www.googleapis.com/drive/v3/files/${a.id}/export?mimeType=${encodeURIComponent(exp[0])}`)
      : `https://www.googleapis.com/drive/v3/files/${a.id}?alt=media&supportsAllDrives=true`;
    /* Si hay que volver a bajarlo, la clave y el archivo anteriores quedan anotados hasta que la versión nueva esté subida. */
    inventario[a.id] = igual
      ? { ...previo, nombre: a.name, archivo, clave, mime: a.mimeType }
      : { ...previo, nombre: a.name, mime: a.mimeType, modificado: null, md5: a.md5Checksum ?? null, borradoDelDrive: undefined, archivo: previo?.archivo ?? archivo };
    if (!igual) tareas.push({ a, url, archivo, clave, previo });
  }

  /* Lo que ya no está en el Drive se queda en la copia, marcado. */
  let borrados = 0;
  for (const [id, x] of Object.entries(inventario)) {
    if (!vistos.has(id) && !x.borradoDelDrive) { x.borradoDelDrive = new Date().toISOString(); borrados += 1; }
  }

  /* Archivos que su dueño bloqueó para bajar o exportar, o que Google marcó como malware:
     no hay forma de copiarlos con ningún permiso, así que se listan aparte y no hacen fallar la copia. */
  const bloqueados = [];
  const BLOQUEADO = /cannot be (downloaded|exported) by the user|identified as malware|cannotDownloadAbusiveFile/i;
  let hechos = 0;
  const cola = [...tareas];
  const guardarInventario = () => fs.writeFileSync(INVENTARIO, JSON.stringify(inventario, null, 1));
  await Promise.all(Array.from({ length: A_LA_VEZ }, async () => {
    for (let t = cola.shift(); t; t = cola.shift()) {
      const { a, previo } = t;
      const { buf, error } = await bajar(t.url);
      if (error && BLOQUEADO.test(error) && !previo?.clave) {
        bloqueados.push({ id: a.id, nombre: a.name, motivo: /malware/i.test(error) ? "Google lo marcó como malware" : "el dueño no deja bajarlo" });
        delete inventario[a.id];
        continue;
      }
      if (error) { errores.push({ id: a.id, nombre: a.name, error }); continue; }
      const firma = firmaDe(buf);
      /* La versión que se va a pisar o reemplazar se guarda antes; si no se puede guardar, no se pisa. */
      if (previo?.clave && previo.etag !== firma && antes.has(previo.clave)) {
        const e = await copiar(s3, BUCKET, previo.clave, `anteriores/${fecha}/${previo.clave}`);
        if (e) { errores.push({ id: a.id, nombre: a.name, error: `no pude guardar la versión anterior: ${e}` }); continue; }
      }
      const fallaSubida = await subir(s3, BUCKET, t.clave, buf);
      if (fallaSubida?.startsWith("413")) {
        salteados.push({ id: a.id, nombre: a.name, mime: a.mimeType, mb: Math.round(buf.length / 1e6), motivo: "más grande que el límite de Supabase" });
        if (!previo?.clave) delete inventario[a.id];
        continue;
      }
      if (fallaSubida) { errores.push({ id: a.id, nombre: a.name, error: `no se pudo subir: ${fallaSubida}` }); continue; }
      if (previo?.clave && previo.clave !== t.clave) await borrar(s3, BUCKET, previo.clave);
      Object.assign(inventario[a.id], { archivo: t.archivo, clave: t.clave, bytes: buf.length, etag: firma, problema: entero(t.archivo, buf) ?? undefined, modificado: a.modifiedTime });
      hechos += 1;
      if (hechos % 200 === 0) guardarInventario();
    }
  }));
  guardarInventario();

  /* Ensayo de recuperación: todos los que tenían que estar están en Supabase, enteros. */
  const despues = await enSupabase();
  const rotos = [];
  let presentes = 0;
  let bytes = 0;
  for (const [id, x] of Object.entries(inventario)) {
    const o = x.clave ? despues.get(x.clave) : null;
    let mal = null;
    if (!o) mal = "no está";
    else if (o.bytes !== x.bytes || !mismaFirma(o.etag, x.etag)) mal = "no coincide";
    else mal = x.problema ?? null;
    if (mal) { if (!x.borradoDelDrive) rotos.push({ id, nombre: x.nombre, problema: mal }); continue; }
    presentes += 1;
    bytes += o.bytes;
  }

  /* El inventario viaja con la copia (hace falta para recuperar si se pierde el servidor). */
  const nombreInventario = "_inventario/inventario.json";
  if (despues.has(nombreInventario)) await copiar(s3, BUCKET, nombreInventario, `anteriores/${fecha}/${nombreInventario}`);
  const e = await subir(s3, BUCKET, nombreInventario, fs.readFileSync(INVENTARIO));
  if (e) errores.push({ error: `no pude subir el inventario: ${e}` });

  /* Las versiones anteriores de más de SEMANAS semanas se borran. */
  const limite = new Date(Date.parse(empezo) - SEMANAS * 7 * 86_400_000).toISOString().slice(0, 10);
  for (const o of await listarTodo(s3, BUCKET, "anteriores/")) {
    if (o.clave.split("/")[1] < limite) await borrar(s3, BUCKET, o.clave);
  }

  const gb = (bytes / 1e9).toFixed(1);
  const detalle = {
    enElDrive: vistos.size, copiados: presentes, bajadosAhora: hechos, gb: Number(gb), borradosDelDrive: borrados,
    salteados: salteados.length, ejemplosSalteados: salteados.slice(0, 20), bloqueados, errores: errores.slice(0, 50), rotos: rotos.slice(0, 50),
    donde: "Supabase Storage, bucket copia-drive",
  };
  const ok = errores.length === 0 && rotos.length === 0;
  const resumen = ok
    ? `Copia del Drive lista y revisada: ${presentes} archivos (${gb} GB), ${hechos} bajados esta vez; ${salteados.length} videos o archivos enormes sin copiar${bloqueados.length ? ` y ${bloqueados.length} que su dueño no deja bajar` : ""}.`
    : `La copia del Drive quedó incompleta: ${errores.length} con errores y ${rotos.length} que faltan o no abren (de ${vistos.size}).`;
  anotar(ok, resumen, detalle);
  console.log(resumen);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => fallo(`error inesperado: ${e?.message ?? e}`));
