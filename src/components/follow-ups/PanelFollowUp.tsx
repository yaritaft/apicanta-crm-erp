"use client";

import React, { useState } from "react";
import { CalendarCheck2, CalendarPlus, Check, ChevronDown, Copy, MessageCircleReply, PenLine, Plus, Quote, RotateCcw, SkipForward, UserRound, Video } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Badge, Button, Chip, Field, Textarea } from "@/components/ui/ui";
import { CampoFecha, Desplegable } from "@/components/ui/Campos";
import { Telefono } from "@/components/ui/Telefono";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { useSesion } from "@/lib/auth";
import { useEstado } from "@/lib/store";
import { miembroDeCloser } from "@/lib/crm";
import { agregarPaso, cambiarSituacion, guardarPlan, guardarToque, ponerEnCalendario, useFollowUps } from "@/lib/follow-ups/cliente";
import { diaAR, horaAR, noSePudoEscribir, type LlamadaFu, type Toque } from "@/lib/follow-ups/calculo";
import { CANALES, type Canal } from "@/lib/follow-ups/criterio";
import type { FilaFu } from "@/lib/follow-ups/tabla";
import { CanalFu, cuandoTexto, useAccionesFu } from "./comunes";

/* ==================================================================
   El follow up de una persona: qué pasó en la llamada, el paso que toca
   con su mensaje para corregir y copiar, y los que vienen. Todo se corrige
   en el lugar y se guarda solo al salir del campo.
   ================================================================== */

const aCampo = (iso: string) => { const ms = Date.parse(iso); return `${diaAR(ms)}T${horaAR(ms)}`; };
const deCampo = (v: string) => { const ms = Date.parse(`${v.length === 10 ? `${v}T10:30` : v.slice(0, 16)}:00-03:00`); return Number.isFinite(ms) ? new Date(ms).toISOString() : null; };
const MOTIVOS = ["Compró por otro lado", "Dijo que no", "No contesta más", "No califica", "Lo sigue otra persona"];

export function PanelFollowUp({ f, abierto, cargando, ahora, llamada, editar, onCerrar }: {
  f: FilaFu | null; abierto: boolean; cargando: boolean; ahora: number; llamada: LlamadaFu | undefined; editar: boolean; onCerrar: () => void;
}) {
  return (
    <Drawer abierto={abierto} onCerrar={onCerrar} titulo={f?.nombre ?? "Follow up"} clase="drawer--fu">
      {f ? <Cuerpo f={f} ahora={ahora} llamada={llamada} editar={editar} /> : <p className="t-sm t-subtle">{cargando ? "Cargando…" : "Este follow up no existe o no es tuyo."}</p>}
    </Drawer>
  );
}

function Cuerpo({ f, ahora, llamada, editar }: { f: FilaFu; ahora: number; llamada: LlamadaFu | undefined; editar: boolean }) {
  const { criterio } = useFollowUps();
  const e = useEstado();
  const sesion = useSesion();
  const abrirFicha = useAbrirFicha();
  const { avisar, toast } = useAccionesFu();
  const [panel, setPanel] = useState<"" | "contesto" | "otra" | "paso" | "cerrar">("");
  const [conCal, setConCal] = useState(false);
  const p = f.plan, x = p.contexto ?? {};
  const alternar = (q: typeof panel) => setPanel((a) => (a === q ? "" : q));
  /* Va en el calendario de quien atendió: el botón es sólo suyo. Sin nube (app local) se muestra igual. */
  const miCorreo = sesion.email?.toLowerCase();
  const esMia = !miCorreo || miembroDeCloser(f.closer, e.equipo)?.email?.trim().toLowerCase() === miCorreo;
  const datos: [string, string | null | undefined][] = [["Lo que lo mueve", x.ancla], ["Le duele", x.dolor], ["Quiere", x.deseo], ["Dijo que lo frena", x.freno], ["Decide con", x.decide], ["Quedaron en", x.pactado], ["Se habló de", x.programa]];
  const hayDatos = datos.some(([, v]) => v) || x.frase;
  const activo = p.estado === "activo";
  const visibles = f.toques.filter((t) => t.estado !== "salteado" || t.hechoEn || f.toques.length <= f.total + 3);
  const ultimoHecho = [...f.toques].reverse().find((t) => t.estado === "hecho");

  async function calendario() {
    setConCal(true);
    const r = await ponerEnCalendario(p.id, !p.enCalendario);
    setConCal(false);
    avisar(r, p.enCalendario ? "Sacado de tu Google Calendar." : "Puesto en tu Google Calendar. Si movés un paso acá, se mueve allá.");
  }

  return (
    <div className="fu-panel">
      <div className="fu-panel__barra">
        <Telefono valor={f.telefono} pais={f.pais} vacio="Sin teléfono" />
        {f.grabacion && <a className="hk-btn hk-btn--ghost hk-btn--sm" href={f.grabacion} target="_blank" rel="noreferrer"><Video size={15} aria-hidden /> Grabación</a>}
        {llamada && <Button sm variante="ghost" icono={<UserRound size={15} />} onClick={() => abrirFicha(p.id, "llamadas")}>Ficha</Button>}
        {editar && esMia && activo && (
          <Button sm variante="secondary" cargando={conCal} icono={p.enCalendario ? <CalendarCheck2 size={15} /> : <CalendarPlus size={15} />} onClick={() => void calendario()}>
            {p.enCalendario ? "En mi calendario" : "Poner en mi calendario"}
          </Button>
        )}
      </div>

      {!activo && (
        <div className="fu-aviso">
          <span><b>{p.estado === "cerrado" ? "Follow up cerrado" : "En pausa"}</b>{p.motivo ? `: ${p.motivo}` : ""}</span>
          {editar && <Button sm variante="secondary" icono={<RotateCcw size={14} />} onClick={async () => avisar(await guardarPlan(p, { estado: "activo", motivo: null }), "Reabierto.")}>Reabrir</Button>}
        </div>
      )}

      <section className="fu-bloque" aria-label="La llamada">
        <div className="fu-situacion">
          <Field label="Situación">
            <Desplegable aria-label="Situación" disabled={!editar} value={p.situacion} opciones={criterio.situaciones.map((s) => ({ valor: s.id, texto: s.titulo }))}
              onChange={async (ev) => {
                if (ev.target.value === p.situacion) return;
                const s: LlamadaFu = llamada ?? { id: p.id, inicia: f.llamadaEn };
                avisar(await cambiarSituacion(p, ev.target.value, s), "Situación cambiada: van los pasos de esa situación.");
              }} />
          </Field>
          <span className="t-sm t-subtle">Llamada del {cuandoTexto(f.llamadaEn, ahora)}{f.closer ? ` con ${f.closer}` : ""}{f.estadoLlamada ? ` · ${f.estadoLlamada}` : ""}</span>
        </div>
        {x.frase && <blockquote className="fu-frase"><Quote size={15} aria-hidden /><span>{x.frase}{x.minuto && <span className="qc-min">{x.minuto}</span>}</span></blockquote>}
        {hayDatos && <dl className="fu-datos">{datos.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        {editar && activo && !p.pedido && p.escritoCon && !x.ancla && (
          <div className="fu-aviso fu-aviso--ambar"><span><b>Falta lo que lo mueve.</b> {p.escritoCon === "notas" ? "No hay grabación de esta llamada" : "En la llamada no quedó claro"}. Contalo en «Pedir otra versión» y los mensajes salen con eso.</span></div>
        )}
        {x.cuidado && <div className="fu-aviso fu-aviso--ambar"><span><b>A tener en cuenta:</b> {x.cuidado}</span></div>}
      </section>

      {activo && p.pedido && (
        noSePudoEscribir(p)
          ? <div className="fu-aviso fu-aviso--ambar"><span>No se pudieron escribir los mensajes para esta persona. Por ahora van los de siempre.</span>{editar && <Button sm variante="secondary" onClick={async () => avisar(await guardarPlan(p, { pedido: p.pedido }), "Pedido de nuevo.")}>Probar de nuevo</Button>}</div>
          : <div className="fu-aviso"><span className="fu-escribiendo"><PenLine size={14} aria-hidden /> {p.pedido === "reescribir" ? "Julieta está reescribiendo los pasos que faltan." : "Éstos son los mensajes de siempre. Julieta escribe los de esta persona apenas entra la grabación."}</span></div>
      )}

      <ol className="fu-pasos">
        {visibles.map((t) => <Paso key={`${t.id}:${t.mensajeOriginal ?? ""}`} t={t} abierto={t.id === f.toca?.id} ahora={ahora} editar={editar} />)}
      </ol>

      {editar && (
        <div className="fu-acciones">
          {activo && <Button sm variante={panel === "contesto" ? "secondary" : "ghost"} icono={<MessageCircleReply size={15} />} onClick={() => alternar("contesto")}>Me contestó</Button>}
          {activo && <Button sm variante={panel === "otra" ? "secondary" : "ghost"} icono={<PenLine size={15} />} onClick={() => alternar("otra")}>Pedir otra versión</Button>}
          {activo && <Button sm variante={panel === "paso" ? "secondary" : "ghost"} icono={<Plus size={15} />} onClick={() => alternar("paso")}>Sumar un paso</Button>}
          {activo && <Button sm variante={panel === "cerrar" ? "secondary" : "ghost"} onClick={() => alternar("cerrar")}>Cerrar follow up</Button>}
        </div>
      )}
      {panel === "contesto" && <Contesto f={f} ultimo={ultimoHecho ?? f.toca} listo={() => setPanel("")} />}
      {panel === "otra" && <OtraVersion f={f} listo={() => setPanel("")} />}
      {panel === "paso" && <PasoNuevo f={f} ahora={ahora} listo={() => setPanel("")} />}
      {panel === "cerrar" && (
        <div className="fu-form">
          <span className="hk-label">¿Cómo terminó?</span>
          <div className="fu-chips">{MOTIVOS.map((m) => <Chip key={m} activo={false} onClick={async () => { if (avisar(await guardarPlan(p, { estado: "cerrado", motivo: m, pedido: null }), "Follow up cerrado.")) setPanel(""); else toast("Sigue abierto.", "err"); }}>{m}</Chip>)}</div>
        </div>
      )}
    </div>
  );
}

function Paso({ t, abierto, ahora, editar }: { t: Toque; abierto: boolean; ahora: number; editar: boolean }) {
  const { avisar, copiar, hecho, saltear } = useAccionesFu();
  const [ver, setVer] = useState(abierto);
  const [texto, setTexto] = useState(t.mensaje);
  /* Al hacer uno, se abre solo el que sigue. */
  const [antes, setAntes] = useState(abierto);
  if (antes !== abierto) { setAntes(abierto); setVer(abierto); }
  const pendiente = t.estado === "pendiente";
  const guardarTexto = async () => { const x = texto.trim(); if (x && x !== t.mensaje) avisar(await guardarToque(t, { mensaje: x }), "Mensaje guardado."); };
  const filas = Math.min(12, Math.max(3, Math.ceil(texto.length / 62) + (texto.match(/\n/g)?.length ?? 0)));
  return (
    <li className={`fu-paso fu-paso--${t.estado}${abierto ? " fu-paso--toca" : ""}`}>
      <button type="button" className="fu-paso__cab" aria-expanded={ver} onClick={() => setVer((x) => !x)}>
        <span className="fu-paso__marca" aria-hidden>{t.estado === "hecho" ? <Check size={13} /> : t.estado === "salteado" ? <SkipForward size={12} /> : t.orden}</span>
        <span className="fu-paso__que"><span className="t-strong">{t.objetivo || "Paso propio"}</span>
          <span className="t-sm t-subtle fu-paso__meta"><span className="t-num">{t.estado === "hecho" && t.hechoEn ? `Hecho ${cuandoTexto(t.hechoEn, ahora).toLowerCase()}` : t.estado === "salteado" ? "Salteado" : cuandoTexto(t.venceEn, ahora)}</span><CanalFu canal={t.canal} />{t.respondio && <Badge variante="success">Contestó</Badge>}</span>
        </span>
        <ChevronDown size={16} aria-hidden className={`fu-paso__flecha${ver ? " fu-paso__flecha--abierta" : ""}`} />
      </button>
      {ver && (
        <div className="fu-paso__cuerpo">
          {pendiente && editar
            ? <Textarea rows={filas} value={texto} aria-label="Mensaje" onChange={(ev) => setTexto(ev.target.value)} onBlur={() => void guardarTexto()} />
            : <p className="fu-paso__texto">{t.mensaje}</p>}
          {t.porque && <p className="t-sm t-subtle fu-paso__porque">{t.porque}</p>}
          {t.respuesta && <p className="fu-respuesta"><b>Contestó:</b> {t.respuesta}</p>}
          {editar && pendiente && (
            <div className="fu-paso__pie">
              <Button sm variante={abierto ? "primary" : "secondary"} icono={<Copy size={14} />} onClick={() => void copiar({ canal: t.canal, mensaje: texto })}>{t.canal === "audio" ? "Copiar guion" : "Copiar mensaje"}</Button>
              <Button sm variante="secondary" icono={<Check size={15} />} onClick={async () => { await guardarTexto(); await hecho({ ...t, mensaje: texto.trim() || t.mensaje }); }}>Listo</Button>
              <Button sm variante="ghost" onClick={() => void saltear(t)}>Saltear</Button>
              <div className="fu-paso__fecha"><CampoFecha conHora aria-label="Cuándo" value={aCampo(t.venceEn)} onChange={async (ev) => { const v = deCampo(ev.target.value); if (v && v !== t.venceEn) avisar(await guardarToque(t, { venceEn: v }), "Paso movido."); }} /></div>
            </div>
          )}
          {editar && !pendiente && <Button sm variante="ghost" icono={<RotateCcw size={14} />} onClick={async () => avisar(await guardarToque(t, { estado: "pendiente" }), "Vuelve a estar pendiente.")}>Deshacer</Button>}
        </div>
      )}
    </li>
  );
}

type Salida = "sigue" | "fecha" | "no";
function Contesto({ f, ultimo, listo }: { f: FilaFu; ultimo: Toque | undefined; listo: () => void }) {
  const { avisar } = useAccionesFu();
  const [dijo, setDijo] = useState("");
  const [salida, setSalida] = useState<Salida>("sigue");
  const [fecha, setFecha] = useState("");
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    setGuardando(true);
    const texto = dijo.trim();
    let bien = true;
    if (ultimo) bien = avisar(await guardarToque(ultimo, { ...(ultimo.estado === "hecho" ? {} : { estado: "hecho" as const }), respondio: true, respuesta: texto || null }));
    const cuando = deCampo(fecha);
    if (bien && salida === "fecha" && cuando) {
      const sigue = f.toques.find((t) => t.estado === "pendiente" && t.id !== ultimo?.id);
      bien = sigue ? avisar(await guardarToque(sigue, { venceEn: cuando }))
        : avisar(await agregarPaso(f.plan, { venceEn: cuando, canal: "whatsapp", objetivo: "Retomar en la fecha que pidió.", mensaje: "Hola, quedamos en hablar hoy. ¿Cómo venís?" }));
    }
    if (bien) bien = avisar(await guardarPlan(f.plan, salida === "no" ? { estado: "cerrado", motivo: "Dijo que no", pedido: null } : { pedido: "reescribir", notaPedido: `La persona contestó: ${texto || "sigue interesada"}. Los pasos que faltan tienen que partir de eso.` }),
      salida === "no" ? "Follow up cerrado." : "Anotado. Julieta reescribe lo que falta con lo que te contestó.");
    setGuardando(false);
    if (bien) listo();
  }
  return (
    <div className="fu-form">
      <Field label="¿Qué te dijo?"><Textarea rows={3} autoFocus value={dijo} placeholder="Pegá su mensaje o contalo con tus palabras" onChange={(ev) => setDijo(ev.target.value)} /></Field>
      <div className="fu-chips">
        <Chip activo={salida === "sigue"} onClick={() => setSalida("sigue")}>Sigue interesado</Chip>
        <Chip activo={salida === "fecha"} onClick={() => setSalida("fecha")}>Pidió otra fecha</Chip>
        <Chip activo={salida === "no"} onClick={() => setSalida("no")}>No va a avanzar</Chip>
      </div>
      {salida === "fecha" && <Field label="¿Cuándo le escribís?"><CampoFecha conHora value={fecha} onChange={(ev) => setFecha(ev.target.value)} aria-label="Cuándo le escribís" /></Field>}
      <Button sm variante="secondary" cargando={guardando} disabled={salida === "fecha" && !deCampo(fecha)} onClick={() => void guardar()}>Guardar</Button>
    </div>
  );
}

function OtraVersion({ f, listo }: { f: FilaFu; listo: () => void }) {
  const { avisar } = useAccionesFu();
  const [nota, setNota] = useState("");
  return (
    <div className="fu-form">
      <Field label="¿Qué cambiarías?"><Textarea rows={3} autoFocus value={nota} placeholder="Más corto, que hable de la entrevista que tuvo, sin nombrar la plata…" onChange={(ev) => setNota(ev.target.value)} /></Field>
      <Button sm variante="secondary" onClick={async () => { if (avisar(await guardarPlan(f.plan, { pedido: "reescribir", notaPedido: nota.trim() || null }), "Pedido. Julieta reescribe los pasos que faltan.")) listo(); }}>Pedir</Button>
    </div>
  );
}

function PasoNuevo({ f, ahora, listo }: { f: FilaFu; ahora: number; listo: () => void }) {
  const { avisar } = useAccionesFu();
  const [canal, setCanal] = useState<Canal>("whatsapp");
  const [cuando, setCuando] = useState(aCampo(new Date(ahora + 86_400_000).toISOString()));
  const [mensaje, setMensaje] = useState("");
  const iso = deCampo(cuando);
  return (
    <div className="fu-form">
      <div className="fu-chips">{CANALES.map((c) => <Chip key={c.valor} activo={canal === c.valor} onClick={() => setCanal(c.valor)}>{c.texto}</Chip>)}</div>
      <Field label="Cuándo"><CampoFecha conHora value={cuando} onChange={(ev) => setCuando(ev.target.value)} aria-label="Cuándo" /></Field>
      <Field label="Mensaje"><Textarea rows={3} value={mensaje} onChange={(ev) => setMensaje(ev.target.value)} /></Field>
      <Button sm variante="secondary" disabled={!iso || !mensaje.trim()} onClick={async () => { if (iso && avisar(await agregarPaso(f.plan, { venceEn: iso, canal, objetivo: "Paso propio", mensaje: mensaje.trim() }), "Paso sumado.")) listo(); }}>Sumar</Button>
    </div>
  );
}
