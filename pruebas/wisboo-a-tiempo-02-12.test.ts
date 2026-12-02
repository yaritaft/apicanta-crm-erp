import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ESPERAS_WISBOO_MS, darAccesos, usuarioWisbooConocido } from "@/lib/accesos-servidor";
import type { Programa } from "@/lib/programas";
import { baseEnMemoria, type Fila } from "./ayudas-accesos";

/* Lili (02/12): a Michelle, Mario, Jesús y Alexis los cursos de Wisboo les quedaban «Con error: Wisboo no contestó a tiempo». Ya tenían cuenta en
   Wisboo, y para encontrarla la app recorría más de mil cuentas página por página sin reintentar: con UNA página que tardara más de 15 s, fallaban
   todos sus cursos. Ahora usa la cuenta que ya se le conoce (otro curso suyo, o la lectura diaria de Wisboo del cruce), reintenta cada pedido, y si
   ya tenía el curso no lo marca como error por no encontrar el número del acceso. */

const esperas = [...ESPERAS_WISBOO_MS];
before(() => { ESPERAS_WISBOO_MS.splice(0, ESPERAS_WISBOO_MS.length, 0, 0, 0); });
after(() => { ESPERAS_WISBOO_MS.splice(0, ESPERAS_WISBOO_MS.length, ...esperas); });

const programa: Programa = {
  id: "hackear-ai", nombre: "Hackear AI", productos: [], plantillaId: "", plantillaNombre: "", wisboo: ["PRO-ai", "PRO-it"], telegram: [], zoom: [], bonos: [], activo: true,
};
const persona = { nombre: "Michelle Villazana", email: "Alumna@Ejemplo.com", telefono: "" };
const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
const corte = () => { throw new DOMException("no contestó", "TimeoutError"); };

async function conWisboo<T>(responder: (metodo: string, url: URL, init?: RequestInit) => Response, correr: (pedidos: string[]) => Promise<T>): Promise<T> {
  const antes = { fetch: globalThis.fetch, k: process.env.WISBOO_API_KEY, s: process.env.WISBOO_STORE_ID };
  process.env.WISBOO_API_KEY = "x"; process.env.WISBOO_STORE_ID = "tienda";
  const pedidos: string[] = [];
  globalThis.fetch = (async (entrada: string | URL, init?: RequestInit) => {
    const url = new URL(String(entrada));
    const metodo = init?.method ?? "GET";
    pedidos.push(`${metodo} ${url.pathname.replace("/v1/stores/tienda", "")}${url.search}`);
    if (url.pathname.endsWith("/magic_links")) return json(200, { link: "https://w/entrar" });
    return responder(metodo, url, init);
  }) as typeof fetch;
  try { return await correr(pedidos); }
  finally {
    globalThis.fetch = antes.fetch;
    if (antes.k === undefined) delete process.env.WISBOO_API_KEY; else process.env.WISBOO_API_KEY = antes.k;
    if (antes.s === undefined) delete process.env.WISBOO_STORE_ID; else process.env.WISBOO_STORE_ID = antes.s;
  }
}
const wisboo = (tablas: Record<string, Fila[]>) => (tablas.accesos_alumno ?? []).filter((f) => f.plataforma === "wisboo");

test("la cuenta que ya se le conoce: la de otro curso suyo, o la de su mail en la lectura diaria de Wisboo", async () => {
  const { db } = baseEnMemoria({
    accesos_alumno: [{ id: "a1", alumnoId: "alu_m", plataforma: "wisboo", recurso: "PRO-biz", estado: "dado", externo: { usuarioId: "USR-michelle", accesoId: "PA-1" } }],
    wisboo_cruce: [{ id: 1, usuarios: [{ id: "USR-otro", email: "otro@ejemplo.com" }, { id: "USR-mario", email: "mario@ejemplo.com" }] }],
  });
  assert.equal(await usuarioWisbooConocido(db, "alu_m", "alumna@ejemplo.com"), "USR-michelle");
  assert.equal(await usuarioWisbooConocido(db, "alu_mario", " MARIO@ejemplo.com "), "USR-mario", "el mail sin importar mayúsculas ni espacios");
  assert.equal(await usuarioWisbooConocido(db, "alu_nadie", "nadie@ejemplo.com"), null);
  assert.equal(await usuarioWisbooConocido(db, "alu_nadie", ""), null);
});

test("con la cuenta conocida no se recorre la lista de Wisboo: se dan los cursos directo", async () => {
  const { db, tablas } = baseEnMemoria({ wisboo_cruce: [{ id: 1, usuarios: [{ id: "USR-michelle", email: "alumna@ejemplo.com" }] }] });
  await conWisboo((metodo, url) => {
    if (metodo === "POST" && url.pathname.endsWith("/product_accesses")) return json(201, { id: `PA-${url.pathname.length}-${Math.random()}` });
    return json(500, {});
  }, async (pedidos) => {
    const r = await darAccesos(db, { alumnoId: "alu_m", persona, programa, origen: "manual", quien: "lili" });
    assert.equal(r.fallaron, 0);
    assert.equal(r.dados, 2);
    assert.equal(pedidos.filter((p) => p.includes("/users") && !p.includes("magic")).length, 0, "ni crear la cuenta ni recorrer la lista");
  });
  assert.deepEqual(wisboo(tablas).map((f) => [f.estado, (f.externo as Fila).usuarioId]), [["dado", "USR-michelle"], ["dado", "USR-michelle"]]);
});

test("sin cuenta conocida: una página que no contesta a tiempo se reintenta y la cuenta se encuentra igual", async () => {
  const { db, tablas } = baseEnMemoria();
  let cortesDePagina = 0;
  await conWisboo((metodo, url) => {
    if (metodo === "POST" && url.pathname.endsWith("/users")) return json(422, { code: "INVALID_RESOURCE_VALUES" });
    if (metodo === "GET" && url.pathname.endsWith("/users")) {
      const n = Number(url.searchParams.get("page"));
      if (n === 1) return json(200, { data: Array.from({ length: 50 }, (_x, i) => ({ id: `u1_${i}`, email: `x${i}@x.com` })), metadata: { total_record_count: 1050 } });
      if (n === 21 && cortesDePagina++ < 2) return corte();
      if (n === 20) return json(429, { message: "Too many requests" });
      return json(200, { data: n === 21 ? [{ id: "USR-michelle", email: "alumna@ejemplo.com" }] : [] });
    }
    if (metodo === "POST" && url.pathname.endsWith("/product_accesses")) return json(201, { id: `PA-${Math.random()}` });
    return json(404, {});
  }, async () => {
    const r = await darAccesos(db, { alumnoId: "alu_m", persona, programa, origen: "manual", quien: "lili" });
    assert.equal(r.fallaron, 0, "antes: «Wisboo no contestó a tiempo» en todos los cursos");
  });
  assert.equal(cortesDePagina, 3, "la página 21 no contestó dos veces y a la tercera sí");
  assert.ok(wisboo(tablas).every((f) => f.estado === "dado" && (f.externo as Fila).usuarioId === "USR-michelle"));
});

test("si Wisboo no contesta nunca, el error es el de siempre (no se cuelga ni inventa una cuenta)", async () => {
  const { db, tablas } = baseEnMemoria();
  await conWisboo(() => corte(), async () => {
    const r = await darAccesos(db, { alumnoId: "alu_m", persona, programa, origen: "manual", quien: "lili" });
    assert.equal(r.fallaron, 2);
  });
  assert.ok(wisboo(tablas).every((f) => f.estado === "fallo" && f.error === "Wisboo no contestó a tiempo."));
});

test("ya tenía el curso: queda dado aunque no se pueda encontrar el número del acceso, y si la lectura diaria lo tiene, se usa ése", async () => {
  const { db, tablas } = baseEnMemoria({
    accesos_alumno: [{ id: "a1", alumnoId: "alu_m", plataforma: "wisboo", recurso: "PRO-biz", estado: "dado", externo: { usuarioId: "USR-michelle" } }],
    wisboo_cruce: [{ id: 1, accesos: [{ id: "PA-del-cruce", usuarioId: "USR-michelle", productoId: "PRO-ai" }] }],
  });
  await conWisboo((metodo, url) => {
    if (metodo === "POST" && url.pathname.endsWith("/product_accesses")) return json(400, { code: "DUPLICATE_ERROR", message: "El usuario ya tiene accesso a este producto" });
    if (url.pathname.endsWith("/product_accesses")) return corte();
    return json(404, {});
  }, async () => {
    const r = await darAccesos(db, { alumnoId: "alu_m", persona, programa, origen: "manual", quien: "lili" });
    assert.equal(r.fallaron, 0);
  });
  const ai = wisboo(tablas).find((f) => f.recurso === "PRO-ai")!, it = wisboo(tablas).find((f) => f.recurso === "PRO-it")!;
  assert.deepEqual([ai.estado, (ai.externo as Fila).accesoId, (ai.externo as Fila).yaLoTenia], ["dado", "PA-del-cruce", true]);
  assert.deepEqual([it.estado, (it.externo as Fila).accesoId, (it.externo as Fila).yaLoTenia], ["dado", null, true], "lo tiene: no es un error");
});

test("la cuenta conocida ya no existe en Wisboo (la borraron a mano): se la busca de nuevo una vez y se sigue con la nueva", async () => {
  const { db, tablas } = baseEnMemoria({
    accesos_alumno: [{ id: "a1", alumnoId: "alu_m", plataforma: "wisboo", recurso: "PRO-viejo", estado: "quitado", externo: { usuarioId: "USR-borrada" } }],
  });
  await conWisboo((metodo, url, init) => {
    if (metodo === "POST" && url.pathname.endsWith("/users")) return json(201, { id: "USR-nueva" });
    if (metodo === "POST" && url.pathname.endsWith("/product_accesses")) {
      const cuerpo = JSON.parse(String(init?.body)) as { user_id: string };
      return cuerpo.user_id === "USR-borrada" ? json(404, { code: "NOT_FOUND", message: "user not found" }) : json(201, { id: `PA-${Math.random()}` });
    }
    return json(404, {});
  }, async () => {
    const r = await darAccesos(db, { alumnoId: "alu_m", persona, programa, origen: "manual", quien: "lili" });
    assert.equal(r.fallaron, 0);
  });
  assert.ok(wisboo(tablas).filter((f) => f.recurso !== "PRO-viejo").every((f) => (f.externo as Fila).usuarioId === "USR-nueva"));
});
