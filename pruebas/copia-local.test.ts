import test from "node:test";
import assert from "node:assert/strict";
import { copiaSirve, EDAD_MAXIMA, firmaDePermisos, queEscribir, VERSION_COPIA, type MetaCopia } from "@/lib/copia-local";
import { deCuandoSon } from "@/lib/de-cuando";
import { ACCESO_DUENO, type MiAcceso } from "@/lib/permisos";

const AHORA = new Date(2026, 11, 28, 9, 0).getTime();
const meta = (x: Partial<MetaCopia> = {}): MetaCopia => ({ version: VERSION_COPIA, uid: "u1", permisos: "p", traidoEn: AHORA - 1000, escritura: "e1", ...x });

test("la copia sirve sólo a su dueño, con la versión de ahora y de no más de un día", () => {
  assert.ok(copiaSirve(meta(), "u1", AHORA));
  assert.ok(!copiaSirve(undefined, "u1", AHORA));
  assert.ok(!copiaSirve(meta(), "u2", AHORA));
  assert.ok(!copiaSirve(meta({ version: VERSION_COPIA + 1 }), "u1", AHORA));
  assert.ok(copiaSirve(meta({ traidoEn: AHORA - EDAD_MAXIMA }), "u1", AHORA));
  assert.ok(!copiaSirve(meta({ traidoEn: AHORA - EDAD_MAXIMA - 1 }), "u1", AHORA));
  assert.ok(!copiaSirve(meta({ traidoEn: AHORA + 3_600_000 }), "u1", AHORA));
});

test("la firma de los permisos no depende del orden y cambia con cualquier permiso", () => {
  const a: MiAcceso = { tipo: "closer", nombre: "Closer", areas: { crm: "editar", ventas: "ver" } as MiAcceso["areas"], soloLoSuyo: true };
  const mismo: MiAcceso = { soloLoSuyo: true, areas: { ventas: "ver", crm: "editar" } as MiAcceso["areas"], nombre: "Closer", tipo: "closer", miembroId: undefined };
  assert.equal(firmaDePermisos(a), firmaDePermisos(mismo));
  for (const otro of [ACCESO_DUENO, { ...a, soloLoSuyo: false }, { ...a, veTodosLosLeads: true }, { ...a, miembroId: "eq_1" }, { ...a, areas: { crm: "editar" } as MiAcceso["areas"] }]) {
    assert.notEqual(firmaDePermisos(a), firmaDePermisos(otro));
  }
});

test("qué se escribe: todo si lo que hay no lo dejó esta pestaña, sólo cambios si sí, y nada si otra tiene datos más nuevos", () => {
  const nueva = meta({ escritura: "e2" });
  assert.equal(queEscribir(undefined, nueva, null), "todo");
  assert.equal(queEscribir(meta(), nueva, "e1"), "cambios");
  assert.equal(queEscribir(meta(), nueva, "otra"), "todo");
  assert.equal(queEscribir(meta(), nueva, null), "todo");
  assert.equal(queEscribir(meta({ traidoEn: AHORA }), nueva, "e1"), "nada");
  assert.equal(queEscribir(meta({ uid: "u2", traidoEn: AHORA }), nueva, "e1"), "todo");
  assert.equal(queEscribir(meta({ permisos: "otros", traidoEn: AHORA }), nueva, "e1"), "todo");
});

test("de cuándo son los datos, en palabras", () => {
  const ahora = new Date(2026, 11, 28, 9, 0);
  assert.equal(deCuandoSon(new Date(2026, 11, 28, 8, 5).getTime(), ahora), "hoy a las 08:05");
  assert.equal(deCuandoSon(new Date(2026, 11, 27, 18, 5).getTime(), ahora), "ayer a las 18:05");
  assert.match(deCuandoSon(new Date(2026, 11, 25, 18, 5).getTime(), ahora), /^25\/12 a las 18:05$/);
});
