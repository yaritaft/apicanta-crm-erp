import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  accesoVigente, altaDesdeWisboo, cruzarConWisboo, csvDeWisboo, FOLLOW_UP_WISBOO, idAlumnoDeWisboo, nombreAdentro, programaDeCursos,
  type AccesoWisboo, type AlumnoDelCruce, type DatosDelCruce, type UsuarioWisboo,
} from "@/lib/wisboo-cruce";
import { situacionDelAlumno } from "@/lib/situacion-alumno";
import { seguimientoVacio, configSeguimiento } from "@/lib/seguimiento";
import { dondeEs } from "@/lib/avisos";

/* Liliana, 30/11: «434 activos en la app y 540 en Wisboo: 106 no están registrados». */

const AHORA = Date.parse("2026-11-30T20:00:00Z");
const u = (id: string, nombre: string, email: string, telefono = ""): UsuarioWisboo => ({ id, nombre, email, telefono, pais: "AR", creadoEn: "2025-03-01T00:00:00Z" });
const acc = (usuarioId: string, x: Partial<AccesoWisboo> = {}): AccesoWisboo => ({
  id: `PA-${usuarioId}-${x.productoId ?? "it"}`, usuarioId, productoId: "it", producto: "Mentoría (Hackear IT)", creadoEn: "2025-03-01T00:00:00Z", vence: null, estado: "active", progreso: 20, ...x,
});
const al = (id: string, nombre: string, email: string, x: Partial<AlumnoDelCruce> = {}): AlumnoDelCruce => ({
  id, nombre, email, leadId: null, inicio: "2026-01-01", plan: "Hackear IT", situacion: "activo", followUp: "Avanzando", telefono: "", otrosMails: [], ...x,
});
const datos = (x: Partial<DatosDelCruce>): DatosDelCruce => ({
  lectura: { usuarios: [], accesos: [] }, alumnos: [], personas: [], usuarioDe: new Map(), compraron: new Set(), noSonAlumnos: new Set(), ahoraMs: AHORA, ...x,
});
const cruce = (usuarios: UsuarioWisboo[], x: Partial<DatosDelCruce> = {}, accesos = usuarios.map((y) => acc(y.id))) => cruzarConWisboo(datos({ lectura: { usuarios, accesos }, ...x }));
const grupo = (r: ReturnType<typeof cruce>, id: string) => r.filas.find((f) => f.usuarioId === id)?.grupo;

test("ata por el mail, los otros mails, el mail del contacto, el usuario de Wisboo y el teléfono; y dice por qué", () => {
  const r = cruce(
    [u("1", "Ana Uno", "ANA@x.com "), u("2", "Beto Dos", "beto.viejo@x.com"), u("3", "Caro Tres", "caro@contacto.com"), u("4", "Dani Cuatro", "otro@x.com"), u("5", "Eva Cinco", "eva@x.com", "+54 9 11 5555-4444"), u("6", "Fede Seis", "fede@x.com")],
    {
      alumnos: [al("a1", "Ana", "ana@x.com"), al("a2", "Beto", "beto@x.com", { otrosMails: ["beto.viejo@x.com"] }), al("a3", "Caro", "caro@x.com", { leadId: "l3" }), al("a4", "Daniel C", "dani@x.com"), al("a5", "Eva", "eva.otra@x.com", { telefono: "11 55554444" })],
      personas: [{ id: "l3", nombre: "Caro", email: "caro@contacto.com", telefono: "" }], usuarioDe: new Map([["4", "a4"]]),
    });
  assert.deepEqual(["1", "2", "3", "4", "5"].map((x) => grupo(r, x)), ["ok", "ok", "ok", "ok", "ok"]);
  assert.deepEqual(["1", "4", "5"].map((x) => r.filas.find((f) => f.usuarioId === x)!.por), ["mail", "usuario de Wisboo", "teléfono"]);
  assert.equal(grupo(r, "6"), "no-esta");
  assert.equal(r.porGrupo["no-esta"], 1);
  assert.equal(r.porGrupo.ok, 5);
});

test("el mismo nombre con otro mail queda a confirmar, no se da por hecho; dos que se llaman igual no atan a nadie; y un nombre solo tampoco", () => {
  const r = cruce([u("1", "Juan Pérez", "jp@x.com"), u("2", "María López", "ml@x.com"), u("3", "Pedro", "p@x.com")], {
    alumnos: [al("a1", "juan perez", "juan@x.com"), al("a2", "Maria Lopez", "m1@x.com"), al("a3", "María López", "m2@x.com"), al("a4", "Pedro", "pp@x.com")],
  });
  assert.equal(grupo(r, "1"), "parecido");
  const dudoso = cruce([u("1", "Juan Pérez", "jp@x.com")], { alumnos: [al("a1", "juan perez", "juan@x.com", { telefono: "+54 11 4444-5555", leadId: "l1" })] }).filas[0];
  assert.deepEqual([dudoso.telefono, dudoso.personaId], ["", null], "si es otro, no se queda con el teléfono ni el contacto del parecido");
  assert.equal(grupo(r, "2"), "no-esta");
  assert.equal(grupo(r, "3"), "no-esta");
});

test("un nombre de más también se pregunta (Luciano Mazzetti / Marco Luciano Mazzetti); uno distinto, no; y las cuentas del equipo no son alumnos", () => {
  assert.equal(nombreAdentro("Luciano Mazzetti", "Marco Luciano Mazzetti"), true);
  assert.equal(nombreAdentro("Juan Cruz Lanuti", "Juan Cruz Caceres"), false);
  assert.equal(nombreAdentro("Juan Cruz", "Juan Cruz Lanuti"), false, "dos nombres de pila no alcanzan");
  assert.equal(nombreAdentro("Ana", "Ana Pérez"), false);
  const r = cruce([u("1", "Luciano Mazzetti", "mlm@x.com"), u("2", "Juan Cruz Lanuti", "jcl@x.com"), u("3", "Dante Barbieri", "dante@apicanta.com"), u("4", "Nahuel", "nahu@gmail.com"), u("5", "Pedro Gómez", "pg@x.com")], {
    alumnos: [al("a1", "Marco Luciano Mazzetti", "otro@x.com"), al("a2", "Juan Cruz Caceres", "jc@x.com"), al("a3", "Pedro Gómez Ruiz", "p1@x.com"), al("a4", "Juan Pedro Gómez", "p2@x.com")],
    equipo: new Set(["nahu@gmail.com"]), clases: new Map([["jcl@x.com", { ultima: "2026-10-22", n: 18 }]]),
  });
  assert.deepEqual(["1", "2", "3", "4", "5"].map((x) => grupo(r, x)), ["parecido", "no-esta", "no-es-alumno", "no-es-alumno", "no-esta"]);
  const tocayo = cruce([u("9", "Mariano Arias", "marianito@gmail.com")], { nombresDelEquipo: ["Dante Barbieri", "Mariano Arias"] }).filas[0];
  assert.deepEqual([tocayo.grupo, tocayo.comoDelEquipo], ["no-esta", "Mariano Arias"], "con su mail personal no se sabe: se pregunta y no se suma en tanda");
  const jc = r.filas.find((f) => f.usuarioId === "2")!;
  assert.deepEqual([jc.ultimaClase, jc.clases], ["2026-10-22", 18], "dice si sigue cursando");
});

test("sólo cuentan los accesos vigentes: vencidos o revocados, afuera", () => {
  assert.equal(accesoVigente({ vence: null, estado: "active" }, AHORA), true);
  assert.equal(accesoVigente({ vence: null, estado: "" }, AHORA), true);
  assert.equal(accesoVigente({ vence: "2026-11-01T00:00:00Z", estado: "active" }, AHORA), false);
  assert.equal(accesoVigente({ vence: "2027-11-01T00:00:00Z", estado: "active" }, AHORA), true);
  assert.equal(accesoVigente({ vence: null, estado: "expired" }, AHORA), false);
  /* Los dos que devuelve Wisboo de verdad (30/11). */
  assert.equal(accesoVigente({ vence: null, estado: "with_access" }, AHORA), true);
  assert.equal(accesoVigente({ vence: null, estado: "without_access" }, AHORA), false);
  const r = cruce([u("1", "Ana Uno", "a@x.com"), u("2", "Sin Nada", "s@x.com")], {}, [acc("1", { vence: "2026-01-01T00:00:00Z" })]);
  assert.equal(r.conAcceso, 0);
  assert.equal(r.cuentas, 2);
});

test("baja o egresado que sigue entrando va aparte; la reserva y la cuenta del equipo, también", () => {
  const r = cruce([u("1", "B", "b@x.com"), u("2", "G", "g@x.com"), u("3", "R", "r@x.com"), u("4", "Equipo", "e@apicanta.com")], {
    alumnos: [al("a1", "B", "b@x.com", { situacion: "baja" }), al("a2", "G", "g@x.com", { situacion: "graduado" }), al("a3", "R", "r@x.com", { situacion: "reserva" })],
    noSonAlumnos: new Set(["4"]),
  });
  assert.deepEqual(["1", "2", "3", "4"].map((x) => grupo(r, x)), ["afuera", "afuera", "reserva", "no-es-alumno"]);
});

test("con dos fichas de la misma persona vale la que cursa hoy", () => {
  const r = cruce([u("1", "Ana Uno", "ana@x.com")], { alumnos: [al("vieja", "Ana Uno", "ana@x.com", { situacion: "baja" }), al("nueva", "Ana Uno", "ana@x.com")], usuarioDe: new Map([["1", "vieja"]]) });
  assert.equal(grupo(r, "1"), "ok");
  assert.equal(r.filas[0].alumno?.id, "nueva");
});

test("un activo sin curso en Wisboo aparece del otro lado; el teléfono dice de dónde sale", () => {
  const r = cruce([u("1", "Ana Uno", "ana@x.com"), u("2", "Nadie Más", "nadie@x.com"), u("3", "Con Lead", "lead@x.com")], {
    alumnos: [al("a1", "Ana Uno", "ana@x.com"), al("a2", "Sin Curso", "sin@x.com"), al("a3", "De Baja", "baja@x.com", { situacion: "baja" })],
    personas: [{ id: "l1", nombre: "Con Lead", email: "lead@x.com", telefono: "+54 11 1111-2222" }], compraron: new Set(["l1"]),
    telefonoDeFormulario: new Map([["nadie@x.com", "+57 300 1234567"]]),
  });
  assert.deepEqual(r.sinWisboo.map((x) => x.id), ["a2"]);
  const nadie = r.filas.find((f) => f.usuarioId === "2")!, lead = r.filas.find((f) => f.usuarioId === "3")!;
  assert.deepEqual([nadie.telefono, nadie.telefonoDe], ["+57 300 1234567", "Formulario"]);
  assert.deepEqual([lead.telefonoDe, lead.personaId, lead.compro, lead.grupo], ["La app", "l1", true, "no-esta"]);
  assert.equal(lead.leadId, "l1", "con lead, la ficha se ata a él");
  const suelto = cruce([u("7", "Sin Lead", "suelto@x.com")], { personas: [{ id: "con_1", nombre: "Sin Lead", email: "suelto@x.com", telefono: "", soloContacto: true }] }).filas[0];
  assert.deepEqual([suelto.personaId, suelto.leadId], ["con_1", null], "un contacto suelto no es un lead: la base rechazaba la ficha (30/11)");
  const csv = csvDeWisboo(r.filas.filter((f) => f.grupo === "no-esta"));
  assert.equal(csv[0].length, csv[1].length);
  assert.ok(csv.some((x) => x.includes("Compró, sin ficha de alumno")) && csv.some((x) => x.includes("No está")));
});

test("al sumarlo entra como egresado (no infla los activos), con su Follow Up, sus cursos y lo que hace falta para sacarle el acceso", () => {
  const f = cruce([u("USR-06ad8c6761f87000bf178af815382e93", "Ana Uno", "Ana@X.com", "+54 11 1111-2222")]).filas[0];
  const accesos = [acc(f.usuarioId), acc(f.usuarioId, { productoId: "bonos", producto: "Bonos" }), acc(f.usuarioId, { productoId: "viejo", vence: "2025-01-01T00:00:00Z" }), acc("otro")];
  const x = altaDesdeWisboo(f, accesos, { quien: "lili@x.com", cuando: "2026-11-30T20:00:00.000Z", etapaServicioId: "ets_nueva", paisNombre: "Argentina", ahoraMs: AHORA });
  assert.equal(x.alumno.estado, "graduado");
  assert.equal(x.alumno.email, "ana@x.com");
  assert.equal(x.alumno.inicio, "2025-03-01T00:00:00Z");
  assert.equal(x.seguimiento.followUp, FOLLOW_UP_WISBOO);
  assert.equal(situacionDelAlumno({ estado: x.alumno.estado, followUp: x.seguimiento.followUp }), "graduado", "no cuenta como activo ni como baja");
  assert.equal(situacionDelAlumno({ estado: x.alumno.estado, followUp: "Outboarding" }), "baja", "cuando Lili lo cierra, es baja y la pasada le saca el acceso");
  assert.deepEqual(x.accesos.map((y) => y.recurso), ["it", "bonos"], "sólo los vigentes y suyos");
  assert.ok(x.accesos.every((y) => y.externo.accesoId && y.externo.usuarioId === f.usuarioId && y.estado === "dado"));
  assert.equal(new Set(x.accesos.map((y) => y.id)).size, 2);
  assert.equal(idAlumnoDeWisboo(f.usuarioId), x.alumno.id, "el id sale de su cuenta: sumarlo dos veces no lo duplica");
  /* Sumado, el cruce ya no lo pide: lo reconoce por su usuario. */
  const otra = cruce([u(f.usuarioId, "Ana Uno", "cambio@x.com")], { alumnos: [al(x.alumno.id, "Ana Uno", "ana@x.com", { situacion: "graduado" })], usuarioDe: new Map([[f.usuarioId, x.alumno.id]]) });
  assert.equal(otra.porGrupo["no-esta"], 0);
  const porRevisar = (followUp: string, situacion: AlumnoDelCruce["situacion"]) => cruce([u(f.usuarioId, "Ana Uno", "ana@x.com")], { alumnos: [al(x.alumno.id, "Ana Uno", "ana@x.com", { situacion, followUp })] }).filas[0].grupo;
  assert.equal(porRevisar(FOLLOW_UP_WISBOO, "graduado"), "revisar", "queda en «Por revisar» hasta que Lili lo define");
  assert.equal(porRevisar("Outboarding", "baja"), "afuera");
  assert.equal(porRevisar("Onboarding", "activo"), "ok");
  /* La ficha usa columnas que existen. */
  const vacia = Object.keys(seguimientoVacio("a", configSeguimiento(undefined)));
  for (const k of Object.keys(x.seguimiento)) assert.ok(vacia.includes(k) || k === "id" || k === "alumnoId", `${k} es una columna de la ficha`);
});

test("programaDeCursos: el más completo manda; «Bonos» solo no dice de cuál", () => {
  assert.equal(programaDeCursos(["Bonos", "Mentoría (Hackear IT)", "Mentoría (Hackear AI)"]), "Hackear AI");
  assert.equal(programaDeCursos(["Mentoría (Principals Mastermind)", "Mentoría (Hackear AI)"]), "Principals");
  assert.equal(programaDeCursos(["Mentoría (Hackear Biz)"]), "Hackear Biz");
  assert.equal(programaDeCursos(["Bonos"]), "");
});

test("leerWisboo recorre todas las páginas aunque Wisboo devuelva menos de las pedidas, y avisa si faltó algo", async () => {
  const { leerWisboo, RITMO } = await import("@/lib/wisboo-cruce-servidor");
  RITMO.minimoMs = 0;
  const antes = { f: globalThis.fetch, k: process.env.WISBOO_API_KEY, s: process.env.WISBOO_STORE_ID };
  process.env.WISBOO_API_KEY = "x"; process.env.WISBOO_STORE_ID = "t";
  try {
    const usuarios = Array.from({ length: 123 }, (_, i) => ({ id: `U${i}`, name: "N", last_name: String(i), email: `u${i}@x.com` }));
    const accesos = Array.from({ length: 70 }, (_, i) => ({ id: `A${i}`, status: "active", created_at: "2025-01-01", user: { id: `U${i}`, email: `u${i}@x.com` }, product: { id: "p", name: "Mentoría" } }));
    accesos.push({ id: "AX", status: "active", created_at: "2025-01-01", user: { id: "UX", email: "fuera@lista.com" }, product: { id: "p", name: "Mentoría" } });
    let total = usuarios.length;
    globalThis.fetch = (async (url: unknown) => {
      const x = new URL(String(url));
      const n = Number(x.searchParams.get("page"));
      const [lista, t] = x.pathname.endsWith("/users") ? [usuarios, total] as const : [accesos, accesos.length] as const;
      return new Response(JSON.stringify({ data: lista.slice((n - 1) * 50, n * 50), metadata: { total_record_count: t } }), { status: 200 });
    }) as typeof fetch;
    const l = await leerWisboo();
    assert.equal(l.usuarios.length, 124, "los 123 y la cuenta que sólo vino en los accesos");
    assert.equal(l.accesos.length, 71);
    assert.equal(l.incompleta, undefined);
    total = 130;
    assert.match((await leerWisboo()).incompleta ?? "", /7 cuentas/);
    globalThis.fetch = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    await assert.rejects(leerWisboo(), /no acepta la clave/);
  } finally {
    globalThis.fetch = antes.f;
    for (const [k, v] of [["WISBOO_API_KEY", antes.k], ["WISBOO_STORE_ID", antes.s]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

/* Wisboo de mentira: pagina de a 10, con `orden` distinto en cada página (como el de verdad, que repite filas y saltea otras). */
const CURSO = (n: number) => ({ id: ["PRO-019fd69d87b070648850ba3e5e53e", "PRO-019fd69d6bfd7aec822705c2bb262"][n], name: ["Mentoria (Hackear IT)", "Bonos"][n] });
async function conWisboo(o: { accesos: Record<string, unknown>[]; filtra: boolean; desordena: boolean }, hacer: () => Promise<void>) {
  const antes = { f: globalThis.fetch, k: process.env.WISBOO_API_KEY, s: process.env.WISBOO_STORE_ID };
  process.env.WISBOO_API_KEY = "x"; process.env.WISBOO_STORE_ID = "t";
  (await import("@/lib/wisboo-cruce-servidor")).RITMO.minimoMs = 0;
  const usuarios = Array.from({ length: 40 }, (_, i) => ({ id: `U${i}`, name: "N", last_name: String(i), email: `u${i}@x.com` }));
  globalThis.fetch = (async (url: unknown) => {
    const x = new URL(String(url));
    const n = Number(x.searchParams.get("page"));
    let lista = (x.pathname.endsWith("/users") ? usuarios : o.accesos) as Record<string, { id?: string } & unknown>[];
    if (o.filtra && !x.pathname.endsWith("/users")) {
      const ps = x.searchParams.getAll("product_id[]"), us = x.searchParams.getAll("user_id[]");
      lista = lista.filter((a) => (!ps.length || ps.includes((a.product as { id: string }).id)) && (!us.length || us.includes((a.user as { id?: string } | null)?.id ?? "")));
    }
    /* Cada página mira la lista corrida: las últimas filas de una se repiten en la otra y otras no salen nunca. */
    const corrida = o.desordena && lista.length > 10 && n > 1 ? [...lista.slice(17), ...lista.slice(0, 17)] : lista;
    const desde = o.desordena && n > 1 ? (n - 1) * 10 - 6 : (n - 1) * 10;
    return new Response(JSON.stringify({ data: corrida.slice(desde, desde + 10), metadata: { total_record_count: lista.length } }), { status: 200 });
  }) as typeof fetch;
  try { await hacer(); } finally {
    globalThis.fetch = antes.f;
    for (const [k, v] of [["WISBOO_API_KEY", antes.k], ["WISBOO_STORE_ID", antes.s]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}
const accesosDe = (cuantos: number) => Array.from({ length: cuantos }, (_, i) => ({ id: `A${i}`, status: "with_access", created_at: "2025-01-01", user: { id: `U${i % 40}`, email: `u${i % 40}@x.com` }, product: CURSO(i < 40 ? 0 : 1) }));

test("aunque Wisboo repita filas entre páginas y saltee otras, se leen todos los accesos", async () => {
  const { leerWisboo } = await import("@/lib/wisboo-cruce-servidor");
  await conWisboo({ accesos: accesosDe(75), filtra: true, desordena: true }, async () => {
    const l = await leerWisboo();
    assert.equal(l.accesos.length, 75);
    assert.equal(l.diagnostico?.accesos.total, 75);
    assert.ok(l.diagnostico!.accesos.repetidos > 0, "la lista general traía repetidas");
    assert.doesNotMatch(l.incompleta ?? "", /accesos/);
    assert.deepEqual(l.diagnostico!.productos.filter((p) => p.total).map((p) => [p.nombre, p.total, p.leidos]), [["Mentoria (Hackear IT)", 40, 40], ["Bonos", 35, 35]]);
    /* Las cuentas no se pueden filtrar: si faltan, se dice cuántas. */
    assert.equal(l.usuarios.length, 40, "la que no vino en la lista entra por su acceso");
  });
});

test("si Wisboo repite filas y además ignora los filtros, no se da por entera: se avisa cuánto faltó", async () => {
  const { leerWisboo } = await import("@/lib/wisboo-cruce-servidor");
  await conWisboo({ accesos: accesosDe(75), filtra: false, desordena: true }, async () => {
    const l = await leerWisboo();
    assert.ok(l.accesos.length < 75);
    assert.match(l.incompleta ?? "", new RegExp(`${75 - l.accesos.length} accesos`), "antes se comparaban las filas repetidas contra el total y pasaba por completa");
  });
});

test("un acceso sin número es un acceso (30/11: 132 de Hackear IT y Bonos se descartaban, 489 en vez de 541): se lee, se cruza y se dice que se saca a mano", async () => {
  const { leerWisboo } = await import("@/lib/wisboo-cruce-servidor");
  const accesos = accesosDe(60).map((a, i) => (i % 5 === 0 ? { ...a, id: undefined as never } : a));
  await conWisboo({ accesos, filtra: true, desordena: false }, async () => {
    const l = await leerWisboo();
    assert.equal(l.accesos.length, 60);
    assert.equal(l.diagnostico!.accesos.sinId, 12);
    assert.equal(l.incompleta, undefined);
    assert.deepEqual(l.diagnostico!.productos.filter((p) => p.total).map((p) => [p.total, p.leidos]), [[40, 40], [20, 20]], "los mismos números que el panel");
    const r = cruce(l.usuarios, {}, l.accesos.map((x) => ({ ...x, vence: null })));
    const f = r.filas.find((x) => x.aMano.length)!;
    assert.ok(f, "quien sólo tiene uno sin número también aparece");
    const ficha = altaDesdeWisboo(f, l.accesos, { quien: "x", cuando: "2026-11-30T20:00:00.000Z", etapaServicioId: null, paisNombre: "", ahoraMs: AHORA });
    assert.match(ficha.seguimiento.notas, /panel de Wisboo/);
    assert.ok(ficha.accesos.every((x) => x.externo.accesoId && !String(x.externo.accesoId).startsWith("sin-id")), "no se guarda como sacable uno que no se puede sacar");
  });
});

test("una fila repetida no es otro acceso: se cuenta una vez y, comprobado persona por persona, no se dice que faltó leer", async () => {
  const { leerWisboo } = await import("@/lib/wisboo-cruce-servidor");
  const unicos = accesosDe(30);
  await conWisboo({ accesos: [...unicos, ...unicos.slice(0, 7)], filtra: true, desordena: false }, async () => {
    const l = await leerWisboo();
    assert.equal(l.accesos.length, 30);
    assert.equal(l.incompleta, undefined);
    assert.deepEqual([l.diagnostico!.accesos.filas, l.diagnostico!.accesos.repetidos, l.diagnostico!.personas?.nuevos], [37, 7, 0]);
  });
  /* Sin poder comprobarlo persona por persona, se avisa. */
  await conWisboo({ accesos: [...unicos, ...unicos.slice(0, 7)], filtra: false, desordena: false }, async () => {
    assert.match((await leerWisboo()).incompleta ?? "", /7 accesos/);
  });
});

test("un acceso sin la persona (una cuenta borrada) no es de nadie: no se cruza, pero se cuenta", async () => {
  const { leerWisboo } = await import("@/lib/wisboo-cruce-servidor");
  const accesos = accesosDe(30).map((a, i) => (i < 4 ? { ...a, user: null as never } : a));
  await conWisboo({ accesos, filtra: true, desordena: false }, async () => {
    const l = await leerWisboo();
    assert.equal(l.accesos.length, 26);
    assert.equal(l.diagnostico?.accesos.sinUsuario, 4);
    assert.equal(l.diagnostico?.accesos.leidos, 30);
    assert.equal(l.incompleta, undefined, "no faltó leer nada");
  });
});

test("cuando Wisboo dice «esperá» (429) se espera lo que pide y se sigue: no se pierde la lectura", async () => {
  const { leerWisboo } = await import("@/lib/wisboo-cruce-servidor");
  await conWisboo({ accesos: accesosDe(30), filtra: true, desordena: false }, async () => {
    const real = globalThis.fetch;
    let n = 0;
    globalThis.fetch = (async (u: unknown, o: unknown) => (++n === 2 || n === 4 ? new Response("{}", { status: 429, headers: { "retry-after": "0.05" } }) : (real as (a: unknown, b: unknown) => Promise<Response>)(u, o))) as typeof fetch;
    const l = await leerWisboo();
    assert.equal(l.accesos.length, 30);
    assert.equal(l.incompleta, undefined);
  });
});

test("la ruta pide ver Alumnos para leer y editar para escribir; lo único que escribe en Wisboo es sacar el acceso de quien está afuera; y el aviso lleva a la solapa", () => {
  const ruta = readFileSync("src/app/api/wisboo/cruce/route.ts", "utf8");
  assert.match(ruta, /GET[\s\S]*exigirArea\(peticion, \["alumnos"\], 1, \{ cerrado: true \}\)/);
  assert.match(ruta, /POST[\s\S]*exigirArea\(peticion, \["alumnos"\], 2, \{ cerrado: true \}\)/);
  const servidor = readFileSync("src/lib/wisboo-cruce-servidor.ts", "utf8");
  assert.doesNotMatch(servidor, /method:\s*"(POST|PUT|PATCH|DELETE)"/, "no le escribe nada a Wisboo por su cuenta");
  assert.match(servidor, /f\.grupo !== "afuera" && f\.grupo !== "revisar"\)\) throw/, "sólo a quien está de baja o egresado");
  assert.equal(servidor.split("quitarAccesos(").length - 1, 1, "y por el mismo camino que la ficha");
  /* Lo sacado se descuenta al cruzar: reescribir la lectura guardada pisaba una lectura nueva que estuviera en curso (30/11). */
  assert.match(servidor, /a\.estado === "quitado"/);
  assert.equal(servidor.split('from("wisboo_cruce").update(').length - 1, 1, "sólo la pasada escribe la fila (los avisados)");
  const sql = readFileSync("supabase/wisboo-cruce.sql", "utf8");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.wisboo_cruce, public\.wisboo_decisiones from public, anon, authenticated/);
  assert.equal(dondeEs({ persona: null, tipo: "wisboo" }), "Alumnos · Wisboo");
  assert.match(readFileSync("src/components/avisos/Campanita.tsx", "utf8"), /a\.tipo === "wisboo"/);
  assert.ok(JSON.parse(readFileSync("vercel.json", "utf8")).crons.some((c: { path: string }) => c.path === "/api/cron/wisboo"));
});
