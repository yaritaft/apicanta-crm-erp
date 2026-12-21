import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { acciones, fijarAcceso } from "@/lib/store";
import { listasCs } from "@/lib/clientes-cs";
import { configSeguimiento, LARGO_MAXIMO_DE_OPCION } from "@/lib/seguimiento";
import { etapaDelFollowUp } from "@/lib/panel-servicio";
import {
  FOLLOW_UPS_POR_DEFECTO, GRUPO_OTRAS, GRUPOS_FOLLOW_UP, grupoDeFollowUp, opcionesDeFollowUp, RECOMENDACIONES_POR_DEFECTO,
} from "@/lib/opciones-follow-up";
import {
  cambioElFollowUp, hayQueAnotar, historialDelAlumno, pasoDeCambio, pasoNormal, recomendacionesDadas, recorridoDelFollowUp,
} from "@/lib/historial-seguimiento";
import type { EstadoApp, PasoSeguimiento } from "@/lib/types";

/* Liliana, 21/12: el Follow Up no guardaba los estados anteriores, faltaban opciones y no había dónde anotar lo que se le recomienda a
   cada alumno. Acá: que estén todas sus opciones (y las de antes), que cada cambio deje su paso venga de donde venga, y que la base
   tenga el disparador que anota lo que la app no anotó. */

/* ---------- Las opciones ---------- */

const PEDIDAS = [
  ...Array.from({ length: 13 }, (_, i) => `Módulo ${i} - Hackear IT`),
  ...Array.from({ length: 8 }, (_, i) => `Módulo ${i + 1} - Hackear AI`),
  ...Array.from({ length: 24 }, (_, i) => `Clase ${i + 1} - Hackear Biz`), "Clases de espiritualidad - Hackear Biz",
  "Envié contacto de Aldana", "Se encuentra en revisión de CV y LinkedIn",
  "Se encuentra con entrevistas de RR. HH.", "Se encuentra con entrevistas técnicas", "Se encuentra con entrevistas culturales",
  "Vio todo el contenido y no tiene resultados", "Vio todo el contenido y se encuentra con entrevistas",
];
const DE_ANTES = [
  "Onboarding", ...Array.from({ length: 13 }, (_, i) => `Módulo ${i}`), "Módulo IA", "Take Home Challenge", "Avanzando", "No avanzando",
  "No contesta", "Agendar para resell", "Roadmap", "Contenido Hackear AI", "Con entrevistas", "Caso de éxito", "No aplica recomendaciones",
  "Avanza lento", "Vio todo no tiene resultados", "Outboarding", "Reserva",
];
/* Las que pidió Lili en un segundo mensaje del 21/12 (pruebas/follow-up-opcion-nueva.test.ts). */
const PAUSAS_Y_LLAMADAS = [
  "Pausó la mentoría", "Retomó después de la pausa", "Inicia luego de la demora",
  "Agendó llamada con el mentor", "Agendó llamada con el closer", "Agendó llamada con Lili",
];

test("el Follow Up trae las 53 opciones que pidió Liliana y conserva todas las de antes, sin repetir", () => {
  const l = listasCs().followUps;
  for (const x of [...PEDIDAS, ...DE_ANTES, ...PAUSAS_Y_LLAMADAS]) assert.ok(l.includes(x), x);
  assert.equal(PEDIDAS.length, 53);
  assert.equal(l.length, PEDIDAS.length + DE_ANTES.length + PAUSAS_Y_LLAMADAS.length);
  assert.equal(new Set(l.map((x) => x.toLowerCase())).size, l.length, "sin repetidas");
  assert.deepEqual([...FOLLOW_UPS_POR_DEFECTO], l);
});

test("las recomendaciones son las seis de Liliana, con su texto entero (pasan los 60 caracteres del tope viejo)", () => {
  assert.deepEqual(listasCs().recomendaciones, [...RECOMENDACIONES_POR_DEFECTO]);
  assert.equal(RECOMENDACIONES_POR_DEFECTO.length, 6);
  assert.ok(RECOMENDACIONES_POR_DEFECTO.some((r) => r.length > 60));
  /* Guardadas en Ajustes no se cortan: el tope viejo de 60 cortaba la de Aldana sin avisar. */
  const larga = "Se recomienda escribirle a Aldana por consultas sobre CV y LinkedIn";
  assert.deepEqual(configSeguimiento({ listas: { recomendaciones: [larga] } as never }).listas?.recomendaciones, [larga]);
  assert.ok(LARGO_MAXIMO_DE_OPCION >= 120);
  /* Ni se cortan las listas largas: el Follow Up ya pasa de 80 y el tope viejo era 100. */
  const muchas = Array.from({ length: 150 }, (_, i) => `Opción ${i}`);
  assert.equal(configSeguimiento({ listas: { followUps: muchas } as never }).listas?.followUps?.length, 150);
});

test("cada opción cae en su grupo, en el orden de los grupos; una opción nueva de Ajustes cae por lo que dice o en «Otras»", () => {
  assert.equal(grupoDeFollowUp("Módulo 3 - Hackear IT"), "Hackear IT");
  assert.equal(grupoDeFollowUp("Módulo 13 - Hackear IT"), "Hackear IT", "una que no está en la lista, por su texto");
  assert.equal(grupoDeFollowUp("Clase 25 - Hackear Biz"), "Hackear Biz");
  assert.equal(grupoDeFollowUp("Módulo 9 - Hackear AI"), "Hackear AI");
  assert.equal(grupoDeFollowUp("Se encuentra con entrevistas técnicas"), "Procesos de entrevistas");
  assert.equal(grupoDeFollowUp("Envié contacto de Aldana"), "CV y LinkedIn");
  assert.equal(grupoDeFollowUp("Módulo 2"), "Módulos sin programa");
  assert.equal(grupoDeFollowUp("PAUSO MENTORÍA"), "Pausas y llamadas", "escrita como la escribió Lili, cae con las de pausas");
  assert.equal(grupoDeFollowUp("LLAMÓ LA FAMILIA"), GRUPO_OTRAS);
  const op = opcionesDeFollowUp(listasCs().followUps, "LLAMÓ LA FAMILIA");
  assert.equal(op.length, listasCs().followUps.length + 1, "el valor actual que no está en la lista se suma, al final");
  assert.equal(op[op.length - 1].grupo, GRUPO_OTRAS);
  const orden = [...GRUPOS_FOLLOW_UP.map((g) => g.grupo), GRUPO_OTRAS];
  for (let i = 1; i < op.length; i++) assert.ok(orden.indexOf(op[i - 1].grupo) <= orden.indexOf(op[i].grupo), "los grupos no se mezclan");
});

test("las opciones nuevas caen en la etapa del recorrido que corresponde", () => {
  assert.equal(etapaDelFollowUp("Módulo 4 - Hackear IT"), "cursando");
  assert.equal(etapaDelFollowUp("Clase 7 - Hackear Biz"), "cursando");
  assert.equal(etapaDelFollowUp("Envié contacto de Aldana"), "busqueda");
  assert.equal(etapaDelFollowUp("Se encuentra en revisión de CV y LinkedIn"), "busqueda");
  assert.equal(etapaDelFollowUp("Se encuentra con entrevistas de RR. HH."), "busqueda");
  assert.equal(etapaDelFollowUp("Vio todo el contenido y se encuentra con entrevistas"), "busqueda");
  assert.equal(etapaDelFollowUp("Vio todo el contenido y no tiene resultados"), "riesgo");
});

/* ---------- El historial, puro ---------- */

const paso = (x: Partial<PasoSeguimiento>): PasoSeguimiento => pasoNormal({ id: x.id ?? `p${Math.random()}`, alumnoId: "al_1", ...x });

test("un paso de la base se lee completo: listas como text[] de Postgres, nulos y origen desconocido", () => {
  const p = pasoNormal({ id: "x", alumnoId: "a", recomendaciones: "{\"Se recomienda A\",B}" as never, origen: "raro" as never, comentario: undefined });
  assert.deepEqual([p.recomendaciones, p.origen, p.comentario, p.comentarioId], [["Se recomienda A", "B"], "app", "", null]);
});

test("se anota si cambia el Follow Up o si hay recomendaciones o comentario; nada más, no", () => {
  assert.equal(hayQueAnotar("No contesta", "Take Home Challenge"), true);
  assert.equal(hayQueAnotar("No contesta", " No contesta "), false, "un espacio no es un cambio");
  assert.equal(hayQueAnotar("No contesta", "No contesta", ["Se recomienda X"]), true);
  assert.equal(hayQueAnotar("No contesta", "No contesta", [], "le escribí"), true);
  assert.equal(hayQueAnotar(null, ""), false);
});

test("el ejemplo de Liliana: «No contesta» y después «Take Home Challenge» quedan los dos, del más nuevo al más viejo", () => {
  const pasos = [
    paso({ id: "1", en: "2026-12-10T13:00:00Z", followUpAntes: "Onboarding", followUp: "No contesta", autor: "Liliana Riveros" }),
    paso({ id: "2", en: "2026-12-18T15:00:00Z", followUpAntes: "No contesta", followUp: "Take Home Challenge", autor: "Liliana Riveros",
      recomendaciones: ["Se recomienda participar en las clases de consulta"], comentario: "Arrancó el challenge", comentarioId: "com_9" }),
    paso({ id: "3", alumnoId: "otro", en: "2026-12-19T15:00:00Z", followUp: "Onboarding" }),
  ];
  const notas = [
    { id: "com_9", creadoEn: "2026-12-18T15:00:01Z" },
    { id: "com_7", creadoEn: "2026-12-15T12:00:00Z" },
  ];
  const h = historialDelAlumno("al_1", pasos, notas);
  assert.deepEqual(h.map((x) => (x.tipo === "paso" ? x.paso.id : x.nota.id)), ["2", "com_7", "1"], "la nota del paso 2 va adentro del paso, no sale dos veces; el de otro alumno no");
  assert.equal(h[0].tipo === "paso" && h[0].nota?.id, "com_9");
  assert.deepEqual(recorridoDelFollowUp("al_1", pasos), ["Onboarding", "No contesta", "Take Home Challenge"]);
  assert.deepEqual(recomendacionesDadas("al_1", pasos).map((r) => [r.texto, r.veces]), [["Se recomienda participar en las clases de consulta", 1]]);
  assert.equal(cambioElFollowUp(pasos[0]), true);
  assert.equal(cambioElFollowUp(paso({ followUpAntes: "A", followUp: "A" })), false);
});

test("las recomendaciones dadas se cuentan y se ordenan por la última vez", () => {
  const r = recomendacionesDadas("al_1", [
    paso({ en: "2026-12-01T10:00:00Z", recomendaciones: ["A", "B"] }),
    paso({ en: "2026-12-05T10:00:00Z", recomendaciones: ["A"] }),
  ]);
  assert.deepEqual(r.map((x) => [x.texto, x.veces, x.ultima.slice(0, 10)]), [["A", 2, "2026-12-05"], ["B", 1, "2026-12-01"]]);
});

/* ---------- El store: cada cambio del Follow Up deja su paso, se haga desde donde se haga ---------- */

const estado = () => JSON.parse(acciones.exportar()) as EstadoApp;
fijarAcceso(null);
const pasosDe = (id: string) => (estado().historialSeguimiento ?? []).filter((p) => p.alumnoId === id);

test("cambiar el Follow Up desde cualquier pantalla (guardarSeguimiento) deja el paso con cómo estaba y cómo quedó", () => {
  const a = estado().alumnos[2];
  acciones.guardarSeguimiento(a.id, (s) => ({ ...s, followUp: "No contesta" }), () => "Follow-up: No contesta.");
  acciones.guardarSeguimiento(a.id, (s) => ({ ...s, followUp: "Take Home Challenge" }), () => "Follow-up: Take Home Challenge.");
  /* Tocar otro dato no deja paso. */
  acciones.guardarSeguimiento(a.id, (s) => ({ ...s, stack: "Backend" }), () => "Stack.");
  const p = pasosDe(a.id);
  assert.deepEqual(p.map((x) => [x.followUpAntes, x.followUp, x.origen]), [["", "No contesta", "app"], ["No contesta", "Take Home Challenge", "app"]]);
  assert.ok(p.every((x) => x.id.startsWith("sh_") && x.en));
});

test("«Deshacer» también queda, dicho como lo que es", () => {
  const a = estado().alumnos[3];
  const antes = acciones.guardarSeguimiento(a.id, (s) => ({ ...s, followUp: "Avanzando" }), () => "Follow-up: Avanzando.");
  acciones.restaurarSeguimiento(antes!, "Se deshizo el último cambio del seguimiento.");
  const p = pasosDe(a.id);
  assert.deepEqual(p.map((x) => [x.followUpAntes, x.followUp]), [["", "Avanzando"], ["Avanzando", ""]]);
  assert.match(p[1].comentario, /deshizo/i);
});

test("registrar un seguimiento guarda el Follow Up, las recomendaciones y el comentario en un solo paso; sin nada que anotar, no hace nada", () => {
  const a = estado().alumnos[4];
  assert.equal(acciones.registrarSeguimiento(a.id, { followUp: "", recomendaciones: [], comentario: "  " }), false);
  assert.equal(pasosDe(a.id).length, 0);
  assert.equal(acciones.registrarSeguimiento(a.id, {
    followUp: "Se encuentra con entrevistas técnicas",
    recomendaciones: ["Se recomienda inscribirse al simulacro de entrevistas", "Se recomienda inscribirse al simulacro de entrevistas", " "],
    comentario: "Tiene la técnica el jueves",
  }), true);
  const s = (estado().seguimientos ?? []).find((x) => x.alumnoId === a.id)!;
  assert.equal(s.followUp, "Se encuentra con entrevistas técnicas");
  const [p] = pasosDe(a.id);
  assert.deepEqual([p.followUpAntes, p.followUp, p.recomendaciones, p.comentario],
    ["", "Se encuentra con entrevistas técnicas", ["Se recomienda inscribirse al simulacro de entrevistas"], "Tiene la técnica el jueves"]);
  /* Mismo Follow Up con otra recomendación: otro paso, sin cambio de Follow Up. */
  acciones.registrarSeguimiento(a.id, { followUp: "Se encuentra con entrevistas técnicas", recomendaciones: ["Se recomienda escribirle a Nahuel por consultas técnicas"], comentario: "" });
  const dos = pasosDe(a.id);
  assert.equal(dos.length, 2);
  assert.equal(cambioElFollowUp(dos[1]), false);
  assert.match(estado().actividad[0].detalle, /Se le recomendó: Se recomienda escribirle a Nahuel/);
});

test("un paso sólo con el comentario del chat (una foto) queda enlazado a ese mensaje", () => {
  const a = estado().alumnos[5];
  acciones.guardarSeguimiento(a.id, (s) => ({ ...s, followUp: "Roadmap" }), () => "Follow-up: Roadmap.");
  assert.equal(acciones.registrarSeguimiento(a.id, { followUp: "Roadmap", recomendaciones: [], comentario: "", comentarioId: "com_foto" }), true);
  const ultimo = pasosDe(a.id).at(-1)!;
  assert.deepEqual([ultimo.comentarioId, cambioElFollowUp(ultimo)], ["com_foto", false]);
});

test("pasoDeCambio arma un paso de la app con id único", () => {
  const ids = new Set(Array.from({ length: 200 }, () => pasoDeCambio({ alumnoId: "a", antes: "", despues: "X", autor: "Yo" }).id));
  assert.equal(ids.size, 200);
});

/* ---------- La base: el disparador anota lo que la app no anotó ---------- */

test("el SQL anota cada cambio del Follow Up, no repite lo que anotó la app, rellena desde la actividad y deja a Servicio cambiar sus listas", () => {
  const sql = readFileSync(new URL("../supabase/historial-follow-up.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.seguimiento_historial/);
  assert.match(sql, /after insert or update of "followUp" on public\.seguimiento_alumnos/, "cualquier cambio del Follow Up, venga de donde venga");
  assert.match(sql, /h\.origen = 'app'[\s\S]*interval '10 minutes'/, "no repite el paso que ya anotó la app");
  assert.match(sql, /delete from public\.seguimiento_historial h\s+where h\.origen = 'base'/, "si el paso de la app llega después, se borra el de la base");
  assert.match(sql, /'sh_act_' \|\| e\.id/, "el relleno usa el id de la actividad: correrlo de nuevo no duplica");
  assert.match(sql, /on conflict \(id\) do nothing/);
  assert.match(sql, /Se deshizo el último cambio del seguimiento/, "el relleno saltea lo que se deshizo");
  for (const p of ["ver", "crear", "editar", "borrar"]) {
    assert.ok(sql.includes(`drop policy if exists ${p}_seguimiento_historial on public.seguimiento_historial`), `${p}: se puede volver a correr`);
    assert.match(sql, new RegExp(`create policy ${p}_seguimiento_historial on public\\.seguimiento_historial`));
  }
  assert.match(sql, /function public\.guardar_listas_de_servicio\(p_listas jsonb\)/);
  assert.match(sql, /public\.edita\('seguimiento_alumnos'\)\) or \(select public\.edita\('ajustes'\)\)/, "Servicio o Ajustes, nadie más");
  assert.match(sql, /revoke all on function public\.guardar_listas_de_servicio\(jsonb\) from public, anon/);
  /* El id que escribe la app (idDePaso) y el de la base no chocan. */
  assert.ok(sql.includes("'sh_b_'"));
});

test("toda pantalla que elige el Follow Up usa las opciones agrupadas (nadie vuelve a listar a mano)", () => {
  for (const archivo of ["../src/components/cs/edicionCliente.tsx", "../src/components/cs/FichaClienteCs.tsx", "../src/components/ficha/HojaServicio.tsx"]) {
    const src = readFileSync(new URL(archivo, import.meta.url), "utf8");
    assert.match(src, /opcionesDeFollowUp\(/, archivo);
  }
});
