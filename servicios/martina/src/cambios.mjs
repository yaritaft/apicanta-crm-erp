/* Los cambios que Martina propone en los documentos del Drive (pedido de Juan, 08/12).

   1. Alguien le pide a Martina cambiar algo («la garantía pasa a 30 días»). Ella busca en el cerebro dónde dice
      eso y, por cada documento, propone «cambiar X por Y» (herramienta proponer_cambio_documento).
   2. La propuesta se guarda en martina_cambios y se publica en el canal privado de los cambios (#martina-cambios,
      sólo Yari, Manu y Juan) con dos botones: Aprobar y Descartar. Sólo aprueban los correos de martina_aprueban.
   3. El ERP (cron /api/cron/aplicar-cambios, con el permiso de edición de la cuenta de Google de la empresa)
      escribe lo aprobado en el documento. Martina pone en el mismo mensaje cómo salió.
   Nada se escribe sin aprobación. El documento se busca con la sesión de quien lo pide: si esa persona no lo ve
   en la app, Martina tampoco lo puede proponer. Las tablas de los cambios son del servidor (clave de servicio). */
import crypto from "node:crypto";
import { config } from "./config.mjs";
import { api } from "./slack.mjs";

const URL = () => config.supabaseUrl.replace(/\/$/, "");
const NOMBRE_CANAL = "martina-cambios";
const EDITABLES = new Set([
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.presentation",
  "application/vnd.google-apps.spreadsheet",
]);
const TIPO = {
  "application/vnd.google-apps.document": "Doc",
  "application/vnd.google-apps.presentation": "Presentación",
  "application/vnd.google-apps.spreadsheet": "Planilla",
  "application/pdf": "PDF",
};

async function servicio(ruta, { method = "GET", body, query, prefer } = {}) {
  const r = await fetch(`${URL()}/rest/v1/${ruta}${query ? `?${query}` : ""}`, {
    method,
    headers: { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}`, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  let datos = null;
  try { datos = t ? JSON.parse(t) : null; } catch { datos = t; }
  return { ok: r.ok, status: r.status, datos };
}

/** El id de Drive de un link o de un id pelado. */
export function idDeDrive(crudo) {
  const t = String(crudo ?? "").trim();
  const m = /\/d\/([A-Za-z0-9_-]{15,})/.exec(t) ?? /[?&]id=([A-Za-z0-9_-]{15,})/.exec(t);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{15,}$/.test(t) ? t : null;
}

/** Las frases a buscar: sin repetir, de 3 letras o más, hasta 6. */
export function frasesDe(crudas) {
  const lista = Array.isArray(crudas) ? crudas : [crudas];
  return [...new Set(lista.map((f) => String(f ?? "").trim()).filter((f) => f.length >= 3))].slice(0, 6);
}

/** Lo que devuelve la base, ordenado para la IA: exactas (se pueden proponer tal cual) y con otras mayúsculas. */
export function resumenDeBusqueda(filas) {
  const documentos = filas.map((f) => ({
    doc: `wiki:${f.id}`, titulo: f.titulo, tipo: TIPO[f.driveMime] ?? (f.driveMime ? "archivo" : "de la app"),
    editable: EDITABLES.has(f.driveMime), exactas: Number(f.exactas) || 0, conOtrasMayusculas: Math.max(0, (Number(f.todas) || 0) - (Number(f.exactas) || 0)),
    muestra: f.muestra ? String(f.muestra).replace(/\s+/g, " ").trim() : null,
  }));
  return { documentos, cuantos: documentos.length, vecesExactas: documentos.reduce((n, d) => n + d.exactas, 0) };
}

/** El mensaje de una copia semanal para el canal. */
export function textoDeRespaldo(r) {
  return `${r.ok ? "✅" : "❌"} *Copia semanal ${r.tipo === "base" ? "de la base" : "del Drive"}:* ${r.resumen}`;
}

/** Si la última copia buena es de hace más de 8 días (o nunca hubo), por qué avisar; si está al día, null. */
export function atrasoDeCopia(ultimaBuena, ahora = Date.now()) {
  if (!ultimaBuena) return "todavía no hay ninguna copia buena.";
  const dias = Math.floor((ahora - Date.parse(ultimaBuena)) / 86_400_000);
  return dias > 8 ? `la última copia buena es de hace ${dias} días.` : null;
}

/** Cuántas veces aparece un texto exacto (mayúsculas incluidas). */
export function vecesEn(texto, buscar) {
  if (!texto || !buscar) return 0;
  let n = 0, i = 0;
  while ((i = texto.indexOf(buscar, i)) !== -1) { n += 1; i += buscar.length; }
  return n;
}

/** Un pedacito del texto alrededor de la primera vez que aparece, para mostrar en la tarjeta. */
export function contexto(texto, buscar, margen = 90) {
  const i = texto ? texto.indexOf(buscar) : -1;
  if (i === -1) return null;
  const desde = Math.max(0, i - margen), hasta = Math.min(texto.length, i + buscar.length + margen);
  return `${desde > 0 ? "…" : ""}${texto.slice(desde, hasta).replace(/\s+/g, " ").trim()}${hasta < texto.length ? "…" : ""}`;
}

const corto = (s, n = 280) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const ESTADO = {
  propuesto: "🟡 Esperando aprobación",
  aprobado: "⏳ Aprobado: se está aplicando",
  aplicando: "⏳ Aplicando…",
  aplicado: "✅ Aplicado",
  descartado: "✖️ Descartado",
  error: "⚠️ No se pudo aplicar",
};

export function bloquesDeCambio(c) {
  const tipo = TIPO[c.driveMime] ?? "Documento";
  const titulo = c.enlace ? `<${c.enlace}|${c.titulo}>` : c.titulo;
  const lineas = [
    `*${tipo}:* ${titulo}`,
    `*Cambiar:* \`${corto(c.buscar, 400)}\``,
    `*Por:* \`${corto(c.reemplazar, 400)}\``,
    `*Aparece:* ${c.veces === 1 ? "1 vez" : `${c.veces} veces`}${c.propuestoPor ? ` · lo pidió ${c.propuestoPor}` : ""}`,
  ];
  if (c.motivo) lineas.push(`*Por qué:* ${corto(c.motivo, 500)}`);
  const bloques = [{ type: "section", text: { type: "mrkdwn", text: lineas.join("\n") } }];
  if (c.muestra) bloques.push({ type: "context", elements: [{ type: "mrkdwn", text: `_${corto(c.muestra, 300)}_` }] });
  let estado = ESTADO[c.estado] ?? c.estado;
  if (c.decididoPor && c.estado !== "propuesto") estado += ` · ${c.estado === "descartado" ? "lo descartó" : "lo aprobó"} ${c.decididoPor}`;
  if (c.resultado) estado += `\n${c.resultado}`;
  bloques.push({ type: "context", elements: [{ type: "mrkdwn", text: estado }] });
  if (c.estado === "propuesto") {
    bloques.push({ type: "actions", block_id: `cambio:${c.id}`, elements: [
      { type: "button", style: "primary", text: { type: "plain_text", text: "Aprobar" }, action_id: "aprobar_cambio", value: c.id,
        confirm: { title: { type: "plain_text", text: "¿Lo cambio en el Drive?" }, text: { type: "mrkdwn", text: `Se escribe en «${corto(c.titulo, 80)}». Drive guarda la versión anterior por si hay que volver.` },
          confirm: { type: "plain_text", text: "Sí, cambialo" }, deny: { type: "plain_text", text: "No" } } },
      { type: "button", text: { type: "plain_text", text: "Descartar" }, action_id: "descartar_cambio", value: c.id },
    ] });
  }
  return bloques;
}

const textoDe = (c) => `Cambio propuesto en ${c.titulo}: «${corto(c.buscar, 80)}» → «${corto(c.reemplazar, 80)}»`;

export function crearCambios({ log = console.log } = {}) {
  let canal = config.canalCambios || null;

  async function elCanal() {
    if (canal) return canal;
    let cursor = "";
    do {
      /* conversations.list no lee un cuerpo JSON (sin form, types queda en public_channel y nunca ve el canal privado). */
      const r = await api("conversations.list", { types: "private_channel", exclude_archived: "true", limit: "200", ...(cursor ? { cursor } : {}) }, { form: true });
      const c = (r.channels ?? []).find((x) => x.name === NOMBRE_CANAL);
      if (c) { canal = c.id; return canal; }
      cursor = r.response_metadata?.next_cursor ?? "";
    } while (cursor);
    return null;
  }

  /** buscar_texto_exacto: TODOS los documentos donde aparece cada frase, con la sesión de quien pide. */
  async function buscarExacto(yo, entrada) {
    if (!yo) return { error: "Esta persona no tiene cuenta en el ERP." };
    const frases = frasesDe(entrada.frases);
    if (!frases.length) return { error: "Pasame al menos una frase de 3 letras o más." };
    const resultados = [];
    for (const frase of frases) {
      const r = await yo.pedir("rpc/wiki_buscar_exacto", { method: "POST", body: { p_frase: frase, p_limite: 200 } });
      if (!r.ok) return { error: `No pude buscar «${corto(frase, 60)}» (${r.status}).` };
      resultados.push({ frase, ...resumenDeBusqueda(r.datos ?? []) });
    }
    const sinLeer = await yo.pedir("wiki_documentos", { query: "select=id&textoEn=is.null&driveId=not.is.null&quitadoDelDrive=eq.false&limit=1", prefer: "count=exact" });
    const pendientes = Number(sinLeer.total ?? 0) || 0;
    return {
      resultados, documentosSinLeerTodavia: pendientes,
      aviso: pendientes
        ? `Hay ${pendientes} documentos del Drive que todavía no se leyeron (se leen de a poco cada 15 minutos): la lista puede estar incompleta, decíselo a la persona.`
        : "Están leídos todos los documentos que esta persona puede ver: la lista es completa.",
    };
  }

  /** proponer_cambio_documento: valida con la sesión de quien pide, guarda y publica. */
  async function proponer(yo, entrada) {
    if (!yo) return { error: "Esta persona no tiene cuenta en el ERP." };
    const buscar = String(entrada.buscar ?? "");
    const reemplazar = String(entrada.reemplazar ?? "");
    if (!buscar.trim()) return { error: "Falta el texto a cambiar (exacto, como está en el documento)." };
    if (buscar === reemplazar) return { error: "El texto nuevo es igual al de ahora." };
    const crudo = String(entrada.documento ?? "").trim();
    const porId = /^wdoc_|^wiki:/.test(crudo) ? crudo.replace(/^wiki:/, "") : null;
    const drive = porId ? null : idDeDrive(crudo);
    if (!porId && !drive) return { error: "Pasame el documento: el doc de buscar_en_cerebro (wiki:…) o el link de Drive." };
    const r = await yo.pedir("wiki_documentos", {
      query: `select=id,titulo,enlace,driveId,driveMime,texto&${porId ? `id=eq.${encodeURIComponent(porId)}` : `driveId=eq.${encodeURIComponent(drive)}`}&limit=1`,
    });
    const d = r.ok ? r.datos?.[0] : null;
    if (!d) return { error: "No encuentro ese documento en la Documentación (o esta persona no lo puede ver)." };
    if (!d.driveId) return { error: "Ese documento no es del Drive (es de Notion o subido a la app): todavía no lo puedo editar." };
    if (!EDITABLES.has(d.driveMime)) return { error: `Es un ${TIPO[d.driveMime] ?? "archivo"} subido: no se puede editar desde acá. Decile a la persona que lo cambie a mano.` };
    const veces = vecesEn(d.texto ?? "", buscar);
    if (!veces) return { error: `En el texto que tengo de «${d.titulo}» no aparece exactamente «${corto(buscar, 120)}». Leelo con leer_del_cerebro y copiá el texto tal cual (mayúsculas, acentos y espacios).` };
    const ch = await elCanal();
    if (!ch) return { error: `No encuentro el canal privado #${NOMBRE_CANAL}: hay que crearlo y sumarme.` };

    const c = {
      id: `mcam_${crypto.randomBytes(8).toString("hex")}`, documentoId: d.id, driveId: d.driveId, driveMime: d.driveMime,
      titulo: d.titulo, enlace: d.enlace ?? null, buscar, reemplazar, motivo: entrada.motivo ? String(entrada.motivo).slice(0, 1000) : null,
      veces, propuestoPor: yo.email, estado: "propuesto",
    };
    const g = await servicio("martina_cambios", { method: "POST", body: c, prefer: "return=minimal" });
    if (!g.ok) return { error: `No pude guardar la propuesta (${g.status}).` };
    const muestra = contexto(d.texto ?? "", buscar);
    const m = await api("chat.postMessage", { channel: ch, text: textoDe(c), blocks: bloquesDeCambio({ ...c, muestra }), unfurl_links: false, unfurl_media: false });
    if (m.ok) await servicio("martina_cambios", { method: "PATCH", query: `id=eq.${c.id}`, body: { slackCanal: ch, slackTs: m.ts }, prefer: "return=minimal" });
    log(`cambio propuesto ${c.id} en ${d.titulo} (${veces}x) por ${yo.email}`);
    return { ok: true, propuesta: c.id, documento: d.titulo, veces, publicado: Boolean(m.ok), aviso: "Queda esperando que Yari, Manu o Juan lo aprueben en #martina-cambios. No digas que ya está cambiado." };
  }

  /** Los botones de la tarjeta. Devuelve true si era un botón de cambios. */
  async function boton(payload, yo) {
    const accion = payload.actions?.[0];
    if (!accion || !["aprobar_cambio", "descartar_cambio"].includes(accion.action_id)) return false;
    const id = accion.value;
    const canalMsg = payload.channel?.id, ts = payload.message?.ts;
    const quien = payload.user?.id;
    const avisar = (texto) => api("chat.postEphemeral", { channel: canalMsg, user: quien, text: texto }).catch(() => {});
    const permitidos = await servicio("martina_aprueban", { query: "select=email" });
    const lista = new Set((permitidos.datos ?? []).map((x) => String(x.email).toLowerCase()));
    if (!yo || !lista.has(String(yo.email).toLowerCase())) { await avisar("Estos cambios los aprueban sólo Yari, Manu y Juan."); return true; }
    const nuevo = accion.action_id === "aprobar_cambio" ? "aprobado" : "descartado";
    /* Sólo si sigue propuesto: si dos tocan a la vez, gana el primero. */
    const r = await servicio("martina_cambios", { method: "PATCH", query: `id=eq.${encodeURIComponent(id)}&estado=eq.propuesto`,
      body: { estado: nuevo, decididoPor: yo.email, decididoEn: new Date().toISOString() }, prefer: "return=representation" });
    const c = r.ok ? r.datos?.[0] : null;
    if (!c) { await avisar("Ese cambio ya lo decidió otra persona."); return true; }
    await api("chat.update", { channel: canalMsg, ts, text: textoDe(c), blocks: bloquesDeCambio(c) });
    log(`cambio ${id} ${nuevo} por ${yo.email}`);
    return true;
  }

  /** Cada minuto: pone en el mensaje cómo salió lo que el ERP aplicó (o por qué espera). */
  async function vigilar() {
    const r = await servicio("martina_cambios", { query: "select=*&slackAvisado=eq.false&slackTs=not.is.null&estado=in.(aprobado,aplicado,error)&order=creadoEn&limit=30" });
    for (const c of r.ok ? r.datos ?? [] : []) {
      if (c.estado === "aprobado" && !c.resultado) continue; // todavía no pasó el ERP
      const u = await api("chat.update", { channel: c.slackCanal, ts: c.slackTs, text: textoDe(c), blocks: bloquesDeCambio(c) });
      if (u.ok) await servicio("martina_cambios", { method: "PATCH", query: `id=eq.${c.id}`, body: { slackAvisado: true }, prefer: "return=minimal" });
    }
  }

  /* Las copias semanales (servicios/respaldo, pedido de Yari): cada resultado se avisa una vez en el canal, y si
     pasan más de 8 días sin una copia buena de la base o del Drive, se avisa una vez por día. */
  const avisoDeAtraso = new Map();
  async function avisarRespaldos() {
    const ch = await elCanal();
    if (!ch) return;
    const nuevos = await servicio("respaldos", { query: 'select=id,tipo,ok,resumen&"avisadoEn"=is.null&order=id&limit=10' });
    for (const r of nuevos.ok ? nuevos.datos ?? [] : []) {
      /* Se marca antes de mandar: si dos vueltas se pisan, sólo una lo manda. */
      const m = await servicio("respaldos", { method: "PATCH", query: `id=eq.${r.id}&"avisadoEn"=is.null`, body: { avisadoEn: new Date().toISOString() }, prefer: "return=representation" });
      if (!m.ok || !m.datos?.length) continue;
      await api("chat.postMessage", { channel: ch, text: textoDeRespaldo(r), unfurl_links: false });
    }
    const hoy = new Date().toISOString().slice(0, 10);
    for (const tipo of ["base", "drive"]) {
      const u = await servicio("respaldos", { query: `select=terminoEn&tipo=eq.${tipo}&ok=is.true&order=terminoEn.desc&limit=1` });
      if (!u.ok) continue;
      const atraso = atrasoDeCopia(u.datos?.[0]?.terminoEn ?? null);
      if (atraso && avisoDeAtraso.get(tipo) !== hoy) {
        avisoDeAtraso.set(tipo, hoy);
        await api("chat.postMessage", { channel: ch, text: `⚠️ ${tipo === "base" ? "La base" : "El Drive"}: ${atraso}`, unfurl_links: false });
      }
    }
  }

  function arrancar() {
    if (!config.supabaseServicio) return;
    setInterval(() => { vigilar().catch((e) => log(`Cambios: ${e.message}`)); }, 60_000);
    setInterval(() => { avisarRespaldos().catch((e) => log(`Copias: ${e.message}`)); }, 10 * 60_000);
  }

  return { proponer, buscarExacto, boton, vigilar, arrancar, elCanal };
}

export const HERR_BUSCAR_EXACTO = {
  name: "buscar_texto_exacto",
  description: "Busca frases EXACTAS en el texto de todos los documentos de la Documentación (Drive, Notion y los de la app) que esta persona puede ver, y devuelve TODOS los documentos donde aparecen, con cuántas veces y un pedacito alrededor. Usala antes de proponer cambios en documentos («la garantía pasa a 30 días»: buscá «15 días», «quince días», «garantía de 15»…), para no dejarte ninguno: buscar_en_cerebro trae lo más parecido, no todo. No distingue mayúsculas al buscar, pero te dice cuántas son exactas (esas se proponen tal cual) y cuántas tienen otras mayúsculas (para esas, proponé con el texto como está escrito ahí). Si te avisa que hay documentos sin leer todavía, decíselo a la persona.",
  input_schema: {
    type: "object", additionalProperties: false, required: ["frases"],
    properties: {
      frases: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 6, description: "Las frases a buscar, cortas y como estarían escritas (de 3 letras o más)." },
    },
  },
};

export const HERR_CAMBIOS = {
  name: "proponer_cambio_documento",
  description: "Propone cambiar un texto en un documento del Drive de la empresa (Doc, Presentación o Planilla). NO lo cambia: lo publica en el canal privado #martina-cambios y recién se escribe en el Drive cuando Yari, Manu o Juan lo aprueban. Usala cuando cambia algo de la empresa (una garantía, un precio, una condición, un nombre) y hay que actualizar los documentos donde aparece: primero buscá con buscar_texto_exacto TODOS los documentos donde dice lo viejo (y con buscar_en_cerebro las otras formas de decirlo, para después buscarlas exactas también), leé cada uno con leer_del_cerebro si hace falta y proponé un cambio por documento, con el texto viejo copiado EXACTO (mayúsculas, acentos, espacios) y lo más corto que lo identifique sin ambigüedad. Si lo viejo aparece de varias formas, proponé un cambio por cada forma. Los PDF y Word subidos no se pueden editar: decí cuáles hay que cambiar a mano. Después contale a la persona qué propusiste y dónde, sin decir que ya está cambiado.",
  input_schema: {
    type: "object", additionalProperties: false, required: ["documento", "buscar", "reemplazar", "motivo"],
    properties: {
      documento: { type: "string", description: "El doc de buscar_en_cerebro (wiki:wdoc_…) o el link de Drive." },
      buscar: { type: "string", description: "El texto de ahora, exacto como está en el documento." },
      reemplazar: { type: "string", description: "El texto nuevo." },
      motivo: { type: "string", description: "Por qué se cambia, en una frase (quién lo decidió y cuándo, si se sabe)." },
    },
  },
};
