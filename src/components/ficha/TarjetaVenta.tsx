"use client";

import React from "react";
import { AlertTriangle, Check, Link2, Lock, Paperclip, Pencil, Receipt, Trash2 } from "lucide-react";
import { Badge, Bar, Button, IconButton } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import { saldoVenta } from "@/lib/finanzas";
import { comisionaLoCobrado } from "@/lib/comision";
import { verComprobante } from "@/lib/comprobantes";
import { fechaLarga, money } from "@/lib/format";
import type { Cuota, EstadoApp, EstadoVenta, Pago, Venta } from "@/lib/types";
import { candadoDeCobro } from "@/lib/candado-cobro";
import { planDePago, tipoDePago } from "@/lib/angelo";
import { mesesCorto, mesesDeLaVenta } from "@/lib/meses-de-la-venta";
import { programasDe } from "@/lib/programas";
import { CabezaPlegable } from "./Plegable";
import { ChequeoDeCobro } from "@/components/cobros/ControlCobro";
import { MonedaLocalDeCobro } from "@/components/cobros/MonedaLocalDeCobro";
import { pideMonedaLocal } from "@/lib/moneda-local";
import { DevolucionesDeVenta } from "@/components/devoluciones/DevolucionesDeVenta";
import { useAcceso } from "@/lib/acceso";
import { puedeDarDeBaja, puedeEditar, puedeFijarComisionDeSetter } from "@/lib/permisos";
import { EstrategiaRapida } from "@/components/ventas/EstrategiaRapida";
import { textoDeTasa } from "@/lib/comision-setter";
import { esIncobrable } from "@/lib/cuota-incobrable";
import { cobroDeCuota } from "@/lib/estado-cuota";
import { estaPorAcreditar, fechaDeAcreditacion, retenciones } from "@/lib/acreditacion";
import { AccionesDeCuota } from "@/components/cobros/AccionesDeCuota";
import { CambiarPlan } from "@/components/cobros/CambiarPlan";
import { ContratoCard } from "@/components/contratos/ContratoCard";
import { precioDeLista, reservaSuelta } from "@/lib/reservas";
import { marcaDeBaja } from "@/lib/baja-a-downsell";

/* ==================================================================
   Una venta dentro de la ficha: qué compró, cuánto lleva pagado y cada
   cuota con sus pagos (con qué medio, si se concilió o tiene comprobante).
   Desde acá se registra el pago de cualquier cuota; si paga menos, las
   que siguen se reacomodan solas (RegistrarPago).

   Se pliega: plegada queda la cabeza con el valor total y cómo viene
   el cobro (cobrada, vencida o cuánto falta).
   ================================================================== */

const ESTADO: Record<EstadoVenta, { texto: string; variante: "success" | "neutral" | "danger" }> = {
  activa: { texto: "Activa", variante: "success" },
  cancelada: { texto: "Cancelada", variante: "neutral" },
  reembolsada: { texto: "Reembolsada", variante: "danger" },
};

export function TarjetaVenta({ e, venta, resaltada, abierta, onAlternar, onPagar, onEditar, onEstado, onEditarPago, onEliminar, onCompletar }: {
  /* La venta es sólo la reserva y la persona paga lo que falta: se completa ESTA venta (no se carga otra). Abre el
     asistente en ese modo (lib/reservas.ts). */
  onCompletar?: () => void;
  e: EstadoApp; venta: Venta; resaltada?: boolean;
  abierta: boolean; onAlternar: () => void;
  onPagar: (cuota: Cuota) => void;
  /* Corregir un cobro ya cargado (RegistrarPago con `pagoAEditar`). */
  onEditarPago?: (pago: Pago) => void;
  onEditar: () => void;
  /* Darla de baja (cancelada o reembolsada) o reactivarla. */
  onEstado: (estado: EstadoVenta) => void;
  /* Sacarla de verdad, con sus cuotas y cobros (EliminarVenta). Sólo Finanzas y dueños. */
  onEliminar?: () => void;
}) {
  const toast = useToast();
  /* El closer no cancela ni marca reembolsada su venta (D6): una devolución se carga con su comprobante. */
  const { acceso } = useAcceso();
  const puedeBaja = puedeDarDeBaja(acceso);
  const puedeCuotas = puedeEditar(acceso, "cuotas");
  const puedeCobros = puedeEditar(acceso, "pagos");
  const M = (n: number, d = 0) => money(n, venta.moneda, d);
  const saldo = saldoVenta(e, venta.id);
  const producto = e.productos.find((x) => x.id === venta.productoId)?.nombre ?? "Venta";
  /* Por cuántos meses es (lib/meses-de-la-venta.ts): lo que va a la ficha y al contrato. */
  const meses = mesesDeLaVenta(venta, programasDe(e.ajustes));
  const closer = e.equipo.find((x) => x.id === venta.closerId)?.nombre;
  const embudo = e.embudos.find((x) => x.id === venta.embudoId)?.nombre;
  const webinar = e.webinars.find((x) => x.id === venta.webinarId)?.titulo;
  const setter = e.equipo.find((x) => x.id === venta.setterId)?.nombre;
  const activa = venta.estado === "activa";
  const cuotasVenta = e.cuotas.filter((c) => c.ventaId === venta.id);
  /* Sólo la reserva, sin nada más por cobrar: no es una venta «cobrada», es una reserva que falta completar. */
  const suelta = reservaSuelta(venta, cuotasVenta, precioDeLista(e)(venta.id));
  /* Pasó a Downsell por falta de pago (lib/baja-a-downsell.ts): se dice de dónde venía y hasta cuándo sigue. */
  const baja = marcaDeBaja(venta);
  /* Los cobros de una cuenta que retiene (Hotmart) que todavía no se acreditaron: no cuentan como plata hasta ese día. */
  const retencion = retenciones(e.procesadores);
  const filas = saldo.cuotas.map((c) => {
    const { pagos, pagado, resta, estado } = cobroDeCuota(c, e.pagos, Date.now(), e.devoluciones);
    return { c, pagos, pagado, resta, vencida: estado === "vencida" };
  });

  /* Plegada, lo que importa del cobro en una palabra. */
  const resumen = !activa ? null
    : suelta ? <Badge variante="accent">Sólo la reserva</Badge>
    : saldo.saldo <= 0.01 ? <Badge variante="success"><Check size={13} />Cobrada</Badge>
    : filas.some((f) => f.vencida) ? <Badge variante="danger"><AlertTriangle size={13} />Vencida · faltan {M(saldo.saldo)}</Badge>
    : <Badge variante="accent">Faltan {M(saldo.saldo)}</Badge>;

  return (
    <div className="venta-card" data-resaltada={resaltada || undefined} id={`venta-${venta.id}`}>
      <CabezaPlegable
        abierta={abierta} onAlternar={onAlternar} cuerpoId={`venta-${venta.id}-cuerpo`}
        accion={<IconButton etiqueta="Editar la venta" onClick={onEditar}><Pencil size={15} /></IconButton>}
      >
        <span style={{ minWidth: 0, flex: 1 }}>
          <span className="row-wrap" style={{ gap: 8 }}>
            <span className="t-strong" style={{ fontSize: 16 }}>{producto}</span>
            <Badge variante={ESTADO[venta.estado].variante}>{ESTADO[venta.estado].texto}</Badge>
            {meses !== null && <span data-meses-venta><Badge variante="info">{mesesCorto(meses)}</Badge></span>}
            {suelta && <Badge variante="accent">Reserva</Badge>}
            {baja && <Badge variante="warning">Pasó a Downsell</Badge>}
            {venta.excluidoMarketing && <Badge variante="warning">Excluida de marketing</Badge>}
          </span>
          <span className="t-sm t-subtle" style={{ display: "block", marginTop: 2 }}>
            {fechaLarga(venta.fecha)}
            {closer ? ` · vendedor ${closer}` : ""}
            {embudo ? ` · ${embudo}` : ""}
            {venta.proyecto ? ` · ${venta.proyecto}` : ""}
            {webinar && !venta.proyecto ? ` · ${webinar}` : ""}
          </span>
          {abierta && (
            <span className="t-sm t-subtle" style={{ display: "block" }}>
              {/* Cancelada o reembolsada, el plan también dice «Se dio de baja»:
                  se muestra una vez cómo terminó, no «Se dio de baja · Se dio de baja». */}
              {venta.estado === "activa"
                ? `${tipoDePago(venta, cuotasVenta)} · ${planDePago(venta, cuotasVenta)}`
                : tipoDePago(venta, cuotasVenta)}
              {setter ? ` · setter ${setter}` : ""}
              {setter && typeof venta.comisionSetter === "number" && puedeFijarComisionDeSetter(acceso) ? ` (comisiona ${textoDeTasa(venta.comisionSetter)})` : ""}
              {venta.referidorNombre ? ` · referido por ${venta.referidorNombre}` : ""}
            </span>
          )}
        </span>
        <span className="venta-card__monto">
          <span className="t-num t-strong" style={{ fontSize: 17 }}>{M(venta.precioAcordado)}</span>
          {!abierta && resumen}
        </span>
      </CabezaPlegable>

      {/* Sin estrategia: Marketing no la cuenta y Finanzas no puede cerrar el mes. Se elige acá, sin abrir el formulario
          (fuera del encabezado: es un botón que pliega la tarjeta y no puede llevar otro adentro). */}
      {!embudo && activa && puedeEditar(acceso, "ventas") && (
        <div className="row t-sm" style={{ gap: 8, padding: "0 16px 12px" }}>
          <span className="t-subtle">Sin estrategia</span>
          <EstrategiaRapida venta={venta} />
        </div>
      )}

      {abierta && (
        <div className="venta-card__cuerpo" id={`venta-${venta.id}-cuerpo`}>
          {/* Carlos Juca (18/11): dejó la reserva, pagó el resto y se le cargó OTRA venta con la reserva adentro. El camino es éste. */}
          {suelta && (
            <div className="aviso-cuotas" role="status" data-aviso="reserva-suelta">
              <span className="t-strong">Es sólo la reserva: todavía no entró al programa</span>
              <span className="t-sm t-muted">
                Pagó {M(suelta.pagado, 2)} de reserva. Cuando pague lo que falta, <strong>no cargues otra venta</strong>: completá ésta y pasa a ser
                la venta del programa entero, con la reserva adentro.
              </span>
              {onCompletar && puedeEditar(acceso, "ventas") && (
                <Button sm variante="primary" style={{ alignSelf: "flex-start" }} onClick={onCompletar}>Completar la reserva · pagó lo que faltaba</Button>
              )}
            </div>
          )}
          {baja && (
            <p className="t-sm t-muted" role="note" style={{ margin: 0 }}>
              Pasó a {baja.programa} por falta de pago el {fechaLarga(`${baja.dia}T15:00:00.000Z`)}: era {baja.desdePrograma} de {M(baja.precioAnterior)} y
              quedó en lo que pagó. Sigue hasta el {fechaLarga(`${baja.fin}T15:00:00.000Z`)} (el inicio no cambió).{baja.motivo ? ` Motivo: ${baja.motivo}` : ""}
            </p>
          )}
          <div>
            <div className="row t-sm" style={{ marginBottom: 6 }}>
              <span className="t-subtle">Cobrado</span>
              <span className="spacer t-num t-strong">{M(saldo.cobrado)} de {M(saldo.total)}</span>
            </div>
            <Bar valor={saldo.total > 0 ? (saldo.cobrado / saldo.total) * 100 : 0} tono={saldo.saldo <= 0.01 ? "success" : "accent"} />
          </div>

          <div className="stack-2">
            {filas.map(({ c, pagos, pagado, resta, vencida }) => (
              <div key={c.id} className="cuota-fila">
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <span className="t-strong">{c.esReserva ? "Reserva" : `Cuota ${c.numero}`}</span>
                  {c.vence && <span className="t-sm t-subtle">vence {fechaLarga(c.vence)}</span>}
                  {/* La heredó otro closer: sus cobros comisionan para él. */}
                  {c.closerId && c.closerId !== venta.closerId && (
                    <span className="t-sm t-subtle" title="Esta cuota la heredó otro closer: lo que se cobre comisiona para él.">
                      · comisiona {e.equipo.find((x) => x.id === c.closerId)?.nombre ?? "otro closer"}
                    </span>
                  )}
                  <span className="spacer t-num t-strong">{M(c.monto, 2)}</span>
                  {c.estado === "cancelada"
                    ? <Badge variante="neutral">{esIncobrable(c) ? "Incobrable" : "Cancelada"}</Badge>
                    : vencida
                      ? <Badge variante="danger"><AlertTriangle size={13} />Vencida</Badge>
                      : resta <= 0.01
                        ? <Badge variante="success"><Check size={13} />Cobrada</Badge>
                        : pagado > 0
                          ? <Badge variante="accent">Faltan {M(resta, 2)}</Badge>
                          : <Badge variante="neutral">Pendiente</Badge>}
                </div>
                {pagos.length > 0 && (
                  <div className="cobro-subitems">
                    {pagos.map((p) => (
                      <div key={p.id} className="row t-sm" style={{ gap: 8, flexWrap: "wrap" }}>
                        <Receipt size={13} className="t-subtle" />
                        <span className="t-muted">{e.procesadores.find((x) => x.id === p.procesadorId)?.nombre ?? "Sin cuenta"}</span>
                        <span className="t-subtle">{fechaLarga(p.fecha)}</span>
                        {p.caracteristica && <Badge variante="neutral">{p.caracteristica}</Badge>}
                        {/* Control cruzado: el director o finanzas chequean el comprobante (un clic abre la ventana). */}
                        <ChequeoDeCobro pago={p} />
                        {p.pagador && <span className="t-subtle" title="Nombre de quien transfirió">de {p.pagador}</span>}
                        {/* dLocal: lo que pagó en su moneda y el cambio, o que falta (Aldana, 13/11). */}
                        <MonedaLocalDeCobro pago={p} />
                        {p.tipoCambio && !pideMonedaLocal(e.procesadores.find((x) => x.id === p.procesadorId)) && (
                          <span
                            className="t-subtle t-num"
                            title={p.tipoCambioBlue ? `Propuesto: ${money(p.tipoCambioBlue, "ARS", 2)}${p.tipoCambioFuente ? ` (${p.tipoCambioFuente})` : ""}` : "Tipo de cambio ARS"}
                          >
                            cambio {money(p.tipoCambio, "ARS", 2)}
                            {p.tipoCambioBlue && p.tipoCambioBlue !== p.tipoCambio ? ` · a mano (propuesto ${money(p.tipoCambioBlue, "ARS", 2)})` : ""}
                          </span>
                        )}
                        {p.cvu && <span className="t-subtle t-num" title="CBU/CVU desde el que transfirió">CBU/CVU …{p.cvu.slice(-6)}</span>}
                        {p.comprobanteLink && !p.comprobante && (
                          /^https?:\/\//.test(p.comprobanteLink)
                            ? <a className="link t-sm" href={p.comprobanteLink} target="_blank" rel="noreferrer"><Paperclip size={12} /> comprobante</a>
                            : <span className="t-subtle" title="Comprobante (de la planilla)"><Paperclip size={12} /> {p.comprobanteLink}</span>
                        )}
                        {p.movimientoId && (
                          <span className="t-subtle" title="Conciliado con el pago de la pasarela" style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--success)" }}>
                            <Link2 size={12} />conciliado
                          </span>
                        )}
                        {p.comprobante && (
                          <button type="button" className="link t-sm" onClick={() => {
                            verComprobante(p.comprobante!).catch((err) => toast(err instanceof Error ? err.message : "No se pudo abrir.", "err"));
                          }}>
                            <Paperclip size={12} /> comprobante
                          </button>
                        )}
                        {estaPorAcreditar(p, retencion) && (
                          <span className="t-subtle" title="Esta cuenta retiene lo cobrado unos días: hasta que se acredita no cuenta en la caja ni en las comisiones.">
                            se acredita el {fechaLarga(fechaDeAcreditacion(p, retencion))}
                          </span>
                        )}
                        <span className="spacer t-num">{M(p.monto, 2)}</span>
                        {activa && puedeCobros && onEditarPago && (() => {
                          const candado = candadoDeCobro(p, acceso);
                          return candado.bloqueado
                            ? <span className="t-subtle" title={`No se puede corregir: ${candado.motivo}`} style={{ display: "inline-flex" }}><Lock size={13} /></span>
                            : <Button sm variante="ghost" icono={<Pencil size={13} />} onClick={() => onEditarPago(p)}>Corregir</Button>;
                        })()}
                      </div>
                    ))}
                  </div>
                )}
                {activa && c.estado !== "cancelada" && resta > 0.01 && (
                  <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                    <Button sm variante="secondary" style={{ alignSelf: "flex-start", marginTop: 6 }} onClick={() => onPagar(c)}>
                      Registrar pago de {M(resta, 2)}
                    </Button>
                    {puedeCuotas && <AccionesDeCuota cuota={c} />}
                  </div>
                )}
                {/* Una incobrable dice por qué y se puede volver a cobrar. */}
                {activa && puedeCuotas && esIncobrable(c) && <AccionesDeCuota cuota={c} />}
              </div>
            ))}
            {/* El cliente cambió cómo paga (de 2 a 3 cuotas): lo que falta se vuelve a repartir (Aldana, 28/10). */}
            {activa && puedeCuotas && <CambiarPlan ventaId={venta.id} />}
          </div>

          {/* Cancelar no saca lo cobrado: si la venta estaba mal cargada, esa plata sigue sumando (Aldana, 24/10). */}
          {!activa && saldo.cobrado > 0.01 && (
            <p className="t-sm t-muted" role="note">
              Está {venta.estado === "reembolsada" ? "reembolsada" : "cancelada"} pero conserva {M(saldo.cobrado, 2)} cobrados, que siguen sumando
              como plata cobrada{comisionaLoCobrado(venta) ? " y comisionando: sólo lo descuenta una devolución cargada" : ""}.{puedeBaja && onEliminar ? " Si la cargaron de más, eliminala." : " Si la cargaron de más, pedile a Finanzas que la elimine."}
            </p>
          )}

          {venta.notas && <p className="t-sm t-muted" style={{ whiteSpace: "pre-wrap" }}>{venta.notas}</p>}

          <DevolucionesDeVenta e={e} venta={venta} />

          {activa && <ContratoCard venta={venta} sesionId={venta.sesionId} />}

          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            {!puedeBaja ? null : activa ? (
              <>
                <Button sm variante="ghost" onClick={() => onEstado("reembolsada")}>Marcar reembolsada</Button>
                <Button sm variante="ghost" onClick={() => onEstado("cancelada")}>Cancelar venta</Button>
              </>
            ) : (
              <Button sm variante="ghost" onClick={() => onEstado("activa")}>Reactivar venta</Button>
            )}
            {puedeBaja && onEliminar && (
              <Button sm variante="ghost" icono={<Trash2 size={13} />} onClick={onEliminar} style={{ color: "var(--danger)" }}>Eliminar venta</Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
