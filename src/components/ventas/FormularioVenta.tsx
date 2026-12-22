"use client";

import React, { useState } from "react";
import { Chip, Field, Input, Select, Switch, Textarea } from "@/components/ui/ui";
import { InputMonto } from "@/components/ui/InputMonto";
import { montoDe } from "@/lib/monto";
import { ModalForm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { acciones, nuevoId, useEstado } from "@/lib/store";
import { conLoQueVuelve } from "@/lib/vuelve-a-pagar";
import { fechaLarga, isoDia, money } from "@/lib/format";
import type { Cuota, EstadoVenta, Moneda, Venta } from "@/lib/types";
import { proyectoDeWebinar, webinarDeProyecto } from "@/lib/angelo";
import { rearmarPlan } from "@/lib/cambio-de-plan";
import { vendedores } from "@/lib/vendedores";
import { programaDeProducto, programasDe } from "@/lib/programas";
import { extraConMeses, mesesCorto, mesesDelPrograma, mesesGuardados } from "@/lib/meses-de-la-venta";

/* Editar una venta ya cargada (y el alta vieja, en un solo formulario).
   Vive aparte porque lo usan la pantalla de Ventas y la ficha de la
   persona. El alta nueva es el asistente (AsistenteVenta). */

/* ================= Formulario de venta ================= */

export interface BorradorVenta {
  id?: string;
  contactoId?: string;
  contactoNombre: string;
  productoId: string;
  precioAcordado: number;
  fecha: string;
  closerId: string;
  directorId: string;
  embudoId: string;
  webinarId: string;
  excluidoMarketing: boolean;
  estado: EstadoVenta;
  notas: string;
  planCuotas: number;
  reserva: number;
  proyecto: string;
  setterId: string;
  referidorNombre: string;
  referidorTelefono: string;
  /* Por cuántos meses (lib/meses-de-la-venta.ts). null: los del programa. */
  meses?: number | null;
}

export function desdeVenta(e: ReturnType<typeof useEstado>, v: Venta): BorradorVenta {
  const cuotas = e.cuotas.filter((c) => c.ventaId === v.id);
  return {
    id: v.id, contactoId: v.contactoId, contactoNombre: v.contactoNombre,
    productoId: v.productoId ?? "", precioAcordado: v.precioAcordado, fecha: v.fecha,
    closerId: v.closerId ?? "", directorId: v.directorId ?? "", embudoId: v.embudoId ?? "",
    webinarId: v.webinarId ?? "", excluidoMarketing: v.excluidoMarketing, estado: v.estado,
    notas: v.notas ?? "",
    planCuotas: Math.max(cuotas.filter((c) => !c.esReserva).length, 1),
    reserva: cuotas.find((c) => c.esReserva)?.monto ?? 0,
    proyecto: v.proyecto ?? "", setterId: v.setterId ?? "",
    referidorNombre: v.referidorNombre ?? "", referidorTelefono: v.referidorTelefono ?? "",
    meses: mesesGuardados(v.extra),
  };
}

export function FormularioVenta({ borrador, onCerrar, onGuardado }: {
  borrador: BorradorVenta; onCerrar: () => void; onGuardado: (n: string) => void;
}) {
  const e = useEstado();
  const toast = useToast();
  const [f, setF] = useState(borrador);
  const mon = e.ajustes.monedaBase;

  const programaDelServicio = programaDeProducto(programasDe(e.ajustes), f.productoId);
  const mesesDelServicio = mesesDelPrograma(programaDelServicio);
  const closerElegido = e.equipo.find((x) => x.id === f.closerId);
  const sinComision = Boolean(closerElegido?.sinComision);
  const resto = f.precioAcordado - f.reserva;
  const porCuota = f.planCuotas > 0 ? resto / f.planCuotas : 0;

  /* Editando: si cambia lo que vale (otro producto, un descuento), se rearma el plan de lo que falta (lib/cambio-de-plan.ts).
     Antes las cuotas quedaban como estaban y la venta decía una cosa y las cuotas otra (Dante, 27/10). */
  const antes = f.id ? e.ventas.find((v) => v.id === f.id) : undefined;
  const pendientes = antes ? e.cuotas.filter((c) => c.ventaId === antes.id && c.estado === "pendiente").sort((a, b) => a.numero - b.numero) : [];
  const [cuantas, setCuantas] = useState(() => Math.max(1, pendientes.filter((c) => !e.pagos.some((p) => p.cuotaId === c.id)).length));
  const [primera, setPrimera] = useState(() => (pendientes[0]?.vence ? isoDia(pendientes[0].vence) : isoDia(new Date().toISOString())));
  const cambiaPrecio = Boolean(antes && Math.abs(f.precioAcordado - antes.precioAcordado) > 0.009);
  const plan = antes && cambiaPrecio
    ? rearmarPlan(e.cuotas, conLoQueVuelve(e.pagos, e.devoluciones), { ventaId: antes.id, precio: f.precioAcordado, cantidad: cuantas, primera, nuevoId: () => "vista" })
    : null;

  function guardar() {
    if (!f.contactoNombre.trim()) { toast("Poné el nombre del cliente.", "err"); return; }

    const ventaId = f.id ?? nuevoId("ven");
    const webinarId = f.webinarId || webinarDeProyecto(f.proyecto, e.webinars, f.fecha)?.id;
    /* Vacío y no undefined: undefined no viaja al guardar y la base se
       quedaría con el valor viejo. */
    const datos: Omit<Venta, "id"> = {
      contactoId: f.contactoId, contactoNombre: f.contactoNombre.trim(),
      productoId: f.productoId || undefined, webinarId: webinarId || undefined,
      embudoId: f.embudoId || undefined, precioAcordado: f.precioAcordado,
      moneda: mon as Moneda, closerId: f.closerId || undefined,
      directorId: sinComision ? undefined : (f.directorId || undefined),
      excluidoMarketing: f.excluidoMarketing || sinComision,
      estado: f.estado, fecha: f.fecha, notas: f.notas,
      creadoEn: new Date().toISOString(), extra: {},
      proyecto: f.proyecto, setterId: f.setterId,
      referidorNombre: f.referidorNombre.trim(), referidorTelefono: f.referidorTelefono.trim(),
      /* "Ingreso a la comunidad" se marca en la solapa Servicio: no va acá,
         así editar la venta no lo pisa. */
    };

    if (f.id) {
      const antes = e.ventas.find((v) => v.id === f.id);
      /* Editar no pisa cuándo se creó ni lo que guarda `extra` (qué cuotas
         canceló la baja, de dónde vino). */
      const { creadoEn: _creado, extra: _extra, ...cambios } = datos;
      /* Los meses sí viven en `extra`: se cambian sólo ellos y lo demás queda como estaba. La base pasa los meses nuevos a la ficha. */
      const extra = extraConMeses(antes?.extra, f.meses ?? null, mesesDelServicio);
      const cambianMeses = mesesGuardados(extra) !== mesesGuardados(antes?.extra);
      acciones.actualizar<Venta>("ventas", f.id, cambianMeses ? { ...cambios, extra } : cambios, f.contactoNombre);
      if (plan) acciones.rearmarPlanDeVenta(f.id, { precio: f.precioAcordado, productoId: f.productoId || undefined, cantidad: cuantas, primera });
      /* Se corrigió el nombre del cliente, no se cambió de persona: queda
         corregido en todos lados (su ficha, el CRM, la Agenda, su servicio). */
      if (f.contactoId && antes?.contactoId === f.contactoId && antes.contactoNombre !== datos.contactoNombre) {
        acciones.corregirPersona(f.contactoId, { nombre: datos.contactoNombre });
      }
    } else {
      acciones.crear<Venta>("ventas", { ...datos, extra: extraConMeses({}, f.meses ?? null, mesesDelServicio), id: ventaId }, f.contactoNombre);
      /* Plan de cuotas: la reserva es la cuota 0 */
      if (f.reserva > 0) {
        acciones.crear<Cuota>("cuotas", {
          id: nuevoId("cuo"), ventaId, numero: 0, monto: f.reserva,
          vence: f.fecha, estado: "pendiente", esReserva: true,
        }, `Reserva de ${f.contactoNombre}`);
      }
      for (let k = 1; k <= f.planCuotas; k++) {
        const vence = new Date(f.fecha);
        vence.setMonth(vence.getMonth() + (k - 1));
        acciones.crear<Cuota>("cuotas", {
          id: nuevoId("cuo"), ventaId, numero: k,
          monto: k === f.planCuotas ? resto - porCuota * (f.planCuotas - 1) : porCuota,
          vence: vence.toISOString(), estado: "pendiente", esReserva: false,
        }, `Cuota ${k} de ${f.contactoNombre}`);
      }
    }
    onGuardado(f.contactoNombre);
  }

  return (
    <ModalForm
      abierto onCerrar={onCerrar} onGuardar={guardar} ancho
      titulo={f.id ? "Editar venta" : "Nueva venta"}
      sub={f.id ? "Si cambiás el producto o el valor, se rearma el plan de lo que falta cobrar: lo cobrado no se toca." : "Elegí el producto, el precio que cerró y en cuántas cuotas."}
      guardarTexto={f.id ? "Guardar cambios" : "Registrar venta"}
      puedeGuardar={f.contactoNombre.trim().length > 0}
    >
      <div className="form-grid">
        <Field label="Nombre Completo" span2 ayuda="Si ya está cargado como lead, elegilo de la lista de abajo.">
          <Input value={f.contactoNombre} onChange={(ev) => setF({ ...f, contactoNombre: ev.target.value })} placeholder="Martín Quiroga" autoFocus />
        </Field>
        <Field label="Vincular a un lead" span2 ayuda="Opcional. Sirve para ver toda su historia junta.">
          <Select value={f.contactoId ?? ""} placeholder="Sin vincular"
            onChange={(ev) => {
              const l = e.leads.find((x) => x.id === ev.target.value);
              setF({ ...f, contactoId: ev.target.value || undefined, contactoNombre: l?.nombre ?? f.contactoNombre });
            }}
            opciones={e.leads.slice(0, 200).map((l) => ({ valor: l.id, texto: `${l.nombre} — ${l.email}` }))} />
        </Field>

        <Field label="Servicio adquirido">
          <Select value={f.productoId}
            onChange={(ev) => {
              const p = e.productos.find((x) => x.id === ev.target.value);
              setF({ ...f, productoId: ev.target.value, precioAcordado: p?.precioLista ?? f.precioAcordado, ...(ev.target.value !== f.productoId ? { meses: null } : {}) });
            }}
            opciones={e.productos.filter((p) => p.activo).sort((a, b) => a.orden - b.orden).map((p) => ({ valor: p.id, texto: p.nombre }))} />
        </Field>
        <Field label="Valor total de la venta" ayuda="Lo que realmente acordó el vendedor.">
          <InputMonto value={f.precioAcordado} onChange={(ev) => setF({ ...f, precioAcordado: montoDe(ev.target.value) })} />
        </Field>
        {mesesDelServicio !== null && (
          <Field label="¿Por cuántos meses?" span2
            ayuda={`${programaDelServicio!.nombre} dura ${mesesCorto(mesesDelServicio)}. Cambialo sólo si se vendió otro plazo: así queda en la ficha y en el contrato.`}>
            <div className="row-wrap" data-elegir-meses>
              {[...new Set([1, 2, 3, 6, 12, mesesDelServicio])].sort((x, y) => x - y).map((n) => (
                <Chip key={n} activo={(f.meses ?? mesesDelServicio) === n} onClick={() => setF({ ...f, meses: n === mesesDelServicio ? null : n })}>
                  {mesesCorto(n)}{n === mesesDelServicio ? " · el del programa" : ""}
                </Chip>
              ))}
            </div>
          </Field>
        )}

        {plan && antes && (
          <div className="span-2 plan-rearmado" role="group" aria-label="El plan de lo que falta cobrar">
            <div className="t-strong">El valor pasa de {money(antes.precioAcordado, mon, 2)} a {money(f.precioAcordado, mon, 2)}</div>
            <div className="t-sm t-subtle">
              Ya se cobraron {money(plan.cobrado, mon, 2)}{plan.falta > 0.009 ? ` y quedan ${money(plan.falta, mon, 2)} por cobrar.` : "."} Las cuotas cobradas no se tocan; las pendientes sin cobros se reemplazan por las de abajo.
            </div>
            {plan.falta > 0.009 ? (
              <>
                <div className="form-grid">
                  <Field label="¿En cuántas cuotas?">
                    <Select value={String(cuantas)} onChange={(ev) => setCuantas(Number(ev.target.value))}
                      opciones={Array.from({ length: 12 }, (_, k) => ({ valor: String(k + 1), texto: k === 0 ? "En 1 pago" : `En ${k + 1} cuotas` }))} />
                  </Field>
                  <Field label="La primera vence" ayuda="Las demás, una por mes. Después podés mover cada fecha en la ficha.">
                    <Input type="date" value={primera} onChange={(ev) => setPrimera(ev.target.value || primera)} />
                  </Field>
                </div>
                <div className="stack-2">
                  {plan.nuevas.map((c) => (
                    <div className="reajuste-fila" key={c.numero}>
                      <span className="truncate"><span className="t-strong">Cuota {c.numero}</span><span className="t-subtle"> · {fechaLarga(c.vence)}</span></span>
                      <span />
                      <span />
                      <span className="t-num t-strong">{money(c.monto, mon, 2)}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="t-sm" style={{ color: plan.falta < -0.009 ? "var(--warning)" : undefined }}>
                {plan.falta < -0.009
                  ? `Ya se cobró ${money(-plan.falta, mon, 2)} más de lo que vale ahora: no queda nada por cobrar.`
                  : "No queda nada por cobrar: la venta queda saldada."}
              </div>
            )}
          </div>
        )}

        <Field label="Vendedor" ayuda={sinComision ? "Con Yari como vendedor no comisiona nadie." : undefined}>
          <Select value={f.closerId} placeholder="Sin asignar"
            onChange={(ev) => setF({ ...f, closerId: ev.target.value })}
            opciones={vendedores(e.equipo, f.closerId).map((x) => ({ valor: x.id, texto: x.nombre }))} />
        </Field>
        <Field label="Director">
          <Select value={sinComision ? "" : f.directorId} disabled={sinComision} placeholder={sinComision ? "No aplica" : "Sin asignar"}
            onChange={(ev) => setF({ ...f, directorId: ev.target.value })}
            opciones={e.equipo.filter((x) => x.rol === "director" && (x.activo || x.id === f.directorId)).map((x) => ({ valor: x.id, texto: x.nombre }))} />
        </Field>

        <Field label="Estrategia utilizada">
          <Select value={f.embudoId} onChange={(ev) => setF({ ...f, embudoId: ev.target.value })}
            opciones={e.embudos.filter((x) => x.activo || x.id === f.embudoId).sort((a, b) => a.orden - b.orden).map((x) => ({ valor: x.id, texto: x.nombre }))} />
        </Field>
        <Field label="Fecha">
          <Input type="date" value={isoDia(f.fecha)} onChange={(ev) => setF({ ...f, fecha: new Date(ev.target.value + "T12:00:00").toISOString() })} />
        </Field>

        <Field label="Proyecto" ayuda="Un WEB-día/mes/año ata la venta a ese webinar solo.">
          <Select value={f.proyecto} placeholder="Sin proyecto"
            onChange={(ev) => {
              const w = webinarDeProyecto(ev.target.value, e.webinars, f.fecha);
              setF({ ...f, proyecto: ev.target.value, ...(w ? { webinarId: w.id } : {}) });
            }}
            opciones={[...new Set([...(f.proyecto ? [f.proyecto] : []), ...e.webinars.slice().sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha)).slice(0, 6).map((w) => proyectoDeWebinar(w.fecha)), ...(e.ajustes.proyectos ?? [])])]} />
        </Field>
        <Field label="Webinar de origen" ayuda="Si vino de un webinar, atribuilo: así el profit de ese webinar sale bien.">
          <Select value={f.webinarId} placeholder="Sin atribuir" onChange={(ev) => setF({ ...f, webinarId: ev.target.value })}
            opciones={e.webinars.map((w) => ({ valor: w.id, texto: w.titulo }))} />
        </Field>

        <Field label="Nombre del setter" ayuda="Si hubo setter: comisiona sobre lo que entra post pasarelas.">
          <Select value={f.setterId} placeholder="Sin setter" onChange={(ev) => setF({ ...f, setterId: ev.target.value })}
            opciones={e.equipo.filter((x) => x.rol === "setter" && (x.activo || x.id === f.setterId)).map((x) => ({ valor: x.id, texto: x.nombre }))} />
        </Field>
        <Field label="Nombre del referidor" ayuda="Si fue un referido: comisiona sobre lo que entra post pasarelas.">
          <Input value={f.referidorNombre} onChange={(ev) => setF({ ...f, referidorNombre: ev.target.value })} placeholder="Quién lo refirió" />
        </Field>
        <Field label="Número de teléfono" ayuda="Del referidor.">
          <Input type="tel" value={f.referidorTelefono} onChange={(ev) => setF({ ...f, referidorTelefono: ev.target.value })} />
        </Field>

        {!f.id && (
          <>
            <Field label="Reserva" ayuda="Lo que dejó de seña. 0 si pagó todo en cuotas.">
              <InputMonto value={f.reserva} onChange={(ev) => setF({ ...f, reserva: montoDe(ev.target.value) })} />
            </Field>
            <Field label="Plan de pago (cuotas)" ayuda={f.planCuotas > 0 ? `${f.planCuotas} × ${money(porCuota, mon, 2)}` : undefined}>
              <Input type="number" min={1} max={12} value={f.planCuotas} onChange={(ev) => setF({ ...f, planCuotas: Math.max(1, Number(ev.target.value)) })} />
            </Field>
          </>
        )}

        <div className="span-2 row-3" style={{ padding: "8px 0" }}>
          <Switch checked={f.excluidoMarketing || sinComision} onChange={(x) => setF({ ...f, excluidoMarketing: x })} etiqueta="Excluida de marketing" />
          <span className="t-body t-muted">
            <strong>Excluida de marketing</strong>
            {sinComision && <span className="t-subtle"> (se marca sola cuando el closer es Yari)</span>}
          </span>
        </div>

        <Field label="Observaciones / Plan de pagos" span2><Textarea value={f.notas} onChange={(ev) => setF({ ...f, notas: ev.target.value })} rows={2} /></Field>
      </div>
    </ModalForm>
  );
}
