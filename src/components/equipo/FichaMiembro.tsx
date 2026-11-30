"use client";

import React, { useMemo, useState } from "react";
import { History, KeyRound, Pencil, Plus, ShieldCheck, Trash2, UserX } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Badge, Button, Empty, Field, IconButton, Input, Select, Switch, Textarea } from "@/components/ui/ui";
import { Confirmar, Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { acciones, hayNube, nuevoId, useEstado } from "@/lib/store";
import { useUsuarioActual } from "@/lib/usuario";
import { datoAlPrender, vende } from "@/lib/vendedores";
import { tasaDeComision } from "@/lib/comision";
import { tasaDeTexto, textoDeTasa, textoParaEditar } from "@/lib/comision-setter";
import { emailValido, generarClave, tipoSugerido, useAcceso, useTiposCuenta, type useAccesos } from "@/lib/acceso";
import { resumenDeTipo } from "@/lib/permisos";
import { categoriasDisponibles, infoGrupo } from "@/lib/gastos";
import {
  TIPOS_CONCEPTO, categoriaPorDefecto, describirConcepto, idEsquema,
} from "@/lib/honorarios";
import type { ConceptoPago, EsquemaPago, MiembroEquipo, RolEquipo } from "@/lib/types";
import {
  conVersiones, reglasConHistoria, sinVersion, versionAnterior, yaValio, type DesdeCuando,
} from "@/lib/versiones-regla";
import { AsistenteConcepto } from "./AsistenteConcepto";
import { DesdeCuandoOpciones, hoyLocal, textoDeDesde } from "./DesdeCuando";
import { ClaveGenerada } from "./ClaveGenerada";
import { CuotasDelCloser } from "./CuotasDelCloser";
import { HistorialLiquidado } from "./HistorialLiquidado";

/* ==================================================================
   La ficha de alguien del equipo: quién es, qué cobra y con qué entra a
   la app. Los datos se guardan al salir de cada campo, como en Ajustes;
   lo que cobra, con el asistente de cada concepto.
   ================================================================== */

export const ROLES: { valor: RolEquipo; texto: string }[] = [
  { valor: "otro", texto: "No vende" },
  { valor: "closer", texto: "Closer" },
  { valor: "setter", texto: "Setter" },
  { valor: "director", texto: "Director comercial" },
  { valor: "growth", texto: "Growth partner" },
  { valor: "socio", texto: "Socio" },
  { valor: "ceo", texto: "CEO" },
];

export const textoRol = (r: RolEquipo) => ROLES.find((x) => x.valor === r)?.texto ?? r;

type Accesos = ReturnType<typeof useAccesos>;

export function FichaMiembro({ miembroId, accesos, onCerrar }: {
  miembroId: string; accesos: Accesos; onCerrar: () => void;
}) {
  const e = useEstado();
  const toast = useToast();
  const yo = useUsuarioActual();
  const acceso = useAcceso();
  const m = e.equipo.find((x) => x.id === miembroId);
  const esq = e.honorarios.find((h) => h.miembroId === miembroId);

  const [editando, setEditando] = useState<ConceptoPago | "nuevo" | null>(null);
  const [borrando, setBorrando] = useState<ConceptoPago | null>(null);
  const [historiaAbierta, setHistoriaAbierta] = useState<Set<string>>(new Set());

  const categorias = useMemo(
    () => categoriasDisponibles(e).filter((c) => (c.grupo !== "dueno" && c.grupo !== "caja") || c.categoria === esq?.categoriaGasto),
    [e, esq?.categoriaGasto],
  );

  if (!m) {
    return (
      <Drawer abierto onCerrar={onCerrar} titulo="No está en el equipo">
        <Empty icono={<UserX size={22} />} titulo="No encontré a esta persona" texto="Puede que la hayan borrado. Volvé a la lista del equipo." />
      </Drawer>
    );
  }

  const esquema: EsquemaPago = esq ?? {
    id: idEsquema(m.id), miembroId: m.id, conceptos: [], categoriaGasto: categoriaPorDefecto(m), actualizadoEn: "",
  };
  const guardarEsquema = (cambios: Partial<EsquemaPago>, aviso?: string) => {
    acciones.guardarEsquema({ ...esquema, ...cambios }, yo.nombre);
    if (aviso) toast(aviso);
  };
  const cambiar = (cambios: Partial<MiembroEquipo>, aviso?: string) => {
    acciones.guardarMiembro({ ...m, ...cambios });
    if (aviso) toast(aviso);
  };

  /* Quien arma el equipo sin ser dueño (Aldana) no cambia los accesos a la app, el correo de nadie ni lo suyo: la base tampoco la deja. */
  const esDueno = acceso.esDueno;
  const esMia = !esDueno && Boolean(yo.email) && (m.email ?? "").trim().toLowerCase() === (yo.email ?? "").toLowerCase();

  return (
    <Drawer abierto onCerrar={onCerrar} titulo={m.nombre} sub={[m.puesto, textoRol(m.rol), m.activo ? "" : "ya no está"].filter(Boolean).join(" · ")}>
      {esMia && <p className="t-sm t-muted" role="status">Esta es tu ficha: la cambia un dueño. Acá sólo la podés mirar.</p>}
      <fieldset disabled={esMia} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className="stack-6">
        {/* ---------- Quién es ---------- */}
        <section className="stack-3">
          <h3 className="t-label">Quién es</h3>
          <div className="form-grid">
            <Field label="Nombre">
              <Input
                key={`n-${m.nombre}`} defaultValue={m.nombre} aria-label="Nombre"
                onBlur={(ev) => { const v = ev.target.value.trim(); if (v && v !== m.nombre) cambiar({ nombre: v }, "Nombre guardado."); }}
              />
            </Field>
            <Field label="Puesto" ayuda="Como se dice en el equipo: COO, Trafficker, Editor.">
              <Input
                key={`p-${m.puesto ?? ""}`} defaultValue={m.puesto ?? ""} aria-label="Puesto" placeholder="COO"
                onBlur={(ev) => { const v = ev.target.value.trim(); if (v !== (m.puesto ?? "")) cambiar({ puesto: v }, "Puesto guardado."); }}
              />
            </Field>
            <Field label="Rol en las ventas" ayuda="Dice en qué lista aparece al cargar una venta: vendedor, setter o director.">
              <Select value={m.rol} opciones={ROLES} aria-label="Rol en las ventas" onChange={(ev) => cambiar({ rol: ev.target.value as RolEquipo }, "Rol guardado.")} />
            </Field>
            <Field label="Correo con el que entra" ayuda={esDueno ? "Con esto la app sabe quién es y se le puede dar acceso." : "Lo cambia un dueño: es lo que ata a la persona con su cuenta de la app."}>
              <Input
                key={`e-${m.email ?? ""}`} type="email" defaultValue={m.email ?? ""} aria-label="Correo" placeholder="nombre@apicanta.com" disabled={!esDueno}
                onBlur={(ev) => {
                  const v = ev.target.value.trim().toLowerCase();
                  if (v === (m.email ?? "")) return;
                  if (v && !emailValido(v)) { toast("Ese correo no parece válido.", "err"); return; }
                  const otro = e.equipo.find((x) => x.id !== m.id && x.email?.trim().toLowerCase() === v);
                  if (v && otro) { toast(`Ese correo ya es de ${otro.nombre}.`, "err"); return; }
                  /* Vacío y no undefined: undefined no viaja y la base se quedaría con el viejo. */
                  cambiar({ email: v }, v ? "Correo guardado." : "Correo borrado.");
                }}
              />
            </Field>
          </div>
          {m.rol === "setter" && (
            <Field
              label="Cuando marca la agenda él (%)"
              ayuda={`Lo que cobra en las ventas de agendas que se marcó por mensaje. Vacío: lo de siempre (${textoDeTasa(tasaDeComision(m))}). Se escribe solo en cada venta nueva; las que ya están se cambian en Ventas.`}
            >
              <Input
                key={`sm-${m.comisionSetterMarcada ?? ""}`} defaultValue={textoParaEditar(m.comisionSetterMarcada)} inputMode="decimal" aria-label="Porcentaje cuando marca la agenda él"
                placeholder={textoParaEditar(tasaDeComision(m))}
                onBlur={(ev) => {
                  const nueva = tasaDeTexto(ev.target.value);
                  if (nueva === undefined) { toast("Poné un número de 0 a 100, por ejemplo 2.", "err"); return; }
                  if (nueva === (m.comisionSetterMarcada ?? null)) return;
                  /* null y no undefined: undefined no viaja y la base se quedaría con el viejo. */
                  cambiar({ comisionSetterMarcada: nueva }, nueva === null ? "Vuelve a cobrar lo de siempre." : `Cuando marca la agenda él cobra ${textoDeTasa(nueva)}.`);
                }}
              />
            </Field>
          )}
          <div className="row-wrap" style={{ gap: "var(--space-5)" }}>
            <label className="row" style={{ gap: 10 }}>
              <Switch checked={m.activo} onChange={(v) => cambiar({ activo: v }, v ? "Vuelve a estar en el equipo." : "Ya no está: no se liquida ni aparece al cargar ventas.")} etiqueta={`${m.nombre} está en el equipo`} />
              <span className="t-sm">Está en el equipo</span>
            </label>
            {!m.activo && (
              <label className="row" style={{ gap: 10 }} title={m.rol === "director" ? "Como director cobra sólo lo que entró hasta este día." : "El último día que estuvo."}>
                <span className="t-sm">Estuvo hasta</span>
                <span style={{ width: 170 }}>
                  <Input type="date" value={m.hasta ?? ""} aria-label={`Hasta cuándo estuvo ${m.nombre}`}
                    onChange={(ev) => cambiar({ hasta: ev.target.value || (null as unknown as undefined) }, ev.target.value ? "Fecha de salida guardada." : "Sin fecha de salida.")} />
                </span>
              </label>
            )}
            {/* Quién aparece al cargar una venta: lo dice el rol, y acá se apaga o se prende a mano sin cambiarlo (lib/vendedores.ts). */}
            {m.activo && (
              <label className="row" style={{ gap: 10 }} title="Si aparece en la lista de vendedores al cargar o editar una venta. Las ventas que ya tiene no cambian.">
                <Switch
                  checked={vende(m)} etiqueta={`${m.nombre} aparece como vendedor al cargar una venta`}
                  onChange={(v) => cambiar(
                    { apareceComoVendedor: datoAlPrender(m, v) },
                    v ? `${m.nombre} aparece como vendedor al cargar una venta.` : `${m.nombre} ya no aparece como vendedor al cargar una venta. Las ventas que ya tiene no cambian.`,
                  )}
                />
                <span className="t-sm">Aparece como vendedor al cargar una venta</span>
              </label>
            )}
            {(m.rol === "closer" || m.rol === "ceo" || vende(m)) && (
              <label className="row" style={{ gap: 10 }} title="Si cierra una venta, no comisiona nadie: ni closer, ni director, ni setter.">
                <Switch checked={m.sinComision} onChange={(v) => cambiar({ sinComision: v })} etiqueta={`Con ${m.nombre} no comisiona nadie`} />
                <span className="t-sm">Sus ventas no comisionan</span>
              </label>
            )}
          </div>
        </section>

        {/* ---------- Sus cuotas por cobrar (y pasarlas a otro si se fue) ---------- */}
        {m.rol === "closer" && <CuotasDelCloser m={m} />}

        {/* ---------- Qué cobra ---------- */}
        <section className="stack-3">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h3 className="t-label">Qué cobra</h3>
            <Button sm variante="primary" icono={<Plus size={15} />} onClick={() => setEditando("nuevo")}>Agregar</Button>
          </div>
          {esquema.conceptos.length === 0 ? (
            <p className="t-sm t-subtle">
              Todavía nada. Un sueldo, un bono, una comisión, un monto por tramo o una tarifa por pieza: se agrega de a uno.
            </p>
          ) : (
            <>
            <ul className="con-lista">
              {reglasConHistoria(esquema.conceptos, hoyLocal()).map(({ actual: c, anteriores, proximas }) => {
                const otras = [...proximas, ...anteriores];
                const abierta = historiaAbierta.has(c.id);
                return (
                  <li key={c.id} className="con-item con-item--historia">
                    <div className="con-item__fila">
                      <button type="button" className="con-item__texto" onClick={() => setEditando(c)}>
                        <span className="con-item__nombre">
                          {c.nombre}
                          <span className="tag">{TIPOS_CONCEPTO.find((t) => t.tipo === c.tipo)?.nombre}</span>
                        </span>
                        <span className="con-item__frase">{describirConcepto(c, e, esquema.conceptos)}</span>
                        {c.notas && <span className="con-item__nota">{c.notas}</span>}
                      </button>
                      <IconButton etiqueta={`Editar ${c.nombre}`} onClick={() => setEditando(c)}><Pencil size={15} /></IconButton>
                      <IconButton etiqueta={`Sacar ${c.nombre}`} onClick={() => setBorrando(c)}><Trash2 size={15} /></IconButton>
                    </div>
                    {otras.length > 0 && (
                      <div className="con-historia">
                        <button
                          type="button" className="con-historia__boton" aria-expanded={abierta}
                          onClick={() => setHistoriaAbierta((xs) => { const n = new Set(xs); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}
                        >
                          <History size={13} aria-hidden />
                          {anteriores.length > 0 ? `Cómo era antes (${anteriores.length})` : ""}
                          {anteriores.length > 0 && proximas.length > 0 ? " · " : ""}
                          {proximas.length > 0 ? `Lo que viene (${proximas.length})` : ""}
                        </button>
                        {abierta && (
                          <ol className="con-historia__lista">
                            {otras.map((v) => (
                              <li key={v.id} className="con-historia__item" data-proxima={proximas.includes(v) || undefined}>
                                <span className="con-historia__frase">{describirConcepto(v, e, esquema.conceptos)}</span>
                                {v.confirmadaPor && <span className="con-historia__sello">Confirmada por {v.confirmadaPor}</span>}
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="t-sm t-subtle">
              Al cambiar cómo se calcula algo, se elige desde cuándo vale: lo de antes queda guardado y los meses viejos se siguen calculando como se calculaban.
            </p>
            </>
          )}

          <Field label="Lo que falta definir (opcional)" ayuda="Sale como aviso en la liquidación hasta que lo borres.">
            <Textarea
              key={`pd-${esquema.pendiente ?? ""}`} rows={2} defaultValue={esquema.pendiente ?? ""}
              placeholder="Arreglo a confirmar con Yari"
              onBlur={(ev) => {
                const v = ev.target.value.trim();
                if (v !== (esquema.pendiente ?? "")) guardarEsquema({ pendiente: v || (null as unknown as undefined) }, v ? "Anotado." : "Listo: ya no queda nada a definir.");
              }}
            />
          </Field>
          <Field
            label="En Finanzas entra como"
            ayuda="La categoría del gasto al cerrar la liquidación. Las comisiones de closer y de director y el reparto del profit no: Finanzas ya las calcula."
          >
            <Select
              value={esquema.categoriaGasto} aria-label="Categoría en Finanzas"
              opciones={categorias.map((c) => ({ valor: c.categoria, texto: `${c.categoria} · ${infoGrupo(c.grupo).corto}` }))}
              onChange={(ev) => guardarEsquema({ categoriaGasto: ev.target.value }, "Categoría guardada.")}
            />
          </Field>
        </section>

        {/* ---------- Acceso a la app (sólo los dueños) ---------- */}
        {esDueno && (
          <section className="stack-3">
            <h3 className="t-label">Acceso a la app</h3>
            <AccesoMiembro m={m} accesos={accesos} yoEmail={yo.email} />
          </section>
        )}

        {/* ---------- Lo que se le liquidó, mes por mes, con su «Ver cómo se calculó» ---------- */}
        <HistorialLiquidado miembroId={m.id} />
      </div>
      </fieldset>

      {editando && (
        <AsistenteConcepto
          miembro={m} concepto={editando === "nuevo" ? null : editando}
          onCerrar={() => setEditando(null)}
          onListo={(c, cuando) => {
            const existe = esquema.conceptos.some((x) => x.id === c.id);
            const nuevos = existe ? esquema.conceptos.map((x) => (x.id === c.id ? c : x)) : [...esquema.conceptos, c];
            guardarEsquema(
              { conceptos: conVersiones(esquema.conceptos, nuevos, cuando, () => nuevoId("con")) },
              cuando.tipo === "desde"
                ? `${c.nombre}: vale desde el ${ddmm(cuando.dia)}. Lo de antes quedó guardado.`
                : existe ? `${c.nombre}: guardado.` : `${c.nombre}: agregado a lo que cobra ${m.nombre.split(" ")[0]}.`,
            );
            setEditando(null);
          }}
        />
      )}
      {borrando && (yaValio(borrando, hoyLocal()) ? (
        <SacarRegla
          concepto={borrando} conceptos={esquema.conceptos} onCerrar={() => setBorrando(null)}
          onSacar={(cuando) => {
            const conceptos = cuando.tipo === "siempre"
              ? sinVersion(esquema.conceptos, borrando)
              : conVersiones(esquema.conceptos, esquema.conceptos.filter((x) => x.id !== borrando.id), cuando, () => nuevoId("con"));
            guardarEsquema({ conceptos }, cuando.tipo === "siempre"
              ? `${borrando.nombre}: sacado.` : `${borrando.nombre}: deja de valer el ${ddmm(cuando.dia)}. Lo de antes quedó guardado.`);
            setBorrando(null);
          }}
        />
      ) : (
        <Confirmar
          abierto onCerrar={() => setBorrando(null)} confirmarTexto="Sacar"
          titulo={`Sacar «${borrando.nombre}»`}
          texto="Todavía no empezó a valer: se saca y listo."
          onConfirmar={() => guardarEsquema({ conceptos: sinVersion(esquema.conceptos, borrando) }, `${borrando.nombre}: sacado.`)}
        />
      ))}
    </Drawer>
  );
}

const ddmm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/* ---------- Sacar algo que ya valía: desde cuándo deja de valer ---------- */

function SacarRegla({ concepto, conceptos, onCerrar, onSacar }: {
  concepto: ConceptoPago; conceptos: ConceptoPago[]; onCerrar: () => void; onSacar: (cuando: DesdeCuando) => void;
}) {
  const e = useEstado();
  const [cuando, setCuando] = useState<DesdeCuando | null>(null);
  const [otroDia, setOtroDia] = useState(false);
  const anterior = versionAnterior(conceptos, concepto);
  return (
    <Modal
      abierto onCerrar={onCerrar} titulo={`Sacar «${concepto.nombre}»`}
      sub="Lo de antes queda como estaba: los meses en que valía se siguen calculando con ella."
      pie={
        <>
          <Button variante="ghost" onClick={onCerrar}>Cancelar</Button>
          <span className="spacer" />
          <Button variante={cuando?.tipo === "siempre" ? "danger" : "primary"} disabled={!cuando} onClick={() => cuando && onSacar(cuando)}>
            {textoDeDesde(cuando, "sacar")}
          </Button>
        </>
      }
    >
      <DesdeCuandoOpciones
        tipo={concepto.tipo} modo="sacar" valor={cuando} onCambiar={setCuando}
        liquidaciones={e.liquidaciones} otroAbierto={otroDia} onOtroAbierto={setOtroDia}
        antes={describirConcepto({ ...concepto, desde: undefined, hasta: undefined }, e, conceptos)}
      />
      {cuando?.tipo === "siempre" && anterior && (
        <p className="t-sm t-muted" style={{ marginTop: "var(--space-3)" }}>
          Vuelve a valer la de antes: {describirConcepto({ ...anterior, desde: undefined, hasta: undefined }, e, conceptos)}.
        </p>
      )}
    </Modal>
  );
}

/* ---------- Acceso ---------- */

function AccesoMiembro({ m, accesos, yoEmail }: { m: MiembroEquipo; accesos: Accesos; yoEmail: string | null }) {
  const toast = useToast();
  const tipos = useTiposCuenta();
  const [nivel, setNivel] = useState<string>(tipoSugerido(m.rol));
  const [trabajando, setTrabajando] = useState(false);
  const [clave, setClave] = useState<string | null>(null);
  const [quitando, setQuitando] = useState(false);

  if (!hayNube) {
    return <p className="t-sm t-subtle">La app corre en este navegador, sin login: no hay accesos que dar.</p>;
  }
  const email = m.email?.trim().toLowerCase() ?? "";
  if (!email) {
    return <p className="t-sm t-subtle">Para darle acceso, poné arriba el correo con el que va a entrar.</p>;
  }
  if (accesos.lista === null) return <div className="skeleton" style={{ height: 40 }} />;

  const acceso = accesos.lista.find((a) => a.email === email);
  const soyYo = Boolean(yoEmail && yoEmail.toLowerCase() === email);

  const ayudaDe = (id: string) => {
    const t = tipos.find((x) => x.id === id);
    return t ? t.descripcion || resumenDeTipo(t) : undefined;
  };
  const opciones = (actual?: string) => {
    const xs = tipos.map((t) => ({ valor: t.id, texto: t.nombre }));
    return actual && !tipos.some((t) => t.id === actual) ? [...xs, { valor: actual, texto: actual }] : xs;
  };

  const conClave = async (rol: string) => {
    setTrabajando(true);
    const r = await generarClave({ email, nombre: m.nombre, rol });
    setTrabajando(false);
    if (r.error || !r.clave) { toast(r.error ?? "No se pudo generar la clave.", "err"); return; }
    await accesos.recargar();
    setClave(r.clave);
  };

  return (
    <>
      {acceso ? (
        <div className="stack-3">
          <div className="row-wrap">
            <Badge variante={acceso.rol === "dueno" ? "brand" : "success"} icono={<ShieldCheck size={12} />}>
              {tipos.find((t) => t.id === acceso.rol)?.nombre ?? "Tiene acceso"}
            </Badge>
            <span className="t-sm t-subtle">Entra con {email}{soyYo ? " (sos vos)" : ""}.</span>
          </div>
          <div className="form-grid">
            <Field label="Tipo de cuenta" ayuda={ayudaDe(acceso.rol)}>
              <Select
                value={acceso.rol} disabled={soyYo} aria-label="Tipo de cuenta"
                opciones={opciones(acceso.rol)}
                onChange={async (ev) => {
                  const error = await accesos.guardar({ email, nombre: acceso.nombre || m.nombre, rol: ev.target.value });
                  toast(error ?? "Guardado: el cambio se ve la próxima vez que entre.", error ? "err" : "ok");
                }}
              />
            </Field>
          </div>
          <div className="row-wrap">
            <Button sm variante="secondary" icono={<KeyRound size={15} />} cargando={trabajando} onClick={() => conClave(acceso.rol)}>
              Generar una clave nueva
            </Button>
            {!soyYo && <Button sm variante="ghost" icono={<UserX size={15} />} onClick={() => setQuitando(true)}>Quitar el acceso</Button>}
          </div>
        </div>
      ) : (
        <div className="stack-3">
          <p className="t-sm t-muted">No tiene acceso. Al dárselo se genera una clave para mandarle; entra con {email}.</p>
          <div className="form-grid">
            <Field label="Tipo de cuenta" ayuda={ayudaDe(nivel)}>
              <Select value={nivel} aria-label="Tipo de cuenta" opciones={opciones()} onChange={(ev) => setNivel(ev.target.value)} />
            </Field>
          </div>
          <div className="row-wrap">
            <Button sm variante="secondary" icono={<KeyRound size={15} />} cargando={trabajando} onClick={() => conClave(nivel)}>
              Dar acceso y generar clave
            </Button>
            <button
              type="button" className="link t-sm"
              onClick={async () => {
                const error = await accesos.guardar({ email, nombre: m.nombre, rol: nivel });
                toast(error ?? "Listo: entra con «Prefiero un enlace por correo».", error ? "err" : "ok");
              }}
            >
              Sin clave: que entre con un enlace por correo
            </button>
          </div>
        </div>
      )}

      {clave && <ClaveGenerada nombre={m.nombre} email={email} clave={clave} onCerrar={() => setClave(null)} />}
      <Confirmar
        abierto={quitando} onCerrar={() => setQuitando(false)} confirmarTexto="Quitar el acceso"
        titulo={`Quitar el acceso de ${m.nombre}`}
        texto="Deja de ver los datos de la app apenas cargue de nuevo. Se le puede volver a dar cuando quieras."
        onConfirmar={async () => {
          const error = await accesos.quitar(email);
          toast(error ?? `${m.nombre} ya no tiene acceso.`, error ? "err" : "ok");
        }}
      />
    </>
  );
}
