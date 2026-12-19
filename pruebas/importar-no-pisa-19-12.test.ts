import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { conciliarReembolsos, type ReembolsoCrudo } from "@/lib/reembolsos";

/* Aldana, 16/12: la pestaña sin datos creyó que todo era nuevo y pisó devoluciones ya decididas. */
const store = readFileSync("src/lib/store.ts", "utf8");
const vista = readFileSync("src/components/finanzas/vistas/ConciliacionVista.tsx", "utf8");
const sql = readFileSync("supabase/devoluciones-no-se-pisan.sql", "utf8");

const crudo = {
  proveedor: "stripe", referencia: "re_prueba", referenciasCobro: ["ch_prueba"], monto: 500, moneda: "USD", fecha: "2026-11-12T20:00:00.000Z",
} as ReembolsoCrudo;
const base = { ventas: [], cuotas: [], pagos: [], movimientos: [], procesadores: [], contactos: [], leads: [] };

test("con la memoria vacía, el mismo reembolso sale como nuevo y con el MISMO id: por eso pisaba al confirmado", () => {
  const una = conciliarReembolsos({ ...base, devoluciones: [] }, [crudo], "2026-11-13T00:00:00.000Z").nuevas[0];
  const otra = conciliarReembolsos({ ...base, devoluciones: [] }, [crudo], "2026-12-17T00:00:00.000Z").nuevas[0];
  assert.equal(una.id, otra.id);
  const conDatos = conciliarReembolsos({ ...base, devoluciones: [{ ...una, estado: "confirmada" }] }, [crudo], "2026-12-17T00:00:00.000Z");
  assert.equal(conDatos.nuevas.length, 0, "con lo que hay en la base, ya estaba");
  assert.equal(conDatos.yaEstaban, 1);
});

test("lo que trae una importación sólo agrega: la cola le pide a la base que lo que ya está no se toque", () => {
  assert.match(store, /tabla: "devoluciones", filas: r\.nuevas, soloNuevas: "id"/);
  assert.match(store, /tabla: "movimientos", filas: nuevos, soloNuevas: "proveedor,referencia"/);
  assert.match(store, /op\.soloNuevas \? \{ \.\.\.OPCIONES_UPSERT, onConflict: op\.soloNuevas, ignoreDuplicates: true \}/);
});

test("todo el que importa relee la base antes, y si no puede no importa nada", () => {
  const trozos = vista.split("acciones.importarMovimientos(").slice(0, -1);
  assert.equal(trozos.length >= 2, true);
  for (const antes of trozos) assert.match(antes.slice(-400), /if \(!\(await acciones\.prepararImportacion\(\)\)\)/);
});

test("la base deja como estaba una devolución que se quiere volver a crear encima", () => {
  assert.match(sql, /new\."creadoEn" is distinct from old\."creadoEn"/);
  assert.match(sql, /old\.estado = 'confirmada' and new\.estado = 'propuesta'/);
  assert.match(sql, /return old;/);
});
