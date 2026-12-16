"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Check, MessageSquareText } from "lucide-react";
import { Badge, Select } from "@/components/ui/ui";
import { Telefono } from "@/components/ui/Telefono";
import { NotasDeCobro, ultimaNotaCobro } from "@/components/finanzas/NotasDeCobro";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { acciones } from "@/lib/store";
import { fecha, money } from "@/lib/format";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { atrasoDeCuota } from "@/lib/tolerancia-de-pago";
import { haceCuanto } from "@/lib/hace-cuanto";
import {
  cuotasQuePagaronVencidas, ESTADOS_SEGUIMIENTO, textoDeMarca, textoDeSeguimiento, tonoDeSeguimiento, vencidasConSeguimiento, type FilaDeCobranza,
} from "@/lib/cobranza-seguimiento";
import type { EstadoApp, EstadoSeguimientoCobro, MiembroEquipo } from "@/lib/types";

/* ==================================================================
   «Cuotas vencidas» en Mi panel (Aldana, 28/10): los closers ven las cuotas
   atrasadas de sus clientes con el teléfono a mano y marcan cómo va el
   cobro (contactado, no responde, pido la baja por falta de pago). Finanzas
   lo ve en su tabla. Cuando el cliente paga, la cuota queda un día más como
   «Pagó» y después sale de la lista.
   ================================================================== */

const POR_DEFECTO = 8;
const OPCIONES = [{ valor: "", texto: "Sin marcar" }, ...ESTADOS_SEGUIMIENTO.map((x) => ({ valor: x.id as string, texto: x.texto }))];
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/* Sin `miembro` son las de todo el equipo (el panel del director). */
export function CuotasVencidas({ e, miembro, viendoOtro, ahora }: { e: EstadoApp; miembro: MiembroEquipo | null; viendoOtro: boolean; ahora: number }) {
  const { acceso } = useAcceso();
  const abrirFicha = useAbrirFicha();
  const [todas, setTodas] = useState(false);
  const vencidas = useMemo(() => vencidasConSeguimiento(e, miembro?.id ?? null, ahora), [e, miembro, ahora]);
  const pagaron = useMemo(() => cuotasQuePagaronVencidas(e, miembro?.id ?? null, ahora), [e, miembro, ahora]);
  if (vencidas.length === 0 && pagaron.length === 0) return null;

  const puede = !viendoOtro && puedeEditar(acceso, "cuotas");
  const debe = vencidas.reduce((a, f) => a + f.vencida.saldo, 0);
  const sinMarcar = vencidas.filter((f) => !f.cuota.seguimientoCobro).length;
  const visibles = todas ? vencidas : vencidas.slice(0, POR_DEFECTO);
  const productoDe = (id?: string) => e.productos.find((x) => x.id === id)?.nombre ?? "Venta";

  return (
    <section className="mp-card mp-cobranza" aria-label="Cuotas vencidas">
      <div className="mp-cap-fila">
        <span className="mp-cap"><AlertTriangle size={14} aria-hidden /> Cuotas vencidas</span>
        <span className="mp-cuenta">{vencidas.length}</span>
      </div>
      <span className="mp-nota" style={{ marginTop: 2 }}>
        {vencidas.length > 0
          ? `${!miembro ? "Les deben a los closers" : viendoOtro ? "Deben" : "Te deben"} ${money(debe, "USD", 0)}${sinMarcar > 0 ? ` · ${sinMarcar} sin marcar cómo va el cobro` : " · todas con seguimiento"}. `
          : ""}
        Marcá cómo va cada una: lo ve Finanzas. Hay 30 días de tolerancia: te avisamos al vencer, a los 10 y a los 20 días, y a los 30 se le da de baja solo.
      </span>

      <ul className="mp-cobranza__lista">
        {pagaron.map((f) => (
          <li key={`p|${f.cuota.id}`} className="mp-cobranza__fila mp-cobranza__fila--pago">
            <div className="mp-cobranza__quien">
              <Check size={15} aria-hidden style={{ color: "var(--success)" }} />
              <button type="button" className="link t-strong" onClick={() => abrirFicha(f.venta.id, "ventas", { venta: f.venta.id })}>{f.venta.contactoNombre}</button>
              <Badge variante="success">Pagó</Badge>
              <span className="t-sm t-subtle">
                {f.cuota.esReserva ? "Reserva" : `Cuota ${f.cuota.numero}`} · {productoDe(f.venta.productoId)} · el {diaMes(diaDeNegocio(f.cobradoEn))}, con {f.diasTarde} {f.diasTarde === 1 ? "día" : "días"} de atraso
              </span>
              {f.cuota.seguimientoCobro && <span className="t-sm t-subtle">· antes: {textoDeSeguimiento(f.cuota.seguimientoCobro.estado).toLowerCase()}</span>}
            </div>
          </li>
        ))}
        {visibles.map((f) => <FilaVencida key={f.cuota.id} f={f} puede={puede} producto={productoDe(f.venta.productoId)} ahora={ahora} />)}
      </ul>
      {vencidas.length > POR_DEFECTO && (
        <button type="button" className="link t-sm" onClick={() => setTodas((x) => !x)}>
          {todas ? "Ver menos" : `Ver las ${vencidas.length} cuotas vencidas`}
        </button>
      )}
    </section>
  );
}

function FilaVencida({ f, puede, producto, ahora }: { f: FilaDeCobranza; puede: boolean; producto: string; ahora: number }) {
  const abrirFicha = useAbrirFicha();
  const seg = f.cuota.seguimientoCobro;
  const v = f.vencida;
  const [notas, setNotas] = useState(false);
  const nNotas = f.cuota.notasCobro?.length ?? 0;
  const ultima = ultimaNotaCobro(f.cuota);
  /* Los 30 días de tolerancia (lib/tolerancia-de-pago.ts; Liliana, 16/12): el casillero dice cuánto lleva y cuándo se da de baja. */
  const atraso = atrasoDeCuota(f.cuota.vence!, diaDeNegocio(new Date(ahora).toISOString()));
  return (
    <li className={`mp-cobranza__fila${atraso.tono === "danger" ? " mp-cobranza__fila--roja" : ""}`}>
      <div className="mp-cobranza__quien">
        <button type="button" className="link t-strong" onClick={() => abrirFicha(f.venta.id, "ventas", { venta: f.venta.id })}>{f.venta.contactoNombre}</button>
        <span className="t-sm t-subtle">{f.cuota.esReserva ? "Reserva" : `Cuota ${f.cuota.numero}`} · {producto} · vencía el {fecha(f.cuota.vence!)}</span>
        <span title={atraso.detalle}><Badge variante={atraso.tono}>{atraso.texto}</Badge></span>
        <span className="mp-cobranza__monto t-num t-strong">{money(v.saldo, "USD", 0)}</span>
      </div>
      <div className="mp-cobranza__acciones">
        <Telefono valor={f.telefono} pais={f.pais} vacio="Sin teléfono cargado" />
        {/* La bitácora del cobro (Aldana, 15/12): la misma que ve Finanzas. */}
        <button type="button" className="link t-sm mp-cobranza__notas" onClick={() => setNotas(true)}
          title={ultima ? `Última: ${ultima.texto}` : undefined}>
          <MessageSquareText size={14} aria-hidden /> {nNotas ? `Notas · ${nNotas}` : "Anotar"}
        </button>
        {puede ? (
          <>
            <div className="mp-cobranza__estado">
              <Select
                aria-label={`Cómo va el cobro de ${f.venta.contactoNombre}`}
                value={seg?.estado ?? ""} opciones={OPCIONES}
                onChange={(ev) => acciones.seguirCobro(f.cuota.id, (ev.target.value || null) as EstadoSeguimientoCobro | null, seg?.nota)}
              />
            </div>
            {seg && (
              <input
                key={`${f.cuota.id}|${seg.en}`} className="mp-cobranza__nota" defaultValue={seg.nota ?? ""} maxLength={160}
                placeholder="Nota (opcional): qué dijo, cuándo paga… Con @nombre le avisás" aria-label="Nota sobre el cobro"
                title="Con @ y el nombre (@Liliana, @Aldana) le llega un aviso a esa persona"
                onBlur={(ev) => { if (ev.target.value.trim() !== (seg.nota ?? "")) acciones.seguirCobro(f.cuota.id, seg.estado, ev.target.value); }}
              />
            )}
          </>
        ) : seg ? <Badge variante={tonoDeSeguimiento(seg.estado) === "danger" ? "danger" : tonoDeSeguimiento(seg.estado) === "warning" ? "warning" : "info"}>{textoDeMarca(seg)}</Badge> : <span className="t-sm t-subtle">Sin marcar</span>}
      </div>
      {seg && (
        <span className="t-sm t-subtle mp-cobranza__marca">
          {seg.automatica ? "La app pidió la baja" : `Marcado por ${seg.por}`} {haceCuanto(Math.max(0, ahora - Date.parse(seg.en)) / 3_600_000)}{seg.automatica ? " por 30 días sin pagar" : ""}{seg.nota && !puede ? ` · ${seg.nota}` : ""}
          {/* La base le avisa a Customer Success apenas se marca (supabase/baja-por-falta-de-pago.sql): que el closer sepa que llegó. */}
          {seg.estado === "baja" && (seg.automatica ? " · le sacamos los accesos y avisamos a Servicio, Finanzas y Dirección" : " · le avisamos a Servicio para el outboarding")}
        </span>
      )}
      {notas && (
        <NotasDeCobro cuotaId={f.cuota.id} puede={puede} onCerrar={() => setNotas(false)}
          titulo={`Notas · ${f.venta.contactoNombre}`} sub={`${f.cuota.esReserva ? "Reserva" : `Cuota ${f.cuota.numero}`} · ${producto}`} />
      )}
    </li>
  );
}
