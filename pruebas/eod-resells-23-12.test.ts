import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cierreDelCloser, cuantasTieneElDia, resellContestado, resellsParaResumen, TODOS } from "@/lib/llamadas-del-cierre";
import { faltaEnResell, preguntasDelResell, resellCerrado, respuestaDelResell, respuestaParaElCierre, sinLoIncompleto, testimonioCerrado } from "@/lib/cierre-resell";
import { filasResells, resellAbierto, resellNormal } from "@/lib/clientes-cs";
import { ETIQUETA_CLASE, claseDeLlamada, type ClaseDeLlamada } from "@/lib/clase-de-llamada";
import { resumenDelDia } from "@/lib/cuenta-closer";
import type { Resell, Testimonio } from "@/lib/types";

/* Dante (closer, 23/12): «¿podemos tener un cerrar el día también para las llamadas de resell, igual que con las llamadas normales?».
   Tenía cinco sin cerrar y «Mis llamadas» le decía «Todo al día». Nombres inventados. */

const HOY = "2026-12-23";
const AHORA = Date.parse("2026-12-23T20:00:00.000Z"); // 17 h de Argentina
const equipo = [{ id: "dan", nombre: "Dante Closer", rol: "closer", activo: true }, { id: "val", nombre: "Valentín Closer", rol: "closer", activo: true }];
const resell = (x: Partial<Resell>): Resell => resellNormal({
  id: "rs", sesionId: "s", fechaHora: "2026-12-23T15:00:00.000Z", nombre: "Ana", email: "", telefono: "", closer: "Dante Closer", estado: "", cashCollect: null,
  casoDeExito: false, notas: "", cancelada: false, origen: "calendly", creadoEn: "", actualizadoEn: "", actualizadoPor: "", ...x,
} as Resell);
const venta = (id: string, inicia: string, x: object = {}) => ({ id, tipo: "Llamada de Asesoramiento - Webinar - Team", anfitrion: "Dante Closer", inicia, estado: "agendada", ...x });
const estado = (sesiones: object[], resells: Resell[]) => ({ sesiones, resells, equipo, alumnos: [] }) as never;
const cerrar = (e: never, o: { closer?: string; dia?: string; conCargadas?: boolean; sinCargar?: (id: string) => boolean } = {}) =>
  cierreDelCloser(e, filasResells(e), o.closer ?? "Dante Closer", o.dia ?? HOY, AHORA, o.sinCargar ?? (() => true), o.conCargadas);

const cinco = [
  resell({ id: "rs1", nombre: "Uno", fechaHora: "2026-12-23T15:00:00.000Z" }),
  ...["Dos", "Tres", "Cuatro"].map((nombre, i) => resell({ id: `rs${i + 2}`, nombre, fechaHora: `2026-12-22T1${i + 3}:00:00.000Z` })),
  resell({ id: "rs5", nombre: "Cinco", fechaHora: "2026-12-22T18:00:00.000Z", casoDeExito: true }),
];

test("los cinco resells de Dante entran en su cierre, mezclados por hora con las de venta", () => {
  const e = estado([venta("v1", "2026-12-23T14:00:00.000Z"), venta("v2", "2026-12-23T16:00:00.000Z")], cinco);
  const c = cerrar(e);
  assert.deepEqual(c.delDia.map((l) => [l.clase, l.id]), [["venta", "v1"], ["resell", "rs1"], ["venta", "v2"]]);
  assert.deepEqual(c.pendientes.map((l) => l.id), ["rs2", "rs3", "rs4", "rs5"]);
  assert.equal([...c.delDia, ...c.pendientes].filter((l) => l.clase === "resell").length, filasResells(e).filter((f) => resellAbierto(f.resell, AHORA)).length,
    "los mismos que «Resell · 5 por cerrar»");
});

test("ni los de otro closer, ni los cancelados, ni los que no empezaron se piden; en el repaso del día se ven", () => {
  const e = estado([], [
    resell({ id: "ajeno", closer: "Valentín Closer" }), resell({ id: "cancelado", cancelada: true }), resell({ id: "futuro", fechaHora: "2026-12-23T22:00:00.000Z" }),
    resell({ id: "listo", estado: "Renueva", fechaHora: "2026-12-23T13:00:00.000Z" }),
  ]);
  const c = cerrar(e);
  assert.deepEqual([c.delDia, c.pendientes, c.cargadasDelDia], [[], [], 1]);
  assert.deepEqual(c.repaso.map((x) => [x.l.id, x.grupo]), [["listo", "cargada"], ["cancelado", "cancelada"], ["futuro", "despues"]]);
  assert.deepEqual(cerrar(e, { conCargadas: true }).delDia.map((l) => l.id), ["listo"], "con «revisarlas» se suma la ya cargada");
  assert.deepEqual(cerrar(e, { closer: "Valentín Closer" }).delDia.map((l) => l.id), ["ajeno"]);
  assert.deepEqual(cerrar(e, { closer: "" }).delDia, []);
});

test("el que quedó en seguimiento no se repite el mismo día y vuelve al siguiente, con «Todavía no» elegido", () => {
  const s = resell({ id: "seg", estado: "Seguimiento" });
  assert.equal(resellContestado({ resell: s }), true);
  assert.deepEqual(cerrar(estado([], [s])).delDia, []);
  assert.deepEqual(cerrar(estado([], [s]), { dia: "2026-12-24" }).pendientes.map((l) => l.id), ["seg"]);
  assert.equal(respuestaParaElCierre(s).resultado, "seguimiento");
  assert.equal(respuestaDelResell(s).resultado, null, "en «Cerrar la llamada» hay que definirlo");
  assert.equal(respuestaParaElCierre(resell({})).resultado, null, "sin nada cargado no se elige solo");
  const t = resell({ id: "t", estado: "Seguimiento", casoDeExito: true });
  assert.deepEqual(cerrar(estado([], [t])).delDia.map((l) => l.id), ["t"], "al de testimonio todavía le falta decir si grabó");
});

test("«Mis llamadas», Mi panel y el menú cuentan lo mismo que el cierre, y sólo las propias", () => {
  const e = estado([venta("v1", "2026-12-23T14:00:00.000Z"), venta("ajena", "2026-12-23T14:00:00.000Z", { anfitrion: "Valentín Closer" })], [...cinco, resell({ id: "aj", closer: "Valentín Closer" })]);
  const c = cerrar(e, { sinCargar: () => false });
  const d = resumenDelDia([], HOY, resellsParaResumen(filasResells(e), "Dante Closer", equipo as never, HOY, AHORA));
  assert.deepEqual(d, { hoy: 1, sinCargarHoy: c.delDia.length, sinCargarAntes: c.pendientes.length });
  assert.equal(cuantasTieneElDia(e, "Dante Closer", HOY), 2, "su llamada de venta y su resell; no las del equipo");
});

test("quien mira a todo el equipo (la cuenta de un dueño) ve sumados los resells de todos, como las llamadas de venta", () => {
  const e = estado([], [...cinco, resell({ id: "aj", closer: "Valentín Closer" })]);
  const de = (closer: string | typeof TODOS) => {
    const r = resumenDelDia([], HOY, resellsParaResumen(filasResells(e), closer, equipo as never, HOY, AHORA));
    return r.sinCargarHoy + r.sinCargarAntes;
  };
  assert.equal(de(TODOS), de("Dante Closer") + de("Valentín Closer"));
  assert.ok(de("Valentín Closer") > 0);
});

test("qué se pregunta: igual que «Cerrar la llamada»; una compra pide su venta, o que la cargue otro", () => {
  const r = resell({ casoDeExito: true });
  const x = respuestaParaElCierre(r);
  assert.deepEqual(preguntasDelResell(r, { testimonio: "Grabó", resultado: "si" }), ["testimonio", "link", "resell", "compro", "mentoria", "pitch"]);
  assert.deepEqual(preguntasDelResell(r, { testimonio: "Se reagenda", resultado: null }), ["testimonio"]);
  assert.equal(faltaEnResell(r, x), "Elegí si grabó.");
  const compra = { ...respuestaParaElCierre(resell({})), resultado: "si" as const, programa: "Renueva", mentoria: "Caso de éxito" as const };
  assert.equal(faltaEnResell(resell({}), compra), null, "sin puerta");
  assert.match(faltaEnResell(resell({}), compra, { tieneVenta: false })!, /Cargá la venta/);
  assert.equal(faltaEnResell(resell({}), compra, { tieneVenta: true }), null);
  assert.equal(faltaEnResell(resell({}), { ...compra, ventaPorOtro: true }, { tieneVenta: false }), null);
  assert.equal(faltaEnResell(resell({}), { ...compra, resultado: "no-se-presento" }, { tieneVenta: false }), null, "sin llamada no hay más que contar");
});

test("lo que se guarda cierra la llamada, no pisa lo que ya decía y un link a medio escribir no se guarda", () => {
  const r = resell({ notas: "Habla bajito", linkPitch: "https://fathom.video/1" });
  const x = { ...respuestaParaElCierre(r), resultado: "activo" as const, mentoria: "No logró resultado" as const, nota: "Vence en marzo" };
  const g = resellCerrado(r, x);
  assert.deepEqual([g.estado, g.resultadoAlumno, g.notas], ["Alumno vigente", "No logró resultado", "Habla bajito\nVence en marzo"]);
  assert.equal(resellAbierto(g, AHORA), false);
  assert.equal(resellCerrado(g, x).notas, g.notas, "guardar dos veces no repite la nota");
  assert.equal(resellCerrado(r, sinLoIncompleto(r, { ...x, pitch: "https://" })).linkPitch, "https://fathom.video/1");
  const dos = resell({ estado: "2da Agenda" });
  assert.equal(resellCerrado(dos, respuestaParaElCierre(dos)).estado, "2da Agenda", "si sigue igual no se cambia");
  assert.equal(resellAbierto(resellCerrado(r, { ...x, resultado: "no-se-presento" }), AHORA), false);
  assert.equal(resellCerrado(r, { ...x, resultado: "si", programa: "" }).estado, "", "una compra sin decir qué todavía no cierra");
  const base = { id: "t", alumnoId: "a", followUp: "Llamada agendada", conQuien: "", link: "", estadoVideo: "", resell: "" } as unknown as Testimonio;
  const t = testimonioCerrado(base, r, { ...x, testimonio: "Grabó", linkTestimonio: "https://drive.google.com/x" })!;
  assert.deepEqual([t.link, t.conQuien, t.estadoVideo], ["https://drive.google.com/x", "Dante", "Pendiente de subir"]);
  assert.equal(testimonioCerrado(base, r, { ...x, testimonio: "no-era" }), null);
});

test("ninguna clase de llamada queda afuera del cierre sin que se decida (la raíz: al separar los resells, el cierre los perdió)", () => {
  /* Las 1 a 1 son un bono del contrato: no piden nada. Si se suma una clase nueva, este test obliga a decir si entra en el cierre. */
  const seCierra: Record<ClaseDeLlamada, boolean> = { venta: true, resell: true, testimonio: true, "1a1": false };
  assert.deepEqual(Object.keys(ETIQUETA_CLASE).sort(), Object.keys(seCierra).sort());
  const ejemplos: Record<ClaseDeLlamada, { tipo: string; caso?: boolean }> = {
    venta: { tipo: "Llamada de Asesoramiento - Webinar - Team" }, resell: { tipo: "Auditoría" },
    testimonio: { tipo: "Testimonio", caso: true }, "1a1": { tipo: "Sesión 1 a 1 (Nahuel)" },
  };
  for (const [clase, ej] of Object.entries(ejemplos) as [ClaseDeLlamada, { tipo: string; caso?: boolean }][]) {
    const s = venta("x", "2026-12-23T14:00:00.000Z", { tipo: ej.tipo });
    assert.equal(claseDeLlamada(s as never), clase);
    const filas = clase === "resell" || clase === "testimonio" ? [resell({ id: "rs_x", sesionId: "x", casoDeExito: Boolean(ej.caso) })] : [];
    assert.equal(cerrar(estado([s], filas)).delDia.length, seCierra[clase] ? 1 : 0, clase);
  }
});

test("todas las pantallas leen la misma lista y el cierre ya no manda a cerrar los resells a otro lado", () => {
  const lee = (f: string) => readFileSync(f, "utf8");
  assert.match(lee("src/components/crm-tabla/Eod.tsx"), /cierreDelCloser\(/);
  assert.match(lee("src/components/crm-tabla/Eod.tsx"), /<PasoResell/);
  assert.doesNotMatch(lee("src/components/crm-tabla/Eod.tsx"), /grupo=resell/);
  assert.match(lee("src/components/closers/MisLlamadas.tsx"), /resellsParaResumen\(/);
  assert.match(lee("src/lib/mi-panel.ts"), /resellsParaResumen\(/);
  assert.match(lee("src/components/shell/Shell.tsx"), /cuantasTieneElDia\(/);
});
