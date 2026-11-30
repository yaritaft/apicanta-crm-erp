"use client";

import { enRangoDeDias, type RangoDeDias } from "@/lib/dia-negocio";
import { tieneSaldoPropio } from "@/lib/cuenta-unificada";
import React, { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, ArrowRightLeft, Check, Pencil, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import { InfoMetrica } from "@/components/ui/InfoMetrica";
import { Ayuda, Badge, Button, Card, Chip, Field, IconButton, Input, Textarea, type VarianteBadge } from "@/components/ui/ui";
import { InputMonto } from "@/components/ui/InputMonto";
import { Asistente, Opcion, Pregunta } from "@/components/ui/Asistente";
import { ResumenAsistente } from "@/components/ui/ResumenAsistente";
import { DataTable } from "@/components/ui/DataTable";
import { Confirmar, ModalForm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { acciones, nuevoId } from "@/lib/store";
import { nube } from "@/lib/supabase";
import { fecha, fechaLarga, money, num } from "@/lib/format";
import { escribirMonto, leerMonto } from "@/lib/gastos";
import { ultimoArqueo } from "@/lib/caja";
import { useParamsURL, useTablaURL } from "@/lib/useParamsURL";
import {
  AYUDA_SITUACION, cambioDe, cambioDeLlegada, CATEGORIA_COSTO, cobroDeLaLlegada, conComisionDelRetiro, costoDe, esMotivoDeMovimiento, esperaLlegada, faltaComisionDelRetiro, gastoDelCosto,
  llegadaDeCobro, LLEGADA_A_MANO, parecidos, paseDelDeposito, paseQuePisaUnCobro, porQueNoEsMovimiento, problemasDelMovimiento, resumenDePases, rutaDe, SALIDA_A_MANO, situacionDe, TEXTO_SITUACION, type Punta, type Situacion,
} from "@/lib/traspasos";
import type { EstadoApp, EstadoTraspaso, Moneda, Movimiento, Traspaso } from "@/lib/types";

/* ==================================================================
   Movimientos entre cuentas propias (lib/traspasos.ts), en la Caja.

   La plata que pasa de una cuenta a otra: no es ingreso ni gasto. La
   lista muestra de dónde a dónde, cuánto salió y cuánto llegó, lo que
   costó y en qué está cada uno: conciliado (se vio salir y llegar), en
   camino, salió y no llegó, por confirmar. Se cargan a mano o los trae
   «Buscar en las cuentas», que le pregunta a Mercury y a Stripe lo mismo
   que el cron revisa cada hora.
   ================================================================== */

const TONO: Record<Situacion, VarianteBadge> = {
  "conciliado": "success", "en-camino": "accent", "no-llego": "danger", "detectado": "info",
  "a-mano": "neutral", "por-confirmar": "warning", "ignorado": "neutral", "falta-comision": "warning", "diferencia": "warning",
};

/* Quién dijo que no, en los avisos de «Buscar en las cuentas». */
const NOMBRE_DE: Record<string, string> = { mercury: "Mercury", stripe: "Stripe", supabase: "La base" };

type Filtro = "" | "por-confirmar" | "no-llego" | "en-camino" | "ignorado" | "falta-comision" | "diferencia";
const diaAr = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10);
const nombreCuenta = (e: EstadoApp, id?: string) => e.procesadores.find((p) => p.id === id)?.nombre ?? "otra cuenta";
const monedaDe = (e: EstadoApp, id?: string): Moneda => e.procesadores.find((p) => p.id === id)?.moneda ?? "USD";
const plata = (n: number, m: Moneda) => money(n, m, Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2);
/* Un monto guardado, como se escribe en el formulario: 3.900 · 5.230,40. */
const enTexto = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

export function PasesEntreCuentas({ e, onNuevo, onEditar, rango, plegable = false }: {
  e: EstadoApp;
  onNuevo: () => void;
  onEditar: (t: Traspaso) => void;
  /* Adentro de un paso del mes: sólo los movimientos de esos días (lo de otros meses va en el cierre de su mes). */
  rango?: RangoDeDias | null;
  /* En la Caja arranca cerrado: se ve lo que espera a alguien y la lista entera se abre al tocarla. */
  plegable?: boolean;
}) {
  const toast = useToast();
  const [v, setV] = useParamsURL({ pases: "" });
  const [verLista, setVerLista] = useState(false);
  const filtro = (["por-confirmar", "no-llego", "en-camino", "ignorado", "falta-comision", "diferencia"].includes(v.pases) ? v.pases : "") as Filtro;
  const tabla = useTablaURL("pases", { clave: "fecha", desc: true }, ["fecha", "ruta", "sale", "llega", "costo", "estado"]);
  const [buscando, setBuscando] = useState(false);
  const [borrar, setBorrar] = useState<Traspaso | null>(null);
  /* El retiro de Hotmart al que se le carga cuánto salió. */
  const [comision, setComision] = useState<Traspaso | null>(null);

  /* Un depósito, una sola decisión (lib/traspasos.ts): lo que se decide acá del pase acomoda solo al cobro del mismo depósito en Conciliación.
     Se dice en el aviso, para que nadie vaya después a buscarlo a la bandeja. */
  const conElCobro = (t: Pick<Traspaso, "llegadaRef">, cuenta: boolean): string => {
    const cobro = cobroDeLaLlegada(e.movimientos, t);
    if (cuenta) return cobro?.estado === "pendiente" ? ` El cobro de ${plata(cobro.monto, cobro.moneda)} salió de la bandeja de Conciliación.` : "";
    return cobro?.estado === "ignorado" && esMotivoDeMovimiento(cobro.motivo) ? ` El cobro de ${plata(cobro.monto, cobro.moneda)} vuelve a la bandeja de Conciliación.` : "";
  };

  const ahora = Math.floor(Date.now() / 60000) * 60000;
  const delPeriodo = useMemo(
    () => (rango ? (e.traspasos ?? []).filter((t) => enRangoDeDias(t.fecha, rango)) : e.traspasos ?? []),
    [e.traspasos, rango?.desde, rango?.hasta], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const todos = useMemo(() => delPeriodo.map((t) => ({ ...t, situacion: situacionDe(t, ahora) })), [delPeriodo, ahora]);
  const resumen = useMemo(() => resumenDePases(delPeriodo, ahora), [delPeriodo, ahora]);
  const descartados = todos.filter((t) => t.situacion === "ignorado").length;
  const dobles = useMemo(() => todos.filter((t) => paseQuePisaUnCobro(e.movimientos, t)).length, [todos, e.movimientos]);
  const filas = todos.filter((t) => (filtro ? t.situacion === filtro : t.situacion !== "ignorado"));
  /* El movimiento tal cual está guardado: la situación es sólo de esta lista. */
  const editar = (id: string) => { const t = (e.traspasos ?? []).find((x) => x.id === id); if (t) onEditar(t); };

  /* Le pregunta ahora a las cuentas conectadas (lo mismo que el cron
     revisa cada hora) y ata lo que encuentra. Con la base, guarda el
     servidor: parte de lo que hay guardado ahora, no de lo que este
     navegador cargó hace un rato, y después se vuelve a traer la lista. */
  async function buscar() {
    setBuscando(true);
    try {
      const sesion = nube ? (await nube.auth.getSession()).data.session : null;
      const r = await fetch(`/api/pasarelas/sync?solo=pases${nube ? "&guardar=1" : ""}`, { headers: sesion ? { Authorization: `Bearer ${sesion.access_token}` } : {} });
      const data = (await r.json()) as {
        puntas?: Punta[]; pases?: { nuevos: number; conciliados: number }; pasesGuardados?: boolean;
        conectadas?: string[]; errores?: { proveedor: string; mensaje: string }[]; error?: string;
      };
      if (!r.ok) throw new Error(data.error ?? "No se pudo consultar las cuentas.");
      if (data.errores?.length) toast(`${NOMBRE_DE[data.errores[0].proveedor] ?? data.errores[0].proveedor}: ${data.errores[0].mensaje}`, "err");
      if (!data.conectadas?.length) {
        toast("Ninguna cuenta está conectada para avisar sola (Mercury, Stripe): mientras tanto, cargalos a mano.", "info");
        return;
      }
      const guardoElServidor = Boolean(data.pasesGuardados) && await acciones.traerTraspasos();
      const { nuevos, conciliados } = guardoElServidor ? data.pases ?? { nuevos: 0, conciliados: 0 } : acciones.importarPuntas(data.puntas ?? []);
      toast(nuevos || conciliados
        ? [nuevos ? `${num(nuevos)} ${nuevos === 1 ? "movimiento nuevo" : "movimientos nuevos"}` : "", conciliados ? `${num(conciliados)} ${conciliados === 1 ? "conciliado" : "conciliados"}` : ""].filter(Boolean).join(" y ") + "."
        : "No hay movimientos entre cuentas nuevos.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo consultar las cuentas.", "err");
    } finally {
      setBuscando(false);
    }
  }

  const cuenta = (id: string | undefined, falta: string) =>
    id ? <span className="truncate">{e.procesadores.find((p) => p.id === id)?.nombre ?? "Cuenta borrada"}</span> : <span className="t-subtle">{falta}</span>;

  return (
    <Card style={{ padding: 0 }}>
      <div className="pases__cabeza" style={{ padding: "var(--space-4) var(--space-4) 0" }}>
        <div className="fz-cabtabla fz-cabtabla--suelta" style={{ marginBottom: "var(--space-3)" }}>
          <div className="fz-cabtabla__tit">
            <h2 className="card-head__title">Movimientos entre cuentas</h2>
            <InfoMetrica titulo="Movimientos entre cuentas" ayuda="La plata que pasa de una cuenta tuya a otra (de Stripe a Mercury, de Mercury a la Financiera). No es ingreso ni gasto: no mueve el total de la caja; lo que cueste el pase sí queda como gasto." />
            <span className="t-sm t-subtle">{num(todos.length - descartados)} en total</span>
          </div>
          <div className="row-wrap">
            <Button sm variante="ghost" icono={<RefreshCw size={15} />} cargando={buscando} onClick={() => void buscar()}
              title="Le pregunta ahora a Mercury y a Stripe. Igual se revisa solo cada hora.">Buscar en las cuentas</Button>
            {plegable && !filtro && <Button sm variante="ghost" onClick={() => setVerLista((x) => !x)}>{verLista ? "Ocultar la lista" : "Ver la lista"}</Button>}
          </div>
        </div>
        <div className="row-wrap pases__filtros">
          {(!plegable || verLista || filtro) && <Chip activo={filtro === ""} onClick={() => setV({ pases: null })}>Todos</Chip>}
          {resumen.faltaComision > 0 && (
            <Chip activo={filtro === "falta-comision"} count={resumen.faltaComision} title="Retiros de Hotmart sin la comisión cargada"
              onClick={() => setV({ pases: filtro === "falta-comision" ? null : "falta-comision" })}>Falta la comisión</Chip>
          )}
          {resumen.diferencias > 0 && (
            <Chip activo={filtro === "diferencia"} count={resumen.diferencias} title="Stripe o Whop: salió un monto y llegó otro"
              onClick={() => setV({ pases: filtro === "diferencia" ? null : "diferencia" })}>Salió ≠ llegó</Chip>
          )}
          {(!plegable || verLista || filtro || resumen.porConfirmar > 0) && <Chip activo={filtro === "por-confirmar"} count={resumen.porConfirmar} onClick={() => setV({ pases: filtro === "por-confirmar" ? null : "por-confirmar" })}>Por confirmar</Chip>}
          {(!plegable || verLista || filtro || resumen.noLlegaron > 0) && <Chip activo={filtro === "no-llego"} count={resumen.noLlegaron} onClick={() => setV({ pases: filtro === "no-llego" ? null : "no-llego" })}>Salieron y no llegaron</Chip>}
          {(!plegable || verLista || filtro || resumen.enCamino > 0) && <Chip activo={filtro === "en-camino"} count={resumen.enCamino} onClick={() => setV({ pases: filtro === "en-camino" ? null : "en-camino" })}>En camino</Chip>}
          {descartados > 0 && <Chip activo={filtro === "ignorado"} count={descartados} onClick={() => setV({ pases: filtro === "ignorado" ? null : "ignorado" })}>Descartados</Chip>}
        </div>
      </div>
      {dobles > 0 && (
        <div style={{ padding: "var(--space-3) var(--space-4) 0" }}>
          <Ayuda titulo={dobles === 1 ? "Un movimiento entre cuentas es en realidad el cobro de un cliente" : `${num(dobles)} movimientos entre cuentas son en realidad cobros de clientes`} icono={<AlertTriangle size={18} />}>
            Ese depósito ya está conciliado con una cuota y además figura como plata que pasó entre cuentas: se cuenta dos veces en el arqueo.
            Abrilo y elegí «No: es un cobro de un cliente».
          </Ayuda>
        </div>
      )}
      {resumen.faltaComision > 0 && filtro !== "falta-comision" && (
        <div style={{ padding: "var(--space-3) var(--space-4) 0" }}>
          <Ayuda titulo={resumen.faltaComision === 1 ? "Falta cargar la comisión de un retiro de Hotmart" : `Faltan cargar las comisiones de ${num(resumen.faltaComision)} retiros de Hotmart`} icono={<AlertTriangle size={18} />}>
            Hotmart cobra por mandar la plata a Mercury: en el banco entra menos de lo que salió. Para que el arqueo no sospeche de eso,
            mirá en Hotmart cuánto salió de cada retiro y cargalo.{" "}
            <button type="button" className="link" onClick={() => setV({ pases: "falta-comision" })}>Ver los que faltan</button>
          </Ayuda>
        </div>
      )}
      {plegable && !verLista && !filtro ? <div style={{ height: "var(--space-4)" }} /> : <DataTable
        filas={filas}
        orden={tabla.orden} onOrden={tabla.onOrden} pagina={tabla.pagina} onPagina={tabla.onPagina} porPagina={15}
        onFila={(t) => editar(t.id)}
        etiquetaFila={(t) => `Ver el movimiento de ${rutaDe(e, t)}`}
        columnas={[
          {
            clave: "fecha", titulo: "Fecha", tipo: "primary", orden: (t) => t.fecha,
            celda: (t) => (
              <span className="pases__fecha">
                {fechaLarga(t.fecha)}
                {t.fechaLlega && diaAr(t.fechaLlega) !== diaAr(t.fecha) && <span className="pases__llego">llegó el {fecha(t.fechaLlega)}</span>}
              </span>
            ),
          },
          {
            clave: "ruta", titulo: "De qué cuenta a cuál", orden: (t) => rutaDe(e, t),
            celda: (t) => (
              <span className="pases__ruta" title={t.contraparte ? `Según el banco: ${t.contraparte}` : undefined}>
                {cuenta(t.origenId, "Falta de cuál")}
                <span className="pases__a"><ArrowRight size={14} aria-label="a" />{cuenta(t.destinoId, "Falta a cuál")}</span>
              </span>
            ),
          },
          { clave: "sale", titulo: "Salió", tipo: "num", orden: (t) => t.montoSale, celda: (t) => plata(t.montoSale, t.monedaSale) },
          {
            clave: "llega", titulo: "Llegó", tipo: "num", orden: (t) => t.montoLlega,
            celda: (t) => (t.situacion === "en-camino" || t.situacion === "no-llego"
              ? <span className="t-subtle">Todavía no</span> : plata(t.montoLlega, t.monedaLlega)),
          },
          {
            clave: "costo", titulo: "Costó", tipo: "num", orden: (t) => costoDe(t),
            celda: (t) => {
              const costo = costoDe(t);
              const cambio = cambioDe(t);
              if (cambio) return <span className="t-subtle" title="Entre pesos y dólares no es un costo: es el cambio.">a $ {num(cambio)}</span>;
              if (t.situacion === "falta-comision") return <span className="t-subtle" title="Todavía no se cargó cuánto salió de Hotmart.">Falta cargarla</span>;
              if (!(costo > 0)) return <span className="t-subtle">—</span>;
              return <span title={t.gastoId ? `Cargado como gasto en ${CATEGORIA_COSTO}` : "No se cargó como gasto"}>{plata(costo, t.monedaSale)}{!t.gastoId && <span className="t-sm t-subtle"> · sin cargar</span>}</span>;
            },
          },
          {
            clave: "estado", titulo: "Estado", orden: (t) => TEXTO_SITUACION[t.situacion],
            celda: (t) => (
              <span className="pases__estado">
                <span title={AYUDA_SITUACION[t.situacion]}><Badge variante={TONO[t.situacion]}>{TEXTO_SITUACION[t.situacion]}</Badge></span>
                {paseQuePisaUnCobro(e.movimientos, t) && (
                  <span title="Este depósito ya está conciliado como el cobro de una cuota: contarlo también como pase cuenta la plata dos veces. Abrilo y elegí «No»."><Badge variante="danger">Ya es un cobro</Badge></span>
                )}
              </span>
            ),
          },
        ]}
        acciones={(t) => (
          t.situacion === "por-confirmar" ? (
            /* Lo que hay que decidir, a la vista: no escondido hasta pasar el mouse. */
            <span className="pases__decidir">
              <Button sm variante="secondary" icono={<Check size={14} />} title="Sí, es plata que pasó entre dos cuentas tuyas" aria-label="Sí, es un movimiento entre cuentas"
                onClick={() => { const cobro = conElCobro(t, true); acciones.marcarTraspaso(t.id, "confirmado"); toast(`Confirmado: cuenta como movimiento entre cuentas.${cobro}`); }}>Sí</Button>
              <Button sm variante="ghost" icono={<X size={14} />} title="No es un movimiento entre cuentas: no se cuenta" aria-label="No es un movimiento entre cuentas"
                onClick={() => { acciones.marcarTraspaso(t.id, "ignorado"); toast("Descartado: no cuenta como movimiento entre cuentas.", "ok", { texto: "Deshacer", onClick: () => acciones.marcarTraspaso(t.id, "propuesto") }); }}>No</Button>
            </span>
          ) : t.situacion === "falta-comision" ? (
            <span className="pases__decidir">
              <Button sm variante="secondary" icono={<Pencil size={14} />} title="Cargá cuánto salió de Hotmart: la diferencia con lo que llegó es la comisión del retiro"
                onClick={() => setComision((e.traspasos ?? []).find((x) => x.id === t.id) ?? null)}>Cargar la comisión</Button>
            </span>
          ) : t.situacion === "ignorado" ? (
            <IconButton etiqueta="Volver a contarlo" onClick={() => { const cobro = conElCobro(t, true); acciones.marcarTraspaso(t.id, "confirmado"); toast(`Vuelve a contar como movimiento entre cuentas.${cobro}`); }}><RotateCcw size={15} /></IconButton>
          ) : (
            <>
              {(t.situacion === "en-camino" || t.situacion === "no-llego") && (
                <Button sm variante="secondary" icono={<Check size={14} />} aria-label={`Ya llegó: ${rutaDe(e, t)}`}
                  title="El banco ya lo acreditó en la cuenta de destino: deja de figurar en camino"
                  onClick={() => {
                    const orig = (e.traspasos ?? []).find((x) => x.id === t.id);
                    if (!orig) return;
                    acciones.guardarLlegadas([{ id: t.id, cambios: cambioDeLlegada(orig, false, ultimoArqueo(e)?.fecha ?? null, new Date().toISOString()) }], `Se marcó que llegó el movimiento de ${rutaDe(e, orig)}.`);
                    toast("Listo: ya llegó. Deja de figurar en camino.");
                  }}>Ya llegó</Button>
              )}
              <IconButton etiqueta="Corregir" onClick={() => editar(t.id)}><Pencil size={15} /></IconButton>
              {t.origen === "api" && (
                <IconButton etiqueta="No es un movimiento entre cuentas"
                  onClick={() => { const cobro = conElCobro(t, false); acciones.marcarTraspaso(t.id, "ignorado"); toast(`Descartado: ya no cuenta como movimiento entre cuentas.${cobro}`, "ok", { texto: "Deshacer", onClick: () => acciones.marcarTraspaso(t.id, "confirmado") }); }}><X size={15} /></IconButton>
              )}
              <IconButton etiqueta="Borrar" onClick={() => setBorrar((e.traspasos ?? []).find((x) => x.id === t.id) ?? null)}><Trash2 size={15} /></IconButton>
            </>
          )
        )}
        vacio={
          filtro ? <p className="t-sm t-muted" style={{ padding: 16 }}>Ninguno en esa situación.</p> : (
            <div className="pases__vacio">
              <p className="t-sm t-muted">Todavía no hay movimientos entre cuentas. Cargá el primero, o buscá los que ya vieron las cuentas conectadas.</p>
              <Button sm variante="secondary" icono={<ArrowRightLeft size={15} />} onClick={onNuevo}>Registrar un movimiento</Button>
            </div>
          )
        }
      />}
      <Confirmar
        abierto={borrar !== null} onCerrar={() => setBorrar(null)} confirmarTexto="Borrar"
        titulo="¿Borrar este movimiento entre cuentas?"
        texto={borrar ? `Se borra el de ${rutaDe(e, borrar)} del ${fechaLarga(borrar.fecha)}${borrar.gastoId ? ", con el gasto de lo que costó" : ""}.${borrar.origen === "api" ? " Lo detectó la sincronización: si lo que querés es que no cuente, descartalo en vez de borrarlo, porque al buscar de nuevo vuelve a aparecer." : ""}` : ""}
        onConfirmar={() => { if (borrar) { acciones.borrarTraspaso(borrar.id); toast("Movimiento borrado."); } }}
      />
      {comision && (
        <ComisionDelRetiro e={e} traspaso={comision} onCerrar={() => setComision(null)} onListo={(m) => { setComision(null); toast(m); }} />
      )}
    </Card>
  );
}

/* ---------- Cargar la comisión de un retiro (Hotmart → Mercury) ----------
   La plata llegó; falta decir cuánto salió de Hotmart. La diferencia es lo
   que cobró por el retiro y queda como gasto «Comisión de retiro Hotmart».
   Nada se carga solo: si no cobró nada, se dice igual (salió = llegó). */

export function ComisionDelRetiro({ e, traspaso, onCerrar, onListo }: {
  e: EstadoApp;
  traspaso: Traspaso;
  onCerrar: () => void;
  onListo: (mensaje: string) => void;
}) {
  const [salio, setSalio] = useState(enTexto(traspaso.montoSale));
  const origen = e.procesadores.find((p) => p.id === traspaso.origenId)?.nombre ?? "la cuenta";
  const destino = e.procesadores.find((p) => p.id === traspaso.destinoId)?.nombre ?? "el banco";
  const monto = leerMonto(salio);
  const sale = Number.isFinite(monto) ? monto : 0;
  const nuevo = conComisionDelRetiro(traspaso, sale);
  const comision = costoDe(nuevo);
  const problema = !(sale > 0) ? "Poné cuánto salió" : sale < traspaso.montoLlega ? "Salió menos de lo que llegó: revisá el monto" : null;
  const gasto = comision > 0 ? gastoDelCosto(e, nuevo, 0) : null;

  function guardar() {
    if (problema) return;
    acciones.guardarTraspaso(nuevo, gasto);
    onListo(gasto
      ? `Comisión de ${origen} cargada: ${plata(comision, nuevo.monedaSale)} quedaron como gasto.`
      : `Listo: de ${origen} salió lo mismo que llegó, no hubo comisión.`);
  }

  return (
    <ModalForm abierto onCerrar={onCerrar} onGuardar={guardar} puedeGuardar={!problema} guardarTexto="Cargar la comisión"
      titulo={`Comisión del retiro de ${origen}`}
      sub={`El ${fechaLarga(traspaso.fecha)} llegaron ${plata(traspaso.montoLlega, traspaso.monedaLlega)} a ${destino}. Mirá en ${origen} cuánto salió de verdad.`}>
      <div className="form-grid">
        <Field label={`Salió de ${origen} (${traspaso.monedaSale === "USD" ? "US$" : "$"})`} ayuda={`Lo que decía ${origen} antes de mandarlo.`}>
          <InputMonto value={salio} placeholder="1.025" aria-label={`Cuánto salió de ${origen}`} autoFocus onChange={(ev) => setSalio(ev.target.value)} />
        </Field>
        <Field label="Llegó">
          <Input value={plata(traspaso.montoLlega, traspaso.monedaLlega)} readOnly aria-label="Cuánto llegó" />
        </Field>
      </div>
      <p className="t-sm pases__nota" role="status">
        {problema ? problema
          : comision > 0 ? <><strong>La comisión del retiro fue {plata(comision, nuevo.monedaSale)}.</strong> Queda como gasto en «{CATEGORIA_COSTO}» («Comisión de retiro {origen}»).</>
            : <><strong>No hubo comisión:</strong> salió lo mismo que llegó. Queda anotado para que no se vuelva a pedir.</>}
      </p>
    </ModalForm>
  );
}

/* ---------- Registrar o corregir uno ----------
   Una pregunta por pantalla, como el asistente de gastos y el de devoluciones (Juan Cruz, 23/10: «una banda de data en una sola pantalla»):
   de qué cuenta salió, a cuál llegó, cuánto salió, cuánto llegó, el día, lo que costó (sólo si costó algo) y una nota; al final «Revisá y
   cargá» con un «Cambiar» en cada dato. Un movimiento que detectó la sincronización arranca en la pregunta que importa («¿es plata que pasó
   entre cuentas tuyas?»); uno que se corrige, en la revisión; un cobro que en realidad es un pase ya trae la cuenta y lo que llegó. */

type PasoId = "decision" | "de" | "a" | "sale" | "llega" | "dia" | "costo" | "nota" | "revisar";
const NOMBRE_PASO: Record<PasoId, string> = {
  decision: "¿Es un pase?", de: "De", a: "A", sale: "Salió", llega: "Llegó", dia: "Día", costo: "Costo", nota: "Nota", revisar: "Revisá y cargá",
};

export function FormTraspaso({ e, traspaso, desdeCobro, onCerrar, onListo }: {
  e: EstadoApp;
  /* El que se corrige; sin él, uno nuevo. */
  traspaso?: Traspaso | null;
  /* Un cobro de Conciliación que en realidad es un movimiento entre cuentas: la cuenta y lo que llegó ya se saben
     (son los del cobro); falta decir de dónde salió, o que todavía no se sabe. Al guardar, el cobro queda sin venta. */
  desdeCobro?: Movimiento | null;
  onCerrar: () => void;
  onListo: (mensaje: string) => void;
}) {
  const toast = useToast();
  const t0 = traspaso ?? null;
  const cobro = !t0 ? desdeCobro ?? null : null;
  /* El mismo depósito, que la cuenta ya había visto como un pase (la sincronización lo propone cuando la otra parte es una cuenta propia) o
     que alguien ya cargó: desde el cobro no se carga OTRO, se confirma ése con lo que se diga acá (Aldana, 25/11: el pase de Bank of America
     a Mercury ya estaba y «Dejarlo como movimiento entre cuentas» no hacía nada). Se mira una vez, al abrir. */
  const [ya] = useState<Traspaso | undefined>(() => (cobro ? paseDelDeposito(e.traspasos, cobro) : undefined));
  const [origenId, setOrigenId] = useState(t0?.origenId ?? ya?.origenId ?? "");
  const [destinoId, setDestinoId] = useState(t0?.destinoId ?? (cobro ? cobro.procesadorId ?? `proc_${cobro.proveedor}` : ""));
  const [dia, setDia] = useState(diaAr(t0?.fecha ?? cobro?.fecha ?? new Date().toISOString()));
  const [sale, setSale] = useState(t0 ? enTexto(t0.montoSale) : cobro ? enTexto(cobro.monto) : "");
  /* Lo que llegó sigue a lo que salió hasta que alguien lo cambia (en un cobro, es el monto del cobro y no se toca). */
  const [llega, setLlega] = useState(t0 ? enTexto(t0.montoLlega) : cobro ? enTexto(cobro.monto) : "");
  const [llegaTocado, setLlegaTocado] = useState(Boolean(t0) || Boolean(cobro));
  const [tc, setTc] = useState(e.ajustes.tipoCambio > 0 ? escribirMonto(e.ajustes.tipoCambio) : "");
  const [conGasto, setConGasto] = useState(t0 ? Boolean(t0.gastoId) || costoDe(t0) === 0 : true);
  const [notas, setNotas] = useState(t0?.notas ?? ya?.notas ?? "");
  /* Lo que detectó la sincronización lo decide quien lo mira, y guardar una nota NO lo decide (Aldana, 13/10: quiso dejar un comentario en un
     depósito «por confirmar» y quedó confirmado como pase de Hotmart, cuando era el pago de un alumno). Sin tocar nada, queda como estaba. */
  const detectado = t0?.origen === "api";
  const [decision, setDecision] = useState<EstadoTraspaso>(t0?.estado ?? "confirmado");
  const estado: EstadoTraspaso = detectado ? decision : "confirmado";
  const conDecision = detectado && Boolean(t0);
  /* Del cobro que la cuenta ya vio como pase se sabe todo (de dónde salió, cuánto, el día): directo a revisar y confirmar. */
  const yaSeSabe = Boolean(ya?.origenId);
  const [pasoId, setPasoId] = useState<PasoId>(() => (t0 ? (conDecision ? "decision" : "revisar") : yaSeSabe ? "revisar" : "de"));
  const [vioRevision, setVioRevision] = useState(() => (Boolean(t0) && !conDecision) || yaSeSabe);
  /* El mismo depósito, ya conciliado como el cobro de una cuota: contarlo también como pase lo cuenta dos veces. */
  const cobroDelDeposito = useMemo(() => (t0 ? cobroDeLaLlegada(e.movimientos, t0) : undefined), [e.movimientos, t0]);
  const pisaUnCobro = Boolean(t0) && Boolean(paseQuePisaUnCobro(e.movimientos, { llegadaRef: t0?.llegadaRef, estado }));
  /* Lo vio salir una cuenta y falta verlo llegar a una que avisa: se puede
     dar por llegado a mano (y volver atrás, si se marcó de más). */
  const aMano = t0?.llegadaRef === LLEGADA_A_MANO;
  const [yaLlego, setYaLlego] = useState(aMano);
  const faltaLlegar = Boolean(t0) && esperaLlegada({ salidaRef: t0?.salidaRef, llegadaRef: aMano ? undefined : t0?.llegadaRef, destinoId: destinoId || undefined });
  /* ¿Ya llegó a la cuenta de destino? Si el banco todavía no lo acreditó, la cuenta de destino no lo espera en el arqueo (Aldana, 11/11: un pase de
     US$ 100 cargado el día que salió figuraba llegado, y Mercury «faltaba» esa plata al contar). Lo que ya vio llegar un banco no se pregunta. */
  const [todavia, setTodavia] = useState(Boolean(t0?.todaviaNoLlego));
  const sePregunta = !cobro && !faltaLlegar && !(t0?.llegadaRef && t0.llegadaRef !== LLEGADA_A_MANO);

  /* Sin saber de dónde salió (sólo para un cobro) no hay otra moneda ni otro monto: sale lo mismo que llegó. */
  const sinOrigen = Boolean(cobro) && !origenId;
  const monedaLlega = monedaDe(e, destinoId);
  const monedaSale = sinOrigen ? monedaLlega : monedaDe(e, origenId);
  const mismaMoneda = monedaSale === monedaLlega;
  const montoLlega = leerMonto(llegaTocado || !mismaMoneda ? llega : sale);
  const montoSale = sinOrigen ? montoLlega : leerMonto(sale);
  /* El que se corrige conserva su hora; el de hoy, ahora (no al mediodía:
     quedaría en el futuro y la caja no lo contaría hasta entonces). */
  const fechaDeAntes = t0?.fecha ?? ya?.fecha;
  const fechaIso = fechaDeAntes && diaAr(fechaDeAntes) === dia ? fechaDeAntes
    : dia === diaAr(new Date().toISOString()) ? new Date().toISOString() : new Date(`${dia}T15:00:00.000Z`).toISOString();

  const borrador: Traspaso = {
    ...(t0 ?? ya ?? { id: nuevoId("tra"), origen: "manual", creadoEn: new Date().toISOString(), por: e.ajustes.responsable || undefined }),
    fecha: fechaIso, origenId: origenId || undefined, destinoId: destinoId || undefined,
    montoSale: Number.isFinite(montoSale) ? montoSale : 0, monedaSale,
    montoLlega: Number.isFinite(montoLlega) ? montoLlega : 0, monedaLlega,
    estado,
    notas: notas.trim() || undefined,
    ...(cobro ? { llegadaRef: llegadaDeCobro(cobro) } : {}),
    ...(faltaLlegar || aMano ? { llegadaRef: faltaLlegar && yaLlego ? LLEGADA_A_MANO : undefined } : {}),
    /* Lo que ya vio llegar un banco no se toca; de lo demás, lo que se dijo. Si estaba en camino y ahora llegó, el día de llegada es el de hoy. */
    ...(sePregunta
      ? todavia ? { todaviaNoLlego: true, ...(aMano ? { llegadaRef: undefined } : {}) }
        : t0?.todaviaNoLlego ? cambioDeLlegada(t0, false, ultimoArqueo(e)?.fecha ?? null, new Date().toISOString()) : {}
      : {}),
  };
  /* Si era un retiro sin comisión y se corrigió cuánto salió, ya se miró. */
  if (t0 && faltaComisionDelRetiro(t0) && borrador.montoSale !== t0.montoSale) borrador.salidaRef = SALIDA_A_MANO;
  const costo = costoDe(borrador);
  const cambio = cambioDe(borrador);
  const tipoCambio = leerMonto(tc);
  const enPesos = mismaMoneda && monedaSale !== e.ajustes.monedaBase;
  const cuentaComoPase = estado !== "ignorado";
  const gasto = cuentaComoPase && conGasto && costo > 0 ? gastoDelCosto(e, borrador, enPesos ? tipoCambio : 0) : null;
  const faltaTc = cuentaComoPase && conGasto && costo > 0 && enPesos && !(tipoCambio > 0);
  const yaHay = useMemo(
    () => parecidos(e.traspasos ?? [], borrador, t0?.id ?? ya?.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [e.traspasos, origenId, destinoId, borrador.montoSale, dia, t0?.id, ya?.id],
  );

  const problemas = problemasDelMovimiento({
    origenId: origenId || undefined, destinoId: destinoId || undefined, desdeCobro: Boolean(cobro),
    montoSale: borrador.montoSale, montoLlega: borrador.montoLlega, faltaTc, dia, hoy: diaAr(new Date().toISOString()),
  });
  /* Por qué este cobro no se puede dejar como movimiento entre cuentas (ya se concilió, ya es uno): se dice, nunca un botón que no hace nada. */
  const rechazo = cobro ? porQueNoEsMovimiento(e.traspasos, e.movimientos.find((m) => m.id === cobro.id), borrador) : null;
  const problema = problemas[0]?.texto ?? rechazo;

  /* Las cuentas activas, y las de este movimiento aunque ya no lo estén. */
  const cuentas = e.procesadores.filter((p) => (p.activo && tieneSaldoPropio(p.id, e.procesadores)) || p.id === t0?.origenId || p.id === t0?.destinoId)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  function guardar() {
    if (problema) return;
    if (cobro) {
      if (!acciones.asignarCobroComoMovimiento(cobro.id, borrador, gasto)) {
        toast(`No se pudo dejar como movimiento entre cuentas. ${porQueNoEsMovimiento(e.traspasos, e.movimientos.find((m) => m.id === cobro.id), borrador) ?? "Recargá la página y probá de nuevo."}`, "err");
        return;
      }
      onListo(origenId
        ? `Listo: el cobro es plata que pasó de ${nombreCuenta(e, origenId)} a ${nombreCuenta(e, destinoId)}${gasto ? `; ${plata(costo, monedaSale)} quedaron como gasto` : ""}. Ya no cuenta como venta.`
        : `Listo: el cobro quedó como un movimiento entre cuentas sin identificar de dónde salió. Cuando lo averigües, corregilo desde la Caja.`);
      return;
    }
    acciones.guardarTraspaso(borrador, gasto);
    if (detectado && t0 && estado !== t0.estado) {
      onListo(estado === "ignorado"
        ? "Listo: no es un movimiento entre cuentas. Ya no cuenta como pase."
        : estado === "confirmado" ? `Confirmado: ${rutaDe(e, borrador)} cuenta como movimiento entre cuentas.` : "Quedó por confirmar, con tu nota.");
      return;
    }
    onListo(`Movimiento de ${rutaDe(e, borrador)} ${t0 ? "corregido" : "registrado"}${gasto ? `: ${plata(costo, monedaSale)} quedaron como gasto` : ""}.`);
  }

  /* ---------- Los pasos ---------- */
  const ids: PasoId[] = conDecision && decision === "ignorado"
    ? ["decision", "nota", "revisar"]
    : [
      ...(conDecision ? (["decision"] as PasoId[]) : []),
      "de", ...(cobro ? [] : (["a"] as PasoId[])), ...(sinOrigen ? [] : (["sale"] as PasoId[])), ...(cobro ? [] : (["llega"] as PasoId[])),
      "dia", ...(cuentaComoPase && costo > 0 ? (["costo"] as PasoId[]) : []), "nota", "revisar",
    ];
  const actual = Math.max(0, ids.indexOf(pasoId));
  const irAPaso = (id: PasoId) => { setPasoId(id); if (id === "revisar") setVioRevision(true); };
  const delPaso = (id: PasoId) => problemas.find((p) => p.paso === id)?.texto ?? null;
  const problemaPaso: string | null = pasoId === "revisar" ? problema : delPaso(pasoId);
  const siguienteEsRevision = ids[actual + 1] === "revisar";
  const volverARevisar = vioRevision && pasoId !== "revisar" && !siguienteEsRevision && problemaPaso === null
    ? <button type="button" className="link t-sm" style={{ alignSelf: "flex-start" }} onClick={() => irAPaso("revisar")}>Listo, volver a revisar</button>
    : null;
  const cambiar = (id: PasoId) => (ids.includes(id) ? () => irAPaso(id) : undefined);

  const hoy = diaAr(new Date().toISOString());
  const ayer = diaAr(new Date(Date.now() - 86400000).toISOString());
  const signo = (m: Moneda) => (m === "USD" ? "US$" : "$");
  const titulo = t0 ? "Movimiento entre cuentas" : cobro ? "Este cobro es un movimiento entre cuentas" : "Registrar un movimiento entre cuentas";
  const terminarTexto = t0 ? (detectado && estado !== t0.estado ? (estado === "ignorado" ? "Guardar: no es un movimiento entre cuentas" : estado === "confirmado" ? "Confirmar el movimiento" : "Guardar") : "Guardar los cambios") : cobro ? "Dejarlo como movimiento entre cuentas" : "Registrar movimiento";

  const avisoDeCobroDoble = pisaUnCobro && cobroDelDeposito ? (
    <p className="t-sm pases__nota pases__nota--ojo" role="alert">
      Ojo: este depósito ya está conciliado como el cobro de {e.ventas.find((v) => v.id === cobroDelDeposito.ventaId)?.contactoNombre ?? cobroDelDeposito.clienteNombre ?? "un cliente"}.
      Si además lo dejás como movimiento entre cuentas, la plata se cuenta dos veces (Mercury de más y {t0 ? nombreCuenta(e, t0.origenId) : "la otra cuenta"} de menos en el arqueo).
      Si es el pago de un cliente, elegí «No».
    </p>
  ) : null;

  const textoDeLaDecision = decision === "ignorado" ? "No: es un cobro de un cliente u otra cosa" : decision === "propuesto" ? "Todavía no sé: queda por confirmar" : "Sí, es un movimiento entre cuentas";
  const filas = [
    ...(conDecision ? [{ etiqueta: "¿Es un pase?", valor: textoDeLaDecision, onCambiar: cambiar("decision") }] : []),
    ...(estado !== "ignorado" || !conDecision ? [
      { etiqueta: "De", valor: origenId ? nombreCuenta(e, origenId) : "Todavía no sé", falta: problemas.some((p) => p.paso === "de"), onCambiar: cambiar("de") },
      { etiqueta: "A", valor: destinoId ? nombreCuenta(e, destinoId) : "Sin elegir", falta: problemas.some((p) => p.paso === "a"), onCambiar: cambiar("a") },
      ...(sinOrigen ? [] : [{ etiqueta: "Salió", valor: plata(borrador.montoSale, monedaSale), falta: problemas.some((p) => p.paso === "sale"), onCambiar: cambiar("sale") }]),
      { etiqueta: "Llegó", valor: plata(borrador.montoLlega, monedaLlega), falta: problemas.some((p) => p.paso === "llega"), onCambiar: cambiar("llega") },
      { etiqueta: "Día", valor: fechaLarga(fechaIso), falta: problemas.some((p) => p.paso === "dia"), onCambiar: cambiar("dia") },
      ...(sePregunta ? [{ etiqueta: `¿Ya llegó a ${destinoId ? nombreCuenta(e, destinoId) : "la otra cuenta"}?`, valor: todavia ? "Todavía no: está en camino" : "Sí, ya llegó", onCambiar: cambiar("dia") }] : []),
      ...(cuentaComoPase && costo > 0 ? [{
        etiqueta: "Costo", valor: conGasto ? `${plata(costo, monedaSale)} · va como gasto en «${CATEGORIA_COSTO}»` : `${plata(costo, monedaSale)} · sin gasto`,
        falta: problemas.some((p) => p.paso === "costo"), onCambiar: cambiar("costo"),
      }] : []),
    ] : []),
    { etiqueta: "Nota", valor: notas.trim() || "Sin nota", onCambiar: cambiar("nota") },
  ];

  return (
    <Asistente
      etiqueta={titulo}
      pasos={ids.map((id) => ({ id, titulo: NOMBRE_PASO[id] }))} actual={actual} onCambiarPaso={(i) => irAPaso(ids[i])}
      problema={problemaPaso} problemaEsError={pasoId === "revisar"}
      onCerrar={onCerrar} terminarTexto={terminarTexto} onTerminar={guardar}
    >
      {pasoId === "decision" && t0 && (
        <>
          <Pregunta
            texto="¿Es plata que pasó entre cuentas tuyas?"
            sub={`${t0.contraparte ? `El banco dice «${t0.contraparte}»: ` : ""}${rutaDe(e, borrador)} · ${plata(t0.montoSale, t0.monedaSale)} · ${fechaLarga(t0.fecha)}.`}
          />
          <div className="stack-3">
            <div className="opciones opciones--lista">
              <Opcion tecla="1" nombre="Sí, es un movimiento entre cuentas" sub="Cuenta como plata que pasó de una cuenta tuya a otra: no es una venta." activo={decision === "confirmado"} onClick={() => setDecision("confirmado")} />
              {t0.estado === "propuesto" && (
                <Opcion tecla="2" nombre="Todavía no sé" sub="Queda por confirmar. Guardar tu nota no lo confirma." activo={decision === "propuesto"} onClick={() => setDecision("propuesto")} />
              )}
              <Opcion
                tecla={t0.estado === "propuesto" ? "3" : "2"} nombre="No: es un cobro de un cliente u otra cosa"
                sub="Deja de contar como pase. El depósito sigue en Conciliación como un cobro más, para atarlo a su cuota."
                activo={decision === "ignorado"} onClick={() => setDecision("ignorado")}
              />
            </div>
            {avisoDeCobroDoble}
          </div>
        </>
      )}

      {pasoId === "de" && (
        <>
          <Pregunta
            texto={cobro ? "¿De qué cuenta salió la otra mitad?" : "¿De qué cuenta salió la plata?"}
            sub={cobro
              ? `Entraron ${plata(cobro.monto, cobro.moneda)} a ${nombreCuenta(e, destinoId)} el ${fechaLarga(cobro.fecha)}, pero no son una venta: es plata que pasó de otra cuenta tuya. El cobro deja de estar pendiente y queda sin venta, con este motivo. Si todavía no sabés de dónde salió, elegí «Todavía no sé» y lo averiguás después.`
              : "Plata que pasó de una cuenta tuya a otra. No es un ingreso ni un gasto."}
          />
          <div className="opciones">
            {cobro && <Opcion tecla="1" nombre="Todavía no sé" activo={!origenId} onClick={() => setOrigenId("")} />}
            {cuentas.filter((p) => p.id !== destinoId).map((p, i) => (
              <Opcion
                key={p.id} tecla={(cobro ? i + 2 : i + 1) <= 9 ? String(cobro ? i + 2 : i + 1) : undefined} nombre={p.nombre}
                sub={p.moneda === "ARS" ? "En pesos" : undefined} activo={p.id === origenId} onClick={() => setOrigenId(p.id)}
              />
            ))}
          </div>
          {volverARevisar}
        </>
      )}

      {pasoId === "a" && (
        <>
          <Pregunta texto="¿A qué cuenta llegó?" sub={origenId ? `Salió de ${nombreCuenta(e, origenId)}.` : undefined} />
          <div className="opciones">
            {cuentas.filter((p) => p.id !== origenId).map((p, i) => (
              <Opcion
                key={p.id} tecla={i < 9 ? String(i + 1) : undefined} nombre={p.nombre}
                sub={p.moneda === "ARS" ? "En pesos" : undefined} activo={p.id === destinoId} onClick={() => setDestinoId(p.id)}
              />
            ))}
          </div>
          {volverARevisar}
        </>
      )}

      {pasoId === "sale" && (
        <>
          <Pregunta texto="¿Cuánto salió?" sub={`De ${nombreCuenta(e, origenId)}, en ${monedaSale === "USD" ? "dólares" : "pesos"}.`} />
          <InputMonto
            value={sale} placeholder="5.000" aria-label="Cuánto salió" autoFocus onChange={(ev) => setSale(ev.target.value)}
            icono={<span className="gasto-signo">{signo(monedaSale)}</span>} error={Boolean(delPaso("sale"))}
          />
          {volverARevisar}
        </>
      )}

      {pasoId === "llega" && (
        <>
          <Pregunta
            texto="¿Cuánto llegó?"
            sub={mismaMoneda ? "Si llegó menos, la diferencia es lo que costó." : `En la moneda de la cuenta a la que llegó (${monedaLlega === "USD" ? "dólares" : "pesos"}).`}
          />
          <div className="stack-3">
            <InputMonto
              value={llegaTocado || !mismaMoneda ? llega : sale} placeholder={mismaMoneda ? "Lo mismo" : "0"} aria-label="Cuánto llegó" autoFocus
              onChange={(ev) => { setLlega(ev.target.value); setLlegaTocado(true); }}
              icono={<span className="gasto-signo">{signo(monedaLlega)}</span>} error={Boolean(delPaso("llega"))}
            />
            {cambio && <p className="t-sm t-muted pases__nota">Entre pesos y dólares: a $ {num(cambio)} por dólar. No se carga ningún gasto.</p>}
            {mismaMoneda && borrador.montoLlega > borrador.montoSale && borrador.montoSale > 0 && (
              <p className="t-sm pases__nota pases__nota--ojo">Llegó más de lo que salió: revisá los montos.</p>
            )}
          </div>
          {volverARevisar}
        </>
      )}

      {pasoId === "dia" && (
        <>
          <Pregunta texto="¿Qué día fue?" sub={sePregunta ? "El día en que la plata salió de la cuenta." : "El día en que la plata salió de una cuenta y llegó a la otra."} />
          <div className="stack-3">
            <Input type="date" value={dia} max={hoy} onChange={(ev) => setDia(ev.target.value || hoy)} aria-label="Día del movimiento" />
            <div className="row-wrap">
              <Chip activo={dia === hoy} onClick={() => setDia(hoy)}>Hoy</Chip>
              <Chip activo={dia === ayer} onClick={() => setDia(ayer)}>Ayer</Chip>
            </div>
            {sePregunta && (
              <>
                <p className="t-sm t-muted" style={{ margin: "var(--space-2) 0 0" }}>¿Ya llegó a {destinoId ? nombreCuenta(e, destinoId) : "la otra cuenta"}?</p>
                <div className="row-wrap" role="group" aria-label="¿Ya llegó a la cuenta de destino?">
                  <Chip activo={!todavia} onClick={() => setTodavia(false)}>Sí, ya llegó</Chip>
                  <Chip activo={todavia} onClick={() => setTodavia(true)}>Todavía no llegó</Chip>
                </div>
                {todavia && (
                  <p className="t-sm t-muted pases__nota">
                    Queda «en camino»: {destinoId ? nombreCuenta(e, destinoId) : "la cuenta de destino"} no lo espera en el arqueo hasta que lo marques como llegado
                    (desde la lista de movimientos o al contar el arqueo).
                  </p>
                )}
              </>
            )}
          </div>
          {volverARevisar}
        </>
      )}

      {pasoId === "costo" && (
        <>
          <Pregunta
            texto={`Costó ${plata(costo, monedaSale)}`}
            sub="Es lo que salió de más: lo único del movimiento que baja la caja y entra al P&L. ¿Lo cargamos como gasto?"
          />
          <div className="stack-3">
            <div className="opciones opciones--lista">
              <Opcion tecla="1" nombre={`Sí, cargarlo como gasto en «${CATEGORIA_COSTO}»`} activo={conGasto} onClick={() => setConGasto(true)} />
              <Opcion tecla="2" nombre="No, dejarlo sin gasto" activo={!conGasto} onClick={() => setConGasto(false)} />
            </div>
            {enPesos && conGasto && (
              <Field label="Tipo de cambio (pesos por dólar)" ayuda="Para pasar el costo a dólares." error={faltaTc ? "Poné el tipo de cambio." : undefined}>
                <InputMonto decimales={4} value={tc} onChange={(ev) => setTc(ev.target.value)} />
              </Field>
            )}
          </div>
          {volverARevisar}
        </>
      )}

      {pasoId === "nota" && (
        <>
          <Pregunta texto="¿Algo para recordar?" sub="Es opcional: para qué fue, quién lo hizo." />
          <Textarea rows={3} value={notas} onChange={(ev) => setNotas(ev.target.value)} placeholder="Para qué fue, quién lo hizo" aria-label="Nota" autoFocus />
          {volverARevisar}
        </>
      )}

      {pasoId === "revisar" && (
        <>
          <Pregunta
            texto={t0 ? "Así está el movimiento" : "Así queda el movimiento"}
            sub={cobro
              ? `Entraron ${plata(cobro.monto, cobro.moneda)} a ${nombreCuenta(e, destinoId)}: no son una venta. El cobro deja de estar pendiente y queda sin venta, con este motivo.`
              : "Plata que pasó de una cuenta tuya a otra: no es un ingreso ni un gasto. Con «Cambiar» volvés a cualquier dato."}
          />
          <div className="stack-3">
            <ResumenAsistente filas={filas} />
            {avisoDeCobroDoble}
            {ya && (
              <p className="t-sm t-muted pases__nota">
                {ya.origen === "api"
                  ? <>La cuenta ya había visto este depósito{ya.contraparte ? <> (el banco dice «{ya.contraparte}»)</> : null}{ya.estado === "confirmado" ? " y está confirmado como movimiento entre cuentas" : ya.estado === "propuesto" ? " y lo tenía por confirmar" : ""}.</>
                  : <>Este depósito ya estaba cargado como movimiento entre cuentas.</>}
                {" "}No se carga otro: queda ese mismo, confirmado, y el cobro sale de la bandeja.
              </p>
            )}
            {faltaLlegar && (
              <label className="pases__costo">
                <input type="checkbox" checked={yaLlego} onChange={(ev) => setYaLlego(ev.target.checked)} />
                <span><strong>Ya llegó.</strong> La cuenta lo vio salir pero ninguna conectada lo vio llegar: marcalo si lo comprobaste a mano.</span>
              </label>
            )}
            {yaHay.length > 0 && (
              <p className="t-sm pases__nota pases__nota--ojo">
                Ya hay {yaHay.length === 1 ? "uno parecido" : `${yaHay.length} parecidos`}: {yaHay.slice(0, 2).map((x) => `${fechaLarga(x.fecha)}, ${plata(x.montoSale, x.monedaSale)} (${TEXTO_SITUACION[situacionDe(x)].toLowerCase()})`).join(" · ")}. Fijate de no cargarlo dos veces.
              </p>
            )}
            {!detectado && t0 && t0.estado !== "confirmado" && (
              <p className="t-sm t-muted pases__nota">
                {t0.estado === "propuesto" ? "Está por confirmar" : "Estaba descartado"}: al guardarlo queda como un movimiento entre cuentas.
              </p>
            )}
            {t0 && (t0.salidaRef || t0.llegadaRef || t0.contraparte) && (
              <p className="t-sm t-subtle pases__nota">
                {[t0.salidaRef ? "La cuenta de salida lo vio salir" : "", t0.llegadaRef && !aMano ? "la de llegada lo vio llegar" : "",
                  aMano ? "la llegada la confirmó alguien a mano" : "", t0.contraparte ? `el banco dice «${t0.contraparte}»` : ""].filter(Boolean).join(" · ").replace(/^./, (x) => x.toUpperCase())}.
              </p>
            )}
          </div>
        </>
      )}
    </Asistente>
  );
}
