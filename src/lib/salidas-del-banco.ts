import type { Aviso } from "./avisos";
import { money } from "./format";
import { queEsBofa } from "./gastos-bofa";
import { borradorDesdeElBanco, type MovimientoCruzado, type MovimientoDelBanco } from "./movimientos-del-banco";
import { diaDeNegocio } from "./dia-negocio";
import { retirosParecidos } from "./retiros";
import { cuentaConMovimientos } from "./saldos-reales";
import { cuentaDeContraparte, parecidos } from "./traspasos";
import type { EstadoApp, Gasto, ID, Traspaso } from "./types";

/* ==================================================================
   Una salida grande del banco: ¿qué fue?

   Juan Cruz (28/12), por el retiro de US$ 70.000 que Yari hizo desde Bank of America y nadie cargó: «¿esto en realidad no debería registrarse
   automáticamente?». El banco dice cuánto salió, qué día y de qué cuenta, pero no si fue un retiro, plata que pasó a otra cuenta o un gasto. Eso es lo
   único que se pregunta: apenas aparece (aunque el banco no la haya asentado) les llega un aviso a los dueños y se contesta con un toque.

   No se pregunta lo que ya está cargado, ni lo que la otra cuenta ya vio llegar, ni lo que la app carga sola (compras, comisiones, el equipo).
   Si ya se le mandó plata a la misma persona o empresa, viene sugerido lo que se contestó la última vez: sale de los movimientos ya cargados, no se
   guarda aparte. Sin React ni red.
   ================================================================== */

/** Desde cuánto se pregunta por lo que no es una transferencia (un cheque, un débito): lo de menos se carga solo como gasto. Una transferencia (wire) se
 *  pregunta siempre, porque nunca se carga sola. */
export const SALIDA_GRANDE = 10_000;
/** Cuántos días para atrás se pregunta: lo más viejo ya se resolvió en un arqueo. */
export const DIAS_PARA_PREGUNTAR_SALIDA = 10;
/** Cuántos días para atrás se mira a quién se le mandó plata antes. */
export const DIAS_DE_MEMORIA = 90;

const DIA = 86_400_000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const centavos = (n: number) => Math.round(Math.abs(n) * 100);
const ddmm = (iso: string) => { const d = diaDeNegocio(iso); return `${d.slice(8, 10)}/${d.slice(5, 7)}`; };
const plata = (n: number) => money(Math.abs(n), "USD", Number.isInteger(r2(n)) ? 0 : 2);

/* Como la escribe Bank of America: retenida («WIRE TRANSFER HOLD ON…») y ya asentada («WIRE TYPE:WIRE OUT DATE:…», «WIRE TYPE:INTL OUT…»). La comisión por
   hacerla («Wire Transfer Fee») no entra. */
const TRANSFERENCIA_QUE_SALE = /\bwire (type:\s*[a-z ]*\bout\b|transfer hold\b)/i;
export const esTransferenciaQueSale = (texto: string): boolean => TRANSFERENCIA_QUE_SALE.test(texto);

const textoDe = (m: Pick<MovimientoDelBanco, "contraparte" | "detalle">): string => m.detalle ?? m.contraparte;

/** ¿El banco no alcanza para saber qué fue? La usan la pregunta y la carga automática: lo que se pregunta no se carga solo. */
export function hayQuePreguntar(m: Pick<MovimientoDelBanco, "contraparte" | "detalle" | "monto" | "tipo">, e: Pick<EstadoApp, "equipo">): boolean {
  if (!(m.monto < 0)) return false;
  const texto = textoDe(m);
  if (esTransferenciaQueSale(texto)) return true;
  if (m.monto > -SALIDA_GRANDE || (m.tipo !== "salida" && m.tipo !== "pase" && m.tipo !== "otro")) return false;
  return queEsBofa({ fecha: "", descripcion: texto, monto: m.monto, origen: "cuenta", repetida: 1 }, e).tipo !== "equipo";
}

/* ---------- A quién ---------- */

/** El nombre de quien la recibió, si el banco lo dice (`BNF:` en una transferencia asentada, «Zelle payment to…», «… DES:»). Una retenida no lo trae. */
export function destinatarioDe(m: Pick<MovimientoDelBanco, "contraparte" | "detalle">): string | null {
  const t = textoDe(m).replace(/\s+/g, " ").trim();
  const nombre = /\bBNF:\s*(.+?)(?=\s+(?:ID:|BNF BK:|PMT DET:|TRN:|SEQ:|SND BK:|ORIG:)|$)/i.exec(t)?.[1]
    ?? /\bzelle (?:payment |transfer )?to (.+?)(?=\s+(?:conf#|confirmation#|for )|$)/i.exec(t)?.[1]
    ?? /^(.+?)\s+DES:/i.exec(t)?.[1];
  return nombre?.trim().slice(0, 60) || null;
}
const claveDe = (nombre: string) => nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/* ---------- Qué se sugiere ---------- */

export type QueFue = "retiro" | "pase" | "gasto";
export interface Sugerencia { que: QueFue; cuentaId?: ID; porque: string }

type EstadoParaPreguntar = Pick<EstadoApp, "gastos" | "traspasos" | "procesadores" | "equipo">;

/** El pase que otra cuenta ya vio llegar y que alguien todavía no confirmó: es esta misma plata. */
export function llegadaSinConfirmar(e: Pick<EstadoApp, "traspasos">, m: MovimientoDelBanco): Traspaso | undefined {
  return (e.traspasos ?? []).find((t) => t.estado === "propuesto" && Boolean(t.llegadaRef) && !t.salidaRef && Boolean(t.destinoId) && t.destinoId !== m.cuentaId
    && (!t.origenId || t.origenId === m.cuentaId) && t.monedaSale === "USD" && centavos(t.montoSale) === centavos(m.monto)
    && Math.abs(Date.parse(t.fechaLlega ?? t.fecha) - Date.parse(m.fecha)) <= 4 * DIA);
}

export function sugerenciaPara(e: EstadoParaPreguntar, m: MovimientoDelBanco, cruzados: readonly MovimientoCruzado[]): Sugerencia | null {
  const nombre = (id?: ID) => e.procesadores.find((p) => p.id === id)?.nombre ?? "otra cuenta";
  const llegada = llegadaSinConfirmar(e, m);
  if (llegada) return { que: "pase", cuentaId: llegada.destinoId, porque: `${nombre(llegada.destinoId)} vio llegar la misma plata.` };
  const quien = destinatarioDe(m);
  if (!quien) return null;
  /* Una cuenta propia, dicha por su nombre. */
  const propia = /\bmercury\b/i.test(quien) ? "proc_mercury" : cuentaDeContraparte(quien)?.cuentaId;
  if (propia && propia !== m.cuentaId && e.procesadores.some((p) => p.id === propia)) return { que: "pase", cuentaId: propia, porque: `El banco dice que fue a ${quien}.` };
  /* La última vez que se le mandó plata a la misma persona o empresa. */
  const clave = claveDe(quien);
  const antes = cruzados
    .filter((x) => x.ref !== m.ref && x.monto < 0 && x.cuentaId === m.cuentaId && x.estadoApp === "cargado" && Date.parse(x.fecha) <= Date.parse(m.fecha))
    .filter((x) => claveDe(destinatarioDe(x) ?? "") === clave)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  for (const x of antes) {
    const pase = x.traspasoId ? e.traspasos?.find((t) => t.id === x.traspasoId) : undefined;
    if (pase?.destinoId) return { que: "pase", cuentaId: pase.destinoId, porque: `Lo último que le mandaste a ${quien} (${ddmm(x.fecha)}) pasó a ${nombre(pase.destinoId)}.` };
    const g = x.gastoId ? e.gastos.find((y) => y.id === x.gastoId) : undefined;
    if (g) return { que: g.grupo === "retiro" ? "retiro" : "gasto", porque: `Lo último que le mandaste a ${quien} (${ddmm(x.fecha)}) fue ${g.grupo === "retiro" ? "un retiro" : "un gasto"}.` };
  }
  if (/\bapicanta\b/i.test(quien)) return { que: "pase", porque: `Fue a una cuenta a nombre de ${quien}.` };
  return null;
}

/* ---------- Qué falta contestar ---------- */

export interface Pregunta { m: MovimientoCruzado; sugerencia: Sugerencia | null; destinatario: string | null }

/** Las salidas que nadie explicó, de la más nueva a la más vieja. `cruzados` son los movimientos del banco ya cruzados con la app (`cruzarConLaApp`),
 *  con los de antes: de ahí sale lo que se sugiere. */
export function salidasParaPreguntar(e: EstadoParaPreguntar, cruzados: readonly MovimientoCruzado[], ahora: Date = new Date()): Pregunta[] {
  const desde = ahora.getTime() - DIAS_PARA_PREGUNTAR_SALIDA * DIA;
  return cruzados
    .filter((m) => m.estadoApp === "falta" && Date.parse(m.fecha) >= desde && hayQuePreguntar(m, e))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
    .map((m) => ({ m, sugerencia: sugerenciaPara(e, m, cruzados), destinatario: destinatarioDe(m) }));
}

/* ---------- Registrar la respuesta ---------- */

/** Lo que ata el registro a este movimiento. Al asentarse, el banco le cambia el texto, a veces el día y el id: por eso se guarda también el id con que se
 *  vio y que estaba sin asentar (`gastoDelMovimiento` en movimientos-del-banco.ts lo reconoce igual). */
export const ataduraAlBanco = (m: MovimientoDelBanco): Record<string, unknown> => ({
  bancoRef: m.ref, ...(m.refApp[0] ? { plaidId: m.refApp[0] } : {}), ...(m.pendiente ? { bancoPendiente: true } : {}),
});

/* El banco da el día y no la hora (queda al mediodía): lo de hoy a la mañana no puede quedar en el futuro, la caja no lo contaría hasta entonces. */
const cuando = (m: MovimientoDelBanco, ahora: Date) => (Date.parse(m.fecha) > ahora.getTime() ? ahora.toISOString() : m.fecha);
const idDe = (m: MovimientoDelBanco, prefijo: string): ID => `${prefijo}_${m.ref.replace(/[^a-zA-Z0-9]+/g, "_")}`.slice(0, 120);

/** El retiro. El id sale del movimiento: si dos personas contestan a la vez, queda uno. */
export function retiroDeLaSalida(e: Pick<EstadoApp, "procesadores" | "ajustes">, m: MovimientoDelBanco, ahora: Date = new Date()): Gasto {
  return {
    id: idDe(m, "gas"), categoria: "Retiro de beneficios", grupo: "retiro", concepto: "Retiro de beneficios", monto: r2(Math.abs(m.monto)), moneda: e.ajustes.monedaBase,
    fecha: cuando(m, ahora), recurrente: false, proveedor: e.procesadores.find((p) => p.id === m.cuentaId)?.nombre, creadoEn: ahora.toISOString(),
    extra: { cuentaId: m.cuentaId, ...ataduraAlBanco(m) },
  };
}

/** Un retiro ya cargado que es esta misma salida (en otra cuenta, o por un monto redondeado): pasa a salir de esta cuenta, por lo que salió de verdad. */
export function retiroCorregido(e: Pick<EstadoApp, "procesadores">, g: Gasto, m: MovimientoDelBanco): Partial<Gasto> {
  const { cuenta: _cuenta, ...extra } = g.extra ?? {};
  return { monto: r2(Math.abs(m.monto)), proveedor: e.procesadores.find((p) => p.id === m.cuentaId)?.nombre ?? g.proveedor, extra: { ...extra, cuentaId: m.cuentaId, ...ataduraAlBanco(m) } };
}

/** Los retiros ya cargados que pueden ser esta salida. Uno atado a otro movimiento del banco no lo es. */
export const retirosQuePuedenSer = (e: Pick<EstadoApp, "gastos">, m: MovimientoDelBanco): Gasto[] =>
  retirosParecidos(e.gastos, { monto: Math.abs(m.monto), fecha: m.fecha }).filter((g) => !g.extra?.bancoRef);

/** El movimiento entre cuentas. Sin asentar, o hacia una cuenta que se lee sola y todavía no lo mostró, queda en camino: se da por llegado cuando se la ve
 *  llegar. `ya` es el que la otra cuenta vio llegar o alguien había cargado: se completa ése, no se crea otro. */
export function paseDeLaSalida(
  e: Pick<EstadoApp, "procesadores" | "ajustes">, m: MovimientoDelBanco, destinoId: ID, x: { montoLlega?: number; ya?: Traspaso; ahora?: Date } = {},
): Traspaso {
  const ahora = x.ahora ?? new Date();
  const sale = r2(Math.abs(m.monto));
  if (x.ya) {
    const fecha = cuando(m, ahora);
    const otroDia = diaDeNegocio(x.ya.fecha) !== diaDeNegocio(fecha);
    return {
      ...x.ya, origenId: m.cuentaId, destinoId, montoSale: sale, monedaSale: "USD", estado: "confirmado", fecha,
      ...(otroDia && !x.ya.fechaLlega && x.ya.llegadaRef ? { fechaLlega: x.ya.fecha } : {}),
    };
  }
  const monedaLlega = e.procesadores.find((p) => p.id === destinoId)?.moneda ?? "USD";
  return {
    id: idDe(m, "tra"), fecha: cuando(m, ahora), origenId: m.cuentaId, destinoId, montoSale: sale, monedaSale: "USD",
    montoLlega: monedaLlega === "USD" ? sale : r2(x.montoLlega ?? 0), monedaLlega, estado: "confirmado",
    ...(m.pendiente || cuentaConMovimientos(destinoId) ? { todaviaNoLlego: true } : {}),
    contraparte: destinatarioDe(m) ?? undefined, origen: "manual", por: e.ajustes.responsable || undefined, creadoEn: ahora.toISOString(),
  };
}

/** Los movimientos entre estas dos cuentas ya cargados que pueden ser esta salida (los que coinciden justo ya se reconocieron solos). */
export const pasesQuePuedenSer = (e: Pick<EstadoApp, "traspasos">, m: MovimientoDelBanco, destinoId: ID): Traspaso[] =>
  parecidos(e.traspasos ?? [], { origenId: m.cuentaId, destinoId, montoSale: Math.abs(m.monto), fecha: m.fecha }).filter((t) => !t.salidaRef);

/** El gasto: el asistente de siempre con el monto, el día y la cuenta puestos. Lo que el banco escribe en una transferencia no es un concepto,
 *  y con la palabra «transferencia» el asistente la mandaba a «Comisiones bancarias»: sin saber de qué es, queda «Pendiente de revisión». */
export function borradorDeLaSalida(m: MovimientoDelBanco, nombreDeLaCuenta: string): ReturnType<typeof borradorDesdeElBanco> {
  const b = borradorDesdeElBanco(m, nombreDeLaCuenta, false);
  if (!esTransferenciaQueSale(textoDe(m))) return b;
  const quien = destinatarioDe(m);
  return { ...b, concepto: quien ? `Pago a ${quien}` : "", proveedor: quien ?? "" };
}

/* ---------- El aviso ---------- */

export const TIPO_AVISO_SALIDA = "salida-banco";
const soloLetras = (s: string) => s.replace(/[^a-zA-Z0-9]/g, "");
const idsDe = (m: Pick<MovimientoDelBanco, "refApp">) => m.refApp.map(soloLetras).filter(Boolean);
/* El id con que se vio por primera vez: el de cuando estaba sin asentar, si el banco lo dice. */
const raizDe = (m: Pick<MovimientoDelBanco, "refApp">) => idsDe(m).at(-1) ?? "";

export const idDeAvisoDeSalida = (m: Pick<MovimientoDelBanco, "refApp" | "monto">, mailCorto: string) =>
  `av_salida_${centavos(m.monto)}_${raizDe(m)}_${mailCorto}`;
export function salidaDelAviso(id: string): { centavos: number; raiz: string } | null {
  const p = /^av_salida_(\d+)_([a-zA-Z0-9]*)_/.exec(id);
  return p ? { centavos: Number(p[1]), raiz: p[2] } : null;
}

/** ¿Ese aviso es por este movimiento? Por su id; si el banco no enlaza lo asentado con lo que estaba retenido, por el monto, siempre que el movimiento por el
 *  que se avisó ya no esté (dos salidas iguales a la vista son dos). */
export function esElAvisoDe(id: string, m: MovimientoDelBanco, todos: readonly MovimientoDelBanco[]): boolean {
  const a = salidaDelAviso(id);
  if (!a || a.centavos !== centavos(m.monto)) return false;
  return idsDe(m).includes(a.raiz) || !todos.some((x) => idsDe(x).includes(a.raiz));
}

export type AvisoDeSalida = Pick<Aviso, "id" | "para" | "tipo" | "titulo" | "cuerpo" | "de" | "contactoId" | "persona">;

export const tituloDeLaSalida = (m: Pick<MovimientoDelBanco, "monto">, cuenta: string) => `Salieron ${plata(m.monto)} de ${cuenta}: ¿qué fue?`;

/** Lo que hay que avisar y lo que hay que apagar. A cada dueño se le avisa una vez por salida; cuando está explicada, el aviso se apaga solo. */
export function avisosDeSalidas(x: {
  preguntas: readonly Pregunta[]; todos: readonly MovimientoDelBanco[]; existentes: readonly Pick<Aviso, "id" | "para" | "leidoEn">[];
  duenos: readonly string[]; cuenta: string; hash: (s: string) => string;
}): { nuevos: AvisoDeSalida[]; apagar: ID[] } {
  const mails = [...new Set(x.duenos.map((d) => d.trim().toLowerCase()).filter((d) => d.includes("@")))];
  const nuevos = x.preguntas.flatMap(({ m, sugerencia, destinatario }) => mails
    .filter((mail) => !x.existentes.some((a) => a.para === mail && esElAvisoDe(a.id, m, x.todos)))
    .map((mail): AvisoDeSalida => ({
      id: idDeAvisoDeSalida(m, x.hash(mail)), para: mail, tipo: TIPO_AVISO_SALIDA, de: x.cuenta, contactoId: null, persona: null,
      titulo: tituloDeLaSalida(m, x.cuenta),
      cuerpo: `Es del ${ddmm(m.fecha)}${destinatario ? `, para ${destinatario}` : ""}. Contestá con un toque si fue un retiro, plata que pasó a otra cuenta o un gasto, y queda registrada.${sugerencia ? ` ${sugerencia.porque}` : ""}`,
    })));
  const apagar = x.existentes.filter((a) => !a.leidoEn && !x.preguntas.some(({ m }) => esElAvisoDe(a.id, m, x.todos))).map((a) => a.id);
  return { nuevos, apagar };
}
