import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  aContactarHoy, aplicarCadencia, aplicarContacto, aplicarNoContesto, CONFIG_POR_DEFECTO, filasDeSeguimiento, proximoContactoDe, seguimientoVacio, textoDelProximo,
} from "@/lib/seguimiento";
import { filasClientes } from "@/lib/clientes-cs";
import { panelDeServicio } from "@/lib/panel-servicio";
import { textoDeArranque } from "@/lib/pausas";
import { diaYHora } from "@/lib/format";
import type { EstadoApp, PausaServicio, SeguimientoAlumno } from "@/lib/types";

/* Lo de Lili del 30/11. Matias Musso estaba en Downsell, el 30/11 pasó a Hackear AI y firmó un contrato que empieza el 15/03/27 (hasta el
   15/06/27). Lili lo contactó ese día y la ficha decía «Próximo contacto: 20 dic»: se miraban la demora y las pausas, no la fecha de inicio. */

const HOY = "2026-11-30";
const alumno = (id: string, nombre: string, inicio: string, extra: Record<string, unknown> = {}) => ({
  id, nombre, email: `${id}@mail.com`, estado: "activo", inicio: `${inicio}T15:00:00.000Z`, cohorte: "", plan: "", extra: {}, ...extra,
});
const seg = (alumnoId: string, c: Partial<SeguimientoAlumno>): SeguimientoAlumno => ({ ...seguimientoVacio(alumnoId, CONFIG_POR_DEFECTO), contratoFirmado: "Firmado", ...c });
const pausa = (tipo: "demora" | "pausa", desde: string, hasta: string): PausaServicio => ({ id: `${tipo}${desde}`, tipo, desde, hasta, motivo: "", creadoEn: "", creadoPor: "" });
const estado = (extra: Partial<EstadoApp>): EstadoApp => ({
  ajustes: {}, alumnos: [], seguimientos: [], leads: [], contactos: [], ventas: [], productos: [], cuotas: [], equipo: [], etapasServicio: [],
  reportes: [], sesiones: [], testimonios: [], resells: [], revisionesCv: [], pagos: [], devoluciones: [], actividad: [], ...extra,
} as unknown as EstadoApp);
const venta = (id: string, fecha: string) => ({ id, contactoId: "l1", productoId: "p1", estado: "activa", fecha: `${fecha}T15:00:00.000Z`, closerId: "", contactoNombre: "" });

/* Tal cual está en producción: contactado el 30/11, cadencia de 20 días, sin demora ni pausas, con restos del Downsell. */
const MATIAS = seg("matias", {
  cadenciaDias: 20, ultimoContacto: "2026-11-30", proximoContacto: "2026-12-20", contactoInicial: null, contactoSemana: "2026-10-09",
  followUp: "Roadmap", duracionMeses: 3, programas: ["Hackear AI", "DOWNSELL"], fechaEgreso: "2027-01-02", egresoDelInicio: "2026-10-02",
});
const conMatias = (s: Partial<SeguimientoAlumno> = {}) => estado({
  alumnos: [alumno("matias", "Matias Musso", "2027-03-15", { ventaId: "v1" })] as never, seguimientos: [{ ...MATIAS, ...s }], ventas: [venta("v1", "2026-11-30")] as never,
  productos: [{ id: "p1", nombre: "Hackear AI", tipo: "principal" }] as never,
});
const deLaSeccion = (e: EstadoApp, dia: string, id: string) => {
  const s = panelDeServicio(e, dia, new Date(`${dia}T15:00:00.000Z`)).secciones.find((x) => x.id === id)!;
  return s.items.map((i) => i.alumnoId);
};

/* ---------- El próximo contacto nunca es antes de que arranque ---------- */

test("Matias Musso: el próximo contacto es el día que arranca su contrato, no a los 20 días del último", () => {
  const f = filasClientes(conMatias(), HOY)[0];
  assert.equal(f.proximo, "2027-03-15");
  assert.equal(f.porArrancar, true);
  assert.equal(f.inicioReal, "2027-03-15");
  assert.equal(f.egreso, "2027-06-15", "el fin sigue siendo el de su contrato");
  assert.equal(f.situacion, "al-dia");
  assert.deepEqual(proximoContactoDe(MATIAS, { inicio: "2027-03-15T15:00:00+00:00" }, HOY), { dia: "2027-03-15", motivo: "arranca" });
});

test("Clientes y «A contactar hoy» dicen lo mismo, y no aparece en la lista hasta el día que arranca", () => {
  const e = conMatias();
  assert.equal(filasDeSeguimiento(e, HOY)[0].proximoContacto, "2027-03-15");
  for (const dia of ["2026-12-20", "2026-12-21", "2027-01-15", "2027-03-14"]) assert.equal(aContactarHoy(filasDeSeguimiento(e, dia)).length, 0, dia);
  assert.equal(aContactarHoy(filasDeSeguimiento(e, "2027-03-15")).length, 1, "el día que arranca, le toca");
  assert.equal(filasClientes(e, "2027-03-15")[0].situacion, "hoy");
  assert.equal(filasClientes(e, "2027-03-15")[0].porArrancar, false);
  /* Si nadie lo contacta queda vencido desde ese día, no desde diciembre. */
  assert.equal(filasClientes(e, "2027-03-18")[0].atraso, 3);
});

test("contactarlo antes de que arranque, que no conteste o cambiarle la cadencia no lo adelanta", () => {
  const a = { inicio: "2027-03-15T15:00:00.000Z" };
  const dia = (s: SeguimientoAlumno, hoy: string) => proximoContactoDe(s, a, hoy).dia;
  assert.equal(dia(aplicarContacto(MATIAS, "2027-01-10", "Lili", "", "2027-03-15"), "2027-01-10"), "2027-03-15");
  assert.equal(dia(aplicarNoContesto(MATIAS, "2027-01-10", CONFIG_POR_DEFECTO), "2027-01-10"), "2027-03-15");
  assert.equal(dia(aplicarCadencia(MATIAS, 7, a), HOY), "2027-03-15");
  /* Ya arrancado, la cadencia de siempre. */
  assert.equal(dia(aplicarContacto(MATIAS, "2027-03-15", "Lili", "", "2027-03-15"), "2027-03-15"), "2027-04-04");
});

test("si la fecha de inicio cambia, el próximo cambia solo: no queda una fecha escrita", () => {
  assert.equal(proximoContactoDe(MATIAS, { inicio: "2027-02-01T15:00:00.000Z" }, HOY).dia, "2027-02-01");
  assert.equal(proximoContactoDe(MATIAS, { inicio: "2026-11-30T15:00:00.000Z" }, HOY).dia, "2026-12-20", "arrancó el día de la compra: los 20 días de siempre");
});

test("lo que se avisa al marcar el contacto es la fecha de verdad, con el porqué", () => {
  const a = { inicio: "2027-03-15T15:00:00.000Z" };
  assert.equal(textoDelProximo(proximoContactoDe(aplicarContacto(MATIAS, HOY, "Lili", "", "2027-03-15"), a, HOY), HOY), "15 mar 2027, cuando arranca");
  const enPausa = seg("p", { ultimoContacto: HOY, pausas: [pausa("pausa", "2026-12-10", "2027-01-05")] });
  assert.equal(textoDelProximo(proximoContactoDe(enPausa, { inicio: "2026-09-01T15:00:00.000Z" }, HOY), HOY), "5 ene 2027, cuando retoma");
  const comun = seg("c", { ultimoContacto: HOY });
  assert.equal(textoDelProximo(proximoContactoDe(comun, { inicio: "2026-09-01T15:00:00.000Z" }, HOY), HOY), "20 dic");
});

test("quien ya está cursando, la demora y las pausas siguen como estaban", () => {
  const prox = (s: Partial<SeguimientoAlumno>, inicio: string) => proximoContactoDe(seg("x", s), { inicio: `${inicio}T15:00:00.000Z` }, HOY).dia;
  assert.equal(prox({ ultimoContacto: "2026-11-27" }, "2026-10-02"), "2026-12-17");
  assert.equal(prox({ ultimoContacto: "2026-11-14", pausas: [pausa("demora", "2026-11-14", "2026-12-14")] }, "2026-11-14"), "2026-12-14", "Héctor: la demora");
  assert.equal(prox({ ultimoContacto: "2026-11-27", proximoContacto: "2026-12-17", pausas: [pausa("demora", "2026-10-02", "2026-12-01")] }, "2026-10-02"), "2026-12-17", "lo que toca después de arrancar no se mueve");
  assert.equal(prox({ ultimoContacto: "2026-11-12", pausas: [pausa("demora", "2026-09-22", "2026-11-21"), pausa("pausa", "2026-11-22", "2026-12-22")] }, "2026-09-22"), "2026-12-22", "Marco Mazzetti");
  /* Sin inicio cargado no rompe ni inventa una fecha. */
  assert.equal(proximoContactoDe(seg("x", { ultimoContacto: "2026-11-27" }), { inicio: "" }, HOY).dia, "2026-12-17");
  /* El inicio de noche en Argentina (a la madrugada UTC del otro día) es el día de Argentina. */
  assert.equal(proximoContactoDe(seg("x", { ultimoContacto: HOY }), { inicio: "2027-03-16T01:00:00.000Z" }, HOY).dia, "2027-03-15");
});

test("renovó y el contacto que tenía pendiente era de antes: le toca desde que arrancó el programa nuevo", () => {
  const f = filasClientes(estado({ alumnos: [alumno("n", "Nicolas", "2026-11-26")] as never, seguimientos: [seg("n", { ultimoContacto: "2026-10-27", proximoContacto: "2026-11-16" })] }), HOY)[0];
  assert.equal(f.proximo, "2026-11-26");
  assert.equal(f.atraso, 4);
});

/* ---------- El panel de Servicio ---------- */

test("«Arrancan o retoman» avisa unos días antes de la fecha de inicio, y el día que arranca lo toma «Alumnos nuevos» sin repetirlo", () => {
  const e = conMatias();
  assert.deepEqual(deLaSeccion(e, HOY, "vuelven"), [], "faltan meses");
  assert.deepEqual(deLaSeccion(e, "2027-03-12", "vuelven"), ["matias"]);
  assert.deepEqual(deLaSeccion(e, "2027-03-12", "nuevos"), []);
  assert.deepEqual(deLaSeccion(e, "2027-03-15", "nuevos"), ["matias"], "falta la bienvenida del programa nuevo");
  assert.deepEqual(deLaSeccion(e, "2027-03-15", "vuelven"), []);
});

test("con la bienvenida ya hecha (le quedó de la compra), el día que arranca sigue en «Arrancan o retoman» hasta que se lo contacta", () => {
  const e = conMatias({ contactoInicial: "2026-11-30" });
  assert.deepEqual(deLaSeccion(e, "2027-03-15", "vuelven"), ["matias"]);
  assert.deepEqual(deLaSeccion(e, "2027-03-15", "contactar"), [], "una sola lista");
  assert.deepEqual(deLaSeccion(conMatias({ contactoInicial: "2026-11-30", ultimoContacto: "2027-03-15", proximoContacto: "2027-04-04" }), "2027-03-16", "vuelven"), []);
});

test("el que compra y arranca enseguida no entra en «Arrancan o retoman»", () => {
  const e = estado({
    alumnos: [alumno("hoy", "Arranca hoy", HOY, { ventaId: "v1" }), alumno("ayer", "Firmó al otro día", "2026-11-25", { ventaId: "v2" })] as never,
    seguimientos: [seg("hoy", { contactoInicial: HOY, contactoSemana: null }), seg("ayer", { contactoInicial: "2026-11-24", ultimoContacto: "2026-11-24" })],
    ventas: [venta("v1", HOY), venta("v2", "2026-11-24")] as never,
  });
  assert.deepEqual(deLaSeccion(e, HOY, "vuelven"), []);
});

test("a quien todavía no arrancó no se le reclama el reporte semanal", () => {
  const inactivo = { reporteManual: { activo: false, completo: false, en: "2026-11-20", semanasSin: 5 } };
  assert.deepEqual(deLaSeccion(conMatias(inactivo), HOY, "reportes"), []);
  const cursando = estado({ alumnos: [alumno("c", "Cursando", "2026-10-01")] as never, seguimientos: [seg("c", inactivo)] });
  assert.deepEqual(deLaSeccion(cursando, HOY, "reportes"), ["c"]);
});

test("cómo lo dice la ficha: «Arranca el 15 mar 2027 (en 105 días)»", () => {
  const fmt = () => "15 mar 2027";
  assert.equal(textoDeArranque("2027-03-15", HOY, fmt), "Arranca el 15 mar 2027 (en 105 días)");
  assert.equal(textoDeArranque("2026-12-01", HOY, fmt), "Arranca el 15 mar 2027 (mañana)");
});

/* ---------- Que no vuelva a pasar: una sola regla ---------- */

test("ninguna pantalla muestra el valor guardado ni arma su propia cuenta: todas pasan por proximoContactoDe", () => {
  const archivos: string[] = [];
  const recorrer = (dir: string) => { for (const n of readdirSync(dir)) { const r = join(dir, n); if (statSync(r).isDirectory()) recorrer(r); else if (/\.tsx?$/.test(n)) archivos.push(r); } };
  recorrer(join(process.cwd(), "src"));
  for (const r of archivos) {
    if (r.endsWith(join("lib", "seguimiento.ts"))) continue;
    const t = readFileSync(r, "utf8");
    assert.ok(!/\b(proximoConPausas|proximoDe)\s*\(/.test(t), `${r} calcula el próximo contacto por su cuenta: usá proximoContactoDe (lib/seguimiento.ts)`);
    /* `s` es el seguimiento guardado; la fila (`f.proximoContacto`) ya viene calculada con la regla. */
    assert.ok(!/formatoDia\(\s*(s|seg|f\.seg)\.proximoContacto/.test(t), `${r} muestra el próximo contacto guardado, sin la fecha de inicio ni las pausas`);
  }
});

/* ---------- El chat del equipo ---------- */

test("el mensaje del equipo dice el día y la hora; el año, sólo si no es el de hoy", () => {
  const ahora = new Date("2026-11-30T18:45:00.000Z");
  assert.equal(diaYHora("2026-11-12T18:30:00.000Z", ahora), "12 nov, 15:30");
  assert.equal(diaYHora("2025-12-03T12:05:00.000Z", ahora), "3 dic 2025, 09:05");
  /* De noche en Argentina es el otro día en UTC: vale el de Argentina. */
  assert.equal(diaYHora("2026-11-13T01:30:00.000Z", ahora), "12 nov, 22:30");
  assert.equal(diaYHora(null, ahora), "—");
  assert.equal(diaYHora("cualquier cosa", ahora), "—");
});
