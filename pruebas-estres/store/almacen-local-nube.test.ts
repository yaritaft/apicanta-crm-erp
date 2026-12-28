/* Estrés del almacén, frente 3: la copia que queda en el navegador cuando hay nube (src/lib/copia-local.ts).

   Sirve para tener algo que mirar al abrir mientras llega la base. Tiene que:
   - no llevar lo que sólo ven los dueños (honorarios, liquidaciones) ni claves de otros servicios;
   - mostrarse sólo a quien la guardó, con los mismos permisos, y decir de cuándo es;
   - no pasar nunca por el dato de ahora: se va al llegar la base y mientras está no se guarda nada;
   - borrarse al salir y no volver a escribirse hasta recargar;
   - no romper la app si el navegador no deja escribir (sin lugar, modo privado). */
import test from "node:test";
import assert from "node:assert/strict";
import { BaseFalsa, esperarCola, instalar } from "./_nube";
import { instalarNavegador } from "./_navegador";
import { conDemo, estadoDe } from "./_escenas";
import { storeNuevo, type Store } from "./_fresco";
import { CopiaFalsa, entrar } from "./_copia";
import { EDAD_MAXIMA } from "@/lib/copia-local";
import { rechazoDe } from "@/lib/rechazos";
import { ACCESO_DUENO, type MiAcceso } from "@/lib/permisos";
import type { E } from "./_acciones";

const navegador = instalarNavegador();
const base = new BaseFalsa();
instalar(base);
await conDemo(base);
const FOTO = base.foto();
const CLAVE_NUBE = "apicanta.erp.nube.v1", CLAVE_VIEJA = "apicanta.erp.v1";
const CLOSER: MiAcceso = { tipo: "closer", nombre: "Closer", areas: { crm: "editar" } as MiAcceso["areas"], soloLoSuyo: true };
let copia = new CopiaFalsa();

const limpio = () => { base.restaurar(FOTO); navegador.clear(); navegador.roto = false; copia = new CopiaFalsa(); entrar("u1"); };
/** Abrir la app: un store nuevo, con la copia que haya. */
const abrir = async (acceso: MiAcceso | null = ACCESO_DUENO): Promise<Store> => {
  const S = await storeNuevo();
  S.usarAlmacenDeCopia(copia);
  S.fijarAcceso(acceso);
  return S;
};
/** Abrir, traer todo y dejar la copia escrita. */
const conCopia = async (): Promise<Store> => {
  limpio();
  const S = await abrir();
  await S.cargarDeLaNube();
  await S.guardarCopiaYa();
  assert.ok(copia.copia, "quedó la copia");
  return S;
};
const respiro = () => new Promise((r) => setTimeout(r, 5));
/** Segunda apertura con la base frenada: lo que se ve mientras no contesta. */
const segunda = async (acceso: MiAcceso | null = ACCESO_DUENO) => {
  let soltar = () => {};
  base.compuerta = new Promise<void>((r) => { soltar = r; });
  const S = await abrir(acceso);
  const carga = S.cargarDeLaNube();
  await respiro();
  return { S, llegaLaBase: async () => { soltar(); base.compuerta = null; await carga; } };
};

test("la segunda apertura muestra los datos antes de que conteste la base, y dice de cuándo son", async () => {
  const antes = await conCopia();
  const { S, llegaLaBase } = await segunda();
  assert.equal(S.estadoSync(), "cargando");
  assert.equal(S.datosDeLaApp(), "si");
  assert.equal(S.copiaALaVista()?.traidoEn, antes.ultimaCargaDeLaNube(), "la hora es la de los datos, no la de ahora");
  assert.equal(S.ultimaCargaDeLaNube(), 0, "la copia no cuenta como traída de la base");
  assert.equal(estadoDe(S).leads.length, estadoDe(antes).leads.length);
  await llegaLaBase();
  assert.equal(S.copiaALaVista(), null, "con la base, la copia se va");
  assert.equal(S.estadoSync(), "listo", S.errorSync());
});

test("sin copia no se afirma nada: sigue «trayendo»", async () => {
  limpio();
  const { S, llegaLaBase } = await segunda();
  assert.equal(S.datosDeLaApp(), "trayendo");
  assert.equal(S.copiaALaVista(), null);
  await llegaLaBase();
  assert.equal(S.datosDeLaApp(), "si");
});

test("si la base falla, queda la copia con su hora y no se hace pasar por lo de ahora", async () => {
  await conCopia();
  base.falla = () => ({ status: 500, body: { message: "caída" } });
  const S = await abrir();
  await S.cargarDeLaNube();
  await respiro();
  assert.equal(S.estadoSync(), "error");
  assert.ok(S.copiaALaVista());
  assert.ok(estadoDe(S).leads.length > 0);
  /* volver a probar */
  base.falla = null;
  S.reiniciarCarga();
  await S.cargarDeLaNube();
  assert.equal(S.copiaALaVista(), null);
});

test("si la base contesta primero, la copia que llega tarde no la pisa", async () => {
  await conCopia();
  const l = copia.copia!.datos.leads![0];
  base.tabla("leads").get(l.id)!.notas = "lo de ahora";
  let soltar = () => {};
  copia.compuerta = new Promise<void>((r) => { soltar = r; });
  const S = await abrir();
  await S.cargarDeLaNube();
  soltar();
  await respiro();
  assert.equal(S.copiaALaVista(), null);
  assert.equal(estadoDe(S).leads.find((x: E) => x.id === l.id).notas, "lo de ahora");
});

test("mirando la copia no se guarda nada: la base queda como estaba, la pantalla vuelve y queda dicho que no entró", async () => {
  await conCopia();
  const l = copia.copia!.datos.leads![0];
  base.tabla("leads").get(l.id)!.notas = "lo cambió otro";
  const { S, llegaLaBase } = await segunda();
  const avisos: string[] = [];
  S.alNegarseEscritura((_t, motivo) => { avisos.push(motivo ?? ""); });
  S.acciones.actualizar("leads", l.id, { notas: "sobre un dato viejo" } as never, "x");
  await respiro();
  assert.equal(estadoDe(S).leads.find((x: E) => x.id === l.id).notas ?? null, l.notas ?? null, "la pantalla vuelve a la copia");
  assert.ok(avisos.includes(S.TODAVIA_TRAYENDO));
  assert.equal(rechazoDe("leads", l.id), S.TODAVIA_TRAYENDO);
  await llegaLaBase();
  assert.equal(base.peticiones("update").length + base.peticiones("upsert").length, 0);
  assert.equal(estadoDe(S).leads.find((x: E) => x.id === l.id).notas, "lo cambió otro");
  /* con la base ya se puede */
  S.acciones.actualizar("leads", l.id, { notas: "ahora sí" } as never, "x");
  await esperarCola(S.estadoSync);
  assert.equal(base.tabla("leads").get(l.id)!.notas, "ahora sí");
});

test("lo que se tocó mirando la copia no se escribe en la copia", async () => {
  await conCopia();
  const { S, llegaLaBase } = await segunda();
  const n = copia.escrituras.length;
  S.acciones.actualizar("leads", estadoDe(S).leads[0].id, { notas: "no" } as never, "x");
  await S.guardarCopiaYa();
  assert.equal(copia.escrituras.length, n);
  await llegaLaBase();
});

test("no lleva sueldos, liquidaciones ni claves, y sí lo de Meta (sin eso el Dashboard daría ceros)", async () => {
  limpio();
  const S = await abrir();
  await S.cargarDeLaNube();
  const m = estadoDe(S).equipo[0];
  S.acciones.guardarEsquema({ id: `hon_${m.id}`, miembroId: m.id, conceptos: [{ id: "c", tipo: "fijo", nombre: "SUELDO SECRETO", moneda: "USD", monto: 5000 }], categoriaGasto: "Equipo", actualizadoEn: "" } as never, "yo");
  S.acciones.agregarExtraLiquidacion("2026-10", { id: "ext_1", miembroId: m.id, concepto: "ADELANTO SECRETO", monto: -100, moneda: "USD" });
  S.acciones.ajustesSilencioso({ metaToken: "CLAVE SECRETA", calendlyToken: "CLAVE SECRETA" } as never);
  S.acciones.importarMeta({ campaigns: [{ id: "c1", nombre: "C", objetivo: "L", estado: "ACTIVE" }], adsets: [], ads: [], insights: [] } as never);
  await esperarCola(S.estadoSync);
  await S.guardarCopiaYa();
  assert.equal(estadoDe(S).honorarios.length, 1, "en memoria están");
  const d = copia.copia!.datos;
  assert.ok(!("honorarios" in d) && !("liquidaciones" in d));
  const conSecreto = Object.entries(d).filter(([, v]) => JSON.stringify(v).includes("SECRET"));
  assert.deepEqual(conSecreto.map(([k, v]) => [k, Array.isArray(v) ? v.filter((x) => JSON.stringify(x).includes("SECRET")) : "(objeto)"]), [], "quedó algo reservado escrito en el navegador");
  assert.ok(d.campaigns!.some((c) => c.metaId === "c1"));
  const R = await segunda();
  assert.deepEqual([estadoDe(R.S).honorarios, estadoDe(R.S).liquidaciones], [[], []]);
  await R.llegaLaBase();
});

test("lo demás de la copia es lo de memoria, y sólo se vuelve a escribir lo que cambió", async () => {
  const S = await conCopia();
  S.acciones.actualizar("leads", estadoDe(S).leads[0].id, { notas: "nota ñ" } as never, "x");
  await esperarCola(S.estadoSync);
  await S.guardarCopiaYa();
  const ultima = copia.escrituras.at(-1)!;
  assert.ok(ultima.includes("leads") && !ultima.includes("ventas") && !ultima.includes("adInsights"), ultima.join());
  const e = estadoDe(S), d = copia.copia!.datos as E;
  for (const k of Object.keys(e).filter((x) => !["honorarios", "liquidaciones", "ajustes"].includes(x))) assert.deepEqual(JSON.parse(JSON.stringify(d[k])), e[k], `la copia de ${k} no es la de memoria`);
  const n = copia.escrituras.length;
  await S.guardarCopiaYa();
  assert.equal(copia.escrituras.length, n, "sin cambios no se escribe");
});

test("lo que la base todavía no aceptó no va a la copia", async () => {
  const S = await conCopia();
  base.falla = (p) => (p.tipo === "select" ? null : { status: 0 });
  S.acciones.actualizar("leads", estadoDe(S).leads[0].id, { notas: "sin internet" } as never, "x");
  await esperarCola(S.estadoSync).catch(() => {});
  await S.guardarCopiaYa();
  assert.ok(!JSON.stringify(copia.copia).includes("sin internet"));
  /* vuelve internet: la cola se vacía (si no, el reloj de la copia seguiría esperándola) */
  base.falla = null;
  S.reintentarGuardado();
  await esperarCola(S.estadoSync);
});

test("otra persona en la misma compu no ve la copia, y se borra", async () => {
  await conCopia();
  entrar("u2");
  const { S, llegaLaBase } = await segunda();
  assert.equal(S.copiaALaVista(), null);
  assert.equal(estadoDe(S).leads.length, 0);
  assert.equal(copia.copia, null);
  await llegaLaBase();
});

test("si entra otra persona sin recargar, lo de la anterior sale de la pantalla antes de que conteste la base", async () => {
  const S = await conCopia();
  entrar("u2");
  let soltar = () => {};
  base.compuerta = new Promise<void>((r) => { soltar = r; });
  S.reiniciarCarga();
  const carga = S.cargarDeLaNube();
  await respiro();
  assert.equal(estadoDe(S).leads.length, 0);
  assert.equal(S.datosDeLaApp(), "trayendo");
  assert.equal(copia.copia, null);
  soltar(); base.compuerta = null;
  await carga;
  assert.ok(estadoDe(S).leads.length > 0);
});

test("a la misma persona con otros permisos no se le muestra lo que veía antes, y se borra", async () => {
  await conCopia();
  const { S, llegaLaBase } = await segunda(CLOSER);
  assert.equal(S.copiaALaVista(), null);
  assert.equal(estadoDe(S).ventas.length, 0);
  assert.equal(copia.copia, null);
  await llegaLaBase();
});

test("hasta saber qué puede ver, la copia espera", async () => {
  await conCopia();
  const { S, llegaLaBase } = await segunda(null);
  assert.equal(S.copiaALaVista(), null);
  assert.equal(S.datosDeLaApp(), "trayendo");
  S.fijarAcceso(ACCESO_DUENO);
  assert.ok(S.copiaALaVista());
  await llegaLaBase();
});

test("le sacaron el acceso: la base dice que no entra, la pantalla queda vacía y la copia se borra", async () => {
  await conCopia();
  base.puedeEntrar = false;
  const S = await abrir();
  await S.cargarDeLaNube();
  await respiro();
  assert.equal(S.estadoSync(), "error");
  assert.equal(S.copiaALaVista(), null);
  assert.equal(estadoDe(S).leads.length, 0);
  assert.equal(copia.copia, null);
});

test("una copia de más de un día, de otra versión o con la hora adelantada no se muestra y se borra", async () => {
  for (const romper of [
    (m: E) => { m.traidoEn = Date.now() - EDAD_MAXIMA - 1000; },
    (m: E) => { m.traidoEn = Date.now() + 3_600_000; },
    (m: E) => { m.version = 0; },
  ]) {
    await conCopia();
    romper(copia.copia!.meta);
    const { S, llegaLaBase } = await segunda();
    assert.equal(S.copiaALaVista(), null);
    assert.equal(copia.copia, null);
    await llegaLaBase();
  }
});

test("al salir se borra y no se vuelve a escribir hasta recargar la página", async () => {
  const S = await conCopia();
  await S.olvidarCopiaLocal();
  assert.equal(copia.copia, null);
  S.acciones.actualizar("leads", estadoDe(S).leads[0].id, { notas: "otro usuario" } as never, "x");
  await esperarCola(S.estadoSync);
  await S.guardarCopiaYa();
  assert.equal(copia.copia, null, "lo que vio esta sesión no tiene que quedar para el que entre después");
  const R = await abrir();
  await R.cargarDeLaNube();
  await R.guardarCopiaYa();
  assert.ok(copia.copia, "recargar la página vuelve a escribir");
});

test("salir mientras se está escribiendo tampoco deja nada", async () => {
  limpio();
  const S = await abrir();
  await S.cargarDeLaNube();
  const escribiendo = S.guardarCopiaYa();
  await S.olvidarCopiaLocal();
  await escribiendo;
  assert.equal(copia.copia, null);
});

test("dos pestañas: la de datos más viejos no pisa la copia de la más nueva, y la más nueva la escribe entera", async () => {
  const A = await conCopia();
  await respiro();
  const B = await abrir();
  await B.cargarDeLaNube();
  await B.guardarCopiaYa();
  assert.ok(copia.escrituras.at(-1)!.includes("ventas"), "B no mezcla lo suyo con lo de A");
  const deB = copia.copia!.meta.traidoEn;
  A.acciones.actualizar("leads", estadoDe(A).leads[0].id, { notas: "desde la vieja" } as never, "x");
  await esperarCola(A.estadoSync);
  await A.guardarCopiaYa();
  assert.equal(copia.copia!.meta.traidoEn, deB);
  assert.ok(!JSON.stringify(copia.copia).includes("desde la vieja"));
});

test("sin lugar para escribir, la app sigue y no queda una copia vieja", async () => {
  const S = await conCopia();
  const borrar = copia.borrar.bind(copia);
  copia.escribir = async () => { throw new Error("QuotaExceededError"); };
  copia.borrar = borrar;
  const l = estadoDe(S).leads[1];
  S.acciones.actualizar("leads", l.id, { notas: "sin lugar" } as never, "x");
  await esperarCola(S.estadoSync);
  await S.guardarCopiaYa();
  assert.equal(base.tabla("leads").get(l.id)!.notas, "sin lugar");
  assert.equal(copia.copia, null);
});

test("en modo privado (nada se puede leer ni escribir) la app abre, guarda, carga y sale igual", async () => {
  limpio();
  navegador.roto = true;
  copia.roto = true;
  try {
    const S = await abrir();
    await S.cargarDeLaNube();
    assert.equal(S.estadoSync(), "listo", S.errorSync());
    S.acciones.actualizar("leads", estadoDe(S).leads[0].id, { notas: "privado" } as never, "x");
    await esperarCola(S.estadoSync);
    await S.guardarCopiaYa();
    await S.olvidarCopiaLocal();
    assert.equal(base.tabla("leads").get(estadoDe(S).leads[0].id)!.notas, "privado");
  } finally { navegador.roto = false; }
});

test("las copias de antes, en localStorage, se borran sin leerse", async () => {
  limpio();
  navegador.datos.set(CLAVE_NUBE, "{}");
  navegador.datos.set(CLAVE_VIEJA, "{}");
  const S = await abrir();
  assert.equal(estadoDe(S).leads.length, 0);
  assert.ok(!navegador.datos.has(CLAVE_NUBE) && !navegador.datos.has(CLAVE_VIEJA));
});

test("una copia a la que le faltan colecciones (de una versión anterior) se completa, y sin etapas usa las de siempre", async () => {
  await conCopia();
  const d = copia.copia!.datos as E;
  for (const k of ["devoluciones", "arqueos", "traspasos", "comentarios", "tiposCuenta"]) delete d[k];
  d.etapas = [];
  const { S, llegaLaBase } = await segunda();
  const e = estadoDe(S);
  for (const k of ["devoluciones", "arqueos", "traspasos", "comentarios"]) assert.ok(Array.isArray(e[k]), `${k} no es una lista`);
  assert.ok(e.etapas.length > 0);
  await llegaLaBase();
});

test("una base nueva no se siembra con la copia de una que ya no está", async () => {
  await conCopia();
  base.vaciar();
  const S = await abrir();
  await S.cargarDeLaNube();
  assert.equal(base.filas("ventas").length, 0);
  assert.equal(base.filas("leads").length, 0);
});
