import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { avisoDeLaReservaIncobrable, avisoParaQuienLoDioPorIncobrable, MOTIVO_RESERVA_INCOBRABLE } from "@/lib/contratos-de-baja";
import { anularPorIncobrable, pasarIncobrables } from "@/lib/contratos-incobrable-servidor";
import { ErrorPandadoc } from "@/lib/pandadoc-servidor";

/* Liliana, 11/12: «Si cuando sea incobrable lo anulamos». Una reserva con lo que faltaba dado por incobrable no va a firmar ni a pagar: su
   contrato mandado se anula en PandaDoc y Servicio recibe el aviso. Nombres y montos inventados (el repositorio es público). */

const leer = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

type Fila = Record<string, unknown>;
const valor = (f: Fila, c: string): unknown => {
  const [col, sub] = c.split("->>");
  const v = f[col.replace(/"/g, "")];
  return sub ? (v as Fila | null | undefined)?.[sub] : v;
};

function base(tablas: Record<string, Fila[]>) {
  const escritos: { tabla: string; op: string; filas: unknown }[] = [];
  return {
    escritos, tablas,
    from(tabla: string) {
      let filas = [...(tablas[tabla] ?? [])];
      let cambios: Fila | null = null;
      const aplicar = () => {
        if (!cambios) return;
        for (const f of filas) Object.assign(f, cambios);
        escritos.push({ tabla, op: "update", filas: cambios });
        cambios = null;
      };
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { filas = filas.filter((f) => valor(f, c) === v); return q; },
        neq: (c: string, v: unknown) => { filas = filas.filter((f) => valor(f, c) !== v); return q; },
        in: (c: string, v: unknown[]) => { filas = filas.filter((f) => v.includes(valor(f, c))); return q; },
        is: (c: string, v: unknown) => { filas = filas.filter((f) => (valor(f, c) ?? null) === v); return q; },
        gte: (c: string, v: string) => { filas = filas.filter((f) => typeof valor(f, c) === "string" && (valor(f, c) as string) >= v); return q; },
        or: (expr: string) => {
          const partes = expr.split(",").map((p) => p.match(/^(\w+)\.eq\.(.+)$/));
          if (partes.every(Boolean)) filas = filas.filter((f) => partes.some((m) => String(f[m![1]]) === m![2]));
          return q;
        },
        limit: () => q,
        order: () => q,
        maybeSingle: () => { aplicar(); return Promise.resolve({ data: filas[0] ?? null, error: null }); },
        update: (c: Fila) => { cambios = c; return q; },
        insert: (f: Fila | Fila[]) => {
          const lista = Array.isArray(f) ? f : [f];
          tablas[tabla] = [...(tablas[tabla] ?? []), ...lista];
          escritos.push({ tabla, op: "insert", filas: f });
          return Promise.resolve({ error: null });
        },
        upsert: (f: Fila[]) => {
          const nuevas = f.filter((x) => !(tablas[tabla] ?? []).some((y) => y.id === x.id));
          tablas[tabla] = [...(tablas[tabla] ?? []), ...nuevas];
          escritos.push({ tabla, op: "upsert", filas: nuevas });
          return Promise.resolve({ error: null });
        },
        then: (ok: (r: unknown) => unknown, mal?: (e: unknown) => unknown) => { aplicar(); return Promise.resolve({ data: filas, error: null }).then(ok, mal); },
      };
      return q;
    },
  };
}

/* El anular de verdad le habla a PandaDoc: acá se anota y se deja la fila como la dejaría. */
const anularDeMentira = (llamados: string[], falla?: (id: string) => Error | null) => (async (db: ReturnType<typeof base>, c: Fila, motivo: string, quien: string) => {
  const error = falla?.(String(c.id));
  if (error) throw error;
  llamados.push(`${c.id}:${motivo}:${quien}`);
  const fila = db.tablas.contratos.find((x) => x.id === c.id)!;
  fila.estado = "anulado";
}) as never;


const contrato = (id: string, c: Fila = {}): Fila => ({
  id, ventaId: "v_nora", leadId: "lead_nora", alumnoId: "alu_nora", programa: "hackear-ai", plantillaNombre: "Contrato de Mentoría - Hackear AI",
  estado: "visto", modo: "produccion", documentoId: `doc_${id}`, creadoEn: "2026-12-01T14:00:00.000Z", destinatario: { nombre: "Nora Prueba", email: "n@x.com" }, datos: {}, ...c,
});
const cuota = (id: string, c: Fila): Fila => ({ id, ventaId: "v_nora", ...c });
const INCOBRABLE = { estado: "cancelada", esReserva: false, monto: 450, notas: "Incobrable: dejó de responder" };

function baseDelCaso(t: Partial<Record<string, Fila[]>> = {}) {
  return base({
    ventas: [{ id: "v_nora", estado: "activa", contactoId: "lead_nora", contactoNombre: "Nora Prueba", extra: {} }],
    alumnos: [{ id: "alu_nora", nombre: "Nora Prueba", ventaId: "v_nora", leadId: "lead_nora", estado: "activo" }],
    cuotas: [cuota("c0", { estado: "pagada", esReserva: true, monto: 50 }), cuota("c1", INCOBRABLE)],
    contratos: [contrato("ctr_1")],
    ajustes: [{}],
    equipo: [{ email: " Liliana@Apicanta.com ", activo: true, puesto: "Customer Success" }],
    contrato_eventos: [], avisos: [], actividad: [],
    ...t,
  });
}

test("reserva dada por incobrable con el contrato abierto: se anula, Lili recibe el aviso y queda en la historia", async () => {
  const db = baseDelCaso();
  const llamados: string[] = [];
  const r = (await anularPorIncobrable(db as never, "v_nora", { quien: "closer@apicanta.com", anularFn: anularDeMentira(llamados) }))!;
  assert.deepEqual(llamados, [`ctr_1:${MOTIVO_RESERVA_INCOBRABLE}:closer@apicanta.com`]);
  assert.deepEqual(r.anulados, ["ctr_1"]);
  assert.equal(r.avisado, true);
  assert.deepEqual(r.aviso, { texto: "Por incobrable: anulamos su contrato sin firmar. Le avisamos a Servicio.", error: false });
  assert.equal(db.tablas.avisos.length, 1);
  assert.equal(db.tablas.avisos[0].para, "liliana@apicanta.com");
  assert.equal(db.tablas.avisos[0].titulo, "Se dio por incobrable la reserva de Nora Prueba");
  assert.equal(db.tablas.avisos[0].cuerpo, "Anulamos su contrato de Hackear AI, que no había firmado: ya no lo puede firmar.");
  assert.equal(db.tablas.avisos[0].contactoId, "lead_nora", "abre su ficha");
  assert.equal(db.tablas.actividad.length, 1);
  assert.match(String(db.tablas.actividad[0].detalle), /^Se dio por incobrable lo que faltaba de la reserva: se anuló su contrato sin firmar \(Hackear AI\)\.$/);

  /* La pasada de cada hora: ya no hay nada abierto, nada se repite. */
  const otra: string[] = [];
  const p = await pasarIncobrables(db as never, { anularFn: anularDeMentira(otra) });
  assert.deepEqual(otra, []);
  assert.deepEqual(p.hechas, []);
  assert.equal(db.tablas.avisos.length, 1);
});

test("no toca lo que no es una reserva dada por incobrable", async () => {
  const llamados: string[] = [];
  const hacer = async (t: Partial<Record<string, Fila[]>>) => anularPorIncobrable(baseDelCaso(t) as never, "v_nora", { quien: "x", anularFn: anularDeMentira(llamados) });
  /* Con una cuota todavía por cobrar sigue en juego. */
  assert.equal(await hacer({ cuotas: [cuota("c0", { estado: "pagada", esReserva: true, monto: 50 }), cuota("c1", INCOBRABLE), cuota("c2", { estado: "pendiente", esReserva: false, monto: 100 })] }), null);
  /* Ya pagó algo del programa: cursa, una cuota incobrable no lo cierra. */
  assert.equal(await hacer({ cuotas: [cuota("c0", { estado: "pagada", esReserva: true, monto: 50 }), cuota("c1", { estado: "pagada", esReserva: false, monto: 300 }), cuota("c2", INCOBRABLE)] }), null);
  /* Cancelada sin la marca de incobrable (otra cosa). */
  assert.equal(await hacer({ cuotas: [cuota("c0", { estado: "pagada", esReserva: true, monto: 50 }), cuota("c1", { estado: "cancelada", esReserva: false, monto: 450, notas: "Se cambió el plan" })] }), null);
  /* Venta de baja: la resuelve la baja. */
  assert.equal(await hacer({ ventas: [{ id: "v_nora", estado: "reembolsada", contactoId: "lead_nora", contactoNombre: "Nora Prueba", extra: {} }] }), null);
  assert.deepEqual(llamados, []);
});

test("sólo anula lo que se puede firmar y es de ESA venta: el firmado, el anulado y el suelto de otra compra quedan", async () => {
  const db = baseDelCaso({ contratos: [
    contrato("ctr_firmado", { estado: "firmado" }), contrato("ctr_anulado", { estado: "anulado" }),
    contrato("ctr_suelto", { ventaId: null }), contrato("ctr_otra_venta", { ventaId: "v_otra" }), contrato("ctr_abierto", { estado: "enviado" }),
  ] });
  const llamados: string[] = [];
  const r = (await anularPorIncobrable(db as never, "v_nora", { quien: "x", anularFn: anularDeMentira(llamados) }))!;
  assert.deepEqual(r.anulados, ["ctr_abierto"]);
  assert.equal(db.tablas.contratos.find((c) => c.id === "ctr_suelto")!.estado, "visto");
  assert.equal(db.tablas.contratos.find((c) => c.id === "ctr_firmado")!.estado, "firmado");
});

test("sin contrato abierto no hay aviso ni historia (no se molesta a Servicio)", async () => {
  const db = baseDelCaso({ contratos: [] });
  const r = (await anularPorIncobrable(db as never, "v_nora", { quien: "x", anularFn: anularDeMentira([]) }))!;
  assert.deepEqual([r.anulados, r.noAnulados, r.avisado, r.aviso], [[], [], false, null]);
  assert.equal(db.tablas.avisos.length + db.tablas.actividad.length, 0);
});

test("si PandaDoc no deja anular, queda dicho a mano y la app no finge que anuló", async () => {
  const db = baseDelCaso();
  const r = (await anularPorIncobrable(db as never, "v_nora", { quien: "x", anularFn: anularDeMentira([], () => new Error("PandaDoc caído")) }))!;
  assert.deepEqual(r.anulados, []);
  assert.equal(r.noAnulados.length, 1);
  assert.equal(db.tablas.contratos[0].estado, "visto");
  assert.equal(db.tablas.avisos[0].cuerpo, "No pudimos anular en PandaDoc su contrato de Hackear AI: anulalo a mano desde su ficha → Contrato.");
  assert.deepEqual(r.aviso, { texto: "Por incobrable: no pudimos anular un contrato solo. Le avisamos a Servicio qué falta.", error: true });
  /* Si PandaDoc ya no lo tenía (404), alcanza con anularlo en la app. */
  const db2 = baseDelCaso();
  const r2 = (await anularPorIncobrable(db2 as never, "v_nora", { quien: "x", anularFn: anularDeMentira([], () => new ErrorPandadoc(404, "no existe") as never) }))!;
  assert.deepEqual(r2.anulados, ["ctr_1"]);
  assert.equal(db2.tablas.contratos[0].estado, "anulado");
});

test("la pasada de cada hora anula lo que el pedido de la pantalla no alcanzó", async () => {
  const db = baseDelCaso();
  const llamados: string[] = [];
  const p = await pasarIncobrables(db as never, { anularFn: anularDeMentira(llamados) });
  assert.equal(p.revisadas, 1);
  assert.deepEqual(llamados, [`ctr_1:${MOTIVO_RESERVA_INCOBRABLE}:pasada de cada hora`]);
});

test("los textos para Servicio y para quien lo dio por incobrable", () => {
  assert.equal(avisoDeLaReservaIncobrable({ nombre: "X", anulados: [], noAnulados: [] }), null);
  assert.equal(avisoDeLaReservaIncobrable({ nombre: "X", anulados: ["Hackear AI", "Downsell"], noAnulados: [] })!.cuerpo, "Anulamos su contrato de Hackear AI y Downsell, que no había firmado: ya no lo puede firmar.");
  assert.equal(avisoParaQuienLoDioPorIncobrable({ anulados: 0, noAnulados: 0, avisado: true }), null);
  assert.equal(avisoParaQuienLoDioPorIncobrable({ anulados: 2, noAnulados: 0, avisado: true })!.texto, "Por incobrable: anulamos sus 2 contratos sin firmar. Le avisamos a Servicio.");
});

test("cableado: la pantalla pide la anulación sólo si la reserva queda cerrada, la ruta exige Ventas o Finanzas y la pasada de cada hora la corre", () => {
  const store = leer("src/lib/store.ts");
  assert.match(store, /if \(reservaCerradaPorIncobrable\(cuotas\.filter\(\(x\) => x\.ventaId === c\.ventaId\)\)\) pedirSalidaPorBaja\(c\.ventaId, "\/api\/contratos\/incobrable"\)/);
  assert.match(leer("src/app/api/contratos/incobrable/route.ts"), /exigirArea\(peticion, \["ventas", "finanzas"\], 2, \{ cerrado: true \}\)/);
  assert.match(leer("src/app/api/cron/contratos/route.ts"), /pasarIncobrables\(db\)/);
});
