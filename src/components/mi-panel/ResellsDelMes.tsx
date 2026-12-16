"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Copy } from "lucide-react";
import { Badge, Button, IconButton } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import { copiarTexto } from "@/components/ui/Telefono";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { Pastilla, tonoDeResell } from "@/components/cs/pastillas";
import { InfoMetrica } from "@/components/ui/InfoMetrica";
import { useEstado } from "@/lib/store";
import { formatoDia } from "@/lib/seguimiento";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { mesEnLetras, otroMes, resellsDelMes, resumenResells, textoParaPasar } from "@/lib/resells-agendados";
import { estadosDeResell } from "@/lib/clientes-cs";
import { alumnoDeResell, indiceDeAlumnos } from "@/lib/resell-alumno";
import { destinoDeResell } from "@/lib/resell-ficha";
import { indiceDeSituaciones, SITUACION_ALUMNO } from "@/lib/situacion-alumno";
import type { Resell } from "@/lib/types";

/* ==================================================================
   Los resells que agendó Customer Success en el mes (Lili, 26/10: «necesito
   un reporte mensual de cuántos cargué en total, para la liquidación del
   sueldo, y verlo rápido para pasarlo»).

   El número del mes, con quién, y «Copiar para pasar» con el detalle. Es la
   misma cuenta que usa la liquidación de Honorarios (lib/resells-agendados.ts):
   las llamadas del mes, como la vista del Airtable de Lili, sin las canceladas.
   ================================================================== */


export function ResellsDelMes({ hoy, viendoOtro }: { hoy: string; viendoOtro: boolean }) {
  const e = useEstado();
  const toast = useToast();
  const abrirFicha = useAbrirFicha();
  const actual = hoy.slice(0, 7);
  const [mes, setMes] = useState(actual);
  const [todos, setTodos] = useState(false);
  const items = useMemo(() => resellsDelMes(e.resells, mes), [e.resells, mes]);
  /* Las canceladas del mes (Lili, 16/12: «tengo que revisar uno por uno para detectar quién desapareció del listado»). No cuentan
     para la liquidación, pero se ven: abajo de las demás, con quién la canceló y el motivo. Una reprogramada no está acá: es la
     misma fila, con el día nuevo. */
  const canceladas = useMemo(
    () => (e.resells ?? []).filter((r) => r.cancelada && diaDeNegocio(r.fechaHora).slice(0, 7) === mes).sort((a, b) => b.fechaHora.localeCompare(a.fechaHora)),
    [e.resells, mes],
  );
  const sesionDe = useMemo(() => new Map((e.sesiones ?? []).map((x) => [x.id, x] as const)), [e.sesiones]);
  const anterior = useMemo(() => resellsDelMes(e.resells, otroMes(mes, -1)).length, [e.resells, mes]);
  const resumen = resumenResells(items);
  /* Lo agendado para llamadas de meses que vienen (Lili, 27/10: agendó a Nahuel Alonso el 27/10 para el 2/11 y «no se actualizó»:
     cuenta en noviembre, el mes de la llamada, y el panel no dejaba pasar de octubre). */
  const masAdelante = useMemo(() => {
    const porMes = new Map<string, number>();
    for (const r of e.resells ?? []) {
      if (r.cancelada) continue;
      const m = diaDeNegocio(r.fechaHora).slice(0, 7);
      if (m > mes) porMes.set(m, (porMes.get(m) ?? 0) + 1);
    }
    return [...porMes].sort((a, b) => a[0].localeCompare(b[0]));
  }, [e.resells, mes]);
  const ultimoMes = masAdelante.length ? masAdelante[masAdelante.length - 1][0] : actual;
  /* A quién abre cada llamada: el alumno (por el vínculo que guarda la base o por su mail) y, si no es alumno, la persona. Se prueba
     contra lo que esta cuenta puede leer antes de navegar: abrir un id que no resuelve dejaba «No encontramos a esta persona» (19/11). */
  const indice = useMemo(() => indiceDeAlumnos(e), [e.alumnos, e.contactos, e.leads]);
  /* Si el alumno sigue activo o ya es baja (Lili, 16/12: «si me confirma que no va a renovar, verificar rápido si ya fue dado de
     baja»): la misma regla que «Alumnos activos» en toda la app (lib/situacion-alumno.ts). */
  const situacionDe = useMemo(() => indiceDeSituaciones(e), [e.seguimientos, e.cuotas, e.ventas, e.productos]);
  const alumnoBadge = (r: Resell) => {
    const a = alumnoDeResell(indice, r);
    if (!a) return <span className="t-subtle t-sm" title="No hay un alumno con ese mail">No es alumno</span>;
    const s = SITUACION_ALUMNO[situacionDe(a)];
    return <span title={s.ayuda}><Badge variante={s.variante}>{s.texto}</Badge></span>;
  };
  const abrirDe = (r: Resell) => {
    const d = destinoDeResell(e, r, alumnoDeResell(indice, r));
    if (!d) { toast(`No hay una ficha de ${r.nombre || "esta persona"} en la app: no es alumno y no hay nadie con ese mail.`, "err"); return; }
    abrirFicha(d.id, d.vista, d.hoja ? { hoja: d.hoja } : undefined);
  };

  const copiar = async () => {
    const ok = await copiarTexto(textoParaPasar(mes, items));
    toast(ok ? `Copiado: ${resumen.total} ${resumen.total === 1 ? "resell" : "resells"} de ${mesEnLetras(mes)}, con el detalle.` : "No se pudo copiar.", ok ? "ok" : "err");
  };
  const ir = (cuantos: number) => { setMes((m) => otroMes(m, cuantos)); setTodos(false); };
  /* La llamada más nueva arriba. */
  const recientes = [...items].reverse();
  const porHacerse = items.filter((i) => Date.parse(i.resell.fechaHora) > Date.now()).length;

  return (
    <section className="mp-card ps-card ps-rs" aria-label="Resells agendados">
      <div className="ps-rs__cab">
        <div>
          <h2 className="ps-tit">
            {viendoOtro ? "Resells que agendó" : "Resells que agendaste"}{" "}
            <InfoMetrica titulo="Resells del mes" ayuda="Las llamadas de la agenda de resells del mes, como la vista del Airtable, sin las canceladas. Es el número de la liquidación. Cuentan en el mes de la llamada." />
          </h2>
        </div>
        <div className="ps-rs__mes" role="group" aria-label="Mes">
          <IconButton etiqueta="Mes anterior" onClick={() => ir(-1)}><ChevronLeft size={16} /></IconButton>
          <span className="ps-rs__mes-txt">{mesEnLetras(mes)}</span>
          <IconButton etiqueta="Mes siguiente" disabled={mes >= ultimoMes} onClick={() => ir(1)}><ChevronRight size={16} /></IconButton>
        </div>
      </div>

      <div className="ps-rs__cuerpo">
        <div className="ps-rs__total">
          <span className="ps-rs__n">{resumen.total}</span>
          <span className="ps-kpi__ctx">
            {resumen.total === 1 ? "resell agendado" : "resells agendados"}{porHacerse ? ` (${porHacerse} por hacerse)` : ""}
            {` · ${anterior} en ${mesEnLetras(otroMes(mes, -1)).split(" ")[0]}`}
          </span>
        </div>
        <div className="ps-rs__detalle">
          {resumen.porCloser.map((x) => <span key={x.closer} className="ps-rs__chip">{x.closer} <b>{x.n}</b></span>)}
          {resumen.testimonio > 0 && <span className="ps-rs__chip">De testimonio <b>{resumen.testimonio}</b></span>}
          {canceladas.length > 0 && (
            <button type="button" className="ps-rs__chip ps-rs__chip--ir" title="Las que se cancelaron este mes: no cuentan, pero se ven en la lista" onClick={() => setTodos(true)}>
              Canceladas <b>{canceladas.length}</b>
            </button>
          )}
          {masAdelante.map(([m, n]) => (
            <button key={m} type="button" className="ps-rs__chip ps-rs__chip--ir" title={`Llamadas de ${mesEnLetras(m)}`} onClick={() => { setMes(m); setTodos(false); }}>
              {mesEnLetras(m).split(" ")[0]} <b>{n}</b>
            </button>
          ))}
        </div>
        <span className="ps-rs__fin">
          {items.length + canceladas.length > 0 && <Button variante="ghost" sm aria-expanded={todos} onClick={() => setTodos((x) => !x)}>{todos ? "Ocultar" : `Ver los ${items.length}`}</Button>}
          <Button variante="ghost" sm icono={<Copy size={15} />} disabled={!resumen.total} onClick={() => void copiar()}>Copiar para pasar</Button>
        </span>
      </div>

      {todos && items.length + canceladas.length > 0 && (
        <ul className="ps-rs__lista">
          {recientes.map(({ resell: r, dia, agendado }) => {
            const abrir = r.alumnoId || r.contactoId || r.sesionId || r.email ? () => abrirDe(r) : undefined;
            const estado = estadosDeResell(r.estado)[0];
            return (
              <li key={r.id} className="ps-rs__fila">
                {abrir
                  ? <button type="button" className="ps-rs__nombre truncate" onClick={abrir} title={`Abrir la ficha de ${r.nombre}`}>{r.nombre || "Sin nombre"}</button>
                  : <span className="ps-rs__nombre truncate">{r.nombre || "Sin nombre"}</span>}
                <span className="ps-rs__alumno">{alumnoBadge(r)}</span>
                <span className="ps-rs__con truncate">con {r.closer.split(",")[0].trim().split(/\s+/)[0] || "—"}</span>
                <span className="ps-rs__cuando ps-num">llamada {formatoDia(dia, hoy)}{agendado && agendado !== dia ? ` · agendado ${formatoDia(agendado, hoy)}` : ""}</span>
                <span className="ps-rs__estado">{estado ? <Pastilla texto={estado} tono={tonoDeResell(estado)} /> : <span className="t-subtle t-sm">{Date.parse(r.fechaHora) > Date.now() ? "Por hacerse" : "Sin resultado"}</span>}</span>
              </li>
            );
          })}
          {canceladas.map((r) => {
            const abrir = r.alumnoId || r.contactoId || r.sesionId || r.email ? () => abrirDe(r) : undefined;
            const ses = r.sesionId ? sesionDe.get(r.sesionId) : undefined;
            const porQuien = ses?.extra?.canceloElInvitado === true ? `La canceló ${r.nombre.trim().split(/\s+/)[0] || "el alumno"}`
              : typeof ses?.extra?.canceladaPor === "string" && ses.extra.canceladaPor ? `La canceló ${ses.extra.canceladaPor}` : "Se canceló";
            const motivo = ses?.motivoCancelacion && ses.motivoCancelacion !== "Reprogramada" ? `Motivo: ${ses.motivoCancelacion}` : "Sin motivo";
            return (
              <li key={r.id} className="ps-rs__fila ps-rs__fila--cancelada">
                {abrir
                  ? <button type="button" className="ps-rs__nombre truncate" onClick={abrir} title={`Abrir la ficha de ${r.nombre}`}>{r.nombre || "Sin nombre"}</button>
                  : <span className="ps-rs__nombre truncate">{r.nombre || "Sin nombre"}</span>}
                <span className="ps-rs__alumno">{alumnoBadge(r)}</span>
                <span className="ps-rs__con truncate">con {r.closer.split(",")[0].trim().split(/\s+/)[0] || "—"}</span>
                <span className="ps-rs__cuando ps-num truncate" title={`${porQuien}. ${motivo}.`}>era {formatoDia(diaDeNegocio(r.fechaHora), hoy)} · {motivo.toLowerCase()}</span>
                <span className="ps-rs__estado" title={`${porQuien}. ${motivo}. No cuenta para la liquidación.`}><Pastilla texto="Cancelada" tono="malo" /></span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
