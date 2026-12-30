import type { Ajustes, EstadoApp, Gasto, GrupoGasto, ID, MiembroEquipo, Moneda, Procesador, RolEquipo } from "./types";
import { cuentaDeGasto } from "./traspasos";
import { fueraDelResultado, aMonedaBase, escribirMonto, fechaDePago, leerMonto, montoOriginal, normalizar, tieneOtraFechaDePago } from "./gastos";
import { embudoDeGasto } from "./embudos";
import { fechaLarga, isoDia } from "./format";
import { sinAdelantarse } from "./dia-negocio";
import { moverPeriodo, nombrePeriodo, periodoDe, periodoDeFecha } from "./periodos";
import { primerDiaDe } from "./mes-cerrado";
import { bolsilloDe, comoPorDefecto, manerasDeDevolver, type ComoSeDevuelve } from "./bolsillo";

/* ==================================================================
   Cargar un gasto: lo que decide el asistente, sin React, para poder
   probarlo.

   - Los pasos de cada camino. Un gasto nuevo pregunta de a una cosa;
     repetir uno que ya se cargó salta directo a revisarlo (no se vuelve a
     preguntar lo que ya se sabe); editar abre todo junto.
   - Lo que falta para poder cargarlo. El proveedor es obligatorio.
   - A quién se le pagó: el equipo y los proveedores que ya se usaron, en
     el orden que conviene según la categoría.
   ================================================================== */

/* ---------- Los pasos ---------- */

export type PasoId = "concepto" | "categoria" | "proveedor" | "monto" | "origen" | "fecha" | "revisar";

/* nuevo: de cero · repetir: se eligió «ya cargaste algo parecido» · editar: ya existía */
export type ModoCarga = "nuevo" | "repetir" | "editar";

export interface PasoCarga { id: PasoId; titulo: string }

const PASO: Record<PasoId, PasoCarga> = {
  concepto:  { id: "concepto",  titulo: "Qué pagaste" },
  categoria: { id: "categoria", titulo: "Categoría" },
  proveedor: { id: "proveedor", titulo: "Proveedor" },
  monto:     { id: "monto",     titulo: "Monto" },
  origen:    { id: "origen",    titulo: "De dónde salió" },
  fecha:     { id: "fecha",     titulo: "Fecha" },
  revisar:   { id: "revisar",   titulo: "Revisá y cargá" },
};

export function modoDeCarga(x: { editando: boolean; copiadoDe?: string }): ModoCarga {
  if (x.editando) return "editar";
  return x.copiadoDe ? "repetir" : "nuevo";
}

/** Los pasos que se recorren en cada camino. Al repetir un gasto, la
 *  categoría, el proveedor, el monto y la fecha ya vienen puestos: se
 *  revisan todos juntos en un solo paso y se corrige ahí mismo lo que haga
 *  falta. Al editar se abre directo esa misma revisión. */
export function pasosDeCarga(modo: ModoCarga): PasoCarga[] {
  switch (modo) {
    case "editar": return [{ ...PASO.revisar, titulo: "Revisá y guardá" }];
    case "repetir": return [PASO.concepto, PASO.revisar];
    default: return [PASO.concepto, PASO.categoria, PASO.proveedor, PASO.monto, PASO.origen, PASO.fecha, PASO.revisar];
  }
}

/** La grilla con todas las categorías aparece sólo si todavía no hay una
 *  (ni sugerida ni elegida) o si se pidió cambiarla. Si no, se muestra la
 *  categoría ya puesta como una tarjeta para confirmarla. */
export function mostrarGrilla(categoria: string, pidioCambiar: boolean): boolean {
  return !categoria.trim() || pidioCambiar;
}

/* ---------- El borrador ---------- */

export interface BorradorGasto {
  concepto: string;
  categoria: string;
  grupo: GrupoGasto;
  /* Elegida a mano o copiada de un gasto anterior: la sugerencia ya no la pisa. */
  categoriaElegida: boolean;
  /* Categoría que no existía: hay que decir en qué bloque cae. */
  nueva: boolean;
  /* Texto, no número: se escribe como se escribe acá ("145.000", "1.500,50")
     y lo lee leerMonto. Un input numérico leería "145.000" como 145. */
  monto: string;
  moneda: Moneda;
  tipoCambio: string;
  /* La fecha del gasto: decide el mes al que corresponde (el devengo), donde
     resta en el estado de resultados. */
  fecha: string;
  /* El día que se pagó, si no es el mismo (la caja y el arqueo lo cuentan
     ahí). Vacío: se pagó el mismo día que `fecha`, que es lo de siempre. */
  fechaPago: string;
  recurrente: boolean;
  /* El nombre tal como se escribe: una persona del equipo o un proveedor. */
  proveedor: string;
  webinarId: string;
  /* La estrategia (embudo) a la que se le carga: entra en su CAC y su profit. */
  embudoId: string;
  notas: string;
  /* Plata que VOLVIÓ en vez de salir (el reembolso de un hotel, una devolución de un proveedor): se guarda con monto negativo, así
     resta del gasto de su categoría y de su mes, y suma a la caja (Aldana, 17/10: «no había forma de registrar ese ingreso»). */
  ingreso: boolean;
  /* De qué cuenta salió (o a cuál volvió) la plata: el nombre, como en Transacciones. Vacío: no se sabe. */
  cuenta: string;
  /* La puso alguien de su bolsillo y no una cuenta de la empresa (lib/bolsillo.ts): quién, y cómo se le devuelve. */
  bolsillo: boolean;
  persona: ID;
  como: ComoSeDevuelve | "";
  /* Lo que se le devolvió, en la moneda de la cuenta de la que salió, cuando el gasto se pagó en otra (pagó pesos, se le devolvieron dólares). */
  devuelto: string;
  /* El gasto anterior del que se copió, para marcarlo en la lista. */
  copiadoDe?: string;
  /* El movimiento del banco del que sale («mercury:<id>»): queda en el gasto para que la pantalla de la cuenta lo marque como cargado. */
  bancoRef?: string;
  /* El id con que lo vio el banco y si todavía no lo había asentado: al asentarse cambia la referencia (lib/salidas-del-banco.ts). */
  bancoId?: string;
  bancoPendiente?: boolean;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/* Mediodía y no medianoche: la fecha no se corre de día con el huso. */
export const mediodia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString();

/* El tipo de cambio de Ajustes, escrito como se escribe en el campo. */
export const tipoCambioDeAjustes = (a: Pick<Ajustes, "tipoCambio">): string =>
  a.tipoCambio > 0 ? escribirMonto(a.tipoCambio) : "";

/* Lo de siempre: salió de una cuenta de la empresa. */
export const SIN_BOLSILLO = { bolsillo: false, persona: "", como: "", devuelto: "" } as const;

/** El borrador con el que arranca el asistente: vacío, o el gasto que se edita. */
export function borradorInicial(
  ajustes: Pick<Ajustes, "monedaBase" | "tipoCambio">, gasto?: Gasto | null, hoy: Date = new Date(),
  cuentas: readonly Pick<Procesador, "id" | "nombre">[] = [],
): BorradorGasto {
  const base = ajustes.monedaBase;
  const tc = tipoCambioDeAjustes(ajustes);
  if (!gasto) {
    return {
      concepto: "", categoria: "", grupo: "operativo", categoriaElegida: false, nueva: false,
      monto: "", moneda: base, tipoCambio: tc, fecha: mediodia(hoy), fechaPago: "", recurrente: false,
      proveedor: "", webinarId: "", embudoId: "", notas: "", ingreso: false, cuenta: "", ...SIN_BOLSILLO,
    };
  }
  const orig = montoOriginal(gasto);
  const puso = bolsilloDe(gasto);
  return {
    ...SIN_BOLSILLO,
    ...(puso ? {
      bolsillo: true, persona: puso.miembroId ?? "", como: puso.como,
      devuelto: puso.como === "devuelto" && orig ? escribirMonto(Math.abs(gasto.monto)) : "",
    } : {}),
    concepto: gasto.concepto, categoria: gasto.categoria, grupo: gasto.grupo,
    categoriaElegida: true, nueva: false,
    monto: escribirMonto(orig ? orig.monto : Math.abs(gasto.monto)),
    moneda: orig ? orig.moneda : (gasto.moneda ?? base),
    tipoCambio: orig ? escribirMonto(orig.tipoCambio) : tc,
    fecha: gasto.fecha, fechaPago: tieneOtraFechaDePago(gasto) ? (gasto.fechaPago as string) : "",
    recurrente: Boolean(gasto.recurrente),
    proveedor: gasto.proveedor ?? "", webinarId: gasto.webinarId ?? "", embudoId: embudoDeGasto(gasto) ?? "", notas: gasto.notas ?? "",
    ingreso: esIngreso(gasto),
    /* Los que se cargaron por su id (un retiro, un gasto fijo) también dicen su cuenta. */
    cuenta: cuentaDelGasto(gasto) || (cuentas.find((c) => c.id === gasto.extra?.cuentaId)?.nombre ?? ""),
  };
}

/** La cuenta por la que se movió la plata, si el gasto la dice (los importados de la planilla de Transacciones y los que la eligieron). */
export const cuentaDelGasto = (g: { extra?: Record<string, unknown> }): string =>
  (typeof g.extra?.cuenta === "string" ? g.extra.cuenta.trim() : "");

/** Lo que se lee para sugerir la categoría. En un ingreso («Reembolso del hotel») la palabra reembolso o devolución cuenta lo que
 *  pasó, no la categoría: «Reembolsos» es la plata que se le devolvió a un cliente y el hotel va con los viáticos. */
export const textoParaCategoria = (concepto: string, ingreso: boolean): string =>
  ingreso ? concepto.replace(/(reembols|devoluci|devuelt|refund)\p{L}*/giu, " ").replace(/\s+/g, " ").trim() : concepto;

/** ¿Es plata que volvió (monto negativo) y no plata que salió? */
export const esIngreso = (g: Pick<Gasto, "monto">): boolean => g.monto < 0;

/** Lo que se copia al repetir un gasto de antes: lo que suele repetirse
 *  (categoría, monto, moneda, proveedor, si es fijo) y no lo que es de esa
 *  vez (la fecha, el webinar, las notas, el tipo de cambio de ese día: el
 *  de hoy es el de Ajustes). */
export function cambiosAlRepetir(g: Gasto, tipoCambioDeHoy: string): Partial<BorradorGasto> {
  const orig = montoOriginal(g);
  return {
    concepto: g.concepto, categoria: g.categoria, grupo: g.grupo, categoriaElegida: true, nueva: false,
    monto: escribirMonto(orig ? orig.monto : Math.abs(g.monto)), moneda: orig ? orig.moneda : g.moneda,
    tipoCambio: tipoCambioDeHoy,
    proveedor: g.proveedor ?? "", recurrente: Boolean(g.recurrente), ingreso: esIngreso(g), cuenta: cuentaDelGasto(g), copiadoDe: g.id,
  };
}

/* ---------- Lo que falta para poder cargarlo ---------- */

export type CampoGasto = "concepto" | "categoria" | "proveedor" | "monto" | "tipoCambio" | "fecha" | "fechaPago" | "cuenta" | "persona" | "como" | "devuelto";
export type ProblemasGasto = Partial<Record<CampoGasto, string>>;

/* Una sola letra no es un nombre: seguro es un error de tipeo. */
export const esProveedorValido = (texto: string): boolean => texto.trim().length >= 2;

export const MENSAJE_PROVEEDOR = "Elegí o escribí a quién le pagaste";

/** ¿Este gasto de antes puede quedar sin cuenta? El cierre de la liquidación (no es un pago) y lo que se pagó antes del último arqueo, que ya no mueve
 *  ninguna cuenta. Uno que todavía mueve la caja, no: se le pone al corregirlo. */
export const puedeSeguirSinCuenta = (e: Pick<EstadoApp, "arqueos">, g: Gasto): boolean => {
  if (g.extra?.liquidacionId || g.extra?.traspasoId) return true;
  const ultimo = Math.max(-Infinity, ...(e.arqueos ?? []).map((a) => Date.parse(a.fecha)));
  return Date.parse(fechaDePago(g)) <= ultimo;
};

/** Todo lo que falta o está mal, campo por campo. Sirve para pintar cada
 *  casillero y para decidir si se puede cargar. */
export function problemasDelGasto(
  b: Pick<BorradorGasto, "concepto" | "categoria" | "proveedor" | "monto" | "moneda" | "tipoCambio" | "fecha"> & Partial<Pick<BorradorGasto, "fechaPago" | "cuenta" | "bolsillo" | "persona" | "como" | "devuelto">>,
  base: Moneda,
  cuentas?: readonly Pick<Procesador, "id" | "nombre" | "moneda">[],
  /* Un gasto de antes que nunca dijo su cuenta se puede corregir sin inventarle una. */
  o: { sinCuentaSePuede?: boolean } = {},
): ProblemasGasto {
  const p: ProblemasGasto = {};
  if (b.concepto.trim().length < 2) p.concepto = "Contá qué pagaste";
  if (!b.categoria.trim()) p.categoria = "Elegí una categoría";
  if (!esProveedorValido(b.proveedor)) p.proveedor = MENSAJE_PROVEEDOR;
  if (!(leerMonto(b.monto) > 0)) p.monto = "Escribí cuánto fue";
  /* Si se le devolvió en otra moneda, el cambio sale solo de lo que pagó y lo que se le devolvió. */
  const conDevuelto = pideLoDevuelto(b, base, cuentas);
  if (b.moneda !== base && !conDevuelto && !(leerMonto(b.tipoCambio) > 0)) p.tipoCambio = "Escribí el tipo de cambio";
  if (Number.isNaN(new Date(b.fecha).getTime())) p.fecha = "Elegí la fecha";
  if (b.fechaPago && Number.isNaN(new Date(b.fechaPago).getTime())) p.fechaPago = "Elegí el día que se pagó";
  /* Lo que sale de una cuenta en pesos se carga en pesos: si no, la cuenta no sabe cuántos salieron y el arqueo no da (03/11: el pago a ARCA,
     US$ 3.311,69 desde la Financiera ARS, no la bajaba). */
  /* Sin cuenta, la plata se fue de alguna y ninguna lo sabe: la cuenta da de más y la diferencia no se explica (Aldana, 28/11: la comisión de la red). */
  if (b.bolsillo) {
    if (!b.persona) p.persona = "Elegí quién lo pagó";
    else if (!b.como) p.como = "Elegí cómo se le devuelve";
    else if (b.como === "devuelto" && cuentas?.length && !b.cuenta?.trim()) p.cuenta = "Elegí de qué cuenta se le devolvió";
    else if (conDevuelto && !(leerMonto(b.devuelto ?? "") > 0)) p.devuelto = "Escribí cuánto se le devolvió";
  } else if (cuentas?.length && !b.cuenta?.trim() && !o.sinCuentaSePuede) p.cuenta = MENSAJE_SIN_CUENTA;
  if (!seUsaLaCuenta(b)) return p;
  const id = cuentas && b.cuenta ? cuentaDeGasto({ extra: { cuenta: b.cuenta } }, cuentas) : undefined;
  if (id && cuentas?.find((c) => c.id === id)?.moneda === "ARS" && b.moneda !== "ARS") p.cuenta = MENSAJE_CUENTA_EN_PESOS;
  return p;
}

/** ¿La plata pasó por una cuenta de la empresa? No, si la puso alguien y no se le devolvió. */
export const seUsaLaCuenta = (b: Partial<Pick<BorradorGasto, "bolsillo" | "como">>): boolean => !b.bolsillo || b.como === "devuelto";

/** ¿Hay que preguntar cuánto se le devolvió? Sólo si pagó en una moneda y se le devolvió en otra: lo que le costó a la empresa es lo que se le
 *  devolvió (Aldana, 29/12: pagó $ 1.110.000 y se le transfirieron US$ 641,60). */
export function pideLoDevuelto(
  b: Partial<Pick<BorradorGasto, "bolsillo" | "como" | "cuenta" | "moneda">>, base: Moneda, cuentas?: readonly Pick<Procesador, "id" | "nombre" | "moneda">[],
): boolean {
  if (!b.bolsillo || b.como !== "devuelto" || !b.moneda || b.moneda === base || !b.cuenta?.trim()) return false;
  const id = cuentaDeGasto({ extra: { cuenta: b.cuenta } }, cuentas ?? []);
  return (cuentas?.find((c) => c.id === id)?.moneda ?? base) !== b.moneda;
}

/** Lo que el gasto le cuesta a la empresa en la moneda base, y a qué cambio quedó. */
export function costoDelGasto(
  b: Pick<BorradorGasto, "monto" | "moneda" | "tipoCambio"> & Partial<Pick<BorradorGasto, "bolsillo" | "como" | "cuenta" | "devuelto">>,
  base: Moneda, cuentas?: readonly Pick<Procesador, "id" | "nombre" | "moneda">[],
): { monto: number; tipoCambio: number } {
  const monto = leerMonto(b.monto) || 0;
  if (pideLoDevuelto(b, base, cuentas)) {
    const devuelto = leerMonto(b.devuelto ?? "") || 0;
    const tc = devuelto > 0 && monto > 0 ? (base === "USD" ? monto / devuelto : devuelto / monto) : 0;
    return { monto: redondear(devuelto), tipoCambio: Math.round(tc * 10000) / 10000 };
  }
  const tc = leerMonto(b.tipoCambio) || 0;
  return { monto: redondear(aMonedaBase(monto, b.moneda, base, tc)), tipoCambio: tc };
}

/** Pasar de «salió de una cuenta» a «lo pagó alguien de su bolsillo». Si como proveedor estaba puesta una persona del equipo (viene de una
 *  transferencia que vio el banco), es ella la que puso la plata: el proveedor es a quién le pagó, y hay que decirlo. */
export function alPagarloAlguien(
  b: Pick<BorradorGasto, "proveedor" | "categoria" | "grupo">, equipo: readonly Pick<MiembroEquipo, "id" | "nombre" | "rol">[], yaSalioDelBanco = false,
): Partial<BorradorGasto> {
  const q = normalizar(b.proveedor);
  const persona = q ? equipo.find((m) => normalizar(m.nombre) === q) : undefined;
  return {
    bolsillo: true, ingreso: false, persona: persona?.id ?? "",
    como: persona ? (yaSalioDelBanco ? "devuelto" : comoPorDefecto(persona)) : "",
    ...(persona ? { proveedor: "" } : {}),
  };
}

/** Elegir quién lo pagó: queda puesta la manera de siempre de devolvérselo, y la que estaba si a esa persona también le sirve. */
export function alElegirPersona(
  b: Pick<BorradorGasto, "como">, m: Pick<MiembroEquipo, "id" | "rol"> | undefined, yaSalioDelBanco = false,
): Partial<BorradorGasto> {
  if (!m) return { persona: "", como: "" };
  const maneras = manerasDeDevolver(m, yaSalioDelBanco);
  const porDefecto = comoPorDefecto(m);
  return { persona: m.id, como: maneras.includes(porDefecto) ? porDefecto : maneras.includes(b.como as ComoSeDevuelve) ? b.como : maneras[0] };
}

export const MENSAJE_SIN_CUENTA = "Elegí de qué cuenta salió o a cuál entró la plata";
export const MENSAJE_CUENTA_EN_PESOS = "Esa cuenta es en pesos: cargá el gasto en pesos, con los pesos que salieron";

/** Lo que impide pasar de este paso (null: se puede seguir). En el último
 *  paso cuenta todo, en el orden en que se lee la pantalla. */
export function problemaDelPaso(
  paso: PasoId, b: Parameters<typeof problemasDelGasto>[0], base: Moneda, cuentas?: Parameters<typeof problemasDelGasto>[2], o?: Parameters<typeof problemasDelGasto>[3],
): string | null {
  const p = problemasDelGasto(b, base, cuentas, o);
  switch (paso) {
    case "concepto": return p.concepto ?? null;
    case "categoria": return p.categoria ?? null;
    case "proveedor": return p.proveedor ?? null;
    case "monto": return p.monto ?? p.tipoCambio ?? null;
    case "origen": return p.persona ?? p.como ?? p.cuenta ?? p.devuelto ?? null;
    case "fecha": return p.fecha ?? p.fechaPago ?? null;
    default: return p.concepto ?? p.categoria ?? p.monto ?? p.tipoCambio ?? p.fecha ?? p.fechaPago ?? p.proveedor ?? p.persona ?? p.como ?? p.cuenta ?? p.devuelto ?? null;
  }
}

/* ---------- Las dos fechas ----------
   «Mes al que corresponde» decide en qué mes resta del estado de resultados;
   «Día que se pagó», cuándo sale de la caja y del arqueo (Yari y Juan Cruz,
   02/10: un gasto de septiembre que se paga el 2 de octubre). Casi siempre
   son lo mismo, y el asistente pregunta una sola fecha: sólo si el gasto es
   de otro mes o se pagó otro día, se abren las dos. */

/** Abrir las dos fechas: el día que se pagó queda como estaba la fecha, y
 *  desde ahí se puede cambiar el mes sin mover la plata. */
export function conOtraFechaDePago(b: Pick<BorradorGasto, "fecha">): Pick<BorradorGasto, "fechaPago"> {
  return { fechaPago: b.fecha };
}

/** Volver a una sola fecha: vale la del día que se pagó, que es lo que de
 *  verdad pasó con la plata. */
export function sinOtraFechaDePago(b: Pick<BorradorGasto, "fecha" | "fechaPago">): Pick<BorradorGasto, "fecha" | "fechaPago"> {
  return { fecha: b.fechaPago || b.fecha, fechaPago: "" };
}

/** El mes al que corresponde el gasto, elegido de la lista ("2026-09"). Si el
 *  gasto ya cae en ese mes no se mueve; si no, va al primero del mes (como los
 *  gastos fijos de la planilla): el día que se pagó no se toca. */
export function alElegirMes(b: Pick<BorradorGasto, "fecha">, periodo: string): Pick<BorradorGasto, "fecha"> {
  return { fecha: periodoDeFecha(b.fecha) === periodo ? b.fecha : primerDiaDe(periodo) };
}

/** Pasar el gasto a otro mes (el que sigue abierto, cuando el suyo ya está
 *  cerrado) sin cambiar cuándo se pagó. Si todavía tenía una sola fecha, el
 *  día que se pagó se queda como estaba: lo que se corre es el mes al que
 *  corresponde, no la plata. */
export function pasarAlMes(
  b: Pick<BorradorGasto, "fecha" | "fechaPago">, nuevaFecha: string,
): Pick<BorradorGasto, "fecha" | "fechaPago"> {
  return { fecha: nuevaFecha, fechaPago: b.fechaPago || b.fecha };
}

/** Los meses entre los que se elige a cuál corresponde un gasto: el último
 *  año y los dos que vienen (un anticipo), y el de la fecha actual si queda
 *  afuera. Del más nuevo al más viejo. */
export function mesesParaElegir(fechaDelGasto: string, hoy: Date = new Date()): { valor: string; texto: string }[] {
  const actual = periodoDe(hoy);
  const periodos = new Set<string>();
  for (let n = 2; n >= -12; n--) periodos.add(moverPeriodo(actual, n));
  const propio = periodoDeFecha(fechaDelGasto);
  if (propio) periodos.add(propio);
  return [...periodos].sort().reverse().map((valor) => ({ valor, texto: nombrePeriodo(valor) }));
}

/** Una línea que dice qué hace cada fecha, para leerla antes de cargar. Un
 *  retiro del dueño no resta del estado de resultados: sólo sale de la caja. */
export function resumenDeFechas(b: Pick<BorradorGasto, "fecha" | "fechaPago" | "grupo"> & Partial<Pick<BorradorGasto, "ingreso" | "bolsillo" | "como">>): string {
  if (b.ingreso) {
    const entra = `entra a la caja el ${fechaLarga(b.fechaPago || b.fecha)}`;
    if (fueraDelResultado(b.grupo)) return `No suma al estado de resultados: ${entra}.`;
    return `Descuenta del gasto de ${nombrePeriodo(periodoDeFecha(b.fecha) || periodoDe(new Date()))} y ${entra}.`;
  }
  if (!seUsaLaCuenta(b)) {
    const mes = nombrePeriodo(periodoDeFecha(b.fecha) || periodoDe(new Date()));
    return `Resta del estado de resultados de ${mes}. De la caja no sale nada: lo pagó alguien de su bolsillo.`;
  }
  const sale = `sale de la caja el ${fechaLarga(b.fechaPago || b.fecha)}`;
  if (fueraDelResultado(b.grupo)) return `No resta del estado de resultados: ${sale}.`;
  const mes = nombrePeriodo(periodoDeFecha(b.fecha) || periodoDe(new Date()));
  return `Resta del estado de resultados de ${mes} y ${sale}.`;
}

/* ---------- A quién se le pagó ---------- */

export interface OpcionProveedor {
  /* Lo que queda escrito en el gasto. */
  nombre: string;
  grupo: "equipo" | "usado";
  /* Debajo del nombre: el puesto o el rol de una persona del equipo; de un
     proveedor, cuántos gastos tiene y en qué categoría fue el último. */
  detalle: string;
  /* De alguien del equipo: quién es, para dejarlo anotado en el gasto. */
  equipoId?: ID;
  /* Del equipo: ya no está. */
  inactivo?: boolean;
  /* De un proveedor usado: en cuántos gastos aparece. */
  usos?: number;
}

export const TITULO_GRUPO_PROVEEDOR: Record<OpcionProveedor["grupo"], string> = {
  equipo: "Equipo",
  usado: "Proveedores que ya usaste",
};

/* El rol en las ventas, para quien no tiene un puesto cargado. «No vende»
   no dice nada de a quién se le paga: queda en «Equipo». */
const ROL_EN_VENTAS: Record<RolEquipo, string> = {
  closer: "Closer", setter: "Setter", director: "Director comercial", growth: "Growth partner",
  socio: "Socio", ceo: "CEO", otro: "",
};

/** Lo que se lee debajo del nombre de alguien del equipo: su puesto
 *  («COO», «Editor») o, si no tiene, su rol. */
export function detalleDeMiembro(m: Pick<MiembroEquipo, "puesto" | "rol" | "activo">): string {
  const base = m.puesto?.trim() || ROL_EN_VENTAS[m.rol] || "Equipo";
  return m.activo ? base : `${base} · ya no está`;
}

/* Las categorías en las que se le paga a una persona del equipo: las mismas
   a las que va lo que sale de Equipo y honorarios (lib/honorarios.ts). */
const CATEGORIAS_DE_PERSONAS = new Set(["equipo / salarios", "honorarios del ceo", "setters", "edicion de contenido", "filmmaker"]);
/* Y las que alguien creó con nombre de sueldo u honorario («Sueldos extra»).
   «Viáticos equipo» no: ahí se le paga a una aerolínea, no al equipo. */
const NOMBRE_DE_PERSONAS = /^equipo\b|\b(salari|sueldo|honorari|nomina)/;

/** ¿Es una categoría donde se le paga a alguien del equipo (sueldos,
 *  honorarios, setters)? Ahí el equipo va primero en la lista. */
export function esCategoriaDeEquipo(categoria: string, grupo?: GrupoGasto): boolean {
  const c = normalizar(categoria);
  if (!c) return false;
  return CATEGORIAS_DE_PERSONAS.has(c) || NOMBRE_DE_PERSONAS.test(c) || grupo === "dueno";
}

interface Uso {
  /* Cómo se escribió, y cuántas veces de cada manera. */
  variantes: Map<string, number>;
  n: number;
  ultima: string;
  categoria: string;
  enCategoria: boolean;
}

const limpiarNombre = (s: string) => s.trim().replace(/\s+/g, " ");

const masRecientePrimero = (a: Gasto, b: Gasto) =>
  +new Date(b.fecha) - +new Date(a.fecha) || +new Date(b.creadoEn || b.fecha) - +new Date(a.creadoEn || a.fecha);

/** La lista para elegir a quién se le pagó: las personas del equipo (los
 *  activos primero) y los proveedores que ya se usaron en otros gastos,
 *  uno por nombre. Con una categoría de sueldos u honorarios va primero el
 *  equipo; con cualquier otra, primero los proveedores, y entre ellos los
 *  que ya se usaron en esa misma categoría. */
export function opcionesProveedor(
  e: Pick<EstadoApp, "equipo" | "gastos">, categoria = "", grupo?: GrupoGasto,
): OpcionProveedor[] {
  const cat = normalizar(categoria);

  /* Cómo se usó cada nombre, del gasto más reciente al más viejo. «Meta»,
     «meta » y «META» son uno solo: queda escrito como se lo escribió más
     veces (y, si empatan, como se lo escribió la última). */
  const usos = new Map<string, Uso>();
  for (const g of [...e.gastos].sort(masRecientePrimero)) {
    const nombre = limpiarNombre(g.proveedor ?? "");
    const k = normalizar(nombre);
    if (!k) continue;
    const enCategoria = Boolean(cat) && normalizar(g.categoria) === cat;
    const u = usos.get(k);
    if (u) {
      u.n += 1;
      u.enCategoria = u.enCategoria || enCategoria;
      u.variantes.set(nombre, (u.variantes.get(nombre) ?? 0) + 1);
    } else {
      usos.set(k, { variantes: new Map([[nombre, 1]]), n: 1, ultima: g.fecha, categoria: g.categoria, enCategoria });
    }
  }
  const comoSeEscribe = (u: Uso) => {
    let mejor = ""; let veces = 0;
    for (const [nombre, n] of u.variantes) if (n > veces) { mejor = nombre; veces = n; }
    return mejor;
  };

  const delEquipo = new Set<string>();
  const equipo = e.equipo
    .map((m) => ({ m, nombre: limpiarNombre(m.nombre ?? "") }))
    .filter(({ nombre }) => nombre)
    .map(({ m, nombre }) => {
      delEquipo.add(normalizar(nombre));
      const o: OpcionProveedor = { nombre, grupo: "equipo", detalle: detalleDeMiembro(m), equipoId: m.id };
      if (!m.activo) o.inactivo = true;
      return { o, activo: m.activo, enCategoria: Boolean(usos.get(normalizar(nombre))?.enCategoria) };
    })
    .sort((a, b) =>
      Number(b.activo) - Number(a.activo)
      || Number(b.enCategoria) - Number(a.enCategoria)
      || a.o.nombre.localeCompare(b.o.nombre, "es"))
    .map((x) => x.o);

  /* Quien ya está en el equipo no se repite entre los proveedores. */
  const usados = [...usos.entries()]
    .filter(([k]) => !delEquipo.has(k))
    .map(([, u]) => u)
    .sort((a, b) =>
      Number(b.enCategoria) - Number(a.enCategoria)
      || +new Date(b.ultima) - +new Date(a.ultima)
      || comoSeEscribe(a).localeCompare(comoSeEscribe(b), "es"))
    .map((u): OpcionProveedor => ({
      nombre: comoSeEscribe(u), grupo: "usado", usos: u.n,
      detalle: `${u.n} ${u.n === 1 ? "gasto" : "gastos"}${u.categoria ? ` · ${u.categoria}` : ""}`,
    }));

  return esCategoriaDeEquipo(categoria, grupo) ? [...equipo, ...usados] : [...usados, ...equipo];
}

/* Cuánto calza lo escrito con una opción: menor es mejor, -1 no calza. */
function puntajeDe(o: OpcionProveedor, q: string): number {
  const n = normalizar(o.nombre);
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  const palabras = n.split(" ");
  if (q.split(" ").every((t) => palabras.some((p) => p.startsWith(t)))) return 2;
  if (n.includes(q)) return 3;
  /* A alguien del equipo también se lo encuentra por lo que hace: «coo», «closer». */
  if (o.grupo === "equipo" && normalizar(o.detalle).includes(q)) return 4;
  return -1;
}

/** Las opciones que calzan con lo que se escribió, sin tildes ni mayúsculas
 *  y por cualquier palabra del nombre. Los grupos quedan en su orden; dentro
 *  de cada uno, primero lo que mejor calza. */
export function filtrarProveedores(opciones: readonly OpcionProveedor[], texto: string): OpcionProveedor[] {
  const q = normalizar(texto);
  if (!q) return [...opciones];
  const ordenDeGrupo = new Map<string, number>();
  for (const o of opciones) if (!ordenDeGrupo.has(o.grupo)) ordenDeGrupo.set(o.grupo, ordenDeGrupo.size);
  return opciones
    .map((o, i) => ({ o, i, puntaje: puntajeDe(o, q) }))
    .filter((x) => x.puntaje >= 0)
    .sort((a, b) =>
      (ordenDeGrupo.get(a.o.grupo) ?? 0) - (ordenDeGrupo.get(b.o.grupo) ?? 0) || a.puntaje - b.puntaje || a.i - b.i)
    .map((x) => x.o);
}

/** Lo escrito no es ninguna de las opciones: se ofrece usarlo como proveedor nuevo. */
export function esProveedorNuevo(opciones: readonly OpcionProveedor[], texto: string): boolean {
  const q = normalizar(texto);
  return q.length >= 2 && !opciones.some((o) => normalizar(o.nombre) === q);
}

/** El nombre como queda guardado. Si lo escrito es una opción de la lista
 *  (aunque sea con otras mayúsculas o sin tildes) se usa la de la lista, y
 *  si es alguien del equipo se anota quién es; si no, es un proveedor nuevo
 *  y queda como se escribió. */
export function resolverProveedor(
  texto: string, opciones: readonly OpcionProveedor[],
): { nombre: string; equipoId?: ID } {
  const limpio = limpiarNombre(texto);
  const q = normalizar(limpio);
  if (!q) return { nombre: "" };
  const igual = opciones.find((o) => normalizar(o.nombre) === q);
  if (!igual) return { nombre: limpio };
  return igual.equipoId ? { nombre: igual.nombre, equipoId: igual.equipoId } : { nombre: igual.nombre };
}

/** A quién del equipo se le pagó (vive en `extra`): no hace falta una
 *  columna nueva y el proveedor sigue siendo un texto. */
export const equipoDeGasto = (g: { extra?: Record<string, unknown> }): ID | undefined =>
  (typeof g.extra?.proveedorEquipoId === "string" && g.extra.proveedorEquipoId) || undefined;

/* ---------- Lo que se guarda ---------- */

/* Al editar, un campo que se vació tiene que viajar como null: la cola de
   escritura saca los undefined y la base se quedaría con el valor viejo. */
const vaciar = (antes: unknown) => (antes ? (null as unknown as undefined) : undefined);

/** El gasto tal como se guarda. Lo pagado en otra moneda queda tal cual
 *  en `extra`, al lado del monto convertido que es el que suma el estado
 *  de resultados. */
export function datosDelGasto(
  b: BorradorGasto,
  c: { base: Moneda; previo?: Gasto | null; opciones: readonly OpcionProveedor[]; ahora?: string; cuentas?: readonly Pick<Procesador, "id" | "nombre" | "moneda">[]; equipo?: readonly Pick<MiembroEquipo, "id" | "nombre">[] },
): Omit<Gasto, "id"> {
  const previo = c.previo ?? undefined;
  const ahora = c.ahora ? new Date(c.ahora) : new Date();
  const montoNum = leerMonto(b.monto) || 0;
  const costo = costoDelGasto(b, c.base, c.cuentas);
  const tc = costo.tipoCambio;
  /* Lo que volvió se guarda en negativo: todo lo que suma gastos (estado de resultados, caja, liquidaciones) lo resta solo. */
  const signo = b.ingreso ? -1 : 1;
  const convertido = costo.monto * signo;
  const prov = resolverProveedor(b.proveedor, c.opciones);

  /* Lo que maneja este asistente se rearma de cero; el resto del `extra`
     (de dónde vino el gasto, qué liquidación lo cargó) se conserva. */
  const {
    montoOriginal: _m, monedaOriginal: _o, tipoCambio: _t, embudoId: _e, proveedorEquipoId: _p, ingreso: _i, cuenta: _c, bolsillo: _b, ...extraLimpio
  } = previo?.extra ?? {};
  const propio: Record<string, unknown> = { ...extraLimpio };
  if (b.ingreso) propio.ingreso = true;
  if (b.cuenta.trim() && seUsaLaCuenta(b)) propio.cuenta = b.cuenta.trim();
  if (b.bolsillo && b.como && !b.ingreso) {
    const quien = c.equipo?.find((m) => m.id === b.persona)?.nombre ?? (previo ? bolsilloDe(previo)?.nombre : undefined) ?? "";
    propio.bolsillo = { miembroId: b.persona, nombre: quien, como: b.como };
    /* Devolverle lo que puso no es pagarle el sueldo: suma como costo en su categoría. */
    delete propio.pagoDeEquipo;
    if (!seUsaLaCuenta(b)) delete propio.cuentaId;
  }
  /* El que se había cargado por su id: si se le cambia la cuenta, cambia el id (es el que manda). */
  if (propio.cuentaId && c.cuentas && b.cuenta.trim()) {
    const id = cuentaDeGasto({ extra: { cuenta: b.cuenta } }, c.cuentas);
    if (id) propio.cuentaId = id; else delete propio.cuentaId;
  }
  if (b.bancoRef) propio.bancoRef = b.bancoRef;
  if (b.bancoId) propio.plaidId = b.bancoId;
  if (b.bancoPendiente) propio.bancoPendiente = true;
  if (b.embudoId) propio.embudoId = b.embudoId;
  if (prov.equipoId) propio.proveedorEquipoId = prov.equipoId;
  if (b.moneda !== c.base) {
    propio.montoOriginal = redondear(montoNum);
    propio.monedaOriginal = b.moneda;
    propio.tipoCambio = tc;
  }

  return {
    categoria: b.categoria.trim(),
    grupo: b.grupo,
    concepto: b.concepto.trim(),
    monto: convertido,
    moneda: c.base,
    /* Lo de hoy cuenta en la caja desde que se carga, no desde el mediodía. */
    fecha: sinAdelantarse(b.fecha, ahora),
    /* Sólo se guarda si se pagó otro día: sin ella es el mismo (así están los
       gastos de siempre, y no se agrega un dato que no dice nada). Al editar,
       volver a una sola fecha la borra. */
    fechaPago: b.fechaPago && seUsaLaCuenta(b) && isoDia(b.fechaPago) !== isoDia(b.fecha) ? sinAdelantarse(b.fechaPago, ahora) : vaciar(previo?.fechaPago),
    /* Un ingreso es de esa vez: no se repite todos los meses. */
    recurrente: b.ingreso ? false : b.recurrente,
    webinarId: b.webinarId || vaciar(previo?.webinarId),
    proveedor: prov.nombre || vaciar(previo?.proveedor),
    notas: b.notas.trim() || vaciar(previo?.notas),
    creadoEn: previo?.creadoEn ?? c.ahora ?? new Date().toISOString(),
    extra: propio,
  };
}
