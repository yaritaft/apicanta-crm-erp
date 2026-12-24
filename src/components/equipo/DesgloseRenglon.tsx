"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Copy, Lock, RefreshCw } from "lucide-react";
import { Badge, Button, IconButton } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useEstado } from "@/lib/store";
import { fecha, fechaLarga, num, tasaTexto } from "@/lib/format";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { calcularLiquidacion, mesesDelRenglon, nombrePeriodo, plata, renglonDe } from "@/lib/honorarios";
import { selloDeRegla } from "@/lib/reglas";
import type { DesgloseLinea, ItemDesglose, LineaLiquidada, ListaDesglose, PasoDesglose, ReembolsosDesglose } from "@/lib/types";

/* ==================================================================
   «Ver cómo se calculó»: la ventana con la cuenta de un renglón de la
   liquidación (Angelo, 06/10: «un botón de ver cómo se calculó mes a mes,
   que quede el histórico, con todo el desglose»).

   Un mes abierto muestra la cuenta con los datos de hoy. Un mes cerrado
   muestra lo que quedó guardado al cerrar, no lo que daría hoy: la foto del
   mes no cambia sola. Si se cerró antes de que se guardara el desglose,
   lo dice y ofrece verlo recalculado con los datos de hoy, marcado como tal.

   La cuenta la escribió el motor (lib/honorarios.ts) al calcular el renglón,
   con los mismos números: acá sólo se lee.
   ================================================================== */

const SIMBOLO: Record<PasoDesglose["op"], { signo: string; dice: string }> = {
  base: { signo: "", dice: "" },
  mas: { signo: "+", dice: "más" },
  menos: { signo: "−", dice: "menos" },
  por: { signo: "×", dice: "por" },
  tramos: { signo: "÷", dice: "dividido en" },
  igual: { signo: "=", dice: "igual a" },
};

const r2 = (n: number) => Math.round(n * 100) / 100;

function valorDe(p: PasoDesglose): string {
  switch (p.formato) {
    case "plata": return plata(p.valor, p.moneda ?? "USD");
    case "tasa": return tasaTexto(p.valor);
    case "fraccion": return `${num(p.valor, Number.isInteger(p.valor) ? 0 : 2)} de ${p.de ?? 1}`;
    default: return num(p.valor, Number.isInteger(p.valor) ? 0 : 2);
  }
}

/** La cuenta, de arriba hacia abajo: lo que se suma, se resta o se multiplica, y cada subtotal. */
function CuentaDelDesglose({ pasos }: { pasos: PasoDesglose[] }) {
  const ultimo = pasos.length - 1;
  return (
    <div className="desglose__tabla">
      <table className="liq-cuenta">
        <tbody>
          {pasos.map((p, i) => (
            <tr key={i} data-op={p.op} data-final={i === ultimo && p.op === "igual" ? true : undefined}>
              <td className="liq-cuenta__op" aria-label={SIMBOLO[p.op].dice || undefined}>{SIMBOLO[p.op].signo}</td>
              <td className="liq-cuenta__texto">
                {p.texto}
                {p.nota && <span className="liq-cuenta__nota">{p.nota}</span>}
                {p.partes && (
                  <ul className="liq-cuenta__partes" aria-label="De qué está hecho">
                    {p.partes.map((x, j) => (
                      <li key={j} data-grupo={x.grupo ? true : undefined} data-aparte={x.aparte ? true : undefined}>
                        <span>{x.texto}{x.nota && <em>{x.nota}</em>}</span>
                        <span>{plata(x.valor, p.moneda ?? "USD")}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </td>
              <td className="liq-cuenta__valor">{valorDe(p)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* Lo que se cuenta por cantidad (resells agendados, llamadas): el nombre de cada uno, el día de la llamada, el closer y cuándo
   se reservó, para compararlo con otra lista (Aldana, 21/12: la liquidación decía 36, Lili contaba 37 y no había cómo ver cuál
   faltaba). Los cancelados van aparte, con el motivo: suelen ser los que se cuentan de más a mano. */
function ListaDeAgendas({ lista }: { lista: ListaDesglose }) {
  const toast = useToast();
  const [verExcluidos, setVerExcluidos] = useState(false);
  const excluidos = lista.excluidos ?? [];
  const conAgendado = lista.items.some((x) => x.agendado) || excluidos.some((x) => x.agendado);
  const dia = (iso?: string) => (iso ? fecha(iso) : "—");
  const fila = (x: ItemDesglose, i: number, conMotivo = false) => (
    <tr key={i}>
      <td className="liq-lista__num liq-lista__num--chico">{i + 1}</td>
      <td className="liq-lista__fecha">{dia(x.fecha)}</td>
      <td className="liq-lista__quien">
        <span>{x.cliente}</span>
        {x.nota && <span className="liq-lista__sub">{x.nota}</span>}
      </td>
      <td className="liq-lista__txt">{x.closer ?? "—"}</td>
      {conAgendado && <td className="liq-lista__fecha">{dia(x.agendado)}</td>}
      {conMotivo && <td className="liq-lista__motivo">{x.motivo}</td>}
    </tr>
  );
  /* Para pegar en una planilla al lado de la de Lili: una línea por llamada, separada por tabulaciones. */
  async function copiar(filas: ItemDesglose[], que: string, conMotivo = false) {
    const lineas = [["N°", "Día de la llamada", "Nombre", "Closer", "Agendado el", "Nota", ...(conMotivo ? ["Por qué no cuenta"] : [])].join("\t")];
    filas.forEach((x, i) => lineas.push([String(i + 1), diaDeNegocio(x.fecha), x.cliente, x.closer ?? "", x.agendado ? diaDeNegocio(x.agendado) : "", x.nota ?? "", ...(conMotivo ? [x.motivo ?? ""] : [])].join("\t")));
    try { await navigator.clipboard.writeText(lineas.join("\n")); toast(`Copiados ${filas.length} ${que}: pegalos en una planilla.`); }
    catch { toast("No pude copiar. Probá de nuevo.", "err"); }
  }
  const encabezado = (conMotivo = false) => (
    <thead>
      <tr>
        <th scope="col" className="liq-lista__num">#</th>
        <th scope="col">Llamada</th>
        <th scope="col">Nombre</th>
        <th scope="col">Closer</th>
        {conAgendado && <th scope="col">Agendado el</th>}
        {conMotivo && <th scope="col">Por qué no cuenta</th>}
      </tr>
    </thead>
  );
  const v = lista.vienen;
  return (
    <section className="stack-2" aria-label={lista.titulo}>
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <h4 className="t-label">{lista.titulo} ({lista.total})</h4>
        {lista.items.length > 0 && (
          <Button sm variante="ghost" icono={<Copy size={14} />} onClick={() => copiar(lista.items, lista.items.length === 1 ? "nombre" : "nombres")}>Copiar la lista</Button>
        )}
      </div>
      {lista.items.length > 0 ? (
        <div className="desglose__tabla desglose__tabla--larga">
          <table className="liq-lista">
            {encabezado()}
            <tbody>
              {lista.items.map((x, i) => fila(x, i))}
              <tr className="liq-lista__resto liq-lista__total">
                <td />
                <td />
                <td>{v ? `${lista.total} con nombre + ${v.cantidad} que ${v.cantidad === 1 ? "viene" : "vienen"} de ${v.de} = ${lista.total + v.cantidad}` : `Total · ${lista.total}`}</td>
                <td />
                {conAgendado && <td />}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <p className="t-sm t-subtle">Ninguno cuenta este mes.</p>
      )}
      {v && (
        <p className="t-sm t-subtle">
          Los {v.cantidad} de {v.de} son lo que sobró de su tramo (no llegaron a completar otro): se suman al número, no a esta lista.
        </p>
      )}
      {excluidos.length > 0 && (
        <div className="stack-2">
          <div className="row-wrap">
            <Button sm variante="ghost" onClick={() => setVerExcluidos((x) => !x)}>
              {verExcluidos ? "Ocultar los que no cuentan" : `Ver ${lista.totalExcluidos === 1 ? "el que no cuenta" : `los ${lista.totalExcluidos ?? excluidos.length} que no cuentan`}, y por qué`}
            </Button>
            {verExcluidos && <Button sm variante="ghost" icono={<Copy size={14} />} onClick={() => copiar(excluidos, "que no cuentan", true)}>Copiar los que no cuentan</Button>}
          </div>
          {verExcluidos && (
            <div className="desglose__tabla desglose__tabla--larga">
              <table className="liq-lista">
                {encabezado(true)}
                <tbody>{excluidos.map((x, i) => fila(x, i, true))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ListaDeLoQueEntro({ lista }: { lista: ListaDesglose }) {
  const toast = useToast();
  const cobros = lista.tipo === "cobros";
  const moneda = lista.moneda;
  /* Los más grandes, o (si se guardó) todos los cobros, para compararlos con lo que lleva el closer. */
  const [verTodos, setVerTodos] = useState(false);
  const [verExcluidos, setVerExcluidos] = useState(false);
  const excluidos = lista.excluidos ?? [];
  const completa = verTodos && Boolean(lista.todos?.length);
  const filas = completa ? lista.todos! : lista.items;
  const total = (k: "monto" | "fee" | "neto") => r2(filas.reduce((a, x) => a + (k === "neto" ? x.neto ?? x.monto : x[k] ?? 0), 0));
  /* Quién cerró y por qué estrategia entró cada cobro: para chequear que no haya ventas de Yari ni lanzamientos internos. Lo guardado antes no lo trae. */
  const conQuien = cobros && filas.some((x) => x.closer || x.estrategia);
  const exConQuien = excluidos.some((x) => x.closer || x.estrategia);
  /* La lista de un ajuste dice qué le pasó a cada cobro desde el cierre («Salió: es de la estrategia…»), debajo del cliente. */
  const conMotivo = filas.some((x) => x.motivo);
  /* Lo que se quedó el procesador resta; en un cobro que salió (en negativo) vuelve. */
  const feeTexto = (v?: number) => (v ? `${v < 0 ? "+" : "−"}${plata(Math.abs(v), moneda)}` : "—");
  const fila = (x: ItemDesglose, i: number) => (
    <tr key={i}>
      <td className="liq-lista__fecha">{fecha(x.fecha)}</td>
      <td className="liq-lista__quien">
        <span>{x.cliente}</span>
        {(x.servicio || (cobros && x.procesador) || x.cuota) && (
          <span className="liq-lista__sub">
            {[x.servicio, cobros ? x.procesador : undefined, x.cuota, completa && x.ventaFecha ? `venta del ${fecha(x.ventaFecha)}` : undefined].filter(Boolean).join(" · ")}
          </span>
        )}
        {x.nota && <span className="liq-lista__sub">{x.nota}</span>}
        {x.motivo && <span className="liq-lista__cambio" data-sale={x.monto < 0 ? true : undefined}>{x.motivo}</span>}
      </td>
      {conQuien && <td className="liq-lista__txt">{x.closer ?? "—"}</td>}
      {conQuien && <td className="liq-lista__txt">{x.estrategia ?? "—"}</td>}
      <td className="liq-lista__num">{plata(x.monto, moneda)}</td>
      {cobros && <td className="liq-lista__num liq-lista__num--chico">{feeTexto(x.fee)}</td>}
      {cobros && <td className="liq-lista__num">{plata(x.neto ?? x.monto, moneda)}</td>}
    </tr>
  );
  /* Para pegar en una planilla o mandárselo al closer: una línea por cobro, separado por tabulaciones, con los números sin formato. */
  async function copiar() {
    const n2 = (v?: number) => (v ?? 0).toFixed(2);
    const lineas = [["Fecha", "Cliente", "Servicio", "Closer", "Estrategia", "Procesador", "Cuota", "Fecha de la venta", "Cobrado", "Lo que se quedó el procesador", "Neto", ...(conMotivo ? ["Qué cambió"] : [])].join("\t")];
    for (const x of filas) {
      lineas.push([x.fecha.slice(0, 10), x.cliente, x.servicio ?? "", x.closer ?? "", x.estrategia ?? "", x.procesador ?? "", x.cuota ?? "", x.ventaFecha?.slice(0, 10) ?? "", n2(x.monto), n2(x.fee), n2(x.neto ?? x.monto), ...(conMotivo ? [x.motivo ?? ""] : [])].join("\t"));
    }
    try { await navigator.clipboard.writeText(lineas.join("\n")); toast(`Copiados los ${filas.length} cobros: pegalos en una planilla.`); }
    catch { toast("No pude copiar. Probá de nuevo.", "err"); }
  }
  async function copiarExcluidos() {
    const n2 = (v?: number) => (v ?? 0).toFixed(2);
    const lineas = [["Fecha", "Cliente", "Servicio", "Closer", "Estrategia", "Procesador", "Cuota", "Fecha de la venta", "Cobrado", "Por qué no cuenta"].join("\t")];
    for (const x of excluidos) lineas.push([x.fecha.slice(0, 10), x.cliente, x.servicio ?? "", x.closer ?? "", x.estrategia ?? "", x.procesador ?? "", x.cuota ?? "", x.ventaFecha?.slice(0, 10) ?? "", n2(x.monto), x.motivo ?? ""].join("\t"));
    try { await navigator.clipboard.writeText(lineas.join("\n")); toast(`Copiados los ${excluidos.length} cobros que no cuentan: pegalos en una planilla.`); }
    catch { toast("No pude copiar. Probá de nuevo.", "err"); }
  }
  return (
    <section className="stack-2" aria-label={lista.titulo}>
      <h4 className="t-label">{completa ? `Los ${lista.total} cobros` : lista.titulo}{!completa && lista.resto ? ` (de ${lista.total})` : completa ? "" : ` (${lista.total})`}</h4>
      {lista.todos && (
        <div className="row-wrap">
          <Button sm variante="ghost" onClick={() => setVerTodos((v) => !v)}>
            {completa ? `Ver sólo los ${lista.items.length} más grandes` : `Ver los ${lista.total} cobros`}
          </Button>
          {completa && <Button sm variante="ghost" icono={<Copy size={14} />} onClick={copiar}>Copiar la lista</Button>}
        </div>
      )}
      <div className={completa ? "desglose__tabla desglose__tabla--larga" : "desglose__tabla"}>
        <table className="liq-lista">
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">{cobros ? "Cliente" : "Venta"}</th>
              {conQuien && <th scope="col">Closer</th>}
              {conQuien && <th scope="col">Estrategia</th>}
              <th scope="col" className="liq-lista__num">{cobros ? "Cobrado" : "Precio"}</th>
              {cobros && <th scope="col" className="liq-lista__num">Procesador</th>}
              {cobros && <th scope="col" className="liq-lista__num">Neto</th>}
            </tr>
          </thead>
          <tbody>
            {filas.map(fila)}
            {!completa && lista.resto && (
              <tr className="liq-lista__resto">
                <td />
                <td>Y {lista.resto.cantidad} {cobros ? (lista.resto.cantidad === 1 ? "cobro más" : "cobros más") : (lista.resto.cantidad === 1 ? "venta más" : "ventas más")}</td>
                {conQuien && <td />}
                {conQuien && <td />}
                <td className="liq-lista__num">{plata(lista.resto.monto, moneda)}</td>
                {cobros && <td className="liq-lista__num liq-lista__num--chico">{feeTexto(lista.resto.fee)}</td>}
                {cobros && <td className="liq-lista__num">{plata(lista.resto.neto ?? lista.resto.monto, moneda)}</td>}
              </tr>
            )}
            {completa && (
              <tr className="liq-lista__resto liq-lista__total">
                <td />
                <td>Total · {filas.length} cobros</td>
                {conQuien && <td />}
                {conQuien && <td />}
                <td className="liq-lista__num">{plata(total("monto"), moneda)}</td>
                {cobros && <td className="liq-lista__num liq-lista__num--chico">{feeTexto(total("fee"))}</td>}
                {cobros && <td className="liq-lista__num">{plata(total("neto"), moneda)}</td>}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {excluidos.length > 0 && (
        <div className="stack-2">
          <div className="row-wrap">
            <Button sm variante="ghost" onClick={() => setVerExcluidos((v) => !v)}>
              {verExcluidos ? "Ocultar los que no cuentan" : `Ver los ${lista.totalExcluidos ?? excluidos.length} cobros que no cuentan, y por qué`}
            </Button>
            {verExcluidos && <Button sm variante="ghost" icono={<Copy size={14} />} onClick={copiarExcluidos}>Copiar los que no cuentan</Button>}
          </div>
          {verExcluidos && (
            <>
              <p className="t-sm t-subtle">
                Son cobros del mes que no entran en este renglón, con el motivo de cada uno: una regla del esquema o una venta que es de
                otra persona. Sirven para comparar esta lista con la de otro: lo que a uno le cuenta y al otro no está acá.
              </p>
              <div className="desglose__tabla desglose__tabla--larga">
                <table className="liq-lista">
                  <thead>
                    <tr>
                      <th scope="col">Fecha</th>
                      <th scope="col">Cliente</th>
                      {exConQuien && <th scope="col">Closer</th>}
                      {exConQuien && <th scope="col">Estrategia</th>}
                      <th scope="col" className="liq-lista__num">Cobrado</th>
                      <th scope="col">Por qué no cuenta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {excluidos.map((x, i) => (
                      <tr key={i}>
                        <td className="liq-lista__fecha">{fecha(x.fecha)}</td>
                        <td className="liq-lista__quien">
                          <span>{x.cliente}</span>
                          <span className="liq-lista__sub">{[x.servicio, x.procesador, x.cuota].filter(Boolean).join(" · ")}</span>
                        </td>
                        {exConQuien && <td className="liq-lista__txt">{x.closer ?? "—"}</td>}
                        {exConQuien && <td className="liq-lista__txt">{x.estrategia ?? "—"}</td>}
                        <td className="liq-lista__num">{plata(x.monto, moneda)}</td>
                        <td className="liq-lista__motivo">{x.motivo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/* Los reembolsos que le bajan la comisión a quien cobra del profit: de quién es cada uno y cuánto le bajan en total (Aldana, 22/12:
   «¿a quien cobra del profit se le descuenta cuando una venta se reembolsa?»). Ya están restados adentro de los costos: acá sólo se nombran. */
function ReembolsosQueRestan({ r }: { r: ReembolsosDesglose }) {
  return (
    <section className="stack-2" aria-label="Los reembolsos que se descuentan">
      <h4 className="t-label">{r.items.length > 0 ? `Reembolsos que se le descuentan (${r.items.length})` : "Reembolsos del mes"}</h4>
      <div className="desglose__tabla">
        <table className="liq-lista">
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">Cliente</th>
              <th scope="col" className="liq-lista__num">Devuelto</th>
            </tr>
          </thead>
          <tbody>
            {r.items.map((x, i) => (
              <tr key={i}>
                <td className="liq-lista__fecha">{fecha(x.fecha)}</td>
                <td className="liq-lista__quien">
                  <span>{x.cliente}</span>
                  {(x.servicio || x.procesador) && <span className="liq-lista__sub">{[x.servicio, x.procesador].filter(Boolean).join(" · ")}</span>}
                  {x.nota && <span className="liq-lista__cambio">Esta venta no le suma comisión ({x.nota[0].toLowerCase() + x.nota.slice(1)}), pero el reembolso resta igual: es un costo del mes.</span>}
                </td>
                <td className="liq-lista__num">−{plata(x.monto, r.moneda)}</td>
              </tr>
            ))}
            {r.items.length > 0 && (
              <tr className="liq-lista__resto liq-lista__total">
                <td />
                <td>Total</td>
                <td className="liq-lista__num">−{plata(r.total, r.moneda)}</td>
              </tr>
            )}
            {r.noRestan?.map((x, i) => (
              <tr key={`no-${i}`}>
                <td className="liq-lista__fecha">{fecha(x.fecha)}</td>
                <td className="liq-lista__quien">
                  <span>{x.cliente}</span>
                  {(x.servicio || x.procesador) && <span className="liq-lista__sub">{[x.servicio, x.procesador].filter(Boolean).join(" · ")}</span>}
                  <span className="liq-lista__cambio">
                    Se devolvieron {plata(x.monto, r.moneda)}, pero esta venta no le suma comisión{x.nota ? ` (${x.nota[0].toLowerCase() + x.nota.slice(1)})` : ""}: tampoco
                    le resta. Sólo le cuenta lo que se quedó {x.procesador ?? "el procesador"}, que está en los costos.
                  </span>
                </td>
                <td className="liq-lista__num">No resta</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.items.length > 0 && <p className="t-sm t-subtle">
        Ya están restados en la cuenta de arriba, adentro de los costos del mes: no hay que descontarlos otra vez.
        {r.baja !== undefined && r.tasa !== undefined && (
          <> Son <b>{plata(r.baja, r.moneda)}</b> menos de comisión ({plata(r.total, r.moneda)}{r.imputado !== undefined ? ` × ${tasaTexto(r.imputado)}` : ""} × {tasaTexto(r.tasa)}), antes de contar que el closer y el director también devuelven la suya.</>
        )}
      </p>}
    </section>
  );
}

/* La cuenta entera de un renglón: regla, pasos, lo que entró y lo que conviene saber. */
function ContenidoDelDesglose({ d, monto }: { d: DesgloseLinea; monto?: number }) {
  return (
    <>
      <section className="stack-2" aria-label="La regla">
        <h4 className="t-label">La regla</h4>
        <p className="desglose__regla">{d.regla}</p>
        {d.confirmada !== undefined && (
          <div className="desglose__acordado">
            <span>
              <Badge variante={d.confirmada ? "success" : "warning"} icono={d.confirmada ? <Check size={12} /> : <AlertTriangle size={12} />}>
                {selloDeRegla(d.confirmada)}
              </Badge>
            </span>
            {d.criterio && <p className="t-sm"><b>Lo acordado:</b> {d.criterio}</p>}
          </div>
        )}
      </section>

      <section className="stack-2" aria-label="La cuenta">
        <h4 className="t-label">La cuenta</h4>
        <CuentaDelDesglose pasos={d.pasos} />
      </section>

      {d.reembolsos && <ReembolsosQueRestan r={d.reembolsos} />}

      {d.correccion && (
        <div className="liq__notapago" role="note">
          <AlertTriangle size={15} aria-hidden />
          <span>
            <b>Se corrigió a mano.</b> La cuenta da {plata(d.correccion.cuentaDaba, d.moneda)}
            {monto !== undefined ? `, pero se paga ${plata(monto, d.moneda)}` : ", pero se paga el monto corregido del renglón"}.
            {d.correccion.nota ? ` Motivo: ${d.correccion.nota}.` : ""}
          </span>
        </div>
      )}

      {d.lista && (d.lista.tipo === "agendas" ? <ListaDeAgendas lista={d.lista} /> : <ListaDeLoQueEntro lista={d.lista} />)}

      {d.avisos && d.avisos.length > 0 && (
        <section className="stack-2" aria-label="Para tener en cuenta">
          <h4 className="t-label">Para tener en cuenta</h4>
          <ul className="desglose__avisos">
            {d.avisos.map((a, i) => <li key={i}>{a}</li>)}
          </ul>
        </section>
      )}
    </>
  );
}

/* ---------- La ventana ---------- */

export function DesgloseRenglon({ miembroId, clave, periodo, onCerrar }: {
  miembroId: string; clave: string; periodo: string; onCerrar: () => void;
}) {
  const e = useEstado();
  const [mes, setMes] = useState(periodo);
  const [recalcular, setRecalcular] = useState(false);

  const liq = e.liquidaciones.find((x) => x.periodo === mes);
  const cerrada = liq?.estado === "cerrada" && Boolean(liq.resultado);
  /* El mes con el que se abrió la ventana, si sigue abierto: se calcula una vez y sirve para verlo y para la tabla de meses. */
  const liqInicial = e.liquidaciones.find((x) => x.periodo === periodo);
  const inicialAbierto = !(liqInicial?.estado === "cerrada" && liqInicial.resultado);
  const vivoInicial = useMemo(
    () => (inicialAbierto ? calcularLiquidacion(e, periodo, liqInicial) : null),
    [inicialAbierto, e, periodo, liqInicial],
  );
  /* Cerrada, con lo que quedó guardado; abierta (o recalculada a pedido), con los datos de hoy. */
  const deLaFoto = cerrada && !recalcular;
  const hoy = useMemo(
    () => (deLaFoto ? null : mes === periodo && vivoInicial ? vivoInicial : calcularLiquidacion(e, mes, liq)),
    [deLaFoto, e, mes, periodo, vivoInicial, liq],
  );
  const visto = renglonDe(deLaFoto ? liq?.resultado : hoy, miembroId, clave);
  const alCerrar = cerrada ? renglonDe(liq?.resultado, miembroId, clave) : undefined;

  /* Los meses de este renglón para ir y venir: los cerrados en los que estuvo, y el que se abrió. */
  const meses = useMemo(
    () => [...new Set([...mesesDelRenglon(e.liquidaciones, miembroId, clave), periodo])].sort(),
    [e.liquidaciones, miembroId, clave, periodo],
  );
  /* Lo que se liquidó (o se va a liquidar) ese mes: lo cerrado, con su foto; el abierto, con los datos de hoy. */
  const lineaDelMes = (m: string): LineaLiquidada | undefined => {
    const l = e.liquidaciones.find((x) => x.periodo === m);
    if (l?.estado === "cerrada" && l.resultado) return renglonDe(l.resultado, miembroId, clave)?.linea;
    return m === periodo ? renglonDe(vivoInicial, miembroId, clave)?.linea : undefined;
  };
  const i = meses.indexOf(mes);
  const irA = (p: string | undefined) => { if (p) { setMes(p); setRecalcular(false); } };

  const linea: LineaLiquidada | undefined = visto?.linea ?? alCerrar?.linea;
  const nombre = visto?.persona.nombre ?? alCerrar?.persona.nombre ?? "";
  const d = visto?.linea.desglose;

  const sinDesglose = deLaFoto && Boolean(visto) && !d;
  const cambio = recalcular && alCerrar && visto && Math.abs(alCerrar.linea.monto - visto.linea.monto) >= 0.005;

  return (
    <Modal
      abierto onCerrar={onCerrar} ancho
      titulo="Cómo se calculó"
      sub={[nombre, linea?.nombre, nombrePeriodo(mes)].filter(Boolean).join(" · ")}
      pie={<><span className="spacer" /><Button variante="secondary" onClick={onCerrar}>Cerrar</Button></>}
    >
      <div className="desglose">
        {meses.length > 1 && (
          <div className="desglose__mes" role="group" aria-label="Mes a mes">
            <IconButton etiqueta="Mes anterior de este renglón" disabled={i <= 0} onClick={() => irA(meses[i - 1])}><ChevronLeft size={18} /></IconButton>
            <span className="desglose__mes-nombre">{nombrePeriodo(mes)}</span>
            <IconButton etiqueta="Mes siguiente de este renglón" disabled={i < 0 || i >= meses.length - 1} onClick={() => irA(meses[i + 1])}><ChevronRight size={18} /></IconButton>
            <span className="t-sm t-subtle">{i + 1} de {meses.length} meses</span>
          </div>
        )}

        <div className="row-wrap">
          {deLaFoto
            ? <Badge variante="brand" icono={<Lock size={12} />}>{d ? "Como quedó al cerrar" : "Cerrada"}{liq?.cerradaEn ? ` el ${fechaLarga(liq.cerradaEn)}` : ""}</Badge>
            : recalcular
              ? <Badge variante="warning" icono={<RefreshCw size={12} />}>Recalculado con los datos de hoy</Badge>
              : <Badge variante="neutral">Con los datos de hoy: el mes sigue abierto</Badge>}
          {linea && <span className="t-sm t-muted">Monto del renglón: <b>{plata(linea.monto, linea.moneda)}</b></span>}
        </div>

        {!visto && (
          <div className="liq__notapago" role="note">
            <AlertTriangle size={15} aria-hidden />
            <span>
              {recalcular
                ? "Esta regla ya no está en lo que cobra esta persona, así que no se puede recalcular con los datos de hoy."
                : "No encontré este renglón en la liquidación de ese mes."}
              {recalcular && <>{" "}<button type="button" className="link" onClick={() => setRecalcular(false)}>Volver a lo que se cerró</button></>}
            </span>
          </div>
        )}

        {sinDesglose && (
          <div className="liq__notapago" role="note">
            <AlertTriangle size={15} aria-hidden />
            <span>
              <b>Se cerró antes de que se guardara el desglose.</b> El monto que se pagó es el de la liquidación, pero no quedó escrito
              cómo se llegó a él. Se puede ver una cuenta nueva con los datos de hoy: puede no coincidir con lo que se cerró.
              <span className="desglose__accion">
                <Button sm variante="secondary" icono={<RefreshCw size={14} />} onClick={() => setRecalcular(true)}>
                  Verlo recalculado con los datos de hoy
                </Button>
              </span>
            </span>
          </div>
        )}

        {recalcular && visto && (
          <div className="liq__notapago" role="note">
            <AlertTriangle size={15} aria-hidden />
            <span>
              <b>{cambio ? "No es lo que se cerró." : "Cuenta nueva, con los datos de hoy."}</b>{" "}
              {alCerrar
                ? cambio
                  ? `Se cerró en ${plata(alCerrar.linea.monto, alCerrar.linea.moneda)}; con los datos de hoy daría ${plata(visto.linea.monto, visto.linea.moneda)}.`
                  : `Da lo mismo que se cerró: ${plata(alCerrar.linea.monto, alCerrar.linea.moneda)}.`
                : "Esta cuenta se hizo con los datos de hoy."}
              {" "}<button type="button" className="link" onClick={() => setRecalcular(false)}>Volver a lo que se cerró</button>
            </span>
          </div>
        )}

        {d && <ContenidoDelDesglose d={d} monto={visto?.linea.monto} />}
        {visto && !d && !sinDesglose && (
          <p className="t-sm t-subtle">Este renglón no tiene una cuenta para mostrar.</p>
        )}

        {meses.length > 1 && (
          <section className="stack-2" aria-label="Mes a mes">
            <h4 className="t-label">Mes a mes</h4>
            <div className="desglose__tabla">
              <table className="liq-lista liq-mesames">
                <thead>
                  <tr>
                    <th scope="col">Mes</th>
                    <th scope="col">Cómo dio</th>
                    <th scope="col" className="liq-lista__num">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {[...meses].reverse().map((m) => {
                    const l = lineaDelMes(m);
                    return (
                      <tr key={m} data-actual={m === mes ? true : undefined}>
                        <th scope="row">
                          {m === mes
                            ? <span>{nombrePeriodo(m)}</span>
                            : <button type="button" className="link" onClick={() => irA(m)}>{nombrePeriodo(m)}</button>}
                        </th>
                        <td>{l?.detalle ?? "—"}</td>
                        <td className="liq-lista__num">{l ? plata(l.monto, l.moneda) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}
