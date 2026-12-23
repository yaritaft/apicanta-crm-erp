"use client";

import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Input } from "@/components/ui/ui";
import { Asistente, Opcion, Pregunta } from "@/components/ui/Asistente";
import { useToast } from "@/components/ui/Toast";
import { fechaLarga, money } from "@/lib/format";
import { RESULTADOS_ALUMNO, type FilaResell } from "@/lib/clientes-cs";
import {
  compro, faltaEnPregunta, preguntasDelResell, preguntaTestimonio, PROGRAMAS_RESELL, resellCerrado, respuestaDelResell, type PreguntaResell, type RespuestaResell,
} from "@/lib/cierre-resell";
import { guardarCierreDeResell } from "./guardar-cierre";
import { nombreDePrograma, RESULTADOS_RESELL, SUB_MENTORIA, TESTIMONIOS_RESELL } from "./textos-resell";

/* ==================================================================
   «Cerrar» una llamada de resell o de testimonio, tipo Typeform (Lili,
   24/10): si grabó el testimonio (y el link), si compró (y qué), y el
   link del pitch. Queda en la agenda de resells y, si es de testimonio,
   también en el testimonio del alumno (su ficha): Lili no tiene que andar
   persiguiendo a nadie para saberlo. Qué se pregunta y qué se guarda está
   en lib/cierre-resell.ts, la misma regla que usa «Cerrar el día».
   ================================================================== */

const TITULOS: Record<PreguntaResell, string> = { testimonio: "Testimonio", link: "Grabación", resell: "Resell", compro: "Qué compró", mentoria: "Mentoría", pitch: "Pitch" };

const montoCs = (n: number) => money(n, "USD", Math.abs(n % 1) > 0.004 ? 2 : 0);

export function CerrarLlamada({ fila, onCerrar, onListo }: { fila: FilaResell; onCerrar: () => void; onListo: () => void }) {
  const toast = useToast();
  const r = fila.resell;
  const deTestimonio = preguntaTestimonio(r);
  /* Lo que ya tiene la fila viene elegido: se pregunta sólo lo que falta. */
  const [x, setX] = useState<RespuestaResell>(() => { const ya = respuestaDelResell(r); return { ...ya, programa: ya.programa || PROGRAMAS_RESELL[0] }; });
  const responder = (cambios: Partial<RespuestaResell>) => setX((p) => ({ ...p, ...cambios }));
  const [i, setI] = useState(0);
  const nombre = fila.alumno?.nombre || r.nombre || "el alumno";
  const primero = nombre.split(" ")[0];

  const ids = preguntasDelResell(r, x);
  const pasos = ids.map((id) => ({ id, titulo: TITULOS[id] }));
  const actual = Math.min(i, pasos.length - 1);
  const id = ids[actual];
  const falta = faltaEnPregunta(id, x);
  const elegir = (cambios: Partial<RespuestaResell>) => { responder(cambios); window.setTimeout(() => setI(actual + 1), 220); };

  const guardar = () => {
    if (falta) return;
    guardarCierreDeResell(fila, x);
    const noVino = x.testimonio === "no-se-presento" || x.resultado === "no-se-presento";
    const cashCollect = resellCerrado(r, x).cashCollect;
    toast(noVino ? `Listo: la llamada de ${primero} quedó cerrada como «No se presentó».${deTestimonio ? " Su testimonio vuelve a «Pendiente de agendar»." : ""}`
      : x.testimonio === "Se reagenda" ? `Listo: la llamada de ${primero} queda como reagendada (la nueva agenda entra sola).`
      : x.resultado === "seguimiento" ? `Guardado. La llamada de ${primero} sigue en tu panel hasta que se defina.`
        : `Listo: la llamada de ${primero} quedó cerrada${compro(x) && cashCollect ? ` (${montoCs(cashCollect)})` : ""}.`);
    onListo();
  };

  return createPortal(
    <Asistente
      etiqueta={`Cerrar la llamada de ${nombre}`} pasos={pasos} actual={actual} onCambiarPaso={setI}
      problema={falta} onCerrar={onCerrar} terminarTexto="Guardar" onTerminar={guardar}
    >
      {id === "testimonio" && (
        <>
          <Pregunta texto={`¿Grabaron el testimonio de ${primero}?`} sub={`Llamada del ${fechaLarga(r.fechaHora)}${r.closer ? ` con ${r.closer}` : ""}.`} />
          <div className="opciones opciones--lista">
            {TESTIMONIOS_RESELL.map((t, k) => (
              <Opcion key={t.valor} tecla={String(k + 1)} nombre={t.nombre} sub={t.sub} activo={x.testimonio === t.valor} onClick={() => elegir({ testimonio: t.valor })} />
            ))}
          </div>
        </>
      )}
      {id === "link" && (
        <>
          <Pregunta texto="Pegá el link de la grabación" sub="El del video del testimonio (Drive, Zoom, YouTube). Queda en su ficha, en Testimonio." />
          <Input value={x.linkTestimonio} onChange={(ev) => responder({ linkTestimonio: ev.target.value })} placeholder="https://drive.google.com/…" aria-label="Link de la grabación" autoFocus />
        </>
      )}
      {id === "resell" && (
        <>
          <Pregunta texto={`¿${primero} compró?`} sub={deTestimonio ? "El pitch que se hace después del testimonio, para renovar o subir de programa." : `Llamada del ${fechaLarga(r.fechaHora)}${r.closer ? ` con ${r.closer}` : ""}.`} />
          <div className="opciones opciones--lista">
            {RESULTADOS_RESELL.map((o, k) => (
              <Opcion key={o.valor} tecla={String(k + 1)} nombre={o.nombre} sub={o.sub} activo={x.resultado === o.valor}
                onClick={() => elegir({ resultado: o.valor })} />
            ))}
          </div>
        </>
      )}
      {id === "compro" && (
        <>
          <Pregunta texto="¿Qué compró?" sub="Y lo que se cobró, si ya pagó (opcional). La venta con su comprobante se carga como siempre." />
          <div className="opciones opciones--lista">
            {PROGRAMAS_RESELL.map((p, k) => <Opcion key={p} tecla={String(k + 1)} nombre={nombreDePrograma(p)} activo={x.programa === p} onClick={() => responder({ programa: p })} />)}
          </div>
          <div className="hk-field" style={{ maxWidth: 260 }}>
            <label className="hk-label">Cash collect (USD)</label>
            <Input value={x.cash} onChange={(ev) => responder({ cash: ev.target.value })} placeholder="1.200" inputMode="decimal" aria-label="Cash collect" />
          </div>
        </>
      )}
      {id === "mentoria" && (
        <>
          <Pregunta texto={`¿Cómo le fue a ${primero} en la mentoría?`} sub="Para analizar quién renueva según cómo le fue." />
          <div className="opciones opciones--lista">
            {RESULTADOS_ALUMNO.map((m, k) => (
              <Opcion key={m} tecla={String(k + 1)} nombre={m} sub={SUB_MENTORIA[m]} activo={x.mentoria === m}
                onClick={() => elegir({ mentoria: m })} />
            ))}
          </div>
        </>
      )}
      {id === "pitch" && (
        <>
          <Pregunta texto="¿El link del pitch?" sub="La grabación de la parte de la venta (Fathom, Zoom). Si no hay, dejalo vacío." />
          <Input value={x.pitch} onChange={(ev) => responder({ pitch: ev.target.value })} placeholder="https://…" aria-label="Link del pitch" autoFocus />
        </>
      )}
    </Asistente>,
    document.body,
  );
}
