"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarCheck, CalendarClock, Check, ChevronRight, FileSignature, FileWarning, Hourglass, PhoneCall, Pin, PlayCircle, RefreshCcw, Repeat2, UserMinus, UserPlus, Video, X,
} from "lucide-react";
import { Telefono } from "@/components/ui/Telefono";
import { NADA, Recorte, TablaCs } from "@/components/cs/TablaCs";
import { useAbrirFicha, type SolapaServicio } from "@/components/ficha/abrir";
import { useGestos } from "@/components/alumnos/Seguimiento";
import { leerContratosPendientes } from "@/components/contratos/cliente";
import { TarjetaSimulacro } from "@/components/simulacros/Simulacros";
import { TarjetaConsultas } from "@/components/consultas/Consultas";
import { useEstado } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { useParamsURL } from "@/lib/useParamsURL";
import { nivelDeRuta } from "@/lib/permisos";
import { formatoDia, hoyDelNegocio, sumarDias } from "@/lib/seguimiento";
import { CampoFecha } from "@/components/ui/Campos";
import { PastillaVigencia } from "@/components/cs/edicionCliente";
import {
  COLUMNAS_CARTERA, coincideCartera, ETAPAS_DEL_ALUMNO, MOTOR_CARTERA, ORDEN_CARTERA, ORDEN_ETAPAS_CARTERA, ORDEN_LISTA, panelDeServicio,
  contactadosElDia, renglonesCartera, VISIBLES_CARTERA, VISIBLES_LISTA, type ClaveCartera, type ContratoPendiente,
  FIJADOS_POR_DEFECTO, mismoFollowUp, validarFijados, type EtapaAlumnoId, type RenglonCartera, type SeccionServicio,
} from "@/lib/panel-servicio";
import type { ColumnaCs } from "@/lib/tabla-cs";
import type { MiembroEquipo } from "@/lib/types";
import { posiblesDuplicados } from "@/lib/duplicados";
import { useSinAlumno } from "@/components/reportes/sin-alumno-nube";
import { usePreferencia } from "@/lib/preferencias";
import { familiasParaFiltrar, listasCs } from "@/lib/clientes-cs";
import { alumnosRepetidos } from "@/lib/alumnos-repetidos";
import { personaDe } from "@/lib/persona";
import { plural, saludoDe } from "./util";
import { ResellsDelMes } from "./ResellsDelMes";
import { TestimoniosDelPanel } from "./TestimoniosDelPanel";
import { Avance, PartesDeUnTotal } from "@/components/finanzas/visual/visual";
import { InfoMetrica } from "@/components/ui/InfoMetrica";
import "./mi-panel.css";
import "./panel-servicio.css";

/* ==================================================================
   El «Mi panel» de Customer Success (Lili), con la estructura del Mi panel del
   account manager de Blue OS (components/servicio/MiPanelAm):

     · «Para hoy»: lo que hay que hacer hoy, una fila por tarea con su cuenta. Tocar una
       fila filtra la cartera de abajo a esos alumnos (y lleva hasta ahí).
     · «Tus números»: cuántos hay en servicio, cuántos se contactaron, casos de éxito…
     · «Cartera»: todos los alumnos por etapa del recorrido (sale del Follow Up), en la misma
       tabla que Clientes o Testimonios (TablaCs): cada título filtra como un Excel y ordena,
       corre adentro de su tarjeta con el encabezado fijo y va de a 50 por hoja. Tocar un
       alumno abre su ficha en Servicio, en la solapa que pide la lista elegida.

   Las reglas y las cuentas están en lib/panel-servicio.ts; acá no se calcula nada.
   ================================================================== */

/* La solapa de la ficha que abre cada lista de «Para hoy». */
const HOJA_DE_LISTA: Partial<Record<SeccionServicio["id"], SolapaServicio>> = {
  /* «Renovar» abre Programa, donde está «¿Renueva?» con la llamada de resell y los botones. */
  /* «Bajas» abre Accesos: ahí se ve qué se sacó solo y está «Quitar todo» para lo que quede. */
  bajas: "accesos", reanudar: "accesos", contactar: "seguimiento", vuelven: "seguimiento", nuevos: "seguimiento", semanal: "seguimiento", esperanVenta: "programa", renovar: "programa", resells: "testimonio", testimonios: "testimonio", reportes: "reportes", contratos: "contrato",
};

/* Cómo se ve cada tarea de «Para hoy»: su ícono, su color y lo que pide. */
const TAREA: Record<SeccionServicio["id"], { icono: React.ReactNode; tono: string; pide: string }> = {
  bajas: { icono: <UserMinus size={16} />, tono: "var(--danger)", pide: "el closer pidió la baja: outboarding" },
  reanudar: { icono: <RefreshCcw size={16} />, tono: "var(--success)", pide: "pagó: reanudale los accesos" },
  nuevos: { icono: <UserPlus size={16} />, tono: "var(--info)", pide: "día 1: falta la bienvenida" },
  semanal: { icono: <CalendarCheck size={16} />, tono: "var(--brand)", pide: "día 7: falta el contacto semanal" },
  contactar: { icono: <PhoneCall size={16} />, tono: "var(--danger)", pide: "cada 20 días: ya le toca" },
  vuelven: { icono: <PlayCircle size={16} />, tono: "var(--success)", pide: "arranca o termina su pausa" },
  esperanVenta: { icono: <Hourglass size={16} />, tono: "var(--warning)", pide: "el closer no cargó la venta" },
  renovar: { icono: <CalendarClock size={16} />, tono: "var(--warning)", pide: "renovar o dar de baja" },
  resells: { icono: <Repeat2 size={16} />, tono: "var(--brand)", pide: "el closer no dijo en qué quedó" },
  testimonios: { icono: <Video size={16} />, tono: "var(--success)", pide: "falta completarlo o agendarlo" },
  reportes: { icono: <FileWarning size={16} />, tono: "var(--warning)", pide: "tres semanas sin reportar" },
  contratos: { icono: <FileSignature size={16} />, tono: "var(--info)", pide: "falta la firma" },
};

/* Al cambiar de lista, la tabla arranca limpia: sin la búsqueda, los filtros, el orden ni la hoja de la otra. */
const TABLA_LIMPIA: Record<string, null> = Object.assign(
  { [MOTOR_CARTERA.paramBusqueda]: null, [MOTOR_CARTERA.paramOrden]: null, [MOTOR_CARTERA.paramPagina]: null },
  ...COLUMNAS_CARTERA.map((c) => MOTOR_CARTERA.filtroAURL(c.clave, null)),
);
const PRIMERA_HOJA = { [MOTOR_CARTERA.paramPagina]: null };

export function PanelServicio({ miembro, viendoOtro }: { miembro: MiembroEquipo; viendoOtro: boolean }) {
  const e = useEstado();
  const { acceso } = useAcceso();
  const gestos = useGestos();
  const abrirFicha = useAbrirFicha();
  const [v, cambiar] = useParamsURL({ lista: "", etapa: "", base: "", fu: "", contacto: "", prog: "", vig: "", ren: "" });
  const sinAlumno = useSinAlumno();
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setAhora(Date.now()), 60000); return () => window.clearInterval(t); }, []);

  const hoy = hoyDelNegocio(new Date(ahora));
  /* Los contratos mandados y sin firmar (no están en el estado de la app): se leen al abrir y cada 5 minutos. */
  const [pendientes, setPendientes] = useState<ContratoPendiente[]>([]);
  const cada5 = Math.floor(ahora / 300000);
  useEffect(() => {
    let vivo = true;
    void leerContratosPendientes().then((p) => { if (vivo) setPendientes(p); });
    return () => { vivo = false; };
  }, [cada5]);
  const panel = useMemo(() => panelDeServicio(e, hoy, new Date(ahora), pendientes), [e, hoy, ahora, pendientes]);
  const lista = panel.secciones.find((s) => s.id === v.lista);
  const etapa = ETAPAS_DEL_ALUMNO.find((x) => x.id === v.etapa)?.id;
  const todos = v.base === "todos";

  /* La base de la cartera (en servicio o todos) y lo que cuenta la tira de etapas: sobre la misma base que la tabla. */
  const base = useMemo(() => (todos ? panel.cartera : panel.cartera.filter((f) => f.enServicio)), [panel, todos]);
  const porEtapa = useMemo(() => {
    const n = Object.fromEntries(ETAPAS_DEL_ALUMNO.map((x) => [x.id, 0])) as Record<EtapaAlumnoId, number>;
    for (const f of base) n[f.etapa] += 1;
    return n;
  }, [base]);
  /* Una lista de «Para hoy» trae a los suyos (estén o no en servicio): sus datos se buscan en toda la cartera. */
  const fijadosPref = usePreferencia("panel-servicio:fijados", validarFijados);
  const fijados = fijadosPref.valor ?? FIJADOS_POR_DEFECTO;
  const fijado = !lista && !etapa && v.fu ? v.fu : undefined;
  /* «Contactados hoy / ayer / el día…»: a quién le habló, para volver a cargar la charla y el Follow Up. Cada día cuenta por separado:
     volver a contactar hoy a alguien no lo saca de ayer (lib/panel-servicio.ts → contactadosElDia; Liliana, 11/12). */
  const ayer = sumarDias(hoy, -1);
  const diaElegido = /^\d{4}-\d{2}-\d{2}$/.test(v.contacto) && v.contacto <= hoy ? v.contacto : undefined;
  const contactadoEl = !lista && !etapa && !fijado ? (v.contacto === "hoy" ? hoy : v.contacto === "ayer" ? ayer : diaElegido) : undefined;
  const contactadosEl = (dia: string) => contactadosElDia(panel.cartera, dia);
  /* Un día del calendario que es hoy o ayer prende su atajo. */
  const elegirDia = (d: string) => {
    const contacto = !d ? null : d === hoy ? "hoy" : d === ayer ? "ayer" : d;
    cambiar({ contacto, fu: null, lista: null, etapa: null, ren: null }, lista ? TABLA_LIMPIA : PRIMERA_HOJA);
    if (contacto) irACartera();
  };
  /* «Renovaron»: los alumnos con más de una compra de un programa (lib/renovaciones.ts). */
  const soloRenovaron = !lista && !etapa && !fijado && !contactadoEl && v.ren === "1";
  const opcionesFollowUp = useMemo(() => {
    const deLaLista = listasCs(e.ajustes.seguimiento).followUps;
    const cargados = panel.cartera.map((f) => f.followUp).filter((x) => x && !deLaLista.some((o) => mismoFollowUp(o, x)));
    return [...deLaLista, ...new Set(cargados)].filter((o) => !fijados.some((f) => mismoFollowUp(f, o)));
  }, [e.ajustes.seguimiento, panel.cartera, fijados]);
  const fijar = (fu: string) => { if (fu) fijadosPref.guardar([...fijados, fu]); };
  const desfijar = (fu: string) => {
    fijadosPref.guardar(fijados.filter((x) => !mismoFollowUp(x, fu)));
    if (fijado && mismoFollowUp(fijado, fu)) cambiar({ fu: null }, PRIMERA_HOJA);
  };
  /* Un Follow Up fijado trae a TODOS los que lo tienen, estén o no en servicio: «Agendar para resell» casi siempre es de alguien
     que ya terminó, y con la base «en servicio» no aparecía (Lili, 24/10: «no se me actualiza el filtro»). */
  const renglonesTodos = useMemo(() => renglonesCartera(lista || fijado || contactadoEl || soloRenovaron ? panel.cartera : base, lista, etapa, fijado, contactadoEl, soloRenovaron),
    [panel, base, lista, etapa, fijado, contactadoEl, soloRenovaron]);
  /* «Se les termina el contrato» por programa (Lili, 19/11): el viejo, el Downsell y el nuevo no se tratan igual. Sólo vale dentro de esa lista. */
  const prog = lista?.id === "renovar" ? v.prog : "";
  /* Y los vencidos, por lo que se está haciendo con cada uno (Liliana, 11/12): garantía extendida, en seguimiento o sin definir. */
  const vig = lista?.id === "renovar" ? lista.porVigencia?.find((x) => x.id === v.vig)?.id : undefined;
  const renglones = useMemo(() => renglonesTodos.filter((r) => (!prog || familiasParaFiltrar(r.programa).includes(prog))
    && (!vig || ((r.item?.dias ?? 0) < 0 && r.item?.vigencia === vig))), [renglonesTodos, prog, vig]);
  const irACartera = () => window.setTimeout(() => document.getElementById("ps-cartera")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);

  /* Alumnos con dos fichas (el mismo teléfono, otro mail; Lili, 22/10). Se abre la ficha que tiene más historia: ahí está
     el aviso para unificarlas o decir que no son la misma persona. */
  const repetidos = useMemo(() => posiblesDuplicados(e.contactos).flatMap((par) => {
    const pa = personaDe(e, par.a.id), pb = personaDe(e, par.b.id);
    if (!pa?.alumnos.length && !pb?.alumnos.length) return [];
    const peso = (p: typeof pa) => (p?.alumnos.length ?? 0) * 100 + (p?.ventas.length ?? 0) * 10 + (p?.sesiones.length ?? 0);
    const [principal, otro] = peso(pa) >= peso(pb) ? [par.a, par.b] : [par.b, par.a];
    return [{ id: `${principal.id}:${otro.id}`, abrir: principal.id, titulo: principal.nombre, pide: par.seguro ? "parece la misma persona" : "otro nombre, revisar",
      sub: `${principal.email} y ${otro.email}${otro.nombre.trim() !== principal.nombre.trim() ? ` (${otro.nombre.trim()})` : ""}` }];
  }).concat(alumnosRepetidos(e).map((par) => ({
    /* Dos alumnos de la misma persona: uno con la venta y otro con lo de Servicio (Saul y «Edgar», 23/10). */
    id: `alu:${par.conVenta.id}:${par.sinVenta.id}`, abrir: par.sinVenta.id, titulo: par.sinVenta.nombre,
    pide: `mismo ${par.por === "telefono" ? "teléfono" : "mail"} que el alumno «${par.conVenta.nombre.trim()}»`,
    sub: "Uno tiene la venta y el otro lo de Servicio: unilos desde la ficha",
  }))), [e]);
  const [verRepetidos, setVerRepetidos] = useState(false);

  const puedeEscribir = !viendoOtro && nivelDeRuta(acceso, "/alumnos") >= 2;
  const contacte = (id: string) => {
    const alumno = e.alumnos.find((a) => a.id === id);
    if (alumno) gestos.contacte({ id, alumno });
  };
  /* Desde una lista, la ficha abre en la parte que pide esa lista (el contacto en Seguimiento, el resell en Testimonio…). */
  const abrir = (r: RenglonCartera) => {
    if (!r.alumnoId) return;
    const hoja = lista ? HOJA_DE_LISTA[lista.id] : undefined;
    abrirFicha(r.alumnoId, "servicio", hoja ? { hoja } : undefined);
  };

  /* Cada celda, como se veía en la tabla de antes: el punto de color, el Follow Up teñido por etapa, lo vencido en rojo. */
  const celda = (col: ColumnaCs<RenglonCartera, ClaveCartera>, r: RenglonCartera): React.ReactNode => {
    const f = r.fila;
    const dia = (x: string | null | undefined, rojo = false, sin: React.ReactNode = NADA) =>
      x ? <span className={`t-num${rojo ? " ps-rojo" : ""}`}>{formatoDia(x, hoy)}</span> : sin;
    switch (col.clave) {
      case "nombre":
        return (
          <span className="ps-alumno">
            <span className={`ps-punto ps-punto--${r.item ? r.item.tono : f?.etapa === "riesgo" ? "rojo" : "neutro"}`} aria-hidden />
            <span className="truncate" title={r.nombre}>{r.nombre}</span>
          </span>
        );
      case "programa": return <Recorte texto={r.programa} />;
      case "detalle": return <Recorte texto={r.item?.detalle ?? ""} />;
      case "cuando": return r.item?.cuando ? <span className={`t-num ps-cuando--${r.item.tono}`}>{r.item.cuando}</span> : NADA;
      case "followUp": return f ? <span className={`ps-follow ps-follow--${f.etapa}`}>{f.followUp || "Sin follow up"}</span> : NADA;
      case "etapa": return <Recorte texto={ETAPAS_DEL_ALUMNO.find((x) => x.id === f?.etapa)?.label ?? ""} />;
      case "estado": return <Recorte texto={f?.estadoAlumno ?? ""} />;
      case "inicio": return dia(f?.inicio);
      case "egreso": return dia(f?.egreso, Boolean(f?.egreso && f.enServicio && f.egreso < hoy));
      case "ultimoContacto": return dia(f?.ultimoContacto, false, <span className="t-subtle">Sin registro</span>);
      case "proximo": return dia(f?.proximo, Boolean(f?.proximo && f.proximo < hoy));
      case "reporte": return <Recorte texto={f?.reporte ?? ""} />;
      case "vigencia": return f ? <PastillaVigencia v={f.vigencia} hoy={hoy} /> : NADA;
      case "compras": return f && f.compras ? <span className="t-num" title={f.renovaciones ? `Renovó ${f.renovaciones === 1 ? "una vez" : `${f.renovaciones} veces`}` : "Una sola compra"}>{f.compras}</span> : NADA;
      case "email": return <Recorte texto={f?.email || r.item?.email || ""} />;
      case "telefono":
        return (
          <span onClick={(ev) => ev.stopPropagation()}>
            <Telefono valor={f?.telefono || r.item?.telefono} pais={f?.pais || r.item?.pais} compacto vacio="—" />
          </span>
        );
    }
  };
  const valorExcel = (col: ColumnaCs<RenglonCartera, ClaveCartera>, r: RenglonCartera): string | number | null => {
    const f = r.fila;
    switch (col.clave) {
      case "nombre": return r.nombre;
      case "programa": return r.programa;
      case "detalle": return r.item?.detalle ?? "";
      case "cuando": return r.item?.cuando ?? "";
      case "followUp": return f?.followUp ?? "";
      case "etapa": return ETAPAS_DEL_ALUMNO.find((x) => x.id === f?.etapa)?.label ?? "";
      case "estado": return f?.estadoAlumno ?? "";
      case "inicio": return f?.inicio || null;
      case "egreso": return f?.egreso || null;
      case "ultimoContacto": return f?.ultimoContacto || null;
      case "proximo": return f?.proximo || null;
      case "reporte": return f?.reporte ?? "";
      case "vigencia": return f ? `${f.vigencia.texto}${f.vigencia.hasta ? ` (${f.vigencia.hasta})` : ""}` : "";
      case "compras": return f ? f.compras : null;
      case "telefono": return f?.telefono || r.item?.telefono || "";
      case "email": return f?.email || r.item?.email || "";
    }
  };

  const paraHoy = panel.secciones.filter((s) => s.total > 0);
  /* Lo que suman las listas de hoy (una persona puede estar en dos: es lo que hay que hacer, no cuántas personas). */
  const pendientesHoy = paraHoy.reduce((a, s) => a + s.total, 0);
  const urgentesHoy = paraHoy.reduce((a, s) => a + s.rojos, 0);
  const primerNombre = miembro.nombre.split(" ")[0];
  const num = panel.numeros;
  const pct = (si: number, de: number) => (de ? `${Math.round((si / de) * 100)} %` : "—");
  const cvs = panel.cvs;

  return (
    <div className="ps">
      <header className="mp-cabecera">
        <div className="mp-cabecera__texto">
          <h1 className="mp-saludo">{viendoOtro ? `Panel de ${miembro.nombre}` : `${saludoDe(ahora)}, ${primerNombre}`}</h1>
          <p className="mp-resumen">
            {plural(panel.activos, "alumno en servicio", "alumnos en servicio")}
            {panel.reservas > 0 && <> · {plural(panel.reservas, "reserva", "reservas")} aparte</>}
            {pendientesHoy > 0 ? <> · {plural(pendientesHoy, "pendiente", "pendientes")} hoy{urgentesHoy > 0 && <>, <span className="ps-rojo">{plural(urgentesHoy, "urgente", "urgentes")}</span></>}</> : " · todo al día"}
          </p>
        </div>
      </header>

      {/* La clase de entrevistas de los martes (Lili, 23/10) y las consultas de los jueves (24/10). */}
      <div className="ps-clases">
        <TarjetaSimulacro />
        <TarjetaConsultas />
      </div>

      <div className="ps-cols">
        <section className="mp-card ps-card" aria-label="Para hoy">
          <h2 className="ps-tit">Para hoy</h2>
          {paraHoy.length === 0 ? (
            <div className="ps-aldia"><span className="ps-ico" style={{ "--tono": "var(--success)" } as React.CSSProperties}><Check size={16} /></span>
              <div><b>Todo al día.</b><span>Nadie para contactar, renovar ni firmar. Hoy toca acompañar.</span></div></div>
          ) : (
            <div className="ps-tareas">
              {paraHoy.map((s) => {
                const t = TAREA[s.id];
                const activa = lista?.id === s.id;
                return (
                  <React.Fragment key={s.id}>
                  <button
                    type="button" className={`ps-tarea${activa ? " ps-tarea--on" : ""}`} aria-pressed={activa} title={s.regla}
                    onClick={() => { cambiar({ lista: activa ? null : s.id, etapa: null, fu: null, prog: null, vig: null, ren: null }, TABLA_LIMPIA); if (!activa) irACartera(); }}
                  >
                    <span className="ps-ico" style={{ "--tono": t.tono } as React.CSSProperties}>{t.icono}</span>
                    <span className="ps-tarea__txt">
                      <span className="ps-tarea__tit truncate">{s.titulo}</span>
                      <span className="ps-tarea__pide truncate">{t.pide}</span>
                    </span>
                    {s.rojos > 0 && <span className="ps-tarea__urg t-num">{s.rojos === s.total ? "Todos urgentes" : `${s.rojos} ${s.rojos === 1 ? "urgente" : "urgentes"}`}</span>}
                    <b className="ps-tarea__n t-num">{s.total}</b>
                    <ChevronRight size={16} className="ps-tarea__ir" aria-hidden />
                  </button>
                  {s.porPrograma && s.porPrograma.length > 0 && (
                    <div className="ps-tarea__progs" role="group" aria-label={`${s.titulo}, por programa`}>
                      <span className="ps-tarea__rot" aria-hidden>Por programa</span>
                      {s.porPrograma.map((x) => {
                        const on = activa && prog === x.programa;
                        return (
                          <button key={x.programa} type="button" className="ps-rs__chip ps-tes__chip" aria-pressed={on}
                            title={`${x.programa}: ${x.n} ${x.n === 1 ? "alumno" : "alumnos"}${x.rojos ? `, ${x.rojos} ya terminó el contrato` : ""}. Tocá para ver sólo esos.`}
                            onClick={() => { cambiar({ lista: s.id, etapa: null, fu: null, prog: on ? null : x.programa }, TABLA_LIMPIA); if (!on) irACartera(); }}>
                            {x.programa} <b>{x.n}</b>{x.rojos > 0 && <span className="ps-tarea__venc">{x.rojos} {x.rojos === 1 ? "vencido" : "vencidos"}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {s.porVigencia && s.porVigencia.length > 0 && (
                    <div className="ps-tarea__progs" role="group" aria-label={`${s.titulo}: los vencidos, por estado del contrato`}>
                      <span className="ps-tarea__rot" aria-hidden>Vencidos</span>
                      {s.porVigencia.map((x) => {
                        const on = activa && vig === x.id;
                        return (
                          <button key={x.id} type="button" className={`ps-rs__chip ps-tes__chip ps-vig ps-vig--${x.id}`} aria-pressed={on}
                            title={`${x.texto}: ${x.n} ${x.n === 1 ? "alumno" : "alumnos"} con el contrato vencido. Tocá para ver sólo esos.`}
                            onClick={() => { cambiar({ lista: s.id, etapa: null, fu: null, vig: on ? null : x.id }, TABLA_LIMPIA); if (!on) irACartera(); }}>
                            <span className="ps-vig__punto" aria-hidden />{x.id === "vencido" ? "Sin definir" : x.texto} <b>{x.n}</b>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </section>

        <section className="mp-card ps-card" aria-label="Tus números">
          <h2 className="ps-tit">{viendoOtro ? "Sus números" : "Tus números"}</h2>
          <button type="button" className="ps-nums__base" onClick={() => { cambiar({ lista: null, etapa: null, fu: null, base: null }); irACartera(); }}>
            <span className="fz-semana__valor">{num.enServicio}</span>
            <span className="fz-hero__sub" title="Los activos: el mismo número que Alumnos → Activos y la solapa Wisboo. Sin las reservas, que todavía no arrancaron.">en servicio de {panel.cartera.length} alumnos{panel.reservas > 0 ? ` · ${panel.reservas} reservas aparte` : ""}</span>
          </button>
          <div className="ps-nums__avances">
            <Avance tono="brand" hecho={num.contactados30.si} total={num.contactados30.de} izquierda="Contactados en 30 días" derecha={pct(num.contactados30.si, num.contactados30.de)} />
            <Avance tono="brand" hecho={num.reportando.si} total={num.reportando.de} izquierda="Mandan el reporte" derecha={pct(num.reportando.si, num.reportando.de)} />
          </div>
          <div className="ps-nums__chicos">
            <Link href="/alumnos?seccion=testimonios" className="ps-nums__chico"
              title={`Uno por cada testimonio cargado: consiguieron el trabajo (${num.casosDeExito} testimonios de ${num.casosDeExitoAlumnos} alumnos). Tocá para verlos.`}>
              <b className="t-num">{num.casosDeExito}</b>Casos de éxito
            </Link>
            <Link href="/alumnos?seccion=testimonios" className="ps-nums__chico" title="Testimonios con el video cargado"><b className="t-num">{num.testimoniosConVideo}</b>Testimonios</Link>
            <button type="button" className="ps-nums__chico" aria-pressed={soloRenovaron}
              title={`Alumnos con más de una compra de un programa: renovaron o hicieron un upgrade${num.renovacionesMes ? ` (${num.renovacionesMes} este mes)` : ""}. Tocá para verlos.`}
              onClick={() => { cambiar({ lista: null, etapa: null, fu: null, contacto: null, base: "todos", ren: soloRenovaron ? null : "1" }, lista ? TABLA_LIMPIA : PRIMERA_HOJA); if (!soloRenovaron) irACartera(); }}>
              <b className="t-num">{num.renovaron}</b>Renovaron
            </button>
          </div>
        </section>
      </div>

      {/* Lo que agendó en el mes, para la liquidación (Lili, 26/10). */}
      <ResellsDelMes hoy={hoy} viendoOtro={viendoOtro} />

      {/* Todos los testimonios, grabados o no (Lili, 10/11). */}
      <TestimoniosDelPanel hoy={hoy} puedeRecordar={puedeEscribir} />

      <section className="mp-card ps-cartera" id="ps-cartera" aria-label="Cartera">
        <div className="ps-cartera__head">
          <h2 className="ps-tit">Cartera <InfoMetrica titulo="Cartera" ayuda="Cada alumno en su etapa del recorrido (sale de su Follow Up). Tocá una etapa para filtrar y un alumno para abrir su ficha." /></h2>
        </div>

        <div className="ps-etapas">
          <PartesDeUnTotal
            etiqueta="Alumnos por etapa" activo={!lista ? etapa : undefined}
            partes={ETAPAS_DEL_ALUMNO.filter((x) => porEtapa[x.id] > 0 || (!lista && etapa === x.id)).map((x) => ({
              id: x.id, nombre: x.label, valor: porEtapa[x.id], texto: String(porEtapa[x.id]), ayuda: x.ayuda,
              tono: x.riesgo ? "alerta" as const : x.id === "exito" ? "bien" as const : x.id === "outboarding" || x.id === "sin" ? "apagado" as const : undefined,
            }))}
            onElegir={(id) => cambiar({ etapa: !lista && etapa === id ? null : id, lista: null, fu: null }, lista ? TABLA_LIMPIA : PRIMERA_HOJA)}
          />
        </div>

        <div className="ps-fijados" aria-label="Follow Ups fijados">
          <span className="ps-fijados__rot"><Pin size={13} aria-hidden />Fijados</span>
          {fijados.map((fu) => {
            const on = Boolean(fijado && mismoFollowUp(fijado, fu));
            const cuenta = panel.cartera.filter((f) => mismoFollowUp(f.followUp, fu)).length;
            return (
              <span key={fu} className={`ps-fijado${on ? " ps-fijado--on" : ""}`}>
                <button type="button" aria-pressed={on} title={`Los alumnos con el Follow Up «${fu}»`}
                  onClick={() => { cambiar({ fu: on ? null : fu, lista: null, etapa: null, contacto: null, ren: null }, lista ? TABLA_LIMPIA : PRIMERA_HOJA); if (!on) irACartera(); }}>
                  <b className={cuenta === 0 ? "ps-fijado__cero" : undefined}>{cuenta}</b>{fu}
                </button>
                <button type="button" className="ps-fijado__sacar" aria-label={`Desfijar «${fu}»`} title="Desfijar" onClick={() => desfijar(fu)}><X size={12} /></button>
              </span>
            );
          })}
          {(["hoy", "ayer"] as const).map((cual) => {
            const on = v.contacto === cual && Boolean(contactadoEl);
            const cuenta = contactadosEl(cual === "hoy" ? hoy : ayer);
            return (
              <span key={cual} className={`ps-fijado ps-fijado--contacto${on ? " ps-fijado--on" : ""}`}>
                <button type="button" aria-pressed={on} title={`Los alumnos que marcaste «Lo contacté» ${cual}: para cargar cómo fue cada charla y su Follow Up`}
                  onClick={() => { cambiar({ contacto: on ? null : cual, fu: null, lista: null, etapa: null, ren: null }, lista ? TABLA_LIMPIA : PRIMERA_HOJA); if (!on) irACartera(); }}>
                  <CalendarCheck size={12} aria-hidden /><b className={cuenta === 0 ? "ps-fijado__cero" : undefined}>{cuenta}</b>{cual === "hoy" ? "Contactados hoy" : "Ayer"}
                </button>
              </span>
            );
          })}
          {/* Cualquier otro día, con el calendario (Liliana, 11/12: «cuántos alumnos contacté en cualquier día»). */}
          <span className={`ps-fijado ps-fijado--contacto ps-fijado--dia${diaElegido && contactadoEl ? " ps-fijado--on" : ""}`}>
            {diaElegido && (
              <span className="ps-fijado__cuenta" aria-live="polite">
                <CalendarCheck size={12} aria-hidden /><b className={contactadosEl(diaElegido) === 0 ? "ps-fijado__cero" : undefined}>{contactadosEl(diaElegido)}</b>Contactados el
              </span>
            )}
            <CampoFecha className="ps-dia" value={diaElegido ?? ""} max={hoy} required={false} placeholder="Otro día"
              aria-label="Ver los contactados de un día" onChange={(ev) => elegirDia(String(ev.target.value || ""))} />
            {diaElegido && (
              <button type="button" className="ps-fijado__sacar" aria-label="Quitar el día" title="Quitar el día" onClick={() => elegirDia("")}><X size={12} /></button>
            )}
          </span>
          {opcionesFollowUp.length > 0 && (
            <select className="ps-fijar" value="" aria-label="Fijar otro Follow Up" onChange={(ev) => fijar(ev.target.value)}>
              <option value="">+ Fijar un Follow Up</option>
              {opcionesFollowUp.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          )}
        </div>

        {lista && <p className="ps-regla">{lista.regla}</p>}

        <TablaCs
          key={lista ? "lista" : "cartera"}
          motor={MOTOR_CARTERA} pantalla={lista ? "panel-servicio-lista" : "panel-servicio-cartera"} filas={renglones} coincide={coincideCartera}
          visiblesPorDefecto={lista ? VISIBLES_LISTA : VISIBLES_CARTERA} ordenPorDefecto={lista ? ORDEN_LISTA : ORDEN_CARTERA}
          fija="nombre" ordenValores={ORDEN_ETAPAS_CARTERA} celda={celda}
          singular="alumno" plural="alumnos" placeholder="Buscar alumno, mail o teléfono"
          atajos={(
            <>
              <div className="segmento" role="tablist" aria-label="Qué alumnos">
                <button type="button" role="tab" aria-selected={!todos} onClick={() => cambiar({ base: null }, PRIMERA_HOJA)}>En servicio <span className="ps-seg-n">{panel.activos}</span></button>
                <button type="button" role="tab" aria-selected={todos} onClick={() => cambiar({ base: "todos" }, PRIMERA_HOJA)}>Todos <span className="ps-seg-n">{panel.cartera.length}</span></button>
              </div>
              {(lista || etapa || fijado || soloRenovaron) && (
                <span className="ps-filtro">
                  {lista ? `${lista.titulo}${prog ? ` · ${prog}` : ""}${vig ? ` · ${lista.porVigencia?.find((x) => x.id === vig)?.texto}` : ""}` : etapa ? ETAPAS_DEL_ALUMNO.find((x) => x.id === etapa)?.label : fijado ? `Follow Up: ${fijado}` : "Renovaron"}
                  <button type="button" aria-label="Quitar el filtro" onClick={() => cambiar({ lista: null, etapa: null, fu: null, prog: null, vig: null, ren: null }, lista ? TABLA_LIMPIA : PRIMERA_HOJA)}><X size={13} /></button>
                </span>
              )}
            </>
          )}
          excel={{ nombre: lista ? `${lista.titulo}${prog ? ` - ${prog}` : ""}` : soloRenovaron ? "Renovaron" : "Cartera", hoy, valor: valorExcel }}
          vacio={lista
            ? { titulo: "Nadie en esta lista", texto: lista.vacio }
            : { titulo: etapa ? "Nadie en esta etapa" : "No hay alumnos", texto: todos ? "Probá con otra etapa." : "Probá con «Todos»: hay alumnos que ya no están en servicio.",
              accion: !todos ? <button type="button" className="ps-accion" onClick={() => cambiar({ base: "todos" }, PRIMERA_HOJA)}>Ver todos</button> : undefined }}
          onFila={abrir} etiquetaFila={(r) => (r.alumnoId ? `Abrir la ficha de ${r.nombre}` : `${r.nombre} no es un alumno de la app`)}
          filaAcciones={(lista?.id === "contactar" || lista?.id === "nuevos" || lista?.id === "semanal") && puedeEscribir ? (r) => (r.alumnoId ? (
            <button type="button" className="ps-accion" onClick={(ev) => { ev.stopPropagation(); contacte(r.alumnoId as string); }} title={lista?.id === "nuevos" ? "Le di la bienvenida hoy: queda marcado el primer contacto" : lista?.id === "semanal" ? "Hice el contacto semanal hoy" : "Lo contacté hoy: el próximo toca según su cadencia"}>
              <Check size={14} aria-hidden />Lo contacté
            </button>
          ) : null) : undefined}
        />
      </section>

      <div className="ps-pie">
        <Link href="/alumnos?seccion=cvs" className="ps-dato" title={cvs.porEstado.map((x) => `${x.estado}: ${x.n}`).join(" · ") || "No hay revisiones en curso"}>
          <b>{cvs.enCurso}</b> CV y LinkedIn en curso (Aldana)
        </Link>
        {panel.enOutboarding > 0 && (
          <button type="button" className="ps-dato" onClick={() => { cambiar({ lista: null, etapa: "outboarding", base: "todos", fu: null }); irACartera(); }}
            title="Su Follow Up dice Outboarding, o su venta se canceló o se reembolsó: cuentan como bajas en toda la app y no entran a «Para hoy».">
            <b>{panel.enOutboarding}</b> ya cerraron el programa: cuentan como bajas
          </button>
        )}
        {panel.desactualizados > 0 && (
          <span className="ps-dato" title="Pagaron sólo la reserva hace más de tres meses y nunca completaron: no cuentan como activos ni entran a «Para hoy». Decidí si siguen (Follow Up) o se dan de baja.">
            <b>{panel.desactualizados}</b> {panel.desactualizados === 1 ? "reserva vieja" : "reservas viejas"}: más de tres meses sin completar el pago
          </span>
        )}
        {repetidos.length > 0 && (
          <button type="button" className="ps-dato" aria-expanded={verRepetidos} onClick={() => setVerRepetidos((x) => !x)}
            title="La misma persona cargada dos veces (una con cada mail, o la venta con otro nombre): se ve la mitad de su historia en cada ficha.">
            <b>{repetidos.length}</b> {repetidos.length === 1 ? "alumno con dos fichas" : "alumnos con dos fichas"} (mismo teléfono o mail)
          </button>
        )}
        {sinAlumno.lista.length > 0 && (
          <Link className="ps-dato" href="/reportes?seccion=sin-alumno"
            title="Completaron el reporte semanal sin código con un mail que no es de ningún alumno: atalos o crealos.">
            <b>{sinAlumno.lista.length}</b> {sinAlumno.lista.length === 1 ? "reporte semanal sin alumno" : "reportes semanales sin alumno"}
          </Link>
        )}
        <span className="ps-dato ps-fecha">Datos al {formatoDia(hoy, hoy)}</span>
      </div>

      {verRepetidos && repetidos.length > 0 && (
        <section className="mp-card ps-card" aria-label="Alumnos con dos fichas">
          <h2 className="ps-tit">Alumnos con dos fichas</h2>
          <p className="ps-ayuda">Tienen el mismo teléfono (o el mismo mail) en dos fichas. Abrí la ficha: arriba podés unirlas o marcar que no son la misma persona.</p>
          <div className="ps-tareas">
            {repetidos.map((r) => (
              <button key={r.id} type="button" className="ps-tarea" onClick={() => abrirFicha(r.abrir, "servicio")}>
                <span className="ps-tarea__txt">
                  <span className="ps-tarea__tit">{r.titulo} <span className="ps-tarea__pide">· {r.pide}</span></span>
                  <span className="ps-tarea__sub">{r.sub}</span>
                </span>
                <ChevronRight size={16} className="ps-tarea__ir" aria-hidden />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
