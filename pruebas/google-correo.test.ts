import test from "node:test";
import assert from "node:assert/strict";
import { filaDeEvento, htmlATexto, leerMensaje } from "@/lib/google-correo-servidor";

/* Gmail y Calendar de la cuenta de la empresa (08/12): lo que se guarda de cada mail y de cada evento. */

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

test("un mail con texto plano y HTML se queda con el plano; los adjuntos se anotan sin bajarlos", () => {
  const m = leerMensaje({
    id: "m1", threadId: "t1",
    payload: {
      mimeType: "multipart/mixed",
      headers: [{ name: "From", value: "Ana <ana@x.com>" }, { name: "To", value: "yari@x.com" }, { name: "Subject", value: "Garantía nueva" }],
      parts: [
        { mimeType: "multipart/alternative", parts: [
          { mimeType: "text/plain", body: { data: b64("La garantía pasa a 30 días.\r\nSaludos") } },
          { mimeType: "text/html", body: { data: b64("<p>La garantía <b>pasa</b> a 30 días.</p>") } },
        ] },
        { mimeType: "application/pdf", filename: "contrato.pdf", body: { attachmentId: "a1", size: 1234 } },
      ],
    },
  });
  assert.equal(m.asunto, "Garantía nueva");
  assert.equal(m.de, "Ana <ana@x.com>");
  assert.equal(m.texto, "La garantía pasa a 30 días.\nSaludos");
  assert.deepEqual(m.adjuntos, [{ nombre: "contrato.pdf", tipo: "application/pdf", tamano: 1234 }]);
});

test("un mail sólo con HTML queda en texto legible, sin estilos, scripts ni entidades", () => {
  const m = leerMensaje({ id: "m2", threadId: "t2", payload: { mimeType: "text/html", body: { data: b64(
    "<html><head><style>p{color:red}</style></head><body><p>Hola&nbsp;Yari</p><script>x()</script><div>Precio: US&#36;2.000 &amp; cuotas</div></body></html>",
  ) } } });
  assert.equal(m.texto, "Hola Yari\nPrecio: US$2.000 & cuotas");
  assert.equal(htmlATexto("a<br>b<br/>c"), "a\nb\nc");
});

test("un mail vacío o sin encabezados no rompe", () => {
  const m = leerMensaje({ id: "m3", threadId: "t3" });
  assert.equal(m.texto, "");
  assert.equal(m.asunto, null);
  assert.deepEqual(m.adjuntos, []);
});

test("un evento guarda horario, invitados con su respuesta y el link de la reunión; el de todo el día, en hora argentina", () => {
  const f = filaDeEvento({
    id: "e1", status: "confirmed", summary: "Weekly", description: "<b>Orden</b> del día",
    start: { dateTime: "2026-12-09T12:00:00-03:00" }, end: { dateTime: "2026-12-09T13:00:00-03:00" },
    attendees: [{ email: "manu@x.com", displayName: "Manu", responseStatus: "accepted" }, { email: "juan@x.com", responseStatus: "needsAction" }],
    hangoutLink: "https://meet.google.com/abc", htmlLink: "https://calendar.google.com/e1",
  }, "yari@x.com");
  assert.equal(f.titulo, "Weekly");
  assert.equal(f.descripcion, "Orden del día");
  assert.equal(f.reunion, "https://meet.google.com/abc");
  assert.deepEqual(f.invitados, [{ email: "manu@x.com", nombre: "Manu", respuesta: "aceptó" }, { email: "juan@x.com", nombre: null, respuesta: "sin responder" }]);
  assert.equal(f.todoElDia, false);
  const dia = filaDeEvento({ id: "e2", start: { date: "2026-12-24" }, end: { date: "2026-12-25" } }, "yari@x.com");
  assert.equal(dia.todoElDia, true);
  assert.equal(dia.inicio, "2026-12-24T00:00:00-03:00");
  assert.equal(filaDeEvento({ id: "e3", status: "cancelled" }, "y").estado, "cancelled");
});
