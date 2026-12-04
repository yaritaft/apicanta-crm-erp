import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { claseDeLlamada } from "@/lib/clase-de-llamada";
import { estadoVisible, POR_VENIR, SIN_CARGAR } from "@/lib/estados";
import { construirSemilla } from "@/lib/seed";
import type { EstadoApp, Resell, Sesion } from "@/lib/types";

/* Santi, 04/12 por WhatsApp: la de testimonio figuraba «Resell» en la Agenda (y en el filtro Canal caía en «Otro»), y en la ficha de
   Mauricio Santos se leía «Grabó · Alumno vige…»: el estado de la llamada no se veía. */

const AHORA = Date.parse("2026-12-04T15:00:00Z");
const sesion = (x: Partial<Sesion> & { id: string }): Sesion => ({
  titulo: "Testimonio", tipo: "Testimonio", invitado: "Sebastian Echeverri Mejia", email: "s@x.com",
  inicia: "2026-12-01T19:00:00Z", duracionMin: 60, estado: "agendada", origen: "calendly", creadoEn: "2026-11-25T20:00:00Z", extra: {},
  canal: "otro", anfitrion: "Mariano Arias", ...x,
} as Sesion);
const resell = (x: Partial<Resell> & { sesionId: string }): Resell => ({
  id: `rs_${x.sesionId}`, fechaHora: "2026-12-01T19:00:00Z", nombre: "Sebastian Echeverri Mejia", email: "s@x.com", telefono: "", closer: "Mariano Arias",
  estado: "", cashCollect: null, casoDeExito: true, notas: "", cancelada: false, origen: "calendly", creadoEn: "2026-11-25T20:00:00Z", testimonio: "", ...x,
} as Resell);
const app = (sesiones: Sesion[], resells: Resell[] = []): EstadoApp => ({ ...construirSemilla(), sesiones, resells, ventas: [], leads: [], contactos: [] }) as EstadoApp;

test("la de testimonio es «testimonio», no «resell»: con su fila de caso de éxito y, sin fila, por el evento", () => {
  const s = sesion({ id: "t1" });
  assert.equal(claseDeLlamada(s, resell({ sesionId: "t1" })), "testimonio");
  assert.equal(claseDeLlamada(s), "testimonio", "el setter no ve la fila: manda el nombre del evento");
  assert.equal(claseDeLlamada({ tipo: "Llamada de testimonio" }), "testimonio");
});

test("si Customer Success dice que no era para testimonio, pasa a resell; y un «Próximos pasos» marcado caso de éxito es testimonio", () => {
  assert.equal(claseDeLlamada(sesion({ id: "t2" }), { casoDeExito: false }), "resell");
  const pp = { tipo: "Llamada de Asesoramiento - Próximos pasos" };
  assert.equal(claseDeLlamada(pp), "resell");
  assert.equal(claseDeLlamada(pp, { casoDeExito: true }), "testimonio");
});

test("venta, resell y 1 a 1 siguen igual", () => {
  assert.equal(claseDeLlamada({ tipo: "Llamada de Asesoramiento - Webinar - Team" }), "venta");
  assert.equal(claseDeLlamada({ tipo: "Auditoría de renovación" }), "resell");
  assert.equal(claseDeLlamada({ tipo: "Llamada", utm: { utm_source: "Resell" } }), "resell");
  assert.equal(claseDeLlamada({ tipo: "Sesión 1 a 1 (Nahuel)" }), "1a1");
});

test("estadoVisible lleva la clase para la marca y el filtro Canal de la Agenda", () => {
  const t = sesion({ id: "t3" });
  const v = sesion({ id: "v1", tipo: "Llamada de Asesoramiento - Webinar - Team", titulo: "Llamada de Asesoramiento - Webinar - Team", canal: "webinar" });
  const e = app([t, v], [resell({ sesionId: "t3" })]);
  assert.equal(estadoVisible(e, t, AHORA).clase, "testimonio");
  assert.equal(estadoVisible(e, v, AHORA).clase, "venta");
});

test("Mauricio Santos: si grabó y el estado de la llamada van por separado (cada uno en su casillero)", () => {
  const s = sesion({ id: "t4", tipo: "Llamada de testimonio", titulo: "Llamada de testimonio", inicia: "2026-11-24T22:00:00Z" });
  const ver = estadoVisible(app([s], [resell({ sesionId: "t4", testimonio: "Grabó", estado: "Alumno vigente" })]), s, AHORA);
  assert.equal(ver.testimonio, "Grabó");
  assert.equal(ver.estadoResell, "Alumno vigente");
  assert.equal(ver.texto, "Grabó · Alumno vigente", "el texto de siempre (CSV, buscador) no cambia");
});

test("grabó pero falta el estado: la ficha lo sabe (estadoResell vacío); sin nada cargado sigue «Sin cargar» / «Por venir»", () => {
  const s = sesion({ id: "t5" });
  const grabo = estadoVisible(app([s], [resell({ sesionId: "t5", testimonio: "Grabó" })]), s, AHORA);
  assert.equal(grabo.testimonio, "Grabó");
  assert.equal(grabo.estadoResell, undefined);
  assert.equal(estadoVisible(app([s], [resell({ sesionId: "t5" })]), s, AHORA).texto, SIN_CARGAR);
  const futura = sesion({ id: "t6", inicia: "2026-12-10T19:00:00Z" });
  assert.equal(estadoVisible(app([futura], [resell({ sesionId: "t6", fechaHora: "2026-12-10T19:00:00Z" })]), futura, AHORA).texto, POR_VENIR);
});

/* La raíz: la marca decidía por el nombre del evento en cada pantalla. Toda pantalla que la pinta tiene que pasarle la clase de
   estadoVisible (la que mira la fila de Resell), si no vuelve a decir «Resell» a una que Customer Success marcó caso de éxito. */
test("toda <BadgeResell> de la app recibe la clase de estadoVisible", () => {
  const archivos: string[] = [];
  const recorrer = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) recorrer(p); else if (p.endsWith(".tsx")) archivos.push(p); } };
  recorrer("src");
  const sin = archivos.flatMap((p) => (readFileSync(p, "utf8").match(/<BadgeResell\b[^>]*>/g) ?? []).filter((m) => !/clase=/.test(m)).map((m) => `${p}: ${m}`));
  assert.deepEqual(sin, []);
});

/* ---------- Santi, 04/12 (16:41): «caso de éxito, no logró resultado, no hizo la mentoría… para analizar eso también» ---------- */
import { COLUMNAS_RESELLS, RESULTADOS_ALUMNO, resellNormal, resultadoDelAlumno } from "@/lib/clientes-cs";

test("cómo le fue en la mentoría: lo cargado manda; la de testimonio se lee caso de éxito; lo inválido queda vacío", () => {
  assert.equal(resultadoDelAlumno({ resultadoAlumno: "No hizo la mentoría", casoDeExito: true }), "No hizo la mentoría");
  assert.equal(resultadoDelAlumno({ casoDeExito: true }), "Caso de éxito");
  assert.equal(resultadoDelAlumno({ casoDeExito: false }), "");
  assert.equal(resellNormal({ id: "r1", resultadoAlumno: "Cualquiera" as never }).resultadoAlumno, "");
  assert.equal(resellNormal({ id: "r1", resultadoAlumno: "No logró resultado" }).resultadoAlumno, "No logró resultado");
});

test("la solapa Resell tiene la columna para filtrar, y la lista es la misma que el CHECK de la base", () => {
  const col = COLUMNAS_RESELLS.find((c) => c.clave === "mentoria");
  assert.ok(col);
  assert.deepEqual(col!.valores({ resell: resell({ sesionId: "x" }) } as never), ["Caso de éxito"]);
  assert.deepEqual(col!.valores({ resell: resell({ sesionId: "x", casoDeExito: false }) } as never), ["Sin cargar"]);
  const sql = readFileSync("supabase/resells-resultado-alumno-04-12.sql", "utf8");
  for (const v of RESULTADOS_ALUMNO) assert.ok(sql.includes(`'${v}'`), `el CHECK acepta «${v}»`);
});

test("una reprogramación hereda cómo le fue (es de Customer Success, no de Calendly)", () => {
  assert.match(readFileSync("src/lib/resells.ts", "utf8"), /DE_CUSTOMER_SUCCESS = \[[^\]]*"resultadoAlumno"/);
});

test("el botón del estado no se come los 6px de su margen negativo (Renue…)", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const regla = css.match(/\n\.estado-boton \{([^}]*)\}/)?.[1] ?? "";
  const margen = regla.match(/margin:\s*-(\d+)px/)?.[1];
  assert.ok(margen, "la regla .estado-boton tiene margen negativo");
  assert.match(regla, new RegExp(`max-width:\\s*calc\\(100% \\+ ${Number(margen) * 2}px\\)`), "max-width tiene que sumar el margen negativo de los dos lados");
});
