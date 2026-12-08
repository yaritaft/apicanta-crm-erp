/* ==================================================================
   El informe largo del QC (prompt-informe.ts), leído por partes para
   el panel (08/12, pedido de Juan): el panel no genera nada aparte, usa
   el mismo texto que escribió el modelo, ordenado de menos a más.

   El formato lo fija el prompt («con esta estructura exacta y en este
   orden»), pero el modelo varía detalles: «**Clave:**» o «**Clave.**»,
   minutos con texto («[07:00, final del turno]»), celdas con «<br>».
   Todo lo que no se reconoce queda en null o vacío: el panel muestra
   lo que hay y nunca rompe. Sin dependencias: se usa en el cliente.
   ================================================================== */

import { ETAPAS_QC, type EtapaQc } from "./prompt";

export interface FilaSeguimiento { prioridad: string; estado: string; evidencia: string }
export interface TramoLinea { etapa: EtapaQc | null; nombre: string; minutos: string; desde: string | null; duracion: number | null }
export interface EtapaLeida { etapa: EtapaQc; nombre: string; nota: number | null; na: boolean; evidencia: string }
export interface DecirLeido { etapa: EtapaQc; minuto: string | null; paso: string; frase: string; resto: string }
export interface PuntoLeido { punto: string; ok: boolean | null; cita: string }
export interface ObjecionLeida { categoria: string; cita: string; manejo: string; resuelta: string }
export interface PrioridadLeida { titulo: string; texto: string; frase: string | null }
export interface NotaProspecto { clave: string; texto: string }

export interface InformeLeido {
  closer: string | null;
  resultado: string | null;
  duracion: string | null;
  presentoPrecio: { si: boolean | null; texto: string } | null;
  seguimiento: { filas: FilaSeguimiento[]; texto: string; alarma: string | null };
  linea: TramoLinea[];
  lineaNota: string;
  etapas: EtapaLeida[];
  decir: DecirLeido[];
  descubrimiento: { preguntas: string | null; prospectoPct: number | null; puntos: PuntoLeido[]; texto: string };
  objeciones: { total: number | null; filas: ObjecionLeida[]; peor: { categoria: string; texto: string } | null; texto: string };
  programa: { campos: NotaProspecto[]; calificaba: boolean | null; texto: string };
  referido: string | null;
  nota: number | null;
  notaTexto: string;
  prioridades: PrioridadLeida[];
  notas: NotaProspecto[];
}

/* ---------- utilidades ---------- */

const sinTildes = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** La etapa del guion por su nombre, tolerante («Inversión y pedido», «Cierre», «Objeciones»…). */
export function etapaPorNombre(nombre: string): EtapaQc | null {
  const n = sinTildes(nombre.replace(/\*\*/g, ""));
  for (const e of ETAPAS_QC) if (n.startsWith(sinTildes(e.titulo))) return e.id;
  const claves: [string, EtapaQc][] = [["apertura", "apertura"], ["descubr", "descubrimiento"], ["meta", "meta"], ["presenta", "presentacion"],
    ["inversion", "inversion"], ["precio", "inversion"], ["objecion", "objeciones"], ["cierre", "cierre"]];
  for (const [k, id] of claves) if (n.startsWith(k)) return id;
  return null;
}

function celdas(linea: string): string[] {
  const t = linea.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split("|").map((c) => c.trim());
}
const esSeparador = (linea: string) => /^\|?\s*:?-{2,}/.test(linea.trim());

/** Las filas de la primera tabla de un trozo de markdown (sin el encabezado ni la línea de guiones). */
function tabla(md: string): string[][] {
  const lineas = md.split("\n");
  const i = lineas.findIndex((l) => l.trim().startsWith("|"));
  if (i < 0) return [];
  const filas: string[][] = [];
  for (let k = i + 1; k < lineas.length && lineas[k].trim().startsWith("|"); k++) {
    if (esSeparador(lineas[k])) continue;
    filas.push(celdas(lineas[k]));
  }
  return filas;
}
/** El texto de un trozo sin sus tablas. */
const sinTablas = (md: string) => md.split("\n").filter((l) => !l.trim().startsWith("|")).join("\n").trim();

/** «3/10», «8», «N/A — sin objeciones» → número o null. */
function nota(s: string): { n: number | null; na: boolean } {
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:\/\s*10)?/);
  if (/^\s*N\/?A/i.test(s) || !m) return { n: null, na: /N\/?A/i.test(s) };
  const n = Number(m[1].replace(",", "."));
  return { n: Number.isFinite(n) && n >= 0 && n <= 10 ? n : null, na: false };
}

/** «3,5 min», «0.5 min», «12 min» → minutos. */
function minutos(s: string): number | null {
  const m = s.match(/(\d+(?:[.,]\d+)?)/);
  return m ? Number(m[1].replace(",", ".")) : null;
}

/** La frase entre comillas españolas más larga de un texto (la que hay que decir). */
function fraseEntreComillas(s: string): { frase: string; antes: string; despues: string } | null {
  let mejor: { ini: number; fin: number } | null = null;
  let prof = 0, ini = -1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "«") { if (prof === 0) ini = i; prof++; }
    else if (s[i] === "»" && prof > 0) { prof--; if (prof === 0 && ini >= 0 && (!mejor || i - ini > mejor.fin - mejor.ini)) mejor = { ini, fin: i }; }
  }
  if (!mejor) return null;
  return { frase: s.slice(mejor.ini + 1, mejor.fin).trim(), antes: s.slice(0, mejor.ini).trim(), despues: s.slice(mejor.fin + 1).trim() };
}

/* ---------- las secciones ---------- */

/** Parte el informe en secciones por sus títulos en negrita («**Línea de tiempo**») o con «##». */
function secciones(md: string): Map<string, string> {
  const res = new Map<string, string>();
  let actual = "_inicio";
  let buf: string[] = [];
  const cerrar = () => { res.set(actual, (res.get(actual) ? `${res.get(actual)}\n` : "") + buf.join("\n")); buf = []; };
  for (const l of md.split("\n")) {
    const t = l.trim();
    const titulo = t.match(/^\*\*([^*]+?)\*\*\s*(\(.*\))?\s*$/) || t.match(/^##\s+(?!#)(.+)$/);
    const conocido = titulo && clave(titulo[1]);
    if (conocido) { cerrar(); actual = conocido; buf = [t]; continue; }
    buf.push(l);
  }
  cerrar();
  return res;
}

function clave(titulo: string): string | null {
  const t = sinTildes(titulo);
  if (t.startsWith("parte 1")) return "notas";
  if (t.startsWith("parte 2")) return "parte2";
  if (t.startsWith("seguimiento del informe")) return "seguimiento";
  if (t.startsWith("linea de tiempo")) return "linea";
  if (t.startsWith("etapas")) return "etapas";
  if (t.startsWith("lo que tenia que decir")) return "decir";
  if (t.startsWith("descubrimiento a detalle")) return "descubrimiento";
  if (t.startsWith("objeciones de la llamada")) return "objeciones";
  if (t.startsWith("programa y pago")) return "programa";
  if (t.startsWith("pedido de referido")) return "referido";
  if (t.startsWith("nota general")) return "nota";
  if (t.startsWith("top 3")) return "prioridades";
  return null;
}

/** Los «**Clave:** texto» (o «**Clave.** texto») de un trozo; las viñetas que siguen se suman al texto. */
function campos(md: string): NotaProspecto[] {
  const res: NotaProspecto[] = [];
  for (const l of md.split("\n")) {
    const t = l.trim();
    if (!t || /^#/.test(t)) continue;
    const m = t.match(/^(?:-\s*)?\*\*([^*]{2,60}?)\*\*\s*(.*)$/);
    if (m) { res.push({ clave: m[1].trim().replace(/[:.]$/, ""), texto: m[2].replace(/^[:.]\s*/, "").trim() }); continue; }
    if (res.length) res[res.length - 1].texto += (res[res.length - 1].texto ? "\n" : "") + t;
  }
  return res;
}

/* ---------- el lector ---------- */

export function leerInforme(md: string | null | undefined): InformeLeido | null {
  if (!md || !md.trim()) return null;
  const s = secciones(md.replace(/\r\n/g, "\n"));
  const p2 = s.get("parte2") ?? "";

  const closer = p2.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? null;
  const cab = p2.match(/Duraci[oó]n:\s*([^·\n]+?)\s*·\s*Resultado:\s*(.+)$/m);
  const precio = md.match(/\*\*¿Se present[oó] la mentor[ií]a y el precio\?\*\*\s*(.*)$/m);

  const seg = s.get("seguimiento") ?? "";
  const segTexto = sinTablas(seg).replace(/^\*\*Seguimiento del informe anterior\*\*/, "").trim();
  const alarma = segTexto.match(/ALARMA:[^\n]*/)?.[0] ?? null;

  const lin = s.get("linea") ?? "";
  const linea: TramoLinea[] = tabla(lin).filter((f) => f.length >= 2).map((f) => ({
    etapa: etapaPorNombre(f[0]), nombre: f[0], minutos: f[1], desde: f[1].match(/\d{1,2}:\d{2}/)?.[0] ?? null, duracion: f[2] ? minutos(f[2]) : null,
  }));

  const eta = s.get("etapas") ?? "";
  const etapas: EtapaLeida[] = [];
  for (const f of tabla(eta)) {
    const id = etapaPorNombre(f[0] ?? "");
    if (!id || etapas.some((e) => e.etapa === id)) continue;
    const { n, na } = nota(f[1] ?? "");
    etapas.push({ etapa: id, nombre: f[0], nota: n, na, evidencia: (f.slice(2).join(" | ") || "").trim() });
  }

  const decir: DecirLeido[] = [];
  for (const l of (s.get("decir") ?? "").split("\n")) {
    const m = l.trim().match(/^-\s*\*\*(.+?)\*\*:?\s*(.*)$/);
    if (!m) continue;
    const cabeza = m[1].replace(/:$/, "");
    const id = etapaPorNombre(cabeza);
    if (!id) continue;
    const minuto = cabeza.match(/\[([^\]]+)\]/)?.[1] ?? null;
    const [paso, ...tras] = m[2].split("→");
    const resto = tras.join("→").trim();
    const fr = fraseEntreComillas(resto);
    decir.push({ etapa: id, minuto, paso: paso.trim(), frase: fr ? fr.frase : resto, resto: fr ? [fr.antes, fr.despues].filter(Boolean).join(" ").trim() : "" });
  }

  const des = s.get("descubrimiento") ?? "";
  const preguntas = des.match(/Preguntas del closer:\s*([^·\n]+)/)?.[1]?.trim() ?? null;
  const pct = des.match(/Reparto de habla:[^\d]*(\d+(?:[.,]\d+)?)\s*%\s*prospecto/i);
  const puntos: PuntoLeido[] = tabla(des).filter((f) => f.length >= 2).map((f) => ({
    punto: f[0], ok: /✔|✓|s[ií](?![a-zñáéíóú])/i.test(f[1]) ? true : /✘|✗|no\b/i.test(f[1]) ? false : null, cita: f.slice(2).join(" | "),
  }));
  const desTexto = sinTablas(des).split("\n").filter((l) => !/^\*\*Descubrimiento a detalle\*\*/.test(l.trim()) && !/^Preguntas del closer/.test(l.trim()) && !/^Reparto de habla/.test(l.trim())).join("\n").trim();

  const obj = s.get("objeciones") ?? "";
  const total = obj.match(/\(total:\s*(\d+)\)/i)?.[1];
  const filasObj: ObjecionLeida[] = tabla(obj).filter((f) => f.length >= 4).map((f) => ({
    categoria: f[1] ?? "", cita: f[2] ?? "", manejo: f[3] ?? "", resuelta: f[4] ?? "",
  }));
  const peorM = obj.match(/\*\*Peor manejada:\s*([^*]+?)\.?\*\*\s*([^\n]*)/);
  const objTexto = sinTablas(obj).split("\n").filter((l) => !/^\*\*Objeciones de la llamada/.test(l.trim()) && !/^\*\*Peor manejada/.test(l.trim())).join("\n").trim();

  const prog = s.get("programa") ?? "";
  const progCampos: NotaProspecto[] = [];
  for (const trozo of prog.replace(/^\*\*Programa y pago\*\*/, "").split(/\n|\s·\s(?=[A-ZÁÉÍÓÚ¿])/)) {
    const t = trozo.trim().replace(/^-\s*/, "");
    if (!t) continue;
    const m = t.match(/^(¿[^?]{2,60}\?)\s*(.*)$/) || t.match(/^([^:«»]{2,50}):\s*(.*)$/);
    if (m) progCampos.push({ clave: m[1].trim(), texto: m[2].trim() });
    else if (progCampos.length) progCampos[progCampos.length - 1].texto += ` ${t}`;
  }
  const perfil = progCampos.find((c) => /para su perfil/i.test(c.clave));
  const calificaba = perfil ? (/^\s*s[ií](?![a-zñáéíóú])/i.test(perfil.texto) ? true : /^\s*no(?![a-zñáéíóú])/i.test(perfil.texto) ? false : null) : null;

  const ref = (s.get("referido") ?? "").replace(/^\*\*Pedido de referido\*\*/, "").replace(/\n\s*-{3,}\s*$/, "").trim() || null;

  const notaSec = s.get("nota") ?? "";
  const notaN = notaSec.match(/Nota general de la llamada:\s*(\d+(?:[.,]\d+)?)/i);
  const notaTexto = notaSec.split("\n").slice(1).join("\n").trim();

  const prioridades: PrioridadLeida[] = [];
  for (const l of (s.get("prioridades") ?? "").split("\n")) {
    const m = l.trim().match(/^\d+[.)]\s*\*\*(.+?)\*\*\s*[—–-]?\s*(.*)$/);
    if (!m) continue;
    const fr = fraseEntreComillas(m[2]);
    const larga = fr && fr.frase.length >= 40 ? fr : null;
    let texto = larga ? larga.antes.replace(/(Frase|Próxima vez|Preguntar)[^:]*:\s*$/i, "").trim() : m[2].trim();
    /* Lo que quedaba antes de la frase y no cierra («…Si no hay decisión, cerrar con») se corta en la última oración entera. */
    if (larga && texto && !/[.!?»)\]]$/.test(texto)) { const fin = Math.max(texto.lastIndexOf(". "), texto.lastIndexOf("? "), texto.lastIndexOf("! ")); texto = fin > 0 ? texto.slice(0, fin + 1) : texto; }
    prioridades.push({ titulo: m[1].trim(), texto, frase: larga ? larga.frase : null });
  }

  const notas = campos((s.get("notas") ?? "").replace(/^##\s*PARTE 1[^\n]*/i, ""));

  return {
    closer, resultado: cab?.[2]?.trim() ?? null, duracion: cab?.[1]?.trim() ?? null,
    presentoPrecio: precio ? { si: /^\s*s[ií](?![a-zñáéíóú])/i.test(precio[1]) ? true : /^\s*no(?![a-zñáéíóú])/i.test(precio[1]) ? false : null, texto: precio[1].trim() } : null,
    seguimiento: { filas: tabla(seg).filter((f) => f.length >= 2).map((f) => ({ prioridad: f[0], estado: f[1], evidencia: f[2] ?? "" })), texto: segTexto, alarma },
    linea, lineaNota: sinTablas(lin).replace(/^\*\*L[ií]nea de tiempo\*\*/, "").trim(),
    etapas, decir,
    descubrimiento: { preguntas, prospectoPct: pct ? Number(pct[1].replace(",", ".")) : null, puntos, texto: desTexto },
    objeciones: { total: total ? Number(total) : null, filas: filasObj, peor: peorM ? { categoria: peorM[1].trim(), texto: peorM[2].trim() } : null, texto: objTexto },
    programa: { campos: progCampos, calificaba, texto: prog },
    referido: ref,
    nota: notaN ? Number(notaN[1].replace(",", ".")) : null, notaTexto,
    prioridades, notas,
  };
}

/** Cómo terminó, en tres: compró (o reservó/pagó), quedó en seguimiento con algo concreto, o no compró. */
export type TonoResultado = "si" | "seguimiento" | "no";
export function tonoResultado(resultado: string | null | undefined, sugerido?: string | null): TonoResultado | null {
  const r = sinTildes(resultado ?? "");
  if (r) {
    if (/^no compro|^no\b/.test(r)) return "no";
    if (/reserv|seña|sena/.test(r)) return "seguimiento";
    if (/compro|pago|pagó|full/.test(r)) return "si";
    if (/no determinable/.test(r)) return null;
  }
  const s = sinTildes(sugerido ?? "");
  if (!s) return null;
  if (/compra|full|pago completo|downsell|venta/.test(s) && !/no /.test(s)) return "si";
  if (/reserva|seguimiento|reagend|segunda/.test(s)) return "seguimiento";
  return "no";
}
