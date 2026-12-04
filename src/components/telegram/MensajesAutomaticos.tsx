"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, CalendarX2, CheckCircle2, Clock, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Switch } from "@/components/ui/ui";
import { Confirmar, Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useAcceso } from "@/lib/acceso";
import { useSesion } from "@/lib/auth";
import { puedeEditar } from "@/lib/permisos";
import { relativo } from "@/lib/format";
import {
  completarTexto, cuandoEs, cuandoSale, DIAS_EN_ORDEN, enArgentina, HORA_VALIDA, idNuevoProgramado, NOMBRE_DIA, NOMBRE_DIA_CORTO, problemaDe,
  proximoEnvio, VARIABLES, type EnvioProgramado, type EstadoEnvio, type MensajeProgramado, type Variables,
} from "@/lib/telegram-programados";
import { borrarProgramado, cambiarProgramado, guardarProgramado, mandarYa, useMensajesProgramados, type GrupoTg } from "./mensajes-nube";
import "./mensajes.css";

/* ==================================================================
   Servicio → Mensajes automáticos (Lili, 03/12): los recordatorios que
   salen solos a los grupos de Telegram. La semana día por día con cada
   mensaje, cuándo sale el próximo y cómo le fue al último; arriba, si la
   pasada automática está corriendo y si algo no salió. Se editan acá
   (texto, grupos, días, hora, pausar, saltear un día).
   ================================================================== */

const ESTADO: Record<EstadoEnvio, { texto: string; variante: "success" | "danger" | "warning" | "neutral" }> = {
  enviado: { texto: "Salió", variante: "success" },
  error: { texto: "Falló, reintentando", variante: "warning" },
  no_salio: { texto: "No salió", variante: "danger" },
  enviando: { texto: "Mandando…", variante: "neutral" },
};

/* La pasada corre cada minuto: si hace más de 10 que no corre, algo anda mal. */
const PASADA_ATRASADA_MS = 10 * 60_000;

export function MensajesAutomaticos() {
  const d = useMensajesProgramados();
  const { acceso } = useAcceso();
  const sesion = useSesion();
  const toast = useToast();
  const puede = d.ejemplo || puedeEditar(acceso, "alumnos");
  const quien = sesion.email ?? "";
  const [editar, setEditar] = useState<{ p: MensajeProgramado; nuevo: boolean } | null>(null);
  const [mandar, setMandar] = useState<MensajeProgramado | null>(null);
  const ahora = Date.now();
  const grupos = d.info?.grupos ?? [];
  const titulo = (chat: string) => grupos.find((g) => g.chatId === chat)?.titulo ?? "Grupo que ya no está";
  const variables = d.info?.variables ?? {};

  /* El último envío de cada mensaje (por mensaje y grupo, el más nuevo). */
  const ultimos = useMemo(() => {
    const m = new Map<string, EnvioProgramado[]>();
    for (const e of d.envios) {
      const l = m.get(e.programadoId) ?? [];
      if (!l.length || l[0].fecha === e.fecha) l.push(e);
      m.set(e.programadoId, l);
    }
    return m;
  }, [d.envios]);
  const problemas = d.envios.filter((e) => e.estado === "no_salio" || e.estado === "error").filter((e) => Date.parse(e.debiaSalir) > ahora - 7 * 86_400_000);

  const pasada = d.info?.pasada;
  const atrasada = !d.ejemplo && (!pasada || Date.now() - Date.parse(pasada.ejecutadoEn) > PASADA_ATRASADA_MS);

  const accion = async (fn: () => Promise<void>, ok: string) => {
    try { await fn(); toast(ok); d.releer(); } catch (e) { toast(e instanceof Error ? e.message : String(e), "err"); }
  };

  if (d.cargando) return <p className="t-sm t-subtle">Cargando…</p>;
  if (d.error) return <Empty icono={<AlertTriangle size={22} />} titulo="No se pudieron leer los mensajes" texto={d.error} />;

  return (
    <div className="stack-4">
      <div className="sim-barra">
        {atrasada
          ? <Badge variante="danger" icono={<AlertTriangle size={14} />}>{pasada ? `El envío automático no corre desde ${relativo(pasada.ejecutadoEn)}` : "El envío automático todavía no corrió"}</Badge>
          : <Badge variante="success" icono={<CheckCircle2 size={14} />}>Envío automático funcionando{pasada ? ` · revisó ${relativo(pasada.ejecutadoEn)}` : ""}</Badge>}
        {d.info && !d.info.bot && <Badge variante="danger">Falta conectar el bot de Telegram</Badge>}
        <span className="t-sm t-subtle">Salen solos a su hora (Argentina) desde el bot de Apicanta. Si alguno no sale, te llega un aviso a la campanita.</span>
        <span className="spacer" />
        {puede && (
          <Button variante="primary" icono={<Plus size={16} />} onClick={() => setEditar({ nuevo: true, p: { id: idNuevoProgramado(), nombre: "", texto: "", grupos: [], dias: [], hora: "10:00", activo: true, saltear: [], orden: (d.programados.at(-1)?.orden ?? 0) + 10 } })}>
            Nuevo mensaje
          </Button>
        )}
      </div>

      {problemas.length > 0 && (
        <div className="tgp-alerta" role="alert">
          <AlertTriangle size={18} aria-hidden />
          <div>
            <b>{problemas.length === 1 ? "Un mensaje no salió" : `${problemas.length} mensajes no salieron`} esta semana</b>
            <ul>
              {problemas.slice(0, 6).map((e) => {
                const p = d.programados.find((x) => x.id === e.programadoId);
                return <li key={e.id}>{p?.nombre ?? "Mensaje borrado"} → {titulo(e.chatId)}, {cuandoEs(Date.parse(e.debiaSalir), ahora)}{e.error ? `: ${e.error}` : ""}</li>;
              })}
            </ul>
          </div>
        </div>
      )}

      {d.programados.length === 0 ? (
        <Empty icono={<Send size={22} />} titulo="Todavía no hay mensajes automáticos" texto="Creá uno: elegí los grupos, los días y la hora, y sale solo cada semana." />
      ) : (
        <div className="tgp-semana">
          {DIAS_EN_ORDEN.map((dia) => {
            const delDia = d.programados.filter((p) => p.dias.includes(dia)).sort((a, b) => a.hora.localeCompare(b.hora) || a.orden - b.orden);
            if (!delDia.length) return null;
            return (
              <section key={dia} className="tgp-dia">
                <h3 className="tgp-dia__titulo">{NOMBRE_DIA[dia]}{enArgentina(ahora).dia === dia && <span className="tgp-hoy">hoy</span>}</h3>
                {delDia.map((p) => (
                  <Tarjeta key={`${dia}-${p.id}`} p={p} titulo={titulo} variables={variables} ultimos={ultimos.get(p.id) ?? []} ahora={ahora} puede={puede}
                    onEditar={() => setEditar({ p, nuevo: false })}
                    onActivo={(v) => void accion(() => cambiarProgramado(p.id, { activo: v }, quien), v ? "Listo: vuelve a salir." : "Pausado: no sale hasta que lo prendas.")}
                    onSaltear={(f) => void accion(() => cambiarProgramado(p.id, { saltear: [...p.saltear, f] }, quien), "Listo: esa vez no sale.")}
                    onMandar={() => setMandar(p)} />
                ))}
              </section>
            );
          })}
        </div>
      )}

      <Historial envios={d.envios} programados={d.programados} titulo={titulo} ahora={ahora} />

      {editar && (
        <Editor inicial={editar.p} nuevo={editar.nuevo} grupos={grupos} variables={variables} onCerrar={() => setEditar(null)}
          onGuardar={(p) => accion(() => guardarProgramado(p, editar.nuevo, quien), "Mensaje guardado.").then(() => setEditar(null))}
          onBorrar={editar.nuevo ? undefined : () => accion(() => borrarProgramado(editar.p.id), "Mensaje borrado.").then(() => setEditar(null))} />
      )}
      <Confirmar abierto={Boolean(mandar)} onCerrar={() => setMandar(null)} variante="primary" confirmarTexto="Mandar ahora"
        titulo="¿Lo mandamos ya?" texto={mandar ? `Sale ahora mismo a ${mandar.grupos.map(titulo).join(", ")}, además de su envío programado.` : ""}
        onConfirmar={() => {
          const p = mandar; if (!p) return;
          void mandarYa(p.id).then((r) => {
            const mal = r.filter((x) => !x.ok);
            toast(mal.length ? `No salió en ${mal.map((x) => `${x.grupo} (${x.error})`).join(", ")}` : "Listo: salió en todos los grupos.", mal.length ? "err" : undefined);
          }).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e), "err"));
        }} />
    </div>
  );
}

function Tarjeta({ p, titulo, variables, ultimos, ahora, puede, onEditar, onActivo, onSaltear, onMandar }: {
  p: MensajeProgramado; titulo: (chat: string) => string; variables: Partial<Variables>; ultimos: EnvioProgramado[]; ahora: number; puede: boolean;
  onEditar: () => void; onActivo: (v: boolean) => void; onSaltear: (fecha: string) => void; onMandar: () => void;
}) {
  const prox = proximoEnvio(p, ahora);
  const ultimo = ultimos[0];
  const peor = ultimos.find((e) => e.estado === "no_salio") ?? ultimos.find((e) => e.estado === "error") ?? ultimo;
  return (
    <article className={`tgp-item${p.activo ? "" : " tgp-item--pausado"}`}>
      <div className="tgp-item__cab">
        <span className="tgp-hora"><Clock size={13} aria-hidden />{p.hora}</span>
        <div className="tgp-item__quien">
          <span className="tgp-item__nombre">{p.nombre || "Sin nombre"}</span>
          <span className="t-sm t-subtle">{cuandoSale(p)} · {p.grupos.map(titulo).join(", ") || "sin grupos"}</span>
        </div>
        {puede && <Switch checked={p.activo} onChange={onActivo} etiqueta={p.activo ? "Pausar este mensaje" : "Volver a mandarlo"} />}
      </div>
      <div className="tgp-burbuja">{completarTexto(p.texto, variables)}</div>
      <div className="tgp-item__pie">
        {p.activo
          ? (prox ? <span className="t-sm">Próximo: <b>{cuandoEs(prox, ahora)}</b></span> : <span className="t-sm t-subtle">Sin próximo envío</span>)
          : <Badge variante="neutral">Pausado</Badge>}
        {peor && <Badge variante={ESTADO[peor.estado].variante}>{`${ESTADO[peor.estado].texto} ${cuandoEs(Date.parse(peor.debiaSalir), ahora)}`}</Badge>}
        <span className="spacer" />
        {puede && p.activo && prox && (
          <Button sm variante="ghost" icono={<CalendarX2 size={14} />} title="Esa vez no sale (un feriado); las siguientes, sí"
            onClick={() => onSaltear(enArgentina(prox).fecha)}>Saltear el próximo</Button>
        )}
        {puede && <Button sm variante="ghost" icono={<Send size={14} />} onClick={onMandar}>Mandar ahora</Button>}
        {puede && <Button sm variante="secondary" icono={<Pencil size={14} />} onClick={onEditar}>Editar</Button>}
      </div>
    </article>
  );
}

function Historial({ envios, programados, titulo, ahora }: { envios: EnvioProgramado[]; programados: MensajeProgramado[]; titulo: (chat: string) => string; ahora: number }) {
  const [todo, setTodo] = useState(false);
  if (!envios.length) return null;
  const lista = todo ? envios : envios.slice(0, 12);
  return (
    <section className="stack-2">
      <h3 className="tgp-dia__titulo">Lo que salió estos días</h3>
      <div className="tgp-historial">
        {lista.map((e) => (
          <div key={e.id} className="tgp-historial__fila">
            <span className="tgp-historial__cuando">{cuandoEs(Date.parse(e.debiaSalir), ahora)}</span>
            <span className="tgp-historial__que">{programados.find((p) => p.id === e.programadoId)?.nombre ?? "Mensaje borrado"} <span className="t-subtle">→ {titulo(e.chatId)}</span></span>
            <Badge variante={ESTADO[e.estado].variante}>{ESTADO[e.estado].texto}</Badge>
            {e.error && <span className="tgp-historial__error">{e.error}</span>}
          </div>
        ))}
      </div>
      {envios.length > 12 && <Button sm variante="ghost" onClick={() => setTodo((x) => !x)}>{todo ? "Ver menos" : `Ver los ${envios.length}`}</Button>}
    </section>
  );
}

function Editor({ inicial, nuevo, grupos, variables, onCerrar, onGuardar, onBorrar }: {
  inicial: MensajeProgramado; nuevo: boolean; grupos: GrupoTg[]; variables: Partial<Variables>;
  onCerrar: () => void; onGuardar: (p: MensajeProgramado) => Promise<void>; onBorrar?: () => Promise<void>;
}) {
  const [p, setP] = useState<MensajeProgramado>(inicial);
  const [borrar, setBorrar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const area = React.useRef<HTMLTextAreaElement>(null);
  const cambiar = (c: Partial<MensajeProgramado>) => setP((x) => ({ ...x, ...c }));
  const problema = problemaDe(p, variables);
  const alternar = <T,>(l: T[], v: T) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  const insertar = (clave: string) => {
    const el = area.current, t = `{${clave}}`;
    if (!el) { cambiar({ texto: `${p.texto}${t}` }); return; }
    const a = el.selectionStart ?? p.texto.length, b = el.selectionEnd ?? a;
    cambiar({ texto: p.texto.slice(0, a) + t + p.texto.slice(b) });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + t.length, a + t.length); });
  };
  const hoy = enArgentina(Date.now()).fecha;
  const saltear = p.saltear.filter((f) => f >= hoy).sort();

  return (
    <Modal abierto onCerrar={onCerrar} titulo={nuevo ? "Nuevo mensaje automático" : "Editar mensaje automático"} ancho
      pie={
        <>
          {onBorrar && <Button variante="ghost" icono={<Trash2 size={14} />} onClick={() => setBorrar(true)}>Borrar</Button>}
          <span className="spacer" />
          {problema && <span className="t-sm tgp-problema">{problema}</span>}
          <Button variante="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button variante="primary" disabled={Boolean(problema)} cargando={guardando}
            onClick={() => { setGuardando(true); void onGuardar({ ...p, nombre: p.nombre.trim(), texto: p.texto.trim() }).finally(() => setGuardando(false)); }}>
            Guardar
          </Button>
        </>
      }>
      <div className="stack-4">
        <Field label="Nombre (para reconocerlo acá)">
          <Input value={p.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} placeholder="Martes: sala de simulacro" />
        </Field>
        <Field label="Mensaje" ayuda="Tocá un link para sumarlo: se completa solo al mandarlo, y si cambia en la app, cambia en el mensaje.">
          <div className="hk-input hk-input--area"><textarea ref={area} rows={5} value={p.texto} onChange={(e) => cambiar({ texto: e.target.value })} placeholder="¡Buen día! Hoy a las 18 h…" /></div>
          <div className="tgp-chips">
            {VARIABLES.map((v) => (
              <button key={v.clave} type="button" className="chip" onClick={() => insertar(v.clave)} title={variables[v.clave] || "Todavía no está cargado"}>+ {v.que}</button>
            ))}
          </div>
        </Field>
        {p.texto.trim() && (
          <div className="stack-2">
            <span className="hk-label">Así se ve en el grupo</span>
            <div className="tgp-burbuja tgp-burbuja--vista">{completarTexto(p.texto, variables)}</div>
          </div>
        )}
        <Field label="Grupos">
          <div className="tgp-chips">
            {grupos.map((g) => (
              <button key={g.chatId} type="button" className="chip" aria-pressed={p.grupos.includes(g.chatId)} onClick={() => cambiar({ grupos: alternar(p.grupos, g.chatId) })}
                title={g.botEsAdmin ? undefined : "El bot no es admin en este grupo: puede que no lo deje escribir"}>
                {g.titulo}{!g.botEsAdmin && " ⚠️"}
              </button>
            ))}
          </div>
        </Field>
        <div className="tgp-fila">
          <Field label="Días">
            <div className="tgp-chips">
              {DIAS_EN_ORDEN.map((dia) => (
                <button key={dia} type="button" className="chip" aria-pressed={p.dias.includes(dia)} onClick={() => cambiar({ dias: alternar(p.dias, dia).sort() })}>{NOMBRE_DIA_CORTO[dia]}</button>
              ))}
            </div>
          </Field>
          <Field label="Hora (Argentina)" error={p.hora && !HORA_VALIDA.test(p.hora) ? "Como 10:00" : undefined}>
            <Input type="time" value={p.hora} onChange={(e) => cambiar({ hora: e.target.value.slice(0, 5) })} style={{ width: 120 }} />
          </Field>
        </div>
        <div className="tgp-fila tgp-fila--centro">
          <Switch checked={p.activo} onChange={(v) => cambiar({ activo: v })} etiqueta="Mandarlo" />
          <span className="t-sm">{p.activo ? "Prendido: sale solo cada semana" : "Pausado: no sale hasta que lo prendas"}</span>
        </div>
        {saltear.length > 0 && (
          <Field label="No sale estos días">
            <div className="tgp-chips">
              {saltear.map((f) => (
                <button key={f} type="button" className="chip" aria-pressed onClick={() => cambiar({ saltear: p.saltear.filter((x) => x !== f) })} title="Que vuelva a salir ese día">
                  {f.slice(8, 10)}/{f.slice(5, 7)} <X size={12} aria-hidden />
                </button>
              ))}
            </div>
          </Field>
        )}
      </div>
      <Confirmar abierto={borrar} onCerrar={() => setBorrar(false)} titulo="¿Borrar este mensaje?" texto="Deja de salir y no se puede deshacer. Si sólo querés frenarlo un tiempo, pausalo."
        onConfirmar={() => { void onBorrar?.(); }} />
    </Modal>
  );
}
