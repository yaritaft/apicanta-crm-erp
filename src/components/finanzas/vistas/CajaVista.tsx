"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRightLeft, Check, ChevronRight, HandCoins, Landmark, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { CabeceraVista } from "@/components/finanzas/vistas/CabeceraVista";
import { Ayuda, Badge, Button, Card, CardHead, Empty, Field, IconButton, Input, Select, Textarea } from "@/components/ui/ui";
import { InputMonto } from "@/components/ui/InputMonto";
import { InfoMetrica } from "@/components/ui/InfoMetrica";
import { Cascada, Medidor, Plegable, type PasoCascada } from "@/components/finanzas/visual/visual";
import { DataTable } from "@/components/ui/DataTable";
import { Confirmar, Modal, ModalForm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { acciones, nuevoId, refrescarSiHaceRato, useEstado } from "@/lib/store";
import { cuentasConSaldo, deLaUnificada } from "@/lib/cuenta-unificada";
import { fechaLarga, money, num } from "@/lib/format";
import { aMonedaBase, escribirMonto, fechaDePago, leerMonto } from "@/lib/gastos";
import {
  MESES_DE_COLCHON, cajaEsperada, cobrosSinVenta, detalleDeSaldo, enOtros, monedasDelSaldo, runway, totalDelDetalle, ultimoArqueo, type MovimientoCaja,
} from "@/lib/caja";
import "./arqueo-detalle.css";
import { arqueoVivo, cuentasDelArqueo, detalleDelArqueo, esperadoDelArqueo } from "@/lib/arqueo";
import { pistaDe, resumenDePorQue, toleranciaDe } from "@/lib/por-que-no-da";
import { PorQueNoDa } from "@/components/finanzas/PorQueNoDa";
import { cambioDeLlegada, conLlegadasDichas, estabaEnCamino, pasesParaPreguntar, pistasDeLlegada, rutaDe, saldosEsperados } from "@/lib/traspasos";
import { controlarSaldos, cuentaConMovimientos, quePasa, saldoParaElArqueo, textoDeLoDisponible, textoDeLoPendiente, TOLERANCIA_DE_SALDO, type ControlDeSaldos } from "@/lib/saldos-reales";
import { traerMovimientosDelBanco, traerSaldosReales } from "@/lib/saldos-cliente";
import { cruzarConLaApp, llegadasQueVioElBanco, type MovimientoCruzado } from "@/lib/movimientos-del-banco";
import { useSaldosReales, type LecturaDeSaldos } from "@/lib/useSaldosReales";
import { SaldosVista } from "@/components/finanzas/vistas/SaldosVista";
import { nube } from "@/lib/supabase";
import { finDelDiaDeNegocio } from "@/lib/dia-negocio";
import type { Arqueo, EstadoApp, Gasto, Moneda, Procesador, SaldoCuenta, Traspaso } from "@/lib/types";
import { CopiarLink } from "@/components/ui/Filtros";
import { FormTraspaso, PasesEntreCuentas } from "@/components/finanzas/PasesEntreCuentas";
import { PlataEnCamino } from "@/components/finanzas/PlataEnCamino";
import { MovimientosDeLaCuenta } from "@/components/finanzas/MovimientosDeLaCuenta";
import { useTablaURL } from "@/lib/useParamsURL";
import { FichaGasto } from "@/components/finanzas/FichaGasto";
import { AsistenteGasto } from "@/components/finanzas/AsistenteGasto";
import { cartelDeBorrarRetiro, cuentaDelRetiro, retirosParecidos } from "@/lib/retiros";
import { AvisoRetiroParecido } from "@/components/finanzas/AvisoRetiroParecido";

/* ==================================================================
   Caja: cuánta plata hay de verdad, cuántos meses de vida le da al
   negocio y si las cuentas dan (lib/caja.ts).

   Yari: "una vez por semana la asistente de finanzas me decía: ¿cuánta
   plata tenés en Trust? Y así hacía el arqueo". Acá se cuenta cada cuenta
   (las que tienen API y las que no) y la app lo compara con lo que
   esperaba.

   La plata que pasa de una cuenta a otra (lib/traspasos.ts) no mueve el
   total, pero sí lo que tendría que haber en cada una: con los
   movimientos entre cuentas cargados, el arqueo lo dice cuenta por cuenta.
   ================================================================== */

const hoyIso = () => new Date().toISOString();
const diaAr = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10);

export function CajaVista({ embebido = false, rangoFijo }: {
  embebido?: boolean;
  /* Adentro de un paso: los movimientos entre cuentas son sólo los de esos días. */
  rangoFijo?: { desde: string; hasta: string };
}) {
  const e = useEstado();
  const toast = useToast();
  const mon = e.ajustes.monedaBase;
  const M = (n: number, d = 0) => money(n, mon, d);
  /* Los saldos reales se leen una vez: los usan los Saldos de arriba y el Control de saldos. */
  const lectura = useSaldosReales();
  /* «traer»: el arqueo se abre ya con los saldos reales leídos de las cuentas. */
  const [arqueando, setArqueando] = useState<false | "vacio" | "traer">(false);
  const [retirando, setRetirando] = useState(false);
  /* Un retiro ya cargado: verlo, corregirlo o borrarlo (antes la tabla no dejaba tocar nada). */
  const [retiroVer, setRetiroVer] = useState<string | null>(null);
  const [retiroEditar, setRetiroEditar] = useState<Gasto | null>(null);
  const [retiroBorrar, setRetiroBorrar] = useState<Gasto | null>(null);
  /* El movimiento entre cuentas que se corrige, o uno nuevo. */
  const [pase, setPase] = useState<Traspaso | "nuevo" | null>(null);
  const [ver, setVer] = useState<Arqueo | null>(null);
  const [borrar, setBorrar] = useState<Arqueo | null>(null);
  /* El orden de cada cuadro va en el link: ?orden-arqueos y ?orden-retiros. */
  const tablaArqueos = useTablaURL("arqueos", { clave: "fecha", desc: true }, ["fecha", "total", "esperado", "dif", "por"]);
  const tablaRetiros = useTablaURL("retiros", { clave: "fecha", desc: true }, ["fecha", "cuenta", "monto", "concepto"]);

  const ultimo = ultimoArqueo(e);
  const mov = useMemo(() => (ultimo ? cajaEsperada(e, ultimo, hoyIso()) : null), [e, ultimo]);
  const sinVentaHoy = useMemo(() => cobrosSinVenta(e, ultimo?.fecha ?? null, hoyIso()), [e, ultimo]);
  const caja = mov?.esperado ?? null;
  const vida = useMemo(() => runway(e, caja ?? 0), [e, caja]);
  const arqueos = useMemo(() => [...(e.arqueos ?? [])].sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha)), [e.arqueos]);
  /* La diferencia de cada arqueo con los datos de hoy: si se cargó lo que faltaba, se mueve sola (lib/arqueo.ts). */
  const vivos = useMemo(() => new Map(arqueos.map((a) => [a.id, arqueoVivo(e, a)])), [e, arqueos]);
  const retiros = useMemo(
    () => e.gastos.filter((g) => g.grupo === "retiro").sort((a, b) => +new Date(fechaDePago(b)) - +new Date(fechaDePago(a))),
    [e.gastos],
  );
  const anio = new Date().getFullYear();
  const retiroVerGasto = retiroVer ? e.gastos.find((g) => g.id === retiroVer) ?? null : null;
  const retirosDelAnio = retiros.filter((g) => new Date(fechaDePago(g)).getFullYear() === anio).reduce((a, g) => a + g.monto, 0);

  return (
    <div className="stack-5">
      <CabeceraVista embebido={embebido}
        titulo="Caja"
        acciones={
          <>
            <CopiarLink variante="ghost" />
            <Button sm variante="ghost" icono={<ArrowRightLeft size={15} />} onClick={() => setPase("nuevo")}>Movimiento entre cuentas</Button>
            <Button sm variante="ghost" icono={<HandCoins size={15} />} onClick={() => setRetirando(true)}>Registrar retiro</Button>
            <Button variante="primary" icono={<Plus size={16} />} onClick={() => setArqueando("vacio")}>Hacer un arqueo</Button>
          </>
        }
      />

      <SaldosVista e={e} lectura={lectura} rangoFijo={rangoFijo} />

      {!ultimo ? (
        <Card>
          <Empty
            icono={<Landmark size={22} />} titulo="Todavía no hay ningún arqueo"
            texto="Contá cuánto hay hoy en cada cuenta (Stripe, Mercury, Trust, la Financiera, el efectivo) y cargalo. Ese es el punto de partida: desde ahí la app sabe cuánto tendría que haber y te avisa si no da."
            accion={<Button variante="primary" icono={<Plus size={16} />} onClick={() => setArqueando("vacio")}>Hacer el primer arqueo</Button>}
          />
        </Card>
      ) : (
        <section className="fz-hero" aria-label="La plata hoy">
          <div>
            <span className="fz-hero__etiqueta">
              Caja esperada hoy
              <InfoMetrica
                titulo="Caja esperada hoy" periodo={`desde el arqueo del ${fechaLarga(ultimo.fecha)}`}
                ayuda="Cuánta plata tendría que haber hoy entre todas las cuentas, partiendo de lo que se contó en el último arqueo. Si al contar no da, falta cargar un gasto, una venta o un cobro."
                formula={"Caja del último arqueo + lo que estaba en camino entre cuentas + lo cobrado − las devoluciones − procesadores − gastos pagados − pagos al equipo − retiros del dueño\nLo cobrado menos las devoluciones es el Cash Collected (CC) del período.\nUn gasto cuenta el día que se pagó, no el mes al que corresponde (ese es del estado de resultados).\nLo del equipo resta el día que se le paga: las comisiones y la liquidación que todavía no se pagaron siguen en las cuentas."}
                componentes={mov ? () => [
                  { concepto: "Caja del último arqueo", valor: M(mov.inicial, 2) },
                  { concepto: "Estaba en camino al contarlo", valor: M(mov.enCaminoAntes, 2), signo: "+" },
                  { concepto: "Cobrado (lo que entró por las cuentas)", valor: M(mov.cobrado, 2), signo: "+" },
                  ...(mov.devoluciones ? [{ concepto: "Devoluciones a clientes", valor: M(mov.devoluciones, 2), signo: "−" as const, nota: "la comisión de la pasarela no vuelve" }] : []),
                  { concepto: "Procesadores de pago", valor: M(mov.procesador, 2), signo: "−" },
                  { concepto: "Gastos pagados (directos, operativos y honorarios)", valor: M(mov.gastos, 2), signo: "−", nota: "cuentan el día que se pagaron" },
                  { concepto: "Pagos al equipo", valor: M(mov.equipo, 2), signo: "−", nota: "el día que salieron de la cuenta" },
                  { concepto: "Retiros del dueño", valor: M(mov.retiros, 2), signo: "−" },
                  { concepto: "Caja esperada", valor: M(mov.esperado, 2), signo: "=" },
                ] : undefined}
              />
            </span>
            <span className="fz-hero__valor">{M(caja ?? 0)}</span>
            <p className="fz-hero__sub">Último arqueo: <b>{M(ultimo.total)}</b> el {fechaLarga(ultimo.fecha)}</p>
            {mov && mov.enCamino > 0 && <p className="fz-hero__sub">{M(mov.enCamino)} en camino entre cuentas</p>}
            {retirosDelAnio > 0 && (
              <p className="fz-hero__sub" title="Plata que el dueño sacó de la caja este año. No es un gasto del negocio: no resta del profit, sí de la caja.">Retiros de {anio}: <b>{M(retirosDelAnio)}</b></p>
            )}
          </div>
          <div className="fz-hero__der">
            <div className="fz-vida">
              <span className="fz-hero__etiqueta">
                Meses de vida
                <InfoMetrica
                  titulo="Meses de vida" periodo={`promedio de ${vida.meses}`}
                  ayuda="Cuántos meses aguanta el negocio sin vender nada con la plata que hay. Yari apunta a tener seis."
                  formula={"Caja esperada ÷ Lo que cuesta un mes sin vender\n(gastos operativos + honorarios del CEO, promedio de los últimos tres meses cerrados)"}
                  ejemplo="Con US$ 90.000 en caja y gastos de US$ 15.000 por mes: 90.000 ÷ 15.000 = 6 meses de vida."
                  componentes={vida.mesesDeVida === null ? undefined : () => [
                    { concepto: "Caja esperada", valor: M(caja ?? 0, 2) },
                    { concepto: "Lo que cuesta un mes sin vender", valor: M(vida.gastoMensual, 2), signo: "÷" },
                    { concepto: "Meses de vida", valor: num(vida.mesesDeVida!, 1), signo: "=" },
                  ]}
                />
              </span>
              <Medidor
                valor={vida.mesesDeVida === null ? "—" : num(vida.mesesDeVida, 1)} unidad={`de ${MESES_DE_COLCHON} meses`} etiqueta="Meses de vida contra el objetivo"
                parte={(vida.mesesDeVida ?? 0) / MESES_DE_COLCHON} tono={(vida.mesesDeVida ?? 0) >= MESES_DE_COLCHON ? "bien" : "alerta"}
                desde={`Un mes sin vender cuesta ${M(vida.gastoMensual)}`}
                hasta={`Colchón: ${M(vida.colchon)}`}
              />
            </div>
            <div className="fz-vida__falta" title={vida.excedente >= 0 ? "Lo que sobra de la caja después de guardar el colchón." : "Lo que falta para tener el colchón."}>
              {vida.excedente >= 0
                ? <>Se pueden retirar <b>{M(vida.excedente)}</b> sin tocar el colchón</>
                : <>Faltan <b>{M(Math.abs(vida.excedente))}</b> para llegar al colchón</>}
            </div>
          </div>
        </section>
      )}

      {ultimo && mov && <Movimiento mov={mov} M={M} sinVenta={sinVentaHoy} />}

      <ControlDeSaldosCard e={e} lectura={lectura} onArquear={() => setArqueando("traer")} />

      <PasesEntreCuentas e={e} rango={rangoFijo} plegable={!embebido} onNuevo={() => setPase("nuevo")} onEditar={(t) => setPase(t)} />

      <Card style={{ padding: 0 }}>
        <div className="fz-cabtabla">
          <div className="fz-cabtabla__tit">
            <h2 className="card-head__title">Arqueos</h2>
            <InfoMetrica titulo="Arqueos" ayuda="Cada vez que se contó la plata. La diferencia es contra lo que la app espera para ese día con los datos de hoy: si no da, falta cargar un gasto, una venta o un cobro, y al cargarlo se mueve sola. «hoy» marca las que cambiaron desde que se guardaron." />
          </div>
        </div>
        <DataTable
          filas={arqueos}
          orden={tablaArqueos.orden} onOrden={tablaArqueos.onOrden}
          onFila={(a) => setVer(a)}
          etiquetaFila={(a) => `Ver el arqueo del ${fechaLarga(a.fecha)}`}
          columnas={[
            { clave: "fecha", titulo: "Fecha", tipo: "primary", orden: (a) => a.fecha, celda: (a) => fechaLarga(a.fecha) },
            { clave: "total", titulo: "Contado", tipo: "num", orden: (a) => a.total, celda: (a) => M(a.total) },
            { clave: "esperado", titulo: "Esperado", tipo: "num", orden: (a) => vivos.get(a.id)?.esperado ?? 0, celda: (a) => { const v = vivos.get(a.id)!; return v.esperado === null ? <span className="t-subtle">Punto de partida</span> : M(v.esperado); } },
            { clave: "dif", titulo: "Diferencia", tipo: "num", orden: (a) => vivos.get(a.id)?.diferencia ?? 0, celda: (a) => {
              const v = vivos.get(a.id)!;
              return (
                <span title={v.cambio ? `Con los datos de hoy. Al guardarlo daba ${v.guardada.diferencia === null ? "—" : `${v.guardada.diferencia > 0 ? "+" : "−"}${M(Math.abs(v.guardada.diferencia))}`}: desde entonces se cargó o se corrigió algo de esas fechas.` : undefined}>
                  <Diferencia d={v.diferencia} M={M} da={v.porque.da} />{v.cambio && <span className="t-sm t-subtle" data-arqueo="recalculado"> · hoy</span>}
                  {v.porque.partidas.length > 0 && <span className="t-sm t-subtle porque__resumen" title={resumenDePorQue(v.porque, (m, mo) => money(m, mo), 9)}>{v.porque.partidas[0].nombre}{v.porque.partidas.length > 1 ? ` y ${v.porque.partidas.length - 1} más` : ""}</span>}
                </span>
              );
            } },
            { clave: "por", titulo: "Lo cargó", tipo: "secondary", orden: (a) => a.por ?? "", celda: (a) => a.por ?? "—" },
          ]}
          acciones={(a) => <IconButton etiqueta="Borrar el arqueo" onClick={() => setBorrar(a)}><Trash2 size={15} /></IconButton>}
          vacio={<p className="t-sm t-muted" style={{ padding: 16 }}>Sin arqueos todavía.</p>}
        />
      </Card>

      {retiros.length > 0 && <Card style={{ padding: 0 }}>
        <div style={{ padding: "var(--space-4) var(--space-4) 0" }}>
          <CardHead titulo="Retiros del dueño" sub="La plata que sale de la caja y no es un gasto del negocio (el retiro de fin de año): no resta del profit, sí de la caja." />
        </div>
        <DataTable
          filas={retiros}
          orden={tablaRetiros.orden} onOrden={tablaRetiros.onOrden}
          columnas={[
            { clave: "fecha", titulo: "Fecha", tipo: "primary", orden: (g) => fechaDePago(g), celda: (g) => fechaLarga(fechaDePago(g)) },
            /* La cuenta y el monto primero: «Retiro de beneficios» es casi siempre el mismo y en el celular no queda lugar para todo. */
            { clave: "cuenta", titulo: "Cuenta", tipo: "secondary", orden: (g) => cuentaDelRetiro(g, e.procesadores), celda: (g) => cuentaDelRetiro(g, e.procesadores) },
            { clave: "monto", titulo: "Monto", tipo: "num", orden: (g) => g.monto, celda: (g) => M(g.monto, 2) },
            { clave: "concepto", titulo: "Concepto", tipo: "secondary", orden: (g) => g.concepto, celda: (g) => g.concepto },
          ]}
          onFila={(g) => setRetiroVer(g.id)} etiquetaFila={(g) => `Ver el retiro del ${fechaLarga(fechaDePago(g))} de ${cuentaDelRetiro(g, e.procesadores)}`}
          acciones={(g) => (
            <>
              <IconButton etiqueta="Editar" onClick={() => setRetiroEditar(g)}><Pencil size={15} /></IconButton>
              <IconButton etiqueta="Eliminar" onClick={() => setRetiroBorrar(g)}><Trash2 size={15} /></IconButton>
            </>
          )}
          vacio={<p className="t-sm t-muted" style={{ padding: 16 }}>Sin retiros cargados.</p>}
        />
      </Card>}

      <Plegable titulo="Cómo se calcula">
        La caja esperada parte del último arqueo y le suma lo cobrado, menos procesadores, los gastos pagados (cada uno
        el día que se pagó, aunque corresponda a otro mes del estado de resultados), los pagos al equipo y los retiros.
        Lo del equipo resta una sola vez, el día que la plata sale de la cuenta: las comisiones de closers y director, el
        growth partner, el socio y lo que deja el cierre de la liquidación son del estado de resultados, y mientras no se
        pagan siguen en las cuentas. Los meses de vida son la caja sobre lo que cuesta un
        mes sin vender (gastos operativos y honorarios del CEO: sueldos, ads, software). Un movimiento entre cuentas
        no cambia el total: sólo lo que tendría que haber en cada cuenta, y lo que costó el pase, que va como gasto.
        Mientras la plata viaja de una cuenta a otra sigue siendo de la caja, pero no está en ninguna: por eso el
        arqueo la descuenta de lo que tiene que dar al contar.
      </Plegable>

      {arqueando && <NuevoArqueo e={e} traerAlAbrir={arqueando === "traer"} onCerrar={() => setArqueando(false)} onListo={(a) => {
        setArqueando(false);
        toast(a.diferencia === null || a.diferencia === undefined ? "Arqueo guardado: es el punto de partida."
          : arqueoVivo(e, a).porque.da ? "Arqueo guardado: las cuentas dan." : `Arqueo guardado: ${a.diferencia > 0 ? "sobran" : "faltan"} ${M(Math.abs(a.diferencia))}.`);
      }} />}
      {pase && (
        <FormTraspaso
          e={e} traspaso={pase === "nuevo" ? null : pase} onCerrar={() => setPase(null)}
          onListo={(mensaje) => { setPase(null); toast(mensaje); }}
        />
      )}
      {retirando && <NuevoRetiro e={e} onCerrar={() => setRetirando(false)} onListo={() => { setRetirando(false); toast("Retiro registrado."); }} />}
      {retiroVerGasto && !retiroEditar && (
        <FichaGasto
          gasto={retiroVerGasto} e={e}
          onCerrar={() => setRetiroVer(null)}
          onEditar={() => setRetiroEditar(retiroVerGasto)}
          onBorrar={() => setRetiroBorrar(retiroVerGasto)}
        />
      )}
      {retiroEditar && (
        <AsistenteGasto
          gasto={retiroEditar}
          onCerrar={() => setRetiroEditar(null)}
          onListo={() => { setRetiroEditar(null); toast("Retiro actualizado."); }}
        />
      )}
      <Confirmar
        abierto={retiroBorrar !== null} onCerrar={() => setRetiroBorrar(null)} confirmarTexto="Eliminar el retiro"
        titulo="¿Eliminar este retiro?"
        texto={retiroBorrar ? cartelDeBorrarRetiro(retiroBorrar, e.procesadores).texto : ""}
        onConfirmar={() => {
          if (!retiroBorrar) return;
          acciones.eliminar("gastos", retiroBorrar.id, retiroBorrar.concepto);
          if (retiroVer === retiroBorrar.id) setRetiroVer(null);
          toast("Retiro eliminado.");
        }}
      />
      {ver && <VerArqueo e={e} a={ver} onCerrar={() => setVer(null)} />}
      <Confirmar
        abierto={borrar !== null} onCerrar={() => setBorrar(null)} confirmarTexto="Borrar el arqueo"
        titulo="¿Borrar este arqueo?" texto={`Se borra el arqueo del ${borrar ? fechaLarga(borrar.fecha) : ""}. La caja esperada vuelve a partir del anterior.`}
        onConfirmar={() => { if (borrar) { acciones.borrarArqueo(borrar.id); toast("Arqueo borrado."); } }}
      />
    </div>
  );
}

function Diferencia({ d, M, da }: { d?: number | null; M: (n: number, dec?: number) => string; da?: boolean }) {
  if (d === null || d === undefined) return <span className="t-subtle">—</span>;
  /* El total da porque lo que sobra en una cuenta falta en otra: no es lo mismo que dar. */
  if (da === false && Math.abs(d) < 1) return <Badge variante="warning">Se compensan</Badge>;
  if (da || Math.abs(d) < 1) return <Badge variante="success">Da</Badge>;
  return <Badge variante={d < 0 ? "danger" : "warning"}>{d > 0 ? "Sobran " : "Faltan "}{M(Math.abs(d))}</Badge>;
}

function Movimiento({ mov, M, sinVenta }: { mov: MovimientoCaja; M: (n: number, d?: number) => string; sinVenta?: { n: number; monto: number } }) {
  const restas: [string, string, number, string?][] = [
    ["devoluciones", "Devoluciones a clientes", mov.devoluciones, "La plata devuelta; la comisión de la pasarela no vuelve"],
    ["procesador", "Procesadores", mov.procesador],
    ["gastos", "Gastos pagados", mov.gastos, "Directos, operativos y honorarios del CEO, el día que se pagaron"],
    ["equipo", "Pagos al equipo", mov.equipo, "Sueldos y comisiones, el día que salieron de la cuenta"],
    ["retiros", "Retiros del dueño", mov.retiros],
  ];
  const debido = mov.comisiones + mov.reparto + mov.liquidacion;
  const pasos: PasoCascada[] = [
    { id: "inicial", nombre: "Último arqueo", valor: mov.inicial, texto: M(mov.inicial), tipo: "base" },
    ...(mov.enCaminoAntes ? [{ id: "camino", nombre: "Estaba en camino al contar", valor: mov.enCaminoAntes, texto: `+${M(mov.enCaminoAntes)}`, tipo: "suma" as const, ayuda: "Había salido de una cuenta y no había llegado a la otra" }] : []),
    { id: "cobrado", nombre: "Cobrado", valor: mov.cobrado, texto: `+${M(mov.cobrado)}`, tipo: "suma", ayuda: "Todo lo que entró por las cuentas" },
    ...restas.filter(([, , n]) => Math.abs(n) >= 0.5).map(([id, nombre, n, ayuda]): PasoCascada => ({ id, nombre, valor: -n, texto: M(-n), tipo: "resta", ayuda })),
    { id: "esperado", nombre: "Caja esperada hoy", valor: mov.esperado, texto: M(mov.esperado), tipo: "total" },
    ...(mov.enCamino > 0 ? [{ id: "encuentas", nombre: "Al contar las cuentas tiene que dar", valor: mov.enCuentas, texto: M(mov.enCuentas), tipo: "total" as const, ayuda: "Lo que salió de una cuenta y todavía no llegó a la otra no está en ninguna" }] : []),
  ];
  return (
    <Card>
      <div className="fz-cabtabla fz-cabtabla--suelta">
        <div className="fz-cabtabla__tit">
          <h2 className="card-head__title">Qué pasó con la plata desde el {fechaLarga(mov.desde)}</h2>
          <InfoMetrica titulo="Desde el último arqueo" ayuda="Lo que la app sabe que pasó con la plata. Si al contar no da, lo que falta está acá." />
        </div>
      </div>
      <Cascada pasos={pasos} etiqueta="Del último arqueo a la caja esperada" />
      {debido >= 1 && (
        <p className="t-sm t-subtle" style={{ margin: "var(--space-3) 0 0" }} data-caja="debido-al-equipo"
          title="Las comisiones de closers y director que Finanzas calcula de cada cobro, el growth partner y el socio, y lo que dejó el cierre de la liquidación. Son del estado de resultados: de la caja salen el día que se pagan, con el pago cargado desde su cuenta.">
          Lo del equipo de estas fechas ({M(debido)}) no se resta hasta que se paga: mientras tanto sigue en las cuentas.
        </p>
      )}
      {sinVenta && sinVenta.n > 0 && (
        <p className="t-sm t-subtle" style={{ margin: "var(--space-3) 0 0" }} title="Están en la cuenta pero no en «Cobrado» hasta que se concilien. Si al contar sobra plata, puede ser esto.">
          Además {sinVenta.n === 1 ? "hay 1 cobro" : `hay ${sinVenta.n} cobros`} por {M(sinVenta.monto)} sin su venta cargada: si al contar sobra plata, puede ser esto.
        </p>
      )}
    </Card>
  );
}

/* ---------- Control de saldos: lo que hay de verdad contra lo que la app esperaba ----------
   Aldana (20/10): si el saldo real de una cuenta se puede leer solo, que la app lo compare con lo que esperaba y avise: si no da,
   falta cargar algo (un gasto, un retiro, un cobro, un movimiento entre cuentas). Se lee al abrir la Caja y a pedido. */

function ControlDeSaldosCard({ e, lectura, onArquear }: { e: EstadoApp; lectura: LecturaDeSaldos; onArquear: () => void }) {
  const estado = lectura;
  const leer = lectura.leer;
  const control: ControlDeSaldos | null = useMemo(
    () => (estado.resp && estado.cuando ? controlarSaldos(e, estado.resp.saldos, estado.cuando) : null),
    [e, estado.resp, estado.cuando],
  );
  /* Qué movió de verdad una cuenta desde el último arqueo: lo que falta cargar es lo que hace que el saldo no dé. */
  const [verCuenta, setVerCuenta] = useState<string | null>(null);
  const desdeElArqueo = ultimoArqueo(e)?.fecha ?? new Date(Date.now() - 14 * 86400000).toISOString();
  if (!nube) return null;

  const nombre = (id: string) => e.procesadores.find((p) => p.id === id)?.nombre ?? id;
  const resp = estado.resp;
  const hora = estado.cuando ? new Date(estado.cuando).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" }) : "";
  const cuentasQueNoDan = control ? control.filas.filter((f) => f.lectura === "sobra" || f.lectura === "falta") : [];

  return (
    <Card style={{ padding: 0 }}>
      <div style={{ padding: "var(--space-4) var(--space-4) 0" }}>
        <CardHead
          titulo="Control de saldos"
          sub={`Lo que hay de verdad en las cuentas que se leen solas (USDT Trust, Mercury, Stripe, Bank of America), contra lo que la app esperaba.${hora ? ` Leído a las ${hora}.` : ""}`}
          acciones={<Button sm variante="secondary" icono={<RefreshCw size={15} />} cargando={estado.cargando} onClick={() => void leer()}>Volver a mirar</Button>}
        />
      </div>
      <div className="cs-cuerpo">
        {control?.hayAlarma && (
          <div className="cs-alarma" role="alert">
            <AlertTriangle size={18} aria-hidden />
            <div>
              <strong>No da: falta cargar algo.</strong>{" "}
              {cuentasQueNoDan.length === 1 ? "Una cuenta no coincide" : `${cuentasQueNoDan.length} cuentas no coinciden`} con lo que la app esperaba.
              Si hay menos, falta cargar un gasto, un retiro o un movimiento entre cuentas; si hay más, un cobro o un movimiento.
            </div>
          </div>
        )}
        {estado.error && <p className="t-sm" style={{ color: "var(--danger)", margin: 0 }} role="status">{estado.error}</p>}
        {control && control.filas.length > 0 && (
          <div className="cs-tabla" role="table" aria-label="Saldo real de cada cuenta contra lo que la app esperaba">
            <div className="cs-fila cs-fila--cabeza" role="row">
              <span role="columnheader">Cuenta</span><span role="columnheader" className="cs-num">Hay de verdad</span>
              <span role="columnheader" className="cs-num">La app esperaba</span><span role="columnheader" className="cs-num">Diferencia</span><span role="columnheader">Qué pasa</span>
            </div>
            {control.filas.map((f) => (
              <div className="cs-fila" role="row" key={f.cuentaId} data-lectura={f.lectura}>
                <span role="cell" className="t-strong">{f.nombre}<span className="t-sm t-subtle"> · {f.fuente}</span></span>
                <span role="cell" className="cs-num t-num" title={f.nota}>
                  {money(f.real, f.moneda)}
                  {f.disponible !== undefined && <span className="cs-disponible" title={textoDeLoDisponible(f, "Lo disponible ya")}>{money(f.disponible, f.moneda)} disponible</span>}
                </span>
                <span role="cell" className="cs-num t-num t-muted">{f.esperado !== undefined ? money(f.esperado, f.moneda) : "—"}</span>
                <span role="cell" className="cs-num t-num cs-dif">
                  {f.lectura === "da" ? <Check size={16} aria-label="Da" />
                    : f.lectura === "da-con-pendientes" ? (
                      <>
                        <Check size={16} aria-label="Da, con plata que el banco todavía no asentó" />
                        {f.diferencia !== undefined && <span className="t-sm cs-dif__camino">{f.diferencia > 0 ? "+" : "−"}{money(Math.abs(f.diferencia), f.moneda)} en camino</span>}
                      </>
                    ) : f.diferencia !== undefined ? `${f.diferencia > 0 ? "+" : "−"}${money(Math.abs(f.diferencia), f.moneda)}` : "—"}
                </span>
                {/* Si lo que está en camino ya explica la diferencia, la frase lo dice con sus montos: la nota (que repite lo mismo) queda en el globito del saldo. */}
                <span role="cell" className="t-sm t-muted">
                  {quePasa(f)}{f.lectura !== "da-con-pendientes" ? ` ${f.nota ?? textoDeLoDisponible(f, "Lo disponible ya") ?? ""}` : ""}
                  {cuentaConMovimientos(f.cuentaId) && (
                    <> <button type="button" className="link" onClick={() => setVerCuenta(f.cuentaId)}>Ver qué pasó en la cuenta</button></>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
        {control && control.filas.length === 0 && !estado.cargando && !estado.error && (
          <p className="t-sm t-muted" style={{ margin: 0 }}>Ninguna cuenta se pudo leer ahora: contalas a mano en el arqueo.</p>
        )}
        {control && control.sinCuenta.n > 0 && (
          <p className="t-sm t-muted" style={{ margin: 0 }}>
            Desde el último arqueo hay <strong>{control.sinCuenta.n} {control.sinCuenta.n === 1 ? "gasto" : "gastos"} ({money(control.sinCuenta.total, "USD", 0)})</strong> que no dice
            de qué cuenta salió: la app no lo puede descontar de ninguna, así que en la cuenta desde la que se pagó va a sobrar eso. Ponele la cuenta al cargarlo.
          </p>
        )}
        {resp?.errores.map((x) => <p key={x.cuentaId} className="t-sm" style={{ color: "var(--warning)", margin: 0 }}>{nombre(x.cuentaId)}: {x.mensaje}</p>)}
        {resp && resp.sinConexion.length > 0 && (
          <p className="t-sm t-subtle" style={{ margin: 0 }}>Sin conectar (se cuentan a mano): {resp.sinConexion.map(nombre).join(", ")}. La Financiera, Galicia y el efectivo tampoco se pueden leer solos.</p>
        )}
        {control && control.filas.length > 0 && (
          <div className="row-wrap">
            <Button variante={control.hayAlarma ? "secondary" : "primary"} onClick={onArquear}>Hacer un arqueo con estos saldos</Button>
          </div>
        )}
      </div>
      {verCuenta && <MovimientosDeLaCuenta cuentaId={verCuenta} desde={desdeElArqueo} onCerrar={() => setVerCuenta(null)} />}
    </Card>
  );
}

/* ---------- Un arqueo nuevo ---------- */

function NuevoArqueo({ e, onCerrar, onListo, traerAlAbrir = false }: { e: EstadoApp; onCerrar: () => void; onListo: (a: Arqueo) => void; traerAlAbrir?: boolean }) {
  const base = e.ajustes.monedaBase;
  const M = (n: number, d = 0) => money(n, base, d);
  const [dia, setDia] = useState(diaAr(hoyIso()));
  const [tc, setTc] = useState(e.ajustes.tipoCambio > 0 ? escribirMonto(e.ajustes.tipoCambio) : "");
  const [textos, setTextos] = useState<Record<string, string>>({});
  /* Las cuentas con saldo en varias monedas (dLocal) se cuentan moneda por moneda: cuenta → moneda → lo escrito. */
  const [detalles, setDetalles] = useState<Record<string, Record<string, { monto?: string; tc?: string }>>>({});
  const [verDetalle, setVerDetalle] = useState<Record<string, boolean>>({});
  const [notas, setNotas] = useState("");
  /* Los saldos que trajo la app solos (no los escribió nadie): cuenta → de dónde y a qué hora. */
  const [automaticos, setAutomaticos] = useState<Record<string, { fuente: string; al: string; nota?: string; ajuste?: { delBanco: number; nota: string } }>>({});
  const [leyendo, setLeyendo] = useState(false);
  const [avisos, setAvisos] = useState<string[]>([]);
  /* Lo que movieron de verdad las cuentas que se leen solas desde el arqueo anterior (05/12: salieron US$ 25.000 de USDT Trust que nadie cargó, y el arqueo
     sólo decía «Faltan US$ 35.368»; Aldana pensó que eran los sueldos). */
  const [delBanco, setDelBanco] = useState<{ cuentaId: string; movs: MovimientoDelBancoLeido[] }[]>([]);
  /* Contar con lo último que hay en la base: lo que se cargó o corrigió en otra pestaña, o lo cargó otra persona, entra antes de comparar
     (Aldana, 27/11: el arqueo de una pestaña vieja todavía tenía en Stripe un cobro que ya era de Whop). Lo escrito acá no se pierde. */
  useEffect(() => { refrescarSiHaceRato(30000); }, []);

  /* Si es hoy, ahora; si es otro día, el final de ese día (a las 20 dejaba afuera los cobros de la noche: Aldana, 01/11). */
  const fecha = dia === diaAr(hoyIso()) ? hoyIso() : finDelDiaDeNegocio(dia);
  const previo = ultimoArqueo(e, fecha);
  /* Lo que se dijo en este arqueo sobre la plata que viaja entre cuentas: movimiento → si al contar seguía en camino. Sólo lo que cambia lo que la app
     creía; se guarda al guardar el arqueo (lib/traspasos.ts: cambioDeLlegada). */
  const [llegadas, setLlegadas] = useState<Record<string, boolean>>({});
  const previoIso = previo?.fecha ?? null;
  /* Todo lo que salió desde el arqueo anterior sin que un banco lo viera llegar (para buscar cuál explica lo que no da) y, de eso, lo reciente. */
  const pasesEnPregunta = pasesParaPreguntar(e, previoIso, fecha, Infinity);
  const pasesRecientes = new Set(pasesParaPreguntar(e, previoIso, fecha).map((t) => t.id));
  const eConLlegadas: EstadoApp = Object.keys(llegadas).length
    ? { ...e, traspasos: conLlegadasDichas(e.traspasos, new Map(Object.entries(llegadas)), previoIso, fecha) } : e;
  function decirLlegada(id: string, enCamino: boolean) {
    const t = pasesEnPregunta.find((x) => x.id === id);
    if (!t) return;
    const comoEstaba = estabaEnCamino(t, fecha);
    setLlegadas((l) => { const { [id]: _x, ...resto } = l; return enCamino === comoEstaba ? resto : { ...l, [id]: enCamino }; });
  }
  /* Lo que tendría que haber en cada cuenta, en su moneda. */
  const porCuenta = saldosEsperados(eConLlegadas, previo, fecha);
  const cuentas = cuentasDelArqueo(e, porCuenta, previo);
  /* dLocal está adentro de la Financiera, como en su portal (lib/cuenta-unificada.ts). */
  const unidas = new Map(cuentas.map((p) => [p.id, deLaUnificada(e, p.id, previo, fecha)]));
  const unidaDe = (p: Procesador) => unidas.get(p.id);
  const tipoCambio = leerMonto(tc);
  /* El tipo de cambio de cada moneda arranca en el del último arqueo (dLocal usa el suyo, no el de Ajustes); los pesos argentinos, en el del arqueo. */
  const tcInicial = (p: Procesador, moneda: string): number =>
    previo?.saldos.find((x) => x.procesadorId === p.id)?.detalle?.find((l) => l.moneda === moneda)?.tipoCambio ?? (moneda === "ARS" && tipoCambio > 0 ? tipoCambio : 0);
  const lineasDe = (p: Procesador, det = detalles) => monedasDelSaldo(p).map((m) => {
    const d = det[p.id]?.[m.codigo];
    const tcTxt = d?.tc ?? (tcInicial(p, m.codigo) > 0 ? escribirMonto(tcInicial(p, m.codigo)) : "");
    const montoTxt = d?.monto ?? "";
    return { ...m, montoTxt, tcTxt, monto: montoTxt.trim() ? leerMonto(montoTxt) : NaN, tipoCambio: leerMonto(tcTxt) };
  });
  const detalleDe = (p: Procesador, det = detalles) => detalleDeSaldo(lineasDe(p, det).map((l) => ({ moneda: l.codigo, monto: l.monto, tipoCambio: l.tipoCambio })));
  function cambiarLinea(p: Procesador, moneda: string, campo: "monto" | "tc", valor: string) {
    const nuevo = { ...detalles, [p.id]: { ...(detalles[p.id] ?? {}), [moneda]: { ...(detalles[p.id]?.[moneda] ?? {}), [campo]: valor } } };
    setDetalles(nuevo);
    const det = detalleDe(p, nuevo);
    /* El saldo de la cuenta es la suma en dólares; sin ninguna línea, queda vacío. */
    setTextos((t) => ({ ...t, [p.id]: det.length ? escribirMonto(totalDelDetalle(det)) : "" }));
    if (automaticos[p.id]) setAutomaticos(({ [p.id]: _x, ...resto }) => resto);
  }
  const hayPases = cuentas.some((p) => porCuenta.get(p.id)?.pases);
  /* Lo que se usa todo el tiempo arriba; lo demás, en «Otros» (plegado salvo que ya tenga un saldo escrito). */
  const [verOtros, setVerOtros] = useState(false);
  const principales = cuentas.filter((p) => !enOtros(p));
  const otros = cuentas.filter(enOtros);
  /* Una cuenta plegada con plata también hay que contarla: si no, resta del total y nadie ve por qué. */
  const otrosAbiertos = verOtros || otros.some((p) => textos[p.id]?.trim() || Math.abs(porCuenta.get(p.id)?.esperado ?? 0) >= toleranciaDe(p.moneda ?? "USD"));

  const saldos: SaldoCuenta[] = cuentas.flatMap((p) => {
    const t = textos[p.id];
    if (t === undefined || t.trim() === "") return [];
    const monto = leerMonto(t);
    if (!Number.isFinite(monto)) return [];
    const moneda: Moneda = p.moneda ?? "USD";
    const ajuste = automaticos[p.id]?.ajuste;
    const det = monedasDelSaldo(p).length ? detalleDe(p) : [];
    return [{
      procesadorId: p.id, monto, moneda, montoBase: Math.round(aMonedaBase(monto, moneda, base, tipoCambio) * 100) / 100,
      ...(ajuste ? { nota: ajuste.nota } : {}), ...(det.length ? { detalle: det } : {}),
    }];
  });
  const total = Math.round(saldos.reduce((a, s) => a + s.montoBase, 0) * 100) / 100;
  /* Lo que tiene que dar: la MISMA cuenta que la tabla de arqueos y el paso del cierre (lib/arqueo.ts). Incluye lo que viaja entre cuentas, las
     cuentas que se cuentan por primera vez (lo que ya tenían se deduce de lo contado menos lo que se movió), los cobros sin venta y el efecto del
     cambio en las cuentas con varias monedas. */
  const cambios = new Map(cuentas.filter((p) => monedasDelSaldo(p).length).map((p) => [p.id, lineasDe(p).map((l) => ({ moneda: l.codigo, tipoCambio: l.tipoCambio }))]));
  const calculo = esperadoDelArqueo(eConLlegadas, { fecha, saldos, total, tipoCambio: tipoCambio > 0 ? tipoCambio : undefined }, { previo: previo ?? null, cambios, dinero: (m, mo) => money(m, mo, 2) });
  const { mov, primer, sinVenta, esperado, cambioDePesos } = calculo;
  const faltanContar = calculo.porque.partidas.filter((p) => p.tipo === "sin-contar");
  /* En qué cuentas no dio el arqueo anterior: un conteo mal hecho vuelve en el siguiente con el signo al revés. */
  const delAnterior = useMemo(() => (previo && previo.esperado != null ? { arqueo: previo, porque: arqueoVivo(e, previo).porque } : undefined), [e, previo]);
  const deLaCuenta = (p: Procesador) => calculo.cuentas.find((c) => c.procesador.id === p.id);
  const sinVentaDe = (p: Procesador) => deLaCuenta(p)?.sinVenta;
  const cambioDe = (p: Procesador) => deLaCuenta(p)?.cambio ?? { total: 0, lineas: [] };
  const ajusteDe = (p: Procesador) => deLaCuenta(p)?.ajuste ?? 0;
  const deEstaCuenta = (id: string) => primer.cuentas.find((c) => c.procesadorId === id);
  /* Lo contado menos lo que tendría que haber en esa cuenta, en su moneda (null: falta lo contado o de dónde partir). */
  const difDeLaCuenta = (p: Procesador): number | null => {
    const esperadoCuenta = porCuenta.get(p.id)?.esperado;
    const contado = textos[p.id]?.trim() ? leerMonto(textos[p.id]) : NaN;
    return esperadoCuenta === undefined || !Number.isFinite(contado) ? null : Math.round((contado - Math.round((esperadoCuenta + ajusteDe(p)) * 100) / 100) * 100) / 100;
  };
  /* Cómo está cada pase de los últimos días, y cuáles explican justo lo que no da en una cuenta. */
  const todasLasPreguntas = pasesEnPregunta.map((t) => ({ t, enCamino: llegadas[t.id] ?? estabaEnCamino(t, fecha) }));
  const pistasDeCamino = pistasDeLlegada(
    cuentas.flatMap((p) => { const d = difDeLaCuenta(p); return d === null ? [] : [{ cuentaId: p.id, moneda: p.moneda ?? "USD", diferencia: d }]; }),
    todasLasPreguntas,
  );
  /* Se muestran los de los últimos días, los que ya se tocaron y los que explican justo lo que no da (aunque sean más viejos). */
  const preguntasDeLlegada = todasLasPreguntas.filter((x) => pasesRecientes.has(x.t.id) || llegadas[x.t.id] !== undefined || pistasDeCamino.some((p) => p.traspasoId === x.t.id));
  /* Lo leído de los bancos, cruzado con lo que la app tiene: lo que falta cargar (con su cuenta) y los pagos al equipo que ya están. */
  const cruzadosDelBanco = delBanco.map((c) => ({ cuentaId: c.cuentaId, movs: cruzarConLaApp(e, c.movs) }));
  const faltanDelBanco = cruzadosDelBanco.flatMap((c) => c.movs.filter((m) => (m.estadoApp === "falta" || m.estadoApp === "otra-cuenta") && !(m.pendiente && !m.ref.startsWith("stripe:"))));
  const pagosAlEquipoVistos = cruzadosDelBanco.flatMap((c) => c.movs.filter((m) => m.estadoApp === "cargado" && m.gastoId && e.gastos.find((g) => g.id === m.gastoId)?.extra?.pagoDeEquipo));
  const llegadasDelBanco = cruzadosDelBanco.flatMap((c) => llegadasQueVioElBanco(c.movs));
  /* Lo que figuraba en camino y el banco ya muestra llegado se anota solo (como en «Ver qué pasó en la cuenta»). */
  useEffect(() => {
    if (llegadasDelBanco.length) acciones.guardarLlegadas(llegadasDelBanco, `Al leer los bancos para el arqueo: ${llegadasDelBanco.length === 1 ? "1 movimiento que figuraba en camino ya llegó" : `${llegadasDelBanco.length} movimientos que figuraban en camino ya llegaron`}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [llegadasDelBanco.map((l) => l.id).join()]);
  const hayPesos = cuentas.some((p) => p.moneda === "ARS");
  const faltaTc = hayPesos && saldos.some((s) => s.moneda === "ARS") && !(tipoCambio > 0);

  /* Lee de las cuentas conectadas lo que hay de verdad (a esa fecha, si es un día pasado) y lo pone en «Hay de verdad». */
  async function traerSaldos() {
    setLeyendo(true);
    try {
      const esHoy = dia === diaAr(hoyIso());
      const r = await traerSaldosReales(esHoy ? undefined : fecha);
      const nombre = (id: string) => e.procesadores.find((p) => p.id === id)?.nombre ?? id;
      const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });
      /* Si lo que el banco todavía no asentó explica la diferencia, se guarda lo que va a quedar cuando lo asiente (lib/saldos-reales.ts). */
      const paraArqueo = new Map(r.saldos.map((x) => [x.cuentaId, saldoParaElArqueo(x, porCuenta.get(x.cuentaId)?.esperado)]));
      setTextos((t) => ({ ...t, ...Object.fromEntries(r.saldos.map((x) => [x.cuentaId, escribirMonto(paraArqueo.get(x.cuentaId)!.monto)])) }));
      setAutomaticos((a) => ({
        ...a,
        ...Object.fromEntries(r.saldos.map((x) => {
          const p = paraArqueo.get(x.cuentaId)!;
          return [x.cuentaId, { fuente: x.fuente, al: x.al, nota: x.nota, ajuste: p.ajuste && p.nota ? { delBanco: p.delBanco, nota: p.nota } : undefined }];
        })),
      }));
      const nuevos: string[] = [];
      if (r.saldos.length) nuevos.push(`Traje ${r.saldos.length === 1 ? "el saldo" : `${r.saldos.length} saldos`} de ${r.saldos.map((x) => nombre(x.cuentaId)).join(", ")}${esHoy ? ` (a las ${hora(r.saldos[0].al)})` : ` al cierre del ${fechaLarga(fecha)}`}. Revisalos: son lo que hay de verdad.`);
      for (const x of r.saldos) {
        const p = paraArqueo.get(x.cuentaId)!;
        if (p.ajuste) nuevos.push(`${nombre(x.cuentaId)} marca ${money(p.delBanco, x.moneda, 2)} pero tiene ${textoDeLoPendiente(p.ajuste, x.moneda)}: puse ${money(p.monto, x.moneda, 2)}, lo que va a quedar cuando el banco lo asiente. Así el próximo arqueo no marca una falta que no es. Si querés el saldo del banco tal cual, escribilo encima.`);
        else if (x.pendientes?.nSalidas && (p.diferencia ?? 0) >= TOLERANCIA_DE_SALDO) nuevos.push(`${nombre(x.cuentaId)} tiene ${money(x.pendientes.salidas, x.moneda, 2)} en salidas que el banco todavía no debitó, pero no explican toda la diferencia: no se descontó nada del saldo.`);
        else if (x.pendientes && x.pendientes.salidas >= TOLERANCIA_DE_SALDO && p.diferencia !== undefined && Math.abs(p.diferencia) < TOLERANCIA_DE_SALDO) {
          nuevos.push(`De ${nombre(x.cuentaId)} están saliendo ${money(x.pendientes.salidas, x.moneda, 2)} que el banco todavía no asentó y que en la app no están cargados: por eso el banco te muestra menos que esto. Cargalo (retiro, gasto o movimiento entre cuentas) y volvé a traer los saldos.`);
        }
      }
      if (!esHoy && r.saldos.some((x) => x.cuentaId === "proc_mercury")) nuevos.push("De un día pasado no se sabe cuánto debía la tarjeta de Mercury, así que no se descontó: el próximo control puede dar de menos por eso. Un arqueo de hoy lo deja justo.");
      if (r.soloHoy.length) nuevos.push(`${r.soloHoy.map(nombre).join(", ")} sólo se leen de hoy: este arqueo es de otro día, contalos vos.`);
      if (r.sinConexion.length) nuevos.push(`${r.sinConexion.map(nombre).join(", ")} no está${r.sinConexion.length === 1 ? "" : "n"} conectada${r.sinConexion.length === 1 ? "" : "s"}: contala${r.sinConexion.length === 1 ? "" : "s"} vos.`);
      for (const x of r.errores) nuevos.push(`${nombre(x.cuentaId)}: ${x.mensaje}`);
      nuevos.push("La Financiera, Galicia y el efectivo no se pueden leer solos: esos los contás vos.");
      setAvisos(nuevos);
      /* Y qué movió cada una desde el arqueo anterior: lo que falta cargar explica la diferencia con nombre y apellido. */
      if (previo) {
        const leidos = await Promise.all(r.saldos.filter((x) => cuentaConMovimientos(x.cuentaId)).map(async (x) => {
          try { return { cuentaId: x.cuentaId, movs: (await traerMovimientosDelBanco(x.cuentaId, previo.fecha)).movimientos.filter((m) => Date.parse(m.fecha) > Date.parse(previo.fecha) && Date.parse(m.fecha) <= Date.parse(fecha)) }; }
          catch { return null; }
        }));
        setDelBanco(leidos.filter((x): x is { cuentaId: string; movs: MovimientoDelBancoLeido[] } => x !== null));
      }
    } catch (err) {
      setAvisos([err instanceof Error ? err.message : "No se pudieron leer los saldos."]);
    } finally {
      setLeyendo(false);
    }
  }
  const yaTrajo = useRef(false);
  useEffect(() => {
    if (traerAlAbrir && !yaTrajo.current) { yaTrajo.current = true; void traerSaldos(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function guardar() {
    /* Las cuentas que se cuentan por primera vez llevan su constancia (se ve en el arqueo guardado). */
    const conNota = saldos.map((s) => { const c = deEstaCuenta(s.procesadorId); return c ? { ...s, nota: [s.nota, c.nota].filter(Boolean).join(" ") } : s; });
    /* Lo que se dijo de la plata en camino queda en cada movimiento, y en el arqueo queda la constancia: no hace falta justificarlo a mano. */
    const cambiosDeLlegada = Object.entries(llegadas).flatMap(([id, camino]) => {
      const t = (e.traspasos ?? []).find((x) => x.id === id);
      return t ? [{ id, cambios: cambioDeLlegada(t, camino, previoIso, fecha) }] : [];
    });
    if (cambiosDeLlegada.length) {
      const aCamino = Object.values(llegadas).filter(Boolean).length;
      acciones.guardarLlegadas(cambiosDeLlegada, `Al contar el arqueo del ${fechaLarga(fecha)} se marcó ${aCamino ? `que ${aCamino === 1 ? "1 movimiento entre cuentas sigue" : `${aCamino} movimientos entre cuentas siguen`} en camino` : ""}${aCamino && aCamino < cambiosDeLlegada.length ? " y " : ""}${cambiosDeLlegada.length - aCamino ? `que ${cambiosDeLlegada.length - aCamino === 1 ? "1 ya llegó" : `${cambiosDeLlegada.length - aCamino} ya llegaron`}` : ""}.`);
    }
    const viajando = (eConLlegadas.traspasos ?? []).filter((t) => estabaEnCamino(t, fecha));
    const constancia = viajando.length
      ? `En camino al contar (la cuenta de destino no lo esperaba): ${viajando.slice(0, 6).map((t) => `${rutaDe(e, t)} ${money(t.montoLlega, t.monedaLlega, 2)}, salió el ${fechaLarga(t.fecha)}`).join("; ")}${viajando.length > 6 ? ` y ${viajando.length - 6} más` : ""}.`
      : "";
    const a: Arqueo = {
      id: nuevoId("arq"), fecha, saldos: conNota, total,
      tipoCambio: tipoCambio > 0 ? tipoCambio : undefined,
      esperado, diferencia: esperado === null ? null : Math.round((total - esperado) * 100) / 100,
      notas: [notas.trim(), constancia].filter(Boolean).join("\n\n") || undefined, por: e.ajustes.responsable || undefined, creadoEn: hoyIso(),
    };
    acciones.guardarArqueo(a);
    onListo(a);
  }

  /* Una cuenta del arqueo. */
  const fila = (p: Procesador) => {
      const s = porCuenta.get(p.id);
      const moneda = p.moneda ?? "USD";
      const enSuMoneda = (n: number, signo = false) => `${signo && n > 0 ? "+ " : n < 0 ? "− " : ""}${money(Math.abs(n), moneda)}`;
      const contado = textos[p.id]?.trim() ? leerMonto(textos[p.id]) : NaN;
      const sinVentaCuenta = sinVentaDe(p);
      const cambio = cambioDe(p);
      const ajuste = ajusteDe(p);
      const esperadoCuenta = s?.esperado !== undefined ? Math.round((s.esperado + ajuste) * 100) / 100 : undefined;
      const dif = difDeLaCuenta(p);
      /* Lo contado contra lo que tendría que haber: el casillero se pinta
         (verde si da, ámbar si no) y adentro va el tilde o la diferencia. */
      const da = dif !== null && Math.abs(dif) < toleranciaDe(moneda);
      /* Hay (o debe haber) plata y nadie escribió nada: el casillero se pinta y lo dice, porque resta entera del total. */
      const sinContar = saldos.length > 0 && dif === null && esperadoCuenta !== undefined && Math.abs(esperadoCuenta) >= toleranciaDe(moneda) && !textos[p.id]?.trim();
      /* En pesos la diferencia puede ser de millones: adentro va corta (−1,25 M) y entera al pasar el mouse. */
      const cuanto = dif === null ? 0 : Math.abs(dif);
      const marca = dif === null || da ? ""
        : `${dif > 0 ? "+" : "−"}${cuanto >= 1e6 ? `${(cuanto / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 2 })} M` : num(cuanto)}`;
      const dice = dif === null ? undefined : da ? "Da con lo que tendría que haber en esta cuenta"
        : `${dif > 0 ? "Sobran" : "Faltan"} ${money(Math.abs(dif), moneda)} contra lo que tendría que haber en esta cuenta`;
      const monedas = monedasDelSaldo(p);
      const lineas = monedas.length ? lineasDe(p) : [];
      const conDetalle = monedas.length > 0 && detalleDe(p).length > 0;
      const panelAbierto = monedas.length > 0 && (verDetalle[p.id] || conDetalle);
      return (
        <React.Fragment key={p.id}>
        <div className="arqueo-fila" role="row">
          <span role="cell" className="t-strong">
            {p.nombre}{moneda === "ARS" && <span className="t-sm t-subtle"> · en pesos</span>}
            {unidaDe(p) && (
              <span className="t-sm t-subtle" title={`Contá el saldo como lo muestra el portal de la financiera: lo que se cobra por ${unidaDe(p)!.nombre} ya está sumado acá (${money(unidaDe(p)!.monto, moneda, 2)} entre el último arqueo y lo cobrado).`}> · con dLocal</span>
            )}
            {monedas.length > 0 && (
              <button
                type="button" className="link t-sm" style={{ marginLeft: 8 }} aria-expanded={panelAbierto}
                title="Esta cuenta guarda un saldo en cada moneda: contalas una por una y se suman en dólares."
                onClick={() => setVerDetalle((v) => ({ ...v, [p.id]: !panelAbierto }))}
              >
                {panelAbierto ? "Ocultar monedas" : "Contar por moneda"}
              </button>
            )}
            {p.id === "proc_stripe" && (
              <span className="t-sm t-subtle" title="Poné el saldo TOTAL de Stripe (disponible + pendiente de acreditarse, el «saldo total» del panel), no el «disponible para instant payouts»: ese es sólo una parte. «Traer los saldos reales» lo completa solo."> · saldo total, no «instant payouts»</span>
            )}
            {automaticos[p.id] && (
              <span className="t-sm arqueo-auto" title={`Leído de ${automaticos[p.id].fuente} a las ${new Date(automaticos[p.id].al).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}.${automaticos[p.id].ajuste ? ` ${automaticos[p.id].ajuste!.nota}` : ""}${automaticos[p.id].nota ? ` ${automaticos[p.id].nota}` : ""}`}> · automático{automaticos[p.id].ajuste ? ", ajustado" : ""}</span>
            )}
          </span>
          <span role="cell" data-titulo="Último arqueo" className="t-num t-muted">{s?.anterior !== undefined ? money(s.anterior, moneda) : "—"}</span>
          <span role="cell" data-titulo="Cobró (neto)" className="t-num t-muted" title="Lo cobrado por esta cuenta desde el último arqueo, neto de su comisión">{s?.entro ? enSuMoneda(s.entro, true) : "—"}</span>
          <span role="cell" data-titulo="Pases" className="t-num t-muted" title="Lo que recibió de otras cuentas menos lo que les mandó">{s?.pases ? enSuMoneda(s.pases, true) : "—"}</span>
          <span role="cell" data-titulo="Salió" className="t-num t-muted" title="Lo que salió de esta cuenta desde el último arqueo: los gastos que dicen de qué cuenta se pagaron, los retiros y las devoluciones (lo que volvió, como un reembolso, suma)">
            {s?.salio ? enSuMoneda(-s.salio, true) : "—"}
          </span>
          <span role="cell" data-titulo="Tendría que haber" className="t-num">
            {esperadoCuenta !== undefined ? money(esperadoCuenta, moneda, 2) : deEstaCuenta(p.id)
              ? <span className="t-sm t-subtle" title={deEstaCuenta(p.id)!.nota}>Primer conteo</span> : "—"}
            {sinVentaCuenta && sinVentaCuenta.monto > 0 && (
              <span
                className="t-subtle arqueo-ajuste" data-ajuste="sin-venta"
                title={`${sinVentaCuenta.n === 1 ? "Entró 1 cobro" : `Entraron ${sinVentaCuenta.n} cobros`} a esta cuenta que todavía no ${sinVentaCuenta.n === 1 ? "tiene" : "tienen"} su venta cargada${sinVentaCuenta.quienes.length ? ` (${sinVentaCuenta.quienes.join(", ")})` : ""}: la plata está en la cuenta pero no en «Cobró» hasta que se concilie. Ya está sumada acá.`}
              >
                incl. {money(sinVentaCuenta.monto, moneda)} sin venta
              </span>
            )}
            {cambio.total !== 0 && (
              <span
                className="t-subtle arqueo-ajuste" data-ajuste="cambio"
                title={`Lo que ya había en cada moneda en el último arqueo, al tipo de cambio de hoy contra el de entonces: ${cambio.lineas.map((l) => `${l.moneda} ${money(l.antes, base, 2)} → ${money(l.ahora, base, 2)}`).join("; ")}. Nadie puso ni sacó plata: es el cambio.`}
              >
                incl. {cambio.total > 0 ? "+" : "−"}{money(Math.abs(cambio.total), moneda)} por el cambio
              </span>
            )}
            {esperadoCuenta !== undefined && !conDetalle && monedas.length === 0 && !automaticos[p.id] && (dif === null || dif !== 0 && da) && (
              <button
                type="button" className="arqueo-hay-eso" aria-label={`En ${p.nombre} hay justo ${money(esperadoCuenta, moneda, 2)}`}
                title="Si miraste la cuenta y hay justo esto, tocá acá: lo copia con centavos."
                onClick={() => setTextos({ ...textos, [p.id]: escribirMonto(esperadoCuenta) })}
              >
                Hay justo eso
              </button>
            )}
          </span>
          <span
            role="cell" className="arqueo-hay" title={dice} data-estado={sinContar ? "difiere" : dif === null ? undefined : da ? "da" : "difiere"}
            style={marca ? { "--marca": `${Math.round(marca.length * 6.5)}px` } as React.CSSProperties : undefined}
          >
            <InputMonto
              aria-label={`Saldo de ${p.nombre}`} placeholder={sinContar ? "Sin contar" : moneda === "ARS" ? "$ 0" : "US$ 0"} negativos
              readOnly={conDetalle} title={conDetalle ? "Es la suma de las monedas de abajo, en dólares." : undefined}
              value={textos[p.id] ?? ""}
              onChange={(ev) => { setTextos({ ...textos, [p.id]: ev.target.value }); if (automaticos[p.id]) setAutomaticos(({ [p.id]: _x, ...resto }) => resto); }}
            />
            {dif !== null && (da
              ? <Check size={16} className="arqueo-hay__marca" aria-label={dice} />
              : <span className="arqueo-hay__marca" aria-label={dice}>{marca}</span>)}
          </span>
        </div>
        {panelAbierto && (
          <div className="arqueo-detalle" role="group" aria-label={`Saldo de ${p.nombre} por moneda`}>
            <p className="t-sm t-subtle" style={{ margin: 0 }}>
              {p.nombre} tiene un saldo en cada moneda. Escribí el de cada una (como lo muestra su panel) y su tipo de cambio en unidades por dólar: acá se suman en
              dólares. El tipo de cambio de cada moneda queda guardado para el próximo arqueo.
            </p>
            <div className="arqueo-detalle__fila arqueo-detalle__fila--cabeza" aria-hidden>
              <span>Moneda</span><span>Saldo</span><span>Por dólar</span><span>En dólares</span>
            </div>
            {lineas.map((l) => {
              const dolares = Number.isFinite(l.monto) && l.tipoCambio > 0 ? Math.round((l.monto / l.tipoCambio) * 100) / 100 : null;
              return (
                <div className="arqueo-detalle__fila" key={l.codigo}>
                  <span>{l.nombre} <span className="t-subtle">({l.codigo})</span></span>
                  <InputMonto
                    aria-label={`Saldo de ${p.nombre} en ${l.codigo}`} placeholder="0" negativos value={l.montoTxt}
                    onChange={(ev) => cambiarLinea(p, l.codigo, "monto", ev.target.value)}
                  />
                  <InputMonto
                    aria-label={`Tipo de cambio de ${l.codigo} por dólar`} placeholder="0" decimales={4} value={l.tcTxt}
                    error={Number.isFinite(l.monto) && l.monto !== 0 && !(l.tipoCambio > 0)}
                    onChange={(ev) => cambiarLinea(p, l.codigo, "tc", ev.target.value)}
                  />
                  <span className="t-num">{dolares === null ? "—" : money(dolares, base, 2)}</span>
                </div>
              );
            })}
            <div className="arqueo-detalle__total"><span>Total en dólares</span><span className="t-num">{money(totalDelDetalle(detalleDe(p)), base, 2)}</span></div>
            {monedas.length > 0 && previo?.saldos.some((x) => x.procesadorId === p.id && !x.detalle?.length) && (
              <p className="t-sm t-subtle" style={{ margin: 0 }}>
                El arqueo anterior contó {p.nombre} como un solo número en dólares, así que no se puede separar lo que cambió por el tipo de cambio: si no da, parte de la
                diferencia puede ser el cambio de las monedas. Guardando éste por moneda, el próximo lo separa solo.
              </p>
            )}
            {cambio.total !== 0 && (
              <p className="t-sm t-subtle" style={{ margin: 0 }}>
                Lo que ya había en el último arqueo vale {cambio.total > 0 ? "+" : "−"} {money(Math.abs(cambio.total), base, 2)} por el tipo de cambio de hoy
                ({cambio.lineas.map((l) => `${l.moneda}: ${money(l.antes, base, 2)} → ${money(l.ahora, base, 2)}`).join(" · ")}). Ya está en «Tendría que haber»: no es plata que falte.
              </p>
            )}
          </div>
        )}
        </React.Fragment>
      );
  };

  return (
    <ModalForm
      abierto ancho onCerrar={onCerrar} onGuardar={guardar} guardarTexto="Guardar el arqueo"
      puedeGuardar={saldos.length > 0 && !faltaTc}
      titulo="Arqueo de caja"
      sub="Escribí cuánto hay en cada cuenta, en su moneda y con centavos. Si alguna no tiene nada, poné 0."
    >
      <div className="form-grid">
        <Field label="Día del arqueo"><Input type="date" value={dia} onChange={(ev) => setDia(ev.target.value || diaAr(hoyIso()))} /></Field>
        {hayPesos && (
          <Field label="Tipo de cambio (pesos por dólar)" ayuda="Para pasar a dólares las cuentas en pesos." error={faltaTc ? "Poné el tipo de cambio." : undefined}>
            <InputMonto decimales={4} value={tc} onChange={(ev) => setTc(ev.target.value)} />
          </Field>
        )}
      </div>
      {nube && (
        <div className="arqueo-traer">
          <Button variante="secondary" icono={<RefreshCw size={15} />} cargando={leyendo} onClick={() => void traerSaldos()}
            title="Lee solo el saldo real de las cuentas conectadas: USDT Trust (la red), Mercury y Stripe. Las demás las contás vos.">
            Traer los saldos reales
          </Button>
          <div className="arqueo-traer__avisos" role="status">
            {avisos.map((a, i) => <p key={i} className="t-sm t-muted">{a}</p>)}
          </div>
        </div>
      )}
      <div className="arqueo-tabla" role="table" aria-label="Saldo de cada cuenta">
        <div className="arqueo-fila arqueo-fila--cabeza" role="row">
          <span role="columnheader">Cuenta</span>
          <span role="columnheader">Último arqueo</span>
          <span role="columnheader" title="Lo cobrado por la cuenta, neto de la comisión de la pasarela: es lo que entra de verdad. Una planilla que cuenta el bruto da más.">Cobró (neto)</span>
          <span role="columnheader">Pases</span>
          <span role="columnheader">Salió</span>
          <span role="columnheader">Tendría que haber</span>
          <span role="columnheader">Hay de verdad</span>
        </div>
        {principales.map(fila)}
        {otros.length > 0 && (
          <>
            <button type="button" className="arqueo-otros" aria-expanded={otrosAbiertos} onClick={() => setVerOtros(!otrosAbiertos)}>
              <ChevronRight size={14} aria-hidden />
              <span>Otros ({otros.length})</span>
              <span className="t-sm t-subtle">cuentas que no se usan seguido</span>
            </button>
            {otrosAbiertos && otros.map(fila)}
          </>
        )}
      </div>
      <PlataEnCamino e={e} preguntas={preguntasDeLlegada} pistas={pistasDeCamino} onCambiar={decirLlegada} />
      <LoQueVieronLosBancos e={e} faltan={faltanDelBanco} pagosAlEquipo={pagosAlEquipoVistos} M={M} />
      {previo && (
        <p className="t-sm t-subtle arqueo-nota">
          «Tendría que haber» es lo del último arqueo más lo que cobró la cuenta (neto de la comisión de la pasarela: una planilla que cuenta el bruto da más), más o menos los movimientos entre cuentas
          {hayPases ? "" : " (todavía no hay ninguno cargado desde entonces)"} y menos los retiros, las devoluciones y los gastos que dicen de qué cuenta
          salieron (los pagos al equipo también: se cargan desde la cuenta de la que salieron). Un gasto que no dice la cuenta no se descuenta de ninguna: en la cuenta desde la que
          se pagó va a sobrar eso. Lo que se le debe al equipo y todavía no se pagó no resta: sigue en las cuentas. El control que tiene que dar es el del total.
        </p>
      )}
      <div className="arqueo-resumen">
        <span>Contado <strong className="t-num">{M(total)}</strong></span>
        {esperado !== null ? (
          <>
            <span>Esperado <strong className="t-num">{M(esperado)}</strong></span>
            {saldos.length > 0 && (faltanContar.length > 0
              ? <Badge variante="warning">{faltanContar.length === 1 ? "Falta contar 1 cuenta" : `Falta contar ${faltanContar.length} cuentas`}</Badge>
              : <Diferencia d={calculo.diferencia} M={M} da={calculo.porque.da} />)}
          </>
        ) : <span className="t-subtle">Es el primer arqueo: queda como punto de partida.</span>}
        {primer.cuentas.length > 0 && (
          <span className="t-sm t-subtle arqueo-resumen__nota">
            El esperado incluye {M(primer.totalBase)} que ya tenían {new Intl.ListFormat("es", { style: "long", type: "conjunction" }).format(primer.cuentas.map((c) => e.procesadores.find((p) => p.id === c.procesadorId)?.nombre ?? "una cuenta"))} al arqueo anterior:
            {primer.cuentas.length === 1 ? " no estaba" : " no estaban"} en ese arqueo, así que es su primer conteo y se parte de lo que se movió desde entonces.
          </span>
        )}
        {mov && mov.enCamino > 0 && (
          <span className="t-sm t-subtle arqueo-resumen__nota">
            El esperado ya descuenta {M(mov.enCamino)} que están en camino entre cuentas: salieron de una y todavía no se vieron llegar a la otra.
          </span>
        )}
        {Math.abs(cambioDePesos) >= 1 && (
          <span className="t-sm t-subtle arqueo-resumen__nota" data-arqueo="cambio-de-pesos">
            El esperado ya {cambioDePesos < 0 ? "resta" : "suma"} {M(Math.abs(cambioDePesos))} por el tipo de cambio: los pesos valen {cambioDePesos < 0 ? "menos" : "más"} dólares
            {previo?.tipoCambio && tipoCambio > 0 && previo.tipoCambio !== tipoCambio ? ` (el arqueo anterior los pasó a ${num(previo.tipoCambio)} y éste a ${num(tipoCambio)})` : ""}
            {" "}y los pases de pesos a dólares se hacen a su propio cambio. No es plata que falte ni que sobre: si cada cuenta da en su moneda, da.
          </span>
        )}
        {sinVenta.n > 0 && (
          <span className="t-sm t-subtle arqueo-resumen__nota">
            El esperado ya incluye {sinVenta.n === 1 ? "1 cobro" : `${sinVenta.n} cobros`} por {M(sinVenta.monto)} que {sinVenta.n === 1 ? "entró" : "entraron"} a las cuentas y todavía no tiene{sinVenta.n === 1 ? "" : "n"} su venta cargada
            (están en Conciliación): la plata está en la cuenta pero no cuenta como cobrada hasta que se concilie.
          </span>
        )}
      </div>
      {saldos.length > 0 && <PorQueNoDa porque={calculo.porque} base={base} contando pistaDe={(p) => pistaDe(eConLlegadas, { fecha }, calculo, p, { anterior: delAnterior })} />}
      <Field label="Notas" span2><Textarea rows={2} value={notas} onChange={(ev) => setNotas(ev.target.value)} placeholder="Qué se revisó, qué no dio" /></Field>
    </ModalForm>
  );
}

function VerArqueo({ e, a, onCerrar }: { e: EstadoApp; a: Arqueo; onCerrar: () => void }) {
  const M = (n: number) => money(n, e.ajustes.monedaBase);
  const v = useMemo(() => arqueoVivo(e, a), [e, a]);
  const { calculo, vecinos, seguido } = useMemo(() => detalleDelArqueo(e, a), [e, a]);
  return (
    <Modal abierto onCerrar={onCerrar} titulo={`Arqueo del ${fechaLarga(a.fecha)}`} sub={a.por ? `Lo cargó ${a.por}` : undefined}>
      <dl className="caja-mov">
        {a.saldos.map((s) => (
          <React.Fragment key={s.procesadorId}>
            <dt>{e.procesadores.find((p) => p.id === s.procesadorId)?.nombre ?? "Cuenta borrada"}</dt>
            <dd className="t-num">{money(s.monto, s.moneda)}{s.moneda !== e.ajustes.monedaBase && <span className="t-sm t-subtle"> · {M(s.montoBase)}</span>}</dd>
            {/* La constancia de un saldo corregido (lo que el banco marcaba y por qué se guardó otro) va debajo, a todo el ancho. */}
            {s.nota && <dd className="t-sm t-subtle" style={{ gridColumn: "1 / -1", textAlign: "left", marginTop: -4 }}>{s.nota}</dd>}
            {/* Una cuenta con varias monedas (dLocal) deja dicho cuánto había en cada una y a qué tipo de cambio se pasó. */}
            {s.detalle?.map((l) => (
              <dd key={l.moneda} className="t-sm t-subtle" style={{ gridColumn: "1 / -1", textAlign: "left", marginTop: -4 }}>
                {num(l.monto)} {l.moneda} a {l.tipoCambio.toLocaleString("es-AR", { maximumFractionDigits: 4 })} por dólar = {M(l.montoBase)}
              </dd>
            ))}
          </React.Fragment>
        ))}
        <dt className="caja-mov__total">Total</dt>
        <dd className="caja-mov__total t-num">{M(a.total)}</dd>
        {v.esperado !== null && (<><dt>Esperado hoy</dt><dd className="t-num">{M(v.esperado)}</dd></>)}
        {v.esperado !== null && Math.abs(v.cambioDePesos) >= 1 && (
          <dd className="t-sm t-subtle" data-arqueo="cambio-de-pesos" style={{ gridColumn: "1 / -1", textAlign: "left", marginTop: -4 }}>
            Ya {v.cambioDePesos < 0 ? "resta" : "suma"} {M(Math.abs(v.cambioDePesos))} por el tipo de cambio de los pesos: no es plata que falte ni que sobre.
          </dd>
        )}
        {v.diferencia !== null && (<><dt>Diferencia</dt><dd className="t-num"><Diferencia d={v.diferencia} M={M} da={v.porque.da} /></dd></>)}
        {v.cambio && (
          <dd className="t-sm t-subtle" style={{ gridColumn: "1 / -1", textAlign: "left" }}>
            Al guardarlo esperaba {M(v.guardada.esperado ?? 0)} ({v.guardada.diferencia === null ? "—" : `${v.guardada.diferencia > 0 ? "sobraban" : "faltaban"} ${M(Math.abs(v.guardada.diferencia))}`}): desde entonces se cargó o se corrigió algo de esas fechas.
          </dd>
        )}
      </dl>
      {v.diferencia !== null && <div style={{ marginTop: 16 }}><PorQueNoDa seguido={seguido} porque={v.porque} base={e.ajustes.monedaBase} pistaDe={(p) => pistaDe(e, a, calculo, p, vecinos)} /></div>}
      {a.notas && <p className="t-sm t-muted" style={{ whiteSpace: "pre-wrap", marginTop: 12 }}>{a.notas}</p>}
    </Modal>
  );
}

/* ---------- Un retiro del dueño ---------- */

function NuevoRetiro({ e, onCerrar, onListo }: { e: EstadoApp; onCerrar: () => void; onListo: () => void }) {
  const [dia, setDia] = useState(diaAr(hoyIso()));
  const [monto, setMonto] = useState("");
  const [cuenta, setCuenta] = useState("");
  const [concepto, setConcepto] = useState("Retiro de beneficios");
  const n = leerMonto(monto);
  /* Un retiro igual (mismo monto, a pocos días, en cualquier cuenta): hay que decir que es otro para registrarlo. */
  const parecidos = useMemo(
    () => retirosParecidos(e.gastos, { monto: n, fecha: new Date(`${dia}T15:00:00.000Z`).toISOString() }),
    [e.gastos, n, dia],
  );
  const claveParecidos = parecidos.map((g) => g.id).join(",");
  const [confirmadoDe, setConfirmadoDe] = useState("");
  const confirmado = claveParecidos !== "" && confirmadoDe === claveParecidos;
  function guardar() {
    const g: Gasto = {
      id: nuevoId("gas"), categoria: "Retiro de beneficios", grupo: "retiro", concepto: concepto.trim() || "Retiro de beneficios",
      monto: Math.round(n * 100) / 100, moneda: e.ajustes.monedaBase, fecha: new Date(`${dia}T15:00:00.000Z`).toISOString(),
      recurrente: false, proveedor: e.procesadores.find((p) => p.id === cuenta)?.nombre, creadoEn: hoyIso(),
      extra: cuenta ? { cuentaId: cuenta } : {},
    };
    acciones.crear<Gasto>("gastos", g, g.concepto);
    onListo();
  }
  return (
    <ModalForm
      abierto onCerrar={onCerrar} onGuardar={guardar} guardarTexto="Registrar retiro" puedeGuardar={n > 0 && (parecidos.length === 0 || confirmado)}
      titulo="Retiro del dueño" sub="Plata que sacás de la caja del negocio. No es un gasto: no resta del profit, sí de la caja."
    >
      <div className="form-grid">
        <Field label="Monto (US$)"><InputMonto autoFocus value={monto} onChange={(ev) => setMonto(ev.target.value)} placeholder="30.000" /></Field>
        <Field label="Día"><Input type="date" value={dia} onChange={(ev) => setDia(ev.target.value || diaAr(hoyIso()))} /></Field>
        <Field label="De qué cuenta salió">
          <Select value={cuenta} placeholder="Sin especificar" onChange={(ev) => setCuenta(ev.target.value)}
            opciones={cuentasConSaldo(e.procesadores).filter((p) => p.activo).map((p) => ({ valor: p.id, texto: p.nombre }))} />
        </Field>
        <Field label="Concepto"><Input value={concepto} onChange={(ev) => setConcepto(ev.target.value)} /></Field>
      </div>
      <AvisoRetiroParecido e={e} parecidos={parecidos} confirmado={confirmado} onConfirmar={(si) => setConfirmadoDe(si ? claveParecidos : "")} />
    </ModalForm>
  );
}

type MovimientoDelBancoLeido = Awaited<ReturnType<typeof traerMovimientosDelBanco>>["movimientos"][number];

/** En el arqueo: lo que los bancos muestran y la app todavía no tiene (explica la diferencia sin adivinar), y los pagos al equipo que ya están cargados. */
function LoQueVieronLosBancos({ e, faltan, pagosAlEquipo, M }: { e: EstadoApp; faltan: MovimientoCruzado[]; pagosAlEquipo: MovimientoCruzado[]; M: (n: number, d?: number) => string }) {
  if (!faltan.length && !pagosAlEquipo.length) return null;
  const nombre = (id: string) => e.procesadores.find((p) => p.id === id)?.nombre ?? id;
  const neto = Math.round(faltan.reduce((a, m) => a + m.monto, 0) * 100) / 100;
  const equipo = Math.round(pagosAlEquipo.reduce((a, m) => a - m.monto, 0) * 100) / 100;
  const cuentasEquipo = [...new Set(pagosAlEquipo.map((m) => nombre(m.cuentaId)))];
  return (
    <div className="arqueo-bancos stack-2" role="region" aria-label="Lo que muestran los bancos">
      {faltan.length > 0 && (
        <>
          <p className="t-sm" style={{ margin: 0 }}>
            <strong>Los bancos muestran {faltan.length === 1 ? "1 movimiento" : `${faltan.length} movimientos`} que la app no tiene</strong>
            {" "}({neto < 0 ? `salieron ${M(-neto, 2)}` : `entraron ${M(neto, 2)}`}): {neto < 0 ? "por eso faltan" : "por eso sobran"} en el arqueo. Cargalos y la diferencia se mueve sola.
          </p>
          <ul className="arqueo-bancos__lista">
            {faltan.slice(0, 8).map((m) => (
              <li key={m.ref} className="t-sm">
                <span className="t-strong">{nombre(m.cuentaId)}</span> · {fechaLarga(m.fecha)} · {m.contraparte}
                <span className="t-num" style={{ marginLeft: 6, color: m.monto < 0 ? "var(--warning)" : "var(--success)" }}>{m.monto < 0 ? "−" : "+"}{M(Math.abs(m.monto), 2)}</span>
                {m.estadoApp === "otra-cuenta" && m.donde ? <span className="t-subtle"> · {m.donde}</span> : null}
              </li>
            ))}
            {faltan.length > 8 && <li className="t-sm t-subtle">y {faltan.length - 8} más</li>}
          </ul>
          <p className="t-sm t-subtle" style={{ margin: 0 }}>Se cargan en Caja → Control de saldos → «Ver qué pasó en la cuenta»: un gasto, un retiro o un movimiento entre cuentas, según qué fue.</p>
        </>
      )}
      {pagosAlEquipo.length > 0 && (
        <p className="t-sm t-subtle" style={{ margin: 0, display: "flex", gap: 6, alignItems: "flex-start" }}>
          <Check size={14} style={{ flex: "none", marginTop: 2, color: "var(--success)" }} /><span>{pagosAlEquipo.length === 1 ? "El pago al equipo" : `Los ${pagosAlEquipo.length} pagos al equipo`} que salieron de {cuentasEquipo.join(" y ")} ({M(equipo, 2)}) ya están cargados y restan una sola vez: no hay que cargarlos de nuevo.</span>
        </p>
      )}
    </div>
  );
}
