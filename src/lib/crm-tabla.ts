import type { Ajustes, CampoOpcionesCrm, CampoPersonalizado, ColorCrm, Contacto, EstadoApp, ID, Lead, Pago, Sesion, Venta } from "./types";
import { qcDeSesion, tramoQc } from "./qc/indice";
import { filasCrm, opcionesDe, partir, sinTildes, type FilaCrm } from "./crm";
import { diaDeNegocio } from "./dia-negocio";
import { eventoDeUtm, fuenteDeUtm, leerUtm, NOMBRE_FUNNEL } from "./utm-estandar";
import { CANCELADA, CON_CIERRE, esImportada, estadoVisible, NO_SE_PRESENTO, POR_VENIR, SIN_CARGAR, SIN_CIERRE } from "./estados";
import { conCorrecciones, corregidoDe, edadDeDia, nacimientoDeRespuestas, respuestaPerfil, textoDeDia, type CampoPerfil, type Corregido } from "./perfil";
import { buscarPersonas, type Busqueda } from "./texto-parecido";
import type { CambiosLlamada } from "./store";
import { COBROS_EN_CERO, cobrosPorVenta, quienEs, sumarCobros, type CobrosDeVenta } from "./control-cobros";
import { devolucionesDeVenta } from "./devoluciones";
import { PAISES, paisDeTelefono } from "./pais-de-telefono";
import { momentoDeEntrada, webinarsPorFecha } from "./momento-webinar";

/* ==================================================================
   El CRM como una tabla fácil, como un Excel (Yari, 29/09): "lo fácil le
   gana a todo". Cada llamada con todo lo que se sabe de la persona, sin
   cargar nada a mano, y cada columna se filtra con un clic desde su
   título: se tildan los valores que se quieren ver.

   Las filas salen de las mismas agendas que el CRM de antes (lib/crm.ts)
   y suman lo que carga el closer en su EOD (lib/eod.ts) y lo que se
   deduce solo: por qué vía y con qué ad llegó, el país (del prefijo del
   teléfono) y la edad (si el formulario la pregunta).

   Y se corrige ahí mismo, en la celda, como en un Excel (02/10): ver
   «Editar», más abajo.

   Los estados son los dos del Airtable, los mismos en toda la app
   (lib/estados.ts): Estado Pre-Call y Estado de Llamada.
   ================================================================== */

export interface FilaTabla {
  id: string;
  fila: FilaCrm;
  sesion: Sesion;
  personaId: string;
  nombre: string;
  llamada: string;       // ISO
  dia: string;           // aaaa-mm-dd, en Argentina
  closer: string;
  /* Los dos estados de la llamada (lib/estados.ts). El de Llamada, el
     cargado o el que pone la app sola; vacío si no hay ninguno. */
  estadoPreCall: string;
  estadoLlamada: string;
  /* El Estado de Llamada lo puso la app (no vino, canceló, segunda agenda). */
  estadoAuto: boolean;
  /* Sin Estado de Llamada: «Sin cargar» si ya pasó, «Por venir» si no. */
  aviso: string;
  /* Lo que hizo el setter antes: 1° Mje Enviado, 1° Llamada… */
  preCall: string;
  /* El Estado follow-up que se cargó (1° Mje Enviado, Respondió, Reagendó…); vacío si nadie lo cargó. Lo que dice la celda
     (con «Sin recontactar» en un no-show) es `followUpVisible`. */
  followUp: string;
  /* Cómo terminó, para el Informe: Con cierre, Sin cierre, No se presentó…
     Se deduce del Estado de Llamada; no se carga. */
  resultado: string;
  objecion: string;
  oferta: string;        // Sí · No · ""
  cierre: string;        // aaaa-mm-dd
  via: string;
  /* Pre-webinar o Del webinar, por cuándo entró la persona (lib/momento-webinar.ts); vacío si no se sabe. */
  momento: string;
  /* De dónde vino, con un solo nombre: YouTube, Meta, Instagram… (fuenteDeUtm). */
  fuente: string;
  ad: string;
  /* El ad sin copias ni formato (anguloDe): las copias de un anuncio son el mismo ángulo. */
  angulo: string;
  campania: string;
  pais: string;
  /* El país cargado en la persona; vacío si sale del prefijo del teléfono. */
  paisCargado: string;
  edad: string;
  /* La fecha de nacimiento (aaaa-mm-dd) que contestó al agendar o se corrigió; vacía si no la preguntó o no se entiende. */
  nacimiento: string;
  tecnologias: string[];
  ingles: string;
  experiencia: string;
  formacion: string[];
  ingreso: string;
  inversion: string;
  calificada: string;    // Sí · No
  grabacion: string;
  venta: string;
  /* Los cobros de esa venta, para las columnas «Comprobante» y «Conciliado»: null si la
     llamada no tiene venta (o si quien arma las filas no trae los cobros). */
  cobros: CobrosDeVenta | null;
  /* Las ventas cuyos cobros se suman en esa fila (la mentoría y el upsell de la misma llamada) y lo que dicen: */
  ventaIds: string[];
  /* los productos, lo cobrado neto de devoluciones (null sin venta) y quién cargó los cobros (nombres). */
  productos: string[];
  cobrado: number | null;
  /* Lo cobrado de cada venta, neto de devoluciones: sumar la tabla sin contar dos veces una venta que sale de dos llamadas. */
  cobradoPorVenta: { id: string; cobrado: number }[];
  cargo: string[];
  email: string;
  telefono: string;
  agendo: string;
  notas: string;
  /* Ya pasó, no se canceló y nadie cargó cómo terminó. */
  sinCargar: boolean;
  /* La llamada ya empezó (a la hora de armar las filas): una futura con «Reagendar» no cuenta entre las que pasaron. */
  pasada: boolean;
  /* Lo que el equipo le corrigió a mano a la persona (lib/perfil.ts). */
  corregido: Corregido;
}

const SIN_CORREGIR: Corregido = {};

/* El país por el prefijo del teléfono vive en lib/pais-de-telefono.ts (lo usan también la ficha, Clientes y el contrato). */
export { PAISES, paisDeTelefono };

/* ---------- Por qué vía y con qué ad ---------- */

/* {utm_source} o {source}: los contactos guardan las dos formas. */
const utmDe = (u: Record<string, string> | undefined | null, k: string) => u?.[`utm_${k}`] ?? u?.[k] ?? "";
const esPauta = (u: Record<string, string> | undefined | null) =>
  /^(meta|facebook|fb|instagram|ig)$/i.test(utmDe(u, "source")) && /^(paid|cpc|ads?|pauta)$/i.test(utmDe(u, "medium"));

/** "Webinar · vivo", "Clase cero · replay", "VSL", "Setter"… */
export function viaDe(s: Pick<Sesion, "utm">, f: Pick<FilaCrm, "funnel">): string {
  const l = leerUtm(s.utm);
  /* El evento de los links de antes (Clase_0, Q_and_A…) sale del content: ver eventoDeUtm. */
  const evento = eventoDeUtm(l);
  if (evento) {
    const link = /^(vivo|replay|seguimiento)$/i.test(l.contenido ?? "") ? l.contenido!.toLowerCase()
      : l.momento === "vivo" ? "vivo" : l.momento === "despues" ? "después" : "";
    return link ? `${NOMBRE_FUNNEL[evento]} · ${link}` : NOMBRE_FUNNEL[evento];
  }
  if (utmDe(s.utm, "source") === "direct") return "Directo";
  return f.funnel || "Sin UTMs";
}

/** El ad: el de la agenda si vino de la pauta; si no, el de cómo llegó la
 *  persona la primera vez (el formulario del webinar, por ejemplo). */
export function adDe(s: Pick<Sesion, "utm">, c?: Pick<Contacto, "utm"> | null): { ad: string; campania: string } {
  if (esPauta(s.utm)) return { ad: utmDe(s.utm, "content"), campania: utmDe(s.utm, "campaign") };
  if (esPauta(c?.utm)) return { ad: utmDe(c?.utm, "content"), campania: utmDe(c?.utm, "campaign") };
  return { ad: "", campania: "" };
}

/** El ángulo de un ad: su nombre sin las copias ni el formato del archivo.
    En Meta los ads se llaman como su video y se duplican («MERCADO
    SATURADO.mp4 - Copia 2»): todas las copias son el mismo ángulo. */
export function anguloDe(ad: string): string {
  let s = ad.trim();
  for (let i = 0; i < 30; i++) {
    const antes = s;
    s = s.replace(/\s*-\s*copia(\s*\d+)?\s*$/i, "").replace(/\s*\.(mp4|mov|m4v|webm|jpe?g|png|gif|m)\s*$/i, "").trim();
    if (s === antes) break;
  }
  return s.replace(/\s+/g, " ");
}

/* ---------- Las filas ---------- */

export function filasTabla(
  e: Pick<EstadoApp, "sesiones" | "contactos" | "ajustes" | "webinars" | "ventas" | "productos" | "leads">
    & Partial<Pick<EstadoApp, "pagos" | "cuotas" | "procesadores" | "equipo" | "devoluciones" | "resells">>,
  ahora = Date.now(),
): FilaTabla[] {
  const hoy = diaDeNegocio(new Date(ahora).toISOString());
  /* Sin los cobros (quien arma las filas sólo mira llamadas) las dos columnas quedan en blanco. */
  const cobros = e.pagos && e.cuotas && e.procesadores ? cobrosPorVenta({ pagos: e.pagos, cuotas: e.cuotas, procesadores: e.procesadores }) : null;
  /* Las ventas que dicen haber salido de cada llamada (la mentoría y el upsell de la misma llamada): sus cobros
     van juntos, así a una no se le tapa lo que falta con lo que tiene la otra. Una reembolsada no cuenta si hay otra en pie. */
  const ventasDeSesion = new Map<string, Venta[]>();
  for (const v of e.ventas ?? []) {
    if (!v.sesionId || v.estado === "cancelada") continue;
    const xs = ventasDeSesion.get(v.sesionId);
    if (xs) xs.push(v); else ventasDeSesion.set(v.sesionId, [v]);
  }
  /* Las ventas de la llamada: las que dicen haber salido de ella (la reembolsada no cuenta si hay otra en pie) o, si
     ninguna lo dice, la que eligió filasCrm. */
  const ventasDeLaLlamada = (s: Sesion, ventaId: string): string[] => {
    const suyas = ventasDeSesion.get(s.id);
    if (!suyas?.some((v) => v.id === ventaId)) return [ventaId];
    const vivas = suyas.filter((v) => v.estado !== "reembolsada");
    return (vivas.length ? vivas : suyas).map((v) => v.id);
  };
  const productoDe = new Map((e.productos ?? []).map((p) => [p.id, p.nombre] as const));
  const productoDeVenta = new Map((e.ventas ?? []).map((v) => [v.id, (v.productoId && productoDe.get(v.productoId)) || "Venta"] as const));
  const equipo = e.equipo ?? [];
  /* Lo que se sabe de los cobros de la venta de una llamada. Sin venta (o sin los cobros en el estado), nada. */
  const datosDeCobros = (ventaId: string | undefined, s: Sesion): Pick<FilaTabla, "cobros" | "ventaIds" | "productos" | "cobrado" | "cobradoPorVenta" | "cargo"> => {
    if (!ventaId) return { cobros: null, ventaIds: [], productos: [], cobrado: null, cobradoPorVenta: [], cargo: [] };
    const ids = ventasDeLaLlamada(s, ventaId);
    const productos = [...new Set(ids.map((id) => productoDeVenta.get(id) ?? "Venta"))];
    if (!cobros) return { cobros: null, ventaIds: ids, productos, cobrado: null, cobradoPorVenta: [], cargo: [] };
    const delasVentas = ids.map((id) => cobros.get(id) ?? COBROS_EN_CERO);
    const suma = sumarCobros(delasVentas);
    const cobradoPorVenta = ids.map((id, i) => ({
      id, cobrado: Math.round((delasVentas[i].cobrado - devolucionesDeVenta(e, id).reduce((a, d) => a + d.monto, 0)) * 100) / 100,
    }));
    const cargo = [...new Set(suma.cargaron.map((c) => (c ? quienEs(equipo, c) : SIN_DATO)))];
    return { cobros: suma, ventaIds: ids, productos, cobrado: Math.round(cobradoPorVenta.reduce((a, v) => a + v.cobrado * 100, 0)) / 100, cobradoPorVenta, cargo };
  };
  const contactos = new Map(e.contactos.map((c) => [c.id, c]));
  const leads = new Map(e.leads.map((l) => [l.id, l]));
  const webinarsOrdenados = webinarsPorFecha(e.webinars ?? []);
  return filasCrm(e).map((f) => {
    const s = f.sesion;
    const c = contactos.get(s.contactoId ?? "") ?? contactos.get(s.leadId ?? "");
    const l = leads.get(s.leadId ?? "");
    const corregido = corregidoDe(c, l);
    const qa = conCorrecciones(s.respuestas, corregido);
    const nacimiento = nacimientoDeRespuestas(qa);
    const { ad, campania } = adDe(s, c);
    /* El mismo estado que se ve en la grilla, la Agenda y la ficha (también el que se cargó en Resell). */
    const ver = estadoVisible(e, s, ahora);
    return {
      id: f.id, fila: f, sesion: s, personaId: f.personaId,
      nombre: f.nombre, llamada: s.inicia, dia: diaDeNegocio(s.inicia), closer: f.closer,
      estadoPreCall: f.estadoPreCall,
      estadoLlamada: ver.vacio ? "" : ver.texto,
      estadoAuto: ver.auto && !ver.vacio,
      aviso: ver.vacio ? ver.texto : "",
      preCall: f.preCall,
      followUp: f.followUp,
      resultado: ver.desenlace,
      objecion: s.objecion ?? "",
      oferta: s.hizoOferta === true ? "Sí" : s.hizoOferta === false ? "No" : "",
      cierre: s.cierreEstimado ?? "",
      via: viaDe(s, f),
      momento: momentoDeEntrada(l?.creadoEn ?? c?.creadoEn, webinarsOrdenados, ahora, l?.webinarId)?.texto ?? "",
      fuente: fuenteDeUtm(s.utm)?.texto ?? "",
      ad, angulo: anguloDe(ad), campania,
      pais: c?.pais?.trim() || l?.pais?.trim() || paisDeTelefono(f.telefono),
      paisCargado: c?.pais?.trim() || l?.pais?.trim() || "",
      nacimiento: nacimiento ?? "",
      /* Lo que contestó de edad; si el formulario sólo preguntó la fecha de nacimiento, la edad sale de ahí. */
      edad: respuestaPerfil(qa, "edad") ?? (nacimiento ? String(edadDeDia(nacimiento, hoy) ?? "") : ""),
      tecnologias: f.lenguajes,
      ingles: f.ingles,
      experiencia: f.anios,
      formacion: f.formacion,
      ingreso: f.ingreso,
      inversion: f.inversion,
      calificada: f.calificada,
      grabacion: f.grabacion,
      venta: f.venta?.texto ?? "",
      /* Una venta sin ningún cobro cargado todavía tiene cero, no «no sé». */
      ...datosDeCobros(f.venta?.id, s),
      email: f.email,
      telefono: f.telefono,
      agendo: s.creadoEn,
      notas: f.notas,
      sinCargar: ver.sinCargar,
      pasada: Date.parse(s.inicia) <= ahora,
      corregido: corregido ?? SIN_CORREGIR,
    };
  });
}

/* ---------- Las columnas ---------- */

export type ClaveColumna =
  | "llamada" | "nombre" | "closer" | "estadoPreCall" | "estadoLlamada" | "followUp" | "preCall" | "objecion" | "oferta" | "cierre"
  | "via" | "momento" | "fuente" | "ad" | "angulo" | "campania" | "pais" | "edad" | "nacimiento" | "tecnologias" | "ingles" | "experiencia" | "formacion"
  | "ingreso" | "inversion" | "calificada" | "grabacion" | "qc" | "venta" | "producto" | "cobrado" | "comprobante" | "conciliado" | "cargo" | "chequeo" | "email" | "telefono" | "agendo" | "notas"
  /* Un campo propio de las llamadas (Ajustes → Campos propios → Sesiones): «extra:» + su clave. Ver registrarCamposPropios. */
  | `extra:${string}`;

export interface ColumnaTabla {
  clave: ClaveColumna;
  titulo: string;
  grupo: "Llamada" | "Resultado" | "Origen" | "Perfil" | "Contacto" | "Campos propios";
  /* Los valores por los que se filtra (una lista: una fila con varios
     lenguajes aparece tildando cualquiera de ellos). */
  valores: (f: FilaTabla) => string[];
  /* Cómo se ordena; si falta, por el primer valor. */
  orden?: (f: FilaTabla) => string | number;
  /* El texto que mira «contiene», si no son los valores del filtro (las
     notas se filtran por «Con notas», pero se busca en lo que dicen). */
  texto?: (f: FilaTabla) => string;
  /* Los valores son días (aaaa-mm-dd): se filtra desde y hasta. */
  fecha?: boolean;
  /* Se ordena por un número (lo cobrado), no por sus valores de filtro: «de menor a mayor». */
  numerica?: boolean;
  ancho?: number;
}

export const VACIAS = "(Vacías)";
const uno = (x: string) => [x || VACIAS];
const varios = (xs: string[]) => (xs.length ? xs : [VACIAS]);

/** Lo cobrado (neto de devoluciones) por las ventas de estas llamadas: una venta que sale de dos llamadas cuenta una vez. */
export function totalCobrado(filas: readonly Pick<FilaTabla, "cobradoPorVenta">[]): number {
  const vistas = new Set<ID>();
  let centavos = 0;
  for (const f of filas) for (const v of f.cobradoPorVenta) if (!vistas.has(v.id)) { vistas.add(v.id); centavos += Math.round(v.cobrado * 100); }
  return centavos / 100;
}

/** Los cobros de las ventas de estas llamadas, sin repetir una venta que sale de dos llamadas, para bajarlos a Excel. */
export function pagosDeLlamadas(e: Pick<EstadoApp, "pagos" | "cuotas">, filas: readonly Pick<FilaTabla, "ventaIds">[]): Pago[] {
  const ventas = new Set<ID>(filas.flatMap((f) => f.ventaIds));
  if (!ventas.size) return [];
  const cuotasDe = new Set(e.cuotas.filter((c) => ventas.has(c.ventaId)).map((c) => c.id));
  return e.pagos.filter((p) => cuotasDe.has(p.cuotaId));
}

/* ---------- Comprobante y Conciliado ----------
   Lo que dicen los cobros de la venta de la llamada (la misma cuenta que la lista de
   Ventas → Cobros, lib/control-cobros.ts). Una venta puede tener varios cobros (las
   cuotas): «Falta» es que a alguno le falta el comprobante, y «Sin conciliar» que alguno
   es de una cuenta con pasarela y todavía no se ató a su pago. */
export const SIN_VENTA = "Sin venta";
export const SIN_DATO = "Sin dato";
export const SIN_COBROS = "Sin cobros";
export const COMPROBANTE_SI = "Con comprobante";
export const COMPROBANTE_FALTA = "Falta comprobante";
export const CONCILIADO_SI = "Conciliado";
export const CONCILIADO_NO = "Sin conciliar";
export const CONCILIADO_A_MANO = "A mano";

export function valoresComprobante(c: CobrosDeVenta | null): string[] {
  if (!c) return [SIN_VENTA];
  if (c.total === 0) return [SIN_COBROS];
  return [c.sinComprobante > 0 ? COMPROBANTE_FALTA : COMPROBANTE_SI];
}

/* Un solo valor por venta, el peor caso, igual que lo que dice la celda: si a un cobro le falta atarse
   a su pago, «Sin conciliar»; si no, «Conciliado» (aunque otros sean a mano); si ninguno tiene pasarela, «A mano». */
export function valoresConciliado(c: CobrosDeVenta | null): string[] {
  if (!c) return [SIN_VENTA];
  if (c.total === 0) return [SIN_COBROS];
  return [c.sinConciliar > 0 ? CONCILIADO_NO : c.conciliados > 0 ? CONCILIADO_SI : CONCILIADO_A_MANO];
}

/* Chequeo (el control cruzado de los cobros de la venta): el peor caso, como las demás. */
export const CHEQUEO_RECHAZADO = "Rechazado";
export const CHEQUEO_PENDIENTE = "Sin chequear";
export const CHEQUEO_SI = "Chequeado";
export function valoresChequeo(c: CobrosDeVenta | null): string[] {
  if (!c) return [SIN_VENTA];
  if (c.total === 0) return [SIN_COBROS];
  return [c.rechazados > 0 ? CHEQUEO_RECHAZADO : c.pendientes > 0 ? CHEQUEO_PENDIENTE : CHEQUEO_SI];
}
export const ORDEN_CHEQUEO: string[] = [CHEQUEO_RECHAZADO, CHEQUEO_PENDIENTE, CHEQUEO_SI, SIN_COBROS, SIN_VENTA];

/* Cobrado: lo que entró de esa venta (neto de devoluciones), para filtrar por «con cobros» y sumar en el pie. */
export const COBRADO_SI = "Con cobros";
export const COBRADO_NO = "Sin cobrar";
export const valoresCobrado = (f: Pick<FilaTabla, "cobrado">): string[] => [f.cobrado === null ? SIN_VENTA : f.cobrado > 0 ? COBRADO_SI : COBRADO_NO];

/* Los valores en el orden en que se ofrecen y se ordenan, lo que hay que mirar primero (como los estados
   de llamada: el menú dice «en el orden de las opciones»), y el color de cada uno. */
export const ORDEN_COMPROBANTE: string[] = [COMPROBANTE_FALTA, COMPROBANTE_SI, SIN_COBROS, SIN_VENTA];
export const ORDEN_CONCILIADO: string[] = [CONCILIADO_NO, CONCILIADO_SI, CONCILIADO_A_MANO, SIN_COBROS, SIN_VENTA];
export const COLOR_COBROS: Record<string, ColorCrm> = {
  [COMPROBANTE_FALTA]: "amarillo1", [COMPROBANTE_SI]: "verde1", [CONCILIADO_NO]: "amarillo1", [CONCILIADO_SI]: "verde1",
  [CONCILIADO_A_MANO]: "gris1", [SIN_COBROS]: "gris1", [SIN_VENTA]: "gris1",
  [CHEQUEO_RECHAZADO]: "rojo1", [CHEQUEO_PENDIENTE]: "amarillo1", [CHEQUEO_SI]: "verde1", [COBRADO_SI]: "verde1", [COBRADO_NO]: "gris1",
};

/* Lo que falta primero: al ordenar, las que hay que mirar arriba. */
const RANGO_COBROS: Record<string, number> = {
  [CHEQUEO_RECHAZADO]: 0, [CHEQUEO_PENDIENTE]: 0, [CHEQUEO_SI]: 1,
  [COMPROBANTE_FALTA]: 0, [CONCILIADO_NO]: 0, [COMPROBANTE_SI]: 1, [CONCILIADO_SI]: 1, [CONCILIADO_A_MANO]: 2, [SIN_COBROS]: 3, [SIN_VENTA]: 4,
};
const rangoCobros = (valores: string[]) => Math.min(...valores.map((v) => RANGO_COBROS[v] ?? 5));

/* Un no-show al que todavía nadie le escribió ni lo llamó (Daniel, setter, 06/11): no es una opción, es el aviso de que falta,
   como «Sin cargar» en el Estado de Llamada. Se ve en la celda vacía de toda llamada en la que no vinieron. */
export const SIN_RECONTACTAR = "Sin recontactar";
/* Naranja fuerte: es lo que falta hacer (el naranja es la acción en el design system). */
export const COLOR_SIN_RECONTACTAR: ColorCrm = "naranja3";

/** Lo que dice el Estado follow-up de una llamada: el cargado o, si no vino y nadie lo cargó, «Sin recontactar». Vacío si no hay nada que decir.
    Una llamada traída del Airtable viejo no es una pendiente de nadie (esImportada, la misma regla del cierre del día): sin follow-up, no dice nada. */
export const followUpVisible = (f: Pick<FilaTabla, "followUp" | "resultado"> & { sesion?: { origen?: string } }): string =>
  f.followUp || (f.resultado === NO_SE_PRESENTO && !esImportada(f.sesion ?? {}) ? SIN_RECONTACTAR : "");

export const COLUMNAS: ColumnaTabla[] = [
  { clave: "llamada", titulo: "Llamada", grupo: "Llamada", valores: (f) => [f.dia], orden: (f) => f.llamada, fecha: true, ancho: 150 },
  { clave: "nombre", titulo: "Persona", grupo: "Llamada", valores: (f) => uno(f.nombre), ancho: 220 },
  { clave: "closer", titulo: "Closer", grupo: "Llamada", valores: (f) => uno(f.closer), ancho: 150 },
  { clave: "estadoPreCall", titulo: "Estado Pre-Call", grupo: "Llamada", valores: (f) => uno(f.estadoPreCall), ancho: 150 },
  /* Sin estado se filtra por el aviso: «Sin cargar» o «Por venir». */
  { clave: "estadoLlamada", titulo: "Estado de Llamada", grupo: "Llamada", valores: (f) => uno(f.estadoLlamada || f.aviso), ancho: 190 },
  /* Después del Estado de Llamada: es lo que se hace con quien no vino. Se filtra por «Sin recontactar» para ver a quién falta escribirle. */
  { clave: "followUp", titulo: "Estado follow-up", grupo: "Llamada", valores: (f) => uno(followUpVisible(f)), ancho: 170 },
  { clave: "preCall", titulo: "Pre-Call", grupo: "Llamada", valores: (f) => uno(f.preCall), ancho: 150 },
  { clave: "objecion", titulo: "Objeción", grupo: "Resultado", valores: (f) => uno(f.objecion), ancho: 170 },
  { clave: "oferta", titulo: "¿Oferta?", grupo: "Resultado", valores: (f) => uno(f.oferta), ancho: 100 },
  { clave: "cierre", titulo: "Cierre estimado", grupo: "Resultado", valores: (f) => uno(f.cierre), fecha: true, ancho: 140 },
  /* «La carga otra persona»: el closer avisó, en la puerta del cierre del día, que la venta de esta compra la carga otra persona. */
  { clave: "venta", titulo: "Venta", grupo: "Resultado", valores: (f) => [f.venta ? "Con venta" : f.sesion.ventaPorOtro ? "La carga otra persona" : "Sin venta"], orden: (f) => f.venta, texto: (f) => f.venta, ancho: 190 },
  { clave: "producto", titulo: "Producto", grupo: "Resultado", valores: (f) => (f.productos.length ? f.productos : [SIN_VENTA]), orden: (f) => f.productos.join(", "), texto: (f) => f.productos.join(", "), ancho: 160 },
  /* Lo cobrado de esa venta, neto de devoluciones (el Cash Collected de la llamada). Se filtra por «con cobros» y se suma al pie. */
  { clave: "cobrado", titulo: "Cobrado (CC)", grupo: "Resultado", valores: (f) => valoresCobrado(f), orden: (f) => f.cobrado ?? -1, numerica: true, ancho: 140 },
  { clave: "comprobante", titulo: "Comprobante", grupo: "Resultado", valores: (f) => valoresComprobante(f.cobros), orden: (f) => rangoCobros(valoresComprobante(f.cobros)), ancho: 150 },
  { clave: "conciliado", titulo: "Conciliado", grupo: "Resultado", valores: (f) => valoresConciliado(f.cobros), orden: (f) => rangoCobros(valoresConciliado(f.cobros)), ancho: 150 },
  { clave: "cargo", titulo: "Cargó", grupo: "Resultado", valores: (f) => (f.cobros === null ? [SIN_VENTA] : f.cobros.total === 0 ? [SIN_COBROS] : f.cargo), orden: (f) => f.cargo.join(", "), ancho: 150 },
  { clave: "chequeo", titulo: "Chequeo", grupo: "Resultado", valores: (f) => valoresChequeo(f.cobros), orden: (f) => rangoCobros(valoresChequeo(f.cobros)), ancho: 150 },
  { clave: "via", titulo: "Vía", grupo: "Origen", valores: (f) => uno(f.via), ancho: 170 },
  { clave: "momento", titulo: "Momento", grupo: "Origen", valores: (f) => uno(f.momento), ancho: 130 },
  { clave: "fuente", titulo: "Fuente", grupo: "Origen", valores: (f) => uno(f.fuente), ancho: 150 },
  { clave: "ad", titulo: "Ad", grupo: "Origen", valores: (f) => uno(f.ad), ancho: 200 },
  { clave: "angulo", titulo: "Ángulo", grupo: "Origen", valores: (f) => uno(f.angulo), ancho: 190 },
  { clave: "campania", titulo: "Campaña", grupo: "Origen", valores: (f) => uno(f.campania), ancho: 200 },
  { clave: "pais", titulo: "País", grupo: "Perfil", valores: (f) => uno(f.pais), ancho: 130 },
  { clave: "edad", titulo: "Edad", grupo: "Perfil", valores: (f) => uno(f.edad), ancho: 90 },
  { clave: "nacimiento", titulo: "Fecha de nacimiento", grupo: "Perfil", valores: (f) => uno(f.nacimiento), fecha: true, ancho: 150 },
  { clave: "tecnologias", titulo: "Tecnologías", grupo: "Perfil", valores: (f) => varios(f.tecnologias), orden: (f) => f.tecnologias.join(", "), ancho: 220 },
  { clave: "ingles", titulo: "Inglés", grupo: "Perfil", valores: (f) => uno(f.ingles), ancho: 200 },
  { clave: "experiencia", titulo: "Experiencia", grupo: "Perfil", valores: (f) => uno(f.experiencia), ancho: 130 },
  { clave: "formacion", titulo: "Formación", grupo: "Perfil", valores: (f) => varios(f.formacion), orden: (f) => f.formacion.join(", "), ancho: 200 },
  { clave: "ingreso", titulo: "Gana por mes", grupo: "Perfil", valores: (f) => uno(f.ingreso), ancho: 170 },
  { clave: "inversion", titulo: "Puede invertir", grupo: "Perfil", valores: (f) => uno(f.inversion), ancho: 240 },
  { clave: "calificada", titulo: "Calificada", grupo: "Perfil", valores: (f) => [f.calificada], ancho: 110 },
  /* El QC de la llamada (lib/qc): la nota general; filtra por tramo de nota y ordena por nota. */
  { clave: "qc", titulo: "QC", grupo: "Resultado", valores: (f) => [tramoQc(f.sesion.id)], orden: (f) => { const n = qcDeSesion(f.sesion.id)?.notaGeneral; return typeof n === "number" ? n : -1; }, ancho: 130 },
  { clave: "grabacion", titulo: "Grabación", grupo: "Resultado", valores: (f) => [f.grabacion ? "Con grabación" : "Sin grabación"], texto: (f) => f.grabacion, ancho: 120 },
  { clave: "email", titulo: "Email", grupo: "Contacto", valores: (f) => uno(f.email), ancho: 220 },
  { clave: "telefono", titulo: "Teléfono", grupo: "Contacto", valores: (f) => uno(f.telefono), ancho: 160 },
  { clave: "agendo", titulo: "Agendó el", grupo: "Llamada", valores: (f) => [diaDeNegocio(f.agendo)], orden: (f) => f.agendo, fecha: true, ancho: 150 },
  { clave: "notas", titulo: "Notas", grupo: "Resultado", valores: (f) => [f.notas ? "Con notas" : "Sin notas"], texto: (f) => f.notas, ancho: 260 },
];

export const COLUMNA: Record<ClaveColumna, ColumnaTabla> = Object.fromEntries(COLUMNAS.map((c) => [c.clave, c])) as Record<ClaveColumna, ColumnaTabla>;

/* ---------- Columnas propias ----------
   Ajustes → Campos propios → «Sesiones» crea un dato más de cada llamada (se guarda en `sesion.extra`). Cada uno es una
   columna más de esta tabla, con su filtro, su orden, su edición en la celda y su lugar en el CSV, sin tocar código
   (Daniel pidió «Estado follow-up» y el equipo no tenía cómo sumarlo solo, 06/11).

   La tabla recorre COLUMNAS / COLUMNA / EDITOR, que son los mismos objetos de siempre: registrarCamposPropios les suma
   (o les saca) las columnas propias, y todo lo demás (filtros de la URL, orden, menú de columnas) las ve como cualquier
   otra. Hay que llamarla antes de usarlas, con los campos de ese momento; no hace nada si no cambiaron. */
export const PREFIJO_PROPIO = "extra:";
export const esColumnaPropia = (k: string): k is `extra:${string}` => k.startsWith(PREFIJO_PROPIO);
const PROPIAS = new Map<string, CampoPersonalizado>();
/* Estas claves, como nombre de una propiedad, tocan el prototipo de `extra`: no se ofrecen. */
const CLAVES_PELIGROSAS = new Set(["__proto__", "constructor", "prototype"]);
const SI = "Sí";
const NO = "No";

/** El campo propio detrás de una columna `extra:…`, o undefined si no es una (o ya no existe). */
export const campoDeColumna = (clave: string): CampoPersonalizado | undefined => PROPIAS.get(clave);

/** Lo que dice una llamada en un campo propio, como texto; vacío si no cargó nada (o lo que cargó no es de ese tipo). */
export function textoDeCampoPropio(campo: Pick<CampoPersonalizado, "clave" | "tipo">, extra: Record<string, unknown> | undefined): string {
  if (!extra || !Object.prototype.hasOwnProperty.call(extra, campo.clave)) return "";
  const v = extra[campo.clave];
  if (v === undefined || v === null || v === "") return "";
  if (campo.tipo === "booleano") return v === true ? SI : v === false ? NO : "";
  if (typeof v === "object") return "";
  if (campo.tipo === "numero" || campo.tipo === "moneda") return Number.isFinite(Number(v)) ? String(Number(v)) : "";
  if (campo.tipo === "fecha") return ES_DIA_PROPIO.test(String(v)) ? String(v) : "";
  return String(v).trim();
}
const ES_DIA_PROPIO = /^\d{4}-\d{2}-\d{2}$/;

/** Las opciones de una columna propia que se elige de una lista (selección: las del campo; sí/no: Sí y No); undefined si se escribe. */
export function opcionesDeCampoPropio(campo: Pick<CampoPersonalizado, "tipo" | "opciones">): string[] | undefined {
  if (campo.tipo === "booleano") return [SI, NO];
  return campo.tipo === "seleccion" ? campo.opciones ?? [] : undefined;
}

const EDITOR_DE_TIPO: Record<CampoPersonalizado["tipo"], EditorColumna> = {
  texto: "texto", "texto-largo": "largo", numero: "texto", moneda: "texto", fecha: "fecha", seleccion: "opciones", booleano: "opciones",
  email: "texto", telefono: "texto", url: "texto",
};

function columnaDeCampo(campo: CampoPersonalizado): ColumnaTabla {
  const numerica = campo.tipo === "numero" || campo.tipo === "moneda";
  const texto = (f: FilaTabla) => textoDeCampoPropio(campo, f.sesion.extra);
  return {
    clave: `${PREFIJO_PROPIO}${campo.clave}`, titulo: campo.nombre, grupo: "Campos propios",
    valores: (f) => uno(texto(f)),
    ...(numerica ? { orden: (f: FilaTabla) => (texto(f) === "" ? "" : Number(texto(f))), numerica: true } : {}),
    ...(campo.tipo === "fecha" ? { fecha: true } : {}),
    ...(campo.tipo === "texto-largo" ? { texto: texto } : {}),
    ancho: campo.tipo === "texto-largo" ? 260 : 170,
  };
}

/** Pone las columnas propias de las llamadas al día con los campos de Ajustes. Devuelve una firma que cambia cuando
 *  cambian las columnas: sirve de dependencia a lo que se arma con ellas. */
let firmaPropias = "";
export function registrarCamposPropios(campos: readonly CampoPersonalizado[] | undefined): string {
  const deSesion = (campos ?? []).filter((c) => c.entidad === "sesion" && c.clave && c.nombre && !CLAVES_PELIGROSAS.has(c.clave));
  const firma = JSON.stringify(deSesion.map((c) => [c.clave, c.nombre, c.tipo, c.opciones ?? null]));
  if (firma === firmaPropias) return firma;
  for (let i = COLUMNAS.length - 1; i >= 0; i--) if (esColumnaPropia(COLUMNAS[i].clave)) COLUMNAS.splice(i, 1);
  for (const k of Object.keys(COLUMNA)) if (esColumnaPropia(k)) delete (COLUMNA as Record<string, unknown>)[k];
  for (const k of Object.keys(EDITOR)) if (esColumnaPropia(k)) delete (EDITOR as Record<string, unknown>)[k];
  PROPIAS.clear();
  for (const campo of deSesion) {
    const col = columnaDeCampo(campo);
    if (PROPIAS.has(col.clave)) continue;
    PROPIAS.set(col.clave, campo);
    COLUMNAS.push(col);
    (COLUMNA as Record<string, ColumnaTabla>)[col.clave] = col;
    (EDITOR as Record<string, EditorColumna>)[col.clave] = EDITOR_DE_TIPO[campo.tipo] ?? "texto";
  }
  firmaPropias = firma;
  return firma;
}

/** Las claves de las columnas propias de hoy. */
export const clavesPropias = (): ClaveColumna[] => [...PROPIAS.keys()] as ClaveColumna[];

/** Lo que dice la celda, para un CSV (lib/agendas-descarga.ts): lo cobrado como número, para sumarlo en la
    planilla (vacío sin venta); el resto, lo que dice la celda y, si está vacía, sus valores («Sin venta»). */
export function celdaParaCsv(c: ColumnaTabla, f: FilaTabla): string {
  if (c.clave === "cobrado") return f.cobrado === null ? "" : String(Math.round(f.cobrado * 100) / 100);
  return textoDeColumna(f, c) || c.valores(f).filter((v) => v !== VACIAS).join(", ");
}

/** ¿Es una columna de la tabla? Sólo las propias: `in` también dice que sí a «constructor», «toString» o
 *  «__proto__» (las hereda de Object.prototype), y esas claves llegan por la URL. */
export const esColumna = (k: string): k is ClaveColumna => Object.prototype.hasOwnProperty.call(COLUMNA, k);

export const VISIBLES_POR_DEFECTO: ClaveColumna[] = [
  "llamada", "nombre", "telefono", "email", "closer", "estadoPreCall", "estadoLlamada", "followUp", "qc", "objecion", "oferta", "cierre", "via", "momento", "fuente", "ad", "pais",
  "tecnologias", "ingles", "ingreso", "inversion", "calificada", "grabacion", "notas", "venta", "comprobante", "conciliado",
];

/* Columnas que se sumaron después a la vista de entrada. Quien ya tenía guardadas las suyas las
   recibe una sola vez (después de `despuesDe`) y, si la saca, no vuelve: lo pidió el equipo de
   closers el 19/10 (el teléfono y el mail a mano, sin buscarlos en la ficha). */
export const COLUMNAS_SUMADAS: { id: string; despuesDe: string; claves: ClaveColumna[] }[] = [
  { id: "contacto-1910", despuesDe: "nombre", claves: ["telefono", "email"] },
  /* Mariano (19/10): «un lugar para poner comentarios de la llamada». La columna ya existía pero había que sumarla. */
  { id: "notas-1910", despuesDe: "cierre", claves: ["notas"] },
  /* Santi (02/11): ver sólo lo de YouTube. La Vía dice «VSL»; la Fuente, de cuál de todos. */
  { id: "fuente-0211", despuesDe: "via", claves: ["fuente"] },
  /* Daniel (06/11): saber a quién de los no-show ya se recontactó. */
  { id: "followup-0611", despuesDe: "estadoLlamada", claves: ["followUp"] },
  /* Daniel (18/11): separar a los leads «pre» (antes de que empiece el webinar) de los del webinar como tal. */
  { id: "momento-1811", despuesDe: "via", claves: ["momento"] },
  /* QC de llamadas (07/12): la nota del análisis de la grabación, al lado de cómo terminó. */
  { id: "qc-0712", despuesDe: "followUp", claves: ["qc"] },
];

/* Las dos columnas que miran los cobros de la venta: sólo las ve quien puede leer los cobros. */
export const COLUMNAS_DE_COBROS: ClaveColumna[] = ["cobrado", "comprobante", "conciliado", "cargo", "chequeo"];

/* Las columnas de antes de que los estados fueran uno solo: quien tenía
   elegida «Resultado» ve en su lugar los dos estados de ahora (el «Estado»
   de antes, agendada / hecha / no vino, lo dice el Estado de Llamada). */
export const COLUMNAS_DE_ANTES: Record<string, ClaveColumna[]> = { resultado: ["estadoPreCall", "estadoLlamada"], estado: ["estadoLlamada"] };

/* Las columnas que guardan una opción del Airtable (Ajustes → crm.opciones). */
export const CAMPO_DE_OPCIONES: Partial<Record<ClaveColumna, CampoOpcionesCrm>> = {
  estadoPreCall: "estadoPreCall", estadoLlamada: "estadoLlamada", preCall: "preCall", followUp: "followUp",
};

/* ---------- Editar ----------
   Como en un Excel: se corrige en la celda. Lo que es de la llamada (el
   closer, sus dos estados, la objeción, la oferta, el cierre estimado, la
   grabación y las notas) se guarda en la llamada. Lo que es
   de la persona (el nombre, el mail, el teléfono, el país y lo que
   contestó al agendar) se guarda en la persona y cambia en todas sus
   llamadas. Lo que sale solo no se edita: cuándo es la llamada y cuándo
   agendó (Calendly), por dónde llegó y con qué ad (el link), si califica
   (una cuenta) y la venta (se carga en Ventas). */

export type EditorColumna = "texto" | "largo" | "fecha" | "fechahora" | "opciones" | "sugerencias" | "lista";

export const EDITOR: Partial<Record<ClaveColumna, EditorColumna>> = {
  nombre: "texto", email: "texto", telefono: "texto",
  closer: "opciones", estadoPreCall: "opciones", estadoLlamada: "opciones", preCall: "opciones", followUp: "opciones", objecion: "opciones", oferta: "opciones",
  /* La llamada se puede pasar a mano: si reagendaron por fuera de Calendly (Dante, 19/10: «reagendó para el lunes y quedó en el sábado»). */
  llamada: "fechahora", cierre: "fecha", grabacion: "texto", notas: "largo",
  pais: "sugerencias", edad: "texto", nacimiento: "fecha", ingles: "sugerencias", experiencia: "sugerencias", ingreso: "sugerencias", inversion: "sugerencias",
  tecnologias: "lista", formacion: "lista",
};

/* Por qué no se edita cada columna que sale sola. */
export const POR_QUE_NO: Partial<Record<ClaveColumna, string>> = {
  agendo: "Cuándo agendó, según Calendly.",
  qc: "El análisis de la grabación: tocá la nota para abrir el informe.",
  via: "Sale del link con el que agendó.",
  momento: "Sale de cuándo entró: «Pre-webinar» si el webinar que le toca todavía no empezó, «Del webinar» si ya pasó.",
  fuente: "Sale del link con el que agendó: YT, YouTube y la landing con medium YT son YouTube.",
  ad: "Sale del link del anuncio con el que llegó.",
  angulo: "Sale del nombre del anuncio.",
  campania: "Sale del link del anuncio con el que llegó.",
  calificada: "Se calcula sola: puede invertir 1000 USD o más, inglés conversacional y carrera. Cambia si corregís esos datos.",
  venta: "La venta se carga en Ventas o en el cierre del día.",
  comprobante: "Sale de los cobros de la venta: el comprobante se sube en el cobro (Ventas → Cobros o la ficha de la venta).",
  conciliado: "Sale de los cobros de la venta: se concilia con el pago de la pasarela en Conciliación.",
  producto: "Sale de la venta de la llamada.",
  cobrado: "Lo que entró de la venta de la llamada, menos lo que se devolvió. Se carga en Ventas → Cobros.",
  cargo: "Quién cargó los cobros de la venta, según la app. Los de la planilla y los de las pasarelas no tienen ese dato.",
  chequeo: "Sale del control cruzado de los cobros: el director o finanzas lo confirman en la ficha de la venta.",
};

const PERFIL_DE: Partial<Record<ClaveColumna, CampoPerfil | "pais">> = {
  pais: "pais", edad: "edad", nacimiento: "nacimiento", tecnologias: "tecnologias", ingles: "ingles", experiencia: "experiencia",
  formacion: "formacion", ingreso: "ingreso", inversion: "inversion",
};

/* La hora de una llamada se escribe y se lee en hora de Argentina (sin horario de verano: -03:00). */
const ZONA_NEGOCIO = "America/Argentina/Buenos_Aires";

/** «2026-10-19T18:00»: la hora de Argentina de una llamada, para el campo de fecha y hora. */
export function localDeLlamada(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "";
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_NEGOCIO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const v = (t: string) => partes.find((x) => x.type === t)?.value ?? "";
  return `${v("year")}-${v("month")}-${v("day")}T${v("hour") === "24" ? "00" : v("hour")}:${v("minute")}`;
}

/** Lo que escribió el campo de fecha y hora («2026-10-19T18:00», hora de Argentina) como instante; null si no es una fecha. */
export function isoDeLocal(texto: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(texto.trim());
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}:${m[3]}:00-03:00`);
  return Number.isNaN(+d) ? null : d.toISOString();
}

/** Lo que hay en la celda, como texto para editar. */
export function valorEditable(f: FilaTabla, clave: ClaveColumna): string {
  switch (clave) {
    /* El que alguien cargó: el automático y los avisos no son un valor. */
    case "estadoLlamada": return f.sesion.estadoLlamada ?? "";
    case "llamada": return localDeLlamada(f.llamada);
    case "tecnologias": return f.tecnologias.join(", ");
    case "formacion": return f.formacion.join(", ");
    case "grabacion": return f.grabacion;
    case "notas": return f.notas;
    default: {
      const propio = campoDeColumna(clave);
      if (propio) return textoDeCampoPropio(propio, f.sesion.extra);
      return String((f as unknown as Record<string, unknown>)[clave] ?? "");
    }
  }
}

/* Lo que hay que escribir para dejar una celda con un valor. */
export type Escritura =
  | { tipo: "llamada"; id: string; cambios: CambiosLlamada; detalle: string }
  /* El closer no es un dato más de la llamada: cambiarlo es pasarla a otro (lib/pasar-llamadas.ts). */
  | { tipo: "closer"; id: string; closer: string; detalle: string }
  | { tipo: "persona"; id: string; cambios: { nombre?: string; email?: string; telefono?: string }; detalle: string }
  | { tipo: "perfil"; id: string; campo: CampoPerfil | "pais"; valor: string; detalle: string };

/** Qué se guarda al dejar `valor` en esa celda; null si la columna no se
    edita o ya decía eso. Vaciar un dato de la persona que contestó en
    Calendly vuelve a lo que contestó. */
export function escrituraDe(
  f: FilaTabla, clave: ClaveColumna, valor: string,
  ctx: { ajustes: Ajustes; quien: string; cuando: string },
): Escritura | null {
  const editor = EDITOR[clave];
  if (!editor) return null;
  const titulo = COLUMNA[clave].titulo;
  const lista = editor === "lista";
  /* Las listas (tecnologías, formación) se escriben con comas y se guardan una por renglón. */
  const limpio = lista ? valor.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).join(", ") : valor.trim();
  if (limpio === valorEditable(f, clave).trim()) return null;
  const quien = f.nombre || "Sin nombre";
  const aMostrar = clave === "nacimiento" ? textoDeDia(limpio) : limpio;
  const detalle = limpio ? `${quien}: ${titulo} → ${aMostrar.length > 60 ? `${aMostrar.slice(0, 60)}…` : aMostrar}.` : `${quien}: se vació ${titulo}.`;
  const s = f.sesion;

  if (clave === "nombre" || clave === "email" || clave === "telefono") {
    /* Vacío no es un dato: no borra el nombre, el mail ni el teléfono. */
    return limpio ? { tipo: "persona", id: f.personaId, cambios: { [clave]: limpio }, detalle } : null;
  }
  const perfil = PERFIL_DE[clave];
  if (perfil) return { tipo: "perfil", id: f.personaId, campo: perfil, valor: lista ? limpio.split(", ").join("\n") : limpio, detalle };

  const llamada = (cambios: CambiosLlamada): Escritura => ({ tipo: "llamada", id: s.id, cambios, detalle });
  /* Un campo propio: se guarda en `extra` de la llamada, con el tipo que dice el campo (número, sí/no, fecha, opción). */
  const propio = campoDeColumna(clave);
  if (propio) {
    let valorNuevo: unknown;
    if (limpio) {
      if (propio.tipo === "numero" || propio.tipo === "moneda") {
        valorNuevo = Number(limpio.replace(",", "."));
        if (!Number.isFinite(valorNuevo)) return null;
      } else if (propio.tipo === "booleano") {
        if (limpio !== SI && limpio !== NO) return null;
        valorNuevo = limpio === SI;
      } else if (propio.tipo === "seleccion") {
        if (!(propio.opciones ?? []).includes(limpio)) return null;
        valorNuevo = limpio;
      } else if (propio.tipo === "fecha") {
        if (!ES_DIA_PROPIO.test(limpio)) return null;
        valorNuevo = limpio;
      } else valorNuevo = propio.tipo === "texto-largo" ? valor.trim() : limpio;
    }
    const resto = { ...(s.extra ?? {}) } as Record<string, unknown>;
    delete resto[propio.clave];
    return llamada({ extra: (valorNuevo === undefined ? resto : { ...resto, [propio.clave]: valorNuevo }) as CambiosLlamada["extra"] });
  }
  switch (clave) {
    case "closer": return limpio ? { tipo: "closer", id: s.id, closer: limpio, detalle } : null;
    /* Pasar la llamada a otro día u hora. Calendly manda el día de cada agenda cada vez que la trae: lo cambiado a mano queda marcado
       en `extra.inicioManual` (con el día y la hora que tenía) y el servidor lo respeta (lib/calendly-sync.ts). Volver al horario
       de Calendly saca la marca. */
    case "llamada": {
      const iso = isoDeLocal(limpio);
      if (!iso || iso === s.inicia) return null;
      const original = (s.extra?.inicioManual as { antes?: string } | undefined)?.antes ?? s.inicia;
      const { inicioManual: _marca, ...resto } = (s.extra ?? {}) as Record<string, unknown>;
      const extra = iso === original ? resto : { ...resto, inicioManual: { antes: original, por: ctx.quien, en: ctx.cuando } };
      return { tipo: "llamada", id: s.id, cambios: { inicia: iso, extra: extra as CambiosLlamada["extra"] },
        detalle: `${quien}: la llamada se pasó del ${localDeLlamada(s.inicia).replace("T", " ")} al ${limpio.replace("T", " ")}.` };
    }
    /* Una opción del Airtable, o vacío. El Estado de Llamada además deja
       la agenda como hecha, que no vino o cancelada (lo hace el store). */
    case "estadoLlamada": case "estadoPreCall": case "preCall": case "followUp":
      return !limpio || opcionesDe(ctx.ajustes, clave).some((o) => o.nombre === limpio) ? llamada({ [clave]: limpio }) : null;
    case "objecion": return llamada({ objecion: limpio || undefined });
    case "oferta": return llamada({ hizoOferta: limpio === "Sí" ? true : limpio === "No" ? false : undefined });
    case "cierre": return llamada({ cierreEstimado: /^\d{4}-\d{2}-\d{2}$/.test(limpio) ? limpio : undefined });
    case "grabacion": return llamada({ grabacion: limpio });
    case "notas": return llamada({ notas: valor.trim() });
    default: return null;
  }
}

/* ---------- El perfil, para la ficha ----------
   Lo que se sabe de la persona, cada dato una sola vez: el de su llamada
   más nueva que lo tenga y, si nunca agendó, lo que hay en su contacto. */

export interface DatoPerfil { clave: ClaveColumna; campo: CampoPerfil | "pais"; titulo: string; valor: string; corregido: boolean }

const COLUMNAS_PERFIL: ClaveColumna[] = ["pais", "edad", "nacimiento", "tecnologias", "ingles", "experiencia", "formacion", "ingreso", "inversion"];
const NIVEL_INGLES: Record<string, string> = { ninguno: "Ninguno", basico: "Básico", intermedio: "Intermedio", conversacional: "Conversacional", nativo: "Nativo" };

/** Las llamadas de una persona, de la más nueva a la más vieja. */
export function filasDePersona(filas: FilaTabla[], sesionIds: Iterable<string>): FilaTabla[] {
  const ids = new Set(sesionIds);
  return filas.filter((f) => ids.has(f.id)).sort((a, b) => b.llamada.localeCompare(a.llamada));
}

/** `filas`: las llamadas de la persona, de la más nueva a la más vieja. */
export function perfilDe(filas: FilaTabla[], c?: Contacto | null, l?: Lead | null): DatoPerfil[] {
  const corregido = filas[0]?.corregido ?? corregidoDe(c, l) ?? {};
  const anios = c?.aniosExperiencia ?? l?.aniosExperiencia;
  const deLaPersona: Partial<Record<ClaveColumna, string>> = {
    pais: c?.pais ?? l?.pais ?? "",
    tecnologias: partir(c?.tecnologias).join(", "),
    ingles: NIVEL_INGLES[c?.inglesNivel ?? l?.inglesNivel ?? ""] ?? "",
    experiencia: anios === undefined || anios === null ? "" : `${anios} ${anios === 1 ? "año" : "años"}`,
    formacion: partir(c?.formacion).join(", "),
    ingreso: c?.sueldoUsd ?? "",
  };
  return COLUMNAS_PERFIL.map((clave) => {
    const campo = PERFIL_DE[clave]!;
    const propio = campo === "pais" ? undefined : corregido[campo];
    const deLlamada = filas.map((f) => valorEditable(f, clave)).find((v) => v) ?? "";
    return {
      clave, campo, titulo: COLUMNA[clave].titulo, corregido: Boolean(propio),
      valor: deLlamada || (propio ? partir(propio).join(", ") : "") || deLaPersona[clave] || "",
    };
  });
}

/** Un valor escrito en una celda, como se guarda: las listas (tecnologías,
    formación), una por renglón. */
export function valorParaGuardar(clave: ClaveColumna, valor: string): string {
  return EDITOR[clave] === "lista" ? valor.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).join("\n") : valor.trim();
}

/* ---------- Filtrar ----------
   Como en Excel, en la misma columna: en su lista se destilda lo que no
   se quiere ver ("sin") o, con un clic, se deja sólo un valor ("solo").
   Y lo que en Excel son los «filtros de texto» y «de fecha»: que el texto
   contenga (o no) algo, y un desde / hasta en las columnas de fecha. Todo
   va en el link:
     ?solo-pais=Argentina|México   ?sin-estadoLlamada=Por venir
     ?con-notas=cuotas   ?nocon-ad=copia   ?desde-agendo=2026-09-01 */

export interface FiltroColumna {
  modo: "solo" | "sin";
  valores: string[];
  contiene?: string;
  noContiene?: string;
  /* aaaa-mm-dd, en las columnas de fecha. */
  desde?: string;
  hasta?: string;
}
export type FiltrosTabla = Partial<Record<ClaveColumna, FiltroColumna>>;

/** Si el filtro de una columna recorta algo. */
export const hayFiltro = (fc?: FiltroColumna | null): fc is FiltroColumna =>
  Boolean(fc && (fc.valores.length || fc.contiene || fc.noContiene || fc.desde || fc.hasta));

/** Si un valor se ve con la lista de su columna. */
export const seVe = (valor: string, fc?: FiltroColumna) =>
  !fc || !fc.valores.length || (fc.modo === "solo" ? fc.valores.includes(valor) : !fc.valores.includes(valor));

/** Lo que dice la celda, para «contiene». */
export const textoDeColumna = (f: FilaTabla, col: ColumnaTabla) =>
  col.texto ? col.texto(f) : col.valores(f).filter((v) => v !== VACIAS).join(", ");

const ES_DIA = /^\d{4}-\d{2}-\d{2}$/;

export function pasaFiltros(f: FilaTabla, filtros: FiltrosTabla, salvo?: ClaveColumna): boolean {
  for (const [k, fc] of Object.entries(filtros) as [ClaveColumna, FiltroColumna][]) {
    if (k === salvo || !hayFiltro(fc)) continue;
    const col = COLUMNA[k];
    if (!col) continue;
    const valores = col.valores(f);
    /* Una fila con varios valores (lenguajes) se ve si alguno se ve. */
    if (!valores.some((v) => seVe(v, fc))) return false;
    if (fc.contiene || fc.noContiene) {
      const t = sinTildes(textoDeColumna(f, col));
      if (fc.contiene && !t.includes(sinTildes(fc.contiene))) return false;
      if (fc.noContiene && t.includes(sinTildes(fc.noContiene))) return false;
    }
    if (fc.desde || fc.hasta) {
      /* Sin fecha no entra en ningún período. */
      const d = valores[0];
      if (!ES_DIA.test(d) || (fc.desde && d < fc.desde) || (fc.hasta && d > fc.hasta)) return false;
    }
  }
  return true;
}

const SEP = "|";

/* Los valores de un filtro van en un solo parámetro, separados por «|». Un valor que lleva «|» (los nombres de los
   anuncios de Meta, «Prospecting | LAL 1% | USA») o «\» se escapa con «\»: sin eso, al elegirlo en el menú el link
   volvía con el valor partido en pedazos que no coinciden con nada. Los links de antes, sin escapes, se leen igual. */
export const unirValores = (valores: readonly string[]): string => valores.map((v) => v.replace(/\\/g, "\\\\").replace(/\|/g, "\\|")).join(SEP);
export function partirValores(texto: string): string[] {
  const out: string[] = [];
  let actual = "";
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c === "\\" && (texto[i + 1] === "|" || texto[i + 1] === "\\")) { actual += texto[++i]; continue; }
    if (c === SEP) { out.push(actual); actual = ""; continue; }
    actual += c;
  }
  out.push(actual);
  return out.filter(Boolean);
}
export const PREFIJOS_FILTRO = ["solo-", "sin-", "con-", "nocon-", "desde-", "hasta-"] as const;

/** Los filtros de la URL. */
export function filtrosDeURL(params: URLSearchParams): FiltrosTabla {
  const out: FiltrosTabla = {};
  const de = (clave: ClaveColumna) => (out[clave] ??= { modo: "solo", valores: [] });
  for (const [k, v] of params.entries()) {
    const m = /^(solo|sin|con|nocon|desde|hasta)-(.+)$/.exec(k);
    if (!m || !esColumna(m[2]) || !v) continue;
    const clave = m[2] as ClaveColumna;
    if (m[1] === "solo" || m[1] === "sin") {
      const valores = partirValores(v);
      if (valores.length) Object.assign(de(clave), { modo: m[1], valores });
    } else if (m[1] === "con") de(clave).contiene = v;
    else if (m[1] === "nocon") de(clave).noContiene = v;
    else if (ES_DIA.test(v) && COLUMNA[clave].fecha) de(clave)[m[1] as "desde" | "hasta"] = v;
  }
  for (const k of Object.keys(out) as ClaveColumna[]) if (!hayFiltro(out[k])) delete out[k];
  return out;
}

/** Lo que hay que escribir en la URL para dejar una columna con este filtro. */
export function filtroAURL(clave: ClaveColumna, fc: FiltroColumna | null): Record<string, string | null> {
  return {
    [`solo-${clave}`]: fc?.modo === "solo" && fc.valores.length ? unirValores(fc.valores) : null,
    [`sin-${clave}`]: fc?.modo === "sin" && fc.valores.length ? unirValores(fc.valores) : null,
    [`con-${clave}`]: fc?.contiene?.trim() || null,
    [`nocon-${clave}`]: fc?.noContiene?.trim() || null,
    [`desde-${clave}`]: fc?.desde || null,
    [`hasta-${clave}`]: fc?.hasta || null,
  };
}

/** Lo que recorta un filtro, en palabras, para su pastilla. */
export function textoDeFiltro(fc: FiltroColumna, valor: (v: string) => string = (v) => v): string {
  const partes: string[] = [];
  if (fc.valores.length) partes.push(`${fc.modo === "sin" ? "sin " : ""}${fc.valores.map(valor).join(", ")}`);
  if (fc.contiene) partes.push(`contiene «${fc.contiene}»`);
  if (fc.noContiene) partes.push(`no contiene «${fc.noContiene}»`);
  if (fc.desde && fc.hasta) partes.push(`del ${valor(fc.desde)} al ${valor(fc.hasta)}`);
  else if (fc.desde) partes.push(`desde el ${valor(fc.desde)}`);
  else if (fc.hasta) partes.push(`hasta el ${valor(fc.hasta)}`);
  return partes.join(" · ");
}

export function coincideBusqueda(f: FilaTabla, q: string): boolean {
  const t = sinTildes(q.trim());
  if (!t) return true;
  return [f.nombre, f.email, f.telefono, f.closer, f.notas].some((x) => sinTildes(x ?? "").includes(t));
}

/** Las llamadas que se ven: las del período y las que coinciden con lo que se busca. Buscar a alguien es mirar TODO el historial: con algo
 *  escrito en el buscador el período no recorta (Mariano, 26/10: el período recordado del día anterior no le dejaba encontrar a Jacob).
 *  Si nadie coincide tal cual, los más parecidos (Mariano, 30/11: «solomon» y en la base es Salomon): `buscarLlamadas` dice cuál fue. */
export function llamadasQueSeVen(todas: readonly FilaTabla[], rango: { desde: string; hasta: string }, q: string): FilaTabla[] {
  return buscarLlamadas(todas, rango, q).filas;
}

export function buscarLlamadas(todas: readonly FilaTabla[], rango: { desde: string; hasta: string }, q: string): Busqueda<FilaTabla> {
  if (!q.trim()) return { filas: todas.filter((f) => f.dia >= rango.desde && f.dia <= rango.hasta), parecidos: false };
  const exactas = todas.filter((f) => coincideBusqueda(f, q));
  if (exactas.length) return { filas: exactas, parecidos: false };
  return buscarPersonas(todas, q, (f) => [f.nombre, f.email, f.telefono, f.closer, f.notas], (f) => [f.nombre, f.email]);
}

/** Los valores de una columna para su filtro, con cuántas filas tiene cada
 *  uno según los DEMÁS filtros (como en Excel: lo que ya está filtrado en
 *  otra columna no aparece). `orden`: el de los valores, si no es el
 *  alfabético (las opciones de un estado van como en el Airtable). */
export function opcionesDeColumna(filas: FilaTabla[], filtros: FiltrosTabla, clave: ClaveColumna, orden?: string[]): { valor: string; cuenta: number }[] {
  const col = COLUMNA[clave];
  const cuenta = new Map<string, number>();
  for (const f of filas) {
    if (!pasaFiltros(f, filtros, clave)) continue;
    for (const v of new Set(col.valores(f))) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
  }
  /* Lo elegido sigue en la lista aunque no quede ninguna fila con eso. */
  for (const v of filtros[clave]?.valores ?? []) if (!cuenta.has(v)) cuenta.set(v, 0);
  return [...cuenta.entries()]
    .map(([valor, n]) => ({ valor, cuenta: n }))
    .sort((a, b) => {
      if (a.valor === VACIAS) return 1;
      if (b.valor === VACIAS) return -1;
      if (orden) {
        const ia = orden.indexOf(a.valor), ib = orden.indexOf(b.valor);
        if (ia !== ib) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      }
      /* Las fechas, de la más nueva a la más vieja. */
      if (col.fecha) return b.valor.localeCompare(a.valor);
      return a.valor.localeCompare(b.valor, "es", { numeric: true });
    });
}

/* ---------- Ordenar ----------
   Por una columna, desde su título. Y por más de una (el closer y, dentro
   de cada uno, la fecha): «después por ésta» suma un criterio. En el link
   van en orden, con un guión para "de mayor a menor":
     ?orden=closer,-llamada */

export interface OrdenColumna { clave: ClaveColumna; desc: boolean }

export const ORDEN_POR_DEFECTO: OrdenColumna[] = [{ clave: "llamada", desc: true }];
export const MAX_ORDENES = 3;

export function ordenesDeURL(valor: string | null | undefined): OrdenColumna[] {
  const out: OrdenColumna[] = [];
  for (const x of (valor ?? "").split(",")) {
    const desc = x.startsWith("-");
    const clave = (desc ? x.slice(1) : x) as ClaveColumna;
    if (esColumna(clave) && !out.some((o) => o.clave === clave)) out.push({ clave, desc });
  }
  return out.length ? out.slice(0, MAX_ORDENES) : ORDEN_POR_DEFECTO;
}

const enTexto = (os: OrdenColumna[]) => os.map((o) => `${o.desc ? "-" : ""}${o.clave}`).join(",");

/** null si es el orden de siempre: no se escribe en el link. */
export function ordenesAURL(os: OrdenColumna[]): string | null {
  const t = enTexto(os);
  return !t || t === enTexto(ORDEN_POR_DEFECTO) ? null : t;
}

/** `ordenValores`: el orden propio de los valores de una columna (las
    opciones de un estado, como en el Airtable). Lo vacío va siempre al
    final, se ordene para donde se ordene. */
export function ordenarFilas(
  filas: FilaTabla[], ordenes: OrdenColumna[], ordenValores: Partial<Record<ClaveColumna, string[]>> = {},
): FilaTabla[] {
  const criterios = ordenes.map((o) => {
    const col = COLUMNA[o.clave];
    const lista = ordenValores[o.clave];
    const valor = (f: FilaTabla): string | number => {
      if (lista) {
        const v = col.valores(f)[0];
        const i = lista.indexOf(v);
        return v === VACIAS ? "" : i >= 0 ? i : lista.length + (v === SIN_CARGAR ? 0 : 1);
      }
      const v = col.orden ? col.orden(f) : col.valores(f)[0];
      return v === VACIAS ? "" : v;
    };
    return { valor, signo: o.desc ? -1 : 1 };
  });
  if (!criterios.length) return filas;
  /* Los valores se calculan una vez por fila, no en cada comparación. */
  const claves = new Map(filas.map((f) => [f, criterios.map((c) => c.valor(f))]));
  return [...filas].sort((a, b) => {
    const va = claves.get(a)!, vb = claves.get(b)!;
    for (let i = 0; i < criterios.length; i++) {
      const x = va[i], y = vb[i];
      if (x === y) continue;
      if (x === "") return 1;
      if (y === "") return -1;
      const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "es", { numeric: true });
      if (cmp !== 0) return cmp * criterios[i].signo;
    }
    return 0;
  });
}

/* ---------- El informe: cuánto se cierra y por qué no ----------
   Con cierre, sin cierre y no se presentó salen del Estado de Llamada de
   cada una (lib/estados.ts: desenlaceDe). */

export interface NumerosResumen {
  llamadas: number;
  /* Las que ya pasaron y no se cancelaron. */
  pasaron: number;
  presentaron: number;
  cierres: number;
  sinCierre: number;
  noVino: number;
  sinCargar: number;
  /* Cierres sobre los que se presentaron. */
  pctCierre: number | null;
  objeciones: { objecion: string; n: number }[];
}

const SE_PRESENTO = new Set<string>([CON_CIERRE, SIN_CIERRE]);
const CON_DESENLACE = new Set<string>([CON_CIERRE, SIN_CIERRE, NO_SE_PRESENTO]);

export function resumenDe(filas: FilaTabla[]): NumerosResumen {
  const r: NumerosResumen = { llamadas: filas.length, pasaron: 0, presentaron: 0, cierres: 0, sinCierre: 0, noVino: 0, sinCargar: 0, pctCierre: null, objeciones: [] };
  const obj = new Map<string, number>();
  for (const f of filas) {
    /* Pasó si ya empezó o si ya tiene un desenlace cargado (una futura con «Reagendar» no pasó). */
    if ((f.pasada || CON_DESENLACE.has(f.resultado)) && f.resultado !== CANCELADA && f.resultado !== POR_VENIR) r.pasaron++;
    if (SE_PRESENTO.has(f.resultado)) r.presentaron++;
    if (f.resultado === CON_CIERRE) r.cierres++;
    if (f.resultado === SIN_CIERRE) {
      r.sinCierre++;
      obj.set(f.objecion || "Sin objeción cargada", (obj.get(f.objecion || "Sin objeción cargada") ?? 0) + 1);
    }
    if (f.resultado === NO_SE_PRESENTO) r.noVino++;
    if (f.sinCargar) r.sinCargar++;
  }
  r.pctCierre = r.presentaron > 0 ? (r.cierres / r.presentaron) * 100 : null;
  r.objeciones = [...obj.entries()].map(([objecion, n]) => ({ objecion, n })).sort((a, b) => b.n - a.n || a.objecion.localeCompare(b.objecion));
  return r;
}

export interface FilaDimension extends NumerosResumen { valor: string }

/** Los mismos números abiertos por una columna: por país, por tecnología,
 *  por ad… Una fila con varios lenguajes cuenta en cada uno. */
export function porDimension(filas: FilaTabla[], clave: ClaveColumna): FilaDimension[] {
  const col = COLUMNA[clave];
  const grupos = new Map<string, FilaTabla[]>();
  for (const f of filas) {
    for (const v of new Set(col.valores(f))) {
      const grupo = grupos.get(v);
      if (grupo) grupo.push(f); else grupos.set(v, [f]);
    }
  }
  return [...grupos.entries()]
    .map(([valor, fs]) => ({ valor, ...resumenDe(fs) }))
    .sort((a, b) => (a.valor === VACIAS ? 1 : b.valor === VACIAS ? -1 : b.presentaron - a.presentaron || b.llamadas - a.llamadas));
}

/* Las columnas que tienen sentido para abrir el análisis. */
export const DIMENSIONES: ClaveColumna[] = ["objecion", "estadoLlamada", "estadoPreCall", "pais", "edad", "tecnologias", "ingreso", "inversion", "ingles", "experiencia", "angulo", "ad", "via", "closer", "calificada"];
