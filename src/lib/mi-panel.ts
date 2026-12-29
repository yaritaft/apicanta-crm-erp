import type { Alumno, Cuota, EstadoApp, MiembroEquipo, Pago, Sesion, Venta } from "./types";
import { esLlamadaDeVenta } from "./llamadas-de-venta";
import { rangoDeFechas, type RangoMes } from "./metricas";
import { comisionesDelMes, comisionSetterDePago, closerDeCuota, pagosDelMes, ventasDelMes, type ComisionVenta } from "./finanzas";
import { cuotasPorCobrarDe, type CuotaPendiente } from "./cuotas-closer";
import { filasTabla, type FilaTabla } from "./crm-tabla";
import { esDelCloser } from "./eod";
import { resellsDelCloser, resellsParaResumen } from "./llamadas-del-cierre";
import { resumenDelDia, type ResumenDelDia } from "./cuenta-closer";
import { hoyDeNegocio, strikesDe, type StrikesDeCloser } from "./cierre-del-dia";
import { controlDeCobro, conciliacionDe, type ControlDeCobro, type EstadoConciliacion } from "./control-cobros";
import { esIncobrable } from "./cuota-incobrable";
import { CANCELADA, CON_CIERRE, NO_SE_PRESENTO, REPROGRAMO, SIN_CIERRE, HECHA } from "./estados";
import { diaDeNegocio } from "./dia-negocio";
import { normalizarUtm, origenDe } from "./utms";
import { haceCuanto, pedidosDeCloser, type PedidoDeVenta } from "./pedidos-de-venta";
import { rechazoDeCobro } from "./rechazos-de-cobro";
import { medioDeMovimiento } from "./conciliacion";
import { filasResells, resellAbierto, type FilaResell } from "./clientes-cs";
import { esDelMentor, esSesionUnoAUno } from "./bonos";
import { AVISAR_DESDE, faltaMonedaLocal } from "./moneda-local";
import { cubiertoPorCuota } from "./vuelve-a-pagar";

/* ==================================================================
   «Mi panel» (reunión del 15/10, armado sobre el Mi Panel de Blue OS): lo
   de una persona del equipo en una pantalla. El closer ve sus comisiones,
   lo que tiene por cobrar, cómo le va (agendas, show ups, ventas, cierre),
   sus llamadas de hoy y lo que le pide acción; el setter, las agendas que
   le cargaron y en qué terminaron.

   Todo sale de lo que la app ya tiene cargado: la base le entrega a cada
   cuenta sólo lo suyo, así que a un closer le calcula lo suyo y a un dueño
   que lo mira «como» ese closer, lo mismo (acá se filtra por la persona,
   no por la cuenta). No guarda nada.

   Los números reusan las cuentas de la app (Finanzas, cierre del día,
   control de cobros): este archivo ordena, no inventa otra fórmula.
   ================================================================== */

export type VistaDePanel = "closer" | "setter" | "director" | "servicio" | "otro";

/** Quien lleva el servicio (Customer Success, Lili): lo dice su puesto en Equipo, porque su rol —el de las ventas— es «otro». */
export const esDeServicio = (m: Partial<Pick<MiembroEquipo, "puesto">>) => /customer success|servicio|csm/i.test(m.puesto ?? "");

/** Qué secciones le corresponden a alguien según su rol en el equipo (y, para el servicio, su puesto). */
export function vistaDePanel(m: Pick<MiembroEquipo, "rol"> & Partial<Pick<MiembroEquipo, "puesto">>): VistaDePanel {
  if (m.rol === "closer") return "closer";
  if (m.rol === "setter") return "setter";
  if (m.rol === "director") return "director";
  if (esDeServicio(m)) return "servicio";
  return "otro";
}

/** Quién puede tener un panel: los que venden o comisionan, quien lleva el servicio y el socio (ve lo que le corresponde del mes: components/mi-panel/PanelSocio). */
export const conPanel = (m: Pick<MiembroEquipo, "rol" | "activo"> & Partial<Pick<MiembroEquipo, "puesto">>) =>
  m.activo && (["closer", "setter", "director", "socio"].includes(m.rol) || esDeServicio(m));

export interface CobroCargado {
  pago: Pago;
  cuota?: Cuota;
  venta?: Venta;
  control: ControlDeCobro;
  conciliacion: EstadoConciliacion;
}

export interface ResumenControl { total: number; chequeados: number; pendientes: number; rechazados: number }

export interface AgendaDeSetter {
  sesion: Sesion;
  /* Por qué es suya: entró por su link, o la marcó él desde Mi panel (o las dos). */
  porLink: boolean;
  marcada: boolean;
  /* La llamada tal como la ve el CRM (estado, cómo terminó). */
  fila?: FilaTabla;
  /* Si esa persona terminó comprando, la venta. */
  venta?: Venta;
}

/* ---------- Sobre la mesa: lo que queda por cobrar, en dos cifras ---------- */

export interface MesaDeCobro {
  /* Lo que vence este mes y falta cobrar, y el avance de esas cuotas. */
  mesPendiente: number;
  mesProyectado: number;
  mesCobrado: number;
  mesPct: number | null;
  /* Lo que venció antes de este mes y sigue sin cobrarse; y de eso, lo que pasó los 90 días. */
  atrasado: number;
  enRiesgo: number;
  /* Lo que vence más adelante y las que se dieron por incobrables. */
  futuro: number;
  sinFecha: number;
  incobrable: number;
}

/* ---------- Cómo le va: los tiles ---------- */

export interface Rendimiento {
  /* Las llamadas del rango, sin las canceladas ni las que reprogramaron. */
  agendas: number;
  /* De esas, las que ya pasaron. */
  pasaron: number;
  showUps: number;
  noShows: number;
  ofertas: number;
  ventas: number;
  facturado: number;
  cobrado: number;
  /* Sin base (nada que dividir) = null: no se muestra «0%», que se leería como «no cerraste nada». */
  pctCierre: number | null;
  pctShowUp: number | null;
  pctOferta: number | null;
  ticket: number | null;
}

export interface Aviso {
  clave: string;
  tono: "danger" | "warning";
  texto: string;
  /* El nombre en negrita dentro del texto, para que se lea de un vistazo. */
  resaltado?: string;
  accion?: { texto: string; ir: "cerrar-el-dia" | "ficha" | "cargar-venta" | "resells"; id?: string };
}

export interface MiPanel {
  miembro: MiembroEquipo;
  vista: VistaDePanel;
  rango: RangoMes;
  /* ---- closer y director ---- */
  cobradoRango: number;
  comisionCloser: number;
  descuentoCierre: number;
  /* Lo que no se le paga porque el comprobante de esos cobros está rechazado: vuelve cuando lo corrija. */
  porRechazo: number;
  comisionDirector: number;
  comisionSetter: number;
  /* Venta por venta, lo que le toca en el rango. */
  comisiones: ComisionVenta[];
  ventasDelRango: Venta[];
  porCobrar: CuotaPendiente[];
  porCobrarTotal: number;
  mesa: MesaDeCobro;
  rendimiento: Rendimiento;
  /* ---- llamadas ---- */
  /* Todas las suyas del rango, con su estado. */
  llamadas: FilaTabla[];
  /* Las de hoy, por hora. */
  llamadasDeHoy: FilaTabla[];
  /* Las de resell y testimonio de hoy. */
  resellsDeHoy: FilaResell[];
  porVenirHoy: number;
  dia: ResumenDelDia;
  strikes: StrikesDeCloser;
  avisos: Aviso[];
  /* Los cobros de pasarela cuya venta Finanzas le pidió cargar (lib/pedidos-de-venta.ts): el más viejo primero. */
  pedidos: PedidoDeVenta[];
  /* Cuántos avisos hay de verdad (la lista muestra los primeros de cada tipo). */
  totalAvisos: number;
  /* Las llamadas de resell y de testimonio que le toca cerrar (llamadasParaCerrar). */
  llamadasParaCerrar: FilaResell[];
  /* ---- los cobros que cargó ---- */
  cobros: CobroCargado[];
  controlDeCobros: ResumenControl;
  /* ---- setter ---- */
  agendasDeSetter: AgendaDeSetter[];
  ventasDeSetter: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct1 = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

/** Los cobros que tocaron a esta persona, del último mes y medio. */
const DIAS_DE_COBROS = 45;
const DIA = 86400000;

/** El rango del panel (días «aaaa-mm-dd») como lo piden las cuentas de Finanzas. */
export const rangoDelPanel = (desde: string, hasta: string, etiqueta: string): RangoMes => rangoDeFechas(desde, hasta, etiqueta);

/** La mesa de cobro de un closer (o de todo el equipo, sin closer): se lee siempre contra HOY (no sigue el rango), porque «lo que
 *  vence este mes» y «lo vencido de antes» son del día en que se mira. */
export function mesaDe(e: Pick<EstadoApp, "cuotas" | "ventas" | "pagos"> & Partial<Pick<EstadoApp, "devoluciones">>, closerId: string | null, hoy: string): MesaDeCobro {
  const ventas = new Map(e.ventas.map((v) => [v.id, v] as const));
  const pagado = cubiertoPorCuota(e.pagos, e.devoluciones);
  const mes = hoy.slice(0, 7);
  const hace90 = diaDeNegocio(new Date(Date.parse(`${hoy}T12:00:00Z`) - 90 * DIA).toISOString());
  const m: MesaDeCobro = { mesPendiente: 0, mesProyectado: 0, mesCobrado: 0, mesPct: null, atrasado: 0, enRiesgo: 0, futuro: 0, sinFecha: 0, incobrable: 0 };
  for (const c of e.cuotas) {
    const v = ventas.get(c.ventaId);
    if (!v || v.estado === "cancelada" || (closerId && closerDeCuota(v, c) !== closerId)) continue;
    if (esIncobrable(c)) { m.incobrable += c.monto - (pagado.get(c.id) ?? 0); continue; }
    if (c.estado === "cancelada") continue;
    const cobrado = Math.min(c.monto, pagado.get(c.id) ?? 0);
    const falta = c.monto - cobrado;
    const dia = c.vence ? diaDeNegocio(c.vence) : "";
    if (dia.slice(0, 7) === mes) {
      m.mesProyectado += c.monto;
      m.mesCobrado += cobrado;
      if (falta > 0.01) m.mesPendiente += falta;
      continue;
    }
    if (falta <= 0.01) continue;
    if (!dia) m.sinFecha += falta;
    else if (dia < mes) {
      m.atrasado += falta;
      if (dia < hace90) m.enRiesgo += falta;
    } else m.futuro += falta;
  }
  for (const k of ["mesPendiente", "mesProyectado", "mesCobrado", "atrasado", "enRiesgo", "futuro", "sinFecha", "incobrable"] as const) m[k] = r2(m[k]);
  m.mesPct = pct1(m.mesCobrado, m.mesProyectado);
  return m;
}

/** Cómo le va a un closer en el rango: sus llamadas y sus ventas. */
export function rendimientoDe(filas: FilaTabla[], ventas: Venta[], cobrado: number): Rendimiento {
  const validas = filas.filter((f) => f.resultado !== CANCELADA && f.resultado !== REPROGRAMO);
  const pasaron = validas.filter((f) => f.pasada);
  const showUps = validas.filter((f) => f.resultado === CON_CIERRE || f.resultado === SIN_CIERRE || f.resultado === HECHA).length;
  const noShows = validas.filter((f) => f.resultado === NO_SE_PRESENTO).length;
  const ofertas = validas.filter((f) => f.oferta === "Sí").length;
  const facturado = r2(ventas.reduce((a, v) => a + v.precioAcordado, 0));
  return {
    agendas: validas.length, pasaron: pasaron.length, showUps, noShows, ofertas, ventas: ventas.length, facturado, cobrado: r2(cobrado),
    pctCierre: pct1(ventas.length, showUps),
    pctShowUp: pct1(showUps, pasaron.length),
    pctOferta: pct1(ofertas, showUps),
    ticket: ventas.length > 0 ? r2(facturado / ventas.length) : null,
  };
}

export function miPanelDe(e: EstadoApp, m: MiembroEquipo, rango: RangoMes, ahora = Date.now()): MiPanel {
  const vista = vistaDePanel(m);
  const hoy = hoyDeNegocio(ahora);
  const desdeDia = diaDeNegocio(rango.desde.toISOString());
  const hastaDia = diaDeNegocio(rango.hasta.toISOString());

  /* Comisiones del rango. */
  const delRango = comisionesDelMes(e, rango);
  const comisiones = delRango.filter((c) => c.closerId === m.id || (c.directorId === m.id && c.comisionDirector !== 0));
  const suyas = delRango.filter((c) => c.closerId === m.id);
  const comisionCloser = r2(suyas.reduce((a, c) => a + c.comisionCloser, 0));
  const descuentoCierre = r2(suyas.reduce((a, c) => a + (c.descuentoCierre ?? 0), 0));
  /* Lo que no cobra porque el comprobante está rechazado (se paga cuando lo corrija). */
  const porRechazo = r2(suyas.reduce((a, c) => a + (c.porRechazo?.comision ?? 0), 0));
  const comisionDirector = r2(delRango.filter((c) => c.directorId === m.id).reduce((a, c) => a + c.comisionDirector, 0));
  const cobradoRango = r2(suyas.reduce((a, c) => a + c.cobradoEnMes, 0));

  /* Setter: lo que le toca de las ventas que le cargaron. */
  const cuotaPorId = new Map(e.cuotas.map((c) => [c.id, c] as const));
  const ventaPorId = new Map(e.ventas.map((v) => [v.id, v] as const));
  let comisionSetter = 0;
  for (const p of pagosDelMes(e, rango)) {
    const v = ventaPorId.get(cuotaPorId.get(p.cuotaId)?.ventaId ?? "");
    if (v?.setterId === m.id) comisionSetter += comisionSetterDePago(e, v, p);
  }

  const ventasDelRango = ventasDelMes(e, rango).filter((v) => v.closerId === m.id && v.estado !== "cancelada");

  /* Lo que le queda por cobrar. */
  const porCobrar = cuotasPorCobrarDe(e, m.id);
  const porCobrarTotal = r2(porCobrar.reduce((a, x) => a + x.falta, 0));
  const mesa = mesaDe(e, m.id, hoy);

  /* Sus llamadas. */
  const todas = filasTabla(e, ahora).filter((f) => esDelCloser(f.sesion, m.nombre, e.equipo) && esLlamadaDeVenta(f.sesion));
  const llamadas = todas.filter((f) => f.dia >= desdeDia && f.dia <= hastaDia).sort((a, b) => a.llamada.localeCompare(b.llamada));
  const llamadasDeHoy = todas.filter((f) => f.dia === hoy).sort((a, b) => a.llamada.localeCompare(b.llamada));
  /* Las de resell y testimonio que tomó son llamadas del día como las demás (Dante, 23/12; lib/llamadas-del-cierre.ts). */
  const resells = filasResells(e);
  const resellsDeHoy = resellsDelCloser(resells, m.nombre, e.equipo).filter((f) => f.dia === hoy).sort((a, b) => a.resell.fechaHora.localeCompare(b.resell.fechaHora));
  const porVenirHoy = llamadasDeHoy.filter((f) => f.resultado !== CANCELADA && new Date(f.llamada).getTime() > ahora).length
    + resellsDeHoy.filter((f) => !f.resell.cancelada && Date.parse(f.resell.fechaHora) > ahora).length;
  const dia = resumenDelDia(todas, hoy, resellsParaResumen(resells, m.nombre, e.equipo, hoy, ahora));
  const strikes = strikesDe(e, m.nombre, hoy);
  const rendimiento = rendimientoDe(llamadas, ventasDelRango, cobradoRango);

  /* Los cobros de sus ventas (o los que cargó él), para ver si ya los validaron. */
  const desde = ahora - DIAS_DE_COBROS * DIA;
  const correo = m.email?.trim().toLowerCase();
  const cobros: CobroCargado[] = [];
  for (const p of e.pagos) {
    if (new Date(p.fecha).getTime() < desde) continue;
    const cuota = cuotaPorId.get(p.cuotaId);
    const venta = cuota ? ventaPorId.get(cuota.ventaId) : undefined;
    const suyo = (venta && closerDeCuota(venta, cuota) === m.id) || (correo && p.cargadoPor?.trim().toLowerCase() === correo);
    if (!suyo) continue;
    cobros.push({ pago: p, cuota, venta, control: controlDeCobro(p), conciliacion: conciliacionDe(e.procesadores, p) });
  }
  cobros.sort((a, b) => b.pago.fecha.localeCompare(a.pago.fecha));
  const controlDeCobros: ResumenControl = {
    total: cobros.length,
    chequeados: cobros.filter((c) => c.control.estado === "chequeado" || c.control.conciliado).length,
    rechazados: cobros.filter((c) => c.control.estado === "rechazado").length,
    pendientes: cobros.filter((c) => c.control.estado === "pendiente" && !c.control.conciliado).length,
  };

  /* Lo que le pide acción. */
  const pedidos = pedidosDeCloser(e, m.id, ahora);
  /* Sus ventas de los últimos 60 días sin estrategia (embudo): Marketing no las cuenta y Finanzas no puede cerrar el mes (Aldana, 22/10: «eso depende de comercial»). */
  const sinEstrategia = e.ventas
    .filter((v) => v.closerId === m.id && v.estado !== "cancelada" && !v.embudoId && ahora - Date.parse(v.fecha) <= DIAS_SIN_ESTRATEGIA * DIA)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  const { avisos, total: totalAvisos } = avisosDe(e, { equipo: e, dia, porCobrar, cobros, ahora, pedidos: avisosDePedidos(e, pedidos), totalPedidos: pedidos.length, sinEstrategia });
  const paraCerrar = vista === "setter" ? [] : llamadasParaCerrar(e, m, ahora);

  /* Las agendas del setter: las que entraron por su link (utm_campaign=setter_nombre) y las que marcó él
     como suyas desde Mi panel (Daniel, 24/10; lib/setter-agendas.ts). */
  const agendasDeSetter: AgendaDeSetter[] = [];
  if (vista === "setter") {
    const ventasPorContacto = new Map<string, Venta>();
    for (const v of e.ventas) if (v.contactoId && v.estado !== "cancelada") ventasPorContacto.set(v.contactoId, v);
    const filaPorSesion = new Map(filasTabla(e, ahora).map((f) => [f.sesion.id, f] as const));
    for (const s of e.sesiones) {
      const marcada = s.setterId === m.id;
      const utm = normalizarUtm(s.utm);
      const porLink = Boolean(utm.campaign || utm.source) && origenDe(e, utm, s.inicia)?.setterId === m.id;
      if (!marcada && !porLink) continue;
      const dia = diaDeNegocio(s.inicia);
      /* «Este mes» llega hasta hoy: las que vienen también van, si no la que acaba de agendar para mañana no aparece (29/12). */
      if (dia < desdeDia || (dia > hastaDia && (hastaDia < hoy || dia <= hoy))) continue;
      agendasDeSetter.push({ sesion: s, porLink, marcada, fila: filaPorSesion.get(s.id), venta: s.contactoId ? ventasPorContacto.get(s.contactoId) : undefined });
    }
    agendasDeSetter.sort((a, b) => b.sesion.inicia.localeCompare(a.sesion.inicia));
  }
  const ventasDeSetter = e.ventas.filter((v) => v.setterId === m.id && v.estado !== "cancelada").length;

  return {
    miembro: m, vista, rango,
    cobradoRango, comisionCloser, descuentoCierre, porRechazo, comisionDirector, comisionSetter: r2(comisionSetter), comisiones,
    ventasDelRango, porCobrar, porCobrarTotal, mesa, rendimiento,
    llamadas, llamadasDeHoy, resellsDeHoy, porVenirHoy, dia, strikes, avisos, pedidos, totalAvisos, llamadasParaCerrar: paraCerrar,
    cobros, controlDeCobros,
    agendasDeSetter, ventasDeSetter,
  };
}

/* ---------- «Para vos»: lo que pide acción ---------- */

/** Cuántos avisos de cada tipo se listan; el resto se cuenta en el título. */
const POR_TIPO = 2;
/** Hasta cuántos días atrás se avisa de una cuota vencida. */
const DIAS_VENCIDAS = 30;

/** Hasta cuántos días atrás se avisa de una venta sin estrategia. */
const DIAS_SIN_ESTRATEGIA = 60;

/** Cuántos cobros rechazados se listan: son pocos y cada uno espera una respuesta. */
const POR_RECHAZO = 8;

/** Cuántos pedidos de venta se listan: Finanzas los pide de a pocos y cada uno es plata sin dueño, así que se muestran todos los razonables. */
const POR_PEDIDO = 6;

/** Lo que Finanzas le pidió cargar: el cobro de una pasarela del que falta la venta. Amarillo al día, rojo a los dos días. */
function avisosDePedidos(e: EstadoApp, pedidos: PedidoDeVenta[]): Aviso[] {
  return pedidos.slice(0, POR_PEDIDO).map((p) => {
    const m = p.movimiento;
    const dia = diaDeNegocio(m.fecha);
    return {
      clave: `pv|${m.id}`, tono: p.nivel === "urgente" ? "danger" : "warning", resaltado: m.clienteNombre?.trim() || "Un cobro",
      texto: `Finanzas te pide cargar la venta de su cobro de US$ ${Math.round(m.monto).toLocaleString("es-AR")} por ${medioDeMovimiento(e, m)} del ${dia.slice(8, 10)}/${dia.slice(5, 7)} (${haceCuanto(p.horas)}).`,
      accion: { texto: "Cargar la venta", ir: "cargar-venta", id: m.id },
    } satisfies Aviso;
  });
}

function avisosDe(
  e: Pick<EstadoApp, "productos" | "procesadores">,
  c: { equipo: Pick<EstadoApp, "equipo">; sinEstrategia: Venta[]; dia: ResumenDelDia; porCobrar: CuotaPendiente[]; cobros: CobroCargado[]; ahora: number; pedidos: Aviso[]; totalPedidos: number },
): { avisos: Aviso[]; total: number } {
  const avisos: Aviso[] = [];
  let total = 0;
  const productoDe = (id?: string) => e.productos.find((x) => x.id === id)?.nombre ?? "venta";

  /* Lo que Finanzas le pidió: primero, porque es plata ya cobrada que no cuenta hasta que cargue la venta. */
  total += c.totalPedidos;
  avisos.push(...c.pedidos);

  /* El cierre del día. */
  const sinCargar = c.dia.sinCargarHoy + c.dia.sinCargarAntes;
  if (sinCargar > 0) {
    total += 1;
    avisos.push({
      clave: "eod", tono: "warning",
      texto: `Te ${sinCargar === 1 ? "falta" : "faltan"} cargar cómo ${sinCargar === 1 ? "terminó" : "terminaron"} ${sinCargar} ${sinCargar === 1 ? "llamada" : "llamadas"}: sin eso no se concilia tu comisión.`,
      accion: { texto: "Cerrar el día", ir: "cerrar-el-dia" },
    });
  }


  /* Cobros que rechazó quien los miró: hay que arreglarlos. Dice quién lo rechazó, por qué y hace cuánto (Aldana, 22/10: se lo pidió tres veces a un closer
     y el aviso era igual a todos los demás). Todos se listan: cada uno es plata que Finanzas no puede dar por buena. */
  const rechazados = c.cobros.filter((x) => x.control.estado === "rechazado");
  total += rechazados.length;
  for (const x of rechazados.slice(0, POR_RECHAZO)) {
    const r = rechazoDeCobro(c.equipo, x.pago, c.ahora);
    avisos.push({
      clave: `rc|${x.pago.id}`, tono: "danger", resaltado: x.venta?.contactoNombre ?? "Un cobro",
      texto: `tiene un cobro de US$ ${Math.round(x.pago.monto).toLocaleString("es-AR")} rechazado por ${r.quien} (${r.cuando}): «${r.nota.replace(/[.\s]+$/, "")}». Hasta que lo corrijas no te suma comisión.`,
      accion: x.venta ? { texto: "Ver", ir: "ficha", id: x.venta.id } : undefined,
    });
  }

  /* Cobros de dLocal sin lo que pagó la persona en su moneda (Aldana, 13/11: «sin eso no puedo pasar los comprobantes a Financiera»). El
     closer tiene el comprobante: se completa en la ficha, en el cobro, donde dice «Falta lo que pagó en su moneda». */
  const sinMoneda = c.cobros.filter((x) => x.pago.fecha.slice(0, 10) >= AVISAR_DESDE && faltaMonedaLocal(e.procesadores, x.pago));
  total += sinMoneda.length;
  for (const x of sinMoneda.slice(0, POR_RECHAZO)) {
    avisos.push({
      clave: `ml|${x.pago.id}`, tono: "warning", resaltado: x.venta?.contactoNombre ?? "Un cobro",
      texto: `pagó US$ ${Math.round(x.pago.monto).toLocaleString("es-AR")} por dLocal el ${x.pago.fecha.slice(8, 10)}/${x.pago.fecha.slice(5, 7)} y falta cuánto pagó en su moneda: Finanzas no lo puede pasar a la Financiera. Abrí la ficha y completalo en el cobro, mirando el comprobante.`,
      accion: x.venta ? { texto: "Completar", ir: "ficha", id: x.venta.id } : undefined,
    });
  }

  /* Ventas sin estrategia: sólo el closer sabe de qué embudo vino. */
  total += c.sinEstrategia.length;
  for (const v of c.sinEstrategia.slice(0, POR_TIPO)) {
    avisos.push({
      clave: `se|${v.id}`, tono: "warning", resaltado: v.contactoNombre,
      texto: `no tiene estrategia (embudo): Marketing no cuenta la venta y Finanzas no puede cerrar el mes. Abrí la ficha y elegila arriba de la venta, donde dice «Elegir estrategia».`,
      accion: { texto: "Ver", ir: "ficha", id: v.id },
    });
  }

  /* Cuotas que vencieron en los últimos 30 días: las que todavía se pueden ir a cobrar. Lo más viejo ya es mora
     y se ve en «Sobre la mesa». */
  const ahora = c.ahora;
  const vencidas = c.porCobrar.filter((x) => {
    const t = x.cuota.vence ? new Date(x.cuota.vence).getTime() : NaN;
    return t < ahora && t >= ahora - DIAS_VENCIDAS * DIA;
  });
  total += vencidas.length;
  for (const x of vencidas.slice(0, POR_TIPO)) {
    avisos.push({
      clave: `cv|${x.cuota.id}`, tono: "danger", resaltado: x.venta.contactoNombre,
      texto: `la ${x.cuota.esReserva ? "reserva" : `cuota ${x.cuota.numero}`} de ${productoDe(x.venta.productoId)} (US$ ${Math.round(x.falta).toLocaleString("es-AR")}) venció el ${x.cuota.vence!.slice(8, 10)}/${x.cuota.vence!.slice(5, 7)}.`,
      accion: { texto: "Ver", ir: "ficha", id: x.venta.id },
    });
  }

  return { avisos, total };
}

/* ---------- Las llamadas de resell y de testimonio para cerrar (Lili, 24/10) ----------
   Quedan en el panel hasta que se carga cómo salió (resellAbierto): «los tengo que andar persiguiendo». Las ve quien la tomó; las de
   Yari también Manu, que las completa cuando ella no puede y sigue la venta; y el director comercial ve todas, para hacer el
   seguimiento. */

/** Manu (COO): ve y cierra las llamadas de Yari. */
export const VEN_LAS_DE_YARI = ["eq_muexnypwe579r"];
const YARI = "eq_yari";

export function llamadasParaCerrar(e: EstadoApp, m: MiembroEquipo, ahora = Date.now()): FilaResell[] {
  const yari = e.equipo.find((x) => x.id === YARI)?.nombre;
  const esDe = (closer: string, nombre: string | undefined) => Boolean(nombre) && esDelCloser({ anfitrion: closer }, nombre!, e.equipo);
  return filasResells(e)
    .filter((f) => resellAbierto(f.resell, ahora)
      && (m.rol === "director" || esDe(f.resell.closer, m.nombre) || (VEN_LAS_DE_YARI.includes(m.id) && esDe(f.resell.closer, yari))))
    .sort((a, b) => a.resell.fechaHora.localeCompare(b.resell.fechaHora));
}

/* ---------- Las sesiones 1 a 1 que vienen (Lili, 04/11) ----------
   Las que la persona da como mentor (es el anfitrión en Calendly: Yari, y Nahuel desde diciembre). Entran solas a la ficha del
   alumno y le llega un aviso (supabase/sesiones-1a1-y-avisos-de-resell.sql); acá las tiene juntas, con cuántas lleva el alumno de
   las que incluye su contrato. Desde hoy a la mañana, así la de hoy no desaparece al empezar. */
export interface SesionUnoAUnoQueViene {
  sesion: Sesion;
  alumno?: Alumno;
  /* Qué número de sesión con el mentor es (contando las de la ficha hasta ese día, ésta incluida) y cuántas incluye el contrato
     (null: no se cargó). */
  numero: number;
  incluidas: number | null;
}

export function sesionesUnoAUnoQueVienen(e: Pick<EstadoApp, "sesiones" | "equipo" | "alumnos"> & Partial<Pick<EstadoApp, "seguimientos">>,
  m: Pick<MiembroEquipo, "nombre">, ahora = Date.now()): SesionUnoAUnoQueViene[] {
  const hoy = diaDeNegocio(new Date(ahora).toISOString());
  const porMail = new Map<string, Alumno>();
  for (const a of e.alumnos ?? []) {
    const k = a.email.trim().toLowerCase();
    if (k && (!porMail.has(k) || a.estado === "activo")) porMail.set(k, a);
  }
  const seg = new Map((e.seguimientos ?? []).map((x) => [x.alumnoId, x]));
  return e.sesiones
    .filter((s) => s.estado !== "cancelada" && esSesionUnoAUno(s) && diaDeNegocio(s.inicia) >= hoy && esDelCloser(s, m.nombre, e.equipo))
    .sort((a, b) => a.inicia.localeCompare(b.inicia))
    .map((sesion) => {
      const alumno = (sesion.alumnoId ? e.alumnos.find((a) => a.id === sesion.alumnoId) : undefined) ?? porMail.get((sesion.email ?? "").trim().toLowerCase());
      const f = alumno ? seg.get(alumno.id) : undefined;
      const dia = diaDeNegocio(sesion.inicia);
      const antes = (f?.sesionesUnoAUno ?? []).filter((x) => esDelMentor(x) && x.sesionId !== sesion.id && x.fecha <= dia).length;
      return { sesion, alumno, numero: antes + 1, incluidas: f?.sesionesMentor ?? null };
    });
}
