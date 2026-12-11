import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONFIG_POR_DEFECTO, conDiasDeContacto, contactadoElDia, diasDeContactoDe, seguimientoVacio } from "@/lib/seguimiento";
import { eleccionDeVigencia, estadoDelContrato, GARANTIA_EXTENDIDA, SEGUIMIENTO_PARA_LLAMADA, vigenciaAMano } from "@/lib/vigencia-contrato";
import { numerosDeRenovacion, renovacionesPorAlumno } from "@/lib/renovaciones";
import { comentariosDeSeguimiento } from "@/lib/nota-de-charla";
import { partesPorVigencia } from "@/lib/panel-servicio";
import type { EstadoApp, SeguimientoAlumno } from "@/lib/types";

/* Los cuatro pedidos de Liliana del 11/12: cada día de contacto, el estado del contrato, los comentarios del chat y los números reales. */

const seg = (c: Partial<SeguimientoAlumno> = {}): SeguimientoAlumno => ({ ...seguimientoVacio("a1", CONFIG_POR_DEFECTO), ...c });

/* ---------- 1. Contactados: cada día queda ---------- */

test("contactarlo hoy no lo saca de ayer: la lista suma días y nunca pisa los anteriores", () => {
  const ayer = seg({ ultimoContacto: "2026-12-10", diasDeContacto: ["2026-12-01", "2026-12-10"] });
  const hoy = conDiasDeContacto(ayer, { ...ayer, ultimoContacto: "2026-12-11" });
  assert.deepEqual(hoy.diasDeContacto, ["2026-12-01", "2026-12-10", "2026-12-11"]);
  assert.ok(contactadoElDia(hoy, "2026-12-10"), "sigue en «Contactados ayer»");
  assert.ok(contactadoElDia(hoy, "2026-12-11"));
  assert.ok(!contactadoElDia(hoy, "2026-12-05"));
});

test("las fichas de antes de la lista cuentan sus fechas de contacto, sin repetir y en orden", () => {
  assert.deepEqual(diasDeContactoDe(seg({ ultimoContacto: "2026-12-03", contactoInicial: "2026-11-01", contactoSemana: "2026-11-08" })),
    ["2026-11-01", "2026-11-08", "2026-12-03"]);
  assert.deepEqual(diasDeContactoDe(seg({ diasDeContacto: ["2026-12-03", "2026-12-03"], ultimoContacto: "2026-12-03" })), ["2026-12-03"]);
  assert.deepEqual(diasDeContactoDe(null), []);
  assert.deepEqual(diasDeContactoDe(seg({ diasDeContacto: ["basura" as never, "2026-12-03"] })), ["2026-12-03"], "sólo fechas");
});

test("la base también guarda el día, aunque la fecha la escriba otro (import, servidor), y deshacer lo saca", () => {
  const sql = readFileSync("supabase/contactos-y-vigencia-11-12.sql", "utf8");
  assert.match(sql, /add column if not exists "diasDeContacto" jsonb not null default '\[\]'/);
  assert.match(sql, /create trigger seguimiento_dias_de_contacto\s+before insert or update of "diasDeContacto", "ultimoContacto"/);
  assert.match(sql, /Se deshizo el último cambio del seguimiento/, "el relleno no cuenta los contactos que se deshicieron");
  assert.match(sql, /enable row level security/, "el respaldo no queda abierto");
  const store = readFileSync("src/lib/store.ts", "utf8");
  assert.match(store, /const despues = conDiasDeContacto\(antes, cambio\(antes, quien\)\)/, "cada cambio del seguimiento suma el día");
});

/* ---------- 2. Estado del contrato ---------- */

test("vigente y finalizado salen solos; vencido se elige a mano y vale para ese fin de contrato", () => {
  const HOY = "2026-12-11";
  assert.equal(estadoDelContrato({ situacion: "activo", egreso: "2027-03-12", seg: null }, HOY).id, "vigente");
  assert.equal(estadoDelContrato({ situacion: "baja", egreso: "2027-03-12", seg: null }, HOY).id, "finalizado", "el outboarding lo finaliza");
  assert.equal(estadoDelContrato({ situacion: "graduado", egreso: "2026-01-01", seg: null }, HOY).id, "finalizado");
  const vencido = estadoDelContrato({ situacion: "activo", egreso: "2026-11-30", seg: null }, HOY);
  assert.deepEqual([vencido.id, vencido.aMano], ["vencido", true]);
  const garantia = estadoDelContrato({ situacion: "activo", egreso: "2026-11-30", seg: eleccionDeVigencia(GARANTIA_EXTENDIDA, "2026-11-30") }, HOY);
  assert.deepEqual([garantia.id, garantia.texto], ["garantia", "Garantía extendida"]);
  const llamada = estadoDelContrato({ situacion: "activo", egreso: "2026-11-30", seg: eleccionDeVigencia(SEGUIMIENTO_PARA_LLAMADA, "2026-11-30") }, HOY);
  assert.equal(llamada.id, "seguimiento");
  /* Renovó: el contrato nuevo vence en otra fecha y vuelve a vigente; lo elegido para el viejo no se arrastra cuando el nuevo vence. */
  const elegidoViejo = eleccionDeVigencia(GARANTIA_EXTENDIDA, "2026-11-30");
  assert.equal(estadoDelContrato({ situacion: "activo", egreso: "2027-06-01", seg: elegidoViejo }, HOY).id, "vigente");
  assert.equal(estadoDelContrato({ situacion: "activo", egreso: "2027-06-01", seg: elegidoViejo }, "2027-07-01").id, "vencido");
  assert.deepEqual(eleccionDeVigencia(null, "2026-11-30"), { vigenciaContrato: "", vigenciaDelEgreso: null }, "se puede volver a «sin definir»");
  assert.equal(vigenciaAMano("garantia extendida"), GARANTIA_EXTENDIDA);
  assert.equal(vigenciaAMano("En seguimiento para agendar llamada"), SEGUIMIENTO_PARA_LLAMADA);
  assert.equal(vigenciaAMano("Vigente"), null, "vigente no se elige a mano");
});

test("«Vencidos» en «Se le termina el contrato» se reparte por lo que se está haciendo con cada uno", () => {
  const items = [
    { vigencia: "garantia" as const, dias: -3 }, { vigencia: "garantia" as const, dias: -10 }, { vigencia: "seguimiento" as const, dias: -1 },
    { vigencia: "vencido" as const, dias: -5 }, { vigencia: "vigente" as const, dias: 4 },
  ];
  assert.deepEqual(partesPorVigencia(items).map((x) => [x.texto, x.n]), [["Garantía extendida", 2], ["En seguimiento para agendar llamada", 1], ["Vencido: sin definir", 1]]);
});

/* ---------- 3. Comentarios de cada seguimiento = las notas + lo que Servicio dejó en el chat ---------- */

test("los comentarios de seguimiento traen el historial del chat de Servicio, con sus capturas, y no lo de otras áreas", () => {
  const equipo = [
    { nombre: "Liliana Riveros", email: "lili@apicanta.com", puesto: "Customer Success Manager" },
    { nombre: "Mariano", email: "mariano@apicanta.com", puesto: "Closer" },
  ];
  const c = (id: string, autor: string, texto: string, creadoEn: string, autorEmail?: string, adjuntos?: unknown[]) => ({ id, autor, autorEmail, texto, creadoEn, adjuntos });
  const chat = [
    c("1", "Liliana Riveros", "Le mandé el acceso, adjunto captura", "2026-11-02T14:00:00.000Z", "lili@apicanta.com", [{ url: "x.png" }]),
    c("2", "Mariano", "Ya firmó", "2026-11-03T14:00:00.000Z", "mariano@apicanta.com"),
    c("3", "Mariano", "📞 Charla de seguimiento: lo llamé yo", "2026-11-04T14:00:00.000Z", "mariano@apicanta.com"),
    c("4", "liliana riveros", "Sin mail, por nombre", "2026-11-05T14:00:00.000Z"),
  ];
  const r = comentariosDeSeguimiento(chat, equipo);
  assert.deepEqual(r.map((x) => x.c.id), ["4", "3", "1"], "lo de Lili (por mail o nombre) y la nota de seguimiento de quien sea, lo más nuevo arriba");
  assert.equal(r.find((x) => x.c.id === "3")!.n?.texto, "lo llamé yo");
  assert.equal(r.find((x) => x.c.id === "1")!.n, null, "un mensaje común del chat, sin nota");
  const ficha = readFileSync("src/components/ficha/HojaServicio.tsx", "utf8");
  assert.match(ficha, /comentariosDeSeguimiento\(p\.comentarios, e\.equipo\)/);
  assert.match(ficha, /<Adjuntos lista=\{c\.adjuntos\} \/>/, "las capturas se ven ahí mismo");
});

/* ---------- 4. Renovaron: más de una compra de un programa ---------- */

test("renovó quien compró otro programa después del primero; eventos, canceladas y la primera compra no cuentan", () => {
  const productos = [
    { id: "hai", nombre: "Hackear AI", tipo: "principal" }, { id: "up", nombre: "Upgrade AI", tipo: "upsell" },
    { id: "down", nombre: "Downsell", tipo: "downsell" }, { id: "mm", nombre: "Mastermind", tipo: "evento" },
  ];
  const alumnos = [
    { id: "a", nombre: "Ana", email: "ana@mail.com", leadId: "ana@mail.com" }, { id: "b", nombre: "Beto", email: "beto@mail.com", leadId: "beto@mail.com" },
    { id: "c", nombre: "Cris", email: "cris@mail.com", leadId: "cris@mail.com" },
  ];
  const v = (id: string, email: string, productoId: string, fecha: string, estado = "activa") =>
    ({ id, contactoId: email, contactoNombre: email, productoId, fecha: `${fecha}T15:00:00.000Z`, estado, precioAcordado: 1, moneda: "USD" });
  const e = {
    productos, alumnos, leads: [], contactos: [], ajustes: {},
    ventas: [
      v("v1", "ana@mail.com", "hai", "2026-03-01"), v("v2", "ana@mail.com", "up", "2026-09-01"), v("v3", "ana@mail.com", "hai", "2026-12-02"),
      v("v4", "beto@mail.com", "down", "2026-05-01"), v("v5", "beto@mail.com", "hai", "2026-12-05"),
      v("v7", "cris@mail.com", "hai", "2026-06-01"), v("v8", "cris@mail.com", "mm", "2026-07-01"), v("v9", "cris@mail.com", "up", "2026-12-01", "reembolsada"),
    ],
  } as unknown as EstadoApp;
  const por = renovacionesPorAlumno(e);
  assert.equal(por.get("a")!.renovaciones.length, 2);
  assert.equal(por.get("b")!.renovaciones.length, 1, "del Downsell al programa completo es un upgrade");
  assert.equal(por.get("c")!.renovaciones.length, 0, "el Mastermind no es un programa y lo reembolsado no cuenta");
  assert.deepEqual(numerosDeRenovacion(por, "2026-12-11"), { alumnos: 2, veces: 3, esteMes: 2 });
});
