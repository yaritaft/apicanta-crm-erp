import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ahorroPorMes, claveSoftware, cobrosTrasLaBaja, herramientas } from "@/lib/software";
import type { BajaSoftware, Gasto } from "@/lib/types";

/* Finanzas → Software (Aldana, 15/12): las herramientas salen de los gastos de Software agrupados por nombre limpio, la baja
   queda registrada y un cobro POSTERIOR a la baja avisa. claveSoftware tiene que dar lo mismo que clave_software() en
   supabase/bajas-software.sql: se comprobó contra los 318 nombres reales de la base el 15/12 (0 distintos). */

let n = 0;
const gasto = (nombre: string, dia: string, monto: number, extra: Partial<Gasto> = {}): Gasto => ({
  id: `g${++n}`, categoria: "Software", grupo: "operativo", concepto: nombre, proveedor: nombre, monto, moneda: "USD",
  fecha: `${dia}T15:00:00.000Z`, recurrente: false, creadoEn: `${dia}T15:00:00.000Z`, ...extra,
} as Gasto);
const baja = (clave: string, fecha: string, extra: Partial<BajaSoftware> = {}): BajaSoftware => ({
  id: `b_${clave}`, clave, nombre: clave, fecha, cobrosVistos: [], creadoEn: "2026-12-15T20:00:00.000Z", ...extra,
});

describe("claveSoftware", () => {
  for (const [nombre, clave] of [
    ["ZAPIER.COM/CHARGE", "zapier"], ["Zapier", "zapier"], ["MANYCHAT.COM", "manychat"], ["Manychat", "manychat"],
    ["Open AI", "openai"], ["OpenAI", "openai"], ["PLUS.EXCALIDRAW.COM", "excalidraw"], ["Excalidraw", "excalidraw"],
    ["Pago - Nexus App", "nexusapp"], ["Nexus APP", "nexusapp"], ["Delphi Ai", "delphiai"], ["Delphi AI", "delphiai"],
    ["Metricool.com", "metricool"], ["Hymperium LLC (pendiente de categoría)", "hymperiumllc"], ["", ""],
  ]) it(`${nombre} → ${clave}`, () => assert.equal(claveSoftware(nombre), clave));
});

describe("herramientas", () => {
  const hoy = "2026-12-20T15:00:00.000Z";
  const gastos = [
    gasto("ZAPIER.COM/CHARGE", "2026-11-12", 73.5), gasto("Zapier", "2026-12-12", 73.5),
    gasto("Miro", "2026-12-13", 10), gasto("Miro", "2026-12-16", 10),
    gasto("Notion", "2026-11-26", 144),
    gasto("Software", "2026-08-01", 1892.32),
    gasto("Meta", "2026-12-10", 600, { categoria: "Meta Ads", proveedor: "Meta" }),
  ];

  it("agrupa los nombres de la misma herramienta y no mezcla otras categorías", () => {
    const hs = herramientas({ gastos }, hoy);
    assert.deepEqual(hs.map((h) => h.id).sort(), ["miro", "notion", "zapier"]);
    const z = hs.find((h) => h.id === "zapier")!;
    assert.equal(z.nombre, "Zapier");
    assert.equal(z.cobros.length, 2);
    assert.equal(z.porMes, 49);
    assert.equal(z.estado, "activa");
  });

  it("un cobro del día de la baja no avisa; uno posterior sí, aunque entre con otra categoría", () => {
    const bajas = [baja("zapier", "2026-12-12"), baja("miro", "2026-12-15")];
    const otro = gasto("zapier.com/charge", "2026-12-18", 73.5, { categoria: "Otros" });
    const hs = herramientas({ gastos: [...gastos, otro], bajasSoftware: bajas }, hoy);
    assert.equal(hs[0].estado, "volvio");
    assert.deepEqual(hs.find((h) => h.id === "zapier")!.cobrosDespues.map((g) => g.id), [otro.id]);
    assert.equal(hs.find((h) => h.id === "miro")!.estado, "volvio");
    assert.equal(cobrosTrasLaBaja({ gastos: [...gastos, otro], bajasSoftware: bajas }).length, 2);
  });

  it("lo revisado deja de avisar, y una baja sin cobros nuevos queda como dada de baja", () => {
    const miro16 = gastos.find((g) => g.concepto === "Miro" && g.fecha.startsWith("2026-12-16"))!;
    const bajas = [baja("miro", "2026-12-15", { cobrosVistos: [miro16.id] }), baja("notion", "2026-12-01")];
    const hs = herramientas({ gastos, bajasSoftware: bajas }, hoy);
    assert.equal(hs.find((h) => h.id === "miro")!.estado, "baja");
    assert.equal(hs.find((h) => h.id === "notion")!.estado, "baja");
    assert.equal(cobrosTrasLaBaja({ gastos, bajasSoftware: bajas }).length, 0);
  });

  it("una baja de algo que ya no cobra hace más de un año igual aparece", () => {
    const hs = herramientas({ gastos, bajasSoftware: [baja("webinarjam", "2025-01-10", { nombre: "Webinarjam" })] }, hoy);
    assert.equal(hs.find((h) => h.id === "webinarjam")?.nombre, "Webinarjam");
  });

  it("el ahorro es lo que costaba en los 90 días antes de la baja, por mes", () => {
    assert.equal(ahorroPorMes({ gastos, bajasSoftware: [baja("zapier", "2026-12-15")] }), 49);
  });
});
