import { estadoDeDisputaStripe } from "./disputas";
import { createHmac } from "node:crypto";
import type { Moneda, ProveedorPasarela } from "./types";
import { cuentaDeContraparteEnMercury, type Punta } from "./traspasos";
import type { ReembolsoCrudo } from "./reembolsos";
import { MOTIVO_LIQUIDACION_PROBABLE } from "./motivos";
import { clasificarMercury, reglasExtraDeEntorno, type ResumenMercury } from "./mercury";
import { movimientoDeMercury, movimientoDeStripe, movimientosDeUsdt, type MovimientoDelBanco } from "./movimientos-del-banco";
import { FUENTES_DE_SALDO, saldoDeBilleteraEn, type ErrorDeSaldo, type PendientesDeBanco, type RespuestaDeSaldos, type SaldoReal, type Transferencia } from "./saldos-reales";
import { money } from "./format";
import { saldoDeBofa } from "./plaid-servidor";

/* ==================================================================
   Los adaptadores de cada pasarela, del lado del servidor.

   Cada una devuelve lo mismo con otro nombre y en otra unidad: Stripe
   habla en centavos, Hotmart en milisegundos, Binance devuelve los
   depósitos sin dueño. Acá se traduce todo a un solo formato y el resto de la app
   no vuelve a saber de dónde vino la plata.

   Docs:
   - Stripe        https://docs.stripe.com/api/charges/list
   - dLocal        https://docs.dlocal.com/reference/retrieve-a-payment
   - Mercury       https://docs.mercury.com/reference/get-transactions
   - Binance       https://developers.binance.com/docs/wallet/capital/deposite-history
   - Tronscan      https://docs.tronscan.org/api-endpoints/account-and-transfer
   - Hotmart       https://developers.hotmart.com/docs/en/v1/sales/sales-history/
   - Whop          https://dev.whop.com/api-reference
   - Mercado Pago  https://www.mercadopago.com.ar/developers/es/reference/payments/_payments_search/get
   ================================================================== */

export interface MovimientoApi {
  /* Casi siempre queda "pendiente" y lo define quien guarda. Se llena acá
     sólo cuando ya sabemos que ese cobro no hay que conciliarlo. */
  estado?: "pendiente" | "ignorado";
  /* Si entra ignorado, por qué. */
  motivo?: string;
  proveedor: ProveedorPasarela;
  referencia: string;
  monto: number;
  moneda: Moneda;
  fee: number;
  neto: number;
  fecha: string;
  clienteNombre?: string;
  clienteEmail?: string;
  clienteTelefono?: string;
  metodo?: string;
  descripcion?: string;
  /* Lo que pagó en otra moneda, si la pasarela no lo da en dólares (ver Movimiento.brutoOriginal). */
  brutoOriginal?: string;
}

/* Para la sync: qué cobros necesitan que se pida su detalle (los que ya
   están completos en la base no) y dónde anotar lo que salió mal sin
   frenar al resto. */
export interface OpcionesListar {
  necesitaDetalle?: (m: MovimientoApi) => boolean;
  avisos?: string[];
  /* Lo que conviene saber de lo que trajo la pasarela y no es un error (Whop sin cobros nuevos): viaja aparte para no confundirse con una
     falla y para que una pasarela que simplemente no vendió no tumbe pruebas ni asuste. */
  diagnosticos?: string[];
  /* Dónde anotar la plata que pasó entre cuentas propias (el depósito de
     una pasarela en el banco): no es un cobro, es la punta de un pase
     (lib/traspasos.ts). */
  puntas?: Punta[];
  /* Dónde anotar la plata que la pasarela dice que devolvió a un cliente: no
     es un cobro, se propone como devolución (lib/reembolsos.ts). Si no se
     pasa, no se piden. */
  reembolsos?: ReembolsoCrudo[];
  /* Mercury: lo que se dejó afuera y por qué (pending, internos, anulados). */
  mercury?: ResumenMercury;
  /* La revisión de cada 5 minutos o la del botón «Buscar pagos nuevos» (lib/cobros-al-dia-servidor.ts): mira pocos días, así que «no trajo
     cobros en 48 horas» no dice nada (un fin de semana sin ventas) y no se anota; lo sigue diciendo el cron completo de cada hora. */
  revisionRapida?: boolean;
}

export const dinero = (n: number) => Math.round(n * 100) / 100;
export const moneda = (s?: string): Moneda => (s ?? "").toUpperCase() === "ARS" ? "ARS" : "USD";

type Obj = Record<string, unknown>;
const txt = (v: unknown): string | undefined => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
/* Un número que vino de verdad: null, "" o undefined no son 0. */
const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/* "visa" -> "Visa", "american_express" -> "American Express". */
const marca = (s?: string): string | undefined =>
  s ? s.replace(/[_-]+/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()).replace(/\bAmex\b/i, "American Express") : undefined;

/* "Tarjeta Visa ···4242", con la billetera si pagó con Apple Pay o Google Pay. */
function tarjeta(marcaCruda?: string, ultimos?: string, billetera?: string): string {
  const b = billetera ? ({ apple_pay: "Apple Pay", google_pay: "Google Pay", link: "Link", samsung_pay: "Samsung Pay" } as Record<string, string>)[billetera] ?? marca(billetera) : undefined;
  return [`Tarjeta${marcaCruda ? ` ${marca(marcaCruda)}` : ""}${ultimos ? ` ···${ultimos}` : ""}`, b].filter(Boolean).join(" · ");
}

/* De a pocos a la vez: cada pasarela tiene su límite de pedidos. */
async function enTandas<T>(items: T[], tanda: number, f: (x: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += tanda) await Promise.all(items.slice(i, i + tanda).map(f));
}

/* Ventana por defecto: 60 días. Alcanza para las cuotas del mes y para
   las que se atrasaron, sin traer años de historia en cada click. */
function desdeHasta(url: URL) {
  const dias = Number(url.searchParams.get("dias") ?? 60);
  const hasta = new Date();
  const desde = new Date(hasta.getTime() - Math.min(Math.max(dias, 1), 365) * 86400000);
  return { desde, hasta };
}

export async function json(r: Response): Promise<Record<string, unknown>> {
  const texto = await r.text();
  try { return JSON.parse(texto) as Record<string, unknown>; }
  catch { return { crudo: texto.slice(0, 300) }; }
}

/* Cuando una plataforma dice que no, el error tiene que decir QUÉ dijo:
   el status HTTP y su mensaje. "X rechazó la consulta" no sirve para
   arreglar nada. Nunca se incluyen nuestras claves, sólo su respuesta. */
export function rechazo(quien: string, r: Response, data: Record<string, unknown>): Error {
  const candidato = data.message ?? data.error_description ?? data.error ?? data.msg
    ?? data.errors ?? data.detail ?? data.crudo;
  const texto = typeof candidato === "string"
    ? candidato
    : JSON.stringify(candidato ?? data);
  return new Error(`${quien} respondió ${r.status}: ${texto.slice(0, 240)}`);
}

/* ---------- Stripe ---------- */

/* Quién pagó: lo que cargó en el checkout y, si falta algo, lo que Stripe
   sabe del cliente. `sesion` son los datos de la sesión del checkout,
   cuando el aviso vino por ahí. */
function pagadorStripe(c: Obj, sesion?: Obj): { nombre?: string; email?: string; telefono?: string } {
  const b = (c.billing_details ?? {}) as Obj;
  const cliente = (c.customer && typeof c.customer === "object" ? c.customer : {}) as Obj;
  const s = sesion ?? {};
  return {
    nombre: txt(b.name) ?? txt(s.name) ?? txt(cliente.name),
    email: (txt(b.email) ?? txt(c.receipt_email) ?? txt(s.email) ?? txt(cliente.email))?.toLowerCase(),
    telefono: txt(b.phone) ?? txt(s.phone) ?? txt(cliente.phone),
  };
}

/* Cómo pagó dentro de Stripe: tarjeta (con Apple Pay o Link), débito ACH,
   transferencia, Klarna… */
function metodoStripe(c: Obj): string | undefined {
  const d = (c.payment_method_details ?? {}) as Obj;
  const tipo = txt(d.type);
  if (!tipo) return undefined;
  if (tipo === "card") {
    const t = (d.card ?? {}) as Obj;
    return tarjeta(txt(t.brand), txt(t.last4), txt((t.wallet as Obj | undefined)?.type));
  }
  const nombres: Record<string, string> = {
    us_bank_account: "Débito bancario (ACH)", ach_debit: "Débito bancario (ACH)", ach_credit_transfer: "Transferencia ACH",
    customer_balance: "Transferencia bancaria", link: "Link", klarna: "Klarna", affirm: "Affirm",
    afterpay_clearpay: "Afterpay", cashapp: "Cash App", paypal: "PayPal", sepa_debit: "Débito SEPA",
  };
  return nombres[tipo] ?? marca(tipo);
}

/* El cobro de Stripe es siempre el cargo (ch_ o py_): es el que tiene la
   comisión, en su balance_transaction. */
function deCargoStripe(c: Obj, sesion?: Obj): MovimientoApi {
  const bt = (c.balance_transaction && typeof c.balance_transaction === "object" ? c.balance_transaction : null) as Obj | null;
  const monto = dinero(Number(c.amount ?? 0) / 100);
  const fee = dinero((num(bt?.fee) ?? 0) / 100);
  const neto = num(bt?.net);
  const quien = pagadorStripe(c, sesion);
  return {
    metodo: metodoStripe(c),
    proveedor: "stripe",
    referencia: String(c.id),
    monto, fee,
    neto: neto !== undefined ? dinero(neto / 100) : dinero(monto - fee),
    moneda: moneda(c.currency as string),
    fecha: new Date(Number(c.created ?? 0) * 1000).toISOString(),
    clienteNombre: quien.nombre,
    clienteEmail: quien.email,
    clienteTelefono: quien.telefono,
    descripcion: txt(c.description),
  };
}

export async function stripe(desde: Date): Promise<MovimientoApi[]> {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return [];
  const salida: MovimientoApi[] = [];
  let despuesDe: string | undefined;
  /* Stripe devuelve de a 100: se sigue pidiendo mientras haya más. */
  for (let pagina = 0; pagina < 10; pagina++) {
    const q = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(desde.getTime() / 1000)) });
    q.append("expand[]", "data.balance_transaction");
    q.append("expand[]", "data.customer");
    if (despuesDe) q.set("starting_after", despuesDe);
    const r = await fetch(`https://api.stripe.com/v1/charges?${q}`, {
      headers: { Authorization: `Bearer ${clave}` }, cache: "no-store",
    });
    const data = await json(r);
    if (!r.ok) throw rechazo("Stripe", r, data);
    const filas = (data.data ?? []) as Obj[];
    salida.push(...filas.filter((c) => c.status === "succeeded" && !c.refunded).map((c) => deCargoStripe(c)));
    if (!data.has_more || filas.length === 0) break;
    despuesDe = String(filas[filas.length - 1].id);
  }
  return salida;
}

/* Los retiros de Stripe al banco no son cobros: son la SALIDA de un pase
   entre cuentas propias (lib/traspasos.ts). Stripe sabe cuándo lo mandó;
   la llegada la ve el banco. Un retiro negativo es Stripe debitando del
   banco: plata que le llega. */
export function puntaDeRetiroStripe(p: Record<string, unknown>): Punta | null {
  const estado = String(p.status ?? "");
  if (estado === "failed" || estado === "canceled") return null;
  const monto = dinero(Number(p.amount ?? 0) / 100);
  const creado = Number(p.created ?? 0);
  if (!monto || !p.id || !(creado > 0)) return null;
  /* Stripe dice qué día llega al banco (`arrival_date`, a medianoche UTC): hasta ese día la plata está en camino y la cuenta de destino no la
     tiene. Se guarda a las 12 de Argentina de ese día (como lo cargado a mano): contando esa noche ya llegó. Sin eso se daba por llegada el día que
     Stripe la mandó, y un arqueo hecho al otro día marcaba de menos en la cuenta de destino. */
  const llegada = Number(p.arrival_date ?? 0);
  const llegaEl = monto > 0 && llegada > 0 ? `${new Date(llegada * 1000).toISOString().slice(0, 10)}T15:00:00.000Z` : undefined;
  return {
    lado: monto > 0 ? "salida" : "llegada",
    cuentaId: procesadorDe("stripe"),
    monto: Math.abs(monto),
    moneda: moneda(p.currency as string),
    fecha: new Date(creado * 1000).toISOString(),
    ref: `stripe:${String(p.id)}`,
    contraparte: txt(p.statement_descriptor) ?? txt(p.description),
    seguro: true,
    ...(llegaEl ? { llegaEl } : {}),
  };
}

export async function retirosDeStripe(desde: Date): Promise<Punta[]> {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return [];
  const salida: Punta[] = [];
  let despuesDe: string | undefined;
  for (let pagina = 0; pagina < 5; pagina++) {
    const q = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(desde.getTime() / 1000)) });
    if (despuesDe) q.set("starting_after", despuesDe);
    const r = await fetch(`https://api.stripe.com/v1/payouts?${q}`, {
      headers: { Authorization: `Bearer ${clave}` }, cache: "no-store",
    });
    const data = await json(r);
    if (!r.ok) throw rechazo("Stripe (retiros)", r, data);
    const filas = (data.data ?? []) as Obj[];
    for (const f of filas) { const x = puntaDeRetiroStripe(f); if (x) salida.push(x); }
    if (!data.has_more || filas.length === 0) break;
    despuesDe = String(filas[filas.length - 1].id);
  }
  return salida;
}

/* ---------- Hotmart ---------- */

/* Hotmart pagina con un cursor: se sigue pidiendo hasta que no haya
   próxima página, con un tope para no quedarse dando vueltas. */
/* Hotmart contesta 400 («misconfigured parameter») sin decir cuál: desde el 21/10 no entraba ningún cobro de Hotmart a la app. No hay forma
   de saber qué parámetro le molesta (el rango, el tamaño de la página), así que si el pedido normal falla con 400 se vuelve a pedir sin la fecha
   de fin y sin el tamaño de página, y se sigue con el primero que Hotmart acepte. Con otro error (login, red, 5xx) no se reintenta. */
async function paginasHotmart(
  ruta: string, parametros: Record<string, string>, token: string,
): Promise<Record<string, never>[]> {
  const sinFin = Object.fromEntries(Object.entries(parametros).filter(([k]) => k !== "end_date"));
  const intentos: { params: Record<string, string>; max: string | null }[] = [
    { params: parametros, max: "100" }, { params: sinFin, max: "100" }, { params: parametros, max: null }, { params: sinFin, max: null },
  ];
  let primero: unknown;
  for (const { params, max } of intentos) {
    try {
      return await paginasHotmartCon(ruta, params, token, max);
    } catch (err) {
      primero ??= err;
      if (!(err instanceof Error) || !/respondió 400/.test(err.message)) throw err;
    }
  }
  throw primero;
}

async function paginasHotmartCon(
  ruta: string, parametros: Record<string, string>, token: string, maxResultados: string | null,
): Promise<Record<string, never>[]> {
  const items: Record<string, never>[] = [];
  let cursor: string | undefined;
  for (let pagina = 0; pagina < 20; pagina++) {
    const q = new URLSearchParams({ ...parametros, ...(maxResultados ? { max_results: maxResultados } : {}) });
    if (cursor) q.set("page_token", cursor);
    const r = await fetch(`https://developers.hotmart.com/payments/api/v1/${ruta}?${q}`, {
      /* Sin Content-Type, Hotmart contesta 400 aunque sea un GET. */
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      cache: "no-store",
    });
    const data = await json(r);
    if (!r.ok) throw rechazo(`Hotmart (${ruta})`, r, data);
    items.push(...((data.items ?? []) as Record<string, never>[]));
    cursor = (data.page_info as { next_page_token?: string } | undefined)?.next_page_token;
    if (!cursor) break;
  }
  return items;
}

function metodoHotmart(tipo?: string, cuotas?: number): string | undefined {
  if (!tipo) return undefined;
  const nombres: Record<string, string> = {
    CREDIT_CARD: "Tarjeta", PIX: "PIX", BILLET: "Boleto", PAYPAL: "PayPal", GOOGLE_PAY: "Google Pay",
    APPLE_PAY: "Apple Pay", DIRECT_DEBIT: "Débito", HOTCARD: "Hotcard", SAMSUNG_PAY: "Samsung Pay",
  };
  const base = nombres[tipo] ?? marca(tipo.toLowerCase());
  return cuotas && cuotas > 1 ? `${base} en ${cuotas} cuotas` : base;
}

/* El token de Hotmart (client credentials); null si no hay claves. */
async function tokenHotmart(): Promise<string | null> {
  const id = process.env.HOTMART_CLIENT_ID;
  const secreto = process.env.HOTMART_CLIENT_SECRET;
  const basic = process.env.HOTMART_BASIC;
  if (!id || !secreto || !basic) return null;

  const auth = await fetch(
    `https://api-sec-vlc.hotmart.com/security/oauth/token?grant_type=client_credentials&client_id=${id}&client_secret=${secreto}`,
    {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      cache: "no-store",
    },
  );
  const tok = await json(auth);
  if (!auth.ok) throw rechazo("Hotmart (login)", auth, tok);
  return tok.access_token as string;
}

export async function hotmart(desde: Date, hasta: Date): Promise<MovimientoApi[]> {
  const token = await tokenHotmart();
  if (!token) return [];

  /* Sin filtro de estado, Hotmart devuelve sólo APPROVED y COMPLETE, que
     es justo la plata que entró. Filtrar por APPROVED dejaba afuera las
     compras ya completadas. */
  const rango = { start_date: String(desde.getTime()), end_date: String(hasta.getTime()) };

  const [ventas, comisiones] = await Promise.all([
    paginasHotmart("sales/history", rango, token),
    /* La comisión no viene en el historial: va en otro endpoint. Es lo
       que le queda al productor después de Hotmart, coproductores y
       afiliados — o sea, la plata que efectivamente llega. */
    paginasHotmart("sales/commissions", { ...rango, commission_as: "PRODUCER" }, token).catch(() => []),
  ]);

  const netoPorTransaccion = new Map<string, number>();
  for (const c of comisiones) {
    const lista = (c.commissions ?? []) as { commission?: { value?: number }; source?: string }[];
    const nuestra = lista.find((x) => x.source === "PRODUCER")?.commission?.value;
    if (nuestra !== undefined) netoPorTransaccion.set(String(c.transaction ?? ""), Number(nuestra));
  }

  return ventas.map((it) => movimientoDeHotmart(it, netoPorTransaccion)).filter((m) => m.referencia && m.monto > 0);
}

/** ¿El precio vino en la moneda del comprador y no en una que la app maneja? Hotmart cobra en la moneda de cada país (pesos colombianos,
 *  soles, pesos mexicanos…): «3.320.400» de Juan Camilo Salgado son pesos colombianos, no dólares. */
const enOtraMoneda = (codigo?: string) => Boolean(codigo) && !["USD", "ARS"].includes(String(codigo).toUpperCase());

/** Una venta de Hotmart como cobro. La comisión del productor (`neto`, de sales/commissions) viene en dólares; el precio, en la moneda del
 *  comprador. Si es otra moneda, el bruto en dólares no se sabe: el cobro entra con lo que llega (el neto), la comisión queda «sin saber»
 *  (0) y lo que pagó va en `brutoOriginal`: al atarlo al pago que cargó el closer, la comisión real es ese pago menos lo que llegó. Antes entraba el precio como si fueran dólares
 *  y la comisión daba 100% (Aldana, 05/11: un cobro de «US$ 3.320.400» con comisión de US$ 3.319.461); atarlo le hubiera puesto a un pago
 *  de US$ 1.000 una comisión de casi US$ 1.000. Sin neto, no entra: no hay ningún número en dólares. */
export function movimientoDeHotmart(it: Record<string, never>, netoPorTransaccion: ReadonlyMap<string, number>): MovimientoApi {
  const compra = (it.purchase ?? {}) as Record<string, never>;
  const precio = (compra.price ?? {}) as { value?: number; currency_code?: string };
  const referencia = String(compra.transaction ?? "");
  const nuestra = netoPorTransaccion.get(referencia);
  const otra = enOtraMoneda(precio.currency_code);
  const enSuMoneda = dinero(Number(precio.value ?? 0));
  const monto = otra ? (nuestra !== undefined ? dinero(nuestra) : 0) : enSuMoneda;
  const neto = nuestra !== undefined ? dinero(nuestra) : monto;
  const comprador = (it.buyer ?? {}) as { name?: string; email?: string; phone?: string; checkout_phone?: string };
  const pago = (compra.payment ?? {}) as { type?: string; installments_number?: number };
  const producto = (it.product ?? {}) as { name?: string };
  const original = otra ? `${enSuMoneda.toLocaleString("es-AR")} ${String(precio.currency_code).toUpperCase()}` : "";
  return {
    proveedor: "hotmart" as const,
    referencia,
    monto, fee: otra ? 0 : dinero(Math.max(monto - neto, 0)), neto,
    moneda: otra ? "USD" : moneda(precio.currency_code),
    /* La fecha que importa es cuándo se aprobó el pago, no cuándo se
       generó la orden: un boleto puede aprobarse días después. */
    fecha: new Date(Number(compra.approved_date ?? compra.order_date ?? Date.now())).toISOString(),
    clienteNombre: comprador.name ?? undefined,
    clienteEmail: comprador.email?.toLowerCase(),
    clienteTelefono: txt(comprador.phone) ?? txt(comprador.checkout_phone),
    metodo: metodoHotmart(pago.type, pago.installments_number),
    descripcion: producto.name ?? undefined,
    ...(original ? { brutoOriginal: original } : {}),
  };
}

/* ---------- Whop ----------
   La lista (API v5) trae el monto y la fecha, pero no quién pagó ni cuánto
   se quedó Whop: los 50 cobros de Whop entraban sin nombre, sin correo y
   con comisión 0. Eso está en el detalle de cada pago de la API nueva
   (v1), que se pide sólo para los cobros que todavía no lo tienen. */

/* La lista de Whop (status=paid) trae también intentos que nunca cobraron: el pago
   «open» con substatus failed (banco/CVC/fondos), blocked o incomplete, y el «void»
   cancelado. Sólo el pago con status paid es plata (16/10/2026: 147 de 166 pendientes
   eran intentos). Sin status ni substatus no se sabe: se deja pasar y lo decide el detalle. */
const SUBESTADOS_NO_COBRADOS = new Set(["failed", "canceled", "blocked", "incomplete"]);
export function cobradoEnWhop(p: Obj): boolean | undefined {
  const estado = txt(p.status);
  const sub = txt(p.substatus);
  if (!estado && !sub) return undefined;
  if (estado && estado !== "paid") return false;
  if (sub && SUBESTADOS_NO_COBRADOS.has(sub)) return false;
  return true;
}

interface DetalleWhop { nombre?: string; email?: string; telefono?: string; metodo?: string; fee?: number; descripcion?: string; cobrado?: boolean; sinComision?: string }

/** Un monto de Whop: en el detalle (API v1) viene como un objeto, {"currency":"usd","amount":"2407.10","decimals":2}, no como un número.
 *  Por eso la comisión nunca se leyó: Number(objeto) es NaN. Se aceptan las dos formas. */
export function montoDeWhop(v: unknown): number | undefined {
  return v !== null && typeof v === "object" ? num((v as Obj).amount) : num(v);
}

/** Los campos de plata de un pago de Whop, tal cual vienen (sin nombres ni correos): para entender qué forma tienen cuando la comisión no sale. */
function camposDePlataDeWhop(p: Obj): string {
  const quiero = ["total", "subtotal", "usd_total", "amount_after_fees", "presentment_total", "tax_amount", "refunded_amount", "currency", "settlement_time_at", "holds", "line_items", "payment_rule_matches"];
  return JSON.stringify(Object.fromEntries(quiero.filter((k) => k in p).map((k) => [k, p[k]]))).slice(0, 700);
}

/** Lo que se quedó Whop de un pago (comisión de procesamiento, entre países, de orquestación, de facturación…), a partir de su detalle (API v1).
 *  Dos formas de saberlo: la suma de las comisiones que lista (`fees`) y lo que va de lo cobrado a lo que queda (`total` − `amount_after_fees`).
 *  Se toma la mayor: antes se usaba sólo la segunda y, si Whop devolvía las dos cifras iguales, la comisión quedaba en 0 y el sistema
 *  usaba el 3% estimado en vez de la real (Aldana, 22/10: «entró 582, pero Whop decía 577,43»: ningún cobro de Whop tenía su comisión). */
export function comisionDePagoWhop(p: Obj): { fee?: number; total?: number; despues?: number; listadas: number } {
  const total = montoDeWhop(p.total) ?? montoDeWhop(p.subtotal);
  const despues = montoDeWhop(p.amount_after_fees);
  const comisiones = Array.isArray(p.fees) ? (p.fees as Obj[]) : [];
  const listadas = dinero(comisiones.reduce((a, f) => a + Math.abs(montoDeWhop(f.amount) ?? 0), 0));
  const porDiferencia = total !== undefined && despues !== undefined && total > despues ? dinero(total - despues) : 0;
  const fee = Math.max(listadas, porDiferencia);
  return { fee: fee > 0 && (total === undefined || fee < total) ? fee : undefined, total, despues, listadas: comisiones.length };
}

function metodoWhop(p: Obj): string | undefined {
  const tipo = txt(p.payment_method_type) ?? txt((p.payment_method as Obj | undefined)?.payment_method_type);
  if (tipo === "card" || txt(p.card_brand)) return tarjeta(txt(p.card_brand), txt(p.card_last4));
  if (!tipo) return undefined;
  const nombres: Record<string, string> = { crypto: "Cripto", paypal: "PayPal", apple_pay: "Apple Pay", google_pay: "Google Pay", ach: "Débito bancario (ACH)", bank_transfer: "Transferencia" };
  return nombres[tipo] ?? marca(tipo);
}

async function detalleWhop(id: string, clave: string): Promise<DetalleWhop> {
  const r = await fetch(`https://api.whop.com/api/v1/payments/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${clave}` }, cache: "no-store",
  });
  const p = await json(r);
  if (!r.ok) throw rechazo("Whop (detalle del pago)", r, p);
  const usuario = (p.user ?? {}) as Obj;
  const miembro = (p.member ?? {}) as Obj;
  const membresia = (p.membership ?? {}) as Obj;
  const facturacion = (p.billing_address ?? {}) as Obj;
  const producto = (p.product ?? {}) as Obj;
  const c = comisionDePagoWhop(p);
  return {
    nombre: txt(usuario.name) ?? txt(facturacion.name) ?? txt(usuario.username),
    email: (txt(usuario.email) ?? txt(p.customer_email))?.toLowerCase(),
    telefono: txt(miembro.phone) ?? txt(p.customer_phone) ?? txt(membresia.phone_number),
    metodo: metodoWhop(p),
    fee: c.fee,
    descripcion: txt(producto.title),
    cobrado: cobradoEnWhop(p),
    sinComision: c.fee === undefined
      ? `cobrado ${c.total ?? "?"}, después de comisiones ${c.despues ?? "?"}, ${c.listadas} comisiones listadas; el detalle trae los campos: ${Object.keys(p).sort().join(", ") || "ninguno"}; los de plata, tal cual: ${camposDePlataDeWhop(p)}`
      : undefined,
  };
}

/* Cuándo se pagó, según lo que mande Whop: segundos desde 1970 (la forma de siempre), milisegundos o una fecha escrita. */
function enMilisegundos(v: unknown): number | undefined {
  const n = num(v);
  if (n !== undefined) return n < 1e12 ? n * 1000 : n;
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : undefined;
}
const fechaDePagoWhop = (p: Obj): number | undefined => enMilisegundos(p.paid_at ?? p.created_at);
/* Por qué fecha vienen ordenados: la de creación del pago (la de pago puede faltar en los que no se cobraron). */
const fechaDeOrdenWhop = (p: Obj): number | undefined => enMilisegundos(p.created_at ?? p.paid_at);
const diaCorto = (ms: number) => { const d = new Date(ms - 3 * 3600_000); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

/** Qué trajo Whop, sólo en cifras (ni nombres ni correos): cuántos pagos, de qué fechas, en qué estados y en qué orden. Cuando la
 *  sincronización no trae cobros nuevos (20/11/2026: dejó de traer desde el 14/11 sin dar ningún error), esto dice si Whop mandó
 *  vacío, mandó viejo o mandó algo que acá se descarta. */
export function resumenDeWhop(filas: Obj[], c: { paginas: number; totalPaginas?: number } = { paginas: 0 }): string {
  if (filas.length === 0) return `Whop devolvió 0 pagos (páginas pedidas: ${c.paginas}${c.totalPaginas !== undefined ? ` de ${c.totalPaginas}` : ""}).`;
  const fechas = filas.map(fechaDePagoWhop);
  const validas = fechas.filter((x): x is number => x !== undefined);
  const estados = new Map<string, number>();
  for (const f of filas) { const k = `${txt(f.status) ?? "?"}/${txt(f.substatus) ?? "?"}`; estados.set(k, (estados.get(k) ?? 0) + 1); }
  const primero = validas[0], ultimo = validas[validas.length - 1];
  const orden = primero !== undefined && ultimo !== undefined && primero !== ultimo ? (primero > ultimo ? "de la más nueva a la más vieja" : "de la más vieja a la más nueva") : "sin orden claro";
  const top = [...estados.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ${n}`).join(", ");
  return `Whop devolvió ${filas.length} pagos en ${c.paginas}${c.totalPaginas !== undefined ? ` de ${c.totalPaginas}` : ""} páginas (${orden}; `
    + `${validas.length ? `del ${diaCorto(Math.min(...validas))} al ${diaCorto(Math.max(...validas))}` : "ninguno trae fecha"}${validas.length < filas.length ? `, ${filas.length - validas.length} sin fecha` : ""}; ${top}).`;
}

/** Los pagos de Whop con ese estado desde `desdeMs`, sin suponer en qué orden los manda.
 *
 *  Whop los manda de la MÁS VIEJA a la más nueva (9 páginas de 50, la primera del 22/07 al 16/09) y hasta el 14/11/2026 se creyó lo contrario:
 *  la lectura cortaba en la primera página que ya era anterior a la ventana. Andaba de casualidad mientras el pago número 50 de la historia
 *  cayera dentro de los 60 días; el 15/11 dejó de caer, se cortó en la primera página y no entró ningún cobro más (los cargó el equipo a mano).
 *  Ahora se mira cómo vino la primera página y se recorre desde el lado de lo nuevo, hasta una página ya anterior a la ventana. Sirve igual si
 *  Whop cambia de orden otra vez. Tope de 20 páginas por pasada. */
async function pagosDeWhop(clave: string, estado: string, desdeMs: number, rotulo: string, maxPaginas = 20): Promise<{ filas: Obj[]; paginasPedidas: number; totalPaginas?: number }> {
  const filas: Obj[] = [];
  let paginasPedidas = 0;
  let totalPaginas: number | undefined;
  const pedir = async (pagina: number): Promise<Obj[]> => {
    const r = await fetch(`https://api.whop.com/api/v5/company/payments?per=50&status=${estado}&page=${pagina}`, {
      headers: { Authorization: `Bearer ${clave}` }, cache: "no-store",
    });
    const data = await json(r);
    if (!r.ok) throw rechazo(rotulo, r, data);
    paginasPedidas++;
    const paginas = num((data.pagination as Obj | undefined)?.total_pages);
    if (paginas !== undefined) totalPaginas = paginas;
    return (data.data ?? []) as Obj[];
  };
  const fechas = (xs: Obj[]) => xs.map(fechaDeOrdenWhop).filter((x): x is number => x !== undefined);
  /* Una página cuenta mientras tenga algo de la ventana: si ni el más viejo es anterior a ella, hay que seguir. */
  const sigueEnLaVentana = (xs: Obj[]) => { const f = fechas(xs); return f.length === 0 || Math.min(...f) >= desdeMs; };

  const primera = await pedir(1);
  filas.push(...primera);
  const f1 = fechas(primera);
  const vienenDeLaMasVieja = f1.length > 1 && f1[0] < f1[f1.length - 1];
  const total = totalPaginas ?? 1;
  if (vienenDeLaMasVieja) {
    /* Lo nuevo está en las últimas páginas: de la última hacia atrás. */
    for (let pagina = total; pagina >= 2 && paginasPedidas < maxPaginas; pagina--) {
      const estas = await pedir(pagina);
      filas.push(...estas);
      if (estas.length === 0 || !sigueEnLaVentana(estas)) break;
    }
  } else if (sigueEnLaVentana(primera)) {
    for (let pagina = 2; pagina <= total && paginasPedidas < maxPaginas; pagina++) {
      const estas = await pedir(pagina);
      filas.push(...estas);
      if (estas.length === 0 || !sigueEnLaVentana(estas)) break;
    }
  }
  return { filas, paginasPedidas, totalPaginas };
}

export async function whop(desde: Date, opciones: OpcionesListar = {}): Promise<MovimientoApi[]> {
  const clave = process.env.WHOP_API_KEY;
  if (!clave) return [];

  const { filas, paginasPedidas, totalPaginas } = await pagosDeWhop(clave, "paid", desde.getTime() - 7 * 86400_000, "Whop");

  const vistos = new Set<string>();
  const lista: MovimientoApi[] = filas
    .filter((p) => { const id = String(p.id ?? ""); if (vistos.has(id)) return false; vistos.add(id); return true; })
    .filter((p) => cobradoEnWhop(p) !== false)
    .map((p) => {
      const monto = dinero(Number(p.final_amount ?? p.subtotal ?? 0));
      const fee = dinero((num(p.payment_processing_fee) ?? 0) + (num(p.whop_fee) ?? 0));
      const usuario = (p.user && typeof p.user === "object" ? p.user : {}) as Obj;
      return {
        proveedor: "whop" as const,
        referencia: String(p.id ?? ""),
        monto, fee, neto: dinero(monto - fee),
        moneda: moneda(p.currency as string),
        fecha: new Date(Number(p.paid_at ?? p.created_at ?? 0) * 1000).toISOString(),
        clienteNombre: txt(usuario.name) ?? txt(usuario.username),
        clienteEmail: txt(usuario.email)?.toLowerCase(),
        metodo: metodoWhop(p),
        descripcion: txt(p.product_title),
      };
    })
    .filter((m) => m.referencia && m.monto > 0 && new Date(m.fecha) >= desde);

  const faltan = lista.filter((m) => (!m.clienteEmail || !m.metodo || m.fee === 0) && (opciones.necesitaDetalle?.(m) ?? true));
  let fallo: string | undefined;
  const intentos = new Set<string>();
  const sinComision: string[] = [];
  await enTandas(faltan, 4, async (m) => {
    if (fallo) return;
    try {
      const d = await detalleWhop(m.referencia, clave);
      if (d.cobrado === false) { intentos.add(m.referencia); return; }
      if (d.sinComision && m.fee === 0) sinComision.push(d.sinComision);
      m.clienteNombre ??= d.nombre;
      m.clienteEmail ??= d.email;
      m.clienteTelefono ??= d.telefono;
      m.metodo ??= d.metodo;
      m.descripcion ??= d.descripcion;
      if (m.fee === 0 && d.fee !== undefined && d.fee < m.monto) { m.fee = d.fee; m.neto = dinero(m.monto - d.fee); }
    } catch (err) {
      /* Si la clave no tiene permiso para ver el detalle, falla igual para
         todos: se avisa una vez y los cobros entran como antes. */
      fallo = err instanceof Error ? err.message : "Error desconocido.";
    }
  });
  if (fallo) opciones.avisos?.push(`No se pudo ver quién pagó ni la comisión: ${fallo}`);
  /* Si Whop no dice la comisión de un cobro, se usa el porcentaje de la cuenta (estimada). Queda en el registro del servidor, con lo que sí dijo,
     para no tener que adivinar si es un permiso de la clave o un cambio en la API. Sin datos personales: sólo cifras. No es un error de la
     sincronización: la pantalla ya marca cada cobro con su comisión estimada. */
  else if (sinComision.length) {
    console.warn(`[whop] sin comisión en ${sinComision.length} ${sinComision.length === 1 ? "cobro" : "cobros"} (por ejemplo: ${sinComision[0]}): se usa el porcentaje estimado de la cuenta. La lista trae los campos: ${Object.keys(filas[0] ?? {}).sort().join(", ") || "ninguno"}. Si pasa con todos, a la clave de la API le faltan permisos de lectura.`);
  }
  const cobros = lista.filter((m) => !intentos.has(m.referencia));
  /* Whop cobra todos los días: si no trae nada de las últimas 48 horas, se dice (en la respuesta y en el registro del servidor) en vez
     de quedar callado. Pasó del 14 al 19/11/2026: la sincronización seguía «conectada», sin errores, y los cobros se cargaban a mano. */
  const masNuevo = cobros.reduce((m, x) => Math.max(m, Date.parse(x.fecha)), 0);
  if (!opciones.revisionRapida && (!masNuevo || Date.now() - masNuevo > 48 * 3600_000)) {
    const aviso = `Whop no trajo cobros ${masNuevo ? `desde el ${diaCorto(masNuevo)}` : "en la ventana pedida"}. ${resumenDeWhop(filas, { paginas: paginasPedidas, totalPaginas })}`;
    opciones.diagnosticos?.push(aviso);
    console.warn(`[whop] ${aviso}`);
  }
  return cobros;
}

/* ---------- Mercado Pago ---------- */

const telefonoMP = (t?: { area_code?: string; number?: string }): string | undefined =>
  [txt(t?.area_code), txt(t?.number)].filter(Boolean).join(" ") || undefined;

function metodoMP(p: Obj): string | undefined {
  const tipo = txt(p.payment_type_id);
  const medio = txt(p.payment_method_id);
  const ultimos = txt((p.card as Obj | undefined)?.last_four_digits);
  if (tipo === "credit_card" || tipo === "debit_card" || tipo === "prepaid_card") {
    return `${tarjeta(medio, ultimos)}${tipo === "debit_card" ? " (débito)" : ""}`;
  }
  const nombres: Record<string, string> = { account_money: "Dinero en cuenta", ticket: "Efectivo (cupón)", bank_transfer: "Transferencia", atm: "Cajero" };
  return tipo ? nombres[tipo] ?? marca(tipo) : undefined;
}

export async function mercadopago(desde: Date): Promise<MovimientoApi[]> {
  const clave = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!clave) return [];
  const q = new URLSearchParams({
    status: "approved", limit: "100", sort: "date_approved", criteria: "desc",
    "range": "date_created", "begin_date": desde.toISOString(), "end_date": "NOW",
  });
  const r = await fetch(`https://api.mercadopago.com/v1/payments/search?${q}`, {
    headers: { Authorization: `Bearer ${clave}` }, cache: "no-store",
  });
  const data = await json(r);
  if (!r.ok) throw rechazo("Mercado Pago", r, data);

  const filas = (data.results ?? []) as Record<string, never>[];
  return filas.map((p) => {
    const monto = dinero(Number(p.transaction_amount ?? 0));
    const detalle = (p.transaction_details ?? {}) as { net_received_amount?: number };
    const neto = dinero(Number(detalle.net_received_amount ?? monto));
    const pagador = (p.payer ?? {}) as { email?: string; first_name?: string; last_name?: string; phone?: { area_code?: string; number?: string } };
    return {
      proveedor: "mercadopago" as const,
      referencia: String(p.id ?? ""),
      monto, fee: dinero(monto - neto), neto,
      moneda: moneda(p.currency_id as string),
      fecha: String(p.date_approved ?? p.date_created ?? new Date().toISOString()),
      clienteNombre: [pagador.first_name, pagador.last_name].filter(Boolean).join(" ") || undefined,
      clienteEmail: pagador.email?.toLowerCase(),
      clienteTelefono: telefonoMP(pagador.phone),
      metodo: metodoMP(p as Obj),
      descripcion: (p.description as string | undefined) ?? undefined,
    };
  }).filter((m) => m.monto > 0);
}


/* ---------- Reembolsos ----------
   La plata que cada pasarela dice que le devolvió a un cliente. No son cobros:
   se proponen como devoluciones y se atan a las que se cargaron a mano
   (lib/reembolsos.ts). Cada una devuelve lo mismo, `ReembolsoCrudo`.

   Stripe tiene un listado propio de reembolsos (verificado con su API). Hotmart
   y Whop no: Hotmart informa la compra con su estado (REFUNDED, CHARGEBACK) y
   no dice cuándo se devolvió; Whop se pide por el estado del pago. Esas dos
   forman parte de lo que hay que mirar con una clave real antes de confiar. */

const MOTIVO_STRIPE: Record<string, string> = {
  requested_by_customer: "Lo pidió el cliente", duplicate: "Cobro duplicado", fraudulent: "Cobro fraudulento",
};

/** Un reembolso de Stripe («re_…»). Con el cargo expandido trae quién pagó. */
export function reembolsoDeStripe(r: Obj): ReembolsoCrudo | null {
  /* Uno que falló o se canceló no devolvió nada. */
  const estado = txt(r.status);
  if (estado && estado !== "succeeded" && estado !== "pending") return null;
  const id = txt(r.id);
  const monto = dinero(Number(r.amount ?? 0) / 100);
  if (!id || !(monto > 0)) return null;
  const cargo = (r.charge && typeof r.charge === "object" ? r.charge : undefined) as Obj | undefined;
  const intento = r.payment_intent ?? cargo?.payment_intent;
  const refs = [
    txt(cargo?.id) ?? txt(r.charge),
    txt(intento) ?? (intento && typeof intento === "object" ? txt((intento as Obj).id) : undefined),
  ].filter((x): x is string => Boolean(x));
  const quien = cargo ? pagadorStripe(cargo) : {};
  const motivo = txt(r.reason);
  return {
    proveedor: "stripe", referencia: id, referenciasCobro: refs.length ? refs : undefined,
    monto, moneda: moneda(r.currency as string),
    fecha: new Date(Number(r.created ?? 0) * 1000 || Date.now()).toISOString(),
    clienteNombre: quien.nombre, clienteEmail: quien.email,
    motivo: motivo ? MOTIVO_STRIPE[motivo] ?? motivo : undefined,
    procesadorId: procesadorDe("stripe"),
  };
}

/** Un contracargo de Stripe («du_…»): el cliente disputó el cobro con su banco y Stripe retiró la plata. Se propone como devolución (motivo
 *  «Contracargo»), para confirmarla en Devoluciones con la venta y lo que se les revierte de comisión. Los que ya se ganaron (la plata volvió)
 *  y los avisos tempranos de fraude (todavía no sacaron nada) no son plata devuelta. Aldana (22/10): dos contracargos de Stripe del 21/10
 *  (US$ 240,53 y 472,00) nunca llegaron a la app: por eso «Stripe marca diferencia si sólo hubo un movimiento». */
export function reembolsoDeContracargoStripe(d: Obj): ReembolsoCrudo | null {
  const id = txt(d.id);
  const estado = txt(d.status);
  /* Las ganadas también se informan: si ya había una propuesta, se va sola (lib/disputas.ts); un aviso temprano (warning_) no retiró nada. */
  if (!id || !estado || /^warning_/.test(estado)) return null;
  const monto = dinero(Number(d.amount ?? 0) / 100);
  if (!(monto > 0)) return null;
  const cargo = (d.charge && typeof d.charge === "object" ? d.charge : undefined) as Obj | undefined;
  const intento = d.payment_intent ?? cargo?.payment_intent;
  const refs = [
    txt(cargo?.id) ?? txt(d.charge),
    txt(intento) ?? (intento && typeof intento === "object" ? txt((intento as Obj).id) : undefined),
  ].filter((x): x is string => Boolean(x));
  const quien = cargo ? pagadorStripe(cargo) : {};
  const razon = txt(d.reason);
  return {
    proveedor: "stripe", referencia: `disputa:${id}`, referenciasCobro: refs.length ? refs : undefined,
    monto, moneda: moneda(d.currency as string),
    fecha: new Date(Number(d.created ?? 0) * 1000 || Date.now()).toISOString(),
    clienteNombre: quien.nombre, clienteEmail: quien.email,
    motivo: `Contracargo${razon ? ` (${razon.replace(/_/g, " ")})` : ""}`,
    procesadorId: procesadorDe("stripe"),
    disputa: { estado: estadoDeDisputaStripe(estado), estadoStripe: estado, ...retiroDeLaDisputa(d) },
  };
}

/** Lo que Stripe retiró por la disputa (el monto más su comisión) y el movimiento del saldo donde lo retiró: el que tiene plata de menos. */
function retiroDeLaDisputa(d: Obj): { retenido?: number; balanceTx?: string } {
  const movs = Array.isArray(d.balance_transactions) ? (d.balance_transactions as unknown[]).filter((x): x is Obj => Boolean(x) && typeof x === "object") : [];
  const retiros = movs.filter((m) => Number(m.net ?? 0) < 0);
  const retenido = dinero(retiros.reduce((a, m) => a + Math.abs(Number(m.net ?? 0)), 0) / 100);
  return { ...(retenido > 0 ? { retenido } : {}), ...(retiros[0] && txt(retiros[0].id) ? { balanceTx: txt(retiros[0].id) } : {}) };
}

/** Una disputa tarda semanas en resolverse (hasta ~75 días): para saber cómo terminaron las que siguen abiertas se mira más atrás que la ventana
 *  de la sincronización. */
const DIAS_PARA_VER_DISPUTAS = 120;

export async function contracargosDeStripe(desde: Date): Promise<ReembolsoCrudo[]> {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return [];
  const salida: ReembolsoCrudo[] = [];
  let despuesDe: string | undefined;
  const mirarDesde = Math.min(desde.getTime(), Date.now() - DIAS_PARA_VER_DISPUTAS * 86400000);
  for (let pagina = 0; pagina < 5; pagina++) {
    const q = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(mirarDesde / 1000)) });
    q.append("expand[]", "data.charge");
    if (despuesDe) q.set("starting_after", despuesDe);
    const r = await fetch(`https://api.stripe.com/v1/disputes?${q}`, { headers: { Authorization: `Bearer ${clave}` }, cache: "no-store" });
    const data = await json(r);
    if (!r.ok) throw rechazo("Stripe (contracargos)", r, data);
    const filas = (data.data ?? []) as Obj[];
    for (const f of filas) { const x = reembolsoDeContracargoStripe(f); if (x) salida.push(x); }
    if (!data.has_more || filas.length === 0) break;
    despuesDe = String(filas[filas.length - 1].id);
  }
  return salida;
}

export async function reembolsosDeStripe(desde: Date): Promise<ReembolsoCrudo[]> {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return [];
  const salida: ReembolsoCrudo[] = [];
  let despuesDe: string | undefined;
  for (let pagina = 0; pagina < 5; pagina++) {
    const q = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(desde.getTime() / 1000)) });
    q.append("expand[]", "data.charge");
    if (despuesDe) q.set("starting_after", despuesDe);
    const r = await fetch(`https://api.stripe.com/v1/refunds?${q}`, {
      headers: { Authorization: `Bearer ${clave}` }, cache: "no-store",
    });
    const data = await json(r);
    if (!r.ok) throw rechazo("Stripe (reembolsos)", r, data);
    const filas = (data.data ?? []) as Obj[];
    for (const f of filas) { const x = reembolsoDeStripe(f); if (x) salida.push(x); }
    if (!data.has_more || filas.length === 0) break;
    despuesDe = String(filas[filas.length - 1].id);
  }
  return salida;
}

/** Los reembolsos de un cobro de Stripe (el aviso `charge.refunded` trae el
 *  cargo, no el reembolso) o uno puntual por su id: se le pregunta a Stripe,
 *  no se le cree al cuerpo del aviso. */
export async function reembolsosDeStripePorId(id: string): Promise<ReembolsoCrudo[]> {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return [];
  const ruta = id.startsWith("re_")
    ? `refunds/${encodeURIComponent(id)}?expand[]=charge`
    : id.startsWith("pi_")
      ? `refunds?payment_intent=${encodeURIComponent(id)}&limit=100&expand[]=data.charge`
      : `refunds?charge=${encodeURIComponent(id)}&limit=100&expand[]=data.charge`;
  const r = await fetch(`https://api.stripe.com/v1/${ruta}`, { headers: { Authorization: `Bearer ${clave}` }, cache: "no-store" });
  const data = await json(r);
  if (!r.ok) throw rechazo("Stripe (reembolso)", r, data);
  const filas = (Array.isArray(data.data) ? data.data : [data]) as Obj[];
  return filas.map(reembolsoDeStripe).filter((x): x is ReembolsoCrudo => x !== null);
}

/** Una compra de Hotmart reembolsada o con contracargo. Hotmart no dice
 *  cuándo se devolvió: la fecha es la de la compra, y se marca. */
export function reembolsoDeHotmart(it: Record<string, never>, contracargo = false): ReembolsoCrudo | null {
  const compra = (it.purchase ?? {}) as Record<string, never>;
  const precio = (compra.price ?? {}) as { value?: number; currency_code?: string };
  const transaccion = String(compra.transaction ?? "");
  const monto = dinero(Number(precio.value ?? 0));
  if (!transaccion || !(monto > 0)) return null;
  /* En la moneda del comprador (pesos colombianos…) no se sabe cuánto es en dólares: no se propone sola. Antes entraba como si fueran dólares
     (una propuesta de «US$ 708.092» de Fabian Vega, 708.092 pesos colombianos). Se carga a mano con el monto en dólares. */
  if (enOtraMoneda(precio.currency_code)) return null;
  const comprador = (it.buyer ?? {}) as { name?: string; email?: string };
  return {
    proveedor: "hotmart", referencia: `reembolso:${transaccion}`, referenciasCobro: [transaccion],
    monto, moneda: moneda(precio.currency_code),
    fecha: new Date(Number(compra.approved_date ?? compra.order_date ?? Date.now())).toISOString(),
    fechaDelCobro: true,
    clienteNombre: comprador.name ?? undefined, clienteEmail: comprador.email?.toLowerCase(),
    motivo: contracargo ? "Contracargo" : undefined,
    procesadorId: procesadorDe("hotmart"),
  };
}

export async function reembolsosDeHotmart(desde: Date, hasta: Date): Promise<ReembolsoCrudo[]> {
  const token = await tokenHotmart();
  if (!token) return [];
  const rango = { start_date: String(desde.getTime()), end_date: String(hasta.getTime()) };
  const salida: ReembolsoCrudo[] = [];
  /* Sin filtro Hotmart sólo trae lo aprobado: lo devuelto se pide por su estado. */
  for (const estado of ["REFUNDED", "CHARGEBACK"]) {
    const items = await paginasHotmart("sales/history", { ...rango, transaction_status: estado }, token);
    for (const it of items) { const x = reembolsoDeHotmart(it, estado === "CHARGEBACK"); if (x) salida.push(x); }
  }
  return salida;
}

/** Un pago de Whop reembolsado. Whop informa el pago con su estado; el monto
 *  devuelto y el día salen de `refunded_amount` y `refunded_at` si los trae. */
export function reembolsoDeWhop(p: Obj): ReembolsoCrudo | null {
  const id = txt(p.id);
  const monto = dinero(num(p.refunded_amount) ?? Number(p.final_amount ?? p.subtotal ?? 0));
  if (!id || !(monto > 0)) return null;
  const usuario = (p.user && typeof p.user === "object" ? p.user : {}) as Obj;
  const cuando = num(p.refunded_at) ?? num(p.updated_at) ?? num(p.paid_at) ?? num(p.created_at);
  return {
    proveedor: "whop", referencia: `reembolso:${id}`, referenciasCobro: [id],
    monto, moneda: moneda(p.currency as string),
    fecha: new Date((cuando ?? 0) * 1000 || Date.now()).toISOString(),
    fechaDelCobro: num(p.refunded_at) === undefined,
    clienteNombre: txt(usuario.name) ?? txt(usuario.username), clienteEmail: txt(usuario.email)?.toLowerCase(),
    procesadorId: procesadorDe("whop"),
  };
}

/** Whop deja el pago reembolsado con estado «paid» y subestado «refunded» (o «partially_refunded»), no con estado «refunded»: por eso
 *  pedir `status=refunded` no traía los reembolsos de verdad (el export de Whop del 20/10 lo mostró: tres reembolsos que la app no veía). */
export function esReembolsoDeWhop(p: Obj): boolean {
  const sub = txt(p.substatus);
  return txt(p.status) === "refunded" || sub === "refunded" || sub === "partially_refunded" || (num(p.refunded_amount) ?? 0) > 0;
}

export async function reembolsosDeWhop(desde: Date): Promise<ReembolsoCrudo[]> {
  const clave = process.env.WHOP_API_KEY;
  if (!clave) return [];
  const porId = new Map<string, ReembolsoCrudo>();
  /* Primero lo que Whop marca «refunded» y después la lista de pagos cobrados (donde viven los reembolsos con subestado): un
     reembolso se devuelve una vez aunque salga en las dos. En la lista de cobrados la mayoría no es un reembolso, así que se
     recorre por la fecha del cobro (hasta 90 días antes de la ventana: se puede devolver semanas después), sin suponer el orden. */
  for (const estado of ["refunded", "paid"] as const) {
    const { filas } = await pagosDeWhop(clave, estado, desde.getTime() - 90 * 86400000, "Whop (reembolsos)");
    for (const p of filas) {
      if (!esReembolsoDeWhop(p)) continue;
      const x = reembolsoDeWhop(p);
      if (x && Date.parse(x.fecha) >= desde.getTime() - 30 * 86400000 && !porId.has(x.referencia)) porId.set(x.referencia, x);
    }
  }
  return [...porId.values()];
}

/** Lo que devolvió cada pasarela en la ventana. */
export async function reembolsosDe(p: ProveedorPasarela, desde: Date, hasta: Date): Promise<ReembolsoCrudo[]> {
  switch (p) {
    /* Los reembolsos y los contracargos: si Stripe no deja leer las disputas (una clave acotada), los reembolsos entran igual. */
    case "stripe": return Promise.all([reembolsosDeStripe(desde), contracargosDeStripe(desde).catch(() => [] as ReembolsoCrudo[])]).then(([a, b]) => [...a, ...b]);
    case "hotmart": return reembolsosDeHotmart(desde, hasta);
    case "whop": return reembolsosDeWhop(desde);
    default: return [];
  }
}

/* ---------- Está configurada esta pasarela ---------- */

export function hayClaves(p: ProveedorPasarela): boolean {
  switch (p) {
    case "stripe": return Boolean(process.env.STRIPE_SECRET_KEY);
    case "hotmart": return Boolean(process.env.HOTMART_CLIENT_ID && process.env.HOTMART_CLIENT_SECRET && process.env.HOTMART_BASIC);
    case "whop": return Boolean(process.env.WHOP_API_KEY);
    case "dlocal": return Boolean(process.env.DLOCAL_X_LOGIN && process.env.DLOCAL_TRANS_KEY && process.env.DLOCAL_SECRET_KEY);
    case "mercury": return Boolean(process.env.MERCURY_API_TOKEN);
    case "binance": return Boolean(process.env.BINANCE_API_KEY && process.env.BINANCE_API_SECRET);
    case "trust": return Boolean(process.env.TRUST_WALLET_ADDRESS);
    case "mercadopago": return Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN);
    default: return false;
  }
}

export const PROVEEDORES: ProveedorPasarela[] = [
  "stripe", "mercadopago", "hotmart", "whop", "dlocal", "mercury", "binance", "trust",
];

/** Lo que trae cada pasarela en una ventana de tiempo. */
/* Los ids del catálogo de procesadores son fijos, así que el cobro ya
   entra sabiendo con qué medio de pago se va a registrar. */
export const procesadorDe = (p: ProveedorPasarela): string => `proc_${p}`;

export async function listar(p: ProveedorPasarela, desde: Date, hasta: Date, opciones: OpcionesListar = {}): Promise<MovimientoApi[]> {
  const cobros = await listarCobros(p, desde, hasta, opciones);
  /* Lo devuelto va aparte y sin frenar nada: si la pasarela no deja verlo (la
     clave no tiene el permiso), los cobros entran igual y el aviso lo dice. */
  if (opciones.reembolsos) {
    try {
      opciones.reembolsos.push(...await reembolsosDe(p, desde, hasta));
    } catch (err) {
      opciones.avisos?.push(`No se pudieron ver los reembolsos: ${err instanceof Error ? err.message : "error desconocido"}`);
    }
  }
  return cobros;
}

function listarCobros(p: ProveedorPasarela, desde: Date, hasta: Date, opciones: OpcionesListar): Promise<MovimientoApi[]> {
  switch (p) {
    case "stripe": return stripe(desde);
    case "hotmart": return hotmart(desde, hasta);
    case "whop": return whop(desde, opciones);
    case "mercadopago": return mercadopago(desde);
    case "dlocal": return dlocal(desde, hasta);
    case "mercury": return mercury(desde, opciones);
    case "binance": return binance(desde);
    case "trust": return trust(desde);
    default: return Promise.resolve([]);
  }
}

/* ---------- Un cobro puntual ----------
   Lo que pide el webhook: llega un aviso con un id y le preguntamos a
   la pasarela cuánto entró de verdad. Nunca le creemos los montos al
   cuerpo del aviso si podemos preguntar. Si falla, devuelve null y el
   que llama se arregla con lo que vino en el aviso. */

export async function traerUno(p: ProveedorPasarela, id: string): Promise<MovimientoApi | null> {
  try {
    switch (p) {
      case "stripe": return await unStripe(id);
      case "mercadopago": return await unMercadoPago(id);
      case "dlocal": return await unDlocal(id);
      case "hotmart": return await unHotmart(id);
      default: return null;
    }
  } catch {
    return null;
  }
}

async function unStripe(id: string): Promise<MovimientoApi | null> {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return null;
  const pedir = async (ruta: string): Promise<Obj | null> => {
    const r = await fetch(`https://api.stripe.com/v1/${ruta}`, {
      headers: { Authorization: `Bearer ${clave}` }, cache: "no-store",
    });
    const data = await json(r);
    return r.ok ? data : null;
  };

  /* El aviso puede traer el cargo, el intento de pago o la sesión del
     checkout (cs_…). El cobro se guarda siempre como el cargo: es el que
     tiene la comisión, y guardar la sesión aparte contaba dos veces el
     mismo pago, sin nombre ni correo. De la sesión se toman los datos que
     cargó la persona en el checkout. */
  let cargo: Obj | null = null;
  let sesion: Obj | undefined;
  if (id.startsWith("cs_")) {
    const s = await pedir(`checkout/sessions/${id}?expand[]=payment_intent.latest_charge.balance_transaction&expand[]=payment_intent.latest_charge.customer`);
    sesion = (s?.customer_details ?? undefined) as Obj | undefined;
    const intento = s?.payment_intent;
    cargo = (intento && typeof intento === "object" ? (intento as Obj).latest_charge : null) as Obj | null;
  } else if (id.startsWith("pi_")) {
    const intento = await pedir(`payment_intents/${id}?expand[]=latest_charge.balance_transaction&expand[]=latest_charge.customer`);
    cargo = (intento?.latest_charge ?? null) as Obj | null;
  } else {
    cargo = await pedir(`charges/${id}?expand[]=balance_transaction&expand[]=customer`);
  }
  if (!cargo || typeof cargo !== "object" || cargo.status !== "succeeded") return null;
  return deCargoStripe(cargo, sesion);
}

async function unMercadoPago(id: string): Promise<MovimientoApi | null> {
  const clave = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!clave) return null;
  const r = await fetch(`https://api.mercadopago.com/v1/payments/${id}`, {
    headers: { Authorization: `Bearer ${clave}` }, cache: "no-store",
  });
  const p = await json(r);
  if (!r.ok || p.status !== "approved") return null;

  const monto = dinero(Number(p.transaction_amount ?? 0));
  const detalle = (p.transaction_details ?? {}) as { net_received_amount?: number };
  const neto = dinero(Number(detalle.net_received_amount ?? monto));
  const pagador = (p.payer ?? {}) as { email?: string; first_name?: string; last_name?: string; phone?: { area_code?: string; number?: string } };

  return {
    proveedor: "mercadopago",
    referencia: String(p.id),
    monto, fee: dinero(monto - neto), neto,
    moneda: moneda(p.currency_id as string),
    fecha: String(p.date_approved ?? p.date_created ?? new Date().toISOString()),
    clienteNombre: [pagador.first_name, pagador.last_name].filter(Boolean).join(" ") || undefined,
    clienteEmail: pagador.email?.toLowerCase(),
    clienteTelefono: telefonoMP(pagador.phone),
    metodo: metodoMP(p),
    descripcion: (p.description as string | undefined) ?? undefined,
  };
}

async function unHotmart(transaccion: string): Promise<MovimientoApi | null> {
  /* Hotmart no expone el cobro suelto: se pide el historial filtrado
     por la transacción del aviso. */
  const hasta = new Date();
  const desde = new Date(hasta.getTime() - 365 * 86400000);
  const todos = await hotmart(desde, hasta);
  return todos.find((m) => m.referencia === transaccion) ?? null;
}

/* ---------- dLocal ----------
   Firma propia: HMAC del login + la fecha + el cuerpo, con la clave
   secreta. Sin la cabecera X-Date exacta que se firmó, rebota. */

function cabecerasDlocal(cuerpo = ""): Record<string, string> | null {
  const login = process.env.DLOCAL_X_LOGIN;
  const trans = process.env.DLOCAL_TRANS_KEY;
  const secreto = process.env.DLOCAL_SECRET_KEY;
  if (!login || !trans || !secreto) return null;
  const fecha = new Date().toISOString();
  const firma = createHmac("sha256", secreto).update(`${login}${fecha}${cuerpo}`).digest("hex");
  return {
    "X-Date": fecha,
    "X-Login": login,
    "X-Trans-Key": trans,
    "Content-Type": "application/json",
    Authorization: `V2-HMAC-SHA256, Signature: ${firma}`,
  };
}

const APROBADO_DLOCAL = /paid|authorized/i;

function metodoDlocal(p: Obj): string | undefined {
  const tipo = txt(p.payment_method_type) ?? txt(p.payment_method_flow);
  const t = (p.card ?? {}) as Obj;
  if (tipo === "CARD" || txt(t.brand)) return tarjeta(txt(t.brand), txt(t.last4));
  const nombres: Record<string, string> = { BANK_TRANSFER: "Transferencia", TICKET: "Efectivo (cupón)", WALLET: "Billetera" };
  return tipo ? nombres[tipo] ?? marca(tipo.toLowerCase()) : undefined;
}

function unaDeDlocal(p: Record<string, never>): MovimientoApi | null {
  const monto = dinero(Number(p.amount ?? 0));
  if (monto <= 0) return null;
  const pagador = (p.payer ?? {}) as { name?: string; email?: string; phone?: string };
  return {
    proveedor: "dlocal",
    referencia: String(p.id ?? ""),
    monto, fee: 0, neto: monto,
    moneda: moneda(p.currency as string),
    fecha: String(p.approved_date ?? p.created_date ?? new Date().toISOString()),
    clienteNombre: pagador.name ?? undefined,
    clienteEmail: pagador.email?.toLowerCase(),
    clienteTelefono: txt(pagador.phone),
    metodo: metodoDlocal(p as Obj),
    descripcion: (p.description as string | undefined) ?? (p.order_id as string | undefined),
  };
}

export async function dlocal(desde: Date, hasta: Date): Promise<MovimientoApi[]> {
  const cabeceras = cabecerasDlocal();
  if (!cabeceras) return [];
  const q = new URLSearchParams({
    page: "1", page_size: "100",
    created_date_from: desde.toISOString(),
    created_date_to: hasta.toISOString(),
  });
  const r = await fetch(`https://api.dlocal.com/payments?${q}`, { headers: cabeceras, cache: "no-store" });
  const data = await json(r);
  if (!r.ok) throw rechazo("dLocal", r, data);

  const filas = (Array.isArray(data) ? data : (data.data ?? [])) as Record<string, never>[];
  return filas
    .filter((p) => APROBADO_DLOCAL.test(String(p.status ?? "")))
    .map(unaDeDlocal)
    .filter((m): m is MovimientoApi => m !== null && m.referencia !== "");
}

async function unDlocal(id: string): Promise<MovimientoApi | null> {
  const cabeceras = cabecerasDlocal();
  if (!cabeceras) return null;
  const r = await fetch(`https://api.dlocal.com/payments/${id}`, { headers: cabeceras, cache: "no-store" });
  const p = await json(r);
  if (!r.ok || !APROBADO_DLOCAL.test(String(p.status ?? ""))) return null;
  return unaDeDlocal(p as Record<string, never>);
}

/* Lo que entra a Mercury desde estas contrapartes NO es un cliente: es
   una pasarela depositando lo que ya cobró (y que ya entró cobro por
   cobro desde esa pasarela), o el propio banco devolviendo cashback.
   Dejarlo pasar contaría la misma plata dos veces: en 60 días eran
   US$ 113.000 de Stripe, Hotmart y Whop repetidos. */
const NO_ES_CLIENTE = /\b(stripe|hotmart|whop|dlocal|mercado\s*pago|paypal|mercury)\b/i;

/* Estos tres son, según Yari, vías por las que Hotmart liquida la plata —
   pero dijo "creo que", así que no se descartan: entran marcados como
   ignorados. Quedan a la vista en su pestaña, fuera del camino, y si
   alguno resulta ser un cliente se recupera con un clic desde la
   pantalla, sin tocar el código. */
const LIQUIDACION_PROBABLE = /\b(arx|bridge|masspay)\b/i;

/* Mercury junta ACH y wire en una sola cuenta: el tipo de movimiento dice cuál fue. */
function metodoMercury(kind: string): string | undefined {
  const nombres: Record<string, string> = {
    externalTransfer: "Transferencia ACH", incomingDomesticWire: "Wire", incomingInternationalWire: "Wire internacional",
    checkDeposit: "Cheque", treasuryTransfer: "Transferencia desde Treasury", other: "Otro",
  };
  return kind ? nombres[kind] ?? marca(kind.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()) : undefined;
}

/* Un movimiento de Mercury con una cuenta propia del otro lado es la punta
   de un pase entre cuentas (lib/traspasos.ts), no un cobro: lo que entra
   desde una pasarela es la LLEGADA; lo que sale hacia una, la SALIDA (ésa
   se propone: también podría ser un pago). Entre cuentas del mismo Mercury
   no hay pase: para la app es una sola cuenta. Sólo lo ya acreditado. */
export function puntaDeMercury(t: Record<string, unknown>, extras: readonly string[] = []): Punta | null {
  const monto = dinero(Number(t.amount ?? 0));
  if (!monto || !t.id) return null;
  /* Sólo lo que las reglas (lib/mercury.ts) dicen que es un pase: no lo anulado,
     ni lo interno (tarjeta, subcuentas), ni lo que sigue pending. */
  if (clasificarMercury(t, extras).tipo !== "pase") return null;
  const contraparte = String(t.counterpartyName ?? t.counterpartyNickname ?? "").trim();
  const otra = cuentaDeContraparteEnMercury(contraparte);
  if (!otra) return null;
  const fecha = String(t.postedAt ?? t.createdAt ?? "");
  if (!fecha || Number.isNaN(Date.parse(fecha))) return null;
  return {
    lado: monto > 0 ? "llegada" : "salida",
    cuentaId: procesadorDe("mercury"),
    otraCuentaId: otra.cuentaId,
    monto: Math.abs(monto),
    moneda: "USD",
    fecha: new Date(fecha).toISOString(),
    ref: `mercury:${String(t.id)}`,
    contraparte: contraparte || undefined,
    seguro: monto > 0 && otra.seguro,
  };
}

/* ---------- Mercury ----------
   El banco no avisa: se le pregunta. Como cobro sólo entra lo que suma
   (amount positivo) y ya está acreditado, no lo que todavía está en
   camino. Lo que es de una cuenta propia se anota aparte, como punta de
   un pase (`opciones.puntas`). */

export async function mercury(desde: Date, opciones: OpcionesListar = {}): Promise<MovimientoApi[]> {
  const crudo = process.env.MERCURY_API_TOKEN?.trim();
  if (!crudo) return [];
  /* El token de Mercury es "secret-token:mercury_production_…" entero. Al
     copiarlo del panel es muy fácil quedarse sólo con la segunda parte, y
     Mercury responde 401 sin más. Se completa acá en vez de pedirle a
     nadie que lo vuelva a pegar. */
  const clave = crudo.startsWith("secret-token:") ? crudo : `secret-token:${crudo}`;
  const cabeceras = { Authorization: `Bearer ${clave}` };

  const rc = await fetch("https://api.mercury.com/api/v1/accounts", { headers: cabeceras, cache: "no-store" });
  const cuentas = await json(rc);
  if (!rc.ok) throw rechazo("Mercury (cuentas)", rc, cuentas);

  const lista = (cuentas.accounts ?? []) as { id?: string; kind?: string }[];
  const salida: MovimientoApi[] = [];
  const extras = reglasExtraDeEntorno(process.env.MERCURY_REGLAS_INTERNAS);

  for (const cuenta of lista) {
    if (!cuenta.id) continue;
    /* Una tarjeta de crédito no es una cuenta que cobra: todo lo suyo es el
       pago de la tarjeta o un gasto (que hoy no se trae). */
    if (/credit/i.test(String(cuenta.kind ?? ""))) continue;
    const q = new URLSearchParams({ limit: "500", start: desde.toISOString().slice(0, 10) });
    const rt = await fetch(`https://api.mercury.com/api/v1/account/${cuenta.id}/transactions?${q}`, {
      headers: cabeceras, cache: "no-store",
    });
    const data = await json(rt);
    if (!rt.ok) throw rechazo(`Mercury (movimientos de ${cuenta.id})`, rt, data);

    for (const t of (data.transactions ?? []) as Record<string, never>[]) {
      /* Qué es, según las reglas de lib/mercury.ts. */
      const c = clasificarMercury(t, extras);
      if (c.tipo === "anulado") { opciones.mercury?.anulados.push(String(t.id ?? "")); continue; }
      if (c.tipo === "interno") { if (opciones.mercury) opciones.mercury.internos++; continue; }
      /* Un pending no cuenta hasta asentarse: entonces entra con su fecha de
         asentado (postedAt), que puede ser otro día (y otro mes) que la de creación. */
      if (c.tipo === "en-proceso") { if (opciones.mercury) opciones.mercury.enProceso++; continue; }
      const punta = opciones.puntas ? puntaDeMercury(t, extras) : null;
      if (punta && new Date(punta.fecha) >= desde) opciones.puntas!.push(punta);
      const monto = dinero(Number(t.amount ?? 0));
      /* Negativo es plata que sale: no es un cobro. */
      if (monto <= 0) continue;
      const contraparte = String(t.counterpartyName ?? t.counterpartyNickname ?? "");
      if (NO_ES_CLIENTE.test(contraparte)) continue;
      const fecha = String(t.postedAt ?? t.createdAt ?? "");
      if (fecha && new Date(fecha) < desde) continue;

      salida.push({
        proveedor: "mercury",
        estado: LIQUIDACION_PROBABLE.test(contraparte) ? "ignorado" : "pendiente",
        ...(LIQUIDACION_PROBABLE.test(contraparte) ? { motivo: MOTIVO_LIQUIDACION_PROBABLE } : {}),
        referencia: String(t.id ?? ""),
        monto, fee: 0, neto: monto,
        moneda: "USD",
        fecha: fecha || new Date().toISOString(),
        clienteNombre: (t.counterpartyName as string | undefined) ?? (t.counterpartyNickname as string | undefined),
        metodo: metodoMercury(String(t.kind ?? "")),
        descripcion: (t.externalMemo as string | undefined) ?? (t.bankDescription as string | undefined) ?? undefined,
      });
    }
  }
  return salida.filter((m) => m.referencia !== "");
}

/* ---------- Binance ----------
   Los depósitos de USDT. La API firma cada consulta con el secreto y
   exige que el reloj no esté corrido más de unos segundos. */

export async function binance(desde: Date): Promise<MovimientoApi[]> {
  const clave = process.env.BINANCE_API_KEY;
  const secreto = process.env.BINANCE_API_SECRET;
  if (!clave || !secreto) return [];

  const q = new URLSearchParams({
    startTime: String(desde.getTime()),
    timestamp: String(Date.now()),
    recvWindow: "20000",
  });
  const firma = createHmac("sha256", secreto).update(q.toString()).digest("hex");

  const r = await fetch(`https://api.binance.com/sapi/v1/capital/deposit/hisrec?${q}&signature=${firma}`, {
    headers: { "X-MBX-APIKEY": clave }, cache: "no-store",
  });
  const data = await json(r);
  if (!r.ok) throw rechazo("Binance", r, data);

  const filas = (Array.isArray(data) ? data : []) as Record<string, never>[];
  return filas
    /* 1 = acreditado. 0 es pendiente y 6 está en revisión: no es plata todavía. */
    .filter((d) => Number(d.status) === 1)
    .map((d) => {
      const monto = dinero(Number(d.amount ?? 0));
      return {
        proveedor: "binance" as const,
        referencia: String(d.txId ?? d.id ?? ""),
        monto, fee: 0, neto: monto,
        moneda: "USD" as Moneda,
        fecha: new Date(Number(d.insertTime ?? Date.now())).toISOString(),
        metodo: `${String(d.coin ?? "USDT")}${d.network ? ` (${String(d.network)})` : ""}`,
        descripcion: `Depósito ${String(d.coin ?? "USDT")}${d.network ? ` (${String(d.network)})` : ""}`,
      };
    })
    .filter((m) => m.monto > 0 && m.referencia !== "");
}

/* ---------- Trust (USDT en la blockchain) ----------
   Una billetera propia no tiene API ni dueño: lo que hay es la cadena,
   que es pública. Se mira quién le transfirió USDT a la dirección. */

const USDT_TRC20 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

export async function trust(desde: Date): Promise<MovimientoApi[]> {
  const direccion = process.env.TRUST_WALLET_ADDRESS;
  if (!direccion) return [];

  const q = new URLSearchParams({
    limit: "50", start: "0", sort: "-timestamp", count: "true",
    relatedAddress: direccion, contract_address: USDT_TRC20,
  });
  const cabeceras: Record<string, string> = {};
  if (process.env.TRONSCAN_API_KEY) cabeceras["TRON-PRO-API-KEY"] = process.env.TRONSCAN_API_KEY;

  const r = await fetch(`https://apilist.tronscanapi.com/api/token_trc20/transfers?${q}`, {
    headers: cabeceras, cache: "no-store",
  });
  const data = await json(r);
  if (!r.ok) throw rechazo("Tronscan", r, data);

  const filas = (data.token_transfers ?? []) as Record<string, never>[];
  return filas
    /* Sólo lo que entró a nuestra dirección, no lo que salió. */
    .filter((t) => String(t.to_address ?? "").toLowerCase() === direccion.toLowerCase())
    .map((t) => {
      const info = (t.tokenInfo ?? {}) as { tokenDecimal?: number; tokenAbbr?: string };
      const decimales = Number(info.tokenDecimal ?? 6);
      const monto = dinero(Number(t.quant ?? 0) / 10 ** decimales);
      return {
        proveedor: "trust" as const,
        referencia: String(t.transaction_id ?? ""),
        monto, fee: 0, neto: monto,
        moneda: "USD" as Moneda,
        fecha: new Date(Number(t.block_ts ?? Date.now())).toISOString(),
        /* La billetera entera: es lo único que dice quién pagó, y con ella la
           conciliación reconoce a quien ya pagó antes desde ahí. */
        metodo: `${info.tokenAbbr ?? "USDT"} (TRC20)`,
        descripcion: `${info.tokenAbbr ?? "USDT"} de ${String(t.from_address ?? "")}`,
      };
    })
    .filter((m) => m.monto > 0 && m.referencia !== "" && new Date(m.fecha) >= desde);
}

/* ---------- El saldo real de cada cuenta ----------
   Sólo de las que se pueden leer solas: la red de USDT (pública, hasta de un día pasado), el banco (Mercury) y Stripe (lo que hay hoy).
   La Financiera, Galicia y el efectivo se cuentan a mano. Ver lib/saldos-reales.ts para qué se hace con esto. */

const TRONGRID = "https://api.trongrid.io";
/* Tope de páginas de movimientos para llegar a un día pasado (200 por página). */
const PAGINAS_DE_TRONGRID = 10;

function cabecerasDeTron(): Record<string, string> {
  return process.env.TRONGRID_API_KEY ? { "TRON-PRO-API-KEY": process.env.TRONGRID_API_KEY } : {};
}

/* Sin clave, TronGrid deja UNA consulta por segundo y, si se pasa, suspende 5 segundos (429). Con una clave gratuita (TRONGRID_API_KEY)
   no hace falta esperar. Cada pedido reintenta con estas esperas (milisegundos); las pruebas las achican. */
export const ESPERAS_DE_TRON: number[] = [1300, 5500];

async function pedirATron(url: string, cabeceras: Record<string, string>): Promise<Response> {
  for (let intento = 0; ; intento++) {
    const r = await fetch(url, { headers: cabeceras, cache: "no-store" });
    if (r.status !== 429 || intento >= ESPERAS_DE_TRON.length) return r;
    await new Promise((ok) => setTimeout(ok, ESPERAS_DE_TRON[intento]));
  }
}

/* El saldo de hoy se recuerda unos segundos: la tarjeta de la Caja y el botón del arqueo lo piden casi a la vez. */
let enMemoria: { clave: string; hasta: number; saldo: SaldoReal } | null = null;
const SEGUNDOS_EN_MEMORIA = 20;

/** El saldo de USDT de la billetera, hoy o (con `al`) al cierre de un día pasado, que se reconstruye sacando lo que se movió desde entonces. */
export async function saldoDeTrust(al?: Date): Promise<SaldoReal | null> {
  const direccion = process.env.TRUST_WALLET_ADDRESS?.trim();
  if (!direccion) return null;
  const cabeceras = cabecerasDeTron();
  const queAl = al && al.getTime() < Date.now() - 120_000 ? al.getTime() : null;
  if (queAl === null && enMemoria && enMemoria.clave === direccion && enMemoria.hasta > Date.now()) return enMemoria.saldo;
  const ra = await pedirATron(`${TRONGRID}/v1/accounts/${direccion}?only_confirmed=true`, cabeceras);
  const da = await json(ra);
  if (!ra.ok) throw rechazo("TronGrid (saldo)", ra, da);
  const cuenta = ((da.data ?? []) as Obj[])[0];
  let actualMicro = 0;
  for (const t of ((cuenta?.trc20 ?? []) as Obj[])) if (t[USDT_TRC20] !== undefined) actualMicro = Number(t[USDT_TRC20]);
  if (!Number.isFinite(actualMicro)) throw new Error("TronGrid no mandó un saldo que se pueda leer.");

  const ahora = Date.now();
  const alMs = al && al.getTime() < ahora - 120_000 ? al.getTime() : null;
  const despues: Transferencia[] = [];
  if (alMs !== null) {
    let huella: string | undefined;
    for (let pagina = 0; ; pagina++) {
      if (pagina >= PAGINAS_DE_TRONGRID) throw new Error("Hay demasiados movimientos de la billetera después de esa fecha para reconstruir el saldo.");
      const q = new URLSearchParams({
        only_confirmed: "true", limit: "200", contract_address: USDT_TRC20, min_timestamp: String(alMs + 1), order_by: "block_timestamp,asc",
      });
      if (huella) q.set("fingerprint", huella);
      const r = await pedirATron(`${TRONGRID}/v1/accounts/${direccion}/transactions/trc20?${q}`, cabeceras);
      const d = await json(r);
      if (!r.ok) throw rechazo("TronGrid (movimientos)", r, d);
      for (const t of ((d.data ?? []) as Obj[])) {
        despues.push({ de: String(t.from ?? ""), a: String(t.to ?? ""), micro: Number(t.value ?? 0), ts: Number(t.block_timestamp ?? 0) });
      }
      huella = ((d.meta ?? {}) as Obj).fingerprint as string | undefined;
      if (!huella) break;
    }
  }
  const saldo: SaldoReal = {
    cuentaId: "proc_trust", saldo: saldoDeBilleteraEn(actualMicro, despues, direccion, alMs), moneda: "USD",
    al: new Date(alMs ?? ahora).toISOString(), fuente: FUENTES_DE_SALDO.proc_trust,
  };
  if (alMs === null) enMemoria = { clave: direccion, hasta: ahora + SEGUNDOS_EN_MEMORIA * 1000, saldo };
  return saldo;
}

/* Cuántos días para atrás se miran los movimientos para encontrar los que siguen pending (el banco los asienta en 24 a 48 horas). */
const DIAS_PARA_PENDIENTES_DE_MERCURY = 14;

/** Lo que el banco tiene en camino en sus cuentas de plata: las salidas que todavía no debitó y las entradas que todavía no acreditó.
 *  No se confía en un filtro de la API: se piden los movimientos recientes (como en `mercury()`) y se quedan los pending según las reglas de
 *  lib/mercury.ts, que dejan afuera lo anulado y lo interno (el pago de la tarjeta, las subcuentas). */
async function pendientesDeMercury(cabeceras: Record<string, string>, cuentas: Obj[]): Promise<Omit<PendientesDeBanco, "tarjeta">> {
  const extras = reglasExtraDeEntorno(process.env.MERCURY_REGLAS_INTERNAS);
  const q = new URLSearchParams({ limit: "500", start: new Date(Date.now() - DIAS_PARA_PENDIENTES_DE_MERCURY * 86400000).toISOString().slice(0, 10) });
  const resultado = { salidas: 0, nSalidas: 0, entradas: 0, nEntradas: 0 };
  const respuestas = await Promise.all(cuentas.filter((c) => c.id && !/credit/i.test(String(c.kind ?? ""))).map(async (c) => {
    const r = await fetch(`https://api.mercury.com/api/v1/account/${String(c.id)}/transactions?${q}`, { headers: cabeceras, cache: "no-store" });
    const data = await json(r);
    if (!r.ok) throw rechazo(`Mercury (movimientos de ${String(c.id)})`, r, data);
    return (data.transactions ?? []) as Record<string, unknown>[];
  }));
  for (const t of respuestas.flat()) {
    if (clasificarMercury(t, extras).tipo !== "en-proceso") continue;
    const monto = Number(t.amount);
    if (!Number.isFinite(monto) || monto === 0) continue;
    if (monto < 0) { resultado.salidas += -monto; resultado.nSalidas++; } else { resultado.entradas += monto; resultado.nEntradas++; }
  }
  return { salidas: dinero(resultado.salidas), nSalidas: resultado.nSalidas, entradas: dinero(resultado.entradas), nEntradas: resultado.nEntradas };
}

/** Lo que hay hoy en las cuentas del banco (las de crédito no cuentan: no son plata), con lo que el banco todavía no asentó. */
export async function saldoDeMercury(): Promise<SaldoReal | null> {
  const crudo = process.env.MERCURY_API_TOKEN?.trim();
  if (!crudo) return null;
  const clave = crudo.startsWith("secret-token:") ? crudo : `secret-token:${crudo}`;
  const cabeceras = { Authorization: `Bearer ${clave}` };
  const r = await fetch("https://api.mercury.com/api/v1/accounts", { headers: cabeceras, cache: "no-store" });
  const data = await json(r);
  if (!r.ok) throw rechazo("Mercury (cuentas)", r, data);
  const cuentas = (data.accounts ?? []) as Obj[];
  let actual = 0, disponible = 0, deudaDeTarjeta = 0;
  const tarjetas: string[] = [];
  for (const c of cuentas) {
    if (/credit/i.test(String(c.kind ?? ""))) {
      /* La tarjeta no es plata: no se suma, pero lo que debe explica por qué el banco puede tener más de lo esperado (un gasto con tarjeta no baja el saldo hasta que se paga). */
      const deuda = Number(c.currentBalance);
      if (Number.isFinite(deuda) && deuda !== 0) { tarjetas.push(money(dinero(deuda), "USD", 2)); deudaDeTarjeta += Math.abs(deuda); }
      continue;
    }
    const saldo = Number(c.currentBalance);
    if (!Number.isFinite(saldo)) throw new Error(`Mercury no mandó el saldo de la cuenta ${String(c.name ?? c.id ?? "")}.`);
    actual += saldo;
    disponible += Number.isFinite(Number(c.availableBalance)) ? Number(c.availableBalance) : saldo;
  }
  /* Lo pending: si no se puede leer, el saldo se devuelve igual (es lo principal) y la nota lo dice. */
  let pendientes: PendientesDeBanco | undefined;
  let sinPendientes = "";
  try {
    const p = await pendientesDeMercury(cabeceras, cuentas);
    pendientes = { ...p, ...(deudaDeTarjeta >= 0.005 ? { tarjeta: dinero(deudaDeTarjeta) } : {}) };
  } catch (err) {
    /* La deuda de la tarjeta se sabe igual (viene con las cuentas): si la diferencia es justo eso, se explica sola. */
    if (deudaDeTarjeta >= 0.005) pendientes = { salidas: 0, nSalidas: 0, entradas: 0, nEntradas: 0, tarjeta: dinero(deudaDeTarjeta) };
    sinPendientes = `No se pudieron leer los movimientos pendientes de Mercury (${err instanceof Error ? err.message : String(err)}): si el saldo no da, puede ser plata que el banco todavía no asentó.`;
  }
  const dif = dinero(actual - disponible);
  const notas = [
    pendientes && pendientes.nSalidas
      ? `${money(pendientes.salidas, "USD", 2)} en salidas todavía no debitadas (${pendientes.nSalidas === 1 ? "1 movimiento" : `${pendientes.nSalidas} movimientos`} pending): el banco las descuenta cuando las asienta.` : "",
    pendientes && pendientes.nEntradas
      ? `${money(pendientes.entradas, "USD", 2)} en entradas todavía no acreditadas (${pendientes.nEntradas === 1 ? "1 movimiento" : `${pendientes.nEntradas} movimientos`} pending).` : "",
    /* Lo disponible descuenta las salidas pending (las entradas no suben hasta acreditarse): si son esas, ya está dicho y no se repite. */
    Math.abs(dif) >= 0.01 && !(pendientes && Math.abs(dif - pendientes.salidas) < 0.01)
      ? `Mercury marca ${money(dinero(disponible), "USD", 2)} disponibles: la diferencia son movimientos que todavía no se acreditaron.` : "",
    tarjetas.length ? `Las tarjetas de crédito de Mercury marcan ${tarjetas.join(" y ")} (no se suman: lo gastado con tarjeta baja el saldo recién cuando se paga).` : "",
    sinPendientes,
  ].filter(Boolean).join(" ");
  return {
    cuentaId: "proc_mercury", saldo: dinero(actual), disponible: dinero(disponible), moneda: "USD", al: new Date().toISOString(), fuente: FUENTES_DE_SALDO.proc_mercury,
    ...(notas ? { nota: notas } : {}),
    ...(pendientes && (pendientes.nSalidas || pendientes.nEntradas || pendientes.tarjeta) ? { pendientes } : {}),
  };
}

/** Lo que hay hoy en Stripe: lo disponible más lo que está por pasar a estar disponible (todavía no se retiró al banco). */
export async function saldoDeStripe(): Promise<SaldoReal | null> {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return null;
  const r = await fetch("https://api.stripe.com/v1/balance", { headers: { Authorization: `Bearer ${clave}` }, cache: "no-store" });
  const data = await json(r);
  if (!r.ok) throw rechazo("Stripe (saldo)", r, data);
  const suma = (lista: unknown, moneda: string) => ((lista ?? []) as Obj[])
    .filter((x) => String(x.currency ?? "").toLowerCase() === moneda).reduce((a, x) => a + Number(x.amount ?? 0), 0);
  const disponible = suma(data.available, "usd");
  const pendiente = suma(data.pending, "usd");
  const otras = new Set([...((data.available ?? []) as Obj[]), ...((data.pending ?? []) as Obj[])]
    .map((x) => String(x.currency ?? "").toLowerCase()).filter((m) => m && m !== "usd"));
  const notas = [
    pendiente ? `${money(dinero(pendiente / 100), "USD", 2)} están pendientes de acreditarse en Stripe.` : "",
    otras.size ? `Stripe también tiene saldo en ${[...otras].map((m) => m.toUpperCase()).join(", ")}: no se suma.` : "",
  ].filter(Boolean).join(" ");
  return {
    cuentaId: "proc_stripe", saldo: dinero((disponible + pendiente) / 100), moneda: "USD", al: new Date().toISOString(), fuente: FUENTES_DE_SALDO.proc_stripe,
    ...(notas ? { nota: notas } : {}),
  };
}

/* ---------- Qué pasó de verdad en la cuenta (lib/movimientos-del-banco.ts) ---------- */

export interface RespuestaDeMovimientos { movimientos: MovimientoDelBanco[]; avisos: string[]; conectada: boolean }

/** Lo que movió Mercury desde un día: las cuentas de plata y también la tarjeta de crédito (de ahí salen las compras, el cashback). Un movimiento
 *  anulado no se trae. Si una cuenta no se puede leer, el resto se devuelve y el aviso lo dice. */
export async function movimientosDeMercury(desde: Date): Promise<RespuestaDeMovimientos> {
  const crudo = process.env.MERCURY_API_TOKEN?.trim();
  if (!crudo) return { movimientos: [], avisos: [], conectada: false };
  const clave = crudo.startsWith("secret-token:") ? crudo : `secret-token:${crudo}`;
  const cabeceras = { Authorization: `Bearer ${clave}` };
  const rc = await fetch("https://api.mercury.com/api/v1/accounts", { headers: cabeceras, cache: "no-store" });
  const cuentas = await json(rc);
  if (!rc.ok) throw rechazo("Mercury (cuentas)", rc, cuentas);
  const extras = reglasExtraDeEntorno(process.env.MERCURY_REGLAS_INTERNAS);
  const q = new URLSearchParams({ limit: "500", start: desde.toISOString().slice(0, 10) });
  const avisos: string[] = [];
  const movimientos: MovimientoDelBanco[] = [];
  const vistos = new Set<string>();
  await Promise.all(((cuentas.accounts ?? []) as Obj[]).filter((c) => c.id).map(async (c) => {
    try {
      const r = await fetch(`https://api.mercury.com/api/v1/account/${String(c.id)}/transactions?${q}`, { headers: cabeceras, cache: "no-store" });
      const d = await json(r);
      if (!r.ok) throw rechazo(`Mercury (movimientos de ${String(c.name ?? c.id)})`, r, d);
      const lista = (d.transactions ?? []) as Record<string, unknown>[];
      for (const t of lista) {
        const m = movimientoDeMercury(t, "proc_mercury", extras);
        if (m && !vistos.has(m.ref) && new Date(m.fecha) >= desde) { vistos.add(m.ref); movimientos.push(m); }
      }
      /* La tarjeta de crédito que no devuelve compras: el banco no las muestra por su API y sólo se ve el pago de la tarjeta. */
      if (/credit/i.test(String(c.kind ?? "")) && lista.length === 0) avisos.push(`El banco no mostró compras de la tarjeta «${String(c.name ?? "de crédito")}»: sólo se ve lo que se paga de la tarjeta.`);
    } catch (err) {
      avisos.push(err instanceof Error ? err.message : String(err));
    }
  }));
  movimientos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  return { movimientos, avisos, conectada: true };
}

/** Lo que movió Stripe desde un día (balance transactions): cobros, comisiones, reembolsos, retiros, ajustes. */
export async function movimientosDeStripe(desde: Date): Promise<RespuestaDeMovimientos> {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return { movimientos: [], avisos: [], conectada: false };
  const movimientos: MovimientoDelBanco[] = [];
  let despuesDe: string | undefined;
  for (let pagina = 0; pagina < 5; pagina++) {
    const q = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(desde.getTime() / 1000)) });
    if (despuesDe) q.set("starting_after", despuesDe);
    const r = await fetch(`https://api.stripe.com/v1/balance_transactions?${q}`, { headers: { Authorization: `Bearer ${clave}` }, cache: "no-store" });
    const d = await json(r);
    if (!r.ok) throw rechazo("Stripe (movimientos)", r, d);
    const lista = (d.data ?? []) as Record<string, unknown>[];
    for (const t of lista) { const m = movimientoDeStripe(t, "proc_stripe"); if (m) movimientos.push(m); }
    if (!d.has_more || lista.length === 0) break;
    despuesDe = String(lista[lista.length - 1].id);
  }
  movimientos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  return { movimientos, avisos: [], conectada: true };
}

/** Lo que movió la billetera de USDT desde un día, leído de la red: lo que entró, lo que salió y la comisión de cada envío. */
export async function movimientosDeTrust(desde: Date): Promise<RespuestaDeMovimientos> {
  const direccion = process.env.TRUST_WALLET_ADDRESS?.trim();
  if (!direccion) return { movimientos: [], avisos: [], conectada: false };
  const ts: { id: string; de: string; a: string; micro: number; ts: number }[] = [];
  const avisos: string[] = [];
  let huella: string | undefined;
  for (let pagina = 0; ; pagina++) {
    if (pagina >= PAGINAS_DE_TRONGRID) { avisos.push("La billetera tuvo demasiados movimientos: se muestran los más nuevos."); break; }
    const q = new URLSearchParams({
      only_confirmed: "true", limit: "200", contract_address: USDT_TRC20, min_timestamp: String(desde.getTime()), order_by: "block_timestamp,desc",
    });
    if (huella) q.set("fingerprint", huella);
    const r = await pedirATron(`${TRONGRID}/v1/accounts/${direccion}/transactions/trc20?${q}`, cabecerasDeTron());
    const d = await json(r);
    if (!r.ok) throw rechazo("TronGrid (movimientos)", r, d);
    for (const t of ((d.data ?? []) as Obj[])) {
      /* Un permiso («Approval») figura en la misma lista y no mueve plata. */
      if (t.type && t.type !== "Transfer") continue;
      ts.push({ id: String(t.transaction_id ?? ""), de: String(t.from ?? ""), a: String(t.to ?? ""), micro: Number(t.value ?? 0), ts: Number(t.block_timestamp ?? 0) });
    }
    huella = ((d.meta ?? {}) as Obj).fingerprint as string | undefined;
    if (!huella) break;
  }
  return { movimientos: movimientosDeUsdt(ts, direccion, "proc_trust"), avisos, conectada: true };
}

const LECTORES: Record<string, (al?: Date) => Promise<SaldoReal | null>> = {
  proc_trust: saldoDeTrust,
  proc_mercury: () => saldoDeMercury(),
  proc_stripe: () => saldoDeStripe(),
  /* Bank of America no tiene API: se lee por Plaid, si alguien conectó la cuenta desde Ajustes → Integraciones (lib/plaid-servidor.ts). */
  proc_bofa: () => saldoDeBofa(),
};

/** El saldo real de las cuentas pedidas (por defecto, todas las que se leen solas). Un error de una no tumba a las otras; las que no
 *  están conectadas y las que no se pueden leer para un día pasado viajan aparte. */
export async function saldosReales(cuentas: string[] = Object.keys(LECTORES), al?: Date): Promise<RespuestaDeSaldos> {
  const salida: RespuestaDeSaldos = { saldos: [], errores: [], sinConexion: [], soloHoy: [] };
  const pasado = Boolean(al) && (al as Date).getTime() < Date.now() - 600_000;
  await Promise.all(cuentas.filter((c) => LECTORES[c]).map(async (cuentaId) => {
    /* Sólo la red guarda la historia: el banco y Stripe dicen lo de ahora. */
    if (pasado && cuentaId !== "proc_trust") { salida.soloHoy.push(cuentaId); return; }
    try {
      const s = await LECTORES[cuentaId](al);
      if (s) salida.saldos.push(s); else salida.sinConexion.push(cuentaId);
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : String(err);
      salida.errores.push({ cuentaId, mensaje } satisfies ErrorDeSaldo);
    }
  }));
  return salida;
}

