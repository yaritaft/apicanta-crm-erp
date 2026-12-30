import { AVISO_EN_DISPUTA, AVISO_GANADA, CATEGORIA_DISPUTA_GANADA, disputaDe } from "./disputas";
import type { EstadoApp, Gasto, GrupoGasto, ID, Movimiento, Traspaso } from "./types";
import { clasificarMercury } from "./mercury";
import { cuentaDeContraparte, cuentaDeGasto, DESTINO_DE_RETIROS, destinoSupuesto, esperaLlegada, LLEGADA_A_MANO, SALIDA_A_MANO } from "./traspasos";
import { diaDeNegocio } from "./dia-negocio";
import { fechaDePago } from "./gastos";
import { esPagoDeEquipo } from "./finanzas";
import { coincideConNombre } from "./pagos-equipo";
import { bolsilloDe, noSalioDeLaCaja } from "./bolsillo";

/* ==================================================================
   Qué pasó de verdad en una cuenta (Mercury, Stripe) y cuánto de eso ya está en la app.

   Aldana (22/10): el saldo de Mercury «está bien» pero no encuentra dónde queda lo que consume Yari (un café, el teatro) ni el
   cashback, y Stripe «marca diferencia si sólo hubo un movimiento». La app sólo trae del banco lo que entra como cobro y los
   pases entre cuentas: lo que SALE (compras con tarjeta, comisiones, ajustes) y el cashback no se guardan en ningún lado, así
   que cuando el saldo real no da con el esperado no hay forma de ver por qué.

   Acá se juntan los movimientos reales de la cuenta (los trae el servidor) y se cruzan con lo que la app ya tiene: un cobro, un
   movimiento entre cuentas, un gasto que ya apunta a ese movimiento (`extra.bancoRef`) o uno que se le parece (mismo monto, la
   misma cuenta, días cerca). Lo que no está se puede cargar de una como gasto o como ingreso.

   Sin React ni red.
   ================================================================== */

export type TipoDelBanco =
  | "compra-tarjeta"      // una compra con la tarjeta de débito: la plata sale de la cuenta, es un gasto
  | "compra-credito"      // una compra con la tarjeta de crédito: es el gasto, se carga una por una
  | "pago-tarjeta"        // el pago de la tarjeta de crédito: son esas compras juntas, no se carga
  | "cashback"            // lo que devuelve la tarjeta
  | "cobro"               // plata que entra de un tercero (un cliente, una pasarela cobrando)
  | "pase"                // plata entre cuentas propias (un retiro de Stripe, un depósito de Whop)
  | "interno"             // entre cuentas del mismo banco, Treasury: ni ingreso ni gasto
  | "comision"            // lo que cobra la pasarela (Stripe)
  | "reembolso"           // plata devuelta a un cliente (Stripe) o a la empresa (una compra reembolsada)
  | "contracargo"         // un cliente disputó el cobro con su banco y Stripe retiró la plata
  | "ajuste"              // un ajuste o una disputa
  | "salida"              // otra plata que sale (una transferencia, un cheque)
  | "entrada"             // otra plata que entra
  | "otro";

export const TEXTO_DEL_TIPO: Record<TipoDelBanco, string> = {
  "compra-tarjeta": "Compra con tarjeta de débito", "compra-credito": "Compra con la tarjeta de crédito", "pago-tarjeta": "Pago de la tarjeta", cashback: "Cashback", cobro: "Cobro", pase: "Entre cuentas",
  interno: "Entre cuentas del banco", comision: "Comisión", reembolso: "Reembolso", contracargo: "Contracargo", ajuste: "Ajuste", salida: "Salió plata", entrada: "Entró plata", otro: "Otro",
};

export interface MovimientoDelBanco {
  /* «mercury:<id>» o «stripe:<id>»: es lo que se guarda en el gasto (`extra.bancoRef`) para no mostrarlo dos veces. */
  ref: string;
  /* El id con el que aparece en la app: el cobro de Mercury (su referencia), el cargo de Stripe (ch_…), el retiro (po_…). */
  refApp: string[];
  cuentaId: ID;
  fecha: string;
  /* Dólares con signo: entra +, sale −. */
  monto: number;
  contraparte: string;
  detalle?: string;
  tipo: TipoDelBanco;
  /* El banco todavía no lo asentó. */
  pendiente?: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const dinero = (n: number) => `US$ ${n.toLocaleString("es-AR", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
/* Lo que llega sin una pasarela que cobre comisión: lo que entró es lo que hay. */
const SIN_COMISION: ReadonlySet<string> = new Set(["trust", "mercury"]);
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Un movimiento de Mercury (de una cuenta, de la tarjeta de crédito o de una subcuenta) como lo ve la pantalla. null si no es plata (anulado). */
export function movimientoDeMercury(t: Record<string, unknown>, cuentaId: ID, extras: readonly string[] = []): MovimientoDelBanco | null {
  const id = texto(t.id);
  const monto = Number(t.amount ?? 0);
  if (!id || !Number.isFinite(monto) || monto === 0) return null;
  const c = clasificarMercury(t, extras);
  if (c.tipo === "anulado") return null;
  const kind = texto(t.kind);
  const contraparte = texto(t.counterpartyName) || texto(t.counterpartyNickname);
  const descripcion = [texto(t.externalMemo), texto(t.bankDescription), texto(t.note)].filter(Boolean).join(" · ");
  const todo = `${kind} ${contraparte} ${descripcion}`;

  /* Una compra con tarjeta se reconoce por su tipo, no por lo que diga el comercio («Stripe Payments», «Cashback Bar»). */
  const esCompra = /cardtransaction/i.test(kind);
  let tipo: TipoDelBanco;
  if (esCompra) tipo = monto > 0 ? "reembolso" : /credit/i.test(kind) ? "compra-credito" : "compra-tarjeta";
  /* Lo que sale hacia la tarjeta es el pago de la tarjeta (aunque se llame «Mercury IO Cashback Credit Card»); lo que entra de Mercury, cashback. */
  else if (monto > 0 && (/cashback/i.test(todo) || /^mercury$/i.test(contraparte))) tipo = "cashback";
  else if (/creditcardpayment|autopay/i.test(todo) || c.motivo === "Pago de la tarjeta de crédito" || (monto < 0 && /credit\s*card/i.test(todo))) tipo = "pago-tarjeta";
  else if (c.tipo === "pase") tipo = "pase";
  else if (c.tipo === "interno") tipo = "interno";
  else tipo = monto > 0 ? (c.tipo === "cobro" || c.tipo === "en-proceso" ? "cobro" : "entrada") : "salida";

  return {
    ref: `mercury:${id}`, refApp: [id], cuentaId, fecha: texto(t.postedAt) || texto(t.createdAt), monto: r2(monto),
    contraparte: contraparte || (tipo === "cashback" ? "Mercury" : ""), detalle: descripcion || undefined, tipo,
    ...(c.tipo === "en-proceso" ? { pendiente: true } : {}),
  };
}

/** Un movimiento de la cuenta de Stripe (balance transaction). El monto es el neto (lo que de verdad sube o baja el saldo). */
export function movimientoDeStripe(t: Record<string, unknown>, cuentaId: ID): MovimientoDelBanco | null {
  const id = texto(t.id);
  const neto = Number(t.net);
  const bruto = Number(t.amount);
  const monto = Number.isFinite(neto) ? neto : bruto;
  if (!id || !Number.isFinite(monto) || monto === 0) return null;
  const tipoCrudo = texto(t.type);
  const origen = texto(t.source);
  const descripcion = texto(t.description);
  let tipo: TipoDelBanco;
  if (/^(charge|payment)$/.test(tipoCrudo)) tipo = "cobro";
  else if (/refund/.test(tipoCrudo)) tipo = "reembolso";
  /* La comisión por contestar una disputa («Card Dispute Countered Fee»: 15, que Stripe devuelve si se gana) no es la plata disputada: se carga como una
     comisión, y la devuelta como un ingreso (28/11: los 15 decían «no hay nada que cargar» y Stripe quedaba con 15 de más). */
  else if (/(dispute|chargeback).*\bfee\b/i.test(descripcion)) tipo = "comision";
  else if (/chargeback|dispute/i.test(`${tipoCrudo} ${descripcion}`)) tipo = "contracargo";
  else if (/^payout/.test(tipoCrudo) || /withdrawal/i.test(descripcion)) tipo = "pase";
  else if (/fee/.test(tipoCrudo)) tipo = "comision";
  else if (/adjustment|dispute|chargeback|reserve/.test(tipoCrudo)) tipo = "ajuste";
  else tipo = monto > 0 ? "entrada" : "salida";
  const creado = Number(t.created);
  return {
    ref: `stripe:${id}`, refApp: [id, origen].filter(Boolean), cuentaId,
    fecha: Number.isFinite(creado) ? new Date(creado * 1000).toISOString() : "",
    monto: r2(monto / 100), contraparte: tipo === "cobro" ? "Cobro" : descripcion || tipoCrudo, detalle: descripcion || undefined, tipo,
    ...(texto(t.status) === "pending" ? { pendiente: true } : {}),
  };
}

/* Trust le cobra la comisión de la red en USDT, con una transferencia propia unos segundos antes o después del envío: chica y pegada a una más grande. */
const COMISION_DE_RED_MAXIMA = 15;
const MARGEN_DE_COMISION_MS = 2 * 60000;

/** Las transferencias de USDT de la billetera (la red es pública) como las ve la pantalla. El monto es lo que de verdad entró o salió. */
export function movimientosDeUsdt(ts: readonly { id: string; de: string; a: string; micro: number; ts: number }[], billetera: string, cuentaId: ID): MovimientoDelBanco[] {
  const mias = ts.filter((t) => t.id && t.micro > 0 && (t.de === billetera) !== (t.a === billetera));
  const veces = new Map<string, number>();
  return mias.map((t): MovimientoDelBanco => {
    const sale = t.de === billetera;
    const otra = sale ? t.a : t.de;
    const monto = Math.round(t.micro / 1e4) / 100;
    const n = veces.get(t.id) ?? 0;
    veces.set(t.id, n + 1);
    const comision = sale && monto <= COMISION_DE_RED_MAXIMA
      && mias.some((x) => x !== t && x.de === billetera && x.micro > t.micro && Math.abs(x.ts - t.ts) <= MARGEN_DE_COMISION_MS);
    return {
      ref: `trust:${t.id}${n ? `#${n}` : ""}`, refApp: [t.id], cuentaId, fecha: new Date(t.ts).toISOString(), monto: sale ? -monto : monto,
      contraparte: comision ? "Comisión de la red USDT" : `${sale ? "Enviado a" : "Recibido de"} ${otra.slice(0, 5)}…${otra.slice(-5)}`,
      detalle: `Billetera ${otra}`, tipo: comision ? "comision" : sale ? "salida" : "cobro",
    };
  }).filter((m) => m.monto !== 0).sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/* ---------- Cruzar con lo que la app ya tiene ---------- */

/* «otra-cuenta»: está cargado pero en otra cuenta, o sin cuenta: la plata salió de acá y la app no lo sabe (Aldana, 28/11: la devolución a Erick había
   quedado en USDT Binance y la comisión de la red, sin cuenta; salieron de USDT Trust). «otro-monto»: el cobro está, por más de lo que entró. */
export type EstadoEnLaApp = "cargado" | "parecido" | "no-se-carga" | "falta" | "en-disputa" | "otra-cuenta" | "otro-monto";

export interface MovimientoCruzado extends MovimientoDelBanco {
  estadoApp: EstadoEnLaApp;
  /* Dónde está, o por qué no se carga. */
  donde?: string;
  /* El gasto con el que se parece (para mirarlo). */
  gastoId?: ID;
  /* El movimiento entre cuentas cargado a mano con el que se reconoció. */
  traspasoId?: ID;
  /* Ya está propuesto como devolución y falta confirmarlo: se confirma ahí, no se carga como gasto. */
  enDevoluciones?: boolean;
  /* Una disputa que se perdió: lo que Stripe retiró ya no es «a ver qué pasa», se carga como gasto (aparece el botón). */
  cargableComoGasto?: boolean;
  /* Una disputa ganada cuya plata se había retirado antes del último arqueo: vuelve a la cuenta y no es un ingreso (Aldana, 28/11: los 457 de una disputa
     ganada, cargados como ingreso de «Contracargos», sumaban al resultado del mes). */
  soloCaja?: boolean;
  /* El cobro llegó y todavía no se ató a ninguna venta. */
  sinVenta?: boolean;
  /* Sólo en «otra-cuenta»: lo que hay que pasar a esta cuenta. */
  pasar?: { que: "gasto" | "devolucion"; id: ID };
  /* Sólo en «otro-monto»: el cobro y lo que se cargó de más. */
  deMas?: { pagoId: ID; monto: number };
  /* La llegada de un pase que en la app figuraba «en camino»: el banco ya la muestra, así que llegó (Aldana, 05/12: Bank of America tenía los 5.257 de
     Whop y los 1.146 de Stripe, y la app los seguía esperando: la cuenta marcaba 6.404 de más y el arqueo, de menos). Ver `llegadasQueVioElBanco`. */
  llego?: { traspasoId: ID; ref: string; fecha: string };
}

const DIA = 86400000;
const DIAS_DE_MARGEN = 4;

/* Por la referencia, o por el id del banco: el de un movimiento de Bank of America cambia al asentarse, y el asentado trae el que tenía antes (`refApp`). */
const gastoApunta = (g: Gasto, m: Pick<MovimientoDelBanco, "ref" | "refApp">) =>
  g.extra?.bancoRef === m.ref || (typeof g.extra?.plaidId === "string" && m.refApp.includes(g.extra.plaidId));

/** El gasto (o el retiro) que se cargó desde este mismo movimiento del banco. Si se cargó cuando todavía no estaba asentado y el banco no enlaza uno con el
 *  otro, es el de esa cuenta por ese monto y en esos días cuyo movimiento ya no aparece (28/12: contestar «fue un retiro» con la transferencia retenida y que
 *  al asentarse, con otro texto y otro id, la app volviera a pedirla). */
export function gastoDelMovimiento(
  e: Pick<EstadoApp, "gastos" | "procesadores">, m: MovimientoDelBanco, movs: readonly MovimientoDelBanco[], usados: ReadonlySet<ID> = new Set(),
): Gasto | undefined {
  const gastos = e.gastos ?? [];
  const suyo = gastos.find((g) => gastoApunta(g, m));
  if (suyo || m.pendiente) return suyo;
  return gastos.find((g) => g.extra?.bancoPendiente === true && !usados.has(g.id) && Math.abs(g.monto + m.monto) <= CENTAVO && cerca(fechaDePago(g), m.fecha)
    && cuentaDeGasto(g, e.procesadores) === m.cuentaId && !movs.some((x) => gastoApunta(g, x)));
}

/* Lo que puede ser una punta de un pase. Una compra, una comisión o un reembolso tienen su propio origen aunque el monto coincida. Mercury llama «cobro» a toda
   plata que entra de alguien que no reconoce: una llegada desde el Bank of America entra así. */
const PUEDE_SER_PASE: ReadonlySet<TipoDelBanco> = new Set<TipoDelBanco>(["salida", "pase", "cobro", "entrada", "otro"]);

/** El pase cargado a mano al que corresponde este movimiento del banco: confirmado (es lo que ya movió el saldo esperado), de esta cuenta del lado que toca
 *  (la que manda si sale, la que recibe si entra), el mismo monto y días cerca, sin una referencia del banco en esa punta. Si el banco nombra con seguridad a
 *  otra cuenta, no es ése (un nombre dudoso no descarta nada: Bridge y ARX figuran como Hotmart por las dudas). Entre varios, el de la fecha más cercana. */
function paseAMano(traspasos: readonly Traspaso[], m: MovimientoDelBanco, usados: ReadonlySet<ID>): Traspaso | undefined {
  const sale = m.monto < 0;
  /* Lo que retiran Stripe, Whop y Hotmart llega al Bank of America y nadie lo avisa: los retiros que la app ya anotó con ese destino (lo dio por supuesto una regla,
     no una persona) son el pase de esa llegada, igual que uno cargado a mano. */
  const llegadaSupuesta = !sale && m.cuentaId === DESTINO_DE_RETIROS.cuentaId;
  const t = Date.parse(m.fecha);
  const nombrada = cuentaDeContraparte(m.contraparte);
  const dias = (x: Traspaso) => Math.abs(Date.parse(sale ? x.fecha : x.fechaLlega ?? x.fecha) - t);
  return traspasos.filter((x) => {
    if (usados.has(x.id) || x.estado !== "confirmado") return false;
    /* La otra punta la vio su banco y ésta todavía no (05/12: los BofA → Mercury que vio llegar Mercury figuraban «Falta cargar» en el Bank of America). */
    /* «Llegó» o «salió» confirmado a mano tampoco es una referencia del banco: los 2.044 de Stripe del 1/12, que Aldana dio por llegados, seguían «Falta cargar». */
    const [estaPunta, otraPunta, aManoAca, aManoAlla] = sale ? [x.salidaRef, x.llegadaRef, SALIDA_A_MANO, LLEGADA_A_MANO] : [x.llegadaRef, x.salidaRef, LLEGADA_A_MANO, SALIDA_A_MANO];
    const vistoDelOtroLado = (!estaPunta || estaPunta === aManoAca) && Boolean(otraPunta) && otraPunta !== aManoAlla;
    if (x.origen !== "manual" && !(llegadaSupuesta && destinoSupuesto(x)) && !vistoDelOtroLado) return false;
    const [cuenta, otra, monto, moneda, ref, aMano] = sale
      ? [x.origenId, x.destinoId, x.montoSale, x.monedaSale, x.salidaRef, SALIDA_A_MANO]
      : [x.destinoId, x.origenId, x.montoLlega, x.monedaLlega, x.llegadaRef, LLEGADA_A_MANO];
    if (cuenta !== m.cuentaId || moneda !== "USD" || (ref && ref !== aMano)) return false;
    if (nombrada?.seguro && otra && nombrada.cuentaId !== otra) return false;
    if (Math.abs(monto - Math.abs(m.monto)) > 0.01) return false;
    return dias(x) <= DIAS_DE_MARGEN * DIA;
  }).sort((a, b) => dias(a) - dias(b))[0];
}

const CENTAVO = 0.011;
const ddmm = (iso: string) => { const d = diaDeNegocio(iso); return `${d.slice(8, 10)}/${d.slice(5, 7)}`; };
const familia = (nombre?: string) => (nombre ?? "").trim().split(/\s+/)[0].toLowerCase();

/** Lo que entró de menos en un cobro que no tiene comisión de pasarela (una transferencia, USDT): se cargó por lo que mandó el cliente y a la cuenta llegó
 *  menos, porque la red o su banco se quedaron con la diferencia. Sólo lo que es una comisión; una diferencia más grande es otro monto, y se mira. */
export const COMISION_DE_ENVIO_MAXIMA = (monto: number): number => Math.max(10, monto * 0.02);

/** Cada movimiento del banco con su estado en la app. */
export function cruzarConLaApp(
  e: Pick<EstadoApp, "movimientos" | "traspasos" | "gastos" | "devoluciones" | "procesadores"> & Partial<Pick<EstadoApp, "pagos" | "ventas">>, movs: readonly MovimientoDelBanco[],
): MovimientoCruzado[] {
  const cobros = new Map<string, Movimiento>((e.movimientos ?? []).map((m) => [`${m.proveedor}:${m.referencia}`, m]));
  const pases = new Set((e.traspasos ?? []).flatMap((t) => [t.salidaRef, t.llegadaRef]).filter((x): x is string => Boolean(x)));
  const devoluciones = new Map((e.devoluciones ?? []).filter((d) => d.referencia).map((d) => [d.referencia as string, d] as const));
  const usados = new Set<ID>();

  return movs.map((m): MovimientoCruzado => {
    const proveedor = m.ref.split(":")[0];
    if (m.tipo === "interno") return { ...m, estadoApp: "no-se-carga", donde: "Plata entre cuentas del mismo banco: no es ingreso ni gasto." };
    const cobro = m.refApp.map((r) => cobros.get(`${proveedor}:${r}`)).find(Boolean);
    if (cobro && m.monto > 0) {
      const atados = (e.pagos ?? []).filter((p) => p.movimientoId === cobro.id);
      const deMas = r2(atados.reduce((a, p) => a + p.monto - p.feeMonto, 0) - m.monto);
      if (SIN_COMISION.has(proveedor) && cobro.estado === "conciliado" && atados.length === 1 && atados[0].procesadorId === m.cuentaId && deMas > CENTAVO && deMas <= COMISION_DE_ENVIO_MAXIMA(m.monto)) {
        return {
          ...m, estadoApp: "otro-monto", deMas: { pagoId: atados[0].id, monto: deMas },
          donde: `El cobro está cargado por ${dinero(atados[0].monto)} y a la cuenta entraron ${dinero(m.monto)}: los otros ${dinero(deMas)} se los quedó el envío.`,
        };
      }
    }
    /* Está en Conciliación pero todavía no es de nadie: la plata ya está en la cuenta y la app no la espera. Por eso sobra. */
    if (cobro && m.monto > 0 && cobro.estado === "pendiente" && !cobro.pagoId && !(e.pagos ?? []).some((p) => p.movimientoId === cobro.id)) {
      return { ...m, estadoApp: "falta", sinVenta: true, donde: `${cobro.clienteNombre ? `El cobro de ${cobro.clienteNombre}` : "El cobro"} (${dinero(cobro.monto)}) está en Conciliación sin su venta: al atarlo, la app lo cuenta.` };
    }
    if (cobro) return { ...m, estadoApp: "cargado", donde: "Está como cobro en Conciliación." };
    if (m.refApp.some((r) => pases.has(`${proveedor}:${r}`)) || pases.has(m.ref)) return { ...m, estadoApp: "cargado", donde: "Está como movimiento entre cuentas." };
    /* Lo que ya se cargó como gasto desde este mismo movimiento (una disputa perdida, por ejemplo) está cargado, diga lo que diga la propuesta. */
    const propioAntes = gastoDelMovimiento(e, m, movs, usados);
    if (propioAntes) {
      usados.add(propioAntes.id);
      return { ...m, estadoApp: "cargado", donde: `Está como ${propioAntes.monto < 0 ? "ingreso" : propioAntes.grupo === "retiro" ? "retiro" : "gasto"}: ${propioAntes.concepto}.`, gastoId: propioAntes.id };
    }
    /* Aldana (27/10), como en la planilla de Finance: se cargan las compras de la tarjeta una por una, con su categoría; el pago son esas mismas compras
       juntas. Cargarlo además las cuenta dos veces. Uno que ya se cargó, o se repartió en compras, entró arriba como cargado. */
    if (m.tipo === "pago-tarjeta") return { ...m, estadoApp: "no-se-carga", donde: "Es el pago de la tarjeta: las compras se cargan una por una, cargarlo también las duplica." };
    /* Stripe devolviendo la plata de una disputa que se ganó: ya está en el saldo, no hay nada que cargar. */
    if (m.tipo === "contracargo" && m.monto > 0) {
      /* Si la había retirado antes del último arqueo, la cuenta ya se contó sin esa plata y ahora sobra: hay quien la carga como ingreso (28/11). */
      const cargada = (e.gastos ?? []).find((g) => !usados.has(g.id) && !g.extra?.bancoRef && Math.abs(g.monto + m.monto) <= CENTAVO && cerca(fechaDePago(g), m.fecha)
        && [m.cuentaId, undefined].includes(cuentaDeGasto(g, e.procesadores)));
      if (cargada) {
        usados.add(cargada.id);
        return cuentaDeGasto(cargada, e.procesadores)
          ? { ...m, estadoApp: "cargado", donde: `Está como ingreso: ${cargada.concepto}.`, gastoId: cargada.id }
          : { ...m, estadoApp: "otra-cuenta", gastoId: cargada.id, pasar: { que: "gasto", id: cargada.id }, donde: `«${cargada.concepto}» (${ddmm(fechaDePago(cargada))}) está cargado sin cuenta.` };
      }
      if (!movs.some((x) => x.tipo === "contracargo" && x.monto < 0 && Date.parse(x.fecha) < Date.parse(m.fecha))) {
        /* Si la disputa se había cargado como devolución, la venta ya la restó: que vuelva sí es del resultado, y se carga como ingreso. */
        const restada = m.refApp.some((r) => [`${proveedor}:${r}`, `${proveedor}:disputa:${r}`].some((k) => devoluciones.get(k)?.estado === "confirmada"));
        if (restada) return { ...m, estadoApp: "falta", cargableComoGasto: true, donde: "Stripe devolvió la plata de una disputa que estaba cargada como devolución: cargala como ingreso." };
        return { ...m, estadoApp: "falta", soloCaja: true, donde: "Stripe devolvió la plata de una disputa que se ganó. La había retirado antes del último arqueo, así que la cuenta no la esperaba: anotala sólo en la caja (no es un ingreso)." };
      }
    }
    if (m.tipo === "contracargo" && m.monto > 0) return { ...m, estadoApp: "no-se-carga", donde: "Stripe devolvió la plata de una disputa que se ganó: no hay nada que cargar." };
    const devuelta = m.refApp.flatMap((r) => [`${proveedor}:${r}`, `${proveedor}:disputa:${r}`, `${proveedor}:reembolso:${r}`]).map((k) => devoluciones.get(k)).find(Boolean);
    /* Una disputa de Stripe que todavía no se decidió (propuesta) o que ya se resolvió sin ser una devolución confirmada (se ganó, o se perdió y se
       cargó como gasto). Una devolución confirmada sigue el camino de siempre. */
    const disputa = devuelta && devuelta.estado !== "confirmada" ? disputaDe(devuelta) : null;
    if (devuelta && disputa) {
      if (devuelta.estado === "propuesta") {
        if (disputa === "en-disputa") return { ...m, estadoApp: "en-disputa", donde: AVISO_EN_DISPUTA };
        if (disputa === "ganada") return { ...m, estadoApp: "no-se-carga", donde: AVISO_GANADA };
        return { ...m, estadoApp: "falta", cargableComoGasto: true, donde: "Se perdió la disputa: Stripe se quedó con la plata. Cargala como gasto." };
      }
      if (disputa === "ganada") return { ...m, estadoApp: "no-se-carga", donde: AVISO_GANADA };
      if (disputa === "perdida") return { ...m, estadoApp: "cargado", donde: "Se perdió la disputa y ya está cargada." };
    }
    if (devuelta) {
      const demas = r2(Math.abs(m.monto) - devuelta.monto);
      const que = m.tipo === "contracargo" ? "contracargo" : "reembolso";
      const comision = demas > 0.01 ? ` (de US$ ${devuelta.monto.toLocaleString("es-AR")}; la pasarela retiró US$ ${demas.toLocaleString("es-AR")} más en comisiones: cargalas como gasto)` : "";
      /* Una propuesta todavía no movió el saldo esperado: hasta que se confirma, el saldo sigue sin dar. */
      if (devuelta.estado === "propuesta") return { ...m, estadoApp: "falta", enDevoluciones: true, donde: `Ya está propuesto como ${que}${comision}: confirmalo en Finanzas, paso «Atar los cobros y los reembolsos».` };
      if (devuelta.estado === "ignorada") return { ...m, estadoApp: "no-se-carga", donde: `Se descartó como ${que} en Devoluciones.` };
      return { ...m, estadoApp: "cargado", donde: `Está como ${que}${comision}.` };
    }
    if (m.tipo === "contracargo") return { ...m, estadoApp: "falta", donde: "El contracargo todavía no está como devolución: aparece con «Sincronizar» para confirmarlo en Devoluciones." };
    /* Un pase cargado a mano no trae la referencia del banco. «Cargado» y no «Parece cargado»: ya bajó el saldo esperado de esta cuenta, así que no queda nada por
       cargar ni por confirmar, y en «Parecido» quedaría para siempre en Pendiente. Si el pase era de otro movimiento, ese otro sigue en «Falta»: la plata no se esconde. */
    if (PUEDE_SER_PASE.has(m.tipo)) {
      const pase = paseAMano(e.traspasos ?? [], m, usados);
      if (pase) {
        usados.add(pase.id);
        const otra = e.procesadores.find((p) => p.id === (m.monto < 0 ? pase.destinoId : pase.origenId))?.nombre;
        const dia = diaDeNegocio(m.monto < 0 ? pase.fecha : pase.fechaLlega ?? pase.fecha);
        const como = pase.origen === "manual" ? ", cargado a mano" : m.monto < 0 && pase.llegadaRef && !pase.salidaRef ? ` (lo vio llegar ${otra ?? "la otra cuenta"})` : " (se dio por llegado cuando salió)";
        const llego = m.monto > 0 && esperaLlegada(pase) ? { llego: { traspasoId: pase.id, ref: m.ref, fecha: m.fecha } } : {};
        return { ...m, estadoApp: "cargado", donde: `Está como movimiento entre cuentas${como}: ${m.monto < 0 ? "a" : "desde"} ${otra ?? "otra cuenta"} (${dia.slice(8, 10)}/${dia.slice(5, 7)}).${llego.llego ? " Figuraba en camino: ya llegó." : ""}`, traspasoId: pase.id, ...llego };
      }
    }
    /* Una devolución cargada a mano (USDT, una transferencia) no trae la referencia del banco. */
    const devolucionAMano = m.monto < 0 && (m.tipo === "salida" || m.tipo === "reembolso" || m.tipo === "otro")
      ? (e.devoluciones ?? []).filter((d) => d.estado === "confirmada" && !d.referencia && !usados.has(d.id) && Math.abs(d.monto + m.monto) <= CENTAVO && cerca(d.fecha, m.fecha)) : [];
    const suya = devolucionAMano.find((d) => d.procesadorId === m.cuentaId);
    if (suya) { usados.add(suya.id); return { ...m, estadoApp: "cargado", donde: `Está como devolución${deQuien(e, suya.ventaId)} (${ddmm(suya.fecha)}).` }; }
    /* Algo que alguien cargó a mano: el mismo monto, de esa cuenta, en esos días. Se ofrece mirarlo, no se da por hecho. */
    if (m.tipo !== "cobro" && m.tipo !== "pase") {
      const t = Date.parse(m.fecha);
      const parecido = (e.gastos ?? []).find((g) => {
        if (usados.has(g.id) || g.extra?.bancoRef) return false;
        if (cuentaDeGasto(g, e.procesadores) !== m.cuentaId) return false;
        if (Math.abs(Math.abs(g.monto) - Math.abs(m.monto)) > CENTAVO) return false;
        if ((g.monto < 0) !== (m.monto > 0)) return false;
        /* Lo que se le devolvió a quien lo pagó de su bolsillo salió de la cuenta el día de la devolución. */
        return Math.abs(Date.parse(bolsilloDe(g) ? fechaDePago(g) : g.fecha) - t) <= DIAS_DE_MARGEN * DIA;
      });
      /* Un pago al equipo ya cargado (desde la liquidación o a mano, con su nombre) es ése: ya resta de la caja una vez. Mostrarlo como pendiente con «Cargar
         como gasto» invitaba a cargarlo de nuevo (Aldana, 05/12: los 13 sueldos de noviembre que salieron de Mercury; «¿se descuentan dos veces?»). */
      const puso = parecido ? bolsilloDe(parecido) : null;
      if (parecido && puso && m.monto < 0 && coincideConNombre(m.contraparte, puso.nombre)) {
        usados.add(parecido.id);
        return { ...m, estadoApp: "cargado", gastoId: parecido.id, donde: `Es la devolución a ${puso.nombre} de «${parecido.concepto}» (${ddmm(fechaDePago(parecido))}), que pagó de su bolsillo. No se carga de nuevo.` };
      }
      if (parecido && m.monto < 0 && (esPagoDeEquipo(parecido) || coincideConNombre(m.contraparte, parecido.proveedor ?? ""))) {
        usados.add(parecido.id);
        const dia = diaDeNegocio(fechaDePago(parecido));
        return { ...m, estadoApp: "cargado", gastoId: parecido.id, donde: `Está como ${esPagoDeEquipo(parecido) ? "pago al equipo" : "gasto"}: «${parecido.concepto}» (${dia.slice(8, 10)}/${dia.slice(5, 7)}). Ya resta de la caja una sola vez: no se carga de nuevo.` };
      }
      if (parecido) { usados.add(parecido.id); return { ...m, estadoApp: "parecido", donde: `Parece ser «${parecido.concepto}» (${diaDeNegocio(parecido.fecha).slice(8, 10)}/${diaDeNegocio(parecido.fecha).slice(5, 7)}).`, gastoId: parecido.id }; }
    }
    /* Está cargado, pero la app no sabe que salió de acá: en otra cuenta, o sin cuenta. No se da por hecho (puede ser otra cosa por la misma plata): se
       ofrece pasarlo. De los gastos, sólo los que no dicen la cuenta o están en una hermana (USDT Binance por USDT Trust): por lo que cuesta, dos gastos
       iguales en dos cuentas son comunes. */
    if (m.tipo !== "pase" && m.tipo !== "cobro" && m.tipo !== "cashback") {
      const nombre = (id?: ID) => e.procesadores.find((p) => p.id === id)?.nombre;
      const ajena = devolucionAMano[0];
      if (ajena) {
        usados.add(ajena.id);
        const enCual = nombre(ajena.procesadorId);
        return {
          ...m, estadoApp: "otra-cuenta", pasar: { que: "devolucion", id: ajena.id },
          donde: `La devolución${deQuien(e, ajena.ventaId)} (${ddmm(ajena.fecha)}) está cargada ${enCual ? `en ${enCual}` : "sin cuenta"}.`,
        };
      }
      const gastoAjeno = (e.gastos ?? []).find((g) => {
        if (usados.has(g.id) || g.extra?.bancoRef || g.extra?.traspasoId || g.extra?.liquidacionId || noSalioDeLaCaja(g)) return false;
        if (Math.abs(g.monto + m.monto) > CENTAVO || !cerca(fechaDePago(g), m.fecha)) return false;
        const cuenta = cuentaDeGasto(g, e.procesadores);
        return !cuenta || (cuenta !== m.cuentaId && familia(nombre(cuenta)) === familia(nombre(m.cuentaId)));
      });
      if (gastoAjeno) {
        usados.add(gastoAjeno.id);
        const enCual = nombre(cuentaDeGasto(gastoAjeno, e.procesadores));
        return {
          ...m, estadoApp: "otra-cuenta", gastoId: gastoAjeno.id, pasar: { que: "gasto", id: gastoAjeno.id },
          donde: `«${gastoAjeno.concepto}» (${ddmm(fechaDePago(gastoAjeno))}) está cargado ${enCual ? `en ${enCual}` : "sin cuenta"}.`,
        };
      }
    }
    return { ...m, estadoApp: "falta" };
  });
}

const cerca = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= DIAS_DE_MARGEN * DIA;
const deQuien = (e: Partial<Pick<EstadoApp, "ventas">>, ventaId?: ID) => {
  const quien = e.ventas?.find((v) => v.id === ventaId)?.contactoNombre;
  return quien ? ` de ${quien}` : "";
};

/** Lo que falta cargar: cuántos movimientos y cuánto sube o baja el saldo. Lo pendiente no cuenta (el banco todavía no lo asentó), salvo en Stripe: su saldo
 *  ya suma lo que está por liberarse. */
export function resumenDeLoQueFalta(movs: readonly MovimientoCruzado[]): { n: number; sale: number; entra: number } {
  let n = 0, sale = 0, entra = 0;
  for (const m of movs) {
    if (m.estadoApp !== "falta" || (m.pendiente && !m.ref.startsWith("stripe:"))) continue;
    n++;
    if (m.monto < 0) sale += -m.monto; else entra += m.monto;
  }
  return { n, sale: r2(sale), entra: r2(entra) };
}

/** Los pases que figuraban en camino y el banco ya muestra llegados: lo que hay que guardar en cada uno (la referencia y el día del banco). */
export function llegadasQueVioElBanco(movs: readonly MovimientoCruzado[]): { id: ID; cambios: Partial<Traspaso> }[] {
  return movs.flatMap((m) => (m.llego && !m.pendiente ? [{ id: m.llego.traspasoId, cambios: { todaviaNoLlego: false, llegadaRef: m.llego.ref, fechaLlega: m.llego.fecha } }] : []));
}

/** Las compras de la tarjeta que todavía no están. El banco no las muestra por su API (sólo el pago), así que lo que se ve es hasta qué día llegan las cargas
 *  en masa y cuánto se pagó de la tarjeta después: esa plata ya bajó el saldo real y todavía no bajó el esperado. Vale cualquier carga en masa de esta cuenta
 *  o sin cuenta, no sólo la del export (`extra.tarjeta`): pegada sin los títulos del banco, una compra no dice que fue con tarjeta (Aldana, 27–31/10). Tampoco
 *  se compara el pago contra las compras, por lo mismo. Null si no falta nada. */
export function comprasDeTarjetaQueFaltan(
  e: Pick<EstadoApp, "gastos" | "procesadores">, movs: readonly MovimientoCruzado[],
): { cargadasHasta: string | null; pagado: number } | null {
  /* Si el banco trae las compras, cada una ya está en la lista con su estado. */
  if (movs.some((m) => m.tipo === "compra-credito")) return null;
  const pagos = movs.filter((m) => m.tipo === "pago-tarjeta" && m.estadoApp === "no-se-carga" && !m.pendiente);
  if (pagos.length === 0) return null;
  const cargadasHasta = (e.gastos ?? []).reduce<string | null>((max, g) => {
    if (!(g.monto > 0) || !(g.extra?.tarjeta || g.extra?.cargaMasiva)) return max;
    const cuenta = cuentaDeGasto(g, e.procesadores);
    if (cuenta && cuenta !== pagos[0].cuentaId) return max;
    const dia = diaDeNegocio(fechaDePago(g));
    return max === null || dia > max ? dia : max;
  }, null);
  const pagado = r2(pagos.reduce((a, m) => (cargadasHasta === null || diaDeNegocio(m.fecha) > cargadasHasta ? a + Math.abs(m.monto) : a), 0));
  return pagado > 0 ? { cargadasHasta, pagado } : null;
}

/** Lo que se le pone al asistente de gastos para cargar este movimiento: el concepto, el monto, el día y la cuenta ya puestos. */
export function borradorDesdeElBanco(
  m: MovimientoDelBanco & Pick<Partial<MovimientoCruzado>, "cargableComoGasto">, nombreDeLaCuenta: string, comoIngreso: boolean,
): {
  concepto: string; monto: string; fecha: string; cuenta: string; ingreso: boolean; bancoRef: string; proveedor: string; notas: string; bancoId?: string; bancoPendiente?: boolean;
  categoria?: string; grupo?: GrupoGasto; categoriaElegida?: boolean;
} {
  /* La plata de una disputa que volvió no es un ingreso (arranca «sólo en la caja»), salvo que la disputa se hubiera cargado como devolución. */
  const vuelveDeDisputa = m.tipo === "contracargo" && m.monto > 0 && !m.cargableComoGasto;
  const abs = Math.abs(m.monto);
  const concepto = m.tipo === "cashback" ? "Cashback Mercury" : m.tipo === "pago-tarjeta" ? "Pago de la tarjeta de crédito Mercury"
    : vuelveDeDisputa ? "Disputa ganada: Stripe devolvió la plata" : m.tipo === "contracargo" ? "Contracargo perdido en Stripe" : m.contraparte || TEXTO_DEL_TIPO[m.tipo];
  return {
    concepto, monto: abs.toLocaleString("es-AR", { minimumFractionDigits: Number.isInteger(abs) ? 0 : 2, maximumFractionDigits: 2 }),
    fecha: m.fecha, cuenta: nombreDeLaCuenta, ingreso: comoIngreso, bancoRef: m.ref,
    ...(m.ref.startsWith("bofa:") && m.refApp[0] ? { bancoId: m.refApp[0] } : {}), ...(m.pendiente && m.ref.startsWith("bofa:") ? { bancoPendiente: true } : {}),
    ...(vuelveDeDisputa ? { categoria: CATEGORIA_DISPUTA_GANADA, grupo: "caja" as const, categoriaElegida: true } : {}),
    proveedor: m.tipo === "cashback" || m.tipo === "pago-tarjeta" ? "Mercury" : m.tipo === "contracargo" ? "Stripe" : m.contraparte,
    notas: [
      `Del movimiento del banco del ${diaDeNegocio(m.fecha).slice(8, 10)}/${diaDeNegocio(m.fecha).slice(5, 7)}`,
      m.tipo === "pago-tarjeta" ? "Es lo que se pagó de la tarjeta: son compras de esos días (se reparten cuando se vean una por una)" : "", m.detalle,
    ].filter(Boolean).join(" · "),
  };
}
