"use client";

import { useAltoTabla } from "@/lib/useAltoTabla";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowRightLeft, ArrowUp, ClipboardCheck, Download, ExternalLink, FileSpreadsheet, Pencil, Search, Star, X } from "lucide-react";
import { Button, Card, Chip, Empty, Input, Tabs } from "@/components/ui/ui";
import { DataTable, type Columna } from "@/components/ui/DataTable";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { ConfigColumnas, useColumnas, type DefColumna } from "@/components/ui/ColumnasConfig";
import { CopiarLink } from "@/components/ui/Filtros";
import { VistasGuardadas } from "@/components/ui/VistasGuardadas";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { useToast } from "@/components/ui/Toast";
import { Correo, Telefono } from "@/components/ui/Telefono";
import { AsistenteVenta } from "@/components/ventas/AsistenteVenta";
import { PastillaEstado, useCambiarEstado } from "@/components/estados/EstadoLlamada";
import { acciones, useEstado, type CambiosLlamada } from "@/lib/store";
import { personasQueCoinciden } from "@/lib/buscar-persona";
import { inicioDeLaHistoria } from "@/lib/inicio-historia";
import { useAcceso } from "@/lib/acceso";
import { laBaseLeRecortaLlamadas, nivelEn, paseDeLlamadas, puedeEditar, puedeLeer } from "@/lib/permisos";
import { useUsuarioActual } from "@/lib/usuario";
import { closersConLlamadas, esDelCloser, objecionesDe } from "@/lib/eod";
import { destinosDePase } from "@/lib/pasar-llamadas";
import { sePuedePasar, usePasarLlamadas, useTomarLlamada } from "@/components/closers/usePasarLlamadas";
import { PasarLlamadas } from "@/components/closers/PasarLlamadas";
import { AvisoMisLlamadas } from "@/components/closers/MisLlamadas";
import { CAMPOS_DE_OPCIONES, miembroDeCloser, opcionesDe as opcionesDelCrm } from "@/lib/crm";
import { COLOR_AVISO, POR_VENIR, SIN_CARGAR } from "@/lib/estados";
import { leadDeSesion } from "@/lib/etapas-auto";
import { aLista } from "@/lib/compartirLink";
import { PARAM_VISTA } from "@/lib/vistas-guardadas";
import type { CampoOpcionesCrm, ColorCrm, OpcionCrm } from "@/lib/types";
import { money, num } from "@/lib/format";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { esLlamadaDeVenta } from "@/lib/llamadas-de-venta";
import { bajarCSV, crmDeDescarga, filasDeDescargaDelCrm, tablaDeDescarga } from "@/lib/agendas-descarga";
import { bajarExcel, excelCobros, filasExcelCobros } from "@/lib/excelCobros";
import { paginaDeURL, useBusquedaURL, useEscribirURL, useParamsURL } from "@/lib/useParamsURL";
import { useRangoURL } from "@/lib/useRango";
import {
  CAMPO_DE_OPCIONES, COLOR_SIN_RECONTACTAR, COLUMNA, COLUMNAS, COLUMNAS_DE_ANTES, COLUMNAS_DE_COBROS, COLUMNAS_SUMADAS, COLOR_COBROS, EDITOR, escrituraDe, filasTabla, filtroAURL, filtrosDeURL, buscarLlamadas,
  hayFiltro, MAX_ORDENES, opcionesDeColumna, ORDEN_CHEQUEO, ORDEN_COMPROBANTE, ORDEN_CONCILIADO, ORDEN_POR_DEFECTO, ordenarFilas, pagosDeLlamadas, totalCobrado, ordenesAURL, ordenesDeURL, PAISES, pasaFiltros, POR_QUE_NO,
  campoDeColumna, clavesPropias, esColumnaPropia, followUpVisible, opcionesDeCampoPropio, registrarCamposPropios, SIN_RECONTACTAR, textoDeCampoPropio, textoDeFiltro, VACIAS, valorEditable, VISIBLES_POR_DEFECTO,
  type ClaveColumna, type FilaTabla, type FiltroColumna as Filtro, type OrdenColumna,
} from "@/lib/crm-tabla";
import { textoDeDia, tituloPerfil, type CampoPerfil } from "@/lib/perfil";
import { CeldaEditable } from "./CeldaEditable";
import { CeldaCobros } from "./CeldaCobros";
import { FiltroColumna, textoFecha } from "./FiltroColumna";
import { ResumenCrm } from "./ResumenCrm";
import { Eod } from "./Eod";
import { CeldaQc } from "@/components/qc/CeldaQc";
import { PanelQc } from "@/components/qc/PanelQc";
import { useQc } from "@/lib/qc/cliente";

/* ==================================================================
   El CRM: una tabla, fácil como un Excel.

   Una fila por llamada, con todo lo que se sabe de la persona, que se
   llena sola (y con lo que el closer carga en su cierre del día, el EOD).

   Todo lo de una columna está en su título: ordenar por ella (y por más
   de una), tildar los valores que se quieren ver, o filtrar por un texto
   o entre dos fechas. No hay un apartado de filtros donde buscar la
   columna en una lista y armarle condiciones. El período, la búsqueda,
   los filtros, el orden y las columnas van en el link, y se guardan como
   una vista con nombre, sólo para uno o para todo el equipo
   (components/ui/VistasGuardadas).

   Los estados son los dos del Airtable, los mismos en toda la app
   (lib/estados.ts). «Informe» muestra, con los mismos filtros, cuánto se
   cierra y por qué no.

   Y se corrige ahí mismo: un clic en la celda la abre, Enter guarda y el
   aviso trae «Deshacer». Lo que es de la llamada cambia esa llamada; lo
   que es de la persona, todas sus llamadas. Lo que sale solo (la fecha,
   la vía, el ad, si califica, la venta) no se edita y lo dice al pasar
   el mouse. El nombre abre la ficha. Qué guarda cada celda está en
   lib/crm-tabla (escrituraDe).
   ================================================================== */

/* Se arma con las columnas de hoy: las propias (Ajustes → Campos propios → Sesiones) se suman y se sacan solas. */
const defsDe = (): DefColumna[] => COLUMNAS.map((c) => ({ clave: c.clave, titulo: c.titulo, grupo: c.grupo, fija: c.clave === "nombre" }));
/* Quien no puede leer los cobros (un setter) no ve las dos columnas que salen de ellos:
   sin los cobros dirían «sin venta» en todas las filas y confundirían. */
const esDeCobros = (k: string) => COLUMNAS_DE_COBROS.includes(k as ClaveColumna);
const HORA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hour12: false });

/* Lo que es de la persona (se guarda en su contacto) y lo que es de la llamada. */
const DE_LA_PERSONA = new Set<ClaveColumna>(["nombre", "email", "telefono", "pais", "edad", "nacimiento", "tecnologias", "ingles", "experiencia", "formacion", "ingreso", "inversion"]);
/* Las que se eligen de una lista y se pueden dejar vacías. */
/* Dónde se anota qué campos propios ya se sumaron a la vista de este navegador. */
const CLAVE_PROPIAS = "apicanta:columnas:crm:propias";
const VACIABLES = new Set<ClaveColumna>(["estadoPreCall", "estadoLlamada", "preCall", "followUp", "objecion", "oferta"]);
const PERFIL: Partial<Record<ClaveColumna, CampoPerfil>> = {
  edad: "edad", nacimiento: "nacimiento", tecnologias: "tecnologias", ingles: "ingles", experiencia: "experiencia", formacion: "formacion", ingreso: "ingreso", inversion: "inversion",
};
const opciones = (xs: string[], color: (x: string) => ColorCrm = () => "gris1"): OpcionCrm[] => xs.map((nombre) => ({ nombre, color: color(nombre) }));

/* `misLlamadas`: «Mis llamadas», la cuenta del closer. Es esta misma tabla, de
   hoy, con arriba cuántas llamadas hay hoy y cuántas faltan cargar; «Cerrar
   el día» va en ese aviso (entrada propia) y no en la barra. */
export function CrmTabla({ misLlamadas = false }: { misLlamadas?: boolean } = {}) {
  const e = useEstado();
  /* Antes que nada: las columnas propias al día (todo lo de abajo las busca en COLUMNA). `propias` cambia cuando cambian. */
  const propias = registrarCamposPropios(e.campos);
  /* El QC se trae aparte (lib/qc/cliente): al llegar, la columna QC se vuelve a pintar, filtrar y ordenar. */
  const qc = useQc();
  const params = useSearchParams();
  const escribir = useEscribirURL();
  const abrirFicha = useAbrirFicha();
  const [q, setQ] = useBusquedaURL("q", ["pag"]);
  const [vista, setVista] = useParamsURL({ seccion: "tabla", pag: "1" });
  const [eod, setEod] = useState(false);
  const toast = useToast();
  const cambiarEstado = useCambiarEstado();
  const pasarLlamadas = usePasarLlamadas();
  /* La celda que se está corrigiendo, y la llamada a la que se le carga la venta. */
  const [editando, setEditando] = useState<{ id: string; clave: ClaveColumna } | null>(null);
  const [ventaPara, setVentaPara] = useState<string | null>(null);
  /* Pasar a otro closer las llamadas que se ven (con el closer y el período filtrados, las de uno). */
  const [pasando, setPasando] = useState(false);
  const [bajando, setBajando] = useState(false);
  /* Cada tipo de cuenta corrige lo que edita (y la base lo traba igual). */
  const { acceso } = useAcceso();
  const puedeLlamadas = puedeEditar(acceso, "sesiones");
  const veCobros = puedeLeer(acceso, "pagos");
  /* La pastilla abre la venta en la ficha: sólo si esta cuenta tiene esa solapa (ventas, clientes o finanzas). */
  const abreVentas = nivelEn(acceso, "ventas") >= 1 || nivelEn(acceso, "clientes") >= 1 || nivelEn(acceso, "finanzas") >= 1;
  const puedePersonas = puedeEditar(acceso, "contactos");
  /* Cambiar el closer de una llamada es pasarla a otro: lo hace quien dirige las
     ventas (un dueño, el director). El closer no reparte, pero la que atendió él y
     figura a nombre de otro la pone a su nombre: en esa celda su única opción es él (lib/permisos.ts → paseDeLlamadas). */
  const puedePasar = paseDeLlamadas(acceso) === "pasar";
  const tomar = useTomarLlamada();

  /* El período, por el día de la llamada. De entrada, este mes (hoy, en «Mis llamadas»). */
  const hoy = diaDeNegocio(new Date().toISOString());
  const limites = useMemo(() => {
    const dias = e.sesiones.map((s) => diaDeNegocio(s.inicia)).filter(Boolean).sort();
    const ultimo = dias[dias.length - 1];
    /* «Máximo» arranca donde arranca la historia (las ventas y los leads de 2025), no en la primera llamada cargada. */
    return { min: inicioDeLaHistoria(e) ?? dias[0] ?? null, max: ultimo && ultimo > hoy ? ultimo : hoy };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.sesiones, e.ventas, e.leads, e.contactos, hoy]);
  const alto = useAltoTabla();
  const [rango, setRango] = useRangoURL(misLlamadas ? "hoy" : "mes", { futuro: true, limites });

  /* `ahora` al minuto: la fila que pasa de "Por venir" a "Sin cargar". */
  const ahora = Math.floor(Date.now() / 60000) * 60000;
  const yo = useUsuarioActual();
  /* El closer que ve los leads de todos recibe las llamadas de todos: en «Mis llamadas» quedan las suyas (a un closer común la base ya se
     las recorta). En el CRM ve todas, con «Mis llamadas» a un clic. */
  const soloSusLlamadas = misLlamadas && Boolean(acceso?.soloLoSuyo) && !laBaseLeRecortaLlamadas(acceso) ? yo.miembro?.nombre ?? null : null;
  /* Las llamadas de resell tienen su propio grupo (CrmConResells): acá sólo las de venta. */
  const deTodos = useMemo(() => filasTabla(e, ahora).filter((f) => esLlamadaDeVenta(f.sesion)), [e, ahora]);
  const todas = useMemo(
    () => (soloSusLlamadas ? deTodos.filter((f) => esDelCloser(f.sesion, soloSusLlamadas, e.equipo)) : deTodos),
    [deTodos, soloSusLlamadas, e.equipo],
  );
  /* Buscar a alguien es mirar TODO el historial (Mariano, 26/10: el período quedaba recordado del día anterior y, para encontrar a
     una persona, tenía que acordarse de qué día era su llamada): con algo escrito en el buscador, el período no recorta.
     Y aunque el nombre no esté escrito igual (30/11: «solomon» por Salomon). */
  const buscando = q.trim().length > 0;
  const { filas: enPeriodo, parecidos } = useMemo(() => buscarLlamadas(todas, rango, q), [todas, rango, q]);
  const textoParams = params.toString();
  const filtros = useMemo(() => {
    const f = filtrosDeURL(new URLSearchParams(textoParams));
    /* Un link o una vista con un filtro de las columnas de cobros, para quien no las tiene, no recorta nada. */
    if (!veCobros) for (const k of COLUMNAS_DE_COBROS) delete f[k];
    return f;
  }, [textoParams, veCobros, propias]);
  /* «Sin cargar»: las que ya pasaron y nadie cargó cómo terminaron (también
     las que sólo tienen el estado que pone la app, como «2da Agenda»). */
  const soloSinCargar = params.get("pendientes") === "1";
  const base = useMemo(() => (soloSinCargar ? enPeriodo.filter((f) => f.sinCargar) : enPeriodo), [enPeriodo, soloSinCargar]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- qc.porSesion: la columna QC filtra con lo que trajo
  const filtradas = useMemo(() => base.filter((f) => pasaFiltros(f, filtros)), [base, filtros, qc.porSesion]);

  /* Las opciones de los estados, las del Airtable: las mismas que en la grilla. */
  const estados = useMemo(() => Object.fromEntries(
    CAMPOS_DE_OPCIONES.map((c) => [c, opcionesDelCrm(e.ajustes, c)]),
  ) as Record<CampoOpcionesCrm, OpcionCrm[]>, [e.ajustes]);
  /* Sus valores van en el orden del Airtable, no alfabético. */
  const ordenValores = useMemo<Partial<Record<ClaveColumna, string[]>>>(() => ({
    estadoLlamada: [...estados.estadoLlamada.map((o) => o.nombre), SIN_CARGAR, POR_VENIR],
    estadoPreCall: estados.estadoPreCall.map((o) => o.nombre),
    preCall: estados.preCall.map((o) => o.nombre),
    /* A quién falta recontactar, primero. */
    followUp: [SIN_RECONTACTAR, ...estados.followUp.map((o) => o.nombre)],
    comprobante: ORDEN_COMPROBANTE,
    conciliado: ORDEN_CONCILIADO,
    chequeo: ORDEN_CHEQUEO,
  }), [estados]);
  const colorDe = useMemo<Partial<Record<ClaveColumna, Map<string, ColorCrm>>>>(() => ({
    estadoLlamada: new Map<string, ColorCrm>([...Object.entries(COLOR_AVISO), ...estados.estadoLlamada.map((o) => [o.nombre, o.color] as const)]),
    estadoPreCall: new Map(estados.estadoPreCall.map((o) => [o.nombre, o.color] as const)),
    preCall: new Map(estados.preCall.map((o) => [o.nombre, o.color] as const)),
    followUp: new Map<string, ColorCrm>([[SIN_RECONTACTAR, COLOR_SIN_RECONTACTAR], ...estados.followUp.map((o) => [o.nombre, o.color] as const)]),
    comprobante: new Map(Object.entries(COLOR_COBROS)),
    conciliado: new Map(Object.entries(COLOR_COBROS)),
    chequeo: new Map(Object.entries(COLOR_COBROS)),
    cobrado: new Map(Object.entries(COLOR_COBROS)),
  }), [estados]);

  /* El orden: por una columna o por varias, desde el título de cada una. */
  const ordenes = useMemo(() => {
    const o = ordenesDeURL(params.get("orden"));
    if (veCobros) return o;
    const sin = o.filter((x) => !COLUMNAS_DE_COBROS.includes(x.clave));
    return sin.length ? sin : ORDEN_POR_DEFECTO;
  }, [params, veCobros, propias]);
  const filas = useMemo(
    /* A igual valor, la llamada más nueva primero. */
    () => ordenarFilas(filtradas, ordenes.some((o) => o.clave === "llamada") ? ordenes : [...ordenes, ...ORDEN_POR_DEFECTO], ordenValores),
    [filtradas, ordenes, ordenValores],
  );
  const ordenar = useCallback((os: OrdenColumna[]) => escribir({ orden: ordenesAURL(os), pag: null }), [escribir]);
  const ordenDeSiempre = ordenesAURL(ordenes) === null;

  /* Siempre con la lista completa: el acceso llega después del primer dibujo, y si el hook arrancara sin las
     dos columnas, quien sí las ve no las tendría de entrada. Quien no puede leer los cobros no las ve. */
  const defs = useMemo(defsDe, [propias]);
  const defsSinCobros = useMemo(() => defs.filter((d) => !COLUMNAS_DE_COBROS.includes(d.clave as ClaveColumna)), [defs]);
  const cols = useColumnas("crm", defs, VISIBLES_POR_DEFECTO, COLUMNAS_DE_ANTES, COLUMNAS_SUMADAS);
  /* Un campo propio nuevo aparece solo, una vez, en la vista de cada persona (si no lo quiere, lo saca y no vuelve). */
  const { fijar: fijarColumnas } = cols;
  const columnasDelLink = params.has("cols-crm");
  useEffect(() => {
    const claves = clavesPropias();
    /* Con las columnas de un link copiado no se toca nada: la vista no es de esta persona. */
    if (!claves.length || columnasDelLink) return;
    try {
      const vistas: string[] = JSON.parse(localStorage.getItem(CLAVE_PROPIAS) ?? "[]");
      const nuevas = claves.filter((k) => !vistas.includes(k));
      if (!nuevas.length) return;
      /* La lista guardada se lee de acá y no de `cols`: el hook la trae recién después del primer dibujo. */
      const guardada = JSON.parse(localStorage.getItem("apicanta:columnas:crm") ?? "null") as string[] | null;
      const base = Array.isArray(guardada) ? guardada : VISIBLES_POR_DEFECTO;
      localStorage.setItem(CLAVE_PROPIAS, JSON.stringify([...vistas, ...nuevas]));
      fijarColumnas([...base.filter((k) => k !== "nombre"), ...nuevas.filter((k) => !base.includes(k))]);
    } catch { /* modo privado: queda en el menú de columnas */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propias, columnasDelLink]);
  const visibles = useMemo(() => (veCobros ? cols.visibles : cols.visibles.filter((k) => !esDeCobros(k))), [veCobros, cols.visibles]);

  const cambiarFiltro = useCallback((clave: ClaveColumna, fc: Filtro | null) => {
    escribir({ ...filtroAURL(clave, fc), pag: null });
  }, [escribir]);
  const conFiltro = (Object.keys(filtros) as ClaveColumna[]).filter((k) => hayFiltro(filtros[k]));
  const hayAlgo = conFiltro.length > 0 || soloSinCargar || Boolean(q);
  /* Una búsqueda sin llamadas no dice que la persona no exista: puede tener una venta o ser alumno. */
  const hallados = useMemo(() => {
    if (!buscando) return [];
    /* Las que ya están en la tabla no se repiten; con filas que coinciden tal cual, tampoco se suman «parecidas». */
    const aLaVista = new Set(enPeriodo.flatMap((f) => [f.sesion.contactoId, f.sesion.leadId, f.personaId].filter((x): x is string => Boolean(x))));
    return personasQueCoinciden(e, q, 6, aLaVista).filter((h) => !h.parecida || enPeriodo.length === 0);
  }, [buscando, enPeriodo, q, e]);
  /* Coinciden con lo que se busca y no se ven: las tapan los filtros puestos («Mis llamadas», un estado), o son de otro closer. */
  const tapadas = buscando ? enPeriodo.length - filas.length : 0;
  const deOtros = useMemo(
    () => (buscando && soloSusLlamadas ? buscarLlamadas(deTodos, rango, q).filas.filter((f) => !enPeriodo.some((x) => x.id === f.id)).length : 0),
    [buscando, soloSusLlamadas, deTodos, rango, q, enPeriodo],
  );
  const limpiar = () => escribir({
    ...Object.assign({}, ...(Object.keys(filtros) as ClaveColumna[]).map((k) => filtroAURL(k, null))),
    pendientes: null, q: null, pag: null, [PARAM_VISTA]: null,
  });

  /* No hay ninguna fila, pero la persona está: lo que se ve es eso y no un «ninguna llamada coincide» (Mariano no vio el botón: 30/11). */
  const sinFilas = filas.length === 0 && buscando && (hallados.length > 0 || tapadas > 0 || deOtros > 0);

  /* Lo mismo que se está buscando, sin ningún filtro: en toda la empresa. */
  const verEnTodaLaEmpresa = () => escribir({
    ...Object.assign({}, ...(Object.keys(filtros) as ClaveColumna[]).map((k) => filtroAURL(k, null))),
    pendientes: null, pag: null, [PARAM_VISTA]: null,
  });

  /* Si quien mira atiende llamadas y ve las de todos, las suyas a un clic
     (el closer que ve sólo lo suyo ya las tiene filtradas por la base). */
  const miNombre = yo.miembro && !laBaseLeRecortaLlamadas(acceso) && closersConLlamadas(e).includes(yo.miembro.nombre) ? yo.miembro.nombre : "";
  const soloMias = Boolean(miNombre) && filtros.closer?.modo === "solo" && filtros.closer.valores.length === 1 && filtros.closer.valores[0] === miNombre;
  const sinCargar = enPeriodo.filter((f) => f.sinCargar).length;

  /* ---------- Corregir en la celda ---------- */
  const opcionesDe = useMemo<Partial<Record<ClaveColumna, OpcionCrm[]>>>(() => {
    return {
      closer: opciones(puedePasar ? destinosDePase(e).map((d) => d.miembro.nombre) : tomar.yo ? [tomar.yo.miembro.nombre] : []),
      ...estados,
      objecion: opciones(objecionesDe(e.ajustes), () => "amarillo1"),
      oferta: [{ nombre: "Sí", color: "verde1" }, { nombre: "No", color: "gris1" }],
      ...Object.fromEntries(clavesPropias().flatMap((k) => {
        const lista = opcionesDeCampoPropio(campoDeColumna(k)!);
        return lista ? [[k, opciones(lista)]] : [];
      })),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e, estados, propias, puedePasar, tomar.yo?.miembro.id]);
  /* Para escribir menos: los valores que ya existen en esa columna. */
  const sugerenciasDe = (clave: ClaveColumna): string[] | undefined => {
    if (clave === "pais") return PAISES;
    if (EDITOR[clave] !== "sugerencias") return undefined;
    return [...new Set(todas.flatMap((f) => COLUMNA[clave].valores(f)))].filter((v) => v !== VACIAS).sort((a, b) => a.localeCompare(b, "es", { numeric: true })).slice(0, 80);
  };

  const guardarCelda = (f: FilaTabla, clave: ClaveColumna, valor: string) => {
    /* Un estado: lo mismo que cambiarlo en la Agenda, la ficha o la grilla. */
    const campo = CAMPO_DE_OPCIONES[clave];
    if (campo) { cambiarEstado(f.sesion, campo, valor.trim(), { conVenta: Boolean(f.venta), alVender: () => setVentaPara(f.id) }); return; }
    const w = escrituraDe(f, clave, valor, { ajustes: e.ajustes, quien: yo.nombre, cuando: new Date().toISOString() });
    if (!w) return;
    /* El closer: se pasa la llamada (queda con quien la atiende y Calendly no la vuelve a pisar). */
    if (w.tipo === "closer") {
      /* El closer que la atendió: sólo a su nombre. */
      if (!puedePasar) { if (tomar.yo && w.closer === tomar.yo.miembro.nombre && tomar.puede(f.sesion)) tomar.tomar(f.sesion); return; }
      const destino = destinosDePase(e).find((d) => d.miembro.nombre === w.closer);
      if (!destino) toast(`${w.closer} no está entre los closers del equipo: cargalo en Equipo para poder pasarle llamadas.`, "err");
      else if (pasarLlamadas([f.sesion], destino) === 0) toast(`${destino.miembro.nombre} ya atiende esta llamada.`, "info");
      return;
    }
    const titulo = COLUMNA[clave].titulo;
    let deshacer: () => void;
    if (w.tipo === "llamada") {
      /* Lo que tenía la llamada en cada campo que cambia: deshacer lo deja como estaba. */
      const antes = Object.fromEntries(Object.keys(w.cambios).map((k) => [k, (f.sesion as unknown as Record<string, unknown>)[k]])) as CambiosLlamada;
      const { etapas } = acciones.editarLlamadas([{ id: w.id, cambios: w.cambios, detalle: w.detalle }]);
      deshacer = () => { acciones.editarLlamadas([{ id: w.id, cambios: antes, detalle: `${f.nombre}: se deshizo el cambio de ${titulo}.` }], etapas); };
    } else if (w.tipo === "persona") {
      const antes = valorEditable(f, clave);
      acciones.corregirPersona(w.id, w.cambios);
      deshacer = () => acciones.corregirPersona(w.id, { [clave]: antes });
    } else {
      const antes = w.campo === "pais" ? f.paisCargado : f.corregido[w.campo] ?? "";
      acciones.corregirPerfil(w.id, w.campo, w.valor, w.detalle);
      deshacer = () => { acciones.corregirPerfil(w.id, w.campo, antes, `${f.nombre}: se deshizo el cambio de ${titulo}.`); };
    }
    const aQuienes = DE_LA_PERSONA.has(clave) && todas.filter((x) => x.personaId === f.personaId).length > 1 ? " (en todas sus llamadas)" : "";
    toast(`${titulo} de ${f.nombre || "la llamada"}: ${(clave === "llamada" ? valor.trim().replace("T", " ") : valor.trim()) || "vacío"}${aQuienes}.`, "ok", { texto: "Deshacer", onClick: deshacer });
  };
  const verFicha = (f: FilaTabla) => abrirFicha(f.sesion.contactoId ?? f.sesion.leadId ?? f.sesion.id, "llamadas");
  /* Los cobros de la venta de la llamada, en la ficha de esa venta. */
  const verCobros = (f: FilaTabla) => abrirFicha(
    f.fila.venta?.id ?? f.sesion.contactoId ?? f.sesion.leadId ?? f.sesion.id, "ventas", f.fila.venta ? { venta: f.fila.venta.id } : undefined,
  );

  /* El pie: lo cobrado de las ventas de las llamadas que se ven, con la columna «Cobrado» a la vista. */
  const conPie = visibles.includes("cobrado");
  const totalCC = useMemo(() => (conPie ? totalCobrado(filas) : 0), [conPie, filas]);
  const conVenta = useMemo(() => (conPie ? filas.filter((f) => f.cobrado !== null).length : 0), [conPie, filas]);

  /* Los cobros de las ventas de las llamadas que se ven, en el Excel de siempre (el de Ventas → Cobros). */
  const pagosExcel = useMemo(() => (veCobros ? pagosDeLlamadas(e, filas) : []), [veCobros, e, filas]);
  async function descargarCobros() {
    if (pagosExcel.length === 0 || bajando) return;
    setBajando(true);
    try {
      const { nombre, datos, sinLink } = await excelCobros(filasExcelCobros(e, pagosExcel), rango.desde, rango.hasta);
      bajarExcel(nombre, datos);
      toast(sinLink
        ? `Se bajó el Excel. ${sinLink === 1 ? "Un comprobante no se pudo firmar: va" : `${sinLink} comprobantes no se pudieron firmar: van`} con el nombre del archivo.`
        : `Se bajó el Excel con ${num(pagosExcel.length)} ${pagosExcel.length === 1 ? "cobro" : "cobros"} de las llamadas que ves.`, sinLink ? "info" : "ok");
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo armar el Excel.", "err");
    } finally {
      setBajando(false);
    }
  }

  /* Lo que se ve, filtrado, en el mismo CSV de la Agenda: una fila por persona, con lo que esta cuenta puede ver. */
  function descargarCsv() {
    const ve = { ventas: puedeLeer(acceso, "ventas"), cobros: puedeLeer(acceso, "pagos") };
    const { tabla, personas } = tablaDeDescarga(filasDeDescargaDelCrm(e, filas), [], crmDeDescarga(e, ve));
    bajarCSV(`crm-${rango.desde}-a-${rango.hasta}.csv`, tabla);
    toast(`Se bajó la lista: ${num(personas)} ${personas === 1 ? "persona" : "personas"}, con teléfono y mail.`);
  }

  const columnas: Columna<FilaTabla>[] = visibles.map((k) => {
    const col = COLUMNA[k as ClaveColumna];
    const puesto = ordenes.findIndex((o) => o.clave === col.clave);
    const colores = colorDe[col.clave];
    return {
      clave: col.clave,
      titulo: col.titulo,
      ancho: col.ancho,
      tipo: col.clave === "nombre" ? "primary" as const : undefined,
      pie: !conPie ? undefined
        : col.clave === "nombre" ? <span className="t-sm t-subtle">Total · {num(conVenta)} {conVenta === 1 ? "llamada con venta" : "llamadas con venta"}</span>
        : col.clave === "cobrado" ? <strong className="t-num">{money(totalCC, "USD")}</strong>
        : undefined,
      encabezado: (
        <FiltroColumna
          titulo={col.titulo}
          opciones={() => opcionesDeColumna(base, filtros, col.clave, ordenValores[col.clave])}
          filtro={filtros[col.clave]}
          onFiltro={(fc) => cambiarFiltro(col.clave, fc)}
          orden={puesto >= 0 ? { desc: ordenes[puesto].desc, puesto: puesto + 1, de: ordenes.length } : undefined}
          onOrdenar={(desc) => ordenar([{ clave: col.clave, desc }])}
          /* Como criterio siguiente; si ya ordena, le cambia el sentido. */
          onSumarOrden={(desc) => ordenar(puesto >= 0
            ? ordenes.map((o) => (o.clave === col.clave ? { ...o, desc } : o))
            : [...ordenes.slice(0, MAX_ORDENES - 1), { clave: col.clave, desc }])}
          onQuitarOrden={() => ordenar(ordenes.filter((o) => o.clave !== col.clave))}
          ordenaPrimero={ordenes[0].clave !== col.clave ? COLUMNA[ordenes[0].clave].titulo : undefined}
          fecha={col.fecha} numerica={col.numerica}
          pinta={colores ? (v) => colores.get(v) : undefined}
        />
      ),
      celda: (f: FilaTabla) => {
        const abierta = editando?.id === f.id && editando.clave === col.clave;
        return (
          <CeldaCrm
            clave={col.clave} f={f}
            puede={DE_LA_PERSONA.has(col.clave) ? puedePersonas : col.clave === "closer" ? puedePasar || tomar.puede(f.sesion) : puedeLlamadas}
            abierta={abierta} onAbrir={() => setEditando({ id: f.id, clave: col.clave })}
            onCerrar={() => setEditando((x) => (x?.id === f.id && x.clave === col.clave ? null : x))}
            onGuardar={(v) => guardarCelda(f, col.clave, v)} onFicha={() => verFicha(f)} onCobros={abreVentas ? () => verCobros(f) : undefined}
            opciones={opcionesDe[col.clave]} sugerencias={abierta ? sugerenciasDe(col.clave) : undefined}
            color={colores}
          />
        );
      },
    };
  });

  /* La venta se carga en el asistente de siempre, con la persona y el
     closer de la llamada ya elegidos (igual que desde el cierre del día). */
  if (ventaPara) {
    const f = todas.find((x) => x.id === ventaPara);
    const lead = f ? leadDeSesion(e.leads, f.sesion) : undefined;
    return (
      <AsistenteVenta
        cliente={lead && f ? { contactoId: lead.id, nombre: f.nombre, email: f.email } : undefined}
        closerId={f?.sesion.anfitrion ? miembroDeCloser(f.sesion.anfitrion, e.equipo)?.id : undefined}
        sesionId={ventaPara}
        onCerrar={() => setVentaPara(null)}
        onListo={(_id, nombre) => { setVentaPara(null); toast(`Venta de ${nombre} registrada: ya es cliente.`); }}
      />
    );
  }

  const enInforme = vista.seccion === "resumen";
  return (
    <div className="crm-t">
      {misLlamadas && <AvisoMisLlamadas filas={todas} hoy={hoy} />}
      <Card className="crm-t__card">
        {/* Todo en una barra: el título ya está arriba, en la barra de la app. */}
        <div className="crm-t__barra">
          <VistasGuardadas pantalla="crm" todas="Todas las llamadas" extra={{ "cols-crm": aLista(cols.visibles.filter((k) => k !== "nombre")) }} />
          <div className="crm-t__buscar">
            <Input icono={<Search size={16} />} value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Buscar por nombre, mail o teléfono" aria-label="Buscar" />
          </div>
          <DateRangePicker
            value={rango} minDate={limites.min} maxDate={limites.max} futuro
            /* Buscando, el período no recorta: el botón lo dice (decía «Máximo · 1 ene – 8 dic» y parecía que sí). */
            etiqueta={buscando ? "Todo el historial" : undefined}
            onApply={(r) => setRango(r, { pag: null })}
            footerNota="Por el día de la llamada · hora de Argentina"
          />
          {/* De quién se mira: se lee de un vistazo si el buscador está en todo el equipo o sólo en lo propio (Mariano, 30/11). */}
          {miNombre && !misLlamadas && (
            <Tabs<"todas" | "mias">
              valor={soloMias ? "mias" : "todas"}
              onChange={(v) => cambiarFiltro("closer", v === "mias" ? { modo: "solo", valores: [miNombre] } : null)}
              opciones={[{ valor: "todas", texto: "Toda la empresa" }, { valor: "mias", texto: "Mis llamadas" }]}
            />
          )}
          <Chip activo={soloSinCargar} count={sinCargar} onClick={() => escribir({ pendientes: soloSinCargar ? null : "1", pag: null })}>
            Sin cargar
          </Chip>
          {/* A la derecha; si la pantalla es angosta, pasan juntas a otra fila. */}
          <div className="crm-t__acciones">
            <Tabs<"tabla" | "resumen">
              valor={enInforme ? "resumen" : "tabla"}
              onChange={(v) => setVista({ seccion: v === "tabla" ? null : v })}
              opciones={[{ valor: "tabla", texto: "Tabla" }, { valor: "resumen", texto: "Informe" }]}
            />
            {!enInforme && (
              <ConfigColumnas todas={veCobros ? defs : defsSinCobros} visibles={visibles} alternar={cols.alternar} mover={cols.mover} restaurar={cols.restaurar} compacto />
            )}
            <CopiarLink />
            {!misLlamadas && !enInforme && (
              <Button sm variante="secondary" icono={<Download size={15} />} disabled={filas.length === 0} onClick={descargarCsv}
                title="Baja en CSV las llamadas que ves, con los filtros puestos: una fila por persona, con teléfono y mail">
                Descargar
              </Button>
            )}
            {veCobros && !enInforme && (
              <Button sm variante="secondary" icono={<FileSpreadsheet size={15} />} disabled={pagosExcel.length === 0 || bajando} onClick={descargarCobros}
                title="Los cobros de las ventas de las llamadas que ves, con su comprobante, conciliación y chequeo">
                {bajando ? "Armando el Excel…" : "Excel de cobros"}
              </Button>
            )}
            {puedePasar && !enInforme && filas.some((f) => sePuedePasar(f.sesion)) && (
              <Button sm variante="secondary" icono={<ArrowRightLeft size={15} />} onClick={() => setPasando(true)}
                title="Pasar las llamadas que ves, o algunas, de un closer a otro">
                Pasar llamadas
              </Button>
            )}
            {/* Cerrar el día guarda: igual que en el menú, sólo quien edita el CRM (Marketing y el setter lo miran). */}
            {!misLlamadas && nivelEn(acceso, "crm") === 2 && <Button variante="primary" sm icono={<ClipboardCheck size={15} />} onClick={() => setEod(true)}>Cerrar el día</Button>}
          </div>
        </div>

        <div className="crm-t__filtros">
          <span className="t-sm t-subtle t-num crm-t__cuenta">
            {num(filas.length)} {filas.length === 1 ? "llamada" : "llamadas"}{buscando && (soloMias || misLlamadas) ? (filas.length === 1 ? " tuya" : " tuyas") : ""}
            {filas.length !== enPeriodo.length ? ` de ${num(enPeriodo.length)}` : ""}
            {!buscando ? " en el período" : miNombre && !soloMias && !misLlamadas ? " de toda la empresa, en todo el historial" : " en todo el historial"}
          </span>
          {soloSinCargar && (
            <span className="crm-t__pastilla">
              <span className="truncate">Sin cargar</span>
              <button type="button" onClick={() => escribir({ pendientes: null, pag: null })} aria-label="Quitar «Sin cargar»"><X size={13} /></button>
            </span>
          )}
          {conFiltro.map((k) => (
            <span key={k} className="crm-t__pastilla">
              <span className="t-subtle">{COLUMNA[k].titulo}:</span>
              <span className="truncate">{textoDeFiltro(filtros[k]!, (v) => (COLUMNA[k].fecha ? textoFecha(v) : v))}</span>
              <button type="button" onClick={() => cambiarFiltro(k, null)} aria-label={`Quitar el filtro de ${COLUMNA[k].titulo}`}><X size={13} /></button>
            </span>
          ))}
          {!ordenDeSiempre && !enInforme && (
            <span className="crm-t__pastilla">
              <span className="t-subtle">Orden:</span>
              <span className="truncate crm-t__orden">
                {ordenes.map((o) => (
                  <span key={o.clave}>{COLUMNA[o.clave].titulo}{o.desc ? <ArrowDown size={12} aria-label="de mayor a menor" /> : <ArrowUp size={12} aria-label="de menor a mayor" />}</span>
                ))}
              </span>
              <button type="button" onClick={() => ordenar(ORDEN_POR_DEFECTO)} aria-label="Volver al orden de siempre"><X size={13} /></button>
            </span>
          )}
          {hayAlgo && <button type="button" className="link t-sm" onClick={limpiar}>Limpiar todo</button>}
        </div>

        {buscando && (parecidos || tapadas > 0 || deOtros > 0 || hallados.length > 0) && (
          <div className={`crm-t__hallados${sinFilas ? " crm-t__hallados--solo" : ""}`} role="status">
            {parecidos && <p className="t-sm t-muted">Nadie se llama «{q.trim()}» tal cual. {enPeriodo.length === 1 ? "Es el más parecido:" : "Son los más parecidos:"}</p>}
            {tapadas > 0 && (
              <p className="t-sm t-muted">
                {num(tapadas)} {tapadas === 1 ? "llamada más coincide" : "llamadas más coinciden"} con «{q.trim()}», pero {soloMias ? (tapadas === 1 ? "no es tuya" : "no son tuyas") : "los filtros no la muestran"}.{" "}
                <button type="button" className="link" onClick={verEnTodaLaEmpresa}>{soloMias ? "Ver en toda la empresa" : "Sacar los filtros y verlas"}</button>
              </p>
            )}
            {deOtros > 0 && (
              <p className="t-sm t-muted">
                {num(deOtros)} {deOtros === 1 ? "llamada de otro closer coincide" : "llamadas de otros closers coinciden"}.{" "}
                <Link className="link" href={`/crm?q=${encodeURIComponent(q.trim())}`}>Buscar en toda la empresa</Link>
              </p>
            )}
            {hallados.length > 0 && (
              <>
                <p className="t-sm t-muted">{filas.length > 0 ? "También en el sistema:" : hallados.some((h) => h.parecida) && !parecidos ? "No hay llamadas con ese nombre. Las personas más parecidas:" : "No aparece entre las llamadas, pero está en el sistema:"}</p>
                <ul className="crm-t__personas">
                  {hallados.map((h) => (
                    <li key={h.id}>
                      <button type="button" className="crm-t__hallado" onClick={() => abrirFicha(h.id, "ventas")}>
                        <span className="t-strong truncate">{h.nombre}</span>
                        <span className="t-sm t-subtle">{[h.email, h.detalle, h.closer ? `con ${h.closer}` : ""].filter(Boolean).join(" · ")}</span>
                        <span className="crm-t__hallado-abrir">Abrir la ficha</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {sinFilas && <button type="button" className="link t-sm" onClick={limpiar}>Limpiar la búsqueda</button>}
          </div>
        )}

        {enInforme ? (
          <ResumenCrm filas={filas} onFiltrar={(clave, valor) => { escribir({ ...filtroAURL(clave, { modo: "solo", valores: [valor] }), seccion: null, pag: null }); }} />
        ) : sinFilas ? null : (
          <DataTable
            filas={filas}
            columnas={columnas} alto={alto}
            pagina={paginaDeURL(vista.pag) - 1} onPagina={(p) => setVista({ pag: String(p + 1) })}
            porPagina={50}
            vacio={
              <Empty
                icono={<Search size={22} />}
                titulo={hayAlgo ? "Ninguna llamada coincide" : "No hay llamadas en este período"}
                texto={hayAlgo ? (buscando ? "No hay nadie con ese nombre, mail o teléfono en toda la empresa." : "Probá sacando algún filtro.") : "Elegí otro período en la barra."}
                accion={hayAlgo ? <Button variante="secondary" onClick={limpiar}>Limpiar filtros</Button> : undefined}
              />
            }
          />
        )}
      </Card>

      {eod && <Eod onCerrar={() => setEod(false)} />}
      <PanelQc />
      {pasando && <PasarLlamadas lote llamadas={filas.map((f) => f.sesion)} onCerrar={() => setPasando(false)} />}
    </div>
  );
}

/* ---------- Cada celda ---------- */

/* La celda con su edición. El nombre abre la ficha (lo de siempre) y se
   corrige con el lápiz; el resto de las que se editan, con un clic. */
function CeldaCrm({ clave, f, puede, abierta, onAbrir, onCerrar, onGuardar, onFicha, onCobros, opciones, sugerencias, color }: {
  clave: ClaveColumna; f: FilaTabla; puede: boolean; abierta: boolean;
  onAbrir: () => void; onCerrar: () => void; onGuardar: (valor: string) => void; onFicha: () => void; onCobros?: () => void;
  opciones?: OpcionCrm[]; sugerencias?: string[];
  /* El color de cada opción, en las columnas de estado. */
  color?: Map<string, ColorCrm>;
}) {
  const editor = EDITOR[clave];
  const titulo = COLUMNA[clave].titulo;
  if (clave === "nombre") {
    if (abierta) return <CeldaEditable editor="texto" valor={f.nombre} titulo={titulo} abierta onAbrir={onAbrir} onCerrar={onCerrar} onGuardar={onGuardar}>{null}</CeldaEditable>;
    return (
      <span className="crm-t__persona">
        <button type="button" className="crm-t__abrir truncate" onClick={onFicha} title={`Abrir la ficha de ${f.nombre || "esta persona"}`}>{f.nombre || "Sin nombre"}</button>
        {f.calificada === "Sí" && <Star size={13} className="estrella-calificada" fill="currentColor" aria-label="Agenda calificada" />}
        {puede && (
          <button type="button" className="crm-t__lapiz" onClick={onAbrir} aria-label={`Corregir el nombre de ${f.nombre || "esta persona"}`} title="Corregir el nombre">
            <Pencil size={12} />
          </button>
        )}
      </span>
    );
  }
  /* Los cobros de la venta: un clic abre la venta. El cartelito lo trae la celda, con el detalle. */
  if (clave === "comprobante" || clave === "conciliado" || clave === "chequeo") {
    return <span className="crm-t__fija"><CeldaCobros clave={clave} cobros={f.cobros} onAbrir={onCobros} /></span>;
  }
  if (!editor || !puede) {
    return <span className="crm-t__fija" title={POR_QUE_NO[clave]}><Celda clave={clave} f={f} color={color} /></span>;
  }
  const campo = PERFIL[clave];
  const corregida = Boolean(campo && f.corregido[campo]);
  return (
    <CeldaEditable
      editor={editor} valor={valorEditable(f, clave)} titulo={titulo} abierta={abierta}
      onAbrir={onAbrir} onCerrar={onCerrar} onGuardar={onGuardar}
      opciones={opciones} sugerencias={sugerencias} vaciable={VACIABLES.has(clave) || esColumnaPropia(clave)}
      className={corregida ? "crm-t__editable--corregida" : undefined}
      ayuda={corregida && campo ? `${tituloPerfil(campo)} corregido a mano. Vaciá la celda para volver a lo que contestó al agendar.` : undefined}
    >
      <Celda clave={clave} f={f} color={color} />
    </CeldaEditable>
  );
}

function Celda({ clave, f, color }: { clave: ClaveColumna; f: FilaTabla; color?: Map<string, ColorCrm> }) {
  const nada = <span className="t-subtle">—</span>;
  switch (clave) {
    /* Los estados, con la pastilla de su opción: la misma en toda la app. */
    case "estadoLlamada": {
      /* El cargado, el que pone la app o el aviso de que falta. */
      const v = f.estadoLlamada || f.aviso;
      return v ? <PastillaEstado texto={v} color={color?.get(v) ?? "gris1"} tenue={f.estadoAuto || !f.estadoLlamada} /> : nada;
    }
    case "estadoPreCall": case "preCall": {
      const v = f[clave];
      return v ? <PastillaEstado texto={v} color={color?.get(v) ?? "gris1"} /> : nada;
    }
    /* El casillero mismo avisa a quién falta recontactar: en un no-show sin follow-up, «Sin recontactar» en ámbar. */
    case "followUp": {
      const v = followUpVisible(f);
      if (!v) return nada;
      const pastilla = <PastillaEstado texto={v} color={color?.get(v) ?? "gris1"} />;
      return f.followUp ? pastilla : <span title="No vino y todavía nadie lo recontactó. Elegí cómo seguiste con esta persona.">{pastilla}</span>;
    }
    case "llamada": return <span className="t-num">{textoFecha(f.dia)} · {HORA.format(new Date(f.llamada))}</span>;
    case "agendo": return <span className="t-num">{textoFecha(diaDeNegocio(f.agendo))}</span>;
    case "cierre": return f.cierre ? <span className="t-num">{textoFecha(f.cierre)}</span> : nada;
    /* Una fecha de nacimiento no lleva día de la semana: se lee como en un documento. */
    case "nacimiento": return f.nacimiento ? <span className="t-num">{textoDeDia(f.nacimiento)}</span> : nada;
    case "calificada": return f.calificada === "Sí" ? <span className="crm-t__si"><Star size={13} fill="currentColor" className="estrella-calificada" />Sí</span> : <span className="t-subtle">No</span>;
    case "grabacion": return f.grabacion
      ? <a className="link t-sm" href={f.grabacion} target="_blank" rel="noopener noreferrer" onClick={(ev) => ev.stopPropagation()}><ExternalLink size={13} /> Ver</a>
      : nada;
    case "qc": return <CeldaQc sesionId={f.sesion.id} conGrabacion={Boolean(f.grabacion)} />;
    case "venta": return f.venta ? <span className="crm-t__venta">{f.venta}</span>
      : f.sesion.ventaPorOtro
        ? <span className="crm-t__venta crm-t__venta--otra" title={`Avisó ${f.sesion.ventaPorOtro.por} (${textoFecha(diaDeNegocio(f.sesion.ventaPorOtro.en))}): la venta de esta compra la carga otra persona.`}>La carga otra persona</span>
        : nada;
    case "producto": return f.productos.length ? <span className="truncate" title={f.productos.join(", ")}>{f.productos.join(", ")}</span> : nada;
    case "cobrado": return f.cobrado === null ? nada : <span className="t-num" title="Lo que entró de la venta, menos lo que se devolvió.">{money(f.cobrado, "USD")}</span>;
    case "cargo": return f.cobros === null ? nada
      : f.cobros.total === 0 ? <span className="t-subtle" title="La venta todavía no tiene ningún cobro cargado.">Sin cobros</span>
      : <span className="truncate" title={f.cargo.join(", ")}>{f.cargo.join(", ")}</span>;
    case "tecnologias": return f.tecnologias.length ? <span className="truncate" title={f.tecnologias.join(", ")}>{f.tecnologias.join(", ")}</span> : nada;
    case "formacion": return f.formacion.length ? <span className="truncate" title={f.formacion.join(", ")}>{f.formacion.join(", ")}</span> : nada;
    /* Tocar el teléfono o el mail lo copia; el teléfono además abre su chat de WhatsApp. */
    case "telefono": return f.telefono ? <Telefono valor={f.telefono} pais={f.pais} compacto /> : nada;
    case "email": return f.email ? <Correo valor={f.email} compacto /> : nada;
    default: {
      /* Un campo propio: lo que cargó el equipo, como texto (las opciones, con su pastilla). */
      const propio = campoDeColumna(clave);
      if (propio) {
        const t = textoDeCampoPropio(propio, f.sesion.extra);
        if (!t) return nada;
        if (propio.tipo === "seleccion" || propio.tipo === "booleano") return <PastillaEstado texto={t} color="gris1" />;
        if (propio.tipo === "fecha") return <span className="t-num">{textoFecha(t)}</span>;
        if (propio.tipo === "numero" || propio.tipo === "moneda") return <span className="t-num">{t}</span>;
        return <span className="truncate" title={t}>{t}</span>;
      }
      const v = (f as unknown as Record<string, string>)[clave] ?? "";
      return v ? <span className="truncate" title={v}>{v}</span> : nada;
    }
  }
}
