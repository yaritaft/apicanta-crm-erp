"use client";

import { BadgeResell } from "@/components/ui/BadgeResell";
import { ETIQUETA_CLASE, type ClaseDeLlamada } from "@/lib/clase-de-llamada";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowRightLeft, CalendarDays, Check, Download, ExternalLink, Link2, Pencil, Plus, Search, Star, Trash2, UserRound, X } from "lucide-react";
import { Ayuda, Badge, Button, Card, Empty, Field, IconButton, Input, Select, Textarea } from "@/components/ui/ui";
import { ModalForm, Confirmar } from "@/components/ui/Modal";
import { Drawer, Dato } from "@/components/ui/Drawer";
import { DateRangePicker, diaDeNegocio, rangoDePreset } from "@/components/ui/DateRangePicker";
import { fueraDelPeriodo } from "@/lib/agenda-fuera-del-periodo";
import { inicioDeLaHistoria } from "@/lib/inicio-historia";
import { buscarPersonas } from "@/lib/texto-parecido";
import { CopiarLink, Filtro, FiltroMulti, opcionesDe, SIN, type OpcionFiltro } from "@/components/ui/Filtros";
import { Origen } from "@/components/leads/Origen";
import { EstadoDeLlamada, EstadoEditable } from "@/components/estados/EstadoLlamada";
import { EstadoDeResell, PasoA } from "@/components/estados/EstadoDeResell";
import { PasarLlamadas } from "@/components/closers/PasarLlamadas";
import { sePuedePasar, usePuedePasarLlamadas } from "@/components/closers/usePasarLlamadas";
import { ETIQUETA_CANAL } from "@/lib/calendly";
import { atribucionDe, claveDeFecha, embudoDe, viaDe, viaDeLink } from "@/lib/agendas-webinar";
import { DescargarTranscripciones } from "@/components/fathom/DescargarTranscripciones";
import { bajarCSV, clasesDe, crmDeDescarga, tablaDeDescarga, type FilaDescarga } from "@/lib/agendas-descarga";
import { diaUtm, fuenteDeUtm } from "@/lib/utm-estandar";
import { MOMENTOS, momentoDeLlamada, webinarsPorFecha, type MomentoWebinar } from "@/lib/momento-webinar";
import { aURL, elegidosValidos, pasaFiltro } from "@/lib/filtro-multiple";
import { estadoAutomatico, opcionesDe as opcionesDelCrm } from "@/lib/crm";
import { EN_RESELL, esDeVenta, estadoVisible, HECHA, POR_VENIR, REPROGRAMO, SIN_CARGAR } from "@/lib/estados";
import { evaluarAgenda, textoEvaluacion } from "@/lib/calificacion";
import { pasadaDe } from "@/lib/pasada-closer";
import { CamposExtra, DatosExtra } from "@/components/ui/CamposExtra";
import { useToast } from "@/components/ui/Toast";
import { acciones, useEstado } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { puedeLeer } from "@/lib/permisos";
import { useAbrirDesdeURL } from "@/lib/useQuery";
import { useRangoURL } from "@/lib/useRango";
import { paginaDeURL, useBusquedaURL, useParamsURL } from "@/lib/useParamsURL";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { AGENDAR_A_MANO } from "@/lib/funciones";
import { fechaHora, fechaLarga, hora, isoMinuto, num, relativo } from "@/lib/format";
import type { CanalOrigen, EstadoSesion, Sesion } from "@/lib/types";

/* Las sesiones que no son de venta (una 1 a 1, un testimonio) no llevan
   los estados del Airtable: sólo se marca si se hicieron. Las de venta
   llevan sus dos estados, los mismos del CRM y la ficha (lib/estados.ts). */
const MARCA: Record<EstadoSesion, string> = { agendada: "agendada", hecha: "hecha", "no-show": "que no vino", cancelada: "cancelada" };

const DOW = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

/* La Agenda se arma desde la URL (ver lib/useParamsURL.ts), igual que
   Ventas: el período va en ?periodo — arranca en "Todo lo próximo", que es
   lo que antes era la pestaña Próximas — y el resto acá. Vacío es "todos".
   - estado: el Estado de Llamada tal cual se ve (Compra Full, Inasistió…,
     o Sin cargar / Por venir si todavía no tiene). Estado, webinar, tipo,
     anfitrión, canal y fuente admiten VARIOS a la vez, separados por «|»
     (?estado=Inasistió|Reagendó: lib/filtro-multiple.ts)
   - tipo: el tipo de sesión tal cual, o "sin"
   - anfitrion: quien la atiende (el closer en Calendly), o "sin"
   - webinar: el webinar al que pertenece la agenda (su link, su clase cero o su
     Q&A: lib/agendas-webinar.ts, igual que en la ficha del webinar), o "sin"
   - via: por qué link agendó, sin importar de qué webinar: webinar · clase0 · qa
     (la charla de Nahuel y el Q&A) · sin (VSL, setter, a mano: viaDeLink)
   - canal: webinar · vsl · setter · resell · testimonio · 1a1 · otro · sin (Calendly sin canal) · manual
   - fuente: de dónde vino dentro del canal, con un solo nombre aunque el link
     lo escriba distinto (youtube junta YT, YouTube y la landing con medium YT:
     fuenteDeUtm en lib/utm-estandar.ts), o "sin"
   - calificada: si · no (invierte +1000, inglés y carrera: lib/calificacion.ts)
   - momento: pre · webinar · sin (Santi, 02/12: si se agendó antes del webinar que le toca a la persona,
     lib/momento-webinar.ts; una pre cuenta en el filtro de Webinar como del webinar que viene, aunque
     traiga un link viejo)
   - pag: la página, desde 1 */
const VISTA_AGENDA = { estado: "", webinar: "", via: "", momento: "", tipo: "", anfitrion: "", canal: "", fuente: "", calificada: "", pag: "1" };

/* Llamadas por página. Se corta entre un día y otro, nunca en el medio de
   uno: ver `paginas` más abajo. */
const POR_PAGINA = 30;

type Faceta = "estado" | "webinar" | "via" | "momento" | "tipo" | "anfitrion" | "canal" | "fuente" | "calificada";
const FACETAS: Faceta[] = ["estado", "webinar", "via", "momento", "tipo", "anfitrion", "canal", "fuente", "calificada"];

/* Por qué link agendó: el filtro de Webinar junta las del vivo con las de su clase cero y su Q&A
   (son del mismo lanzamiento); éste las separa. «Q&A» es la charla de Nahuel. */
const VIAS: OpcionFiltro[] = [
  { valor: "webinar", texto: "Webinar" },
  { valor: "clase0", texto: "Clase cero" },
  { valor: "qa", texto: "Q&A (charla de Nahuel)" },
  { valor: SIN, texto: "Otras (VSL, setter…)" },
];

/* De dónde vino: el canal de Calendly o, si se cargó a mano, eso. Son
   excluyentes, así que van en un solo desplegable.
   Las que no son de venta (resell, testimonio, 1 a 1) van por su clase y no
   por el canal de Calendly, que las tiraba a «Otro» (Santi, 04/12;
   lib/clase-de-llamada.ts). */
const canalDe = (s: Sesion, clase?: ClaseDeLlamada) =>
  clase && clase !== "venta" ? clase : s.origen === "manual" ? "manual" : s.canal ?? (s.origen === "google" ? "setter" : SIN);
const CANALES: OpcionFiltro[] = [
  ...(Object.keys(ETIQUETA_CANAL) as CanalOrigen[]).filter((k) => k !== "otro").map((k) => ({ valor: k, texto: ETIQUETA_CANAL[k] })),
  ...(["resell", "testimonio", "1a1"] as const).map((k) => ({ valor: k, texto: ETIQUETA_CLASE[k] })),
  { valor: "otro", texto: ETIQUETA_CANAL.otro },
  { valor: SIN, texto: "Calendly, sin canal" },
  { valor: "manual", texto: "Cargada a mano" },
];

/* La persona de la llamada (su contacto o su lead): la estrella mira lo
   que el equipo le corrigió a mano (lib/perfil.ts). */
type PersonaDeAgenda = Parameters<typeof evaluarAgenda>[1];

/* El estado y el webinar salen de toda la app: ver `valor` más abajo. */
const valorDe: Record<Exclude<Faceta, "estado" | "webinar" | "momento" | "canal">, (s: Sesion, persona?: PersonaDeAgenda) => string> = {
  tipo: (s) => s.tipo?.trim() || SIN,
  anfitrion: (s) => s.anfitrion?.trim() || SIN,
  via: (s) => viaDeLink(s.utm) ?? SIN,
  fuente: (s) => fuenteDeUtm(s.utm)?.valor ?? SIN,
  calificada: (s, persona) => (evaluarAgenda(s, persona).calificada ? "si" : "no"),
};

const CALIFICACION: OpcionFiltro[] = [
  { valor: "si", texto: "Calificadas" },
  { valor: "no", texto: "No calificadas" },
];

/* El día de la llamada es el del negocio (Argentina), el mismo con el que se
   arman los períodos: si no, una llamada de las 22 caería en "mañana". */
const diaDe = (s: Sesion) => diaDeNegocio(s.inicia);

/* Sin mayúsculas ni tildes: "benitez" encuentra a "Benítez". */
const normal = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const VACIA = (tipo: string): Omit<Sesion, "id"> => {
  const d = new Date(); d.setHours(d.getHours() + 24, 0, 0, 0);
  return {
    titulo: tipo, invitado: "", email: "", inicia: d.toISOString(), duracionMin: 45,
    estado: "agendada", tipo, enlace: "", origen: "manual", notas: "",
    creadoEn: new Date().toISOString(), extra: {},
  };
};

export default function Agenda() {
  const e = useEstado();
  const { acceso } = useAcceso();
  const abrirFicha = useAbrirFicha();
  const toast = useToast();
  const url = useAbrirDesdeURL();
  const [form, setForm] = useState<(Omit<Sesion, "id"> & { id?: string }) | null>(null);
  const [ver, setVer] = useState<string | null>(null);
  const [borrar, setBorrar] = useState<Sesion | null>(null);
  /* Pasar llamadas a otro closer: una (desde su detalle) o las que se ven (el lote). */
  const [pasando, setPasando] = useState<{ llamadas: Sesion[]; lote: boolean } | null>(null);
  const puedePasar = usePuedePasarLlamadas();
  const lista = useRef<HTMLDivElement>(null);

  /* Una llamada se abre en la ficha de la persona (pestaña Llamadas), no en un panel al costado
     (Juan Cruz, 21/10). El panel queda sólo para una llamada que no es de nadie todavía. Devuelve
     undefined si no pudo abrir la ficha. */
  function abrirLlamada(s?: Sesion): true | undefined {
    if (!s || !(s.contactoId || s.leadId)) return undefined;
    abrirFicha(s.id, "llamadas");
    return true;
  }

  const [vista, setVista] = useParamsURL(VISTA_AGENDA);
  const [busca, setBusca] = useBusquedaURL("q", ["pag"]);

  useEffect(() => {
    if (url.nuevo) { if (AGENDAR_A_MANO) setForm(VACIA(e.ajustes.tiposSesion[0] ?? "Sesión")); url.limpiar(); }
    else if (url.ver) { abrirLlamada(e.sesiones.find((x) => x.id === url.ver)) ?? setVer(url.ver); url.limpiar(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, e.ajustes.tiposSesion]);

  /* ---------- Período ----------
     "Todo lo próximo" llega hasta la última llamada agendada y "Todo lo
     pasado" arranca en la primera: los límites salen de los datos, así una
     llamada nueva nunca queda afuera de un link guardado. */
  const hoy = diaDeNegocio(new Date().toISOString());
  const limites = useMemo(() => {
    const dias = e.sesiones.map(diaDe).filter(Boolean).sort();
    const ultimo = dias[dias.length - 1];
    /* «Máximo» arranca donde arranca la historia (ventas y leads de 2025), no en la primera llamada cargada. */
    return { min: inicioDeLaHistoria(e) ?? dias[0] ?? null, max: ultimo && ultimo > hoy ? ultimo : hoy };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.sesiones, e.ventas, e.leads, e.contactos, hoy]);
  const [rango, setRango] = useRangoURL("proximo", { futuro: true, limites });

  /* Las dos que eran pestañas se cortan también por la HORA, como antes:
     "Todo lo próximo" es desde una hora atrás (la llamada que está empezando
     no desaparece) y "Todo lo pasado", lo que ya empezó. Los demás períodos
     son días enteros: "Hoy" muestra el día completo. `ahora` va al minuto
     para no recalcular la lista en cada render. */
  const ahora = Math.floor(Date.now() / 60000) * 60000;
  const enPeriodo = useMemo(() => e.sesiones.filter((s) => {
    const dia = diaDe(s);
    if (!dia || dia < rango.desde || dia > rango.hasta) return false;
    if (rango.preset === "proximo") return new Date(s.inicia).getTime() >= ahora - 3600000;
    if (rango.preset === "pasado") return new Date(s.inicia).getTime() < ahora;
    return true;
  }), [e.sesiones, rango, ahora]);

  /* Lo que ya pasó se lee de lo último para atrás; lo que viene, en orden. */
  const alReves = rango.preset === "pasado" || rango.hasta < hoy;

  const personaDe = useMemo(() => {
    const contactos = new Map(e.contactos.map((c) => [c.id, c] as const));
    const leads = new Map(e.leads.map((l) => [l.id, l] as const));
    return (s: Sesion): PersonaDeAgenda => contactos.get(s.contactoId ?? "") ?? leads.get(s.leadId ?? "");
  }, [e.contactos, e.leads]);

  /* De qué webinar es cada llamada: la que trae su link, el de su clase cero
     o el de su Q&A, con la misma regla que las agendas de la ficha del webinar
     (y respetando la que se sacó a mano de ahí). Sin esto, la Agenda mezclaba
     todos los embudos y no había cómo ver sólo los de un webinar (Santi, 23/10). */
  const webinarDe = useMemo(() => {
    const dias = e.webinars.map((w) => diaUtm(w.fecha));
    const cand = [...e.webinars].sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha))
      .map((w) => ({ id: w.id, clave: claveDeFecha(w.fecha), dia: diaUtm(w.fecha) }));
    const m = new Map<string, string>();
    for (const s of e.sesiones) {
      if (!s.utm || atribucionDe(s.extra)?.fuera) continue;
      const w = cand.find((c) => viaDe({ id: s.id, creadoEn: s.creadoEn, utm: s.utm }, c.clave, c.dia, dias) !== null);
      if (w) m.set(s.id, w.id);
    }
    return m;
  }, [e.sesiones, e.webinars]);

  /* Pre-webinar o del webinar, de cada llamada que vino por un link del lanzamiento (Santi, 02/12): «Del webinar» si es el link
     del último que ya había empezado cuando agendó; si no (un link viejo reusado), «Pre-webinar» del que venía (lib/momento-webinar.ts). */
  const momentoDe = useMemo(() => {
    const orden = webinarsPorFecha(e.webinars);
    const m = new Map<string, MomentoWebinar>();
    for (const s of e.sesiones) {
      if (!viaDeLink(s.utm) && !webinarDe.has(s.id)) continue;
      const x = momentoDeLlamada(s.creadoEn, orden, webinarDe.get(s.id));
      if (x) m.set(s.id, x);
    }
    return m;
  }, [e.sesiones, e.webinars, webinarDe]);
  /* El webinar de la llamada para el filtro: el de su link o, si es pre, el que viene. */
  const webinarDelFiltro = (s: Sesion) => { const x = momentoDe.get(s.id); return x?.id === "pre" ? x.webinarId : webinarDe.get(s.id); };

  /* El estado de cada llamada, igual que en el CRM, la ficha y el cierre
     del día (lib/estados.ts). */
  const estadoDeSesion = useMemo(() => {
    const m = new Map<string, ReturnType<typeof estadoVisible>>();
    return (s: Sesion) => {
      let v = m.get(s.id);
      if (!v) { v = estadoVisible(e, s, ahora); m.set(s.id, v); }
      return v;
    };
  }, [e, ahora]);
  const valor = useMemo(
    () => (k: Faceta, s: Sesion) => (k === "estado" ? estadoDeSesion(s).texto : k === "webinar" ? webinarDelFiltro(s) ?? SIN
      : k === "momento" ? momentoDe.get(s.id)?.id ?? SIN : k === "canal" ? canalDe(s, estadoDeSesion(s).clase) : valorDe[k](s, personaDe(s))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [estadoDeSesion, personaDe, webinarDe, momentoDe],
  );

  /* Cada desplegable ofrece lo que existe en las llamadas. Los estados, en
     el orden del Airtable y, al final, lo que todavía no tiene estado. */
  const opciones = useMemo<Record<Faceta, OpcionFiltro[]>>(() => {
    const orden = [...opcionesDelCrm(e.ajustes, "estadoLlamada").map((o) => o.nombre), HECHA, REPROGRAMO, SIN_CARGAR, EN_RESELL, POR_VENIR];
    const textoDeFuente = new Map(e.sesiones.flatMap((s) => { const x = fuenteDeUtm(s.utm); return x ? [[x.valor, x.texto] as const] : []; }));
    const lugar = (t: string) => { const i = orden.indexOf(t); return i < 0 ? orden.length : i; };
    return {
    estado: [...new Set(e.sesiones.map((s) => estadoDeSesion(s).texto))].filter(Boolean).sort((a, b) => lugar(a) - lugar(b) || a.localeCompare(b, "es")).map((t) => ({ valor: t, texto: t })),
    /* Los webinars que tienen agendas, del más nuevo al más viejo. */
    webinar: [
      ...[...e.webinars].sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha))
        .filter((w) => e.sesiones.some((s) => webinarDelFiltro(s) === w.id)).map((w) => ({ valor: w.id, texto: w.titulo })),
      ...(e.sesiones.some((s) => !webinarDelFiltro(s)) && webinarDe.size > 0 ? [{ valor: SIN, texto: "Sin webinar" }] : []),
    ],
    via: VIAS.filter((o) => e.sesiones.some((s) => valorDe.via(s) === o.valor)),
    momento: [...MOMENTOS.map((m) => ({ valor: m.id, texto: m.id === "pre" ? "Pre-webinar (agendó antes del vivo)" : m.texto })),
      { valor: SIN, texto: "Sin webinar (VSL, setter…)" }],
    tipo: opcionesDe(e.sesiones.map((s) => valorDe.tipo(s)), (t) => t, "Sin tipo"),
    anfitrion: opcionesDe(e.sesiones.map((s) => valorDe.anfitrion(s)), (a) => a, "Sin anfitrión"),
    canal: CANALES.filter((c) => e.sesiones.some((s) => canalDe(s, estadoDeSesion(s).clase) === c.valor)),
    fuente: opcionesDe(e.sesiones.map((s) => valorDe.fuente(s)), (v) => textoDeFuente.get(v) ?? v, "Sin fuente"),
    calificada: CALIFICACION,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.sesiones, e.ajustes, e.webinars, estadoDeSesion, webinarDe, momentoDe]);

  /* Un filtro de la URL que ya no existe (un anfitrión que se fue, un link
     viejo) se ignora en vez de dejar la agenda vacía sin explicación. */
  const f = useMemo(() => Object.fromEntries(FACETAS.map((k) => [
    k, elegidosValidos(vista[k], opciones[k]),
  ])) as Record<Faceta, string[]>, [vista, opciones]);

  /* Las llamadas que quedan, y cuántas hay de cada opción. Cada desplegable
     cuenta sobre lo que dejan pasar los DEMÁS filtros, el período y la
     búsqueda: el número dice cuántas vas a ver si lo elegís. */
  const { visibles, cuentas, fuera, parecidos } = useMemo(() => {
    const t = normal(busca.trim());
    /* Por nombre, mail o palabras sueltas; si nadie se llama así tal cual, los más parecidos (lib/texto-parecido.ts). */
    const hallada = buscarPersonas(e.sesiones, busca, (s) => [s.invitado, s.email]);
    const coincide = new Set(hallada.filas.map((s) => s.id));
    const base = t ? enPeriodo.filter((s) => coincide.has(s.id)) : enPeriodo;
    const pasa = (s: Sesion, salvo?: Faceta) => FACETAS.every((k) => k === salvo || pasaFiltro(f[k], valor(k, s)));
    const cuentas = Object.fromEntries(FACETAS.map((k) => {
      const m = new Map<string, number>();
      for (const s of base) if (pasa(s, k)) { const v = valor(k, s); m.set(v, (m.get(v) ?? 0) + 1); }
      return [k, m];
    })) as Record<Faceta, Map<string, number>>;
    const visibles = base.filter((s) => pasa(s)).sort((a, b) => (alReves ? -1 : 1) * (+new Date(a.inicia) - +new Date(b.inicia)));
    /* Las que coinciden con la búsqueda y los filtros pero el período deja afuera (ver lib/agenda-fuera-del-periodo.ts).
       Sin nada que recorte no hay qué avisar: lo de afuera es, simplemente, otro período. */
    const hayCorte = t !== "" || FACETAS.some((k) => f[k].length > 0);
    const fuera = hayCorte
      ? fueraDelPeriodo(e.sesiones, enPeriodo, (s) => Boolean(diaDe(s)), (s) => (!t || coincide.has(s.id)) && pasa(s))
      : 0;
    return { visibles, cuentas, fuera, parecidos: hallada.parecidos };
  }, [e.sesiones, enPeriodo, busca, f, alReves, valor]);

  const porDia = useMemo(() => {
    const m = new Map<string, Sesion[]>();
    for (const s of visibles) {
      const k = diaDe(s);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(s);
    }
    return [...m.entries()];
  }, [visibles]);

  /* Páginas de días enteros. Una página junta días hasta POR_PAGINA
     llamadas; un día que solo ya pasa ese número va entero en la suya.
     Partir un día entre dos páginas haría creer que ese día hubo menos. */
  const paginas = useMemo(() => {
    const out: [string, Sesion[]][][] = [];
    let actual: [string, Sesion[]][] = [];
    let n = 0;
    for (const dia of porDia) {
      if (actual.length > 0 && n + dia[1].length > POR_PAGINA) { out.push(actual); actual = []; n = 0; }
      actual.push(dia);
      n += dia[1].length;
    }
    if (actual.length > 0) out.push(actual);
    return out;
  }, [porDia]);
  const pagina = Math.min(paginaDeURL(vista.pag), Math.max(1, paginas.length)) - 1;
  const enPagina = paginas[pagina] ?? [];
  const cuantas = (dias: [string, Sesion[]][]) => dias.reduce((a, [, xs]) => a + xs.length, 0);
  const antes = paginas.slice(0, pagina).reduce((a, p) => a + cuantas(p), 0);

  function irAPagina(p: number) {
    setVista({ pag: String(p + 1) });
    /* Con el paginador de abajo, la página nueva se empieza a leer por su
       primer día y no desde donde había quedado el scroll. */
    const arriba = lista.current?.getBoundingClientRect().top;
    if (arriba !== undefined && arriba < 0) window.scrollTo({ top: window.scrollY + arriba - 96 });
  }

  /* «Ver todas»: el período de todo lo que hay, con los mismos filtros. */
  const verTodas = () => {
    const r = rangoDePreset("max", limites.min, true, undefined, limites.max);
    if (r) setRango(r, { pag: null });
  };

  /* Cambiar un filtro vuelve a la primera página. */
  const filtrar = (faceta: Faceta, valores: string[]) => setVista({ [faceta]: aURL(valores), pag: null });
  const conCuenta = (xs: OpcionFiltro[], m: Map<string, number>) => xs.map((o) => ({ ...o, cuenta: m.get(o.valor) ?? 0 }));
  /* Las fuentes son muchas y dependen del canal: con VSL elegido no se ofrece «Setter (0)». */
  const fuentesAOfrecer = conCuenta(opciones.fuente, cuentas.fuente).filter((o) => o.cuenta > 0 || f.fuente.includes(o.valor));

  /* Limpia lo que recorta la lista; el período queda, que se elige arriba. */
  const hayFiltros = FACETAS.some((k) => f[k].length > 0) || busca.trim() !== "";
  function limpiarFiltros() {
    setBusca("");
    setVista({ estado: null, webinar: null, via: null, momento: null, tipo: null, anfitrion: null, canal: null, fuente: null, calificada: null, pag: null }, { q: null });
  }

  const sesionVista = e.sesiones.find((s) => s.id === ver) ?? null;

  /* El webinar, si el filtro tiene uno solo: para el nombre de lo que se baja. */
  const w1 = f.webinar.length === 1 ? e.webinars.find((x) => x.id === f.webinar[0]) : undefined;

  function descargar() {
    const titulo = (id?: string) => e.webinars.find((w) => w.id === id)?.titulo ?? "";
    /* El teléfono y el país son de la persona: su contacto o, si no tiene, su lead. */
    const personas = new Map([...e.leads, ...e.contactos].map((p) => [p.id, p] as const));
    const filas: FilaDescarga[] = visibles.map((s) => {
      const v = estadoDeSesion(s);
      return {
        s, estado: v.texto, clases: clasesDe(s, v.desenlace), extra: [titulo(webinarDelFiltro(s)), momentoDe.get(s.id)?.texto ?? ""],
        persona: personas.get(s.contactoId ?? "") ?? personas.get(s.leadId ?? ""),
      };
    });
    /* Después van las columnas del CRM: la venta, lo cobrado, el origen y el perfil (lo que esta cuenta ve). */
    const ve = { ventas: puedeLeer(acceso, "ventas"), cobros: puedeLeer(acceso, "pagos") };
    const { tabla, personas: n } = tablaDeDescarga(filas, ["Webinar", "Momento"], crmDeDescarga(e, ve));
    const w = w1;
    bajarCSV(`agenda-${w ? `webinar-${diaUtm(w.fecha)}` : `${rango.desde}-a-${rango.hasta}`}.csv`, tabla);
    toast(`Se bajó la lista: ${num(n)} ${n === 1 ? "persona" : "personas"}, con teléfono, mail${ve.cobros ? ", venta, lo cobrado" : ""} y el resto de las columnas del CRM.`);
  }

  function guardar() {
    if (!form) return;
    if (!form.invitado.trim()) { toast("Poné a nombre de quién es la sesión.", "err"); return; }
    if (form.id) {
      /* Sólo lo que se cambió en el formulario: la fila entera pisaría lo que
         cargaron otros mientras tanto (el CRM, el webhook de Calendly). */
      const antes = e.sesiones.find((x) => x.id === form.id);
      const cambios = Object.fromEntries(Object.entries(form).filter(([k, v]) =>
        k !== "id" && JSON.stringify(v) !== JSON.stringify((antes as unknown as Record<string, unknown> | undefined)?.[k]))) as Partial<Sesion>;
      acciones.actualizarParcial<Sesion>("sesiones", form.id, cambios, `${form.tipo} — ${form.invitado}`);
      /* El nombre o el mail corregidos son de la persona: quedan corregidos
         en todos lados (el CRM, su ficha, sus ventas y su servicio). */
      const persona = antes?.contactoId ?? antes?.leadId;
      if (persona && ("invitado" in cambios || "email" in cambios)) {
        acciones.corregirPersona(persona, { nombre: cambios.invitado, email: cambios.email ?? undefined });
      }
      toast("Sesión actualizada.");
    } else {
      acciones.crear<Sesion>("sesiones", form, `${form.tipo} — ${form.invitado}`);
      toast(`Sesión agendada con ${form.invitado}.`);
    }
    setForm(null);
  }

  /* Para las que no son de venta: sólo si se hizo, no vino o se canceló. */
  function cambiarEstado(s: Sesion, nuevo: EstadoSesion) {
    acciones.actualizarParcial<Sesion>("sesiones", s.id, { estado: nuevo }, `${s.tipo} — ${s.invitado}`, `${s.invitado}: la sesión quedó como ${MARCA[nuevo]}.`);
    toast(`Marcada como ${MARCA[nuevo]}.`);
  }

  /* Cómo se llama cada marca: «no vino» y «canceló», con la palabra del Airtable. */
  const estadosDeLlamada = opcionesDelCrm(e.ajustes, "estadoLlamada");
  const nombreMarca: Record<EstadoSesion, string> = {
    agendada: "Agendada", hecha: HECHA,
    "no-show": estadoAutomatico({ estado: "no-show" }, estadosDeLlamada, false) || "No vino",
    cancelada: estadoAutomatico({ estado: "cancelada" }, estadosDeLlamada, false) || "Cancelada",
  };

  return (
    <div className="stack-5">
      <Card>
        {/* Todo en una fila: el título ya está arriba, en la barra de la app.
            Un desplegable de una sola opción no recorta nada: no se muestra. */}
        <div className="agenda-barra">
          <div className="buscador">
            <Input
              icono={<Search size={16} />} value={busca} onChange={(ev) => setBusca(ev.target.value)}
              placeholder="Buscar por nombre o email" aria-label="Buscar llamadas por invitado o email"
            />
          </div>
          <DateRangePicker
            value={rango} minDate={limites.min} maxDate={limites.max} futuro
            onApply={(r) => setRango(r, { pag: null })}
            footerNota="Por el día de la llamada · hora de Argentina"
          />
          <FiltroMulti etiqueta="Filtrar por estado de llamada" todos="Estado" valores={f.estado}
            opciones={conCuenta(opciones.estado, cuentas.estado)} onCambiar={(v) => filtrar("estado", v)} />
          {opciones.webinar.length > 0 && (
            <FiltroMulti etiqueta="Filtrar por webinar" todos="Webinar" valores={f.webinar}
              opciones={conCuenta(opciones.webinar, cuentas.webinar)} onCambiar={(v) => filtrar("webinar", v)} />
          )}
          {opciones.via.length > 1 && (
            <FiltroMulti etiqueta="Filtrar por vía (webinar, clase cero o Q&A)" todos="Vía" valores={f.via}
              opciones={conCuenta(opciones.via, cuentas.via)} onCambiar={(v) => filtrar("via", v)} />
          )}
          {momentoDe.size > 0 && (
            <FiltroMulti etiqueta="Filtrar por pre-webinar o del webinar" todos="Momento" valores={f.momento}
              opciones={conCuenta(opciones.momento, cuentas.momento)} onCambiar={(v) => filtrar("momento", v)} />
          )}
          <Filtro etiqueta="Filtrar por calificación" todos="Califica" valor={f.calificada[0] ?? ""}
            opciones={conCuenta(opciones.calificada, cuentas.calificada)} onCambiar={(v) => filtrar("calificada", v ? [v] : [])} />
          {opciones.tipo.length > 1 && (
            <FiltroMulti etiqueta="Filtrar por tipo de sesión" todos="Tipo" valores={f.tipo}
              opciones={conCuenta(opciones.tipo, cuentas.tipo)} onCambiar={(v) => filtrar("tipo", v)} />
          )}
          {opciones.anfitrion.length > 1 && (
            <FiltroMulti etiqueta="Filtrar por anfitrión" todos="Anfitrión" valores={f.anfitrion}
              opciones={conCuenta(opciones.anfitrion, cuentas.anfitrion)} onCambiar={(v) => filtrar("anfitrion", v)} />
          )}
          {opciones.canal.length > 1 && (
            <FiltroMulti etiqueta="Filtrar por canal" todos="Canal" valores={f.canal}
              opciones={conCuenta(opciones.canal, cuentas.canal)} onCambiar={(v) => filtrar("canal", v)} />
          )}
          {opciones.fuente.length > 1 && (
            <FiltroMulti etiqueta="Filtrar por fuente" todos="Fuente" valores={f.fuente}
              opciones={fuentesAOfrecer} onCambiar={(v) => filtrar("fuente", v)} />
          )}
          <span className="t-sm t-subtle t-num agenda-barra__cuenta"
            title={visibles.length > 1 ? (alReves ? "De la última a la primera" : "De la primera a la última") : undefined}>
            {num(visibles.length)} {visibles.length === 1 ? "llamada" : "llamadas"}
          </span>
          {hayFiltros && <IconButton etiqueta="Limpiar los filtros" onClick={limpiarFiltros}><X size={15} /></IconButton>}
          <CopiarLink />
          {/* Lo que se ve, en CSV: una fila por persona, con teléfono y mail (para un broadcast). */}
          {visibles.length > 0 && (
            <DescargarTranscripciones texto="Transcripciones" nombreArchivo={`transcripciones-${w1 ? `webinar-${diaUtm(w1.fecha)}` : `${rango.desde}-a-${rango.hasta}`}`}
              llamadas={visibles.map((s) => ({ sesionId: s.id, nombre: s.invitado, inicia: s.inicia, closer: s.anfitrion, estado: estadoDeSesion(s).texto, resultado: estadoDeSesion(s).desenlace, link: s.grabacion }))} />
          )}
          {visibles.length > 0 && (
            <Button sm variante="secondary" icono={<Download size={15} />} onClick={descargar}
              title="Baja en CSV las llamadas que ves (todas las páginas), una fila por persona, con teléfono y mail">
              Descargar
            </Button>
          )}
          {/* El director (o un dueño) le pasa las llamadas de un closer a otro. */}
          {puedePasar && visibles.some(sePuedePasar) && (
            <Button sm variante="secondary" icono={<ArrowRightLeft size={15} />} onClick={() => setPasando({ llamadas: visibles, lote: true })}
              title="Pasar las llamadas que ves, o algunas, de un closer a otro">
              Pasar llamadas
            </Button>
          )}
          {AGENDAR_A_MANO && <Button sm variante="primary" icono={<Plus size={15} />} onClick={() => setForm(VACIA(e.ajustes.tiposSesion[0] ?? "Sesión"))}>Agendar</Button>}
        </div>

        {parecidos && (
          <div className="aviso-tipo" role="status">
            <Search size={15} aria-hidden />
            <span>Nadie se llama «{busca.trim()}» tal cual: {visibles.length + fuera === 1 ? "es el más parecido" : "son los más parecidos"}.</span>
          </div>
        )}
        {fuera > 0 && (
          <div className="aviso-tipo" role="status">
            <CalendarDays size={15} aria-hidden />
            <span>Con estos filtros hay <strong>{fuera}</strong> {fuera === 1 ? "llamada más" : "llamadas más"} fuera del período que estás viendo.</span>
            <button type="button" className="link" onClick={verTodas}>Ver todas</button>
          </div>
        )}

        {visibles.length === 0 ? (
          <Empty
            icono={<CalendarDays size={22} />}
            titulo={hayFiltros ? "Ninguna llamada coincide" : rango.preset === "proximo" ? "No hay nada agendado" : "Nada para mostrar"}
            texto={hayFiltros
              ? "Probá con otro período o sacá algún filtro."
              : rango.preset === "proximo"
                ? "Cuando agendes una llamada va a aparecer acá, ordenada por día."
                : "No hay llamadas en este período. Probá con otro."}
            accion={hayFiltros
              ? <Button variante="secondary" onClick={limpiarFiltros}>Limpiar filtros</Button>
              : AGENDAR_A_MANO ? <Button variante="brand" icono={<Plus size={16} />} onClick={() => setForm(VACIA(e.ajustes.tiposSesion[0] ?? "Sesión"))}>Agendar una sesión</Button> : undefined}
          />
        ) : (
          <div ref={lista}>
            {enPagina.map(([dia, items]) => {
              const [a, m, n] = dia.split("-").map(Number);
              const d = new Date(a, m - 1, n);
              return (
                <div key={dia} className={`agenda-day${dia === hoy ? " agenda-day--hoy" : ""}`}>
                  <div className="agenda-day__label">
                    <div className="agenda-day__dow">{dia === hoy ? "Hoy" : DOW[d.getDay()]}</div>
                    <div className="agenda-day__num">{d.getDate()}</div>
                    <div className="t-sm t-subtle">{fechaLarga(d.toISOString()).split(" ").slice(1).join(" ")}</div>
                  </div>
                  <div className="stack-2">
                    {items.map((s) => { const ver = estadoDeSesion(s); return (
                      <div key={s.id} className={`agenda-item${ver.pasoA ? " agenda-item--paso" : ""}`} onClick={() => abrirLlamada(s) ?? setVer(s.id)} role="button" tabIndex={0}
                        onKeyDown={(ev) => { if (ev.key === "Enter") abrirLlamada(s) ?? setVer(s.id); }}>
                        <span className="agenda-item__hora">{hora(s.inicia)}</span>
                        <span className="agenda-item__quien">
                          <span className="truncate t-strong" style={{ display: "block", color: "var(--ink)" }}>
                            {s.invitado}
                            {/* La agenda calificada lleva su estrellita, a la derecha del
                                nombre; el porqué, al pasar el mouse. */}
                            {valorDe.calificada(s, personaDe(s)) === "si" && (
                              <span className="estrella-calificada" title={textoEvaluacion(evaluarAgenda(s, personaDe(s)))}>
                                <Star size={14} fill="currentColor" aria-label="Agenda calificada" />
                              </span>
                            )}
                          </span>
                          <span className="truncate t-sm t-subtle" style={{ display: "block" }}>{s.tipo} · {s.duracionMin} min</span>
                        </span>
                        <span className="agenda-item__cola">
                          <BadgeResell s={s} clase={ver.clase} />
                          <BadgeEmbudo s={s} />
                          <BadgePre m={momentoDe.get(s.id)} />
                          {/* Casi todas entran por Calendly: se avisa la que no. */}
                          {s.origen === "manual" && <Badge variante="neutral">Cargada a mano</Badge>}
                          {s.origen === "google" && <Badge variante="neutral">Google Calendar</Badge>}
                          {/* Los dos estados de la llamada de venta: se cambian acá con
                              un clic y cambian en el CRM, la ficha y el cierre del día. */}
                          <span onClick={(ev) => ev.stopPropagation()} onKeyDown={(ev) => ev.stopPropagation()} className="agenda-item__estados">
                            {ver.resell ? (
                              /* De resell o de testimonio: lo que se cargó en Resell, el mismo dato en los dos lados. */
                              <EstadoDeResell sesion={s} ver={ver} />
                            ) : ver.pasoA ? (
                              /* Se reprogramó: no falta cargar nada acá; la que vale es la otra. */
                              <>
                                <PasoA ver={ver} />
                                <EstadoDeLlamada ver={ver} />
                              </>
                            ) : ver.texto === EN_RESELL ? (
                              <EstadoDeLlamada ver={ver} />
                            ) : ver.deVenta ? (
                              <>
                                <EstadoEditable sesion={s} campo="estadoPreCall" vacio="Pre-Call" />
                                <EstadoEditable sesion={s} campo="estadoLlamada" />
                              </>
                            ) : (
                              <>
                                <EstadoDeLlamada ver={ver} />
                                {s.estado === "agendada" && (
                                  <>
                                    <IconButton etiqueta="Marcar como hecha" onClick={() => cambiarEstado(s, "hecha")}><Check size={15} /></IconButton>
                                    <IconButton etiqueta="Marcar que no vino" onClick={() => cambiarEstado(s, "no-show")}><X size={15} /></IconButton>
                                  </>
                                )}
                              </>
                            )}
                            <IconButton etiqueta="Editar" onClick={() => setForm({ ...s })}><Pencil size={15} /></IconButton>
                          </span>
                        </span>
                      </div>
                    ); })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* El mismo paginador de las tablas: pegado abajo mientras se recorren
            los días, para no tener que bajar hasta el final a cambiar de
            página. */}
        {paginas.length > 1 && (
          <div className="hk-paginador agenda-paginador">
            <span className="t-sm t-subtle t-num">
              {num(antes + 1)}–{num(antes + cuantas(enPagina))} de {num(visibles.length)}
            </span>
            <span className="spacer" />
            <button
              type="button" className="hk-btn hk-btn--ghost hk-btn--sm"
              disabled={pagina === 0} onClick={() => irAPagina(pagina - 1)}
            >
              <ArrowLeft size={15} />Anterior
            </button>
            <span className="t-sm t-muted">{pagina + 1} / {paginas.length}</span>
            <button
              type="button" className="hk-btn hk-btn--ghost hk-btn--sm"
              disabled={pagina >= paginas.length - 1} onClick={() => irAPagina(pagina + 1)}
            >
              Siguiente<ArrowRight size={15} />
            </button>
          </div>
        )}
      </Card>

      {!e.sesiones.some((s) => s.calendlyInvitadoUri) && (
        <Ayuda titulo="Las llamadas de Calendly entran solas" icono={<Link2 size={18} />}>
          Cada vez que alguien agende, cancele o no se presente, aparece acá en segundos, con el canal, los UTMs y
          lo que contestó en el formulario. Todavía no llegó ninguna.
        </Ayuda>
      )}

      {form && (
        <ModalForm
          abierto onCerrar={() => setForm(null)} onGuardar={guardar} ancho
          titulo={form.id ? "Editar sesión" : "Agendar sesión"}
          sub="Anotá con quién es, cuándo y de qué tipo."
          guardarTexto={form.id ? "Guardar cambios" : "Agendar"}
          puedeGuardar={form.invitado.trim().length > 0}
        >
          <div className="form-grid">
            <Field label="Con quién" ayuda="El nombre de la persona.">
              <Input value={form.invitado} onChange={(ev) => setForm({ ...form, invitado: ev.target.value })} placeholder="Martín Quiroga" autoFocus />
            </Field>
            <Field label="Email">
              <Input type="email" value={form.email ?? ""} onChange={(ev) => setForm({ ...form, email: ev.target.value })} placeholder="martin@gmail.com" />
            </Field>
            <Field label="Cuándo">
              <Input type="datetime-local" value={isoMinuto(form.inicia)} onChange={(ev) => setForm({ ...form, inicia: new Date(ev.target.value).toISOString() })} />
            </Field>
            <Field label="Duración" ayuda="En minutos.">
              <Input type="number" min={5} step={5} value={form.duracionMin} onChange={(ev) => setForm({ ...form, duracionMin: Number(ev.target.value) })} />
            </Field>
            <Field label="Tipo">
              <Select value={form.tipo} onChange={(ev) => setForm({ ...form, tipo: ev.target.value, titulo: ev.target.value })} opciones={e.ajustes.tiposSesion} />
            </Field>
            {/* Las de venta llevan sus dos estados, que se cambian desde la lista. */}
            {!esDeVenta(e, form) && (
              <Field label="Estado">
                <Select value={form.estado} onChange={(ev) => setForm({ ...form, estado: ev.target.value as EstadoSesion })}
                  opciones={(Object.keys(nombreMarca) as EstadoSesion[]).map((k) => ({ valor: k, texto: nombreMarca[k] }))} />
              </Field>
            )}
            <Field label="Lead asociado" span2 ayuda="Opcional. Si la sesión es con un lead, vinculalos para ver todo junto en su ficha.">
              <Select
                value={form.leadId ?? ""} onChange={(ev) => setForm({ ...form, leadId: ev.target.value || undefined })}
                placeholder="Sin vincular"
                opciones={e.leads.map((l) => ({ valor: l.id, texto: `${l.nombre} — ${l.email}` }))}
              />
            </Field>
            <Field label="Enlace de la reunión" span2>
              <Input value={form.enlace ?? ""} onChange={(ev) => setForm({ ...form, enlace: ev.target.value })} placeholder="https://meet.google.com/…" />
            </Field>
            <Field label="Notas" span2>
              <Textarea value={form.notas ?? ""} onChange={(ev) => setForm({ ...form, notas: ev.target.value })} rows={3} />
            </Field>
            <CamposExtra campos={e.campos} entidad="sesion" valores={form.extra} onChange={(k, v) => setForm({ ...form, extra: { ...form.extra, [k]: v } })} />
          </div>
        </ModalForm>
      )}

      {sesionVista && (
        <Drawer
          abierto onCerrar={() => setVer(null)} titulo={sesionVista.invitado}
          sub={`${sesionVista.tipo} · ${fechaLarga(sesionVista.inicia)} a las ${hora(sesionVista.inicia)}`}
          pie={
            <>
              {(sesionVista.contactoId || sesionVista.leadId) && (
                <Button variante="primary" icono={<UserRound size={16} />}
                  onClick={() => { const id = sesionVista.contactoId ?? sesionVista.leadId!; setVer(null); abrirFicha(id, "llamadas"); }}>
                  Ver la ficha
                </Button>
              )}
              {puedePasar && sePuedePasar(sesionVista) && (
                <Button variante="secondary" icono={<ArrowRightLeft size={16} />} onClick={() => setPasando({ llamadas: [sesionVista], lote: false })}>Pasar a otro closer</Button>
              )}
              <Button variante="secondary" icono={<Pencil size={16} />} onClick={() => { setForm({ ...sesionVista }); setVer(null); }}>Editar</Button>
              <Button variante="danger" icono={<Trash2 size={16} />} onClick={() => { setBorrar(sesionVista); setVer(null); }}>Eliminar</Button>
            </>
          }
        >
          <div className="stack-5">
            {estadoDeSesion(sesionVista).resell ? (
              <div className="row-wrap"><EstadoDeResell sesion={sesionVista} ver={estadoDeSesion(sesionVista)} grande /></div>
            ) : estadoDeSesion(sesionVista).pasoA ? (
              <div className="row-wrap">
                <EstadoDeLlamada ver={estadoDeSesion(sesionVista)} grande />
                <PasoA ver={estadoDeSesion(sesionVista)} />
              </div>
            ) : estadoDeSesion(sesionVista).deVenta ? (
              /* Los mismos dos estados del CRM y la ficha. */
              <div className="agenda-estados">
                <div>
                  <div className="t-label">Estado Pre-Call</div>
                  <EstadoEditable sesion={sesionVista} campo="estadoPreCall" vacio="Sin cargar" grande />
                </div>
                <div>
                  <div className="t-label">Estado de Llamada</div>
                  <EstadoEditable sesion={sesionVista} campo="estadoLlamada" grande />
                </div>
                {sesionVista.origen === "calendly" && <Badge variante="info"><Link2 size={13} />Calendly</Badge>}
              </div>
            ) : (
              <div className="row-wrap">
                <EstadoDeLlamada ver={estadoDeSesion(sesionVista)} grande />
                {sesionVista.origen === "calendly" && <Badge variante="info"><Link2 size={13} />Calendly</Badge>}
              </div>
            )}

            {!estadoDeSesion(sesionVista).deVenta && !estadoDeSesion(sesionVista).resell && sesionVista.estado === "agendada" && (
              <div>
                <div className="t-label" style={{ marginBottom: 10 }}>¿Cómo salió?</div>
                <div className="row-wrap">
                  <Button sm variante="secondary" icono={<Check size={15} />} onClick={() => cambiarEstado(sesionVista, "hecha")}>Se hizo</Button>
                  <Button sm variante="secondary" icono={<X size={15} />} onClick={() => cambiarEstado(sesionVista, "no-show")}>No vino</Button>
                  <Button sm variante="ghost" onClick={() => cambiarEstado(sesionVista, "cancelada")}>Se canceló</Button>
                </div>
              </div>
            )}

            <dl className="dl">
              <Dato label="Email">{sesionVista.email || "—"}</Dato>
              <Dato label="Duración">{sesionVista.duracionMin} min</Dato>
              <Dato label="Origen">{sesionVista.origen === "calendly" ? "Calendly" : sesionVista.origen === "google" ? "Google Calendar (la agendó el setter)" : "Cargada a mano"}</Dato>
              {sesionVista.canal && <Dato label="Agendó por">{ETIQUETA_CANAL[sesionVista.canal]}</Dato>}
              {(sesionVista.canal || sesionVista.utm) && <Dato label="Embudo"><BadgeEmbudo s={sesionVista} /></Dato>}
              {momentoDe.get(sesionVista.id) && (
                <Dato label="Momento">{momentoDe.get(sesionVista.id)!.id === "pre"
                  ? `Pre-webinar: agendó antes del ${momentoDe.get(sesionVista.id)!.titulo}` : `Del webinar: ${momentoDe.get(sesionVista.id)!.titulo}`}</Dato>
              )}
              <Dato label="Calificación">{textoEvaluacion(evaluarAgenda(sesionVista, personaDe(sesionVista)))}</Dato>
              {sesionVista.anfitrion && (
                <Dato label="La atiende">
                  {sesionVista.anfitrion}
                  {pasadaDe(sesionVista) && <> <Badge variante="info">Pasada a mano</Badge></>}
                </Dato>
              )}
              {/* Lo que Calendly sigue diciendo, y quién la pasó: no la vuelve a pisar. */}
              {(() => {
                const p = pasadaDe(sesionVista);
                return p ? (
                  <Dato label="Pasada">
                    {p.por || "Alguien"}{p.en ? ` · ${fechaHora(p.en)}` : ""}{p.calendly ? ` · en Calendly figura ${p.calendly}` : ""}
                  </Dato>
                ) : null;
              })()}
              {sesionVista.preCall && <Dato label="Pre-Call">{sesionVista.preCall}</Dato>}
              {sesionVista.objecion && <Dato label="Por qué no cerró">{sesionVista.objecion}</Dato>}
              {/* Calendly avisa la reprogramación como una cancelación de la vieja
                  más una agenda nueva que la referencia: las dos quedan
                  enlazadas, así se sigue la cadena en cualquier dirección. */}
              {(() => {
                const antes = sesionVista.reprogramadaDe ? e.sesiones.find((x) => x.id === sesionVista.reprogramadaDe) : undefined;
                return sesionVista.reprogramadaDe ? (
                  <Dato label="Reprogramada">
                    {antes
                      ? <button type="button" className="link" onClick={() => setVer(antes.id)}>Antes era el {fechaHora(antes.inicia)}</button>
                      : "Sí, de una agenda anterior"}
                  </Dato>
                ) : null;
              })()}
              {(() => {
                const despues = e.sesiones.find((x) => x.reprogramadaDe === sesionVista.id);
                return despues ? (
                  <Dato label="Se reprogramó">
                    <button type="button" className="link" onClick={() => setVer(despues.id)}>Para el {fechaHora(despues.inicia)}</button>
                  </Dato>
                ) : null;
              })()}
              {sesionVista.motivoCancelacion && <Dato label="Por qué se canceló">{sesionVista.motivoCancelacion}</Dato>}
              <Dato label="Creada">{relativo(sesionVista.creadoEn)}</Dato>
              {sesionVista.leadId && (() => {
                const lead = e.leads.find((l) => l.id === sesionVista.leadId);
                const etapa = e.etapas.find((x) => x.id === lead?.etapaId)?.nombre;
                return <Dato label="Lead">{lead ? `${lead.nombre}${etapa ? ` · ${etapa}` : ""}` : "—"}</Dato>;
              })()}
              <DatosExtra campos={e.campos} entidad="sesion" valores={sesionVista.extra} />
            </dl>

            {(sesionVista.contactoId || sesionVista.utm) && (
              <Origen
                contacto={e.contactos.find((c) => c.id === sesionVista.contactoId)}
                utmAgenda={sesionVista.utm}
              />
            )}

            {sesionVista.respuestas && sesionVista.respuestas.length > 0 && (
              <div>
                <div className="t-label" style={{ marginBottom: 12 }}>Lo que contestó al agendar</div>
                {/* Pregunta arriba, respuesta abajo: las preguntas del formulario son
                    largas y en la columna de etiquetas se partían en cuatro renglones. */}
                <div className="stack-3">
                  {sesionVista.respuestas.map((q) => (
                    <div key={q.pregunta}>
                      <div className="t-sm t-subtle">{q.pregunta}</div>
                      <div className="t-body">{q.respuesta}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {sesionVista.enlace && (
              <a href={sesionVista.enlace} target="_blank" rel="noreferrer">
                <Button variante="secondary" icono={<ExternalLink size={16} />}>Abrir la reunión</Button>
              </a>
            )}

            {sesionVista.notas && (
              <div>
                <div className="t-label" style={{ marginBottom: 8 }}>Notas</div>
                <p className="t-body t-muted" style={{ whiteSpace: "pre-wrap" }}>{sesionVista.notas}</p>
              </div>
            )}
          </div>
        </Drawer>
      )}

      {pasando && <PasarLlamadas llamadas={pasando.llamadas} lote={pasando.lote} onCerrar={() => setPasando(null)} />}

      <Confirmar
        abierto={borrar !== null} onCerrar={() => setBorrar(null)}
        titulo="¿Eliminar esta sesión?"
        texto={`Se borra la sesión con ${borrar?.invitado}. Esto no se puede deshacer.`}
        onConfirmar={() => { if (borrar) { acciones.eliminar("sesiones", borrar.id, `${borrar.tipo} — ${borrar.invitado}`); toast("Sesión eliminada."); } }}
      />
    </div>
  );
}

/* De qué embudo vino la llamada, por los UTMs de la agenda: "Webinar 23-09 ·
   EnVivo", "Webinar 23-09 · PostWebinar", "VSL · YouTube"… Un link
   viejo del webinar (sin EnVivo ni PostWebinar) va en amarillo. Sin canal
   ni UTMs (una llamada cargada a mano) no muestra nada. */
function BadgeEmbudo({ s }: { s: Sesion }) {
  if (!s.canal && !s.utm) return null;
  const e = embudoDe({ canal: s.canal, utm: s.utm });
  const variante = e.link === "viejo" ? "warning" : e.link ? "accent" : "neutral";
  return (
    <span title={e.utm || "Sin UTMs"}>
      <Badge variante={variante}>{e.texto}{e.link ? ` · ${e.link === "viejo" ? "link viejo" : e.link}` : ""}</Badge>
    </span>
  );
}

/* «Pre-webinar» al lado del embudo (Santi, 02/12): la llamada se agendó antes del webinar que le toca a la persona, aunque el
   link diga «vivo» o «seguimiento» (los closers reusan el de un webinar viejo). Las del webinar no llevan nada: son las de siempre. */
function BadgePre({ m }: { m?: MomentoWebinar }) {
  if (m?.id !== "pre") return null;
  return <span title={`Agendó antes de que empezara el ${m.titulo}`}><Badge variante="warning">Pre-webinar</Badge></span>;
}
