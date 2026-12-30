"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, Check, Plus, Wallet,
} from "lucide-react";
import { CabeceraVista } from "@/components/finanzas/vistas/CabeceraVista";
import {
  Badge, Button, Card, CardHead, Chip, Empty, IconButton, Tabs,
} from "@/components/ui/ui";
import { DataTable } from "@/components/ui/DataTable";
import { Confirmar } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { ListaGastos, PARAMS_GASTOS } from "@/components/finanzas/ListaGastos";
import { FichaGasto } from "@/components/finanzas/FichaGasto";
import { gastoQueManda, textoDeBorrarGasto } from "@/lib/bolsillo";
import { cartelDeBorrarRetiro } from "@/lib/retiros";
import { AsistenteGasto } from "@/components/finanzas/AsistenteGasto";
import { GastosFijos } from "@/components/finanzas/GastosFijos";
import { SoftwareVista } from "@/components/finanzas/SoftwareVista";
import { CeldaNotasCobro, NotasDeCobro } from "@/components/finanzas/NotasDeCobro";
import { OutboardingConDeuda } from "@/components/finanzas/OutboardingConDeuda";
import { alumnosConDeudaEnOutboarding } from "@/lib/outboarding-con-deuda";
import { cobrosTrasLaBaja } from "@/lib/software";
import { ListaDevoluciones } from "@/components/finanzas/ListaDevoluciones";
import { llamadasEnDevolucionSinCargar } from "@/lib/devoluciones";
import { propuestasPendientes } from "@/lib/reembolsos";
import { cuantosFaltan } from "@/lib/gastos-recurrentes";
import { acciones, useCopiaALaVista, useEstado } from "@/lib/store";
import { fechaLarga, money, num, tasaTexto } from "@/lib/format";
import { notaDeLoDevuelto } from "@/lib/vuelve-a-pagar";
import { rangoDeFechas } from "@/lib/metricas";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { atrasoDeCuota } from "@/lib/tolerancia-de-pago";
import { DateRangePicker, rangoSub } from "@/components/ui/DateRangePicker";
import { useRangoURL } from "@/lib/useRango";
import { CopiarLink, Filtro } from "@/components/ui/Filtros";
import { InfoMetrica } from "@/components/ui/InfoMetrica";
import { Plegable, Senal, Senales } from "@/components/finanzas/visual/visual";
import { useParamsURL, useTablaURL } from "@/lib/useParamsURL";
import { filtrarVencidas, opcionesDeMora, totalDeMora, vencidasDelPeriodo } from "@/lib/mora-filtros";
import { calcularPyL, comisionesDelMes, comisionesSetterYReferidor, cuotasVencidas, UMBRALES_ATRASO } from "@/lib/finanzas";
import { SIN_CLOSER } from "@/lib/buscar-cliente";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { CobrosProcesador, PARAMS_PROCESADORES } from "@/components/finanzas/CobrosProcesador";
import { CuadroComisiones } from "@/components/finanzas/CuadroComisiones";
import { useAcceso, useNivelAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { reglaDeCierre } from "@/lib/cierre-del-dia";
import { Telefono } from "@/components/ui/Telefono";
import { contactoDeVenta, cuotasQuePagaronVencidas, textoDeMarca, textoDeSeguimiento, tonoDeSeguimiento } from "@/lib/cobranza-seguimiento";
import { haceCuanto } from "@/lib/hace-cuanto";
import type { Cuota, Gasto } from "@/lib/types";

type Vista = "cobros" | "procesadores" | "gastos" | "fijos" | "software" | "comisiones" | "devoluciones";
const VISTAS: Vista[] = ["cobros", "procesadores", "gastos", "fijos", "software", "comisiones", "devoluciones"];

/* Lo que se está mirando vive en la URL (lib/useParamsURL), con el período
   aparte en ?periodo:
   - seccion: cobros (por defecto), procesadores, gastos, fijos (los gastos fijos
     por aprobar) o comisiones
   - atraso: en Cobros, sólo las cuotas con al menos esos días (7, 10, 12, 15 o 20)
   - servicio, closer: en Cobros, sólo las cuotas de ese servicio (su id) y de ese
     closer (su id, o «sin-closer»): el aviso de arriba y los días de atraso siguen
     lo que se ve
   La pestaña no va en ?vista, que es de la ficha de una persona: abrir una
   desde una cuota vencida la pisaba. Un link viejo con ?vista=gastos se
   sigue entendiendo. */
const VISTA_DETALLE = { seccion: "cobros", atraso: "", servicio: "", closer: "" };

export function DetalleVista({ embebido = false, seccion: seccionFija, rangoFijo }: {
  embebido?: boolean;
  /* Adentro de un paso: la sección que se muestra, sin las pestañas. */
  seccion?: Vista;
  /* Adentro de un paso: el período es el del paso (el mes), no el de la URL. */
  rangoFijo?: { preset: string; desde: string; hasta: string };
}) {
  const e = useEstado();
  const toast = useToast();
  const params = useSearchParams();
  const [enURL, setEnURL] = useParamsURL(VISTA_DETALLE);
  const vista: Vista = seccionFija ?? ((VISTAS as string[]).includes(enURL.seccion) ? (enURL.seccion as Vista) : "cobros");
  /* Los filtros y el orden son de cada pestaña: al pasar a otra se sacan,
     así el link no arrastra un filtro que no se ve. */
  const setVista = (v: Vista) => {
    if (v === vista) return;
    const deLaPestana = new Set<string>([...PARAMS_GASTOS, ...PARAMS_PROCESADORES, "atraso", "servicio", "closer"]);
    setEnURL({ seccion: v }, Object.fromEntries([...deLaPestana].map((k) => [k, null])));
  };
  /* El asistente abierto: con un gasto edita, con null carga uno nuevo. */
  const [asistente, setAsistente] = useState<{ gasto: Gasto | null } | null>(null);
  const [verId, setVerId] = useState<string | null>(null);
  const [notasDe, setNotasDe] = useState<string | null>(null);
  /* Los gastos fijos que ya le tocaba pagar y nadie aprobó (lib/gastos-recurrentes). */
  /* Con la copia del navegador no se cuentan: les falta saber qué paga la liquidación (los sueldos no van a la copia). */
  const conCopia = useCopiaALaVista() !== null;
  const fijosPorAprobar = useMemo(() => (conCopia ? 0 : cuantosFaltan(e, new Date().toISOString())), [conCopia, e.gastos, e.gastosRecurrentes, e.equipo, e.honorarios]); // eslint-disable-line react-hooks/exhaustive-deps
  const [borrar, setBorrar] = useState<Gasto | null>(null);
  /* Los cobros de software dado de baja que entraron después de la baja y nadie revisó (lib/software). */
  const softwareQueVolvio = useMemo(() => cobrosTrasLaBaja(e).length, [e.gastos, e.bajasSoftware]); // eslint-disable-line react-hooks/exhaustive-deps

  /* El rango vive en la URL: navegar entre el resumen y el detalle lo
     conserva, y se puede mandar un link a un periodo concreto. Arranca en
     "Este mes", que es lo que pidio Yari: entrar y ver el mes en curso. */
  const [rangoURL, setRango] = useRangoURL("mes");
  const rango = rangoFijo ?? rangoURL;
  /* Devoluciones que esperan a alguien: llamadas en «Devolución» sin cargar y reembolsos de pasarelas sin confirmar del período
     (lo de otros meses va en el cierre de su mes). */
  const porDecidir = useMemo(
    () => llamadasEnDevolucionSinCargar(e).length + propuestasPendientes(e, { desde: rango.desde, hasta: rango.hasta }).length,
    [e.sesiones, e.devoluciones, e.ventas, e.ajustes, rango.desde, rango.hasta], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /* "Maximo" tiene que decir la verdad por los dos lados: arranca en el primer
     dato que existe, y termina en la ultima cuota PROGRAMADA — si terminara
     hoy, las cuotas que vencen el mes que viene quedarian fuera de pantalla. */
  const limites = useMemo(() => {
    const fechas = [...e.ventas.map((v) => v.fecha), ...e.pagos.map((x) => x.fecha), ...e.gastos.map((g) => g.fecha)]
      .filter(Boolean).map((f) => f.slice(0, 10)).sort();
    const vence = e.cuotas.map((c) => c.vence).filter(Boolean).map((f) => f!.slice(0, 10)).sort();
    return { min: fechas[0] ?? null, max: vence[vence.length - 1] ?? null };
  }, [e.ventas, e.pagos, e.gastos, e.cuotas]);

  const mes = useMemo(() => rangoDeFechas(rango.desde, rango.hasta, rangoSub(rango)), [rango]);

  /* Volver al resumen sin perder el periodo que estabas mirando. */
  const qs = new URLSearchParams({ periodo: rango.preset, desde: rango.desde, hasta: rango.hasta }).toString();

  /* ?ver=<id> abre la ficha de un gasto (así llega el estado de resultados)
     y ?nuevo=1 abre el asistente; los dos llevan a Gastos. Se sacan sólo
     esos, que son de un solo uso: el período y la pestaña quedan. */
  useEffect(() => {
    /* Con una ficha abierta (desde una cuota vencida), `vista` es la de la
       ficha (ventas o servicio): no es de esta pantalla. */
    if (params.get("ficha")) return;
    const v = params.get("vista");
    const ver = params.get("ver");
    const nuevo = params.get("nuevo") === "1";
    if (!v && !ver && !nuevo) return;
    let seccion: Vista | null = v && (VISTAS as string[]).includes(v) ? (v as Vista) : null;
    if (ver) { seccion = "gastos"; setVerId(ver); }
    if (nuevo) { seccion = "gastos"; setAsistente({ gasto: null }); }
    setEnURL(seccion ? { seccion } : {}, { vista: null, ver: null, nuevo: null });
  }, [params, setEnURL]);

  const gVista = verId ? e.gastos.find((g) => g.id === verId) ?? null : null;

  const p = useMemo(() => calcularPyL(e, mes), [e, mes]);
  const mon = e.ajustes.monedaBase;
  const M = (n: number, d = 0) => money(n, mon, d);

  const vencidasTodas = useMemo(() => cuotasVencidas(e), [e]);
  /* Adentro de un paso (rangoFijo), sólo lo que vencía en ese período: las de meses anteriores se resuelven en el cierre de su mes. */
  const vencidas = useMemo(() => (rangoFijo ? vencidasDelPeriodo(vencidasTodas, rangoFijo, diaDeNegocio(new Date().toISOString())) : vencidasTodas), [vencidasTodas, rangoFijo?.desde, rangoFijo?.hasta]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Lo que queda afuera por ser de otros períodos, para decirlo y no esconderlo. */
  const deOtrosPeriodos = useMemo(() => (rangoFijo ? totalDeMora(vencidasTodas.filter((v) => !vencidas.includes(v))) : null), [rangoFijo, vencidasTodas, vencidas]);
  /* ?atraso=7 (lo manda la alarma): sólo las cuotas con al menos esos días. */
  const atraso = Number(enURL.atraso) || 0;
  const setAtraso = (n: number) => setEnURL({ atraso: n ? String(n) : null });
  /* El servicio y el closer: un filtro que apunta a algo que ya no existe se ignora. */
  const servicioId = e.productos.some((p) => p.id === enURL.servicio) ? enURL.servicio : undefined;
  const closerId = enURL.closer === SIN_CLOSER || e.equipo.some((m) => m.id === enURL.closer) ? enURL.closer : undefined;
  const nombreServicio = (id?: string) => (id ? e.productos.find((p) => p.id === id)?.nombre : undefined);
  const nombreCloser = (id?: string) => (id ? e.equipo.find((m) => m.id === id)?.nombre : undefined);
  /* Lo que se ve: las del atraso elegido, del servicio y del closer elegidos. El aviso, los días y la tabla salen de esta lista. */
  const vencidasVista = useMemo(() => filtrarVencidas(vencidas, { atraso, productoId: servicioId, closerId }), [vencidas, atraso, servicioId, closerId]);
  /* Las que estaban vencidas y se cobraron hace poco: se ven como «pagó» un día antes de irse de la lista (Aldana, 28/10). */
  const pagaronHace = useMemo(() => cuotasQuePagaronVencidas(e, null), [e]);
  const seFueronDebiendo = useMemo(() => alumnosConDeudaEnOutboarding(e), [e]);
  const enAlcance = useMemo(() => filtrarVencidas(vencidas, { productoId: servicioId, closerId }), [vencidas, servicioId, closerId]);
  const opcionesMora = useMemo(
    () => opcionesDeMora(vencidas, { servicio: nombreServicio, closer: nombreCloser }, { atraso, productoId: servicioId, closerId }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vencidas, e.productos, e.equipo, atraso, servicioId, closerId],
  );
  const hayFiltroMora = Boolean(atraso || servicioId || closerId);
  const moraVista = totalDeMora(vencidasVista);
  const moraTotal = totalDeMora(vencidas);
  const abrirFicha = useAbrirFicha();
  const comisiones = useMemo(() => comisionesDelMes(e, mes), [e, mes]);
  /* El orden de cada tabla va en el link (?orden): una pestaña a la vez. */
  const tablaCobros = useTablaURL("", { clave: "dias", desc: true }, ["contacto", "servicio", "cuota", "vence", "dias", "closer", "saldo"]);
  const tablaComisiones = useTablaURL("", { clave: "cobrado", desc: true }, ["closer", "servicio", "cobrado", "neto", "tasa", "comiCloser", "comiDir"]);
  const { esDueno } = useNivelAcceso();
  const { acceso } = useAcceso();
  const setRef = useMemo(() => comisionesSetterYReferidor(e, mes), [e, mes]);

  return (
    <div className="stack-5">
      <CabeceraVista embebido={embebido}
        titulo="Detalle de finanzas"
        izquierda={!embebido ? <DateRangePicker
          value={rango} minDate={limites.min} maxDate={limites.max}
          onApply={setRango} footerNota="Días calendario · zona horaria de Argentina"
        /> : undefined}
        acciones={
          <>
            {!embebido && <>
            <CopiarLink variante="ghost" />
            <Link href={`/finanzas/resultados?${qs}`}>
              <Button sm variante="ghost" icono={<ArrowLeft size={15} />}>Volver al P&amp;L</Button>
            </Link>
            </>}
            {(!embebido || vista === "gastos" || vista === "fijos") && <Button variante="primary" icono={<Plus size={16} />} onClick={() => { setVista("gastos"); setAsistente({ gasto: null }); }}>Cargar gasto o ingreso</Button>}
          </>
        }
      />

      {!embebido && <Tabs valor={vista} onChange={setVista} opciones={[
        { valor: "cobros", texto: `Cobros${vencidas.length ? ` · ${vencidas.length}` : ""}` },
        { valor: "procesadores", texto: "Procesadores" },
        { valor: "gastos", texto: "Gastos" },
        { valor: "fijos", texto: `Gastos fijos${fijosPorAprobar ? ` · ${fijosPorAprobar}` : ""}` },
        { valor: "software", texto: `Software${softwareQueVolvio ? ` · ${softwareQueVolvio}` : ""}` },
        { valor: "comisiones", texto: "Comisiones" },
        { valor: "devoluciones", texto: `Devoluciones${porDecidir ? ` · ${porDecidir}` : ""}` },
      ]} />}

      {/* ---------------- Cobros: las cuotas vencidas ---------------- */}
      {vista === "cobros" && (
        <div className="stack-4">
          <div className="fz-mora">
            {vencidas.length > 0 && (
              <div className="fz-mora__num">
                <span className="fz-hero__etiqueta">
                  Vencido sin cobrar{rangoFijo ? " de este período" : ""}
                  <InfoMetrica
                    titulo="Lo que suman las cuotas vencidas"
                    ayuda="Lo que falta cobrar de las cuotas vencidas de la tabla: las del atraso, el servicio y el closer que elegiste. Sin filtros, son todas. Marcá el pago cuando entre y desaparece de esta lista."
                    formula={"Suma de lo que falta de cada cuota vencida (monto − lo ya pagado)\nSólo las de ventas activas, con el vencimiento ya pasado y sin cobrar"}
                    componentes={() => [
                      { concepto: "Cuotas vencidas en la tabla", valor: num(moraVista.cuotas), nota: `${num(moraVista.clientes)} ${moraVista.clientes === 1 ? "cliente" : "clientes"}` },
                      { concepto: "Lo que falta cobrar", valor: M(moraVista.saldo, 2), signo: "=" },
                      ...(hayFiltroMora ? [{ concepto: "En total, sin filtros", valor: M(moraTotal.saldo, 2), nota: `${num(moraTotal.cuotas)} cuotas` }] : []),
                    ]}
                  />
                </span>
                <span className="fz-semana__valor">{M(moraVista.saldo)}</span>
                <span className="fz-hero__sub">
                  {moraVista.cuotas === 0
                    ? `Con estos filtros, ninguna. En total: ${num(moraTotal.cuotas)} por ${M(moraTotal.saldo)}`
                    : <>{num(moraVista.cuotas)} {moraVista.cuotas === 1 ? "cuota" : "cuotas"} · {moraVista.cuotas === 1 ? "lleva" : "la más vieja lleva"} <b>{vencidasVista[0].diasAtraso} {vencidasVista[0].diasAtraso === 1 ? "día" : "días"}</b></>}
                </span>
              </div>
            )}
            <div className="fz-mora__filtros">
              <div className="row-wrap">
                <Chip activo={atraso === 0} onClick={() => setAtraso(0)} count={enAlcance.length}>Todas</Chip>
                {UMBRALES_ATRASO.map((d) => (
                  <Chip key={d} activo={atraso === d} onClick={() => setAtraso(d)} count={enAlcance.filter((c) => c.diasAtraso >= d).length}>
                    {d}+ días
                  </Chip>
                ))}
              </div>
              <div className="row-wrap">
                {opcionesMora.servicios.length > 0 && (
                  <Filtro
                    etiqueta="Filtrar por servicio" todos="Todos los servicios" valor={servicioId ?? ""}
                    opciones={opcionesMora.servicios.map((o) => ({ valor: o.id, texto: o.nombre, cuenta: o.personas }))}
                    onCambiar={(v) => setEnURL({ servicio: v || null })}
                  />
                )}
                {opcionesMora.closers.length > 0 && (
                  <Filtro
                    etiqueta="Filtrar por closer" todos="Todos los closers" valor={closerId ?? ""}
                    opciones={opcionesMora.closers.map((o) => ({ valor: o.id, texto: o.nombre, cuenta: o.personas }))}
                    onCambiar={(v) => setEnURL({ closer: v || null })}
                  />
                )}
                {hayFiltroMora && <Button sm variante="ghost" onClick={() => setEnURL({ atraso: null, servicio: null, closer: null })}>Limpiar filtros</Button>}
              </div>
            </div>
          </div>

          <OutboardingConDeuda lista={seFueronDebiendo} puede={puedeEditar(acceso, "cuotas")} />

          {pagaronHace.length > 0 && (
            <Senales titulo="En las últimas 36 horas">
              <Senal
                tono="bien" icono={<Check size={16} />}
                titulo={pagaronHace.length === 1 ? <>Pagó <b>{pagaronHace[0].venta.contactoNombre}</b>, con {pagaronHace[0].diasTarde} {pagaronHace[0].diasTarde === 1 ? "día" : "días"} de atraso</> : <>Pagaron <b>{pagaronHace.length} cuotas vencidas</b></>}
                sub={pagaronHace.length === 1 ? undefined : pagaronHace.slice(0, 3).map((f) => f.venta.contactoNombre).join(", ")}
              >
                {pagaronHace.slice(0, 8).map((f) => (
                  <span key={f.cuota.id} className="t-sm t-muted" style={{ display: "block" }}>
                    <button type="button" className="link t-strong" onClick={() => abrirFicha(f.venta.id)}>{f.venta.contactoNombre}</button>
                    {" "}· {f.cuota.esReserva ? "reserva" : `cuota ${f.cuota.numero}`} · con {f.diasTarde} {f.diasTarde === 1 ? "día" : "días"} de atraso
                    {f.cuota.seguimientoCobro ? ` · antes figuraba «${textoDeSeguimiento(f.cuota.seguimientoCobro.estado).toLowerCase()}»` : ""}
                  </span>
                ))}
                {pagaronHace.length > 8 && <span className="t-sm t-subtle">… y {pagaronHace.length - 8} más.</span>}
              </Senal>
            </Senales>
          )}

          <Card style={{ padding: 0 }}>
            <DataTable
              alto={460}
              filas={vencidasVista.map((v) => ({ ...v, id: v.cuotaId }))}
              onFila={(c) => abrirFicha(c.ventaId)}
              etiquetaFila={(c) => `Abrir la ficha de ${c.contacto}`}
              orden={tablaCobros.orden} onOrden={tablaCobros.onOrden}
              columnas={[
                {
                  clave: "contacto", titulo: "Cliente", tipo: "primary", orden: (c) => c.contacto,
                  celda: (c) => (
                    <span style={{ display: "block", minWidth: 0 }}>
                      <span style={{ display: "block" }}>{c.contacto}</span>
                      <span className="t-sm t-subtle" style={{ display: "block", fontWeight: 400 }}>{nombreServicio(c.productoId) ?? "—"} · {c.numero === 0 ? "Reserva" : `Cuota ${c.numero}`}</span>
                    </span>
                  ),
                  pie: <strong>Total · {num(moraVista.cuotas)} {moraVista.cuotas === 1 ? "cuota" : "cuotas"}</strong>,
                },
                {
                  clave: "dias", titulo: "Atraso", orden: (c) => c.diasAtraso,
                  /* Los 30 días de tolerancia (lib/tolerancia-de-pago.ts; Liliana, 16/12): cuánto lleva y cuándo se da de baja. */
                  celda: (c) => {
                    const a = atrasoDeCuota(c.vence, diaDeNegocio(new Date().toISOString()));
                    return (
                      <span title={`Vencía el ${fechaLarga(c.vence)}. ${a.detalle}`}>
                        <Badge variante={a.tono}>{a.texto}</Badge>
                      </span>
                    );
                  },
                },
                { clave: "closer", titulo: "Closer", tipo: "secondary", orden: (c) => nombreCloser(c.closerId) ?? "~", celda: (c) => nombreCloser(c.closerId) ?? <span className="t-subtle">Sin closer</span> },
                {
                  clave: "telefono", titulo: "Teléfono", tipo: "secondary",
                  celda: (c) => {
                    const venta = e.ventas.find((x) => x.id === c.ventaId);
                    const k = venta ? contactoDeVenta(e, venta) : {};
                    return <Telefono valor={k.telefono} pais={k.pais} compacto vacio="—" />;
                  },
                },
                {
                  /* Lo que marcó el closer: contactado, no responde o que pide la baja (Aldana, 28/10). */
                  clave: "seguimiento", titulo: "Seguimiento", tipo: "secondary",
                  orden: (c) => e.cuotas.find((x) => x.id === c.cuotaId)?.seguimientoCobro?.estado ?? "~",
                  celda: (c) => {
                    const seg = e.cuotas.find((x) => x.id === c.cuotaId)?.seguimientoCobro;
                    if (!seg) return <span className="t-subtle">Sin marcar</span>;
                    const tono = tonoDeSeguimiento(seg.estado);
                    return (
                      <span title={`${seg.automatica ? "La pidió la app: 30 días sin pagar" : seg.por}${seg.nota ? `: ${seg.nota}` : ""}`}>
                        <Badge variante={tono === "danger" ? "danger" : tono === "warning" ? "warning" : "info"}>{textoDeMarca(seg)}</Badge>
                        <span className="t-sm t-subtle"> {haceCuanto(Math.max(0, Date.now() - Date.parse(seg.en)) / 3_600_000)}</span>
                      </span>
                    );
                  },
                },
                {
                  /* La bitácora del cobro (Aldana, 15/12): la última nota y, al tocarla, todas y una nueva. */
                  clave: "notas", titulo: "Notas", tipo: "secondary",
                  orden: (c) => e.cuotas.find((x) => x.id === c.cuotaId)?.notasCobro?.reduce((m, n) => (n.en > m ? n.en : m), "") ?? "",
                  celda: (c) => <CeldaNotasCobro cuota={e.cuotas.find((x) => x.id === c.cuotaId)} onAbrir={() => setNotasDe(c.cuotaId)} />,
                },
                {
                  clave: "saldo", titulo: "Saldo", tipo: "num", orden: (c) => c.saldo, celda: (c) => M(c.saldo, 2),
                  pie: <strong className="t-num">{M(moraVista.saldo, 2)}</strong>,
                  info: {
                    ayuda: "Lo que falta cobrar de cada cuota vencida (su monto menos lo ya pagado). Abajo, la suma de las cuotas de la tabla: es la misma cifra del aviso de arriba.",
                    formula: "Saldo = monto de la cuota − lo ya pagado\nTotal = suma del saldo de las cuotas de la tabla (el atraso, el servicio y el closer elegidos)",
                  },
                },
              ]}
              acciones={(c) => (
                <IconButton etiqueta="Marcar como cobrada" onClick={() => {
                  acciones.actualizar<Cuota>("cuotas", c.cuotaId, { estado: "pagada" }, `Cuota de ${c.contacto}`, `Se cobró la cuota ${c.numero} de ${c.contacto}.`);
                  toast("Cuota marcada como cobrada.");
                }}><Check size={15} /></IconButton>
              )}
              vacio={<Empty icono={<Check size={22} />} titulo={hayFiltroMora && vencidas.length > 0 ? "Ninguna con estos filtros" : "Nadie atrasado"} texto={hayFiltroMora && vencidas.length > 0 ? "Probá con otro atraso, servicio o closer." : "Todas las cuotas exigibles están cobradas. Si aparece una vencida, la vas a ver acá con los días de atraso."} />}
            />
          </Card>
          {deOtrosPeriodos && deOtrosPeriodos.cuotas > 0 && (
            <p className="t-sm t-subtle">
              Además hay {num(deOtrosPeriodos.cuotas)} {deOtrosPeriodos.cuotas === 1 ? "cuota vencida" : "cuotas vencidas"} de períodos anteriores por {M(deOtrosPeriodos.saldo)}:
              se resuelven en el cierre de su mes. <Link href="/finanzas/detalle?seccion=cobros" className="link">Ver todas las cuotas vencidas</Link>.
            </p>
          )}
        </div>
      )}

      {/* ---------------- Comisión del procesador, cobro por cobro ---------------- */}
      {vista === "procesadores" && <CobrosProcesador e={e} mes={mes} />}

      {/* ---------------- Gastos ---------------- */}
      {vista === "gastos" && (
        <ListaGastos
          e={e} mes={mes}
          onNuevo={() => setAsistente({ gasto: null })}
          onVer={(g) => setVerId(g.id)}
          onEditar={(g) => setAsistente({ gasto: gastoQueManda(e.gastos, g) })}
          onBorrar={(g) => setBorrar(g)}
        />
      )}

      {/* ---------------- Gastos fijos: la propuesta de cada mes, para aprobar ---------------- */}
      {vista === "fijos" && <GastosFijos e={e} />}

      {/* ---------------- Software: qué se paga, qué se dio de baja y si volvió a cobrar ---------------- */}
      {vista === "software" && <SoftwareVista e={e} onVerGasto={(g) => setVerId(g.id)} />}

      {/* ---------------- Devoluciones ---------------- */}
      {vista === "devoluciones" && <ListaDevoluciones e={e} mes={mes} />}

      {/* ---------------- Comisiones ---------------- */}
      {vista === "comisiones" && (
        <div className="stack-4">
          <Card>
            <CardHead
              titulo="Cómo comisiona cada uno"
              sub={`El % que cobra hoy cada persona de lo que entra de sus ventas, neto de procesador. Puede ser distinto según el servicio. Si un % cambió, cada cobro de abajo va con el que valía ese día.${esDueno ? "" : " Los % los cambian los dueños, en Equipo y honorarios."}`}
              acciones={esDueno ? <Link href="/equipo?seccion=comisiones" className="hk-btn hk-btn--secondary hk-btn--sm">Cambiar los %</Link> : undefined}
            />
            <CuadroComisiones e={e} />
          </Card>

          <Plegable titulo="Cómo se calcula">
            Cada uno cobra sobre el <strong>cash collected neto de procesador</strong>, no sobre el profit:
            si entraron US$ 1.000 por Stripe, la base es 1.000 − 2,9% y sobre eso va su porcentaje, que es
            el del cuadro: el del servicio vendido si tiene uno propio, o el general. El director cobra con
            la misma base. Si la venta figura a nombre de <strong>Yari</strong>, no comisiona nadie. Desde
            el día en que alguien dejó el equipo no cobra más, y si sus cuotas pasaron a otro closer (en
            Equipo, en su ficha), lo que se cobre de ellas es del que las heredó.
            {reglaDeCierre(e.ajustes).descuenta && (
              <> Con el descuento por cierre del día prendido (Ajustes → CRM), la comisión del closer de las ventas que salieron de un día en
              que no cargó el cierre ese mismo día no se paga: figura en cero y dice cuánto se descontó.</>
            )}
          </Plegable>

          <Card style={{ padding: 0 }}>
            <DataTable
              alto={460}
              filas={comisiones}
              orden={tablaComisiones.orden} onOrden={tablaComisiones.onOrden}
              columnas={[
                {
                  clave: "closer", titulo: "Venta", tipo: "primary", orden: (c) => c.closerNombre,
                  celda: (c) => {
                    const v = e.ventas.find((x) => x.id === c.ventaId);
                    return (
                      <span style={{ display: "block", minWidth: 0 }}>
                        <span style={{ display: "block" }}>{v?.contactoNombre ?? "—"}</span>
                        <span className="t-sm t-subtle" style={{ display: "block", fontWeight: 400 }}>{c.closerNombre}{c.heredadaDe ? ` (cuotas heredadas de ${c.heredadaDe})` : ""} · {e.productos.find((x) => x.id === c.productoId)?.nombre ?? "—"}{c.devueltoRestado ? ` · ${notaDeLoDevuelto(M(c.devueltoRestado), true)}` : ""}</span>
                      </span>
                    );
                  },
                },
                { clave: "cobrado", titulo: "Cobrado", tipo: "num", orden: (c) => c.cobradoEnMes, celda: (c) => M(c.cobradoEnMes) },
                { clave: "neto", titulo: "Neto", tipo: "num", orden: (c) => c.netoProcesador, celda: (c) => M(c.netoProcesador) },
                {
                  clave: "tasa", titulo: "% closer", tipo: "num", orden: (c) => c.tasaCloser,
                  celda: (c) => c.sinComision || !c.closerId ? "—" : <span title="El % del closer en este servicio">{tasaTexto(c.tasaCloser)}</span>,
                },
                {
                  clave: "comiCloser", titulo: "Closer", tipo: "num", orden: (c) => c.comisionCloser,
                  celda: (c) => c.sinComision ? <span className="t-subtle">Sin comisión</span>
                    : c.descuentoCierre
                      ? (
                        <span title="Esta venta salió de una llamada de un día en que no se cargó el cierre ese mismo día: la comisión no se paga (Ajustes → CRM).">
                          {M(c.comisionCloser, 2)} <Badge variante="warning">−{M(c.descuentoCierre, 2)} por cierre del día</Badge>
                        </span>
                      )
                      : c.porRechazo
                        ? (
                          <span title="El comprobante de algún cobro de esta venta está rechazado: eso no le comisiona al closer hasta que lo corrija.">
                            {M(c.comisionCloser, 2)} <Badge variante="danger">−{M(c.porRechazo.comision, 2)} comprobante rechazado</Badge>
                          </span>
                        )
                        : M(c.comisionCloser, 2),
                },
                { clave: "comiDir", titulo: "Director", tipo: "num", orden: (c) => c.comisionDirector, celda: (c) => c.sinComision ? "—" : M(c.comisionDirector, 2) },
              ]}
              vacio={<Empty icono={<Wallet size={22} />} titulo={`Sin cobros en ${mes.etiqueta}`} texto="Cuando entre un pago, la comisión de quien cerró esa venta aparece acá calculada." />}
            />
          </Card>

          <div className="grid-2">
            <Card>
              <CardHead titulo="Reparto del profit" sub="Growth partner y socio cobran sobre el resultado operativo." />
              <dl className="dl">
                <dt>Resultado operativo</dt><dd className="t-num">{M(p.operativoCC)}</dd>
                <dt>Growth partner</dt><dd className="t-num">{M(p.growth)}</dd>
                <dt>Socio</dt><dd className="t-num">{M(p.socio)}</dd>
                <dt>Queda</dt><dd className="t-num t-strong">{M(p.operativoCC - p.growth - p.socio)}</dd>
              </dl>
              <p className="t-sm t-subtle" style={{ margin: "var(--space-3) 0 0" }}>
                El growth partner no comisiona las ventas <strong>excluidas de marketing</strong> (eventos y conocidos). Lo del socio, que cobra distinto
                según el producto, todavía está como un 10% parejo: falta definirlo.
              </p>
            </Card>
            <Card>
              <CardHead titulo="Setters y referidores" sub="Un porcentaje de lo que entró post pasarelas, como todas las comisiones." />
              {setRef.porPersona.length === 0 ? (
                <p className="t-sm t-subtle">Ninguna venta con setter o referidor cobró en {mes.etiqueta}.</p>
              ) : (
                <dl className="dl">
                  {setRef.porPersona.map((x) => (
                    <React.Fragment key={x.nombre}><dt>{x.nombre}</dt><dd className="t-num">{M(x.total, 2)}</dd></React.Fragment>
                  ))}
                  <dt>Total</dt><dd className="t-num t-strong">{M(setRef.setter + setRef.referidor, 2)}</dd>
                </dl>
              )}
              <p className="t-sm t-subtle" style={{ margin: "var(--space-3) 0 0" }}>
                No se resta dos veces: lo que se les paga entra al estado de resultados como gasto (Setters, Referidores).
              </p>
            </Card>
          </div>
        </div>
      )}

      {notasDe && (() => {
        const c = e.cuotas.find((x) => x.id === notasDe);
        const v = c ? e.ventas.find((x) => x.id === c.ventaId) : undefined;
        return (
          <NotasDeCobro cuotaId={notasDe} puede={puedeEditar(acceso, "cuotas")} onCerrar={() => setNotasDe(null)}
            titulo={`Notas · ${v?.contactoNombre ?? "Cuota"}`}
            sub={c ? `${c.esReserva ? "Reserva" : `Cuota ${c.numero}`} · ${nombreServicio(v?.productoId) ?? "—"}` : undefined} />
        );
      })()}

      {/* ---------------- Ficha, alta y edición de gastos ---------------- */}
      {gVista && !asistente && (
        <FichaGasto
          gasto={gVista} e={e}
          onCerrar={() => setVerId(null)}
          onEditar={() => setAsistente({ gasto: gastoQueManda(e.gastos, gVista) })}
          onVer={setVerId}
          onBorrar={() => setBorrar(gVista)}
        />
      )}

      {asistente && (
        <AsistenteGasto
          gasto={asistente.gasto}
          onCerrar={() => setAsistente(null)}
          onListo={(g, editado) => {
            setAsistente(null);
            const t = new Date(g.fecha).getTime();
            if (t < mes.desde.getTime() || t > mes.hasta.getTime()) {
              toast(`${editado ? "Gasto guardado" : "Gasto cargado"}. Es del ${fechaLarga(g.fecha)}: no entra en el período que estás mirando.`, "info");
            } else {
              toast(editado ? "Gasto actualizado." : `Gasto cargado: ${g.concepto}.`);
            }
          }}
        />
      )}

      <Confirmar
        abierto={borrar !== null} onCerrar={() => setBorrar(null)}
        titulo={borrar?.grupo === "retiro" ? "¿Eliminar este retiro?" : "¿Eliminar este gasto?"}
        texto={borrar?.grupo === "retiro" ? cartelDeBorrarRetiro(borrar, e.procesadores).texto : textoDeBorrarGasto(borrar)}
        onConfirmar={() => {
          if (!borrar) return;
          acciones.eliminar("gastos", borrar.id, borrar.concepto);
          if (verId === borrar.id) setVerId(null);
          toast(borrar.grupo === "retiro" ? "Retiro eliminado." : "Gasto eliminado.");
        }}
      />
    </div>
  );
}
