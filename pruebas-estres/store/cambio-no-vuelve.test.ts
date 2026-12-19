/* 19/12, Aldana: «cambio el estado de "En revisión" a "Esperando cliente" y se cambia por un segundo pero luego vuelve al estado
   anterior». Liliana, lo mismo con el Follow Up. Al volver a la pestaña la app trae todo de la base: lo que se cambiaba mientras esa
   lectura viajaba quedaba pisado por la foto de antes. Y como cada cambio mandaba la ficha entera, el siguiente escribía lo viejo en la base. */
import test from "node:test";
import assert from "node:assert/strict";
import { BaseFalsa, esperarCola, esperarHasta, instalar, respirar } from "./_nube";
import { conDemo, estadoDe, yEsperar } from "./_escenas";
import { storeNuevo } from "./_fresco";
import { revisionCvNormal } from "@/lib/revision-cv";
import type { E } from "./_acciones";

const base = new BaseFalsa();
instalar(base);

const cv = (id: string, extra: object = {}) => revisionCvNormal({ id, nombre: `Alumno ${id}`, estado: "En proceso", ...extra } as never);
const elCv = (S: E, id: string) => estadoDe(S).revisionesCv.find((x: E) => x.id === id);

/** Frena las respuestas de las lecturas: la base contesta con lo que tenía al PEDIRLE, y la respuesta llega cuando se suelta. */
function frenarLecturas(filtro: (url: string) => boolean = () => true) {
  const real = globalThis.fetch;
  let soltar!: () => void;
  const puerta = new Promise<void>((r) => { soltar = r; });
  globalThis.fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
    const r = await real(u, i);
    if ((i?.method ?? "GET").toUpperCase() === "GET" && filtro(String(u))) await puerta;
    return r;
  }) as typeof fetch;
  return { soltar, sacar: () => { globalThis.fetch = real; } };
}

async function abrirCon(...cvs: ReturnType<typeof cv>[]) {
  const S0 = await conDemo(base);
  for (const c of cvs) await yEsperar(S0, () => S0.acciones.guardarRevisionCv(c));
  const S = await storeNuevo();
  await S.cargarDeLaNube();
  return S;
}

test("el estado de un CV cambiado mientras la app se actualiza no vuelve al anterior (y ya guardado en la base)", async () => {
  const S = await abrirCon(cv("cv_1"));
  const f = frenarLecturas();
  try {
    assert.ok(S.refrescarSiHaceRato(0), "volvió a la pestaña: sale a buscar");
    await respirar();
    S.acciones.guardarRevisionCv({ ...elCv(S, "cv_1"), estado: "Esperando cliente" });
    await esperarHasta(() => !S.escrituraPendiente("revisiones_cv", "cv_1"));
    assert.equal(base.tabla("revisiones_cv").get("cv_1")!.estado, "Esperando cliente");
    const antes = S.ultimaCargaDeLaNube();
    await new Promise((r) => setTimeout(r, 5));
    f.soltar();
    await esperarHasta(() => S.ultimaCargaDeLaNube() > antes);
    assert.equal(elCv(S, "cv_1").estado, "Esperando cliente");
  } finally { f.sacar(); }
});

test("lo mismo con el Follow Up, un alta y un borrado hechos mientras la app se actualiza", async () => {
  const S = await abrirCon(cv("cv_1"), cv("cv_2"));
  const alumno = estadoDe(S).alumnos[0];
  await yEsperar(S, () => { S.acciones.guardarSeguimiento(alumno.id, (s: E) => ({ ...s, followUp: "Módulo 1" }), () => "x"); });
  const f = frenarLecturas();
  try {
    S.refrescarSiHaceRato(0);
    await respirar();
    S.acciones.guardarSeguimiento(alumno.id, (s: E) => ({ ...s, followUp: "Módulo 2" }), () => "x");
    S.acciones.guardarRevisionCv(cv("cv_3"));
    S.acciones.borrarRevisionCv("cv_2");
    await esperarHasta(() => !S.escrituraPendiente("revisiones_cv", "cv_2"));
    const antes = S.ultimaCargaDeLaNube();
    await new Promise((r) => setTimeout(r, 5));
    f.soltar();
    await esperarHasta(() => S.ultimaCargaDeLaNube() > antes);
    const e = estadoDe(S);
    assert.equal(e.seguimientos.find((s: E) => s.alumnoId === alumno.id).followUp, "Módulo 2");
    assert.deepEqual(e.revisionesCv.map((x: E) => x.id).sort(), ["cv_1", "cv_3"]);
  } finally { f.sacar(); }
});

test("lo que cambió otra persona sí llega al actualizar, también en la misma ficha", async () => {
  const S = await abrirCon(cv("cv_1"), cv("cv_2"));
  base.tabla("revisiones_cv").set("cv_1", { ...base.tabla("revisiones_cv").get("cv_1")!, notas: "de otra persona" });
  base.tabla("revisiones_cv").set("cv_2", { ...base.tabla("revisiones_cv").get("cv_2")!, estado: "Cerrado" });
  const f = frenarLecturas();
  try {
    S.refrescarSiHaceRato(0);
    await respirar();
    S.acciones.guardarRevisionCv({ ...elCv(S, "cv_1"), estado: "Esperando cliente" });
    await esperarHasta(() => !S.escrituraPendiente("revisiones_cv", "cv_1"));
    const antes = S.ultimaCargaDeLaNube();
    await new Promise((r) => setTimeout(r, 5));
    f.soltar();
    await esperarHasta(() => S.ultimaCargaDeLaNube() > antes);
    assert.equal(elCv(S, "cv_1").estado, "Esperando cliente");
    assert.equal(elCv(S, "cv_1").notas, "de otra persona");
    assert.equal(elCv(S, "cv_2").estado, "Cerrado");
  } finally { f.sacar(); }
});

test("una pestaña vieja que cambia otro dato no le pisa el estado a quien lo cambió después", async () => {
  const A = await abrirCon(cv("cv_1"));
  const B = await storeNuevo();
  await B.cargarDeLaNube();
  await yEsperar(A, () => A.acciones.guardarRevisionCv({ ...elCv(A, "cv_1"), estado: "Esperando cliente" }));
  base.log = [];
  await yEsperar(B, () => B.acciones.guardarRevisionCv({ ...elCv(B, "cv_1"), notas: "llamar el lunes" }));
  const fila = base.tabla("revisiones_cv").get("cv_1")!;
  assert.equal(fila.estado, "Esperando cliente");
  assert.equal(fila.notas, "llamar el lunes");
  const [p] = base.peticiones("update", "revisiones_cv");
  assert.deepEqual(Object.keys(p.cambios!).filter((k) => !k.startsWith("actualizado")), ["notas"], "viaja sólo lo que cambió");
});

test("cambiar sólo el estado con una copia vieja de la ficha (el «Deshacer» del aviso) no toca los otros datos", async () => {
  const S = await abrirCon(cv("cv_1"));
  await yEsperar(S, () => S.acciones.cambiarRevisionCv("cv_1", { estado: "Con Yari" }));
  await yEsperar(S, () => S.acciones.cambiarRevisionCv("cv_1", { notas: "nueva" }));
  await yEsperar(S, () => S.acciones.cambiarRevisionCv("cv_1", { estado: "En proceso" }));
  const fila = base.tabla("revisiones_cv").get("cv_1")!;
  assert.deepEqual([fila.estado, fila.notas], ["En proceso", "nueva"]);
});

test("si la ficha ya no está en la base, el cambio la vuelve a crear entera en vez de perderse", async () => {
  const S = await abrirCon(cv("cv_1", { telefono: "123" }));
  base.tabla("revisiones_cv").delete("cv_1");
  await yEsperar(S, () => S.acciones.guardarRevisionCv({ ...elCv(S, "cv_1"), estado: "Cerrado" }));
  assert.equal(S.estadoSync(), "listo", S.errorSync());
  const fila = base.tabla("revisiones_cv").get("cv_1")!;
  assert.deepEqual([fila.estado, fila.telefono], ["Cerrado", "123"]);
});

test("un cambio que la base rechazó y se repite vuelve a mandarse (no se da por guardado)", async () => {
  const S = await abrirCon(cv("cv_1"));
  base.puedeEscribir = (t) => t !== "revisiones_cv";
  await yEsperar(S, () => S.acciones.cambiarRevisionCv("cv_1", { estado: "Cerrado" }));
  base.puedeEscribir = null;
  await yEsperar(S, () => S.acciones.cambiarRevisionCv("cv_1", { estado: "Cerrado" }));
  assert.equal(base.tabla("revisiones_cv").get("cv_1")!.estado, "Cerrado");
});

test("dos lecturas a la vez: la más vieja llega última y no pisa a la más nueva", async () => {
  const S = await abrirCon(cv("cv_1"));
  const vieja = frenarLecturas();
  S.reiniciarCarga();
  const l1 = S.cargarDeLaNube();
  await respirar();
  vieja.sacar();
  base.tabla("revisiones_cv").set("cv_1", { ...base.tabla("revisiones_cv").get("cv_1")!, estado: "Cerrado" });
  S.reiniciarCarga();
  await S.cargarDeLaNube();
  assert.equal(elCv(S, "cv_1").estado, "Cerrado");
  vieja.soltar();
  await l1;
  assert.equal(elCv(S, "cv_1").estado, "Cerrado");
  assert.equal(S.estadoSync(), "listo");
});

test("leer una fila suelta (Realtime) mientras se la cambia devuelve lo último, no lo que había al pedirla", async () => {
  const S = await abrirCon(cv("cv_1"));
  const { nube } = await import("@/lib/supabase");
  const f = frenarLecturas();
  try {
    const lectura = S.leerDeLaNube<E>("revisiones_cv", () => nube!.from("revisiones_cv").select("*").eq("id", "cv_1").maybeSingle());
    await respirar();
    S.acciones.cambiarRevisionCv("cv_1", { estado: "Cerrado" });
    await esperarHasta(() => !S.escrituraPendiente("revisiones_cv", "cv_1"));
    f.soltar();
    assert.equal((await lectura).data.estado, "Cerrado");
  } finally { f.sacar(); }
});

test("sin internet el cambio queda en espera y se reintenta solo, sin tocar nada", async () => {
  const S = await abrirCon(cv("cv_1"));
  base.falla = (p) => (p.tipo === "select" || p.tipo === "rpc" ? null : { status: 0 });
  await yEsperar(S, () => S.acciones.cambiarRevisionCv("cv_1", { estado: "Cerrado" }));
  assert.equal(S.estadoSync(), "error");
  assert.ok(!S.refrescarSiHaceRato(0), "con algo sin guardar no se trae nada encima");
  base.falla = null;
  S.reintentarGuardado();
  await esperarCola(S.estadoSync);
  assert.equal(S.estadoSync(), "listo");
  assert.equal(base.tabla("revisiones_cv").get("cv_1")!.estado, "Cerrado");
});

test("los cobros que se vuelven a pedir cada dos minutos tampoco deshacen lo recién marcado", async () => {
  const S = await conDemo(base);
  await S.reiniciarCarga();
  await S.cargarDeLaNube();
  const m = estadoDe(S).movimientos.find((x: E) => x.estado === "pendiente");
  assert.ok(m, "la demo trae un cobro pendiente");
  const f = frenarLecturas();
  try {
    const lectura = S.acciones.traerMovimientos();
    await respirar();
    S.acciones.marcarMovimiento(m.id, "ignorado", "prueba");
    await esperarHasta(() => !S.escrituraPendiente("movimientos", m.id));
    f.soltar();
    await lectura;
    assert.equal(estadoDe(S).movimientos.find((x: E) => x.id === m.id).estado, "ignorado");
  } finally { f.sacar(); }
});

/* La guardia: una lectura nueva que entre a la memoria sin pasar por leerDeLaNube vuelve a abrir el problema. */
test("toda lectura que entra a la memoria pasa por leerDeLaNube", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const faltan: string[] = [];
  for (const ruta of readdirSync("src", { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(ruta)) continue;
    const texto = readFileSync(`src/${ruta}`, "utf8");
    const esStore = ruta === "lib/store.ts";
    if (!esStore && !/\brecibir(DeLaNube|Comentarios|Lecturas)\(|accionesTareas\.recibir\(/.test(texto)) continue;
    texto.split("\n").forEach((linea, i) => {
      if (!/\.select\("\*"\)|traerTabla\(/.test(linea) || /leerDeLaNube/.test(linea)) return;
      /* La carga entera tiene su propia protección (ponerEncima) y los catálogos recién creados no los tocó nadie. */
      if (esStore && /TABLAS\.map\(\(t\) => traerTabla|from\("ajustes"\)|db\.from\(t\)\.select/.test(linea)) return;
      faltan.push(`src/${ruta}:${i + 1}: ${linea.trim()}`);
    });
  }
  assert.deepEqual(faltan, [], "usá leerDeLaNube (src/lib/store.ts): si no, un cambio hecho mientras esta lectura viaja vuelve al valor anterior");
});
