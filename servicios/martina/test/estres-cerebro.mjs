// Prueba de estrés del cerebro, por el mismo camino que usa Martina (sesión de cada persona).
// Corre en el VPS:  sudo -u martina MARTINA_ENV=/opt/apicanta-martina/martina.env node test/estres-cerebro.mjs
// No escribe nada: sólo busca y lee. El dueño sirve de verificador de qué es cada documento.
import { crearCerebro, embeber } from "../src/cerebro.mjs";
import { comoPersona } from "../src/base.mjs";

const DUENO = process.env.ESTRES_DUENO || "ceo@tumetamorfosis.com";
const cerebro = crearCerebro({ log: () => {}, canales: null });
const dueno = comoPersona(DUENO);
const fallas = [];
const falla = (m) => { fallas.push(m); console.log("  ✗", m); };
const ok = (m) => console.log("  ✓", m);
const ms = (t) => Math.round(performance.now() - t);
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };

const CONSULTAS = [
  "el lead dice que es caro", "objeción de precio y financiación", "cómo cerrar una venta en la primera llamada",
  "clase de funnels y anuncios", "alumno que pide reembolso", "reunión de equipo sobre metas del mes",
  "webinar de lanzamiento asistentes", "comisiones de los closers", "acceso a Wisboo y Telegram",
  "qué dijo Yari sobre el contenido", "seguimiento de leads que no contestan", "precio del programa Principals",
];

// --- quiénes: una cuenta por rol ---
const usuarios = (await dueno.pedir("usuarios_permitidos", { query: "select=email,rol&order=rol" })).datos ?? [];
const porRol = new Map();
for (const u of usuarios) if (!porRol.has(u.rol)) porRol.set(u.rol, u.email);
console.log(`Roles: ${[...porRol.keys()].join(", ")}`);

// --- metadatos de documentos vistos por el dueño (para verificar) ---
const meta = new Map();
async function metaDe(ids) {
  const faltan = ids.filter((id) => !meta.has(id));
  for (let i = 0; i < faltan.length; i += 40) {
    const lista = faltan.slice(i, i + 40).map((x) => `"${x.replace(/"/g, '\\"')}"`).join(",");
    const r = await dueno.pedir("cerebro_docs", { query: `select=id,fuente,areas,privado,emails&id=in.(${encodeURIComponent(lista)})` });
    for (const d of r.datos ?? []) meta.set(d.id, d);
  }
}
async function areasDe(email) {
  try {
    const r = await comoPersona(email).pedir("rpc/cerebro_mis_areas", { method: "POST", body: {} });
    return r.ok ? (r.datos ?? []) : null;
  } catch (e) { console.log(`  · ${email}: ${e.message} (la cuenta no puede entrar, la salteo)`); return "sin-sesion"; }
}
function puedeVer(d, email, areas, rol) {
  if (rol === "dueno") return true;
  if ((d.emails ?? []).map((e) => e.toLowerCase()).includes(email.toLowerCase())) return true;
  if (d.privado) return false;
  const a = d.areas ?? [];
  if (!a.length) return true;
  if (a.includes("__duenos")) return false;
  return a.some((x) => areas.includes(x));
}

// ========== 1. Permisos: cada rol, todas las consultas ==========
console.log("\n1) Permisos por rol (búsqueda)");
for (const [rol, email] of porRol) {
  const yo = comoPersona(email);
  const areas = await areasDe(email);
  if (areas === "sin-sesion") { porRol.delete(rol); continue; }
  if (!areas) { falla(`${rol}: no pude leer sus áreas`); continue; }
  const vistos = new Map();
  let malos = 0;
  for (const q of CONSULTAS) {
    const r = await cerebro.buscar(yo, { consultas: [q], cantidad: 25 });
    if (r.error) { falla(`${rol} «${q}»: ${r.error}`); continue; }
    await metaDe(r.resultados.map((x) => x.doc));
    for (const x of r.resultados) {
      vistos.set(x.fuente, (vistos.get(x.fuente) ?? 0) + 1);
      const d = meta.get(x.doc);
      if (!d) { falla(`${rol}: ve ${x.doc} que el dueño no encuentra`); malos++; continue; }
      if (!puedeVer(d, email, areas, rol)) { falla(`${rol} (${email}) ve ${x.doc} [áreas ${JSON.stringify(d.areas)}, privado ${d.privado}]`); malos++; }
    }
  }
  if (!malos) ok(`${rol}: áreas ${JSON.stringify(areas)} → ${[...vistos].map(([f, n]) => `${f} ${n}`).join(", ") || "nada"}`);
}

// ========== 2. Leer directo lo que no le toca ==========
console.log("\n2) Leer directo un documento ajeno");
const ajenos = {
  privado: (await dueno.pedir("cerebro_docs", { query: "select=id,emails&privado=eq.true&fuente=eq.reunion&limit=1" })).datos?.[0],
  duenos: (await dueno.pedir("cerebro_docs", { query: "select=id&areas=cs.{__duenos}&limit=1" })).datos?.[0],
  alumnos: (await dueno.pedir("cerebro_docs", { query: "select=id&areas=cs.{alumnos}&limit=1" })).datos?.[0],
  venta: (await dueno.pedir("cerebro_docs", { query: "select=id&fuente=eq.venta&limit=1" })).datos?.[0],
  slack: (await dueno.pedir("cerebro_docs", { query: "select=id,emails&fuente=eq.slack&limit=1" })).datos?.[0],
};
for (const [rol, email] of porRol) {
  if (rol === "dueno") continue;
  const yo = comoPersona(email);
  const areas = await areasDe(email);
  if (areas === "sin-sesion") continue;
  for (const [tipo, d] of Object.entries(ajenos)) {
    if (!d) continue;
    await metaDe([d.id]);
    const debe = puedeVer(meta.get(d.id), email, areas, rol);
    const a = await cerebro.leer(yo, { doc: d.id });
    const b = await cerebro.leer(yo, { doc: d.id, trozo: 0 });
    const vio = !a.error, vioT = !b.error;
    if (vio !== debe || vioT !== debe) falla(`${rol} leer ${tipo} (${d.id}): esperaba ${debe ? "verlo" : "no verlo"}, doc=${vio} trozo=${vioT}`);
  }
}
ok("lecturas directas revisadas");

// ========== 3. Latencia ==========
console.log("\n3) Latencia");
const tE = [];
for (let i = 0; i < 8; i++) { const t = performance.now(); await embeber([CONSULTAS[i]], "query"); tE.push(ms(t)); }
console.log(`  embebedor 1 consulta: p50 ${pct(tE, .5)} ms, máx ${Math.max(...tE)} ms`);
for (const [rol, email] of [["dueno", DUENO], ["closer", porRol.get("closer_ve_leads") ?? porRol.get("closer")]]) {
  const yo = comoPersona(email); const ts = [];
  for (const q of CONSULTAS) { const t = performance.now(); await cerebro.buscar(yo, { consultas: [q] }); ts.push(ms(t)); }
  console.log(`  buscar como ${rol}: p50 ${pct(ts, .5)} ms, p95 ${pct(ts, .95)} ms, máx ${Math.max(...ts)} ms`);
  if (pct(ts, .95) > 6000) falla(`buscar como ${rol} tarda p95 ${pct(ts, .95)} ms`);
}
{ const yo = comoPersona(DUENO); const t = performance.now();
  await cerebro.buscar(yo, { consultas: CONSULTAS.slice(0, 4) }); console.log(`  4 consultas juntas: ${ms(t)} ms`); }

// ========== 4. Concurrencia ==========
console.log("\n4) Concurrencia");
const emails = [...porRol.values()];
for (const n of [5, 15, 30]) {
  const t = performance.now(); let errores = 0; const ts = [];
  await Promise.all(Array.from({ length: n }, async (_, i) => {
    const t1 = performance.now();
    const r = await cerebro.buscar(comoPersona(emails[i % emails.length]), { consultas: [CONSULTAS[i % CONSULTAS.length], CONSULTAS[(i + 5) % CONSULTAS.length]] });
    ts.push(ms(t1)); if (r.error) { errores++; if (errores < 3) console.log("   ", r.error); }
  }));
  console.log(`  ${n} a la vez: total ${ms(t)} ms, p50 ${pct(ts, .5)}, máx ${Math.max(...ts)} ms, errores ${errores}`);
  if (errores) falla(`${errores} errores con ${n} búsquedas a la vez`);
}

// ========== 5. Casos raros ==========
console.log("\n5) Casos raros");
const yo = comoPersona(porRol.get("closer_ve_leads") ?? porRol.get("closer") ?? DUENO);
const raros = [
  ["vacía", { consultas: [] }, (r) => !!r.error],
  ["sólo espacios", { consultas: ["   ", ""] }, (r) => !!r.error],
  ["muy larga", { consultas: ["precio ".repeat(1500)] }, (r) => !r.error],
  ["inyección", { consultas: ["'; drop table cerebro_docs; --"] }, (r) => !r.error],
  ["comodines", { consultas: ["%_\\*()&|!:"] }, (r) => !r.error],
  ["emojis", { consultas: ["🔥💸 venta"] }, (r) => !r.error],
  ["fuente inexistente", { consultas: ["venta"], fuentes: ["nada"] }, (r) => !r.error && r.resultados.length === 0],
  ["desde > hasta", { consultas: ["venta"], desde: "2026-12-01", hasta: "2026-01-01" }, (r) => !r.error && r.resultados.length === 0],
  ["fecha basura", { consultas: ["venta"], desde: "ayer" }, (r) => true],
  ["cantidad 0", { consultas: ["venta"], cantidad: 0 }, (r) => !r.error && r.resultados.length >= 1],
  ["cantidad 1000", { consultas: ["venta"], cantidad: 1000 }, (r) => !r.error && r.resultados.length <= 25],
  ["sólo ventas", { consultas: ["precio"], fuentes: ["venta"] }, (r) => !r.error && r.resultados.every((x) => x.fuente === "venta")],
  ["rango de fechas", { consultas: ["llamada"], fuentes: ["venta"], desde: "2026-10-01", hasta: "2026-10-31" },
    (r) => !r.error && r.resultados.every((x) => x.fecha >= "2026-10-01" && x.fecha <= "2026-10-31")],
  ["7 consultas", { consultas: ["a", "b", "c", "d", "e", "f", "g"] }, (r) => !r.error],
];
for (const [nombre, args, bien] of raros) {
  try {
    const r = await cerebro.buscar(yo, args);
    bien(r) ? ok(`${nombre}${r.error ? ` (${r.error})` : ` → ${r.resultados.length}`}`) : falla(`${nombre}: ${JSON.stringify(r).slice(0, 200)}`);
  } catch (e) { falla(`${nombre}: tiró ${e.message}`); }
}
for (const [nombre, args] of [["doc inexistente", { doc: "venta:no-existe" }], ["doc vacío", {}], ["doc raro", { doc: "x'),(\"y" }],
  ["trozo negativo", { doc: ajenos.venta?.id, trozo: -5 }], ["desde enorme", { doc: ajenos.venta?.id, desde: 1e9 }]]) {
  try { const r = await cerebro.leer(comoPersona(DUENO), args); ok(`leer ${nombre}: ${r.error ?? `${(r.texto ?? r.trozos ?? "").length} de largo`}`); }
  catch (e) { falla(`leer ${nombre}: tiró ${e.message}`); }
}

// ========== 6. Calidad ==========
console.log("\n6) Calidad (¿la primera fuente tiene sentido?)");
const esperado = [
  // las sesiones de Closer's Elite (reuniones) hablan justo de esto: vale reunión o venta
  ["cómo manejo la objeción 'lo tengo que hablar con mi pareja'", ["venta", "reunion"]],
  ["clase sobre embudos de venta y anuncios en Meta", "academia"],
  ["qué se habló en la última reunión de equipo", "reunion"],
  ["procedimiento para dar accesos a un alumno nuevo", "wiki"],
];
for (const [q, f] of esperado) {
  const r = await cerebro.buscar(comoPersona(DUENO), { consultas: [q], cantidad: 5 });
  const fs = (r.resultados ?? []).map((x) => x.fuente);
  ([f].flat().some((x) => fs.includes(x)) ? ok : falla)(`«${q}» → ${fs.join(", ")} (esperaba ${f} en el top 5)`);
}

console.log(`\n${fallas.length ? `FALLAS: ${fallas.length}` : "TODO BIEN"}`);
process.exit(fallas.length ? 1 : 0);
