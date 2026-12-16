"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Ban, Check, CircleSlash, PiggyBank, RotateCcw, Search, Wallet } from "lucide-react";
import { Badge, Button, Card, Chip, Empty, Field, Input, Textarea } from "@/components/ui/ui";
import { CampoFecha } from "@/components/ui/Campos";
import { DataTable, type Columna } from "@/components/ui/DataTable";
import { Drawer, Dato } from "@/components/ui/Drawer";
import { Confirmar, ModalForm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { EncabezadoExcel, PastillasExcel, useFiltrosExcelLocal } from "@/components/ui/FiltrosExcel";
import { Plegable } from "@/components/finanzas/visual/visual";
import { acciones } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { fecha as fechaCorta, fechaLarga, money, num } from "@/lib/format";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { ahorroPorMes, diaDelCobro, herramientas, type EstadoSoftware, type Herramienta } from "@/lib/software";
import type { ColumnasDe, OrdenDe } from "@/lib/tabla-filtros";
import { VACIAS } from "@/lib/crm-tabla";
import type { EstadoApp, Gasto } from "@/lib/types";

/* ==================================================================
   Finanzas → Software: cada herramienta que se paga, cuánto cuesta por mes,
   si sigue activa o se dio de baja (y desde cuándo, quién y por qué), y la
   alarma si una dada de baja vuelve a cobrar (Aldana, 15/12). La cuenta vive
   en lib/software.ts; la alarma de la campanita la escribe la base
   (supabase/bajas-software.sql) apenas entra el cobro.
   ================================================================== */

const TEXTO_ESTADO: Record<EstadoSoftware, string> = { activa: "Activa", baja: "Dada de baja", volvio: "Volvió a cobrar" };

const COLUMNAS: ColumnasDe<Herramienta> = {
  herramienta: { clave: "herramienta", titulo: "Herramienta", valores: (h) => [h.nombre], orden: (h) => h.nombre.toLowerCase() },
  estado: { clave: "estado", titulo: "Estado", valores: (h) => [TEXTO_ESTADO[h.estado]], orden: (h) => (h.estado === "volvio" ? 0 : h.estado === "activa" ? 1 : 2) },
  porMes: { clave: "porMes", titulo: "Por mes", valores: (h) => [String(h.porMes)], orden: (h) => h.porMes, numerica: true },
  ultimo: { clave: "ultimo", titulo: "Último cobro", valores: (h) => [h.ultimo ? diaDelCobro(h.ultimo) : VACIAS], orden: (h) => (h.ultimo ? diaDelCobro(h.ultimo) : ""), fecha: true },
  anio: { clave: "anio", titulo: "Último año", valores: (h) => [String(h.anio)], orden: (h) => h.anio, numerica: true },
  baja: { clave: "baja", titulo: "Baja", valores: (h) => [h.baja?.fecha ?? VACIAS], orden: (h) => h.baja?.fecha ?? "", fecha: true },
};
const ORDEN: OrdenDe[] = [{ clave: "estado", desc: false }, { clave: "porMes", desc: true }];

export function SoftwareVista({ e, onVerGasto }: { e: EstadoApp; onVerGasto: (g: Gasto) => void }) {
  const toast = useToast();
  const { acceso } = useAcceso();
  const puede = puedeEditar(acceso, "gastos");
  const M = (n: number, d = 0) => money(n, e.ajustes.monedaBase, d);

  /* Cada hora alcanza: el «por mes» y el último año sólo cambian con el día. */
  const hora = Math.floor(Date.now() / 3600000) * 3600000;
  const hoyIso = useMemo(() => new Date(hora).toISOString(), [hora]);
  const todas = useMemo(() => herramientas(e, hoyIso), [e.gastos, e.bajasSoftware, hoyIso]); // eslint-disable-line react-hooks/exhaustive-deps
  const ahorro = useMemo(() => ahorroPorMes(e), [e.gastos, e.bajasSoftware]); // eslint-disable-line react-hooks/exhaustive-deps

  const [q, setQ] = useState("");
  const buscadas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? todas.filter((h) => h.nombre.toLowerCase().includes(t)) : todas;
  }, [todas, q]);
  const x = useFiltrosExcelLocal(COLUMNAS, buscadas, ORDEN);

  const [abiertaId, setAbiertaId] = useState<string | null>(null);
  const abierta = todas.find((h) => h.id === abiertaId) ?? null;
  const [darDeBaja, setDarDeBaja] = useState<Herramienta | null>(null);
  const [reactivar, setReactivar] = useState<Herramienta | null>(null);

  const activas = todas.filter((h) => h.estado === "activa");
  const bajas = todas.filter((h) => h.estado !== "activa");
  const volvieron = todas.filter((h) => h.estado === "volvio");
  const cuantos = (s: EstadoSoftware) => todas.filter((h) => h.estado === s).length;
  const soloEstado = (s: EstadoSoftware) => {
    const f = x.filtros.estado;
    return f?.modo === "solo" && f.valores.length === 1 && f.valores[0] === TEXTO_ESTADO[s];
  };
  const filtrarEstado = (s: EstadoSoftware) => x.cambiarFiltro("estado", soloEstado(s) ? null : { modo: "solo", valores: [TEXTO_ESTADO[s]] });
  const hayAlgo = x.conFiltro.length > 0 || Boolean(q);
  const limpiar = () => { setQ(""); x.limpiarFiltros(); };

  const celdas: Record<string, { celda: (h: Herramienta) => React.ReactNode; tipo?: Columna<Herramienta>["tipo"] }> = {
    herramienta: { tipo: "primary", celda: (h) => <span className="t-strong truncate" title={h.nombre}>{h.nombre}</span> },
    estado: {
      celda: (h) => h.estado === "volvio"
        ? <Badge variante="danger" icono={<AlertTriangle size={12} />}>Volvió a cobrar · {h.cobrosDespues.length}</Badge>
        : h.estado === "baja" ? <Badge variante="neutral">Dada de baja</Badge> : <Badge variante="success">Activa</Badge>,
    },
    porMes: { tipo: "num", celda: (h) => (h.porMes > 0 ? M(h.porMes) : <span className="t-subtle">—</span>) },
    ultimo: { celda: (h) => (h.ultimo ? fechaLarga(diaDelCobro(h.ultimo)) : <span className="t-subtle">—</span>) },
    anio: { tipo: "num", celda: (h) => (h.anio > 0 ? M(h.anio) : <span className="t-subtle">—</span>) },
    baja: { celda: (h) => (h.baja ? <span title={[h.baja.por && `Por ${h.baja.por}`, h.baja.nota].filter(Boolean).join(" · ")}>{fechaLarga(h.baja.fecha)}</span> : <span className="t-subtle">—</span>) },
  };
  const columnas: Columna<Herramienta>[] = Object.keys(COLUMNAS).map((k) => ({
    clave: k, titulo: COLUMNAS[k].titulo, tipo: celdas[k].tipo, celda: celdas[k].celda,
    encabezado: <EncabezadoExcel defs={COLUMNAS} clave={k} base={buscadas} filtros={x.filtros} ordenes={x.ordenes} onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} />,
  }));

  const costoActivas = activas.reduce((s, h) => s + h.porMes, 0);

  return (
    <div className="stack-4">
      {volvieron.length > 0 ? (
        <div className="sw-alarma" role="alert">
          <AlertTriangle size={18} aria-hidden />
          <div style={{ minWidth: 0, flex: 1 }}>
            <strong>{volvieron.length === 1 ? `${volvieron[0].nombre} volvió a cobrar después de la baja` : `${volvieron.length} herramientas dadas de baja volvieron a cobrar`}</strong>
            <div className="t-sm">Revisá que la suscripción esté cancelada de verdad. Si el cobro estaba bien (el último del período, un reintegro), marcalo como revisado y deja de avisar.</div>
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            {volvieron.map((h) => <Button key={h.id} sm variante="secondary" onClick={() => setAbiertaId(h.id)}>Ver {h.nombre}</Button>)}
          </div>
        </div>
      ) : bajas.length > 0 ? (
        <div className="fz-todo-bien"><Check size={16} aria-hidden /> Ninguna herramienta dada de baja volvió a cobrar.</div>
      ) : null}

      <div className="sw-cifras">
        <button type="button" className="sw-cifra" aria-pressed={soloEstado("activa")} onClick={() => filtrarEstado("activa")}>
          <span className="sw-cifra__tit"><Wallet size={15} aria-hidden /> Activas</span>
          <span className="sw-cifra__num t-num">{num(cuantos("activa"))}</span>
          <span className="sw-cifra__sub">{M(costoActivas)} por mes</span>
        </button>
        <button type="button" className="sw-cifra" aria-pressed={soloEstado("baja")} onClick={() => filtrarEstado("baja")}>
          <span className="sw-cifra__tit"><CircleSlash size={15} aria-hidden /> Dadas de baja</span>
          <span className="sw-cifra__num t-num">{num(bajas.length)}</span>
          <span className="sw-cifra__sub"><PiggyBank size={13} aria-hidden /> {M(ahorro)} por mes de ahorro</span>
        </button>
        <button type="button" className="sw-cifra" data-tono={volvieron.length ? "mal" : undefined} aria-pressed={soloEstado("volvio")} onClick={() => filtrarEstado("volvio")}>
          <span className="sw-cifra__tit"><AlertTriangle size={15} aria-hidden /> Volvieron a cobrar</span>
          <span className="sw-cifra__num t-num">{num(volvieron.length)}</span>
          <span className="sw-cifra__sub">{volvieron.length ? ((n) => n === 1 ? "1 cobro sin revisar" : `${num(n)} cobros sin revisar`)(volvieron.reduce((s, h) => s + h.cobrosDespues.length, 0)) : "Todo en orden"}</span>
        </button>
      </div>

      <Card className="crm-t__card">
        <div className="crm-t__barra">
          <div className="crm-t__buscar" style={{ flex: "1 1 260px" }}>
            <Input icono={<Search size={16} />} value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Buscar una herramienta" aria-label="Buscar una herramienta" />
          </div>
        </div>
        <PastillasExcel
          defs={COLUMNAS} filtros={x.filtros} conFiltro={x.conFiltro} ordenes={x.ordenes} ordenDeSiempre={x.ordenDeSiempre} ordenPorDefecto={ORDEN}
          onFiltro={x.cambiarFiltro} onOrdenar={x.ordenar} hayAlgo={hayAlgo} onLimpiar={limpiar}
        >
          <Chip activo={soloEstado("activa")} count={cuantos("activa")} onClick={() => filtrarEstado("activa")}>Activas</Chip>
          <Chip activo={soloEstado("baja")} count={cuantos("baja")} onClick={() => filtrarEstado("baja")}>Dadas de baja</Chip>
          {cuantos("volvio") > 0 && <Chip activo={soloEstado("volvio")} count={cuantos("volvio")} onClick={() => filtrarEstado("volvio")}>Volvieron a cobrar</Chip>}
          <span className="t-sm t-subtle t-num crm-t__cuenta">
            {num(x.ordenadas.length)}{x.ordenadas.length !== todas.length ? ` de ${num(todas.length)}` : ""} {todas.length === 1 ? "herramienta" : "herramientas"}
          </span>
        </PastillasExcel>
        <DataTable
          filas={x.ordenadas} columnas={columnas} porPagina={50}
          onFila={(h) => setAbiertaId(h.id)} etiquetaFila={(h) => `Ver los cobros de ${h.nombre}`}
          filaActiva={(h) => h.id === abiertaId}
          acciones={puede ? (h) => (h.baja
            ? <Button sm variante="ghost" icono={<RotateCcw size={14} />} onClick={(ev) => { ev.stopPropagation(); setReactivar(h); }} title="Se volvió a contratar o se marcó por error">Reactivar</Button>
            : <Button sm variante="ghost" icono={<Ban size={14} />} onClick={(ev) => { ev.stopPropagation(); setDarDeBaja(h); }} title="Registrar que se canceló la suscripción">Dar de baja</Button>) : undefined}
          vacio={todas.length === 0
            ? <Empty icono={<Wallet size={22} />} titulo="Todavía no hay software" texto="Acá aparece cada herramienta que cobra como Software (lo trae la tarjeta de Mercury)." />
            : <Empty icono={<Search size={22} />} titulo="Ninguna herramienta coincide" texto="Probá sacando algún filtro." accion={<Button onClick={limpiar}>Limpiar todo</Button>} />}
        />
      </Card>

      <Plegable titulo="Cómo funciona">
        Cada herramienta sale de los gastos de Software del último año, agrupados por nombre («ZAPIER.COM/CHARGE» y «Zapier» son la misma).
        «Por mes» es lo que se pagó en los últimos 90 días dividido 3. «Dar de baja» deja registrado el día, quién y por qué. Si después de ese día
        entra un cobro de esa herramienta, por la tarjeta o cargado a mano, llega un aviso a la campanita de quienes editan Finanzas y la herramienta
        queda en rojo hasta que alguien lo revisa.
      </Plegable>

      {abierta && (
        <DetalleHerramienta h={abierta} puede={puede} M={M} onCerrar={() => setAbiertaId(null)} onVerGasto={onVerGasto}
          onDarDeBaja={() => setDarDeBaja(abierta)} onReactivar={() => setReactivar(abierta)}
          onRevisar={(ids) => { acciones.marcarCobrosVistosSoftware(abierta.id, ids); toast(ids.length === 1 ? "Cobro revisado: deja de avisar." : `${ids.length} cobros revisados: dejan de avisar.`); }} />
      )}
      {darDeBaja && <FormBaja h={darDeBaja} onCerrar={() => setDarDeBaja(null)} onListo={(m) => { setDarDeBaja(null); toast(m); }} />}
      <Confirmar
        abierto={reactivar !== null} onCerrar={() => setReactivar(null)} confirmarTexto="Reactivar" variante="primary"
        titulo="¿Volver a marcarla como activa?"
        texto={reactivar?.baja ? `${reactivar.nombre} deja de figurar como dada de baja (lo estaba desde el ${fechaLarga(reactivar.baja.fecha)}) y sus cobros ya no avisan. Queda anotado en la actividad.` : ""}
        onConfirmar={() => { if (reactivar) { acciones.reactivarSoftware(reactivar.id); toast(`${reactivar.nombre} vuelve a estar activa.`); } }}
      />
    </div>
  );
}

/* ---------- El detalle de una herramienta: sus cobros, uno por uno ---------- */

function DetalleHerramienta({ h, puede, M, onCerrar, onVerGasto, onDarDeBaja, onReactivar, onRevisar }: {
  h: Herramienta; puede: boolean; M: (n: number, d?: number) => string; onCerrar: () => void; onVerGasto: (g: Gasto) => void;
  onDarDeBaja: () => void; onReactivar: () => void; onRevisar: (ids: string[]) => void;
}) {
  const despues = new Set(h.cobrosDespues.map((g) => g.id));
  const sub = h.baja
    ? `Dada de baja el ${fechaLarga(h.baja.fecha)}${h.baja.por ? ` por ${h.baja.por}` : ""}`
    : `Activa · ${num(h.cobros.length)} ${h.cobros.length === 1 ? "cobro" : "cobros"}`;
  return (
    <Drawer abierto onCerrar={onCerrar} titulo={h.nombre} sub={sub}
      pie={puede ? (h.baja
        ? <Button variante="secondary" icono={<RotateCcw size={15} />} onClick={onReactivar}>Reactivar</Button>
        : <Button icono={<Ban size={15} />} onClick={onDarDeBaja}>Dar de baja</Button>) : undefined}>
      <div className="stack-4">
        {h.cobrosDespues.length > 0 && (
          <div className="sw-alarma" role="alert">
            <AlertTriangle size={18} aria-hidden />
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong>{h.cobrosDespues.length === 1 ? "Volvió a cobrar después de la baja" : `${h.cobrosDespues.length} cobros después de la baja`}</strong>
              <div className="t-sm">{h.cobrosDespues.map((g) => `${M(g.monto, 2)} el ${fechaCorta(diaDelCobro(g))}`).join(" · ")}. Revisá que esté cancelada.</div>
            </div>
            {puede && <Button sm variante="secondary" icono={<Check size={14} />} onClick={() => onRevisar(h.cobrosDespues.map((g) => g.id))}
              title="El cobro estaba bien (el último del período, un reintegro): deja de avisar">Ya lo revisé</Button>}
          </div>
        )}
        <dl className="dl">
          <Dato label="Por mes">{h.porMes > 0 ? M(h.porMes) : "—"}</Dato>
          <Dato label="Último año">{h.anio > 0 ? M(h.anio) : "—"}</Dato>
          <Dato label="Último cobro">{h.ultimo ? `${fechaLarga(diaDelCobro(h.ultimo))} · ${M(h.ultimo.monto, 2)}` : "—"}</Dato>
          {h.baja && <Dato label="Baja">{fechaLarga(h.baja.fecha)}{h.baja.por ? ` · ${h.baja.por}` : ""}</Dato>}
          {h.baja?.nota && <Dato label="Por qué">{h.baja.nota}</Dato>}
        </dl>
        <DataTable
          filas={h.cobros} porPagina={25}
          onFila={onVerGasto} etiquetaFila={(g) => `Ver el gasto ${g.concepto} del ${fechaCorta(diaDelCobro(g))}`}
          filaActiva={(g) => despues.has(g.id)}
          columnas={[
            { clave: "fecha", titulo: "Fecha", orden: (g) => g.fecha, celda: (g) => fechaLarga(diaDelCobro(g)) },
            { clave: "monto", titulo: "Monto", tipo: "num", orden: (g) => g.monto, celda: (g) => M(g.monto, 2) },
            { clave: "concepto", titulo: "Cómo figura", tipo: "secondary", orden: (g) => g.concepto, celda: (g) => <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>{despues.has(g.id) && <span style={{ flexShrink: 0 }}><Badge variante="danger">Después de la baja</Badge></span>}<span className="truncate" title={g.concepto}>{g.concepto}</span></span> },
          ]}
          ordenInicial={{ clave: "fecha", desc: true }}
          vacio={<p className="t-sm t-muted" style={{ padding: 16 }}>Sin cobros cargados.</p>}
        />
      </div>
    </Drawer>
  );
}

/* ---------- Dar de baja ---------- */

function FormBaja({ h, onCerrar, onListo }: { h: Herramienta; onCerrar: () => void; onListo: (m: string) => void }) {
  const hoy = diaDeNegocio(new Date().toISOString());
  const [dia, setDia] = useState(hoy);
  const [nota, setNota] = useState("");
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(dia) && dia <= hoy;
  /* Cobros que ya entraron después del día elegido: se avisa antes de guardar, para no marcar un día que no es. */
  const yaDespues = valida ? h.cobros.filter((g) => diaDelCobro(g) > dia).length : 0;
  function guardar() {
    if (!valida) return;
    const b = acciones.darDeBajaSoftware(h.id, h.nombre, dia, nota);
    onListo(b ? `${h.nombre} quedó dada de baja desde el ${fechaLarga(dia)}. Si vuelve a cobrar, te avisa.` : "No se pudo guardar la baja.");
  }
  return (
    <ModalForm abierto onCerrar={onCerrar} onGuardar={guardar} puedeGuardar={valida}
      guardarTexto="Dar de baja" titulo="Dar de baja" sub={h.nombre}>
      <div className="form-grid">
        <Field label="Desde qué día" ayuda="Un cobro de un día posterior te va a avisar.">
          <CampoFecha value={dia} max={hoy} onChange={(ev) => setDia(String(ev.target.value || ""))} aria-label="Desde qué día" />
        </Field>
        <Field label="Por qué (opcional)" span2>
          <Textarea rows={2} value={nota} onChange={(ev) => setNota(ev.target.value)} placeholder="Por ejemplo: no se usaba, la reemplaza otra herramienta" />
        </Field>
      </div>
      {yaDespues > 0 && <p className="t-sm" role="status" style={{ color: "var(--warning)" }}>Ojo: ya hay {yaDespues === 1 ? "un cobro" : `${yaDespues} cobros`} después de ese día. Van a figurar como «volvió a cobrar».</p>}
    </ModalForm>
  );
}
