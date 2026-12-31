/* Cliente mínimo del Storage de Supabase por el protocolo S3 (firma AWS V4), sin dependencias. Lo usa respaldo-drive.mjs. */
import fs from "node:fs";
import crypto from "node:crypto";

export function leerEnv(archivo) {
  const env = {};
  for (const l of fs.readFileSync(archivo, "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}

const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();
const sha = (d) => crypto.createHash("sha256").update(d).digest("hex");
const uri = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

export function cliente(env) {
  const base = new URL(env.S3_ENDPOINT);
  return async function pedir(metodo, ruta, { query = {}, cuerpo = null, cabeceras = {} } = {}) {
    const path = base.pathname.replace(/\/$/, "") + "/" + ruta.split("/").map(uri).join("/");
    const q = Object.keys(query).sort().map((k) => `${uri(k)}=${uri(String(query[k]))}`).join("&");
    const fecha = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
    const dia = fecha.slice(0, 8);
    const hashCuerpo = sha(cuerpo ?? "");
    const h = { host: base.host, "x-amz-content-sha256": hashCuerpo, "x-amz-date": fecha };
    for (const [k, v] of Object.entries(cabeceras)) h[k.toLowerCase()] = String(v).trim();
    const firmadas = Object.keys(h).sort();
    const canon = [metodo, path, q, firmadas.map((k) => `${k}:${h[k]}\n`).join(""), firmadas.join(";"), hashCuerpo].join("\n");
    const ambito = `${dia}/${env.S3_REGION}/s3/aws4_request`;
    const aFirmar = ["AWS4-HMAC-SHA256", fecha, ambito, sha(canon)].join("\n");
    const clave = hmac(hmac(hmac(hmac("AWS4" + env.S3_SECRET_ACCESS_KEY, dia), env.S3_REGION), "s3"), "aws4_request");
    const firma = crypto.createHmac("sha256", clave).update(aFirmar).digest("hex");
    const { host, ...resto } = h;
    const r = await fetch(`${base.origin}${path}${q ? "?" + q : ""}`, {
      method: metodo,
      headers: { ...resto, authorization: `AWS4-HMAC-SHA256 Credential=${env.S3_ACCESS_KEY_ID}/${ambito}, SignedHeaders=${firmadas.join(";")}, Signature=${firma}` },
      body: cuerpo,
      signal: AbortSignal.timeout(600_000),
    });
    return r;
  };
}

export const etiquetas = (xml, nombre) => [...xml.matchAll(new RegExp(`<${nombre}>([\\s\\S]*?)</${nombre}>`, "g"))].map((m) => m[1]);
export const texto = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, "&");

export async function listarTodo(pedir, bucket, prefijo = "") {
  const todo = [];
  let marca = null;
  do {
    const query = { "list-type": "2", "max-keys": "1000" };
    if (prefijo) query.prefix = prefijo;
    if (marca) query["continuation-token"] = marca;
    const r = await pedir("GET", bucket, { query });
    const xml = await r.text();
    if (!r.ok) throw new Error(`listar ${bucket}: ${r.status} ${xml.slice(0, 300)}`);
    for (const c of etiquetas(xml, "Contents")) {
      todo.push({ clave: texto(etiquetas(c, "Key")[0]), bytes: Number(etiquetas(c, "Size")[0]), etag: texto(etiquetas(c, "ETag")[0] ?? "").replace(/"/g, "") });
    }
    marca = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? texto(etiquetas(xml, "NextContinuationToken")[0]) : null;
  } while (marca);
  return todo;
}

/* Supabase no acepta tildes, eñes ni otros signos en los nombres: la clave se escribe sin ellos (el nombre real queda en el inventario). */
export function claveDe(ruta) {
  return ruta.split("/").map((parte) => {
    const s = parte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_!\-.*'() &$@=;:+,?]/g, "_").trim();
    return !s || s === "." || s === ".." ? "_" : s;
  }).join("/");
}

/* Dos nombres distintos pueden quedar iguales al sacarles las tildes: al segundo se le suma una marca. */
export function claveLibre(ruta, usadas) {
  let c = claveDe(ruta);
  for (let n = 0; usadas.has(c.toLowerCase()); n += 1) {
    const marca = sha(ruta + n).slice(0, 6);
    const base = claveDe(ruta);
    const punto = base.lastIndexOf(".");
    c = punto > base.lastIndexOf("/") ? `${base.slice(0, punto)} (${marca})${base.slice(punto)}` : `${base} (${marca})`;
  }
  usadas.add(c.toLowerCase());
  return c;
}

const TIPOS = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", pdf: "application/pdf", json: "application/json", txt: "text/plain", csv: "text/csv", html: "text/html", zip: "application/zip", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
export const tipoDe = (nombre) => TIPOS[nombre.split(".").pop().toLowerCase()] ?? "application/octet-stream";

export async function subir(pedir, bucket, clave, cuerpo) {
  const cabeceras = { "content-type": tipoDe(clave), "content-md5": crypto.createHash("md5").update(cuerpo).digest("base64") };
  let ultimo = "";
  for (let intento = 0; intento < 5; intento += 1) {
    try {
      const r = await pedir("PUT", `${bucket}/${clave}`, { cuerpo, cabeceras });
      const t = await r.text();
      if (r.ok) return null;
      ultimo = `${r.status} ${t.replace(/\s+/g, " ").slice(0, 200)}`;
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { ultimo = String(e?.cause?.message ?? e?.message ?? e); }
    await new Promise((ok) => setTimeout(ok, 2 ** intento * 1500));
  }
  return ultimo;
}

export const md5 = (cuerpo) => crypto.createHash("md5").update(cuerpo).digest("hex");

/* La firma (ETag) que Supabase le pone a un archivo: el md5 del contenido y, si pasa de 16 MB (lo guarda en partes),
   el md5 de los md5 de cada parte más la cantidad. */
const PARTE = 16 * 1024 * 1024;
export function firmaDe(cuerpo) {
  if (cuerpo.length <= PARTE) return md5(cuerpo);
  const partes = [];
  for (let i = 0; i < cuerpo.length; i += PARTE) partes.push(crypto.createHash("md5").update(cuerpo.subarray(i, i + PARTE)).digest());
  return `${md5(Buffer.concat(partes))}-${partes.length}`;
}

/* Con la misma cantidad de partes las firmas tienen que ser iguales; si Supabase cambiara el tamaño de parte, queda el control por tamaño. */
export const mismaFirma = (remota, local) => remota === local || remota.split("-")[1] !== local.split("-")[1];

export async function copiar(pedir, bucket, de, a) {
  const origen = `/${bucket}/${de.split("/").map(uri).join("/")}`;
  const r = await pedir("PUT", `${bucket}/${a}`, { cabeceras: { "x-amz-copy-source": origen } });
  const t = await r.text();
  return r.ok && !/<Error>/.test(t) ? null : `${r.status} ${t.replace(/\s+/g, " ").slice(0, 200)}`;
}

export async function borrar(pedir, bucket, clave) {
  const r = await pedir("DELETE", `${bucket}/${clave}`);
  await r.text();
  return r.ok || r.status === 404 ? null : String(r.status);
}
