import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { acciones, fijarAcceso } from "@/lib/store";
import { listasCs } from "@/lib/clientes-cs";
import { LARGO_MAXIMO_DE_OPCION, listaConOpcionNueva, OPCIONES_MAXIMAS_POR_LISTA } from "@/lib/seguimiento";
import { FOLLOW_UPS_POR_DEFECTO, grupoDeFollowUp, opcionesDeFollowUp } from "@/lib/opciones-follow-up";
import { LINK_1A1_LILI, LINK_1A1_NAHUEL, origenDeSesion } from "@/lib/links-uno-a-uno";
import type { EstadoApp } from "@/lib/types";

/* Liliana, 21/12: «en vez de pedirte que se agregue determinada opción, que yo la pueda agregar fácilmente», y las seis que le
   faltaban hoy. También los links de sus 1 a 1 y los de Nahuel en la ficha. */

const LAS_SEIS = [
  "Pausó la mentoría", "Retomó después de la pausa", "Inicia luego de la demora",
  "Agendó llamada con el mentor", "Agendó llamada con el closer", "Agendó llamada con Lili",
];

test("las seis que pidió Lili están en la lista de siempre, juntas en «Pausas y llamadas»", () => {
  for (const o of LAS_SEIS) {
    assert.ok(FOLLOW_UPS_POR_DEFECTO.includes(o), o);
    assert.equal(grupoDeFollowUp(o), "Pausas y llamadas", o);
  }
  /* Escritas como las escribió ella, también caen ahí (si alguien las suma así). */
  for (const o of ["pauso mentoria", "retoma de pausa", "Inicia luego de la demora", "agendo llamada con mentor", "agendo llamada Lili"]) {
    assert.equal(grupoDeFollowUp(o), "Pausas y llamadas", o);
  }
  /* «Agendar para resell» no es una llamada agendada: sigue en su grupo. */
  assert.equal(grupoDeFollowUp("Agendar para resell"), "Renovación y cierre");
});

test("una opción nueva se suma al final; escrita de otra forma, se usa la que ya está", () => {
  const lista = ["Onboarding", "Pausó la mentoría"];
  assert.deepEqual(listaConOpcionNueva(lista, "  Llamó   el papá "), { tipo: "nueva", valor: "Llamó el papá", lista: [...lista, "Llamó el papá"] });
  assert.deepEqual(listaConOpcionNueva(lista, "pauso la MENTORIA"), { tipo: "ya-esta", valor: "Pausó la mentoría" });
  assert.equal(listaConOpcionNueva(lista, "   ").tipo, "no");
  assert.equal(listaConOpcionNueva(lista, "x".repeat(LARGO_MAXIMO_DE_OPCION + 1)).tipo, "no");
  const llena = Array.from({ length: OPCIONES_MAXIMAS_POR_LISTA }, (_, i) => `Opción ${i}`);
  const r = listaConOpcionNueva(llena, "Una más");
  assert.equal(r.tipo, "no");
  assert.match(r.tipo === "no" ? r.motivo : "", /Ajustar listas/);
});

const estado = () => JSON.parse(acciones.exportar()) as EstadoApp;
fijarAcceso(null);

test("agregarla desde el desplegable la deja en la lista de Servicio para todos, sin perder ninguna, y no la repite", async () => {
  const r = await acciones.agregarOpcionDeServicio("followUps", "Llamó la familia");
  assert.deepEqual(r, { ok: true, valor: "Llamó la familia", nueva: true });
  const lista = listasCs(estado().ajustes.seguimiento).followUps;
  assert.equal(lista.at(-1), "Llamó la familia");
  for (const o of FOLLOW_UPS_POR_DEFECTO) assert.ok(lista.includes(o), `se perdió «${o}»`);
  /* Cae en «Otras» y se ve en el desplegable. */
  assert.ok(opcionesDeFollowUp(lista).some((o) => o.valor === "Llamó la familia" && o.grupo === "Otras"));
  /* Otra vez, escrita distinto: no se duplica. */
  const otra = await acciones.agregarOpcionDeServicio("followUps", "llamo la FAMILIA");
  assert.deepEqual(otra, { ok: true, valor: "Llamó la familia", nueva: false });
  assert.equal(listasCs(estado().ajustes.seguimiento).followUps.filter((x) => x === "Llamó la familia").length, 1);
});

test("el Follow Up se puede ampliar desde los tres lugares donde se elige", () => {
  const ficha = readFileSync("src/components/ficha/HojaServicio.tsx", "utf8");
  const tabla = readFileSync("src/components/cs/ClientesCs.tsx", "utf8");
  const registrar = readFileSync("src/components/ficha/NotaDeCharla.tsx", "utf8");
  const fichaCs = readFileSync("src/components/cs/FichaClienteCs.tsx", "utf8");
  assert.match(ficha, /onCrear=\{crearDe\(f, clave\)\}/);
  assert.match(tabla, /onCrear=\{crearDe\(f, clave\)\}/);
  assert.match(registrar, /agregarOpcionDeServicio\("followUps"/);
  assert.match(fichaCs, /agregarOpcionDeServicio\("followUps"/);
});

test("los links de 1 a 1: los dos llegan solos (Nahuel por Calendly, Lili por su Google Calendar conectado)", () => {
  assert.equal(LINK_1A1_NAHUEL.url, "https://calendly.com/nahuel-apicanta/sesion-1-a-1-nahuel");
  assert.equal(LINK_1A1_NAHUEL.llegaSolo, true);
  assert.equal(LINK_1A1_LILI.url, "https://calendar.app.google/7wHjMxK47Qwj4zf9A");
  assert.equal(LINK_1A1_LILI.llegaSolo, true);
  assert.equal(origenDeSesion("gcal:p:liliana@apicanta.com:abc"), "Google Calendar");
  assert.equal(origenDeSesion("ses_123"), "Calendly");
  assert.equal(origenDeSesion(undefined), null);
  /* La base es la que las anota: el disparador de los eventos de Google y la guarda que no deja que una pestaña vieja las borre. */
  const sql = readFileSync("supabase/sesiones-1a1-de-google.sql", "utf8");
  assert.match(sql, /create trigger google_eventos_1a1_a_ficha after insert or update on public\.google_eventos/);
  assert.match(sql, /'gcal:' \|\| e\.id/);
  assert.match(sql, /calendly\\\.com/, "las de Calendly no entran dos veces");
  assert.match(sql, /v->>'sesionId' like 'gcal:%'/, "la guarda también cuida las de Google");
  const ficha = readFileSync("src/components/ficha/HojaServicio.tsx", "utf8");
  assert.match(ficha, /<LinkParaAgendar link=\{LINK_1A1_NAHUEL\} \/>/);
  assert.match(ficha, /<LinkParaAgendar link=\{LINK_1A1_LILI\} \/>/);
});
