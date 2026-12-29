"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { ModalForm } from "@/components/ui/Modal";
import { Badge, Button, Chip } from "@/components/ui/ui";
import { acciones, nuevoId } from "@/lib/store";
import { cuentasConSaldo } from "@/lib/cuenta-unificada";
import { isoDia, money } from "@/lib/format";
import { diaDeNegocio, sinAdelantarse } from "@/lib/dia-negocio";
import { mediodia } from "@/lib/carga-gasto";
import { conLoViejoHoy, efectoEnCaja, esAnteriorAlUltimoCierre, hayQueAvisarDeCaja } from "@/lib/efecto-en-caja";
import { AvisoDeCaja } from "./AvisoDeCaja";
import { fechaDePago } from "@/lib/gastos";
import { esExportDeMercury, pagosDeTarjetaDelRango, sumaDe } from "@/lib/gastos-mercury";
import { esExportDeBofa } from "@/lib/gastos-bofa";
import {
  adivinarColumnas, armarFilas, CAMPOS_MASIVOS, catalogoDe, clavesCargadas, gastosDeFilas, leerFecha, parsearPegado, problemasDeFila,
  resumenDeFilas, tieneTitulos, yaEstaCargada, type CampoMasivo, type FilaMasiva,
} from "@/lib/gastos-masivos";
import type { EstadoApp, Gasto, Moneda } from "@/lib/types";

/* ==================================================================
   Cargar varios gastos de una vez, pegando las filas de una planilla.

   Aldana (20/10): «son más de 100 egresos desde el 7, unos 30 consumos por
   día, y cargar tantos campos uno por uno toma horas». Se copian las filas
   de Excel y se pegan; la app lee las columnas, propone categoría y
   proveedor, marca lo que ya estaba cargado y deja corregir todo en una
   grilla (escribís encima, como en una hoja) antes de cargar. Se puede
   deshacer la carga entera. Las reglas están en lib/gastos-masivos.ts.
   ================================================================== */

type Filtro = "todas" | "problemas" | "ya" | "cargar" | "afuera";

const diaAr = (iso: string) => iso.split("-").reverse().join("/");

/* Una fecha escrita como se escribe acá: se lee al salir de la celda. */
function CeldaFecha({ valor, mal, onCambio, etiqueta }: { valor: string; mal: boolean; onCambio: (iso: string) => void; etiqueta: string }) {
  const [texto, setTexto] = useState(valor ? diaAr(valor) : "");
  const ultimo = useRef(valor);
  useEffect(() => { if (valor !== ultimo.current) { ultimo.current = valor; setTexto(valor ? diaAr(valor) : ""); } }, [valor]);
  return (
    <input
      className={`gm-celda${mal ? " gm-celda--mal" : ""}`} value={texto} placeholder="dd/mm/aaaa" aria-label={etiqueta} inputMode="numeric"
      onChange={(ev) => setTexto(ev.target.value)}
      onBlur={() => { const iso = leerFecha(texto) ?? ""; ultimo.current = iso; onCambio(iso); if (iso) setTexto(diaAr(iso)); }}
    />
  );
}

export function CargaDeGastosMasiva({ e, onCerrar, onListo }: {
  e: EstadoApp;
  onCerrar: () => void;
  onListo: (r: { loteId: string; cargados: number; quitados?: number }) => void;
}) {
  const base = e.ajustes.monedaBase;
  const [texto, setTexto] = useState("");
  const [titulosElegido, setTitulosElegido] = useState<boolean | null>(null);
  const [mapaElegido, setMapaElegido] = useState<(CampoMasivo | null)[] | null>(null);
  const [moneda, setMoneda] = useState<Moneda>(base);
  const [cuentaPorDefecto, setCuentaPorDefecto] = useState("");
  const [ediciones, setEdiciones] = useState<Record<string, Partial<FilaMasiva>>>({});
  const [manuales, setManuales] = useState<FilaMasiva[]>([]);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [categoriaMasiva, setCategoriaMasiva] = useState("");
  const [quitarPagos, setQuitarPagos] = useState(true);
  /* «Que salgan de la caja hoy»: lo de fecha anterior al último cierre queda en su mes y la caja lo toma hoy. */
  const [viejosHoy, setViejosHoy] = useState(false);

  const tabla = useMemo(() => parsearPegado(texto), [texto]);
  const conTitulos = titulosElegido ?? tieneTitulos(tabla);
  const mapaAuto = useMemo(() => adivinarColumnas(tabla, conTitulos), [tabla, conTitulos]);
  const mapa = mapaElegido && mapaElegido.length === mapaAuto.length ? mapaElegido : mapaAuto;
  /* Un export de Mercury (tarjeta y cuenta corriente) se lee solo, con las reglas del banco: no hace falta decir qué es cada columna. */
  const esMercury = useMemo(() => tabla.length > 1 && esExportDeMercury(tabla[0]), [tabla]);
  /* Y uno de Bank of America (cuenta o tarjeta, lo que baja Online Banking en CSV): también se lee solo. */
  const esBofa = useMemo(() => !esMercury && tabla.length > 1 && esExportDeBofa(tabla), [esMercury, tabla]);

  const catalogo = useMemo(() => catalogoDe(e), [e]);
  const categorias = useMemo(() => [...catalogo.values()], [catalogo]);
  const cargadas = useMemo(() => clavesCargadas(e), [e]);

  /* Cada vez que se pega otra cosa o se cambia qué es cada columna, se vuelve a leer y lo editado se descarta. */
  const leidas = useMemo(
    () => (tabla.length ? armarFilas(tabla, mapa, conTitulos, { e, moneda, cuenta: cuentaPorDefecto }) : []),
    [tabla, mapa, conTitulos, e, moneda, cuentaPorDefecto],
  );
  useEffect(() => { setEdiciones({}); }, [texto, mapaElegido, titulosElegido]);

  const filas: FilaMasiva[] = useMemo(
    () => [...leidas, ...manuales].map((f) => {
      const x = { ...f, ...ediciones[f.id] };
      /* Lo que dijo la lectura (un movimiento del banco que ya está cargado aunque con otro día o nombre) vale hasta que se toca el día, el monto o el concepto. */
      const tocada = ediciones[f.id] && ("fecha" in ediciones[f.id] || "monto" in ediciones[f.id] || "concepto" in ediciones[f.id]);
      return { ...x, yaCargada: f.id.startsWith("m") || tocada ? yaEstaCargada(x, cargadas) : f.yaCargada };
    }),
    [leidas, manuales, ediciones, cargadas],
  );
  const problemas = useMemo(() => new Map(filas.map((f) => [f.id, problemasDeFila(f, e, catalogo)] as const)), [filas, e, catalogo]);
  const resumen = useMemo(() => resumenDeFilas(filas, e, catalogo), [filas, e, catalogo]);

  const visibles = useMemo(() => filas.filter((f) => {
    const mal = Object.keys(problemas.get(f.id) ?? {}).length > 0;
    if (filtro === "problemas") return f.incluir && mal;
    if (filtro === "ya") return f.yaCargada;
    if (filtro === "afuera") return Boolean(f.afuera);
    if (filtro === "cargar") return f.incluir && !mal;
    return true;
  }), [filas, problemas, filtro]);

  /* Las compras de la tarjeta que se cargan reemplazan al pago diario del banco, cargado como un solo gasto: se pueden quitar al cargar. */
  const pagosAReemplazar = useMemo(() => {
    const compras = filas.filter((f) => f.incluir && !f.ingreso && f.extraGasto?.origen === "mercury-export" && f.extraGasto?.tarjeta && f.fecha);
    if (!esMercury || compras.length === 0) return [];
    const dias = compras.map((f) => f.fecha).sort();
    return pagosDeTarjetaDelRango(e.gastos, dias[0], dias[dias.length - 1], (g) => diaDeNegocio(fechaDePago(g)));
  }, [esMercury, filas, e.gastos]);
  /* Qué le hace a la caja lo que se va a cargar: los pagos con fecha vieja caen en cierres ya hechos (o antes del primero) y no en el saldo de hoy
     (Aldana, 25/11: retiros de junio a septiembre de la Financiera). */
  const enCaja = useMemo(() => {
    if (resumen.aCargar === 0) return null;
    const leidos = gastosDeFilas(filas, e, "lote_por_cargar").map((g, k) => ({ ...g, id: `gasto_por_cargar_${k}` }) as Gasto);
    /* Los de fecha anterior al último cierre: la caja de hoy no los ve, salvo que se elija que salgan hoy (lib/efecto-en-caja.ts). */
    const viejos = leidos.filter((g) => esAnteriorAlUltimoCierre(e, g)).length;
    const datos = viejosHoy ? conLoViejoHoy(e, leidos, sinAdelantarse(mediodia(new Date()))) : leidos;
    const efecto = efectoEnCaja(e, datos, quitarPagos ? pagosAReemplazar.map((g) => g.id) : []);
    return viejos > 0 || hayQueAvisarDeCaja(efecto) ? { efecto, cuantos: datos.length, viejos } : null;
  }, [filas, e, resumen.aCargar, quitarPagos, pagosAReemplazar, viejosHoy]);
  const sinCategoria = filas.filter((f) => f.incluir && !f.categoria.trim());
  /* Lo pegado con el monto en negativo se toma como plata que volvió; en un extracto del banco es lo contrario, y se lo avisa para dar vuelta de un toque. */
  const negativasComoIngreso = useMemo(
    () => filas.filter((f) => f.ingreso && f.incluir && !f.afuera && !f.id.startsWith("m") && !/cashback|reembolso|reintegro|refund|devoluci|nota de cr[eé]dito/i.test(`${f.concepto} ${f.proveedor}`)),
    [filas],
  );
  /* Lo escrito en una fila leída se descarta al volver a leer la planilla; las filas agregadas a mano no. */
  const editar = (id: string, cambios: Partial<FilaMasiva>) => {
    if (id.startsWith("m")) setManuales((m) => m.map((f) => (f.id === id ? { ...f, ...cambios } : f)));
    else setEdiciones((prev) => ({ ...prev, [id]: { ...prev[id], ...cambios } }));
  };
  const agregarFila = () => {
    const n = manuales.length + 1;
    setManuales((m) => [...m, {
      id: `m${n}`, incluir: true, fecha: isoDia(new Date().toISOString()), concepto: "", proveedor: "", categoria: "", monto: "", moneda,
      cuenta: cuentaPorDefecto, notas: "", ingreso: false, yaCargada: false,
    }]);
    setFiltro("todas");
  };

  /* Las cuentas que se reconocen, para escribir una sin errores de tipeo. */
  const cuentas = useMemo(() => cuentasConSaldo(e.procesadores).map((p) => p.nombre).sort((a, b) => a.localeCompare(b, "es")), [e.procesadores]);

  const columnas = Math.max(0, ...tabla.map((f) => f.length));
  const muestra = (i: number) => tabla.slice(conTitulos ? 1 : 0, conTitulos ? 4 : 3).map((f) => f[i] ?? "").filter(Boolean).join(" · ");
  const ponerCampo = (i: number, campo: CampoMasivo | null) => {
    const m = [...mapa];
    if (campo) m.forEach((c, j) => { if (c === campo && j !== i) m[j] = null; });
    m[i] = campo;
    setMapaElegido(m);
  };

  function cargar() {
    if (resumen.aCargar === 0) return;
    const loteId = nuevoId("lote");
    const leidos = gastosDeFilas(filas, e, loteId);
    /* Lo viejo que se eligió regularizar: queda en su mes y sale de la caja hoy. */
    const datos = viejosHoy ? conLoViejoHoy(e, leidos, sinAdelantarse(mediodia(new Date()))) : leidos;
    const r = acciones.cargarGastosEnLote(datos, loteId);
    const quitados = quitarPagos && pagosAReemplazar.length
      ? acciones.quitarGastos(pagosAReemplazar.map((g) => g.id), `se reemplazan por las compras de la tarjeta cargadas una por una (carga ${loteId})`)
      : 0;
    onListo({ loteId: r.loteId, cargados: r.ids.length, quitados });
  }

  const M = (n: number) => money(n, base, 0);
  const hayAlgo = filas.length > 0;

  /* Enter en una celda no carga todo: baja a la de abajo, como en una hoja. */
  const alApretar = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const t = ev.target as HTMLElement;
    if (ev.key !== "Enter" || ev.shiftKey || !(t instanceof HTMLInputElement || t instanceof HTMLSelectElement) || (t instanceof HTMLInputElement && t.type === "checkbox")) return;
    ev.preventDefault();
    const celda = t.closest("td");
    const fila = celda?.parentElement;
    if (!celda || !fila) return;
    const i = Array.from(fila.children).indexOf(celda);
    (fila.nextElementSibling?.children[i]?.querySelector("input, select") as HTMLElement | null)?.focus();
  };

  return (
    <ModalForm
      abierto xl onCerrar={onCerrar} onGuardar={cargar} puedeGuardar={resumen.aCargar > 0}
      guardarTexto={resumen.aCargar === 1 ? "Cargar 1 gasto" : `Cargar ${resumen.aCargar} gastos`}
      titulo="Cargar varios gastos"
      sub="Copiá las filas de tu planilla (Excel o Google Sheets) y pegalas acá. Revisás todo antes de cargar y después se puede deshacer."
    >
      <div className="gm-raiz" onKeyDown={alApretar}>
      <div className="stack-2">
        <textarea
          className="gm-pegar" rows={tabla.length ? 2 : 5} value={texto} autoFocus aria-label="Pegá acá las filas de tu planilla"
          placeholder={"Pegá acá las filas copiadas de Excel.\nPor ejemplo:\n07/10/2026\tUber del aeropuerto\t12,50\n08/10/2026\tNotion\t20,00"}
          onChange={(ev) => { setTexto(ev.target.value); setTitulosElegido(null); setMapaElegido(null); }}
        />
        {tabla.length > 0 && !esMercury && !esBofa && (
          <p className="t-sm t-muted" role="status">
            Leí {tabla.length - (conTitulos ? 1 : 0)} {tabla.length - (conTitulos ? 1 : 0) === 1 ? "fila" : "filas"} y {columnas} {columnas === 1 ? "columna" : "columnas"}.
            Las fechas se leen día/mes (07/10 es el 7 de octubre).
          </p>
        )}
        {esBofa && (
          <div className="aviso-duplicado" role="status">
            <div className="aviso-duplicado__fila">
              <span className="aviso-duplicado__texto">
                <strong>Reconocí un export de Bank of America ({filas.length} {filas.length === 1 ? "movimiento" : "movimientos"}). </strong>
                Lo que sale es gasto, de la cuenta Bank of America, uno por uno. Los pagos al equipo entran marcados: salen de la caja ese día y no suman otra vez al
                costo del mes (lo pone la liquidación). Dejo afuera lo que no es un gasto: el pago de la tarjeta (se cargan las compras), lo que pasa entre cuentas propias y
                lo que entra. Marco lo que ya estaba cargado, aunque tenga otro día.
              </span>
            </div>
          </div>
        )}
        {!esMercury && !esBofa && negativasComoIngreso.length > 0 && (
          <div className="aviso-duplicado" role="status">
            <div className="aviso-duplicado__fila">
              <span className="aviso-duplicado__texto">
                <strong>{negativasComoIngreso.length === 1 ? "Una fila viene" : `${negativasComoIngreso.length} filas vienen`} con el monto en negativo y {negativasComoIngreso.length === 1 ? "la tomé" : "las tomé"} como plata que volvió (ingreso). </strong>
                Si pegaste un extracto del banco, ahí el menos es lo que salió: son gastos.
              </span>
              <Button sm variante="secondary" onClick={() => negativasComoIngreso.forEach((f) => editar(f.id, { ingreso: false }))}>
                {negativasComoIngreso.length === 1 ? "Es un gasto" : "Son gastos"}
              </Button>
            </div>
          </div>
        )}
        {esMercury && (
          <div className="aviso-duplicado" role="status">
            <div className="aviso-duplicado__fila">
              <span className="aviso-duplicado__texto">
                <strong>Reconocí un export de Mercury ({tabla.length - 1} movimientos). </strong>
                Lo que sale es gasto y lo que vuelve a la tarjeta, ingreso. Los pagos al equipo entran marcados: salen de la caja ese día y no suman otra vez al costo
                del mes (lo pone la liquidación). Dejo afuera lo que no es un gasto: el pago de la tarjeta, lo que pasa entre cuentas propias, lo que entra y lo fallido.
                Marco lo que ya estaba cargado aunque tenga otro día o nombre.
              </span>
            </div>
          </div>
        )}
      </div>

      {tabla.length > 0 && !esMercury && !esBofa && (
        <div className="stack-2">
          <div className="row-wrap" style={{ alignItems: "center", gap: 12 }}>
            <span className="t-label">¿Qué es cada columna?</span>
            <label className="gm-check">
              <input type="checkbox" checked={conTitulos} onChange={(ev) => setTitulosElegido(ev.target.checked)} />
              <span>La primera fila son los títulos</span>
            </label>
          </div>
          <div className="gm-columnas">
            {Array.from({ length: columnas }, (_, i) => (
              <div key={i} className="gm-columna">
                <select className="gm-celda" aria-label={`Qué es la columna ${i + 1}`} value={mapa[i] ?? ""} onChange={(ev) => ponerCampo(i, (ev.target.value || null) as CampoMasivo | null)}>
                  <option value="">No usar</option>
                  {CAMPOS_MASIVOS.map((c) => <option key={c.id} value={c.id}>{c.titulo}</option>)}
                </select>
                <span className="gm-columna__muestra truncate" title={muestra(i)}>{muestra(i) || "—"}</span>
              </div>
            ))}
          </div>
          <div className="row-wrap" style={{ alignItems: "center", gap: 12 }}>
            <label className="gm-check">
              <span>Moneda si la planilla no la dice</span>
              <select className="gm-celda gm-celda--corta" aria-label="Moneda de la planilla" value={moneda} onChange={(ev) => setMoneda(ev.target.value as Moneda)}>
                <option value="USD">USD</option><option value="ARS">ARS</option>
              </select>
            </label>
            <label className="gm-check">
              <span>Cuenta si no la dice</span>
              <input className={`gm-celda${!cuentaPorDefecto.trim() && filas.some((f) => f.incluir && !f.cuenta.trim()) ? " gm-celda--mal" : ""}`} list="gm-cuentas" aria-label="Cuenta por defecto" value={cuentaPorDefecto} placeholder="Mercury, USDT Trust…" onChange={(ev) => setCuentaPorDefecto(ev.target.value)} />
            </label>
          </div>
        </div>
      )}

      {(hayAlgo || tabla.length === 0) && (
        <div className="stack-2">
          <div className="row-wrap" style={{ alignItems: "center", gap: 8 }}>
            <Chip activo={filtro === "todas"} onClick={() => setFiltro("todas")} count={filas.length}>Todas</Chip>
            <Chip activo={filtro === "cargar"} onClick={() => setFiltro("cargar")} count={resumen.aCargar}>Para cargar</Chip>
            <Chip activo={filtro === "problemas"} onClick={() => setFiltro("problemas")} count={resumen.conProblemas}>Con problemas</Chip>
            <Chip activo={filtro === "ya"} onClick={() => setFiltro("ya")} count={filas.filter((f) => f.yaCargada).length}>Ya cargadas</Chip>
            <Chip activo={filtro === "afuera"} onClick={() => setFiltro("afuera")} count={filas.filter((f) => f.afuera).length}>Afuera</Chip>
            <span className="spacer" />
            <Button sm variante="ghost" icono={<Plus size={14} />} onClick={agregarFila}>Agregar una fila</Button>
          </div>
          {sinCategoria.length > 0 && (
            <div className="row-wrap" style={{ alignItems: "center", gap: 8 }}>
              <span className="t-sm t-muted">{sinCategoria.length} {sinCategoria.length === 1 ? "fila sin categoría" : "filas sin categoría"}:</span>
              <select className="gm-celda gm-celda--media" aria-label="Categoría para las filas sin categoría" value={categoriaMasiva} onChange={(ev) => setCategoriaMasiva(ev.target.value)}>
                <option value="">Elegí una categoría</option>
                {categorias.map((c) => <option key={c.categoria} value={c.categoria}>{c.categoria}</option>)}
              </select>
              <Button sm variante="secondary" disabled={!categoriaMasiva}
                onClick={() => { for (const f of sinCategoria) editar(f.id, { categoria: categoriaMasiva }); setCategoriaMasiva(""); }}>
                Ponérsela a esas filas
              </Button>
            </div>
          )}

          <div className="gm-tabla" role="region" aria-label="Los gastos a cargar" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th aria-label="Cargar"></th><th>Fecha</th><th>Concepto</th><th>Proveedor</th><th>Categoría</th><th className="gm-num">Monto</th><th>Moneda</th><th>Cuenta</th><th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((f, i) => {
                  const p = problemas.get(f.id) ?? {};
                  const mal = Object.keys(p).length > 0;
                  const n = f.id.replace(/\D/g, "") || String(i + 1);
                  return (
                    <tr key={f.id} className={`${f.incluir ? "" : "gm-fila--fuera"}${f.incluir && mal ? " gm-fila--mal" : ""}`}>
                      <td><input type="checkbox" checked={f.incluir} aria-label={`Cargar la fila ${n}`} onChange={(ev) => editar(f.id, { incluir: ev.target.checked })} /></td>
                      <td><CeldaFecha valor={f.fecha} mal={f.incluir && Boolean(p.fecha)} etiqueta={`Fecha de la fila ${n}`} onCambio={(iso) => editar(f.id, { fecha: iso })} /></td>
                      <td><input className={`gm-celda${f.incluir && p.concepto ? " gm-celda--mal" : ""}`} aria-label={`Concepto de la fila ${n}`} value={f.concepto} onChange={(ev) => editar(f.id, { concepto: ev.target.value })} /></td>
                      <td><input className={`gm-celda${f.incluir && p.proveedor ? " gm-celda--mal" : ""}`} aria-label={`Proveedor de la fila ${n}`} value={f.proveedor} onChange={(ev) => editar(f.id, { proveedor: ev.target.value })} /></td>
                      <td>
                        <select className={`gm-celda${f.incluir && p.categoria ? " gm-celda--mal" : ""}`} aria-label={`Categoría de la fila ${n}`} value={f.categoria} onChange={(ev) => editar(f.id, { categoria: ev.target.value })}>
                          <option value="">Elegí una</option>
                          {f.categoria && !catalogo.has(f.categoria) && <option value={f.categoria}>{f.categoria}</option>}
                          {categorias.map((c) => <option key={c.categoria} value={c.categoria}>{c.categoria}</option>)}
                        </select>
                      </td>
                      <td className="gm-num">
                        <input className={`gm-celda gm-celda--num${f.incluir && p.monto ? " gm-celda--mal" : ""}`} aria-label={`Monto de la fila ${n}`} inputMode="decimal" value={f.monto} onChange={(ev) => editar(f.id, { monto: ev.target.value })} />
                      </td>
                      <td>
                        <select className="gm-celda gm-celda--corta" aria-label={`Moneda de la fila ${n}`} value={f.moneda} onChange={(ev) => editar(f.id, { moneda: ev.target.value as Moneda })}>
                          <option value="USD">USD</option><option value="ARS">ARS</option>
                        </select>
                      </td>
                      <td><input className={`gm-celda${f.incluir && p.cuenta ? " gm-celda--mal" : ""}`} list="gm-cuentas" aria-label={`Cuenta de la fila ${n}`} title={f.incluir ? p.cuenta : undefined} value={f.cuenta} onChange={(ev) => editar(f.id, { cuenta: ev.target.value })} /></td>
                      <td className="gm-estado">
                        {f.yaCargada ? <Badge variante="neutral">Ya cargada</Badge>
                          : f.afuera ? (
                            <span title={f.afuera}>
                              <Badge variante={f.incluir ? "warning" : "neutral"}>{f.incluir ? "Ojo: duplica" : "Afuera"}</Badge>
                              <span className="t-sm t-subtle truncate" style={{ display: "block", maxWidth: 260 }}>{f.afuera}</span>
                            </span>
                          )
                          : f.ingreso ? <Badge variante="success">Ingreso</Badge>
                            : f.incluir && mal ? <span className="gm-problema" title={Object.values(p).join(" · ")}>{Object.values(p)[0]}</span>
                              : f.incluir ? <span className="t-subtle">Lista</span> : <span className="t-subtle">Afuera</span>}
                      </td>
                    </tr>
                  );
                })}
                {visibles.length === 0 && (
                  <tr><td colSpan={9} className="gm-vacia">{hayAlgo ? "Ninguna fila para este filtro." : "Pegá las filas arriba, o tocá «Agregar una fila» para escribir una."}</td></tr>
                )}
              </tbody>
            </table>
            <datalist id="gm-cuentas">{cuentas.map((c) => <option key={c} value={c} />)}</datalist>
          </div>

          {pagosAReemplazar.length > 0 && (
            <div className="aviso-duplicado" role="status">
              <div className="aviso-duplicado__fila">
                <span className="aviso-duplicado__texto">
                  <strong>{pagosAReemplazar.length === 1 ? "Hay 1 pago de la tarjeta" : `Hay ${pagosAReemplazar.length} pagos de la tarjeta`} de esas fechas ({M(sumaDe(pagosAReemplazar))}) cargados como un solo gasto: </strong>
                  las compras que cargás ahora ya los incluyen, así que se contarían dos veces.
                </span>
                <span className="aviso-duplicado__acciones">
                  <label className="gm-check">
                    <input type="checkbox" checked={quitarPagos} onChange={(ev) => setQuitarPagos(ev.target.checked)} />
                    <span>Quitarlos al cargar</span>
                  </label>
                </span>
              </div>
            </div>
          )}

          {enCaja && (
            <AvisoDeCaja
              efecto={enCaja.efecto} base={e.ajustes.monedaBase} cuantos={enCaja.cuantos}
              regularizar={{ activo: viejosHoy && enCaja.viejos > 0, cuantos: enCaja.viejos, alCambiar: setViejosHoy }}
            />
          )}

          {hayAlgo && (
            <p className="t-sm" role="status" style={{ margin: 0 }}>
              <strong>{resumen.aCargar === 1 ? "1 gasto para cargar" : `${resumen.aCargar} gastos para cargar`}</strong>
              {resumen.aCargar > 0 && <> · {M(resumen.gastosTotal)} en gastos{resumen.ingresos > 0 ? ` y ${M(resumen.ingresosTotal)} que ${resumen.ingresos === 1 ? "volvió" : "volvieron"}` : ""}</>}
              {resumen.yaCargadas > 0 && <span className="t-muted"> · {resumen.yaCargadas} ya {resumen.yaCargadas === 1 ? "estaba cargada" : "estaban cargadas"}, quedan afuera</span>}
              {resumen.afuera > 0 && <span className="t-muted"> · {resumen.afuera} {resumen.afuera === 1 ? "no es un gasto o duplicaría algo" : "no son gastos o duplicarían algo"} (mirá «Afuera»)</span>}
              {resumen.conProblemas > 0 && <span style={{ color: "var(--warning)" }}> · {resumen.conProblemas} con problemas no se {resumen.conProblemas === 1 ? "carga" : "cargan"}: corregilas o sacalas</span>}
            </p>
          )}
        </div>
      )}
      </div>
    </ModalForm>
  );
}
