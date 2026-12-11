import test from "node:test";
import assert from "node:assert/strict";
import { panelDeServicio, firmoLoQueLeToca, type ContratoPendiente } from "@/lib/panel-servicio";
import { reservaCerradaPorIncobrable, ventasDeReservaIncobrable } from "@/lib/reservas";
import { indiceDeSituaciones, situacionDelAlumno } from "@/lib/situacion-alumno";
import { filasClientes } from "@/lib/clientes-cs";
import { CONFIG_POR_DEFECTO, seguimientoVacio } from "@/lib/seguimiento";
import type { Cuota, EstadoApp, SeguimientoAlumno } from "@/lib/types";

/* Liliana, 11/12: en «Contrato sin firmar» de su panel figuraban (1) tres alumnos de reserva firmada, que SÍ
   habían firmado el contrato de la reserva, y (2) dos alumnos dados por incobrables, que el closer ya había dado por incobrables. */
const HOY = "2026-12-11";
const AHORA = new Date("2026-12-11T15:00:00.000Z");

const alumno = (id: string, nombre: string, inicio: string, ventaId: string) => ({
  id, nombre, email: `${id}@mail.com`, estado: "activo", inicio: `${inicio}T12:00:00.000Z`, cohorte: "", plan: "", extra: {}, ventaId,
});
const seg = (alumnoId: string, c: Partial<SeguimientoAlumno> = {}): SeguimientoAlumno => ({ ...seguimientoVacio(alumnoId, CONFIG_POR_DEFECTO), followUp: "Reserva", ...c });
const cuota = (ventaId: string, numero: number, estado: string, esReserva: boolean, notas?: string, monto = 100): Cuota =>
  ({ id: `${ventaId}-${numero}`, ventaId, numero, monto, estado, esReserva, vence: "2026-11-01T15:00:00.000Z", ...(notas ? { notas } : {}) }) as Cuota;

function estado(): EstadoApp {
  return {
    ajustes: {},
    alumnos: [
      alumno("ana", "Ana Prueba", "2026-10-31", "v-ana"),
      alumno("beto", "Beto Prueba", "2026-11-16", "v-beto"),
      alumno("carla", "Carla Prueba", "2026-12-07", "v-carla"),
      alumno("dario", "Dario Prueba", "2026-10-24", "v-dario"),
      alumno("eva", "Eva Prueba", "2026-10-25", "v-eva"),
      alumno("sinfirma", "Sin Firma", "2026-11-20", "v-sin"),
    ],
    leads: [], contactos: [], productos: [], equipo: [], etapasServicio: [], reportes: [], sesiones: [], testimonios: [], resells: [],
    ventas: ["ana", "beto", "carla", "dario", "eva", "sin"].map((x) => ({ id: `v-${x}`, estado: "activa", productoId: "p", contactoId: null })),
    cuotas: [
      cuota("v-ana", 0, "pagada", true), cuota("v-beto", 0, "pagada", true), cuota("v-carla", 0, "pagada", true),
      cuota("v-dario", 0, "pagada", true), cuota("v-dario", 1, "cancelada", false, "Incobrable: Dejo de responder", 450),
      cuota("v-eva", 0, "pagada", true), cuota("v-eva", 1, "cancelada", false, "Incobrable: Le salio una oportunidad laboral", 2950),
      cuota("v-sin", 0, "pagada", true), cuota("v-sin", 1, "pendiente", false, undefined, 900),
    ],
    seguimientos: [seg("ana"), seg("beto", { followUp: "" }), seg("carla", { followUp: "" }), seg("dario"), seg("eva"), seg("sinfirma")],
  } as unknown as EstadoApp;
}

const firmado = (alumnoId: string, enviadoEn: string, reserva = true): ContratoPendiente =>
  ({ alumnoId, ventaId: null, estado: "firmado", enviadoEn, vistoEn: null, reserva });
const enContratos = (e: EstadoApp, p: ContratoPendiente[] = []) =>
  panelDeServicio(e, HOY, AHORA, p).secciones.find((s) => s.id === "contratos")!.items.map((i) => i.nombre);

test("sin contratos firmados a la vista, Ana, Beto y Carla figuran sin firmar (la causa) y los incobrables ya no", () => {
  /* Es la causa: el panel sólo leía el texto «Contrato firmado» de la ficha, que al firmarse una reserva queda vacío. */
  const sin = enContratos(estado());
  assert.ok(sin.includes("Sin Firma"));
  assert.ok(!sin.includes("Dario Prueba") && !sin.includes("Eva Prueba"), "los incobrables están cerrados: no son de servicio");
});

test("el contrato de la reserva firmado saca a Ana, Beto y Carla de «Contrato sin firmar»; al que no firmó lo deja", () => {
  const e = estado();
  const sin = enContratos(e);
  assert.ok(sin.includes("Ana Prueba") && sin.includes("Beto Prueba") && sin.includes("Carla Prueba"));
  const con = enContratos(e, [firmado("ana", "2026-10-31T02:46:40Z"), firmado("beto", "2026-11-16T16:41:21Z"), firmado("carla", "2026-12-07T14:53:28Z")]);
  assert.deepEqual(con, ["Sin Firma"]);
});

test("el firmado se reconoce por la venta cuando el contrato no trae el alumno", () => {
  const e = estado();
  const p: ContratoPendiente = { alumnoId: null, ventaId: "v-ana", estado: "firmado", enviadoEn: "2026-10-31T02:46:40Z", vistoEn: null, reserva: true };
  assert.ok(!enContratos(e, [p]).includes("Ana Prueba"));
});

test("un contrato de la reserva firmado sólo cubre mientras siga siendo reserva: con el programa pagado le toca el del programa", () => {
  assert.equal(firmoLoQueLeToca([{ reserva: true }], true), true);
  assert.equal(firmoLoQueLeToca([{ reserva: true }], false), false);
  assert.equal(firmoLoQueLeToca([{ reserva: false }], false), true);
  assert.equal(firmoLoQueLeToca([{}], false), true, "sin el dato se toma como del programa");
  assert.equal(firmoLoQueLeToca(undefined, true), false);
  /* Pagó lo que faltaba (ya no es reserva), sólo firmó la reserva y empezó hace más de 3 días: falta el del programa. */
  const e = estado();
  e.cuotas = [...e.cuotas.filter((c) => c.ventaId !== "v-ana"), cuota("v-ana", 0, "pagada", true), cuota("v-ana", 1, "pagada", false, undefined, 900)] as never;
  e.seguimientos = e.seguimientos!.map((s) => (s.alumnoId === "ana" ? { ...s, followUp: "Onboarding" } : s));
  assert.ok(enContratos(e, [firmado("ana", "2026-10-31T02:46:40Z")]).includes("Ana Prueba"));
  assert.ok(!enContratos(e, [firmado("ana", "2026-10-31T02:46:40Z"), firmado("ana", "2026-11-20T10:00:00Z", false)]).includes("Ana Prueba"));
});

test("el contrato del programa mandado y abierto sigue apareciendo aunque la reserva esté firmada; el abierto que quedó atrás de uno firmado, no", () => {
  const e = estado();
  const abierto = (enviadoEn: string): ContratoPendiente => ({ alumnoId: "ana", ventaId: null, estado: "enviado", enviadoEn, vistoEn: null });
  const pendiente = enContratos(e, [firmado("ana", "2026-10-31T02:46:40Z"), abierto("2026-12-05T10:00:00Z")]);
  assert.ok(pendiente.includes("Ana Prueba"), "el del programa se mandó después y falta firmarlo");
  const atras = enContratos(e, [abierto("2026-10-30T10:00:00Z"), firmado("ana", "2026-10-31T02:46:40Z")]);
  assert.ok(!atras.includes("Ana Prueba"), "se volvió a mandar y se firmó el nuevo: no queda nada por firmar");
});

test("una reserva con lo que faltaba dado por incobrable queda cerrada: baja, y sale del panel", () => {
  const e = estado();
  const porVenta = (v: string) => e.cuotas.filter((c) => c.ventaId === v);
  assert.equal(reservaCerradaPorIncobrable(porVenta("v-dario")), true);
  assert.equal(reservaCerradaPorIncobrable(porVenta("v-eva")), true);
  assert.equal(reservaCerradaPorIncobrable(porVenta("v-sin")), false, "con una cuota por cobrar sigue en juego");
  assert.deepEqual([...ventasDeReservaIncobrable(e.cuotas)].sort(), ["v-dario", "v-eva"]);
  const situacion = indiceDeSituaciones(e);
  const de = (id: string) => situacion(e.alumnos.find((a) => a.id === id)!);
  assert.equal(de("dario"), "baja");
  assert.equal(de("eva"), "baja");
  assert.equal(de("ana"), "reserva");
  const filas = filasClientes(e, HOY);
  assert.equal(filas.find((f) => f.id === "dario")!.situacionAlumno, "baja");
  /* No entran a ninguna lista del panel (contacto, nuevos, semanal, contratos…). */
  const enAlgunaLista = panelDeServicio(e, HOY, AHORA).secciones.flatMap((x) => x.items.map((i) => i.nombre));
  assert.ok(!enAlgunaLista.includes("Dario Prueba") && !enAlgunaLista.includes("Eva Prueba"));
  assert.ok(enAlgunaLista.includes("Ana Prueba") || enAlgunaLista.includes("Sin Firma"), "la prueba mira listas con gente");
});

test("«Volver a cobrar» la cuota incobrable devuelve al alumno a reserva; una cuota ya pagada del programa nunca es reserva cerrada", () => {
  const e = estado();
  const vuelta: Cuota[] = e.cuotas.map((c) => (c.id === "v-dario-1" ? { ...c, estado: "pendiente" as const, notas: undefined } : c));
  assert.equal(reservaCerradaPorIncobrable(vuelta.filter((c) => c.ventaId === "v-dario")), false);
  const conPago = [cuota("x", 0, "pagada", true), cuota("x", 1, "pagada", false), cuota("x", 2, "cancelada", false, "Incobrable: no pagó la última")];
  assert.equal(reservaCerradaPorIncobrable(conPago), false, "ya cursa: una cuota incobrable no lo cierra");
  assert.equal(situacionDelAlumno({ estado: "activo", followUp: "Reserva", enReserva: true, reservaIncobrable: true }), "baja");
  assert.equal(situacionDelAlumno({ estado: "pausado", reservaIncobrable: true }), "pausado", "lo marcado a mano manda");
});
