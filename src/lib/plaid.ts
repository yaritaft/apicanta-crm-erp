import type { EstadoApp, Gasto, ID } from "./types";
import { limpiarDescripcionBofa, refDeBofa, tipoDelBancoDeBofa, type FilaBofa } from "./gastos-bofa";
import { armarFilasDeBofa, gastosDeFilas } from "./gastos-masivos";
import { gastoDelMovimiento, type MovimientoDelBanco } from "./movimientos-del-banco";
import { hayQuePreguntar } from "./salidas-del-banco";
import { TOLERANCIA_DE_SALDO, type PendientesDeBanco } from "./saldos-reales";

/* ==================================================================
   Lo que trae Plaid del Bank of America, dicho como lo dice el resto de la app.

   Bank of America no tiene una API que la app pueda leer sola (sacó hasta el formato OFX): Plaid sí, con el permiso de sólo lectura que da quien
   tiene acceso a la cuenta (lib/plaid-servidor.ts). Lo que devuelve Plaid se traduce acá al MISMO formato que el CSV del banco (`FilaBofa`), y de ahí
   en adelante es todo lo que ya existe: las reglas de qué es un gasto y qué se deja afuera (`queEsBofa`), la categoría, no repetir lo que ya está
   cargado y cómo se arma cada gasto (`armarFilasDeBofa`, `gastosDeFilas`). Un movimiento entra igual lo traiga el CSV o Plaid, y si entra por los
   dos caminos se reconoce como el mismo.

   Ojo con el signo: Plaid cuenta POSITIVO lo que sale de la cuenta y negativo lo que entra (una compra con la tarjeta de débito es positiva, un depósito
   es negativo). La app, como el CSV del banco, al revés: entra +, sale −. Acá se da vuelta una sola vez.

   Sin React ni red: se prueba con transacciones de ejemplo.
   ================================================================== */

export interface PlaidTransaccion {
  transaction_id: string;
  account_id: string;
  /* Positivo: sale plata de la cuenta. Negativo: entra. */
  amount: number;
  iso_currency_code?: string | null;
  /* Pending: el día que ocurrió. Asentada: el día que se asentó (aaaa-mm-dd). */
  date: string;
  name?: string | null;
  merchant_name?: string | null;
  /* Lo que dice el banco, entero: sólo viene si se pide (`include_original_description`). */
  original_description?: string | null;
  pending?: boolean;
  pending_transaction_id?: string | null;
}

export interface PlaidCuenta {
  account_id: string;
  name?: string | null;
  official_name?: string | null;
  mask?: string | null;
  /* «depository» (cuenta corriente, de ahorro), «credit» (tarjeta), «loan»… */
  type?: string | null;
  subtype?: string | null;
  balances?: { available?: number | null; current?: number | null; iso_currency_code?: string | null } | null;
}

/* Lo que se guarda de cada cuenta que se eligió en Plaid (sin saldos: esos se piden cuando hacen falta). */
export interface CuentaDelBanco {
  id: string;
  nombre: string;
  mascara?: string;
  tipo?: string;
  subtipo?: string;
}

const texto = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const r2 = (n: number) => Math.round(n * 100) / 100;

export function cuentaDelBanco(c: PlaidCuenta): CuentaDelBanco {
  return {
    id: c.account_id,
    nombre: texto(c.official_name) || texto(c.name) || "Cuenta",
    ...(texto(c.mask) ? { mascara: texto(c.mask) } : {}),
    ...(texto(c.type) ? { tipo: texto(c.type) } : {}),
    ...(texto(c.subtype) ? { subtipo: texto(c.subtype) } : {}),
  };
}

/** Lo que dice el banco de la transacción, entero. El nombre limpio de Plaid («Whop») sirve para mostrar, pero las reglas de qué es cada
 *  movimiento se escribieron sobre el texto del banco («Whop Inc DES:Whop Inc/p ID:…»). */
export const descripcionDePlaid = (t: PlaidTransaccion): string => texto(t.original_description) || texto(t.name) || texto(t.merchant_name);

export interface FilaDePlaid {
  fila: FilaBofa;
  t: PlaidTransaccion;
}

/** Las transacciones de Plaid como filas del export de Bank of America. Sólo dólares; lo pending sólo si se pide (no es plata hasta asentarse y al
 *  asentarse cambia de id). Los iguales del mismo día (dos cafés) llevan su número, igual que en el CSV, en un orden que no cambia entre lecturas. */
export function filasBofaDePlaid(ts: readonly PlaidTransaccion[], cuentas: readonly PlaidCuenta[], opciones: { pendientes?: boolean } = {}): FilaDePlaid[] {
  const tipoDe = new Map(cuentas.map((c) => [c.account_id, texto(c.type).toLowerCase()] as const));
  const validas = ts.filter((t) => {
    if (!t.transaction_id || !/^\d{4}-\d{2}-\d{2}$/.test(texto(t.date))) return false;
    if (!Number.isFinite(t.amount) || t.amount === 0) return false;
    const moneda = texto(t.iso_currency_code).toUpperCase();
    if (moneda && moneda !== "USD") return false;
    return Boolean(t.pending) ? Boolean(opciones.pendientes) : true;
  });
  validas.sort((a, b) => a.date.localeCompare(b.date) || a.transaction_id.localeCompare(b.transaction_id));
  const vistas = new Map<string, number>();
  return validas.map((t) => {
    const monto = r2(-t.amount);
    const descripcion = descripcionDePlaid(t);
    const clave = `${t.date}|${Math.round(Math.abs(monto) * 100)}|${monto < 0 ? "-" : "+"}|${descripcion.toLowerCase()}`;
    const repetida = (vistas.get(clave) ?? 0) + 1;
    vistas.set(clave, repetida);
    const origen: FilaBofa["origen"] = tipoDe.get(t.account_id) === "credit" ? "tarjeta" : "cuenta";
    return { t, fila: { fecha: t.date, descripcion, monto, origen, repetida } };
  });
}

/** Lo que movió la cuenta, para «Qué pasó en la cuenta»: cada movimiento con su tipo y la misma referencia con la que se guarda el gasto cargado
 *  (`extra.bancoRef`), así se reconoce como cargado venga de donde venga. */
export function movimientosDelBancoDePlaid(ts: readonly PlaidTransaccion[], cuentas: readonly PlaidCuenta[], cuentaId: ID = "proc_bofa"): MovimientoDelBanco[] {
  return filasBofaDePlaid(ts, cuentas, { pendientes: true }).map(({ fila, t }): MovimientoDelBanco => {
    const nombre = limpiarDescripcionBofa(fila.descripcion);
    const comercio = texto(t.merchant_name);
    return {
      ref: refDeBofa(fila),
      /* Lo asentado trae el id que tenía cuando estaba pendiente: con los dos se reconoce lo que se cargó antes de asentarse. */
      refApp: [t.transaction_id, texto(t.pending_transaction_id)].filter(Boolean),
      cuentaId,
      fecha: `${fila.fecha}T15:00:00.000Z`,
      monto: fila.monto,
      contraparte: comercio || nombre,
      ...(fila.descripcion && fila.descripcion !== (comercio || nombre) ? { detalle: fila.descripcion } : {}),
      tipo: tipoDelBancoDeBofa(fila),
      ...(t.pending ? { pendiente: true } : {}),
    };
  }).sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/* ---------- Cuánto hay ---------- */

export interface SaldoDePlaid {
  /* Lo asentado (`current`). */
  saldo: number;
  /* Lo que se puede usar hoy (`available`): lo que muestra el banco al entrar. */
  disponible: number;
  /* Lo que el banco todavía no asentó. */
  pendientes?: Omit<PendientesDeBanco, "tarjeta">;
}

/** Cuánto hay en las cuentas de plata. Plaid da dos números y no son lo mismo: `current` es lo asentado y NO descuenta lo pendiente; `available` sí. Con
 *  un retiro retenido, `current` sigue mostrando la plata que ya no está hasta que el banco lo asienta (28/12: US$ 70.000).
 *  Los saldos se piden en vivo pero los movimientos Plaid los actualiza pocas veces por día: lo pendiente se detalla con los movimientos sólo si cierran con
 *  los saldos; si no cierran, manda la diferencia entre los dos saldos. */
export function saldoDeLasCuentas(cuentas: readonly PlaidCuenta[], ts: readonly PlaidTransaccion[]): SaldoDePlaid {
  const num = (x: number | null | undefined): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const ids = new Set(cuentas.map((c) => c.account_id));
  const saldo = r2(cuentas.reduce((s, c) => s + (num(c.balances?.current) ?? num(c.balances?.available) ?? 0), 0));
  const enCamino = filasBofaDePlaid(ts.filter((t) => t.pending && ids.has(t.account_id)), cuentas, { pendientes: true }).map((x) => x.fila.monto);
  const sale = enCamino.filter((m) => m < 0), entra = enCamino.filter((m) => m > 0);
  const salidas = r2(-sale.reduce((s, m) => s + m, 0)), entradas = r2(entra.reduce((s, m) => s + m, 0));
  const detalle = { salidas, nSalidas: sale.length, entradas, nEntradas: entra.length };

  /* Si el banco no informa lo disponible, se saca de los movimientos pendientes. */
  const informado = cuentas.every((c) => num(c.balances?.available) !== null || num(c.balances?.current) === null);
  if (!informado) return { saldo, disponible: r2(saldo - salidas + entradas), ...(enCamino.length ? { pendientes: detalle } : {}) };

  const disponible = r2(cuentas.reduce((s, c) => s + (num(c.balances?.available) ?? 0), 0));
  const falta = r2(saldo - disponible);
  if (Math.abs(falta) < 0.005) return { saldo, disponible };
  /* Hay bancos que no cuentan las entradas en lo disponible hasta que se acreditan. */
  const cierra = enCamino.length > 0 && (Math.abs(falta - (salidas - entradas)) < TOLERANCIA_DE_SALDO || Math.abs(falta - salidas) < TOLERANCIA_DE_SALDO);
  return {
    saldo, disponible,
    pendientes: cierra ? detalle : { salidas: Math.max(falta, 0), nSalidas: 0, entradas: Math.max(-falta, 0), nEntradas: 0 },
  };
}

/* ---------- Cargar los gastos solos ---------- */

export interface GastosAutomaticos {
  /* Listos para guardar, con un id que sale de la referencia del banco: guardarlos dos veces no duplica. */
  gastos: Gasto[];
  /* De los que se cargan, los que no se supo a qué categoría van (quedan en «Pendiente de revisión»). */
  paraRevisar: number;
  /* Los que se dejaron afuera con su motivo (pago de la tarjeta, entre cuentas propias, lo que entra). */
  afuera: number;
  /* Los que ya estaban cargados (por su referencia o uno igual de otro día). */
  yaCargados: number;
}

/** El id del gasto sale de la referencia del banco: la misma transacción siempre da el mismo gasto, y el cron puede pasar cien veces. */
export const idDeGastoDeBanco = (bancoRef: string): ID => `gas_${bancoRef.replace(/[^a-zA-Z0-9]+/g, "_")}`.slice(0, 120);

/** Los gastos que hay que cargar de lo que trajo Plaid, con las mismas reglas y la misma categoría que cuando se pega el CSV. Sólo lo asentado y desde
 *  `desde` (aaaa-mm-dd): lo anterior se carga a mano o con el CSV. Una transferencia a un tercero o una salida grande no se carga sola: puede ser un
 *  retiro, un pase a la Financiera o un gasto, y el banco no lo dice (el retiro de US$ 70.000 del 28/12 iba a entrar como «Comisiones bancarias»). Se
 *  pregunta (lib/salidas-del-banco.ts). Lo que alguien ya cargó cuando el banco no lo había asentado tampoco entra otra vez. */
export function gastosAutomaticos(
  ts: readonly PlaidTransaccion[], cuentas: readonly PlaidCuenta[], e: EstadoApp, opciones: { desde: string; ahora?: Date },
): GastosAutomaticos {
  const ahora = opciones.ahora ?? new Date();
  const movs = movimientosDelBancoDePlaid(ts, cuentas);
  const noVan = new Set(movs.filter((m) => {
    if (hayQuePreguntar(m, e)) return true;
    const g = gastoDelMovimiento(e, m, movs);
    return Boolean(g) && g!.extra?.bancoRef !== m.ref;
  }).map((m) => m.ref));
  const filas = filasBofaDePlaid(ts, cuentas).filter((x) => x.fila.fecha >= opciones.desde && !noVan.has(refDeBofa(x.fila)));
  if (filas.length === 0) return { gastos: [], paraRevisar: 0, afuera: 0, yaCargados: 0 };
  const masivas = armarFilasDeBofa(filas.map((x) => x.fila), { e, hoy: ahora });
  const lote = `bofa-plaid-${ahora.toISOString().slice(0, 13)}`;
  const idPlaid = new Map(filas.map((x) => [refDeBofa(x.fila), x.t.transaction_id] as const));
  const gastos = gastosDeFilas(masivas, e, lote, ahora.toISOString()).map((g): Gasto => {
    const ref = typeof g.extra?.bancoRef === "string" ? g.extra.bancoRef : "";
    return { ...g, id: idDeGastoDeBanco(ref), extra: { ...g.extra, origen: "bofa-plaid", cargaAutomatica: true, ...(idPlaid.get(ref) ? { plaidId: idPlaid.get(ref) } : {}) } };
  }).filter((g) => typeof g.extra.bancoRef === "string");
  return {
    gastos,
    paraRevisar: gastos.filter((g) => g.categoria === "Pendiente de revisión").length,
    afuera: masivas.filter((f) => !f.incluir && f.afuera).length,
    yaCargados: masivas.filter((f) => f.yaCargada && !f.incluir).length,
  };
}
