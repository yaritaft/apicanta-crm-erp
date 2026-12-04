"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, CalendarX2, CheckCircle2, Clock, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Switch } from "@/components/ui/ui";
import { Confirmar } from "@/components/ui/Modal";
import { Asistente, Opcion, Pregunta } from "@/components/ui/Asistente";
import { useToast } from "@/components/ui/Toast";
import { useAcceso } from "@/lib/acceso";
import { useSesion } from "@/lib/auth";
import { puedeEditar } from "@/lib/permisos";
import { relativo } from "@/lib/format";
import {
  completarTexto, cuandoEs, cuandoSale, DIAS_EN_ORDEN, enArgentina, HORA_VALIDA, horasDe, idNuevoProgramado, NOMBRE_DIA, problemaDe,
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
          <Button variante="primary" icono={<Plus size={16} />} onClick={() => setEditar({ nuevo: true, p: { id: idNuevoProgramado(), nombre: "", texto: "", grupos: [], dias: [], hora: "10:00", horas: ["10:00"], activo: true, saltear: [], orden: (d.programados.at(-1)?.orden ?? 0) + 10 } })}>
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
            const delDia = d.programados.filter((p) => p.dias.includes(dia)).sort((a, b) => horasDe(a)[0].localeCompare(horasDe(b)[0]) || a.orden - b.orden);
            if (!delDia.length) return null;
            return (
              <section key={dia} className="tgp-dia">
                <h3 className="tgp-dia__titulo">{NOMBRE_DIA[dia]}{enArgentina(ahora).dia === dia && <span className="tgp-hoy">hoy</span>}</h3>
                {delDia.map((p) => (
                  <Tarjeta key={`${dia}-${p.id}`} p={p} titulo={titulo} variables={variables} ultimos={ultimos.get(p.id) ?? []} ahora={ahora} puede={puede}
                    onEditar={() => setEditar({ p, nuevo: false })}
                    onActivo={(v) => void accion(() => cambiarProgramado(p.id, { activo: v }, quien), v ? "On: vuelve a salir solo." : "Off: no sale hasta que lo prendas.")}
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
        <span className="tgp-horas">{horasDe(p).map((h) => <span key={h} className="tgp-hora"><Clock size={13} aria-hidden />{h}</span>)}</span>
        <div className="tgp-item__quien">
          <span className="tgp-item__nombre">{p.nombre || "Sin nombre"}</span>
          <span className="t-sm t-subtle">{cuandoSale(p)} · {p.grupos.map(titulo).join(", ") || "sin grupos"}</span>
        </div>
        {puede ? <OnOff activo={p.activo} onChange={onActivo} /> : <Badge variante={p.activo ? "success" : "neutral"}>{p.activo ? "On" : "Off"}</Badge>}
      </div>
      <div className="tgp-burbuja">{completarTexto(p.texto, variables)}</div>
      <div className="tgp-item__pie">
        {p.activo
          ? (prox ? <span className="t-sm">Próximo: <b>{cuandoEs(prox, ahora)}</b></span> : <span className="t-sm t-subtle">Sin próximo envío</span>)
          : <span className="t-sm t-subtle">Apagado: no sale hasta que lo pongas en On</span>}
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

/* On/Off: el interruptor con la palabra al lado, para que se lea de un vistazo si sale o no. */
function OnOff({ activo, onChange, grande }: { activo: boolean; onChange: (v: boolean) => void; grande?: boolean }) {
  return (
    <label className={`tgp-onoff${activo ? " tgp-onoff--on" : ""}${grande ? " tgp-onoff--grande" : ""}`}>
      <Switch checked={activo} onChange={onChange} etiqueta={activo ? "Apagar este mensaje" : "Prender este mensaje"} />
      <span className="tgp-onoff__texto">{activo ? "On" : "Off"}</span>
    </label>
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

/* Horas de un toque: las de los recordatorios de Lili (mañana, 15 minutos antes de la clase y la clase). */
const HORAS_RAPIDAS: { hora: string; sub: string }[] = [
  { hora: "10:00", sub: "A la mañana" },
  { hora: "17:45", sub: "15 minutos antes de la clase" },
  { hora: "18:00", sub: "Cuando arranca la clase" },
];

/* El nombre que se propone si no escribe uno: los días y la primera línea del mensaje. */
function nombreSugerido(p: Pick<MensajeProgramado, "dias" | "texto">): string {
  const dias = DIAS_EN_ORDEN.filter((d) => p.dias.includes(d)).map((d) => NOMBRE_DIA[d]).join(", ");
  const linea = p.texto.split("\n")[0].replace(/\{[a-z_]+\}/g, "").replace(/[^\p{L}\p{N}\s¡!¿?.,:]/gu, "").trim().slice(0, 50);
  return [dias, linea].filter(Boolean).join(": ");
}

/* El editor de un mensaje, tipo Typeform (components/ui/Asistente.tsx, como el resto de las cargas de la app): una pregunta por
   pantalla: qué dice, a qué grupos, qué días, a qué hora y, al final, el repaso con el nombre, si sale y los días salteados. */
function Editor({ inicial, nuevo, grupos, variables, onCerrar, onGuardar, onBorrar }: {
  inicial: MensajeProgramado; nuevo: boolean; grupos: GrupoTg[]; variables: Partial<Variables>;
  onCerrar: () => void; onGuardar: (p: MensajeProgramado) => Promise<void>; onBorrar?: () => Promise<void>;
}) {
  const [p, setP] = useState<MensajeProgramado>({ ...inicial, horas: horasDe(inicial) });
  const [paso, setPaso] = useState(0);
  const [borrar, setBorrar] = useState(false);
  const [otra, setOtra] = useState("");
  const area = React.useRef<HTMLTextAreaElement>(null);
  const cambiar = (c: Partial<MensajeProgramado>) => setP((x) => ({ ...x, ...c }));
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
  const vista = completarTexto(p.texto, variables);
  const horas = p.horas ?? [];
  const ponerHoras = (l: string[]) => { const h = [...new Set(l)].filter((x) => HORA_VALIDA.test(x)).sort(); cambiar({ horas: h, hora: h[0] ?? "" }); };
  const agregarOtra = () => { if (HORA_VALIDA.test(otra)) { ponerHoras([...horas, otra]); setOtra(""); } };
  const otras = horas.filter((h) => !HORAS_RAPIDAS.some((r) => r.hora === h));
  const todos = grupos.length > 0 && grupos.every((g) => p.grupos.includes(g.chatId));
  const final = { ...p, nombre: p.nombre.trim() || nombreSugerido(p), texto: p.texto.trim() };

  const pasos = [
    { id: "mensaje", titulo: "Mensaje" },
    { id: "grupos", titulo: "Grupos" },
    { id: "dias", titulo: "Días" },
    { id: "hora", titulo: "Hora" },
    { id: "repaso", titulo: "Repaso" },
  ];
  /* Lo que falta para seguir en cada paso (problemaDe valida todo junto al guardar). */
  const problema = paso === 0 ? (!p.texto.trim() ? "Escribí el mensaje." : problemaDe({ ...p, grupos: ["x"], dias: [1], hora: "10:00", horas: ["10:00"] }, variables))
    : paso === 1 ? (p.grupos.length ? null : "Elegí al menos un grupo.")
      : paso === 2 ? (p.dias.length ? null : "Elegí al menos un día.")
        : paso === 3 ? (horas.length ? null : "Elegí al menos una hora.")
          : problemaDe(final, variables);

  return (
    <>
      <Asistente etiqueta={nuevo ? "Nuevo mensaje automático" : "Editar mensaje automático"} pasos={pasos} actual={paso} onCambiarPaso={setPaso}
        problema={problema} onCerrar={onCerrar} terminarTexto={nuevo ? "Crear mensaje" : "Guardar cambios"} onTerminar={() => { void onGuardar(final); }}>
        {paso === 0 && (
          <>
            <Pregunta texto="¿Qué les querés decir?" sub="Tocá un link para sumarlo: se completa solo al mandarlo, y si cambia en la app, cambia en el mensaje. Ctrl/Cmd + Enter para seguir." />
            <div className="hk-input hk-input--area">
              <textarea ref={area} rows={6} value={p.texto} onChange={(e) => cambiar({ texto: e.target.value })} placeholder="¡Buen día! Hoy a las 18 h es la sala de…" />
            </div>
            <div className="tgp-chips">
              {VARIABLES.map((v) => (
                <button key={v.clave} type="button" className="chip" onClick={() => insertar(v.clave)} title={variables[v.clave] || "Todavía no está cargado"}>+ {v.que}</button>
              ))}
            </div>
            {p.texto.trim() && (
              <div className="stack-2">
                <span className="hk-label">Así se ve en el grupo</span>
                <div className="tgp-burbuja tgp-burbuja--vista">{vista}</div>
              </div>
            )}
          </>
        )}

        {paso === 1 && (
          <>
            <Pregunta texto="¿A qué grupos va?" sub={`Podés elegir varios: tocalos o apretá su número.${p.grupos.length ? ` Elegiste ${p.grupos.length === 1 ? "1 grupo" : `${p.grupos.length} grupos`}.` : ""}`} />
            <div className="opciones opciones--lista">
              <Opcion tecla="1" nombre="Todos los grupos" sub={`Los ${grupos.length} grupos donde está el bot`} activo={todos}
                onClick={() => cambiar({ grupos: todos ? [] : grupos.map((g) => g.chatId) })} />
              {grupos.map((g, i) => (
                <Opcion key={g.chatId} tecla={i < 8 ? String(i + 2) : undefined} nombre={g.titulo} activo={p.grupos.includes(g.chatId)}
                  sub={g.botEsAdmin ? undefined : "El bot no es admin acá: puede que no lo deje escribir"}
                  onClick={() => cambiar({ grupos: alternar(p.grupos, g.chatId) })} />
              ))}
            </div>
          </>
        )}

        {paso === 2 && (
          <>
            <Pregunta texto="¿Qué días sale?" sub="Sale todas las semanas esos días. Podés elegir varios." />
            <div className="opciones">
              {DIAS_EN_ORDEN.map((dia, i) => (
                <Opcion key={dia} tecla={String(i + 1)} nombre={NOMBRE_DIA[dia]} activo={p.dias.includes(dia)}
                  onClick={() => cambiar({ dias: alternar(p.dias, dia).sort() })} />
              ))}
            </div>
          </>
        )}

        {paso === 3 && (
          <>
            <Pregunta texto="¿A qué horas sale?" sub="Hora de Argentina. Podés elegir varias: sale a cada una (las clases son a las 18)." />
            <div className="opciones opciones--lista">
              {HORAS_RAPIDAS.map((h, i) => (
                <Opcion key={h.hora} tecla={String(i + 1)} nombre={h.hora} sub={h.sub} activo={horas.includes(h.hora)}
                  onClick={() => ponerHoras(alternar(horas, h.hora))} />
              ))}
              {otras.map((h, i) => (
                <Opcion key={h} tecla={HORAS_RAPIDAS.length + i < 9 ? String(HORAS_RAPIDAS.length + i + 1) : undefined} nombre={h} sub="Tocala para sacarla" activo onClick={() => ponerHoras(horas.filter((x) => x !== h))} />
              ))}
            </div>
            <div className="tgp-otra-hora">
              <span className="hk-label">Otra hora</span>
              <Input type="time" value={otra} onChange={(e) => setOtra(e.target.value.slice(0, 5))} style={{ width: 140 }} aria-label="Otra hora"
                onKeyDown={(e) => { if (e.key === "Enter" && otra) { e.preventDefault(); e.stopPropagation(); agregarOtra(); } }} />
              <Button variante="secondary" icono={<Plus size={14} />} disabled={!HORA_VALIDA.test(otra)} onClick={agregarOtra}>Sumar</Button>
            </div>
          </>
        )}

        {paso === 4 && (
          <>
            <Pregunta texto="Repasalo y listo" sub={`${cuandoSale(final)} · ${p.grupos.map((c) => grupos.find((g) => g.chatId === c)?.titulo ?? c).join(", ")}`} />
            <div className="tgp-burbuja tgp-burbuja--vista">{vista}</div>
            <Field label="Nombre (para reconocerlo en la lista)">
              <Input value={p.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} placeholder={nombreSugerido(p)} />
            </Field>
            <div className="tgp-onoff-fila">
              <OnOff grande activo={p.activo} onChange={(v) => cambiar({ activo: v })} />
              <span className="t-sm t-subtle">{p.activo ? "Sale solo cada semana." : "No sale hasta que lo pongas en On."}</span>
            </div>
            {saltear.length > 0 && (
              <Field label="No sale estos días (tocá uno para que vuelva a salir)">
                <div className="tgp-chips">
                  {saltear.map((f) => (
                    <button key={f} type="button" className="chip" aria-pressed onClick={() => cambiar({ saltear: p.saltear.filter((x) => x !== f) })}>
                      {f.slice(8, 10)}/{f.slice(5, 7)} <X size={12} aria-hidden />
                    </button>
                  ))}
                </div>
              </Field>
            )}
            {onBorrar && (
              <div><Button variante="ghost" icono={<Trash2 size={14} />} onClick={() => setBorrar(true)}>Borrar este mensaje</Button></div>
            )}
          </>
        )}
      </Asistente>
      <Confirmar abierto={borrar} onCerrar={() => setBorrar(false)} titulo="¿Borrar este mensaje?" texto="Deja de salir y no se puede deshacer. Si sólo querés frenarlo un tiempo, pausalo."
        onConfirmar={() => { void onBorrar?.(); }} />
    </>
  );
}
