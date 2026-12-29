/* El seguimiento queda escrito en la tarea (Juan, 29/12: «que sea proactiva y haga seguimiento y en todo caso escala con Manu,
   lo de comentar en las tareas para darle seguimiento»). Lo firma Julieta, no la persona cuya sesión se usa para escribir.
   Cada comentario le suena en la campanita a los responsables y a quien creó la tarea: por eso deja uno cuando empieza a
   seguirla y otro cuando se la lleva a Manu, no uno por día. */
const ensayo = () => process.env.MARTINA_ENSAYO === "1";

export async function comentarComoJulieta(yo, tareaId, texto) {
  const t = String(texto ?? "").trim().slice(0, 2000);
  if (!t) return { error: "Falta el texto." };
  if (ensayo()) return { ok: true, ensayo: true };
  const fila = { id: `com_mt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, tareaId, autorId: null, autor: "Julieta", texto: t };
  const r = await yo.pedir("tarea_comentarios", { method: "POST", body: fila, prefer: "return=minimal" });
  return r.ok ? { ok: true } : { error: `HTTP ${r.status}` };
}

/** Los últimos comentarios de cada tarea (Map id → renglones), para no preguntar lo que ya está contestado ahí. */
export async function ultimosComentarios(yo, ids, cuantos = 3) {
  const m = new Map();
  if (!ids.length) return m;
  const r = await yo.pedir("tarea_comentarios", { query: `select=tareaId,autor,texto,creadoEn&tareaId=in.(${ids.slice(0, 80).map((x) => `"${x}"`).join(",")})&order=creadoEn.desc&limit=400` });
  for (const c of (r.ok ? r.datos ?? [] : []).toSorted((a, b) => String(b.creadoEn).localeCompare(String(a.creadoEn)))) {
    const xs = m.get(c.tareaId) ?? [];
    if (xs.length < cuantos) m.set(c.tareaId, [`${String(c.creadoEn).slice(0, 10)} ${c.autor || "alguien"}: ${String(c.texto).replace(/\s+/g, " ").slice(0, 220)}`, ...xs]);
  }
  return m;
}

const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Qué comentar después de empujar una tarea vencida: null si no toca. `e` = { n, comentada, escalada } de rutinas.json. */
export function comentarioDeSeguimiento(x, e, { hoy, coo, contestada = false }) {
  if (!x.fecha || x.fecha >= hoy) return null;
  const quienes = x.quienes.map((m) => String(m.nombre).split(" ")[0]).join(" y ");
  if (!quienes || contestada) return null; // ya contestaron en la tarea: no es «pregunté y nada»
  if ((e?.n ?? 0) >= 3 && !e?.escalada && coo) return { marca: "escalada", texto: `ya pregunté varias veces y sigue vencida desde el ${ddmm(x.fecha)}. @${coo} te la llevo a vos para ver cómo la destrabamos` };
  if (!e?.comentada && !e?.escalada) return { marca: "comentada", texto: `vencía el ${ddmm(x.fecha)}, le escribí a ${quienes} por privado para ver cómo viene. si hay novedades, déjenlas acá así queda todo junto 🙌` };
  return null;
}
