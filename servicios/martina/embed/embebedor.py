#!/usr/bin/env python3
"""Embebedor del segundo cerebro de Martina: multilingual-e5-large (fastembed, ONNX, sin torch).

Escucha sólo en 127.0.0.1:8913. POST /embed {"textos": [...], "tipo": "query"|"passage"} → {"vectores": [[...1024]]}.
Es el mismo modelo con el que se embebió el cerebro (la academia y el barrido grande desde la Mac), así que las
preguntas de Martina caen en el mismo espacio que los trozos guardados.
"""
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fastembed import TextEmbedding

MODELO = os.environ.get("EMBED_MODELO", "intfloat/multilingual-e5-large")
emb = TextEmbedding(model_name=MODELO, cache_dir=os.environ.get("EMBED_CACHE", "/opt/apicanta-martina/embed/cache"))
# Prioridad: las preguntas (query) pasan antes que el embebido de fondo (passage). Los pasajes se
# procesan de a 4 y, entre tanda y tanda, ceden el turno si hay una pregunta esperando. Sin esto,
# una pregunta caía detrás de 24 pasajes y tardaba hasta un minuto (prueba de estrés del 08/12).
turno = threading.Condition()
ocupado = False
preguntas_esperando = 0


def _correr(textos, es_pregunta):
    global ocupado, preguntas_esperando
    with turno:
        if es_pregunta:
            preguntas_esperando += 1
        while ocupado or (not es_pregunta and preguntas_esperando > 0):
            turno.wait()
        if es_pregunta:
            preguntas_esperando -= 1
        ocupado = True
    try:
        return [[round(float(x), 5) for x in v] for v in emb.embed(textos, batch_size=16)]
    finally:
        with turno:
            ocupado = False
            turno.notify_all()


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        self._json(200, {"ok": True, "modelo": MODELO})

    def do_POST(self):
        if self.path != "/embed":
            return self._json(404, {"error": "no"})
        try:
            largo = int(self.headers.get("content-length", "0"))
            if largo > 5_000_000:
                return self._json(413, {"error": "muy grande"})
            p = json.loads(self.rfile.read(largo) or b"{}")
            textos = [str(t)[:4000] for t in p.get("textos", [])][:128]
            pre = "query: " if p.get("tipo") == "query" else "passage: "
            es_pregunta = p.get("tipo") == "query"
            todos = [pre + t for t in textos]
            paso = max(1, len(todos)) if es_pregunta else 4
            vs = []
            for i in range(0, len(todos), paso):
                vs += _correr(todos[i:i + paso], es_pregunta)
            self._json(200, {"vectores": vs})
        except Exception as e:  # noqa: BLE001
            self._json(500, {"error": str(e)[:200]})

    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8913), H).serve_forever()
