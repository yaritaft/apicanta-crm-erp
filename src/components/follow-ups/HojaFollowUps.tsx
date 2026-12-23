"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarCheck2, Check, Copy, PenLine, MessageCircleReply } from "lucide-react";
import { PageHead } from "@/components/shell/PageHead";
import { Badge, Button, Empty, Tabs } from "@/components/ui/ui";
import { Desplegable } from "@/components/ui/Campos";
import { Telefono } from "@/components/ui/Telefono";
import { useSesion } from "@/lib/auth";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { useEstado } from "@/lib/store";
import { useParamsURL } from "@/lib/useParamsURL";
import { miembroDeCloser } from "@/lib/crm";
import { armarPlan, ponerFollowUpsDePrueba, useFollowUps } from "@/lib/follow-ups/cliente";
import { followUpsDemo } from "@/lib/follow-ups/demo";
import { faltaPlan, noSePudoEscribir, reservaAbierta, type Cuando } from "@/lib/follow-ups/calculo";
import { filasFu, paraHoy, type FilaFu, type PersonaFu } from "@/lib/follow-ups/tabla";
import { CanalFu, cuandoTexto, useAccionesFu } from "./comunes";
import { PanelFollowUp } from "./PanelFollowUp";
import { TablaFollowUps } from "./TablaFollowUps";
import { CriterioFollowUps } from "./CriterioFollowUps";

/* ==================================================================
   Follow ups (Mariano y Juan, 22/12): a quién escribirle hoy después de
   una llamada que no cerró, con el mensaje listo para copiar.
   «Para hoy» es la lista de trabajo: una persona, un paso. «Todos» es la
   tabla con filtros. «Criterio» son las reglas con las que se arma todo:
   qué pasos lleva cada situación y qué se puede decir.
   El plan abierto va en el link (?plan=): es el que llega en el evento del
   calendario.
   ================================================================== */

const TITULOS: Record<Cuando, string> = { vencido: "Atrasados", hoy: "Hoy", proximo: "Próximos 7 días" };

export function HojaFollowUps() {
  const fu = useFollowUps();
  const e = useEstado();
  const sesion = useSesion();
  const { acceso } = useAcceso();
  const [v, cambiar] = useParamsURL({ seccion: "hoy", closer: "", plan: "", pag: "1" });
  /* Sólo en desarrollo: ?demo=40 carga follow ups inventados para ver y estresar la pantalla. */
  const demo = useSearchParams().get("demo");
  useEffect(() => { if (process.env.NODE_ENV === "development" && demo) ponerFollowUpsDePrueba(followUpsDemo(Math.min(3000, Number(demo) || 40))); }, [demo]);
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { const r = window.setInterval(() => setAhora(Date.now()), 60_000); return () => window.clearInterval(r); }, []);

  const sesiones = useMemo(() => new Map(e.sesiones.map((s) => [s.id, s])), [e.sesiones]);
  const persona = useMemo(() => {
    const leads = new Map(e.leads.map((l) => [l.id, l])), contactos = new Map(e.contactos.map((c) => [c.id, c]));
    return (id: string): PersonaFu => {
      const s = sesiones.get(id), d = fu.demo.get(id);
      if (!s) return d ? { ...d } : {};
      const l = s.leadId ? leads.get(s.leadId) : undefined, c = contactos.get(s.contactoId ?? l?.contactoId ?? "");
      return { nombre: c?.nombre || l?.nombre || s.invitado, telefono: c?.telefono || l?.telefono, pais: c?.pais || l?.pais, grabacion: s.grabacion, llamadaEn: s.inicia, estadoLlamada: s.estadoLlamada };
    };
  }, [sesiones, e.leads, e.contactos, fu.demo]);

  const todas = useMemo(() => filasFu(fu.planes, fu.porPlan, fu.criterio, persona, ahora), [fu.planes, fu.porPlan, fu.criterio, persona, ahora]);
  const closers = useMemo(() => [...new Set(todas.map((f) => f.closer).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), [todas]);
  const closer = closers.includes(v.closer) ? v.closer : "";
  const filas = useMemo(() => (closer ? todas.filter((f) => f.closer === closer) : todas), [todas, closer]);
  const hoy = useMemo(() => paraHoy(filas, ahora), [filas, ahora]);
  const editar = puedeEditar(acceso, "sesiones");

  /* Las llamadas de estos días que quedaron para seguir y todavía no tienen su plan. */
  const sinPlan = useMemo(() => {
    if (fu.estado !== "listo") return [];
    const con = new Set(fu.planes.map((p) => p.id));
    const cuotas = new Map<string, { esReserva: boolean; estado: string }[]>();
    for (const c of e.cuotas) cuotas.set(c.ventaId, [...(cuotas.get(c.ventaId) ?? []), c]);
    const ventas = e.ventas.map((x) => ({ sesionId: x.sesionId, estado: x.estado, reservaAbierta: reservaAbierta(cuotas.get(x.id) ?? []) }));
    const venden = acceso?.soloLoSuyo && acceso.miembroId ? acceso.miembroId : null;
    return e.sesiones.filter((s) => s.anfitrion && !con.has(s.id) && (!closer || s.anfitrion === closer)
      && (!venden || miembroDeCloser(s.anfitrion, e.equipo)?.id === venden)
      && faltaPlan(s, { ventas, otras: e.sesiones, ahora })).sort((a, b) => b.inicia.localeCompare(a.inicia));
  }, [fu.estado, fu.planes, e.sesiones, e.ventas, e.cuotas, e.equipo, closer, ahora, acceso]);

  const seccion = v.seccion === "todos" || v.seccion === "criterio" ? v.seccion : "hoy";
  const abrir = (id: string | null) => cambiar({ plan: id });
  const abierta = todas.find((f) => f.id === v.plan) ?? null;
  const cuantos = hoy.vencido.length + hoy.hoy.length;

  return (
    <div className="fu-page">
      <PageHead titulo="Follow ups" acciones={closers.length > 1 && seccion !== "criterio" ? (
        <div className="fu-closer"><Desplegable aria-label="Closer" value={closer} onChange={(ev) => cambiar({ closer: ev.target.value || null, pag: null })} opciones={[{ valor: "", texto: "Todos los closers" }, ...closers]} /></div>
      ) : undefined} />
      <Tabs valor={seccion} onChange={(x) => cambiar({ seccion: x === "hoy" ? null : x, pag: null })} opciones={[
        { valor: "hoy", texto: <>Para hoy <span className="t-num t-subtle">{cuantos}</span></> },
        { valor: "todos", texto: <>Todos <span className="t-num t-subtle">{filas.length}</span></> },
        { valor: "criterio", texto: "Criterio" },
      ]} />
      {fu.estado === "error" ? (
        <Empty icono={<MessageCircleReply size={22} />} titulo="No se pudieron leer los follow ups" texto="Probá recargar la página. Si sigue, avisale a Juan." />
      ) : fu.estado !== "listo" ? (
        <div className="qc-cargando" aria-label="Cargando"><span style={{ height: 96 }} /><span style={{ height: 280 }} /></div>
      ) : seccion === "criterio" ? (
        <CriterioFollowUps closers={closers} email={sesion.email?.toLowerCase() ?? null} />
      ) : seccion === "todos" ? (
        <TablaFollowUps filas={filas} pagina={v.pag} onPagina={(p) => cambiar({ pag: p ? String(p + 1) : null })} abrir={abrir} />
      ) : (
        <>
          {cuantos === 0 && (
            <Empty icono={<CalendarCheck2 size={22} />} titulo="No hay follow ups para hoy"
              texto={hoy.proximo.length ? "Abajo están los que siguen." : "Cuando una llamada queda en seguimiento, acá aparece a quién escribirle y qué decirle."} />
          )}
          {(["vencido", "hoy", "proximo"] as const).map((k) => hoy[k].length > 0 && (
            <section key={k} className="fu-grupo" aria-label={TITULOS[k]}>
              <h2 className={`fu-grupo__titulo${k === "vencido" ? " fu-grupo__titulo--rojo" : ""}`}>{TITULOS[k]} <span className="t-num t-subtle">{hoy[k].length}</span></h2>
              <ul className="fu-lista">{hoy[k].map((f) => <Renglon key={f.id} f={f} ahora={ahora} abrir={abrir} conCloser={!closer && closers.length > 1} editar={editar} chico={k === "proximo"} />)}</ul>
            </section>
          ))}
          {editar && sinPlan.length > 0 && <SinPlan llamadas={sinPlan} persona={persona} quien={sesion.email ?? null} abrir={abrir} conCloser={!closer && closers.length !== 1} />}
        </>
      )}
      <PanelFollowUp key={abierta?.id ?? "nada"} f={abierta} abierto={Boolean(v.plan)} cargando={fu.estado !== "listo"} ahora={ahora} llamada={abierta ? sesiones.get(abierta.id) : undefined} editar={editar} onCerrar={() => abrir(null)} />
    </div>
  );
}

function Renglon({ f, ahora, abrir, conCloser, editar, chico }: { f: FilaFu; ahora: number; abrir: (id: string) => void; conCloser: boolean; editar: boolean; chico: boolean }) {
  const { copiar, hecho } = useAccionesFu();
  const t = f.toca!;
  return (
    <li className={`fu-item fu-item--${f.cuando}`}>
      <div className="fu-item__cuando"><span className="t-num t-strong">{cuandoTexto(t.venceEn, ahora)}</span><CanalFu canal={t.canal} /></div>
      <div className="fu-item__cuerpo">
        <div className="fu-item__quien">
          <button type="button" className="link t-strong" onClick={() => abrir(f.id)}>{f.nombre}</button>
          <Badge variante="neutral">{f.situacion}</Badge>
          <span className="t-sm t-subtle t-num">Paso {f.hechos + 1} de {f.total}{conCloser && f.closer ? ` · ${f.closer}` : ""}</span>
        </div>
        {!chico && <p className="fu-item__mensaje">{t.mensaje}</p>}
        {!chico && f.plan.pedido && !noSePudoEscribir(f.plan) && <span className="t-sm t-subtle fu-escribiendo"><PenLine size={13} aria-hidden /> {f.plan.pedido === "reescribir" ? "Julieta lo está reescribiendo" : "Mensaje de siempre: Julieta está con el de esta persona"}</span>}
      </div>
      <div className="fu-item__acciones">
        {!chico && <Telefono valor={f.telefono} pais={f.pais} />}
        {!chico && <Button sm variante="secondary" icono={<Copy size={14} />} onClick={() => copiar(t)}>{t.canal === "audio" ? "Copiar guion" : "Copiar mensaje"}</Button>}
        {!chico && editar && <Button sm variante="ghost" icono={<Check size={15} />} onClick={() => void hecho(t)}>Listo</Button>}
        {chico && <Button sm variante="ghost" onClick={() => abrir(f.id)}>Ver</Button>}
      </div>
    </li>
  );
}

function SinPlan({ llamadas, persona, quien, abrir, conCloser }: { llamadas: ReturnType<typeof useEstado>["sesiones"]; persona: (id: string) => PersonaFu; quien: string | null; abrir: (id: string) => void; conCloser: boolean }) {
  const { avisar } = useAccionesFu();
  const [todas, setTodas] = useState(false);
  const ver = todas ? llamadas : llamadas.slice(0, 5);
  return (
    <section className="fu-grupo" aria-label="Llamadas sin follow up">
      <h2 className="fu-grupo__titulo">Llamadas sin follow up <span className="t-num t-subtle">{llamadas.length}</span></h2>
      <ul className="fu-lista">
        {ver.map((s) => {
          const nombre = persona(s.id).nombre || s.invitado;
          return (
            <li key={s.id} className="fu-item fu-item--sin">
              <div className="fu-item__cuando"><span className="t-num">{cuandoTexto(s.inicia, Date.now())}</span></div>
              <div className="fu-item__cuerpo"><div className="fu-item__quien"><span className="t-strong">{nombre}</span><Badge variante="neutral">{s.estadoLlamada}</Badge>{conCloser && <span className="t-sm t-subtle">{s.anfitrion}</span>}</div></div>
              <div className="fu-item__acciones"><Button sm variante="secondary" onClick={async () => { if (avisar(await armarPlan(s, nombre ?? null, quien), "Follow up armado.")) abrir(s.id); }}>Armar</Button></div>
            </li>
          );
        })}
      </ul>
      {llamadas.length > 5 && <Button sm variante="ghost" onClick={() => setTodas((x) => !x)}>{todas ? "Ver menos" : `Ver las ${llamadas.length}`}</Button>}
    </section>
  );
}
