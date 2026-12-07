/* Copiado de Blue OS (lib/tareas/recurrencia.ts, Blue Tasks v2) el 07/12/2026: lógica pura, sin cambios. */
/* LA CUENTA DE LA TAREA RECURRENTE — cuándo vence la próxima vuelta.
   ═══════════════════════════════════════════════════════════════════════════════════
   Vive aparte de `tareas-actions.ts` por dos motivos. Un archivo "use server" sólo puede
   exportar funciones async, y esto son cuentas puras que conviene poder probar sueltas. Y
   la pantalla necesita armar la MISMA regla que el servidor guarda (`armarRecurrencia`):
   si cada receptor la arma a mano, las copias se separan, que es exactamente como se
   perdió el texto de «Personalizada» (tres handlers que tiraban el tercer argumento).

   ── LAS TRES REGLAS QUE ARREGLA (relevamiento del 22 sep 2026) ────────────────────
   1. EL DÍA 31 NO SE CORRE. `setUTCMonth(+1)` sobre un 31 desborda: 31 ago → «31 sep» →
      1 oct, y septiembre se saltea. Ahora el día se recorta al largo del mes destino
      (31 ago → 30 sep) y el día original queda guardado como ANCLA (`dia`), así después
      del 30 sep vuelve a caer el 31 oct. Sin el ancla, el recorte deja la tarea en el 28
      para siempre después del primer febrero.
   2. LA ATRASADA SE PONE AL DÍA. La vuelta nueva es la primera de SU SERIE que cae después
      de hoy. Antes se sumaba un solo período a la fecha vencida, y una diaria del 15 sep
      completada el 22 volvía a vencer el 16: seguía en «Atrasadas» y había que completarla
      siete veces. Se avanza sobre la serie y no desde hoy para no cambiarle el día: una
      semanal de los lunes completada un miércoles sigue siendo de los lunes.
   3. EL HOY ES EL DE LA EMPRESA. Sin fecha previa se cuenta desde el hoy de la empresa, que
      llega como parámetro (`hoyIso(await getTzEmpresa())`), y no desde el día UTC: a las
      20:30 de Bogotá ya es mañana en UTC y la tarea se salteaba un día.
   ═══════════════════════════════════════════════════════════════════════════════════ */

import type { Recurrencia } from "@/lib/tareas/tipos";

/** La regla tal como se guarda en `client_tasks.recurrencia` (jsonb). `dia` es el ancla de
    «mensual» y «anual»: el día del mes que eligió la persona, aunque la vuelta de un mes
    corto haya tenido que recortarlo. Lo escribe SÓLO el servidor. */
export type RecurrenciaGuardada = Recurrencia & { dia?: number };

const REGLAS = new Set<Recurrencia["regla"]>(["diaria", "semanal", "mensual", "anual", "dias", "personalizada"]);
const TOPE_DETALLE = 200;
/** «Cada 99 meses» ya es absurdo; el tope es para que un número mal tipeado no trabe la cuenta. */
const TOPE_CADA = 99;
const SEMANAS = new Set([1, 2, 3, 4, -1]);

const entero = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
};

/** Lo que llega del navegador (o de la base) recortado a una regla válida, o null.
    `conAncla` conserva `dia`: sirve para lo que se LEE de la base. Lo que manda la
    pantalla nunca trae un ancla válida, porque la pone el servidor al avanzar.
    Cada campo nuevo se guarda SÓLO donde tiene sentido (los días de la semana en la
    semanal, el modo del mes en la mensual) y sólo si dice algo: `cada: 1` no se guarda,
    así una «Semanal» de siempre queda escrita igual que antes. */
export function limpiarRecurrencia(v: unknown, opciones?: { conAncla?: boolean }): RecurrenciaGuardada | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const regla = o.regla as Recurrencia["regla"];
  if (!REGLAS.has(regla)) return null;
  const r: RecurrenciaGuardada = { regla };
  if (regla === "dias") {
    const n = Math.round(Number(o.dias));
    r.dias = Number.isFinite(n) ? Math.min(365, Math.max(1, n)) : 1;
  }
  if (regla === "diaria" || regla === "semanal" || regla === "mensual" || regla === "anual") {
    const cada = entero(o.cada);
    if (cada !== null && cada > 1) r.cada = Math.min(TOPE_CADA, cada);
  }
  if (regla === "semanal" && Array.isArray(o.dias_semana)) {
    const ds = [...new Set(o.dias_semana.map(entero).filter((x): x is number => x !== null && x >= 1 && x <= 7))]
      .sort((a, b) => a - b);
    if (ds.length) r.dias_semana = ds;
  }
  if (regla === "mensual") {
    if (o.modo_mes === "ultimo_dia") r.modo_mes = "ultimo_dia";
    if (o.modo_mes === "dia_semana") {
      const semana = entero(o.semana);
      const dia = entero(o.dia_semana);
      if (semana !== null && SEMANAS.has(semana) && dia !== null && dia >= 1 && dia <= 7) {
        r.modo_mes = "dia_semana";
        r.semana = semana;
        r.dia_semana = dia;
      }
    }
  }
  if (regla === "personalizada" && typeof o.detalle === "string") {
    const d = o.detalle.trim().slice(0, TOPE_DETALLE);
    if (d) r.detalle = d;
  }
  if (opciones?.conAncla && usaAncla(r)) {
    const dia = Number(o.dia);
    if (Number.isInteger(dia) && dia >= 1 && dia <= 31) r.dia = dia;
  }
  return r;
}

/** Lo que eligió la persona en el selector, armado de una sola forma para las tres
    pantallas (DetalleTarea, ListaDepartamento y MisTareas). Pasa por la misma limpieza que
    el servidor: así lo que se ve en la pantalla antes de guardar es lo que se guarda. */
export function armarRecurrencia(r: Recurrencia | null | undefined): Recurrencia | null {
  return r ? limpiarRecurrencia(r) : null;
}

/** El ancla (`dia`) sólo tiene sentido cuando la regla cae «el mismo número de día»: la
    mensual común y la anual. «El último día» o «el primer lunes» no se anclan a nada. */
function usaAncla(r: Recurrencia): boolean {
  return r.regla === "anual" || (r.regla === "mensual" && (r.modo_mes ?? "dia") === "dia");
}

/* ── El calendario, en días enteros ──────────────────────────────────────────────────
   Todo se cuenta como AAAA-MM-DD, sin horas: el día de una tarea es el que dice su fecha
   (la app la guarda al mediodía UTC, ver `aMediodia`), igual que lo lee la pantalla con
   `iso.slice(0, 10)`. Así la cuenta no depende del huso de quien completa. */

type Dia = { y: number; m: number; d: number }; // m va de 1 a 12

function leerDia(iso: string | null | undefined): Dia | null {
  const s = (iso ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
}
const dos = (n: number) => String(n).padStart(2, "0");
const escribirDia = (x: Dia) => `${String(x.y).padStart(4, "0")}-${dos(x.m)}-${dos(x.d)}`;
/** Último día del mes `m` (1 a 12). El día 0 del mes siguiente es el último de éste. */
const ultimoDia = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const MS_DIA = 86_400_000;
const aSerie = (x: Dia) => Math.round(Date.UTC(x.y, x.m - 1, x.d) / MS_DIA);
function deSerie(n: number): Dia {
  const t = new Date(n * MS_DIA);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
/** Día de la semana ISO: 1 lunes … 7 domingo. */
const diaSemana = (x: Dia) => { const w = new Date(Date.UTC(x.y, x.m - 1, x.d)).getUTCDay(); return w === 0 ? 7 : w; };

/** «El primer lunes», «el último miércoles» de un mes. La semana 1 a 4 siempre existe
    (todo mes tiene al menos 28 días); la última se cuenta para atrás desde el fin. */
function enesimoDia(y: number, m: number, semana: number, dia: number): number {
  if (semana === -1) {
    const fin = ultimoDia(y, m);
    return fin - ((diaSemana({ y, m, d: fin }) - dia + 7) % 7);
  }
  return 1 + ((dia - diaSemana({ y, m, d: 1 }) + 7) % 7) + (semana - 1) * 7;
}

/** El día en que cae una mensual o anual en el mes (y, m). */
function diaDelMes(y: number, m: number, r: RecurrenciaGuardada, ancla: number): number {
  if (r.regla === "mensual" && r.modo_mes === "ultimo_dia") return ultimoDia(y, m);
  if (r.regla === "mensual" && r.modo_mes === "dia_semana" && r.semana && [1, 2, 3, 4, -1].includes(r.semana)
      && r.dia_semana && r.dia_semana >= 1 && r.dia_semana <= 7) {
    return enesimoDia(y, m, r.semana, r.dia_semana);
  }
  return Math.min(ancla, ultimoDia(y, m));
}

/** 🔁 LA SERIE ENTERA de una regla que arranca en `base`, en orden, empezando por el período
    de la base (puede incluir días anteriores o iguales a la base: quien la usa filtra).
    `saltar` es el día (en serie) hasta donde no hace falta mirar: arranca unos períodos antes
    en vez de caminar día por día desde una diaria de hace dos años.

    Todo se cuenta SIEMPRE desde la base y nunca desde la vuelta anterior: por eso 31 ene da
    28 feb y la siguiente vuelve al 31 mar, y «cada 3 semanas» no se corre de semana. */
function* serie(base: Dia, r: RecurrenciaGuardada, saltar: number): Generator<Dia> {
  const cada = r.cada && r.cada > 1 ? r.cada : 1;
  const b = aSerie(base);
  if (r.regla === "diaria" || r.regla === "dias") {
    const paso = r.regla === "dias" ? Math.min(365, Math.max(1, Math.round(r.dias ?? 1))) : cada;
    for (let k = Math.max(0, Math.floor((saltar - b) / paso)); ; k++) yield deSerie(b + k * paso);
  }
  if (r.regla === "semanal") {
    /* Ordenados y válidos aunque la fila haya entrado por fuera de la acción: el generador
       tiene que devolver las vueltas en orden. */
    const validos = [...new Set(r.dias_semana ?? [])].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
    const dias = validos.length ? validos : [diaSemana(base)];
    const lunes = b - (diaSemana(base) - 1);
    const paso = 7 * cada;
    for (let k = Math.max(0, Math.floor((saltar - lunes) / paso) - 1); ; k++) {
      for (const d of dias) yield deSerie(lunes + k * paso + d - 1);
    }
  }
  const ancla = r.dia ?? base.d;
  const pasoMeses = (r.regla === "anual" ? 12 : 1) * cada;
  const s = deSerie(saltar);
  const meses = (s.y - base.y) * 12 + (s.m - base.m);
  for (let k = Math.max(0, Math.floor(meses / pasoMeses) - 1); ; k++) {
    const total = base.m - 1 + k * pasoMeses;
    const y = base.y + Math.floor(total / 12);
    const m = (total % 12) + 1;
    yield { y, m, d: diaDelMes(y, m, r, ancla) };
  }
}

/** Tope de vueltas a mirar. Con el salto de `serie` nunca se llega ni cerca: es por si
    entra una fecha absurda (año 9999) y el bucle no tiene que colgar al servidor. */
const TOPE_VUELTAS = 5000;

/** La próxima vuelta de una recurrente que se acaba de completar: la primera de su serie
    que cae DESPUÉS de hoy (estrictamente: completar hoy la vuelta de hoy la saca de «Hoy»).
    Si todavía no vencía, es la primera después de su fecha, así una semanal completada antes
    de tiempo no se corre dos semanas.

    `desde` es el vencimiento actual (null = cuenta desde hoy) y `hoy` es el día de la
    empresa en AAAA-MM-DD. Devuelve la fecha al mediodía UTC, lista para guardar, y la regla
    con el ancla puesta. null = no hay cuenta posible: la «Personalizada» vieja es texto libre
    que escribió una persona, no se adivina cada cuánto. */
export function siguienteVuelta(
  desde: string | null | undefined, r: RecurrenciaGuardada, hoy: string,
): { fecha: string; recurrencia: RecurrenciaGuardada } | null {
  if (r.regla === "personalizada") return null;
  const diaHoy = leerDia(hoy);
  if (!diaHoy) return null;
  const base = leerDia(desde) ?? diaHoy;
  const limite = Math.max(aSerie(base), aSerie(diaHoy));
  let prox: Dia | null = null;
  let i = 0;
  for (const v of serie(base, r, limite)) {
    if (aSerie(v) > limite) { prox = v; break; }
    if (++i > TOPE_VUELTAS) break;
  }
  if (!prox) return null;
  const recurrencia: RecurrenciaGuardada = { ...r };
  if (usaAncla(r)) recurrencia.dia = r.dia ?? base.d;
  else delete recurrencia.dia;
  return { fecha: `${escribirDia(prox)}T12:00:00.000Z`, recurrencia };
}

/** 📅 LAS PRÓXIMAS VUELTAS, PARA MARCARLAS EN EL CALENDARIO (Marcos, 24 sep 2026: «el calendario
    debe mostrar las próximas fechas de la tarea cuando es recurrente»). Las de la serie que
    arranca en `desde` (la fecha de la tarea, sin contarla) y caen entre `inicio` y `fin`, los
    dos incluidos: la grilla del mes que se está mirando. Es la MISMA cuenta de `siguienteVuelta`
    (el 31 que se recorta y vuelve, el ancla de `dia`), así lo marcado es lo que va a pasar.
    La «Personalizada» vieja no marca nada, porque es texto libre. */
export function vueltasEntre(
  desde: string | null | undefined, r: RecurrenciaGuardada, inicio: string, fin: string,
): string[] {
  if (r.regla === "personalizada") return [];
  const base = leerDia(desde);
  const a = leerDia(inicio);
  const b = leerDia(fin);
  if (!base || !a || !b) return [];
  const out: string[] = [];
  let i = 0;
  for (const v of serie(base, r, Math.max(aSerie(base), aSerie(a)))) {
    const n = aSerie(v);
    if (n > aSerie(b) || ++i > TOPE_VUELTAS) break;
    if (n > aSerie(base) && n >= aSerie(a)) out.push(escribirDia(v));
  }
  return out;
}

/** Las opciones de «El mes» para la fecha elegida, como las arma Google Calendar: «El día 30»,
    «El último día» (sólo si la fecha ES el último día), «El quinto…» no existe, así que el
    miércoles 30 da «El último miércoles» y el lunes 7 da «El primer lunes». */
export function opcionesDelMes(iso: string | null | undefined): { modo: "dia" | "ultimo_dia" | "dia_semana"; semana?: number; dia_semana?: number; dia: number }[] {
  const x = leerDia(iso);
  if (!x) return [];
  const ds = diaSemana(x);
  const fin = ultimoDia(x.y, x.m);
  const semana = Math.ceil(x.d / 7);
  const out: ReturnType<typeof opcionesDelMes> = [{ modo: "dia", dia: x.d }];
  if (x.d === fin) out.push({ modo: "ultimo_dia", dia: x.d });
  if (semana <= 4) out.push({ modo: "dia_semana", semana, dia_semana: ds, dia: x.d });
  if (x.d + 7 > fin) out.push({ modo: "dia_semana", semana: -1, dia_semana: ds, dia: x.d });
  return out;
}

/** Cuántos días hay de `a` a `b` (AAAA-MM-DD o ISO), o 0 si alguna no se lee. */
export function diasEntre(a: string, b: string): number {
  const x = leerDia(a);
  const y = leerDia(b);
  return x && y ? aSerie(y) - aSerie(x) : 0;
}

/** La fecha `iso` corrida `n` días, al mediodía UTC como la guarda la app. */
export function sumarDias(iso: string, n: number): string {
  const x = leerDia(iso);
  return x ? `${escribirDia(deSerie(aSerie(x) + n))}T12:00:00.000Z` : iso;
}

/** Día de la semana ISO de una fecha AAAA-MM-DD (1 lunes … 7 domingo), o null. */
export function diaSemanaDe(iso: string | null | undefined): number | null {
  const x = leerDia(iso);
  return x ? diaSemana(x) : null;
}
