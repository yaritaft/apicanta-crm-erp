import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { alCambiarAvisos, avisarCambioDeAvisos, dondeEs, hace, idDeAvisoOrigen, marcarEnLista, mesDeAvisoOrigen, sinLeer, sumarAviso, type Aviso } from "@/lib/avisos";
import { textoDelAvisoDeOrigen } from "@/lib/pendientes-conciliar";
import { notaDeSeguimiento, textoDeNota, TIPOS_DE_NOTA } from "@/lib/nota-de-charla";
import { partesConMenciones } from "@/lib/chat-equipo";
import { etapaDelFollowUp, FIJADOS_POR_DEFECTO, mismoFollowUp, renglonesCartera, validarFijados, type FilaCartera } from "@/lib/panel-servicio";
import { LISTAS_POR_DEFECTO } from "@/lib/clientes-cs";

/* Lili (23/10): dejar documentada la charla del seguimiento y avisarle a alguien del equipo (la campanita, como en Blue
   OS); «Agendar para resell» en el Follow Up; y fijar en su panel los Follow Ups que sigue de cerca. */

const aviso = (id: string, creadoEn: string, leidoEn: string | null = null): Aviso => ({
  id, para: "yari@apicanta.com", tipo: "mencion", titulo: "Liliana Riveros te mencionó", cuerpo: "📞 Agradecimiento", de: "Liliana Riveros",
  deEmail: "liliana@apicanta.com", contactoId: "con_saul", persona: "Saul Rivas Martinez", comentarioId: `com_${id}`, leidoEn, creadoEn,
});

test("la nota de la charla: qué fue, lo que hablaron y las menciones al final, que son las que lee la base", () => {
  assert.deepEqual([...TIPOS_DE_NOTA], ["Charla", "Queja", "Sugerencia", "Agradecimiento", "Otro"]);
  const t = textoDeNota("Agradecimiento", "  le encantó la clase de entrevistas ", ["Yari", "Aldana Ytzcovich", "Yari"]);
  assert.equal(t, "📞 Agradecimiento de seguimiento: le encantó la clase de entrevistas\n@Yari @Aldana Ytzcovich");
  /* El chat las resalta igual que las que se escriben con «@». */
  const marcadas = partesConMenciones(t, ["Yari", "Aldana Ytzcovich", "Liliana Riveros"]).filter((p) => p.mencion).map((p) => p.mencion);
  assert.deepEqual(marcadas, ["Yari", "Aldana Ytzcovich"]);
  assert.equal(textoDeNota("Queja", "", []), "📞 Queja de seguimiento", "sólo con una foto también vale");
});

test("la nota de la charla se vuelve a leer para mostrarla con su fecha en Seguimiento y en el Historial (Lili, 10/12)", () => {
  assert.deepEqual(notaDeSeguimiento(textoDeNota("Agradecimiento", "le encantó\nla clase", ["Yari", "Aldana Ytzcovich"])),
    { tipo: "Agradecimiento", texto: "le encantó\nla clase", avisados: "@Yari @Aldana Ytzcovich" });
  assert.deepEqual(notaDeSeguimiento(textoDeNota("Charla", "anda bien con el CV", [])), { tipo: "Charla", texto: "anda bien con el CV", avisados: "" });
  assert.deepEqual(notaDeSeguimiento(textoDeNota("Queja", "", [])), { tipo: "Queja", texto: "", avisados: "" }, "sólo con una foto");
  assert.deepEqual(notaDeSeguimiento(textoDeNota("Otro", "", ["Manu"])), { tipo: "Otro", texto: "", avisados: "@Manu" }, "sólo con un aviso");
  assert.equal(notaDeSeguimiento("hola, ¿cómo va?"), null, "un mensaje común del chat no es una nota");
  assert.equal(notaDeSeguimiento("📞 Llamada de seguimiento: x"), null, "sólo los tipos que existen");
});

test("la campanita: cuántos sin leer, el más nuevo arriba sin repetir, y marcar leído", () => {
  const l = [aviso("a", "2026-10-23T18:00:00Z"), aviso("b", "2026-10-23T17:00:00Z", "2026-10-23T17:05:00Z")];
  assert.equal(sinLeer(l), 1);
  const con = sumarAviso(l, aviso("c", "2026-10-23T19:00:00Z"));
  assert.deepEqual(con.map((a) => a.id), ["c", "a", "b"]);
  assert.deepEqual(sumarAviso(con, { ...aviso("a", "2026-10-23T18:00:00Z"), leidoEn: "2026-10-23T19:01:00Z" }).map((a) => a.id), ["c", "a", "b"], "el mismo aviso no se repite");
  const leidos = marcarEnLista(con, (a) => a.id === "c", "2026-10-23T19:02:00Z");
  assert.equal(sinLeer(leidos), 1);
  assert.equal(leidos.find((a) => a.id === "b")!.leidoEn, "2026-10-23T17:05:00Z", "lo ya leído no se toca");
  assert.equal(dondeEs(aviso("x", "2026-10-23T19:00:00Z")), "En la ficha de Saul Rivas Martinez");
  const ahora = Date.parse("2026-10-23T19:00:00Z");
  assert.deepEqual([hace("2026-10-23T18:59:40Z", ahora), hace("2026-10-23T18:45:00Z", ahora), hace("2026-10-23T15:00:00Z", ahora), hace("2026-10-22T10:00:00Z", ahora), hace("2026-10-19T10:00:00Z", ahora)],
    ["recién", "hace 15 min", "hace 4 h", "ayer", "hace 4 días"]);
});

test("leer el chat de una ficha avisa a la campanita para que vuelva a leer", () => {
  let veces = 0;
  const sacar = alCambiarAvisos(() => { veces += 1; });
  avisarCambioDeAvisos();
  sacar();
  avisarCambioDeAvisos();
  assert.equal(veces, 1);
});

test("«Agendar para resell» está en el Follow Up y cae en la etapa Renovación", () => {
  assert.ok(LISTAS_POR_DEFECTO.followUps.includes("Agendar para resell"));
  assert.equal(etapaDelFollowUp("Agendar para resell"), "renovacion");
});

test("fijar Follow Ups: de entrada «No contesta» y «Agendar para resell», sin mayúsculas ni tildes, y filtra la cartera", () => {
  assert.deepEqual(FIJADOS_POR_DEFECTO, ["No contesta", "Agendar para resell"]);
  assert.ok(mismoFollowUp("NO CONTESTA", " No contesta"));
  assert.ok(!mismoFollowUp("", ""), "vacío no es un Follow Up");
  assert.deepEqual(validarFijados(["No contesta", "no contesta", " ", 3, "Agendar para resell"]), ["No contesta", "Agendar para resell"]);
  assert.equal(validarFijados("No contesta"), null);
  const fila = (id: string, followUp: string) => ({ id, nombre: id, programa: "Hackear AI", followUp, etapa: etapaDelFollowUp(followUp) }) as unknown as FilaCartera;
  const cartera = [fila("a", "No contesta"), fila("b", "Agendar para resell"), fila("c", "Módulo 3"), fila("d", "no contesta")];
  assert.deepEqual(renglonesCartera(cartera, undefined, undefined, "No contesta").map((r) => r.id), ["a", "d"]);
  assert.deepEqual(renglonesCartera(cartera, undefined, "renovacion").map((r) => r.id), ["b"], "las etapas siguen como antes");
  assert.equal(renglonesCartera(cartera).length, 4);
});

test("«Contactados hoy / ayer» trae a los que se marcaron contactados ese día; el fijado cuenta a todos, no sólo a los en servicio", () => {
  /* Lili (24/10): «el filtro de no contestan / agendar para resell no se me actualiza» (contaba sólo los que están en servicio, y
     «Agendar para resell» casi siempre es de alguien que ya terminó) y «filtrar por la última fecha de contactado». */
  /* Liliana (11/12): «si contacto hoy a alguien no tendría que desaparecer de ayer»: cuenta cada día de contacto, no sólo el último. */
  const fila = (id: string, followUp: string, diasDeContacto: string[], enServicio = true) =>
    ({ id, nombre: id, programa: "Hackear IT", followUp, etapa: etapaDelFollowUp(followUp), diasDeContacto, enServicio }) as unknown as FilaCartera;
  const cartera = [
    fila("hoy", "Módulo 3", ["2026-10-24"]), fila("ayer", "No contesta", ["2026-10-23"]),
    fila("viejo", "No contesta", ["2026-10-01"]), fila("termino", "Agendar para resell", ["2026-10-24"], false),
    fila("dos", "Módulo 2", ["2026-10-01", "2026-10-23", "2026-10-24"]),
  ];
  assert.deepEqual(renglonesCartera(cartera, undefined, undefined, undefined, "2026-10-24").map((r) => r.id), ["hoy", "termino", "dos"]);
  assert.deepEqual(renglonesCartera(cartera, undefined, undefined, undefined, "2026-10-23").map((r) => r.id), ["ayer", "dos"], "contactarlo hoy no lo saca de ayer");
  assert.deepEqual(renglonesCartera(cartera, undefined, undefined, undefined, "2026-10-01").map((r) => r.id), ["viejo", "dos"], "y cualquier día del calendario");
  assert.deepEqual(renglonesCartera(cartera, undefined, undefined, "Agendar para resell").map((r) => r.id), ["termino"], "aunque ya no esté en servicio");
  const panel = readFileSync("src/components/mi-panel/PanelServicio.tsx", "utf8");
  assert.match(panel, /renglonesCartera\(lista \|\| fijado \|\| contactadoEl \|\| soloRenovaron \? panel\.cartera : base/, "con un fijado o «contactados» se mira toda la cartera");
  assert.match(panel, /const cuenta = panel\.cartera\.filter\(\(f\) => mismoFollowUp/, "el número del fijado cuenta lo mismo que trae");
});

test("la campanita dice de dónde viene el aviso: la ficha de la persona, o Contratos de PandaDoc", () => {
  assert.equal(dondeEs({ persona: "Ricardo Alberto Chi Garcia", tipo: "pandadoc" }), "En la ficha de Ricardo Alberto Chi Garcia");
  assert.equal(dondeEs({ persona: null, tipo: "pandadoc" } as never), "Contratos de PandaDoc");
  assert.equal(dondeEs({ persona: null } as never), "En el chat de una ficha");
});

test("el aviso de conciliar el origen dice qué mes es y cuánto hay, con el singular y sin lo que no hay", () => {
  const id = idDeAvisoOrigen("2026-10", "2026-11-01", "Santiago@Apicanta.com");
  assert.equal(id, "avi_ori_2026-10_2026-11-01_santiagoapicantacom");
  assert.equal(mesDeAvisoOrigen(id), "2026-10");
  assert.equal(mesDeAvisoOrigen("avi_cuo_abc"), null);
  assert.equal(dondeEs({ persona: null, tipo: "origen" }), "Conciliar el origen · se resuelve en tu panel");
  const uno = textoDelAvisoDeOrigen("2026-10", { total: 1, conVenta: 1, soloAgenda: 0, montos: { USD: 3000 } }, "Aldana Ytzcovich");
  assert.equal(uno.titulo, "Aldana te pide conciliar octubre 2026");
  assert.match(uno.cuerpo, /^1 venta \(US\$ 3\.000\) sin su origen/);
  const sinVenta = textoDelAvisoDeOrigen("2026-09", { total: 2, conVenta: 0, soloAgenda: 2, montos: {} }, "");
  assert.equal(sinVenta.titulo, "Finanzas te pide conciliar septiembre 2026");
  assert.match(sinVenta.cuerpo, /^2 agendas sin su origen/);
});

