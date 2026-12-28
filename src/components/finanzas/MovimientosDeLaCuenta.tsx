"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Badge, Button, Chip, type VarianteBadge } from "@/components/ui/ui";
import { DataTable, type Columna } from "@/components/ui/DataTable";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { AsistenteGasto } from "@/components/finanzas/AsistenteGasto";
import { acciones, useEstado } from "@/lib/store";
import type { Gasto } from "@/lib/types";
import { fechaLarga, money } from "@/lib/format";
import { traerMovimientosDelBanco } from "@/lib/saldos-cliente";
import { QueFueLaSalida } from "@/components/finanzas/QueFueLaSalida";
import { sugerenciaPara } from "@/lib/salidas-del-banco";
import {
  borradorDesdeElBanco, comprasDeTarjetaQueFaltan, cruzarConLaApp, llegadasQueVioElBanco, resumenDeLoQueFalta, TEXTO_DEL_TIPO, type EstadoEnLaApp, type MovimientoCruzado, type MovimientoDelBanco,
} from "@/lib/movimientos-del-banco";

/* ==================================================================
   «Qué pasó en la cuenta»: lo que movió de verdad la cuenta (Mercury, Stripe, Bank of America, USDT Trust) desde el último arqueo, cada movimiento con su estado en la app.

   Aldana (22/10): «el saldo de Mercury está bien, pero no encuentro dónde queda lo que consume Yari (un café, el teatro) ni el cashback»;
   «Stripe marca diferencia y sólo hubo un movimiento». Lo que sale del banco y no es un cobro no se guardaba en ningún lado: cuando el
   saldo no daba, no había con qué explicarlo. Acá se ve todo, se marca lo que ya está cargado (o parece estarlo) y lo que falta se carga
   de una, con el monto, el día y la cuenta puestos.
   ================================================================== */

const VARIANTE: Record<EstadoEnLaApp, VarianteBadge> = { cargado: "success", parecido: "info", "no-se-carga": "neutral", falta: "warning", "en-disputa": "warning", "otra-cuenta": "warning", "otro-monto": "warning" };
const TEXTO: Record<EstadoEnLaApp, string> = { cargado: "Cargado", parecido: "Parece cargado", "no-se-carga": "No se carga", falta: "Falta cargar", "en-disputa": "En disputa", "otra-cuenta": "En otra cuenta", "otro-monto": "Entró menos" };

type Fila = MovimientoCruzado & { id: string };

export function MovimientosDeLaCuenta({ cuentaId, desde, onCerrar }: { cuentaId: string; desde: string; onCerrar: () => void }) {
  const e = useEstado();
  const toast = useToast();
  const router = useRouter();
  const cuenta = e.procesadores.find((p) => p.id === cuentaId);
  const [estado, setEstado] = useState<{ cargando: boolean; error?: string; movs: MovimientoDelBanco[]; avisos: string[]; conectada: boolean }>({ cargando: true, movs: [], avisos: [], conectada: true });
  const [filtro, setFiltro] = useState<"falta" | "todos">("falta");
  const [cargando, setCargando] = useState<{ mov: MovimientoDelBanco; comoIngreso: boolean } | null>(null);

  /* Una salida de Bank of America: el banco no dice si fue un retiro, un pase o un gasto (lib/salidas-del-banco.ts). */
  const [queFue, setQueFue] = useState<MovimientoCruzado | null>(null);

  const leer = useCallback(async () => {
    setEstado((x) => ({ ...x, cargando: true, error: undefined }));
    try {
      const r = await traerMovimientosDelBanco(cuentaId, desde);
      setEstado({ cargando: false, movs: r.movimientos, avisos: r.avisos, conectada: r.conectada });
    } catch (err) {
      setEstado((x) => ({ ...x, cargando: false, error: err instanceof Error ? err.message : "No se pudieron leer los movimientos." }));
    }
  }, [cuentaId, desde]);
  useEffect(() => { void leer(); }, [leer]);

  const cruzados: Fila[] = useMemo(() => cruzarConLaApp(e, estado.movs).map((m) => ({ ...m, id: m.ref })), [e, estado.movs]);
  const faltan = useMemo(() => resumenDeLoQueFalta(cruzados), [cruzados]);
  /* Lo que figuraba en camino y el banco ya muestra llegado se anota solo: es lo que dice la cuenta, no una decisión (05/12). */
  const llegadas = useMemo(() => llegadasQueVioElBanco(cruzados), [cruzados]);
  useEffect(() => {
    if (!llegadas.length) return;
    acciones.guardarLlegadas(llegadas, `${nombre} mostró que llegó${llegadas.length === 1 ? "" : `n ${llegadas.length} movimientos`}`);
    toast(`${nombre} ya muestra ${llegadas.length === 1 ? "1 movimiento que figuraba en camino: quedó como llegado" : `${llegadas.length} movimientos que figuraban en camino: quedaron como llegados`}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [llegadas.map((l) => l.id).join()]);
  const tarjeta = useMemo(() => comprasDeTarjetaQueFaltan(e, cruzados), [e, cruzados]);
  const porCorregir = cruzados.filter((m) => m.estadoApp === "otra-cuenta" || m.estadoApp === "otro-monto");
  const pendientes = cruzados.filter((m) => m.estadoApp === "falta" || m.estadoApp === "otra-cuenta" || m.estadoApp === "otro-monto" || m.estadoApp === "parecido" || m.estadoApp === "en-disputa");
  const visibles = filtro === "falta" ? pendientes : cruzados;
  const enDisputa = cruzados.filter((m) => m.estadoApp === "en-disputa");
  const retenido = enDisputa.reduce((a, m) => a + Math.abs(m.monto), 0);
  const M = (n: number, d = 2) => money(n, "USD", d);
  const nombre = cuenta?.nombre ?? cuentaId;

  /* Lo que ya está cargado y la app no sabe que salió de acá: se pasa a esta cuenta, sin volver a cargarlo. */
  function pasar(m: Fila) {
    if (!m.pasar) return;
    if (m.pasar.que === "devolucion") {
      if (acciones.editarDevolucion(m.pasar.id, { procesadorId: cuentaId })) toast(`Listo: la devolución sale de ${nombre}.`);
      return;
    }
    const g = e.gastos.find((x) => x.id === m.pasar!.id);
    if (!g) return;
    const { cuentaId: _id, ...extra } = g.extra ?? {};
    acciones.actualizar<Gasto>("gastos", g.id, { extra: { ...extra, cuenta: nombre } }, g.concepto);
    toast(`Listo: «${g.concepto}» sale de ${nombre}.`);
  }

  const columnas: Columna<Fila>[] = [
    { clave: "fecha", titulo: "Fecha", tipo: "secondary", orden: (m) => m.fecha, celda: (m) => fechaLarga(m.fecha) },
    {
      clave: "que", titulo: "Qué", tipo: "primary", orden: (m) => m.contraparte,
      celda: (m) => (
        <span style={{ display: "block", minWidth: 0 }}>
          <span className="truncate" style={{ display: "block", maxWidth: 300 }} title={m.contraparte}>{m.contraparte || TEXTO_DEL_TIPO[m.tipo]}</span>
          <span className="t-sm t-subtle truncate" style={{ display: "block", maxWidth: 300 }} title={m.detalle}>{TEXTO_DEL_TIPO[m.tipo]}{m.pendiente ? " · todavía no asentado" : ""}{m.detalle ? ` · ${m.detalle}` : ""}</span>
        </span>
      ),
    },
    {
      clave: "monto", titulo: "Monto", tipo: "num", orden: (m) => m.monto,
      celda: (m) => <span style={{ color: m.monto > 0 ? "var(--success)" : undefined }}>{m.monto > 0 ? "+" : "−"}{M(Math.abs(m.monto))}</span>,
    },
    {
      clave: "estado", titulo: "En la app", orden: (m) => TEXTO[m.estadoApp],
      celda: (m) => <span title={m.donde}><Badge variante={VARIANTE[m.estadoApp]}>{TEXTO[m.estadoApp]}</Badge>{m.donde && (m.estadoApp !== "falta" || m.tipo === "contracargo" || m.enDevoluciones || m.sinVenta || m.cargableComoGasto) && <span className="t-sm t-subtle" style={{ display: "block", maxWidth: 360, whiteSpace: "normal" }}>{m.donde}</span>}</span>,
    },
    {
      clave: "accion", titulo: "",
      celda: (m) => {
        /* Un contracargo no se carga como gasto: se confirma como devolución (la propone «Sincronizar»), que es lo que revierte la comisión. */
        if (m.estadoApp === "cargado" || m.estadoApp === "no-se-carga" || m.estadoApp === "en-disputa" || m.enDevoluciones) return null;
        if (m.estadoApp === "otra-cuenta") return (
          <span className="row" style={{ gap: 6 }}>
            <Button sm variante="secondary" onClick={() => pasar(m)}>{m.monto < 0 ? `Salió de ${nombre}` : `Entró a ${nombre}`}</Button>
            <Button sm variante="ghost" onClick={() => setCargando({ mov: m, comoIngreso: m.monto > 0 })}>Es otra cosa</Button>
          </span>
        );
        if (m.estadoApp === "otro-monto" && m.deMas) return (
          <Button sm variante="secondary" onClick={() => { if (acciones.anotarComisionDelEnvio(m.deMas!.pagoId)) toast(`Listo: ${M(m.deMas!.monto)} quedaron como comisión del envío.`); }}>
            Anotar {M(m.deMas.monto)} de comisión
          </Button>
        );
        if (m.soloCaja) return <Button sm variante="secondary" onClick={() => setCargando({ mov: m, comoIngreso: true })}>Anotar sólo en la caja</Button>;
        if (m.tipo === "contracargo" && !m.cargableComoGasto) return null;
        if (m.cuentaId === "proc_bofa" && m.monto < 0 && m.estadoApp === "falta" && (m.tipo === "salida" || m.tipo === "pase" || m.tipo === "otro")) {
          return <Button sm variante="secondary" onClick={() => setQueFue(m)}>Decir qué fue</Button>;
        }
        /* Bank of America no tiene «Sincronizar» para lo que le llega de otra cuenta: se carga a mano como movimiento entre cuentas. */
        if (m.tipo === "pase" && m.cuentaId === "proc_bofa") return <span className="t-sm t-subtle">Se carga en Caja → Movimiento entre cuentas</span>;
        if (m.sinVenta) return <Button sm variante="secondary" onClick={() => router.push("/conciliacion")}>Ir a Conciliación</Button>;
        if (m.tipo === "cobro" || m.tipo === "pase") return <span className="t-sm t-subtle">Entra con «Sincronizar»</span>;
        return (
          <span className="row" style={{ gap: 6 }}>
            <Button sm variante={m.estadoApp === "parecido" ? "ghost" : "secondary"} onClick={() => setCargando({ mov: m, comoIngreso: m.monto > 0 })}>
              {m.monto > 0 ? "Cargar como ingreso" : "Cargar como gasto"}
            </Button>
          </span>
        );
      },
    },
  ];

  return (
    <>
      {/* Mientras se carga un movimiento el asistente (a pantalla completa, z-index 120) tiene que verse: la ventana va por debajo (130), así que se
          esconde. Su lista y su filtro viven acá, no en el Modal: al terminar vuelve tal cual, con lo recién cargado ya marcado. */}
      <Modal
        abierto={cargando === null && queFue === null} onCerrar={onCerrar} xl titulo={`Qué pasó en ${nombre}`}
        sub={`Lo que movió la cuenta desde el ${fechaLarga(desde)}, y cuánto de eso ya está en la app. Lo que falta es lo que hace que el saldo no dé.`}
        pie={<><Button variante="ghost" onClick={onCerrar}>Cerrar</Button><Button variante="secondary" icono={<RefreshCw size={15} />} cargando={estado.cargando} onClick={() => void leer()}>Volver a mirar</Button></>}
      >
        {estado.error && <p className="t-sm" style={{ color: "var(--danger)" }} role="status">{estado.error}</p>}
        {!estado.cargando && !estado.error && !estado.conectada && <p className="t-sm t-muted">Esta cuenta no está conectada: sus movimientos no se pueden leer solos.</p>}
        {estado.avisos.map((a) => <p key={a} className="t-sm" style={{ color: "var(--warning)", margin: 0 }}>{a}</p>)}
        {estado.cargando && <p className="t-sm t-muted">Leyendo los movimientos de {nombre}…</p>}
        {!estado.cargando && estado.conectada && !estado.error && (
          <div className="stack-3">
            {porCorregir.length > 0 && (
              <p className="t-sm" style={{ margin: 0 }}>
                <strong>{porCorregir.length === 1 ? "1 movimiento ya está cargado, pero no como pasó en la cuenta" : `${porCorregir.length} movimientos ya están cargados, pero no como pasaron en la cuenta`}</strong>
                : corregilos con un toque, sin cargarlos de nuevo.
              </p>
            )}
            {(faltan.n > 0 || (!tarjeta && porCorregir.length === 0)) && (
              <p className="t-sm" style={{ margin: 0 }}>
                {faltan.n === 0
                  ? <><strong>Todo lo que movió la cuenta ya está en la app.</strong> Si el saldo no da, puede ser plata que el banco todavía no asentó.</>
                  : <><strong>{faltan.n} {faltan.n === 1 ? "movimiento falta" : "movimientos faltan"} cargar</strong>
                    {faltan.sale > 0 ? <> · salieron {M(faltan.sale)}</> : null}{faltan.entra > 0 ? <> · entraron {M(faltan.entra)}</> : null}.
                    Cargalos y el saldo vuelve a dar.</>}
              </p>
            )}
            {tarjeta && (
              <p className="t-sm" style={{ margin: 0, color: "var(--warning)" }}>
                <strong>Faltan compras de la tarjeta.</strong>{" "}
                {tarjeta.cargadasHasta ? `Están cargadas hasta el ${fechaLarga(`${tarjeta.cargadasHasta}T12:00:00.000Z`)} y después se pagaron ${M(tarjeta.pagado)}.` : `Se pagaron ${M(tarjeta.pagado)} y no hay ninguna cargada.`}{" "}
                Pegá el export de Mercury en Transacciones → «Cargar varios».
              </p>
            )}
            {enDisputa.length > 0 && (
              <p className="t-sm" style={{ margin: 0, color: "var(--warning)" }}>
                {enDisputa.length === 1 ? "1 disputa en curso" : `${enDisputa.length} disputas en curso`}: Stripe retuvo {M(retenido)} mientras se resuelven. Si se ganan, vuelve y no pasa nada;
                si se pierden, acá aparece el botón para cargarlas como gasto.
              </p>
            )}
            <div className="row-wrap" role="group" aria-label="Qué mostrar">
              <Chip activo={filtro === "falta"} onClick={() => setFiltro("falta")} count={pendientes.length}>Pendiente</Chip>
              <Chip activo={filtro === "todos"} onClick={() => setFiltro("todos")} count={cruzados.length}>Todos</Chip>
            </div>
            <DataTable
              filas={visibles} columnas={columnas} porPagina={25} ordenInicial={{ clave: "fecha", desc: true }}
              vacio={<p className="t-sm t-muted" style={{ padding: 16 }}>{filtro === "falta" ? "No falta cargar nada." : "La cuenta no tuvo movimientos en esos días."}</p>}
            />
          </div>
        )}
      </Modal>
      {queFue && (
        <QueFueLaSalida e={e} m={queFue} sugerencia={sugerenciaPara(e, queFue, cruzados)} onCerrar={() => setQueFue(null)}
          onListo={(texto) => { setQueFue(null); toast(texto); }} />
      )}
      {cargando && (
        <AsistenteGasto
          inicial={borradorDesdeElBanco(cargando.mov, nombre, cargando.comoIngreso)}
          onCerrar={() => setCargando(null)}
          onListo={(g) => { setCargando(null); toast(`${g.monto < 0 ? "Ingreso" : "Gasto"} cargado: ${g.concepto}. Ya figura como cargado en la cuenta.`); }}
        />
      )}
    </>
  );
}
