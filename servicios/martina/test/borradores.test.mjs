import { test } from "node:test";
import assert from "node:assert/strict";
import { extraerBorradores, elegirBorrador, normalizar, textoParaPrompt } from "../src/borradores.mjs";

const hace = (min) => new Date(Date.now() - min * 60_000).toISOString();
const borrador = { id: 1, para: "Dante", creadoEn: hace(30),
  borrador: "hola Dante! cómo va?\nmañana viernes antes de las 10 necesito el reporte de llamadas de la semana\nme confirmás que llegás? 🙌" };

test("extrae cada «avisale a» con un mensaje por línea, sin comillas y con lo de antes afuera", () => {
  const r = extraerBorradores("dale, lo empujo\n\navisale a Dante:\n\"hola Dante! cómo va?\"\nmañana antes de las 10 el reporte\n\navisale a **Lili**: che, lo de Marco");
  assert.deepEqual(r, [
    { para: "Dante", mensajes: ["hola Dante! cómo va?", "mañana antes de las 10 el reporte"] },
    { para: "Lili", mensajes: ["che, lo de Marco"] },
  ]);
  assert.deepEqual(extraerBorradores("listo, anotado"), []);
});

test("reconoce la versión de Manu igual, editada o en varias partes, y no un pedido nuevo", () => {
  const igual = elegirBorrador([borrador], "Hola Dante! Cómo va?\nMañana viernes antes de las 10 necesito el reporte de llamadas de la semana\nMe confirmás que llegás? 🙌");
  assert.equal(igual?.b.id, 1);
  assert.equal(normalizar(igual.b.borrador), normalizar("Hola Dante! Cómo va? Mañana viernes antes de las 10 necesito el reporte de llamadas de la semana. Me confirmás que llegás? 🙌"));

  const editada = elegirBorrador([borrador], "Dante buen día, mañana antes de las 10 necesito sí o sí el reporte de llamadas de la semana. Gracias!");
  assert.equal(editada?.b.id, 1);

  /* Manu lo acorta mucho: igual es su versión. */
  const largo = { ...borrador, borrador: "Hola Dante, buen día!\nMañana viernes 11 necesito que pases el reporte de llamadas antes de las 10\nMe confirmás que llegás?\nSi hay algo que te trabe para tenerlo, decime hoy así lo vemos y no nos agarra justo" };
  assert.equal(elegirBorrador([largo], "Dante buen día! Mañana antes de las 10 necesito el reporte de llamadas.\nAvisame cualquier cosa. Gracias!")?.b.id, 1);
  assert.equal(elegirBorrador([largo], "y fijate lo del reporte de llamadas de Dante"), null);

  assert.equal(elegirBorrador([borrador], "decile a Dante que mañana hay reunión a las 10"), null);
  assert.equal(elegirBorrador([borrador], "cómo viene el webinar del 20? quién tiene la landing"), null);

  const viejo = { ...borrador, creadoEn: hace(60 * 24 * 7) };
  assert.equal(elegirBorrador([viejo], borrador.borrador), null);

  const yaRespondido = { ...borrador, version: "Dante buen día, mañana antes de las 10 el reporte", respondidoEn: hace(1) };
  assert.equal(elegirBorrador([yaRespondido], "me confirmás que llegás con el reporte de llamadas?")?.juntando, true);
  assert.equal(elegirBorrador([{ ...yaRespondido, respondidoEn: hace(30) }], "me confirmás que llegás con el reporte de llamadas?"), null);
});

test("el prompt trae la guía, cómo viene y sólo los pares que Manu cambió", () => {
  const lista = [
    { ...borrador, version: "Dante buen día, el reporte mañana antes de las 10 porfa", igual: false, respondidoEn: hace(5) },
    { id: 2, para: "Lili", borrador: "che lili, lo de Marco?", version: "che lili, lo de Marco?", igual: true, creadoEn: hace(90), respondidoEn: hace(80) },
  ];
  const t = textoParaPrompt(lista, "- Saluda con «buen día»");
  assert.match(t, /de tus últimos 2 borradores, Manu mandó 1 sin tocar/);
  assert.match(t, /Saluda con «buen día»/);
  assert.match(t, /Lo que mandó Manu:\n {4}Dante buen día/);
  assert.doesNotMatch(t, /Para Lili/);
  assert.equal(textoParaPrompt([], ""), "");
});
