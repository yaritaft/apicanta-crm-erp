import test from "node:test";
import assert from "node:assert/strict";
import { nucleo } from "@/lib/store";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import {
  armarDesdePlantilla, bloqueos, cargaDe, desbloqueada, estadoObjetivo, haceCiclo, slugDe, tareaNueva, textoRecurrencia,
  type Objetivo, type Plantilla, type Tarea,
} from "@/lib/tareas/tipos";

/* Proyectos y tareas (Martina, 07/12): lo copiado de Blue Tasks v2 más lo del Gantt de Expansión
   (dependencias, inicio→fin, carga por persona). */

const limpiar = (extra: Partial<ReturnType<typeof nucleo.snapshot>> = {}) =>
  nucleo.guardar({ ...nucleo.snapshot(), proyectos: [], tareas: [], tareaComentarios: [], objetivos: [], plantillas: [], ...extra });
const tarea = (id: string) => (nucleo.snapshot().tareas ?? []).find((t) => t.id === id)!;

test("una recurrente no se vuelve a crear: al completarla, la misma tarea pasa a la vuelta siguiente y vuelve a «sin iniciar»", () => {
  limpiar({ tareas: [tareaNueva("t1", "pry_x", "Reporte semanal", { fecha: "2026-12-01", inicio: "2026-11-30", recurrencia: { regla: "semanal" } })] });
  A.editarTarea("t1", { estado: "completada" });
  const t = tarea("t1");
  assert.equal(t.estado, "sin iniciar");
  assert.ok(t.fecha! > "2026-12-01", `la fecha avanzó: ${t.fecha}`);
  assert.equal(new Date(`${t.fecha}T12:00:00Z`).getUTCDay(), 2, "sigue cayendo martes");
  assert.ok(!t.cerradaEn, "no quedó cerrada");
  assert.ok(t.inicio && t.inicio < t.fecha!, "el inicio se corrió con la fecha y conserva la duración");
  assert.equal(textoRecurrencia({ regla: "semanal", dias_semana: [1, 2, 3, 4, 5] }), "Días hábiles");
});

test("completar una tarea común la cierra con fecha y cierra sus subtareas; reabrirla borra la fecha de cierre", () => {
  limpiar({ tareas: [tareaNueva("m", "p", "Madre"), tareaNueva("h1", "p", "Hija 1", { madreId: "m" }), tareaNueva("h2", "p", "Hija 2", { madreId: "m", estado: "completada", cerradaEn: "2026-11-01T10:00:00Z" })] });
  A.editarTarea("m", { estado: "completada" });
  assert.equal(tarea("m").estado, "completada");
  assert.ok(tarea("m").cerradaEn);
  assert.equal(tarea("h1").estado, "completada");
  assert.equal(tarea("h2").cerradaEn, "2026-11-01T10:00:00Z", "la que ya estaba cerrada conserva cuándo se cerró");
  A.editarTarea("m", { estado: "en progreso" });
  assert.equal(tarea("m").cerradaEn, null);
});

test("editar sin cambiar nada no escribe; los responsables no se repiten y entran más de 10 (todo el equipo)", () => {
  limpiar({ tareas: [tareaNueva("t", "p", "Algo", { responsables: ["a"] })] });
  const antes = tarea("t");
  A.editarTarea("t", { nombre: "Algo", responsables: ["a"] });
  assert.equal(tarea("t"), antes, "misma referencia: no hubo cambio");
  A.editarTarea("t", { responsables: ["a", "a", ...Array.from({ length: 15 }, (_, i) => `m${i}`)] });
  /* Eran 10 y la cena de Navidad no se le pudo asignar a los 17 (Juan, 10/12). */
  assert.equal(tarea("t").responsables.length, 16);
  assert.equal(new Set(tarea("t").responsables).size, 16);
});

test("dependencias: bloqueada hasta que terminan las de antes, y no se puede armar un ciclo", () => {
  const a = tareaNueva("a", "p", "Crear trailer");
  const b = tareaNueva("b", "p", "Subirlo", { bloqueadaPor: ["a"] });
  const c = tareaNueva("c", "p", "Meter ADS", { bloqueadaPor: ["b"] });
  const porId = new Map([a, b, c].map((t) => [t.id, t] as const));
  assert.deepEqual(bloqueos(b, porId).map((t) => t.id), ["a"]);
  assert.equal(desbloqueada(b, porId), false);
  assert.equal(haceCiclo("a", "c", porId), true, "a esperando a c cerraría el círculo a→b→c→a");
  assert.equal(haceCiclo("c", "a", porId), false);
  const hecha = new Map(porId).set("a", { ...a, estado: "completada" });
  assert.equal(desbloqueada(b, hecha), true);
});

test("borrar una tarea se lleva sus subtareas y la saca de las dependencias de las demás", () => {
  limpiar({ tareas: [tareaNueva("a", "p", "A"), tareaNueva("a1", "p", "A1", { madreId: "a" }), tareaNueva("b", "p", "B", { bloqueadaPor: ["a", "x"] })] });
  A.borrarTareas(["a"]);
  assert.deepEqual((nucleo.snapshot().tareas ?? []).map((t) => t.id), ["b"]);
  assert.deepEqual(tarea("b").bloqueadaPor, ["x"]);
});

test("un proyecto desde la plantilla del Webinar: fechas contadas desde el evento, dependencias y responsable por puesto", () => {
  const p: Plantilla = {
    id: "pla_web", nombre: "Webinar", descripcion: "", color: "#f97316", areas: [],
    tareas: [
      { clave: "landing", nombre: "Landing", dia: -14, duracion: 3, responsable: "Diseño" },
      { clave: "ads", nombre: "Ads", dia: -10, duracion: 10, responsable: "Trafficker", dependeDe: ["landing"] },
      { clave: "copy", nombre: "Copy de ads", dia: -12, duracion: 1, madre: "ads" },
      { clave: "vivo", nombre: "Webinar en vivo", dia: 0, duracion: 1 },
    ],
  };
  let n = 0;
  const armado = armarDesdePlantilla(p, "Webinar 20/12", "2026-12-20", "webinar-20-12", (x) => `${x}_${++n}`, (r) => (r === "Trafficker" ? "m_agus" : undefined), "m_yo");
  const por = new Map(armado.tareas.map((t) => [t.nombre, t] as const));
  assert.equal(por.get("Landing")!.inicio, "2026-12-06");
  assert.equal(por.get("Landing")!.fecha, "2026-12-08", "3 días: del 6 al 8");
  assert.deepEqual(por.get("Ads")!.bloqueadaPor, [por.get("Landing")!.id]);
  assert.deepEqual(por.get("Ads")!.responsables, ["m_agus"]);
  assert.deepEqual(por.get("Landing")!.responsables, [], "sin nadie con ese puesto, queda para asignar");
  assert.equal(por.get("Copy de ads")!.madreId, por.get("Ads")!.id);
  assert.equal(armado.proyecto.inicio, "2026-12-06");
  assert.equal(armado.proyecto.fin, "2026-12-20");
  assert.ok(armado.tareas.every((t) => t.origen === "plantilla" && t.proyectoId === armado.proyecto.id));

  limpiar({ plantillas: [p] });
  const creado = A.crearDesdePlantilla("pla_web", "Webinar 20/12", "2026-12-20", () => undefined)!;
  assert.equal((nucleo.snapshot().tareas ?? []).filter((t) => t.proyectoId === creado.id).length, 4);
  assert.equal(creado.slug, "webinar-20-12");
  assert.equal(slugDe("Webinar 20/12", new Set(["webinar-20-12"])), "webinar-20-12-2", "dos con el mismo nombre no comparten link");
});

test("lo que propone Martina no cuenta en la carga hasta aprobarlo; aprobarlo lo suma y descartarlo lo borra", () => {
  limpiar({
    tareas: [
      tareaNueva("p1", "p", "Propuesta 1", { responsables: ["m"], porAprobar: true, origen: "audio", fecha: "2026-12-07" }),
      tareaNueva("p2", "p", "Propuesta 2", { responsables: ["m"], porAprobar: true, origen: "reunion" }),
      tareaNueva("v", "p", "Vieja", { responsables: ["m"], fecha: "2026-12-01" }),
    ],
  });
  const hoy = "2026-12-07";
  assert.equal(cargaDe("m", nucleo.snapshot().tareas!, hoy).abiertas, 1);
  A.aprobar(["p1"]);
  A.descartar(["p2"]);
  const c = cargaDe("m", nucleo.snapshot().tareas!, hoy);
  assert.equal(c.abiertas, 2);
  assert.equal(c.paraHoy, 1);
  assert.equal(c.atrasadas, 1);
  assert.equal(tarea("p2"), undefined);
});

test("objetivos: cumplido gana a todo, el semáforo a mano gana al cálculo, y avance contra tiempo da en camino o atrasado", () => {
  const base: Objetivo = {
    id: "o", anio: 2026, trimestre: 4, nombre: "Facturación Q4", ddc: "", meta: 100, unidad: "moneda", origen: "kpi", kpiId: "cash",
    sentido: "subir", estado: "activo", orden: 0,
  };
  const mitad = "2026-11-15";
  assert.equal(estadoObjetivo(base, 120, mitad), "done");
  assert.equal(estadoObjetivo(base, 50, mitad), "on", "50% del objetivo con ~50% del trimestre");
  assert.equal(estadoObjetivo(base, 20, mitad), "off");
  assert.equal(estadoObjetivo({ ...base, semaforo: "on" }, 20, mitad), "on");
  assert.equal(estadoObjetivo(base, null, mitad), "sindato");
  assert.equal(estadoObjetivo({ ...base, meta: null }, 20, mitad), "sinmeta");
  assert.equal(estadoObjetivo({ ...base, sentido: "bajar", meta: 30 }, 25, mitad), "done", "en un costo, menos es cumplir");
});

test("comentar, fijar y seguir", () => {
  limpiar({ tareas: [tareaNueva("t", "p", "T")] });
  assert.equal(A.comentar("t", "   ", { nombre: "Yo" }), null, "un comentario vacío no se guarda");
  const c = A.comentar("t", "Listo @Agus", { id: "m1", nombre: "Juan" })!;
  assert.equal((nucleo.snapshot().tareaComentarios ?? []).length, 1);
  A.fijar("t", "m1", true);
  assert.ok("m1" in tarea("t").fijadas);
  A.fijar("t", "m1", false);
  assert.deepEqual(tarea("t").fijadas, {});
  A.seguir("t", "m2", true);
  A.seguir("t", "m2", true);
  assert.deepEqual(tarea("t").seguidores, ["m2"]);
  A.borrarComentario(c.id);
  assert.equal((nucleo.snapshot().tareaComentarios ?? []).length, 0);
});

test("lo que llega en vivo entra sin duplicarse y saca lo borrado", () => {
  limpiar({ tareas: [tareaNueva("a", "p", "A"), tareaNueva("b", "p", "B")] });
  const nueva: Tarea = tareaNueva("c", "p", "C de Martina", { origen: "martina", porAprobar: true });
  A.recibir("tareas", [nueva, { ...tarea("a"), nombre: "A cambiada" }], ["b"]);
  A.recibir("tareas", [nueva]);
  const ids = (nucleo.snapshot().tareas ?? []).map((t) => t.id).sort();
  assert.deepEqual(ids, ["a", "c"]);
  assert.equal(tarea("a").nombre, "A cambiada");
  A.recibir("tarea_comentarios", [{ id: "k", tareaId: "a", autor: "X", texto: "hola", adjuntos: [], creadoEn: "2026-12-07T00:00:00Z" } as never]);
  assert.equal((nucleo.snapshot().tareaComentarios ?? []).length, 1);
});

test("la hora se escribe como sale y se guarda HH:MM; lo que no es hora no se guarda", async () => {
  const { normalizarHora } = await import("../src/lib/tareas/tipos");
  assert.equal(normalizarHora("21"), "21:00");
  assert.equal(normalizarHora("21hs"), "21:00");
  assert.equal(normalizarHora("2130"), "21:30");
  assert.equal(normalizarHora("9.30"), "09:30");
  assert.equal(normalizarHora(" 9:05 "), "09:05");
  assert.equal(normalizarHora("25"), null);
  assert.equal(normalizarHora("9.7"), null);
  assert.equal(normalizarHora("mañana"), null);
});
