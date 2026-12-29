import test from "node:test";
import assert from "node:assert/strict";
import { esNada, esReservada, sinCodigos } from "../src/agente.mjs";
import { enLista } from "../src/config.mjs";
import { memoriaPara, olvidar, recordar } from "../src/memoria.mjs";
const r = (usadas, tablas = [], archivos = []) => esReservada({ usadas, tablas, archivos });

test("en un canal sólo se ve lo de tareas: números, agendas, canales, contratos y lo que no esté en la lista van en privado", () => {
  assert.equal(r(["consultar", "editar_tarea"], ["tareas"]), false);
  for (const h of ["numeros_erp", "ver_agenda", "buscar_eventos", "buscar_en_canales", "contrato_de_cliente", "ver_feedback", "ver_recordatorios", "herramienta_nueva"]) assert.equal(r([h]), true, h);
  assert.equal(r(["consultar"], ["tareas"]), true, "el listado de tareas de alguien es para esa persona");
  assert.equal(r(["consultar"], ["cuotas"]), true); assert.equal(r([], [], [{}]), true); assert.equal(r(["numeros_erp (error)"]), false);
});
test("con mails en la lista, ponerse el nombre de Manu en Slack no da permisos de dirección", () => {
  assert.equal(enLista(["manu@x.test"], { nombre: "Manuel Pérez", mail: "otro@x.test" }), false);
  assert.equal(enLista(["manu@x.test"], { nombre: "Cualquiera", mail: "manu@x.test" }), true);
  assert.equal(enLista(["manu@x.test"], { nombre: "manu@x.test", mail: "" }), false);
});
test("los códigos internos no le llegan a nadie", () => {
  const ctx = { codigo: new Map([["p3", "U3"]]), equipoSlack: [{ id: "U3", nombre: "Ana Uno" }] };
  assert.equal(sinCodigos(ctx, "@p3 de parte de p3 (p3), y p99"), "Ana de parte de Ana, y p99");
  assert.equal(sinCodigos(ctx, "@p3 hola", true), "<@U3> hola");
});
test("«NADA» no es un mensaje", () => { for (const t of ["NADA", "nada.", "*NADA*", " "]) assert.ok(esNada(t)); assert.ok(!esNada("nada vencido hoy")); });
test("lo que otro dijo de alguien no entra en su charla, y sin ser dirección no se borran decisiones", () => {
  recordar({ tipo: "persona", slackId: "U77", texto: "llega tarde a las reuniones (lo dijo Manu)" }); recordar({ tipo: "persona", slackId: "U77", texto: "prefiere audios cortos" });
  assert.doesNotMatch(memoriaPara({ slackIds: ["U77"], quienEscribe: "U77" }), /llega tarde/); assert.match(memoriaPara({ slackIds: ["U77"], quienEscribe: "U77" }), /audios cortos/);
  assert.match(memoriaPara({ slackIds: ["U77"], quienEscribe: "U1", conDecisiones: true }), /llega tarde/);
  recordar({ tipo: "decision", texto: "cerramos los viernes a las tres" }); olvidar({ slackId: "U77", texto: "cerramos los viernes a las tres", soloPersona: true });
  assert.match(memoriaPara({ conDecisiones: true }), /cerramos los viernes/);
});
