"use client";

import React from "react";
import { BadgeResell } from "@/components/ui/BadgeResell";
import { Input, Textarea } from "@/components/ui/ui";
import { Pregunta } from "@/components/ui/Asistente";
import { Correo, Telefono } from "@/components/ui/Telefono";
import { Casillero } from "@/components/estados/Casillero";
import { COLOR_MENTORIA } from "@/components/estados/EstadoDeResell";
import { nombreDePrograma, RESULTADOS_RESELL, SUB_MENTORIA, TESTIMONIOS_RESELL } from "@/components/mi-panel/textos-resell";
import { compro, preguntasDelResell, preguntaTestimonio, PROGRAMAS_RESELL, type RespuestaResell } from "@/lib/cierre-resell";
import { RESULTADOS_ALUMNO, tonoDelResultadoAlumno, type FilaResell } from "@/lib/clientes-cs";
import { SITUACION_ALUMNO } from "@/lib/situacion-alumno";
import type { Resell, Sesion } from "@/lib/types";
import { textoFecha } from "./FiltroColumna";
import { HORA, nombreDePila } from "./eod-textos";
import { VentaDelCierre } from "./EodVenta";

/* ==================================================================
   Una llamada de resell o de testimonio en el cierre del día (Dante, 23/12:
   «¿podemos tener un cerrar el día también para las llamadas de resell,
   igual que con las llamadas normales?»). La misma pantalla que una de
   venta: a la izquierda la persona y cómo terminó, a la derecha lo que
   sigue. Pregunta y guarda lo mismo que «Cerrar la llamada» de la solapa
   Resell: la regla es una sola (lib/cierre-resell.ts).
   ================================================================== */

const MENTORIAS = RESULTADOS_ALUMNO.map((m) => ({ valor: m, nombre: m, color: COLOR_MENTORIA[tonoDelResultadoAlumno(m)] }));
const PROGRAMAS = PROGRAMAS_RESELL.map((p) => ({ valor: p, nombre: nombreDePrograma(p), color: "verde2" as const }));

export function PasoResell({ fila, r, x, hoy, venta, conPuerta, avisadaPor, onResponder, onVender, onSaltear }: {
  fila: FilaResell;
  /* La llamada como se pregunta: si era de testimonio al empezar, se sigue preguntando aunque se haya dicho que no era. */
  r: Resell;
  x: RespuestaResell; hoy: string;
  /* La venta de esta compra, si ya está cargada. */
  venta?: string;
  conPuerta: boolean; avisadaPor?: Sesion["ventaPorOtro"];
  onResponder: (c: Partial<RespuestaResell>) => void; onVender: () => void; onSaltear: () => void;
}) {
  const { alumno } = fila;
  const nombre = alumno?.nombre || r.nombre || "la persona";
  const deTestimonio = preguntaTestimonio(r);
  const preguntas = preguntasDelResell(r, x);
  const pide = (p: (typeof preguntas)[number]) => preguntas.includes(p);
  const abierto = Boolean(x.testimonio || x.resultado);
  const testimonio = TESTIMONIOS_RESELL.find((t) => t.valor === x.testimonio);
  const resultado = RESULTADOS_RESELL.find((o) => o.valor === x.resultado);
  const datos = ([
    ["Alumno", fila.situacion ? SITUACION_ALUMNO[fila.situacion].texto : ""], ["Programa", alumno?.plan ?? ""], ["Cohorte", alumno?.cohorte ?? ""],
  ] as [string, string][]).filter(([, v]) => v);

  return (
    <div className={`crm-eod__paso${abierto ? " crm-eod__paso--abierto" : ""}`}>
      <div className="crm-eod__izq stack-5">
        <div className="crm-eod__ficha">
          <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
            <span className="crm-eod__nombre">{nombre}</span>
            <BadgeResell clase={deTestimonio ? "testimonio" : "resell"} />
            <span className="t-sm t-subtle t-num">
              {fila.dia === hoy ? "Hoy" : textoFecha(fila.dia)} · {HORA.format(new Date(r.fechaHora))} hs{r.closer ? ` · ${r.closer}` : ""}
            </span>
          </div>
          <div className="row-wrap" style={{ gap: 12, alignItems: "center" }}>
            <Telefono valor={r.telefono} pais={alumno?.pais} vacio="Sin teléfono" />
            <Correo valor={r.email || alumno?.email} vacio="Sin mail" />
          </div>
          {datos.length > 0 && (
            <dl className="crm-eod__datos">
              {datos.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd title={v}>{v}</dd></div>))}
            </dl>
          )}
          {r.notas.trim() && <p className="t-sm t-subtle crm-eod__notas" title={r.notas}>{r.notas}</p>}
        </div>

        <Pregunta texto={`¿Cómo terminó la llamada con ${nombreDePila(nombre)}?`} />
        <div className="crm-eod__campos">
          {deTestimonio && (
            <div className="crm-eod__campo">
              <span className="t-label">¿Grabaron el testimonio?</span>
              <Casillero titulo="Testimonio" valor={x.testimonio} opciones={TESTIMONIOS_RESELL} vacio="Elegí si grabó" onElegir={(v) => onResponder({ testimonio: v })} />
              <span className="t-sm t-subtle">{!testimonio ? "El testimonio y el resell se cargan juntos." : testimonio.valor === "Grabó" ? "Pegá el link de la grabación." : `${testimonio.sub ?? "Queda anotado en su ficha"}.`}</span>
            </div>
          )}
          {pide("resell") && (
            <div className="crm-eod__campo">
              <span className="t-label">¿Compró?</span>
              <Casillero titulo="Resultado del resell" valor={x.resultado} opciones={RESULTADOS_RESELL} vacio="Elegí cómo salió" onElegir={(v) => onResponder({ resultado: v })} />
              <span className="t-sm t-subtle">{resultado ? `${resultado.sub}.` : "Renovó, subió de programa o todavía no."}</span>
            </div>
          )}
        </div>
        <button type="button" className="link t-sm" style={{ alignSelf: "flex-start" }} onClick={onSaltear}>Saltear esta llamada por ahora</button>
      </div>

      <div className="crm-eod__der" aria-hidden={!abierto}>
        <div className="crm-eod__der-caja stack-4">
          {abierto && (
            <>
              {pide("compro") && (
                <>
                  <div className="crm-eod__campos">
                    <div className="crm-eod__campo">
                      <span className="t-label">¿Qué compró?</span>
                      <Casillero titulo="Qué compró" valor={x.programa} opciones={PROGRAMAS} vacio="Elegí el programa" onElegir={(v) => onResponder({ programa: v })} />
                    </div>
                    <div className="crm-eod__campo">
                      <span className="t-label">Cash collect (USD) <span className="t-subtle">(opcional)</span></span>
                      <Input value={x.cash} onChange={(ev) => onResponder({ cash: ev.target.value })} placeholder="1.200" inputMode="decimal" aria-label="Cash collect" />
                    </div>
                  </div>
                  <VentaDelCierre nombre={nombre} venta={venta} conPuerta={conPuerta} porOtro={Boolean(x.ventaPorOtro)} avisadaPor={avisadaPor}
                    onVender={onVender} onPorOtro={(v) => onResponder({ ventaPorOtro: v })} />
                </>
              )}
              {pide("link") && (
                <div className="crm-eod__campo">
                  <span className="t-label">Link de la grabación del testimonio</span>
                  <Input value={x.linkTestimonio} onChange={(ev) => onResponder({ linkTestimonio: ev.target.value })} placeholder="https://drive.google.com/…" aria-label="Link de la grabación del testimonio" />
                </div>
              )}
              {pide("mentoria") && (
                <div className="crm-eod__campo">
                  <span className="t-label">¿Cómo le fue en la mentoría?</span>
                  <Casillero titulo="Mentoría" valor={x.mentoria} opciones={MENTORIAS} vacio="Elegí cómo le fue" onElegir={(v) => onResponder({ mentoria: v })} />
                  <span className="t-sm t-subtle">{x.mentoria ? `${SUB_MENTORIA[x.mentoria]}.` : "Para analizar quién renueva según cómo le fue."}</span>
                </div>
              )}
              {pide("pitch") && (
                <div className="crm-eod__campo">
                  <span className="t-label">Link del pitch <span className="t-subtle">(opcional)</span></span>
                  <Input value={x.pitch} onChange={(ev) => onResponder({ pitch: ev.target.value })} placeholder="https://…" aria-label="Link del pitch" />
                </div>
              )}
              <div className="crm-eod__campo">
                <span className="t-label">Nota <span className="t-subtle">(opcional)</span></span>
                <Textarea rows={2} value={x.nota ?? ""} onChange={(ev) => onResponder({ nota: ev.target.value })}
                  placeholder={compro(x) ? "Algo para acordarse" : "Qué dijo, qué le falta, cuándo lo volvés a llamar…"} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
