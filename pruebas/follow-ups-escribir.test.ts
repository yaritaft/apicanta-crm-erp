import test from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CRITERIO, situacionDe } from "@/lib/follow-ups/criterio";
import { instanteAR, planNuevo, type Plan, type Toque } from "@/lib/follow-ups/calculo";
import { redactarFu } from "@/lib/follow-ups/redactar";
import { pasadaFollowUps } from "@/lib/follow-ups/servidor";

/* La escritura de los mensajes y la pasada de cada 10 minutos, contra una base chiquita en memoria: qué se guarda, qué no se toca y qué
   pasa cuando algo falla. La IA es de mentira. */

type Fila = Record<string, unknown>;
function baseDe(tablas: Record<string, Fila[]>) {
  const from = (t: string) => {
    const filas = (tablas[t] ??= []);
    const filtros: ((f: Fila) => boolean)[] = [];
    let accion: "leer" | "cambiar" | "borrar" | "sumar" = "leer", valores: Fila | Fila[] = {}, tope = Infinity, una = false;
    const orden: { c: string; asc: boolean }[] = [];
    const correr = () => {
      if (accion === "sumar") {
        const xs = [valores].flat();
        for (const x of xs) if (filas.some((f) => f.id === x.id)) return { data: null, error: { message: "duplicado", code: "23505" } };
        filas.push(...xs.map((x) => ({ ...x })));
        return { data: null, error: null };
      }
      let r = filas.filter((f) => filtros.every((x) => x(f)));
      if (accion === "cambiar") r.forEach((f) => Object.assign(f, valores));
      if (accion === "borrar") for (const f of r) filas.splice(filas.indexOf(f), 1);
      for (const o of [...orden].reverse()) r = [...r].sort((a, b) => String(a[o.c]).localeCompare(String(b[o.c])) * (o.asc ? 1 : -1));
      r = r.slice(0, tope).map((f) => ({ ...f }));
      return { data: una ? r[0] ?? null : r, error: null };
    };
    const q = {
      select: () => q, order: (c: string, o?: { ascending: boolean }) => (orden.push({ c, asc: o?.ascending ?? true }), q), limit: (n: number) => ((tope = n), q),
      eq: (c: string, v: unknown) => (filtros.push((f) => f[c] === v), q), neq: (c: string, v: unknown) => (filtros.push((f) => f[c] !== v), q),
      in: (c: string, v: unknown[]) => (filtros.push((f) => v.includes(f[c])), q),
      gte: (c: string, v: string) => (filtros.push((f) => Date.parse(String(f[c])) >= Date.parse(v)), q), gt: (c: string, v: string) => (filtros.push((f) => Date.parse(String(f[c])) > Date.parse(v)), q),
      lt: (c: string, v: number) => (filtros.push((f) => Number(f[c] ?? 0) < v), q),
      not: (c: string, _: string, v: unknown) => (filtros.push((f) => (f[c] ?? null) !== v), q),
      update: (v: Fila) => ((accion = "cambiar"), (valores = v), q), insert: (v: Fila | Fila[]) => ((accion = "sumar"), (valores = v), q), delete: () => ((accion = "borrar"), q),
      maybeSingle: () => ((una = true), q),
      then: (ok: (x: unknown) => unknown, mal?: (e: unknown) => unknown) => Promise.resolve(correr()).then(ok, mal),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, tablas };
}
const ia = (responder: (pedido: string) => unknown) => {
  const pedidos: string[] = [];
  const cliente = { messages: { stream: (p: { messages: { content: string }[] }) => ({ finalMessage: async () => {
    pedidos.push(p.messages[0].content);
    return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(responder(p.messages[0].content)) }] };
  } }) } } as unknown as Anthropic;
  return { cliente, pedidos };
};
const AHORA = instanteAR("2026-12-22", 15);
const SESION = { id: "s1", inicia: new Date(AHORA - 4 * 3_600_000).toISOString(), duracionMin: 60, anfitrion: "Ana Closer", estado: "realizada", estadoLlamada: "Seguimiento Nutrición", objecion: null, leadId: "l1", notas: "Duda del inglés" };
const DICHO = "Me da bronca porque sé que puedo, pero en la entrevista me trabo";
const GRABACION = { sesionId: "s1", transcripcion: [{ quien: "Lucía", texto: DICHO, t: "00:14:32" }], resumen: "" };
const respuesta = (situacion: string, texto = "Mensaje") => ({
  situacion, situacionPor: "Lo dijo", cuidado: "",
  contexto: { dolor: "Se traba en la entrevista", deseo: "", freno: "", frase: DICHO, minuto: "14:32", decide: "", pactado: "", pactadoEl: "", programa: "" },
  pasos: situacionDe(CRITERIO, situacion).pasos.map((_, i) => ({ paso: i + 1, mensaje: `${texto} ${i + 1}`, porque: "x" })),
});
function armado(x: { plan?: Partial<Plan>; toques?: (t: Toque, i: number) => Toque; grabaciones?: Fila[] } = {}) {
  const r = planNuevo(CRITERIO, SESION, "Lucía", AHORA - 3_600_000);
  return baseDe({
    sesiones: [{ ...SESION }], grabaciones: x.grabaciones ?? [GRABACION], follow_ups: [{ ...r.plan, intentos: 0, ...x.plan } as unknown as Fila],
    follow_up_toques: (x.toques ? r.toques.map(x.toques) : r.toques) as unknown as Fila[],
  });
}

test("escribe cada paso con lo que dijo la persona, y el plan deja de estar pedido", async () => {
  const { db, tablas } = armado(), { cliente, pedidos } = ia(() => respuesta("pensarlo"));
  assert.deepEqual(await redactarFu(db, "s1", { cliente, ahora: AHORA }), { id: "s1", estado: "escrito", con: "llamada" });
  assert.ok(pedidos[0].includes(DICHO));
  const [p] = tablas.follow_ups as unknown as Plan[], ts = tablas.follow_up_toques as unknown as Toque[];
  assert.equal(p.pedido, null); assert.equal(p.contexto.frase, DICHO); assert.equal(p.escritoCon, "llamada");
  ts.forEach((t, i) => { assert.equal(t.mensaje, `Mensaje ${i + 1}`); assert.equal(t.mensajeOriginal, t.mensaje); });
});

test("si la llamada dice otra cosa, cambian los pasos; el que ya estaba en el calendario queda salteado para sacarlo", async () => {
  const { db, tablas } = armado({ toques: (t, i) => (i ? t : { ...t, eventoId: "e1" }) }), { cliente } = ia(() => respuesta("plata", "Pago"));
  assert.equal((await redactarFu(db, "s1", { cliente, ahora: AHORA })).estado, "escrito");
  const ts = tablas.follow_up_toques as unknown as Toque[];
  assert.equal((tablas.follow_ups[0] as unknown as Plan).situacion, "plata");
  assert.deepEqual(ts.filter((t) => t.estado === "salteado").map((t) => t.eventoId), ["e1"]);
  const quedan = ts.filter((t) => t.estado === "pendiente");
  assert.equal(quedan.length, situacionDe(CRITERIO, "plata").pasos.length);
  assert.ok(quedan.every((t) => t.mensaje.startsWith("Pago") && Date.parse(t.venceEn) >= AHORA));
});

test("lo que el closer corrigió y lo ya mandado no se pisa", async () => {
  const { db, tablas } = armado({ toques: (t, i) => (i === 0 ? { ...t, estado: "hecho", mensaje: "Ya mandado" } : i === 1 ? { ...t, mensaje: "Mío", mensajeOriginal: "Base" } : t) });
  const { cliente } = ia(() => respuesta("pensarlo"));
  await redactarFu(db, "s1", { cliente, ahora: AHORA });
  const ts = tablas.follow_up_toques as unknown as Toque[];
  assert.deepEqual(ts.slice(0, 3).map((t) => t.mensaje), ["Ya mandado", "Mío", "Mensaje 3"]);
  assert.equal((tablas.follow_ups[0] as unknown as Plan).contexto.dolor, "Se traba en la entrevista");
});

test("sin grabación espera unas horas y después escribe con las notas; una cita inventada no pasa", async () => {
  const a = armado({ grabaciones: [] }), { cliente, pedidos } = ia(() => respuesta("pensarlo"));
  assert.equal((await redactarFu(a.db, "s1", { cliente, ahora: AHORA })).estado, "espera");
  assert.equal(pedidos.length, 0);
  assert.equal((await redactarFu(a.db, "s1", { cliente, ahora: AHORA + 8 * 3_600_000 })).con, "notas");
  assert.equal((a.tablas.follow_ups[0] as unknown as Plan).contexto.frase, "");
});

test("si la respuesta viene mal, quedan los mensajes de siempre y se anota el intento", async () => {
  const { db, tablas } = armado(), antes = JSON.stringify(tablas.follow_up_toques);
  const { cliente } = ia(() => ({ ...respuesta("pensarlo"), pasos: [] }));
  assert.equal((await redactarFu(db, "s1", { cliente, ahora: AHORA })).estado, "error");
  assert.equal(JSON.stringify(tablas.follow_up_toques), antes);
  const p = tablas.follow_ups[0] as unknown as Plan;
  assert.equal(p.intentos, 1); assert.equal(p.pedido, "escribir"); assert.ok(p.error);
});

/* ---------- la pasada ---------- */

const deLaPasada = (criterio: Fila = {}) => baseDe({
  follow_up_criterio: [{ id: "actual", datos: criterio }], follow_up_preferencias: [], equipo: [{ id: "e1", nombre: "Ana Closer", email: "ana@example.com", activo: true }],
  leads: [{ id: "l1", nombre: "Lucía Ferrari" }], ventas: [], cuotas: [],
  sesiones: [{ ...SESION }, { ...SESION, id: "s2", leadId: "l2", anfitrion: "Otro Closer", invitado: "Diego" }, { ...SESION, id: "s3", leadId: "l3", estadoLlamada: "Inasistió" }],
});

test("la pasada arma los que faltan una sola vez, y sólo los de los closers elegidos", async () => {
  const { db, tablas } = deLaPasada({ closers: ["Ana Closer"] });
  const r = await pasadaFollowUps(db, AHORA);
  assert.deepEqual(r.errores, []); assert.equal(r.armados, 1);
  assert.deepEqual(tablas.follow_ups.map((p) => [p.id, p.nombre, p.enCalendario]), [["s1", "Lucía Ferrari", false]]);
  assert.equal((await pasadaFollowUps(db, AHORA)).armados, 0);
  const todos = deLaPasada();
  assert.equal((await pasadaFollowUps(todos.db, AHORA)).armados, 2);
});

test("la pasada cierra el de quien compró y no lo vuelve a abrir", async () => {
  const { db, tablas } = deLaPasada({ closers: ["Ana Closer"] });
  await pasadaFollowUps(db, AHORA);
  tablas.ventas.push({ id: "v1", sesionId: "s1", estado: "activa" });
  assert.equal((await pasadaFollowUps(db, AHORA)).cerrados, 1);
  assert.equal(tablas.follow_ups[0].motivo, "Compró");
  const r = await pasadaFollowUps(db, AHORA);
  assert.deepEqual([r.armados, r.cerrados], [0, 0]);
});
