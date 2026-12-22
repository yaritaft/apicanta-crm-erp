"use client";

import { enlaceWhatsapp } from "@/lib/contacto-telefono";
import { PasosDeConciliacion } from "@/components/cierre/Avisos";
import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp, ArrowRightLeft, BellRing, Check, EyeOff, Link2, Plus, RefreshCw, Search, Sparkles, Undo2, Upload,
} from "lucide-react";
import { CabeceraVista } from "@/components/finanzas/vistas/CabeceraVista";
import {
  Badge, Button, Card, Chip, Empty, Field, Input, Select, StatCard, Textarea,
} from "@/components/ui/ui";
import { ModalForm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { AsistenteVenta } from "@/components/ventas/AsistenteVenta";
import { acciones, useEstado } from "@/lib/store";
import { nube } from "@/lib/supabase";
import { fechaLarga, money, pct } from "@/lib/format";
import {
  billeteraDe, esAutomatica, medioDeMovimiento, normalizar, pagosYaCargados, propuestas, quienPago, restoDeMovimiento, resumenConciliacion, saldoDeCuota,
  sugerenciasPara, tasaEstimada, vinculosSeguros,
  type QuienPago, type Sugerencia,
} from "@/lib/conciliacion";
import { COBRAN_COMISION, feeDesconocido } from "@/lib/completar-cobros";
import { CopiarLink } from "@/components/ui/Filtros";
import { useBusquedaURL, useParamsURL } from "@/lib/useParamsURL";
import { diaDeNegocio, enRangoDeDias, type RangoDeDias } from "@/lib/dia-negocio";
import { nombrePeriodo } from "@/lib/periodos";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { ComoFuncionaConciliacion } from "@/components/finanzas/ComoFuncionaConciliacion";
import { importarCSV, PASARELAS, nombrePasarela } from "@/lib/pasarelas";
import { ReembolsosPasarelas } from "@/components/devoluciones/ReembolsosPasarelas";
import { DialogoVolverAPagar } from "@/components/devoluciones/VolverAPagar";
import { pagoDeNuevoDe } from "@/lib/vuelve-a-pagar";
import { MotivoDeDescarte } from "@/components/finanzas/MotivoDeDescarte";
import { PedirVentaACloser } from "@/components/finanzas/PedirVentaACloser";
import { esperaDe, haceCuanto, nivelDePedido, pedidosPorCloser, tienePedidoAbierto } from "@/lib/pedidos-de-venta";
import { FormTraspaso } from "@/components/finanzas/PasesEntreCuentas";
import { paseDelCobro, rutaDe } from "@/lib/traspasos";
import { MOTIVOS_DE_COBRO, faltaElMotivo } from "@/lib/motivos";
import type { ReembolsoCrudo } from "@/lib/reembolsos";
import type { EstadoMovimiento2, Movimiento, ProveedorPasarela } from "@/lib/types";

/* ==================================================================
   Bandeja de conciliación.

   Todo lo que cobró una pasarela entra acá sin dueño. Conciliar es
   decirle a qué cuota pertenece: recién entonces se convierte en un
   pago y mueve el cash collected. Apicanta propone, la persona firma.
   ================================================================== */

/* Lo que se está mirando vive en la URL: se puede guardar o mandar el link
   con la bandeja ya filtrada.
   - estado: pendiente (por defecto), conciliado o ignorado
   - medio: la pasarela (stripe, whop, trust…)
   - mes: aaaa-mm, o «todos»; vacío es el mes en curso (lo de otros meses se resuelve en su mes)
   - q: nombre, correo, teléfono, monto o referencia */
/* Importar sin saber qué hay ya en la base es lo que hizo entrar todo como nuevo (Aldana, 16/12): mejor no importar y decirlo. */
const SIN_DATOS_PARA_IMPORTAR = "No se pudo leer lo que ya está guardado, así que no se importó nada. Recargá la página y probá de nuevo.";
const VISTA_CONCILIACION = { estado: "pendiente", medio: "todas", mes: "" };
const ESTADOS_MOV: EstadoMovimiento2[] = ["pendiente", "conciliado", "ignorado"];

export function ConciliacionVista({ embebido = false, rangoFijo }: {
  embebido?: boolean;
  /* Adentro de un paso: sólo los cobros de esos días (el mes del paso). */
  rangoFijo?: RangoDeDias;
}) {
  const e = useEstado();
  const toast = useToast();
  const mon = e.ajustes.monedaBase;
  const M = (n: number, d = 0) => money(n, mon, d);

  const [vista, setVista] = useParamsURL(VISTA_CONCILIACION);
  const filtro: EstadoMovimiento2 = ESTADOS_MOV.includes(vista.estado as EstadoMovimiento2) ? (vista.estado as EstadoMovimiento2) : "pendiente";
  /* Una pasarela que no existe (un link escrito a mano) es "todas": si no,
     la bandeja quedaba vacía sin ningún chip prendido que lo explique. */
  const pasarela: ProveedorPasarela | "todas" = PASARELAS.some((p) => p.id === vista.medio) ? (vista.medio as ProveedorPasarela) : "todas";
  const setFiltro = (f: EstadoMovimiento2) => setVista({ estado: f });
  const setPasarela = (p: ProveedorPasarela | "todas") => setVista({ medio: p });
  const [abierto, setAbierto] = useState<string | null>(null);
  const [importar, setImportar] = useState(false);
  const [nuevaVenta, setNuevaVenta] = useState<Movimiento | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [busca, setBusca] = useBusquedaURL("q");

  /* El mes que se mira (Aldana, 17/10: «muchos de septiembre que no tienen nada que ver con octubre»): el del paso cuando se abre
     adentro de uno; si no, el que se elige, que arranca en el mes en curso. Lo de otros meses se ve eligiéndolo. */
  const mesActual = diaDeNegocio(new Date().toISOString()).slice(0, 7);
  const mesElegido = rangoFijo ? "" : /^\d{4}-\d{2}$/.test(vista.mes) || vista.mes === "todos" ? vista.mes : mesActual;
  const rango: RangoDeDias | null = rangoFijo ?? (mesElegido === "todos" ? null : { desde: `${mesElegido}-01`, hasta: `${mesElegido}-31` });
  const delRango = useMemo(() => (rango ? e.movimientos.filter((m) => enRangoDeDias(m.fecha, rango)) : e.movimientos), [e.movimientos, rango?.desde, rango?.hasta]); // eslint-disable-line react-hooks/exhaustive-deps
  const pendientesDelRango = useMemo(() => delRango.filter((m) => m.estado === "pendiente"), [delRango]);
  /* Por mes: cuántos hay sin conciliar, para elegir adónde ir y para avisar cuánto queda afuera de la vista. */
  const porMes = useMemo(() => {
    const r = new Map<string, number>();
    for (const m of e.movimientos) { const k = diaDeNegocio(m.fecha).slice(0, 7); r.set(k, (r.get(k) ?? 0) + (m.estado === "pendiente" ? 1 : 0)); }
    r.set(mesActual, r.get(mesActual) ?? 0);
    return [...r.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [e.movimientos, mesActual]);
  const pendientesAfuera = rango ? porMes.reduce((a, [, n]) => a + n, 0) - pendientesDelRango.length : 0;

  /* Recorre los cobros pendientes del período contra todas las cuotas: se calcula
     cuando cambian los datos, no a cada clic (abrir un cobro, filtrar). */
  const resumen = useMemo(() => resumenConciliacion(e, delRango), [e, delRango]);

  /* Cuánta plata y cuántos cobros hay en cada estado: el resumen de arriba. */
  const porEstado = useMemo(() => {
    const r: Record<EstadoMovimiento2, { n: number; monto: number }> = {
      pendiente: { n: 0, monto: 0 }, conciliado: { n: 0, monto: 0 }, ignorado: { n: 0, monto: 0 },
    };
    for (const m of delRango) { r[m.estado].n += 1; r[m.estado].monto += m.monto; }
    return r;
  }, [delRango]);
  const cobros = (n: number) => `${n} ${n === 1 ? "cobro" : "cobros"}`;
  /* Los que se dejaron sin venta y nadie dijo por qué: ningún cobro se deja de lado sin motivo. */
  const sinMotivoN = useMemo(() => delRango.filter(faltaElMotivo).length, [delRango]);
  /* Lo que cada closer le debe a Finanzas: cobros a los que se les pidió la venta y siguen pendientes (de cualquier mes). */
  const debenLosClosers = useMemo(() => pedidosPorCloser(e), [e.movimientos]); // eslint-disable-line react-hooks/exhaustive-deps
  const pedidosN = debenLosClosers.reduce((a, x) => a + x.n, 0);

  /* Buscar por quién pagó (nombre, correo, teléfono), cómo, la referencia o
     el monto: con cientos de cobros de Whop y Stripe, la lista sola no alcanza. */
  const filas = useMemo(() => {
    const q = normalizar(busca);
    const monto = Number(busca.replace(/[^\d.,]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));
    return delRango
      .filter((m) => m.estado === filtro && (pasarela === "todas" || m.proveedor === pasarela))
      .filter((m) => {
        if (!q) return true;
        if (Number.isFinite(monto) && monto > 0 && Math.abs(m.monto - monto) < 0.5) return true;
        const quien = quienPago(e, m);
        return normalizar([quien.nombre, quien.email, quien.telefono, m.metodo, m.referencia, m.descripcion].filter(Boolean).join(" ")).includes(q);
      })
      .sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha));
  }, [e, delRango, filtro, pasarela, busca]);

  /* Los medios que tienen algo en la pestaña elegida, con cuántos: filtrar
     por uno que está vacío no sirve de nada. */
  const medios = useMemo(() => {
    const cuenta = new Map<ProveedorPasarela, { nombre: string; n: number }>();
    for (const m of delRango) {
      if (m.estado !== filtro) continue;
      const ya = cuenta.get(m.proveedor);
      if (ya) ya.n++;
      else cuenta.set(m.proveedor, { nombre: medioDeMovimiento(e, m), n: 1 });
    }
    return [...cuenta.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [e, delRango, filtro]);

  function atarLosYaCargados() {
    const n = acciones.vincularConPagos(vinculosSeguros(e, pendientesDelRango).map((v) => ({ movimientoId: v.movimiento.id, pagoId: v.pago.id })));
    toast(n === 0 ? "No había cobros para atar." : `${n === 1 ? "Se ató un cobro" : `Se ataron ${n} cobros`} a su pago: tienen la comisión real y no se sumó plata.`);
  }

  function conciliarTodosLosSeguros() {
    const autos = propuestas(e, pendientesDelRango).filter((p) => p.automatica);
    let hechos = 0;
    for (const p of autos) {
      const s = p.sugerencias[0];
      if (acciones.conciliar(p.movimiento.id, [{ cuotaId: s.cuotaId, monto: restoDeMovimiento(e, p.movimiento) }])) hechos++;
    }
    toast(hechos === 0 ? "No había cobros con calce seguro." : `Se conciliaron ${hechos} cobros.`);
  }

  async function sincronizar() {
    setSincronizando(true);
    try {
      /* La ruta devuelve datos de clientes: va con la sesión de quien pide. */
      const sesion = nube ? (await nube.auth.getSession()).data.session : null;
      const r = await fetch("/api/pasarelas/sync", {
        headers: sesion ? { Authorization: `Bearer ${sesion.access_token}` } : {},
      });
      const data = (await r.json()) as {
        movimientos?: Parameters<typeof acciones.importarMovimientos>[0];
        conectadas?: ProveedorPasarela[];
        errores?: { proveedor: string; mensaje: string }[];
        /* Lo que no es un error pero conviene saber: una pasarela que no trajo cobros nuevos (Whop, 14 al 19/11). */
        diagnosticos?: { proveedor: string; mensaje: string }[];
        mercury?: { enProceso: number; internos: number; anulados: string[] };
        /* Lo que las pasarelas dicen que devolvieron: se ata a la devolución cargada o queda para confirmar. */
        reembolsos?: ReembolsoCrudo[];
        reembolsosGuardados?: boolean;
        error?: string;
      };
      if (!r.ok) throw new Error(data.error ?? "No se pudo sincronizar.");
      if (data.errores?.length) {
        toast(`${nombrePasarela(data.errores[0].proveedor as ProveedorPasarela)}: ${data.errores[0].mensaje}`, "err");
      }
      if (data.diagnosticos?.length) {
        /* Largo y con cifras: dura más y se puede copiar para pasarlo tal cual. */
        const texto = `${nombrePasarela(data.diagnosticos[0].proveedor as ProveedorPasarela)}: ${data.diagnosticos[0].mensaje}`;
        toast(texto, "info", { texto: "Copiar", onClick: () => { void navigator.clipboard?.writeText(texto); } });
      }
      if (!data.conectadas?.length) {
        toast("Todavía no hay pasarelas conectadas: faltan las claves. Mientras tanto, importá el CSV.", "err");
        return;
      }
      /* El procesador es cosa de Apicanta, no de la pasarela: se ata acá. */
      const conMedio = (data.movimientos ?? []).map((m) => ({
        ...m, procesadorId: e.procesadores.find((p) => p.proveedor === m.proveedor)?.id,
      }));
      if (!(await acciones.prepararImportacion())) throw new Error(SIN_DATOS_PARA_IMPORTAR);
      const { nuevos, repetidos, completados } = acciones.importarMovimientos(conMedio, "api");
      /* Mercury: lo que el banco anuló y ya estaba en la bandeja se descarta; lo
         pending y lo interno (tarjeta, subcuentas) se deja afuera y se avisa. */
      const anulados = acciones.descartarAnuladosMercury(data.mercury?.anulados ?? []);
      const enProceso = data.mercury?.enProceso ?? 0;
      const reem = data.reembolsos?.length && !data.reembolsosGuardados ? acciones.importarReembolsos(data.reembolsos) : null;
      const completos = [
        reem && (reem.atadas.length || reem.nuevas.length)
          ? ` Reembolsos: ${reem.atadas.length ? `${reem.atadas.length} atados a una devolución ya cargada` : ""}${reem.atadas.length && reem.nuevas.length ? " y " : ""}${reem.nuevas.length ? `${reem.nuevas.length} para confirmar` : ""} (Finanzas → Devoluciones).`
          : "",
        completados > 0 ? ` Se completaron ${completados === 1 ? "los datos de un cobro" : `los datos de ${completados} cobros`} que ya estaban.` : "",
        anulados > 0 ? ` ${anulados === 1 ? "Un cobro de Mercury que el banco anuló se descartó" : `${anulados} cobros de Mercury que el banco anuló se descartaron`}.` : "",
        enProceso > 0 ? ` ${enProceso === 1 ? "Un movimiento de Mercury sigue" : `${enProceso} movimientos de Mercury siguen`} pending: entra${enProceso === 1 ? "" : "n"} cuando se asiente${enProceso === 1 ? "" : "n"}.` : "",
      ].join("");
      toast(nuevos === 0
        ? `Sin cobros nuevos (${repetidos} ya estaban).${completos}`
        : `Entraron ${nuevos} cobros de ${data.conectadas.map(nombrePasarela).join(", ")}.${completos}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo sincronizar.", "err");
    } finally {
      setSincronizando(false);
    }
  }

  return (
    <div className="stack-5">
      <CabeceraVista embebido={embebido}
        titulo="Conciliación"
        acciones={
          <>
            <CopiarLink variante="ghost" />
            <Button sm variante="ghost" icono={<Upload size={15} />} onClick={() => setImportar(true)}>Importar</Button>
            <Button variante="secondary" icono={<RefreshCw size={16} />} cargando={sincronizando} onClick={sincronizar}>
              Sincronizar
            </Button>
          </>
        }
      />

      {/* Las tres tarjetas son también el filtro de la bandeja de abajo: un solo lugar para las dos cosas. */}
      <div className="grid-3">
        <StatCard
          etiqueta="Sin conciliar" valor={M(porEstado.pendiente.monto)} activo={filtro === "pendiente"}
          contexto={`${cobros(porEstado.pendiente.n)} · todavía no cuentan`}
          onClick={() => setFiltro("pendiente")}
          info={{
            ayuda: "Plata que entró a una pasarela y todavía no se asignó a ninguna cuota. Se ve acá, pero no cuenta como Cash Collected ni genera comisión.",
            formula: "Suma del monto bruto de los cobros en estado Pendiente",
            href: "/conciliacion?estado=pendiente",
          }}
        />
        <StatCard
          etiqueta="Conciliados" valor={M(porEstado.conciliado.monto)} activo={filtro === "conciliado"}
          contexto={`${cobros(porEstado.conciliado.n)} · ya cuentan`}
          onClick={() => setFiltro("conciliado")}
          info={{
            ayuda: "Cobros que ya se asignaron a su cuota. Son pagos: cuentan como Cash Collected, con la comisión real de la pasarela.",
            formula: "Suma del monto bruto de los cobros en estado Conciliado",
          }}
        />
        <StatCard
          etiqueta="Sin venta" valor={M(porEstado.ignorado.monto)} activo={filtro === "ignorado"}
          contexto={`${cobros(porEstado.ignorado.n)} · no cuentan${sinMotivoN ? ` · ${sinMotivoN} sin motivo` : ""}`}
          onClick={() => setFiltro("ignorado")}
          info={{
            ayuda: "Cobros que no corresponden a ninguna venta (se reembolsaron, el intento falló, están repetidos…). Cada uno dice por qué. No cuentan como cobrado.",
            formula: "Suma del monto bruto de los cobros que se dejaron sin venta",
          }}
        />
      </div>

      {/* Los pasos del mes para que ningún cobro se pase (cierre del mes). */}
      {!embebido && <PasosDeConciliacion e={e} />}

      {filtro === "ignorado" && sinMotivoN > 0 && (
        <div className="help-card">
          <EyeOff size={18} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="help-card__title">{sinMotivoN === 1 ? "Un cobro sin venta no dice por qué" : `${sinMotivoN} cobros sin venta no dicen por qué`}</div>
            <div className="help-card__text">Ningún cobro se deja de lado sin decir por qué. Abrí cada uno y agregá el motivo (se reembolsó, no se cobró, está repetido…).</div>
          </div>
        </div>
      )}

      {filtro === "pendiente" && debenLosClosers.length > 0 && (
        <div className="help-card">
          <BellRing size={18} style={debenLosClosers.some((x) => x.nivel === "urgente") ? { color: "var(--danger)" } : undefined} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="help-card__title">
              {pedidosN === 1 ? "Un cobro espera que un closer cargue la venta" : `${pedidosN} cobros esperan que un closer cargue la venta`}
            </div>
            <div className="help-card__text">
              {debenLosClosers.map((x, i) => (
                <span key={x.closerId} style={x.nivel === "urgente" ? { color: "var(--danger)" } : x.nivel === "atrasado" ? { color: "var(--warning)" } : undefined}>
                  {i > 0 ? " · " : ""}<strong>{e.equipo.find((m) => m.id === x.closerId)?.nombre ?? "Un closer"}</strong> {x.n} ({M(x.monto)}, {esperaDe(x)})
                </span>
              ))}
              . Les aparece en Pendientes de su panel; la etiqueta se pone amarilla al día y roja a los dos días sin cargarse.
            </div>
          </div>
        </div>
      )}

      {filtro === "pendiente" && resumen.vinculables > 0 && (
        <div className="help-card">
          <Link2 size={18} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="help-card__title">
              {resumen.vinculables === 1 ? "Un cobro ya está cargado" : `${resumen.vinculables} cobros ya están cargados`} como pago
            </div>
            <div className="help-card__text">
              Se cargaron a mano o vinieron de la planilla: misma cuenta, mismo monto y la misma semana. Imputarlos a una
              cuota contaría la plata dos veces; atarlos al pago no suma nada y le pone la comisión real de la pasarela.
            </div>
          </div>
          <Button variante="primary" icono={<Link2 size={16} />} onClick={atarLosYaCargados}>
            Atar {resumen.vinculables}
          </Button>
        </div>
      )}

      {filtro === "pendiente" && resumen.automaticos > 0 && (
        <div className="help-card">
          <Sparkles size={18} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="help-card__title">
              {resumen.automaticos} {resumen.automaticos === 1 ? "cobro coincide" : "cobros coinciden"} exacto con una cuota
            </div>
            <div className="help-card__text">
              Mismo monto, mismo cliente y una sola candidata. Podés conciliarlos de una y revisar después.
            </div>
          </div>
          <Button variante="primary" icono={<Check size={16} />} onClick={conciliarTodosLosSeguros}>
            Conciliar {resumen.automaticos}
          </Button>
        </div>
      )}

      <Card style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "var(--space-4)" }}>
          <div className="row-wrap fz-filtros">
            {!rangoFijo && (
              <div style={{ width: 200 }}>
                <Select
                  aria-label="Mes de los cobros" value={mesElegido}
                  onChange={(ev) => setVista({ mes: ev.target.value === mesActual ? "" : ev.target.value })}
                  opciones={[
                    ...porMes.map(([k, n]) => ({ valor: k, texto: `${nombrePeriodo(k)}${n ? ` · ${n} sin conciliar` : ""}` })),
                    { valor: "todos", texto: "Todos los meses" },
                  ]}
                />
              </div>
            )}
            <div className="fz-filtros__buscar">
              <Input
                icono={<Search size={15} />} value={busca} onChange={(ev) => setBusca(ev.target.value)}
                placeholder="Buscar por nombre, correo, teléfono, monto o referencia" aria-label="Buscar cobros"
              />
            </div>
            {!rangoFijo && pendientesAfuera > 0 && (
              <button type="button" className="fz-filtros__aviso" onClick={() => setVista({ mes: "todos" })}>
                <AlertTriangle size={14} aria-hidden />
                {pendientesAfuera === 1 ? "1 sin conciliar en otro mes" : `${pendientesAfuera} sin conciliar en otros meses`}
              </button>
            )}
          </div>
          {medios.length > 0 && (
            <div className="row-wrap" style={{ marginTop: "var(--space-3)" }} role="group" aria-label="Filtrar por medio de pago">
              <Chip activo={pasarela === "todas"} onClick={() => setPasarela("todas")}
                count={medios.reduce((a, [, x]) => a + x.n, 0)}>Todos</Chip>
              {medios.map(([id, x]) => (
                <Chip key={id} activo={pasarela === id} onClick={() => setPasarela(pasarela === id ? "todas" : id)} count={x.n}>
                  {x.nombre}
                </Chip>
              ))}
            </div>
          )}
        </div>

        {/* Con scroll adentro: los conciliados se juntan de a cientos y la
            bandeja no puede estirar la página para siempre. */}
        <div className="lista-scroll" style={{ padding: "0 var(--space-4) var(--space-4)", display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
          {filas.length === 0 ? (
            <Empty
              icono={<ArrowDownUp size={22} />}
              titulo={busca.trim() ? "Ningún cobro coincide con la búsqueda" : filtro === "pendiente" ? (pendientesAfuera > 0 && mesElegido && mesElegido !== "todos" ? `En ${nombrePeriodo(mesElegido).split(" ")[0].toLowerCase()} no queda nada sin conciliar` : "No queda nada sin conciliar") : "Nada por acá"}
              texto={filtro === "pendiente"
                ? "Cuando entre plata a una pasarela, el cobro aparece en esta bandeja hasta que se impute a una cuota."
                : "Los cobros que vayas conciliando o ignorando quedan guardados en esta pestaña."}
            />
          ) : (
            filas.map((m) => (
              <FilaMovimiento
                key={m.id} mov={m} M={M}
                abierto={abierto === m.id}
                onAbrir={() => setAbierto(abierto === m.id ? null : m.id)}
                onNuevaVenta={() => setNuevaVenta(m)}
              />
            ))
          )}
        </div>
      </Card>

      {/* Lo que las pasarelas dicen que devolvieron: se ata a la devolución cargada o se confirma. */}
      <ReembolsosPasarelas e={e} rango={rango} />

      <ComoFuncionaConciliacion />

      {importar && <ModalImportar onCerrar={() => setImportar(false)} />}

      {nuevaVenta && (
        <AsistenteVenta
          desdeMovimiento={nuevaVenta}
          onCerrar={() => setNuevaVenta(null)}
          onListo={(_, nombre) => { setNuevaVenta(null); toast(`Venta de ${nombre} cargada con el cobro ya conciliado.`); }}
        />
      )}
    </div>
  );
}

/* ---------- Una fila de la bandeja ---------- */

function FilaMovimiento({ mov, M, abierto, onAbrir, onNuevaVenta }: {
  mov: Movimiento; M: (n: number, d?: number) => string;
  abierto: boolean; onAbrir: () => void; onNuevaVenta: () => void;
}) {
  const e = useEstado();
  const toast = useToast();
  const [busqueda, setBusqueda] = useState("");
  /* Pidiendo el motivo: al dejarlo sin venta («nuevo») o al corregirlo («editar»). */
  const [motivando, setMotivando] = useState<"nuevo" | "editar" | null>(null);
  /* «Es un movimiento entre cuentas»: el formulario del pase, desde este cobro (o para corregir el que ya se cargó). */
  const [entreCuentas, setEntreCuentas] = useState<"nuevo" | "editar" | null>(null);
  /* «Pedir la venta a un closer»: la ventana para elegir de quién es. */
  const [pidiendo, setPidiendo] = useState(false);
  const pase = useMemo(() => paseDelCobro(e.traspasos, mov), [e.traspasos, mov]);
  const pedido = tienePedidoAbierto(mov) ? mov : undefined;
  const pedidoHoras = pedido?.pedidoEn ? Math.max(0, (Date.now() - Date.parse(pedido.pedidoEn)) / 3_600_000) : 0;
  const pedidoNivel = nivelDePedido(pedidoHoras);
  const pedidoCloser = pedido ? e.equipo.find((m) => m.id === pedido.pedidoACloserId)?.nombre ?? "un closer" : "";

  const sugerencias = useMemo(
    () => (mov.estado === "pendiente" ? sugerenciasPara(e, mov) : []),
    [e, mov],
  );
  const yaCargados = useMemo(() => pagosYaCargados(e, mov), [e, mov]);
  /* El pago de nuevo de algo que se devolvió para volver a pagarlo (lib/vuelve-a-pagar.ts): la venta figura saldada y el cobro no tenía
     dónde ir hasta que la cuota se vuelve a deber. */
  const deNuevo = useMemo(() => (mov.estado === "pendiente" ? pagoDeNuevoDe(e, mov) : undefined), [e, mov]);
  const [reabrir, setReabrir] = useState(false);
  const automatica = yaCargados.length === 0 && esAutomatica(sugerencias);

  const manuales = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (q.length < 2) return [];
    return e.cuotas
      .filter((c) => c.estado === "pendiente")
      .map((c) => ({ c, venta: e.ventas.find((v) => v.id === c.ventaId) }))
      .filter((x) => x.venta && x.venta.estado === "activa" && x.venta.contactoNombre.toLowerCase().includes(q))
      .slice(0, 6);
  }, [e, busqueda]);

  /* Si ya se imputó una parte (desde el alta de una venta), lo que queda. */
  const resto = restoDeMovimiento(e, mov);

  function conciliar(cuotaId: string, monto: number) {
    if (acciones.conciliar(mov.id, [{ cuotaId, monto }])) toast(pase && pase.estado !== "ignorado" ? "Cobro conciliado. Estaba como movimiento entre cuentas: lo saqué de ahí para no contar la plata dos veces." : "Cobro conciliado.");
    else toast("No se pudo conciliar ese cobro.", "err");
  }

  /* En la fila el nombre ya está: el badge dice a qué cuota fue a parar. */
  const cuota = mov.cuotaId ? e.cuotas.find((c) => c.id === mov.cuotaId) : undefined;
  const destino = cuota ? (cuota.esReserva ? "Reserva" : `Cuota ${cuota.numero}`) : "Conciliado";

  /* Quién pagó: lo que mandó la pasarela y, si no alcanza, lo que sabe Apicanta. */
  const quien = useMemo(() => quienPago(e, mov), [e, mov]);
  const abrirFicha = useAbrirFicha();
  const billetera = billeteraDe(mov);
  const nombre = quien.nombre ?? (billetera ? `Billetera ${billetera.slice(0, 6)}…${billetera.slice(-4)}` : "Sin nombre");
  const contacto = [quien.email, quien.telefono].filter(Boolean).join(" · ");
  const cobraComision = COBRAN_COMISION.has(mov.proveedor);
  const sinFee = feeDesconocido(mov);

  return (
    <div className="mov" data-abierto={abierto}>
      <button type="button" className="mov__head" onClick={onAbrir} aria-expanded={abierto}>
        <span className="mov__medio" title="Medio de pago">{medioDeMovimiento(e, mov)}</span>
        <span style={{ minWidth: 0 }}>
          <span className="mov__cliente truncate" style={{ display: "block" }}>{nombre}</span>
          <span className="mov__meta truncate" style={{ display: "block" }}>
            {fechaLarga(mov.fecha)}
            {mov.metodo && <span className="mov__metodo"> · {mov.metodo}</span>}
            {contacto ? ` · ${contacto}` : ""}
          </span>
        </span>
        <span className="spacer" />
        {mov.estado === "pendiente" && automatica && (
          <span title="El monto es el de una cuota de esa persona y no hay otra candidata: se puede conciliar de una."><Badge variante="success"><Sparkles size={13} />Coincide exacto</Badge></span>
        )}
        {pedido && (
          <span title={`Se le pidió a ${pedidoCloser} que cargue la venta ${haceCuanto(pedidoHoras)}${pedido.pedidoPor ? `, por ${pedido.pedidoPor}` : ""}. Le aparece en Pendientes de su panel.`}>
            <Badge variante={pedidoNivel === "urgente" ? "danger" : pedidoNivel === "atrasado" ? "warning" : "info"}>
              <BellRing size={13} />Pedido a {pedidoCloser.split(" ")[0]} · {haceCuanto(pedidoHoras)}
            </Badge>
          </span>
        )}
        {mov.estado === "pendiente" && yaCargados.length > 0 && (
          <span title="Alguien ya cargó este pago a mano o vino de la planilla: hay que atarlo a ese pago, no asignarlo de nuevo."><Badge variante="accent"><Link2 size={13} />Ya cargado</Badge></span>
        )}
        {mov.estado === "conciliado" && (
          <Badge variante="neutral"><Check size={13} />{destino}</Badge>
        )}
        {mov.estado === "ignorado" && (
          <span title={mov.motivo?.trim() || "Nadie escribió por qué se dejó sin venta."}>
            <Badge variante={faltaElMotivo(mov) ? "warning" : "neutral"}>{faltaElMotivo(mov) ? "Sin venta · falta el motivo" : pase ? "Sin venta · entre cuentas" : "Sin venta"}</Badge>
          </span>
        )}
        <span className="mov__monto">
          {M(mov.monto, 2)}
          {cobraComision && (
            <span className="mov__fee" data-pendiente={sinFee}>
              {mov.brutoOriginal ? `pagó ${mov.brutoOriginal}` : sinFee ? `comisión estimada ${pct(tasaEstimada(e, mov) * 100, 1)}` : `comisión ${pct((mov.fee / mov.monto) * 100, 1)}`}
            </span>
          )}
          {mov.estado === "pendiente" && resto < mov.monto - 0.009 && (
            <span className="t-sm t-subtle" style={{ display: "block", fontFamily: "var(--font-sans)", fontWeight: 400 }}>
              quedan {M(resto, 2)}
            </span>
          )}
        </span>
      </button>

      {abierto && (
        <div className="mov__body">
          <dl className="dl">
            <dt>Entró por</dt><dd>{medioDeMovimiento(e, mov)}{mov.metodo ? ` · ${mov.metodo}` : ""}</dd>
            <dt>Quién pagó</dt>
            <dd>
              {quien.nombre ?? (billetera ? "La billetera no dice de quién es: todavía no pagó nadie conocido desde ahí" : `${nombrePasarela(mov.proveedor)} no mandó el nombre`)}
              {!mov.clienteNombre && quien.nombre && quien.fuente && <span className="t-subtle"> · {FUENTE[quien.fuente]}</span>}
            </dd>
            {quien.email && (
              <><dt>Correo</dt><dd>{quien.email}{!mov.clienteEmail && <span className="t-subtle"> · de su ficha</span>}</dd></>
            )}
            {quien.telefono && (
              <>
                <dt>Teléfono</dt>
                <dd>
                  {quien.telefono}
                  {!mov.clienteTelefono && <span className="t-subtle"> · de su ficha</span>}
                  {enlaceWhatsapp(quien.telefono) && (
                    <> · <a href={enlaceWhatsapp(quien.telefono)!} target="_blank" rel="noreferrer">WhatsApp</a></>
                  )}
                </dd>
              </>
            )}
            {billetera && <><dt>Billetera</dt><dd className="t-num" style={{ wordBreak: "break-all" }}>{billetera}</dd></>}
            {mov.brutoOriginal ? (
              <>
                <dt>Pagó</dt><dd className="t-num">{mov.brutoOriginal} <span className="t-subtle">· {nombrePasarela(mov.proveedor)} no lo da en dólares</span></dd>
                <dt>Llegó</dt><dd className="t-num">{M(mov.neto, 2)}</dd>
                <dt>Comisión</dt>
                <dd>Al atarlo al pago que cargó el closer: ese pago menos lo que llegó.</dd>
              </>
            ) : (<>
            <dt>Bruto</dt><dd className="t-num">{M(mov.monto, 2)}</dd>
            <dt>Comisión</dt>
            <dd className="t-num">
              {sinFee
                ? `${nombrePasarela(mov.proveedor)} no la mandó todavía. Al conciliar se usa la de la cuenta (${pct(tasaEstimada(e, mov) * 100, 1)}); si la manda después, se corrige sola.`
                : <>{M(mov.fee, 2)} {mov.monto > 0 && <span className="t-subtle">({pct((mov.fee / mov.monto) * 100, 1)})</span>}</>}
            </dd>
            <dt>Neto</dt><dd className="t-num">{sinFee ? "Cuando llegue la comisión" : M(mov.neto, 2)}</dd>
            </>)}
            <dt>Referencia</dt><dd className="t-sm" style={{ wordBreak: "break-all" }}>{mov.referencia}{mov.descripcion && !billetera ? ` · ${mov.descripcion}` : ""}</dd>
          </dl>
          {quien.fichaId && (
            <div className="row-wrap">
              <Button sm variante="ghost" onClick={() => abrirFicha(quien.fichaId!)}>Abrir la ficha de {nombre}</Button>
            </div>
          )}

          {mov.estado === "pendiente" ? (
            <>
              {yaCargados.length > 0 && (
                <>
                  <div className="t-label">Ya está cargado como pago</div>
                  {yaCargados.slice(0, 3).map((x) => (
                    <div className="row-wrap" key={x.pago.id} style={{ gap: 8 }}>
                      <span className="t-sm t-strong">{x.venta?.contactoNombre ?? x.pago.pagador ?? "Sin venta"}</span>
                      <span className="t-sm t-subtle">
                        {x.cuota ? (x.cuota.esReserva ? "Reserva" : `Cuota ${x.cuota.numero}`) : ""} · {fechaLarga(x.pago.fecha)} · {x.motivos.join(", ")}
                      </span>
                      <span className="spacer t-sm t-num">{M(x.pago.monto, 2)}</span>
                      <Button sm variante="secondary" icono={<Link2 size={14} />}
                        onClick={() => { if (acciones.vincularConPagos([{ movimientoId: mov.id, pagoId: x.pago.id }])) toast(pase && pase.estado !== "ignorado" ? "Cobro atado a su pago. Estaba como movimiento entre cuentas: lo saqué de ahí para no contar la plata dos veces." : "Cobro atado a su pago."); }}>
                        Es este pago
                      </Button>
                    </div>
                  ))}
                  <p className="t-sm t-muted">Si no es ninguno, imputalo a una cuota como siempre.</p>
                </>
              )}
              {pedido && (
                <p className="t-sm" style={{ color: pedidoNivel === "urgente" ? "var(--danger)" : pedidoNivel === "atrasado" ? "var(--warning)" : undefined }}>
                  <strong>Le pediste la venta a {pedidoCloser}</strong> {haceCuanto(pedidoHoras)}{pedido.pedidoPor ? ` (${pedido.pedidoPor})` : ""}. Le aparece en Pendientes de su panel; cuando la cargue desde ahí, el cobro queda conciliado.
                </p>
              )}
              {pase && (
                <p className="t-sm" role="status">
                  <strong>La cuenta lo vio como plata que pasó entre cuentas tuyas:</strong> {rutaDe(e, pase)}{pase.contraparte ? ` (el banco dice «${pase.contraparte}»)` : ""}.
                  {" "}Si es así, tocá «Es un movimiento entre cuentas» y sale de esta bandeja; si es un cliente pagando, atalo a su cuota.
                </p>
              )}
              {deNuevo && (
                <div className="aviso-cuotas" role="status" data-aviso="pago-de-nuevo">
                  <span className="t-strong">Parece el pago de nuevo de lo que se le devolvió a {deNuevo.contacto}</span>
                  <span className="t-sm t-muted">
                    El {fechaLarga(deNuevo.devolucion.fecha)} se le devolvieron {M(deNuevo.devolucion.monto, 2)} y la venta quedó figurando como cobrada,
                    por eso este cobro no tiene cuota. Si pidió la devolución para pagar de otra forma, {deNuevo.cuota.esReserva ? "la reserva" : `la cuota ${deNuevo.cuota.numero}`} se
                    vuelve a deber y este cobro se ata ahí.
                  </span>
                  <Button sm variante="primary" style={{ alignSelf: "flex-start" }} onClick={() => setReabrir(true)}>Es eso: reabrir la cuota y atarlo</Button>
                  {reabrir && (
                    <DialogoVolverAPagar e={e} devolucion={deNuevo.devolucion} abierto onCerrar={() => setReabrir(false)}
                      alHacerlo={(cuotaId) => conciliar(cuotaId, Math.min(resto, deNuevo.devolucion.monto))} />
                  )}
                </div>
              )}
              <div className="t-label">A qué cuota corresponde</div>
              {sugerencias.length === 0 && (
                <p className="t-sm t-muted">
                  Ninguna cuota pendiente se parece a este cobro. Puede ser de una venta que todavía no está cargada.
                </p>
              )}
              {sugerencias.map((s, k) => (
                <SugerenciaFila key={s.cuotaId} s={s} mov={mov} M={M} destacada={k === 0 && automatica}
                  onConciliar={() => conciliar(s.cuotaId, Math.min(resto, s.saldo))} />
              ))}

              <div className="stack-2" style={{ marginTop: 4 }}>
                <div className="t-label">Buscarla a mano</div>
                <Input icono={<Search size={15} />} value={busqueda} placeholder="Nombre del cliente"
                  onChange={(ev) => setBusqueda(ev.target.value)} />
                {manuales.map(({ c, venta: v }) => (
                  <div className="row" key={c.id} style={{ gap: 8 }}>
                    <span className="t-sm t-strong">{v?.contactoNombre}</span>
                    <span className="t-sm t-subtle">{c.esReserva ? "Reserva" : `Cuota ${c.numero}`}</span>
                    <span className="spacer t-sm t-num">falta {M(saldoDeCuota(e, c), 2)}</span>
                    <Button sm variante="secondary" onClick={() => conciliar(c.id, Math.min(resto, saldoDeCuota(e, c)))}>
                      Imputar acá
                    </Button>
                  </div>
                ))}
              </div>

              <div className="row-wrap" style={{ marginTop: 4 }}>
                <Button sm variante="ghost" icono={<Plus size={14} />} onClick={onNuevaVenta}>
                  Cargar la venta de este cobro
                </Button>
                <Button sm variante={pedido ? "ghost" : "secondary"} icono={<BellRing size={14} />} onClick={() => setPidiendo(true)}
                  title="Se la pedís al closer: le aparece en Pendientes de su panel, con el botón para cargarla, hasta que el cobro se concilie.">
                  {pedido ? "Cambiar de closer" : "Pedir la venta a un closer"}
                </Button>
                {pedido && (
                  <Button sm variante="ghost" onClick={() => { if (acciones.quitarPedidoDeVenta(mov.id)) toast("Se sacó el pedido."); }}>
                    Sacar el pedido
                  </Button>
                )}
                <Button sm variante="ghost" icono={<EyeOff size={14} />} onClick={() => setMotivando("nuevo")}
                  title="No corresponde a ninguna venta: se deja sin venta diciendo por qué.">
                  No es una venta
                </Button>
                <Button sm variante={pase ? "primary" : "ghost"} icono={<ArrowRightLeft size={14} />} onClick={() => setEntreCuentas("nuevo")}
                  title="Es plata que pasó de otra cuenta tuya (o un cambio con alguien): se carga el movimiento y el cobro queda sin venta.">
                  Es un movimiento entre cuentas
                </Button>
              </div>
            </>
          ) : mov.estado === "conciliado" ? (
            <div className="row-wrap">
              <span className="t-sm t-muted">
                {mov.vinculado ? "Atado al pago que ya estaba cargado" : "Imputado"} {mov.conciliadoEn ? `el ${fechaLarga(mov.conciliadoEn)}` : ""}
                {mov.conciliadoPor ? ` por ${mov.conciliadoPor}` : ""}.
              </span>
              <Button sm variante="ghost" icono={<Undo2 size={14} />} className="spacer"
                onClick={() => { acciones.desconciliar(mov.id); toast("Se deshizo la conciliación."); }}>
                Deshacer
              </Button>
            </div>
          ) : (
            <div className="stack-2">
              <p className="t-sm" style={faltaElMotivo(mov) ? { color: "var(--warning)" } : undefined}>
                <strong>Por qué no es una venta:</strong> {mov.motivo?.trim() || "nadie lo escribió todavía."}
              </p>
              {pase && (
                <p className="t-sm">
                  <strong>Es un movimiento entre cuentas:</strong> {rutaDe(e, pase)}, {money(pase.montoLlega, pase.monedaLlega, 2)} el {fechaLarga(pase.fecha)}
                  {pase.origenId ? "." : ". Falta averiguar de qué cuenta salió la otra mitad: corregí el movimiento cuando lo sepas."}
                </p>
              )}
              <div className="row-wrap">
                <Button sm variante={faltaElMotivo(mov) ? "primary" : "ghost"} onClick={() => setMotivando("editar")}>
                  {faltaElMotivo(mov) ? "Agregar el motivo" : "Cambiar el motivo"}
                </Button>
                {pase && (
                  <Button sm variante={pase.origenId ? "ghost" : "primary"} icono={<ArrowRightLeft size={14} />} onClick={() => setEntreCuentas("editar")}>
                    {pase.origenId ? "Corregir el movimiento" : "Decir de dónde salió"}
                  </Button>
                )}
                {pase?.origen === "manual" ? (
                  <Button sm variante="secondary" icono={<Undo2 size={14} />}
                    title="Borra el movimiento entre cuentas que se cargó desde acá y el cobro vuelve a pendientes."
                    onClick={() => { if (acciones.deshacerMovimientoDeCobro(mov.id)) toast("Se deshizo: el cobro vuelve a la bandeja y se borró el movimiento."); }}>
                    Deshacer el movimiento
                  </Button>
                ) : (
                  <Button sm variante="secondary" title={pase?.estado === "confirmado" ? "El cobro vuelve a la bandeja y el movimiento entre cuentas vuelve a quedar por confirmar." : undefined}
                    onClick={() => {
                      const eraPase = pase?.estado === "confirmado";
                      if (acciones.marcarMovimiento(mov.id, "pendiente")) toast(eraPase ? "Vuelve a la bandeja, y el movimiento entre cuentas vuelve a quedar por confirmar." : "Vuelve a la bandeja.");
                      else toast("No se pudo volver a pendientes: el movimiento entre cuentas de este depósito lo cambia Finanzas desde la Caja.", "err");
                    }}>
                    Volver a pendientes
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <PedirVentaACloser abierto={pidiendo} mov={mov} onCerrar={() => setPidiendo(false)} onListo={(m) => { setPidiendo(false); toast(m); }} />
      {entreCuentas === "nuevo" && (
        <FormTraspaso e={e} desdeCobro={mov} onCerrar={() => setEntreCuentas(null)} onListo={(m) => { setEntreCuentas(null); toast(m); }} />
      )}
      {entreCuentas === "editar" && pase && (
        <FormTraspaso e={e} traspaso={pase} onCerrar={() => setEntreCuentas(null)} onListo={(m) => { setEntreCuentas(null); toast(m); }} />
      )}
      <MotivoDeDescarte
        abierto={motivando !== null} onCerrar={() => setMotivando(null)}
        titulo="¿Por qué no es una venta?" sub={`Cobro de ${nombre}. Queda escrito: ningún cobro se deja de lado sin decir por qué.`}
        opciones={MOTIVOS_DE_COBRO} guardarTexto={motivando === "editar" ? "Guardar el motivo" : "Dejar sin venta"}
        inicial={motivando === "editar" ? mov.motivo : undefined}
        onGuardar={(motivo) => {
          const como = motivando;
          setMotivando(null);
          if (como === "editar") { if (acciones.cambiarMotivoDeMovimiento(mov.id, motivo)) toast("Motivo guardado."); }
          else if (acciones.marcarMovimiento(mov.id, "ignorado", motivo)) toast("Cobro sin venta: quedó escrito por qué.");
        }}
      />
    </div>
  );
}

/* De dónde salió lo que la pasarela no mandó. */
const FUENTE: Record<NonNullable<QuienPago["fuente"]>, string> = {
  venta: "de la venta conciliada",
  correo: "del contacto con ese correo",
  billetera: "ya pagó antes desde esta billetera",
  nombre: "del contacto con ese nombre",
};

function SugerenciaFila({ s, mov, M, destacada, onConciliar }: {
  s: Sugerencia; mov: Movimiento; M: (n: number, d?: number) => string;
  destacada: boolean; onConciliar: () => void;
}) {
  const e = useEstado();
  return (
    <div className="sug" data-fuerte={destacada}>
      <span className="sug__puntaje">
        <span className="sug__puntaje-n">{s.puntaje}</span>
        <span className="sug__puntaje-l">calce</span>
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="row" style={{ gap: 8 }}>
          <span className="t-strong">{s.contacto}</span>
          <span className="t-sm t-subtle">{s.etiqueta}{s.vence ? ` · vence ${fechaLarga(s.vence)}` : ""}</span>
          <span className="spacer t-sm t-num">falta {M(s.saldo, 2)}</span>
        </span>
        <span className="sug__motivos">
          {s.motivos.map((m) => <span className="motivo" key={m}><Check size={11} />{m}</span>)}
          {s.reparos.map((m) => <span className="motivo motivo--reparo" key={m}>{m}</span>)}
        </span>
        {(s.dejaSaldo > 0.01 || s.sobra > 0.01) && (
          <span className="t-sm t-subtle" style={{ display: "block", marginTop: 6 }}>
            {s.dejaSaldo > 0.01
              ? `Si lo imputás acá, la cuota queda con ${M(s.dejaSaldo, 2)} pendientes.`
              : `Sobran ${M(s.sobra, 2)} de este cobro para imputar a otra cuota.`}
          </span>
        )}
      </span>
      <Button sm variante={destacada ? "brand" : "secondary"} onClick={onConciliar}>
        Conciliar {M(Math.min(restoDeMovimiento(e, mov), s.saldo), 2)}
      </Button>
    </div>
  );
}

/* ---------- Importar un CSV ---------- */

function ModalImportar({ onCerrar }: { onCerrar: () => void }) {
  const e = useEstado();
  const toast = useToast();
  const mon = e.ajustes.monedaBase;
  const [proveedor, setProveedor] = useState<ProveedorPasarela>("stripe");
  const [texto, setTexto] = useState("");

  const ficha = PASARELAS.find((p) => p.id === proveedor);
  const procesador = e.procesadores.find((p) => p.proveedor === proveedor);

  const previo = useMemo(() => {
    if (texto.trim().length < 10) return null;
    return importarCSV(texto, proveedor, procesador?.id, procesador?.feeRate ?? 0);
  }, [texto, proveedor, procesador]);

  return (
    <ModalForm
      abierto onCerrar={onCerrar} ancho
      titulo="Importar cobros"
      sub="Pegá el CSV que exporta la pasarela. Los cobros repetidos se descartan solos por su referencia."
      guardarTexto={previo ? `Importar ${previo.movimientos.length}` : "Importar"}
      puedeGuardar={Boolean(previo && (previo.movimientos.length > 0 || previo.reembolsos.length > 0))}
      onGuardar={async () => {
        if (!previo) return;
        if (!(await acciones.prepararImportacion())) { toast(SIN_DATOS_PARA_IMPORTAR, "err"); return; }
        const { nuevos, repetidos } = acciones.importarMovimientos(previo.movimientos, "csv");
        const reem = previo.reembolsos.length ? acciones.importarReembolsos(previo.reembolsos) : null;
        const conReembolsos = reem && (reem.atadas.length || reem.nuevas.length)
          ? ` Reembolsos del archivo: ${reem.atadas.length ? `${reem.atadas.length} atados a una devolución ya cargada` : ""}${reem.atadas.length && reem.nuevas.length ? " y " : ""}${reem.nuevas.length ? `${reem.nuevas.length} para confirmar` : ""}.`
          : "";
        toast(nuevos === 0
          ? `${previo.movimientos.length ? `Ya estaban los ${repetidos} cobros del archivo.` : "El archivo no traía cobros nuevos."}${conReembolsos}`
          : `Entraron ${nuevos} cobros${repetidos > 0 ? ` (${repetidos} ya estaban)` : ""}.${conReembolsos}`);
        onCerrar();
      }}
    >
      <div className="form-grid">
        <Field label="Pasarela" span2 ayuda={ficha?.comoExportar}>
          <Select value={proveedor} onChange={(ev) => setProveedor(ev.target.value as ProveedorPasarela)}
            opciones={PASARELAS.map((p) => ({ valor: p.id, texto: p.nombre }))} />
        </Field>
        <Field label="Contenido del CSV" span2
          ayuda={procesador ? `Se registran como ${procesador.nombre}.` : "No hay un procesador con esta pasarela: se van a cargar sin medio de pago."}>
          <Textarea rows={8} value={texto} onChange={(ev) => setTexto(ev.target.value)}
            placeholder={'id,Created date (UTC),Amount,Fee,Currency,Customer Email,Customer Name,Description\npi_3Q…,2026-09-12,2500,72.50,usd,ana@mail.com,Ana Ruiz,Mentoría'} />
        </Field>
      </div>

      {previo && (
        <div className="stack-2">
          <div className="row">
            <span className="t-label">Lo que se va a importar</span>
            <span className="spacer t-sm t-num t-strong">
              {money(previo.movimientos.reduce((a, m) => a + m.monto, 0), mon, 2)}
            </span>
          </div>
          {previo.movimientos.slice(0, 5).map((m) => (
            <div className="row t-sm" key={m.referencia} style={{ gap: 8 }}>
              <span className="t-strong truncate">{m.clienteNombre ?? m.referencia}</span>
              <span className="t-subtle">{fechaLarga(m.fecha)}</span>
              <span className="spacer t-num">{money(m.monto, mon, 2)}</span>
              <span className="t-subtle t-num">fee {money(m.fee, mon, 2)}</span>
            </div>
          ))}
          {previo.movimientos.length > 5 && (
            <span className="t-sm t-subtle">y {previo.movimientos.length - 5} más.</span>
          )}
          {previo.reembolsos.length > 0 && (
            <span className="t-sm">
              {previo.reembolsos.length === 1 ? "Hay 1 reembolso" : `Hay ${previo.reembolsos.length} reembolsos`} por{" "}
              <b className="t-num">{money(previo.reembolsos.reduce((a, r) => a + r.monto, 0), mon, 2)}</b>:
              no entran como cobro; se atan a la devolución que ya cargó Finanzas o quedan para confirmar en Finanzas → Devoluciones.
            </span>
          )}
          {previo.descartadas.filter((d) => !d.reembolso).length > 0 && (
            <span className="t-sm" style={{ color: "var(--warning)" }}>
              {previo.descartadas.filter((d) => !d.reembolso).length === 1
                ? `Se saltea 1 fila: ${previo.descartadas.filter((d) => !d.reembolso)[0].motivo}`
                : `Se saltean ${previo.descartadas.filter((d) => !d.reembolso).length} filas. La primera: ${previo.descartadas.filter((d) => !d.reembolso)[0].motivo}`}
            </span>
          )}
        </div>
      )}
    </ModalForm>
  );
}
