import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { claveEmail, limpiarEmail } from "./contactos";
import { indiceDeSituaciones } from "./situacion-alumno";
import { otrosEmails } from "./duplicados";
import {
  accesosParaLaFicha, accesoVigente, altaDesdeWisboo, cruzarConWisboo, idAlumnoDeWisboo, type AccesoWisboo, type AlumnoDelCruce, type DiagnosticoWisboo, type FilaWisboo, type LecturaWisboo, type PersonaDelCruce, type ResultadoCruce, type UsuarioWisboo,
} from "./wisboo-cruce";
import { PRODUCTOS_WISBOO } from "./accesos-alumnos";
import { quitarAccesos } from "./accesos-servidor";
import { diaDeNegocio } from "./dia-negocio";
import type { Alumno, Contacto, Cuota, Lead, Producto, SeguimientoAlumno, Venta } from "./types";

/* ==================================================================
   El cruce con Wisboo, del lado del servidor: lee las cuentas y los accesos
   (la clave vive en Vercel), los guarda en `wisboo_cruce` y los compara con la
   base cada vez que alguien abre la pantalla. Así sumar a un alumno o cambiarle
   el Follow Up se ve al instante, sin volver a pedirle todo a Wisboo.
   En Wisboo sólo se lee. Sacarle el acceso a quien está afuera lo hace quien
   lo pide, uno por uno, con el mismo quitarAccesos de la ficha.
   ================================================================== */

const ESPERA_MS = 20_000;
const EN_PARALELO = 2;
/* Wisboo corta con 429 si se le piden muchas páginas seguidas (30/11: la lectura completa son unos 200 pedidos). Cuando lo dice, esperan todos
   los pedidos, no sólo el que chocó. */
const ESPERAS_429_MS = [2_000, 4_000, 8_000, 15_000, 25_000, 30_000];
/* Cuánto se espera entre un pedido y el que sigue (las pruebas lo ponen en 0). */
export const RITMO = { minimoMs: 120 };
let pausaHasta = 0, ultimoPedido = 0;
const dormir = (ms: number) => new Promise((x) => setTimeout(x, ms));
async function turno(): Promise<void> {
  for (;;) {
    const falta = Math.max(pausaHasta, ultimoPedido + RITMO.minimoMs) - Date.now();
    if (falta <= 0) break;
    await dormir(falta);
  }
  ultimoPedido = Date.now();
}
const base = () => `https://api.wisboo.com/v1/stores/${encodeURIComponent(process.env.WISBOO_STORE_ID ?? "")}`;
const hay = () => Boolean(process.env.WISBOO_API_KEY && process.env.WISBOO_STORE_ID);

export class ErrorWisboo extends Error {}

type Pagina = { data?: unknown[]; metadata?: { total_record_count?: number } };
async function pagina(ruta: string, n: number, filtro = ""): Promise<Pagina> {
  for (let intento = 0, cortes = 0; ; ) {
    await turno();
    let r: Response;
    try {
      r = await fetch(`${base()}/${ruta}?page=${n}&size=100${filtro}`, {
        headers: { Authorization: `Bearer ${process.env.WISBOO_API_KEY}` }, cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS),
      });
    } catch {
      if (intento++ < 2) continue;
      throw new ErrorWisboo("Wisboo no contestó a tiempo. Probá de nuevo en un rato.");
    }
    if (r.status === 401 || r.status === 403) throw new ErrorWisboo("Wisboo no acepta la clave.");
    if (r.status === 429) {
      if (cortes >= ESPERAS_429_MS.length) throw new ErrorWisboo("Wisboo está pidiendo esperar: probá de nuevo en unos minutos.");
      const pide = Number(r.headers.get("retry-after")) * 1000;
      pausaHasta = Math.max(pausaHasta, Date.now() + (Number.isFinite(pide) && pide > 0 ? Math.min(pide, 60_000) : ESPERAS_429_MS[cortes]));
      cortes++;
      continue;
    }
    if (r.status >= 500 && intento++ < 3) { await dormir(1200 * intento); continue; }
    if (!r.ok) throw new ErrorWisboo(`Wisboo contestó ${r.status}.`);
    return (await r.json().catch(() => ({}))) as Pagina;
  }
}

type Fila = Record<string, unknown>;
const texto = (x: unknown): string => (typeof x === "string" ? x.trim() : typeof x === "number" ? String(x) : "");
const deUsuario = (a: Fila): Fila => (a.user ?? {}) as Fila;
const deProducto = (a: Fila): Fila => (a.product ?? {}) as Fila;
/* Con qué se reconoce un acceso: su número o, si Wisboo no lo da, la persona y el curso. */
const claveDeAcceso = (a: Fila): string => {
  const id = texto(a.id);
  if (id) return id;
  const u = texto(deUsuario(a).id) || texto(deUsuario(a).email).toLowerCase(), p = texto(deProducto(a).id);
  return u || p ? `sin-id:${u}:${p}` : "";
};

/** Todas las filas de una lista. Wisboo devuelve las que quiere por página (50 aunque se pidan 100): las páginas se cuentan con las que
 *  devolvió de verdad. */
async function todas(ruta: string, filtro = ""): Promise<{ filas: Fila[]; total: number | null }> {
  const primera = await pagina(ruta, 1, filtro);
  const filas = [...((primera.data ?? []) as Fila[])];
  const total = typeof primera.metadata?.total_record_count === "number" ? primera.metadata.total_record_count : null;
  const porPagina = Math.max(1, filas.length);
  const ultima = total !== null ? Math.min(400, Math.ceil(total / porPagina)) : null;
  if (ultima !== null) {
    for (let n = 2; n <= ultima; n += EN_PARALELO) {
      const tanda = await Promise.all(Array.from({ length: Math.min(EN_PARALELO, ultima - n + 1) }, (_, i) => pagina(ruta, n + i, filtro)));
      for (const p of tanda) filas.push(...((p.data ?? []) as Fila[]));
    }
  } else {
    for (let n = 2; n <= 400; n++) {
      const p = await pagina(ruta, n, filtro);
      const xs = (p.data ?? []) as Fila[];
      if (!xs.length) break;
      filas.push(...xs);
    }
  }
  return { filas, total };
}

/* Cuántas personas por pedido al comprobar: con 6 cursos como mucho, sus accesos entran en una sola página. */
const PERSONAS_POR_PEDIDO = 8;

/** Los accesos, enteros y sin repetir. Wisboo lista algunos dos veces (y su total los cuenta dos veces): el 30/11 eran 132 de 1.354. Contando
 *  filas parece que está todo; contando accesos parece que faltan 132. Para saber cuál de las dos es, se vuelve a pedir curso por curso y, si
 *  sigue sin dar el total, persona por persona (una sola página: ahí no se puede saltear ni repetir nadie). */
async function leerAccesos(usuarioIds: readonly string[]): Promise<{ filas: Fila[]; faltan: number; diagnostico: Pick<DiagnosticoWisboo, "accesos" | "productos" | "personas"> }> {
  const general = await todas("product_accesses");
  const porId = new Map<string, Fila>();
  const sumar = (xs: readonly Fila[]): number => { const antes = porId.size; for (const x of xs) { const k = claveDeAcceso(x); if (k && !porId.has(k)) porId.set(k, x); } return porId.size - antes; };
  sumar(general.filas);
  const distintos = porId.size;

  const nombres = new Map(PRODUCTOS_WISBOO.map((p) => [p.id, p.nombre] as const));
  for (const x of porId.values()) { const p = deProducto(x); if (texto(p.id)) nombres.set(texto(p.id), texto(p.name) || nombres.get(texto(p.id)) || ""); }
  const deCurso = new Map<string, { total: number | null; filas: number }>();
  for (const id of nombres.keys()) {
    const r = await todas("product_accesses", `&product_id[]=${encodeURIComponent(id)}`);
    /* Si Wisboo ignora el filtro (como el de mail en las cuentas), lo que devuelve no es de ese curso: no sirve para contarlo. */
    if (r.filas.some((x) => texto(deProducto(x).id) !== id)) break;
    sumar(r.filas);
    deCurso.set(id, { total: r.total, filas: r.filas.length });
  }
  const total = general.total;
  let personas: DiagnosticoWisboo["personas"] = null;
  if (total !== null && porId.size < total) {
    const ids = [...new Set([...usuarioIds, ...[...porId.values()].map((x) => texto(deUsuario(x).id))].filter(Boolean))];
    const tandas = Array.from({ length: Math.ceil(ids.length / PERSONAS_POR_PEDIDO) }, (_, i) => ids.slice(i * PERSONAS_POR_PEDIDO, (i + 1) * PERSONAS_POR_PEDIDO));
    personas = { pedidas: 0, filtra: true, nuevos: 0 };
    for (let i = 0; i < tandas.length && personas.filtra; i += EN_PARALELO) {
      const rs = await Promise.all(tandas.slice(i, i + EN_PARALELO).map(async (t) => {
        const p = await pagina("product_accesses", 1, t.map((u) => `&user_id[]=${encodeURIComponent(u)}`).join(""));
        const filas = (p.data ?? []) as Fila[];
        const pedidos = new Set(t);
        return { cuantas: t.length, filas, vale: filas.every((x) => pedidos.has(texto(deUsuario(x).id))) };
      }));
      for (const r of rs) { if (!r.vale) { personas.filtra = false; continue; } personas.pedidas += r.cuantas; personas.nuevos += sumar(r.filas); }
    }
  }
  const filas = [...porId.values()];
  /* Faltan de verdad: filas que Wisboo no llegó a dar, o accesos que no se pudieron comprobar persona por persona. */
  const comprobado = personas !== null && personas.filtra && personas.pedidas > 0;
  const faltan = total === null || filas.length >= total || (general.filas.length >= total && comprobado) ? 0 : total - filas.length;
  return {
    filas, faltan,
    diagnostico: {
      accesos: { total, filas: general.filas.length, leidos: filas.length, repetidos: general.filas.length - distintos, sinId: filas.filter((x) => !texto(x.id)).length, sinUsuario: filas.filter((x) => !texto(deUsuario(x).id)).length },
      personas,
      productos: [...nombres].map(([id, nombre]) => {
        const suyos = filas.filter((x) => texto(deProducto(x).id) === id);
        return {
          id, nombre, total: deCurso.get(id)?.total ?? null, filas: deCurso.get(id)?.filas ?? 0, leidos: suyos.length, sinId: suyos.filter((x) => !texto(x.id)).length, sinUsuario: suyos.filter((x) => !texto(deUsuario(x).id)).length,
          sinAcceso: suyos.filter((x) => !accesoVigente({ vence: texto(x.access_due_date) || null, estado: texto(x.status) }, Date.now())).length,
        };
      }),
    },
  };
}

export async function leerWisboo(): Promise<LecturaWisboo> {
  if (!hay()) throw new ErrorWisboo("Falta la clave de Wisboo en Vercel.");
  const us = await todas("users");
  const usuarios = new Map<string, UsuarioWisboo>();
  for (const u of us.filas) {
    const id = texto(u.id);
    if (id) usuarios.set(id, { id, nombre: `${texto(u.name)} ${texto(u.last_name) === "-" ? "" : texto(u.last_name)}`.trim(), email: texto(u.email).toLowerCase(), telefono: texto(u.phone), pais: texto(u.country), creadoEn: texto(u.created_at) });
  }
  const leidas = usuarios.size;
  const ac = await leerAccesos([...usuarios.keys()]);
  const accesos = new Map<string, AccesoWisboo>();
  for (const a of ac.filas) {
    const id = claveDeAcceso(a);
    const u = deUsuario(a), p = deProducto(a);
    const usuarioId = texto(u.id);
    /* Sin la persona no es de nadie: queda contado en el diagnóstico. */
    if (!id || !usuarioId) continue;
    accesos.set(id, { id, usuarioId, productoId: texto(p.id), producto: texto(p.name), creadoEn: texto(a.created_at), vence: texto(a.access_due_date) || null, estado: texto(a.status), progreso: typeof a.progress === "number" ? a.progress : null });
    /* Una cuenta con acceso que no vino en la lista de usuarios: igual se cruza, con lo que trae el acceso. */
    if (!usuarios.has(usuarioId)) usuarios.set(usuarioId, { id: usuarioId, nombre: `${texto(u.name)} ${texto(u.last_name) === "-" ? "" : texto(u.last_name)}`.trim(), email: texto(u.email).toLowerCase(), telefono: "", pais: "", creadoEn: texto(a.created_at) });
  }
  const diagnostico: DiagnosticoWisboo = { cuentas: { total: us.total, leidas }, ...ac.diagnostico };
  /* Por personas y accesos DISTINTOS: las filas repetidas no cuentan como leídas, ni como faltantes si se comprobó que son repetidas. */
  const faltan = [
    us.total !== null && leidas < us.total ? `${us.total - leidas} ${us.total - leidas === 1 ? "cuenta" : "cuentas"}` : "",
    ac.faltan > 0 ? `${ac.faltan} accesos` : "",
  ].filter(Boolean);
  return { usuarios: [...usuarios.values()], accesos: [...accesos.values()], diagnostico, ...(faltan.length ? { incompleta: `Wisboo no devolvió ${faltan.join(" ni ")}` } : {}) };
}

/* PostgREST corta en 1000 filas sin avisar: de a páginas, siempre. */
async function tabla<T>(db: SupabaseClient, nombre: string, columnas: string, orden = "id", filtro?: (q: never) => never): Promise<T[]> {
  const out: T[] = [];
  for (let d = 0; d < 200_000; d += 1000) {
    let q = db.from(nombre).select(columnas).order(orden).range(d, d + 999);
    if (filtro) q = filtro(q as never) as unknown as typeof q;
    const r = await q;
    if (r.error) throw new Error(`${nombre}: ${r.error.message}`);
    out.push(...((r.data ?? []) as T[]));
    if ((r.data?.length ?? 0) < 1000) break;
  }
  return out;
}

export interface CruceGuardado { hechoEn: string; hechoPor: string; datos: LecturaWisboo; avisados: string[] }

export async function ultimaLectura(db: SupabaseClient): Promise<CruceGuardado | null> {
  const r = await db.from("wisboo_cruce").select("*").eq("id", 1).maybeSingle();
  if (r.error) throw new ErrorWisboo(/wisboo_cruce|PGRST205|42P01/.test(`${r.error.code} ${r.error.message}`) ? "Falta correr supabase/wisboo-cruce.sql en la base." : r.error.message);
  return (r.data as CruceGuardado | null) ?? null;
}

export async function actualizarLectura(db: SupabaseClient, quien: string): Promise<CruceGuardado> {
  const antes = await ultimaLectura(db);
  const datos = await leerWisboo();
  /* Una lectura vacía no pisa una buena: es Wisboo que contestó mal. */
  if (!datos.usuarios.length && antes?.datos?.usuarios?.length) throw new ErrorWisboo("Wisboo contestó sin ninguna cuenta: se dejó la lectura anterior.");
  const fila: CruceGuardado = { hechoEn: new Date().toISOString(), hechoPor: quien, datos, avisados: antes?.avisados ?? [] };
  const r = await db.from("wisboo_cruce").upsert({ id: 1, ...fila }, { onConflict: "id" });
  if (r.error) throw new Error(`wisboo_cruce: ${r.error.message}`);
  return fila;
}

export async function cruzar(db: SupabaseClient, leida: LecturaWisboo, ahoraMs = Date.now()): Promise<ResultadoCruce> {
  const [alumnos, seguimientos, ventas, cuotas, productos, contactos, leads, accesos, decisiones, equipo, entran, zoom] = await Promise.all([
    tabla<Pick<Alumno, "id" | "nombre" | "email" | "leadId" | "inicio" | "plan" | "estado"> & { ventaId: string | null }>(db, "alumnos", 'id,nombre,email,"leadId",inicio,plan,estado,"ventaId"'),
    tabla<Pick<SeguimientoAlumno, "alumnoId" | "followUp" | "telefono" | "otrosMails">>(db, "seguimiento_alumnos", '"alumnoId","followUp",telefono,"otrosMails"', "alumnoId"),
    tabla<Pick<Venta, "id" | "estado" | "productoId" | "contactoId">>(db, "ventas", 'id,estado,"productoId","contactoId"'),
    tabla<Pick<Cuota, "ventaId" | "monto" | "esReserva" | "estado">>(db, "cuotas", 'id,"ventaId",monto,"esReserva",estado'),
    tabla<Pick<Producto, "id" | "precioLista">>(db, "productos", "*"),
    tabla<Pick<Contacto, "id" | "nombre" | "email" | "telefono" | "extra">>(db, "contactos", "id,nombre,email,telefono,extra"),
    tabla<Pick<Lead, "id" | "nombre" | "email" | "telefono"> & { contactoId: string | null }>(db, "leads", 'id,nombre,email,telefono,"contactoId"'),
    tabla<{ alumnoId: string; externo: Record<string, unknown> | null; estado: string }>(db, "accesos_alumno", 'id,"alumnoId",externo,estado', "id", ((q: { eq: (c: string, v: string) => unknown }) => q.eq("plataforma", "wisboo")) as never),
    tabla<{ usuarioId: string }>(db, "wisboo_decisiones", '"usuarioId"', "usuarioId"),
    tabla<{ email: string | null; nombre: string | null }>(db, "equipo", "id,email,nombre"),
    tabla<{ email: string | null; nombre: string | null }>(db, "usuarios_permitidos", "email,nombre", "email"),
    /* La asistencia a Zoom es un dato de más: si no se puede leer, el cruce se hace igual. */
    tabla<{ email: string | null; inicio: string | null }>(db, "asistencias_zoom", "id,email,inicio").catch(() => []),
  ]);
  const clases = new Map<string, { ultima: string; n: number }>();
  for (const z of zoom) {
    const k = claveEmail(z.email), dia = z.inicio ? diaDeNegocio(z.inicio) : "";
    if (!k || !dia) continue;
    const ya = clases.get(k);
    clases.set(k, { ultima: ya && ya.ultima > dia ? ya.ultima : dia, n: (ya?.n ?? 0) + 1 });
  }
  /* Lo que la app ya sacó no está, aunque la lectura sea de antes (cada acceso que se vuelve a dar tiene otro id). */
  const quitados = new Set(accesos.flatMap((a) => (a.estado === "quitado" && typeof a.externo?.accesoId === "string" ? [a.externo.accesoId] : [])));
  const lectura = quitados.size ? { ...leida, accesos: leida.accesos.filter((x) => !quitados.has(x.id)) } : leida;
  const seg = new Map(seguimientos.map((s) => [s.alumnoId, s] as const));
  const situacion = indiceDeSituaciones({ seguimientos, ventas, cuotas, productos });
  const contacto = new Map(contactos.map((c) => [c.id, c] as const));
  const personas: PersonaDelCruce[] = [
    ...leads.map((l) => {
      const c = l.contactoId ? contacto.get(l.contactoId) : undefined;
      return { id: l.id, nombre: l.nombre, email: limpiarEmail(l.email), telefono: l.telefono || c?.telefono || "", otrosMails: [...(c ? [c.email ?? "", ...otrosEmails(c)] : [])].filter(Boolean) };
    }),
    ...contactos.filter((c) => !leads.some((l) => l.id === c.id)).map((c) => ({ id: c.id, nombre: c.nombre, email: limpiarEmail(c.email), telefono: c.telefono ?? "", otrosMails: otrosEmails(c), soloContacto: true })),
  ];
  const usuarioDe = new Map<string, string>();
  for (const a of accesos) { const u = a.externo?.usuarioId; if (typeof u === "string" && u) usuarioDe.set(u, a.alumnoId); }
  const lista: AlumnoDelCruce[] = alumnos.map((a) => {
    const s = seg.get(a.id);
    return { id: a.id, nombre: a.nombre, email: a.email, leadId: a.leadId ?? null, inicio: a.inicio ?? "", plan: a.plan, situacion: situacion(a), followUp: s?.followUp ?? "", telefono: s?.telefono ?? "", otrosMails: Array.isArray(s?.otrosMails) ? s!.otrosMails : [] };
  });
  const comun = { lectura, alumnos: lista, personas, usuarioDe, compraron: new Set(ventas.flatMap((v) => (v.contactoId ? [v.contactoId] : []))), noSonAlumnos: new Set(decisiones.map((x) => x.usuarioId)), equipo: new Set([...equipo, ...entran].map((x) => claveEmail(x.email)).filter(Boolean)), nombresDelEquipo: [...equipo, ...entran].map((x) => x.nombre ?? "").filter(Boolean), clases, ahoraMs };
  const primero = cruzarConWisboo(comun);
  /* A quien le falta el teléfono se lo busca en los formularios de los webinars (50 mil filas: sólo esos mails). */
  const mails = primero.filas.filter((f) => !f.telefono && f.email).map((f) => claveEmail(f.email));
  const telefonoDeFormulario = new Map<string, string>();
  for (let i = 0; i < mails.length; i += 100) {
    const r = await db.from("registros_webinar").select("email,telefono").in("email", mails.slice(i, i + 100)).not("telefono", "is", null).limit(1000);
    for (const x of (r.data ?? []) as { email: string; telefono: string }[]) if (x.telefono?.trim()) telefonoDeFormulario.set(claveEmail(x.email), x.telefono.trim());
  }
  return telefonoDeFormulario.size ? cruzarConWisboo({ ...comun, telefonoDeFormulario }) : primero;
}

const PAIS = new Intl.DisplayNames(["es"], { type: "region" });
export function nombreDePais(iso: string): string {
  try { return /^[A-Z]{2}$/i.test(iso) ? PAIS.of(iso.toUpperCase()) ?? iso : iso; } catch { return iso; }
}

/** Suma a la app a los elegidos que siguen sin ficha. Devuelve los que quedaron y los que no, con el porqué. */
export async function sumarDesdeWisboo(db: SupabaseClient, usuarioIds: readonly string[], quien: string): Promise<{ sumados: { id: string; nombre: string }[]; noSumados: { nombre: string; motivo: string }[] }> {
  const guardada = await ultimaLectura(db);
  if (!guardada) throw new ErrorWisboo("Todavía no se leyó Wisboo: tocá «Actualizar».");
  const r = await cruzar(db, guardada.datos);
  const pedidos = new Set(usuarioIds);
  const salida = { sumados: [] as { id: string; nombre: string }[], noSumados: [] as { nombre: string; motivo: string }[] };
  const etapas = await db.from("etapas_servicio").select("id,orden").order("orden").limit(1);
  const etapaServicioId = ((etapas.data ?? [])[0] as { id?: string } | undefined)?.id ?? null;
  const cuando = new Date().toISOString();
  for (const f of r.filas.filter((x) => pedidos.has(x.usuarioId))) {
    if (f.grupo !== "no-esta" && f.grupo !== "parecido") { salida.noSumados.push({ nombre: f.nombre, motivo: "ya tiene ficha en la app" }); continue; }
    if (!f.email) { salida.noSumados.push({ nombre: f.nombre, motivo: "no tiene mail en Wisboo" }); continue; }
    const filas = altaDesdeWisboo(f, guardada.datos.accesos, { quien, cuando, etapaServicioId, paisNombre: nombreDePais(f.pais), ahoraMs: Date.now() });
    const a = await db.from("alumnos").upsert(filas.alumno, { onConflict: "id", ignoreDuplicates: true });
    if (a.error) { salida.noSumados.push({ nombre: f.nombre, motivo: a.error.message }); continue; }
    const s = await db.from("seguimiento_alumnos").upsert(filas.seguimiento, { onConflict: "alumnoId", ignoreDuplicates: true });
    if (filas.accesos.length) await db.from("accesos_alumno").upsert(filas.accesos, { onConflict: "id", ignoreDuplicates: true });
    await db.from("actividad").upsert({
      id: `act_wis_${idAlumnoDeWisboo(f.usuarioId)}`, entidad: "alumno", entidadId: filas.alumno.id, titulo: f.nombre, accion: "creo",
      detalle: `${f.nombre} estaba en Wisboo (${f.productos.join(", ")}) y no en la app: se sumó como egresado, con el Follow Up «Revisar acceso Wisboo».`, actor: quien, fecha: cuando,
    }, { onConflict: "id", ignoreDuplicates: true });
    if (s.error) salida.noSumados.push({ nombre: f.nombre, motivo: `quedó la ficha pero no su seguimiento: ${s.error.message}` });
    salida.sumados.push({ id: filas.alumno.id, nombre: f.nombre });
  }
  return salida;
}

/** «Es la misma persona»: el mail de Wisboo queda entre los otros mails de ese alumno y el cruce lo reconoce solo. */
export async function unirConAlumno(db: SupabaseClient, usuarioId: string, alumnoId: string, quien: string): Promise<{ nombre: string }> {
  const guardada = await ultimaLectura(db);
  const u = guardada?.datos.usuarios.find((x) => x.id === usuarioId);
  if (!u?.email) throw new ErrorWisboo("No encuentro esa cuenta en la última lectura de Wisboo.");
  const al = await db.from("alumnos").select("id,nombre,email").eq("id", alumnoId).maybeSingle();
  if (!al.data) throw new ErrorWisboo("No encuentro a ese alumno.");
  const a = al.data as { nombre: string; email: string };
  /* Sin mail en la ficha, éste es su mail (no uno más). */
  if (!claveEmail(a.email)) {
    const r = await db.from("alumnos").update({ email: claveEmail(u.email) }).eq("id", alumnoId);
    if (r.error) throw new Error(r.error.message);
    return { nombre: a.nombre };
  }
  const s = await db.from("seguimiento_alumnos").select('"otrosMails"').eq("alumnoId", alumnoId).maybeSingle();
  const otros = Array.isArray((s.data as { otrosMails?: unknown } | null)?.otrosMails) ? ((s.data as { otrosMails: string[] }).otrosMails) : [];
  const lista = [...new Set([...otros.map(claveEmail), claveEmail(u.email)])].filter((m) => m && m !== claveEmail(a.email));
  const r = s.data
    ? await db.from("seguimiento_alumnos").update({ otrosMails: lista, actualizadoEn: new Date().toISOString(), actualizadoPor: quien }).eq("alumnoId", alumnoId)
    : await db.from("seguimiento_alumnos").insert({ id: `seg_${alumnoId}`, alumnoId, otrosMails: lista, actualizadoEn: new Date().toISOString(), actualizadoPor: quien });
  if (r.error) throw new Error(r.error.message);
  return { nombre: a.nombre };
}

/** «Sacar el acceso» de quien está de baja y sigue entrando: sus accesos pasan a su ficha (muchos se dieron a mano en Wisboo y la app no los
 *  conocía) y se quitan con el mismo camino de la ficha, que los deja anotados. */
export async function sacarAccesoDeAfuera(db: SupabaseClient, usuarioId: string, quien: string): Promise<{ nombre: string; quitados: number; fallaron: number; error: string | null; aMano: string[] }> {
  const guardada = await ultimaLectura(db);
  if (!guardada) throw new ErrorWisboo("Todavía no se leyó Wisboo: tocá «Actualizar».");
  const f = (await cruzar(db, guardada.datos)).filas.find((x) => x.usuarioId === usuarioId);
  if (!f?.alumno || (f.grupo !== "afuera" && f.grupo !== "revisar")) throw new ErrorWisboo("Sólo se le saca el acceso desde acá a quien está de baja o egresado.");
  const cuando = new Date().toISOString();
  const filas = accesosParaLaFicha(f.alumno.id, usuarioId, guardada.datos.accesos, { quien, cuando, ahoraMs: Date.now() });
  if (!filas.length) {
    throw new ErrorWisboo(f.aMano.length
      ? `Wisboo no deja sacar ${f.aMano.join(" ni ")} desde la app (es un acceso viejo): sacalo desde el panel de Wisboo.`
      : "No tiene ningún curso vigente en la última lectura.");
  }
  const r = await db.from("accesos_alumno").upsert(filas, { onConflict: "id" });
  if (r.error) throw new Error(r.error.message);
  const q = await quitarAccesos(db, { alumnoId: f.alumno.id, ids: filas.map((x) => x.id), quien });
  return { nombre: f.alumno.nombre, quitados: q.quitados, fallaron: q.fallaron, error: q.accesos.find((x) => x.error)?.error ?? null, aMano: f.aMano };
}

export async function marcarNoEsAlumno(db: SupabaseClient, usuarioId: string, quien: string, volver = false): Promise<void> {
  const r = volver
    ? await db.from("wisboo_decisiones").delete().eq("usuarioId", usuarioId)
    : await db.from("wisboo_decisiones").upsert({ usuarioId, decision: "no-es-alumno", quien, en: new Date().toISOString() }, { onConflict: "usuarioId" });
  if (r.error) throw new Error(r.error.message);
}

/** Una vez por día: vuelve a leer Wisboo y, si aparece alguien con acceso y sin ficha (o alguien dado de baja que sigue entrando), le avisa a
 *  Servicio. Sólo por los nuevos: la lista entera está siempre en Alumnos → Wisboo. */
export async function pasadaDeWisboo(db: SupabaseClient): Promise<{ cuentas: number; noEstan: number; nuevos: number }> {
  const fila = await actualizarLectura(db, "Apicanta");
  const r = await cruzar(db, fila.datos);
  const pendientes: FilaWisboo[] = r.filas.filter((f) => f.grupo === "no-esta" || f.grupo === "parecido" || f.grupo === "afuera");
  const ya = new Set(fila.avisados);
  const nuevos = pendientes.filter((f) => !ya.has(f.usuarioId));
  if (nuevos.length) {
    const para = await db.rpc("mails_de_servicio");
    const mails = ((para.data ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : String((x as { mails_de_servicio?: string }).mails_de_servicio ?? ""))).filter(Boolean);
    const sinFicha = nuevos.filter((f) => f.grupo !== "afuera"), afuera = nuevos.filter((f) => f.grupo === "afuera");
    const nombres = (xs: FilaWisboo[]) => xs.slice(0, 4).map((f) => f.nombre).join(", ") + (xs.length > 4 ? ` y ${xs.length - 4} más` : "");
    const cuerpo = [
      sinFicha.length ? `${sinFicha.length} con acceso y sin ficha: ${nombres(sinFicha)}.` : "",
      afuera.length ? `${afuera.length} de baja o egresados que siguen con acceso: ${nombres(afuera)}.` : "",
    ].filter(Boolean).join(" ");
    const dia = fila.hechoEn.slice(0, 10);
    if (mails.length) {
      await db.from("avisos").upsert(mails.map((m) => ({
        id: `av_wisboo_${dia}_${createHash("sha1").update(m).digest("hex").slice(0, 10)}`, para: m, tipo: "wisboo", titulo: nuevos.length === 1 ? "Wisboo y la app no coinciden: 1 persona" : `Wisboo y la app no coinciden: ${nuevos.length} personas`,
        cuerpo: cuerpo.slice(0, 390), de: "Apicanta",
      })), { onConflict: "id", ignoreDuplicates: true });
    }
  }
  await db.from("wisboo_cruce").update({ avisados: pendientes.map((f) => f.usuarioId) }).eq("id", 1);
  return { cuentas: r.cuentas, noEstan: r.porGrupo["no-esta"] + r.porGrupo.parecido, nuevos: nuevos.length };
}
