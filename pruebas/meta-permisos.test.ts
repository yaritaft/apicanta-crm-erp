import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_APICANTA, armarDiagnostico, avisosDeMeta, PERMISOS_REQUERIDOS, permisosNombrados, porQueNoSirve, queSeRompe, resumenDeProblemas,
  type DebugToken,
} from "../src/lib/meta-permisos";

/* Los permisos que tenía el token de ApicantaSoftware el 10/12 (cron_estado de WhatsApp): todo menos los dos de los formularios. */
const DEL_10_12 = [
  "ads_management", "ads_read", "business_management", "catalog_management", "manage_app_solution", "pages_manage_ads",
  "pages_read_engagement", "pages_show_list", "public_profile", "threads_business_basic", "whatsapp_business_manage_events",
  "whatsapp_business_management", "whatsapp_business_messaging",
];
const token = (o: Partial<DebugToken> = {}): DebugToken => ({
  is_valid: true, type: "SYSTEM_USER", app_id: APP_APICANTA, application: "Apicanta", expires_at: 0, scopes: [...PERMISOS_REQUERIDOS], ...o,
});

test("el token del 10/12: faltan justo leads_retrieval y pages_manage_metadata, y se rompen sólo los formularios", () => {
  const dx = armarDiagnostico(token({ scopes: DEL_10_12 }), ["Yari Taft"], APP_APICANTA);
  assert.equal(dx.ok, false);
  assert.deepEqual(dx.faltan, ["leads_retrieval", "pages_manage_metadata"]);
  assert.deepEqual(queSeRompe(dx), ["formularios"]);
  assert.match(resumenDeProblemas(dx)[0], /faltan 2 permisos: leads_retrieval, pages_manage_metadata/);
  assert.equal(dx.token.vence, null, "expires_at 0 = no vence");
});

test("con todos los permisos y la página, está bien y no avisa", () => {
  const dx = armarDiagnostico(token(), ["Yari Taft"], APP_APICANTA);
  assert.equal(dx.ok, true);
  assert.deepEqual(dx.faltan, []);
  assert.deepEqual(avisosDeMeta(dx, ["a@b.com"], "20261210", (s) => s), []);
});

test("sin página asignada no está bien aunque tenga todos los permisos", () => {
  const dx = armarDiagnostico(token(), [], APP_APICANTA);
  assert.equal(dx.ok, false);
  assert.deepEqual(queSeRompe(dx), ["formularios"]);
  assert.match(resumenDeProblemas(dx).join(" "), /ninguna página/);
});

test("un token de otra app (el de WhatsApp de Yari) no sirve aunque tenga permisos: se rompe todo", () => {
  const dx = armarDiagnostico(token({ app_id: "1180940744620124", application: "Yari Taft Asistente" }), ["Yari Taft"], APP_APICANTA);
  assert.equal(dx.ok, false);
  assert.equal(dx.token.deOtraApp, true);
  assert.ok(dx.permisos.every((p) => !p.tiene));
  assert.deepEqual(queSeRompe(dx), ["anuncios", "formularios", "whatsapp"]);
  assert.match(resumenDeProblemas(dx)[0], /Yari Taft Asistente/);
});

test("un token vencido o revocado: el diagnóstico lo dice", () => {
  const dx = armarDiagnostico({ is_valid: false, error: { message: "Session has expired" } }, [], APP_APICANTA);
  assert.equal(dx.ok, false);
  assert.equal(dx.token.valido, false);
  assert.equal(resumenDeProblemas(dx)[0], "Session has expired");
});

test("la campanita: un aviso por dueño y por día, sin repetir mails, y dice qué se rompe", () => {
  const dx = armarDiagnostico(token({ scopes: DEL_10_12 }), ["Yari Taft"], APP_APICANTA);
  const filas = avisosDeMeta(dx, ["Juan@x.com", "juan@x.com ", "yari@x.com", "", "sin-arroba"], "20261210", (s) => s.replace(/\W/g, ""));
  assert.equal(filas.length, 2);
  assert.deepEqual(filas.map((f) => f.id), ["av_meta_permisos_20261210_juanxcom", "av_meta_permisos_20261210_yarixcom"]);
  assert.equal(filas[0].tipo, "meta");
  assert.equal(filas[0].titulo, "Meta: faltan permisos para los formularios");
  assert.match(filas[0].cuerpo, /leads_retrieval, pages_manage_metadata/);
  assert.ok(filas[0].cuerpo.length <= 400);
});

test("los errores de Meta: se sacan los permisos que nombra", () => {
  assert.deepEqual(permisosNombrados("(#200) Requires pages_manage_metadata permission to manage the object"), ["pages_manage_metadata"]);
  assert.deepEqual(permisosNombrados("To subscribe to the leadgen field, one of these permissions is needed: leads_retrieval"), ["leads_retrieval"]);
  assert.deepEqual(permisosNombrados("Unsupported get request"), []);
});

test("antes de cargar un token: frena el de otra app, el de persona, el vencido y el que no tiene todo", () => {
  assert.equal(porQueNoSirve(token(), APP_APICANTA), null);
  assert.match(porQueNoSirve(token({ app_id: "1180940744620124", application: "Yari Taft Asistente" }), APP_APICANTA)!, /Yari Taft Asistente/);
  assert.match(porQueNoSirve(token({ type: "USER" }), APP_APICANTA)!, /usuario del sistema/);
  assert.match(porQueNoSirve(token({ is_valid: false }), APP_APICANTA)!, /no es válido/);
  assert.match(porQueNoSirve({ error: { message: "Malformed access token" } }, APP_APICANTA)!, /Malformed/);
  assert.match(porQueNoSirve(token({ scopes: DEL_10_12 }), APP_APICANTA)!, /leads_retrieval, pages_manage_metadata/);
  assert.equal(porQueNoSirve(null, APP_APICANTA), "Meta no lo reconoce.");
});

test("la lista incluye lo que usa cada parte de la app", () => {
  for (const p of ["ads_read", "ads_management", "business_management", "leads_retrieval", "pages_manage_metadata", "whatsapp_business_management"]) {
    assert.ok(PERMISOS_REQUERIDOS.includes(p), p);
  }
});
