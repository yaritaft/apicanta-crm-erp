"use client";

import { ajusteDeLoCargadoDespues, anotarEnElConteo, type CargadoDespues } from "./cargado-despues-de-contar";
import { useCallback, useSyncExternalStore } from "react";
import type {
  AccionActividad, Actividad, Ad, AdInsight, Adset, Ajustes, Alumno, Campaign,
  Contacto, Devolucion, ProveedorPasarela,
  Adjunto, Arqueo, Campania, CampoPersonalizado, Comentario, Comprobante, Reaccion, Cuota, EntidadNombre, EstadoApp, Etapa, ID,
  Lead, Meta, Moneda, Movimiento, OpcionCrm, OportunidadCrm, Pago, Reporte, Sesion, Venta, Webinar,
} from "./types";
import type { CampoOpcionesCrm, ChatLectura, ConfigSeguimiento, FotoPerfil, GrupoWppResumen, Resell, RevisionCv, SeguimientoAlumno, Testimonio } from "./types";
import { lecturaAlLeer, recibidosAlLlegar } from "./chat-equipo";
import { configSeguimiento, conDiasDeContacto, listaConOpcionNueva, seguimientoVacio } from "./seguimiento";
import { hayQueAnotar, pasoDeCambio } from "./historial-seguimiento";
import { LISTAS_POR_DEFECTO, listasCs, resellNormal, retiroDelTestimonioAgendado, seguimientoCompleto, siguienteNumero, testimonioNormal } from "./clientes-cs";
import { revisionCvNormal } from "./revision-cv";
import type { BajaSoftware, ListasCs, PagadoPorFuera } from "./types";
import { cierrePorFuera, tienePagadoPorFuera } from "./pagado-por-fuera";
import type { EsquemaPago, EstadoSeguimientoCobro, NotaCobro, SeguimientoCobro, EstadoTraspaso, EtapaServicio, ExtraLiquidacion, Gasto, GastoRecurrente, ID as IdMiembro, Liquidacion, MiembroEquipo, ResultadoLiquidacion, TipoCuenta, Traspaso } from "./types";
import { alDesmarcar, gastoDelPago, type PagoARegistrar } from "./pagos-liquidacion";
import { cobroDeLaLlegada, conciliarPuntas, esMotivoDeMovimiento, motivoDelMovimiento, paseDelCobro, paseDelDeposito, paseDesdeCobro, porQueNoEsMovimiento, rutaDe, type Punta } from "./traspasos";
import { gastoAprobado, loPagaLaLiquidacion, plantillasDesdeGastos } from "./gastos-recurrentes";
import { cobrosAnulados, NOTA_ANULADO } from "./mercury";
import { MOTIVO_ANULADO } from "./motivos";
import { bolsilloDe, gastoQueManda, sincronizarDescuentos } from "./bolsillo";
import { categoriaDe } from "./gastos";
import { esPagoDeTarjeta, problemaDelReparto, type CompraDeTarjeta } from "./reparto-tarjeta";
import { conAdelantoEnExtra, conExtraEnMes, conPagadoPorFuera, historialParaFinanzas, mismasTasas, mismoHistorial, nombrePeriodo, sinExtraEnLiquidacion, tasaParaFinanzas, tasasPorServicio } from "./honorarios";
import { sinConfirmarSiCambio } from "./reglas";
import { diaDeNegocio } from "./dia-negocio";
import {
  alumnoConLaCompra, alumnoDeVenta, alumnoSinVentaConLaCompra, cuotaMensualDeVenta, etapaDelAlumno, etapaInicialDeServicio, etapasDeServicio,
  personaDeVenta, planDeVenta, sinVentaPendiente,
} from "./alumnos";
import { pagoDesdeMovimiento, tasaEstimada } from "./conciliacion";
import { candadoDeCobro, puedeCompletarMonedaLocal } from "./candado-cobro";
import { camposDeMonedaLocal, enSuMoneda } from "./moneda-local";
import { cobrosConOtraTasa, conTasa } from "./finanzas";
import { ventasParaAtar, webinarNuevoDeProyecto, webinarsQueFaltan } from "./atar-webinars";
import { caracteristicaDePago, estadoDespuesDeImportar, montoArsDe, tipoVentaDePago, type ResultadoImport } from "./angelo";
import { claveEmail, completar } from "./contactos";
import { COBRAN_COMISION, comisionDelEnvio, feeConBrutoEnOtraMoneda, feeDelPago, feeDesconocido, parcheDeCobro, type ParcheDeCobro } from "./completar-cobros";
import { construirSemilla, estadoVacio } from "./seed";
import { estadoDesdeTablas, traerCostosWpp, traerGruposWpp, traerRegistrosPorWebinar, traerTabla } from "./estado-desde-tablas";
import { hayNube, nube, tablaFaltante, TABLAS, TABLAS_DE_DUENOS, TABLAS_OPCIONALES } from "./supabase";
import { idAd, idAdset, idCampaign } from "./meta";
import { entraEnTabla, esCompra, opcionesDe, tablasDe, ventaEsDeLlamada } from "./crm";
import { etapaTrasEventos, eventosDeLlamada, leadDeSesion, type EventoEtapa } from "./etapas-auto";
import { estadoDeAgenda, marcaDeAgenda, opcionDeCompraPara, preguntaDe } from "./estados";
import { personaDe } from "./persona";
import { buscarMismaPersona, conOtroEmail, palabrasDelNombre, type PlanSeparar, type PlanUnificar } from "./duplicados";
import type { OtroCamino } from "./pendientes-conciliar";
import { extraConCorreccion, tituloPerfil, type CampoPerfil } from "./perfil";
import { puedeCargarDevolucion, puedeDarDeBaja, puedeEditar, TIPOS_POR_DEFECTO, type MiAcceso } from "./permisos";
import { esDevolucionConfirmada } from "./devoluciones";
import { esIncobrable, notasDeIncobrable, notasSinIncobrable } from "./cuota-incobrable";
import { cuotasARepartir, problemaDelPlan, totalARepartir, type CuotaDePlan } from "./plan-de-cuotas";
import { textoDeSeguimiento } from "./cobranza-seguimiento";
import { atarPropuesta, conciliarReembolsos, quienDelReembolso, type ReembolsoCrudo, type ResultadoReembolsos } from "./reembolsos";
import { porcentajeDelSetterMarcado, setterDeAgendas, type AgendaSinPersona } from "./setter-agendas";
import { paseDeLaVenta, responsableTrasPase } from "./pasar-llamadas";
import { rearmarPlan } from "./cambio-de-plan";
import { planParaCompletar, problemaDeCompletar, FOLLOW_UP_AL_COMPLETAR, reservaCerradaPorIncobrable, saleDeReserva } from "./reservas";
import { estadoPorFollowUp } from "./situacion-alumno";
import { CLAVE_CUOTAS_DE_LA_BAJA, CLAVE_ESTADO_ANTES_DE_LA_BAJA, esVentaDeBaja } from "./contratos-de-baja";
import { anotarRechazo, motivoDeLaBase, olvidarRechazo } from "./rechazos";
import { conLoQueVuelve, cubiertoDeCuota, estadoSegunLoCubierto, MARCA_VUELVE_A_PAGAR, puedeDeshacerVolverAPagar, puedeVolverAPagar, vuelveAPagarDe, cubiertoPorCuota } from "./vuelve-a-pagar";
import { EscriturasRecientes, FichasConocidas, TABLAS_POR_CAMPO } from "./escrituras-recientes";
import { almacenDelNavegador, copiaSirve, firmaDePermisos, sinLoReservado, VERSION_COPIA, type AlmacenDeCopia, type Copia } from "./copia-local";
import {
  cambiosDeChequeo, conChequeo, conComprobanteNuevo, puedeCambiarComprobante, puedeUsarCasillero,
  quienEs, quienFirma, ROL_DE_CASILLERO, sinColumnasDelControl, type CasilleroChequeo, type VeredictoChequeo,
} from "./control-cobros";

const CLAVE = "apicanta.erp.v1";

/* ------------------------------------------------------------------
   Motor de datos.

   La memoria es la fuente de verdad para dibujar: todas las pantallas
   leen de forma sincronica y responden al instante. Debajo hay dos
   destinos posibles, y la app no se entera de cual esta activo:

   - Sin variables de Supabase: persiste en el navegador.
   - Con variables: carga de la nube al arrancar y empuja cada cambio
     en segundo plano, con una cola que reintenta.
------------------------------------------------------------------- */

let estado: EstadoApp | null = null;
const oyentes = new Set<() => void>();

export type EstadoSync = "local" | "cargando" | "listo" | "guardando" | "error";
let sync: EstadoSync = hayNube ? "cargando" : "local";
let ultimoError = "";

/* useSyncExternalStore compara por identidad: si devolvieramos un objeto
   nuevo en cada lectura, React entraria en bucle. Se rehace solo al cambiar. */
let vistaSync: { estado: EstadoSync; error: string } = { estado: sync, error: "" };
const VISTA_SERVIDOR: { estado: EstadoSync; error: string } = { estado: "local", error: "" };

export const estadoSync = () => sync;
/** Los ids de los resells en memoria: para saber cuáles se borraron en la base (components/cs/ResellsEnVivo.tsx). */
export const snapshotDeResells = (): ID[] => (snapshot().resells ?? []).map((r) => r.id);
export const errorSync = () => ultimoError;
/* Lo mínimo del store para las acciones que viven en su propio archivo (lib/tareas/acciones.ts): leer, guardar en memoria y mandar a la base. */
export const nucleo = {
  snapshot: (): EstadoApp => snapshot(),
  guardar: (e: EstadoApp) => guardar(e),
  empujar: (op: Op) => empujar(op),
  llegoDeLaBase: (tabla: string, filas: { id: ID }[], borrados: ID[]) => llegoDeLaBase(tabla, filas, borrados),
};

function marcar(s: EstadoSync, error = "") {
  if (s === sync && error === ultimoError) return;
  sync = s;
  ultimoError = error;
  vistaSync = { estado: s, error };
  oyentes.forEach((f) => f());
}

/* ---------- almacenamiento local ----------
   Sin la nube, el navegador guarda todo: es lo único que hay.

   Con la nube guarda una copia para tener algo que mirar al abrir, mientras
   llega la base (lib/copia-local.ts). Esa copia:
   - se muestra recién cuando se sabe quién entró y que ve lo mismo que
     cuando se guardó;
   - se muestra diciendo de cuándo es (components/shell/AvisoCopia.tsx);
   - es para mirar: hasta que llegue la base no se guarda ningún cambio
     (ver empujar). Un cambio hecho sobre un dato viejo pisaría el nuevo. */

/* Las copias de antes, en localStorage: se borran. */
const CLAVE_NUBE = "apicanta.erp.nube.v1";

/* Con qué se dibuja antes de leer nada: sin la nube, la demo (la semilla);
   con la nube, vacío mientras carga: la semilla son personas y ventas
   inventadas, y se veían unos segundos como si fueran del equipo. */
function inicial(): EstadoApp {
  return hayNube ? { ...estadoVacio(), actividad: [] } : construirSemilla();
}

/* Lo guardado en este navegador encima de `base`: completa lo que le falte (una copia de una versión anterior). */
const completarEstado = (guardado: Partial<EstadoApp>): EstadoApp => {
  const base = inicial();
  return {
    ...base,
    ...guardado,
    ajustes: { ...base.ajustes, ...(guardado.ajustes ?? {}) },
    etapas: guardado.etapas?.length ? guardado.etapas : base.etapas,
  };
};

function leerLocal(): EstadoApp {
  if (typeof window === "undefined") return inicial();
  try {
    if (hayNube) {
      window.localStorage.removeItem(CLAVE);
      window.localStorage.removeItem(CLAVE_NUBE);
      return inicial();
    }
    const crudo = window.localStorage.getItem(CLAVE);
    return crudo ? completarEstado(JSON.parse(crudo) as EstadoApp) : inicial();
  } catch {
    return inicial();
  }
}

let almacen: AlmacenDeCopia | null = hayNube && typeof window !== "undefined" ? almacenDelNavegador() : null;
/** Para las pruebas: otro lugar donde guardar la copia. */
export function usarAlmacenDeCopia(a: AlmacenDeCopia | null) { almacen = a; }

/* De quién son los datos que hay en memoria (el id de Supabase). */
let duenoDeLosDatos: string | null = null;
/* La copia leída, a la espera de saber si esta cuenta sigue viendo lo mismo. */
let copiaLeida: Copia | null = null;
/* La copia que se está mostrando. Deja de estarlo apenas llega la base. */
let copiaEnPantalla: { traidoEn: number; estado: EstadoApp } | null = null;

/** Si lo que se ve es la copia de este navegador, de cuándo es. null: son los datos de la base (o todavía no hay nada). */
export const copiaALaVista = (): { traidoEn: number } | null => copiaEnPantalla;
export function useCopiaALaVista(): { traidoEn: number } | null {
  return useSyncExternalStore(suscribir, copiaALaVista, () => null);
}

/* Al salir se borra la copia, y hasta que la página se recarga no se vuelve
   a escribir: lo que vio esta sesión no queda para el que entre después. */
let sinCopia = false;

export async function olvidarCopiaLocal(): Promise<void> {
  sinCopia = true;
  await borrarCopia();
}

async function borrarCopia(): Promise<void> {
  copiaLeida = null;
  ultimaEscritura = null;
  escritas.clear();
  if (typeof window === "undefined") return;
  window.clearTimeout(relojDeCopia);
  relojDeCopia = undefined;
  try { window.localStorage.removeItem(CLAVE_NUBE); } catch { /* modo privado */ }
  /* Lo que se estuviera escribiendo termina antes: el borrado va último. */
  try { await almacen?.borrar(); } catch { /* sin permiso para usarla: tampoco hay copia */ }
}

/* Busca la copia de quien entró. La base se pide al mismo tiempo: si contesta antes, la copia no se usa. */
async function buscarCopia(uid: string): Promise<void> {
  if (!almacen || sinCopia || ultimaCarga > 0 || copiaEnPantalla) return;
  try {
    const copia = await almacen.leer((m) => copiaSirve(m, uid, Date.now()));
    if (sinCopia || duenoDeLosDatos !== uid) return;
    copiaLeida = copia;
    mostrarCopia();
  } catch { /* sin copia: se espera a la base */ }
}

function mostrarCopia(): void {
  if (!copiaLeida || !acceso || ultimaCarga > 0 || sinCopia) return;
  const { meta, datos } = copiaLeida;
  copiaLeida = null;
  /* Le cambiaron los permisos: lo guardado puede tener cosas que ya no le toca ver. */
  if (meta.permisos !== firmaDePermisos(acceso)) { void borrarCopia(); return; }
  estado = completarEstado(datos);
  copiaEnPantalla = { traidoEn: meta.traidoEn, estado };
  oyentes.forEach((f) => f());
}

/* Lo que se tocó mirando la copia no se guardó: la pantalla vuelve a como estaba. Después de la acción, que cambia la memoria y recién ahí
   manda a la base (a veces varias cosas seguidas). */
function volverALaCopia(): void {
  queueMicrotask(() => {
    if (!copiaEnPantalla || estado === copiaEnPantalla.estado) return;
    estado = copiaEnPantalla.estado;
    oyentes.forEach((f) => f());
  });
}

/* La copia se escribe un momento después de cada cambio (varios seguidos van juntos) y sólo con lo que cambió (cada colección es un objeto nuevo cuando cambia). */
const ESPERA_DE_COPIA = 1_500;
let relojDeCopia: number | undefined;
let ultimaEscritura: string | null = null;
const escritas = new Map<string, unknown>();
let escribiendoCopia: Promise<void> = Promise.resolve();

function programarCopia(espera = ESPERA_DE_COPIA): void {
  if (typeof window === "undefined" || !almacen || sinCopia || ultimaCarga === 0 || relojDeCopia !== undefined) return;
  relojDeCopia = window.setTimeout(() => {
    relojDeCopia = undefined;
    /* Lo que la base todavía no tiene no va a la copia: si no entrara, al abrir se vería como guardado. */
    if (cola.length > 0 || drenando) { programarCopia(500); return; }
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(() => { void guardarCopiaYa(); }, { timeout: 5_000 });
    else void guardarCopiaYa();
  }, espera);
}

/** Escribe la copia ahora, si hay algo para escribir. Lo llama el Shell cuando la pestaña se esconde (puede ser que la estén cerrando). */
export function guardarCopiaYa(): Promise<void> {
  escribiendoCopia = escribiendoCopia.then(escribirCopia);
  return escribiendoCopia;
}

async function escribirCopia(): Promise<void> {
  const e = estado;
  if (!almacen || sinCopia || !e || !acceso || !duenoDeLosDatos || ultimaCarga === 0 || copiaEnPantalla || cola.length > 0 || drenando) return;
  const cambio = (k: string) => escritas.get(k) !== e[k as keyof EstadoApp];
  if (ultimaEscritura && copiadaEn === ultimaCarga && !Object.keys(e).some(cambio)) return;
  const escritura = nuevoId("copia"), traidoEn = ultimaCarga;
  try {
    const quedo = await almacen.escribir(
      { version: VERSION_COPIA, uid: duenoDeLosDatos, permisos: firmaDePermisos(acceso), traidoEn, escritura },
      ultimaEscritura, sinLoReservado(e), cambio,
    );
    if (sinCopia) { await borrarCopia(); return; }
    if (!quedo) return;
    ultimaEscritura = escritura;
    copiadaEn = traidoEn;
    escritas.clear();
    for (const [k, v] of Object.entries(e)) escritas.set(k, v);
  } catch {
    /* Sin lugar o sin permiso: mejor sin copia que con una vieja. */
    await borrarCopia();
  }
}
let copiadaEn = 0;

function escribirLocal(e: EstadoApp) {
  if (typeof window === "undefined") return;
  if (hayNube) { programarCopia(); return; }
  try {
    window.localStorage.setItem(CLAVE, JSON.stringify(e));
  } catch {
    /* Cuota llena: seguimos en memoria para no cortar la sesion. */
  }
}

function guardar(siguiente: EstadoApp) {
  estado = siguiente;
  escribirLocal(siguiente);
  oyentes.forEach((f) => f());
}

function snapshot(): EstadoApp {
  if (estado === null) estado = leerLocal();
  return estado;
}

let SERVIDOR_CACHE: EstadoApp | null = null;
const snapshotServidor = (): EstadoApp =>
  SERVIDOR_CACHE ?? (SERVIDOR_CACHE = inicial());

function suscribir(f: () => void) {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
}

export function useEstado(): EstadoApp {
  return useSyncExternalStore(suscribir, snapshot, snapshotServidor);
}

export function useSelector<T>(sel: (e: EstadoApp) => T): T {
  return sel(useEstado());
}

export function useSync(): { estado: EstadoSync; error: string } {
  return useSyncExternalStore(suscribir, () => vistaSync, () => VISTA_SERVIDOR);
}

/* ---------- errores de la nube ---------- */

const SIN_ACCESO = "Tu usuario no tiene acceso a estos datos. Pedí que te agreguen al equipo.";

/* 42501 es la violacion de RLS de Postgres. Sin traducirlo llega a la barra
   lateral como "new row violates row-level security policy for table...",
   que no le dice nada a nadie y encima suena a que se rompio algo. */
function errorDeTabla(tabla: string, e: { message: string; code?: string }): Error {
  if (e.code === "42501") return new Error(SIN_ACCESO);
  return new Error(`${tabla}: ${e.message}`);
}

/* ---------- cola de escritura hacia la nube ---------- */

type Op =
  /* `sacadas` son las columnas que se quitaron por no existir todavia en la
     tabla. Se guarda para no reintentar en loop la misma. */
  /* `soloNuevas`: lo que trae una importación. Es la clave con la que se sabe si ya estaba («id», «proveedor,referencia»): lo que ya está
     en la base se deja como está. Aldana, 16/12: una pestaña sin los datos cargados sincronizó, creyó que todo era nuevo y devolvió a
     «por confirmar» devoluciones ya confirmadas, que dejaron de restar en un mes cerrado. */
  | { tipo: "upsert"; tabla: string; filas: unknown[]; sacadas?: Set<string>; soloNuevas?: string }
  /* Sólo las columnas que cambiaron (null borra el dato), las mismas en
     todas esas filas. Para filas que también escribe el servidor, como las
     llamadas que trae Calendly: un upsert con la copia entera de esta
     pestaña podría pisar lo que el webhook acaba de cambiar. */
  /* `entera`: la ficha completa de la que salieron esos cambios (TABLAS_POR_CAMPO), por si en la base ya no está. */
  | { tipo: "update"; tabla: string; ids: ID[]; cambios: Record<string, unknown>; sacadas?: Set<string>; entera?: Record<string, unknown> }
  | { tipo: "delete"; tabla: string; ids: ID[] };

/* PostgREST avisa con PGRST204 que la fila trae una columna que la tabla no
   tiene (y Postgres con 42703 si la consulta llego hasta el). Pasa en la
   ventana entre que se despliega un modelo nuevo y se corre su ALTER.

   Sin esto, el primer lead que alguien guarde en esa ventana deja la cola
   trabada, y la app dice "No se pudo guardar" para TODO — no para la columna
   nueva. Una tabla que falta ya se toleraba; una columna que falta rompia
   igual de feo y no estaba contemplada. */
function columnaFaltante(e: { code?: string; message?: string } | null): string | null {
  if (!e) return null;
  if (e.code !== "PGRST204" && e.code !== "42703") return null;
  const m = /'([^']+)'|"([^"]+)"/.exec(e.message ?? "");
  return m ? (m[1] ?? m[2] ?? null) : null;
}

const cola: Op[] = [];
let drenando = false;
/* Lo que se escribió hace instantes y lo último que se sabe de cada ficha (lib/escrituras-recientes.ts): que una lectura que salió
   antes no deshaga un cambio, y que a la base vaya sólo lo que cambió. */
const recientes = new EscriturasRecientes();
const conocidas = new FichasConocidas();

/** TODA lectura de la base que después entra a la memoria pasa por acá: devuelve lo mismo que la consulta, con lo que se cambió en
 *  esta pestaña mientras viajaba puesto encima. `completa` si trae la tabla entera. */
export async function leerDeLaNube<T = unknown>(
  tabla: string, pedir: () => PromiseLike<{ data: unknown; error: unknown }>, { completa = false } = {},
): Promise<{ data: T | null; error: unknown }> {
  const lectura = recientes.empezarLectura();
  try {
    const { data, error } = await pedir();
    if (error || !data) return { data: null, error };
    const filas = recientes.ponerEncima(lectura, tabla, Array.isArray(data) ? data : [data], completa);
    return { data: (Array.isArray(data) ? filas : filas[0] ?? null) as T | null, error: null };
  } finally { recientes.terminarLectura(lectura); }
}

/* Las tablas opcionales que la base todavía no tiene (falta correr su SQL):
   mientras tanto lo que se carga vive sólo en este navegador, y las pantallas
   que guardan plata lo avisan (una devolución que no se guarda no puede
   pasar de largo). */
const sinCrear = new Set<string>();
export const tablaSinCrear = (tabla: string): boolean => sinCrear.has(tabla);

/* ¿Hay un cambio de esta fila que todavía no llegó a la base? Mientras lo
   haya, lo que avisa Realtime de ella es más viejo que lo que está en
   pantalla: no se aplica (llega otro aviso cuando se termine de escribir). */
export function escrituraPendiente(tabla: string, id: ID): boolean {
  return cola.some((op) => op.tabla === tabla && (
    op.tipo === "upsert" ? (op.filas as { id?: ID }[]).some((f) => f.id === id) : op.ids.includes(id)));
}

/** Espera a que lo cargado llegue a la base (la cola vacía), hasta `topeMs`. true si llegó.
    Para lo que el servidor tiene que leer enseguida (el contrato de una venta recién cargada). */
export async function esperarGuardado(topeMs = 15_000): Promise<boolean> {
  const hasta = Date.now() + topeMs;
  while (Date.now() < hasta) {
    if (cola.length === 0 && !drenando) return true;
    await new Promise((listo) => setTimeout(listo, 250));
  }
  return cola.length === 0 && !drenando;
}

/* ---------- quién escribe ----------
   El Shell avisa quién está usando la app (lib/acceso.ts, fijarAcceso). Con
   eso la cola no manda lo que la base va a rechazar por su tipo de cuenta
   (supabase/tipos-cuenta.sql): se avisa y se vuelve a traer todo, así la
   pantalla muestra lo que de verdad quedó. Mientras no se sabe quién es,
   manda todo y decide la base. */
let acceso: MiAcceso | null = null;
export function fijarAcceso(a: MiAcceso | null) {
  acceso = a;
  if (!a) return;
  mostrarCopia();
  programarCopia();
}

/* Lo que la cuenta puede editar; mientras no se sabe quién es, todo (decide
   la base). Lo usan los cambios que un gesto hace solo en otras tablas: la
   etapa del lead, la llamada de la que salió una venta, el nombre corregido
   en todos lados. Si la cuenta no edita esa tabla, se saltean en silencio:
   quien carga una venta desde Administración no tiene por qué ver un error
   por la llamada del CRM, que no es suya. Lo que la persona cambia a
   propósito sí pasa por empujar(), que avisa si no se puede. */
const puedo = (tabla: string) => !acceso || puedeEditar(acceso, tabla);

/* Un depósito, una sola decisión (lib/traspasos.ts): el pase que acaba de cambiar acomoda al cobro que es su llegada, para que la Caja y
   Conciliación no digan cosas distintas del mismo depósito.
     · confirmado  → el cobro pendiente sale de la bandeja con el motivo; el que ya estaba sin venta por esto actualiza el motivo (si se
       corrigió de dónde salió);
     · ya no cuenta (descartado, vuelto a «por confirmar» o borrado) → el cobro que estaba sin venta POR ESTO vuelve a la bandeja. El que
       tiene un motivo escrito por una persona no se toca.
   Quien no edita los cobros (no es de Finanzas) no los mueve desde acá. */
function acomodarCobroDelPase(t: Traspaso): void {
  if (!puedo("movimientos")) return;
  const e = snapshot();
  const cobro = cobroDeLaLlegada(e.movimientos, t);
  if (!cobro || cobro.estado === "conciliado") return;
  if (t.estado === "confirmado") {
    const motivo = motivoDelMovimiento(e, t);
    if (cobro.estado === "pendiente") acciones.marcarMovimiento(cobro.id, "ignorado", motivo);
    else if (esMotivoDeMovimiento(cobro.motivo) && cobro.motivo !== motivo) acciones.cambiarMotivoDeMovimiento(cobro.id, motivo);
    return;
  }
  /* Otro pase del mismo depósito que sí cuenta (uno cargado a mano encima de uno descartado) sigue explicando el cobro. */
  const otroQueCuenta = (e.traspasos ?? []).some((x) => x.id !== t.id && x.estado === "confirmado" && x.llegadaRef === t.llegadaRef);
  if (cobro.estado === "ignorado" && esMotivoDeMovimiento(cobro.motivo) && !otroQueCuenta) acciones.marcarMovimiento(cobro.id, "pendiente");
}

/* ---------- quién es ----------
   El correo de la sesión. El control de los cobros anota quién cargó y quién
   chequeó cada uno: la base lo sella con la misma sesión (supabase/control-
   cruzado.sql) y acá se pone igual, para que se vea al instante sin esperar a
   volver a leer. Sin nube nadie inicia sesión: va el «Responsable» de Ajustes. */
let correoDeSesion: string | null = null;
/* El nombre en Accesos de quien no está en Equipo (los dueños). Esa lista la
   leen sólo los dueños: para el resto la base no devuelve nada, y alcanza con Equipo. */
let nombreEnAccesos: string | null = null;
function fijarSesion(correo: string | null) {
  if (correo === correoDeSesion) return;
  correoDeSesion = correo;
  nombreEnAccesos = null;
  if (!correo || !nube) return;
  void nube.from("usuarios_permitidos").select("nombre").eq("email", correo).maybeSingle().then(({ data }) => {
    if (correoDeSesion === correo) nombreEnAccesos = (data as { nombre?: string } | null)?.nombre?.trim() || null;
  });
}
if (nube && typeof window !== "undefined") {
  void nube.auth.getSession().then(({ data }) => fijarSesion(data.session?.user?.email?.toLowerCase() ?? null));
  nube.auth.onAuthStateChange((_evento, sesion) => fijarSesion(sesion?.user?.email?.toLowerCase() ?? null));
}
const quienSoy = (e: EstadoApp): string => correoDeSesion ?? (e.ajustes.responsable || "Apicanta");
/* Quién firma la actividad: quien entró (control-cobros.ts → quienFirma). */
const firma = (e: EstadoApp): string => quienFirma(e.equipo, correoDeSesion, nombreEnAccesos, e.ajustes.responsable);
/** Con qué nombre firma la sesión las notas y marcas (para saber cuáles son propias). */
export const miFirma = (e: EstadoApp): string => firma(e);
/* Cómo se lee en la actividad: el nombre que tiene en Equipo, no el correo. */
const nombreDeQuien = (e: EstadoApp, por: string): string => quienEs(e.equipo, por) || por;
/* Los cobros que se cargan en esta sesión llevan quién los cargó. */
const cargadosAhora = (e: EstadoApp, pagos: Pago[]): Pago[] => pagos.map((p) => (p.cargadoPor ? p : { ...p, cargadoPor: quienSoy(e) }));

/* Con la base, el leído y el recibido del chat se anotan a nombre del MAIL de quien entró (la base no deja otro: supabase/chat-adjuntos.sql).
   Mientras la sesión carga, la app no sabe quién es y usaba el nombre del responsable («yari taft»): se espera al mail (24/11). Sin base
   (la app local) la clave es el nombre, como siempre. */
export const sinMailDeSesion = (quien: string, conBase: boolean = hayNube): boolean => conBase && !quien.includes("@");

/* `porDato`: no es un permiso que falta sino una fila que la base no acepta (no hay permiso que pedir). */
const oyentesNegadas = new Set<(tabla: string, motivo?: string, porDato?: boolean) => void>();
export function alNegarseEscritura(f: (tabla: string, motivo?: string, porDato?: boolean) => void): () => void {
  oyentesNegadas.add(f);
  return () => { oyentesNegadas.delete(f); };
}

/* Avisa que una llamada quedó en «Devolución» (en el CRM, el cierre del día,
   la Agenda o la ficha): quien puede cargar la devolución ve el formulario, y
   el que no (el closer) se entera de que la carga Finanzas. Se avisa desde el
   store, así cualquier pantalla que cambie el estado lo dispara sin saber de
   devoluciones. */
export interface AvisoDevolucion { sesionId: ID }
const oyentesDevolucion = new Set<(a: AvisoDevolucion) => void>();
export function alElegirDevolucion(f: (a: AvisoDevolucion) => void): () => void {
  oyentesDevolucion.add(f);
  return () => { oyentesDevolucion.delete(f); };
}

let resincronizar: number | undefined;
/** De quién es un reembolso que informó una pasarela: la venta, el nombre que mandó la pasarela o «una persona sin identificar». */
/* Si la devolución estaba marcada «vuelve a pagar» (lib/vuelve-a-pagar.ts), cómo queda su cuota cuando la devolución cambia o se borra:
   lo que la cubre cambia con ella. Nada si no estaba marcada o la cuota no cambia de estado. */
function cuotaTrasDevoluciones(e: EstadoApp, antes: Devolucion, devoluciones: Devolucion[]): Cuota | undefined {
  const marca = vuelveAPagarDe(antes);
  const cuota = marca ? e.cuotas.find((c) => c.id === marca.cuotaId) : undefined;
  if (!cuota) return undefined;
  const estado = estadoSegunLoCubierto(cuota, cubiertoDeCuota(cuota.id, e.pagos, devoluciones));
  return estado !== cuota.estado ? { ...cuota, estado } : undefined;
}

function nombreDeReembolso(e: Pick<EstadoApp, "ventas" | "movimientos">, d: Pick<Devolucion, "ventaId" | "proveedor" | "extra">): string {
  return quienDelReembolso(e, d).nombre || "una persona sin identificar";
}

function negada(tabla: string, motivo?: string, porDato?: boolean) {
  oyentesNegadas.forEach((f) => f(tabla, motivo, porDato));
  resincronizarAlVaciarse();
}

/* Se vuelve a traer todo recién cuando la cola se vació. Si quedan
   escrituras que la base sí acepta (una venta, sus cuotas y sus cobros van
   en varias), traer antes pisaría la memoria con una base que todavía no
   las tiene: la venta desaparecía de la pantalla hasta la próxima carga,
   aunque en la base quedaba bien (lo vio la sesión del CRM). Si la cola
   quedó trabada por un error, no se trae nada: se perdería lo pendiente. */
function resincronizarAlVaciarse() {
  if (typeof window === "undefined") return;
  window.clearTimeout(resincronizar);
  resincronizar = window.setTimeout(() => {
    if (cola.length > 0 || drenando) {
      if (!drenando && sync === "error") return;
      resincronizarAlVaciarse();
      return;
    }
    reiniciarCarga();
    void cargarDeLaNube();
  }, 400);
}

/* Se tocó algo mientras se veía la copia: no va a la base. Lo que se cambió partía de un dato que otro pudo haber cambiado después, y mandarlo
   lo volvería atrás. Queda anotado como cualquier rechazo, así nadie dice que se guardó. */
export const TODAVIA_TRAYENDO = "No se guardó: todavía estoy trayendo los últimos datos. Probá de nuevo en unos segundos.";
export const SIN_LO_ULTIMO = "No se guardó: no se pudieron traer los últimos datos. Tocá «Volver a probar» arriba y cargalo de nuevo.";
function noSobreLaCopia(op: Op) {
  const motivo = sync === "error" ? SIN_LO_ULTIMO : TODAVIA_TRAYENDO;
  anotarRechazo(op.tabla, op.tipo === "upsert" ? (op.filas as { id?: ID }[]).map((f) => f.id) : op.ids, motivo);
  oyentesNegadas.forEach((f) => f(op.tabla, motivo, true));
  volverALaCopia();
}

/* Las columnas del control de un cobro (quién lo cargó, quién lo chequeó) no
   viajan en el upsert del cobro entero (sinColumnasDelControl): las pone la
   base, y cada chequeo sale como un UPDATE aparte. */
function empujar(op: Op) {
  if (!nube) return;
  if (copiaEnPantalla) { noSobreLaCopia(op); return; }
  if (acceso && !puedeEditar(acceso, op.tabla)) { negada(op.tabla); return; }
  const va = porCampo(op.tipo === "upsert" && op.tabla === "pagos" ? { ...op, filas: op.filas.map(sinColumnasDelControl) } : op);
  if (!va) return;
  conocidas.aplicar(va);
  recientes.anotar(va);
  cola.push(va);
  void drenar();
}

/* Una ficha que ya está en la base y la tocan varios viaja sólo con los campos que cambiaron. null: no cambió nada. */
function porCampo(op: Op): Op | null {
  if (op.tipo !== "upsert" || op.soloNuevas || op.filas.length !== 1 || !TABLAS_POR_CAMPO.has(op.tabla)) return op;
  const entera = op.filas[0] as Record<string, unknown>;
  const cambios = conocidas.cambiosDe(op.tabla, entera);
  if (!cambios) return op;
  return Object.keys(cambios).length ? { tipo: "update", tabla: op.tabla, ids: [String(entera.id)], cambios, entera } : null;
}

/* La base no aceptó la operación: sale de la cola y deja de contar como «lo último». */
function descartar(op: Op) {
  cola.shift();
  recientes.descartada(op);
  conocidas.olvidar(op.tabla, op.tipo === "upsert" ? (op.filas as { id: ID }[]).map((f) => f.id) : op.ids);
}

/** Vuelve a intentar lo que no se pudo guardar (se cortó internet, se durmió la compu). Lo llama el Shell cada tanto. */
export function reintentarGuardado(): void {
  if (cola.length > 0 && !drenando) void drenar();
}

/* El estado del alumno acompaña al Follow Up (lib/situacion-alumno.ts → estadoPorFollowUp; la base hace lo mismo con un disparador,
   así una pestaña que cambia el Follow Up ve el estado nuevo sin recargar). Liliana, 27/11: «que todos los que sean outboarding estén
   como baja». Sólo se manda el campo `estado` (no la fila entera): no pisa nada que haya cambiado otra pestaña. */
function estadoTrasFollowUp(e: EstadoApp, alumno: Alumno, antes: string | null | undefined, despues: string | null | undefined):
  { estado: Alumno["estado"]; alumnos: Alumno[]; texto: string } | null {
  const venta = alumno.ventaId ? e.ventas.find((v) => v.id === alumno.ventaId) : undefined;
  const estado = estadoPorFollowUp({ estado: alumno.estado, antes, despues, ventaDeBaja: esVentaDeBaja(venta?.estado) });
  if (!estado) return null;
  return {
    estado,
    alumnos: e.alumnos.map((a) => (a.id === alumno.id ? { ...a, estado } : a)),
    texto: estado === "baja" ? " Queda como baja: su Follow Up dice Outboarding." : " Vuelve a estar activo: salió de Outboarding.",
  };
}

/* El mismo cambio en varias filas va en un solo UPDATE, de a 100 (los ids
   viajan en la URL): cargarle un Pre-Call a 300 agendas no son 300 idas y
   vueltas. */
function empujarUpdate(tabla: string, ids: ID[], cambios: Record<string, unknown>) {
  for (let i = 0; i < ids.length; i += 100) {
    empujar({ tipo: "update", tabla, ids: ids.slice(i, i + 100), cambios });
  }
}

/* Por qué la base rechazó una fila que nunca va a entrar, dicho para quien la cargó. */
function motivoDeIntegridad(code: string): string {
  if (code === "23503") return "La base no la aceptó porque apunta a una ficha que no existe";
  if (code === "23505") return "La base no la aceptó porque ya hay otra ficha con ese mismo dato (un mail repetido)";
  if (code.startsWith("22")) return "La base no la aceptó porque tiene un dato con un formato que no corresponde (un número con coma, una fecha mal escrita)";
  return "La base no la aceptó porque le falta un dato obligatorio o tiene uno que no corresponde";
}

async function drenar() {
  if (drenando || !nube) return;
  drenando = true;
  let releer = false;
  marcar("guardando");
  try {
    while (cola.length > 0) {
      const op = cola[0];
      const r = op.tipo === "upsert"
        ? await nube.from(op.tabla).upsert(normalizar(op.filas) as never[],
            op.soloNuevas ? { ...OPCIONES_UPSERT, onConflict: op.soloNuevas, ignoreDuplicates: true } : OPCIONES_UPSERT)
        : op.tipo === "update"
          ? op.entera
            ? await nube.from(op.tabla).update(op.cambios as never).in("id", op.ids).select("id")
            : await nube.from(op.tabla).update(op.cambios as never).in("id", op.ids)
          : await nube.from(op.tabla).delete().in("id", op.ids);
      if (r.error) {
        /* La base no lo deja por el tipo de cuenta de quien escribe: se
           descarta (no se va a poder nunca) en vez de trabar todo lo que
           viene atrás, y se avisa. */
        if (r.error.code === "42501") {
          descartar(op);
          /* Los candados (supabase/cobros-de-closers.sql, solo-lo-suyo-seguro.sql) dicen por qué: se muestra tal cual. Y queda
             anotado qué fila no entró: quien la cargó (el asistente de ventas) no puede decir que quedó guardada (lib/rechazos.ts). */
          const motivo = motivoDeLaBase(r.error.message);
          anotarRechazo(op.tabla, op.tipo === "upsert" ? (op.filas as { id?: ID }[]).map((f) => f.id) : op.ids, motivo);
          negada(op.tabla, motivo);
          continue;
        }
        /* Un borrado que la base frena porque otra cosa todavía lo usa (un
           tipo de cuenta con gente): tampoco se va a poder, no traba nada. */
        if (r.error.code === "23503" && op.tipo === "delete") {
          descartar(op);
          negada(op.tabla, "No se pudo borrar: todavía lo usa otra cosa. Vuelve a como estaba.");
          continue;
        }
        /* Una fila que la base nunca va a aceptar tal como está (apunta a algo que no existe, repite un mail que ya
           tiene otra ficha, un número con decimales donde va un entero): antes quedaba primera en la cola y trababa todo lo que venía atrás, sin que nadie se
           enterara; al recargar se perdía (Aldana, 03/12: la venta de Benjamin Castro «registrada» que no estaba).
           Ahora se descarta, queda anotado qué fila no entró (el asistente de ventas lo dice) y se avisa. */
        if ((r.error.code?.startsWith("23") || r.error.code?.startsWith("22")) && op.tipo !== "delete") {
          descartar(op);
          const motivo = motivoDeIntegridad(r.error.code);
          anotarRechazo(op.tabla, op.tipo === "upsert" ? (op.filas as { id?: ID }[]).map((f) => f.id) : op.ids, motivo);
          console.warn(`[store] la base rechazó ${op.tabla}: ${r.error.message}`);
          negada(op.tabla, `No se guardó: ${motivo.charAt(0).toLowerCase()}${motivo.slice(1)}. Vuelve a como estaba.`, true);
          continue;
        }
        /* Tabla opcional sin crear: se descarta la operacion en vez de
           bloquear la cola. En memoria el dato ya esta. */
        if (TABLAS_OPCIONALES.has(op.tabla) && tablaFaltante(r.error)) {
          sinCrear.add(op.tabla);
          descartar(op);
          continue;
        }
        /* Columna que todavia no existe: se saca y se reintenta la MISMA
           operacion. El resto del dato entra, y ese campo se completa solo
           cuando el ALTER este corrido. Si ya se habia sacado, no sirvio y se
           deja fallar en vez de girar para siempre. */
        if (op.tipo === "upsert" || op.tipo === "update") {
          const col = columnaFaltante(r.error);
          if (col && !op.sacadas?.has(col)) {
            op.sacadas = (op.sacadas ?? new Set<string>()).add(col);
            if (op.tipo === "upsert") {
              op.filas = (op.filas as Record<string, unknown>[]).map(
                ({ [col]: _fuera, ...resto }) => resto,
              );
            } else {
              const { [col]: _fuera, ...resto } = op.cambios;
              op.cambios = resto;
            }
            console.warn(`[store] «${col}» no existe en ${op.tabla}: se guarda sin ese campo.`);
            /* Un update que se quedó sin columnas no tiene nada que mandar. */
            if (op.tipo === "update" && Object.keys(op.cambios).length === 0) descartar(op);
            continue;
          }
        }
        throw errorDeTabla(op.tabla, r.error);
      }
      /* El UPDATE no encontró la ficha: se borró en otro lado o no la puede tocar. Va entera, y si no se puede, la base dice por qué
         (un UPDATE que no encuentra nada no da error: el cambio se perdería sin que nadie se entere). */
      if (op.tipo === "update" && op.entera && !(r.data as unknown[] | null)?.length) {
        const entera: Op = { tipo: "upsert", tabla: op.tabla, filas: [op.entera] };
        recientes.descartada(op);
        recientes.anotar(entera);
        cola[0] = entera;
        continue;
      }
      if (op.tipo !== "delete") olvidarRechazo(op.tabla, op.tipo === "upsert" ? (op.filas as { id?: ID }[]).map((f) => f.id) : op.ids);
      /* De una importación la base pudo dejar afuera lo que ya tenía: vale lo que diga ella, no lo que se mandó. Se vuelve a leer. */
      if (op.tipo === "upsert" && op.soloNuevas) { recientes.descartada(op); releer = true; } else recientes.guardada(op);
      cola.shift();
    }
    marcar("listo");
    if (releer) void acciones.prepararImportacion();
  } catch (err) {
    /* La operacion queda en la cola: se reintenta en el proximo cambio. */
    marcar("error", err instanceof Error ? err.message : "No se pudo guardar en la nube.");
  } finally {
    drenando = false;
  }
}

/* PostgREST se atraganta con un upsert de miles de filas de una. Los 6.809
   dias de spend de Meta van de a 500. La cola procesa en orden, asi que
   partirlo no rompe el orden de las FKs: campaigns antes que adsets, adsets
   antes que ads, ads antes que insights. */
function empujarEnLotes(tabla: string, filas: unknown[], tamano = 500) {
  for (let i = 0; i < filas.length; i += tamano) {
    empujar({ tipo: "upsert", tabla, filas: filas.slice(i, i + tamano) });
  }
}

/* La fila de ajustes es unica y lleva id fijo. */
const filaAjustes = (a: Ajustes) => ({ ...a, id: 1 });
/* A la base va sólo lo que se cambió. Mandar la fila entera desde una pestaña abierta hace rato (hasta por cambiar el tema)
   volvía atrás lo que otro acababa de guardar en Ajustes: la opción del Follow Up que agregó Lili, un programa, una regla. */
const cambiosDeAjustes = (cambios: Partial<Ajustes>) => ({ ...cambios, id: 1 });

/* Por qué no entró una lista de Servicio, dicho como es. «Probá de nuevo» con algo que no se iba a poder nunca escondió dos días
   que la función de la base estaba mal (Liliana, 23/12): si es un error nuestro, se dice, con el código para encontrarlo. */
function porQueNoSeGuardoLaLista(error: { code?: string; message?: string }): string {
  console.error("[store] listas de Servicio:", error.code, error.message);
  if (error.code === "42501") return "No tenés permiso para cambiar las listas de Servicio.";
  /* Sin código de la base: no se llegó a ella (internet, tiempo agotado). */
  if (!error.code) return "No se guardó: parece que se cortó la conexión. Probá de nuevo.";
  if (error.code === "22023") return `No se guardó: ${error.message ?? "la opción no se puede agregar"}`;
  return `No se guardó por un error de la app, no es algo que hayas hecho mal. Avisale a Juan con este código: ${error.code}.`;
}

/* Nuestros objetos no siempre traen todas las claves: una etapa puede no
   tener esGanada, un lead puede no tener campania. Sacamos los undefined y
   mandamos las filas con defaultToNull:false, asi PostgREST completa lo que
   falte con el DEFAULT de la columna en vez de escribir null (que romperia
   cualquier columna NOT NULL). */
function normalizar(filas: unknown[]): Record<string, unknown>[] {
  return (filas as Record<string, unknown>[]).map((o) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)),
  );
}

const OPCIONES_UPSERT = { defaultToNull: false } as const;

/* ---------- carga inicial desde la nube ---------- */

let yaCargo = false;
let cargaActual = 0;

/* Al entrar o salir hay que volver a traer: los datos dependen de quien sos. */
export function reiniciarCarga() {
  yaCargo = false;
  marcar(hayNube ? "cargando" : "local");
}

/** ¿La lista que vino de la base es la misma que ya hay en pantalla? Por id y contenido, sin importar el orden: si es la misma, no se
 *  repinta (el Shell la vuelve a pedir cada dos minutos). */
export function mismosMovimientos(a: readonly Movimiento[], b: readonly Movimiento[]): boolean {
  if (a.length !== b.length) return false;
  const porId = new Map(a.map((m) => [m.id, JSON.stringify(m)] as const));
  return b.every((m) => porId.get(m.id) === JSON.stringify(m));
}

/* Cuándo se terminó de traer todo por última vez (ms). */
let ultimaCarga = 0;
/** Cuándo se trajo todo de la base por última vez (ms; 0 si todavía no): el «actualizado hace…» del Dashboard en vivo. */
export const ultimaCargaDeLaNube = (): number => ultimaCarga;

/** Si ya hay datos de verdad para mostrar. «trayendo»: se abrió sin una copia (lib/copia-local.ts) y la base todavía no contestó: el estado está VACÍO, y una pantalla que
 *  lo lee dice cosas que no son («todavía no hay ningún arqueo», «entró US$ 0»: lo que vio Yari el 28/12). «fallo»: la base no contestó. Una vez que
 *  hubo datos, una recarga de fondo no vuelve a «trayendo». */
export type DatosDeLaApp = "si" | "trayendo" | "fallo";
export function datosDeLaApp(): DatosDeLaApp {
  if (!hayNube) return "si";
  snapshot();
  if (copiaEnPantalla || ultimaCarga > 0 || sync === "listo" || sync === "guardando") return "si";
  return sync === "error" ? "fallo" : "trayendo";
}
export function useDatosDeLaApp(): DatosDeLaApp {
  return useSyncExternalStore(suscribir, datosDeLaApp, () => (hayNube ? "trayendo" : "si"));
}

/** Vuelve a traer todo si lo que hay en esta pestaña tiene más de `masDe` ms y no queda nada por guardar (Aldana, 27/11: contó el arqueo en una
 *  pestaña abierta desde antes de corregir un cobro de Stripe a Whop, y Stripe le daba US$ 2.427 de más). La app trae todo al entrar y después sólo
 *  cuando ESA pestaña guarda algo: lo que cambió otra persona, u otra pestaña, no llegaba. Con escrituras en la cola no se trae (pisaría lo que todavía
 *  no subió: lo mismo que resincronizarAlVaciarse). Devuelve si salió a buscar. */
export function refrescarSiHaceRato(masDe = 0): boolean {
  if (!nube || cola.length > 0 || drenando || sync === "cargando" || sync === "error") return false;
  if (Date.now() - ultimaCarga < masDe) return false;
  reiniciarCarga();
  void cargarDeLaNube();
  return true;
}

/* Quién entró, por su sesión: de quién es la copia que se busca y la que se va a guardar. Si en esta misma pestaña entró otra persona, lo de
   la anterior se saca de la pantalla ya, sin esperar a la base. */
async function quienEntro(db: NonNullable<typeof nube>, carga: number): Promise<void> {
  let uid: string | null = null;
  try { uid = (await db.auth.getSession()).data.session?.user?.id ?? null; } catch { /* sin sesión: sin copia */ }
  if (carga !== cargaActual) return;
  if (duenoDeLosDatos && uid !== duenoDeLosDatos) sacarLosDatos();
  duenoDeLosDatos = uid;
  if (uid) await buscarCopia(uid);
}

/* La memoria vuelve a estar como recién abierta, y la copia se borra. */
function sacarLosDatos(): void {
  estado = inicial();
  copiaEnPantalla = null;
  ultimaCarga = 0;
  void borrarCopia();
  oyentes.forEach((f) => f());
}

export async function cargarDeLaNube(): Promise<void> {
  if (!nube || yaCargo) return;
  const db = nube;
  yaCargo = true;
  /* Si mientras tanto sale otra carga (cambió el usuario, se volvió a pedir), esta ya no vale: tiene datos más viejos. */
  const esta = ++cargaActual;
  const lectura = recientes.empezarLectura();
  marcar("cargando");
  void quienEntro(db, esta);
  try {
    /* Todo junto: lo que se pide después de esperar las tablas es tiempo que se suma al final (era más de un segundo). */
    const [ajustesRes, permiso, dueno, gruposWpp, registrosPorWebinar, costosWpp, ...resto] = await Promise.all([
      db.from("ajustes").select("*").eq("id", 1).maybeSingle(),
      db.rpc("puede_entrar"), db.rpc("es_dueno"),
      traerGruposWpp(db), traerRegistrosPorWebinar(db), traerCostosWpp(db),
      ...TABLAS.map((t) => traerTabla(db, t)),
    ]);

    if (esta !== cargaActual) return;

    for (const [i, r] of resto.entries()) {
      if (!r.error) continue;
      /* Una tabla opcional que todavia no se creo no rompe la sesion. */
      if (TABLAS_OPCIONALES.has(TABLAS[i]) && tablaFaltante(r.error)) { sinCrear.add(TABLAS[i]); continue; }
      throw errorDeTabla(TABLAS[i], r.error);
    }
    if (ajustesRes.error) throw errorDeTabla("ajustes", ajustesRes.error);

    const porTabla = Object.fromEntries(
      TABLAS.map((t, i) => [t, (resto[i].data ?? []) as unknown[]]),
    ) as Record<string, unknown[]>;

    /* RLS no avisa cuando esconde: un SELECT que la politica rechaza vuelve
       vacio y con 200, no con error, asi que mirar el .error no alcanzaba y
       un usuario sin permiso terminaba aca creyendo que la base estaba sin
       sembrar. Se lo preguntamos derecho a la base: es la unica forma de no
       confundir "no tengo acceso" con "base nueva", y de no volcarle el
       localStorage de este navegador encima a datos que si existen. */
    if (!permiso.error && permiso.data === false) {
      sacarLosDatos();
      marcar("error", SIN_ACCESO);
      return;
    }

    /* Sembrar o completar catálogos sólo lo hace un dueño: a otro tipo de
       cuenta una tabla vacía puede ser algo que no le toca ver, no una base
       nueva. Sin la función (una base de antes), como siempre. */
    const soyDueno = dueno.error ? true : dueno.data === true;

    /* Base nueva: se siembra entera con lo que haya en este navegador. */
    if (porTabla.etapas.length === 0 && soyDueno) {
      /* Una copia de este navegador no: es de una base que ya no está. */
      if (copiaEnPantalla) sacarLosDatos();
      await sembrarNube(snapshot());
      marcar("listo");
      return;
    }

    /* Base ya cargada pero con tablas nuevas vacias (una version anterior
       del modelo): se completan solo esas, y solo si son catalogos. */
    const semilla = construirSemilla();
    /* Las que la semilla también tiene vacías (campos) no: no hay con qué completarlas y se volvían a pedir en cada apertura. */
    const vacias = new Set(
      ordenDeSiembra(semilla)
        .filter(([tabla, filas]) => filas.length > 0 && porTabla[tabla]?.length === 0 && CATALOGOS.has(tabla))
        .map(([t]) => t),
    );
    if (vacias.size > 0 && soyDueno) {
      await completarNube(semilla, vacias);
      for (const t of vacias) {
        const r = await db.from(t).select("*");
        if (!r.error) porTabla[t] = (r.data ?? []) as unknown[];
      }
    }

    const base = semilla;
    if (esta !== cargaActual) return;
    /* Lo que se cambió acá mientras esto viajaba es más nuevo: va encima (Aldana, 19/12: el estado del CV volvía al anterior). */
    for (const t of TABLAS) {
      porTabla[t] = recientes.ponerEncima(lectura, t, porTabla[t], true);
      conocidas.traidas(t, porTabla[t]);
    }
    const [filaDeAjustes] = recientes.ponerEncima(lectura, "ajustes", [ajustesRes.data as Ajustes & { id: number }], false);
    const { id: _id, ...ajustes } = filaDeAjustes;
    void _id;

    ultimaCarga = Date.now();
    copiaLeida = null;
    copiaEnPantalla = null;
    guardar(estadoDesdeTablas(porTabla, ajustes, { gruposWpp, registrosPorWebinar, costosWpp }, base));
    marcar(drenando ? "guardando" : "listo");
  } catch (err) {
    if (esta !== cargaActual) return;
    /* Si la nube falla, la app sigue con lo local. Nunca pantalla en blanco. */
    marcar("error", err instanceof Error ? err.message : "No se pudo conectar con la nube.");
  } finally { recientes.terminarLectura(lectura); }
}

/* Las tablas con clave foranea van despues de sus padres. */
/* Lo que la app necesita para funcionar, y que no depende de nadie: sin
   productos ni procesadores no se puede cargar una venta. Son las unicas
   tablas que se completan solas.

   Las transaccionales (ventas, cuotas, pagos, gastos, leads, alumnos...) se
   quedan vacias a proposito: tienen que venir del uso real. Completarlas con
   la semilla metia ventas inventadas en la base del equipo y encima rompia,
   porque el closerId de la semilla apunta a un equipo que en la nube tiene
   otros ids. Si alguien quiere la demo completa, la siembra entera sigue
   estando para una base nueva. */
const CATALOGOS = new Set([
  "productos", "procesadores", "embudos", "equipo", "etapas", "campos",
  "etapas_servicio",
]);

function ordenDeSiembra(e: EstadoApp): [string, unknown[]][] {
  return [
    ["productos", e.productos], ["procesadores", e.procesadores],
    ["embudos", e.embudos], ["equipo", e.equipo],
    /* contactos entre webinars y leads: apunta a webinars, y leads le apunta a
       el. Con la FK en la base, otro orden rechaza la siembra entera. */
    ["etapas", e.etapas], ["webinars", e.webinars], ["contactos", e.contactos], ["leads", e.leads],
    ["alumnos", e.alumnos], ["seguimiento_alumnos", e.seguimientos ?? []], ["testimonios", e.testimonios ?? []], ["resells", e.resells ?? []], ["revisiones_cv", e.revisionesCv ?? []],
    ["seguimiento_historial", e.historialSeguimiento ?? []],
    ["sesiones", e.sesiones], ["reportes", e.reportes],
    ["campanias", e.campanias], ["metas", e.metas], ["campos", e.campos],
    ["ventas", e.ventas], ["cuotas", e.cuotas], ["movimientos", e.movimientos],
    ["pagos", e.pagos], ["devoluciones", e.devoluciones ?? []], ["gastos", e.gastos],
    ["comentarios", e.comentarios ?? []], ["chat_lecturas", e.chatLecturas ?? []], ["fotos_perfil", e.fotosPerfil ?? []],
    ["arqueos", e.arqueos ?? []],
    ["traspasos", e.traspasos ?? []],
    ["gastos_recurrentes", e.gastosRecurrentes ?? []],
    ["bajas_software", e.bajasSoftware ?? []],
    ["proyectos", e.proyectos ?? []], ["plantillas", e.plantillas ?? []], ["objetivos", e.objetivos ?? []], ["tareas", e.tareas ?? []], ["tarea_comentarios", e.tareaComentarios ?? []],
    ["actividad", e.actividad],
    /* Sin FK desde alumnos a propósito (ver alumnos-servicio.sql): puede ir
       al final sin romper el orden de nadie. */
    ["etapas_servicio", e.etapasServicio],
    /* Sin FK tampoco (ver honorarios.sql). */
    ["honorarios", e.honorarios ?? []], ["liquidaciones", e.liquidaciones ?? []],
  ];
}

/* Una tabla de dueños que rechaza a quien no lo es: se saltea, como una
   tabla opcional que falta. Cortar ahí dejaría la base a medio restaurar. */
const esDeDuenosSinPermiso = (tabla: string, e: { code?: string }) => TABLAS_DE_DUENOS.has(tabla) && e.code === "42501";

async function sembrarNube(e: EstadoApp) {
  if (!nube) return;
  conocidas.olvidarTodo();
  const ra = await nube.from("ajustes").upsert(filaAjustes(e.ajustes));
  if (ra.error) throw errorDeTabla("ajustes", ra.error);
  for (const [tabla, filas] of ordenDeSiembra(e)) {
    if (filas.length === 0) continue;
    const r = await nube.from(tabla).upsert(normalizar(filas) as never[], OPCIONES_UPSERT);
    if (r.error && !(TABLAS_OPCIONALES.has(tabla) && tablaFaltante(r.error)) && !esDeDuenosSinPermiso(tabla, r.error)) {
      throw errorDeTabla(tabla, r.error);
    }
  }
}

/* Siembra sólo lo que falta. Sirve cuando la base ya tiene datos de una
   versión anterior y aparecen tablas nuevas: se llenan esas y nada más,
   sin tocar lo que ya está cargado. */
async function completarNube(e: EstadoApp, vacias: Set<string>) {
  if (!nube) return;
  for (const [tabla, filas] of ordenDeSiembra(e)) {
    if (!vacias.has(tabla) || filas.length === 0) continue;
    const r = await nube.from(tabla).upsert(normalizar(filas) as never[], OPCIONES_UPSERT);
    if (r.error && !(TABLAS_OPCIONALES.has(tabla) && tablaFaltante(r.error))) {
      throw errorDeTabla(tabla, r.error);
    }
  }
}

async function vaciarNube() {
  if (!nube) return;
  conocidas.olvidarTodo();
  /* Al reves del alta: primero los hijos. Las de dueños, para quien no lo
     es, no borran nada (RLS) y no dan error. */
  const orden = [
    "liquidaciones", "honorarios",
    "tarea_comentarios", "tareas", "objetivos", "plantillas", "proyectos",
    "actividad", "fotos_perfil", "chat_lecturas", "comentarios", "arqueos", "traspasos", "gastos_recurrentes", "bajas_software", "campos", "metas", "devoluciones", "pagos", "movimientos", "cuotas", "ventas", "gastos",
    "campanias", "reportes", "sesiones", "seguimiento_historial", "seguimiento_alumnos", "testimonios", "resells", "revisiones_cv", "alumnos", "leads", "contactos", "webinars",
    "etapas", "equipo", "embudos", "procesadores", "productos",
    "etapas_servicio",
  ];
  for (const tabla of orden) {
    const r = await nube.from(tabla).delete().neq("id", "__nunca__");
    if (r.error && !(TABLAS_OPCIONALES.has(tabla) && tablaFaltante(r.error))) {
      throw errorDeTabla(tabla, r.error);
    }
  }
}

/* ---------- utilidades ---------- */

/* La hora en base 36, un contador de la sesión y 3 letras al azar. El contador hace que dos ids de la misma sesión no se repitan
   nunca, aunque salgan en el mismo milisegundo: antes eran 5 letras al azar y un CSV de miles de filas repetía alguno, la base
   rechazaba el lote entero («ON CONFLICT DO UPDATE command cannot affect row a second time») y la cola de escritura quedaba
   trabada (pruebas-estres/store/ids-unicos.test.ts). Las letras al azar separan dos sesiones (dos navegadores) en el mismo milisegundo. */
let secuenciaDeIds = 0;
export function nuevoId(prefijo: string): string {
  secuenciaDeIds = (secuenciaDeIds + 1) % 1_679_616; // 36^4
  const azar = Math.random().toString(36).slice(2, 5).padEnd(3, "0");
  return `${prefijo}_${Date.now().toString(36)}${secuenciaDeIds.toString(36).padStart(4, "0")}${azar}`;
}

const ahora = () => new Date().toISOString();

function nuevaActividad(
  e: EstadoApp, entidad: Actividad["entidad"], entidadId: ID,
  titulo: string, accion: AccionActividad, detalle: string, id = nuevoId("act"),
): Actividad {
  return { id, entidad, entidadId, titulo, accion, detalle, actor: firma(e), fecha: ahora() };
}

function registrar(
  e: EstadoApp, entidad: Actividad["entidad"], entidadId: ID,
  titulo: string, accion: AccionActividad, detalle: string,
): { lista: Actividad[]; nuevo: Actividad } {
  const nuevo = nuevaActividad(e, entidad, entidadId, titulo, accion, detalle);
  return { lista: [nuevo, ...e.actividad].slice(0, 400), nuevo };
}

/* Cambia algunas columnas de algunas filas (las que movió el servidor), sin tocar el resto. */
function moverFilas<T extends { id: ID }>(lista: T[], cambios: ({ id: ID } & Partial<T>)[]): T[] {
  if (!cambios.length) return lista;
  const por = new Map(cambios.map((c) => [c.id, c] as const));
  return lista.map((x) => (por.has(x.id) ? { ...x, ...por.get(x.id) } : x));
}

/* Lo que el CRM carga sobre una agenda. `estado` lo mandan deshacer
   (devuelve la llamada a como estaba) y la tabla del CRM, que corrige el
   estado y el closer en la celda. `extra` lo manda pasar una llamada a otro
   closer (lib/pasar-llamadas.ts), que deja anotado ahí que se eligió a mano. */
export type CambiosLlamada = Partial<Pick<Sesion, "preCall" | "estadoPreCall" | "estadoLlamada" | "followUp" | "notas" | "grabacion" | "estado"
  | "resultado" | "objecion" | "hizoOferta" | "cierreEstimado" | "eodEn" | "eodPor" | "anfitrion" | "extra" | "inicia"
  | "estadoLlamadaEn" | "estadoPreCallEn" | "ventaPorOtro">>;
type PedidoLlamada = { id: ID; cambios: CambiosLlamada; detalle: string };
const MARCAS_DE_ESTADO = [["estadoLlamada", "estadoLlamadaEn"], ["estadoPreCall", "estadoPreCallEn"]] as const;
export type CambioEtapa = { antes: ID; despues: ID };

/* ---------- Llamadas, y la etapa de sus leads ----------
   Lo que cambia al cargar algo en una o varias llamadas, todavía sin
   guardar: las agendas nuevas, lo que va a la base y, si la llamada dice
   algo de la oportunidad (se hizo, compró, se perdió), la etapa de su lead
   (lib/etapas-auto.ts). Lo guardan el CRM, la Agenda y el alta de una venta,
   cada uno junto con lo suyo y de una sola vez. */
interface Tanda {
  sesiones: Map<ID, Sesion>;
  aLaNube: Map<ID, Record<string, unknown>>;
  leads: Map<ID, Lead>;
  /* Cada lead que la tanda movió: de qué etapa a cuál. Con eso se deshace. */
  etapas: Record<ID, CambioEtapa>;
  actividad: Actividad[];
  cuando: string;
  /* Un id de actividad por tanda, más el orden: con miles en el mismo
     milisegundo, los sufijos al azar de nuevoId llegaban a repetirse, y un
     upsert con dos filas del mismo id falla entero. */
  base: string;
}

function nuevaTanda(): Tanda {
  return { sesiones: new Map(), aLaNube: new Map(), leads: new Map(), etapas: {}, actividad: [], cuando: ahora(), base: nuevoId("act") };
}

function anotar(t: Tanda, e: EstadoApp, entidad: Actividad["entidad"], id: ID, titulo: string, accion: AccionActividad, detalle: string) {
  t.actividad.push(nuevaActividad(e, entidad, id, titulo, accion, detalle, `${t.base}_${t.actividad.length.toString(36)}`));
}

/* Pasa un lead de etapa dentro de la tanda (si los eventos lo mueven). */
function moverEnTanda(t: Tanda, e: EstadoApp, lead: Lead, eventos: EventoEtapa[], motivo: string) {
  const actual = t.leads.get(lead.id) ?? lead;
  const nueva = etapaTrasEventos(actual.etapaId, eventos, e.etapas);
  if (!nueva) return;
  fijarEtapa(t, e, actual, nueva, motivo);
}

function fijarEtapa(t: Tanda, e: EstadoApp, lead: Lead, etapaId: ID, motivo: string) {
  const actual = t.leads.get(lead.id) ?? lead;
  if (actual.etapaId === etapaId || !puedo("leads")) return;
  t.etapas[lead.id] = { antes: t.etapas[lead.id]?.antes ?? actual.etapaId, despues: etapaId };
  t.leads.set(lead.id, { ...actual, etapaId, actualizadoEn: t.cuando });
  const nombre = (id: ID) => e.etapas.find((x) => x.id === id)?.nombre ?? "—";
  anotar(t, e, "lead", lead.id, lead.nombre, "movio", `${lead.nombre}: ${nombre(actual.etapaId)} → ${nombre(etapaId)} (${motivo}).`);
}

/* Las llamadas de la tanda, con lo que cada cambio dice de su lead. Con
   `restaurar` (deshacer), cada lead vuelve a la etapa de antes en vez de
   moverse solo, salvo que otra cosa lo haya movido después (se cargó la
   venta): ahí manda lo último. */
function cargarLlamadas(t: Tanda, e: EstadoApp, lista: PedidoLlamada[], restaurar?: Record<ID, CambioEtapa>) {
  const opciones = opcionesDe(e.ajustes, "estadoLlamada");
  const porId = new Map(e.sesiones.map((s) => [s.id, s]));
  const tocadas = new Set<ID>();
  for (const { id, cambios, detalle } of lista) {
    const s = t.sesiones.get(id) ?? porId.get(id);
    if (!s) continue;
    tocadas.add(id);
    const limpio: Partial<Sesion> = {};
    for (const [k, v] of Object.entries(cambios)) {
      (limpio as Record<string, unknown>)[k] = typeof v === "string" && v.trim() === "" ? undefined : v;
    }
    /* El Estado de Llamada dice además cómo quedó la agenda: hecha, que no
       vino o cancelada (lib/estados.ts). Y lo que cargaba el cierre del
       día de antes deja de valer: ahora lo dice el estado. */
    if ("estadoLlamada" in cambios) {
      if (!("estado" in cambios)) {
        const agenda = estadoDeAgenda(s, limpio.estadoLlamada, opciones);
        if (agenda) limpio.estado = agenda;
      }
      if (s.resultado && !("resultado" in cambios)) limpio.resultado = undefined;
      /* Y cómo estaba la agenda antes: al vaciar el estado vuelve ahí y no a
         «agendada» (puede haberla cancelado Calendly, dado por no-show o
         marcado hecha el equipo). Se anota en `extra`, sin columna nueva. */
      const agendaAntes = marcaDeAgenda(s, limpio.estadoLlamada, opciones);
      if (agendaAntes !== undefined) {
        const { agendaAntes: _vieja, ...resto } = ("extra" in cambios ? limpio.extra : s.extra) ?? {};
        limpio.extra = agendaAntes === null ? resto : { ...resto, agendaAntes };
      }
    }
    if ("estado" in cambios && !cambios.estado) delete limpio.estado;
    /* La primera vez que se carga cada estado queda marcada, venga de donde
       venga (el cierre del día, la tabla del CRM, la Agenda, la ficha o una
       venta): con eso se cuentan los strikes (lib/cierre-del-dia.ts). Pasar de
       vacío a cargado la pone; después no se corre ni se borra (cambiar el
       estado, vaciarlo o borrar la opción no la tocan: hay historia). Si el
       cambio ya trae la marca (deshacer la primera carga la saca), vale esa. */
    for (const [campo, marca] of MARCAS_DE_ESTADO) {
      if (!(campo in cambios) || marca in cambios) continue;
      if (limpio[campo] && !s[campo] && !s[marca]) limpio[marca] = t.cuando;
    }
    t.sesiones.set(id, { ...s, ...limpio });
    t.aLaNube.set(id, { ...t.aLaNube.get(id), ...Object.fromEntries(Object.entries(limpio).map(([k, v]) => [k, v ?? null])) });
    anotar(t, e, "sesion", id, `${s.tipo} — ${s.invitado}`, "actualizo", detalle);
  }
  if (restaurar) {
    for (const [leadId, { antes, despues }] of Object.entries(restaurar)) {
      const lead = t.leads.get(leadId) ?? e.leads.find((l) => l.id === leadId);
      if (lead && lead.etapaId === despues) fijarEtapa(t, e, lead, antes, "se deshizo el cambio");
    }
    return;
  }
  for (const id of tocadas) {
    const antes = porId.get(id), despues = t.sesiones.get(id);
    if (!antes || !despues) continue;
    const eventos = eventosDeLlamada(antes, despues, opciones);
    const lead = eventos.length ? leadDeSesion(e.leads, despues) : undefined;
    if (lead) moverEnTanda(t, e, lead, eventos, `por su llamada del ${fechaCorta(despues.inicia)}`);
  }
}

/* Lo que la tanda manda a la base: las agendas y los leads con el mismo
   cambio van juntos en un UPDATE; la actividad, de a 500. */
function empujarTanda(t: Tanda) {
  const agrupar = (filas: Iterable<[ID, Record<string, unknown>]>) => {
    const grupos = new Map<string, { cambios: Record<string, unknown>; ids: ID[] }>();
    for (const [id, cambios] of filas) {
      const clave = JSON.stringify(cambios);
      const g = grupos.get(clave);
      if (g) g.ids.push(id); else grupos.set(clave, { cambios, ids: [id] });
    }
    return grupos.values();
  };
  for (const g of agrupar(t.aLaNube)) empujarUpdate("sesiones", g.ids, g.cambios);
  for (const g of agrupar([...t.leads.values()].map((l) => [l.id, { etapaId: l.etapaId, actualizadoEn: l.actualizadoEn }] as [ID, Record<string, unknown>]))) {
    empujarUpdate("leads", g.ids, g.cambios);
  }
  empujarEnLotes("actividad", t.actividad);
}

/* El estado con la tanda aplicada (sin guardarlo). */
function conTanda(e: EstadoApp, t: Tanda): EstadoApp {
  return {
    ...e,
    sesiones: t.sesiones.size ? e.sesiones.map((x) => t.sesiones.get(x.id) ?? x) : e.sesiones,
    leads: t.leads.size ? e.leads.map((l) => t.leads.get(l.id) ?? l) : e.leads,
    actividad: [...[...t.actividad].reverse(), ...e.actividad].slice(0, 400),
  };
}

/* La llamada de la que salió una venta: la del CRM desde la que se cargó
   o, si no, la última llamada de venta de esa persona hasta el día de la
   venta y dentro de su ventana (lib/crm.ts): una agenda posterior, o una de
   hace meses de alguien que vuelve a comprar, es otra historia. */
function llamadaDeVenta(e: EstadoApp, venta: Venta, sesionId?: ID): Sesion | undefined {
  /* La que la venta dice (se guarda al cargarla); sólo si no la dice, se infiere. */
  const dicha = sesionId ?? venta.sesionId;
  if (dicha) return e.sesiones.find((s) => s.id === dicha);
  const p = venta.contactoId ? personaDe(e, venta.contactoId) : null;
  if (!p) return undefined;
  const tablas = tablasDe(e.ajustes);
  const tope = new Date(venta.fecha).getTime() + 86_400_000;
  return p.sesiones.find((s) => s.estado !== "cancelada" && tablas.some((x) => entraEnTabla(s, x))
    && new Date(s.inicia).getTime() <= tope && ventaEsDeLlamada(s, venta.fecha));
}

/* El estado de compra que corresponde a una venta: de downsell si el
   producto lo es, con reserva si el plan arranca con una, en cuotas si son
   varias y, si no, al contado. */
function opcionDeCompra(e: EstadoApp, venta: Venta, cuotas: Cuota[]): OpcionCrm | undefined {
  const opciones = opcionesDe(e.ajustes, "estadoLlamada");
  const regulares = cuotas.filter((c) => !c.esReserva && c.estado !== "cancelada");
  const tipo: OportunidadCrm = e.productos.find((p) => p.id === venta.productoId)?.tipo === "downsell" ? "downsell"
    : cuotas.some((c) => c.esReserva) ? "reserva"
    : regulares.length > 1 ? "compra-cuotas" : "compra-full";
  return opcionDeCompraPara(opciones, tipo);
}

const fechaCorta = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${d.getDate()}/${d.getMonth() + 1}` : "—";
};

type Coleccion =
  | "contactos" | "leads" | "sesiones" | "webinars" | "alumnos" | "reportes"
  | "campanias" | "metas" | "campos" | "etapas"
  | "productos" | "procesadores" | "embudos" | "equipo"
  | "ventas" | "cuotas" | "pagos" | "gastos" | "movimientos"
  /* La agenda de resells: la escribe el servidor (Calendly) y entra en vivo (components/cs/ResellsEnVivo.tsx). */
  | "resells";

const ENTIDAD_DE: Record<string, Actividad["entidad"]> = {
  contactos: "contacto", leads: "lead", sesiones: "sesion", webinars: "webinar", alumnos: "alumno",
  campanias: "campania", metas: "meta",
  ventas: "transaccion", cuotas: "transaccion", pagos: "transaccion", gastos: "transaccion",
  movimientos: "transaccion",
  reportes: "config", campos: "config", etapas: "config",
  productos: "config", procesadores: "config", embudos: "config", equipo: "config",
};

/* ---------- A que contacto va cada lead ----------

   UN solo lugar lo decide: el formulario, el import de CSV y la restauracion
   de un backup pasan todos por aca. Si cada camino tuviera su version, volveria
   a pasar lo que la separacion venia a arreglar — dos verdades para la misma
   persona.

   - Si el lead ya apunta a un contacto que existe, se respeta.
   - Si no, se busca por email, sin mayusculas ni espacios: es la misma persona
     volviendo, incluso dos filas del mismo CSV.
   - Si no hay, nace uno con el id del lead, igual que en la migracion.

   Al reusar un contacto se completan los huecos, no se pisa lo que ya habia.
   "Hueco" incluye el string vacio: un input de React manda "" y no undefined,
   y con `??` un telefono vacio no se completaba nunca. */

function asignarContactos(leads: Lead[], contactos: Contacto[]): {
  leads: Lead[]; contactos: Contacto[]; tocados: Contacto[];
} {
  const porId = new Map(contactos.map((c) => [c.id, c] as const));
  const porEmail = new Map<string, Contacto>();
  for (const c of contactos) {
    const k = claveEmail(c.email);
    if (k && !porEmail.has(k)) porEmail.set(k, c);
  }
  const tocados = new Map<ID, Contacto>();
  const todos = [...contactos];

  const salida = leads.map((l) => {
    if (l.contactoId && porId.has(l.contactoId)) return l;
    const k = claveEmail(l.email);
    /* Con otro mail pero el mismo teléfono y nombre, es la misma persona: su mail queda como otro mail (lib/duplicados.ts). */
    const porTelefono = porId.get(l.id) || (k && porEmail.get(k)) ? undefined
      : buscarMismaPersona(todos, { nombre: l.nombre, telefono: l.telefono })?.contacto;
    const previo = porId.get(l.id) ?? (k ? porEmail.get(k) : undefined) ?? (porTelefono && conOtroEmail(porTelefono, l.email));
    const canal = l.webinarId ? ("webinar" as const) : undefined;
    const c: Contacto = previo
      ? {
          ...previo,
          telefono: completar(previo.telefono, l.telefono),
          pais: completar(previo.pais, l.pais),
          inglesNivel: completar(previo.inglesNivel, l.inglesNivel),
          aniosExperiencia: completar(previo.aniosExperiencia, l.aniosExperiencia),
          origenWebinarId: completar(previo.origenWebinarId, l.webinarId),
          origenCanal: completar(previo.origenCanal, canal),
        }
      : {
          id: l.id,
          /* NOT NULL en la base. Una fila de CSV sin mail no puede trabar la
             cola entera con un error que dice "No se pudo guardar". */
          nombre: l.nombre ?? "", email: l.email ?? "",
          telefono: l.telefono, pais: l.pais,
          inglesNivel: l.inglesNivel, aniosExperiencia: l.aniosExperiencia,
          origenCanal: canal, origenWebinarId: l.webinarId,
          notas: l.notas, creadoEn: l.creadoEn ?? new Date().toISOString(), extra: {},
        };
    porId.set(c.id, c);
    if (k) porEmail.set(k, c);
    tocados.set(c.id, c);
    return { ...l, contactoId: c.id };
  });

  return { leads: salida, contactos: [...porId.values()], tocados: [...tocados.values()] };
}

/* ---------- El alumno de cada venta ----------

   Quien compra pasa a ser alumno solo, al registrar la venta. Antes había que
   acordarse de cargarlo a mano en Alumnos, y el que no se cargaba no entraba
   nunca al pipeline de servicio: nadie le hacía el onboarding.

   No duplica. Si esa persona ya es alumno (la misma venta, el mismo lead o el
   mismo mail: la regla vive en lib/alumnos.ts y es la misma del asistente),
   se le enlaza la venta si no tenía ninguna, y si ya tenía, no se toca: una
   segunda compra (un upsell) no es un alumno nuevo.

   Si nace, nace con los datos de la persona (el contacto o el lead de la
   venta; si no hay, el nombre que se escribió), el producto como plan, activo
   y en la primera etapa del servicio.

   Es pura: devuelve la lista entera y el alumno a subir (null si no cambió
   nada), así registrarVenta lo guarda en el MISMO `guardar` que la venta y
   la pantalla nunca ve una venta sin su alumno. `cuotas` es el plan de la
   venta que se está registrando, que todavía no está en `e.cuotas`. */
export function alumnoDesdeVenta(e: EstadoApp, venta: Venta, cuotas?: Cuota[]): {
  alumnos: Alumno[]; tocado: Alumno | null;
} {
  const sinCambios = { alumnos: e.alumnos, tocado: null };
  const ya = alumnoDeVenta(e, venta);
  if (ya) {
    if (ya.ventaId) return sinCambios;
    /* Si lo habían dado de alta esperando la venta (lib/alumnos.ts → ventaPendienteDe), ya la tiene; y el alumno de antes sin venta
       cargada que vuelve a comprar, además renueva (alumnoSinVentaConLaCompra). */
    const enlazado = alumnoSinVentaConLaCompra(e, ya, venta);
    return { alumnos: e.alumnos.map((a) => (a.id === ya.id ? enlazado : a)), tocado: enlazado };
  }
  if (venta.estado !== "activa") return sinCambios;
  const persona = personaDeVenta(e, venta);
  if (!persona.nombre) return sinCambios;
  const nuevo: Alumno = {
    id: nuevoId("alu"),
    nombre: persona.nombre,
    email: persona.email,
    pais: persona.pais || undefined,
    /* La cohorte no sale de la venta: se completa en el onboarding. */
    cohorte: "",
    plan: planDeVenta(e, venta),
    cuotaMensual: cuotaMensualDeVenta(cuotas ?? e.cuotas.filter((c) => c.ventaId === venta.id)),
    moneda: venta.moneda,
    estado: "activo",
    inicio: venta.fecha,
    progreso: 0,
    leadId: venta.contactoId,
    notas: "",
    creadoEn: ahora(),
    extra: {},
    etapaServicioId: etapaInicialDeServicio(e),
    ventaId: venta.id,
  };
  return { alumnos: [nuevo, ...e.alumnos], tocado: nuevo };
}

/* ---------- API publica (identica a la de antes) ---------- */

/* Lo que la planilla de Angelo guarda de cada cobro ("Característica de
   pago", "Ventas Nuevas vs Cuotas", el monto en pesos), calculado cuando el
   cobro entra. Se guarda y no se recalcula: es lo que se dijo ese día,
   igual que en la planilla. */
function conDatosDePlanilla(nuevos: Pago[], cuotasVenta: Cuota[], pagosVentaAntes: Pago[], esAlta: boolean): Pago[] {
  const cobradoAntes = pagosVentaAntes.reduce((a, p) => a + p.monto, 0);
  const cobradoAhora = nuevos.reduce((a, p) => a + p.monto, 0);
  const tipoVenta = tipoVentaDePago({ cuotasVenta, esAlta: esAlta || pagosVentaAntes.length === 0 });
  return nuevos.map((p) => {
    const cuota = cuotasVenta.find((c) => c.id === p.cuotaId);
    return {
      ...p,
      caracteristica: p.caracteristica
        ?? (cuota ? caracteristicaDePago({ cuota, cuotasVenta, cobradoAntes, cobradoAhora }) : undefined),
      tipoVenta: p.tipoVenta ?? tipoVenta,
      /* Un cobro de dLocal en otra moneda (pesos mexicanos, soles…) no tiene pesos argentinos: su cambio es de esa moneda. */
      montoArs: p.montoArs ?? (p.monedaLocal && p.monedaLocal !== "ARS" ? undefined : montoArsDe(p.monto, p.tipoCambio)),
    };
  });
}

/* Lo que se carga de un cobro además del monto: los datos de la planilla. */
export interface DatosCobro {
  procesadorId?: ID; monto: number; fecha: string; referencia?: string;
  movimientoId?: ID; comprobante?: Comprobante;
  tipoCambio?: number; montoArs?: number; pagador?: string; cuit?: string;
  cvu?: string; tipoCambioBlue?: number; tipoCambioFuente?: string;
  /* dLocal: la moneda del cliente y lo que pagó en ella (lib/moneda-local.ts). */
  monedaLocal?: string; montoLocal?: number;
}

/* Lo que se carga de una devolución (lib/devoluciones.ts). */
export interface DatosDevolucion {
  ventaId?: ID;
  monto: number;
  fecha: string;
  procesadorId?: ID;
  montoArs?: number;
  tipoCambio?: number;
  comprobante?: Comprobante;
  noDescontarAlCloser?: boolean;
  motivo?: string;
  notas?: string;
  /* La llamada de la que salió la venta; si no, la última de la persona. */
  sesionId?: ID;
  /* Qué más pasa: dar de baja la venta (como reembolsada) y dejar la llamada en «Devolución». */
  darDeBaja?: boolean;
  marcarLlamada?: boolean;
  /* Lo que informa la pasarela. */
  referencia?: string;
  proveedor?: ProveedorPasarela;
  /* La propuesta de la pasarela que se confirma con estos datos. */
  confirmaId?: ID;
  por?: string;
  extra?: Record<string, unknown>;
}

/* Los datos de la planilla que trae el cobro, sin los vacíos. El blue de
   referencia va sólo con un tipo de cambio: es contra qué se compara. El
   tilde de «chequeado» ya no lo pone quien carga: lo chequea otra persona
   (lib/control-cobros.ts). */
function extrasDeCobro(c: DatosCobro): Partial<Pago> {
  /* dLocal: la moneda, lo que pagó en ella y el cambio que resulta van juntos (lib/moneda-local.ts). */
  const local = c.monedaLocal && c.montoLocal && c.montoLocal > 0 ? camposDeMonedaLocal(c.monedaLocal, c.montoLocal, c.monto) : null;
  if (local) {
    return {
      ...local,
      ...(c.pagador?.trim() ? { pagador: c.pagador.trim() } : {}),
      ...(c.cuit?.trim() ? { cuit: c.cuit.trim() } : {}),
    };
  }
  const conCambio = Boolean(c.tipoCambio && c.tipoCambio > 0);
  return {
    ...(conCambio ? { tipoCambio: c.tipoCambio } : {}),
    ...(conCambio && c.montoArs && c.montoArs > 0 ? { montoArs: c.montoArs } : {}),
    ...(conCambio && c.tipoCambioBlue && c.tipoCambioBlue > 0
      ? { tipoCambioBlue: c.tipoCambioBlue, tipoCambioFuente: c.tipoCambioFuente } : {}),
    ...(c.pagador?.trim() ? { pagador: c.pagador.trim() } : {}),
    ...(c.cuit?.trim() ? { cuit: c.cuit.trim() } : {}),
    ...(c.cvu?.trim() ? { cvu: c.cvu.replace(/[\s.-]/g, "") } : {}),
  };
}

/* Cómo quedan los pagos de la pasarela que tocó un cobro (el que dejó de usar y
   el que usa ahora): sin cobros atados vuelve a pendiente y sin dueño; con
   cobros, se da por conciliado cuando lo imputado llega a su monto. `pagos` es
   la lista ya con el cambio. */
function movimientosDeCobros(e: EstadoApp, pagos: Pago[], ids: (ID | undefined)[], ventaId: ID): Map<ID, Movimiento> {
  const tocados = new Map<ID, Movimiento>();
  for (const mid of new Set(ids.filter(Boolean) as ID[])) {
    const m = e.movimientos.find((x) => x.id === mid);
    if (!m) continue;
    const suyos = pagos.filter((p) => p.movimientoId === mid);
    if (suyos.length === 0) {
      tocados.set(mid, {
        ...m, estado: "pendiente", vinculado: false,
        pagoId: undefined, cuotaId: undefined, ventaId: undefined, conciliadoEn: undefined, conciliadoPor: undefined,
      });
      continue;
    }
    const saldado = suyos.reduce((a, p) => a + p.monto, 0) >= m.monto - 0.01;
    const unaSola = suyos.length === 1;
    tocados.set(mid, {
      ...m,
      estado: saldado ? "conciliado" : "pendiente",
      pagoId: unaSola ? suyos[0].id : m.pagoId,
      cuotaId: unaSola ? suyos[0].cuotaId : m.cuotaId,
      ventaId,
      conciliadoEn: saldado ? (m.conciliadoEn ?? ahora()) : undefined,
      conciliadoPor: saldado ? (m.conciliadoPor ?? quienSoy(e)) : undefined,
    });
  }
  return tocados;
}

/* A la base va sólo lo de la conciliación, con los nulos escritos: quien no es
   de Finanzas no puede tocar otra columna del movimiento (lo frena un trigger).
   Siempre un UPDATE, nunca la fila entera: un upsert también pide permiso de
   INSERT, que un closer no tiene, y la base lo rechazaba entero. El cobro
   quedaba «pendiente» con su pago ya atado y se volvía a usar en otra venta
   (la seña de Andres Lopez, Dante 23/10). Igual la base ya lo pone al día sola
   (supabase/cobro-de-pasarela-una-vez.sql). */
function empujarMovimientos(tocados: Map<ID, Movimiento>) {
  for (const m of tocados.values()) {
    empujarUpdate("movimientos", [m.id], {
      estado: m.estado, vinculado: m.vinculado ?? false,
      pagoId: m.pagoId ?? null, cuotaId: m.cuotaId ?? null, ventaId: m.ventaId ?? null,
      conciliadoEn: m.conciliadoEn ?? null, conciliadoPor: m.conciliadoPor ?? null,
    });
  }
  /* Un depósito que quedó conciliado como el cobro de un cliente ya no es un pase entre cuentas (ver acciones.soltarPaseDeCobro). */
  for (const m of tocados.values()) if (m.estado === "conciliado") acciones.soltarPaseDeCobro(m);
}

/* ---------- La baja de una venta ----------
   Cancelada o reembolsada, la venta se va: las cuotas que faltaban cobrar
   se cancelan y su servicio pasa a baja. Es un borrado lógico, como pidió
   Yari: las cuotas quedan escritas como canceladas, no se borran, y lo
   cobrado queda como historial. Una cuota con algo pagado no se cancela
   (su plata existe); deja de contar como por cobrar porque la venta ya no
   está activa. Si la venta vuelve a activarse, esas mismas cuotas vuelven
   a estar pendientes y el servicio, al estado que tenía. */

const CUOTAS_DE_LA_BAJA = CLAVE_CUOTAS_DE_LA_BAJA;
const ESTADO_ANTES_DE_LA_BAJA = CLAVE_ESTADO_ANTES_DE_LA_BAJA;

export const esBaja = (v: Pick<Venta, "estado">) => v.estado === "cancelada" || v.estado === "reembolsada";

/* La baja también anula el contrato que no firmó y le saca los accesos que dio la app (lib/contratos-de-baja.ts, Liliana 27/11).
   Lo hace el servidor (el único que habla con PandaDoc, Wisboo, Telegram y Zoom) apenas la baja llega a la base, y el Shell le cuenta
   a quien la dio de baja qué se hizo. Si este pedido no sale (sin conexión, pestaña cerrada), la pasada de cada hora lo hace igual. */
export interface ResultadoDeBaja { texto: string; error: boolean }
const oyentesBaja = new Set<(r: ResultadoDeBaja) => void>();
export function alResolverseUnaBaja(f: (r: ResultadoDeBaja) => void): () => void {
  oyentesBaja.add(f);
  return () => { oyentesBaja.delete(f); };
}
function pedirSalidaPorBaja(ventaId: ID, ruta = "/api/contratos/baja") {
  if (!nube || typeof window === "undefined") return;
  const cliente = nube;
  void (async () => {
    await esperarGuardado(20_000);
    const token = (await cliente.auth.getSession()).data.session?.access_token;
    if (!token) return;
    const r = await fetch(ruta, {
      method: "POST", cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ ventaId }),
    });
    const j = (await r.json().catch(() => ({}))) as { resultado?: { aviso?: ResultadoDeBaja | null } | null; error?: string };
    const aviso = r.ok ? j.resultado?.aviso ?? null
      : { texto: ruta === "/api/contratos/baja"
        ? `La venta quedó dada de baja, pero no pude anular su contrato ni revisar sus accesos (${j.error ?? `error ${r.status}`}). Se vuelve a intentar solo en menos de una hora.`
        : `Quedó como incobrable, pero no pude anular su contrato (${j.error ?? `error ${r.status}`}). Se vuelve a intentar solo en menos de una hora.`, error: true };
    if (aviso) oyentesBaja.forEach((f) => f(aviso));
  })().catch(() => { /* Sin red: lo hace la pasada de cada hora. */ });
}

/** Las cuotas que cancelaría dar de baja la venta: pendientes y sin nada pagado. */
export function cuotasQueCancelaLaBaja(e: EstadoApp, ventaId: ID): Cuota[] {
  const pagado = cubiertoPorCuota(e.pagos, e.devoluciones);
  return e.cuotas.filter((c) => c.ventaId === ventaId && c.estado === "pendiente" && (pagado.get(c.id) ?? 0) < 0.01);
}

/** La venta activa más reciente de la misma persona, distinta de la que se da de baja (null si no hay otra). */
export function ventaVigenteDe(e: Pick<EstadoApp, "ventas">, venta: Pick<Venta, "id" | "contactoId">): Venta | null {
  if (!venta.contactoId) return null;
  return e.ventas
    .filter((v) => v.id !== venta.id && v.contactoId === venta.contactoId && v.estado === "activa")
    .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""))[0] ?? null;
}

function efectoDeBaja(e: EstadoApp, antes: Venta, despues: Venta): { venta: Venta; cuotas: Cuota[]; alumnos: Alumno[] } | null {
  if (esBaja(antes) === esBaja(despues)) {
    /* Editar una venta que sigue de baja no le borra qué cuotas canceló. */
    if (esBaja(despues) && antes.extra?.[CUOTAS_DE_LA_BAJA] && !despues.extra?.[CUOTAS_DE_LA_BAJA]) {
      return { venta: { ...despues, extra: { ...despues.extra, [CUOTAS_DE_LA_BAJA]: antes.extra[CUOTAS_DE_LA_BAJA] } }, cuotas: [], alumnos: [] };
    }
    return null;
  }
  if (esBaja(despues)) {
    const cuotas = cuotasQueCancelaLaBaja(e, despues.id).map((c) => ({ ...c, estado: "cancelada" as const }));
    /* Si la persona tiene OTRA venta activa (la que se cargó de más y se cancela: Alan Vargas, 16/11: la reserva y la venta que la completó
       quedaron en dos ventas), el servicio sigue siendo suyo: se pasa a esa venta, no a baja. Si no, Servicio lo veía de baja o como una
       reserva que nunca arranca, y no se lo dejaba corregir. */
    const vigente = ventaVigenteDe(e, despues);
    const alumnos = e.alumnos.filter((a) => a.ventaId === despues.id && (vigente || a.estado !== "baja"))
      .map((a) => vigente
        ? { ...a, ventaId: vigente.id, extra: { ...a.extra, ventaAntesDeLaBaja: despues.id } }
        : { ...a, estado: "baja" as const, extra: { ...a.extra, [ESTADO_ANTES_DE_LA_BAJA]: a.estado } });
    return {
      venta: { ...despues, extra: { ...despues.extra, [CUOTAS_DE_LA_BAJA]: cuotas.map((c) => c.id), bajaEn: ahora() } },
      cuotas, alumnos,
    };
  }
  /* Vuelve: lo que canceló la baja, pendiente otra vez. */
  const ids = new Set((antes.extra?.[CUOTAS_DE_LA_BAJA] as ID[] | undefined) ?? []);
  const cuotas = e.cuotas.filter((c) => ids.has(c.id) && c.estado === "cancelada").map((c) => ({ ...c, estado: "pendiente" as const }));
  const alumnos = [
    ...e.alumnos.filter((a) => a.ventaId === despues.id && a.estado === "baja" && a.extra?.[ESTADO_ANTES_DE_LA_BAJA])
      .map((a) => {
        const { [ESTADO_ANTES_DE_LA_BAJA]: previo, ...extra } = a.extra;
        return { ...a, estado: previo as Alumno["estado"], extra };
      }),
    /* El que se había pasado a otra venta activa al darla de baja vuelve a esta si se reactiva. */
    ...e.alumnos.filter((a) => a.extra?.ventaAntesDeLaBaja === despues.id)
      .map((a) => {
        const { ventaAntesDeLaBaja: _v, ...extra } = a.extra;
        return { ...a, ventaId: despues.id, extra };
      }),
  ];
  const { [CUOTAS_DE_LA_BAJA]: _c, bajaEn: _b, ...extra } = { ...antes.extra, ...despues.extra };
  return { venta: { ...despues, extra }, cuotas, alumnos };
}

/* Lo que llegó por Realtime también es más nuevo que una lectura que salió antes. */
function llegoDeLaBase(tabla: string, filas: { id: ID }[], borrados: ID[]) {
  const ops: Op[] = [];
  if (filas.length) ops.push({ tipo: "upsert", tabla, filas });
  if (borrados.length) ops.push({ tipo: "delete", tabla, ids: borrados });
  for (const op of ops) { conocidas.aplicar(op); recientes.recibida(op); }
}

export const acciones = {
  crear<T extends { id: ID }>(coleccion: Coleccion, registro: Omit<T, "id"> & { id?: ID }, etiqueta: string): ID {
    const e = snapshot();
    const nuevo = { ...registro, id: registro.id ?? nuevoId(coleccion.slice(0, 3)) } as T;
    const { lista, nuevo: act } = registrar(e, ENTIDAD_DE[coleccion] ?? "config", nuevo.id, etiqueta, "creo", `Se creó «${etiqueta}».`);
    /* Una llamada agendada a mano en la Agenda mueve a su lead igual que
       una de Calendly: a Sesión agendada (lib/etapas-auto.ts). */
    const t = nuevaTanda();
    if (coleccion === "sesiones") {
      const s = nuevo as unknown as Sesion;
      const lead = s.estado !== "cancelada" ? leadDeSesion(e.leads, s) : undefined;
      if (lead) moverEnTanda(t, e, lead, s.estado === "hecha" ? ["agendo", "llamada-hecha"] : ["agendo"], "agendó una llamada");
    }
    let siguiente = { ...e, [coleccion]: [nuevo, ...(e[coleccion] as unknown as T[])], actividad: lista } as EstadoApp;
    /* Lo que puso el CEO de su bolsillo baja sus honorarios: el descuento nace con el gasto (lib/bolsillo.ts). */
    const desc = coleccion === "gastos" ? sincronizarDescuentos(siguiente.gastos, [nuevo.id]) : null;
    if (desc) siguiente = { ...siguiente, gastos: desc.gastos };
    guardar(t.leads.size ? conTanda(siguiente, t) : siguiente);
    empujar({ tipo: "upsert", tabla: coleccion, filas: [nuevo, ...(desc?.guardar ?? [])] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [act] });
    if (t.leads.size) empujarTanda(t);
    return nuevo.id;
  },

  /* Cargar muchos gastos de una vez (pegados de una planilla, lib/gastos-masivos.ts): una sola anotación en la actividad y la
     escritura en lotes. Todos llevan el mismo `extra.cargaMasiva`, así se puede deshacer la carga entera. */
  cargarGastosEnLote(datos: Omit<Gasto, "id">[], loteId: ID = nuevoId("lote")): { loteId: ID; ids: ID[] } {
    if (datos.length === 0) return { loteId, ids: [] };
    const e = snapshot();
    const nuevos: Gasto[] = datos.map((d) => ({ ...d, id: nuevoId("gas"), extra: { ...d.extra, cargaMasiva: d.extra?.cargaMasiva ?? loteId } }));
    const total = nuevos.reduce((a, g) => a + g.monto, 0);
    const { lista, nuevo } = registrar(
      e, "transaccion", loteId, "Carga de gastos", "creo",
      `Se cargaron ${nuevos.length} ${nuevos.length === 1 ? "gasto" : "gastos"} de una planilla, por ${Math.round(total).toLocaleString("es-AR")} ${e.ajustes.monedaBase}.`,
    );
    guardar({ ...e, gastos: [...nuevos, ...e.gastos], actividad: lista });
    empujarEnLotes("gastos", nuevos);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return { loteId, ids: nuevos.map((g) => g.id) };
  },

  /* El pago de la tarjeta de crédito, repartido en sus compras (lib/reparto-tarjeta.ts): el gasto único se va y en su lugar quedan una compra por línea,
     cada una con su categoría, el mismo día, la misma cuenta y la misma referencia del banco. Suman lo que se pagó, así que la caja no cambia. */
  repartirPagoDeTarjeta(gastoId: ID, compras: readonly CompraDeTarjeta[]): { ok: true; ids: ID[] } | { ok: false; error: string } {
    const e = snapshot();
    const g = e.gastos.find((x) => x.id === gastoId);
    if (!g) return { ok: false, error: "No encuentro el gasto." };
    if (!esPagoDeTarjeta(g)) return { ok: false, error: "Este gasto no es el pago de la tarjeta de crédito, o ya está repartido." };
    const problema = problemaDelReparto(g.monto, compras);
    if (problema) return { ok: false, error: problema };
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const ahoraIso = ahora();
    const nuevos: Gasto[] = compras.map((c) => ({
      ...g, id: nuevoId("gas"), concepto: c.concepto.trim(), monto: r2(c.monto), categoria: c.categoria,
      grupo: categoriaDe(e, c.categoria)?.grupo ?? g.grupo, creadoEn: ahoraIso,
      notas: `Compra con la tarjeta de crédito · parte del pago de ${g.monto.toLocaleString("es-AR", { minimumFractionDigits: 2 })} del banco`,
      extra: { ...g.extra, repartidoDe: g.id, repartidoConcepto: g.concepto, repartidoMonto: g.monto, repartidoEn: ahoraIso },
    }));
    /* El centavo que deja el redondeo se lo lleva la última, para que sumen exacto. */
    const resto = r2(g.monto - nuevos.reduce((a, x) => a + x.monto, 0));
    if (resto !== 0) nuevos[nuevos.length - 1] = { ...nuevos[nuevos.length - 1], monto: r2(nuevos[nuevos.length - 1].monto + resto) };
    const { lista, nuevo } = registrar(
      e, "transaccion", g.id, g.concepto, "actualizo",
      `Se repartió el pago de la tarjeta de ${g.monto.toLocaleString("es-AR", { minimumFractionDigits: 2 })} ${g.moneda} en ${nuevos.length} ${nuevos.length === 1 ? "compra" : "compras"}: ${nuevos.map((x) => `${x.concepto} (${x.categoria})`).join(", ")}.`,
    );
    guardar({ ...e, gastos: [...nuevos, ...e.gastos.filter((x) => x.id !== g.id)], actividad: lista });
    empujar({ tipo: "upsert", tabla: "gastos", filas: nuevos });
    empujar({ tipo: "delete", tabla: "gastos", ids: [g.id] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return { ok: true, ids: nuevos.map((x) => x.id) };
  },

  /* Quitar varios gastos de una vez, con el motivo en la actividad (los pagos de la tarjeta que se reemplazan por sus compras, las comisiones de procesador
     que se cargaron como gasto y ya se calculan de cada cobro). Devuelve cuántos se quitaron. */
  quitarGastos(ids: readonly ID[], motivo: string): number {
    const e = snapshot();
    /* Con un gasto que alguien pagó de su bolsillo se va también lo que bajaba de los honorarios. */
    const set = new Set([...ids, ...sincronizarDescuentos(e.gastos.filter((g) => !ids.includes(g.id)), ids).borrar]);
    const quitar = e.gastos.filter((g) => set.has(g.id));
    if (quitar.length === 0) return 0;
    const total = quitar.reduce((a, g) => a + g.monto, 0);
    const lista = quitar.slice(0, 12).map((g) => `${g.concepto} ${g.monto.toLocaleString("es-AR", { minimumFractionDigits: 2 })}`).join(", ");
    const { lista: act, nuevo } = registrar(
      e, "transaccion", quitar[0].id, "Gastos quitados", "elimino",
      `Se quitaron ${quitar.length} ${quitar.length === 1 ? "gasto" : "gastos"} (${Math.round(total * 100) / 100} ${e.ajustes.monedaBase}): ${motivo}. ${lista}${quitar.length > 12 ? "…" : ""}.`,
    );
    guardar({ ...e, gastos: e.gastos.filter((g) => !set.has(g.id)), actividad: act });
    const borrar = quitar.map((g) => g.id);
    for (let i = 0; i < borrar.length; i += 100) empujar({ tipo: "delete", tabla: "gastos", ids: borrar.slice(i, i + 100) });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return quitar.length;
  },

  /* Marcar (o desmarcar) gastos como el PAGO de un sueldo o una comisión que ya se cuenta aparte (la liquidación o las comisiones de Finanzas): siguen en la
     caja y en Transacciones, pero no suman otra vez como costo ni en el profit de quienes cobran sobre él. Devuelve cuántos cambió. */
  marcarPagosDeEquipo(ids: readonly ID[], marcar: boolean): number {
    const e = snapshot();
    const set = new Set(ids);
    const cambian = e.gastos.filter((g) => set.has(g.id) && g.grupo !== "dueno" && !(marcar && bolsilloDe(g)) && (g.extra?.pagoDeEquipo === true) !== marcar);
    if (cambian.length === 0) return 0;
    const total = cambian.reduce((a, g) => a + g.monto, 0);
    const lista = cambian.slice(0, 12).map((g) => `${g.proveedor || g.concepto} ${g.monto.toLocaleString("es-AR", { minimumFractionDigits: 2 })}`).join(", ");
    const nuevos = cambian.map((g): Gasto => {
      const { pagoDeEquipo: _quitar, ...resto } = g.extra ?? {};
      return { ...g, extra: marcar ? { ...resto, pagoDeEquipo: true } : resto };
    });
    const porId = new Map(nuevos.map((g) => [g.id, g] as const));
    const { lista: act, nuevo } = registrar(
      e, "transaccion", cambian[0].id, "Pagos al equipo", "actualizo",
      marcar
        ? `Se marcaron ${cambian.length} ${cambian.length === 1 ? "gasto" : "gastos"} como pago al equipo (${Math.round(total * 100) / 100} ${e.ajustes.monedaBase}): ya los cuenta la liquidación o las comisiones, así que no suman otra vez como costo. ${lista}${cambian.length > 12 ? "…" : ""}.`
        : `Se desmarcaron ${cambian.length} ${cambian.length === 1 ? "gasto" : "gastos"} (${Math.round(total * 100) / 100} ${e.ajustes.monedaBase}): vuelven a sumar como costo. ${lista}${cambian.length > 12 ? "…" : ""}.`,
    );
    guardar({ ...e, gastos: e.gastos.map((g) => porId.get(g.id) ?? g), actividad: act });
    for (let i = 0; i < nuevos.length; i += 100) empujar({ tipo: "upsert", tabla: "gastos", filas: nuevos.slice(i, i + 100) });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return cambian.length;
  },

  /* Deshacer una carga masiva: se van todos los gastos de ese lote (los que se editaron después también). */
  deshacerCargaDeGastos(loteId: ID): number {
    const e = snapshot();
    const ids = e.gastos.filter((g) => g.extra?.cargaMasiva === loteId).map((g) => g.id);
    if (ids.length === 0) return 0;
    const { lista, nuevo } = registrar(e, "transaccion", loteId, "Carga de gastos", "elimino", `Se deshizo la carga de ${ids.length} ${ids.length === 1 ? "gasto" : "gastos"} de una planilla.`);
    guardar({ ...e, gastos: e.gastos.filter((g) => g.extra?.cargaMasiva !== loteId), actividad: lista });
    for (let i = 0; i < ids.length; i += 100) empujar({ tipo: "delete", tabla: "gastos", ids: ids.slice(i, i + 100) });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return ids.length;
  },

  actualizar<T extends { id: ID }>(coleccion: Coleccion, id: ID, cambios: Partial<T>, etiqueta: string, detalle?: string) {
    const e = snapshot();
    /* El closer no cancela, devuelve ni reactiva una venta (Yari, 02/10): la base
       lo traba igual (supabase/devoluciones.sql); acá ni se intenta. */
    if (coleccion === "ventas" && acceso && !puedeDarDeBaja(acceso)) {
      const antesV = e.ventas.find((v) => v.id === id);
      const nuevo = (cambios as Partial<Venta>).estado;
      if (antesV && nuevo !== undefined && nuevo !== antesV.estado && (esBaja({ estado: nuevo }) || esBaja(antesV))) {
        negada("ventas", "Tu tipo de cuenta no puede cancelar, devolver ni reactivar una venta: lo hace Finanzas o el director comercial.");
        return;
      }
    }
    let lista = (e[coleccion] as unknown as T[]).map((x) => (x.id === id ? { ...x, ...cambios } : x));
    const { lista: act, nuevo } = registrar(e, ENTIDAD_DE[coleccion] ?? "config", id, etiqueta, "actualizo", detalle ?? `Se editó «${etiqueta}».`);
    /* Una venta que se da de baja (o vuelve) arrastra sus cuotas y su servicio. */
    const antes = coleccion === "ventas" ? e.ventas.find((v) => v.id === id) : undefined;
    const baja = antes ? efectoDeBaja(e, antes, (lista as unknown as Venta[]).find((v) => v.id === id) ?? antes) : null;
    if (baja) lista = (lista as unknown as Venta[]).map((v) => (v.id === id ? baja.venta : v)) as unknown as T[];
    const cuotasPorId = new Map((baja?.cuotas ?? []).map((c) => [c.id, c] as const));
    const alumnosPorId = new Map((baja?.alumnos ?? []).map((a) => [a.id, a] as const));
    /* El gasto que alguien pagó de su bolsillo lleva atado su descuento en honorarios: cambia con él. */
    const desc = coleccion === "gastos" ? sincronizarDescuentos(lista as unknown as Gasto[], [id]) : null;
    if (desc) lista = desc.gastos as unknown as T[];
    guardar({
      ...e, [coleccion]: lista, actividad: act,
      ...(baja ? {
        cuotas: e.cuotas.map((c) => cuotasPorId.get(c.id) ?? c),
        alumnos: e.alumnos.map((a) => alumnosPorId.get(a.id) ?? a),
      } : {}),
    } as EstadoApp);
    const fila = lista.find((x) => x.id === id);
    if (fila) empujar({ tipo: "upsert", tabla: coleccion, filas: [fila, ...((desc?.guardar ?? []) as unknown as T[])] });
    if (desc?.borrar.length) empujar({ tipo: "delete", tabla: coleccion, ids: desc.borrar });
    if (baja?.cuotas.length) empujarEnLotes("cuotas", baja.cuotas);
    if (baja?.alumnos.length) empujar({ tipo: "upsert", tabla: "alumnos", filas: baja.alumnos });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    if (baja && esBaja(baja.venta)) pedirSalidaPorBaja(id);
  },

  /* Como actualizar, pero a la base va sólo lo que cambió (un UPDATE de esas
     columnas, no la fila entera). Para las filas que también escriben otros
     —las llamadas: el webhook de Calendly, el CRM desde otra pestaña—, que
     esta copia puede tener vieja: con la fila entera, marcar «Se hizo» en la
     Agenda borraba lo que el setter había cargado en el CRM esa mañana. */
  actualizarParcial<T extends { id: ID }>(coleccion: Coleccion, id: ID, cambios: Partial<T>, etiqueta: string, detalle?: string) {
    if (Object.keys(cambios).length === 0) return;
    const e = snapshot();
    const lista = (e[coleccion] as unknown as T[]).map((x) => (x.id === id ? { ...x, ...cambios } : x));
    const { lista: act, nuevo } = registrar(e, ENTIDAD_DE[coleccion] ?? "config", id, etiqueta, "actualizo", detalle ?? `Se editó «${etiqueta}».`);
    /* Una llamada marcada como hecha en la Agenda pasa a su lead a
       Propuesta, igual que desde el CRM (lib/etapas-auto.ts). */
    const t = nuevaTanda();
    if (coleccion === "sesiones") {
      const antes = e.sesiones.find((s) => s.id === id);
      const despues = (lista as unknown as Sesion[]).find((s) => s.id === id);
      const eventos = antes && despues ? eventosDeLlamada(antes, despues, opcionesDe(e.ajustes, "estadoLlamada")) : [];
      const lead = eventos.length && despues ? leadDeSesion(e.leads, despues) : undefined;
      if (lead && despues) moverEnTanda(t, e, lead, eventos, `por su llamada del ${fechaCorta(despues.inicia)}`);
    }
    const siguiente = { ...e, [coleccion]: lista, actividad: act } as EstadoApp;
    guardar(t.leads.size ? conTanda(siguiente, t) : siguiente);
    empujarUpdate(coleccion, [id], Object.fromEntries(Object.entries(cambios).map(([k, v]) => [k, v === undefined ? null : v])));
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    if (t.leads.size) empujarTanda(t);
  },

  /* El setter marca (o desmarca) una agenda como suya (Daniel, 24/10). Lo decide la base
     (marcar_agenda_de_setter): sólo un setter, sólo a su nombre, sin pisar la de otro setter, y si esa
     persona ya tenía la venta cargada sin setter, la venta lo toma. Acá se refleja sin volver a escribirlo.
     Sin nube (la app local), queda sólo en memoria. */
  async marcarAgendaDeSetter(sesionId: ID, mia: boolean, setterId: ID): Promise<{ ok: true; ventas: number } | { ok: false; error: string }> {
    let ventas = 0;
    if (nube) {
      const r = await nube.rpc("marcar_agenda_de_setter", { p_sesion: sesionId, p_mia: mia });
      if (r.error) {
        return { ok: false, error: /^(Sólo un setter|Esa agenda|No encontré)/.test(r.error.message) ? r.error.message : "No se pudo marcar la agenda. Probá de nuevo." };
      }
      ventas = Number((r.data as { ventas?: number } | null)?.ventas ?? 0);
    }
    acciones.aplicarDeLaNube<Sesion>("sesiones", { [sesionId]: mia ? { setterId, setterMarcadoEn: ahora() } : { setterId: undefined, setterMarcadoEn: undefined } });
    return { ok: true, ventas };
  },

  /* Las que el setter agendó por Google Calendar con un mail que no está en el CRM (Daniel, 29/12): la base no adivina de quién son
     (hay nombres iguales) y él lo dice en Mi panel → Sumar agendas. Las demás entran solas (supabase/agendas-del-setter-de-google.sql). */
  async agendasDeGoogleSinPersona(): Promise<AgendaSinPersona[]> {
    if (!nube) return [];
    const r = await nube.rpc("agendas_de_google_sin_persona");
    return r.error ? [] : ((r.data ?? []) as AgendaSinPersona[]);
  },
  async atarAgendaDeGoogle(evento: string, personaId: ID): Promise<{ ok: true; ventas: number } | { ok: false; error: string }> {
    if (!nube) return { ok: false, error: "Esta copia no está conectada a la base." };
    const r = await nube.rpc("atar_agenda_de_google", { p_evento: evento, p_persona: personaId });
    if (r.error) {
      return { ok: false, error: /^(Sólo un setter|Esa agenda|No encontré|No se pudo)/.test(r.error.message) ? r.error.message : "No se pudo sumar la agenda. Probá de nuevo." };
    }
    const d = r.data as { sesion?: Sesion; ventas?: number } | null;
    if (d?.sesion) acciones.recibirDeLaNube<Sesion>("sesiones", [d.sesion]);
    return { ok: true, ventas: Number(d?.ventas ?? 0) };
  },

  /* Lo que cambió en la base sin pasar por esta pantalla (lo escriben el
     cron o un webhook): se aplica SÓLO en memoria, sin volver a escribirlo.
     Si se empujara, una pestaña vieja podría pisar un número más nuevo. */
  aplicarDeLaNube<T extends { id: ID }>(coleccion: Coleccion, cambiosPorId: Record<ID, Partial<T>>) {
    const e = snapshot();
    let cambio = false;
    const lista = (e[coleccion] as unknown as T[]).map((x) => {
      const c = cambiosPorId[x.id];
      if (!c) return x;
      const distinto = Object.entries(c).some(([k, v]) => JSON.stringify((x as Record<string, unknown>)[k]) !== JSON.stringify(v));
      if (!distinto) return x;
      cambio = true;
      return { ...x, ...c };
    });
    if (!cambio) return;
    for (const [id, c] of Object.entries(cambiosPorId)) {
      const op: Op = { tipo: "update", tabla: coleccion, ids: [id], cambios: c as Record<string, unknown> };
      conocidas.aplicar(op);
      recientes.recibida(op);
    }
    guardar({ ...e, [coleccion]: lista } as EstadoApp);
  },

  actualizarSilencioso<T extends { id: ID }>(coleccion: Coleccion, id: ID, cambios: Partial<T>) {
    const e = snapshot();
    const lista = (e[coleccion] as unknown as T[]).map((x) => (x.id === id ? { ...x, ...cambios } : x));
    guardar({ ...e, [coleccion]: lista } as EstadoApp);
    const fila = lista.find((x) => x.id === id);
    if (fila) empujar({ tipo: "upsert", tabla: coleccion, filas: [fila] });
  },

  /* Filas que llegaron por Realtime (una agenda nueva de Calendly, una
     cancelación, lo que cargó otro del equipo): entran a la memoria sin
     volver a escribirse. A diferencia de aplicarDeLaNube, también suma las
     que no estaban y saca las que se borraron. */
  recibirDeLaNube<T extends { id: ID }>(coleccion: Coleccion, filas: T[], borrados: ID[] = []) {
    const e = snapshot();
    llegoDeLaBase(coleccion, filas, borrados);
    const llegan = new Map(filas.map((f) => [f.id, f] as const));
    const fuera = new Set(borrados);
    let cambio = false;
    const lista = (e[coleccion] as unknown as T[]).flatMap((x) => {
      if (fuera.has(x.id)) { cambio = true; return []; }
      const n = llegan.get(x.id);
      if (!n) return [x];
      llegan.delete(x.id);
      const junto = { ...x, ...n };
      if (JSON.stringify(junto) === JSON.stringify(x)) return [x];
      cambio = true;
      return [junto];
    });
    const nuevas = [...llegan.values()];
    if (!cambio && nuevas.length === 0) return;
    guardar({ ...e, [coleccion]: [...nuevas, ...lista] } as EstadoApp);
  },

  /* ---------- El CRM ----------
     Lo que el equipo carga sobre una agenda: Pre-Call, Estado de Llamada,
     notas, grabación y Estado Pre-Call. A la base va sólo lo que cambió.

     El Estado de Llamada dice además si la llamada se hizo: elegir «Compra
     Full» es lo mismo que marcar «Se hizo» en la Agenda, e «Inasistió», que
     «No vino». Así la asistencia del Dashboard no se carga dos veces. */
  editarLlamada(id: ID, cambios: CambiosLlamada, detalle: string) {
    acciones.editarLlamadas([{ id, cambios, detalle }]);
  },

  /* Lo mismo en varias agendas de una vez (elegir filas y cargarles el
     mismo Pre-Call, o deshacerlo): se guarda una sola vez. Agenda por agenda,
     con miles cargadas, cada una volvía a escribir todo el estado y la
     pantalla se quedaba congelada.

     Devuelve de qué etapa a cuál pasó cada lead que se movió, para
     deshacerlo: con `restaurarEtapas` vuelven a la de antes en vez de
     moverse solos (si nada los movió después). */
  editarLlamadas(lista: PedidoLlamada[], restaurarEtapas?: Record<ID, CambioEtapa>): {
    etapas: Record<ID, CambioEtapa>;
    /* A qué etapa pasó cada lead que se movió, para avisarlo. */
    movidos: { leadId: ID; etapa: string }[];
  } {
    const e = snapshot();
    const t = nuevaTanda();
    cargarLlamadas(t, e, lista, restaurarEtapas);
    if (t.sesiones.size === 0 && t.leads.size === 0) return { etapas: {}, movidos: [] };
    guardar(conTanda(e, t));
    empujarTanda(t);
    /* Una llamada que pasó a «Devolución» (no al deshacer): hay una devolución que cargar. */
    if (!restaurarEtapas && oyentesDevolucion.size > 0) {
      const opciones = opcionesDe(e.ajustes, "estadoLlamada");
      const porId = new Map(e.sesiones.map((x) => [x.id, x] as const));
      for (const [id, despues] of t.sesiones) {
        const op = despues.estadoLlamada ? opciones.find((o) => o.nombre === despues.estadoLlamada) : undefined;
        if (op?.oportunidad === "devolucion" && porId.get(id)?.estadoLlamada !== despues.estadoLlamada) {
          oyentesDevolucion.forEach((f) => f({ sesionId: id }));
        }
      }
    }
    return {
      etapas: t.etapas,
      movidos: [...t.leads.values()].map((l) => ({ leadId: l.id, etapa: e.etapas.find((x) => x.id === l.etapaId)?.nombre ?? "" })),
    };
  },

  /* Pasar cuotas a otro closer: desde ahora sus cobros comisionan para él
     (lib/finanzas.ts: closerDeCuota). La venta sigue a nombre de quien la
     cerró. `null` las devuelve al closer de la venta. Una sola escritura a
     la base y un registro en la actividad. */
  reasignarCuotas(ids: ID[], closerId: ID | null, detalle: string) {
    if (ids.length === 0) return;
    const e = snapshot();
    const cuales = new Set(ids);
    const cuotas = e.cuotas.map((c) => (cuales.has(c.id) ? { ...c, closerId: closerId ?? undefined } : c));
    const { lista: act, nuevo } = registrar(e, "config", closerId ?? ids[0], "Cuotas de closer", "actualizo", detalle);
    guardar({ ...e, cuotas, actividad: act });
    empujarUpdate("cuotas", ids, { closerId });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Cambiarle la fecha a una cuota (reunión del 15/10: «el cliente pide
     arrastrarla al mes siguiente»). `vence` es aaaa-mm-dd. La nota deja dicho
     de cuándo a cuándo y por qué, y queda en la actividad. */
  reprogramarCuota(id: ID, vence: string, motivo: string) {
    const e = snapshot();
    const c = e.cuotas.find((x) => x.id === id);
    if (!c || !/^\d{4}-\d{2}-\d{2}$/.test(vence)) return;
    const venta = e.ventas.find((v) => v.id === c.ventaId);
    const nombre = c.esReserva ? "la reserva" : `la cuota ${c.numero}`;
    const de = c.vence ? c.vence.slice(0, 10) : "sin fecha";
    const linea = `Fecha cambiada del ${de} al ${vence}${motivo.trim() ? `: ${motivo.trim()}` : ""}`;
    const notas = c.notas ? `${c.notas} | ${linea}` : linea;
    const nueva = new Date(`${vence}T12:00:00-03:00`).toISOString();
    const cuotas = e.cuotas.map((x) => (x.id === id ? { ...x, vence: nueva, notas } : x));
    const { lista: act, nuevo } = registrar(e, "transaccion", c.ventaId, venta?.contactoNombre ?? "Venta", "actualizo", `Se pasó ${nombre} del ${de} al ${vence}.${motivo.trim() ? ` Motivo: ${motivo.trim()}` : ""}`);
    guardar({ ...e, cuotas, actividad: act });
    empujar({ tipo: "update", tabla: "cuotas", ids: [id], cambios: { vence: nueva, notas } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Cómo va el cobro de una cuota vencida (Aldana, 28/10): el closer marca «contactado», «no responde» o que pide dar de baja por
     falta de pago, y Finanzas lo ve. `null` borra la marca. Queda en la actividad. */
  seguirCobro(cuotaId: ID, estado: EstadoSeguimientoCobro | null, nota?: string) {
    const e = snapshot();
    const c = e.cuotas.find((x) => x.id === cuotaId);
    if (!c) return;
    const venta = e.ventas.find((v) => v.id === c.ventaId);
    const seguimiento: SeguimientoCobro | undefined = estado
      ? { estado, ...(nota?.trim() ? { nota: nota.trim() } : {}), por: firma(e), en: ahora() }
      : undefined;
    const nombre = c.esReserva ? "la reserva" : `la cuota ${c.numero}`;
    const detalle = seguimiento
      ? `Cobranza de ${nombre}: ${textoDeSeguimiento(seguimiento.estado).toLowerCase()}${seguimiento.nota ? `. ${seguimiento.nota}` : ""}`
      : `Se sacó la marca de cobranza de ${nombre}.`;
    const cuotas = e.cuotas.map((x) => {
      if (x.id !== cuotaId) return x;
      const { seguimientoCobro: _antes, ...resto } = x;
      void _antes;
      return seguimiento ? { ...resto, seguimientoCobro: seguimiento } : resto;
    });
    const { lista: act, nuevo } = registrar(e, "transaccion", c.ventaId, venta?.contactoNombre ?? "Venta", "actualizo", detalle);
    guardar({ ...e, cuotas, actividad: act });
    empujar({ tipo: "update", tabla: "cuotas", ids: [cuotaId], cambios: { seguimientoCobro: seguimiento ?? null } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Una nota en la bitácora del cobro de una cuota (Aldana, 15/12). Se suma a las anteriores; queda en la actividad de la venta. */
  anotarCobro(cuotaId: ID, texto: string): NotaCobro | null {
    const t = texto.trim();
    const e = snapshot();
    const c = e.cuotas.find((x) => x.id === cuotaId);
    if (!c || !t) return null;
    const nota: NotaCobro = { id: nuevoId("nc"), texto: t.slice(0, 1000), por: firma(e), en: ahora() };
    const notasCobro = [...(c.notasCobro ?? []), nota];
    const venta = e.ventas.find((v) => v.id === c.ventaId);
    const nombre = c.esReserva ? "la reserva" : `la cuota ${c.numero}`;
    const cuotas = e.cuotas.map((x) => (x.id === cuotaId ? { ...x, notasCobro } : x));
    const { lista: act, nuevo } = registrar(e, "transaccion", c.ventaId, venta?.contactoNombre ?? "Venta", "actualizo", `Nota del cobro de ${nombre}: ${nota.texto}`);
    guardar({ ...e, cuotas, actividad: act });
    empujar({ tipo: "update", tabla: "cuotas", ids: [cuotaId], cambios: { notasCobro } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return nota;
  },

  /* Borrar una nota propia de la bitácora del cobro (la de otro no: es lo que quedó asentado). */
  borrarNotaCobro(cuotaId: ID, notaId: ID) {
    const e = snapshot();
    const c = e.cuotas.find((x) => x.id === cuotaId);
    const nota = c?.notasCobro?.find((n) => n.id === notaId);
    if (!c || !nota || nota.por !== firma(e)) return;
    const notasCobro = (c.notasCobro ?? []).filter((n) => n.id !== notaId);
    const cuotas = e.cuotas.map((x) => (x.id === cuotaId ? { ...x, notasCobro } : x));
    guardar({ ...e, cuotas });
    empujar({ tipo: "update", tabla: "cuotas", ids: [cuotaId], cambios: { notasCobro } });
  },

  /* Cambiar el plan de pagos de una venta (Aldana, 28/10: el cliente que pagaba en dos cuotas va a pagar en tres). Lo que falta
     cobrar —las cuotas pendientes sin ningún cobro— se vuelve a repartir en `plan`; lo cobrado no se toca y el precio de la venta
     queda igual (el plan tiene que sumar lo mismo). Las cuotas de antes se reemplazan por las nuevas, que siguen la numeración, y
     lo que decían queda en sus notas. Devuelve lo que pasó, o null si no se pudo. */
  cambiarPlanDeCuotas(ventaId: ID, plan: CuotaDePlan[], motivo: string): string | null {
    const e = snapshot();
    const venta = e.ventas.find((v) => v.id === ventaId);
    if (!venta || venta.estado !== "activa" || !motivo.trim()) return null;
    const viejas = cuotasARepartir(e, ventaId);
    const total = totalARepartir(viejas);
    if (viejas.length === 0 || problemaDelPlan(total, plan)) return null;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const ids = new Set(viejas.map((c) => c.id));
    const deAntes = viejas.map((c) => `${c.numero}: ${c.monto}${c.vence ? ` el ${c.vence.slice(0, 10)}` : ""}`).join("; ");
    const hoy = ahora().slice(0, 10);
    const linea = `Plan cambiado el ${hoy}: antes ${viejas.length === 1 ? "la cuota" : "las cuotas"} ${deAntes}. Motivo: ${motivo.trim()}`;
    let numero = Math.max(0, ...e.cuotas.filter((c) => c.ventaId === ventaId && !ids.has(c.id) && !c.esReserva).map((c) => c.numero));
    /* Quien heredó las cuotas sigue cobrando por las nuevas, si era el mismo en todas. */
    const herederos = new Set(viejas.map((c) => c.closerId ?? ""));
    const closerId = herederos.size === 1 ? [...herederos][0] || undefined : undefined;
    const nuevas: Cuota[] = plan.map((p) => ({
      id: nuevoId("cuo"), ventaId, numero: ++numero, monto: r2(p.monto),
      vence: new Date(`${p.vence}T12:00:00-03:00`).toISOString(), estado: "pendiente", esReserva: false, notas: linea,
      ...(closerId ? { closerId } : {}),
    }));
    const detalle = `Se cambió el plan de pagos: ${total} que faltaban cobrar pasaron de ${viejas.length} ${viejas.length === 1 ? "cuota" : "cuotas"} a ${nuevas.length} (${nuevas.map((c) => `${c.numero}: ${c.monto} el ${(c.vence ?? "").slice(0, 10)}`).join("; ")}). Motivo: ${motivo.trim()}`;
    const { lista: act, nuevo } = registrar(e, "transaccion", ventaId, venta.contactoNombre ?? "Venta", "actualizo", detalle);
    guardar({ ...e, cuotas: [...e.cuotas.filter((c) => !ids.has(c.id)), ...nuevas], actividad: act });
    empujar({ tipo: "delete", tabla: "cuotas", ids: [...ids] });
    empujar({ tipo: "upsert", tabla: "cuotas", filas: nuevas });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return detalle;
  },

  /* Dar una cuota por incobrable (no se va a cobrar), con el motivo. Sale de lo
     que falta cobrar como una cuota cancelada; `reactivarCuota` la devuelve. */
  marcarIncobrable(id: ID, motivo: string) {
    const e = snapshot();
    const c = e.cuotas.find((x) => x.id === id);
    if (!c || !motivo.trim()) return;
    const venta = e.ventas.find((v) => v.id === c.ventaId);
    const nombre = c.esReserva ? "la reserva" : `la cuota ${c.numero}`;
    const notas = notasDeIncobrable(c, motivo);
    const cuotas = e.cuotas.map((x) => (x.id === id ? { ...x, estado: "cancelada" as const, notas } : x));
    const { lista: act, nuevo } = registrar(e, "transaccion", c.ventaId, venta?.contactoNombre ?? "Venta", "actualizo", `Se dio por incobrable ${nombre}. Motivo: ${motivo.trim()}`);
    guardar({ ...e, cuotas, actividad: act });
    empujar({ tipo: "update", tabla: "cuotas", ids: [id], cambios: { estado: "cancelada", notas } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    /* Sólo la reserva y lo que faltaba dado por incobrable: su contrato sin firmar se anula (Liliana, 11/12). Lo hace el servidor. */
    if (reservaCerradaPorIncobrable(cuotas.filter((x) => x.ventaId === c.ventaId))) pedirSalidaPorBaja(c.ventaId, "/api/contratos/incobrable");
  },

  reactivarCuota(id: ID) {
    const e = snapshot();
    const c = e.cuotas.find((x) => x.id === id);
    if (!c || !esIncobrable(c)) return;
    const venta = e.ventas.find((v) => v.id === c.ventaId);
    const nombre = c.esReserva ? "la reserva" : `la cuota ${c.numero}`;
    const notas = notasSinIncobrable(c);
    const cuotas = e.cuotas.map((x) => (x.id === id ? { ...x, estado: "pendiente" as const, notas } : x));
    const { lista: act, nuevo } = registrar(e, "transaccion", c.ventaId, venta?.contactoNombre ?? "Venta", "actualizo", `Se volvió a cobrar ${nombre}: ya no es incobrable.`);
    guardar({ ...e, cuotas, actividad: act });
    empujar({ tipo: "update", tabla: "cuotas", ids: [id], cambios: { estado: "pendiente", notas: notas ?? null } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Corregir lo que vale una cuota que todavía no se cobró entera, o quitar una que sobra (Dante, 21/10:
     el cliente tenía que pagar 450 y la venta quedó en 499, con una cuota de 49,01 de más). El precio de la
     venta se ajusta por la diferencia, así cuotas y venta siguen sumando lo mismo. Una cuota con cobros no se
     quita: primero se corrige o se borra el cobro. Devuelve el texto de lo que pasó, o null si no se pudo. */
  corregirCuota(id: ID, cambio: { monto: number } | { quitar: true }, motivo: string): string | null {
    const e = snapshot();
    const c = e.cuotas.find((x) => x.id === id);
    if (!c || c.estado !== "pendiente" || !motivo.trim()) return null;
    const venta = e.ventas.find((v) => v.id === c.ventaId);
    const cobrado = cubiertoDeCuota(id, e.pagos, e.devoluciones);
    const nombre = c.esReserva ? "la reserva" : `la cuota ${c.numero}`;
    const quitar = "quitar" in cambio;
    const montoNuevo = quitar ? 0 : Math.round(cambio.monto * 100) / 100;
    /* Igual a lo cobrado se puede: la cuota queda saldada (Aldana, 24/10: Demian pagó 976 por Stripe y la cuota era de
       979 por el redondeo del plan; «tenía que ser más» no dejaba cerrarla). Menos que lo cobrado, no. */
    if (quitar ? cobrado > 0 : montoNuevo < cobrado - 0.005 || montoNuevo <= 0 || montoNuevo === c.monto) return null;
    const saldada = !quitar && cobrado > 0 && montoNuevo <= cobrado + 0.005;
    const diferencia = montoNuevo - c.monto;
    const precioNuevo = venta ? Math.max(0, Math.round((venta.precioAcordado + diferencia) * 100) / 100) : undefined;
    const texto = quitar
      ? `Se quitó ${nombre} de ${c.monto}.`
      : `${nombre[0].toUpperCase()}${nombre.slice(1)} pasó de ${c.monto} a ${montoNuevo}.`;
    const linea = `${texto.replace(/\.$/, "")}: ${motivo.trim()}`;
    const detalle = `${texto}${precioNuevo !== undefined && venta ? ` El precio de la venta pasó de ${venta.precioAcordado} a ${precioNuevo}.` : ""} Motivo: ${motivo.trim()}`;
    const ventas = venta && precioNuevo !== undefined ? e.ventas.map((v) => (v.id === venta.id ? { ...v, precioAcordado: precioNuevo } : v)) : e.ventas;
    const notas = c.notas ? `${c.notas} | ${linea}` : linea;
    const cuotas = quitar ? e.cuotas.filter((x) => x.id !== id) : e.cuotas.map((x) => (x.id === id ? { ...x, monto: montoNuevo, notas, ...(saldada ? { estado: "pagada" as const } : {}) } : x));
    const { lista: act, nuevo } = registrar(e, "transaccion", c.ventaId, venta?.contactoNombre ?? "Venta", "actualizo", detalle);
    guardar({ ...e, cuotas, ventas, actividad: act });
    if (quitar) empujar({ tipo: "delete", tabla: "cuotas", ids: [id] });
    else empujar({ tipo: "update", tabla: "cuotas", ids: [id], cambios: { monto: montoNuevo, notas, ...(saldada ? { estado: "pagada" } : {}) } });
    if (venta && precioNuevo !== undefined) empujar({ tipo: "update", tabla: "ventas", ids: [venta.id], cambios: { precioAcordado: precioNuevo } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return detalle;
  },

  /* Cambió lo que vale la venta (otro producto o un descuento): se rearma el plan de lo que falta sin tocar lo cobrado
     (lib/cambio-de-plan.ts). Dante, 27/10: la seña era para Hackear AI y al final compró el Downsell. */
  rearmarPlanDeVenta(ventaId: ID, a: { precio: number; productoId?: ID; cantidad: number; primera: string; motivo?: string }): string | null {
    const e = snapshot();
    const venta = e.ventas.find((v) => v.id === ventaId);
    if (!venta || !(a.precio >= 0)) return null;
    const plan = rearmarPlan(e.cuotas, conLoQueVuelve(e.pagos, e.devoluciones), { ventaId, precio: a.precio, cantidad: a.cantidad, primera: a.primera, nuevoId: () => nuevoId("cuo"), motivo: a.motivo });
    const quitar = new Set(plan.quitadas.map((c) => c.id));
    const saldadas = new Map(plan.saldadas.map((c) => [c.id, c] as const));
    const cuotas = [...plan.nuevas, ...e.cuotas.filter((c) => !quitar.has(c.id)).map((c) => saldadas.get(c.id) ?? c)];
    const productoId = a.productoId ?? venta.productoId;
    const ventaNueva: Venta = { ...venta, precioAcordado: a.precio, productoId };
    /* El plan del alumno sale del producto de la venta: si cambió, también. */
    const planNuevo = planDeVenta(e, ventaNueva);
    const alumnosTocados = productoId !== venta.productoId
      ? e.alumnos.filter((x) => x.ventaId === ventaId && x.plan !== planNuevo).map((x) => ({ ...x, plan: planNuevo }))
      : [];
    const nombreProd = (id?: ID) => e.productos.find((p) => p.id === id)?.nombre ?? "Venta";
    const detalle = `${productoId !== venta.productoId ? `Cambió de ${nombreProd(venta.productoId)} a ${nombreProd(productoId)}. ` : ""}`
      + `El valor pasó de ${venta.precioAcordado} a ${a.precio}. Cobrado: ${plan.cobrado}. `
      + (plan.nuevas.length ? `Lo que falta (${plan.falta}) quedó en ${plan.nuevas.length} ${plan.nuevas.length === 1 ? "cuota" : "cuotas"}.` : plan.falta < -0.009 ? `Ya se cobró ${-plan.falta} más de lo que vale ahora.` : "No queda nada por cobrar.")
      + (a.motivo ? ` Motivo: ${a.motivo}` : "");
    const { lista, nuevo } = registrar(e, "transaccion", ventaId, venta.contactoNombre, "actualizo", detalle);
    const alumnosPorId = new Map(alumnosTocados.map((x) => [x.id, x] as const));
    guardar({
      ...e, cuotas, actividad: lista,
      ventas: e.ventas.map((v) => (v.id === ventaId ? ventaNueva : v)),
      alumnos: alumnosTocados.length ? e.alumnos.map((x) => alumnosPorId.get(x.id) ?? x) : e.alumnos,
    });
    empujar({ tipo: "update", tabla: "ventas", ids: [ventaId], cambios: { precioAcordado: a.precio, productoId: productoId ?? null } });
    if (quitar.size) empujar({ tipo: "delete", tabla: "cuotas", ids: [...quitar] });
    const escritas = [...plan.saldadas, ...plan.nuevas];
    if (escritas.length) empujar({ tipo: "upsert", tabla: "cuotas", filas: escritas });
    for (const x of alumnosTocados) empujar({ tipo: "update", tabla: "alumnos", ids: [x.id], cambios: { plan: x.plan } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return detalle;
  },

  /* Los tipos de cuenta (Equipo → Tipos de cuenta). Los escriben sólo los
     dueños (la base rechaza a cualquier otro) y el de Dueño no se toca. */
  guardarTipoCuenta(t: TipoCuenta, detalle: string) {
    if (t.id === "dueno") return;
    const e = snapshot();
    const fila: TipoCuenta = { ...t, actualizadoEn: ahora() };
    const existe = e.tiposCuenta.some((x) => x.id === t.id);
    const tiposCuenta = existe ? e.tiposCuenta.map((x) => (x.id === t.id ? fila : x)) : [...e.tiposCuenta, fila];
    const { lista, nuevo } = registrar(e, "config", t.id, "Tipos de cuenta", existe ? "actualizo" : "creo", detalle);
    guardar({ ...e, tiposCuenta, actividad: lista });
    empujar({ tipo: "upsert", tabla: "tipos_cuenta", filas: [fila] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  borrarTipoCuenta(id: ID, detalle: string) {
    if (id === "dueno" || id === "equipo") return;
    const e = snapshot();
    const { lista, nuevo } = registrar(e, "config", id, "Tipos de cuenta", "elimino", detalle);
    guardar({ ...e, tiposCuenta: e.tiposCuenta.filter((x) => x.id !== id), actividad: lista });
    empujar({ tipo: "delete", tabla: "tipos_cuenta", ids: [id] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* La configuración del CRM (opciones de cada campo, qué agendas entran en
     cada tabla). Renombrar una opción renombra también lo que ya estaba
     cargado con ella, como en Airtable. */
  configurarCrm(crm: NonNullable<Ajustes["crm"]>, renombres: { campo: CampoOpcionesCrm; de: string; a: string }[] = [], detalle = "Se cambió la configuración del CRM.") {
    const e = snapshot();
    /* Todos los renombres de una vez, desde el valor original: intercambiar
       dos nombres (A→B y B→A) o renombrar a uno que se borra no se pisan. */
    const mapas = new Map<string, Map<string, string>>();
    for (const r of renombres) {
      if (!mapas.has(r.campo)) mapas.set(r.campo, new Map());
      mapas.get(r.campo)!.set(r.de, r.a);
    }
    const tocadas: Sesion[] = [];
    const sesiones = renombres.length === 0 ? e.sesiones : e.sesiones.map((s) => {
      let y = s;
      for (const [campo, mapa] of mapas) {
        const actual = s[campo as "preCall"];
        if (actual !== undefined && mapa.has(actual)) y = { ...y, [campo]: mapa.get(actual) || undefined };
      }
      if (y !== s) tocadas.push(y);
      return y;
    });
    const ajustes = { ...e.ajustes, crm };
    const { lista, nuevo } = registrar(e, "config", "crm", "CRM", "actualizo", detalle);
    guardar({ ...e, ajustes, sesiones, actividad: lista });
    empujar({ tipo: "upsert", tabla: "ajustes", filas: [cambiosDeAjustes({ crm })] });
    const grupos = new Map<string, { cambios: Record<string, unknown>; ids: ID[] }>();
    for (const s of tocadas) {
      const cambios: Record<string, unknown> = {};
      for (const campo of mapas.keys()) cambios[campo] = s[campo as "preCall"] ?? null;
      const clave = JSON.stringify(cambios);
      const g = grupos.get(clave);
      if (g) g.ids.push(s.id); else grupos.set(clave, { cambios, ids: [s.id] });
    }
    for (const g of grupos.values()) empujarUpdate("sesiones", g.ids, g.cambios);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  eliminar(coleccion: Coleccion, id: ID, etiqueta: string) {
    const e = snapshot();
    let lista = (e[coleccion] as unknown as { id: ID }[]).filter((x) => x.id !== id);
    let ids = [id];
    if (coleccion === "gastos") {
      /* El descuento en honorarios no se borra suelto: se borra su gasto. */
      const g = e.gastos.find((x) => x.id === id);
      if (g && gastoQueManda(e.gastos, g).id !== id) return;
      const desc = sincronizarDescuentos(lista as Gasto[], [id]);
      lista = desc.gastos;
      ids = [id, ...desc.borrar];
    }
    const { lista: act, nuevo } = registrar(e, ENTIDAD_DE[coleccion] ?? "config", id, etiqueta, "elimino", `Se eliminó «${etiqueta}».`);
    guardar({ ...e, [coleccion]: lista, actividad: act } as EstadoApp);
    empujar({ tipo: "delete", tabla: coleccion, ids });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  moverLead(leadId: ID, etapaId: ID) {
    const e = snapshot();
    const lead = e.leads.find((l) => l.id === leadId);
    if (!lead || lead.etapaId === etapaId) return;
    const destino = e.etapas.find((x) => x.id === etapaId);
    const origen = e.etapas.find((x) => x.id === lead.etapaId);
    const leads = e.leads.map((l) => (l.id === leadId ? { ...l, etapaId, actualizadoEn: ahora() } : l));
    const { lista, nuevo } = registrar(e, "lead", leadId, lead.nombre, "movio", `${lead.nombre}: ${origen?.nombre ?? "—"} → ${destino?.nombre ?? "—"}.`);
    guardar({ ...e, leads, actividad: lista });
    const fila = leads.find((l) => l.id === leadId);
    if (fila) empujar({ tipo: "upsert", tabla: "leads", filas: [fila] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  convertirEnAlumno(leadId: ID, datos: { plan: string; cuotaMensual: number; cohorte: string; inicio: string }): ID | null {
    const e = snapshot();
    const lead = e.leads.find((l) => l.id === leadId);
    if (!lead || e.alumnos.some((a) => a.leadId === leadId)) return null;
    const ganada = e.etapas.find((x) => x.esGanada);
    const alumno: Alumno = {
      id: nuevoId("alu"), nombre: lead.nombre, email: lead.email, pais: lead.pais,
      cohorte: datos.cohorte, plan: datos.plan, cuotaMensual: datos.cuotaMensual,
      moneda: lead.moneda, estado: "activo", inicio: datos.inicio, progreso: 0,
      leadId: lead.id, notas: "", creadoEn: ahora(), extra: {},
      etapaServicioId: etapaInicialDeServicio(e),
    };
    const leads = e.leads.map((l) => (l.id === leadId ? { ...l, etapaId: ganada?.id ?? l.etapaId, actualizadoEn: ahora() } : l));
    const { lista, nuevo } = registrar(e, "alumno", alumno.id, alumno.nombre, "creo", `${lead.nombre} pasó de lead a alumno (${datos.plan}).`);
    guardar({ ...e, alumnos: [alumno, ...e.alumnos], leads, actividad: lista });
    const fila = leads.find((l) => l.id === leadId);
    if (fila) empujar({ tipo: "upsert", tabla: "leads", filas: [fila] });
    empujar({ tipo: "upsert", tabla: "alumnos", filas: [alumno] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return alumno.id;
  },

  /* ---------- Pipeline de servicio ----------
     Las etapas viven en `etapas_servicio`, que no se llama como su colección
     (`etapasServicio`): por eso tienen acciones propias y no pasan por
     crear/actualizar/eliminar, que usan el nombre de la colección como tabla. */

  /* El servicio de una compra que no lo tiene (ventas cargadas antes de
     que el alumno naciera solo): la misma regla que al registrar la venta. */
  crearServicioDeVenta(ventaId: ID): ID | null {
    const e = snapshot();
    const venta = e.ventas.find((v) => v.id === ventaId);
    if (!venta) return null;
    const r = alumnoDesdeVenta(e, venta);
    if (!r.tocado) return alumnoDeVenta(e, venta)?.id ?? null;
    const { lista, nuevo } = registrar(
      e, "alumno", r.tocado.id, r.tocado.nombre, "creo",
      `Se creó el servicio de ${r.tocado.nombre} (${r.tocado.plan || "sin plan"}).`,
    );
    guardar({ ...e, alumnos: r.alumnos, actividad: lista });
    empujar({ tipo: "upsert", tabla: "alumnos", filas: [r.tocado] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return r.tocado.id;
  },

  moverAlumno(alumnoId: ID, etapaServicioId: ID) {
    const e = snapshot();
    const alumno = e.alumnos.find((a) => a.id === alumnoId);
    const destino = e.etapasServicio.find((x) => x.id === etapaServicioId);
    if (!alumno || !destino || alumno.etapaServicioId === etapaServicioId) return;
    const origen = etapaDelAlumno(etapasDeServicio(e), alumno);
    const actualizado: Alumno = { ...alumno, etapaServicioId };
    const { lista, nuevo } = registrar(
      e, "alumno", alumnoId, alumno.nombre, "movio",
      `${alumno.nombre}: ${origen?.nombre ?? "—"} → ${destino.nombre}.`,
    );
    guardar({ ...e, alumnos: e.alumnos.map((a) => (a.id === alumnoId ? actualizado : a)), actividad: lista });
    empujar({ tipo: "upsert", tabla: "alumnos", filas: [actualizado] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  crearEtapaServicio(datos: { nombre: string; color: EtapaServicio["color"] }): ID {
    const e = snapshot();
    const etapa: EtapaServicio = {
      id: nuevoId("ets"), nombre: datos.nombre.trim(), color: datos.color,
      orden: Math.max(-1, ...e.etapasServicio.map((x) => x.orden)) + 1, creadoEn: ahora(),
    };
    const { lista, nuevo } = registrar(e, "config", etapa.id, etapa.nombre, "creo", `Se creó la etapa de servicio «${etapa.nombre}».`);
    guardar({ ...e, etapasServicio: [...e.etapasServicio, etapa], actividad: lista });
    empujar({ tipo: "upsert", tabla: "etapas_servicio", filas: [etapa] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return etapa.id;
  },

  editarEtapaServicio(id: ID, cambios: Partial<Pick<EtapaServicio, "nombre" | "color">>) {
    const e = snapshot();
    const etapa = e.etapasServicio.find((x) => x.id === id);
    if (!etapa) return;
    const actualizada: EtapaServicio = { ...etapa, ...cambios, nombre: (cambios.nombre ?? etapa.nombre).trim() };
    const detalle = actualizada.nombre !== etapa.nombre
      ? `La etapa de servicio «${etapa.nombre}» pasó a llamarse «${actualizada.nombre}».`
      : `Se editó la etapa de servicio «${etapa.nombre}».`;
    const { lista, nuevo } = registrar(e, "config", id, actualizada.nombre, "actualizo", detalle);
    guardar({ ...e, etapasServicio: e.etapasServicio.map((x) => (x.id === id ? actualizada : x)), actividad: lista });
    empujar({ tipo: "upsert", tabla: "etapas_servicio", filas: [actualizada] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Recibe los ids en el orden nuevo y reescribe el `orden` de cada una: al
     arrastrar, una etapa puede saltar varias posiciones de una vez. */
  ordenarEtapasServicio(ids: ID[]) {
    const e = snapshot();
    const cambiadas: EtapaServicio[] = [];
    const etapasServicio = e.etapasServicio.map((x) => {
      const i = ids.indexOf(x.id);
      if (i < 0 || x.orden === i) return x;
      const y = { ...x, orden: i };
      cambiadas.push(y);
      return y;
    });
    if (cambiadas.length === 0) return;
    guardar({ ...e, etapasServicio });
    empujar({ tipo: "upsert", tabla: "etapas_servicio", filas: cambiadas });
  },

  /* Borrar una etapa con alumnos adentro los pasa antes a otra: un alumno no
     puede quedar colgado de una columna que ya no existe. "Adentro" es donde
     se lo ve: si se borra la primera, también se llevan los que no tenían
     etapa, que se dibujaban ahí. Siempre queda al menos una etapa. */
  eliminarEtapaServicio(id: ID, destinoId?: ID) {
    const e = snapshot();
    const etapas = etapasDeServicio(e);
    const etapa = etapas.find((x) => x.id === id);
    if (!etapa || etapas.length <= 1) return;
    const restantes = etapas.filter((x) => x.id !== id);
    const destino = restantes.find((x) => x.id === destinoId) ?? restantes[0];
    const movidos: Alumno[] = [];
    const alumnos = e.alumnos.map((a) => {
      if (etapaDelAlumno(etapas, a)?.id !== id) return a;
      const y: Alumno = { ...a, etapaServicioId: destino.id };
      movidos.push(y);
      return y;
    });
    const detalle = movidos.length
      ? `Se eliminó la etapa de servicio «${etapa.nombre}»: ${movidos.length} ${movidos.length === 1 ? "alumno pasó" : "alumnos pasaron"} a «${destino.nombre}».`
      : `Se eliminó la etapa de servicio «${etapa.nombre}».`;
    const { lista, nuevo } = registrar(e, "config", id, etapa.nombre, "elimino", detalle);
    guardar({
      ...e, alumnos, actividad: lista,
      etapasServicio: e.etapasServicio.filter((x) => x.id !== id),
    });
    /* Primero los alumnos y después la etapa: si algo se corta en el medio,
       queda una etapa de más, no alumnos apuntando a una que no existe. */
    if (movidos.length) empujarEnLotes("alumnos", movidos);
    empujar({ tipo: "delete", tabla: "etapas_servicio", ids: [id] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* ---------- Alta de lead con su contacto ----------

     Un lead nuevo SIEMPRE nace con un contacto. Sin esto la separacion es
     decorativa: `contactos` se queda con los que migraron y todo lo que entra
     despues vuelve a tener la identidad metida adentro de la oportunidad.

     Si ya existe un contacto con ese email, se REUSA — es la misma persona
     volviendo. Ahi es donde la separacion empieza a pagar: la segunda
     oportunidad hereda de que anuncio vino la primera vez, que es exactamente
     lo que hoy se pierde.

     El contacto nuevo se queda con el id del lead, igual que en la migracion.
     `ventas.contactoId` guarda hoy ids de LEADS (lo leen alumnos, conciliacion
     y metricas), asi que mientras los ids coincidan ese campo es cierto de las
     dos maneras. Para una persona que vuelve, el lead nuevo tiene otro id que
     su contacto: la venta de ESE lead sigue resolviendo contra `leads`, que es
     lo que el codigo de ventas hace hoy. Cuando ventas pase a apuntar al
     contacto, esa ambiguedad se termina; hasta entonces existe y conviene
     saberlo. */
  altaDeLead(datos: Omit<Lead, "id" | "contactoId">, etiqueta: string, contactoExistente?: ID): ID {
    const e = snapshot();
    const leadId = nuevoId("lea");
    /* La persona ya existe en una ficha que esta cuenta no ve (lo averiguó la carga de la venta con persona_existente):
       el lead nuevo cuelga de ella y no se crea otro contacto (la base no deja dos con el mismo mail). */
    if (contactoExistente && !e.contactos.some((c) => c.id === contactoExistente)) {
      const lead = { ...datos, id: leadId, contactoId: contactoExistente } as Lead;
      const { lista, nuevo: act } = registrar(e, "lead", leadId, etiqueta, "creo", `Se creó «${etiqueta}» sobre un contacto que ya existía.`);
      guardar({ ...e, leads: [lead, ...e.leads], actividad: lista });
      empujar({ tipo: "upsert", tabla: "leads", filas: [lead] });
      empujar({ tipo: "upsert", tabla: "actividad", filas: [act] });
      return leadId;
    }
    const { leads: [lead], contactos, tocados } = asignarContactos(
      [{ ...datos, id: leadId, contactoId: contactoExistente } as Lead], e.contactos,
    );
    const reusado = lead.contactoId !== leadId;
    const { lista, nuevo: act } = registrar(
      e, "lead", leadId, etiqueta, "creo",
      reusado ? `Se creó «${etiqueta}» sobre un contacto que ya existía.` : `Se creó «${etiqueta}».`,
    );
    guardar({ ...e, contactos, leads: [lead, ...e.leads], actividad: lista });
    /* Primero el contacto: la FK leads→contactos rechaza un lead que apunte a
       un contacto todavia no escrito, y la cola respeta el orden. */
    empujar({ tipo: "upsert", tabla: "contactos", filas: tocados });
    empujar({ tipo: "upsert", tabla: "leads", filas: [lead] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [act] });
    return leadId;
  },

  /* El lead al que tiene que apuntar una venta. La base sólo acepta una venta que apunte a un LEAD que existe
     (ventas.contactoId → leads). La ficha de un alumno viejo que vino del Airtable sin oportunidad, o la de un contacto
     de la landing que nunca tuvo un lead, tiene otro id: la venta salía con ese id, la base la rechazaba y en pantalla
     decía «Venta registrada» igual (Aldana y Manuel, 03/12: Benjamin Castro). Acá se le arma su lead (y se ata el
     alumno a él) antes de cargar la venta. La base hace lo mismo (y un id que no es de nadie entra sin persona) para una pestaña con la versión vieja (supabase/venta-apunta-a-un-lead.sql). */
  leadParaVenta(id: ID | undefined, datos: { monto?: number; responsable?: string } = {}): ID | undefined {
    if (!id) return undefined;
    const e = snapshot();
    if (e.leads.some((l) => l.id === id)) return id;
    const ahora = new Date().toISOString();
    const base = {
      fuente: "", etapaId: e.etapas.find((x) => x.esGanada)?.id ?? e.etapas[0]?.id ?? "",
      monto: datos.monto ?? 0, moneda: e.ajustes.monedaBase as Moneda, responsable: datos.responsable ?? "",
      etiquetas: [], creadoEn: ahora, actualizadoEn: ahora, extra: { creadoPara: "venta" },
    };

    const contacto = e.contactos.find((c) => c.id === id);
    if (contacto) {
      const suyo = e.leads.find((l) => l.contactoId === contacto.id);
      if (suyo) return suyo.id;
      return acciones.altaDeLead({ ...base, nombre: contacto.nombre, email: contacto.email ?? "", telefono: contacto.telefono, pais: contacto.pais }, contacto.nombre, contacto.id);
    }

    const alumno = e.alumnos.find((a) => a.id === id);
    if (alumno) {
      if (alumno.leadId && e.leads.some((l) => l.id === alumno.leadId)) return alumno.leadId;
      const mail = claveEmail(alumno.email);
      const porMail = mail ? e.leads.find((l) => claveEmail(l.email) === mail) : undefined;
      const leadId = porMail?.id ?? acciones.altaDeLead({ ...base, nombre: alumno.nombre, email: alumno.email ?? "", pais: alumno.pais }, alumno.nombre);
      /* Sólo el campo leadId: no pisa lo que otra pestaña haya cambiado del alumno. */
      const ahoraE = snapshot();
      guardar({ ...ahoraE, alumnos: ahoraE.alumnos.map((a) => (a.id === alumno.id ? { ...a, leadId } : a)) });
      empujarUpdate("alumnos", [alumno.id], { leadId });
      return leadId;
    }

    const venta = e.ventas.find((v) => v.id === id);
    if (venta?.contactoId && venta.contactoId !== id) return acciones.leadParaVenta(venta.contactoId, datos);
    const sesion = e.sesiones.find((s) => s.id === id);
    const deLaSesion = sesion?.leadId ?? sesion?.contactoId;
    if (deLaSesion && deLaSesion !== id) return acciones.leadParaVenta(deLaSesion, datos);
    /* Un id que esta pestaña no conoce puede ser un lead que no ve (o que todavía no cargó): va tal cual y la base decide. */
    return id;
  },

  /* Editar un lead arrastra a su contacto en los campos que son de la PERSONA.
     Si no, se editan en Leads y el contacto queda con el nombre viejo: dos
     verdades para el mismo dato, que es lo que la separacion venia a evitar. */
  editarLead(id: ID, cambios: Partial<Lead>, etiqueta: string) {
    const e = snapshot();
    const lead = e.leads.find((l) => l.id === id);
    const contactoId = lead?.contactoId ?? id;
    const dePersona = {
      nombre: cambios.nombre, email: cambios.email, telefono: cambios.telefono,
      pais: cambios.pais, inglesNivel: cambios.inglesNivel,
      aniosExperiencia: cambios.aniosExperiencia,
    };
    /* Vacio NO es un dato: un input de texto de React manda "" cuando esta
       vacio, nunca undefined. Sin este filtro, editar un lead que no tenia
       telefono le borraba el telefono al contacto — que es compartido, asi que
       el dato bueno de OTRA oportunidad de la misma persona desaparecia.
       Para borrar un dato de la persona esta la ficha del contacto; desde una
       oportunidad se completa, no se vacia. */
    const conValor = Object.fromEntries(
      Object.entries(dePersona).filter(([, v]) => v !== undefined && v !== ""),
    );
    const tocaPersona = Object.keys(conValor).length > 0;

    acciones.actualizar<Lead>("leads", id, cambios, etiqueta);
    if (!tocaPersona) return;

    /* Despues del actualizar: ese guardar ya dejo el estado nuevo, y leerlo de
       `e` escribiria el contacto con los datos viejos del lead. */
    const ahoraE = snapshot();
    const c = ahoraE.contactos.find((x) => x.id === contactoId);
    if (c) {
      const actualizado: Contacto = { ...c, ...conValor };
      guardar({
        ...ahoraE,
        contactos: ahoraE.contactos.map((x) => (x.id === contactoId ? actualizado : x)),
      });
      empujar({ tipo: "upsert", tabla: "contactos", filas: [actualizado] });
    }

    /* Y el nombre, el mail o el teléfono que se corrigieron, en todo lo
       demás de la persona: sus llamadas (CRM y Agenda), sus ventas, su
       servicio y sus otras oportunidades. Sólo lo que cambió en este
       formulario: guardar otro dato no reescribe el nombre en todos lados. */
    const cambio = (k: "nombre" | "email" | "telefono") =>
      cambios[k] !== undefined && cambios[k] !== "" && cambios[k] !== lead?.[k] ? cambios[k] : undefined;
    acciones.corregirPersona(id, { nombre: cambio("nombre"), email: cambio("email"), telefono: cambio("telefono") });
  },

  /* ---------- Los datos de la persona, una sola versión ----------
     El nombre, el mail y el teléfono se corrigen donde sea (Leads, la
     ficha, la Agenda, el servicio, una venta) y quedan corregidos en todos
     lados: el contacto, sus oportunidades, sus llamadas (el CRM y la
     Agenda), sus ventas y su servicio. Vacío no es un dato: no borra nada.
     A la base va sólo esa columna de cada fila, no la fila entera. */
  corregirPersona(idPersona: ID, cambios: { nombre?: string; email?: string; telefono?: string }, opciones: { yaEnLaBase?: boolean } = {}) {
    const e = snapshot();
    const p = personaDe(e, idPersona);
    if (!p) return;
    const nombre = cambios.nombre?.trim() || undefined;
    const email = cambios.email?.trim() || undefined;
    const telefono = cambios.telefono?.trim() || undefined;
    if (!nombre && !email && !telefono) return;

    /* Cada colección con sus nombres de columna para lo mismo. */
    const tocar = <T extends { id: ID }>(filas: T[], campos: Partial<Record<keyof T, string | undefined>>) => {
      const valores = Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== undefined)) as Partial<T>;
      const claves = Object.keys(valores) as (keyof T)[];
      return claves.length === 0 ? [] : filas.filter((x) => claves.some((k) => x[k] !== valores[k])).map((x) => ({ fila: { ...x, ...valores }, valores }));
    };
    /* Sólo en lo que la cuenta edita: el resto queda como está. Si ya lo escribió el servidor (Servicio corrige el
       teléfono de su alumno y no edita contactos: api/personas/corregir), se refleja todo y no se vuelve a escribir. */
    const si = <T,>(tabla: string, cambiadas: T[]) => (opciones.yaEnLaBase || puedo(tabla) ? cambiadas : []);
    const contactos = si("contactos", p.contacto ? tocar([p.contacto], { nombre, email, telefono }) : []);
    const leads = si("leads", tocar(p.leads, { nombre, email, telefono }));
    const sesiones = si("sesiones", tocar(p.sesiones, { invitado: nombre, email }));
    const ventas = si("ventas", tocar(p.ventas, { contactoNombre: nombre }));
    const alumnos = si("alumnos", tocar(p.alumnos, { nombre, email }));
    const total = contactos.length + leads.length + sesiones.length + ventas.length + alumnos.length;
    if (total === 0) return;

    const cuando = ahora();
    const reemplazar = <T extends { id: ID }>(lista: T[], cambiadas: { fila: T }[], extra: Partial<T> = {}) => {
      if (cambiadas.length === 0) return lista;
      const por = new Map(cambiadas.map((c) => [c.fila.id, { ...c.fila, ...extra }]));
      return lista.map((x) => por.get(x.id) ?? x);
    };
    const que = [nombre && `el nombre (${nombre})`, email && `el mail (${email})`, telefono && `el teléfono (${telefono})`].filter(Boolean).join(", ");
    const { lista, nuevo } = registrar(e, "contacto", p.clave, nombre ?? p.nombre, "actualizo",
      `Se corrigió ${que} en todos lados: ${total} ${total === 1 ? "registro" : "registros"} (contacto, oportunidades, llamadas, ventas y servicio).`);
    guardar({
      ...e,
      contactos: reemplazar(e.contactos, contactos),
      leads: reemplazar(e.leads, leads, { actualizadoEn: cuando }),
      sesiones: reemplazar(e.sesiones, sesiones),
      ventas: reemplazar(e.ventas, ventas),
      alumnos: reemplazar(e.alumnos, alumnos),
      actividad: lista,
    });
    if (opciones.yaEnLaBase) return;
    const aLaBase = (tabla: string, cambiadas: { fila: { id: ID }; valores: object }[], extra: object = {}) => {
      if (cambiadas.length) empujarUpdate(tabla, cambiadas.map((c) => c.fila.id), { ...cambiadas[0].valores, ...extra });
    };
    aLaBase("contactos", contactos);
    aLaBase("leads", leads, { actualizadoEn: cuando });
    aLaBase("sesiones", sesiones);
    aLaBase("ventas", ventas);
    aLaBase("alumnos", alumnos);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* ---------- Dos fichas de la misma persona (lib/duplicados.ts) ----------
     Unificar lo escribe el servidor (api/personas/unificar), que devuelve
     qué movió: esto lo deja igual en la app, sin volver a escribirlo. Sin
     nube es lo único que pasa. */
  aplicarUnificacion(plan: PlanUnificar): void {
    const e = snapshot();
    const { lista } = registrar(e, "contacto", plan.contacto.id, plan.contacto.nombre, "actualizo", plan.resumen);
    guardar({
      ...e,
      contactos: e.contactos.filter((c) => c.id !== plan.borrar).map((c) => (c.id === plan.contacto.id ? plan.contacto : c)),
      leads: moverFilas(e.leads, plan.leads),
      sesiones: moverFilas(e.sesiones, plan.sesiones),
      comentarios: moverFilas(e.comentarios ?? [], plan.comentarios),
      alumnos: moverFilas(e.alumnos, plan.alumnos),
      actividad: lista,
    });
  },

  aplicarSeparacion(plan: PlanSeparar): void {
    const e = snapshot();
    const { lista } = registrar(e, "contacto", plan.contacto.id, plan.contacto.nombre, "actualizo", plan.resumen);
    guardar({
      ...e,
      contactos: [...e.contactos.filter((c) => c.id !== plan.recrear.id).map((c) => (c.id === plan.contacto.id ? plan.contacto : c)), plan.recrear],
      leads: moverFilas(e.leads, plan.leads),
      sesiones: moverFilas(e.sesiones, plan.sesiones),
      comentarios: moverFilas(e.comentarios ?? [], plan.comentarios),
      alumnos: moverFilas(e.alumnos, plan.alumnos.map((a) => ({ id: a.id, leadId: a.leadId ?? undefined }))),
      actividad: lista,
    });
  },

  /* Unir dos alumnos sin nube (con nube lo hace la base: supabase/unificar-alumnos.sql, y la app vuelve a cargar). Queda
     el que no tenía venta, con lo de Servicio; se lleva la venta del otro y, si se pide, la persona toma su nombre y mail. */
  unificarAlumnosLocal(quedaId: ID, otroId: ID, corregir: boolean): string {
    const e = snapshot();
    const q = e.alumnos.find((a) => a.id === quedaId);
    const o = e.alumnos.find((a) => a.id === otroId);
    if (!q || !o) throw new Error("No encuentro uno de los dos alumnos.");
    const leadId = o.leadId ?? q.leadId;
    const resumen = `Se unió con «${o.nombre}»${o.email ? ` (${o.email})` : ""}: la venta y lo de servicio quedaron en esta ficha${corregir ? " y la persona de la venta tomó este nombre y este mail" : ""}.`;
    /* Como supabase/unificar-alumnos.sql: el nombre más completo y lo vacío del que queda, completado con lo del otro. */
    const deO = new Set(palabrasDelNombre(o.nombre));
    const queda: Alumno = {
      ...q, ventaId: q.ventaId ?? o.ventaId, leadId: q.leadId ?? o.leadId,
      nombre: palabrasDelNombre(q.nombre).every((p) => deO.has(p)) ? o.nombre : q.nombre,
      email: q.email || o.email, pais: q.pais || o.pais, plan: q.plan || o.plan, cohorte: q.cohorte || o.cohorte,
      cuotaMensual: q.cuotaMensual || o.cuotaMensual, moneda: q.moneda ?? o.moneda,
      extra: { ...sinVentaPendiente(q.extra), alumnosUnificados: [...((q.extra?.alumnosUnificados as unknown[]) ?? []), o] },
    };
    const segs = e.seguimientos ?? [];
    const segQ = segs.find((x) => x.alumnoId === q.id);
    const segO = segs.find((x) => x.alumnoId === o.id);
    const lleno = (v: unknown) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);
    const combinado = segQ && segO
      ? { ...segO, ...Object.fromEntries(Object.entries(segQ).filter(([, v]) => lleno(v))), id: segQ.id, alumnoId: q.id }
      : undefined;
    const { lista } = registrar(e, "alumno", q.id, q.nombre, "actualizo", resumen);
    guardar({
      ...e,
      alumnos: e.alumnos.filter((a) => a.id !== o.id).map((a) => (a.id === q.id ? queda : a)),
      seguimientos: combinado
        ? segs.filter((x) => x.alumnoId !== o.id).map((x) => (x.alumnoId === q.id ? combinado : x))
        : segs.map((x) => (x.alumnoId === o.id ? { ...x, alumnoId: q.id, id: `seg_${q.id}` } : x)),
      actividad: lista,
    });
    if (corregir && leadId) acciones.corregirPersona(leadId, { nombre: queda.nombre, email: queda.email || undefined }, { yaEnLaBase: true });
    return resumen;
  },

  /* Los contactos como los dejó el servidor (por ejemplo, «no son la misma persona»). */
  aplicarContactos(filas: Contacto[]): void {
    const e = snapshot();
    const por = new Map(filas.map((c) => [c.id, c] as const));
    guardar({ ...e, contactos: e.contactos.map((c) => por.get(c.id) ?? c) });
  },

  /* ---------- Lo que se sabe de la persona, corregido a mano ----------
     El país y lo que contestó al agendar (edad, tecnologías, inglés,
     experiencia, formación, cuánto gana y cuánto puede invertir) se
     corrigen en la celda del CRM o en la ficha. Queda en la persona —su
     contacto o, si no tiene, su lead— y vale para todas sus llamadas
     (lib/perfil.ts). Vacío saca la corrección: vuelve a lo que contestó. */
  corregirPerfil(idPersona: ID, campo: CampoPerfil | "pais", valor: string, detalle?: string): boolean {
    const e = snapshot();
    const p = personaDe(e, idPersona);
    if (!p) return false;
    const limpio = valor.trim();
    const contacto = p.contacto;
    const lead = contacto ? undefined : p.leads[0];
    if (!contacto && !lead) return false;
    const que = campo === "pais" ? "País" : tituloPerfil(campo);
    const { lista, nuevo } = registrar(e, "contacto", p.clave, p.nombre, "actualizo",
      detalle ?? (limpio ? `${p.nombre}: ${que} → ${limpio}.` : `${p.nombre}: se vació ${que}.`));

    if (campo === "pais") {
      /* El país es una columna de la persona y de sus oportunidades. */
      const leads = p.leads.filter((l) => (l.pais ?? "") !== limpio);
      const cuando = ahora();
      guardar({
        ...e,
        contactos: contacto ? e.contactos.map((c) => (c.id === contacto.id ? { ...c, pais: limpio || undefined } : c)) : e.contactos,
        leads: leads.length ? e.leads.map((l) => (leads.some((x) => x.id === l.id) ? { ...l, pais: limpio || undefined, actualizadoEn: cuando } : l)) : e.leads,
        actividad: lista,
      });
      if (contacto) empujarUpdate("contactos", [contacto.id], { pais: limpio || null });
      if (leads.length && puedo("leads")) empujarUpdate("leads", leads.map((l) => l.id), { pais: limpio || null, actualizadoEn: cuando });
    } else if (contacto) {
      const extra = extraConCorreccion(contacto.extra, campo, limpio);
      guardar({ ...e, contactos: e.contactos.map((c) => (c.id === contacto.id ? { ...c, extra } : c)), actividad: lista });
      empujarUpdate("contactos", [contacto.id], { extra });
    } else if (lead) {
      const extra = extraConCorreccion(lead.extra, campo, limpio);
      const cuando = ahora();
      guardar({ ...e, leads: e.leads.map((l) => (l.id === lead.id ? { ...l, extra, actualizadoEn: cuando } : l)), actividad: lista });
      empujarUpdate("leads", [lead.id], { extra, actualizadoEn: cuando });
    }
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* ---------- Lo que la agenda hereda del formulario (lib/cruce-formularios.ts) ----------
     Al unir un registro de la landing con una persona de la agenda, el contacto
     toma lo que le faltaba (teléfono, país, anuncio) y los UTMs de la pauta.
     `cambios` ya viene decidido por herenciaDeFormulario: acá sólo se guarda. */
  heredarDeFormulario(contactoId: ID, cambios: Partial<Contacto>, detalle: string): boolean {
    const e = snapshot();
    const c = e.contactos.find((x) => x.id === contactoId);
    if (!c || !puedo("contactos") || Object.keys(cambios).length === 0) return false;
    const { lista, nuevo } = registrar(e, "contacto", c.id, c.nombre, "actualizo", detalle);
    guardar({ ...e, contactos: e.contactos.map((x) => (x.id === c.id ? { ...x, ...cambios } : x)), actividad: lista });
    empujar({ tipo: "update", tabla: "contactos", ids: [c.id], cambios: cambios as Record<string, unknown> });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* ---------- «Vino por otro camino» (lib/pendientes-conciliar.ts) ----------
     Alguien que agendó o compró sin pasar por el formulario de la landing (Setter, un referido…) no tiene
     formulario que unirle: se anota en su ficha cómo llegó y sale de «Pendientes de conciliar». Con `null`
     se deshace. Va en `extra.conciliacion`: no hace falta una columna nueva. */
  marcarOtroCamino(contactoId: ID, otro: OtroCamino | null, detalle: string): boolean {
    const e = snapshot();
    const c = e.contactos.find((x) => x.id === contactoId);
    if (!c || !puedo("contactos")) return false;
    const extra: Record<string, unknown> = { ...(c.extra ?? {}) };
    if (otro) extra.conciliacion = otro; else delete extra.conciliacion;
    const { lista, nuevo } = registrar(e, "contacto", c.id, c.nombre, "actualizo", detalle);
    guardar({ ...e, contactos: e.contactos.map((x) => (x.id === c.id ? { ...x, extra } : x)), actividad: lista });
    empujar({ tipo: "update", tabla: "contactos", ids: [c.id], cambios: { extra } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* ---------- Chat del equipo, en la ficha de cada persona ---------- */

  comentar(contactoId: ID, texto: string, autor: string, autorEmail?: string, adjuntos: Adjunto[] = [], respondeA?: ID, citaA?: ID): ID | null {
    const limpio = texto.trim();
    /* Un mensaje puede ser sólo una foto o una nota de voz: lo que no puede es estar vacío del todo. */
    if (!limpio && adjuntos.length === 0) return null;
    const e = snapshot();
    const c: Comentario = {
      id: nuevoId("com"), contactoId, autor, texto: limpio, creadoEn: ahora(),
      ...(autorEmail ? { autorEmail } : {}),
      ...(adjuntos.length ? { adjuntos } : {}),
      ...(respondeA ? { respondeA } : {}),
      ...(citaA ? { citaA } : {}),
    };
    guardar({ ...e, comentarios: [...(e.comentarios ?? []), c] });
    empujar({ tipo: "upsert", tabla: "comentarios", filas: [c] });
    return c.id;
  },

  /** Mi foto de perfil (o, si soy dueño, la de otro del equipo). `foto` es la data URL ya recortada y achicada. */
  ponerFoto(quien: string, nombre: string, foto: string): void {
    if (!quien || !foto.startsWith("data:image/")) return;
    const e = snapshot();
    const fila: FotoPerfil = { id: quien, nombre, foto, actualizadoEn: ahora() };
    guardar({ ...e, fotosPerfil: [fila, ...(e.fotosPerfil ?? []).filter((f) => f.id !== quien)] });
    empujar({ tipo: "upsert", tabla: "fotos_perfil", filas: [fila] });
  },

  /** Abrí el chat de esta ficha: leí (y me llegó) hasta el último mensaje de otro. Los tildes de quien lo mandó se ponen azules. */
  marcarLeido(contactoId: ID, quien: string, nombre: string): void {
    if (sinMailDeSesion(quien)) return;
    const e = snapshot();
    const fila = lecturaAlLeer(contactoId, e.comentarios ?? [], e.chatLecturas ?? [], quien, nombre);
    if (!fila) return;
    guardar({ ...e, chatLecturas: [fila, ...(e.chatLecturas ?? []).filter((l) => l.id !== fila.id)] });
    empujar({ tipo: "upsert", tabla: "chat_lecturas", filas: [fila] });
  },

  /** Me llegaron mensajes (al abrir la app o en vivo): en los chats de los que soy parte, el que los mandó ve el doble tilde. */
  marcarRecibidos(quien: string, nombre: string): void {
    if (sinMailDeSesion(quien)) return;
    const e = snapshot();
    const filas = recibidosAlLlegar(e.comentarios ?? [], e.chatLecturas ?? [], quien, nombre);
    if (filas.length === 0) return;
    const nuevas = new Map(filas.map((l) => [l.id, l] as const));
    guardar({ ...e, chatLecturas: [...filas, ...(e.chatLecturas ?? []).filter((l) => !nuevas.has(l.id))] });
    empujarEnLotes("chat_lecturas", filas);
  },

  /* Lo que llega del chat en vivo (lo que escribió otro, sus reacciones, lo que borró): entra a la memoria sin
     volver a escribirse, en orden de llegada. Lo que todavía está en la cola de acá es más nuevo y no se pisa. */
  recibirComentarios(filas: Comentario[], borrados: ID[] = [], { completo = false } = {}): void {
    const e = snapshot();
    /* `completo`: llegó el chat entero (al reconectarse): lo que no vino se borró en la base mientras tanto. */
    const enLaBase = new Set(filas.map((f) => f.id));
    const sobran = completo ? (e.comentarios ?? []).map((c) => c.id).filter((id) => !enLaBase.has(id)) : [];
    const fuera = new Set([...borrados, ...sobran].filter((id) => !escrituraPendiente("comentarios", id)));
    const llegan = new Map(filas.filter((f) => !escrituraPendiente("comentarios", f.id)).map((f) => [f.id, f] as const));
    llegoDeLaBase("comentarios", [...llegan.values()], [...fuera]);
    let cambio = false;
    const lista = (e.comentarios ?? []).flatMap((c) => {
      if (fuera.has(c.id)) { cambio = true; return []; }
      const n = llegan.get(c.id);
      if (!n) return [c];
      llegan.delete(c.id);
      const junto = { ...c, ...n };
      if (JSON.stringify(junto) !== JSON.stringify(c)) cambio = true;
      return [junto];
    });
    if (!cambio && llegan.size === 0) return;
    const comentarios = [...lista, ...llegan.values()].sort((a, b) => +new Date(a.creadoEn) - +new Date(b.creadoEn));
    guardar({ ...e, comentarios });
  },

  recibirLecturas(filas: ChatLectura[]): void {
    const e = snapshot();
    const llegan = filas.filter((f) => !escrituraPendiente("chat_lecturas", f.id));
    if (llegan.length === 0) return;
    llegoDeLaBase("chat_lecturas", llegan, []);
    const ids = new Set(llegan.map((l) => l.id));
    guardar({ ...e, chatLecturas: [...llegan, ...(e.chatLecturas ?? []).filter((l) => !ids.has(l.id))] });
  },

  /** Pone o saca MI reacción con ese emoji en un mensaje del chat (como en Blue OS: tocar una fichita la suma o la saca). */
  reaccionar(comentarioId: ID, emoji: string, quien: string, email?: string): void {
    const e = snapshot();
    const c = (e.comentarios ?? []).find((x) => x.id === comentarioId);
    if (!c || !emoji) return;
    const esMia = (r: Reaccion) => r.emoji === emoji && (email ? r.email === email : !r.email && r.quien === quien);
    const antes = c.reacciones ?? [];
    const reacciones = antes.some(esMia) ? antes.filter((r) => !esMia(r)) : [...antes, { emoji, quien, ...(email ? { email } : {}) }];
    const nuevo: Comentario = { ...c, reacciones };
    guardar({ ...e, comentarios: (e.comentarios ?? []).map((x) => (x.id === comentarioId ? nuevo : x)) });
    empujar({ tipo: "upsert", tabla: "comentarios", filas: [nuevo] });
  },

  borrarComentario(id: ID): void {
    const e = snapshot();
    guardar({ ...e, comentarios: (e.comentarios ?? []).filter((c) => c.id !== id) });
    empujar({ tipo: "delete", tabla: "comentarios", ids: [id] });
  },

  /* ---------- Arqueo de caja (lib/caja.ts) ---------- */

  guardarArqueo(arqueo: Arqueo): void {
    const e = snapshot();
    const lista = [...(e.arqueos ?? []).filter((a) => a.id !== arqueo.id), arqueo]
      .sort((a, b) => +new Date(a.fecha) - +new Date(b.fecha));
    const dif = arqueo.diferencia;
    const { lista: act, nuevo } = registrar(
      e, "transaccion", arqueo.id, "Arqueo de caja", "creo",
      `Arqueo del ${arqueo.fecha.slice(0, 10)}: en las cuentas hay ${Math.round(arqueo.total).toLocaleString("es-AR")}`
      + (dif === null || dif === undefined ? "." : Math.abs(dif) < 1 ? ", justo lo que esperaba la app."
        : `, ${Math.round(Math.abs(dif)).toLocaleString("es-AR")} ${dif > 0 ? "más" : "menos"} de lo que esperaba la app.`),
    );
    guardar({ ...e, arqueos: lista, actividad: act });
    empujar({ tipo: "upsert", tabla: "arqueos", filas: [arqueo] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Lo cargado después de contar su cuenta con fecha de antes (lib/cargado-despues-de-contar.ts). «Descontarlo hoy»: un ajuste de «Sólo en la caja»
     con la fecha de hoy por lo mismo que movió. «Ya estaba en el conteo»: se anota en el arqueo y no se vuelve a preguntar. */
  /* `alVer`: la hora con que la pantalla calcula los saldos. Si el ajuste quedara después de esa hora,
     el saldo que se está mirando no lo mostraría hasta recargar (parecería que el botón no hizo nada). */
  descontarLoCargadoDespues(c: CargadoDespues, alVer?: string): ID {
    const e = snapshot();
    const real = new Date().toISOString();
    const ahora = alVer && alVer < real && alVer > c.arqueoFecha ? alVer : real;
    const datos = ajusteDeLoCargadoDespues(c, { base: e.ajustes.monedaBase, tipoCambio: e.ajustes.tipoCambio, ahora });
    return acciones.crear<Gasto>("gastos", { ...datos, extra: { ...datos.extra, por: nombreDeQuien(e, quienSoy(e)) } }, datos.concepto);
  },

  dejarEnElConteo(c: CargadoDespues): void {
    const e = snapshot();
    const a = (e.arqueos ?? []).find((x) => x.id === c.arqueoId);
    if (!a) return;
    const nuevo = anotarEnElConteo(a, c.id, nombreDeQuien(e, quienSoy(e)), new Date().toISOString());
    const { lista: act, nuevo: registro } = registrar(e, "transaccion", a.id, "Arqueo de caja", "actualizo",
      `${c.texto} (${c.cuenta}) se cargó después del arqueo del ${a.fecha.slice(0, 10)}: ya estaba en lo que se contó.`);
    guardar({ ...e, arqueos: (e.arqueos ?? []).map((x) => (x.id === a.id ? nuevo : x)), actividad: act });
    empujar({ tipo: "upsert", tabla: "arqueos", filas: [nuevo] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [registro] });
  },

  borrarArqueo(id: ID): void {
    const e = snapshot();
    guardar({ ...e, arqueos: (e.arqueos ?? []).filter((a) => a.id !== id) });
    empujar({ tipo: "delete", tabla: "arqueos", ids: [id] });
  },

  /* ---------- Customer Success (lib/seguimiento.ts) ----------
     El seguimiento de cada alumno y sus testimonios. Quedan anotados en la
     actividad del alumno: quién lo contactó y cuándo. */

  /* Cambia el seguimiento de un alumno (lo crea si todavía no tenía) y anota qué
     pasó. Devuelve cómo estaba, para ofrecer «Deshacer» (restaurarSeguimiento). */
  guardarSeguimiento(
    alumnoId: ID, cambio: (s: SeguimientoAlumno, quien: string) => SeguimientoAlumno,
    detalle: (despues: SeguimientoAlumno) => string,
    /* Lo que se anota en el historial junto con el cambio (registrarSeguimiento): las recomendaciones y el comentario. */
    nota?: { recomendaciones?: string[]; comentario?: string; comentarioId?: ID | null },
  ): SeguimientoAlumno | null {
    const e = snapshot();
    const alumno = e.alumnos.find((a) => a.id === alumnoId);
    if (!alumno) return null;
    const cfg = configSeguimiento(e.ajustes.seguimiento);
    const existente = (e.seguimientos ?? []).find((s) => s.alumnoId === alumnoId);
    /* Una fila de antes (o de una base sin el SQL nuevo) se completa con la ficha vacía; y a la que nace, o a la que todavía
       no tenía, se le da su N.º de alumno: el que sigue al más alto (lib/clientes-cs.ts). */
    const base = existente ? seguimientoCompleto(existente, cfg) : seguimientoVacio(alumnoId, cfg);
    const antes = base.numero === null ? { ...base, numero: siguienteNumero(e.seguimientos ?? []) } : base;
    const quien = firma(e);
    /* Si el cambio trae un contacto, su día queda anotado para siempre (lib/seguimiento.ts → conDiasDeContacto; Liliana, 11/12). */
    const despues = conDiasDeContacto(antes, cambio(antes, quien));
    const estado = estadoTrasFollowUp(e, alumno, existente?.followUp, despues.followUp);
    const { lista, nuevo } = registrar(e, "alumno", alumnoId, alumno.nombre, "actualizo", detalle(despues) + (estado?.texto ?? ""));
    /* Cada cambio del Follow Up deja su paso en el historial, ANTES de guardar el cambio: así el disparador de la base sabe que ya está
       anotado y no lo repite (supabase/historial-follow-up.sql; Liliana, 21/12). */
    const paso = hayQueAnotar(existente?.followUp, despues.followUp, nota?.recomendaciones, nota?.comentario)
      ? pasoDeCambio({ alumnoId, antes: existente?.followUp ?? "", despues: despues.followUp, autor: quien, ...nota })
      : null;
    guardar({
      ...e, seguimientos: [...(e.seguimientos ?? []).filter((s) => s.alumnoId !== alumnoId), despues], actividad: lista, ...(estado ? { alumnos: estado.alumnos } : {}),
      ...(paso ? { historialSeguimiento: [...(e.historialSeguimiento ?? []), paso] } : {}),
    });
    if (paso) empujar({ tipo: "upsert", tabla: "seguimiento_historial", filas: [paso] });
    empujar({ tipo: "upsert", tabla: "seguimiento_alumnos", filas: [despues] });
    if (estado) empujarUpdate("alumnos", [alumnoId], { estado: estado.estado });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return antes;
  },

  /* Vuelve el seguimiento de un alumno a como estaba (el «Deshacer» del aviso). */
  restaurarSeguimiento(fila: SeguimientoAlumno, detalle: string): void {
    const e = snapshot();
    const alumno = e.alumnos.find((a) => a.id === fila.alumnoId);
    if (!alumno) return;
    const previo = (e.seguimientos ?? []).find((s) => s.alumnoId === fila.alumnoId);
    const estado = estadoTrasFollowUp(e, alumno, previo?.followUp, fila.followUp);
    const { lista, nuevo } = registrar(e, "alumno", alumno.id, alumno.nombre, "actualizo", detalle + (estado?.texto ?? ""));
    /* Deshacer también es un cambio del Follow Up: queda en el historial, dicho como lo que es. */
    const paso = hayQueAnotar(previo?.followUp, fila.followUp)
      ? pasoDeCambio({ alumnoId: alumno.id, antes: previo?.followUp ?? "", despues: fila.followUp, autor: firma(e), comentario: "Se deshizo el cambio anterior." })
      : null;
    guardar({
      ...e, seguimientos: [...(e.seguimientos ?? []).filter((s) => s.alumnoId !== fila.alumnoId), fila], actividad: lista, ...(estado ? { alumnos: estado.alumnos } : {}),
      ...(paso ? { historialSeguimiento: [...(e.historialSeguimiento ?? []), paso] } : {}),
    });
    if (paso) empujar({ tipo: "upsert", tabla: "seguimiento_historial", filas: [paso] });
    empujar({ tipo: "upsert", tabla: "seguimiento_alumnos", filas: [fila] });
    if (estado) empujarUpdate("alumnos", [alumno.id], { estado: estado.estado });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Guarda un testimonio (nuevo o corregido) de un alumno. */
  guardarTestimonio(t0: Testimonio): void {
    const e = snapshot();
    /* Sin `estado` ni `fecha` del primer modelo: ya no se escriben (testimonioNormal los pasa a las columnas nuevas). */
    const t = testimonioNormal(t0);
    const alumno = e.alumnos.find((a) => a.id === t.alumnoId);
    const existe = (e.testimonios ?? []).some((x) => x.id === t.id);
    const { lista, nuevo } = registrar(e, "alumno", t.alumnoId, alumno?.nombre ?? "Alumno", existe ? "actualizo" : "creo",
      `Testimonio: ${t.estadoVideo || t.followUp || "cargado"}${t.link ? ` (${t.link})` : ""}.`);
    guardar({ ...e, testimonios: [t, ...(e.testimonios ?? []).filter((x) => x.id !== t.id)], actividad: lista });
    empujar({ tipo: "upsert", tabla: "testimonios", filas: [t] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  borrarTestimonio(id: ID): void {
    const e = snapshot();
    const t = (e.testimonios ?? []).find((x) => x.id === id);
    if (!t) return;
    const alumno = e.alumnos.find((a) => a.id === t.alumnoId);
    const { lista, nuevo } = registrar(e, "alumno", t.alumnoId, alumno?.nombre ?? "Alumno", "elimino", "Se borró un testimonio.");
    guardar({ ...e, testimonios: (e.testimonios ?? []).filter((x) => x.id !== id), actividad: lista });
    empujar({ tipo: "delete", tabla: "testimonios", ids: [id] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* La agenda de resells (lib/clientes-cs.ts). Las llamadas que trae Calendly las escribe el servidor; acá se cargan
     las de a mano, se completa lo que Customer Success lleva (estado, cash collect, caso de éxito, notas) y se corrige. */
  guardarResell(r0: Resell): void {
    const e = snapshot();
    const quien = firma(e);
    const r = resellNormal({ ...r0, actualizadoEn: ahora(), actualizadoPor: quien });
    const antes = (e.resells ?? []).find((x) => x.id === r.id);
    /* Si era caso de éxito y deja de serlo (y no tiene resultado de testimonio), el testimonio que su agenda había puesto en la ficha
       se retira (Lili, 10/11: Darío Vargas). Lo hace la base para todos (supabase/testimonio-se-desescribe.sql); acá, para que quien
       lo cambia lo vea al instante. */
    const alumnoId = antes?.casoDeExito && !r.casoDeExito && !antes.testimonio && r.email.trim()
      ? e.alumnos.find((a) => a.email.trim().toLowerCase() === r.email.trim().toLowerCase())?.id : undefined;
    const retiro = alumnoId ? retiroDelTestimonioAgendado(e.testimonios ?? [], alumnoId, antes!.fechaHora ? diaDeNegocio(antes!.fechaHora) : "") : null;
    const t0 = retiro?.tipo === "volver" ? (e.testimonios ?? []).find((x) => x.id === retiro.id) : undefined;
    const t = t0 ? testimonioNormal({ ...t0, followUp: "Pendiente de agendar", fechaGrabacion: null }) : undefined;
    const testimonios = !retiro ? null
      : retiro.tipo === "borrar" ? (e.testimonios ?? []).filter((x) => x.id !== retiro.id)
        : (e.testimonios ?? []).map((x) => (t && x.id === t.id ? t : x));
    guardar({ ...e, resells: [r, ...(e.resells ?? []).filter((x) => x.id !== r.id)], ...(testimonios ? { testimonios } : {}) });
    empujar({ tipo: "upsert", tabla: "resells", filas: [r] });
    /* El mismo cambio en la base (la base lo hace sola con el disparador; así no depende de eso para la pantalla de quien edita). */
    if (retiro?.tipo === "borrar") empujar({ tipo: "delete", tabla: "testimonios", ids: [retiro.id] });
    else if (t) empujar({ tipo: "upsert", tabla: "testimonios", filas: [t] });
  },

  borrarResell(id: ID): void {
    const e = snapshot();
    if (!(e.resells ?? []).some((x) => x.id === id)) return;
    guardar({ ...e, resells: (e.resells ?? []).filter((x) => x.id !== id) });
    empujar({ tipo: "delete", tabla: "resells", ids: [id] });
  },

  /* La revisión de CVs (lib/revision-cv.ts): se carga, se corrige (estado, rondas, links, notas) y se borra. */
  guardarRevisionCv(r0: RevisionCv): void {
    const e = snapshot();
    const quien = firma(e);
    const r = revisionCvNormal({ ...r0, actualizadoEn: ahora(), actualizadoPor: quien });
    guardar({ ...e, revisionesCv: [r, ...(e.revisionesCv ?? []).filter((x) => x.id !== r.id)] });
    empujar({ tipo: "upsert", tabla: "revisiones_cv", filas: [r] });
  },

  /** Cambia algunos datos sobre la revisión como está AHORA (no sobre la copia de quien llama): lo usan la celda y su «Deshacer». */
  cambiarRevisionCv(id: ID, cambios: Partial<RevisionCv>): void {
    const r = (snapshot().revisionesCv ?? []).find((x) => x.id === id);
    if (r) acciones.guardarRevisionCv({ ...r, ...cambios });
  },

  borrarRevisionCv(id: ID): void {
    const e = snapshot();
    if (!(e.revisionesCv ?? []).some((x) => x.id === id)) return;
    guardar({ ...e, revisionesCv: (e.revisionesCv ?? []).filter((x) => x.id !== id) });
    empujar({ tipo: "delete", tabla: "revisiones_cv", ids: [id] });
  },

  /* Le da su N.º de alumno a los que todavía no tienen (el más viejo, el más bajo). Devuelve a cuántos. */
  numerarAlumnos(): number {
    const e = snapshot();
    const cfg = configSeguimiento(e.ajustes.seguimiento);
    const quien = firma(e);
    const segs = new Map((e.seguimientos ?? []).map((s) => [s.alumnoId, s] as const));
    const sinNumero = e.alumnos
      .filter((a) => (segs.get(a.id)?.numero ?? null) === null)
      .sort((a, b) => +new Date(a.inicio) - +new Date(b.inicio) || a.creadoEn.localeCompare(b.creadoEn));
    if (!sinNumero.length) return 0;
    let n = siguienteNumero(e.seguimientos ?? []);
    const cambiadas: SeguimientoAlumno[] = sinNumero.map((a) => {
      const base = seguimientoCompleto(segs.get(a.id) ?? { alumnoId: a.id }, cfg);
      return { ...base, numero: n++, actualizadoEn: ahora(), actualizadoPor: quien };
    });
    const ids = new Set(cambiadas.map((s) => s.alumnoId));
    const { lista, nuevo } = registrar(e, "config", "seguimiento", "Seguimiento de alumnos", "actualizo",
      `Se numeró a ${cambiadas.length} ${cambiadas.length === 1 ? "alumno" : "alumnos"}.`);
    guardar({ ...e, seguimientos: [...(e.seguimientos ?? []).filter((s) => !ids.has(s.alumnoId)), ...cambiadas], actividad: lista });
    empujarEnLotes("seguimiento_alumnos", cambiadas);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return cambiadas.length;
  },

  /* El lote de la importación del Airtable y de Notion (lib/importar-cs.ts): alumnos, su ficha, testimonios, resells y revisiones de CV, de una vez. */
  importarClientesCs(lote: {
    alumnos: Alumno[]; seguimientos: SeguimientoAlumno[]; testimonios: Testimonio[]; resells: Resell[]; reportes: Reporte[]; revisionesCv?: RevisionCv[]; detalle: string;
  }): void {
    const e = snapshot();
    const reemplazar = <T extends { id: ID }>(actuales: readonly T[] | undefined, nuevas: readonly T[]) => {
      const ids = new Set(nuevas.map((x) => x.id));
      return [...nuevas, ...(actuales ?? []).filter((x) => !ids.has(x.id))];
    };
    /* La ficha es una por alumno: la del alumno gana sobre la que ya había. Los días de contacto de antes no se pierden. */
    const segPrevio = new Map((e.seguimientos ?? []).map((s) => [s.alumnoId, s] as const));
    lote = { ...lote, seguimientos: lote.seguimientos.map((s) => conDiasDeContacto(segPrevio.get(s.alumnoId), s)) };
    const porAlumno = new Set(lote.seguimientos.map((s) => s.alumnoId));
    const { lista, nuevo } = registrar(e, "config", "seguimiento", "Seguimiento de alumnos", "actualizo", lote.detalle);
    guardar({
      ...e,
      alumnos: reemplazar(e.alumnos, lote.alumnos),
      seguimientos: [...lote.seguimientos, ...(e.seguimientos ?? []).filter((s) => !porAlumno.has(s.alumnoId))],
      testimonios: reemplazar(e.testimonios, lote.testimonios),
      resells: reemplazar(e.resells, lote.resells),
      revisionesCv: reemplazar(e.revisionesCv, lote.revisionesCv ?? []),
      reportes: reemplazar(e.reportes, lote.reportes),
      actividad: lista,
    });
    /* Primero los alumnos (las demás los referencian), y al final lo que cuelga de ellos. */
    empujarEnLotes("alumnos", lote.alumnos);
    empujarEnLotes("seguimiento_alumnos", lote.seguimientos);
    empujarEnLotes("testimonios", lote.testimonios);
    empujarEnLotes("resells", lote.resells);
    empujarEnLotes("revisiones_cv", lote.revisionesCv ?? []);
    empujarEnLotes("reportes", lote.reportes);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Las cadencias y los reintentos del seguimiento (Ajustes.seguimiento). */
  /* Registra un seguimiento (Liliana, 21/12): cómo quedó el Follow Up, qué se le recomendó y el comentario. Si el Follow Up no
     cambia, igual queda el paso con las recomendaciones y el comentario. El comentario con archivos va además al chat de la ficha
     (comentarioId): el historial lo muestra una sola vez. */
  registrarSeguimiento(alumnoId: ID, r: { followUp: string; recomendaciones: string[]; comentario: string; comentarioId?: ID | null }): boolean {
    const e = snapshot();
    const existente = (e.seguimientos ?? []).find((s) => s.alumnoId === alumnoId);
    const recomendaciones = [...new Set(r.recomendaciones.map((x) => x.trim()).filter(Boolean))];
    const comentario = r.comentario.trim();
    if (!hayQueAnotar(existente?.followUp, r.followUp, recomendaciones, comentario) && !r.comentarioId) return false;
    const cambia = (existente?.followUp ?? "").trim() !== r.followUp.trim();
    const partes = [
      cambia ? `Follow-up: ${r.followUp || "sin definir"}.` : "Seguimiento registrado.",
      recomendaciones.length ? `Se le recomendó: ${recomendaciones.join("; ")}.` : "",
    ].filter(Boolean).join(" ");
    const cuando = ahora();
    acciones.guardarSeguimiento(alumnoId, (s, quien) => ({ ...s, followUp: r.followUp, actualizadoEn: cuando, actualizadoPor: quien }), () => partes,
      { recomendaciones, comentario, comentarioId: r.comentarioId ?? null });
    /* Sin cambio de Follow Up ni nada que anotar en la ficha, guardarSeguimiento no deja paso: se lo deja acá (sólo el comentario del chat). */
    if (!hayQueAnotar(existente?.followUp, r.followUp, recomendaciones, comentario) && r.comentarioId) {
      const e2 = snapshot();
      const paso = pasoDeCambio({ alumnoId, antes: existente?.followUp ?? "", despues: r.followUp, autor: firma(e2), comentarioId: r.comentarioId });
      guardar({ ...e2, historialSeguimiento: [...(e2.historialSeguimiento ?? []), paso] });
      empujar({ tipo: "upsert", tabla: "seguimiento_historial", filas: [paso] });
    }
    return true;
  },

  /* Las listas de opciones de Servicio (Follow Up, recomendaciones…). Las cambia quien edita el seguimiento, sin permiso de Ajustes:
     la base lo deja por guardar_listas_de_servicio() (supabase/historial-follow-up.sql). Sólo toca `listas`: las cadencias quedan. */
  async guardarListasServicio(listas: Partial<ListasCs>): Promise<{ ok: true } | { ok: false; error: string }> {
    const e = snapshot();
    const cfg = configSeguimiento(e.ajustes.seguimiento);
    const nueva = configSeguimiento({ ...cfg, listas });
    /* Van las listas enteras: las de la copia pisarían lo que otro agregó después. */
    if (copiaEnPantalla) return { ok: false, error: TODAVIA_TRAYENDO };
    if (nube) {
      const r = await nube.rpc("guardar_listas_de_servicio", { p_listas: nueva.listas ?? {} });
      if (r.error) {
        return { ok: false, error: porQueNoSeGuardoLaLista(r.error) };
      }
    }
    const e2 = snapshot();
    const { lista, nuevo } = registrar(e2, "config", "seguimiento", "Seguimiento de alumnos", "actualizo", "Se cambiaron las listas de opciones de Servicio.");
    guardar({ ...e2, ajustes: { ...e2.ajustes, seguimiento: nueva }, actividad: lista });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return { ok: true };
  },

  /* Una opción nueva en una lista de Servicio, desde el desplegable donde se elige (Liliana, 21/12). Devuelve el valor a elegir:
     el nuevo o, si ya estaba escrito de otra forma, el que había. La suma la base sobre lo que tiene en ese momento
     (supabase/opcion-de-servicio.sql): mandar las listas enteras desde acá borraba lo que otro acababa de agregar. */
  async agregarOpcionDeServicio(clave: keyof ListasCs, texto: string): Promise<{ ok: true; valor: string; nueva: boolean } | { ok: false; error: string }> {
    const listas = listasCs(snapshot().ajustes.seguimiento);
    const r = listaConOpcionNueva(listas[clave], texto);
    if (r.tipo === "no") return { ok: false, error: r.motivo };
    if (r.tipo === "ya-esta") return { ok: true, valor: r.valor, nueva: false };
    let { valor, lista } = r;
    let nueva = true;
    if (nube) {
      const g = await nube.rpc("agregar_opcion_de_servicio", { p_lista: clave, p_opcion: r.valor, p_base: LISTAS_POR_DEFECTO[clave] });
      if (g.error) return { ok: false, error: porQueNoSeGuardoLaLista(g.error) };
      ({ valor, lista, nueva } = g.data as { valor: string; lista: string[]; nueva: boolean });
    }
    /* Lo que contestó la base, sobre lo que haya ahora en memoria: sólo cambia esa lista. */
    const e = snapshot();
    const cfg = configSeguimiento(e.ajustes.seguimiento);
    const ajustes = { ...e.ajustes, seguimiento: configSeguimiento({ ...cfg, listas: { ...cfg.listas, [clave]: lista } as ListasCs }) };
    if (!nueva) { guardar({ ...e, ajustes }); return { ok: true, valor, nueva }; }
    const { lista: actividad, nuevo } = registrar(e, "config", "seguimiento", "Seguimiento de alumnos", "actualizo", `Se agregó la opción «${valor}» en las listas de Servicio.`);
    guardar({ ...e, ajustes, actividad });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return { ok: true, valor, nueva };
  },

  configurarSeguimiento(cfg: ConfigSeguimiento): void {
    const e = snapshot();
    const ajustes = { ...e.ajustes, seguimiento: configSeguimiento(cfg) };
    const { lista, nuevo } = registrar(e, "config", "seguimiento", "Seguimiento de alumnos", "actualizo", "Se cambió la configuración del seguimiento de alumnos.");
    guardar({ ...e, ajustes, actividad: lista });
    empujar({ tipo: "upsert", tabla: "ajustes", filas: [cambiosDeAjustes({ seguimiento: ajustes.seguimiento })] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* ---------- Movimientos entre cuentas (lib/traspasos.ts) ----------
     Plata que pasa de una cuenta propia a otra: no es ingreso ni gasto. */

  /* Guarda uno (nuevo o corregido) y, junto, el gasto con lo que costó:
     `gasto` es el que le toca ahora (null si no costó nada o no se quiere
     cargar); el que tenía antes se borra. */
  guardarTraspaso(t: Traspaso, gasto: Gasto | null = null): void {
    const e = snapshot();
    const antes = (e.traspasos ?? []).find((x) => x.id === t.id);
    const con: Traspaso = { ...t, gastoId: gasto?.id };
    const viejo = antes?.gastoId && antes.gastoId !== gasto?.id ? antes.gastoId : undefined;
    const gastos = [...e.gastos.filter((g) => g.id !== viejo && g.id !== gasto?.id), ...(gasto ? [gasto] : [])];
    const { lista: act, nuevo } = registrar(
      e, "transaccion", t.id, "Movimiento entre cuentas", antes ? "actualizo" : "creo",
      `${antes ? "Se corrigió" : "Se cargó"} un movimiento entre cuentas: ${rutaDe(e, t)}, ${Math.round(t.montoSale).toLocaleString("es-AR")} ${t.monedaSale}`
      + (gasto ? `; costó ${Math.round(gasto.monto).toLocaleString("es-AR")}, que quedó como gasto.` : "."),
    );
    guardar({ ...e, traspasos: [...(e.traspasos ?? []).filter((x) => x.id !== t.id), con], gastos, actividad: act });
    empujar({ tipo: "upsert", tabla: "traspasos", filas: [con] });
    /* Lo que se vació al corregir (la nota, el gasto) viaja aparte: una
       clave que falta no pisa lo que hay en la base. */
    const vaciado = antes
      ? Object.keys(antes).filter((k) => (antes as unknown as Record<string, unknown>)[k] !== undefined && (con as unknown as Record<string, unknown>)[k] === undefined)
      : [];
    if (vaciado.length) empujarUpdate("traspasos", [t.id], Object.fromEntries(vaciado.map((k) => [k, null])));
    if (gasto) empujar({ tipo: "upsert", tabla: "gastos", filas: [gasto] });
    if (viejo) empujar({ tipo: "delete", tabla: "gastos", ids: [viejo] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    acomodarCobroDelPase(con);
  },

  /* Confirmar el que propuso la sincronización, o decir que no es un pase
     (ahí se va también el gasto de su costo, si tenía). */
  marcarTraspaso(id: ID, estado: EstadoTraspaso): void {
    const e = snapshot();
    const t = (e.traspasos ?? []).find((x) => x.id === id);
    if (!t || t.estado === estado) return;
    const sinGasto = estado === "ignorado" ? t.gastoId : undefined;
    const { lista: act, nuevo } = registrar(
      e, "transaccion", id, "Movimiento entre cuentas", "actualizo",
      estado === "ignorado" ? `Se marcó que no es un movimiento entre cuentas: ${rutaDe(e, t)}.`
        : `Se confirmó el movimiento entre cuentas: ${rutaDe(e, t)}.`,
    );
    guardar({
      ...e,
      traspasos: (e.traspasos ?? []).map((x) => (x.id === id ? { ...x, estado, ...(sinGasto ? { gastoId: undefined } : {}) } : x)),
      gastos: sinGasto ? e.gastos.filter((g) => g.id !== sinGasto) : e.gastos,
      actividad: act,
    });
    empujarUpdate("traspasos", [id], { estado, ...(sinGasto ? { gastoId: null } : {}) });
    if (sinGasto) empujar({ tipo: "delete", tabla: "gastos", ids: [sinGasto] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    acomodarCobroDelPase({ ...t, estado });
  },

  /* Lo que alguien dijo de la llegada de uno o varios movimientos (al contar el arqueo, o desde la lista): cuáles siguen en camino y cuáles ya
     llegaron (lib/traspasos.ts: `cambioDeLlegada`). Lo que se apaga viaja como null: una clave que falta no pisa lo que hay en la base. */
  guardarLlegadas(cambios: { id: ID; cambios: Partial<Traspaso> }[], detalle: string): void {
    const e = snapshot();
    const por = new Map(cambios.map((c) => [c.id, c.cambios] as const));
    const tocados = (e.traspasos ?? []).filter((t) => por.has(t.id));
    if (!tocados.length) return;
    const { lista: act, nuevo } = registrar(e, "transaccion", tocados[0].id, "Movimiento entre cuentas", "actualizo", detalle);
    guardar({ ...e, traspasos: (e.traspasos ?? []).map((t) => (por.has(t.id) ? { ...t, ...por.get(t.id) } : t)), actividad: act });
    for (const t of tocados) {
      empujarUpdate("traspasos", [t.id], Object.fromEntries(Object.entries(por.get(t.id)!).map(([k, v]) => [k, v === undefined ? null : v])));
    }
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  borrarTraspaso(id: ID): void {
    const e = snapshot();
    const t = (e.traspasos ?? []).find((x) => x.id === id);
    if (!t) return;
    guardar({
      ...e,
      traspasos: (e.traspasos ?? []).filter((x) => x.id !== id),
      gastos: t.gastoId ? e.gastos.filter((g) => g.id !== t.gastoId) : e.gastos,
    });
    empujar({ tipo: "delete", tabla: "traspasos", ids: [id] });
    if (t.gastoId) empujar({ tipo: "delete", tabla: "gastos", ids: [t.gastoId] });
    /* Sin el pase, el cobro que estaba sin venta por él ya no tiene motivo: vuelve a la bandeja. */
    acomodarCobroDelPase({ ...t, estado: "ignorado" });
  },

  /* Lo que vio la sincronización de las cuentas (un depósito de Stripe en
     Mercury, un retiro de Stripe): la punta que ya está no se repite, la
     que es de un pase cargado se le ata y el resto son pases nuevos. Las
     mismas reglas que usa el cron del servidor. */
  importarPuntas(puntas: Punta[]): { nuevos: number; conciliados: number } {
    const e = snapshot();
    const r = conciliarPuntas(e.traspasos ?? [], puntas, ahora(), e.procesadores);
    if (r.nuevos.length === 0 && r.cambios.length === 0) return { nuevos: 0, conciliados: 0 };
    const cambios = new Map(r.cambios.map((c) => [c.id, c.cambios] as const));
    guardar({
      ...e,
      traspasos: [...(e.traspasos ?? []).map((t) => (cambios.has(t.id) ? { ...t, ...cambios.get(t.id) } : t)), ...r.nuevos],
    });
    if (r.nuevos.length) empujarEnLotes("traspasos", r.nuevos);
    for (const c of r.cambios) empujarUpdate("traspasos", [c.id], c.cambios as Record<string, unknown>);
    return { nuevos: r.nuevos.length, conciliados: r.conciliados };
  },

  /* «Se unieron al grupo» sale del lector de WhatsApp y cambia cada vez que alguien entra o sale de un grupo: se vuelve a
     pedir cada tanto mientras la app está abierta (el Shell lo programa). Si no cambió nada, no repinta. */
  async refrescarGruposWpp(): Promise<void> {
    if (!nube) return;
    const nuevos = await traerGruposWpp(nube);
    if (!nuevos) return;
    const e = snapshot();
    if (JSON.stringify(e.gruposWpp ?? []) === JSON.stringify(nuevos)) return;
    guardar({ ...e, gruposWpp: nuevos });
  },

  /* Vuelve a traer los movimientos entre cuentas de la base: el servidor
     acaba de guardar lo que encontró en las cuentas (o lo hizo el cron) y
     así se ve sin recargar. Antes espera a que no quede nada de ellos por
     escribir, para no pisar con la base lo que todavía no le llegó. */
  async traerTraspasos(): Promise<boolean> {
    if (!nube) return false;
    const pendiente = () => cola.some((op) => op.tabla === "traspasos");
    for (let i = 0; i < 40 && pendiente(); i++) await new Promise((r) => setTimeout(r, 150));
    if (pendiente()) return false;
    const db = nube;
    const r = await leerDeLaNube<Traspaso[]>("traspasos", () => traerTabla(db, "traspasos"), { completa: true });
    if (r.error || pendiente()) return false;
    guardar({ ...snapshot(), traspasos: (r.data ?? []) as Traspaso[] });
    return true;
  },

  /* Vuelve a traer de la base los cobros de las pasarelas: el cron (cada 5 minutos Whop y Hotmart, cada hora el resto), los webhooks y
     «Buscar pagos nuevos» los guardan en el servidor, y sin esto la pantalla seguía con la lista de cuando se abrió. Así pasó el 24/11:
     el cobro de Whop ya estaba en la base y Aldana veía «Último cobro recibido: 21 nov», creyó que Whop se había desconectado y cargó
     los pagos a mano. Lo llaman el selector de pagos al abrirse y el Shell cada dos minutos. Antes espera a que no quede nada de cobros
     ni pagos por escribir, para no pisar con la base lo que todavía no le llegó; si no cambió nada, no repinta. */
  async traerMovimientos(): Promise<boolean> {
    if (!nube) return false;
    const pendiente = () => cola.some((op) => op.tabla === "movimientos" || op.tabla === "pagos");
    for (let i = 0; i < 40 && pendiente(); i++) await new Promise((r) => setTimeout(r, 150));
    if (pendiente()) return false;
    const db = nube;
    const r = await leerDeLaNube<Movimiento[]>("movimientos", () => traerTabla(db, "movimientos"), { completa: true });
    if (r.error || pendiente()) return false;
    const nuevos = (r.data ?? []) as Movimiento[];
    const e = snapshot();
    if (mismosMovimientos(e.movimientos, nuevos)) return true;
    guardar({ ...e, movimientos: nuevos });
    return true;
  },

  /* Antes de importar cobros y reembolsos: lo que se trae de afuera se compara con lo que hay AHORA en la base, no con lo que esta
     pestaña tenía en memoria (podía estar vacía o vieja: Aldana, 16/12). false si no se pudo leer: ahí no se importa nada. */
  async prepararImportacion(): Promise<boolean> {
    if (!nube) return true;
    for (let i = 0; i < 100 && sync === "cargando"; i++) await new Promise((r) => setTimeout(r, 150));
    if (sync === "cargando" || sync === "error" || !ultimaCarga) return false;
    if (!(await acciones.traerMovimientos())) return false;
    if (sinCrear.has("devoluciones")) return true;
    const pendiente = () => cola.some((op) => op.tabla === "devoluciones");
    for (let i = 0; i < 40 && pendiente(); i++) await new Promise((r) => setTimeout(r, 150));
    if (pendiente()) return false;
    const db = nube;
    const r = await leerDeLaNube<Devolucion[]>("devoluciones", () => traerTabla(db, "devoluciones"), { completa: true });
    if (r.error || !r.data || pendiente()) return false;
    guardar({ ...snapshot(), devoluciones: r.data });
    return true;
  },


  /* Vuelve a traer de la base la ficha de un alumno (su fila y su seguimiento): el servidor acaba de cambiarla (dio o quitó
     accesos, se firmó el contrato) y así se ve sin recargar. Antes espera a que no quede nada suyo por escribir. */
  async traerFichaDe(alumnoId: ID): Promise<void> {
    if (!nube) return;
    const db = nube;
    const pendiente = () => cola.some((op) => op.tabla === "seguimiento_alumnos" || op.tabla === "alumnos");
    for (let i = 0; i < 40 && pendiente(); i++) await new Promise((r) => setTimeout(r, 150));
    if (pendiente()) return;
    const [s, a] = await Promise.all([
      leerDeLaNube<SeguimientoAlumno[]>("seguimiento_alumnos", () => db.from("seguimiento_alumnos").select("*").eq("alumnoId", alumnoId)),
      leerDeLaNube<Alumno>("alumnos", () => db.from("alumnos").select("*").eq("id", alumnoId).maybeSingle()),
    ]);
    if (s.error || a.error || pendiente()) return;
    llegoDeLaBase("seguimiento_alumnos", s.data ?? [], []);
    if (a.data) llegoDeLaBase("alumnos", [a.data], []);
    const e = snapshot();
    guardar({
      ...e,
      seguimientos: [...(e.seguimientos ?? []).filter((x) => x.alumnoId !== alumnoId), ...(s.data ?? [])],
      alumnos: a.data ? e.alumnos.map((x) => (x.id === alumnoId ? a.data! : x)) : e.alumnos,
    });
  },

  /* Vuelve a traer de la base una venta y sus cuotas: el servidor acaba de cambiarlas (pasó a Downsell por falta de pago,
     lib/baja-a-downsell-servidor.ts) y así se ve sin recargar. Antes espera a que no quede nada suyo por escribir. */
  async traerVentaDe(ventaId: ID): Promise<void> {
    if (!nube) return;
    const db = nube;
    const pendiente = () => cola.some((op) => op.tabla === "ventas" || op.tabla === "cuotas");
    for (let i = 0; i < 40 && pendiente(); i++) await new Promise((r) => setTimeout(r, 150));
    if (pendiente()) return;
    const [v, c] = await Promise.all([
      leerDeLaNube<Venta>("ventas", () => db.from("ventas").select("*").eq("id", ventaId).maybeSingle()),
      leerDeLaNube<Cuota[]>("cuotas", () => db.from("cuotas").select("*").eq("ventaId", ventaId)),
    ]);
    if (v.error || c.error || !v.data || pendiente()) return;
    const e = snapshot();
    guardar({
      ...e,
      ventas: e.ventas.map((x) => (x.id === ventaId ? v.data! : x)),
      cuotas: [...e.cuotas.filter((x) => x.ventaId !== ventaId), ...(c.data ?? [])],
    });
  },

  /* ---------- Software dado de baja (lib/software.ts) ----------
     La herramienta sale de los gastos; lo único que se guarda es la baja. */

  darDeBajaSoftware(clave: string, nombre: string, fecha: string, nota?: string): BajaSoftware | null {
    const e = snapshot();
    if (!clave || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
    const antes = (e.bajasSoftware ?? []).find((b) => b.clave === clave);
    const b: BajaSoftware = {
      id: antes?.id ?? nuevoId("baja"),
      clave, nombre: nombre.trim() || clave, fecha,
      por: e.ajustes.responsable || undefined,
      nota: nota?.trim() || undefined,
      cobrosVistos: antes?.cobrosVistos ?? [],
      creadoEn: antes?.creadoEn ?? ahora(),
    };
    const { lista: act, nuevo } = registrar(e, "transaccion", b.id, "Software", antes ? "actualizo" : "creo",
      `${antes ? "Se corrigió la baja de" : "Se dio de baja"} «${b.nombre}» el ${b.fecha.split("-").reverse().join("/")}.${b.nota ? ` ${b.nota}` : ""}`);
    guardar({ ...e, bajasSoftware: [...(e.bajasSoftware ?? []).filter((x) => x.clave !== clave), b], actividad: act });
    empujar({ tipo: "upsert", tabla: "bajas_software", filas: [b] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return b;
  },

  /* Se volvió a contratar (o se marcó de baja por error): deja de estar dada de baja. Queda en la actividad. */
  reactivarSoftware(clave: string): void {
    const e = snapshot();
    const b = (e.bajasSoftware ?? []).find((x) => x.clave === clave);
    if (!b) return;
    const { lista: act, nuevo } = registrar(e, "transaccion", b.id, "Software", "elimino", `«${b.nombre}» vuelve a estar activa (estaba dada de baja desde el ${b.fecha.split("-").reverse().join("/")}).`);
    guardar({ ...e, bajasSoftware: (e.bajasSoftware ?? []).filter((x) => x.clave !== clave), actividad: act });
    empujar({ tipo: "delete", tabla: "bajas_software", ids: [b.id] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Un cobro posterior a la baja que ya se revisó (el último prorrateado, un reintegro): deja de avisar. */
  marcarCobrosVistosSoftware(clave: string, gastoIds: ID[]): void {
    const e = snapshot();
    const b = (e.bajasSoftware ?? []).find((x) => x.clave === clave);
    if (!b || gastoIds.length === 0) return;
    const nueva: BajaSoftware = { ...b, cobrosVistos: [...new Set([...(b.cobrosVistos ?? []), ...gastoIds])] };
    const { lista: act, nuevo } = registrar(e, "transaccion", b.id, "Software", "actualizo",
      `Se revisó${gastoIds.length === 1 ? " un cobro" : ` ${gastoIds.length} cobros`} de «${b.nombre}» posterior${gastoIds.length === 1 ? "" : "es"} a la baja.`);
    guardar({ ...e, bajasSoftware: (e.bajasSoftware ?? []).map((x) => (x.clave === clave ? nueva : x)), actividad: act });
    empujar({ tipo: "upsert", tabla: "bajas_software", filas: [nueva] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* ---------- Gastos fijos (lib/gastos-recurrentes.ts) ----------
     La plantilla de lo que se paga todos los meses. Nada se carga sin
     aprobar: aprobar es lo único que crea el gasto. */

  guardarGastoRecurrente(t: GastoRecurrente): void {
    const e = snapshot();
    const antes = (e.gastosRecurrentes ?? []).find((x) => x.id === t.id);
    const { lista: act, nuevo } = registrar(
      e, "transaccion", t.id, "Gasto fijo", antes ? "actualizo" : "creo",
      `${antes ? "Se corrigió" : "Se creó"} el gasto fijo «${t.concepto}» (${Math.round(t.monto).toLocaleString("es-AR")} ${t.moneda}, el día ${t.diaDelMes}).`,
    );
    guardar({ ...e, gastosRecurrentes: [...(e.gastosRecurrentes ?? []).filter((x) => x.id !== t.id), t], actividad: act });
    empujar({ tipo: "upsert", tabla: "gastos_recurrentes", filas: [t] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  borrarGastoRecurrente(id: ID): void {
    const e = snapshot();
    const t = (e.gastosRecurrentes ?? []).find((x) => x.id === id);
    if (!t) return;
    const { lista: act, nuevo } = registrar(e, "transaccion", id, "Gasto fijo", "elimino", `Se borró el gasto fijo «${t.concepto}». Los gastos que ya se cargaron quedan.`);
    guardar({ ...e, gastosRecurrentes: (e.gastosRecurrentes ?? []).filter((x) => x.id !== id), actividad: act });
    empujar({ tipo: "delete", tabla: "gastos_recurrentes", ids: [id] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Aprobar lo propuesto de uno o de varios (con el monto que se dijo): carga
     los gastos y deja el monto aprobado como el habitual para el mes que
     viene. Los que ya estaban cargados ese mes no se repiten. */
  aprobarGastosFijos(items: { id: ID; mes: string; monto: number }[]): Gasto[] {
    const e = snapshot();
    const ahoraIso = ahora();
    const nuevos: Gasto[] = [];
    const plantillas = new Map((e.gastosRecurrentes ?? []).map((t) => [t.id, t] as const));
    const cambiadas = new Map<ID, GastoRecurrente>();
    const yaHay = new Set(e.gastos.map((g) => g.id));
    for (const it of items) {
      const t = plantillas.get(it.id);
      /* El sueldo de alguien que cobra por la liquidación no se carga también como fijo: contaría dos veces. */
      if (!t || !(it.monto > 0) || loPagaLaLiquidacion(e, t)) continue;
      const g = gastoAprobado(t, it.mes, it.monto, ahoraIso, e.ajustes.responsable || undefined);
      if (yaHay.has(g.id)) continue;
      yaHay.add(g.id);
      nuevos.push(g);
      /* El monto del último mes aprobado pasa a ser el habitual. */
      const nueva = { ...(cambiadas.get(t.id) ?? t), monto: g.monto };
      cambiadas.set(t.id, nueva);
    }
    if (nuevos.length === 0) return [];
    const { lista: act, nuevo } = registrar(
      e, "transaccion", nuevos[0].id, "Gastos fijos", "creo",
      nuevos.length === 1 ? `Se aprobó el gasto fijo «${nuevos[0].concepto}» (${Math.round(nuevos[0].monto).toLocaleString("es-AR")} ${nuevos[0].moneda}).`
        : `Se aprobaron ${nuevos.length} gastos fijos: ${nuevos.map((g) => g.concepto).join(", ")}.`,
    );
    guardar({
      ...e,
      gastos: [...nuevos, ...e.gastos],
      gastosRecurrentes: (e.gastosRecurrentes ?? []).map((t) => cambiadas.get(t.id) ?? t),
      actividad: act,
    });
    empujarEnLotes("gastos", nuevos);
    for (const t of cambiadas.values()) empujar({ tipo: "upsert", tabla: "gastos_recurrentes", filas: [t] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return nuevos;
  },

  /* «Este mes no»: el mes queda saltado y no vuelve a proponerse. */
  saltearGastoFijo(id: ID, mes: string): void {
    const e = snapshot();
    const t = (e.gastosRecurrentes ?? []).find((x) => x.id === id);
    if (!t || t.salteados.includes(mes)) return;
    const nueva: GastoRecurrente = { ...t, salteados: [...t.salteados, mes].sort() };
    const { lista: act, nuevo } = registrar(e, "transaccion", id, "Gasto fijo", "actualizo", `Se salteó «${t.concepto}» en ${mes}.`);
    guardar({ ...e, gastosRecurrentes: (e.gastosRecurrentes ?? []).map((x) => (x.id === id ? nueva : x)), actividad: act });
    empujar({ tipo: "upsert", tabla: "gastos_recurrentes", filas: [nueva] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Deshace un «saltear» (el mes vuelve a aparecer para aprobar). */
  volverAProponerGastoFijo(id: ID, mes: string): void {
    const e = snapshot();
    const t = (e.gastosRecurrentes ?? []).find((x) => x.id === id);
    if (!t || !t.salteados.includes(mes)) return;
    const nueva: GastoRecurrente = { ...t, salteados: t.salteados.filter((m) => m !== mes) };
    guardar({ ...e, gastosRecurrentes: (e.gastosRecurrentes ?? []).map((x) => (x.id === id ? nueva : x)) });
    empujar({ tipo: "upsert", tabla: "gastos_recurrentes", filas: [nueva] });
  },

  /* Arma las plantillas con los gastos «Fijo» que ya se cargaron (uno por
     concepto, con el monto y el día del último). Devuelve cuántas armó. */
  armarGastosFijos(): number {
    const e = snapshot();
    const hechas = plantillasDesdeGastos(e, ahora(), () => nuevoId("rec"));
    if (hechas.length === 0) return 0;
    const { lista: act, nuevo } = registrar(e, "transaccion", hechas[0].id, "Gastos fijos", "creo", `Se armaron ${hechas.length} gastos fijos con los gastos «Fijo» ya cargados.`);
    guardar({ ...e, gastosRecurrentes: [...(e.gastosRecurrentes ?? []), ...hechas], actividad: act });
    empujarEnLotes("gastos_recurrentes", hechas);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return hechas.length;
  },

  /* ---------- Alta completa de una venta ----------
     El asistente junta la venta, su plan de cuotas y los cobros que ya
     entraron. Se escribe todo junto: media venta cargada (cuotas sin
     venta, pagos sin cuota) es peor que ninguna. */

  registrarVenta(datos: {
    venta: Venta;
    cuotas: Cuota[];
    cobros: (DatosCobro & { cuotaId: ID })[];
    /* La llamada del CRM desde la que se cargó (si no, la última de la persona). */
    sesionId?: ID;
  }): ID {
    /* La venta apunta a un lead que existe, o la base la rechaza (leadParaVenta). */
    const leadId = acciones.leadParaVenta(datos.venta.contactoId, { monto: datos.venta.precioAcordado });
    if (leadId !== datos.venta.contactoId) datos = { ...datos, venta: { ...datos.venta, contactoId: leadId } };
    const e = snapshot();
    /* La llamada de la que salió la venta: la del CRM desde la que se cargó
       o, si no, la última de la persona. Queda guardada en la venta
       (`sesionId`): la puerta del cierre del día, los strikes y el descuento
       la necesitan, y inferirla cada vez daba falsos «sin venta». */
    const llamada = llamadaDeVenta(e, datos.venta, datos.sesionId);
    const conLlamada: Venta = llamada && !datos.venta.sesionId ? { ...datos.venta, sesionId: llamada.id } : datos.venta;
    /* Sin setter elegido, el que marcó la agenda como suya (Daniel, 24/10). La base hace lo mismo al guardarla
       (supabase/setter-marca-agendas.sql): acá es para que la pantalla lo muestre ya. */
    const setterMarcado = conLlamada.setterId ? undefined : setterDeAgendas(e.sesiones, conLlamada);
    const conSetter: Venta = setterMarcado ? { ...conLlamada, setterId: setterMarcado } : conLlamada;
    /* Si el setter tiene un % para lo que sale de una agenda que él marcó (Daniel: 2%), la venta ya lo trae: lo mismo que cargaría Aldana a mano, y lo mismo
       que escribe la base al guardarla (supabase/comision-setter-marcada.sql). Un % que ya trae la venta no se pisa. */
    const propio = conSetter.comisionSetter == null ? porcentajeDelSetterMarcado(e, conSetter) : undefined;
    const venta: Venta = propio !== undefined ? { ...conSetter, comisionSetter: propio } : conSetter;

    let nuevosPagos: Pago[] = [];

    for (const cobro of datos.cobros) {
      if (cobro.monto <= 0.001) continue;
      const mov = cobro.movimientoId ? e.movimientos.find((m) => m.id === cobro.movimientoId) : undefined;

      if (mov) {
        /* El fee lo dice la pasarela, no la tabla de procesadores. */
        nuevosPagos.push({
          ...pagoDesdeMovimiento(mov, cobro.cuotaId, cobro.monto, tasaEstimada(e, mov)), id: nuevoId("pag"),
          ...(cobro.comprobante ? { comprobante: cobro.comprobante } : {}),
          ...extrasDeCobro(cobro), chequeado: true,
        } as Pago);
        continue;
      }

      const proc = e.procesadores.find((x) => x.id === cobro.procesadorId);
      const feeRate = proc?.feeRate ?? 0;
      nuevosPagos.push({
        id: nuevoId("pag"), cuotaId: cobro.cuotaId, procesadorId: cobro.procesadorId,
        monto: Math.round(cobro.monto * 100) / 100, moneda: venta.moneda,
        feeRate, feeMonto: Math.round(cobro.monto * feeRate * 100) / 100,
        fecha: cobro.fecha, referencia: cobro.referencia || undefined,
        comprobante: cobro.comprobante,
        ...extrasDeCobro(cobro),
        creadoEn: ahora(),
      });
    }
    nuevosPagos = cargadosAhora(e, conDatosDePlanilla(nuevosPagos, datos.cuotas, [], true));

    /* Un pago de pasarela puede cubrir más de una cuota (la reserva y la
       primera, juntas) o quedar a medias: se da por conciliado recién
       cuando lo imputado, contando lo que ya estaba en la base, llega a
       su monto. Igual que en conciliar(). */
    const movimientosTocados = new Map<ID, Movimiento>();
    for (const id of new Set(nuevosPagos.map((p) => p.movimientoId).filter(Boolean) as ID[])) {
      const mov = e.movimientos.find((m) => m.id === id);
      if (!mov) continue;
      const suyos = [...nuevosPagos, ...e.pagos].filter((p) => p.movimientoId === id);
      const imputado = suyos.reduce((a, p) => a + p.monto, 0);
      const saldado = imputado >= mov.monto - 0.01;
      const unaSola = suyos.length === 1;
      movimientosTocados.set(id, {
        ...mov,
        estado: saldado ? "conciliado" : "pendiente",
        pagoId: unaSola ? suyos[0].id : mov.pagoId,
        cuotaId: unaSola ? suyos[0].cuotaId : mov.cuotaId,
        ventaId: venta.id,
        conciliadoEn: saldado ? ahora() : mov.conciliadoEn,
        conciliadoPor: saldado ? nombreDeQuien(e, quienSoy(e)) : mov.conciliadoPor,
      });
    }

    /* Cuota saldada por los cobros que vinieron con el alta */
    const cuotas = datos.cuotas.map((c) => {
      const cubierto = cubiertoDeCuota(c.id, nuevosPagos, e.devoluciones);
      return cubierto >= c.monto - 0.01 ? { ...c, estado: "pagada" as const } : c;
    });

    const movimientos = movimientosTocados.size === 0
      ? e.movimientos
      : e.movimientos.map((m) => movimientosTocados.get(m.id) ?? m);

    const cobrado = nuevosPagos.reduce((a, p) => a + p.monto, 0);
    const detalle = cobrado > 0
      ? `Se cargó la venta de ${venta.contactoNombre} en ${cuotas.length} ${cuotas.length === 1 ? "cuota" : "cuotas"}, con ${nuevosPagos.length} ${nuevosPagos.length === 1 ? "cobro" : "cobros"} ya registrados.`
      : `Se cargó la venta de ${venta.contactoNombre} en ${cuotas.length} ${cuotas.length === 1 ? "cuota" : "cuotas"}.`;
    const { lista, nuevo } = registrar(e, "transaccion", venta.id, venta.contactoNombre, "creo", detalle);

    /* Quien compra pasa a ser alumno (o se enlaza al que ya era), y eso
       también queda en la actividad: si no, el alumno aparecía de la nada. */
    const desdeVenta = alumnoDesdeVenta(e, venta, cuotas);
    /* Si ya era alumno, es el mismo: la compra nueva pasa a ser su servicio y, si renueva, su inicio pasa a esta fecha
       (lib/alumnos.ts → alumnoConLaCompra; la base hace lo mismo para quien no lo ve). */
    const renovado = desdeVenta.tocado ? null : alumnoConLaCompra(e, venta);
    const conAlumno = renovado
      ? { alumnos: e.alumnos.map((a) => (a.id === renovado.id ? renovado : a)), tocado: renovado }
      : desdeVenta;
    let actividad = lista;
    const registros = [nuevo];
    const alumnoNuevo = conAlumno.tocado && !e.alumnos.some((a) => a.id === conAlumno.tocado!.id) ? conAlumno.tocado : null;
    if (alumnoNuevo) {
      const r = registrar(
        { ...e, actividad: lista }, "alumno", alumnoNuevo.id, alumnoNuevo.nombre, "creo",
        `${alumnoNuevo.nombre} pasó a Alumnos con su compra (${alumnoNuevo.plan || "sin plan"}).`,
      );
      actividad = r.lista;
      registros.push(r.nuevo);
    }
    /* Lo que la compra le cambió al alumno (su servicio, su inicio) lo anota la base al guardar la venta (compra_al_alumno en
       supabase/compra-nueva-mismo-alumno-20-11.sql), también cuando lo carga alguien que no ve al alumno: así queda una sola vez. */

    /* El CRM se entera: la llamada de la que salió la venta toma el estado
       de compra que corresponde (si nadie le había puesto uno, o si había
       quedado en seguimiento: ya no lo está, Santi 30/10) y su lead pasa a la
       etapa ganada (lib/etapas-auto.ts). */
    const t = nuevaTanda();
    const quedoEnSeguimiento = preguntaDe(opcionesDe(e.ajustes, "estadoLlamada").find((o) => o.nombre === llamada?.estadoLlamada)) === "seguimiento";
    if (llamada && (!llamada.estadoLlamada || quedoEnSeguimiento) && puedo("sesiones")) {
      const op = opcionDeCompra(e, venta, cuotas);
      if (op) {
        cargarLlamadas(t, e, [{
          id: llamada.id, cambios: { estadoLlamada: op.nombre },
          detalle: `${llamada.invitado}: Estado de Llamada → ${op.nombre} (por la venta).`,
        }]);
      }
    }
    const lead = (venta.contactoId ? e.leads.find((l) => l.id === venta.contactoId) : undefined)
      ?? (venta.contactoId ? leadDeSesion(e.leads, { contactoId: venta.contactoId }) : undefined)
      ?? (llamada ? leadDeSesion(e.leads, llamada) : undefined);
    /* El vendedor es quien atendió la llamada: si figuraba a nombre de otro (Calendly se la asignó a Dante y la tomó Mariano, 17/11),
       pasa a su nombre junto con la venta, y la oportunidad con ella (lib/pasar-llamadas.ts → paseDeLaVenta). */
    const pase = llamada && puedo("sesiones") ? paseDeLaVenta(llamada, venta.closerId, e, { por: nombreDeQuien(e, quienSoy(e)), cuando: t.cuando }) : null;
    let responsableNuevo: { id: ID; responsable: string } | null = null;
    if (pase) {
      cargarLlamadas(t, e, [{ id: pase.plan.id, cambios: pase.plan.cambios, detalle: pase.plan.detalle }]);
      const r = lead && puedo("leads") ? responsableTrasPase(lead, pase.plan.de, pase.destino, e.equipo) : null;
      if (lead && r) {
        t.leads.set(lead.id, { ...(t.leads.get(lead.id) ?? lead), responsable: r, actualizadoEn: t.cuando });
        responsableNuevo = { id: lead.id, responsable: r };
      }
    }
    if (lead) moverEnTanda(t, e, t.leads.get(lead.id) ?? lead, ["compro"], "cargó la venta");

    guardar(conTanda({
      ...e,
      alumnos: conAlumno.alumnos,
      ventas: [venta, ...e.ventas],
      cuotas: [...cuotas, ...e.cuotas],
      pagos: [...nuevosPagos, ...e.pagos],
      movimientos,
      actividad,
    }, t));

    empujar({ tipo: "upsert", tabla: "ventas", filas: [venta] });
    if (conAlumno.tocado) empujar({ tipo: "upsert", tabla: "alumnos", filas: [conAlumno.tocado] });
    empujar({ tipo: "upsert", tabla: "cuotas", filas: cuotas });
    if (nuevosPagos.length) empujar({ tipo: "upsert", tabla: "pagos", filas: nuevosPagos });
    empujarMovimientos(movimientosTocados);
    empujar({ tipo: "upsert", tabla: "actividad", filas: registros });
    empujarTanda(t);
    if (responsableNuevo) empujarUpdate("leads", [responsableNuevo.id], { responsable: responsableNuevo.responsable });
    /* La compra de quien ya era alumno le cambia la ficha de Servicio en la base (su programa y su duración pasan a los de esta compra:
       supabase/renovacion-deja-la-ficha-26-11.sql): se vuelve a traer para verla sin recargar. */
    if (conAlumno.tocado && !alumnoNuevo) void acciones.traerFichaDe(conAlumno.tocado.id);
    return venta.id;
  },

  /* ---------- Completar una reserva (Aldana, 18/11) ----------
     Quien dejó sólo la reserva y ahora paga el resto NO es una venta nueva: es la misma, que pasa a valer el programa
     entero (lib/reservas.ts). Carlos Juca: reserva de 400 el 16/11 y 2.600 al otro día; como no había por dónde completarla,
     se cargó otra venta de 3.000 con la reserva adentro y quedaron 3.400 cobrados.

     La reserva cobrada no se toca (su cobro, su contrato, la fecha de la venta). Sube el valor de la venta, entran las
     cuotas de lo que falta y, si algo ya se pagó, sus cobros (igual que al registrar un pago). Con el primer pago del
     programa el alumno arranca ese día, y la llamada que había quedado en «Reserva» pasa a compra. */
  completarReserva(datos: {
    ventaId: ID;
    /* Si al final compra otro servicio (reservó Hackear AI y entra al Downsell). */
    productoId?: ID;
    /* Lo que vale el programa entero, con la reserva adentro. */
    precioAcordado: number;
    /* Las cuotas de lo que falta (sin la reserva). */
    cuotas: Pick<Cuota, "id" | "monto" | "vence">[];
    /* Lo que ya entró de esas cuotas. */
    cobros: (DatosCobro & { cuotaId: ID })[];
    notas?: string;
  }): { ok: true } | { ok: false; error: string } {
    const e = snapshot();
    const venta = e.ventas.find((v) => v.id === datos.ventaId);
    const cuotasVenta = e.cuotas.filter((c) => c.ventaId === datos.ventaId);
    const idsCuotas = new Set(cuotasVenta.map((c) => c.id));
    const pagosVenta = e.pagos.filter((p) => idsCuotas.has(p.cuotaId));
    const precio = Math.round(datos.precioAcordado * 100) / 100;
    const pedido = { precio, cuotas: datos.cuotas };
    const problema = problemaDeCompletar(venta, cuotasVenta, pagosVenta, pedido);
    if (problema || !venta) return { ok: false, error: problema ?? "No encuentro esa venta." };
    const plan = planParaCompletar(venta, cuotasVenta, pagosVenta, pedido);
    const idsNuevas = new Set(plan.nuevas.map((c) => c.id));
    const cobros = datos.cobros.filter((c) => c.monto > 0.001 && idsNuevas.has(c.cuotaId));

    const productoId = datos.productoId ?? venta.productoId;
    const cuando = ahora();
    const ventaNueva: Venta = {
      ...venta, precioAcordado: precio, productoId,
      ...(datos.notas !== undefined ? { notas: datos.notas } : {}),
      /* Queda dicho que nació como reserva y cuánto valía: con eso se audita. */
      extra: { ...(venta.extra ?? {}), reservaCompletada: { en: cuando, por: quienSoy(e), valia: venta.precioAcordado } },
    };

    /* El alumno de esta venta: el plan sigue al producto, y con el primer pago del programa arranca ese día (hasta ahí era
       una reserva: no corrían los días). */
    const alumno = e.alumnos.find((a) => a.ventaId === venta.id);
    const primerCobro = cobros.map((c) => c.fecha).filter(Boolean).sort()[0];
    const planNuevo = planDeVenta(e, ventaNueva);
    const alumnoNuevo: Alumno | null = alumno ? (() => {
      const cambios: Partial<Alumno> = {};
      if (productoId !== venta.productoId && planNuevo && alumno.plan !== planNuevo) cambios.plan = planNuevo;
      if (primerCobro && diaDeNegocio(primerCobro) > diaDeNegocio(alumno.inicio)) cambios.inicio = primerCobro;
      return Object.keys(cambios).length ? { ...alumno, ...cambios } : null;
    })() : null;

    const nombreProd = (id?: ID) => e.productos.find((p) => p.id === id)?.nombre ?? "Venta";
    const detalle = `${venta.contactoNombre} completó la reserva: la venta pasó de ${venta.precioAcordado} a ${precio}`
      + `${productoId !== venta.productoId ? ` y de ${nombreProd(venta.productoId)} a ${nombreProd(productoId)}` : ""}. `
      + `Ya había pagado ${plan.cobrado}; lo que falta (${plan.falta}) quedó en ${plan.nuevas.length} ${plan.nuevas.length === 1 ? "cuota" : "cuotas"}.`;
    const { lista, nuevo } = registrar(e, "transaccion", venta.id, venta.contactoNombre, "actualizo", detalle);
    let actividad = lista;
    const registros = [nuevo];
    if (alumnoNuevo && alumno && alumnoNuevo.inicio !== alumno.inicio) {
      const r = registrar(
        { ...e, actividad }, "alumno", alumnoNuevo.id, alumnoNuevo.nombre, "actualizo",
        `${alumnoNuevo.nombre} completó la reserva: su programa arranca el ${diaDeNegocio(alumnoNuevo.inicio)} (antes ${diaDeNegocio(alumno.inicio)}).`,
      );
      actividad = r.lista;
      registros.push(r.nuevo);
    }

    /* La llamada de la venta había quedado en «Reserva»: si ya entró plata del programa, pasa a la compra que corresponde.
       Si alguien le puso otro estado a mano, no se pisa. */
    const t = nuevaTanda();
    const llamada = venta.sesionId ? e.sesiones.find((x) => x.id === venta.sesionId) : undefined;
    if (llamada && cobros.length > 0 && puedo("sesiones")) {
      const opciones = opcionesDe(e.ajustes, "estadoLlamada");
      const deReserva = opciones.find((o) => o.oportunidad === "reserva" && o.nombre === llamada.estadoLlamada);
      const tipo: OportunidadCrm = e.productos.find((p) => p.id === productoId)?.tipo === "downsell" ? "downsell"
        : plan.nuevas.length > 1 ? "compra-cuotas" : "compra-full";
      const op = deReserva ? opcionDeCompraPara(opciones, tipo) : undefined;
      if (op && op.nombre !== llamada.estadoLlamada && op.oportunidad !== "reserva") {
        cargarLlamadas(t, e, [{
          id: llamada.id, cambios: { estadoLlamada: op.nombre },
          detalle: `${llamada.invitado}: Estado de Llamada → ${op.nombre} (completó la reserva).`,
        }]);
      }
    }

    const quitar = new Set(plan.quitadas.map((c) => c.id));
    guardar(conTanda({
      ...e,
      ventas: e.ventas.map((v) => (v.id === venta.id ? ventaNueva : v)),
      cuotas: [...plan.nuevas, ...e.cuotas.filter((c) => !quitar.has(c.id))],
      alumnos: alumnoNuevo ? e.alumnos.map((a) => (a.id === alumnoNuevo.id ? alumnoNuevo : a)) : e.alumnos,
      actividad,
    }, t));
    empujar({
      tipo: "update", tabla: "ventas", ids: [venta.id],
      cambios: { precioAcordado: precio, productoId: productoId ?? null, notas: ventaNueva.notas ?? "", extra: ventaNueva.extra },
    });
    if (quitar.size) empujar({ tipo: "delete", tabla: "cuotas", ids: [...quitar] });
    empujar({ tipo: "upsert", tabla: "cuotas", filas: plan.nuevas });
    if (alumnoNuevo) empujar({ tipo: "update", tabla: "alumnos", ids: [alumnoNuevo.id], cambios: { plan: alumnoNuevo.plan, inicio: alumnoNuevo.inicio } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: registros });
    empujarTanda(t);

    /* Lo que ya entró, cuota por cuota, por el mismo camino que cualquier pago (concilia el de la pasarela, anota quién lo cargó). */
    for (const c of plan.nuevas) {
      const suyos = cobros.filter((x) => x.cuotaId === c.id);
      if (suyos.length) acciones.registrarPago({ cuotaId: c.id, cobros: suyos, reajuste: "pendiente" });
    }
    return { ok: true };
  },

  /* ---------- Pago de una cuota ya cargada ----------
     Uno o varios cobros (uno por medio de pago), conciliados contra una
     pasarela o con su comprobante. Si lo cobrado no cubre la cuota, el
     saldo se reacomoda según `reajuste`:
     - "repartir": la cuota queda en lo que se pagó y el saldo se reparte
       parejo entre las cuotas pendientes que siguen;
     - "proxima": el saldo se suma entero a la próxima cuota pendiente;
     - "pendiente": la cuota queda como estaba, con su saldo. Con `venceSaldo`
       (aaaa-mm-dd) el saldo se promete para esa fecha: la cuota pasa a vencer
       ese día y la nota deja dicho de cuándo a cuándo (Mariano, 26/10: el
       alumno pagó 1.000 de 1.500 y el resto lo paga en 7 días);
     - "saldar": el saldo no se cobra; la cuota queda en lo que se pagó, ya
       pagada, y el precio de la venta baja lo mismo (con `motivo`, obligatorio).
     Si no hay cuotas después, el saldo pasa a una cuota nueva un mes más
     tarde. Salvo al saldar, el total de la venta no cambia: sólo se mueve el saldo.

     «Saldar» es para la diferencia chica que no se va a cobrar (Demian, 23/10:
     la cuota era de 979 por el redondeo del plan y Stripe le cobra 976). Sin
     esa opción la cuota quedaba abierta por 3 dólares, o le nacía una cuota
     nueva de 3, y había que arreglarla después a mano. */

  registrarPago(datos: {
    cuotaId: ID;
    cobros: DatosCobro[];
    reajuste: "repartir" | "proxima" | "pendiente" | "saldar";
    motivo?: string;
    venceSaldo?: string;
    /* Pagó MÁS de lo que falta (Dante, 27/10: la cuota 2 debía 950 y pagó 1.000 por Hotmart): «proxima» lo descuenta
       de las cuotas que siguen (lo adelantó) y «venta» sube lo que vale la venta. Lo que no entra en las cuotas que
       siguen, sube la venta. */
    sobrante?: "proxima" | "venta";
  }): boolean {
    const e = snapshot();
    const cuota = e.cuotas.find((c) => c.id === datos.cuotaId);
    const venta = cuota ? e.ventas.find((v) => v.id === cuota.ventaId) : undefined;
    if (!cuota || !venta) return false;
    const r2 = (n: number) => Math.round(n * 100) / 100;

    let nuevosPagos: Pago[] = [];
    for (const cobro of datos.cobros) {
      if (cobro.monto <= 0.001) continue;
      const mov = cobro.movimientoId ? e.movimientos.find((m) => m.id === cobro.movimientoId) : undefined;
      if (mov) {
        nuevosPagos.push({
          ...pagoDesdeMovimiento(mov, cuota.id, cobro.monto, tasaEstimada(e, mov)), id: nuevoId("pag"),
          ...(cobro.comprobante ? { comprobante: cobro.comprobante } : {}),
          ...extrasDeCobro(cobro), chequeado: true,
        } as Pago);
        continue;
      }
      const proc = e.procesadores.find((x) => x.id === cobro.procesadorId);
      const feeRate = proc?.feeRate ?? 0;
      nuevosPagos.push({
        id: nuevoId("pag"), cuotaId: cuota.id, procesadorId: cobro.procesadorId,
        monto: r2(cobro.monto), moneda: venta.moneda,
        feeRate, feeMonto: r2(cobro.monto * feeRate),
        fecha: cobro.fecha, referencia: cobro.referencia || undefined,
        comprobante: cobro.comprobante, ...extrasDeCobro(cobro), creadoEn: ahora(),
      });
    }
    if (nuevosPagos.length === 0) return false;
    {
      const cuotasVenta = e.cuotas.filter((c) => c.ventaId === venta.id);
      const idsCuotas = new Set(cuotasVenta.map((c) => c.id));
      nuevosPagos = cargadosAhora(e, conDatosDePlanilla(nuevosPagos, cuotasVenta, e.pagos.filter((p) => idsCuotas.has(p.cuotaId)), false));
    }

    const pagos = [...nuevosPagos, ...e.pagos];
    const cubierto = cubiertoDeCuota(cuota.id, pagos, e.devoluciones);
    const saldo = r2(cuota.monto - cubierto);

    const cambiadas = new Map<ID, Cuota>();
    let nueva: Cuota | undefined;
    let detalleReajuste = "";
    let ventaSaldada: Venta | undefined;

    if (saldo < -0.01) {
      /* Pagó de más: la cuota queda en lo que se pagó (saldada) y lo que sobra baja las que siguen o sube la venta. */
      const extra = r2(-saldo);
      const nombre = cuota.esReserva ? "La reserva" : `La cuota ${cuota.numero}`;
      const anota = (c: Cuota, linea: string): Cuota => ({ ...c, notas: c.notas ? `${c.notas} | ${linea}` : linea });
      cambiadas.set(cuota.id, anota({ ...cuota, monto: cubierto, estado: "pagada" }, `${nombre} pasó de ${cuota.monto} a ${cubierto}: pagó ${extra} de más`));
      let queda = extra;
      const bajadas: string[] = [];
      if (datos.sobrante !== "venta") {
        const siguientes = e.cuotas
          .filter((c) => c.ventaId === venta.id && c.id !== cuota.id && c.estado === "pendiente" && c.numero > cuota.numero)
          .sort((x, y) => x.numero - y.numero);
        for (const c of siguientes) {
          if (queda <= 0.009) break;
          const baja = r2(Math.min(c.monto, queda));
          const monto = r2(c.monto - baja);
          queda = r2(queda - baja);
          /* Una que queda en cero ya está cubierta por lo que adelantó. */
          cambiadas.set(c.id, monto <= 0.009
            ? anota({ ...c, monto: 0, estado: "pagada" }, `Cubierta con lo que se pagó de más en ${nombre.toLowerCase()}`)
            : { ...c, monto });
          bajadas.push(`la cuota ${c.numero} pasó de ${c.monto} a ${monto}`);
        }
      }
      if (queda > 0.009) ventaSaldada = { ...venta, precioAcordado: r2(venta.precioAcordado + queda) };
      detalleReajuste = ` Pagó ${extra} de más: ${[...bajadas, ...(ventaSaldada ? [`el valor de la venta pasó de ${venta.precioAcordado} a ${ventaSaldada.precioAcordado}`] : [])].join("; ")}.`;
    } else if (saldo <= 0.01) {
      cambiadas.set(cuota.id, { ...cuota, estado: "pagada" });
    } else if (datos.reajuste === "saldar") {
      const motivo = datos.motivo?.trim();
      if (!motivo) return false;
      const nombre = cuota.esReserva ? "La reserva" : `La cuota ${cuota.numero}`;
      const linea = `${nombre} pasó de ${cuota.monto} a ${cubierto}, la diferencia no se cobra: ${motivo}`;
      cambiadas.set(cuota.id, { ...cuota, monto: cubierto, estado: "pagada", notas: cuota.notas ? `${cuota.notas} | ${linea}` : linea });
      ventaSaldada = { ...venta, precioAcordado: Math.max(0, r2(venta.precioAcordado - saldo)) };
      detalleReajuste = ` La diferencia de ${saldo} no se cobra: la cuota queda saldada en ${cubierto} y el precio de la venta pasó de ${venta.precioAcordado} a ${ventaSaldada.precioAcordado}. Motivo: ${motivo}`;
    } else if (datos.reajuste === "pendiente") {
      /* El saldo queda en esta cuota; si el cliente dijo cuándo lo paga, la cuota pasa a vencer ese día. */
      const prometido = datos.venceSaldo && /^\d{4}-\d{2}-\d{2}$/.test(datos.venceSaldo) ? datos.venceSaldo : undefined;
      const de = cuota.vence ? cuota.vence.slice(0, 10) : "sin fecha";
      if (prometido && prometido !== de) {
        const nombre = cuota.esReserva ? "La reserva" : `La cuota ${cuota.numero}`;
        const linea = `${nombre}: pagó ${cubierto} de ${cuota.monto} y el resto (${saldo}) lo paga el ${prometido}; vencía el ${de}`;
        cambiadas.set(cuota.id, {
          ...cuota, vence: new Date(`${prometido}T12:00:00-03:00`).toISOString(),
          notas: cuota.notas ? `${cuota.notas} | ${linea}` : linea,
        });
        detalleReajuste = ` Quedan ${saldo} en esta cuota y el cliente los paga el ${prometido} (vencía el ${de}).`;
      } else {
        detalleReajuste = ` Quedan ${saldo} pendientes en esta cuota.`;
      }
    } else {
      /* La cuota queda en lo que se pagó, y saldada. */
      cambiadas.set(cuota.id, { ...cuota, monto: cubierto, estado: "pagada" });
      const orden = (c: Cuota) => c.numero;
      const siguientes = e.cuotas
        .filter((c) => c.ventaId === venta.id && c.id !== cuota.id && c.estado === "pendiente" && orden(c) > orden(cuota))
        .sort((a, b) => orden(a) - orden(b));

      if (siguientes.length === 0) {
        const ultima = e.cuotas.filter((c) => c.ventaId === venta.id).sort((a, b) => orden(b) - orden(a))[0] ?? cuota;
        const vence = new Date(ultima.vence ?? cuota.vence ?? ahora());
        vence.setMonth(vence.getMonth() + 1);
        nueva = {
          id: nuevoId("cuo"), ventaId: venta.id, numero: orden(ultima) + 1, monto: saldo,
          vence: vence.toISOString(), estado: "pendiente", esReserva: false,
        };
        detalleReajuste = ` El saldo de ${saldo} pasó a una cuota nueva, la ${nueva.numero}.`;
      } else if (datos.reajuste === "proxima") {
        const prox = siguientes[0];
        cambiadas.set(prox.id, { ...prox, monto: r2(prox.monto + saldo) });
        detalleReajuste = ` El saldo de ${saldo} se sumó a la cuota ${prox.numero}.`;
      } else {
        const parte = Math.floor((saldo / siguientes.length) * 100) / 100;
        siguientes.forEach((c, k) => {
          const extra = k === siguientes.length - 1 ? r2(saldo - parte * (siguientes.length - 1)) : parte;
          cambiadas.set(c.id, { ...c, monto: r2(c.monto + extra) });
        });
        detalleReajuste = ` El saldo de ${saldo} se repartió en ${siguientes.length === 1 ? "la cuota que sigue" : `las ${siguientes.length} cuotas que siguen`}.`;
      }
    }

    const cuotas = [
      ...(nueva ? [nueva] : []),
      ...e.cuotas.map((c) => cambiadas.get(c.id) ?? c),
    ];

    /* Igual que al registrar una venta: el pago de pasarela se da por
       conciliado cuando lo imputado llega a su monto. */
    const movimientosTocados = new Map<ID, Movimiento>();
    for (const id of new Set(nuevosPagos.map((p) => p.movimientoId).filter(Boolean) as ID[])) {
      const mov = e.movimientos.find((m) => m.id === id);
      if (!mov) continue;
      const suyos = pagos.filter((p) => p.movimientoId === id);
      const saldado = suyos.reduce((a, p) => a + p.monto, 0) >= mov.monto - 0.01;
      const unaSola = suyos.length === 1;
      movimientosTocados.set(id, {
        ...mov,
        estado: saldado ? "conciliado" : "pendiente",
        pagoId: unaSola ? suyos[0].id : mov.pagoId,
        cuotaId: unaSola ? suyos[0].cuotaId : mov.cuotaId,
        ventaId: venta.id,
        conciliadoEn: saldado ? ahora() : mov.conciliadoEn,
        conciliadoPor: saldado ? nombreDeQuien(e, quienSoy(e)) : mov.conciliadoPor,
      });
    }
    const movimientos = movimientosTocados.size === 0
      ? e.movimientos
      : e.movimientos.map((m) => movimientosTocados.get(m.id) ?? m);

    const cobrado = r2(nuevosPagos.reduce((a, p) => a + p.monto, 0));
    const nombreCuota = cuota.esReserva ? "la reserva" : `la cuota ${cuota.numero}`;
    const { lista, nuevo } = registrar(
      e, "transaccion", venta.id, venta.contactoNombre, "actualizo",
      `Se registró un pago de ${cobrado} en ${nombreCuota} de ${venta.contactoNombre}.${detalleReajuste}`,
    );

    const vs = ventaSaldada;
    const ventas = vs ? e.ventas.map((v) => (v.id === vs.id ? vs : v)) : e.ventas;
    /* El primer pago del programa de quien tenía sólo la reserva: deja de ser «Reserva». Lo escribe la base con el pago (y le avisa a
       Servicio); acá se ve al instante y, cuando la base lo confirma, se vuelve a traer su ficha. */
    const dejaLaReserva = cobrado > 0.009 ? saleDeReserva(e, cuota, e.pagos) : null;
    const ficha = dejaLaReserva
      ? { seguimientos: (e.seguimientos ?? []).map((x) => (x.alumnoId === dejaLaReserva ? { ...x, followUp: FOLLOW_UP_AL_COMPLETAR } : x)) } : {};
    guardar({ ...e, pagos, cuotas, ventas, movimientos, ...ficha, actividad: lista });
    empujar({ tipo: "upsert", tabla: "pagos", filas: nuevosPagos });
    const cuotasEscritas = [...(nueva ? [nueva] : []), ...cambiadas.values()];
    if (cuotasEscritas.length) empujar({ tipo: "upsert", tabla: "cuotas", filas: cuotasEscritas });
    if (ventaSaldada) empujar({ tipo: "update", tabla: "ventas", ids: [venta.id], cambios: { precioAcordado: ventaSaldada.precioAcordado } });
    empujarMovimientos(movimientosTocados);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    if (dejaLaReserva) void esperarGuardado().then(() => acciones.traerFichaDe(dejaLaReserva));
    return true;
  },

  /* ---------- Corregir o borrar un cobro ya cargado ----------
     Daily con los closers (16/10): un cobro cargado mal no tenía arreglo. Se
     corrige con los datos de siempre del cobro (cuenta, monto, fecha, prueba,
     datos de la transferencia), o se borra. Se mantiene el mismo id y quién lo
     cargó; la cuota vuelve a pendiente si ya no queda cubierta; el pago de la
     pasarela que ya no usa se libera y el nuevo se concilia. Cambiar el monto,
     la fecha o la prueba deja sin efecto lo que ya se había chequeado.

     El candado (lib/candado-cobro.ts) frena un cobro que Finanzas chequeó o de
     un mes cerrado; la base lo repite. Va a la base como UPDATE con los nulos
     escritos: un upsert no borra lo que ya no está. */
  corregirPago(id: ID, datos: { cobro: DatosCobro }): boolean {
    const e = snapshot();
    const viejo = e.pagos.find((p) => p.id === id);
    const cuota = viejo ? e.cuotas.find((c) => c.id === viejo.cuotaId) : undefined;
    const venta = cuota ? e.ventas.find((v) => v.id === cuota.ventaId) : undefined;
    if (!viejo || !cuota || !venta) return false;
    const candado = candadoDeCobro(viejo, acceso);
    if (candado.bloqueado) { negada("pagos", `Este cobro ya no se puede corregir: ${candado.motivo}`); return false; }
    const cobro = datos.cobro;
    if (!(cobro.monto > 0.001)) return false;
    const r2 = (n: number) => Math.round(n * 100) / 100;

    const mov = cobro.movimientoId ? e.movimientos.find((m) => m.id === cobro.movimientoId) : undefined;
    let nuevo: Pago;
    if (mov) {
      nuevo = {
        ...pagoDesdeMovimiento(mov, cuota.id, cobro.monto, tasaEstimada(e, mov)), id,
        ...(cobro.comprobante ? { comprobante: cobro.comprobante } : {}),
        ...extrasDeCobro(cobro), chequeado: true,
      } as Pago;
    } else {
      const proc = e.procesadores.find((x) => x.id === cobro.procesadorId);
      const feeRate = proc?.feeRate ?? 0;
      nuevo = {
        id, cuotaId: cuota.id, procesadorId: cobro.procesadorId,
        monto: r2(cobro.monto), moneda: venta.moneda,
        feeRate, feeMonto: r2(cobro.monto * feeRate),
        fecha: cobro.fecha, referencia: cobro.referencia || undefined,
        comprobante: cobro.comprobante, ...extrasDeCobro(cobro), creadoEn: viejo.creadoEn,
      };
    }
    nuevo = { ...nuevo, creadoEn: viejo.creadoEn, cargadoPor: viejo.cargadoPor, caracteristica: viejo.caracteristica, tipoVenta: viejo.tipoVenta };
    {
      const cuotasVenta = e.cuotas.filter((c) => c.ventaId === venta.id);
      const ids = new Set(cuotasVenta.map((c) => c.id));
      nuevo = conDatosDePlanilla([nuevo], cuotasVenta, e.pagos.filter((p) => p.id !== id && ids.has(p.cuotaId)), false)[0];
    }

    /* Lo chequeado vale contra lo de antes: si cambió el monto, el día, la
       moneda o el archivo, vuelve a pendiente. */
    const sustancial = nuevo.monto !== viejo.monto || nuevo.moneda !== viejo.moneda
      || new Date(nuevo.fecha).getTime() !== new Date(viejo.fecha).getTime()
      || (nuevo.comprobante?.ruta ?? "") !== (viejo.comprobante?.ruta ?? "");
    const CHEQUEOS = ["chequeoDirector", "chequeoDirectorPor", "chequeoDirectorEn", "chequeoDirectorNota",
      "chequeoFinanzas", "chequeoFinanzasPor", "chequeoFinanzasEn", "chequeoFinanzasNota"] as const;
    if (!sustancial) {
      for (const k of CHEQUEOS) (nuevo as unknown as Record<string, unknown>)[k] = viejo[k];
      if (!nuevo.movimientoId) nuevo.chequeado = viejo.chequeado;
    }

    const pagos = e.pagos.map((p) => (p.id === id ? nuevo : p));
    const cubierto = cubiertoDeCuota(cuota.id, pagos, e.devoluciones);
    const estadoCuota = cubierto >= cuota.monto - 0.01 ? "pagada" : cuota.estado === "pagada" ? "pendiente" : cuota.estado;
    const cuotaNueva: Cuota | undefined = estadoCuota !== cuota.estado ? { ...cuota, estado: estadoCuota } : undefined;

    const movimientosTocados = movimientosDeCobros(e, pagos, [viejo.movimientoId, nuevo.movimientoId], venta.id);
    const cambios: string[] = [];
    if (viejo.monto !== nuevo.monto) cambios.push(`el monto de ${viejo.monto} a ${nuevo.monto}`);
    if (new Date(viejo.fecha).getTime() !== new Date(nuevo.fecha).getTime()) cambios.push("la fecha");
    if (viejo.procesadorId !== nuevo.procesadorId) cambios.push("la cuenta");
    if (viejo.movimientoId !== nuevo.movimientoId) cambios.push(nuevo.movimientoId ? "el pago de la pasarela con el que se concilió" : "se soltó el pago de la pasarela");
    if ((viejo.comprobante?.ruta ?? "") !== (nuevo.comprobante?.ruta ?? "")) cambios.push("el comprobante");
    const nombreCuota = cuota.esReserva ? "la reserva" : `la cuota ${cuota.numero}`;
    const { lista, nuevo: act } = registrar(
      e, "transaccion", venta.id, venta.contactoNombre, "actualizo",
      `Se corrigió un cobro de ${nombreCuota} de ${venta.contactoNombre}${cambios.length ? `: ${cambios.join(", ")}` : ""}.`,
    );

    guardar({
      ...e, pagos, actividad: lista,
      cuotas: cuotaNueva ? e.cuotas.map((c) => (c.id === cuota.id ? cuotaNueva : c)) : e.cuotas,
      movimientos: e.movimientos.map((m) => movimientosTocados.get(m.id) ?? m),
    });
    const COLUMNAS = ["procesadorId", "movimientoId", "monto", "moneda", "feeRate", "feeMonto", "fecha", "referencia", "comprobante",
      "tipoCambio", "montoArs", "monedaLocal", "montoLocal", "pagador", "cuit", "cvu", "tipoCambioBlue", "tipoCambioFuente", "chequeado"] as const;
    const aLaBase: Record<string, unknown> = {};
    for (const k of COLUMNAS) aLaBase[k] = (nuevo as unknown as Record<string, unknown>)[k] ?? null;
    if (sustancial) for (const k of CHEQUEOS) aLaBase[k] = null;
    empujarUpdate("pagos", [id], aLaBase);
    if (cuotaNueva) empujar({ tipo: "upsert", tabla: "cuotas", filas: [cuotaNueva] });
    empujarMovimientos(movimientosTocados);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [act] });
    return true;
  },

  eliminarPago(id: ID): boolean {
    const e = snapshot();
    const viejo = e.pagos.find((p) => p.id === id);
    const cuota = viejo ? e.cuotas.find((c) => c.id === viejo.cuotaId) : undefined;
    const venta = cuota ? e.ventas.find((v) => v.id === cuota.ventaId) : undefined;
    if (!viejo || !cuota || !venta) return false;
    const candado = candadoDeCobro(viejo, acceso);
    if (candado.bloqueado) { negada("pagos", `Este cobro ya no se puede borrar: ${candado.motivo}`); return false; }
    const r2 = (n: number) => Math.round(n * 100) / 100;

    const pagos = e.pagos.filter((p) => p.id !== id);
    const cubierto = cubiertoDeCuota(cuota.id, pagos, e.devoluciones);
    const cuotaNueva: Cuota | undefined = cuota.estado === "pagada" && cubierto < cuota.monto - 0.01 ? { ...cuota, estado: "pendiente" } : undefined;
    const movimientosTocados = movimientosDeCobros(e, pagos, [viejo.movimientoId], venta.id);
    const nombreCuota = cuota.esReserva ? "la reserva" : `la cuota ${cuota.numero}`;
    const { lista, nuevo: act } = registrar(
      e, "transaccion", venta.id, venta.contactoNombre, "actualizo",
      `Se borró un cobro de ${viejo.monto} de ${nombreCuota} de ${venta.contactoNombre}.`,
    );

    guardar({
      ...e, pagos, actividad: lista,
      cuotas: cuotaNueva ? e.cuotas.map((c) => (c.id === cuota.id ? cuotaNueva : c)) : e.cuotas,
      movimientos: e.movimientos.map((m) => movimientosTocados.get(m.id) ?? m),
    });
    empujar({ tipo: "delete", tabla: "pagos", ids: [id] });
    if (cuotaNueva) empujar({ tipo: "upsert", tabla: "cuotas", filas: [cuotaNueva] });
    empujarMovimientos(movimientosTocados);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [act] });
    return true;
  },

  /* ---------- Eliminar una venta (Aldana, 24/10) ----------
     Una venta cargada dos veces, o una que el cliente al final no pagó: cancelarla la deja escrita como cancelada y lo cobrado SIGUE SUMANDO (es plata
     que existe), así que una carga repetida seguía contando. Eliminar la saca con sus cuotas y sus cobros. Sólo quien puede dar de baja (los closers no:
     lo frena también la base); pide el motivo; no deja eliminar una con devoluciones. Los cobros de pasarela que tenía atados vuelven a la bandeja y, si
     se dice cuál es la venta que se queda, se atan a su pago idéntico (queda el mismo cobro con su comisión real, una sola vez). Lo que se borra queda
     respaldado en la base (supabase/ventas-eliminadas.sql). */

  eliminarVenta(ventaId: ID, motivo: string, opciones: { reatarA?: ID } = {}): { ok: true; cobros: number; cuotas: number; reatados: number } | { ok: false; error: string } {
    const e = snapshot();
    const venta = e.ventas.find((v) => v.id === ventaId);
    if (!venta) return { ok: false, error: "No encuentro la venta." };
    const porQue = (motivo ?? "").trim();
    if (porQue.length < 3) return { ok: false, error: "Escribí por qué se elimina." };
    if (acceso && !puedeDarDeBaja(acceso)) {
      negada("ventas", "Tu tipo de cuenta no puede eliminar ventas.");
      return { ok: false, error: "Tu tipo de cuenta no puede eliminar ventas." };
    }
    if ((e.devoluciones ?? []).some((d) => d.ventaId === ventaId && d.estado !== "ignorada")) {
      return { ok: false, error: "Tiene devoluciones cargadas: no se puede eliminar. Si es una devolución, dala de baja como reembolsada." };
    }
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const cuotas = e.cuotas.filter((c) => c.ventaId === ventaId);
    const idsCuotas = new Set(cuotas.map((c) => c.id));
    const pagos = e.pagos.filter((p) => idsCuotas.has(p.cuotaId));
    const pagosQueQuedan = e.pagos.filter((p) => !idsCuotas.has(p.cuotaId));
    const total = r2(pagos.reduce((a, p) => a + p.monto, 0));

    /* Los cobros de pasarela atados a estos pagos vuelven a la bandeja; los que tenían esta venta sin pago, también quedan sueltos. */
    const movimientosTocados = movimientosDeCobros(e, pagosQueQuedan, pagos.map((p) => p.movimientoId), ventaId);
    for (const m of e.movimientos) {
      if (m.ventaId === ventaId && !movimientosTocados.has(m.id)) {
        movimientosTocados.set(m.id, { ...m, ventaId: undefined, cuotaId: undefined, pagoId: undefined });
      }
    }
    /* Su servicio: si la persona tiene la otra venta, el alumno pasa a ella; si no, queda de baja (se puede reactivar). */
    const alumnosDeEsta = e.alumnos.filter((a) => a.ventaId === ventaId);
    const sigueCon = opciones.reatarA ?? ventaVigenteDe(e, venta)?.id;
    const alumnosNuevos = alumnosDeEsta.map((a) => (sigueCon
      ? { ...a, ventaId: sigueCon }
      : { ...a, ventaId: undefined, estado: "baja" as const, extra: { ...a.extra, [ESTADO_ANTES_DE_LA_BAJA]: a.estado } }));
    const porId = new Map(alumnosNuevos.map((a) => [a.id, a] as const));

    const { lista, nuevo } = registrar(
      e, "transaccion", ventaId, venta.contactoNombre, "elimino",
      `Se eliminó la venta de ${venta.contactoNombre} (US$ ${venta.precioAcordado.toLocaleString("es-AR")}, ${venta.fecha.slice(0, 10)}) con ${pagos.length} ${pagos.length === 1 ? "cobro" : "cobros"} por US$ ${total.toLocaleString("es-AR")}. Motivo: ${porQue}`,
    );
    guardar({
      ...e,
      ventas: e.ventas.filter((v) => v.id !== ventaId),
      cuotas: e.cuotas.filter((c) => c.ventaId !== ventaId),
      pagos: pagosQueQuedan,
      movimientos: e.movimientos.map((m) => movimientosTocados.get(m.id) ?? m),
      alumnos: e.alumnos.map((a) => porId.get(a.id) ?? a),
      actividad: lista,
    });
    /* A la base, de adentro para afuera: los cobros, las cuotas y la venta (la base también borra en cascada y respalda cada fila). */
    if (pagos.length) empujar({ tipo: "delete", tabla: "pagos", ids: pagos.map((p) => p.id) });
    if (cuotas.length) empujar({ tipo: "delete", tabla: "cuotas", ids: cuotas.map((c) => c.id) });
    empujarMovimientos(movimientosTocados);
    if (alumnosNuevos.length) empujar({ tipo: "upsert", tabla: "alumnos", filas: alumnosNuevos });
    empujar({ tipo: "delete", tabla: "ventas", ids: [ventaId] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });

    /* Atar el mismo cobro de pasarela al pago idéntico de la venta que se queda. */
    let reatados = 0;
    if (opciones.reatarA) {
      const despues = snapshot();
      const cuotasDeLaOtra = new Set(despues.cuotas.filter((c) => c.ventaId === opciones.reatarA).map((c) => c.id));
      const libres = despues.pagos.filter((p) => cuotasDeLaOtra.has(p.cuotaId) && !p.movimientoId);
      const usados = new Set<ID>();
      const pares: { movimientoId: ID; pagoId: ID }[] = [];
      for (const m of movimientosTocados.values()) {
        if (m.estado !== "pendiente" || m.pagoId) continue;
        const p = libres.find((x) => !usados.has(x.id) && Math.abs(x.monto - m.monto) <= 0.01);
        if (p) { usados.add(p.id); pares.push({ movimientoId: m.id, pagoId: p.id }); }
      }
      if (pares.length) reatados = acciones.vincularConPagos(pares);
    }
    return { ok: true, cobros: pagos.length, cuotas: cuotas.length, reatados };
  },

  /* ---------- Devoluciones (lib/devoluciones.ts) ----------
     Una devolución es una transacción aparte: no cambia la venta ni sus cobros.
     Resta en el mes en que se devuelve la plata y revierte lo comisionado.
     Además, si se pide: la venta se da de baja (como reembolsada: sus cuotas
     sin pagos se cancelan y su servicio pasa a baja) y la llamada de la que
     salió queda en «Devolución» (su oportunidad pasa a Perdido). La carga
     Finanzas o el director comercial; el closer sólo la ve. */

  registrarDevolucion(datos: DatosDevolucion): ID | null {
    const e = snapshot();
    const venta = datos.ventaId ? e.ventas.find((v) => v.id === datos.ventaId) : undefined;
    if (!venta) return null;
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no carga devoluciones: las cargan Finanzas o el director comercial.");
      return null;
    }
    const monto = Math.round(datos.monto * 100) / 100;
    if (!(monto > 0)) return null;
    const cuando = ahora();
    const previa = datos.confirmaId ? (e.devoluciones ?? []).find((x) => x.id === datos.confirmaId) : undefined;
    const id = previa?.id ?? nuevoId("dev");

    /* La venta se da de baja si se pidió y sigue activa. */
    const baja = datos.darDeBaja && venta.estado === "activa" ? efectoDeBaja(e, venta, { ...venta, estado: "reembolsada" }) : null;

    /* La llamada de la que salió la venta queda en «Devolución»: el CRM se entera. */
    const t = nuevaTanda();
    let llamada: Sesion | undefined;
    if (datos.marcarLlamada) {
      llamada = llamadaDeVenta(e, venta, datos.sesionId);
      const op = opcionesDe(e.ajustes, "estadoLlamada").find((o) => o.oportunidad === "devolucion");
      if (llamada && op && llamada.estadoLlamada !== op.nombre && puedo("sesiones")) {
        cargarLlamadas(t, e, [{
          id: llamada.id, cambios: { estadoLlamada: op.nombre },
          detalle: `${llamada.invitado}: Estado de Llamada → ${op.nombre} (por la devolución).`,
        }]);
      }
    }

    const d: Devolucion = {
      ...(previa ?? {}),
      id, ventaId: venta.id, monto, moneda: venta.moneda, fecha: datos.fecha,
      procesadorId: datos.procesadorId, montoArs: datos.montoArs, tipoCambio: datos.tipoCambio,
      comprobante: datos.comprobante, noDescontarAlCloser: Boolean(datos.noDescontarAlCloser), estado: "confirmada",
      motivo: datos.motivo?.trim() || undefined, notas: datos.notas?.trim() || undefined,
      sesionId: llamada?.id ?? datos.sesionId ?? previa?.sesionId,
      referencia: datos.referencia ?? previa?.referencia, proveedor: datos.proveedor ?? previa?.proveedor,
      conciliadaEn: (datos.referencia ?? previa?.referencia) ? previa?.conciliadaEn ?? cuando : undefined,
      cargadaPor: datos.por || e.ajustes.responsable || "Apicanta", creadoEn: previa?.creadoEn ?? cuando,
      extra: { ...(previa?.extra ?? {}), ...(datos.extra ?? {}) },
    };

    const nombre = venta.contactoNombre;
    const cuanto = `${Math.round(monto).toLocaleString("es-AR")} ${venta.moneda}`;
    const { lista, nuevo } = registrar(
      e, "transaccion", venta.id, nombre, previa ? "actualizo" : "creo",
      `Se ${previa ? "confirmó" : "cargó"} una devolución de ${cuanto} de la venta de ${nombre} (el ${d.fecha.slice(0, 10)})`
      + `${d.noDescontarAlCloser ? ", sin descontarle la comisión al closer" : ""}`
      + `${baja ? "; la venta quedó reembolsada" : ""}.`,
    );
    const cuotasPorId = new Map((baja?.cuotas ?? []).map((c) => [c.id, c] as const));
    const alumnosPorId = new Map((baja?.alumnos ?? []).map((a) => [a.id, a] as const));
    guardar(conTanda({
      ...e,
      devoluciones: previa ? (e.devoluciones ?? []).map((x) => (x.id === id ? d : x)) : [d, ...(e.devoluciones ?? [])],
      actividad: lista,
      ...(baja ? {
        ventas: e.ventas.map((v) => (v.id === venta.id ? baja.venta : v)),
        cuotas: e.cuotas.map((c) => cuotasPorId.get(c.id) ?? c),
        alumnos: e.alumnos.map((a) => alumnosPorId.get(a.id) ?? a),
      } : {}),
    }, t));
    empujar({ tipo: "upsert", tabla: "devoluciones", filas: [d] });
    if (baja) {
      empujar({ tipo: "upsert", tabla: "ventas", filas: [baja.venta] });
      if (baja.cuotas.length) empujarEnLotes("cuotas", baja.cuotas);
      if (baja.alumnos.length) empujar({ tipo: "upsert", tabla: "alumnos", filas: baja.alumnos });
    }
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    empujarTanda(t);
    if (baja) pedirSalidaPorBaja(venta.id);
    return id;
  },

  /* Corregir una devolución ya cargada (el monto, el día, el medio, el
     comprobante, la marca). Lo que se vacía viaja como null. */
  editarDevolucion(id: ID, cambios: Partial<Omit<Devolucion, "id">>): boolean {
    const e = snapshot();
    const antes = (e.devoluciones ?? []).find((x) => x.id === id);
    if (!antes) return false;
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no corrige devoluciones: las corrigen Finanzas o el director comercial.");
      return false;
    }
    const nueva: Devolucion = { ...antes, ...cambios, id };
    if (nueva.monto !== antes.monto) nueva.monto = Math.round(nueva.monto * 100) / 100;
    const venta = nueva.ventaId ? e.ventas.find((v) => v.id === nueva.ventaId) : undefined;
    const { lista, nuevo } = registrar(
      e, "transaccion", venta?.id ?? id, venta?.contactoNombre ?? "Devolución", "actualizo",
      `Se corrigió la devolución de ${Math.round(nueva.monto).toLocaleString("es-AR")} ${nueva.moneda}${venta ? ` de la venta de ${venta.contactoNombre}` : ""}.`,
    );
    const devoluciones = (e.devoluciones ?? []).map((x) => (x.id === id ? nueva : x));
    const cuotaNueva = cuotaTrasDevoluciones(e, antes, devoluciones);
    guardar({ ...e, devoluciones, actividad: lista, ...(cuotaNueva ? { cuotas: e.cuotas.map((c) => (c.id === cuotaNueva.id ? cuotaNueva : c)) } : {}) });
    empujar({ tipo: "upsert", tabla: "devoluciones", filas: [nueva] });
    if (cuotaNueva) empujar({ tipo: "update", tabla: "cuotas", ids: [cuotaNueva.id], cambios: { estado: cuotaNueva.estado } });
    const vaciado = Object.keys(antes).filter((k) => (antes as unknown as Record<string, unknown>)[k] !== undefined && (nueva as unknown as Record<string, unknown>)[k] === undefined);
    if (vaciado.length) empujarUpdate("devoluciones", [id], Object.fromEntries(vaciado.map((k) => [k, null])));
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* «No es una devolución»: la que informó una pasarela y nadie reconoce. Ningún reembolso se deja de lado sin decir por qué: sin motivo no hace nada. */
  ignorarDevolucion(id: ID, motivo: string): boolean {
    const e = snapshot();
    const antes = (e.devoluciones ?? []).find((x) => x.id === id);
    if (!antes || antes.estado === "ignorada") return false;
    const porQue = (motivo ?? "").trim();
    if (!porQue) return false;
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no puede decidir sobre las devoluciones.");
      return false;
    }
    const nueva: Devolucion = { ...antes, estado: "ignorada", extra: { ...(antes.extra ?? {}), motivoDescarte: porQue } };
    const quien = nombreDeReembolso(e, antes);
    const { lista, nuevo } = registrar(
      e, "transaccion", id, quien, "actualizo",
      `Se marcó como «no es una devolución» el reembolso de ${Math.round(antes.monto).toLocaleString("es-AR")} ${antes.moneda} de ${quien}. Motivo: ${porQue}`,
    );
    const devoluciones = (e.devoluciones ?? []).map((x) => (x.id === id ? nueva : x));
    const cuotaNueva = cuotaTrasDevoluciones(e, antes, devoluciones);
    guardar({ ...e, devoluciones, actividad: lista, ...(cuotaNueva ? { cuotas: e.cuotas.map((c) => (c.id === cuotaNueva.id ? cuotaNueva : c)) } : {}) });
    empujar({ tipo: "upsert", tabla: "devoluciones", filas: [nueva] });
    if (cuotaNueva) empujar({ tipo: "update", tabla: "cuotas", ids: [cuotaNueva.id], cambios: { estado: cuotaNueva.estado } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* Deshacer «No es una devolución»: el reembolso vuelve a esperar su decisión (y, si se descartó junto con su cobro, el cobro vuelve a la bandeja). */
  volverAProponerDevolucion(id: ID): boolean {
    const e = snapshot();
    const antes = (e.devoluciones ?? []).find((x) => x.id === id);
    if (!antes || antes.estado !== "ignorada") return false;
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no puede decidir sobre las devoluciones.");
      return false;
    }
    /* Si se descartó junto con su cobro, el cobro vuelve a Conciliación (sólo si sigue como se lo dejó). */
    const cobroId = typeof antes.extra?.cobroDescartado === "string" ? antes.extra.cobroDescartado : undefined;
    const cobro = cobroId ? e.movimientos.find((m) => m.id === cobroId && m.estado === "ignorado") : undefined;
    const { cobroDescartado: _c, motivoDescarte: _m, ...extraSin } = (antes.extra ?? {}) as Record<string, unknown>;
    void _c; void _m;
    const nueva: Devolucion = { ...antes, estado: "propuesta", extra: extraSin };
    const quien = nombreDeReembolso(e, antes);
    const { lista, nuevo } = registrar(
      e, "transaccion", id, quien, "actualizo",
      `Se deshizo «no es una devolución»: el reembolso de ${Math.round(antes.monto).toLocaleString("es-AR")} ${antes.moneda} de ${quien} vuelve a esperar su decisión${cobro ? " y su cobro vuelve a Conciliación" : ""}.`,
    );
    const cobroVuelve: Movimiento | undefined = cobro ? { ...cobro, estado: "pendiente", motivo: undefined } : undefined;
    guardar({
      ...e, devoluciones: (e.devoluciones ?? []).map((x) => (x.id === id ? nueva : x)), actividad: lista,
      ...(cobroVuelve ? { movimientos: e.movimientos.map((m) => (m.id === cobroVuelve.id ? cobroVuelve : m)) } : {}),
    });
    empujar({ tipo: "upsert", tabla: "devoluciones", filas: [nueva] });
    /* El motivo tiene que viajar como null para que la base lo borre (undefined no viaja). */
    if (cobroVuelve) empujarUpdate("movimientos", [cobroVuelve.id], { estado: "pendiente", motivo: null });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* «Descartar el reembolso y su cobro»: la pasarela devolvió un cobro que nunca se concilió (nunca contó como cobrado), así que devolverlo no
     resta nada. Se descartan los dos juntos, cada uno con su motivo, y «Deshacer» los trae a los dos de vuelta. Sólo se puede cuando el cobro
     está sin conciliar (pendiente, o ya sin venta): con el cobro conciliado hay una venta a la que restarle y se decide con «Confirmar». */
  descartarReembolsoConSuCobro(id: ID): boolean {
    const e = snapshot();
    const antes = (e.devoluciones ?? []).find((x) => x.id === id);
    if (!antes || antes.estado !== "propuesta") return false;
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no puede decidir sobre las devoluciones.");
      return false;
    }
    const { cobro, cobroSinContar } = quienDelReembolso(e, antes);
    if (!cobro || !cobroSinContar) return false;
    const descartaElCobro = cobro.estado === "pendiente";
    const dia = (iso: string) => new Date(iso).toLocaleDateString("es-AR");
    const plata = (n: number, m: string) => `${m === "USD" ? "US$ " : `${m} `}${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
    const motivoCobro = `Se reembolsó el ${dia(antes.fecha)} (${antes.referencia ?? "reembolso de la pasarela"}, ${plata(antes.monto, antes.moneda)}): el cobro nunca se concilió, así que no contó como cobrado, y su reembolso se compensa con él.`;
    const motivoReembolso = descartaElCobro
      ? `Se descartó junto con su cobro del ${dia(cobro.fecha)} (${plata(cobro.monto, cobro.moneda)}), que nunca se concilió: nunca contó como cobrado y el reembolso se compensa con él.`
      : `Su cobro del ${dia(cobro.fecha)} ya figura sin venta (${cobro.motivo?.trim() || "sin motivo escrito"}): el reembolso no resta nada.`;
    const nueva: Devolucion = { ...antes, estado: "ignorada", extra: { ...(antes.extra ?? {}), motivoDescarte: motivoReembolso, ...(descartaElCobro ? { cobroDescartado: cobro.id } : {}) } };
    const cobroIgnorado: Movimiento | undefined = descartaElCobro ? { ...cobro, estado: "ignorado", motivo: motivoCobro } : undefined;
    const quien = nombreDeReembolso(e, antes);
    const { lista, nuevo } = registrar(
      e, "transaccion", id, quien, "actualizo",
      `Se descartó el reembolso de ${Math.round(antes.monto).toLocaleString("es-AR")} ${antes.moneda} de ${quien}${cobroIgnorado ? " junto con su cobro, que nunca se había conciliado" : ""}.`,
    );
    guardar({
      ...e, devoluciones: (e.devoluciones ?? []).map((x) => (x.id === id ? nueva : x)), actividad: lista,
      ...(cobroIgnorado ? { movimientos: e.movimientos.map((m) => (m.id === cobroIgnorado.id ? cobroIgnorado : m)) } : {}),
    });
    empujar({ tipo: "upsert", tabla: "devoluciones", filas: [nueva] });
    if (cobroIgnorado) empujar({ tipo: "upsert", tabla: "movimientos", filas: [cobroIgnorado] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* «Vuelve a pagar» (lib/vuelve-a-pagar.ts): la devolución se hizo para que el cliente pague lo mismo de otra forma (otra tarjeta, otro
     medio). La cuota vuelve a deberse y el pago nuevo se ata a ella como cualquier cobro. La devolución sigue restando en la caja y en la
     comisión: lo único que cambia es lo que cubre la cuota. */
  volverAPagar(devolucionId: ID, cuotaId?: ID): boolean {
    const e = snapshot();
    const d = (e.devoluciones ?? []).find((x) => x.id === devolucionId);
    if (!d) return false;
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no decide sobre las devoluciones: lo hacen Finanzas o el director comercial.");
      return false;
    }
    const puede = puedeVolverAPagar(e, d);
    if (!puede.ok) return false;
    const elegida = puede.cuotas.find((x) => x.cuota.id === (cuotaId ?? puede.cuotas[0].cuota.id));
    if (!elegida) return false;
    const cuota = elegida.cuota;
    const venta = e.ventas.find((v) => v.id === d.ventaId);
    const por = nombreDeQuien(e, quienSoy(e));
    /* Al closer se le descuenta lo devuelto: el pago nuevo le comisiona, y sin el descuento cobraría dos veces por la misma plata. */
    const nueva: Devolucion = { ...d, noDescontarAlCloser: false, extra: { ...(d.extra ?? {}), [MARCA_VUELVE_A_PAGAR]: { cuotaId: cuota.id, en: ahora(), por } } };
    const devoluciones = (e.devoluciones ?? []).map((x) => (x.id === d.id ? nueva : x));
    const estado = estadoSegunLoCubierto(cuota, cubiertoDeCuota(cuota.id, e.pagos, devoluciones));
    const cuotaNueva: Cuota | undefined = estado !== cuota.estado ? { ...cuota, estado } : undefined;
    const nombreCuota = cuota.esReserva ? "la reserva" : `la cuota ${cuota.numero}`;
    const quien = venta?.contactoNombre ?? "el cliente";
    const { lista, nuevo } = registrar(
      e, "transaccion", venta?.id ?? d.id, quien, "actualizo",
      `La devolución de ${Math.round(d.monto).toLocaleString("es-AR")} ${d.moneda} de ${quien} fue para volver a pagar: ${nombreCuota} se vuelve a deber y el pago nuevo se ata ahí.${d.noDescontarAlCloser ? " Al closer se le descuenta lo devuelto: cobra por el pago nuevo." : ""}`,
    );
    guardar({
      ...e, devoluciones, actividad: lista,
      ...(cuotaNueva ? { cuotas: e.cuotas.map((c) => (c.id === cuota.id ? cuotaNueva : c)) } : {}),
    });
    empujar({ tipo: "upsert", tabla: "devoluciones", filas: [nueva] });
    if (cuotaNueva) empujar({ tipo: "update", tabla: "cuotas", ids: [cuota.id], cambios: { estado: cuotaNueva.estado } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* Deshacer «vuelve a pagar»: la cuota vuelve a quedar cobrada. No se puede si el pago nuevo ya entró (quedaría cobrada dos veces). */
  deshacerVolverAPagar(devolucionId: ID): boolean {
    const e = snapshot();
    const d = (e.devoluciones ?? []).find((x) => x.id === devolucionId);
    if (!d || !vuelveAPagarDe(d)) return false;
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no decide sobre las devoluciones: lo hacen Finanzas o el director comercial.");
      return false;
    }
    const puede = puedeDeshacerVolverAPagar(e, d);
    if (!puede.ok) return false;
    const cuota = puede.cuota;
    const { [MARCA_VUELVE_A_PAGAR]: _marca, ...extra } = (d.extra ?? {}) as Record<string, unknown>;
    void _marca;
    const nueva: Devolucion = { ...d, extra };
    const devoluciones = (e.devoluciones ?? []).map((x) => (x.id === d.id ? nueva : x));
    const estado = estadoSegunLoCubierto(cuota, cubiertoDeCuota(cuota.id, e.pagos, devoluciones));
    const cuotaNueva: Cuota | undefined = estado !== cuota.estado ? { ...cuota, estado } : undefined;
    const venta = e.ventas.find((v) => v.id === d.ventaId);
    const quien = venta?.contactoNombre ?? "el cliente";
    const { lista, nuevo } = registrar(
      e, "transaccion", venta?.id ?? d.id, quien, "actualizo",
      `Se deshizo «vuelve a pagar» en la devolución de ${Math.round(d.monto).toLocaleString("es-AR")} ${d.moneda} de ${quien}: ${cuota.esReserva ? "la reserva" : `la cuota ${cuota.numero}`} vuelve a quedar cobrada.`,
    );
    guardar({
      ...e, devoluciones, actividad: lista,
      ...(cuotaNueva ? { cuotas: e.cuotas.map((c) => (c.id === cuota.id ? cuotaNueva : c)) } : {}),
    });
    empujar({ tipo: "upsert", tabla: "devoluciones", filas: [nueva] });
    /* Sin la marca: el extra viaja entero (upsert), así la base deja de tenerla. */
    if (cuotaNueva) empujar({ tipo: "update", tabla: "cuotas", ids: [cuota.id], cambios: { estado: cuotaNueva.estado } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  borrarDevolucion(id: ID): boolean {
    const e = snapshot();
    const antes = (e.devoluciones ?? []).find((x) => x.id === id);
    if (!antes) return false;
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no borra devoluciones: las borran Finanzas o el director comercial.");
      return false;
    }
    const venta = antes.ventaId ? e.ventas.find((v) => v.id === antes.ventaId) : undefined;
    const { lista, nuevo } = registrar(
      e, "transaccion", venta?.id ?? id, venta?.contactoNombre ?? "Devolución", "elimino",
      `Se borró la devolución de ${Math.round(antes.monto).toLocaleString("es-AR")} ${antes.moneda}${venta ? ` de la venta de ${venta.contactoNombre}` : ""}: vuelve a contar lo cobrado y lo comisionado.`,
    );
    const devoluciones = (e.devoluciones ?? []).filter((x) => x.id !== id);
    const cuotaNueva = cuotaTrasDevoluciones(e, antes, devoluciones);
    guardar({ ...e, devoluciones, actividad: lista, ...(cuotaNueva ? { cuotas: e.cuotas.map((c) => (c.id === cuotaNueva.id ? cuotaNueva : c)) } : {}) });
    empujar({ tipo: "delete", tabla: "devoluciones", ids: [id] });
    if (cuotaNueva) empujar({ tipo: "update", tabla: "cuotas", ids: [cuotaNueva.id], cambios: { estado: cuotaNueva.estado } });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* ---------- Reembolsos de las pasarelas (lib/reembolsos.ts) ----------
     Lo que Stripe, Hotmart o Whop dicen que devolvieron: si calza con UNA
     devolución cargada a mano se le ata (queda con la referencia de la
     pasarela); si no, entra como propuesta, que no cuenta en Finanzas hasta
     que alguien la confirma. Nunca resta plata solo. Lo hace quien carga
     devoluciones; para el resto no hace nada (los cobros se importan igual). */

  importarReembolsos(crudos: ReembolsoCrudo[]): ResultadoReembolsos | null {
    const e = snapshot();
    if (acceso && !puedeCargarDevolucion(acceso)) return null;
    const r = conciliarReembolsos(e, crudos, ahora());
    if (!r.atadas.length && !r.nuevas.length && !r.actualizadas.length) return r;
    const cambios = new Map([...r.atadas, ...r.actualizadas].map((a) => [a.devolucionId, a.cambios] as const));
    const devoluciones = [
      ...r.nuevas,
      ...(e.devoluciones ?? []).map((d) => (cambios.has(d.id) ? { ...d, ...cambios.get(d.id) } as Devolucion : d)),
    ];
    const partes = [
      r.atadas.length ? `${r.atadas.length === 1 ? "se ató 1" : `se ataron ${r.atadas.length}`} a una devolución ya cargada` : "",
      r.nuevas.length ? `${r.nuevas.length === 1 ? "queda 1 propuesta" : `quedan ${r.nuevas.length} propuestas`} para confirmar` : "",
      r.actualizadas.length ? `${r.actualizadas.length === 1 ? "cambió 1 disputa" : `cambiaron ${r.actualizadas.length} disputas`} de estado` : "",
    ].filter(Boolean).join(" y ");
    const { lista, nuevo } = registrar(
      e, "transaccion", "reembolsos", "Reembolsos de las pasarelas", "creo",
      `Las pasarelas informaron ${crudos.length === 1 ? "1 reembolso" : `${crudos.length} reembolsos`}: ${partes}.`,
    );
    guardar({ ...e, devoluciones, actividad: lista });
    if (r.nuevas.length) empujar({ tipo: "upsert", tabla: "devoluciones", filas: r.nuevas, soloNuevas: "id" });
    for (const a of [...r.atadas, ...r.actualizadas]) empujarUpdate("devoluciones", [a.devolucionId], a.cambios as Record<string, unknown>);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return r;
  },

  /* Atar propuestas de la pasarela a las devoluciones cargadas a mano a las
     que corresponden: la cargada toma la referencia de la pasarela y la
     propuesta se va. Devuelve cuántas se ataron. */
  atarReembolsos(pares: { propuestaId: ID; devolucionId: ID }[]): number {
    const e = snapshot();
    if (acceso && !puedeCargarDevolucion(acceso)) {
      negada("devoluciones", "Tu tipo de cuenta no decide sobre las devoluciones: las atan Finanzas o el director comercial.");
      return 0;
    }
    let devoluciones = e.devoluciones ?? [];
    const quitar: ID[] = [];
    const cambios: { id: ID; cambios: Partial<Devolucion> }[] = [];
    for (const par of pares) {
      const r = atarPropuesta({ devoluciones }, par.propuestaId, par.devolucionId, ahora());
      if (!r) continue;
      devoluciones = devoluciones.filter((d) => d.id !== r.quitarPropuesta)
        .map((d) => (d.id === r.devolucionId ? { ...d, ...r.cambios } as Devolucion : d));
      quitar.push(r.quitarPropuesta);
      cambios.push({ id: r.devolucionId, cambios: r.cambios });
    }
    if (cambios.length === 0) return 0;
    const { lista, nuevo } = registrar(
      e, "transaccion", "reembolsos", "Reembolsos de las pasarelas", "actualizo",
      `${cambios.length === 1 ? "Se ató 1 reembolso" : `Se ataron ${cambios.length} reembolsos`} de la pasarela a una devolución ya cargada.`,
    );
    guardar({ ...e, devoluciones, actividad: lista });
    for (const c of cambios) empujarUpdate("devoluciones", [c.id], c.cambios as Record<string, unknown>);
    empujar({ tipo: "delete", tabla: "devoluciones", ids: quitar });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return cambios.length;
  },

  /* ---------- Importar la hoja Ventas de la planilla de Angelo ----------
     Lo que armó importarPlanilla (lib/angelo.ts) entra de una: lo que ya
     estaba con el mismo id se reemplaza, lo nuevo se suma. Por eso se puede
     reimportar la planilla las veces que haga falta sin duplicar nada. */
  importarPlanilla(r: ResultadoImport): void {
    const e = snapshot();
    /* Cómo queda todo y qué hay que sacar: lib/angelo.ts (estadoDespuesDeImportar), la misma cuenta que prueban las pruebas. */
    const x = estadoDespuesDeImportar(e, r);

    const ajustes = r.proyectos.length
      ? { ...e.ajustes, proyectos: [...(e.ajustes.proyectos ?? []), ...r.proyectos] }
      : e.ajustes;
    const sacan = (r.resumen.sacaVentas || r.resumen.sacaCobros
      ? ` Se sacaron ${r.resumen.sacaVentas} ventas y ${r.resumen.sacaCobros} cobros que la planilla ya no trae.` : "")
      + (r.resumen.ventasFusionadas ? ` ${r.resumen.ventasFusionadas} ventas cargadas a mano en la app eran las de la planilla y se fusionaron.` : "");
    const { lista, nuevo } = registrar(
      e, "transaccion", "planilla-angelo", "Planilla de Angelo", "importo",
      `Se importó la hoja Ventas: ${r.resumen.ventas} ventas y ${r.resumen.cobros} cobros de ${r.resumen.personas} personas (${r.resumen.filas} filas).${sacan}`,
    );

    guardar({ ...e, ...x.estado, ajustes, actividad: lista });

    /* En orden: primero lo que los demás nombran. */
    if (r.equipo.length) empujar({ tipo: "upsert", tabla: "equipo", filas: r.equipo });
    if (r.productos.length) empujar({ tipo: "upsert", tabla: "productos", filas: r.productos });
    if (r.procesadores.length) empujar({ tipo: "upsert", tabla: "procesadores", filas: r.procesadores });
    if (r.embudos.length) empujar({ tipo: "upsert", tabla: "embudos", filas: r.embudos });
    if (r.proyectos.length) empujar({ tipo: "upsert", tabla: "ajustes", filas: [cambiosDeAjustes({ proyectos: ajustes.proyectos ?? [] })] });
    empujarEnLotes("contactos", r.contactos);
    empujarEnLotes("leads", r.leads);
    empujarEnLotes("ventas", r.ventas);
    empujarEnLotes("cuotas", r.cuotas);
    empujarEnLotes("pagos", r.pagos);
    /* Los cobros de la pasarela pasan a apuntar al cobro de la planilla ANTES de sacar el viejo. */
    if (x.movimientosFusionados.length) empujarEnLotes("movimientos", x.movimientosFusionados);
    /* Las ventas cargadas a mano que la planilla ya trae: el alumno y los pagos de la pasarela pasan a la venta de la planilla
       (o, sin cobro gemelo, el pago vuelve a «sin conciliar») ANTES de sacar la de la app. */
    if (x.alumnosReapuntados.length) empujarEnLotes("alumnos", x.alumnosReapuntados);
    if (x.movimientosAjustados.length) empujarMovimientos(new Map(x.movimientosAjustados.map((m) => [m.id, m])));
    /* Sacar lo que sobra, en orden: primero los cobros, después las cuotas y al final las ventas. */
    if (x.quitaPagos.length) empujar({ tipo: "delete", tabla: "pagos", ids: x.quitaPagos });
    if (x.quitaCuotas.length) empujar({ tipo: "delete", tabla: "cuotas", ids: x.quitaCuotas });
    if (x.quitaVentas.length) empujar({ tipo: "delete", tabla: "ventas", ids: x.quitaVentas });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* ---------- Un cobro ya cargado: lo que se corrige desde Finanzas ----------
     La comisión del procesador de un cobro que no se concilió (la
     Financiera, Trust, una transferencia): se pone a mano y queda marcada,
     así no la pisa la tasa de la cuenta. La de un cobro conciliado no se
     toca: es la real de la pasarela. También los datos de quien pagó. El
     chequeo del cobro ya no es un tilde acá: lo hacen el director y finanzas
     desde su ventana (chequearPago). */
  editarPago(id: ID, cambios: {
    feeMonto?: number; pagador?: string; cuit?: string; tipoCambio?: number; cvu?: string;
  }): boolean {
    const e = snapshot();
    const pago = e.pagos.find((p) => p.id === id);
    if (!pago) return false;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const actualizado: Pago = { ...pago };
    const partes: string[] = [];

    if (cambios.feeMonto !== undefined && !pago.movimientoId) {
      const fee = Math.max(0, r2(cambios.feeMonto));
      if (fee !== pago.feeMonto || !pago.feeManual) {
        actualizado.feeMonto = fee;
        actualizado.feeRate = pago.monto > 0 ? Math.round((fee / pago.monto) * 10000) / 10000 : 0;
        actualizado.feeManual = true;
        partes.push(`la comisión del procesador quedó en ${fee}`);
      }
    }
    if (cambios.pagador !== undefined && cambios.pagador.trim() !== (pago.pagador ?? "")) {
      actualizado.pagador = cambios.pagador.trim();
      partes.push("se cambió quién transfirió");
    }
    if (cambios.cuit !== undefined && cambios.cuit.trim() !== (pago.cuit ?? "")) {
      actualizado.cuit = cambios.cuit.trim();
      partes.push("se cambió el CUIT");
    }
    if (cambios.cvu !== undefined && cambios.cvu.replace(/[\s.-]/g, "") !== (pago.cvu ?? "")) {
      actualizado.cvu = cambios.cvu.replace(/[\s.-]/g, "");
      partes.push("se cambió el CBU/CVU");
    }
    if (cambios.tipoCambio !== undefined && cambios.tipoCambio !== pago.tipoCambio) {
      const tc = cambios.tipoCambio > 0 ? cambios.tipoCambio : undefined;
      actualizado.tipoCambio = tc;
      actualizado.montoArs = tc ? r2(pago.monto * tc) : undefined;
      partes.push(tc ? `el tipo de cambio quedó en ${tc}` : "se sacó el tipo de cambio");
    }
    if (partes.length === 0) return false;

    const cuota = e.cuotas.find((c) => c.id === pago.cuotaId);
    const venta = cuota ? e.ventas.find((v) => v.id === cuota.ventaId) : undefined;
    const { lista, nuevo } = registrar(
      e, "transaccion", venta?.id ?? pago.id, venta?.contactoNombre ?? "Cobro", "actualizo",
      `Cobro del ${pago.fecha.slice(0, 10)}${venta ? ` de ${venta.contactoNombre}` : ""}: ${partes.join(", ")}.`,
    );
    guardar({ ...e, pagos: e.pagos.map((p) => (p.id === id ? actualizado : p)), actividad: lista });
    empujar({ tipo: "upsert", tabla: "pagos", filas: [actualizado] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* ---------- El control cruzado de un cobro (lib/control-cobros.ts) ----------
     El director o finanzas miran el comprobante y dicen «chequeado» o lo
     rechazan con el motivo; o quitan lo que habían dicho. Cada casillero es
     de uno: el de finanzas lo llena quien edita Finanzas; el del director,
     quien edita las ventas de todos. No cambia ningún número del cobro.

     Va a la base como un UPDATE de las columnas de ese casillero y nada más: la
     base sella quién y cuándo con la sesión (supabase/control-cruzado.sql), y
     un cobro entero de esta pantalla, que puede ser más viejo, no pisa lo que
     otro acaba de chequear. */
  chequearPago(id: ID, datos: { casillero: CasilleroChequeo; veredicto: VeredictoChequeo | null; nota?: string }): boolean {
    const e = snapshot();
    const pago = e.pagos.find((p) => p.id === id);
    if (!pago) return false;
    if (acceso && !puedeUsarCasillero(acceso, datos.casillero)) return false;
    /* Rechazar sin decir por qué no le sirve a quien tiene que arreglarlo. */
    if (datos.veredicto === "rechazado" && !datos.nota?.trim()) return false;
    const quien = { por: quienSoy(e), en: ahora(), nota: datos.nota };
    const actualizado = conChequeo(pago, datos.casillero, datos.veredicto, quien);

    const cuota = e.cuotas.find((c) => c.id === pago.cuotaId);
    const venta = cuota ? e.ventas.find((v) => v.id === cuota.ventaId) : undefined;
    const rol = ROL_DE_CASILLERO[datos.casillero].por;
    const yo = nombreDeQuien(e, quien.por);
    const de = venta ? ` de ${venta.contactoNombre}` : "";
    const que = datos.veredicto === "chequeado" ? `lo chequeó ${rol}`
      : datos.veredicto === "rechazado" ? `lo rechazó ${rol}: «${datos.nota?.trim()}»`
        : `se sacó lo que había dicho ${rol}`;
    const { nuevo } = registrar(
      e, "transaccion", venta?.id ?? pago.id, venta?.contactoNombre ?? "Cobro", "actualizo",
      `Cobro del ${pago.fecha.slice(0, 10)}${de}: ${que} (${yo}).`,
    );
    const act = { ...nuevo, actor: yo };
    guardar({ ...e, pagos: e.pagos.map((p) => (p.id === id ? actualizado : p)), actividad: [act, ...e.actividad].slice(0, 400) });
    empujarUpdate("pagos", [id], cambiosDeChequeo(datos.casillero, datos.veredicto, quien));
    empujar({ tipo: "upsert", tabla: "actividad", filas: [act] });
    return true;
  },

  /* Lo que pagó la persona en su moneda en un cobro de dLocal ya cargado
     (Aldana, 13/11: sin eso no lo puede pasar a la Financiera). Se escribe
     mirando el comprobante; el tipo de cambio sale de los dos montos. No toca
     el monto en dólares, la fecha ni el comprobante: lo chequeado sigue
     chequeado. Va a la base como un UPDATE de esas columnas nada más
     (supabase/dlocal-moneda-local.sql deja completarlo aunque Finanzas ya lo
     haya chequeado). */
  completarMonedaLocal(id: ID, datos: { moneda: string; montoLocal: number }): boolean {
    const e = snapshot();
    const pago = e.pagos.find((p) => p.id === id);
    if (!pago) return false;
    if (acceso && !puedeCompletarMonedaLocal(pago, acceso)) {
      negada("pagos", "Lo que pagó en su moneda ya estaba y Finanzas lo chequeó: lo cambia Finanzas.");
      return false;
    }
    const campos = camposDeMonedaLocal(datos.moneda, datos.montoLocal, pago.monto);
    if (!campos) return false;
    const actualizado: Pago = { ...pago, ...campos, ...(campos.montoArs ? {} : { montoArs: undefined }) };
    const cuota = e.cuotas.find((c) => c.id === pago.cuotaId);
    const venta = cuota ? e.ventas.find((v) => v.id === cuota.ventaId) : undefined;
    const yo = nombreDeQuien(e, quienSoy(e));
    const habia = enSuMoneda(pago);
    const { nuevo } = registrar(
      e, "transaccion", venta?.id ?? pago.id, venta?.contactoNombre ?? "Cobro", "actualizo",
      `Cobro de dLocal del ${pago.fecha.slice(0, 10)}${venta ? ` de ${venta.contactoNombre}` : ""}: ${habia ? "se corrigió" : "se completó"} lo que pagó en su moneda, `
      + `${campos.monedaLocal} ${campos.montoLocal.toLocaleString("es-AR", { maximumFractionDigits: 2 })} (cambio ${campos.tipoCambio.toLocaleString("es-AR", { maximumFractionDigits: 4 })}) (${yo}).`,
    );
    const act = { ...nuevo, actor: yo };
    guardar({ ...e, pagos: e.pagos.map((p) => (p.id === id ? actualizado : p)), actividad: [act, ...e.actividad].slice(0, 400) });
    empujarUpdate("pagos", [id], {
      monedaLocal: campos.monedaLocal, montoLocal: campos.montoLocal, tipoCambio: campos.tipoCambio, montoArs: campos.montoArs ?? null,
    });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [act] });
    return true;
  },

  /* Subir o cambiar el comprobante de un cobro ya cargado (hasta acá sólo se
     subía al cargarlo): el closer arregla uno rechazado, la asistente adjunta
     el que le llegó por otro lado. Si ya había otro archivo y se cambia, lo
     que se chequeó contra el de antes vuelve a pendiente. El archivo de antes
     queda guardado: es lo que se miró cuando se chequeó o se rechazó. */
  cambiarComprobante(id: ID, comprobante: Comprobante): boolean {
    const e = snapshot();
    const pago = e.pagos.find((p) => p.id === id);
    if (!pago) return false;
    if (acceso && !puedeCambiarComprobante(acceso)) return false;
    const { pago: actualizado, cambios, reinicia } = conComprobanteNuevo(pago, comprobante);
    const cuota = e.cuotas.find((c) => c.id === pago.cuotaId);
    const venta = cuota ? e.ventas.find((v) => v.id === cuota.ventaId) : undefined;
    const yo = nombreDeQuien(e, quienSoy(e));
    const { nuevo } = registrar(
      e, "transaccion", venta?.id ?? pago.id, venta?.contactoNombre ?? "Cobro", "actualizo",
      `Cobro del ${pago.fecha.slice(0, 10)}${venta ? ` de ${venta.contactoNombre}` : ""}: ${pago.comprobante ? "se cambió" : "se subió"} el comprobante (${comprobante.nombre})`
      + `${reinicia ? "; los chequeos vuelven a quedar pendientes" : ""} (${yo}).`,
    );
    const act = { ...nuevo, actor: yo };
    guardar({ ...e, pagos: e.pagos.map((p) => (p.id === id ? actualizado : p)), actividad: [act, ...e.actividad].slice(0, 400) });
    empujarUpdate("pagos", [id], cambios);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [act] });
    return true;
  },

  /* ---------- Qué webinar trajo cada venta (lib/atar-webinars.ts) ----------
     Crea los webinars viejos que nombran los proyectos WEB- de la planilla y
     ata cada venta sin webinar al suyo. A la base va sólo el webinarId de
     cada venta (un UPDATE), así no pisa nada que se haya editado en otro lado. */
  atarVentasAWebinars(opciones: { crearWebinars?: boolean; automatico?: boolean } = {}): { webinars: number; ventas: number } {
    const e0 = snapshot();
    const cuando = ahora();
    /* Solas (automatico) sólo atan: crear un webinar de la planilla lo decide una persona con el botón. */
    const nuevos = opciones.crearWebinars === false ? [] : webinarsQueFaltan(e0).map((w) => webinarNuevoDeProyecto(w, nuevoId("web"), cuando));
    const e = nuevos.length ? { ...e0, webinars: [...e0.webinars, ...nuevos] } : e0;
    const atar = ventasParaAtar(e);
    if (nuevos.length === 0 && atar.length === 0) return { webinars: 0, ventas: 0 };
    const porVenta = new Map(atar.map((a) => [a.venta.id, a.webinarId] as const));
    const { lista, nuevo } = registrar(
      e, "webinar", "atar-webinars", "Ventas de cada webinar", "actualizo",
      `${opciones.automatico ? "Solas, " : ""}se ataron ${atar.length} ventas a su webinar (${atar.filter((a) => a.motivo === "proyecto").length} por el proyecto, `
      + `${atar.filter((a) => a.motivo === "utm").length} por los UTMs y ${atar.filter((a) => a.motivo === "fecha").length} por la fecha)`
      + (nuevos.length ? ` y se ${nuevos.length === 1 ? "creó un webinar" : `crearon ${nuevos.length} webinars`} de la planilla.` : "."),
    );
    guardar({
      ...e, actividad: lista,
      ventas: e.ventas.map((v) => (porVenta.has(v.id) ? { ...v, webinarId: porVenta.get(v.id) } : v)),
    });
    if (nuevos.length) empujarEnLotes("webinars", nuevos);
    const porWebinar = new Map<ID, ID[]>();
    for (const a of atar) porWebinar.set(a.webinarId, [...(porWebinar.get(a.webinarId) ?? []), a.venta.id]);
    for (const [webinarId, ids] of porWebinar) empujarUpdate("ventas", ids, { webinarId });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return { webinars: nuevos.length, ventas: atar.length };
  },

  /* ---------- La tasa de una cuenta, en los cobros que ya la usaban ----------
     Al cambiar la comisión de una cuenta recaudadora, quien la cambia elige
     si los cobros ya cargados con la tasa de la cuenta pasan a la nueva.
     Los conciliados y los corregidos a mano no se tocan (cobrosConOtraTasa). */
  aplicarTasaDeCuenta(procesadorId: ID): number {
    const e = snapshot();
    const proc = e.procesadores.find((p) => p.id === procesadorId);
    if (!proc) return 0;
    const cambiados = cobrosConOtraTasa(e, proc.id, proc.feeRate).map((p) => conTasa(p, proc.feeRate));
    if (cambiados.length === 0) return 0;
    const porId = new Map(cambiados.map((p) => [p.id, p] as const));
    const pct = `${(proc.feeRate * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}%`;
    const { lista, nuevo } = registrar(
      e, "transaccion", proc.id, proc.nombre, "actualizo",
      `La comisión de ${proc.nombre} quedó en ${pct}: se recalcularon ${cambiados.length === 1 ? "un cobro" : `${cambiados.length} cobros`} que usaban la tasa de la cuenta.`,
    );
    guardar({ ...e, pagos: e.pagos.map((p) => porId.get(p.id) ?? p), actividad: lista });
    empujarEnLotes("pagos", cambiados);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return cambiados.length;
  },

  /* ---------- Conciliación ----------
     Conciliar toca tres tablas a la vez: nace el pago, la cuota puede
     quedar saldada y el movimiento deja de estar suelto. Va todo en un
     solo guardar para que la pantalla no muestre estados intermedios
     ni queden mitades si algo falla. */

  conciliar(movimientoId: ID, imputaciones: { cuotaId: ID; monto: number }[]): boolean {
    const e = snapshot();
    const mov = e.movimientos.find((m) => m.id === movimientoId);
    if (!mov || mov.estado !== "pendiente" || imputaciones.length === 0) return false;

    let nuevosPagos: Pago[] = [];
    for (const imp of imputaciones) {
      if (imp.monto <= 0.001) continue;
      if (!e.cuotas.some((c) => c.id === imp.cuotaId)) continue;
      nuevosPagos.push({ ...pagoDesdeMovimiento(mov, imp.cuotaId, imp.monto, tasaEstimada(e, mov)), id: nuevoId("pag") } as Pago);
    }
    if (nuevosPagos.length === 0) return false;
    {
      /* Un movimiento puede repartirse entre cuotas de ventas distintas: la
         característica se calcula venta por venta. */
      const porVenta = new Map<ID, Pago[]>();
      for (const p of nuevosPagos) {
        const v = e.cuotas.find((c) => c.id === p.cuotaId)?.ventaId ?? "";
        porVenta.set(v, [...(porVenta.get(v) ?? []), p]);
      }
      nuevosPagos = cargadosAhora(e, [...porVenta.entries()].flatMap(([v, ps]) => {
        const cuotasVenta = e.cuotas.filter((c) => c.ventaId === v);
        const ids = new Set(cuotasVenta.map((c) => c.id));
        return conDatosDePlanilla(ps, cuotasVenta, e.pagos.filter((p) => ids.has(p.cuotaId)), false);
      }));
    }

    const pagos = [...nuevosPagos, ...e.pagos];

    /* Una cuota se marca pagada cuando la suma de sus pagos la cubre. */
    const tocadas = new Set(nuevosPagos.map((p) => p.cuotaId));
    const cuotasCambiadas: Cuota[] = [];
    const cuotas = e.cuotas.map((c) => {
      if (!tocadas.has(c.id) || c.estado !== "pendiente") return c;
      const cubierto = cubiertoDeCuota(c.id, pagos, e.devoluciones);
      if (cubierto < c.monto - 0.01) return c;
      const actualizada: Cuota = { ...c, estado: "pagada" };
      cuotasCambiadas.push(actualizada);
      return actualizada;
    });

    /* El movimiento puede repartirse entre varias cuotas: sigue pendiente
       mientras quede plata sin imputar. */
    const imputado = pagos.filter((p) => p.movimientoId === mov.id).reduce((a, p) => a + p.monto, 0);
    const saldado = imputado >= mov.monto - 0.01;
    const unaSola = nuevosPagos.length === 1 && saldado;
    const venta = e.cuotas.find((c) => c.id === nuevosPagos[0].cuotaId)?.ventaId;

    const actualizado: Movimiento = {
      ...mov,
      estado: saldado ? "conciliado" : "pendiente",
      pagoId: unaSola ? nuevosPagos[0].id : mov.pagoId,
      cuotaId: unaSola ? nuevosPagos[0].cuotaId : mov.cuotaId,
      ventaId: unaSola ? venta : mov.ventaId,
      conciliadoEn: saldado ? ahora() : mov.conciliadoEn,
      conciliadoPor: saldado ? nombreDeQuien(e, quienSoy(e)) : mov.conciliadoPor,
    };
    const movimientos = e.movimientos.map((m) => (m.id === mov.id ? actualizado : m));

    const nombre = e.ventas.find((v) => v.id === venta)?.contactoNombre ?? mov.clienteNombre ?? "cobro";
    const { lista, nuevo } = registrar(
      e, "transaccion", mov.id, `Cobro de ${nombre}`, "actualizo",
      `Se concilió ${mov.referencia} con ${nuevosPagos.length === 1 ? "una cuota" : `${nuevosPagos.length} cuotas`} de ${nombre}.`,
    );

    guardar({ ...e, pagos, cuotas, movimientos, actividad: lista });
    empujar({ tipo: "upsert", tabla: "pagos", filas: nuevosPagos });
    if (cuotasCambiadas.length) empujar({ tipo: "upsert", tabla: "cuotas", filas: cuotasCambiadas });
    empujarMovimientos(new Map([[actualizado.id, actualizado]]));
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* El mismo depósito del banco puede estar a la vez como un pase entre cuentas (lo propone la sincronización cuando la otra parte parece una
     pasarela: «Bridge Arx», «Binance») y como un cobro en Conciliación. Al conciliarlo con una cuota, alguien dijo que es un cliente pagando:
     el pase deja de contar. Si no, la plata se cuenta dos veces (Mercury de más y Hotmart de menos en el arqueo: Aldana, 13/10). */
  soltarPaseDeCobro(mov: Pick<Movimiento, "proveedor" | "referencia">): boolean {
    /* Quien concilia sin ser de Finanzas (un closer que carga la venta de un cobro) no edita los movimientos entre cuentas: queda a la vista
       en la Caja («Ya es un cobro») para que Finanzas lo saque. */
    if (!puedo("traspasos")) return false;
    const t = paseDelCobro(snapshot().traspasos, mov);
    if (!t || t.origen === "manual") return false;
    acciones.marcarTraspaso(t.id, "ignorado");
    return true;
  },

  /* Atar un cobro de pasarela al pago que ya estaba cargado (de la planilla
     o a mano): no nace otro pago ni se mueve el cash collected. El pago toma
     la comisión real de la pasarela y queda chequeado. Ver pagosYaCargados. */
  vincularConPagos(pares: { movimientoId: ID; pagoId: ID }[]): number {
    const e = snapshot();
    const movPorId = new Map(e.movimientos.map((m) => [m.id, m] as const));
    const pagoPorId = new Map(e.pagos.map((p) => [p.id, p] as const));
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const pagosCambiados = new Map<ID, Pago>();
    const movsCambiados = new Map<ID, Movimiento>();
    const usado = new Set(e.pagos.map((p) => p.movimientoId).filter(Boolean) as ID[]);
    const cuando = ahora();
    for (const { movimientoId, pagoId } of pares) {
      const mov = movPorId.get(movimientoId);
      const pago = pagoPorId.get(pagoId);
      if (!mov || mov.estado !== "pendiente" || !pago || pago.movimientoId || pagosCambiados.has(pago.id)) continue;
      /* Un cobro que ya está atado a otro pago (lo cargó un closer con la venta) no se ata a un segundo: se contaría dos veces. */
      if (usado.has(mov.id)) continue;
      /* Con la comisión real el pago toma la suya. Si la pasarela todavía
         no la mandó (Whop no la traía, Stripe tarda), conserva la que tenía:
         ponerle 0 inflaba el cash post pasarelas y las comisiones. */
      /* Pagado en otra moneda (Hotmart en pesos colombianos): la comisión real es el pago menos lo que llegó en dólares. */
      const otraMoneda = feeConBrutoEnOtraMoneda(pago, mov);
      const real = otraMoneda !== null || !feeDesconocido(mov);
      const envio = comisionDelEnvio(pago, mov);
      const fee = envio ?? otraMoneda ?? (!real ? pago.feeMonto : mov.monto > 0 ? r2(mov.fee * (pago.monto / mov.monto)) : 0);
      /* El día de un pago atado a una pasarela es el día en que la pasarela cobró, no un vencimiento ni el día en que se cargó (Aldana, 25/10: el pago
         de US$ 500 de Simon Perez, cobrado el 24/10, estaba con fecha del 27/10 y quedaba fuera del período). La base hace lo mismo
         (supabase/pago-con-datos-del-cobro.sql). Mercury no: ahí el día lo decide quien ata el depósito. */
      const fechaDelCobro = COBRAN_COMISION.has(mov.proveedor) && Number.isFinite(Date.parse(mov.fecha)) ? new Date(mov.fecha).toISOString() : pago.fecha;
      pagosCambiados.set(pago.id, {
        ...pago, movimientoId: mov.id, feeMonto: fee, fecha: fechaDelCobro,
        feeRate: !real && envio === null ? pago.feeRate : pago.monto > 0 ? Math.round((fee / pago.monto) * 10000) / 10000 : 0,
        feeManual: envio !== null, chequeado: true, referencia: pago.referencia || mov.referencia,
      });
      movsCambiados.set(mov.id, {
        ...mov, estado: "conciliado", vinculado: true, pagoId: pago.id, cuotaId: pago.cuotaId,
        ventaId: e.cuotas.find((c) => c.id === pago.cuotaId)?.ventaId,
        conciliadoEn: cuando, conciliadoPor: nombreDeQuien(e, quienSoy(e)),
      });
    }
    if (pagosCambiados.size === 0) return 0;
    const { lista, nuevo } = registrar(
      e, "transaccion", "vincular-cobros", "Conciliación", "actualizo",
      pagosCambiados.size === 1
        ? "Se ató un cobro de pasarela al pago que ya estaba cargado: tiene la comisión real y no se suma plata."
        : `Se ataron ${pagosCambiados.size} cobros de pasarela a los pagos que ya estaban cargados: tienen la comisión real y no se suma plata.`,
    );
    guardar({
      ...e, actividad: lista,
      pagos: e.pagos.map((p) => pagosCambiados.get(p.id) ?? p),
      movimientos: e.movimientos.map((m) => movsCambiados.get(m.id) ?? m),
    });
    empujarEnLotes("pagos", [...pagosCambiados.values()]);
    empujarEnLotes("movimientos", [...movsCambiados.values()]);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    for (const m of movsCambiados.values()) acciones.soltarPaseDeCobro(m);
    return pagosCambiados.size;
  },

  /* «Anotar lo que se quedó el envío»: un cobro ya atado por más de lo que entró a la cuenta (lib/movimientos-del-banco.ts, «otro-monto»). El cobro y la cuota
     no cambian: la diferencia queda como comisión y la cuenta espera lo que de verdad llegó. */
  anotarComisionDelEnvio(pagoId: ID): boolean {
    const e = snapshot();
    const pago = e.pagos.find((p) => p.id === pagoId);
    const mov = pago?.movimientoId ? e.movimientos.find((m) => m.id === pago.movimientoId) : undefined;
    const fee = pago && mov ? comisionDelEnvio(pago, mov) : null;
    if (!pago || fee === null || fee === pago.feeMonto) return false;
    const actualizado: Pago = { ...pago, feeMonto: fee, feeRate: Math.round((fee / pago.monto) * 10000) / 10000, feeManual: true };
    const ventaId = e.cuotas.find((c) => c.id === pago.cuotaId)?.ventaId;
    const venta = e.ventas.find((v) => v.id === ventaId);
    const { lista, nuevo } = registrar(
      e, "transaccion", ventaId ?? pago.id, venta?.contactoNombre ?? "Cobro", "actualizo",
      `Del cobro de ${pago.monto} entraron ${mov!.monto}: los ${fee} que se quedó el envío quedaron como comisión.`,
    );
    guardar({ ...e, pagos: e.pagos.map((p) => (p.id === pago.id ? actualizado : p)), actividad: lista });
    empujar({ tipo: "upsert", tabla: "pagos", filas: [actualizado] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* Deshacer: se borran los pagos que nacieron del movimiento y las cuotas
     vuelven a estar pendientes. Sin esto, un error de conciliación sólo se
     arregla a mano y en tres pantallas distintas. Si el cobro se había
     atado a un pago que ya estaba cargado, se desata: el pago queda (vuelve
     a la tasa de su cuenta) y el cobro vuelve a la bandeja. */
  desconciliar(movimientoId: ID): boolean {
    const e = snapshot();
    const mov = e.movimientos.find((m) => m.id === movimientoId);
    if (!mov) return false;
    if (mov.vinculado) {
      const tasa = (id?: ID) => e.procesadores.find((p) => p.id === id)?.feeRate ?? 0;
      const desatados = e.pagos.filter((p) => p.movimientoId === mov.id).map((p) => ({
        ...p, movimientoId: undefined, feeRate: tasa(p.procesadorId), feeMonto: Math.round(p.monto * tasa(p.procesadorId) * 100) / 100,
      }));
      const actualizado: Movimiento = {
        ...mov, estado: "pendiente", vinculado: false,
        pagoId: undefined, cuotaId: undefined, ventaId: undefined, conciliadoEn: undefined, conciliadoPor: undefined,
      };
      const porId = new Map(desatados.map((p) => [p.id, p] as const));
      const { lista, nuevo } = registrar(
        e, "transaccion", mov.id, `Cobro ${mov.referencia}`, "actualizo",
        `Se desató ${mov.referencia} del pago que ya estaba cargado: el pago queda y el cobro vuelve a la bandeja.`,
      );
      guardar({
        ...e, actividad: lista,
        pagos: e.pagos.map((p) => porId.get(p.id) ?? p),
        movimientos: e.movimientos.map((m) => (m.id === mov.id ? actualizado : m)),
      });
      /* undefined no viaja: movimientoId tiene que ir como null para que la base lo borre. */
      for (const p of desatados) empujarUpdate("pagos", [p.id], { movimientoId: null, feeRate: p.feeRate, feeMonto: p.feeMonto });
      empujarUpdate("movimientos", [mov.id], { estado: "pendiente", vinculado: false, pagoId: null, cuotaId: null, ventaId: null, conciliadoEn: null, conciliadoPor: null });
      empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
      return true;
    }

    const suyos = e.pagos.filter((p) => p.movimientoId === mov.id);
    const ids = suyos.map((p) => p.id);
    const pagos = e.pagos.filter((p) => !ids.includes(p.id));

    const tocadas = new Set(suyos.map((p) => p.cuotaId));
    const cuotasCambiadas: Cuota[] = [];
    const cuotas = e.cuotas.map((c) => {
      if (!tocadas.has(c.id) || c.estado !== "pagada") return c;
      const cubierto = cubiertoDeCuota(c.id, pagos, e.devoluciones);
      if (cubierto >= c.monto - 0.01) return c;
      const actualizada: Cuota = { ...c, estado: "pendiente" };
      cuotasCambiadas.push(actualizada);
      return actualizada;
    });

    const actualizado: Movimiento = {
      ...mov, estado: "pendiente",
      pagoId: undefined, cuotaId: undefined, ventaId: undefined,
      conciliadoEn: undefined, conciliadoPor: undefined,
    };
    const movimientos = e.movimientos.map((m) => (m.id === mov.id ? actualizado : m));

    const { lista, nuevo } = registrar(
      e, "transaccion", mov.id, `Cobro ${mov.referencia}`, "actualizo",
      `Se deshizo la conciliación de ${mov.referencia}.`,
    );

    guardar({ ...e, pagos, cuotas, movimientos, actividad: lista });
    if (ids.length) empujar({ tipo: "delete", tabla: "pagos", ids });
    if (cuotasCambiadas.length) empujar({ tipo: "upsert", tabla: "cuotas", filas: cuotasCambiadas });
    empujarMovimientos(new Map([[actualizado.id, actualizado]]));
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* Dejar un cobro «Sin venta» (estado «ignorado») o volverlo a la bandeja. Ningún cobro se deja de lado sin decir por qué: sin motivo no hace nada. */
  marcarMovimiento(movimientoId: ID, estado: Movimiento["estado"], motivo?: string): boolean {
    const e = snapshot();
    const mov = e.movimientos.find((m) => m.id === movimientoId);
    if (!mov) return false;
    /* Sólo va y viene entre la bandeja y «sin venta»: un cobro conciliado tiene su pago, y se suelta desde su venta. */
    if (mov.estado === "conciliado" || estado === "conciliado") return false;
    /* Un cobro que es la llegada de un movimiento entre cuentas cargado a mano no vuelve solo a la bandeja: se deshace el movimiento. */
    const suPase = estado === "pendiente" ? paseDelCobro(e.traspasos, mov) : undefined;
    if (suPase?.origen === "manual") return false;
    /* El que vio la cuenta y alguien confirmó vuelve a «por confirmar» junto con el cobro (un depósito, una sola decisión: lib/traspasos.ts).
       Quien no edita los movimientos entre cuentas no puede deshacer esa decisión desde acá. */
    const aPorConfirmar = suPase?.estado === "confirmado" ? suPase : undefined;
    if (aPorConfirmar && !puedo("traspasos")) return false;
    const porQue = (motivo ?? "").trim();
    if (estado === "ignorado" && !porQue) return false;
    const actualizado: Movimiento = { ...mov, estado, motivo: estado === "ignorado" ? porQue : undefined };
    const quien = mov.clienteNombre || mov.referencia;
    const { lista, nuevo } = registrar(
      e, "transaccion", mov.id, quien, "actualizo",
      estado === "ignorado" ? `Se dejó sin venta el cobro de ${quien} (${mov.referencia}). Motivo: ${porQue}` : `El cobro de ${quien} (${mov.referencia}) volvió a pendientes.`,
    );
    guardar({ ...e, movimientos: e.movimientos.map((m) => (m.id === mov.id ? actualizado : m)), actividad: lista });
    if (estado === "ignorado") empujar({ tipo: "upsert", tabla: "movimientos", filas: [actualizado] });
    /* El motivo tiene que viajar como null para que la base lo borre (undefined no viaja). */
    else empujarUpdate("movimientos", [mov.id], { estado, motivo: null });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    if (aPorConfirmar) acciones.marcarTraspaso(aPorConfirmar.id, "propuesto");
    return true;
  },

  /* «Es un movimiento entre cuentas»: el cobro no es una venta, es plata que pasó de una cuenta propia (o de un cambio con
     alguien) a la cuenta donde entró. Se guarda el pase —con el cobro como su llegada— y el cobro queda sin venta diciendo por qué.
     Un cobro conciliado tiene su pago y no se toca. Si la cuenta ya había visto ese depósito como un pase (la sincronización lo propone
     cuando la otra parte es una cuenta propia), NO se carga otro ni se rechaza: se confirma ése con lo que dijo la persona (Aldana, 25/11:
     el botón no hacía nada porque «ya había un pase»). Por qué no se puede, cuando no se puede: `porQueNoEsMovimiento` (lib/traspasos.ts). */
  asignarCobroComoMovimiento(movimientoId: ID, traspaso: Traspaso, gasto: Gasto | null = null): boolean {
    const e = snapshot();
    const mov = e.movimientos.find((m) => m.id === movimientoId);
    if (!mov || porQueNoEsMovimiento(e.traspasos, mov, traspaso)) return false;
    const ya = paseDelDeposito(e.traspasos, mov);
    const t = paseDesdeCobro(ya, traspaso);
    /* El gasto del costo lleva el id de su pase: si el pase es el que ya había, el gasto es el de ése. */
    const g: Gasto | null = gasto && gasto.id !== `gas_${t.id}`.slice(0, 120)
      ? { ...gasto, id: `gas_${t.id}`.slice(0, 120), extra: { ...gasto.extra, traspasoId: t.id } } : gasto;
    /* Guardar el pase confirmado ya saca el cobro de la bandeja con su motivo (acomodarCobroDelPase). */
    acciones.guardarTraspaso(t, g);
    const despues = snapshot().movimientos.find((m) => m.id === movimientoId);
    if (despues?.estado === "ignorado") return true;
    return acciones.marcarMovimiento(movimientoId, "ignorado", motivoDelMovimiento(snapshot(), t));
  },

  /* Deshacer lo anterior: el cobro vuelve a pendientes y se borra el movimiento (con su gasto) que se cargó desde ahí. */
  deshacerMovimientoDeCobro(movimientoId: ID): boolean {
    const e = snapshot();
    const mov = e.movimientos.find((m) => m.id === movimientoId);
    if (!mov || mov.estado !== "ignorado") return false;
    const t = paseDelCobro(e.traspasos, mov);
    if (!t || t.origen !== "manual") return false;
    /* Borrar el pase ya devuelve a la bandeja el cobro que estaba sin venta por él; el que tenía otro motivo escrito, acá. */
    acciones.borrarTraspaso(t.id);
    if (snapshot().movimientos.find((m) => m.id === movimientoId)?.estado === "pendiente") return true;
    return acciones.marcarMovimiento(movimientoId, "pendiente");
  },

  /* Escribir o corregir el motivo de un cobro que ya está sin venta. */
  cambiarMotivoDeMovimiento(movimientoId: ID, motivo: string): boolean {
    const e = snapshot();
    const mov = e.movimientos.find((m) => m.id === movimientoId);
    const porQue = (motivo ?? "").trim();
    if (!mov || mov.estado !== "ignorado" || !porQue) return false;
    const actualizado: Movimiento = { ...mov, motivo: porQue };
    const quien = mov.clienteNombre || mov.referencia;
    const { lista, nuevo } = registrar(e, "transaccion", mov.id, quien, "actualizo", `Se anotó el motivo del cobro sin venta de ${quien} (${mov.referencia}): ${porQue}`);
    guardar({ ...e, movimientos: e.movimientos.map((m) => (m.id === mov.id ? actualizado : m)), actividad: lista });
    empujar({ tipo: "upsert", tabla: "movimientos", filas: [actualizado] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* «Pedir la venta a un closer» (lib/pedidos-de-venta.ts): un cobro sin venta del que Finanzas sabe de quién es. Le aparece al closer
     en «Pendientes» hasta que el cobro se concilie o se deje sin venta. Pedírselo de nuevo al mismo closer no corre el reloj; a otro, sí. */
  pedirVentaACloser(movimientoId: ID, closerId: ID, pidio?: string): boolean {
    const e = snapshot();
    const mov = e.movimientos.find((m) => m.id === movimientoId);
    const closer = e.equipo.find((m) => m.id === closerId);
    if (!mov || !closer || mov.estado !== "pendiente") return false;
    if (mov.pedidoACloserId === closerId) return true;
    const actualizado: Movimiento = { ...mov, pedidoACloserId: closerId, pedidoEn: new Date().toISOString(), pedidoPor: pidio?.trim() || undefined };
    const quien = mov.clienteNombre || mov.referencia;
    const { lista, nuevo } = registrar(
      e, "transaccion", mov.id, quien, "actualizo",
      `Se le pidió a ${closer.nombre} que cargue la venta del cobro de ${quien} (${mov.referencia}).`,
    );
    guardar({ ...e, movimientos: e.movimientos.map((m) => (m.id === mov.id ? actualizado : m)), actividad: lista });
    /* Quien cambia de closer pisa los tres datos juntos; el que no viaja (pidioPor vacío) tiene que viajar como null para borrar el anterior. */
    empujarUpdate("movimientos", [mov.id], { pedidoACloserId: closerId, pedidoEn: actualizado.pedidoEn, pedidoPor: actualizado.pedidoPor ?? null });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* Sacar el pedido: el closer ya no lo ve en sus pendientes. */
  quitarPedidoDeVenta(movimientoId: ID): boolean {
    const e = snapshot();
    const mov = e.movimientos.find((m) => m.id === movimientoId);
    if (!mov || !mov.pedidoACloserId) return false;
    const antes = e.equipo.find((m) => m.id === mov.pedidoACloserId)?.nombre ?? "un closer";
    const actualizado: Movimiento = { ...mov, pedidoACloserId: undefined, pedidoEn: undefined, pedidoPor: undefined };
    const quien = mov.clienteNombre || mov.referencia;
    const { lista, nuevo } = registrar(e, "transaccion", mov.id, quien, "actualizo", `Se sacó el pedido de venta a ${antes} del cobro de ${quien} (${mov.referencia}).`);
    guardar({ ...e, movimientos: e.movimientos.map((m) => (m.id === mov.id ? actualizado : m)), actividad: lista });
    empujarUpdate("movimientos", [mov.id], { pedidoACloserId: null, pedidoEn: null, pedidoPor: null });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* Importar de un CSV o de la API: el mismo cobro traído dos veces tiene
     que seguir siendo uno solo, así que la referencia manda. */
  importarMovimientos(filas: Omit<Movimiento, "id" | "estado" | "creadoEn" | "origen">[], origen: string): { nuevos: number; repetidos: number; completados: number } {
    const e = snapshot();
    const porClave = new Map<string, Movimiento>(e.movimientos.map((m) => [`${m.proveedor}:${m.referencia}`, m]));
    const vistos = new Set<string>(porClave.keys());
    const nuevos: Movimiento[] = [];
    /* Los que ya estaban no se duplican, pero se completa lo que les faltaba:
       quién pagó, cómo, y la comisión real si todavía no se sabía. */
    const parches = new Map<ID, ParcheDeCobro>();

    for (const f of filas) {
      const clave = `${f.proveedor}:${f.referencia}`;
      const ya = porClave.get(clave);
      if (ya) {
        const p = parcheDeCobro({ ...ya, ...(parches.get(ya.id) ?? {}) }, f);
        if (p) parches.set(ya.id, { ...(parches.get(ya.id) ?? {}), ...p });
        continue;
      }
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      nuevos.push({ ...f, id: nuevoId("mov"), estado: "pendiente", origen, creadoEn: ahora() });
    }

    if (nuevos.length === 0 && parches.size === 0) return { nuevos: 0, repetidos: filas.length, completados: 0 };

    /* Los pagos de un cobro conciliado toman la comisión real, en proporción. */
    const pagosCambiados = new Map<ID, Pago>();
    for (const [id, parche] of parches) {
      if (parche.fee === undefined) continue;
      const mov = e.movimientos.find((m) => m.id === id)!;
      for (const pago of e.pagos) {
        if (pago.movimientoId !== id) continue;
        const cambio = feeDelPago(pago, mov, parche.fee);
        if (cambio) pagosCambiados.set(pago.id, { ...pago, ...cambio });
      }
    }

    let lista = e.actividad;
    let nuevo: ReturnType<typeof registrar>["nuevo"] | undefined;
    if (nuevos.length > 0) {
      ({ lista, nuevo } = registrar(
        e, "transaccion", "import", "Cobros importados", "importo",
        `Entraron ${nuevos.length} cobros de pasarela (${origen}).`,
      ));
    }
    guardar({
      ...e,
      movimientos: [...nuevos, ...e.movimientos.map((m) => (parches.has(m.id) ? { ...m, ...parches.get(m.id) } : m))],
      pagos: pagosCambiados.size ? e.pagos.map((p) => pagosCambiados.get(p.id) ?? p) : e.pagos,
      actividad: lista,
    });
    if (nuevos.length) empujar({ tipo: "upsert", tabla: "movimientos", filas: nuevos, soloNuevas: "proveedor,referencia" });
    for (const [id, parche] of parches) empujarUpdate("movimientos", [id], parche);
    for (const p of pagosCambiados.values()) empujarUpdate("pagos", [p.id], { feeMonto: p.feeMonto, feeRate: p.feeRate });
    if (nuevo) empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return { nuevos: nuevos.length, repetidos: filas.length - nuevos.length, completados: parches.size };
  },

  /* Los cobros de Mercury que el banco anuló después de entrar a la bandeja
     (fallaron, se cancelaron, se revirtieron): si siguen sin conciliar, se
     descartan solos, con una nota. Los conciliados no se tocan. */
  descartarAnuladosMercury(referencias: string[]): number {
    const e = snapshot();
    const ids = new Set(cobrosAnulados(e.movimientos, referencias));
    if (ids.size === 0) return 0;
    const cambios = new Map<ID, Pick<Movimiento, "estado" | "descripcion" | "motivo">>();
    for (const m of e.movimientos) {
      if (ids.has(m.id)) cambios.set(m.id, { estado: "ignorado", descripcion: [m.descripcion, NOTA_ANULADO].filter(Boolean).join(" · "), motivo: MOTIVO_ANULADO });
    }
    guardar({ ...e, movimientos: e.movimientos.map((m) => (cambios.has(m.id) ? { ...m, ...cambios.get(m.id) } : m)) });
    for (const [id, c] of cambios) empujarUpdate("movimientos", [id], c);
    return cambios.size;
  },

  /* Guarda lo que trajo el sync de Meta: la jerarquia entera mas los insights
     del rango pedido.

     Los ids son DETERMINISTICOS a partir del id de Meta. Con eso resincronizar
     pisa en vez de duplicar, y las FKs se resuelven sin buscar nada: el adset
     ya sabe el id de su campania sin consultar la tabla. */
  importarMeta(datos: {
    campaigns: { id: string; nombre: string; objetivo: string; estado: string; desde?: string; hasta?: string }[];
    adsets: { id: string; campaignId: string; nombre: string; estado: string; desde?: string; hasta?: string }[];
    ads: { id: string; adsetId: string; campaignId: string; nombre: string; estado: string }[];
    insights: {
      adId: string; dia: string;
      inversion: number; impresiones: number; clicks: number; leads: number;
      alcance: number; frecuencia: number; ctr: number; cpm: number; cpc: number;
      clicksEnlace: number; ctrEnlace: number; costoPorClickEnlace: number;
      acciones: Record<string, number>; tipoDeLead?: string;
    }[];
    cuentaId?: string;
  }): { campaigns: number; adsets: number; ads: number; dias: number } {
    const e = snapshot();
    const t = ahora();
    /* Los mismos que usa el cron: una sola definicion, en lib/meta.ts. */
    const cid = idCampaign, sid = idAdset, aid = idAd;

    const campaigns: Campaign[] = datos.campaigns.map((c) => ({
      id: cid(c.id), metaId: c.id, nombre: c.nombre, objetivo: c.objetivo,
      estado: c.estado, cuentaId: datos.cuentaId, desde: c.desde, hasta: c.hasta,
      creadoEn: t, extra: {},
    }));
    const adsets: Adset[] = datos.adsets.map((a) => ({
      id: sid(a.id), metaId: a.id, campaignId: cid(a.campaignId), nombre: a.nombre,
      estado: a.estado, desde: a.desde, hasta: a.hasta, creadoEn: t, extra: {},
    }));
    const ads: Ad[] = datos.ads.map((a) => ({
      id: aid(a.id), metaId: a.id, adsetId: sid(a.adsetId), campaignId: cid(a.campaignId),
      nombre: a.nombre, estado: a.estado, creadoEn: t, extra: {},
    }));

    /* Un anuncio del que Meta no devolvio estructura no puede tener insights:
       la FK los rechazaria y la cola se frenaria entera en ese lote. */
    const conocidos = new Set(ads.map((a) => a.id));
    const nuevos: AdInsight[] = datos.insights
      .filter((i) => conocidos.has(aid(i.adId)))
      .map((i) => ({
        id: `${aid(i.adId)}_${i.dia}`, adId: aid(i.adId), dia: i.dia,
        inversion: i.inversion, impresiones: i.impresiones, clicks: i.clicks, leads: i.leads,
        alcance: i.alcance, frecuencia: i.frecuencia,
        ctr: i.ctr, cpm: i.cpm, cpc: i.cpc,
        clicksEnlace: i.clicksEnlace, ctrEnlace: i.ctrEnlace,
        costoPorClickEnlace: i.costoPorClickEnlace,
        acciones: i.acciones, tipoDeLead: i.tipoDeLead, creadoEn: t,
      }));

    /* El sync trae UN rango. Lo de afuera de ese rango se conserva: si no,
       sincronizar septiembre borraria agosto. */
    const pisados = new Set(nuevos.map((i) => i.id));
    const adInsights = [...e.adInsights.filter((i) => !pisados.has(i.id)), ...nuevos];

    const { lista, nuevo } = registrar(
      e, "campania", "meta", "Meta", "importo",
      `Se trajeron ${campaigns.length} campañas, ${ads.length} anuncios y ${nuevos.length} días de datos.`,
    );
    guardar({ ...e, campaigns, adsets, ads, adInsights, actividad: lista });

    /* El orden importa por las FKs. */
    empujarEnLotes("campaigns", campaigns);
    empujarEnLotes("adsets", adsets);
    empujarEnLotes("ads", ads);
    empujarEnLotes("ad_insights", nuevos);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });

    return { campaigns: campaigns.length, adsets: adsets.length, ads: ads.length, dias: nuevos.length };
  },

  ajustes(cambios: Partial<Ajustes>, detalle = "Se actualizaron los ajustes.") {
    const e = snapshot();
    const ajustes = { ...e.ajustes, ...cambios };
    const { lista, nuevo } = registrar(e, "config", "ajustes", "Ajustes", "actualizo", detalle);
    guardar({ ...e, ajustes, actividad: lista });
    empujar({ tipo: "upsert", tabla: "ajustes", filas: [cambiosDeAjustes(cambios)] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* El origen que sale de las UTMs (Ajustes → UTMs), en las ventas que no
     lo tenían: una sola entrada en la actividad para todas. */
  completarOrigenes(lista: { id: ID; cambios: Partial<Venta> }[]): number {
    if (lista.length === 0) return 0;
    const e = snapshot();
    const porId = new Map(lista.map((x) => [x.id, x.cambios]));
    const tocadas: Venta[] = [];
    const ventas = e.ventas.map((v) => {
      const c = porId.get(v.id);
      if (!c) return v;
      const nueva = { ...v, ...c };
      tocadas.push(nueva);
      return nueva;
    });
    const { lista: actividad, nuevo } = registrar(
      e, "config", "utms", "UTMs", "actualizo",
      `Se completó el origen de ${tocadas.length} ${tocadas.length === 1 ? "venta" : "ventas"} con las UTMs.`,
    );
    guardar({ ...e, ventas, actividad });
    empujarEnLotes("ventas", tocadas);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return tocadas.length;
  },

  ajustesSilencioso(cambios: Partial<Ajustes>) {
    const e = snapshot();
    const ajustes = { ...e.ajustes, ...cambios };
    guardar({ ...e, ajustes });
    empujar({ tipo: "upsert", tabla: "ajustes", filas: [cambiosDeAjustes(cambios)] });
  },

  importarLeads(filas: Omit<Lead, "id">[]): number {
    const e = snapshot();
    /* Cada fila nace con su contacto, y dos filas del mismo mail —dentro del
       CSV o contra lo que ya estaba— van al MISMO contacto. Antes el import
       creaba leads sin persona: justo el camino por donde entran mas. */
    const { leads: nuevos, contactos, tocados } = asignarContactos(
      filas.map((f) => ({ ...f, id: nuevoId("lead"), contactoId: undefined } as Lead)),
      e.contactos,
    );
    const { lista, nuevo } = registrar(e, "lead", "import", "Importación", "importo", `Se importaron ${nuevos.length} leads.`);
    guardar({ ...e, contactos, leads: [...nuevos, ...e.leads], actividad: lista });
    /* Contactos antes que leads, por la FK. En lotes: un CSV grande de una
       sola vez es lo que PostgREST no se banca. */
    empujarEnLotes("contactos", tocados);
    empujarEnLotes("leads", nuevos);
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return nuevos.length;
  },

  /* ---------- Equipo y honorarios ----------
     Lo que cobra cada uno no pasa por Actividad: la lee todo el equipo, y
     esto es sólo de los dueños. La única huella que deja ahí es la de los
     gastos que la liquidación carga en Finanzas, sin montos por persona. */

  /* Crea o edita a alguien del equipo. Si cambia su rol, la tasa con la
     que Finanzas lo calcula (la general y la de cada servicio que comisiona
     distinto) se vuelve a leer de lo que cobra. */
  guardarMiembro(m: MiembroEquipo) {
    const e = snapshot();
    const esq = e.honorarios.find((h) => h.miembroId === m.id);
    const tasa = tasaParaFinanzas(m, esq);
    const servicios = tasasPorServicio(m, esq);
    const historial = historialParaFinanzas(m, esq);
    const fila = tasa === undefined ? m
      : { ...m, comisionRate: tasa, ...(servicios ? { comisionServicios: servicios } : {}), ...(historial ? { comisionHistorial: historial } : {}) };
    const existe = e.equipo.some((x) => x.id === m.id);
    guardar({ ...e, equipo: existe ? e.equipo.map((x) => (x.id === m.id ? fila : x)) : [...e.equipo, fila] });
    empujar({ tipo: "upsert", tabla: "equipo", filas: [fila] });
  },

  /* Guarda lo que cobra alguien y alinea su comisionRate y su % por
     servicio: la tasa con la que Finanzas calcula su comisión (o el reparto)
     tiene que ser la del esquema, o Finanzas y la liquidación dirían números
     distintos. */
  guardarEsquema(esq: EsquemaPago, por?: string) {
    const e = snapshot();
    /* Una regla confirmada que cambió deja de estar confirmada (lib/reglas.ts). */
    const conceptos = sinConfirmarSiCambio(e.honorarios.find((h) => h.id === esq.id)?.conceptos, esq.conceptos);
    const actualizado: EsquemaPago = { ...esq, conceptos, actualizadoEn: ahora(), ...(por ? { actualizadoPor: por } : {}) };
    const existe = e.honorarios.some((h) => h.id === esq.id);
    const honorarios = existe ? e.honorarios.map((h) => (h.id === esq.id ? actualizado : h)) : [...e.honorarios, actualizado];
    const m = e.equipo.find((x) => x.id === esq.miembroId);
    const tasa = m ? tasaParaFinanzas(m, actualizado) : undefined;
    const servicios = m ? tasasPorServicio(m, actualizado) : undefined;
    /* Y la historia de sus %: Finanzas calcula cada cobro con el que valía ese día (lib/versiones-regla.ts). */
    const historial = m ? historialParaFinanzas(m, actualizado) : undefined;
    let equipo = e.equipo;
    if (m && tasa !== undefined && (Math.abs(tasa - m.comisionRate) > 1e-9 || !mismasTasas(servicios, m.comisionServicios)
      || !mismoHistorial(historial, m.comisionHistorial))) {
      const fila = { ...m, comisionRate: tasa, comisionServicios: servicios ?? {}, ...(historial ? { comisionHistorial: historial } : {}) };
      equipo = e.equipo.map((x) => (x.id === m.id ? fila : x));
      empujar({ tipo: "upsert", tabla: "equipo", filas: [fila] });
    }
    guardar({ ...e, equipo, honorarios });
    empujar({ tipo: "upsert", tabla: "honorarios", filas: [actualizado] });
  },

  /* Si lo que cobra alguien cambió sin pasar por guardarEsquema (un SQL a mano, otra versión de la app), su % y su historia en
     Finanzas quedan viejos. Esto los vuelve a escribir desde los esquemas; sólo toca a quien no coincide. Devuelve a cuántos. */
  alinearHistoriasDeFinanzas(): number {
    const e = snapshot();
    const filas: MiembroEquipo[] = [];
    for (const m of e.equipo) {
      const esq = e.honorarios.find((h) => h.miembroId === m.id);
      const tasa = tasaParaFinanzas(m, esq);
      const historial = historialParaFinanzas(m, esq);
      if (tasa === undefined || !historial) continue;
      const servicios = tasasPorServicio(m, esq) ?? {};
      if (Math.abs(tasa - m.comisionRate) <= 1e-9 && mismasTasas(servicios, m.comisionServicios) && mismoHistorial(historial, m.comisionHistorial)) continue;
      filas.push({ ...m, comisionRate: tasa, comisionServicios: servicios, comisionHistorial: historial });
    }
    if (filas.length === 0) return 0;
    const porId = new Map(filas.map((f) => [f.id, f] as const));
    guardar({ ...e, equipo: e.equipo.map((x) => porId.get(x.id) ?? x) });
    empujar({ tipo: "upsert", tabla: "equipo", filas });
    return filas.length;
  },

  /* Lo que se carga mientras la liquidación está abierta: cantidades,
     bonos, correcciones, montos a mano, el tipo de cambio. */
  guardarLiquidacion(liq: Liquidacion) {
    const e = snapshot();
    const actualizada: Liquidacion = { ...liq, actualizadoEn: ahora() };
    const existe = e.liquidaciones.some((x) => x.id === liq.id);
    guardar({
      ...e,
      liquidaciones: existe ? e.liquidaciones.map((x) => (x.id === liq.id ? actualizada : x)) : [...e.liquidaciones, actualizada],
    });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [actualizada] });
  },

  /* Suma o descuenta un monto en la liquidación de un mes, también en uno que
     viene («el mes que viene hay que descontárselo»). Si ese mes todavía no
     tiene liquidación se crea con lo único que tiene: el monto. Lee el estado
     de este momento y no el de la pantalla, así lo que se anota desde otro
     mes no pisa ni se pierde con lo que se carga mirando éste. Devuelve false
     si ese mes ya está cerrado: lo cerrado no cambia. */
  agregarExtraLiquidacion(periodo: string, extra: ExtraLiquidacion): boolean {
    const e = snapshot();
    const r = conExtraEnMes(e.liquidaciones, periodo, extra, ahora());
    if (!r) return false;
    guardar({ ...e, liquidaciones: r.liquidaciones });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [r.liquidacion] });
    return true;
  },

  /* Saca un monto anotado de una liquidación abierta. */
  quitarExtraLiquidacion(liquidacionId: ID, extraId: ID): boolean {
    const e = snapshot();
    const r = sinExtraEnLiquidacion(e.liquidaciones, liquidacionId, extraId, ahora());
    if (!r) return false;
    guardar({ ...e, liquidaciones: r.liquidaciones });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [r.liquidacion] });
    return true;
  },

  /* Marca un monto a mano como adelanto de un renglón (o lo desmarca): vale también en una liquidación cerrada (lib/honorarios.ts, conAdelantoEnExtra). */
  marcarAdelantoDeExtra(liquidacionId: ID, extraId: ID, conceptoId: ID | null): boolean {
    const e = snapshot();
    const r = conAdelantoEnExtra(e.liquidaciones, liquidacionId, extraId, conceptoId, ahora());
    if (!r) return false;
    const extra = r.liquidacion.extras.find((x) => x.id === extraId);
    const { lista, nuevo } = registrar(
      e, "transaccion", liquidacionId, `Monto a mano de ${extra?.concepto ?? "la liquidación"}`, "actualizo",
      conceptoId ? "Se marcó como adelanto de un renglón de la liquidación: no se paga dos veces." : "Se desmarcó como adelanto.",
    );
    guardar({ ...e, liquidaciones: r.liquidaciones, actividad: lista });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [r.liquidacion] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  /* Cerrar: se guarda la foto de lo que se paga y los sueldos entran a
     Finanzas como gastos del mes (uno por categoría, sin nombres). Si la
     liquidación ya había cargado gastos (se reabrió), se reemplazan. */
  cerrarLiquidacion(liq: Liquidacion, resultado: ResultadoLiquidacion, gastos: Gasto[], por: string) {
    const e = snapshot();
    const cuando = ahora();
    /* Un mes que se pagó por fuera de la app (lib/pagado-por-fuera.ts): quien tiene lo pagado cargado queda pagado, y los gastos de la
       planilla vieja que eran esos mismos pagos se marcan como pago al equipo para que el sueldo no cuente dos veces. */
    const fuera = tienePagadoPorFuera(liq) ? cierrePorFuera(e, liq, resultado, cuando) : null;
    const marcar = new Set(fuera?.marcar ?? []);
    const cerrada: Liquidacion = {
      ...liq, estado: "cerrada", resultado, gastoIds: gastos.map((g) => g.id),
      cerradaEn: cuando, cerradaPor: por, actualizadoEn: cuando,
      ...(fuera ? {
        pagos: fuera.pagos,
        porFuera: { ...liq.porFuera!, marcados: [...new Set([...(liq.porFuera?.marcados ?? []), ...marcar])] },
      } : {}),
    };
    const tocados: Gasto[] = [];
    const gastosDeAntes = e.gastos.map((g): Gasto => {
      if (!marcar.has(g.id)) return g;
      const marcado: Gasto = { ...g, extra: { ...(g.extra ?? {}), pagoDeEquipo: true } };
      tocados.push(marcado);
      return marcado;
    });
    const nuevos = new Set(gastos.map((g) => g.id));
    const viejos = e.gastos.filter((g) => g.extra?.liquidacionId === liq.id && !nuevos.has(g.id)).map((g) => g.id);
    const nombre = nombrePeriodo(liq.periodo);
    const conFuera = fuera ? Object.values(fuera.pagos).filter((x) => x.fuera).length : 0;
    const { lista, nuevo } = registrar(
      e, "transaccion", liq.id, `Sueldos de ${nombre}`, "creo",
      (gastos.length
        ? `Se cerró la liquidación de ${nombre}: los sueldos entraron a Finanzas en ${gastos.length === 1 ? "un gasto" : `${gastos.length} gastos`}.`
        : `Se cerró la liquidación de ${nombre}.`)
      + (conFuera ? ` ${conFuera === 1 ? "Una persona quedó pagada" : `${conFuera} personas quedaron pagadas`} por fuera de la app.` : "")
      + (marcar.size ? ` ${marcar.size === 1 ? "Un gasto de la planilla vieja era" : `${marcar.size} gastos de la planilla vieja eran`} esos mismos pagos: ${marcar.size === 1 ? "quedó marcado" : "quedaron marcados"} como pago al equipo.` : ""),
    );
    const existe = e.liquidaciones.some((x) => x.id === liq.id);
    guardar({
      ...e,
      liquidaciones: existe ? e.liquidaciones.map((x) => (x.id === liq.id ? cerrada : x)) : [...e.liquidaciones, cerrada],
      gastos: [...gastos, ...gastosDeAntes.filter((g) => g.extra?.liquidacionId !== liq.id)],
      actividad: lista,
    });
    if (viejos.length) empujar({ tipo: "delete", tabla: "gastos", ids: viejos });
    if (gastos.length) empujar({ tipo: "upsert", tabla: "gastos", filas: gastos });
    if (tocados.length) empujar({ tipo: "upsert", tabla: "gastos", filas: tocados });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [cerrada] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Reabrir: vuelve a calcularse con los datos de hoy y sus gastos salen de
     Finanzas. Lo marcado como pagado se desmarca: lo que se pague va a ser
     lo que dé al volver a cerrar. */
  reabrirLiquidacion(liq: Liquidacion) {
    const e = snapshot();
    /* Los gastos de la planilla vieja que se marcaron al cerrar (eran los mismos pagos) vuelven a como estaban: la liquidación ya no los cubre. */
    const desmarcar = new Set(liq.porFuera?.marcados ?? []);
    const abierta: Liquidacion = {
      ...liq, estado: "abierta", resultado: null, pagos: {}, gastoIds: [],
      cerradaEn: null, cerradaPor: null, actualizadoEn: ahora(),
      ...(liq.porFuera ? { porFuera: { ...liq.porFuera, marcados: [] } } : {}),
    };
    const sueltos: Gasto[] = [];
    const gastosDeAntes = e.gastos.map((g): Gasto => {
      if (!desmarcar.has(g.id) || g.extra?.pagoDeEquipo !== true) return g;
      const { pagoDeEquipo: _quitar, ...resto } = g.extra ?? {};
      void _quitar;
      const suelto: Gasto = { ...g, extra: resto };
      sueltos.push(suelto);
      return suelto;
    });
    const sacar = e.gastos.filter((g) => g.extra?.liquidacionId === liq.id).map((g) => g.id);
    const nombre = nombrePeriodo(liq.periodo);
    const { lista, nuevo } = registrar(
      e, "transaccion", liq.id, `Sueldos de ${nombre}`, "actualizo",
      `Se reabrió la liquidación de ${nombre}: sus gastos salieron de Finanzas hasta que se vuelva a cerrar.`,
    );
    guardar({
      ...e,
      liquidaciones: e.liquidaciones.map((x) => (x.id === liq.id ? abierta : x)),
      gastos: gastosDeAntes.filter((g) => g.extra?.liquidacionId !== liq.id),
      actividad: lista,
    });
    if (sacar.length) empujar({ tipo: "delete", tabla: "gastos", ids: sacar });
    if (sueltos.length) empujar({ tipo: "upsert", tabla: "gastos", filas: sueltos });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [abierta] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
  },

  /* Marcar un pago de la liquidación cerrada = registrar de qué cuenta salió la plata (lib/pagos-liquidacion.ts): se enlazan los gastos que ya estaban
     cargados (se marcan como pago al equipo: restan de la caja y no suman otra vez como costo) y lo que falta se crea ya marcado, con su cuenta. Sirve
     también para las personas que ya figuraban pagadas sin cuenta. */
  registrarPagosDeEquipo(liqId: ID, items: readonly PagoARegistrar[], por?: string): { personas: number; creados: number; enlazados: number } {
    const e = snapshot();
    const liq = e.liquidaciones.find((x) => x.id === liqId);
    const vacio = { personas: 0, creados: 0, enlazados: 0 };
    if (!liq?.resultado || liq.estado !== "cerrada" || items.length === 0) return vacio;
    const ahoraIso = ahora();
    const pagos = { ...liq.pagos };
    const nuevos: Gasto[] = [];
    const marcar = new Set<ID>();
    let personas = 0;
    for (const it of items) {
      const persona = liq.resultado.personas.find((x) => x.miembroId === it.miembroId);
      if (!persona) continue;
      const antes = pagos[it.miembroId];
      const yaEnlazados = new Set(antes?.gastoIds ?? []);
      const enlazar = it.elegidos.filter((id) => !yaEnlazados.has(id) && e.gastos.some((g) => g.id === id));
      const paraMarcar = enlazar.filter((id) => { const g = e.gastos.find((x) => x.id === id); return g && g.grupo !== "dueno" && g.extra?.pagoDeEquipo !== true; });
      paraMarcar.forEach((id) => marcar.add(id));
      const gasto = it.monto > 0.005 ? gastoDelPago(e, liq, persona, it, nuevoId("gas"), ahoraIso) : undefined;
      if (gasto) nuevos.push(gasto);
      const quien = antes?.por ?? por;
      pagos[it.miembroId] = {
        pagadoEn: antes?.pagadoEn ?? ahoraIso, ...(quien ? { por: quien } : {}), cuentaId: it.cuentaId,
        gastoIds: [...(antes?.gastoIds ?? []), ...enlazar, ...(gasto ? [gasto.id] : [])],
        creados: [...(antes?.creados ?? []), ...(gasto ? [gasto.id] : [])],
        marcados: [...(antes?.marcados ?? []), ...paraMarcar],
      };
      personas++;
    }
    if (personas === 0) return vacio;
    const tocados: Gasto[] = [];
    const gastos = e.gastos.map((g) => {
      if (!marcar.has(g.id)) return g;
      const marcado = { ...g, extra: { ...(g.extra ?? {}), pagoDeEquipo: true } };
      tocados.push(marcado);
      return marcado;
    });
    const actualizada: Liquidacion = { ...liq, pagos, actualizadoEn: ahoraIso };
    const { lista: act, nuevo } = registrar(
      e, "transaccion", liq.id, "Pagos al equipo", "actualizo",
      `Se registraron los pagos de ${nombrePeriodo(liq.periodo)} de ${personas} ${personas === 1 ? "persona" : "personas"}: ${nuevos.length} ${nuevos.length === 1 ? "gasto nuevo" : "gastos nuevos"} (${Math.round(nuevos.reduce((a, g) => a + g.monto, 0) * 100) / 100} ${e.ajustes.monedaBase}) y ${marcar.size} ${marcar.size === 1 ? "ya cargado" : "ya cargados"} que se marcaron como pago al equipo.`,
    );
    guardar({ ...e, gastos: [...gastos, ...nuevos], liquidaciones: e.liquidaciones.map((x) => (x.id === liq.id ? actualizada : x)), actividad: act });
    const filas = [...tocados, ...nuevos];
    for (let i = 0; i < filas.length; i += 100) empujar({ tipo: "upsert", tabla: "gastos", filas: filas.slice(i, i + 100) });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [actualizada] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return { personas, creados: nuevos.length, enlazados: marcar.size };
  },

  /* Desmarcar un pago registrado: el gasto que creó el registro se va y los que sólo se marcaron vuelven a como estaban. */
  desmarcarPagoDeEquipo(liqId: ID, miembroId: IdMiembro): boolean {
    const e = snapshot();
    const liq = e.liquidaciones.find((x) => x.id === liqId);
    const pago = liq?.pagos?.[miembroId];
    if (!liq || !pago) return false;
    const { borrar, desmarcar } = alDesmarcar(pago);
    const pagos = { ...liq.pagos };
    delete pagos[miembroId];
    const sacar = new Set(borrar);
    const volver = new Set(desmarcar);
    const tocados: Gasto[] = [];
    const gastos = e.gastos.filter((g) => !sacar.has(g.id)).map((g) => {
      if (!volver.has(g.id)) return g;
      const { pagoDeEquipo: _quitar, ...resto } = g.extra ?? {};
      const suelto = { ...g, extra: resto };
      tocados.push(suelto);
      return suelto;
    });
    const actualizada: Liquidacion = { ...liq, pagos, actualizadoEn: ahora() };
    guardar({ ...e, gastos, liquidaciones: e.liquidaciones.map((x) => (x.id === liq.id ? actualizada : x)) });
    if (borrar.length) empujar({ tipo: "delete", tabla: "gastos", ids: borrar });
    for (let i = 0; i < tocados.length; i += 100) empujar({ tipo: "upsert", tabla: "gastos", filas: tocados.slice(i, i + 100) });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [actualizada] });
    return true;
  },

  /* Lo que se le pagó por fuera de la app a una o varias personas (lib/pagado-por-fuera.ts): manda sobre la cuenta. Sólo en una liquidación
     abierta; si el mes todavía no tiene liquidación, se crea. Devuelve false si está cerrada. */
  cargarPagadosPorFuera(liq: Liquidacion, cambios: readonly { miembroId: ID; pagado: PagadoPorFuera | null }[], por: string, fuente?: string): boolean {
    if (liq.estado === "cerrada" || cambios.length === 0) return false;
    const e = snapshot();
    const cuando = ahora();
    let nueva: Liquidacion | null = liq;
    for (const c of cambios) {
      if (!nueva) break;
      nueva = conPagadoPorFuera(nueva, c.miembroId, c.pagado ? { ...c.pagado, cargadoPor: por, cargadoEn: cuando } : null, fuente);
    }
    if (!nueva) return false;
    const actualizada: Liquidacion = { ...nueva, actualizadoEn: cuando };
    const nombre = nombrePeriodo(liq.periodo);
    const cargados = cambios.filter((c) => c.pagado);
    const { lista, nuevo } = registrar(
      e, "transaccion", liq.id, `Sueldos de ${nombre}`, "actualizo",
      cargados.length
        ? `Se cargó lo que se le pagó por fuera de la app a ${cargados.length === 1 ? "una persona" : `${cargados.length} personas`} en ${nombre}: manda sobre la cuenta.`
        : `Se sacó lo pagado por fuera de la app de ${cambios.length === 1 ? "una persona" : `${cambios.length} personas`} en ${nombre}: vuelve a la cuenta.`,
    );
    const existe = e.liquidaciones.some((x) => x.id === liq.id);
    guardar({
      ...e,
      liquidaciones: existe ? e.liquidaciones.map((x) => (x.id === liq.id ? actualizada : x)) : [...e.liquidaciones, actualizada],
      actividad: lista,
    });
    empujar({ tipo: "upsert", tabla: "liquidaciones", filas: [actualizada] });
    empujar({ tipo: "upsert", tabla: "actividad", filas: [nuevo] });
    return true;
  },

  marcarPagado(liq: Liquidacion, miembroId: IdMiembro, pagado: boolean, por?: string) {
    const pagos = { ...liq.pagos };
    if (pagado) pagos[miembroId] = { pagadoEn: ahora(), ...(por ? { por } : {}) };
    else delete pagos[miembroId];
    acciones.guardarLiquidacion({ ...liq, pagos });
  },

  async reiniciarDemo() {
    const semilla = construirSemilla();
    const { leads, contactos } = asignarContactos(semilla.leads, semilla.contactos);
    const nuevoEstado = { ...semilla, leads, contactos };
    guardar(nuevoEstado);
    if (!nube) return;
    marcar("guardando");
    try { await vaciarNube(); await sembrarNube(nuevoEstado); marcar("listo"); }
    catch (err) { marcar("error", err instanceof Error ? err.message : "No se pudo reiniciar en la nube."); }
  },

  async vaciarTodo() {
    const nuevoEstado = estadoVacio();
    guardar(nuevoEstado);
    if (!nube) return;
    marcar("guardando");
    try { await vaciarNube(); await sembrarNube(nuevoEstado); marcar("listo"); }
    catch (err) { marcar("error", err instanceof Error ? err.message : "No se pudo vaciar la nube."); }
  },

  exportar(): string { return JSON.stringify(snapshot(), null, 2); },

  importar(json: string): boolean {
    try {
      const parsed = JSON.parse(json) as EstadoApp;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.leads)) return false;
      const base = construirSemilla();
      const armado = { ...base, ...parsed, ajustes: { ...base.ajustes, ...(parsed.ajustes ?? {}) } };
      /* Un backup de antes de la separacion trae leads sin contacto. */
      const { leads, contactos } = asignarContactos(armado.leads, armado.contactos ?? []);
      const nuevoEstado = { ...armado, leads, contactos };
      guardar(nuevoEstado);
      if (nube) {
        marcar("guardando");
        void vaciarNube()
          .then(() => sembrarNube(nuevoEstado))
          .then(() => marcar("listo"))
          .catch((err: unknown) => marcar("error", err instanceof Error ? err.message : "No se pudo subir el respaldo."));
      }
      return true;
    } catch { return false; }
  },
};

export function useAcciones() { return acciones; }

/* El tema es de quien mira, en este navegador: antes iba en los ajustes de
   todos, y un closer que lo cambiaba escribía la configuración del negocio.
   Lo de los ajustes queda de valor inicial. layout.tsx lo lee antes de
   pintar. */
const CLAVE_TEMA = "apicanta:tema";
let temaPropio: "dark" | "light" | null | undefined;
const oyentesTema = new Set<() => void>();

function leerTema(): "dark" | "light" | null {
  if (temaPropio === undefined) {
    try {
      const t = typeof window === "undefined" ? null : window.localStorage.getItem(CLAVE_TEMA);
      temaPropio = t === "dark" || t === "light" ? t : null;
    } catch { temaPropio = null; }
  }
  return temaPropio;
}

function suscribirTema(f: () => void) {
  oyentesTema.add(f);
  return () => { oyentesTema.delete(f); };
}

export function useTema(): ["dark" | "light", (t: "dark" | "light") => void] {
  const deAjustes = useSelector((e) => e.ajustes.tema);
  const propio = useSyncExternalStore(suscribirTema, leerTema, () => null);
  const set = useCallback((t: "dark" | "light") => {
    temaPropio = t;
    try { window.localStorage.setItem(CLAVE_TEMA, t); } catch { /* modo privado */ }
    oyentesTema.forEach((f) => f());
    if (typeof document !== "undefined") document.documentElement.dataset.theme = t;
  }, []);
  return [propio ?? deAjustes, set];
}

export { hayNube };
export type {
  EstadoApp, Lead, Alumno, Sesion, Webinar, Campania,
  Meta, Etapa, Reporte, CampoPersonalizado, EntidadNombre,
};
