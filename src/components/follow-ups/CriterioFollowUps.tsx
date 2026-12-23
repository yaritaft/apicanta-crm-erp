"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { Button, Field, IconButton, Input, Switch, Textarea } from "@/components/ui/ui";
import { Desplegable } from "@/components/ui/Campos";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { useEstado } from "@/lib/store";
import { guardarCriterio, guardarPreferencia, useFollowUps } from "@/lib/follow-ups/cliente";
import { CANALES, MAX_PASOS, textoCanal, type Canal, type Criterio, type PasoCriterio, type Situacion } from "@/lib/follow-ups/criterio";
import { useAccionesFu } from "./comunes";

/* ==================================================================
   El criterio, a la vista: con esto se arma cada follow up. Lo lee
   cualquiera que los use; lo cambia quien dirige la venta. Arriba, lo de
   cada closer: mensajes suyos de ejemplo y si van solos a su calendario.
   Los cambios valen para los follow ups nuevos.
   ================================================================== */

export function CriterioFollowUps({ closers, email }: { closers: string[]; email: string | null }) {
  const fu = useFollowUps();
  const { acceso } = useAcceso();
  const { avisar } = useAccionesFu();
  const puede = puedeEditar(acceso, "sesiones") && !acceso?.soloLoSuyo;
  const [borrador, setBorrador] = useState<Criterio | null>(null);
  const [abierta, setAbierta] = useState<string>(fu.criterio.situaciones[0].id);
  const [guardando, setGuardando] = useState(false);
  const c = borrador ?? fu.criterio;
  const cambiar = (v: Partial<Criterio>) => setBorrador({ ...c, ...v });
  const cambiarSituacion = (id: string, v: Partial<Situacion>) => cambiar({ situaciones: c.situaciones.map((s) => (s.id === id ? { ...s, ...v } : s)) });
  const roto = c.situaciones.some((s) => !s.pasos.length || s.pasos.some((p) => !p.objetivo.trim()));

  async function guardar() {
    setGuardando(true);
    const r = await guardarCriterio({ ...c, situaciones: c.situaciones.map((s) => ({ ...s, pasos: [...s.pasos].sort((a, b) => a.dia - b.dia) })) }, email);
    setGuardando(false);
    if (avisar(r, "Criterio guardado. Vale para los follow ups nuevos.")) setBorrador(null);
  }

  return (
    <div className="fu-criterio">
      <LoMio email={email} />
      <section className="fu-bloque" aria-label="Los pasos de cada situación">
        <h2 className="t-h3">Los pasos de cada situación</h2>
        <div className="fu-situaciones">
          {c.situaciones.map((s) => (
            <div key={s.id} className="fu-sit">
              <button type="button" className="fu-sit__cab" aria-expanded={abierta === s.id} onClick={() => setAbierta((x) => (x === s.id ? "" : s.id))}>
                <span className="t-strong">{s.titulo}</span>
                <span className="t-sm t-subtle t-num">{s.pasos.length} {s.pasos.length === 1 ? "paso" : "pasos"} · {Math.max(...s.pasos.map((p) => p.dia), 0) || 1} días</span>
                <ChevronDown size={16} aria-hidden className={`fu-paso__flecha${abierta === s.id ? " fu-paso__flecha--abierta" : ""}`} />
              </button>
              {abierta === s.id && (
                <div className="fu-sit__cuerpo">
                  {puede ? <Field label="Cuándo se usa"><Textarea rows={2} value={s.cuando} onChange={(ev) => cambiarSituacion(s.id, { cuando: ev.target.value })} /></Field> : <p className="t-muted">{s.cuando}</p>}
                  <ol className="fu-reglas-pasos">
                    {s.pasos.map((p, i) => (
                      <PasoEditable key={i} p={p} n={i + 1} puede={puede}
                        onChange={(v) => cambiarSituacion(s.id, { pasos: s.pasos.map((x, j) => (j === i ? { ...x, ...v } : x)) })}
                        sacar={s.pasos.length > 1 ? () => cambiarSituacion(s.id, { pasos: s.pasos.filter((_, j) => j !== i) }) : undefined} />
                    ))}
                  </ol>
                  {puede && s.pasos.length < MAX_PASOS && (
                    <Button sm variante="ghost" icono={<Plus size={15} />} onClick={() => cambiarSituacion(s.id, { pasos: [...s.pasos, { dia: (s.pasos[s.pasos.length - 1]?.dia ?? 0) + 3, canal: "whatsapp", objetivo: "", base: "{nombre}, ¿cómo venís?" }] })}>Sumar un paso</Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="fu-bloque" aria-label="Cómo se escribe">
        <h2 className="t-h3">Cómo se escribe</h2>
        {puede
          ? <Textarea rows={Math.min(16, c.reglas.length + 2)} aria-label="Reglas, una por renglón" value={c.reglas.join("\n")} onChange={(ev) => cambiar({ reglas: ev.target.value.split("\n") })} />
          : <ul className="fu-reglas">{c.reglas.map((r) => <li key={r}>{r}</li>)}</ul>}
      </section>

      <section className="fu-bloque fu-dos" aria-label="Qué se puede decir">
        <Field label="Qué se puede ofrecer">
          {puede ? <Textarea rows={6} value={c.ofrecer} placeholder="Formas de pago, reserva, Downsell, hasta qué descuento y quién lo autoriza" onChange={(ev) => cambiar({ ofrecer: ev.target.value })} /> : <p className="fu-texto">{c.ofrecer || "Sin cargar: los mensajes sólo nombran lo que se ofreció en la llamada."}</p>}
        </Field>
        <Field label="Casos de alumnos que se pueden contar">
          {puede ? <Textarea rows={6} value={c.casos} placeholder="Nombre, cómo estaba, qué logró, en cuánto tiempo y el link. Sin esto, ningún mensaje nombra un caso" onChange={(ev) => cambiar({ casos: ev.target.value })} /> : <p className="fu-texto">{c.casos || "Sin cargar: ningún mensaje nombra un caso."}</p>}
        </Field>
      </section>

      {puede && (
        <section className="fu-bloque fu-dos" aria-label="A quién y a qué hora">
          <Field label="Se arman solos para">
            <CualesClosers elegidos={c.closers} conocidos={closers} onChange={(x) => cambiar({ closers: x })} />
          </Field>
          <Field label="Los pasos caen entre">
            <div className="fu-horas">
              <Desplegable aria-label="Desde qué hora" value={String(c.horaDesde)} opciones={HORAS.filter((h) => h < c.horaHasta - 1).map((h) => ({ valor: String(h), texto: `${h}:00` }))} onChange={(ev) => cambiar({ horaDesde: Number(ev.target.value) })} />
              <span className="t-subtle">y</span>
              <Desplegable aria-label="Hasta qué hora" value={String(c.horaHasta)} opciones={HORAS.filter((h) => h > c.horaDesde + 1).map((h) => ({ valor: String(h), texto: `${h}:00` }))} onChange={(ev) => cambiar({ horaHasta: Number(ev.target.value) })} />
            </div>
          </Field>
        </section>
      )}
      {borrador && (
        <div className="fu-guardar">
          <span className="t-sm">{roto ? "Falta decir qué tiene que lograr algún paso." : "Hay cambios sin guardar."}</span>
          <Button sm variante="ghost" onClick={() => setBorrador(null)}>Descartar</Button>
          <Button sm variante="primary" cargando={guardando} disabled={roto} onClick={() => void guardar()}>Guardar criterio</Button>
        </div>
      )}
    </div>
  );
}

const HORAS = Array.from({ length: 18 }, (_, i) => i + 6);
const DIAS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 18, 21, 25, 30, 45, 60, 90].map((d) => ({ valor: String(d), texto: d === 0 ? "Mismo día" : d === 1 ? "Día 1" : `Día ${d}` }));

function PasoEditable({ p, n, puede, onChange, sacar }: { p: PasoCriterio; n: number; puede: boolean; onChange: (v: Partial<PasoCriterio>) => void; sacar?: () => void }) {
  if (!puede) {
    return (
      <li className="fu-regla-paso">
        <span className="t-sm t-subtle t-num">{p.dia === 0 ? "Mismo día" : `Día ${p.dia}`} · {textoCanal(p.canal)}</span>
        <span>{p.objetivo}</span><span className="t-sm t-muted">{p.base.replaceAll("{nombre}", "Nombre")}</span>
      </li>
    );
  }
  const dias = DIAS.some((d) => d.valor === String(p.dia)) ? DIAS : [...DIAS, { valor: String(p.dia), texto: `Día ${p.dia}` }].sort((a, b) => Number(a.valor) - Number(b.valor));
  return (
    <li className="fu-regla-paso fu-regla-paso--edita">
      <div className="fu-regla-paso__cab">
        <Desplegable aria-label={`Paso ${n}: qué día`} value={String(p.dia)} opciones={dias} onChange={(ev) => onChange({ dia: Number(ev.target.value) })} />
        <Desplegable aria-label={`Paso ${n}: por dónde`} value={p.canal} opciones={CANALES.map((c) => ({ valor: c.valor, texto: c.texto }))} onChange={(ev) => onChange({ canal: ev.target.value as Canal })} />
        {sacar && <IconButton etiqueta={`Sacar el paso ${n}`} onClick={sacar}><Trash2 size={15} /></IconButton>}
      </div>
      <Field label="Qué tiene que lograr"><Input value={p.objetivo} error={!p.objetivo.trim()} onChange={(ev) => onChange({ objetivo: ev.target.value })} /></Field>
      <Field label="Mensaje de ejemplo"><Textarea rows={2} value={p.base} onChange={(ev) => onChange({ base: ev.target.value })} /></Field>
    </li>
  );
}

function CualesClosers({ elegidos, conocidos, onChange }: { elegidos: string[]; conocidos: string[]; onChange: (x: string[]) => void }) {
  const e = useEstado();
  /* Los que atendieron llamadas en los últimos 60 días, con el nombre que figura en la llamada. */
  const todos = useMemo(() => {
    const desde = Date.now() - 60 * 86_400_000;
    const xs = new Set([...conocidos, ...elegidos]);
    for (const s of e.sesiones) if (s.anfitrion && Date.parse(s.inicia) > desde && s.estadoLlamada) xs.add(s.anfitrion);
    return [...xs].sort((a, b) => a.localeCompare(b, "es"));
  }, [e.sesiones, conocidos, elegidos]);
  return (
    <div className="fu-chips">
      <button type="button" className="chip" aria-pressed={!elegidos.length} onClick={() => onChange([])}>Todos</button>
      {todos.map((n) => <button key={n} type="button" className="chip" aria-pressed={elegidos.includes(n)} onClick={() => onChange(elegidos.includes(n) ? elegidos.filter((x) => x !== n) : [...elegidos, n])}>{n}</button>)}
    </div>
  );
}

/** Lo de cada uno: sus mensajes de ejemplo y su calendario. Sólo a quien atiende llamadas. */
function LoMio({ email }: { email: string | null }) {
  const fu = useFollowUps();
  const e = useEstado();
  const { avisar } = useAccionesFu();
  const yo = email ? e.equipo.find((m) => m.email?.trim().toLowerCase() === email) : undefined;
  const suyo = useMemo(() => {
    const n = yo?.nombre.trim().toLowerCase();
    return n ? e.sesiones.find((s) => { const a = s.anfitrion?.trim().toLowerCase(); return a === n || a?.startsWith(`${n} `) || (a && n.startsWith(`${a} `)); })?.anfitrion : undefined;
  }, [yo, e.sesiones]);
  const p = fu.preferencia ?? { email: email ?? "", closer: suyo ?? null, calendarioSolo: false, estilo: null };
  const [estilo, setEstilo] = useState(p.estilo ?? "");
  if (email && !suyo) return null;
  const guardar = async (v: Partial<typeof p>, bien: string) => avisar(await guardarPreferencia({ ...p, closer: p.closer ?? suyo ?? null, ...v }), bien);
  return (
    <section className="fu-bloque" aria-label="Lo tuyo">
      <div className="fu-switch">
        <span className="t-strong">Poner mis follow ups en mi Google Calendar solos</span>
        <Switch checked={p.calendarioSolo} etiqueta="Poner mis follow ups en mi Google Calendar solos" onChange={(x) => void guardar({ calendarioSolo: x }, x ? "Los próximos follow ups van solos a tu calendario." : "Ya no van solos a tu calendario.")} />
      </div>
      <Field label="Mensajes míos que funcionaron">
        <Textarea rows={5} value={estilo} placeholder="Pegá acá mensajes de seguimiento que mandaste y te contestaron. Julieta los usa para escribir como vos" onChange={(ev) => setEstilo(ev.target.value)}
          onBlur={() => { if (estilo.trim() !== (p.estilo ?? "")) void guardar({ estilo: estilo.trim() || null }, "Guardado."); }} />
      </Field>
    </section>
  );
}
