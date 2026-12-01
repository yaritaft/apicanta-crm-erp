import test from "node:test";
import assert from "node:assert/strict";
import { contratosParaLaVenta, frenoDelContrato, programaSirveParaLaVenta, ventaDeSoloReserva } from "@/lib/contrato-de-la-venta";
import { accionesDe, quePasoConElContrato, quedoSinEfecto, rotuloDeContrato, rotuloEvento, type Contrato } from "@/lib/contratos";
import { dejarSinEfecto, sincronizar } from "@/lib/contratos-servidor";
import { PROGRAMAS_POR_DEFECTO, programaPorId, type Programa } from "@/lib/programas";

/* Manuel, 01/12: Alan Vargas dejó una reserva de US$ 62,50 del Downsell Plus+ y le salió el contrato completo de Hackear AI; y para eliminar
   una venta la app pedía anular un contrato firmado, que no se puede anular. */

const programas: Programa[] = PROGRAMAS_POR_DEFECTO.map((p) => p.id === "hackear-ai" ? { ...p, plantillaReservaId: "res_ai", plantillaReservaNombre: "Contrato de reserva" } : p);
const de = (id: string) => programaPorId(programas, id)!;
const R = (monto: number, estado = "pagada") => ({ monto, esReserva: true, estado }) as const;
const C = (monto: number, estado = "pendiente") => ({ monto, esReserva: false, estado }) as const;

test("el caso de Alan: reserva del Plus+ con el contrato completo de Hackear AI no sale", () => {
  const f = frenoDelContrato({ programas, programa: de("hackear-ai"), productoId: "prod_downsell_plus", reserva: false, cuotas: [R(62.5) as never], precioLista: 997 });
  assert.equal(f?.motivo, "programa");
  assert.match(f!.texto, /Downsell Plus\+.*Hackear AI/);
});

test("tampoco la reserva de otro programa, ni el contrato completo del propio", () => {
  assert.equal(frenoDelContrato({ programas, programa: de("hackear-ai"), productoId: "prod_downsell_plus", reserva: true, cuotas: [R(62.5) as never] })?.motivo, "programa");
  const f = frenoDelContrato({ programas, programa: de("downsell-plus"), productoId: "prod_downsell_plus", reserva: false, cuotas: [R(62.5) as never], precioLista: 997 });
  assert.equal(f?.motivo, "reserva");
  assert.match(f!.texto, /Completar la reserva/);
});

test("lo de siempre sale: la reserva del programa, el programa con plan y el de un servicio sin programa", () => {
  const ok = (p: Parameters<typeof frenoDelContrato>[0]) => assert.equal(frenoDelContrato(p), null);
  ok({ programas, programa: de("downsell-plus"), productoId: "prod_downsell_plus", reserva: true, cuotas: [R(62.5) as never] });
  ok({ programas, programa: de("hackear-ai"), productoId: "prod_hackear_ai", reserva: false, cuotas: [R(200) as never, C(1800) as never] });
  ok({ programas, programa: de("hackear-ai"), productoId: "prod_hackear_ai", reserva: false, cuotas: [C(2000) as never] });
  ok({ programas, programa: de("hackear-ai"), productoId: "prod_evento", reserva: false, cuotas: [C(50) as never] });
  ok({ programas, programa: de("hackear-ai"), productoId: "prod_hackear_ai", reserva: false, cuotas: [] });
});

test("Principals Mastermind no tiene servicios propios: sirve para una venta de Principals", () => {
  const conMaster = [...programas.filter((p) => p.id !== "principals-mastermind"), { ...de("principals"), id: "principals-mastermind", productos: [] }];
  assert.equal(programaSirveParaLaVenta(programaPorId(conMaster, "principals-mastermind")!, de("principals")), true);
  assert.equal(programaSirveParaLaVenta(de("downsell"), de("principals")), false);
});

test("sólo la reserva: no cuentan las canceladas ni las de 0, y la que cubre el precio de lista es el pago entero", () => {
  assert.equal(ventaDeSoloReserva([R(100) as never, C(0) as never, C(400, "cancelada") as never]), true);
  assert.equal(ventaDeSoloReserva([R(100) as never, C(400) as never]), false);
  assert.equal(ventaDeSoloReserva([R(500) as never], 497), false, "Leonardo Beltrán, 27/11");
  assert.equal(ventaDeSoloReserva([]), false);
});

test("la lista «Programa» ofrece sólo lo de la venta", () => {
  assert.deepEqual(contratosParaLaVenta(programas, de("downsell-plus"), true), [{ valor: "downsell-plus::reserva", texto: "Downsell Plus+ — sólo la reserva (falta el contrato)" }]);
  assert.deepEqual(contratosParaLaVenta(programas, de("hackear-ai"), true).map((o) => o.valor), ["hackear-ai::reserva"]);
  assert.deepEqual(contratosParaLaVenta(programas, de("hackear-ai"), false).map((o) => o.valor).filter((v) => !v.startsWith("principals-mastermind")), ["hackear-ai", "hackear-ai::reserva"]);
  assert.ok(contratosParaLaVenta(programas, null, false).length > 4, "un servicio sin programa, todos");
});

/* ---------- Dejar sin efecto uno firmado ---------- */

const firmado = { id: "ctr_1", leadId: "l", alumnoId: "a", ventaId: "v", creadoEn: "2026-11-14T22:20:19Z", estado: "firmado", firmadoEn: "2026-11-14T22:36:08Z", documentoId: "doc", modo: "produccion", datos: {}, destinatario: {}, origen: "app", accesosEn: "x", pdfPath: "x.pdf" } as unknown as Contrato;

function base(fila: Contrato) {
  const eventos: Record<string, unknown>[] = [];
  let actual = { ...fila } as Record<string, unknown>;
  const consulta = (tabla: string) => {
    let cambios: Record<string, unknown> | null = null;
    const filtros: [string, unknown][] = [];
    const correr = () => {
      const pasa = filtros.every(([k, v]) => actual[k] === v);
      if (cambios && pasa) actual = { ...actual, ...cambios };
      return { data: tabla === "contratos" && pasa ? [{ ...actual }] : [], error: null };
    };
    const q: Record<string, unknown> = {
      update: (c: Record<string, unknown>) => { cambios = c; return q; },
      insert: async (f: Record<string, unknown>) => { eventos.push(f); return { error: null }; },
      select: () => q, eq: (k: string, v: unknown) => { filtros.push([k, v]); return q; },
      order: () => q, limit: () => q, in: () => q, is: () => q, not: () => q, or: () => q,
      maybeSingle: async () => ({ data: correr().data[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown) => Promise.resolve(correr()).then(ok),
    };
    return q;
  };
  return { db: { from: consulta } as never, eventos, fila: () => actual as unknown as Contrato };
}

test("dejar sin efecto: queda anulado con su firma, con quién y por qué, sin pedirle nada a PandaDoc", async () => {
  const b = base(firmado);
  await dejarSinEfecto(b.db, firmado, "salió el de otro programa", "manuel@apicanta.com");
  assert.equal(b.fila().estado, "anulado");
  assert.equal(b.fila().firmadoEn, firmado.firmadoEn);
  assert.equal(b.fila().pdfPath, "x.pdf");
  assert.equal(b.eventos.length, 1);
  assert.deepEqual(b.eventos[0].detalle, { motivo: "salió el de otro programa", sinEfecto: true });
  await assert.rejects(dejarSinEfecto(b.db, { ...firmado, estado: "visto" }, "x", "q"), /anulalo/);
});

test("PandaDoc lo sigue viendo firmado: sincronizar no lo revive", async () => {
  const sin = { ...firmado, estado: "anulado" } as Contrato;
  const b = base(sin);
  const antes = globalThis.fetch;
  const clave = process.env.PANDADOC_API_KEY;
  process.env.PANDADOC_API_KEY = "x";
  globalThis.fetch = (async () => new Response(JSON.stringify({ id: "doc", status: "document.completed", recipients: [] }), { status: 200 })) as typeof fetch;
  try { await sincronizar(b.db, sin, "pandadoc", { status: "document.completed" }); }
  finally { globalThis.fetch = antes; if (clave === undefined) delete process.env.PANDADOC_API_KEY; else process.env.PANDADOC_API_KEY = clave; }
  assert.equal(b.fila().estado, "anulado");
  assert.equal(b.eventos.length, 0);
});

test("cómo se ve: «Sin efecto», con su PDF; y uno anulado sin firmar sigue diciendo «Anulado»", () => {
  const sin = { ...firmado, estado: "anulado" } as Contrato;
  assert.equal(quedoSinEfecto(sin), true);
  assert.equal(rotuloDeContrato(sin).texto, "Sin efecto");
  assert.deepEqual(accionesDe(sin), ["ver-pdf", "mandar-otro"]);
  assert.match(quePasoConElContrato(sin), /quedó sin efecto/);
  assert.equal(rotuloEvento({ evento: "anulado", detalle: { sinEfecto: true } }), "Quedó sin efecto");
  const nunca = { ...firmado, estado: "anulado", firmadoEn: null } as Contrato;
  assert.equal(rotuloDeContrato(nunca).texto, "Anulado");
  assert.deepEqual(accionesDe(nunca), ["mandar-otro"]);
  assert.ok(accionesDe(firmado).includes("sin-efecto"));
});
