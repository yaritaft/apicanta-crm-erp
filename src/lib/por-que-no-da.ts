import type { Arqueo, EstadoApp, ID, Moneda } from "./types";
import type { CuentaDelArqueo, EsperadoDelArqueo } from "./arqueo";
import { fechaDeAcreditacion, retenciones } from "./acreditacion";
import { enSuCuenta } from "./cuenta-unificada";
import { esDevolucionConfirmada, pesosQueSalieron } from "./devoluciones";
import { fechaDePago, montoOriginalConSigno } from "./gastos";
import { cuentaDeGasto, llego } from "./traspasos";

/* ==================================================================
   Por qué no da un arqueo: de dónde sale cada dólar de la diferencia.

   Aldana (19/12): «los arqueos de caja nunca me dan exactos. Por más que coincida todo lo que esperaba la app con lo que yo estoy poniendo,
   siempre queda diferencia y nunca entiendo de dónde viene». Tres cosas lo causaban:
     · lo esperado de cada cuenta se mostraba redondeado: al copiarlo, cada cuenta «daba» (menos de un dólar) y los centavos de todas, sumados,
       marcaban una diferencia en el total;
     · una cuenta con plata que quedaba sin contar (o plegada en «Otros») restaba entera del total, sin avisar;
     · el arqueo guardado decía sólo el total: en qué cuenta estaba la diferencia no lo decía nadie.

   Ahora la diferencia se parte en partidas que SIEMPRE suman el total:
     · cuenta       → lo contado no es lo que tendría que haber en esa cuenta;
     · sin-contar   → tendría que haber plata y no se escribió nada;
     · sin-cuenta   → gastos que no dicen de qué cuenta salieron (el total los resta; ninguna cuenta);
     · centavos     → lo que queda de redondear: no es una diferencia;
     · app          → lo que no sale de nada de lo anterior. Tiene que ser cero: si aparece, es un error de la app y no de quien contó.

   Sin React ni red.
   ================================================================== */

export type TipoDePartida = "cuenta" | "sin-contar" | "sin-cuenta" | "app";

export interface PartidaDeDiferencia {
  tipo: TipoDePartida;
  cuentaId?: ID;
  nombre: string;
  moneda: Moneda;
  /* En la moneda de la cuenta y en la base. Positivo: sobra; negativo: falta. */
  monto: number;
  montoBase: number;
  esperado?: number;
  contado?: number;
}

export interface PorQueNoDa {
  /* Lo que hay que mirar, de mayor a menor. Vacío: el arqueo da. */
  partidas: PartidaDeDiferencia[];
  /* Lo que queda de redondear cada cuenta (siempre menos que la tolerancia de cada una). */
  centavos: number;
  da: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Menos que esto en una cuenta es redondeo, no una diferencia (en su moneda). */
export const toleranciaDe = (moneda: Moneda): number => (moneda === "ARS" ? 100 : 1);

/** Parte la diferencia de un arqueo en sus partidas. `diferencia` = la suma de las partidas + los centavos, siempre. */
export function partirLaDiferencia(
  cuentas: readonly CuentaDelArqueo[], saldos: Arqueo["saldos"], diferencia: number | null, sinCuenta: number, tipoCambio: number, base: Moneda,
): PorQueNoDa {
  if (diferencia === null) return { partidas: [], centavos: 0, da: true };
  const partidas: PartidaDeDiferencia[] = [];
  let centavos = 0;
  for (const c of cuentas) {
    if (c.esperado === undefined) continue;
    const s = saldos.find((x) => x.procesadorId === c.procesador.id);
    const tc = c.moneda === base ? 1 : s && s.monto && s.montoBase ? s.monto / s.montoBase : tipoCambio;
    if (!(tc > 0)) continue;
    const monto = r2((s?.monto ?? 0) - c.esperado);
    const montoBase = c.moneda === base ? monto : r2((s?.montoBase ?? 0) - c.esperado / tc);
    if (Math.abs(monto) < toleranciaDe(c.moneda)) { centavos += montoBase; continue; }
    partidas.push({ tipo: s ? "cuenta" : "sin-contar", cuentaId: c.procesador.id, nombre: c.procesador.nombre, moneda: c.moneda, monto, montoBase, esperado: c.esperado, contado: s?.monto });
  }
  if (Math.abs(sinCuenta) >= 0.01) partidas.push({ tipo: "sin-cuenta", nombre: "Gastos sin cuenta", moneda: base, monto: r2(sinCuenta), montoBase: r2(sinCuenta) });
  /* Lo que no sale de ninguna cuenta: los redondeos de pasar pesos a dólares entran en los centavos; si es más que eso, se dice. */
  const resto = r2(diferencia - partidas.reduce((a, p) => a + p.montoBase, 0) - centavos);
  if (Math.abs(resto) >= 1) partidas.push({ tipo: "app", nombre: "Sin explicar", moneda: base, monto: resto, montoBase: resto });
  else centavos += resto;
  partidas.sort((a, b) => Math.abs(b.montoBase) - Math.abs(a.montoBase));
  return { partidas, centavos: r2(centavos) || 0, da: partidas.length === 0 };
}

/* ---------- Qué puede ser ---------- */

/* Un movimiento que tocó una cuenta: lo mismo que suma `saldosEsperados`, de a uno. */
export interface MovimientoDeCuenta { id: ID; tipo: "cobro" | "gasto" | "devolucion" | "pase"; texto: string; fecha: string; efecto: number }

/** Todo lo que movió una cuenta en (desde, hasta], en su moneda. La suma es lo que `saldosEsperados` le suma y le resta. */
export function movimientosDeCuenta(estado: EstadoApp, cuentaId: ID, desdeIso: string | null, hastaIso: string, alIso: string = hastaIso): MovimientoDeCuenta[] {
  const e = enSuCuenta(estado, alIso);
  const desde = desdeIso ? Date.parse(desdeIso) : -Infinity, hasta = Date.parse(hastaIso);
  const dentro = (iso: string) => { const t = Date.parse(iso); return t > desde && t <= hasta; };
  const ars = (e.procesadores.find((p) => p.id === cuentaId)?.moneda ?? "USD") === "ARS";
  const tcAjustes = e.ajustes.tipoCambio;
  const nombre = (id?: ID) => e.procesadores.find((p) => p.id === id)?.nombre ?? "otra cuenta";
  const out: MovimientoDeCuenta[] = [];
  const sumar = (m: MovimientoDeCuenta) => { if (Number.isFinite(m.efecto) && m.efecto) out.push({ ...m, efecto: r2(m.efecto) }); };

  const retencion = retenciones(e.procesadores);
  const cliente = new Map((e.ventas ?? []).map((v) => [v.id, v.contactoNombre] as const));
  const ventaDe = new Map((e.cuotas ?? []).map((c) => [c.id, c.ventaId] as const));
  for (const p of e.pagos) {
    if (p.procesadorId !== cuentaId) continue;
    const fecha = fechaDeAcreditacion(p, retencion);
    if (!dentro(fecha)) continue;
    const tc = p.tipoCambio ?? tcAjustes;
    const efecto = ars ? (p.montoArs ?? (tc > 0 ? p.monto * tc : NaN)) - (tc > 0 ? p.feeMonto * tc : 0) : p.monto - p.feeMonto;
    const quien = cliente.get(ventaDe.get(p.cuotaId) ?? "");
    sumar({ id: p.id, tipo: "cobro", texto: quien ? `el cobro de ${quien}` : "un cobro", fecha, efecto });
  }
  for (const d of e.devoluciones ?? []) {
    if (d.procesadorId !== cuentaId || !esDevolucionConfirmada(d) || !dentro(d.fecha)) continue;
    const quien = cliente.get(d.ventaId ?? "");
    sumar({ id: d.id, tipo: "devolucion", texto: quien ? `la devolución a ${quien}` : "una devolución", fecha: d.fecha, efecto: ars ? -pesosQueSalieron(e, d) : -d.monto });
  }
  for (const g of e.gastos) {
    if (g.extra?.traspasoId || cuentaDeGasto(g, e.procesadores) !== cuentaId || !dentro(fechaDePago(g))) continue;
    const original = montoOriginalConSigno(g);
    const salio = !ars ? g.monto : original?.moneda === "ARS" ? original.monto : tcAjustes > 0 ? g.monto * tcAjustes : NaN;
    sumar({ id: g.id, tipo: "gasto", texto: `«${g.concepto || g.categoria}»`, fecha: fechaDePago(g), efecto: -salio });
  }
  for (const t of e.traspasos ?? []) {
    if (t.estado !== "confirmado") continue;
    const ruta = `el pase de ${nombre(t.origenId)} a ${nombre(t.destinoId)}`;
    if (t.origenId === cuentaId && dentro(t.fecha)) sumar({ id: t.id, tipo: "pase", texto: ruta, fecha: t.fecha, efecto: -t.montoSale });
    if (t.destinoId === cuentaId && llego(t) && dentro(t.fechaLlega ?? t.fecha)) sumar({ id: t.id, tipo: "pase", texto: ruta, fecha: t.fechaLlega ?? t.fecha, efecto: t.montoLlega });
  }
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha));
}

export type PistaDeDiferencia =
  | { tipo: "corrige-anterior" | "corrige-siguiente"; arqueoId: ID; fecha: string }
  | { tipo: "cuenta-cruzada"; cuentaId: ID; nombre: string }
  | { tipo: "de-mas-en-la-app" | "despues-del-corte" | "ya-ajustado"; movimiento: MovimientoDeCuenta };

const DIA = 86400000;

/* Dos diferencias que se anulan: iguales y de signo contrario, salvo lo que se cargó en el medio (hasta el 1 %). */
const seAnulan = (a: number, b: number, moneda: Moneda) => a * b < 0 && Math.abs(a + b) <= Math.max(toleranciaDe(moneda), Math.max(Math.abs(a), Math.abs(b)) * 0.011);

/**
 * Qué puede ser la diferencia de una cuenta, mirando lo que hay cargado: si la corrige el arqueo de al lado (se contó mal una vez), si está al revés
 * en otra cuenta, o si hay un movimiento por ese importe justo. Sin pista, hay que abrir la cuenta y buscarlo.
 */
export function pistaDe(
  e: EstadoApp, a: Pick<Arqueo, "fecha">, calculo: Pick<EsperadoDelArqueo, "previo" | "porque">, p: PartidaDeDiferencia,
  vecinos: { anterior?: { arqueo: Arqueo; porque: PorQueNoDa }; siguiente?: { arqueo: Arqueo; porque: PorQueNoDa } } = {},
): PistaDeDiferencia | null {
  if (p.tipo !== "cuenta" || !p.cuentaId) return null;
  for (const [tipo, v] of [["corrige-anterior", vecinos.anterior], ["corrige-siguiente", vecinos.siguiente]] as const) {
    const otra = v?.porque.partidas.find((x) => x.cuentaId === p.cuentaId && x.tipo === "cuenta");
    if (v && otra && seAnulan(p.monto, otra.monto, p.moneda)) return { tipo, arqueoId: v.arqueo.id, fecha: v.arqueo.fecha };
  }
  const tolerancia = toleranciaDe(p.moneda);
  const cruzada = calculo.porque.partidas.find((x) => x.tipo === "cuenta" && x.cuentaId !== p.cuentaId && x.moneda === p.moneda && Math.abs(x.monto + p.monto) < tolerancia);
  if (cruzada) return { tipo: "cuenta-cruzada", cuentaId: cruzada.cuentaId!, nombre: cruzada.nombre };
  /* Con un importe chico, cualquier comisión coincide: no es una pista. */
  if (Math.abs(p.monto) < tolerancia * 10) return null;
  const justo = (n: number) => Math.abs(n - p.monto) < tolerancia;
  const despues = movimientosDeCuenta(e, p.cuentaId, a.fecha, new Date(Date.parse(a.fecha) + 3 * DIA).toISOString(), a.fecha).filter((m) => justo(m.efecto));
  if (despues.length === 1) return { tipo: "despues-del-corte", movimiento: despues[0] };
  const deMas = movimientosDeCuenta(e, p.cuentaId, calculo.previo?.fecha ?? null, a.fecha).filter((m) => justo(-m.efecto));
  if (deMas.length !== 1) return null;
  /* Ya se descontó con un ajuste (lib/cargado-despues-de-contar.ts): no hay nada que hacer. */
  const ajustado = e.gastos.some((g) => g.extra?.ajusteDe === deMas[0].id);
  return { tipo: ajustado ? "ya-ajustado" : "de-mas-en-la-app", movimiento: deMas[0] };
}

/** Lo que hay que decir de un arqueo en una línea: «Financiera USD Juan (faltan 159)». Vacío si da. */
export function resumenDePorQue(x: PorQueNoDa, dinero: (monto: number, moneda: Moneda) => string, cuantas = 2): string {
  const partes = x.partidas.slice(0, cuantas).map((p) => `${p.nombre} (${p.tipo === "sin-contar" ? "sin contar, " : ""}${p.monto > 0 ? "sobran" : "faltan"} ${dinero(Math.abs(p.monto), p.moneda)})`);
  const mas = x.partidas.length - partes.length;
  return partes.join(", ") + (mas > 0 ? ` y ${mas} más` : "");
}
