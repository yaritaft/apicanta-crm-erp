/* Estrés del almacén, frente 5: la cola de escritura hacia la nube.

   Contra la nube falsa (con las reglas del SQL) se prueba lo que promete src/lib/store.ts:
   - el orden (primero entró, primero sale) y que, editada dos veces la misma fila, queda la última;
   - una operación en vuelo cuenta como pendiente (escrituraPendiente: lo que avisa Realtime de esa
     fila es más viejo y no se aplica);
   - lo que se puede arreglar solo (columna que falta, tabla opcional que falta) no traba nada;
   - lo que no se va a poder nunca por permisos (42501) o por una clave que otra cosa usa (23503) se
     descarta y se avisa;
   - una falla pasajera se reintenta en el cambio siguiente, sin perder ni reordenar nada;
   - los lotes (500 filas por upsert, 100 ids por UPDATE).
   - un valor que la base rechaza para siempre (23xxx/22xxx) se descarta, queda anotado y se avisa: no traba la cola (03/12). */
import test from "node:test";
import assert from "node:assert/strict";
import { BaseFalsa, esperarCola, instalar, respirar } from "./_nube";
import { conDemo, estadoDe, recargado, yEsperar } from "./_escenas";
import { storeNuevo } from "./_fresco";
import { TIPOS_POR_DEFECTO, type MiAcceso } from "@/lib/permisos";
import type { E } from "./_acciones";
import { rechazoDe } from "@/lib/rechazos";

const base = new BaseFalsa();
instalar(base);

const acceso = (tipo: string): MiAcceso => {
  const t = TIPOS_POR_DEFECTO.find((x) => x.id === tipo)!;
  return { tipo: t.id, nombre: t.nombre, areas: t.areas, soloLoSuyo: t.soloLoSuyo };
};

/* Un lead que ya está en la base viaja sólo con lo que cambió (update); si la pestaña todavía no lo conoce, entero (upsert). */
const notasQueSalieron = () => base.peticiones(undefined, "leads")
  .filter((p) => (p.tipo === "upsert" || p.tipo === "update") && /^2/.test(p.codigo ?? "")).map((p) => (p.filas?.[0] ?? p.cambios!).notas);

test("dos ediciones seguidas de la misma fila: queda la última y salen en orden", async () => {
  const S = await conDemo(base);
  const lead = estadoDe(S).leads[0];
  base.log = [];
  S.acciones.actualizar("leads", lead.id, { notas: "primera" } as never, lead.nombre);
  S.acciones.actualizar("leads", lead.id, { notas: "segunda" } as never, lead.nombre);
  S.acciones.actualizar("leads", lead.id, { notas: "tercera" } as never, lead.nombre);
  await esperarCola(S.estadoSync);
  const escrituras = notasQueSalieron();
  assert.deepEqual(escrituras, ["primera", "segunda", "tercera"], "el orden de salida es el de entrada");
  assert.equal(base.tabla("leads").get(lead.id)!.notas, "tercera");
  assert.equal((await recargado()).leads.find((l: E) => l.id === lead.id).notas, "tercera");
});

test("una operación en vuelo cuenta como pendiente, y deja de serlo cuando la base la recibió", async () => {
  const S = await conDemo(base);
  const lead = estadoDe(S).leads[1];
  let soltar!: () => void;
  base.compuerta = new Promise<void>((r) => { soltar = r; });
  S.acciones.actualizar("leads", lead.id, { notas: "en vuelo" } as never, lead.nombre);
  await respirar();
  assert.equal(S.estadoSync(), "guardando");
  assert.ok(S.escrituraPendiente("leads", lead.id), "mientras se escribe, lo que avise Realtime de esa fila no se aplica");
  assert.ok(S.escrituraPendiente("actividad", estadoDe(S).actividad[0].id));
  assert.ok(!S.escrituraPendiente("leads", "otro"), "otra fila no está pendiente");
  /* Una segunda edición mientras la primera viaja. */
  S.acciones.actualizar("leads", lead.id, { notas: "segunda" } as never, lead.nombre);
  base.compuerta = null;
  soltar();
  await esperarCola(S.estadoSync);
  assert.ok(!S.escrituraPendiente("leads", lead.id));
  assert.equal(base.tabla("leads").get(lead.id)!.notas, "segunda");
});

test("una columna que la base todavía no tiene se saca y se reintenta: el resto del dato entra y la cola sigue", async () => {
  const S = await conDemo(base);
  const venta = estadoDe(S).ventas[2];
  const avisos: string[] = [];
  const warn = console.warn;
  console.warn = (...x: unknown[]) => { avisos.push(x.join(" ")); };
  try {
    base.columnasFaltantes.set("ventas", new Set(["sesionId"]));
    await yEsperar(S, () => S.acciones.actualizar("ventas", venta.id, { sesionId: "ses_x", notas: "llega igual" } as never, venta.contactoNombre));
    assert.equal(S.estadoSync(), "listo", S.errorSync());
    const fila = base.tabla("ventas").get(venta.id)!;
    assert.equal(fila.notas, "llega igual");
    assert.ok(!("sesionId" in fila) || fila.sesionId === undefined, "la columna que no existe no se guardó");
    assert.ok(avisos.some((a) => /«sesionId» no existe en ventas/.test(a)), "avisa por consola");
    /* y lo que viene después sigue andando */
    await yEsperar(S, () => S.acciones.actualizar("ventas", venta.id, { notas: "otra" } as never, venta.contactoNombre));
    assert.equal(base.tabla("ventas").get(venta.id)!.notas, "otra");
  } finally { console.warn = warn; }
});

test("un UPDATE parcial al que se le va la única columna no se manda vacío ni traba", async () => {
  const S = await conDemo(base);
  const ses = estadoDe(S).sesiones.find((s: E) => s.estado === "hecha");
  const warn = console.warn;
  console.warn = () => {};
  try {
    base.columnasFaltantes.set("sesiones", new Set(["estadoLlamadaEn", "estadoLlamada"]));
    await yEsperar(S, () => S.acciones.editarLlamadas([{ id: ses.id, cambios: { estadoLlamada: "Compra Full" }, detalle: "x" }]));
    assert.equal(S.estadoSync(), "listo", S.errorSync());
  } finally { console.warn = warn; }
});

test("una tabla opcional que no existe: se descarta la escritura, queda marcada como sin crear y no traba lo demás", async () => {
  const S = await conDemo(base);
  base.existentes = new Set(base.tablas.keys());
  base.existentes.delete("devoluciones");
  const venta = estadoDe(S).ventas.find((v: E) => v.estado === "activa");
  await yEsperar(S, () => { S.acciones.registrarDevolucion({ ventaId: venta.id, monto: 10, fecha: "2026-10-05T12:00:00.000Z" } as never); });
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  assert.ok(S.tablaSinCrear("devoluciones"));
  assert.ok(!S.tablaSinCrear("ventas"));
  assert.equal(estadoDe(S).devoluciones.length, 1, "en memoria está");
  await yEsperar(S, () => S.acciones.actualizar("ventas", venta.id, { notas: "sigue" } as never, venta.contactoNombre));
  assert.equal(base.tabla("ventas").get(venta.id)!.notas, "sigue");
  base.existentes = null;
});

test("una tabla obligatoria que falta es un error de verdad (no se descarta)", async () => {
  const S = await conDemo(base);
  base.existentes = new Set([...base.tablas.keys()].filter((t) => t !== "metas"));
  S.acciones.crear("metas", { nombre: "m", metrica: "ingresos", objetivo: 1, unidad: "cantidad", periodo: "2026-10", creadoEn: "2026-10-01" } as never, "m");
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "error");
  assert.match(S.errorSync(), /metas/);
  base.existentes = null;
});

test("sin permiso en la base (42501): se descarta, se avisa y lo que viene atrás se escribe", async () => {
  const S = await conDemo(base);
  const negadas: string[] = [];
  const baja = S.alNegarseEscritura((t) => negadas.push(t));
  base.puedeEscribir = (tabla) => tabla !== "ventas";
  const venta = estadoDe(S).ventas[0], lead = estadoDe(S).leads[0];
  S.acciones.actualizar("ventas", venta.id, { notas: "no pasa" } as never, "v");
  S.acciones.actualizar("leads", lead.id, { notas: "pasa" } as never, "l");
  await esperarCola(S.estadoSync);
  baja();
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  assert.deepEqual(negadas, ["ventas"]);
  assert.equal(base.tabla("leads").get(lead.id)!.notas, "pasa");
  base.puedeEscribir = null;
});

/* 17/11: Mariano cargó la venta de un lead que era de Dante. El candado de closers la rechazó, la app igual dijo «la venta quedó
   registrada» y el contrato falló con «No encuentro esa venta». Ahora queda anotado qué fila no entró y por qué (lib/rechazos.ts):
   el asistente de ventas lo lee antes de decir nada y antes de pedir el contrato. */
test("una venta que la base rechaza queda anotada con el motivo del candado, y deja de estarlo si después entra", async () => {
  const S = await conDemo(base);
  const motivo = "Tu tipo de cuenta no puede atar una venta a la llamada de otro.";
  const avisos: (string | undefined)[] = [];
  const baja = S.alNegarseEscritura((_t, m) => avisos.push(m));
  base.falla = (pet) => (pet.tipo === "upsert" && ["ventas", "cuotas", "pagos"].includes(pet.tabla)
    ? { status: 403, body: { code: "42501", message: pet.tabla === "ventas" ? motivo : `new row violates row-level security policy for table "${pet.tabla}"` } } : null);
  const e0 = estadoDe(S);
  const modelo = e0.ventas[0];
  const venta = { ...modelo, id: "ven_rechazada", sesionId: undefined, creadoEn: "2026-11-17T10:00:00.000Z" };
  const cuota = { id: "cuo_rechazada", ventaId: venta.id, numero: 1, monto: 100, vence: "2026-11-17", estado: "pendiente" };
  S.acciones.registrarVenta({ venta, cuotas: [cuota], cobros: [] } as never);
  const lead = e0.leads[0];
  S.acciones.actualizar("leads", lead.id, { notas: "esto sí pasa" } as never, "l");
  assert.equal(await S.esperarGuardado(5000), true, "la cola se vacía: nada queda trabado");
  baja();
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  assert.equal(rechazoDe("ventas", venta.id), motivo, "queda anotado el motivo, tal cual lo dijo la base");
  assert.ok(rechazoDe("cuotas", cuota.id), "y la cuota que no entró, con un motivo genérico");
  assert.equal(avisos[0], motivo, "el aviso de la app dice el motivo del candado, no uno genérico");
  assert.ok(!base.tabla("ventas").has(venta.id), "la venta no está en la base");
  assert.equal(base.tabla("leads").get(lead.id)!.notas, "esto sí pasa", "lo que venía atrás se guardó");
  assert.equal(rechazoDe("ventas", "ven_que_nadie_rechazo"), null, "una venta que nadie rechazó no figura");
  /* La misma venta, cuando la base la acepta: deja de estar rechazada. */
  base.falla = null;
  S.acciones.registrarVenta({ venta, cuotas: [cuota], cobros: [] } as never);
  assert.equal(await S.esperarGuardado(5000), true);
  assert.ok(base.tabla("ventas").has(venta.id));
  assert.equal(rechazoDe("ventas", venta.id), null);
});

test("con un tipo de cuenta que no edita la tabla, la cola ni lo intenta (no manda a la base lo que va a rechazar)", async () => {
  const S = await conDemo(base);
  S.fijarAcceso(acceso("setter"));
  const negadas: string[] = [];
  const baja = S.alNegarseEscritura((t) => negadas.push(t));
  base.log = [];
  const venta = estadoDe(S).ventas[0];
  S.acciones.actualizar("ventas", venta.id, { notas: "setter no edita ventas" } as never, "v");
  await respirar();
  baja();
  S.fijarAcceso(null);
  assert.ok(negadas.includes("ventas"));
  assert.equal(base.peticiones("upsert", "ventas").length, 0);
});

test("borrar algo que otra cosa todavía usa (23503): se descarta con aviso y no traba", async () => {
  const S = await conDemo(base);
  const mensajes: (string | undefined)[] = [];
  const baja = S.alNegarseEscritura((_t, m) => mensajes.push(m));
  /* un lead con ventas: ventas.contactoId → leads.id */
  const e = estadoDe(S);
  const lead = e.leads.find((l: E) => e.ventas.some((v: E) => v.contactoId === l.id));
  assert.ok(lead, "la demo tiene un lead con ventas");
  S.acciones.eliminar("leads", lead.id, lead.nombre);
  S.acciones.actualizar("metas", e.metas[0].id, { nombre: "después" } as never, "m");
  await esperarCola(S.estadoSync);
  baja();
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  assert.ok(base.tabla("leads").has(lead.id), "la base conserva lo que otra cosa usa");
  assert.match(String(mensajes[0]), /todavía lo usa otra cosa/);
  assert.equal(base.tabla("metas").get(e.metas[0].id)!.nombre, "después");
});

test("una falla pasajera (la base devuelve 503) se reintenta en el cambio siguiente: no se pierde nada y el orden se respeta", async () => {
  const S = await conDemo(base);
  const [l1, l2] = estadoDe(S).leads;
  let fallas = 2;
  base.falla = (p) => (p.tipo === "upsert" && p.tabla === "leads" && fallas-- > 0 ? { status: 503, body: { code: "XX000", message: "se cayó" } } : null);
  base.log = [];
  S.acciones.actualizar("leads", l1.id, { notas: "uno" } as never, "l1");
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "error");
  assert.match(S.errorSync(), /se cayó/);
  assert.notEqual(base.tabla("leads").get(l1.id)!.notas, "uno", "todavía no llegó");
  S.acciones.actualizar("leads", l2.id, { notas: "dos" } as never, "l2");
  await esperarCola(S.estadoSync);
  /* la segunda falla también (fallas = 2 → una por intento); el tercer cambio ya pasa */
  S.acciones.actualizar("leads", l2.id, { notas: "tres" } as never, "l2");
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  assert.equal(base.tabla("leads").get(l1.id)!.notas, "uno");
  assert.equal(base.tabla("leads").get(l2.id)!.notas, "tres");
  const orden = notasQueSalieron();
  assert.deepEqual(orden, ["uno", "dos", "tres"], "salen en el orden en que se cargaron");
});

test("sin red (fetch rechaza) tampoco se pierde lo pendiente: al volver, se escribe", async () => {
  const S = await conDemo(base);
  const m = estadoDe(S).metas[0];
  base.falla = () => ({ status: 0 });
  S.acciones.actualizar("metas", m.id, { objetivo: 777 } as never, "m");
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "error");
  base.falla = null;
  S.acciones.actualizar("metas", m.id, { nombre: "volvió" } as never, "m");
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  const fila = base.tabla("metas").get(m.id)!;
  assert.equal(fila.objetivo, 777);
  assert.equal(fila.nombre, "volvió");
});

test("los lotes: 500 filas por upsert y 100 ids por UPDATE", async () => {
  const S = await conDemo(base);
  base.log = [];
  const etapaId = estadoDe(S).etapas[0].id;
  const filas = Array.from({ length: 1234 }, (_x, i) => ({
    nombre: `Persona ${i}`, email: `p${i}@ejemplo.test`, fuente: "CSV", etapaId, monto: 0, moneda: "USD",
    responsable: "Yari Taft", etiquetas: [], creadoEn: "2026-10-01T00:00:00.000Z", actualizadoEn: "2026-10-01T00:00:00.000Z", extra: {},
  }));
  await yEsperar(S, () => { S.acciones.importarLeads(filas as never); });
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  const tam = (t: string) => base.peticiones("upsert", t).map((p) => p.filas!.length);
  assert.deepEqual(tam("leads"), [500, 500, 234]);
  assert.deepEqual(tam("contactos"), [500, 500, 234]);
  const antes = base.tabla("leads").size;
  assert.ok(antes >= 1234);

  base.log = [];
  const ids = estadoDe(S).sesiones.slice(0, 250).map((s: E) => s.id);
  await yEsperar(S, () => S.acciones.reasignarCuotas(estadoDe(S).cuotas.slice(0, 250).map((c: E) => c.id), null, "x"));
  const tamU = base.peticiones("update", "cuotas").map((p) => p.ids!.length);
  assert.deepEqual(tamU, [100, 100, 50]);
  void ids;
});

test("un id con coma o paréntesis viaja bien en el UPDATE y en el DELETE (se comilla)", async () => {
  const S = await conDemo(base);
  const id = "met_a,b(c)d";
  S.acciones.crear("metas", { id, nombre: "raro", metrica: "ingresos", objetivo: 1, unidad: "cantidad", periodo: "2026-10", creadoEn: "2026-10-01" } as never, "raro");
  await esperarCola(S.estadoSync);
  assert.ok(base.tabla("metas").has(id));
  S.acciones.actualizarParcial("sesiones", estadoDe(S).sesiones[0].id, { notas: "x" } as never, "x");
  S.acciones.eliminar("metas", id, "raro");
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  assert.ok(!base.tabla("metas").has(id), "se borró la fila con el id raro");
});

/* ---------- Lo que falla ---------- */

/* Arreglado el 03/12 (la venta de Benjamin Castro que la base rechazó y trabó todo lo que Aldana cargó después). */
test("un valor que la base rechaza para siempre (23xxx/22xxx) no tiene que trabar lo que se cargue después", async () => {
  /* Era así: drenar() sólo descartaba 42501, 23503-en-delete, tabla opcional que falta y columna que falta. Cualquier otro error de la
     base (NOT NULL, CHECK, tipo inválido, clave duplicada) hace `throw`: la operación queda al frente de la cola y se reintenta
     en cada cambio, así que NADA de lo que viene atrás se guarda; y al recargar se pierde todo lo pendiente.
     Caso real: «Años de experiencia» del asistente de Lead (components/leads/AsistenteLead.tsx) es un <input type="number">
     que pasa por Number(): «2.5» llega como 2.5 a leads.aniosExperiencia y contactos.aniosExperiencia, que son INTEGER. */
  const S = await conDemo(base);
  const e0 = estadoDe(S);
  S.acciones.altaDeLead({
    nombre: "Con experiencia decimal", email: "decimal@ejemplo.test", fuente: "Webinar", etapaId: e0.etapas[0].id, monto: 0, moneda: "USD",
    responsable: "Yari Taft", aniosExperiencia: 2.5, etiquetas: [], creadoEn: "2026-10-07T12:00:00.000Z", actualizadoEn: "2026-10-07T12:00:00.000Z", extra: {},
  } as never, "Lead decimal");
  await esperarCola(S.estadoSync);
  /* Lo siguiente, que no tiene nada que ver, tiene que guardarse. */
  const m = e0.metas[0];
  await yEsperar(S, () => S.acciones.actualizar("metas", m.id, { nombre: "no tiene nada que ver" } as never, "m"));
  assert.equal(base.tabla("metas").get(m.id)!.nombre, "no tiene nada que ver", `la cola quedó trabada: ${S.errorSync()}`);
});

/* 03/12: Aldana y Manuel cargaron dos veces la venta de Benjamin Castro desde su ficha y no quedó ninguna. Era un alumno viejo del
   Airtable sin oportunidad: la ficha se abre con el id del ALUMNO, la venta salía con ese contactoId y la base (FK a leads) la
   rechazaba con 23503; la cola se trababa ahí y la pantalla decía «Venta registrada». */
test("la venta cargada desde la ficha de un alumno sin lead llega a la base: se le arma su lead y el alumno queda atado a él", async () => {
  const S = await conDemo(base);
  const e0 = estadoDe(S);
  const alumno = { ...e0.alumnos[0], id: "alu_cs_viejo", leadId: undefined, ventaId: undefined, email: "viejo-sin-lead@ejemplo.test", nombre: "Alumno Viejo", estado: "baja" };
  base.tabla("alumnos").set(alumno.id, { ...alumno, leadId: null } as never);
  S.acciones.importar(JSON.stringify({ ...e0, alumnos: [alumno, ...e0.alumnos] }));
  await esperarCola(S.estadoSync);
  const venta = { ...e0.ventas[0], id: "ven_del_alumno_viejo", contactoId: alumno.id, contactoNombre: alumno.nombre, sesionId: undefined, creadoEn: "2026-12-03T23:00:00.000Z" };
  S.acciones.registrarVenta({ venta, cuotas: [{ id: "cuo_del_alumno_viejo", ventaId: venta.id, numero: 1, monto: 100, vence: "2026-12-03", estado: "pendiente" }], cobros: [] } as never);
  assert.equal(await S.esperarGuardado(5000), true, "nada queda trabado");
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  const enLaBase = base.tabla("ventas").get(venta.id);
  assert.ok(enLaBase, "la venta está en la base");
  assert.ok(base.tabla("leads").has(String(enLaBase!.contactoId)), "apunta a un lead que existe");
  assert.notEqual(enLaBase!.contactoId, alumno.id);
  assert.equal(base.tabla("alumnos").get(alumno.id)!.leadId, enLaBase!.contactoId, "el alumno quedó atado a ese lead (no nace otro alumno)");
  assert.equal(rechazoDe("ventas", venta.id), null);
  assert.equal(estadoDe(S).alumnos.filter((a) => a.nombre === alumno.nombre).length, 1, "un solo alumno");
});

test("una venta que apunta a una ficha que no existe (23503) se descarta, queda anotada y lo que viene atrás se guarda", async () => {
  const S = await conDemo(base);
  const e0 = estadoDe(S);
  const avisos: { m?: string; porDato?: boolean }[] = [];
  const baja = S.alNegarseEscritura((_t, m, porDato) => avisos.push({ m, porDato }));
  /* Se saltea leadParaVenta (otra pantalla, una versión vieja): la fila llega tal cual a la base. */
  S.acciones.crear("ventas", { ...e0.ventas[0], id: "ven_a_nadie", contactoId: "xx_que_no_existe", sesionId: undefined } as never, "x");
  const lead = e0.leads[0];
  S.acciones.actualizar("leads", lead.id, { notas: "esto sí pasa (23503)" } as never, "l");
  assert.equal(await S.esperarGuardado(5000), true, "la cola se vacía");
  baja();
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  assert.match(rechazoDe("ventas", "ven_a_nadie") ?? "", /ficha que no existe/);
  assert.ok(avisos.some((a) => a.porDato && /No se guardó/.test(a.m ?? "")), "avisa que no se guardó, sin «Pedir permiso»");
  assert.equal(base.tabla("leads").get(lead.id)!.notas, "esto sí pasa (23503)");
});

test("el estado de error se limpia solo cuando la cola se vacía (no queda un cartel viejo)", async () => {
  const S = await conDemo(base);
  base.falla = () => ({ status: 503, body: { code: "XX000", message: "boom" } });
  S.acciones.actualizar("metas", estadoDe(S).metas[0].id, { nombre: "x" } as never, "m");
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "error");
  base.falla = null;
  S.acciones.ajustesSilencioso({ tourVisto: true } as never);
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "listo");
  assert.equal(S.errorSync(), "");
  void storeNuevo;
});
