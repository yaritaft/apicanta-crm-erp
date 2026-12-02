import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { construirSemilla } from "@/lib/seed";
import { alumnosActivos, cuentaPorSituacion } from "@/lib/situacion-alumno";
import { panelDeServicio } from "@/lib/panel-servicio";
import { cruzarConWisboo, type AccesoWisboo, type AlumnoDelCruce, type ResultadoCruce, type UsuarioWisboo } from "@/lib/wisboo-cruce";
import type { Alumno, Cuota, EstadoApp, SeguimientoAlumno, Venta } from "@/lib/types";

/* ==================================================================
   Liliana, 02/12: «Wisboo: 442 alumnos (432 sin las 10 personas del equipo). App: 429. Sección Alumnos: 426. Mi panel: 395. La idea
   sería tener el mismo número en Wisboo, en la app, en Alumnos y en mi panel».

   Por qué daban distinto (con los datos de producción de ese día):
     · Mi panel sumaba las reservas y restaba a los activos con el contrato vencido hace más de 45 días: otra regla.
     · Wisboo cuenta inscriptos, aunque se les haya cortado el acceso, y una persona con dos mails son dos cuentas.
     · La solapa Wisboo leía la base en el momento; el menú, lo cargado al entrar a la mañana.
   Ahora «en servicio» es la regla única en todas las pantallas, y la solapa Wisboo arma la cuenta entera de Wisboo a la app, con los
   nombres de cada diferencia. Estas pruebas fijan que las dos cuentas cierran siempre. Los nombres son inventados (el repo es público).
   ================================================================== */

const HOY = "2026-12-02";
const AHORA = Date.parse(`${HOY}T20:00:00Z`);

/* ---------- Mi panel = Alumnos = el menú ---------- */

const alumno = (id: string, extra: Partial<Alumno> = {}): Alumno => ({
  id, nombre: `Alumno ${id}`, email: `${id}@mail.com`, estado: "activo", inicio: "2026-11-01T12:00:00.000Z", cohorte: "", plan: "Hackear IT",
  progreso: 0, cuotaMensual: 0, extra: {}, ...extra,
} as Alumno);
const venta = (id: string, estado: string): Venta => ({ id, estado, fecha: "2026-11-01T12:00:00.000Z", precioAcordado: 3000, moneda: "USD" } as unknown as Venta);
const cuota = (id: string, ventaId: string, c: Partial<Cuota>): Cuota => ({ id, ventaId, numero: 1, monto: 100, vence: "2026-11-01", estado: "pendiente", esReserva: false, ...c } as Cuota);
const seg = (alumnoId: string, followUp: string) => ({ alumnoId, followUp } as SeguimientoAlumno);

function estado(): EstadoApp {
  const base = construirSemilla();
  return {
    ...base,
    alumnos: [
      alumno("nuevo"),
      alumno("cursa", { inicio: "2026-09-01T12:00:00.000Z" }),
      /* Activo, con el contrato terminado hace más de un año: antes no entraba al número de Mi panel. */
      alumno("viejo", { inicio: "2025-02-01T12:00:00.000Z" }),
      alumno("reserva", { ventaId: "v_res" }),
      /* Una reserva de hace meses que nunca completó. */
      alumno("reservaVieja", { ventaId: "v_res2", inicio: "2026-03-01T12:00:00.000Z" }),
      alumno("outb"),
      alumno("egresado", { estado: "graduado" }),
    ],
    seguimientos: [seg("cursa", "Módulo 3"), seg("viejo", "Con entrevistas"), seg("outb", "OUTBOARDING")],
    ventas: [venta("v_res", "activa"), venta("v_res2", "activa")],
    cuotas: [
      cuota("c1", "v_res", { estado: "pagada", esReserva: true }), cuota("c2", "v_res", { numero: 2, monto: 2900 }),
      cuota("c3", "v_res2", { estado: "pagada", esReserva: true }), cuota("c4", "v_res2", { numero: 2, monto: 2900 }),
    ],
    reportes: [], sesiones: [], testimonios: [], resells: [], revisionesCv: [],
  } as unknown as EstadoApp;
}

test("Mi panel dice el mismo número que Alumnos → Activos y el menú: los activos de la regla única, sin sumar reservas ni restar vencidos", () => {
  const e = estado();
  const activos = alumnosActivos(e).length;
  assert.equal(activos, 3, "nuevo, cursa y viejo");
  assert.equal(cuentaPorSituacion(e).activo, activos);
  const p = panelDeServicio(e, HOY, new Date(AHORA));
  assert.equal(p.activos, activos, "el «N alumnos en servicio» de arriba");
  assert.equal(p.numeros.enServicio, activos, "el número grande de «Tus números»");
  assert.equal(p.cartera.filter((f) => f.enServicio).length, activos, "la pestaña «En servicio» de la tabla trae esos mismos");
  assert.equal(p.reservas, 2, "las reservas se dicen aparte");
  assert.equal(p.desactualizados, 1, "la reserva vieja, para que Lili decida");
});

test("el activo con el contrato vencido hace rato no queda escondido: aparece para renovar o dar de baja", () => {
  const renovar = panelDeServicio(estado(), HOY, new Date(AHORA)).secciones.find((s) => s.id === "renovar")!;
  const viejo = renovar.items.find((i) => i.alumnoId === "viejo");
  assert.ok(viejo, "está en «Se les termina el contrato»");
  assert.equal(viejo!.tono, "rojo");
  assert.match(viejo!.detalle, /sigue activo, con acceso/);
});

test("ninguna pantalla vuelve a armar su propio «en servicio»: el panel lo saca de la situación del alumno", () => {
  const fuente = readFileSync("src/lib/panel-servicio.ts", "utf8");
  assert.match(fuente, /const enServicio = new Set\(clientes\.filter\(\(c\) => c\.situacionAlumno === "activo"\)/);
  assert.match(fuente, /hoy, activos: enServicio\.size,/);
  assert.match(fuente, /enServicio: enServicio\.size,/);
});

/* ---------- De Wisboo a la app ---------- */

const u = (id: string, nombre: string, email: string): UsuarioWisboo => ({ id, nombre, email, telefono: "", pais: "AR", creadoEn: "2025-03-01T00:00:00Z" });
const acc = (usuarioId: string, x: Partial<AccesoWisboo> = {}): AccesoWisboo => ({
  id: `PA-${usuarioId}-${x.productoId ?? "it"}`, usuarioId, productoId: "it", producto: "Mentoría (Hackear IT)", creadoEn: "2025-03-01T00:00:00Z", vence: null, estado: "with_access", progreso: 20, ...x,
});
const al = (id: string, nombre: string, email: string, x: Partial<AlumnoDelCruce> = {}): AlumnoDelCruce => ({
  id, nombre, email, leadId: null, inicio: "2026-01-01", plan: "Hackear IT", situacion: "activo", followUp: "Avanzando", telefono: "", otrosMails: [], ...x,
});

/** Las dos igualdades del cuadre: de Wisboo a los activos con Wisboo, y de ahí a los activos de la app. */
function cierra(r: ResultadoCruce) {
  const q = r.cuadre;
  const restan = q.sinAcceso.length + q.equipo.length + q.segundas.length + q.reservas.length + q.bajas.length + q.pausados.length + q.sinFicha.length;
  assert.equal(q.inscriptos - restan, q.activosConWisboo, "inscriptos − cada diferencia = activos con Wisboo");
  assert.equal(q.activosConWisboo + r.sinWisboo.length, r.activosApp, "activos con Wisboo + activos sin Wisboo = activos de la app");
}

test("el cuadre de Wisboo a la app cierra con un caso de cada cosa que había el 02/12, y cada diferencia tiene nombre", () => {
  const usuarios = [
    u("1", "Ana Activa", "ana@x.com"),
    u("2", "Beto Dos Mails", "beto@x.com"), u("3", "Beto Dos Mails", "beto.otro@x.com"),
    u("4", "Caro Reserva", "caro@x.com"),
    u("5", "Dani Baja", "dani@x.com"),
    u("6", "Eli Pausa", "eli@x.com"),
    u("7", "Fede Sin Ficha", "fede@x.com"),
    u("8", "Gabi Equipo", "gabi@apicanta.com"),
    u("9", "Hugo Cortado", "hugo@x.com"),
  ];
  const accesos = [...usuarios.filter((x) => x.id !== "9").map((x) => acc(x.id)), acc("9", { estado: "without_access" }), acc("9", { productoId: "bonos", producto: "Bonos", estado: "without_access" })];
  const r = cruzarConWisboo({
    lectura: { usuarios, accesos },
    alumnos: [
      al("a1", "Ana Activa", "ana@x.com"), al("a2", "Beto Dos Mails", "beto@x.com", { otrosMails: ["beto.otro@x.com"] }),
      al("a4", "Caro Reserva", "caro@x.com", { situacion: "reserva", followUp: "RESERVA" }), al("a5", "Dani Baja", "dani@x.com", { situacion: "baja", followUp: "OUTBOARDING" }),
      al("a6", "Eli Pausa", "eli@x.com", { situacion: "pausado" }),
      al("a10", "Iris Nueva", "iris@x.com", { followUp: "Onboarding" }),
    ],
    personas: [], usuarioDe: new Map(), compraron: new Set(), noSonAlumnos: new Set(), ahoraMs: AHORA,
  });
  const q = r.cuadre;
  assert.equal(q.inscriptos, 9, "como el panel de Wisboo: también el que tiene el acceso cortado");
  assert.deepEqual(q.sinAcceso.map((x) => x.nombre), ["Hugo Cortado"]);
  assert.match(q.sinAcceso[0].detalle, /Mentoría \(Hackear IT\), Bonos, sin acceso/);
  assert.deepEqual(q.equipo.map((x) => x.email), ["gabi@apicanta.com"]);
  assert.equal(q.segundas.length, 1, "Beto se cuenta una vez");
  assert.match(q.segundas[0].detalle, /Otra cuenta de Beto Dos Mails \(ya contado con beto/);
  assert.deepEqual(q.reservas.map((x) => x.alumnoId), ["a4"]);
  assert.deepEqual(q.bajas.map((x) => x.alumnoId), ["a5"]);
  assert.deepEqual(q.pausados.map((x) => x.alumnoId), ["a6"]);
  assert.deepEqual(q.sinFicha.map((x) => x.nombre), ["Fede Sin Ficha"]);
  assert.equal(q.activosConWisboo, 2, "Ana y Beto");
  assert.deepEqual(r.sinWisboo.map((x) => x.id), ["a10"], "Iris es activa y no tiene cuenta");
  assert.equal(r.activosApp, 3);
  cierra(r);
});

test("el cuadre cierra en cualquier combinación (un alumno con tres cuentas, cuentas del equipo atadas a un alumno, parecidos, vencidos por fecha)", () => {
  const casos: [UsuarioWisboo[], AccesoWisboo[], AlumnoDelCruce[]][] = [
    [[u("1", "Uno", "uno@x.com"), u("2", "Uno", "uno2@x.com"), u("3", "Uno", "uno3@x.com")], ["1", "2", "3"].map((x) => acc(x)),
      [al("a", "Uno Solo", "uno@x.com", { otrosMails: ["uno2@x.com", "uno3@x.com"] })]],
    [[u("1", "Nadia Equipo", "nadia@apicanta.com"), u("2", "Nadia Equipo", "nadia@gmail.com")], ["1", "2"].map((x) => acc(x)), [al("a", "Nadia Equipo", "nadia@gmail.com")]],
    [[u("1", "Luciano Mazza", "lu@x.com")], [acc("1")], [al("a", "Marco Luciano Mazza", "marco@x.com")]],
    [[u("1", "Vencida", "v@x.com"), u("2", "Vigente", "w@x.com")], [acc("1", { vence: "2026-01-01T00:00:00Z" }), acc("2")], [al("a", "Vencida", "v@x.com"), al("b", "Vigente", "w@x.com")]],
    [[], [], [al("a", "Sin Nada", "s@x.com"), al("b", "Baja", "b@x.com", { situacion: "baja" })]],
  ];
  for (const [usuarios, accesos, alumnos] of casos) {
    cierra(cruzarConWisboo({ lectura: { usuarios, accesos }, alumnos, personas: [], usuarioDe: new Map(), compraron: new Set(), noSonAlumnos: new Set(), ahoraMs: AHORA }));
  }
});

test("la solapa Wisboo muestra el cuadre y, al leer, pone al día lo cargado en la pestaña (que el menú no quede con los números de la mañana)", () => {
  const ui = readFileSync("src/components/alumnos/CruceWisboo.tsx", "utf8");
  assert.match(ui, /<Cuadre q=\{c\.cuadre\}/);
  assert.match(ui, /setError\(""\); setC\(j\);\s*\/\*[\s\S]*?\*\/\s*refrescarSiHaceRato\(60_000\);/);
  assert.match(ui, /el número de Alumnos, del menú y de Mi panel/);
  assert.match(ui, /<span className="fz-semana__valor">\{num\(c\.activosApp\)\}<\/span>/, "el número grande de arriba es el de los activos, no otro");
});
