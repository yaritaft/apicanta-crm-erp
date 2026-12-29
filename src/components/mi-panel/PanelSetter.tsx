"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, Plus, Search } from "lucide-react";
import { Badge, Button, Input } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { Tile } from "./Tile";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { fechaHora, money, num } from "@/lib/format";
import { sinTildes } from "@/lib/crm";
import { CANCELADA, CON_CIERRE, HECHA, NO_SE_PRESENTO, POR_VENIR, REPROGRAMO, SIN_CARGAR, SIN_CIERRE } from "@/lib/estados";
import type { AgendaDeSetter, MiPanel as Datos } from "@/lib/mi-panel";
import { acciones, useEstado } from "@/lib/store";
import { personasQueCoinciden } from "@/lib/buscar-persona";
import { agendasParaMarcar, DIAS_ADELANTE, DIAS_ATRAS, DIAS_DE_LA_MARCA, marcaVieja, personasSinAgenda, type AgendaSinPersona } from "@/lib/setter-agendas";
import type { ID } from "@/lib/types";
import { clic, pctTxt } from "./util";

/* ==================================================================
   El panel del setter (de Blue OS: «Mi día» y «Resultados»): las agendas
   que le cargaron, cuántas se presentaron y en cuántas terminó habiendo
   venta. Una agenda es suya si entró por su link (utm_campaign=setter_nombre)
   o si la marcó él con «Sumar agendas» (Daniel, 24/10: así no le tiene que
   avisar a cada closer; la venta lo toma sola, lib/setter-agendas.ts).
   Las que agenda por Google Calendar entran solas y ya son suyas
   (Daniel, 29/12; supabase/agendas-del-setter-de-google.sql).
   ================================================================== */

/** Marcar o desmarcar desde el panel: lo hace la base y avisa con un toast. */
function useMarcar(setterId: ID) {
  const toast = useToast();
  const [marcando, setMarcando] = useState<ID | null>(null);
  const marcar = async (sesionId: ID, mia: boolean, nombre: string, vieja = false) => {
    setMarcando(sesionId);
    const r = await acciones.marcarAgendaDeSetter(sesionId, mia, setterId);
    setMarcando(null);
    if (!r.ok) { toast(r.error, "err"); return; }
    if (!mia) toast(`Sacaste a ${nombre} de tus agendas.`, "info");
    else toast(r.ventas > 0
      ? `Listo: ya quedaste de setter en la venta de ${nombre}.`
      : vieja
        ? `Listo: es tuya. Como pasaron más de ${DIAS_DE_LA_MARCA} días, cuenta si la venta se carga en esa llamada.`
        : `Listo: si le venden a ${nombre}, quedás de setter solo.`);
  };
  return { marcando, marcar };
}

function resultadoDe(a: AgendaDeSetter, ahora: number): string {
  if (a.fila) return a.fila.resultado;
  const s = a.sesion;
  if (s.estado === "cancelada") return CANCELADA;
  if (s.estado === "no-show") return NO_SE_PRESENTO;
  if (s.estado === "hecha") return HECHA;
  return new Date(s.inicia).getTime() > ahora ? POR_VENIR : SIN_CARGAR;
}

/** Las de su Google Calendar que no se sabe de quién son: con un mail que no está en el CRM. Se leen al abrir su panel. */
function useSinPersona(activo: boolean) {
  const [lista, setLista] = useState<AgendaSinPersona[]>([]);
  const leer = useCallback(async () => { if (activo) setLista(await acciones.agendasDeGoogleSinPersona()); }, [activo]);
  useEffect(() => { void leer(); }, [leer]);
  const sacar = useCallback((evento: string) => setLista((xs) => xs.filter((x) => x.evento !== evento)), []);
  return { lista, sacar };
}

const variante = (r: string) => r === CON_CIERRE ? "success" : r === NO_SE_PRESENTO ? "danger" : r === SIN_CARGAR ? "warning" : r === POR_VENIR ? "info" : "neutral";

export function PanelSetter({ datos, rangoTxt, ahora, puedeMarcar, sumarDeEntrada = false, onSumarCerrado }: {
  datos: Datos; rangoTxt: string; ahora: number;
  /* Su propio panel (no un dueño mirándolo «como»): puede sumar y sacar agendas. */
  puedeMarcar: boolean;
  /* Llega del aviso «Decinos quién es…»: abre «Sumar agendas». */
  sumarDeEntrada?: boolean;
  onSumarCerrado?: () => void;
}) {
  const abrirFicha = useAbrirFicha();
  const [q, setQ] = useState("");
  const [sumar, setSumar] = useState(false);
  useEffect(() => { if (sumarDeEntrada && puedeMarcar) setSumar(true); }, [sumarDeEntrada, puedeMarcar]);
  const sinPersona = useSinPersona(puedeMarcar);
  const { marcando, marcar } = useMarcar(datos.miembro.id);
  const filas = useMemo(() => datos.agendasDeSetter.map((a) => ({ a, r: resultadoDe(a, ahora) })), [datos.agendasDeSetter, ahora]);
  const validas = filas.filter((x) => x.r !== CANCELADA && x.r !== REPROGRAMO);
  const porVenir = validas.filter((x) => x.r === POR_VENIR).length;
  const noShows = validas.filter((x) => x.r === NO_SE_PRESENTO).length;
  const seSentaron = validas.filter((x) => [CON_CIERRE, SIN_CIERRE, HECHA].includes(x.r)).length;
  const compraron = validas.filter((x) => x.a.venta || x.r === CON_CIERRE).length;
  const pasaron = validas.length - porVenir;
  const visibles = useMemo(() => {
    const t = sinTildes(q.trim());
    return t ? filas.filter((x) => sinTildes(x.a.sesion.invitado).includes(t)) : filas;
  }, [filas, q]);

  return (
    <div className="mp">
      <section aria-labelledby="mp-set">
        <div className="mp-seccion"><h2 id="mp-set">Cómo te va</h2><span>{rangoTxt}</span></div>
        <div className="mp-tiles">
          <Tile rot="Agendas a tu nombre" valor={num(validas.length)} sub="del rango y las que vienen" />
          <Tile rot="Por venir" valor={num(porVenir)} sub="todavía no pasaron" />
          <Tile rot="Se presentaron" valor={num(seSentaron)} sub={`${pctTxt(pasaron > 0 ? Math.round((seSentaron / pasaron) * 1000) / 10 : null)} de las que pasaron${noShows ? ` · ${noShows} no vinieron` : ""}`} />
          <Tile rot="Terminaron comprando" valor={num(compraron)} sub={datos.ventasDeSetter ? `${num(datos.ventasDeSetter)} ventas con vos de setter` : "ventas con vos de setter"} />
          {datos.comisionSetter > 0 && <Tile rot="Tu comisión" valor={money(datos.comisionSetter, "USD", 2)} sub="sobre las ventas donde figurás como setter" verde />}
        </div>
      </section>
      <section className="mp-card mp-card--sin-relleno" aria-label="Mis agendas">
        <div className="mp-cabeza">
          <div style={{ minWidth: 0 }}>
            <h2 style={{ display: "inline" }}>Mis agendas</h2> <span className="mp-cuenta">{validas.length}</span>
            <span className="mp-nota" style={{ marginTop: 4 }}>
              {puedeMarcar
                ? "Las de tu link, las que agendás por Google Calendar y las que sumaste vos. Si setteaste una que no está, sumala: si le venden, quedás de setter solo."
                : "Las que entraron por su link y las que marcó como suyas."}
            </span>
          </div>
          <div className="mp-cabeza__der">
            <input className="mp-buscar" value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Buscar nombre…" aria-label="Buscar una agenda por nombre" />
            <Link href="/agenda" className="link t-sm">Ver la agenda</Link>
            {puedeMarcar && <Button sm variante="primary" icono={<Plus size={14} />} onClick={() => setSumar(true)}>Sumar agendas</Button>}
          </div>
        </div>
        {sinPersona.lista.length > 0 && (
          <div className="mp-sin-persona" role="status">
            <CalendarClock size={16} aria-hidden />
            <span>{sinPersona.lista.length === 1
              ? <>Agendaste a <b>{sinPersona.lista[0].nombre}</b> por Google Calendar con un mail que no está en el CRM.</>
              : <>Agendaste a <b>{sinPersona.lista.length} personas</b> por Google Calendar con un mail que no está en el CRM.</>}</span>
            <Button sm variante="secondary" onClick={() => setSumar(true)}>Decir quién es</Button>
          </div>
        )}
        {visibles.length === 0 ? (
          <p className="mp-vacio mp-lista__vacio">
            {filas.length === 0 ? "Todavía no hay agendas a tu nombre en este rango. Entran solas cuando alguien agenda con tu link (utm_campaign=setter_tunombre) o cuando lo agendás vos por Google Calendar, y las que setteaste por otro lado las sumás con «Sumar agendas»." : "Ninguna agenda coincide con la búsqueda."}
          </p>
        ) : (
          <div className="mp-lista">
            {visibles.slice(0, 60).map(({ a, r }) => {
              const id = a.sesion.contactoId ?? a.sesion.leadId;
              return (
                <div key={a.sesion.id} className={`mp-lista__fila mp-lista__fila--setter${id ? " mp-lista__fila--clic" : ""}${r === CANCELADA ? " mp-lista__fila--tachada" : ""}`} {...(id ? clic(() => abrirFicha(id, "llamadas")) : {})}>
                  <span className="mp-lista__hora">{fechaHora(a.sesion.inicia)}</span>
                  <span style={{ minWidth: 0 }}>
                    <span className="mp-lista__nombre" style={{ display: "block" }}>{a.sesion.invitado}</span>
                    <span className="mp-lista__origen">
                      {a.porLink ? "Por tu link" : a.sesion.origen === "google" ? "De tu Google Calendar" : "La sumaste vos"}
                      {a.marcada && !a.porLink && puedeMarcar && (
                        <>
                          {" · "}
                          <button type="button" className="link" disabled={marcando === a.sesion.id}
                            onClick={(ev) => { ev.stopPropagation(); void marcar(a.sesion.id, false, a.sesion.invitado); }}>
                            {marcando === a.sesion.id ? "Sacando…" : "Sacar"}
                          </button>
                        </>
                      )}
                    </span>
                  </span>
                  <span className="t-sm t-subtle" style={{ whiteSpace: "nowrap" }}>{a.sesion.anfitrion ? `con ${a.sesion.anfitrion}` : "sin closer"}</span>
                  <Badge variante={a.venta ? "success" : variante(r)}>{a.venta ? "Compró" : a.fila?.estadoLlamada || a.fila?.aviso || r}</Badge>
                </div>
              );
            })}
          </div>
        )}
        {visibles.length > 60 && <div className="mp-lista__pie">Y {visibles.length - 60} más. Se muestran las 60 más recientes: afiná con la búsqueda o el rango.</div>}
      </section>
      {sumar && <SumarAgendas setterId={datos.miembro.id} ahora={ahora} marcando={marcando} marcar={marcar} sinPersona={sinPersona.lista} onAtada={sinPersona.sacar}
        onCerrar={() => { setSumar(false); onSumarCerrado?.(); }} />}
    </div>
  );
}

/* ---------- Sumar agendas: buscar la persona y marcarla como suya ---------- */

function SumarAgendas({ setterId, ahora, marcando, marcar, sinPersona, onAtada, onCerrar }: {
  setterId: ID; ahora: number; marcando: ID | null;
  marcar: (sesionId: ID, mia: boolean, nombre: string, vieja?: boolean) => Promise<void>;
  sinPersona: AgendaSinPersona[];
  onAtada: (evento: string) => void;
  onCerrar: () => void;
}) {
  const e = useEstado();
  const [q, setQ] = useState("");
  const lista = useMemo(() => agendasParaMarcar(e, setterId, ahora, q), [e, setterId, ahora, q]);
  const enElCrm = useMemo(() => personasSinAgenda(e, q, lista), [e, q, lista]);
  const tope = 80;
  return (
    <Modal abierto onCerrar={onCerrar} ancho titulo="Sumar agendas que setteaste"
      sub={`Las de las últimas ${DIAS_ATRAS / 7} semanas y las próximas ${DIAS_ADELANTE / 7}; si buscás a alguien, hasta 3 meses atrás. Si a esa persona le venden, quedás de setter en la venta sin que el closer lo elija.`}>
      <div className="sumar-agendas">
        {sinPersona.map((a) => <SinPersona key={a.evento} a={a} onAtada={onAtada} />)}
        <Input icono={<Search size={16} />} value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Buscar por nombre o mail" aria-label="Buscar una agenda" autoFocus />
        {lista.length === 0 ? enElCrm.length === 0 && (
          <p className="t-sm t-subtle" style={{ margin: 0 }}>{q ? "Ninguna agenda coincide con la búsqueda." : "No hay agendas en estas semanas."}</p>
        ) : (
          <div className="sumar-agendas__lista" role="list">
            {lista.slice(0, tope).map(({ sesion: s, marcadaPor, porLink, yaPaso }, i, xs) => {
              const mia = marcadaPor?.id === setterId;
              const titulo = i === 0 || xs[i - 1].yaPaso !== yaPaso ? (yaPaso ? "Ya pasaron" : "Próximas") : null;
              return (
                <React.Fragment key={s.id}>
                  {titulo && <div className="sumar-agendas__grupo">{titulo}</div>}
                  <div role="listitem" className="sumar-agendas__fila" data-mia={mia || porLink || undefined}>
                    <span className="sumar-agendas__fecha t-sm">{fechaHora(s.inicia)}</span>
                    <span style={{ minWidth: 0 }}>
                      <span className="truncate t-strong" style={{ display: "block" }}>{s.invitado}</span>
                      <span className="truncate t-sm t-subtle" style={{ display: "block" }}>
                        {[s.anfitrion ? `con ${s.anfitrion}` : "sin closer", s.email].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {mia ? (
                      <span className="sumar-agendas__accion">
                        <Badge variante="success">Es tuya</Badge>
                        <button type="button" className="link t-sm" disabled={marcando === s.id} onClick={() => void marcar(s.id, false, s.invitado)}>
                          {marcando === s.id ? "Sacando…" : "Sacar"}
                        </button>
                      </span>
                    ) : porLink ? (
                      <Badge variante="success">Por tu link</Badge>
                    ) : marcadaPor ? (
                      <Badge variante="neutral">La sumó {marcadaPor.nombre.split(" ")[0]}</Badge>
                    ) : (
                      <Button sm variante="secondary" disabled={marcando === s.id} onClick={() => void marcar(s.id, true, s.invitado, marcaVieja(s, ahora))}>
                        {marcando === s.id ? "Sumando…" : "La setteé yo"}
                      </Button>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        )}
        {enElCrm.length > 0 && (
          <div className="sumar-agendas__lista">
            <div className="sumar-agendas__grupo">En el CRM, sin una agenda para sumar</div>
            {enElCrm.map((p) => (
              <div key={p.id} className="sumar-agendas__persona">
                <span className="truncate t-strong">{p.nombre}</span>
                <span className="truncate t-sm t-subtle">{[p.detalle, p.closer && `con ${p.closer}`, p.email].filter(Boolean).join(" · ")}</span>
              </div>
            ))}
            <p className="t-sm t-muted" style={{ margin: 0, padding: "4px 10px 0" }}>
              Agendala por tu Google Calendar con el lead y el closer de invitados: en unos 15 minutos entra sola y ya queda a tu nombre.
            </p>
          </div>
        )}
        {lista.length > tope && <p className="t-sm t-subtle" style={{ margin: 0 }}>Y {lista.length - tope} más: buscá por nombre.</p>}
      </div>
    </Modal>
  );
}

/* ---------- Una de su Google Calendar sin persona: elegir quién es ---------- */

function SinPersona({ a, onAtada }: { a: AgendaSinPersona; onAtada: (evento: string) => void }) {
  const e = useEstado();
  const toast = useToast();
  const [q, setQ] = useState(a.nombre);
  const [atando, setAtando] = useState<ID | null>(null);
  const halladas = useMemo(() => personasQueCoinciden(e, q, 4), [e, q]);
  const atar = async (id: ID, nombre: string) => {
    setAtando(id);
    const r = await acciones.atarAgendaDeGoogle(a.evento, id);
    setAtando(null);
    if (!r.ok) { toast(r.error, "err"); return; }
    onAtada(a.evento);
    toast(r.ventas > 0 ? `Listo: ya quedaste de setter en la venta de ${nombre}.` : `Listo: la llamada con ${nombre} ya está en la Agenda, a tu nombre.`);
  };
  return (
    <section className="sin-persona" aria-label={`Quién es ${a.nombre}`}>
      <div>
        <span className="t-strong">¿Quién es {a.nombre}?</span>
        <span className="t-sm t-muted" style={{ display: "block", overflowWrap: "anywhere" }}>
          {[fechaHora(a.inicia), a.closer && `con ${a.closer}`].filter(Boolean).join(" · ")}. Invitaste a {a.email}, y ese mail no está en el CRM.
        </span>
      </div>
      <Input icono={<Search size={16} />} value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Buscar en el CRM por nombre, mail o teléfono" aria-label={`Buscar a ${a.nombre} en el CRM`} />
      {halladas.length === 0 ? (
        <p className="t-sm t-subtle" style={{ margin: 0 }}>{q.trim().length < 3 ? "Escribí al menos 3 letras." : "No hay nadie así en el CRM. Probá con el mail o el teléfono con el que se anotó."}</p>
      ) : halladas.map((p) => (
        <div key={p.id} className="sin-persona__fila">
          <span style={{ minWidth: 0 }}>
            <span className="truncate t-strong" style={{ display: "block" }}>{p.nombre}</span>
            <span className="truncate t-sm t-subtle" style={{ display: "block" }}>{[p.email, p.detalle, p.closer && `con ${p.closer}`].filter(Boolean).join(" · ")}</span>
          </span>
          <Button sm variante="secondary" disabled={atando !== null} onClick={() => void atar(p.id, p.nombre)}>{atando === p.id ? "Sumando…" : "Es esta persona"}</Button>
        </div>
      ))}
    </section>
  );
}
