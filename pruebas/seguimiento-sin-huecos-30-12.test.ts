import test from "node:test";
import assert from "node:assert/strict";
import { aContactarHoy, CONFIG_POR_DEFECTO, filasDeSeguimiento, seguimientoVacio, sumarDias } from "@/lib/seguimiento";
import { escrituraCliente, filasClientes, listasCs } from "@/lib/clientes-cs";
import { panelDeServicio } from "@/lib/panel-servicio";
import { alumnosActivos, cuentaPorSituacion, situacionDelAlumno } from "@/lib/situacion-alumno";
import { debeReporte } from "@/lib/reportes";
import { situacionDelAlumno as situacionDeJulieta } from "../servicios/martina/src/situaciones.mjs";
import type { Alumno, EstadoApp, SeguimientoAlumno } from "@/lib/types";

/* Liliana, 30/12: «un alumno: el próximo contacto era el 15 de diciembre y estaba vencido hace 15 días. En mi panel tengo 32 urgentes de 9
   días para abajo, no hay de 15 días como ese alumno. Tal vez hay alumnos que tendría que haber contactado y se me están pasando». El panel
   sacaba del seguimiento a los activos con el contrato vencido hacía más de 45 días (54 ese día). Y: «podemos sacar de seguimiento a
   un alumno: pasó a ser socio, es parte del equipo y va a tener todos los accesos». */

const HOY = "2026-12-30";
const alumno = (id: string, nombre: string, inicio: string, extra: Record<string, unknown> = {}) => ({
  id, nombre, email: `${id}@mail.com`, estado: "activo", inicio: `${inicio}T15:00:00.000Z`, cohorte: "", plan: "Hackear IT", extra: {}, ...extra,
}) as unknown as Alumno;
const seg = (alumnoId: string, c: Partial<SeguimientoAlumno>): SeguimientoAlumno => ({ ...seguimientoVacio(alumnoId, CONFIG_POR_DEFECTO), contratoFirmado: "Firmado", ...c });
const estado = (alumnos: Alumno[], seguimientos: SeguimientoAlumno[], extra: Record<string, unknown> = {}): EstadoApp => ({
  ajustes: {}, alumnos, seguimientos, leads: [], contactos: [], ventas: [], productos: [], cuotas: [], equipo: [], etapasServicio: [],
  reportes: [], sesiones: [], testimonios: [], resells: [], revisionesCv: [], pagos: [], devoluciones: [], actividad: [], ...extra,
}) as unknown as EstadoApp;
const DE_CONTACTO = ["nuevos", "semanal", "contactar", "vuelven"];
const panel = (e: EstadoApp, hoy = HOY) => panelDeServicio(e, hoy, new Date(`${hoy}T15:00:00.000Z`));
const items = (e: EstadoApp, id: string, hoy = HOY) => panel(e, hoy).secciones.find((s) => s.id === id)!.items;

/* Tal cual está en producción: arrancó el 28/02, sin duración ni egreso cargados, contactado por última vez el 25/11. */
const VENCIDO = [alumno("vencido", "Vencido Prueba", "2026-02-28"), seg("vencido", {
  ultimoContacto: "2026-11-25", proximoContacto: "2026-12-15", contactoInicial: "2026-02-28", contactoSemana: "2026-03-07", followUp: "Python", programas: ["Hackear IT"],
})] as const;

test("con el contrato vencido hace meses y activo, está en «Seguimiento 20D», urgente y diciendo que el contrato venció", () => {
  const [i] = items(estado([VENCIDO[0]], [VENCIDO[1]]), "contactar");
  assert.equal(i.alumnoId, "vencido");
  assert.equal(i.dias, 15);
  assert.equal(i.tono, "rojo");
  assert.equal(i.detalle, "Último contacto el 25 nov · contrato vencido el 28 may");
  assert.equal(items(estado([VENCIDO[0]], [VENCIDO[1]]), "renovar").length, 1, "y sigue en «Se les termina el contrato»");
});

test("nadie se escapa: todo el que está en «A contactar hoy» está en una lista de contacto del panel, y al revés no sobra ninguno", () => {
  /* Todas las combinaciones de inicio, duración, último contacto, pausa, estado y Follow Up. */
  const alumnos: Alumno[] = [], segs: SeguimientoAlumno[] = [];
  let n = 0;
  for (const inicio of [3, 8, 25, 80, 130, 200, 400, 700]) for (const duracion of [null, 1, 3, 12]) for (const ultimo of [null, 0, 5, 20, 21, 35, 90])
    for (const pausa of [null, [-10, 15], [-40, -2], [-30, 0]]) for (const [est, fu] of [["activo", "Roadmap"], ["activo", "CASO DE EXITO"], ["activo", "Outboarding"], ["activo", "Reserva"], ["equipo", ""], ["baja", ""]]) {
      const id = `a${n++}`;
      const uc = ultimo === null || ultimo > inicio ? null : sumarDias(HOY, -ultimo);
      alumnos.push(alumno(id, id, sumarDias(HOY, -inicio), { estado: est }));
      segs.push(seg(id, {
        duracionMeses: duracion, ultimoContacto: uc, followUp: fu,
        pausas: pausa ? [{ id, tipo: "pausa", desde: sumarDias(HOY, pausa[0]), hasta: sumarDias(HOY, pausa[1]), motivo: "", creadoEn: "", creadoPor: "" }] : [],
      }));
    }
  const e = estado(alumnos, segs);
  const toca = aContactarHoy(filasDeSeguimiento(e, HOY)).map((f) => f.id);
  const secciones = panel(e).secciones.filter((s) => DE_CONTACTO.includes(s.id));
  const enElPanel = new Set(secciones.flatMap((s) => s.items.map((i) => i.alumnoId)));
  assert.ok(toca.length > 500, `la prueba tiene que tener de todo (${toca.length})`);
  assert.deepEqual(toca.filter((id) => !enElPanel.has(id)), [], "les toca el contacto y el panel no los muestra");
  const deHoy = new Set(toca);
  assert.deepEqual(secciones.find((s) => s.id === "contactar")!.items.filter((i) => !deHoy.has(i.alumnoId!)), [], "el panel los muestra y no les toca");
});

test("«Contactados en 30 días» se mide sobre todos los que hay que seguir, también los de contrato vencido", () => {
  assert.deepEqual(panel(estado([VENCIDO[0]], [VENCIDO[1]])).numeros.contactados30, { si: 0, de: 1 });
});

/* ---------- Equipo: fue alumno y ahora trabaja en Apicanta ---------- */

const SOCIO = [alumno("socio", "Socio Prueba", "2026-05-24", { estado: "equipo" }), seg("socio", { ultimoContacto: "2026-10-01", followUp: "CASO DE EXITO", duracionMeses: 6 })] as const;

test("el del equipo no está en ninguna lista del panel ni en «A contactar hoy», y no cuenta como activo ni como baja", () => {
  const e = estado([VENCIDO[0], SOCIO[0]], [VENCIDO[1], SOCIO[1]]);
  assert.deepEqual(panel(e).secciones.flatMap((s) => s.items).filter((i) => i.alumnoId === "socio"), []);
  assert.deepEqual(aContactarHoy(filasDeSeguimiento(e, HOY)).map((f) => f.id), ["vencido"]);
  assert.deepEqual(alumnosActivos(e).map((a) => a.id), ["vencido"]);
  const n = cuentaPorSituacion(e);
  assert.equal(n.equipo, 1);
  assert.equal(n.baja, 0, "baja le sacaría los accesos");
  assert.equal(debeReporte(SOCIO[0]), false, "no se le pide el reporte semanal");
  assert.equal(filasClientes(e, HOY).find((f) => f.id === "socio")!.estadoAlumno, "Equipo");
});

test("se elige desde el estado del alumno, y volver a «Activo» lo devuelve al seguimiento", () => {
  const activo = filasClientes(estado([{ ...SOCIO[0], estado: "activo" }], [SOCIO[1]]), HOY)[0];
  const w = escrituraCliente(activo, "estadoAlumno", "Equipo", listasCs({}));
  assert.deepEqual(w, { tipo: "alumno", cambios: { estado: "equipo" }, detalle: "Estado del alumno: Equipo." });
  const equipo = filasClientes(estado([SOCIO[0]], [SOCIO[1]]), HOY)[0];
  assert.equal(escrituraCliente(equipo, "estadoAlumno", "Activo", listasCs({})).tipo, "alumno");
});

test("Outboarding le sigue ganando a todo, y Julieta usa la misma regla que la app", () => {
  assert.equal(situacionDelAlumno({ estado: "equipo", followUp: "Outboarding" }), "baja");
  assert.equal(situacionDelAlumno({ estado: "equipo", followUp: "", ventaDeBaja: true }), "equipo");
  assert.equal(situacionDeJulieta({ estado: "equipo", followUp: "", enReserva: false, ventaDeBaja: false }), "equipo");
});
