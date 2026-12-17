import test from "node:test";
import assert from "node:assert/strict";
import { csvParaLlamar, esNumeroDeEmpresa, listaParaLlamar, type DatosParaLlamar } from "@/lib/lista-para-llamar";
import { unionesDeRegistros } from "@/lib/whatsapp";
import type { RegistroForm } from "@/lib/registros-webinar";

/* La lista para el call caller (Santi, 17/12): todo el grupo de WhatsApp, se haya anotado o no,
   menos los que ya agendaron para este webinar o ya compraron. */

const WEBINAR = "2026-12-16T22:00:00.000Z";
const reg = (p: Partial<RegistroForm> & { id: string; email: string }): RegistroForm =>
  ({ respuestas: [], contactado: false, descartados: [], origen: "landing", ...p }) as RegistroForm;

function datos(p: Partial<DatosParaLlamar> = {}): DatosParaLlamar {
  const registros = p.registros ?? [];
  const dentro = p.dentro ?? [];
  return {
    webinarFecha: WEBINAR, dentro, ocultos: 0, registros, uniones: unionesDeRegistros(registros, dentro),
    contactos: [], leads: [], sesiones: [], ventas: [], incluirAnotados: false, ...p,
  };
}

test("entran todos los del grupo, también los que no se anotaron, con el 9 de los celulares argentinos", () => {
  const registros = [reg({ id: "r1", email: "ana@x.com", nombre: "Ana Pérez", telefono: "11 5555-1234", pais: "Argentina" })];
  const { filas, resumen } = listaParaLlamar(datos({ registros, dentro: ["5491155551234", "59899123456"] }));
  assert.equal(resumen.enGrupo, 2);
  assert.equal(resumen.quedan, 2);
  const ana = filas.find((f) => f.nombre === "Ana Pérez")!;
  assert.equal(ana.telefono, "+5491155551234");
  assert.equal(ana.seAnoto, true);
  const otro = filas.find((f) => !f.seAnoto)!;
  assert.equal(otro.telefono, "+59899123456");
  assert.equal(otro.nombre, "");
});

test("sale quien agendó para este webinar (por teléfono o por mail), aunque haya cancelado", () => {
  const registros = [reg({ id: "r1", email: "ana@x.com", telefono: "+54 9 11 5555-1234" })];
  const { resumen } = listaParaLlamar(datos({
    registros, dentro: ["5491155551234", "5491144443333"],
    contactos: [{ id: "c1", nombre: "Ana", email: "ANA@x.com" }, { id: "c2", nombre: "Beto", email: "", telefono: "+54 9 11 4444-3333" }],
    sesiones: [
      { contactoId: "c1", creadoEn: "2026-12-17T10:00:00.000Z", inicia: "2026-12-18T15:00:00.000Z" },
      { leadId: "l9", contactoId: "c2", creadoEn: "2026-12-10T10:00:00.000Z", inicia: "2026-12-12T15:00:00.000Z" },
    ],
  }));
  assert.equal(resumen.agendaron, 2);
  assert.equal(resumen.quedan, 0);
});

test("una agenda vieja (de otro lanzamiento) no lo saca; una compra, sí, aunque sea vieja", () => {
  const { resumen, filas } = listaParaLlamar(datos({
    dentro: ["5491144443333", "5491122221111"],
    leads: [
      { id: "l1", nombre: "Beto", email: "b@x.com", telefono: "1144443333", pais: "Argentina" },
      { id: "l2", nombre: "Caro", email: "c@x.com", telefono: "+5491122221111" },
    ],
    sesiones: [{ leadId: "l1", creadoEn: "2026-06-01T10:00:00.000Z", inicia: "2026-06-02T10:00:00.000Z" }],
    ventas: [{ contactoId: "l2", estado: "activa" }],
  }));
  assert.equal(resumen.compraron, 1);
  assert.equal(resumen.agendaron, 0);
  assert.deepEqual(filas.map((f) => f.nombre), ["Beto"]);
});

test("una venta cancelada no lo saca", () => {
  const { resumen } = listaParaLlamar(datos({
    dentro: ["5491122221111"], leads: [{ id: "l2", nombre: "Caro", email: "c@x.com", telefono: "+5491122221111" }],
    ventas: [{ contactoId: "l2", estado: "cancelada" }],
  }));
  assert.equal(resumen.quedan, 1);
});

test("con el interruptor se suman los anotados que no entraron al grupo; sin él sólo se cuentan", () => {
  const registros = [
    reg({ id: "r1", email: "a@x.com", nombre: "Ana", telefono: "+5491155551234" }),
    reg({ id: "r2", email: "d@x.com", nombre: "Dani", telefono: "+5491166667777" }),
    reg({ id: "r3", email: "e@x.com", nombre: "Sin tel" }),
  ];
  const sin = listaParaLlamar(datos({ registros, dentro: ["5491155551234"] }));
  assert.equal(sin.resumen.anotadosFuera, 1);
  assert.equal(sin.resumen.quedan, 1);
  const con = listaParaLlamar(datos({ registros, dentro: ["5491155551234"], incluirAnotados: true }));
  assert.equal(con.resumen.quedan, 2);
  const dani = con.filas.find((f) => f.nombre === "Dani")!;
  assert.equal(dani.enGrupo, false);
  assert.equal(dani.telefono, "+5491166667777");
});

test("un número aparece una sola vez aunque se haya anotado dos veces", () => {
  const registros = [
    reg({ id: "r1", email: "a@x.com", nombre: "Ana", telefono: "+5491155551234" }),
    reg({ id: "r2", email: "a2@x.com", nombre: "Ana bis", telefono: "011 15 5555-1234", pais: "Argentina" }),
  ];
  const { filas } = listaParaLlamar(datos({ registros, dentro: ["5491155551234"], incluirAnotados: true }));
  assert.equal(filas.length, 1);
});

test("el CSV lleva nombre, teléfono con +, mail, país y de dónde salió", () => {
  const csv = csvParaLlamar([{ clave: "5491155551234", telefono: "+5491155551234", nombre: "Ana", email: "a@x.com", pais: "Argentina", enGrupo: true, seAnoto: false }]);
  const [cab, fila] = csv.split(/\r?\n/);
  assert.match(cab, /Nombre.*Teléfono.*Email.*País.*Está en el grupo.*Se anotó/);
  assert.match(fila, /Ana.*\+5491155551234.*a@x\.com.*Argentina.*Sí.*No/);
});

test("salen los números que no son leads: los del equipo (en muchos webinars) y los 0800 de empresas de EE.UU.", () => {
  const { filas, resumen } = listaParaLlamar(datos({
    dentro: ["5491130033730", "18556030088", "5491155551234", "18005551234"],
    habituales: ["5491130033730"],
  }));
  assert.equal(resumen.noSonLeads, 3);
  assert.deepEqual(filas.map((f) => f.clave), ["5491155551234"]);
});

test("un celular de EE.UU. común no es número de empresa", () => {
  assert.equal(esNumeroDeEmpresa("13055551234"), false);
  assert.equal(esNumeroDeEmpresa("18556030088"), true);
  assert.equal(esNumeroDeEmpresa("5491185561234"), false);
});

test("el equipo se saca aunque esté anotado con el formulario", () => {
  const registros = [reg({ id: "r1", email: "test@x.com", nombre: "Test", telefono: "+5491130033730" })];
  const { resumen } = listaParaLlamar(datos({ registros, dentro: ["5491130033730"], habituales: ["5491130033730"], incluirAnotados: true }));
  assert.equal(resumen.noSonLeads, 1);
  assert.equal(resumen.quedan, 0);
});

test("el servidor marca como del equipo a quien está en los grupos de 10 webinars o más", async () => {
  const { RepoMemoria, datosDeWebinar } = await import("@/lib/whatsapp-servidor");
  const repo = new RepoMemoria();
  for (let i = 0; i < 10; i++) {
    await repo.guardarGrupo({ id: `g${i}`, nombre: `Taller ${i}` });
    await repo.atarGrupo(`g${i}`, `w${i}`).catch(() => undefined);
    await repo.guardarMiembros([{ grupoId: `g${i}`, telefono: "5491130033730", dentro: true, entro: null, salio: null }]);
  }
  await repo.guardarMiembros([{ grupoId: "g9", telefono: "5491155551234", dentro: true, entro: null, salio: null }]);
  const habituales = await repo.leerHabituales();
  assert.deepEqual([...habituales], ["5491130033730"]);
  const r = await datosDeWebinar(repo, "prueba-local", "w9");
  assert.deepEqual(r.habituales, ["5491130033730"]);
  assert.equal(r.dentro.length, 2);
});
