import { estadosDeResell, queFaltaDeLaLlamada, resellAbierto, type FilaResell } from "./clientes-cs";
import { diaDeNegocio } from "./dia-negocio";
import { esDelCloser, llamadasDelDia, llamadasParaCargar, repasoDelDia, type GrupoDeLlamada } from "./eod";
import { esLlamadaDeVenta } from "./llamadas-de-venta";
import type { EstadoApp, Sesion } from "./types";

/* ==================================================================
   QUÉ LLAMADAS PIDE EL CIERRE DEL DÍA: todas las que tomó el closer, de venta
   y de resell (o testimonio). La única lista: la usan «Cerrar el día», el
   cartel de «Mis llamadas», el número del menú y Mi panel.

   Dante (23/12): «¿podemos tener un cerrar el día también para las llamadas de
   resell, igual que con las llamadas normales?». Cuando los resells pasaron a
   su solapa (19/10) se los sacó del cierre, y desde ahí cada pantalla contaba
   por su lado: el cierre los mostraba en un cartel con un link a otro lado, y
   «Mis llamadas» decía «Todo al día» con cinco resells sin cerrar.

   Si aparece otra clase de llamada que el closer tenga que cargar, se suma ACÁ
   y entra sola en todos esos lugares. Las sesiones 1 a 1 con el mentor no
   piden nada (lib/llamadas-de-venta.ts).

   Los strikes no cambian: son de las llamadas de venta (lib/cierre-del-dia.ts).
   ================================================================== */

export type LlamadaDelCierre =
  | { clase: "venta"; id: string; inicia: string; s: Sesion }
  /* `id` es el de su fila de Resell: una cargada a mano no tiene llamada de Calendly. */
  | { clase: "resell"; id: string; inicia: string; fila: FilaResell };

const deVenta = (s: Sesion): LlamadaDelCierre => ({ clase: "venta", id: s.id, inicia: s.inicia, s });
const deResell = (fila: FilaResell): LlamadaDelCierre => ({ clase: "resell", id: fila.id, inicia: fila.resell.fechaHora, fila });
const porHora = (a: { inicia: string }, b: { inicia: string }) => Date.parse(a.inicia) - Date.parse(b.inicia);

/** Si ya contó cómo salió, aunque siga abierta: quedó en «Seguimiento», «2da Agenda» o «No responde». En su día no se vuelve a pedir (Dante,
    19/10: «me aparecen de vuelta las que ya hice»); desde el día siguiente sí, hasta que se defina (Lili, 24/10). */
export const resellContestado = (f: Pick<FilaResell, "resell">): boolean =>
  estadosDeResell(f.resell.estado).length > 0 && queFaltaDeLaLlamada(f.resell).every((x) => x.clave === "resultado");

/** En lugar de un closer: el equipo entero. */
export const TODOS = Symbol("todos los closers");

/** Los resells y testimonios que tomó un closer (o todos). */
export const resellsDelCloser = (resells: readonly FilaResell[], closer: string | typeof TODOS, equipo: EstadoApp["equipo"]): FilaResell[] =>
  resells.filter((f) => closer === TODOS || esDelCloser({ anfitrion: f.resell.closer }, closer, equipo));

const sinCargarDelDia = (f: FilaResell, ahora: number) => resellAbierto(f.resell, ahora) && !resellContestado(f);

export interface CierreDelCloser {
  /* Las del día para pasar. */
  delDia: LlamadaDelCierre[];
  /* TODAS las de antes que siguen sin cargar. */
  pendientes: LlamadaDelCierre[];
  /* Cuántas del día ya están cargadas. */
  cargadasDelDia: number;
  /* Todas las del día, cada una con dónde está (también las canceladas y las que no empezaron). */
  repaso: { l: LlamadaDelCierre; grupo: GrupoDeLlamada }[];
}

/** El cierre de un closer en un día. `sinCargar`: si a una llamada de venta le falta cómo terminó (FilaTabla.sinCargar). */
export function cierreDelCloser(
  e: Pick<EstadoApp, "sesiones" | "equipo">, resells: readonly FilaResell[], closer: string, dia: string, ahora: number,
  sinCargar: (id: string) => boolean | undefined, conCargadas = false,
): CierreDelCloser {
  if (!closer) return { delDia: [], pendientes: [], cargadasDelDia: 0, repaso: [] };
  const empezadas = llamadasDelDia(e, closer, dia).filter((s) => Date.parse(s.inicia) <= ahora);
  const ventas = llamadasParaCargar(empezadas, sinCargar, conCargadas);

  const suyos = resellsDelCloser(resells, closer, e.equipo);
  const deHoy = suyos.filter((f) => f.dia === dia);
  const pasados = deHoy.filter((f) => !f.resell.cancelada && Date.parse(f.resell.fechaHora) <= ahora);
  const abiertos = llamadasParaCargar(pasados, (id) => sinCargarDelDia(pasados.find((f) => f.id === id)!, ahora), conCargadas);

  return {
    delDia: [...ventas.paraCargar.map(deVenta), ...abiertos.paraCargar.map(deResell)].sort(porHora),
    cargadasDelDia: ventas.cargadas + abiertos.cargadas,
    pendientes: [
      ...e.sesiones.filter((s) => sinCargar(s.id) && diaDeNegocio(s.inicia) < dia && esDelCloser(s, closer, e.equipo) && esLlamadaDeVenta(s)).map(deVenta),
      ...suyos.filter((f) => f.dia !== "" && f.dia < dia && resellAbierto(f.resell, ahora)).map(deResell),
    ].sort(porHora),
    repaso: [
      ...repasoDelDia(e, closer, dia, ahora, sinCargar).map(({ s, grupo }) => ({ l: deVenta(s), grupo })),
      ...deHoy.map((f) => ({
        l: deResell(f),
        grupo: (f.resell.cancelada ? "cancelada" : Date.parse(f.resell.fechaHora) > ahora ? "despues" : sinCargarDelDia(f, ahora) ? "cargar" : "cargada") as GrupoDeLlamada,
      })),
    ].sort((a, b) => porHora(a.l, b.l)),
  };
}

/** Los resells de un closer, como los cuenta el resumen de su día (lib/cuenta-closer.ts, resumenDelDia). */
export const resellsParaResumen = (resells: readonly FilaResell[], closer: string | typeof TODOS, equipo: EstadoApp["equipo"], hoy: string, ahora: number) =>
  resellsDelCloser(resells, closer, equipo).map((f) => ({
    dia: f.dia, cancelada: f.resell.cancelada, sinCargar: f.dia === hoy ? sinCargarDelDia(f, ahora) : resellAbierto(f.resell, ahora),
  }));

/** Cuántas llamadas tiene un closer un día, sin las canceladas: el número de «Mis llamadas» en el menú. Sólo las SUYAS: a quien ve los
    leads de todos la base le manda las llamadas de todos, y el menú le contaba las del equipo entero. */
export function cuantasTieneElDia(e: Pick<EstadoApp, "sesiones" | "equipo" | "resells">, closer: string, dia: string): number {
  return llamadasDelDia(e, closer, dia).length
    + (e.resells ?? []).filter((r) => !r.cancelada && diaDeNegocio(r.fechaHora) === dia && esDelCloser({ anfitrion: r.closer }, closer, e.equipo)).length;
}
