import test from "node:test";
import assert from "node:assert/strict";
import { CRITERIO, criterioCon, MAX_PASOS, SITUACIONES } from "@/lib/follow-ups/criterio";
import {
  conNombre, correrSiguientes, corregidoAMano, cuandoEs, DIA, diaAR, elQueToca, faltaPlan, fechasDePasos, horaAR, instanteAR, llevaSeguimiento,
  motivoDeCierre, planNuevo, reservaAbierta, situacionInicial, type LlamadaFu, type Plan, type Toque,
} from "@/lib/follow-ups/calculo";
import { cambiosDeCalendario, eventoDelPaso, huella, QUITADO, ratoLibre } from "@/lib/follow-ups/servidor";
import { citaValida, comoLeHablo, defectosFu, haceCuanto } from "@/lib/follow-ups/prompt";
import { escribirFu } from "@/lib/follow-ups/redactar";
import { filasFu, paraHoy } from "@/lib/follow-ups/tabla";

/* Follow ups (Mariano, 22/12): los pasos después de una llamada que no cerró, su mensaje y su lugar en el Google Calendar. */

const AHORA = instanteAR("2026-12-22", 12); /* martes */
const llamada = (x: Partial<LlamadaFu> = {}): LlamadaFu => ({ id: "s1", inicia: new Date(AHORA - 3 * 3_600_000).toISOString(), duracionMin: 60, anfitrion: "Ana Closer", estado: "realizada", estadoLlamada: "Seguimiento Nutrición", ...x });
const nada = { ventas: [], otras: [] };

test("qué llamadas llevan seguimiento: las que quedaron abiertas, no los no show ni las compras", () => {
  for (const e of ["Seguimiento Nutrición", "Seguimiento de Pago", "Reserva", "Dejó de Contestar", "Califica Downsell", "Llamada Interrumpida"]) assert.ok(llevaSeguimiento(e), e);
  for (const e of ["Inasistió", "Compra", "No Calificado", "Lead Descartado", "", null]) assert.ok(!llevaSeguimiento(e), String(e));
});

test("la situación de arranque sale de lo que cargó el closer", () => {
  assert.equal(situacionInicial({ estadoLlamada: "Reserva", objecion: "DINERO / ESCASEZ" }), "reserva");
  assert.equal(situacionInicial({ estadoLlamada: "Seguimiento Nutrición", objecion: "ESPOSA / NO DECIDE EL" }), "decisor");
  assert.equal(situacionInicial({ estadoLlamada: "Seguimiento de Pago", objecion: "" }), "plata");
  assert.equal(situacionInicial({ estadoLlamada: "Seguimiento Nutrición", objecion: null }), "pensarlo");
});

test("cualquier llamada, a cualquier hora: los pasos van en orden, en días distintos, nunca un domingo y dentro del horario", () => {
  const pactadas = [null, "2026-12-20", "2026-12-24", "2027-01-15"];
  for (const s of CRITERIO.situaciones) for (let h = 0; h < 24 * 9; h++) for (const cierreEstimado of pactadas) {
    const inicia = new Date(AHORA + h * 3_600_000).toISOString(), ahora = Date.parse(inicia) + (h % 4) * DIA + 3_600_000;
    const fs = fechasDePasos(CRITERIO, s.id, { inicia, duracionMin: 45, cierreEstimado }, ahora).map((x) => Date.parse(x));
    assert.equal(fs.length, s.pasos.length);
    fs.forEach((f, i) => {
      const cual = `${s.id} ${inicia} ${cierreEstimado} paso ${i + 1}: ${diaAR(f)} ${horaAR(f)}`;
      assert.ok(f >= ahora, `vencido al nacer: ${cual}`);
      if (i) assert.ok(diaAR(f) > diaAR(fs[i - 1]), `mismo día que el anterior: ${cual}`);
      assert.notEqual(new Date(`${diaAR(f)}T12:00:00Z`).getUTCDay(), 0, `domingo: ${cual}`);
      const hora = Number(horaAR(f).slice(0, 2));
      assert.ok(hora >= CRITERIO.horaDesde && hora < CRITERIO.horaHasta, `fuera de horario: ${cual}`);
    });
  }
});

test("hecho tarde: los que siguen se corren y no se juntan dos el mismo día", () => {
  for (const s of CRITERIO.situaciones) for (let atraso = 0; atraso < 12; atraso++) {
    const { toques } = planNuevo(CRITERIO, llamada({ estadoLlamada: "Seguimiento Nutrición" }), "Lucía", AHORA);
    const ts = toques.map((t, i) => ({ ...t, venceEn: fechasDePasos(CRITERIO, "pensarlo", llamada(), AHORA)[i] }));
    const hoy = Date.parse(ts[0].venceEn) + atraso * DIA;
    const cambios = correrSiguientes(ts, ts[0], hoy);
    if (!atraso) { assert.deepEqual(cambios, []); continue; }
    const dias = cambios.map((c) => diaAR(Date.parse(c.venceEn)));
    assert.equal(new Set(dias).size, dias.length, `${s.id} ${atraso}: ${dias}`);
    assert.ok(dias.every((d) => d > diaAR(hoy) && new Date(`${d}T12:00:00Z`).getUTCDay() !== 0));
  }
});

test("se cierra solo: compró, se dio de baja, completó la reserva o tuvo otra llamada", () => {
  const s = llamada({ leadId: "l1" });
  assert.equal(motivoDeCierre(s, nada), null);
  assert.equal(motivoDeCierre(s, { ...nada, ventas: [{ sesionId: "s1", estado: "activa" }] }), "Compró");
  assert.equal(motivoDeCierre(s, { ...nada, ventas: [{ sesionId: "s1", estado: "reembolsada" }] }), null);
  assert.equal(motivoDeCierre(llamada({ estadoLlamada: "No Calificado" }), nada), "Quedó como No Calificado");
  assert.equal(motivoDeCierre(s, { ...nada, otras: [llamada({ id: "s2", leadId: "l1", inicia: new Date(AHORA + DIA).toISOString() })] }), "Tuvo o tiene otra llamada");
  assert.equal(motivoDeCierre(s, { ...nada, otras: [llamada({ id: "s2", leadId: "l1", estado: "cancelada", inicia: new Date(AHORA + DIA).toISOString() })] }), null);
  assert.equal(motivoDeCierre(s, { ...nada, otras: [llamada({ id: "s2", leadId: null, inicia: new Date(AHORA + DIA).toISOString() })] }), null);
  const r = llamada({ estadoLlamada: "Reserva" });
  assert.equal(motivoDeCierre(r, { ...nada, ventas: [{ sesionId: "s1", estado: "activa", reservaAbierta: true }] }), null);
  assert.equal(motivoDeCierre(r, { ...nada, ventas: [{ sesionId: "s1", estado: "activa", reservaAbierta: false }] }), "Completó el pago");
  assert.equal(motivoDeCierre(r, { ...nada, ventas: [{ sesionId: "s1", estado: "reembolsada" }] }), "Se dio de baja la reserva");
  assert.ok(reservaAbierta([{ esReserva: true, estado: "pagada" }, { esReserva: false, estado: "pendiente" }]));
  assert.ok(!reservaAbierta([{ esReserva: true, estado: "pagada" }, { esReserva: false, estado: "pagada" }]));
});

test("se arma para las llamadas de los últimos 14 días, no para las que todavía no pasaron", () => {
  const o = { ...nada, ahora: AHORA };
  assert.ok(faltaPlan(llamada(), o));
  assert.ok(!faltaPlan(llamada({ inicia: new Date(AHORA + DIA).toISOString() }), o));
  assert.ok(!faltaPlan(llamada({ inicia: new Date(AHORA - 15 * DIA).toISOString() }), o));
  assert.ok(!faltaPlan(llamada({ estado: "cancelada" }), o));
  assert.ok(!faltaPlan(llamada({ estadoLlamada: "Compra" }), o));
});

test("el mensaje con el nombre; sin nombre no queda un hueco", () => {
  assert.equal(conNombre("{nombre}, ¿cómo venís?", "LUCÍA FERRARI"), "Lucía, ¿cómo venís?");
  assert.equal(conNombre("{nombre}, ¿cómo venís?", null), "¿Cómo venís?");
  for (const s of CRITERIO.situaciones) for (const p of s.pasos) {
    assert.doesNotMatch(conNombre(p.base, null), /[{}]|^,|undefined/);
    assert.doesNotMatch(p.base, /—|\*\*/);
  }
});

test("el criterio guardado manda sobre el del código, y uno roto no rompe nada", () => {
  assert.equal(criterioCon(null).situaciones.length, CRITERIO.situaciones.length);
  assert.equal(criterioCon({ situaciones: "x", reglas: 3, horaDesde: 40 }).situaciones.length, CRITERIO.situaciones.length);
  assert.equal(criterioCon({ ofrecer: "Reserva de 200" }).ofrecer, "Reserva de 200");
  assert.deepEqual(criterioCon({ closers: ["Ana Closer"] }).closers, ["Ana Closer"]);
  assert.ok(CRITERIO.situaciones.every((s) => s.pasos.length > 0 && s.pasos.length <= MAX_PASOS));
});

test("una frase que no está en la llamada no se muestra como dicha por la persona", () => {
  const dicho = "Sí, me da bronca porque sé que puedo, pero en la entrevista me trabo.";
  assert.ok(citaValida("me da bronca porque sé que puedo", dicho));
  assert.ok(!citaValida("quiero comprarlo ya mismo", dicho));
});

/* ---------- el ancla y no la excusa (audio de Mariano, 22/12) ---------- */

const wpp = () => "whatsapp";
const malos = (mensaje: string, situacion = "plata", d = {}, canal: () => string = wpp) => defectosFu(situacion, [{ paso: 1, mensaje }], canal, { ancla: "Viajar con su hija", ...d });

test("un mensaje no persigue la excusa: vuelve a lo que la persona quiere", () => {
  assert.deepEqual(malos("Che Juan, no me digas que el viaje a Europa con tu hija lo vamos a abandonar así nomás."), []);
  for (const m of ["¿Cómo te fue con el banco?", "¿Ya te liberaron el cupo?", "Vemos qué forma de pago te sirve", "¿Conseguiste el préstamo?", "¿Lo pensaste?", "¿Tus viejos no se lo merecen? No pueden esperar"]) assert.ok(malos(m).length, m);
  /* Palabras parecidas que no son la excusa. */
  for (const m of ["Te banco en ésta, hermano", "El día que descorches con tu hija me mandás foto"]) assert.deepEqual(malos(m), [], m);
  /* A quien ya reservó se le puede decir que falta completar, pero no preguntarle por la tarjeta. */
  assert.deepEqual(malos("¿Qué día completamos el pago y arrancamos?", "reserva"), []);
  assert.ok(malos("¿Cómo va lo de la tarjeta?", "reserva").length);
});

test("los mensajes de fábrica cumplen la misma regla que los que escribe Julieta", () => {
  for (const s of CRITERIO.situaciones) s.pasos.forEach((p) => assert.deepEqual(malos(conNombre(p.base, "Lucía"), s.id, {}, () => p.canal), [], `${s.id}: ${p.base}`));
});

test("no se repite la entrada, respeta el trato y no finge recordar lo que no sabe", () => {
  const dos = defectosFu("plata", [{ paso: 1, mensaje: "Me acordé de tu hija." }, { paso: 2, mensaje: "Me quedé pensando en Europa." }], wpp, { ancla: "x" });
  assert.equal(dos.length, 1);
  assert.match(dos[0], /^Paso 2/);
  assert.ok(malos("Eso que me contaste lo vamos a hacer", "plata", { ancla: "" }).length);
  assert.ok(malos("¿Tenés un rato?", "plata", { trato: "Lo trata de TÚ" }).length);
  assert.ok(malos("¿Tienes un rato?", "plata", { trato: "Lo trata de VOS" }).length);
});

test("cómo le habló sale de contar lo que dijo el closer, no la otra persona", () => {
  const t = Array.from({ length: 5 }, () => "01:00 Ana Closer: Mira, tú tienes experiencia, hermano, y puedes más.\n01:10 Lucía: Che, vos sabés que sí, vos tenés razón, vos.").join("\n");
  assert.match(comoLeHablo(t, "Ana Closer"), /de TÚ.*«hermano»/);
  assert.doesNotMatch(comoLeHablo(t, "Ana Closer"), /«che»/);
  assert.equal(comoLeHablo("", "Ana Closer"), "");
});

test("si la primera versión nombra la excusa, se corrige una vez; si la corrección falla, queda la primera", async () => {
  const resp = (mensaje: string) => JSON.stringify({ situacion: "cortada", situacionPor: "", cuidado: "", contexto: { ancla: "Viajar con su hija" }, pasos: [1, 2, 3].map((paso) => ({ paso, mensaje: `${mensaje} ${paso}`, porque: "" })) });
  const cliente = (salidas: (string | Error)[]) => { const pedidos: string[] = []; return { pedidos, messages: { stream: (p: { messages: { content: string }[] }) => ({ finalMessage: async () => { pedidos.push(p.messages[0].content); const x = salidas.shift()!; if (x instanceof Error) throw x; return { stop_reason: "end_turn", content: [{ type: "text", text: x }] }; } }) } }; };
  const correr = async (salidas: (string | Error)[]) => { const c = cliente(salidas); const r = await escribirFu(c as never, CRITERIO, "pedido", "", () => wpp, { closer: "Ana" }); return { r, pedidos: c.pedidos }; };
  const bien = await correr([resp("¿Y Europa con tu hija?")]);
  assert.equal(bien.pedidos.length, 1);
  const corregido = await correr([resp("¿Cómo va el banco?"), resp("¿Y Europa con tu hija?")]);
  assert.match(corregido.pedidos[1], /nombra «banco»/);
  assert.match(corregido.r.pasos[0].mensaje, /Europa/);
  assert.match((await correr([resp("¿Cómo va el banco?"), new Error("sin cupo")])).r.pasos[0].mensaje, /banco/);
});

/* ---------- el calendario ---------- */

const armar = (x: Partial<Plan> = {}): { plan: Plan; toques: Toque[] } => { const r = planNuevo(CRITERIO, llamada(), "Lucía Ferrari", AHORA); return { plan: { ...r.plan, enCalendario: true, ...x }, toques: r.toques }; };
const cambios = (plan: Plan, ts: Toque[], ahora = AHORA) => cambiosDeCalendario(plan, ts, "ana@example.com", ahora, CRITERIO, "https://app");

test("el evento dura 15 minutos, no bloquea el Calendly y trae el mensaje y el link", () => {
  const { plan, toques } = armar({ contexto: { deseo: "Trabajar remoto" } });
  const e = eventoDelPaso(plan, toques[0], CRITERIO, "https://app");
  assert.equal(Date.parse(`${e.fin}:00Z`) - Date.parse(`${e.inicio}:00Z`), 15 * 60_000);
  assert.equal(e.libre, true);
  assert.match(e.titulo ?? "", /Lucía Ferrari/);
  assert.ok(e.descripcion?.includes(toques[0].mensaje) && e.descripcion.includes("https://app/follow-ups?plan=s1") && e.descripcion.includes("Trabajar remoto"));
});

test("el calendario acompaña al plan: pone, corrige, saca, y respeta lo que la persona borró", () => {
  const { plan, toques } = armar();
  assert.ok(cambios(plan, toques).every((c) => c.accion === "crear"));
  assert.deepEqual(cambios({ ...plan, enCalendario: false }, toques), []);
  const puestos = toques.map((t) => ({ ...t, eventoId: `e${t.orden}`, eventoDe: "ana@example.com", eventoHuella: huella(eventoDelPaso(plan, t, CRITERIO, "https://app")) }));
  assert.deepEqual(cambios(plan, puestos), []);
  assert.deepEqual(cambios(plan, puestos.map((t, i) => (i ? t : { ...t, mensaje: "Otro" }))).map((c) => c.accion), ["cambiar"]);
  assert.ok(cambios({ ...plan, estado: "cerrado" }, puestos).every((c) => c.accion === "borrar"));
  assert.deepEqual(cambios(plan, [{ ...puestos[0], estado: "salteado" }]).map((c) => c.accion), ["borrar"]);
  /* Lo hecho y pasado queda como registro. */
  assert.deepEqual(cambios(plan, [{ ...puestos[0], estado: "hecho" }], Date.parse(puestos[0].venceEn) + 1000), []);
  assert.deepEqual(cambios(plan, [{ ...toques[0], eventoHuella: QUITADO }]), []);
  /* El evento de otra persona no se toca. */
  assert.deepEqual(cambios({ ...plan, estado: "cerrado" }, puestos.map((t) => ({ ...t, eventoDe: "otro@example.com" }))), []);
});

test("el rato libre: esquiva lo ocupado, dentro del horario y nunca en el pasado", () => {
  const h = { desde: 9, hasta: 21 }, a = (hora: number, m = 0) => instanteAR("2026-12-23", hora, m);
  assert.equal(ratoLibre(a(10, 30), [], h), a(10, 30));
  assert.equal(ratoLibre(a(10, 30), [{ start: a(10), end: a(12) }], h), a(12));
  assert.equal(ratoLibre(a(18), [{ start: a(18), end: a(21) }], h), a(17, 45));
  assert.equal(ratoLibre(a(18), [{ start: a(18), end: a(21) }], h, a(17, 20)), a(17, 45));
});

/* ---------- la lista de hoy ---------- */

test("para hoy: una persona con tres pasos atrasados aparece una sola vez, con el primero", () => {
  const { plan, toques } = armar();
  const despues = AHORA + 9 * DIA;
  assert.ok(toques.filter((t) => cuandoEs(t, despues) === "vencido").length >= 2);
  const filas = filasFu([plan], new Map([[plan.id, toques]]), CRITERIO, () => ({}), despues);
  const h = paraHoy(filas, despues);
  assert.equal(h.vencido.length, 1);
  assert.equal(h.vencido[0].toca?.id, elQueToca(toques)?.id);
  assert.equal(h.hoy.length + h.proximo.length, 0);
  assert.equal(paraHoy(filasFu([{ ...plan, estado: "cerrado" }], new Map([[plan.id, toques]]), CRITERIO, () => ({}), despues), despues).vencido.length, 0);
});

test("lo que el closer corrigió a mano se reconoce", () => {
  assert.ok(corregidoAMano({ mensaje: "a", mensajeOriginal: "b" }));
  assert.ok(!corregidoAMano({ mensaje: "a", mensajeOriginal: "a" }) && !corregidoAMano({ mensaje: "a", mensajeOriginal: null }));
});

test("ningún paso cae en domingo ni en una fiesta, tampoco al correrse", () => {
  const FIESTA = /-(12-24|12-25|12-31|01-01)$/;
  for (let d = 0; d < 21; d++) {
    const ahora = Date.parse("2026-12-14T15:00:00Z") + d * 86_400_000;
    for (const s of SITUACIONES) {
      const dias = fechasDePasos(CRITERIO, s.id, { inicia: new Date(ahora - 3_600_000).toISOString(), duracionMin: 45 }, ahora).map((f) => diaAR(Date.parse(f)));
      for (const x of dias) assert.ok(!FIESTA.test(x) && new Date(`${x}T12:00:00Z`).getUTCDay() !== 0, `${s.id} ${x}`);
      assert.deepEqual(dias, [...new Set(dias)].sort(), s.id);
    }
  }
});

test("Julieta sabe cuánto pasó desde la llamada", () => {
  assert.equal(haceCuanto("2026-12-22", "2026-12-22"), "fue hoy");
  assert.equal(haceCuanto("2026-12-21", "2026-12-22"), "fue ayer");
  assert.equal(haceCuanto("2026-12-10", "2026-12-23"), "pasaron 13 días");
});
