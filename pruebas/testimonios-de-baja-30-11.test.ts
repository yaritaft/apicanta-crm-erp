import test from "node:test";
import assert from "node:assert/strict";
import {
  filasClientes, filasTestimonios, FOLLOW_UP_DE_BAJA, followUpDelTestimonio, MOTOR_TESTIMONIOS, testimonioDeBaja, testimonioNoSeGraba, testimonioSinAgendar,
} from "@/lib/clientes-cs";
import { estadoDelTestimonio, filasDeTestimonios, resumenDeTestimonios } from "@/lib/testimonios-panel";
import { panelDeServicio } from "@/lib/panel-servicio";
import { CONFIG_POR_DEFECTO, seguimientoVacio } from "@/lib/seguimiento";
import type { EstadoApp, SeguimientoAlumno, Testimonio } from "@/lib/types";

/* Lili, 30/11: «todos los testimonios outboarding "sin agendar" que ya quede como que "no se grabó, está dado de baja" (hay muchos alumnos
   viejos que no grabaron y están de baja), así no quedan pendientes». Sale de la situación del alumno: no se escribe nada en la base. */

const HOY = "2026-11-30";
const tes = (c: Partial<Testimonio>): Testimonio => ({
  id: "t", alumnoId: "a", followUp: "Pendiente de agendar", fechaGrabacion: null, conQuien: "", resell: "", estadoVideo: "", link: "", tecnologias: "",
  situacionPrevia: "", situacionActual: "", notas: "", creadoEn: "2026-10-19T12:00:00.000Z", ...c,
} as Testimonio);
const alumno = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  id, nombre, email: `${id}@mail.com`, estado: "activo", inicio: "2026-08-01T15:00:00.000Z", cohorte: "", plan: "", extra: {}, ...extra,
});
const seg = (alumnoId: string, c: Partial<SeguimientoAlumno> = {}): SeguimientoAlumno => ({
  ...seguimientoVacio(alumnoId, CONFIG_POR_DEFECTO), contratoFirmado: "Firmado", contactoInicial: "2026-08-01", contactoSemana: "2026-08-08", ultimoContacto: "2026-11-25", fechaEgreso: "2027-02-01", ...c,
});
const estado = (extra: Partial<EstadoApp>): EstadoApp => ({
  ajustes: {}, alumnos: [], seguimientos: [], leads: [], contactos: [], ventas: [], productos: [], cuotas: [], equipo: [], etapasServicio: [],
  reportes: [], sesiones: [], testimonios: [], resells: [], revisionesCv: [], pagos: [], devoluciones: [], actividad: [], ...extra,
} as unknown as EstadoApp);
const filas = (e: EstadoApp) => filasTestimonios(e, filasClientes(e, HOY));
const pendientes = (e: EstadoApp) => panelDeServicio(e, HOY, new Date(`${HOY}T15:00:00.000Z`)).secciones.find((s) => s.id === "testimonios")!.items.map((i) => i.alumnoId);

/* ---------- Qué es «sin agendar» ---------- */

test("sin agendar: sin link, sin fecha, sin estado de video, sin llamada agendada y sin un «no»", () => {
  for (const followUp of ["", "Pendiente de agendar", "No agendada", "Esperando respuesta", "No responde!!", "No se concreto el trabajo"]) assert.equal(testimonioSinAgendar(tes({ followUp })), true, followUp);
  for (const c of [
    { link: "https://youtu.be/x" }, { fechaGrabacion: "2026-11-20" }, { fechaGrabacion: "2026-12-05" }, { estadoVideo: "Subido a YouTube" }, { estadoVideo: "Carpeta Ed + portada" },
    { followUp: "Llamada agendada" }, { followUp: "Agendado" }, { followUp: "No quiere grabar" }, { followUp: "No se graba, porque no se concretó" }, { followUp: "No responde!!", estadoVideo: "No quiere grabar" },
  ]) assert.equal(testimonioSinAgendar(tes(c)), false, JSON.stringify(c));
});

test("sólo si está dado de baja: el activo sigue pendiente de agendar", () => {
  assert.equal(followUpDelTestimonio(tes({}), true), FOLLOW_UP_DE_BAJA);
  assert.equal(followUpDelTestimonio(tes({}), false), "Pendiente de agendar");
  assert.equal(followUpDelTestimonio(tes({ link: "https://x.y" }), true), "Pendiente de agendar", "si está grabado se muestra lo cargado");
  assert.equal(followUpDelTestimonio(tes({ followUp: "No quiere grabar" }), true), "No quiere grabar", "el motivo que se sabe no se pisa");
  assert.equal(testimonioDeBaja(tes({ followUp: "Llamada agendada" }), true), false, "si va a grabar igual, vale lo que se agendó");
});

/* ---------- En la tabla, el panel y Clientes ---------- */

const BASE = () => estado({
  alumnos: [
    alumno("out", "Agustin Firmapaz", { estado: "baja" }), alumno("mayus", "Benjamin Castro"), alumno("reemb", "Con la venta reembolsada", { ventaId: "v1" }),
    alumno("act", "Jose Ian"), alumno("grab", "Grabó y se fue", { estado: "baja" }), alumno("egr", "Egresado", { estado: "graduado" }),
  ] as never,
  seguimientos: [seg("out", { followUp: "Outboarding" }), seg("mayus", { followUp: "OUTBOARDING" }), seg("reemb", { followUp: "Avanzando" }), seg("act", { followUp: "Caso de éxito" }), seg("grab", { followUp: "Outboarding" }), seg("egr", { followUp: "Caso de éxito" })],
  ventas: [{ id: "v1", estado: "reembolsada", fecha: "2026-08-01T15:00:00.000Z", productoId: "p", contactoId: "x", closerId: "" }] as never,
  testimonios: [
    tes({ id: "t1", alumnoId: "out" }), tes({ id: "t2", alumnoId: "mayus", followUp: "" }), tes({ id: "t3", alumnoId: "reemb", followUp: "No agendada" }),
    tes({ id: "t4", alumnoId: "act" }), tes({ id: "t5", alumnoId: "grab", followUp: "Agendado", estadoVideo: "Raw en drive", link: "https://drive" }), tes({ id: "t6", alumnoId: "egr" }),
  ] as never,
});

test("Alumnos → Testimonios: los de baja sin agendar lo dicen; los demás quedan como estaban", () => {
  const por = Object.fromEntries(filas(BASE()).map((f) => [f.id, [f.followUp, f.deBaja]]));
  assert.deepEqual(por, {
    t1: [FOLLOW_UP_DE_BAJA, true], t2: [FOLLOW_UP_DE_BAJA, true], t3: [FOLLOW_UP_DE_BAJA, true],
    t4: ["Pendiente de agendar", false], t5: ["Agendado", false], t6: ["Pendiente de agendar", false],
  });
  const f = filas(BASE())[0];
  assert.equal(f.testimonio.followUp, "Pendiente de agendar", "lo guardado no se toca");
  assert.deepEqual(MOTOR_TESTIMONIOS.columna.followUp.valores(f), [FOLLOW_UP_DE_BAJA], "y se filtra por eso");
});

test("Mi panel → «Testimonios»: los de baja ya no quedan pendientes", () => {
  assert.deepEqual(pendientes(BASE()).sort(), ["act", "egr"], "el activo y el egresado que no está en Outboarding siguen pendientes");
});

test("la tarjeta con todos los testimonios: un estado propio, sin sumar en «Por agendar»", () => {
  const e = BASE();
  const r = resumenDeTestimonios(filasDeTestimonios(e.testimonios, e.alumnos, HOY, new Set(["out", "mayus", "reemb", "grab"])));
  assert.deepEqual(r.porEstado, { "con-link": 1, "sin-link": 0, agendado: 0, "por-agendar": 2, "no-quiere": 0, "no-se-concreto": 0, "de-baja": 3 });
  assert.equal(r.total, 6);
});

test("la columna Testimonio de Clientes dice lo mismo", () => {
  const c = filasClientes(BASE(), HOY);
  assert.equal(c.find((f) => f.id === "out")!.testimonio, FOLLOW_UP_DE_BAJA);
  assert.equal(c.find((f) => f.id === "act")!.testimonio, "Pendiente de agendar");
});

/* ---------- Que valga para los que vienen, y se deshaga solo ---------- */

test("al pasar a Outboarding deja de estar pendiente, y si vuelve al programa vuelve a «Pendiente de agendar»", () => {
  const con = (followUp: string, est: string) => estado({ alumnos: [alumno("a", "Ana", { estado: est })] as never, seguimientos: [seg("a", { followUp })], testimonios: [tes({})] as never });
  assert.deepEqual(pendientes(con("Caso de éxito", "activo")), ["a"]);
  assert.deepEqual(pendientes(con("Outboarding", "baja")), []);
  assert.equal(filas(con("Outboarding", "baja"))[0].followUp, FOLLOW_UP_DE_BAJA);
  assert.deepEqual(pendientes(con("Onboarding", "activo")), ["a"], "renovó");
  assert.equal(filas(con("Onboarding", "activo"))[0].followUp, "Pendiente de agendar");
});

test("si el dado de baja agenda la grabación, o graba, sale de ahí", () => {
  assert.equal(estadoDelTestimonio(tes({ followUp: "Llamada agendada", fechaGrabacion: "2026-12-05" }), HOY, true), "agendado");
  assert.equal(estadoDelTestimonio(tes({ fechaGrabacion: "2026-11-20" }), HOY, true), "sin-link");
  assert.equal(estadoDelTestimonio(tes({ link: "https://youtu.be/x" }), HOY, true), "con-link");
  assert.equal(estadoDelTestimonio(tes({}), HOY, true), "de-baja");
  assert.equal(estadoDelTestimonio(tes({}), HOY), "por-agendar");
});

/* ---------- Lo que vino del Airtable escrito de otra forma ---------- */

test("«No quiere grabar» en el estado del video es un «no», y un video en edición ya se grabó: no están por agendar", () => {
  assert.deepEqual(testimonioNoSeGraba("No responde!!", "No quiere grabar"), { motivo: "no-quiere" });
  assert.equal(estadoDelTestimonio(tes({ followUp: "No responde!!", estadoVideo: "No quiere grabar" }), HOY, true), "no-quiere");
  assert.equal(estadoDelTestimonio(tes({ followUp: "Agendado", estadoVideo: "Carpeta Ed + portada" }), HOY, true), "sin-link");
  /* Si alguien lo carga a mano en las listas de Ajustes, también vale. */
  assert.deepEqual(testimonioNoSeGraba(FOLLOW_UP_DE_BAJA), { motivo: "de-baja" });
});
