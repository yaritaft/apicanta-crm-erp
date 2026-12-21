import test from "node:test";
import assert from "node:assert/strict";
import { BASES, calcularLiquidacion, informeParaEnviar, liquidacionVacia, renglonDe } from "@/lib/honorarios";
import type { BaseMedicion, EstadoApp, Resell, Sesion } from "@/lib/types";
import { concepto, esquema, estadoDePrueba } from "./estado-liquidacion";

/* Aldana (21/12): «en liquidaciones, en la parte de Lili, agregá la lista de nombres de los que reagendaron: tenemos una
   diferencia, ella tiene 37 y yo 36, así podemos revisar cuál falta». La liquidación decía «36» (33 resells de diciembre + 3
   que sobraron de noviembre) sin un solo nombre: no había con qué comparar la lista de Lili. Ahora todo lo que se cuenta
   por cantidad trae a quiénes contó, y los cancelados aparte con el motivo. */

const resell = (id: string, r: Partial<Resell> = {}): Resell => ({
  id, sesionId: `cal_${id}`, fechaHora: "2026-12-10T15:00:00.000Z", nombre: `Alumno ${id}`, email: `${id}@x.com`, telefono: "",
  closer: "Valentín Abadía", estado: "", cashCollect: null, casoDeExito: false, notas: "", cancelada: false, origen: "calendly",
  agendadoEn: "2026-12-01T12:00:00.000Z", creadoEn: "2026-12-01T12:00:00.000Z", actualizadoEn: "2026-12-01T12:00:00.000Z", actualizadoPor: "", ...r,
});
const delMes = (mes: string, n: number, extra: Partial<Resell> = {}) =>
  Array.from({ length: n }, (_, k) => resell(`${mes}-${k}`, { fechaHora: `${mes}-${String(k + 1).padStart(2, "0")}T15:00:00.000Z`, ...extra }));

function lili(): EstadoApp {
  const e = estadoDePrueba();
  e.honorarios = e.honorarios.map((h) => h.miembroId === "lili"
    ? esquema("lili", [concepto({ id: "c_tramo", tipo: "tramo", nombre: "Llamadas de Resell", monto: 100, cada: 15, base: "resells", acumulaDesde: "2026-11" })]) : h);
  /* Noviembre 18 (pasan 3), diciembre 33 + 3 cancelados (uno de testimonio). */
  e.resells = [
    ...delMes("2026-11", 18),
    ...delMes("2026-12", 28),
    resell("dic-28", { fechaHora: "2026-12-29T15:00:00.000Z", nombre: "Ernesto José Riveiro", casoDeExito: true }),
    /* La llamada del 31/12 a las 22 de Argentina ya es 1/1 en UTC: es de diciembre. */
    resell("dic-29", { fechaHora: "2027-01-01T01:00:00.000Z", nombre: "Última del año" }),
    ...delMes("2026-12", 3, { closer: "Dante Barbieri" }).map((r, k) => ({ ...r, id: `dic-d${k}` })),
    resell("can-1", { fechaHora: "2026-12-02T18:00:00.000Z", nombre: "Ezequiel Orsingher", cancelada: true }),
    resell("can-2", { fechaHora: "2026-12-07T15:00:00.000Z", nombre: "Julian Rentería", cancelada: true }),
    resell("can-3", { fechaHora: "2026-12-22T15:00:00.000Z", nombre: "Diego Trinado", cancelada: true }),
    /* De enero: no es de diciembre aunque se haya reservado en diciembre. */
    resell("ene-1", { fechaHora: "2027-01-05T14:00:00.000Z", nombre: "Goran Prpic" }),
  ];
  e.liquidaciones = [];
  return e;
}
const renglon = (e: EstadoApp, mes: string) =>
  renglonDe(calcularLiquidacion(e, mes, liquidacionVacia(mes, "2026-12-21T12:00:00.000Z")), "lili", "c_tramo")!;

test("la liquidación de Lili trae los nombres de los resells que cuenta, por el día de la llamada", () => {
  const { linea } = renglon(lili(), "2026-12");
  assert.equal(linea.medido, 33);
  assert.equal(linea.vienen, 3, "los 3 que sobraron de noviembre");
  const l = linea.desglose!.lista!;
  assert.equal(l.tipo, "agendas");
  assert.equal(l.total, 33);
  assert.equal(l.items.length, 33, "uno por nombre: la lista entera, sin recortar");
  assert.ok(l.items.some((x) => x.cliente === "Última del año"), "la del 31/12 a la noche es de diciembre");
  assert.ok(!l.items.some((x) => x.cliente === "Goran Prpic"), "la de enero no");
  /* Por día de la llamada, con el closer, el día que se reservó y si es de testimonio. */
  const fechas = l.items.map((x) => Date.parse(x.fecha));
  assert.deepEqual(fechas, [...fechas].sort((a, b) => a - b));
  const ernesto = l.items.find((x) => x.cliente === "Ernesto José Riveiro")!;
  assert.deepEqual([ernesto.closer, ernesto.nota, ernesto.agendado], ["Valentín Abadía", "Testimonio", "2026-12-01T12:00:00.000Z"]);
  /* Los 3 + 33 = 36 se explican en la misma lista. */
  assert.deepEqual(l.vienen, { cantidad: 3, de: "noviembre" });
});

test("los cancelados del mes van aparte, con el motivo: son los que se suelen contar de más a mano", () => {
  const l = renglon(lili(), "2026-12").linea.desglose!.lista!;
  assert.equal(l.totalExcluidos, 3);
  assert.deepEqual(l.excluidos!.map((x) => x.cliente), ["Ezequiel Orsingher", "Julian Rentería", "Diego Trinado"]);
  assert.ok(l.excluidos!.every((x) => /canceló/.test(x.motivo ?? "")));
});

test("el detalle para mandarle a Lili también lleva los nombres", () => {
  const { persona } = renglon(lili(), "2026-12");
  const txt = informeParaEnviar(persona, "2026-12");
  assert.match(txt, /Los resells agendados \(33 \+ 3 de noviembre\):/);
  assert.match(txt, /\n1\. .*· Alumno 2026-12-0 · Valentín Abadía/);
  assert.match(txt, /Ernesto José Riveiro · Valentín Abadía · Testimonio/);
  assert.match(txt, /No cuentan: Ezequiel Orsingher \(se canceló\)/);
});

/* La raíz: un número que se cuenta solo y no dice a quiénes contó no se puede revisar. Toda base que mide una cantidad
   (ventas, llamadas, resells…) tiene que traer la lista con nombres, y tantos nombres como el número. Si mañana se suma
   una base nueva por cantidad sin su lista, esta prueba falla. */
test("toda base que cuenta una cantidad trae la lista de a quiénes contó, del mismo largo que el número", () => {
  const cantidades = BASES.filter((b) => !b.plata && b.base !== "manual").map((b) => b.base);
  assert.ok(cantidades.length >= 4, `se esperaban ventas, llamadas, llamadas hechas y resells: ${cantidades.join(", ")}`);
  for (const base of cantidades as BaseMedicion[]) {
    const e = lili();
    e.sesiones = [
      ...e.sesiones,
      ...["Ana", "Beto", "Caro"].map((n, k) => ({
        id: `s${k}`, titulo: "Llamada", invitado: `${n} Pérez`, anfitrion: "Mariano Arias", estado: k === 2 ? "agendada" : "hecha",
        creadoEn: `2026-12-0${k + 2}T15:00:00.000Z`, inicia: `2026-12-1${k}T15:00:00.000Z`, duracionMin: 30, tipo: "", origen: "calendly", extra: {},
      }) as Sesion),
      { id: "s-can", titulo: "Llamada", invitado: "Dora Cancelada", estado: "cancelada", creadoEn: "2026-12-05T15:00:00.000Z",
        inicia: "2026-12-15T15:00:00.000Z", duracionMin: 30, tipo: "", origen: "calendly", extra: {} } as Sesion,
    ];
    e.ventas = [...e.ventas, { ...e.ventas[0], id: "vdic", contactoNombre: "Venta de diciembre", fecha: "2026-12-04T15:00:00.000Z" }];
    e.honorarios = e.honorarios.map((h) => h.miembroId === "lili"
      ? esquema("lili", [concepto({ id: "c_tramo", tipo: "tramo", nombre: "Tramo", monto: 100, cada: 1, base, alcance: "todas" })]) : h);
    const { linea } = renglon(e, "2026-12");
    const l = linea.desglose?.lista;
    assert.ok(l, `la base «${base}» cuenta ${linea.medido} y no dice a quiénes`);
    assert.ok((linea.medido ?? 0) > 0, `la base «${base}» no midió nada en la prueba`);
    assert.equal(l.total, linea.medido, `la base «${base}»: la lista y el número no coinciden`);
    assert.ok(l.items.every((x) => x.cliente && x.cliente !== "Sin nombre"), `la base «${base}» lista filas sin nombre`);
  }
});

test("llamadas agendadas: con el nombre del invitado y las canceladas aparte", () => {
  const e = lili();
  e.sesiones = [
    { id: "a", titulo: "L", invitado: "Ana Pérez", anfitrion: "Dante", estado: "agendada", creadoEn: "2026-12-02T15:00:00.000Z", inicia: "2026-12-20T15:00:00.000Z", duracionMin: 30, tipo: "", origen: "calendly", extra: {} } as Sesion,
    { id: "b", titulo: "L", invitado: "Beto Gómez", estado: "cancelada", creadoEn: "2026-12-03T15:00:00.000Z", inicia: "2026-12-21T15:00:00.000Z", duracionMin: 30, tipo: "", origen: "calendly", extra: {} } as Sesion,
  ];
  e.honorarios = e.honorarios.map((h) => h.miembroId === "lili"
    ? esquema("lili", [concepto({ id: "c_tramo", tipo: "tramo", nombre: "Tramo", monto: 100, cada: 10, base: "llamadas" })]) : h);
  const l = renglon(e, "2026-12").linea.desglose!.lista!;
  assert.deepEqual(l.items.map((x) => [x.cliente, x.closer]), [["Ana Pérez", "Dante"]]);
  assert.deepEqual(l.excluidos!.map((x) => [x.cliente, x.motivo]), [["Beto Gómez", "Se canceló"]]);
});
