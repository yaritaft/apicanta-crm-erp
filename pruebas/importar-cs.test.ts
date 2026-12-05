import test from "node:test";
import assert from "node:assert/strict";
import { leerCSV } from "@/lib/pasarelas";
import {
  adivinarMapeoCs, CAMPOS_CLIENTES, CAMPOS_RESELLS, CAMPOS_TESTIMONIOS, detectarTipo, faltaParaImportar, fechaDeContacto, filaDeEncabezados,
  leerCasoDeExito, leerFechaEn, leerFechaHora, leerMontoCs, leerSiNo, ordenDeFechas, planificarImportacionCs, tablaDeHoja, type OpcionesImport, type PlanImportCs,
  type TablaImport,
} from "@/lib/importar-cs";
import type { EstadoApp } from "@/lib/types";

const OP: OpcionesImport = { modo: "completar", crearFaltantes: true, hoy: "2026-10-09", ahora: "2026-10-09T12:00:00.000Z", quien: "Importación" };

/* Las columnas de Lili, tal cual las escribió. */
const COLS_CLIENTES = "N.º de alumno,Nombre y apellido,Fecha de inicio,Fecha de egreso,Edad,Stack,Teléfono,DNI,Domicilio,Mail,Programa,Plan de pago,Duración,Sesión con el mentor,Comentarios,Contacto inicial,Contacto semana,Acceso,Follow-up,Reporte semanal,Último contacto,Garantía,Acceso WhatsApp,Acceso Zoom,Acceso Wibo,Contrato firmado,País,Closer,Estado del contrato";
const COLS_TESTIMONIOS = "Alumno,Edad,Fecha de inicio,Teléfono,Follow-up,Fecha de grabación,Con quién grabó,Resell,Estado del video,Link del video,Tecnologías,Stack,Situación previa,Situación actual,Notas,País";
const COLS_RESELLS = "Fecha y hora de agenda,Nombre completo,Mail,Teléfono,Closer,Estado,Cash Collect,Caso de éxito,Notas";

const tabla = (nombre: string, csv: string): TablaImport => {
  const t = tablaDeHoja(nombre, leerCSV(csv));
  assert.ok(t, `se reconoce la hoja ${nombre}`);
  return t;
};

/* Ana ya está en la app (de una venta, con su contacto); no tiene ficha de Customer Success. */
function estado(extra: Partial<EstadoApp> = {}): EstadoApp {
  return {
    ajustes: {},
    alumnos: [{ id: "a1", nombre: "Ana López", email: "ana@mail.com", estado: "activo", inicio: "2026-08-31T12:00:00.000Z", cohorte: "", plan: "Mentoría", extra: {}, leadId: "l1", ventaId: "v1" }],
    leads: [{ id: "l1", nombre: "Ana López", email: "ana@mail.com", contactoId: "c1" }],
    contactos: [{ id: "c1", nombre: "Ana López", email: "ana@mail.com", telefono: "+54 9 11 5555 1111" }],
    ventas: [{ id: "v1", contactoId: "l1", contactoNombre: "Ana López", productoId: "p1", closerId: "m1", estado: "activa", fecha: "2026-08-31T12:00:00.000Z", moneda: "USD" }],
    cuotas: [], productos: [{ id: "p1", nombre: "Mentoría" }], equipo: [{ id: "m1", nombre: "Mariano", rol: "closer", activo: true }],
    etapasServicio: [{ id: "e1", nombre: "Onboarding", orden: 1 }],
    reportes: [], sesiones: [], seguimientos: [], testimonios: [], resells: [],
    ...extra,
  } as unknown as EstadoApp;
}

/* Lo que hace la acción del store con el plan: reemplaza por id y deja lo demás. */
function aplicar(e: EstadoApp, p: PlanImportCs): EstadoApp {
  const reemplazar = <T extends { id: string }>(xs: readonly T[] | undefined, nuevas: readonly T[]) => {
    const ids = new Set(nuevas.map((x) => x.id));
    return [...nuevas, ...(xs ?? []).filter((x) => !ids.has(x.id))];
  };
  const porAlumno = new Set(p.seguimientos.map((s) => s.alumnoId));
  return {
    ...e,
    alumnos: reemplazar(e.alumnos, p.alumnos),
    seguimientos: [...p.seguimientos, ...(e.seguimientos ?? []).filter((s) => !porAlumno.has(s.alumnoId))],
    testimonios: reemplazar(e.testimonios, p.testimonios), resells: reemplazar(e.resells, p.resells), reportes: reemplazar(e.reportes, p.reportes),
  };
}
const escribe = (p: PlanImportCs) => p.alumnos.length + p.seguimientos.length + p.testimonios.length + p.resells.length + p.reportes.length;

/* ---------- Leer valores ---------- */

test("un monto se lee escrito de cualquier forma", () => {
  assert.equal(leerMontoCs("1200"), 1200);
  assert.equal(leerMontoCs("US$ 1.200,50"), 1200.5);
  assert.equal(leerMontoCs("$1,200.50"), 1200.5);
  assert.equal(leerMontoCs("1.200"), 1200, "un punto con tres dígitos atrás son miles");
  assert.equal(leerMontoCs("1,200,000"), 1200000);
  assert.equal(leerMontoCs("12,5"), 12.5);
  assert.equal(leerMontoCs("12.50"), 12.5);
  assert.equal(leerMontoCs("0,5"), 0.5);
  assert.equal(leerMontoCs("USD 800"), 800);
  assert.equal(leerMontoCs("-50"), -50);
  assert.equal(leerMontoCs(""), null);
  assert.equal(leerMontoCs("pendiente"), null);
});

test("una fecha con hora se lee de un Airtable o de un Excel y queda en la hora de Argentina", () => {
  assert.equal(leerFechaHora("2026-10-07T18:30:00.000Z"), "2026-10-07T18:30:00.000Z");
  assert.equal(leerFechaHora("2026-10-07T15:30:00-03:00"), "2026-10-07T18:30:00.000Z");
  assert.equal(leerFechaHora("2026-10-07T15:30:00"), "2026-10-07T18:30:00.000Z", "sin zona: Argentina");
  assert.equal(leerFechaHora("07/10/2026 15:30"), "2026-10-07T18:30:00.000Z");
  assert.equal(leerFechaHora("7/10/2026 3:30 pm"), "2026-10-07T18:30:00.000Z");
  assert.equal(leerFechaHora("7/10/2026 12:15 AM"), "2026-10-07T03:15:00.000Z");
  assert.equal(leerFechaHora("07/10/2026"), "2026-10-07T15:00:00.000Z", "sin hora: mediodía");
  assert.equal(leerFechaHora("2026-10-07"), "2026-10-07T15:00:00.000Z");
  assert.equal(leerFechaHora("32/13/2026"), null);
  assert.equal(leerFechaHora("07/10/2026 25:99"), null);
  assert.equal(leerFechaHora(""), null);
  assert.equal(leerFechaHora("mañana"), null);
});

test("sí, no y vacío se leen en castellano", () => {
  for (const si of ["Sí", "si", "SI", "x", "X", "Tiene", "Firmado", "Corregido", "true", "1", "ok"]) assert.equal(leerSiNo(si), true, si);
  for (const no of ["No", "no", "Pendiente", "Sin acceso", "0", "false", ""]) assert.equal(leerSiNo(no), false, no);
  assert.equal(leerSiNo("quizás"), null);
});

/* ---------- Reconocer las hojas ---------- */

test("las columnas de Lili se reconocen una por una, en las tres tablas", () => {
  const m = adivinarMapeoCs(CAMPOS_CLIENTES, COLS_CLIENTES.split(","));
  const sinMapa = CAMPOS_CLIENTES.filter((c) => m[c.campo] === undefined).map((c) => c.campo);
  /* Las que no están en las 29 de Lili: el CV, el LinkedIn y su responsable. */
  assert.deepEqual(sinMapa, ["cv", "linkedin", "responsableCv"]);
  const orden = COLS_CLIENTES.split(",");
  for (const [campo, titulo] of [["numero", "N.º de alumno"], ["nombre", "Nombre y apellido"], ["email", "Mail"], ["programa", "Programa"], ["plan", "Plan de pago"], ["mentor", "Sesión con el mentor"], ["followUp", "Follow-up"], ["reporte", "Reporte semanal"], ["wpp", "Acceso WhatsApp"], ["zoom", "Acceso Zoom"], ["wibo", "Acceso Wibo"], ["acceso", "Acceso"], ["contrato", "Contrato firmado"], ["estadoContrato", "Estado del contrato"], ["ultimoContacto", "Último contacto"], ["contactoInicial", "Contacto inicial"], ["contactoSemana", "Contacto semana"]] as const) {
    assert.equal(orden[m[campo] as number], titulo, campo);
  }
  const t = adivinarMapeoCs(CAMPOS_TESTIMONIOS, COLS_TESTIMONIOS.split(","));
  assert.deepEqual(CAMPOS_TESTIMONIOS.filter((c) => t[c.campo] === undefined).map((c) => c.campo), ["email"], "sólo el mail no está en la pestaña de testimonios");
  assert.equal(COLS_TESTIMONIOS.split(",")[t.estadoVideo as number], "Estado del video");
  assert.equal(COLS_TESTIMONIOS.split(",")[t.followUp as number], "Follow-up");
  assert.equal(COLS_TESTIMONIOS.split(",")[t.fechaGrabacion as number], "Fecha de grabación");
  const r = adivinarMapeoCs(CAMPOS_RESELLS, COLS_RESELLS.split(","));
  assert.deepEqual(CAMPOS_RESELLS.filter((c) => r[c.campo] === undefined).map((c) => c.campo), []);
  assert.equal(COLS_RESELLS.split(",")[r.cash as number], "Cash Collect");
  assert.equal(COLS_RESELLS.split(",")[r.fechaHora as number], "Fecha y hora de agenda");
});

test("cada hoja se reconoce por sus encabezados, y por el nombre si empata", () => {
  assert.equal(detectarTipo(COLS_CLIENTES.split(","), "Clientes").tipo, "clientes");
  assert.equal(detectarTipo(COLS_CLIENTES.split(",")).tipo, "clientes");
  assert.equal(detectarTipo(COLS_TESTIMONIOS.split(","), "Hoja 2").tipo, "testimonios");
  assert.equal(detectarTipo(COLS_RESELLS.split(","), "Agenda de resells").tipo, "resells");
  assert.equal(detectarTipo(["Alumno", "Semana", "Horas de estudio", "Entrevistas", "Postulaciones", "Bloqueo"], "Results").tipo, "reportes");
  assert.equal(detectarTipo(["Producto", "Precio", "Stock", "Proveedor"], "Inventario").tipo, null, "una hoja de otra cosa no se importa");
  assert.equal(detectarTipo(["Nombre", "Mail"], "Contactos").tipo, null, "con tan pocas columnas no se sabe");
});

test("los renglones vacíos de arriba no son los encabezados", () => {
  assert.equal(filaDeEncabezados([[""], ["", ""], ["Nombre", "Mail", "Edad"], ["Ana", "a@b.com", "30"]]), 2);
  const t = tablaDeHoja("Clientes", leerCSV(`\n\n${COLS_CLIENTES}\nAna,1\n`.replace("Ana,1", "1,Ana López")));
  assert.ok(t);
  assert.equal(t.filas.length, 1);
  assert.equal(t.encabezados[1], "Nombre y apellido");
  assert.equal(faltaParaImportar({ tipo: "clientes", mapeo: {} }), "Elegí qué columna es Nombre y apellido.");
  assert.equal(faltaParaImportar(t), null);
});

/* ---------- Clientes ---------- */

const FILA_ANA = '1,Ana López,31/08/2026,,29,full stack,+54 9 11 5555 1111,30.111.222,"Av. Siempre Viva 742",ana@mail.com,Hackear IT,3 cuotas,3 meses,2,"Muy activa",01/09/2026,08/09/2026,completos,módulo 2,Al día,01/10/2026,,Sí,x,,Firmado,Argentina,Mariano,firmado y subido a drive';
const CSV_CLIENTES = [
  COLS_CLIENTES,
  FILA_ANA,
  /* Beto: sin mail, con N.º; dos programas; ya egresó (el egreso es anterior a hoy). */
  '2,Beto Pérez,01/03/2025,01/09/2025,35,backend,+56 9 1111 2222,,,,"Hackear Biz, Principals",,6,,,,,sin acceso,avanzando,,,,,,,pendiente,Chile,Dante,Enviado',
  /* Sin nombre: no entra. */
  ',,,,,,,,,nadie@mail.com,,,,,,,,,,,,,,,,,,,',
  /* Cris: la edad y el mail están mal escritos; se ignoran y se avisa. */
  '3,Cris Ríos,15/09/2026,,abc,,,,,esto-no-es-un-mail,,,,,,,,,,,,,,,,,,,',
  /* Dani repite el N.º 1: no se pisa. */
  '1,Dani Díaz,10/09/2026,,28,,,,,dani@mail.com,,,,,,,,,,,,,,,,,,,',
].join("\n");

test("importar Clientes: la fila de una venta completa su ficha, la nueva crea su alumno y lo malo se descarta o se avisa", () => {
  const e = estado();
  const p = planificarImportacionCs(e, [tabla("Clientes", CSV_CLIENTES)], OP);

  const c = p.porTabla.clientes;
  assert.deepEqual([c.filas, c.nuevas, c.actualizadas, c.iguales, c.descartadas], [5, 3, 1, 0, 1]);
  assert.deepEqual(p.descartadas, [{ tabla: "clientes", fila: 4, motivo: "No tiene nombre." }]);

  /* Ana: el alumno de la app (por el mail), con su ficha completa. */
  assert.equal(p.alumnos.some((a) => a.id === "a1" && a.pais === "Argentina"), true, "se completa el país que le faltaba");
  assert.equal(p.alumnos.filter((a) => a.nombre === "Ana López").length, 1, "no se duplica");
  const ana = p.seguimientos.find((s) => s.alumnoId === "a1")!;
  assert.deepEqual(
    [ana.numero, ana.edad, ana.stack, ana.telefono, ana.dni, ana.domicilio, ana.programas, ana.planDePago, ana.duracionMeses, ana.sesionesMentor, ana.notas],
    [1, 29, "Full Stack", "+54 9 11 5555 1111", "30.111.222", "Av. Siempre Viva 742", ["Hackear IT"], "3 cuotas", 3, 2, "Muy activa"],
  );
  assert.deepEqual(
    [ana.contactoInicial, ana.contactoSemana, ana.ultimoContacto, ana.acceso, ana.followUp, ana.accesoWhatsapp, ana.accesoZoom, ana.accesoWibo, ana.contratoFirmado, ana.estadoContrato, ana.closerNombre],
    ["2026-09-01", "2026-09-08", "2026-10-01", "Completos", "Módulo 2", true, true, false, "Firmado", "Firmado y subido a Drive", "Mariano"],
  );
  assert.deepEqual(ana.reporteManual, { completo: true, activo: true, semanasSin: 0, en: "2026-10-09" });

  /* Beto: no estaba, nace egresado (su egreso es anterior a hoy), con sus dos programas. */
  const beto = p.alumnos.find((a) => a.nombre === "Beto Pérez")!;
  assert.match(beto.id, /^alu_cs_/);
  assert.deepEqual([beto.estado, beto.plan, beto.pais, beto.inicio], ["graduado", "Hackear Biz", "Chile", "2025-03-01T15:00:00.000Z"], "el inicio va como mediodía de Argentina: no cambia de día al volver de la base");
  const sb = p.seguimientos.find((s) => s.alumnoId === beto.id)!;
  assert.deepEqual([sb.numero, sb.programas, sb.duracionMeses, sb.fechaEgreso, sb.acceso, sb.followUp, sb.contratoFirmado, sb.estadoContrato, sb.closerNombre, sb.stack],
    [2, ["Hackear Biz", "Principals"], 6, "2025-09-01", "Sin acceso", "Avanzando", "Pendiente", "Enviado", "Dante", "Backend"]);

  /* Cris: lo que no se entiende se ignora y se avisa; entra igual. */
  const cris = p.alumnos.find((a) => a.nombre === "Cris Ríos")!;
  assert.equal(cris.email, "", "el mail mal escrito no entra");
  assert.equal(p.seguimientos.find((s) => s.alumnoId === cris.id)!.edad, null);
  assert.ok(p.avisos.some((a) => /fila 5.*esto-no-es-un-mail.*no parece un mail/.test(a)), p.avisos.join("\n"));
  assert.ok(p.avisos.some((a) => /fila 5.*abc.*edad/.test(a)));

  /* Dani: el N.º 1 ya es de Ana; queda con el siguiente libre. */
  const dani = p.alumnos.find((a) => a.nombre === "Dani Díaz")!;
  const sd = p.seguimientos.find((s) => s.alumnoId === dani.id)!;
  assert.ok(sd.numero !== null && sd.numero > 3, `el siguiente libre, no ${sd.numero}`);
  assert.ok(p.avisos.some((a) => /fila 6.*N\.º 1 ya lo tiene otro alumno/.test(a)));
  const numeros = p.seguimientos.map((s) => s.numero);
  assert.equal(new Set(numeros).size, numeros.length, "ningún N.º repetido");
});

test("reimportar el mismo archivo no escribe nada ni duplica", () => {
  const e0 = estado();
  const t = tabla("Clientes", CSV_CLIENTES);
  const p1 = planificarImportacionCs(e0, [t], OP);
  const e1 = aplicar(e0, p1);
  const p2 = planificarImportacionCs(e1, [t], { ...OP, ahora: "2026-10-10T12:00:00.000Z" });
  const c = p2.porTabla.clientes;
  assert.deepEqual([c.nuevas, c.actualizadas, c.iguales, c.descartadas], [0, 0, 4, 1]);
  assert.equal(escribe(p2), 0, "nada para escribir");
  const e2 = aplicar(e1, p2);
  assert.equal(e2.alumnos.length, e1.alumnos.length);
  assert.equal((e2.seguimientos ?? []).length, (e1.seguimientos ?? []).length);
});

test("por defecto sólo se completa lo vacío; si se pide, el archivo manda", () => {
  const e0 = estado();
  const t = tabla("Clientes", CSV_CLIENTES);
  let e = aplicar(e0, planificarImportacionCs(e0, [t], OP));
  /* El equipo corrige a mano el stack y el mail de Ana. */
  e = { ...e, seguimientos: (e.seguimientos ?? []).map((s) => (s.alumnoId === "a1" ? { ...s, stack: "Backend", notas: "" } : s)), alumnos: e.alumnos.map((a) => (a.id === "a1" ? { ...a, email: "ana.nueva@mail.com" } : a)) };

  const completar = planificarImportacionCs(e, [t], OP);
  const sc = completar.seguimientos.find((s) => s.alumnoId === "a1")!;
  assert.equal(sc.stack, "Backend", "lo que se corrigió en la app no se pisa");
  assert.equal(sc.notas, "Muy activa", "lo que estaba vacío se completa");
  /* Ana ahora se encuentra por su N.º 1 aunque el mail del archivo no coincide con el nuevo. */
  assert.equal(completar.alumnos.some((a) => a.nombre === "Ana López" && a.id !== "a1"), false);

  const pisar = planificarImportacionCs(e, [t], { ...OP, modo: "pisar" });
  assert.equal(pisar.seguimientos.find((s) => s.alumnoId === "a1")!.stack, "Full Stack", "el archivo manda");
});

test("una fila sin mail se busca por su N.º o por un nombre que sea de uno solo; si hay dos, no se adivina", () => {
  const e = estado({
    alumnos: [
      { id: "a1", nombre: "Ana López", email: "ana@mail.com", estado: "activo", inicio: "2026-08-31T12:00:00.000Z", extra: {} },
      { id: "a2", nombre: "Juan Gómez", email: "juan1@mail.com", estado: "activo", inicio: "2026-08-31T12:00:00.000Z", extra: {} },
      { id: "a3", nombre: "juan gómez", email: "juan2@mail.com", estado: "activo", inicio: "2026-08-31T12:00:00.000Z", extra: {} },
    ] as never,
    leads: [], contactos: [], ventas: [],
  });
  const csv = [COLS_CLIENTES, ",ANA LOPEZ,,,41,,,,,,,,,,,,,,,,,,,,,,,,", ",Juan Gómez,,,50,,,,,,,,,,,,,,,,,,,,,,,,"].join("\n");
  const p = planificarImportacionCs(e, [tabla("Clientes", csv)], OP);
  assert.equal(p.alumnos.length, 0, "no se creó nadie: Ana es Ana y Juan es ambiguo");
  assert.equal(p.seguimientos.find((s) => s.alumnoId === "a1")!.edad, 41, "ANA LOPEZ es Ana López (sin tildes ni mayúsculas)");
  assert.ok(p.avisos.some((a) => /fila 2.*por su nombre/.test(a)));
  assert.deepEqual(p.descartadas.map((d) => [d.fila, /más de un alumno/.test(d.motivo)]), [[3, true]]);
});

/* ---------- Testimonios ---------- */

const CSV_TESTIMONIOS = [
  COLS_TESTIMONIOS,
  'Ana López,29,31/08/2026,+54 911 5555-1111,Llamada agendada,05/10/2026,yari,renueva,subido a youtube,https://youtu.be/x1,"React, Node",full stack,"Sin trabajo","Dev en una fintech","Gran caso",Argentina',
  'Ana López,,,,,,Mariano,,pendiente de subir,,,,,,Segundo testimonio,',
  'Beto Pérez,35,,,no agendada,,,,,,,backend,,,,Chile',
  'Zoe Nueva,22,01/02/2026,+54 9 11 0000 1111,no quiere grabar,,,,no quiso grabar,,,,,,,Uruguay',
].join("\n");

test("importar Testimonios: se busca al alumno por su teléfono o su nombre, las listas se llevan a sus opciones y uno puede tener más de uno", () => {
  const eClientes = estado();
  const conBeto = aplicar(eClientes, planificarImportacionCs(eClientes, [tabla("Clientes", CSV_CLIENTES)], OP));
  const p = planificarImportacionCs(conBeto, [tabla("Testimonios", CSV_TESTIMONIOS)], OP);
  const c = p.porTabla.testimonios;
  assert.deepEqual([c.filas, c.nuevas, c.descartadas], [4, 4, 0]);

  const ana = p.testimonios.filter((t) => t.alumnoId === "a1");
  assert.deepEqual(ana.map((t) => t.id).sort(), ["tes_cs_a1_1", "tes_cs_a1_2"]);
  const t1 = ana.find((t) => t.id === "tes_cs_a1_1")!;
  assert.deepEqual(
    [t1.followUp, t1.fechaGrabacion, t1.conQuien, t1.resell, t1.estadoVideo, t1.link, t1.tecnologias, t1.situacionPrevia, t1.situacionActual, t1.notas],
    ["Llamada agendada", "2026-10-05", "Yari", "Renueva", "Subido a YouTube", "https://youtu.be/x1", "React, Node", "Sin trabajo", "Dev en una fintech", "Gran caso"],
  );
  assert.equal(ana.find((t) => t.id === "tes_cs_a1_2")!.estadoVideo, "Pendiente de subir");
  assert.equal("estado" in t1, false);

  /* Zoe no estaba: se crea como egresada con lo que trae el testimonio. */
  const zoe = p.alumnos.find((a) => a.nombre === "Zoe Nueva")!;
  assert.deepEqual([zoe.estado, zoe.pais, zoe.inicio], ["graduado", "Uruguay", "2026-02-01T15:00:00.000Z"]);
  assert.equal(p.alumnosCreadosPorOtraTabla, 1);
  assert.equal(p.seguimientos.find((s) => s.alumnoId === zoe.id)!.edad, 22, "la edad del testimonio completa su ficha");
});

test("un testimonio de un alumno que no está se descarta si no se pidió crearlo, y reimportar no duplica", () => {
  const e = estado();
  const t = tabla("Testimonios", CSV_TESTIMONIOS);
  const sin = planificarImportacionCs(e, [t], { ...OP, crearFaltantes: false });
  assert.deepEqual(sin.testimonios.map((x) => x.alumnoId), ["a1", "a1"], "sólo los de Ana");
  assert.deepEqual(sin.descartadas.map((d) => d.fila), [4, 5]);
  assert.match(sin.descartadas[0].motivo, /no está entre los alumnos/);

  const p1 = planificarImportacionCs(e, [t], OP);
  const e1 = aplicar(e, p1);
  const p2 = planificarImportacionCs(e1, [t], OP);
  assert.equal(p2.porTabla.testimonios.nuevas, 0);
  assert.equal(p2.porTabla.testimonios.iguales, 4);
  assert.equal(p2.testimonios.length, 0, "nada que escribir");
  assert.equal((e1.testimonios ?? []).length, 4);
  /* No se crean alumnos de nuevo: Zoe ya está (por su nombre). */
  assert.equal(p2.alumnosCreadosPorOtraTabla, 0);
  assert.equal(p2.alumnos.length, 0);
});

test("lo que el equipo corrigió en un testimonio no se pisa al reimportar", () => {
  const e0 = estado();
  const t = tabla("Testimonios", CSV_TESTIMONIOS);
  let e = aplicar(e0, planificarImportacionCs(e0, [t], OP));
  e = { ...e, testimonios: (e.testimonios ?? []).map((x) => (x.id === "tes_cs_a1_1" ? { ...x, estadoVideo: "Subido a Drive", link: "https://drive/nuevo" } : x)) };
  const p = planificarImportacionCs(e, [t], OP);
  assert.equal(p.testimonios.find((y) => y.id === "tes_cs_a1_1"), undefined, "no hay nada vacío que completar: queda como lo dejó el equipo");
  const pisar = planificarImportacionCs(e, [t], { ...OP, modo: "pisar" });
  assert.equal(pisar.testimonios.find((y) => y.id === "tes_cs_a1_1")!.estadoVideo, "Subido a YouTube");
});

/* ---------- Agenda de resells ---------- */

const CSV_RESELLS = [
  COLS_RESELLS,
  /* Ya la trajo Calendly (Ana, ese día): se completa el estado, el cash y el caso. */
  '07/10/2026 15:30,Ana López,ANA@mail.com,,,upgrade a hackear ia,"US$ 1.200,50",Sí,"Renovó por 6 meses"',
  /* Nueva, con un caso de éxito que es un link y no un sí/no. */
  '12/10/2026 11:00,Luis Soto,luis@mail.com,+54 9 11 2222 3333,Mariano,"no quiere renovar,outbording",,https://caso.example/luis,',
  /* Sin fecha: no entra. */
  ',Nadie,nadie@mail.com,,,,,,',
  /* Fecha ilegible: no entra. */
  'pronto,Otro,otro@mail.com,,,,,,',
].join("\n");

test("importar la Agenda de resells: la que ya trajo Calendly se completa, las nuevas se crean y no se duplican", () => {
  const e = estado({
    resells: [{ id: "rs_ses1", sesionId: "ses1", fechaHora: "2026-10-07T18:30:00.000Z", nombre: "Ana López", email: "ana@mail.com", telefono: "+54 9 11 5555 1111", closer: "Mariano", estado: "", cashCollect: null, casoDeExito: false, notas: "", cancelada: false, origen: "calendly", creadoEn: "2026-10-01T10:00:00.000Z", actualizadoEn: "2026-10-01T10:00:00.000Z", actualizadoPor: "" }] as never,
  });
  const t = tabla("Agenda de resells", CSV_RESELLS);
  const p = planificarImportacionCs(e, [t], OP);
  const c = p.porTabla.resells;
  assert.deepEqual([c.filas, c.nuevas, c.actualizadas, c.descartadas], [4, 1, 1, 2]);
  assert.deepEqual(p.descartadas.map((d) => d.fila), [4, 5]);

  const ana = p.resells.find((r) => r.id === "rs_ses1")!;
  assert.deepEqual([ana.estado, ana.cashCollect, ana.casoDeExito, ana.notas], ["Upgrade a Hackear IA", 1200.5, true, "Renovó por 6 meses"]);
  assert.deepEqual([ana.origen, ana.sesionId, ana.closer, ana.telefono, ana.fechaHora], ["calendly", "ses1", "Mariano", "+54 9 11 5555 1111", "2026-10-07T18:30:00.000Z"], "lo de Calendly manda");

  const luis = p.resells.find((r) => r.nombre === "Luis Soto")!;
  assert.match(luis.id, /^rs_imp_/);
  assert.deepEqual([luis.origen, luis.estado, luis.fechaHora, luis.closer, luis.casoDeExito], ["importado", "No quiere renovar, Outbording", "2026-10-12T14:00:00.000Z", "Mariano", true]);
  assert.match(luis.notas, /Caso de éxito: https:\/\/caso\.example\/luis/, "lo que no es sí o no queda en las notas");

  const e1 = aplicar(e, p);
  const p2 = planificarImportacionCs(e1, [t], OP);
  assert.deepEqual([p2.porTabla.resells.nuevas, p2.porTabla.resells.actualizadas, p2.porTabla.resells.iguales], [0, 0, 2]);
  assert.equal(escribe(p2), 0);
});

test("en la agenda, lo que Customer Success ya cargó no se pisa salvo que se pida", () => {
  const ya = { id: "rs_ses1", sesionId: "ses1", fechaHora: "2026-10-07T18:30:00.000Z", nombre: "Ana López", email: "ana@mail.com", telefono: "", closer: "", estado: "No quiere renovar", cashCollect: 300, casoDeExito: false, notas: "Lo pensó mejor", cancelada: false, origen: "calendly", creadoEn: "x", actualizadoEn: "x", actualizadoPor: "" };
  const e = estado({ resells: [ya] as never });
  const t = tabla("Agenda de resells", CSV_RESELLS);
  const completar = planificarImportacionCs(e, [t], OP).resells.find((r) => r.id === "rs_ses1")!;
  assert.deepEqual([completar.estado, completar.cashCollect, completar.notas], ["No quiere renovar", 300, "Lo pensó mejor"], "lo cargado se respeta");
  assert.equal(completar.casoDeExito, true, "lo que estaba sin marcar se completa");
  const pisar = planificarImportacionCs(e, [t], { ...OP, modo: "pisar" }).resells.find((r) => r.id === "rs_ses1")!;
  assert.deepEqual([pisar.estado, pisar.cashCollect, pisar.casoDeExito], ["Upgrade a Hackear IA", 1200.5, true]);
});

/* ---------- Reportes semanales ---------- */

const CSV_REPORTES = [
  "Alumno,Mail,Semana,Horas de estudio,Entrevistas,Postulaciones,Bloqueo",
  "Ana López,ana@mail.com,08/10/2026,12,1,5,Nada",
  "Ana López,ana@mail.com,06/10/2026,9,,,",
  "Ana López,ana@mail.com,01/10/2026,10,2,8,",
  "Sin Alumno,,07/10/2026,3,,,",
  "Ana López,ana@mail.com,algún día,1,,,",
].join("\n");

test("importar Reportes: cada uno cae en el lunes de su semana, uno por alumno y semana, y no duplica", () => {
  const e = estado();
  const t = tabla("Results", CSV_REPORTES);
  assert.equal(t.tipo, "reportes");
  const p = planificarImportacionCs(e, [t], { ...OP, crearFaltantes: false });
  const c = p.porTabla.reportes;
  /* El 08/10/2026 (jueves) y el 06/10 (martes) son de la semana del lunes 05/10; el 01/10 es de la del 28/09. */
  assert.deepEqual([c.filas, c.nuevas, c.iguales, c.descartadas], [5, 2, 1, 2]);
  assert.deepEqual(p.reportes.map((r) => [r.alumnoId, r.semanaDel, r.horasEstudio, r.entrevistas, r.postulaciones, r.bloqueo, r.estado]).sort(),
    [["a1", "2026-09-28T15:00:00.000Z", 10, 2, 8, undefined, "completado"], ["a1", "2026-10-05T15:00:00.000Z", 12, 1, 5, "Nada", "completado"]].sort());
  assert.deepEqual(p.reportes.map((r) => r.id).sort(), ["rep_cs_a1_2026-09-28", "rep_cs_a1_2026-10-05"]);
  assert.equal(p.descartadas.length, 2);
  assert.match(p.descartadas.find((d) => d.fila === 5)!.motivo, /no está entre los alumnos/);
  assert.match(p.descartadas.find((d) => d.fila === 6)!.motivo, /no se entendió como fecha/);

  const e1 = aplicar(e, p);
  const p2 = planificarImportacionCs(e1, [t], { ...OP, crearFaltantes: false });
  assert.deepEqual([p2.porTabla.reportes.nuevas, p2.porTabla.reportes.iguales], [0, 3]);
  assert.equal(p2.reportes.length, 0);
});

test("un reporte que ya estaba cargado (por la app) para esa semana no se vuelve a cargar", () => {
  const e = estado({ reportes: [{ id: "r_viejo", alumnoId: "a1", semanaDel: "2026-10-06", estado: "completado" }] as never });
  const p = planificarImportacionCs(e, [tabla("Results", CSV_REPORTES)], { ...OP, crearFaltantes: false });
  assert.deepEqual(p.reportes.map((r) => r.semanaDel), ["2026-09-28T15:00:00.000Z"], "la semana del 05/10 ya tenía reporte (cargado un martes)");
});

/* ---------- Varias tablas juntas ---------- */

test("las tres tablas juntas: el testimonio y la agenda encuentran a quien trajo Clientes en la misma importación", () => {
  const e = estado();
  const p = planificarImportacionCs(e, [tabla("Clientes", CSV_CLIENTES), tabla("Testimonios", CSV_TESTIMONIOS), tabla("Agenda de resells", CSV_RESELLS)], OP);
  const beto = p.alumnos.find((a) => a.nombre === "Beto Pérez")!;
  assert.ok(p.testimonios.some((t) => t.alumnoId === beto.id), "el testimonio de Beto va con el alumno que se acaba de crear");
  assert.equal(p.alumnos.filter((a) => a.nombre === "Beto Pérez").length, 1);
  assert.equal(p.alumnosCreadosPorOtraTabla, 1, "sólo Zoe, que no estaba en Clientes");
  assert.equal(new Set(p.alumnos.map((a) => a.id)).size, p.alumnos.length);
  assert.equal(new Set(p.seguimientos.map((s) => s.alumnoId)).size, p.seguimientos.length, "una ficha por alumno");
  const e1 = aplicar(e, p);
  const p2 = planificarImportacionCs(e1, [tabla("Clientes", CSV_CLIENTES), tabla("Testimonios", CSV_TESTIMONIOS), tabla("Agenda de resells", CSV_RESELLS)], OP);
  assert.equal(escribe(p2), 0, "la segunda vez no hay nada para escribir");
});

/* Los encabezados del Airtable real de Lili (Download CSV, 10/10): no son los que ella le dictó a la app, y sin reconocerlos
   el mail del cliente no se leía (no se reconocía a quien ya estaba en la app) y las casillas de acceso se perdían. */
const AIRTABLE_CLIENTES = ["Alumno", "Fecha de Ingreso", "Fecha de Finalización", "Edad", "Stack", "Teléfono", "DNI - IDMEX", "Domicilio", "Email Cliente", "Programa", "Plan de pago", "Duración", "Sesiones Mentor", "Comentarios", "Contacto Inicial", "Contacto 1 semana", "Accesos del Alumno", "Follow Up", "Reporte Semanal", "Último Contacto", "Garantía", "Acceso a Wpp", "Invitación Zoom", "Habilitar Wisboo", "Contrato Firmado", "País", "Closer", "Estado de Contrato"];
const AIRTABLE_TESTIMONIOS = ["Alumno", "Edad", "Fecha de Inicio", "Teléfono", "Follow Up", "Fecha de Grabación", "Quién Grabó?", "RESELL", "Estado del Video", "🎥 Video de testimonio", "Tecnologías", "Stack", "Situción Previa", "Situación Actual", "Notas", "País"];

test("los encabezados reales del Airtable se reconocen solos: todas las columnas de Clientes y de Testimonios", () => {
  const c = tablaDeHoja("Clientes-Todos los Alumnos", [AIRTABLE_CLIENTES]);
  assert.equal(c?.tipo, "clientes");
  assert.equal(Object.keys(c!.mapeo).length, AIRTABLE_CLIENTES.length, "cada columna del Airtable tiene su dato");
  for (const [campo, columna] of [["email", "Email Cliente"], ["inicio", "Fecha de Ingreso"], ["dni", "DNI - IDMEX"], ["wpp", "Acceso a Wpp"], ["zoom", "Invitación Zoom"], ["wibo", "Habilitar Wisboo"], ["estadoContrato", "Estado de Contrato"]] as const) {
    assert.equal(AIRTABLE_CLIENTES[c!.mapeo[campo]!], columna, campo);
  }
  const t = tablaDeHoja("Testimonios-TESTIMONIOS", [AIRTABLE_TESTIMONIOS]);
  assert.equal(t?.tipo, "testimonios");
  assert.equal(Object.keys(t!.mapeo).length, AIRTABLE_TESTIMONIOS.length);
  for (const [campo, columna] of [["conQuien", "Quién Grabó?"], ["link", "🎥 Video de testimonio"], ["situacionPrevia", "Situción Previa"]] as const) {
    assert.equal(AIRTABLE_TESTIMONIOS[t!.mapeo[campo]!], columna, campo);
  }
});

test("las casillas del Airtable: «checked» es sí y «unchecked» o vacío es no", () => {
  for (const si of ["checked", "Checked", "marcado", "verdadero"]) assert.equal(leerSiNo(si), true, si);
  for (const no of ["unchecked", "falso", ""]) assert.equal(leerSiNo(no), false, no);
});

test("«Caso de Éxito» del Airtable de resells: «No es Caso de Éxito» es no (antes, por traer texto, quedaba como sí)", () => {
  for (const si of ["Caso de Éxito", "caso de exito", "Sí", "x"]) assert.equal(leerCasoDeExito(si), true, si);
  for (const no of ["No es Caso de Éxito", "no es caso de exito", "No", "", "Sin caso"]) assert.equal(leerCasoDeExito(no), false, no);
  assert.equal(leerCasoDeExito("https://caso.example/luis"), null, "otro texto (el link al caso) lo decide el importador: caso, con el texto en las notas");
});

test("las fechas del Airtable vienen como mes/día/año y se leen así; una planilla argentina sigue siendo día/mes", () => {
  assert.equal(ordenDeFechas([["10/19/2026", "x"], ["10/5/2026"]]), "md", "un 19 en el segundo lugar sólo puede ser el día");
  assert.equal(ordenDeFechas([["19/10/2026"], ["5/10/2026"]]), "dm");
  assert.equal(ordenDeFechas([["5/10/2026"], ["3/4/2026"]]), "dm", "ante la duda, como siempre");
  assert.equal(ordenDeFechas([["19/10/2026"], ["10/19/2026"]]), "dm", "mezclado: como siempre");
  assert.equal(ordenDeFechas([["2026-10-19"], ["54 9 11 6373 8587"], ["33.037.033"], ["11-6373-8587"]]), "dm", "lo que no es una fecha con barras no cuenta");
  assert.equal(leerFechaEn("md", "10/5/2026"), "2026-10-05");
  assert.equal(leerFechaEn("md", "1/19/2027"), "2027-01-19");
  assert.equal(leerFechaEn("dm", "10/5/2026"), "2026-05-10");
  assert.equal(leerFechaEn("md", "2026-10-05"), "2026-10-05", "una fecha ISO no se da vuelta");
  assert.equal(leerFechaEn("md", "checked"), undefined);
  assert.equal(leerFechaHora("10/7/2026 3:30 pm", 2026, "md"), "2026-10-07T18:30:00.000Z");
});

test("«Contacto Inicial» y «Contacto 1 semana» son casillas: marcadas, valen el día de ingreso y una semana después (sin pasar de hoy)", () => {
  assert.equal(fechaDeContacto("checked", "2026-08-31", 0, "2026-10-09"), "2026-08-31");
  assert.equal(fechaDeContacto("checked", "2026-08-31", 7, "2026-10-09"), "2026-09-07", "cruza el fin de mes");
  assert.equal(fechaDeContacto("checked", "2026-10-05", 7, "2026-10-09"), "2026-10-09", "no se anota un contacto en el futuro");
  assert.equal(fechaDeContacto("03/09/2026", "2026-08-31", 0, "2026-10-09"), "2026-09-03", "una fecha escrita vale como está");
  assert.equal(fechaDeContacto("9/3/2026", "2026-08-31", 0, "2026-10-09", "md"), "2026-09-03");
  for (const nada of ["unchecked", "", "no"]) assert.equal(fechaDeContacto(nada, "2026-08-31", 0, "2026-10-09"), null, nada);
  assert.equal(fechaDeContacto("checked", "", 0, "2026-10-09"), null, "sin día de ingreso no se inventa");
});

test("importar Clientes concilia por teléfono con el lead y su venta, elige la del programa que cursa y no confunde a quien comparte teléfono", () => {
  const base = estado();
  const e = estado({
    leads: [...base.leads, { id: "l2", nombre: "Carla Gómez", email: "carla@viejo.com", telefono: "+54 9 11 6000 2222", contactoId: "c2" }] as unknown as EstadoApp["leads"],
    ventas: [
      ...base.ventas,
      { id: "v2", contactoId: "l2", contactoNombre: "Carla Gómez", productoId: "p1", estado: "activa", fecha: "2026-05-01T12:00:00.000Z", moneda: "USD" },
      { id: "v3", contactoId: "l2", contactoNombre: "Carla Gómez", productoId: "p2", estado: "activa", fecha: "2026-03-01T12:00:00.000Z", moneda: "USD" },
    ] as unknown as EstadoApp["ventas"],
    productos: [{ id: "p1", nombre: "Mentoría" }, { id: "p2", nombre: "Upgrade AI" }] as unknown as EstadoApp["productos"],
  });
  const csv = ["Nombre y apellido,Mail,Teléfono,Programa,Stack,Edad",
    "Carla Gómez,carla.nueva@mail.com,54 9 11 6000 2222,HACKEAR IA,Backend,30",
    "Pedro Ruiz,pedro@mail.com,+54 9 11 6000 2222,Hackear IT,Frontend,28"].join("\n");
  const p = planificarImportacionCs(e, [tabla("Clientes", csv)], OP);

  const carla = p.alumnos.find((a) => a.nombre === "Carla Gómez")!;
  assert.deepEqual([carla.leadId, carla.ventaId, carla.plan], ["l2", "v3", "Upgrade AI"], "su mail del Airtable no es el del lead: se la reconoce por teléfono y nombre; de sus dos ventas, la del programa (aunque sea la más vieja)");
  const pedro = p.alumnos.find((a) => a.nombre === "Pedro Ruiz")!;
  assert.deepEqual([pedro.leadId, pedro.ventaId], [undefined, undefined], "el mismo teléfono con otro nombre no es la misma persona");
  /* Ninguna venta queda atada a dos alumnos. */
  const ventas = [...e.alumnos, ...p.alumnos].map((a) => a.ventaId).filter(Boolean);
  assert.equal(new Set(ventas).size, ventas.length);
});

test("el CSV del Airtable: las casillas de contacto entran como fecha, el ingreso se lee mes/día y reimportar no pisa ni pierde nada", () => {
  const fila = (d: Record<string, string>) => AIRTABLE_CLIENTES.map((c) => d[c] ?? "").join(",");
  const csv = [AIRTABLE_CLIENTES.join(","),
    /* Ana ya está en la app: sus dos casillas marcadas. */
    fila({ "Alumno": "Ana López", "Email Cliente": "ana@mail.com", "Fecha de Ingreso": "8/31/2026", "Contacto Inicial": "checked", "Contacto 1 semana": "checked", "Último Contacto": "10/5/2026" }),
    /* Beto es nuevo: entró el 5 de octubre (leído día/mes sería el 10 de mayo); la semana todavía no se cumplió. */
    fila({ "Alumno": "Beto Pérez", "Email Cliente": "beto@mail.com", "Fecha de Ingreso": "10/5/2026", "Fecha de Finalización": "1/5/2027", "Contacto Inicial": "checked", "Contacto 1 semana": "checked" }),
    /* Carla: sin marcar. */
    fila({ "Alumno": "Carla Gómez", "Email Cliente": "carla@mail.com", "Fecha de Ingreso": "9/20/2026", "Contacto Inicial": "unchecked" }),
  ].join("\n");
  const t = tabla("Clientes-Todos los Alumnos", csv);
  const e = estado();
  const p = planificarImportacionCs(e, [t], OP);
  assert.ok(p.avisos.some((x) => /mes\/día\/año/.test(x)), "se avisa en qué orden se leyeron las fechas");

  const seg = (pl: PlanImportCs, nombre: string) => {
    const a = [...pl.alumnos, ...e.alumnos].find((x) => x.nombre === nombre)!;
    return pl.seguimientos.find((s) => s.alumnoId === a.id)!;
  };
  assert.deepEqual([seg(p, "Ana López").contactoInicial, seg(p, "Ana López").contactoSemana, seg(p, "Ana López").ultimoContacto], ["2026-08-31", "2026-09-07", "2026-10-05"]);
  assert.deepEqual([seg(p, "Beto Pérez").contactoInicial, seg(p, "Beto Pérez").contactoSemana, seg(p, "Beto Pérez").fechaEgreso], ["2026-10-05", "2026-10-09", "2027-01-05"]);
  assert.match(p.alumnos.find((a) => a.nombre === "Beto Pérez")!.inicio, /^2026-10-05/);
  assert.deepEqual([seg(p, "Carla Gómez").contactoInicial ?? null, seg(p, "Carla Gómez").contactoSemana ?? null], [null, null], "sin marcar no se inventa un contacto");

  /* Reimportar el mismo archivo no escribe nada. */
  const e1 = aplicar(e, p);
  assert.equal(escribe(planificarImportacionCs(e1, [t], OP)), 0, "la segunda vez no hay nada para escribir");

  /* Lili anotó en la app el día real del primer contacto de Ana: ni «pisar» lo cambia por el que se deduce de la casilla. */
  const e2: EstadoApp = { ...e1, seguimientos: e1.seguimientos!.map((s) => (s.alumnoId === "a1" ? { ...s, contactoInicial: "2026-09-02" } : s)) };
  const p3 = planificarImportacionCs(e2, [t], { ...OP, modo: "pisar" });
  const ana3 = p3.seguimientos.find((s) => s.alumnoId === "a1") ?? e2.seguimientos!.find((s) => s.alumnoId === "a1")!;
  assert.equal(ana3.contactoInicial, "2026-09-02");
  assert.equal(ana3.ultimoContacto, "2026-10-05", "lo que el archivo dice con fecha, «pisar» lo deja como en el archivo");
});

/* ---------- Al cerrar el Airtable (05/12/2026) ---------- */

test("completar no vuelve a dar un acceso que la app sacó, ni toca el inicio del egreso si el egreso no cambia", () => {
  const cols = AIRTABLE_CLIENTES.join(",");
  const fila = AIRTABLE_CLIENTES.map((c) => ({ Alumno: "Ana López", "Email Cliente": "ana@mail.com", "Fecha de Ingreso": "8/31/2026", "Fecha de Finalización": "2/28/2027", "Acceso a Wpp": "checked", "Invitación Zoom": "checked", "Habilitar Wisboo": "checked", Stack: "React" } as Record<string, string>)[c] ?? "").join(",");
  const e = estado({
    seguimientos: [{ alumnoId: "a1", accesoWhatsapp: false, accesoZoom: false, accesoWibo: false, fechaEgreso: "2027-03-15", egresoDelInicio: null, stack: "" }] as never,
  });
  const p = planificarImportacionCs(e, [tabla("Clientes-Todos los Alumnos", `${cols}\n${fila}`)], OP);
  const s = p.seguimientos.find((x) => x.alumnoId === "a1");
  assert.ok(s, "la ficha se completa (el stack estaba vacío)");
  assert.equal(s.stack, "React");
  assert.equal(s.accesoWhatsapp, false, "Lili le sacó el WhatsApp: un «no» es un dato");
  assert.equal(s.accesoZoom, false);
  assert.equal(s.accesoWibo, false);
  assert.equal(s.fechaEgreso, "2027-03-15", "el egreso de la app manda");
  assert.ok(!s.egresoDelInicio, "y su inicio no se llena con el del Airtable");
});

test("un resell sin mail del Airtable se reconoce por el teléfono (aunque se haya movido un día) o por el nombre ese mismo día", () => {
  const cal = (id: string, fechaHora: string, nombre: string, telefono: string) => ({ id, sesionId: id, fechaHora, nombre, email: `${id}@mail.com`, telefono, closer: "Mariano", estado: "", cashCollect: null, casoDeExito: false, notas: "", cancelada: false, origen: "calendly", creadoEn: "2026-10-01T10:00:00.000Z", actualizadoEn: "2026-10-01T10:00:00.000Z", actualizadoPor: "" });
  const e = estado({
    resells: [
      cal("rs_marcos", "2026-10-15T18:00:00.000Z", "Marcos Aguilo", "+54 9 11 4444 5555"),
      cal("rs_juan", "2026-10-20T15:00:00.000Z", "Juan David Gaviria Correa", "+57 300 111 2222"),
      cal("rs_otro", "2026-10-21T15:00:00.000Z", "Juan Pérez", ""),
      cal("rs_otro2", "2026-10-21T17:00:00.000Z", "Juan Gómez", ""),
    ] as never,
  });
  const csv = [
    COLS_RESELLS,
    "14/10/2026 15:00,Marcos,,11 4444 5555,,upgrade a hackear ia,,,",
    "20/10/2026 12:00,Juan Gaviria,,,,upgrade a hackear ia,,,",
    "21/10/2026 12:00,Juan,,,,upgrade a hackear ia,,,",
  ].join("\n");
  const p = planificarImportacionCs(e, [tabla("Agenda de resells", csv)], OP);
  const ids = p.resells.map((r) => r.id);
  assert.ok(ids.includes("rs_marcos"), "mismo teléfono, un día antes: es la misma");
  assert.ok(ids.includes("rs_juan"), "«Juan Gaviria» es «Juan David Gaviria Correa» ese día");
  assert.equal(p.porTabla.resells.nuevas, 1, "«Juan» solo ese día coincide con dos: no se adivina y entra como nueva");
});

test("el testimonio que Lili cargó a mano en la app se completa, no se repite; una segunda fila del mismo alumno sí es otro", () => {
  const e = estado({
    testimonios: [{ id: "tes_app_1", alumnoId: "a1", followUp: "", fechaGrabacion: "2026-10-01", conQuien: "", resell: "", estadoVideo: "", link: "", tecnologias: "", situacionPrevia: "", situacionActual: "", notas: "", creadoEn: "2026-10-01T10:00:00.000Z" }] as never,
  });
  const fila = (link: string) => AIRTABLE_TESTIMONIOS.map((c) => ({ Alumno: "Ana López", "🎥 Video de testimonio": link } as Record<string, string>)[c] ?? "").join(",");
  const p = planificarImportacionCs(e, [tabla("Testimonios-TESTIMONIOS", [AIRTABLE_TESTIMONIOS.join(","), fila("https://v.example/1"), fila("https://v.example/2")].join("\n"))], OP);
  const delApp = p.testimonios.find((x) => x.id === "tes_app_1");
  assert.equal(delApp?.link, "https://v.example/1", "la primera fila completa el que ya estaba");
  assert.equal(delApp?.fechaGrabacion, "2026-10-01", "sin pisar lo que la app ya tenía");
  assert.equal(p.porTabla.testimonios.nuevas, 1, "la segunda fila es un testimonio más");
  assert.equal(p.testimonios.length, 2);
});
