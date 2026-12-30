import type { Cuota, EstadoApp, ID, Pago } from "./types";
import { DIAS_PARA_CERRAR_RESELL, DURACION_POR_DEFECTO, esDeTestimonio, estadosDeResell, faltaDeLaLlamada, faltaDelTestimonio, familiasParaFiltrar, filasClientes, filasResells, filasTestimonios, NO_SE_HACIA_CONTRATO, opcionesDePrograma, resellAbierto, sumarMeses, testimonioNoSeGraba } from "./clientes-cs";
import { contactosDeIngreso, DIA_CONTACTO_SEMANAL, DIAS_DEL_INGRESO, diasDeContactoDe, diasEntre, formatoDia, sumarDias } from "./seguimiento";
import { diasDe } from "./pausas";
import { alumnoDeVenta, ventaPendienteDe } from "./alumnos";
import { bajaResuelta, pedidosDeBaja, queFaltaDeLaBaja } from "./bajas-falta-de-pago";
import { estaAfuera, pedidoDeReanudar, queCuota } from "./reanudar-accesos";
import { esOutboarding } from "./outboarding";
import { money } from "./format";
import { diaDeNegocio } from "./dia-negocio";
import { diaQueCompletoLaReserva } from "./reservas";
import { crearMotor, uno, varios, type ColumnaCs, type OrdenCs } from "./tabla-cs";
import { TEXTO_ESTADO_CONTRATO, VENCIDOS_POR_ESTADO, type EstadoDelContrato, type IdEstadoContrato } from "./vigencia-contrato";
import { numerosDeRenovacion, renovacionesPorAlumno } from "./renovaciones";

/* ==================================================================
   «Mi panel» de Customer Success (reunión del 19/10 con Lili, Aldana y Yari).

   Lili lleva el servicio de punta a punta y hoy anda atrás de todo: de los
   alumnos, y también de los closers (que le digan si un alumno renueva o se da
   de baja) y de quien graba los testimonios. Este panel junta en una pantalla
   lo que hoy le toca hacer a ella, con las reglas a la vista:

     · Alumnos nuevos       el día 1: bienvenida y primer contacto (también las reservas).
     · Contacto semanal     el día 7: cumplieron la primera semana y falta el contacto.
     · Seguimiento 20D      después, cada 20 días desde el último contacto.
     · Contrato por vencer  se les acaba en los próximos 30 días (o ya se acabó y siguen activos): renovar o dar de baja.
     · Resells y testimonios sin cierre   la llamada ya pasó y quien la tomó no cargó cómo salió (más de una semana, en rojo).
     · Testimonios          por agendar la grabación, o grabados sin el link del video.
     · Reportes             alumnos que dejaron de mandar el reporte semanal.
     · Contratos            sin firmar a los pocos días de empezar.

   Todo sale de lo que la app ya tiene cargado (lib/clientes-cs.ts arma cada
   fila): este archivo ordena y no inventa otra cuenta. No guarda nada.
   ================================================================== */

/** Hasta cuándo un alumno es «nuevo» (y hasta cuándo se lo busca para el contacto semanal): de ahí en más lo toma el seguimiento de cada 20 días. */
export const DIAS_NUEVO = DIAS_DEL_INGRESO;
/** Cuántos días antes de que termine el contrato se avisa para renovar. */
export const DIAS_PARA_RENOVAR = 30;
/* Una semana para cerrar un resell y qué lo deja resuelto: la regla vive en lib/clientes-cs.ts (la usan también el closer y su cierre del día). */
export { DIAS_PARA_CERRAR_RESELL, resellResuelto } from "./clientes-cs";
/** Cuántos días después de empezar se espera el contrato firmado. */
export const DIAS_PARA_FIRMAR = 3;
/** Hasta cuántos días después de que termina el contrato se lo sigue considerando «en servicio» (para renovarlo o darlo de baja). */
export const DIAS_DE_GRACIA = 45;
/* «Arrancan o retoman» los muestra unos días antes de que termine la demora o la pausa (o llegue su fecha de inicio), para avisarle. */
export const DIAS_ANTES_DE_RETOMAR = 3;

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export type TonoServicio = "rojo" | "ambar" | "neutro";

export interface ItemServicio {
  /* Único en la sección: para la lista de React. */
  clave: string;
  /* El alumno, para abrir su ficha. Un resell cuyo mail no es de un alumno no la tiene. */
  alumnoId?: ID;
  nombre: string;
  /* El programa («Hackear IT»), chico, debajo del nombre. */
  programa?: string;
  /* Lo que lo trajo acá, en una línea. */
  detalle: string;
  /* A la derecha, corto: «hace 10 d», «en 5 d», «hoy». */
  cuando: string;
  /* Para escribirle sin abrir la ficha (se copian con un toque). */
  telefono?: string;
  email?: string;
  pais?: string;
  /* Cuántos días hace (o faltan, si es negativo) del hecho que lo trae acá; sirve para ordenar y para el color. */
  dias: number | null;
  tono: TonoServicio;
  /* En «Se les termina el contrato»: el estado del contrato (vigente, garantía extendida, en seguimiento…), para repartir los vencidos. */
  vigencia?: IdEstadoContrato;
}

export interface SeccionServicio {
  id: "bajas" | "reanudar" | "contactar" | "vuelven" | "nuevos" | "semanal" | "esperanVenta" | "renovar" | "resells" | "testimonios" | "reportes" | "contratos";
  titulo: string;
  /* El nombre para la tarjeta chica de arriba, donde el título entero no entra. */
  corto: string;
  /* La regla, en una línea: qué hace que alguien aparezca acá. */
  regla: string;
  total: number;
  /* Cuántos de todos (no sólo de los que se muestran) están en rojo. */
  rojos: number;
  /* Todos los de la lista, lo más urgente arriba. */
  items: ItemServicio[];
  /* Cuántos hay de cada programa (con su nombre de siempre) y cuántos de esos están en rojo. Sólo donde el programa cambia qué hay que hacer:
     «Se les termina el contrato» (Lili, 19/11: los viejos tienen contemplación y garantía extendida; el Downsell y los nuevos, no). */
  porPrograma?: { programa: string; n: number; rojos: number }[];
  /* Los vencidos de «Se les termina el contrato», según qué se está haciendo con cada uno (Liliana, 11/12): garantía extendida, en
     seguimiento para agendar la llamada o sin definir. */
  porVigencia?: { id: IdEstadoContrato; texto: string; n: number }[];
  /* Qué decir cuando no hay nadie. */
  vacio: string;
  /* A dónde se va a ver la lista entera. */
  verTodos?: { texto: string; href: string };
}

export interface PanelDeServicio {
  hoy: string;
  /* Alumnos en servicio: los activos de la regla única (lib/situacion-alumno.ts), el MISMO número que Alumnos → Activos, el menú y la solapa
     Wisboo (Liliana, 02/12: «que tengamos el mismo número en todos lados»). Antes acá se sumaban las reservas y se restaban los de contrato
     vencido hace más de 45 días, y daba 395 donde Alumnos decía 426. */
  activos: number;
  /* Las reservas, aparte: no son activos ni bajas, pero reciben la bienvenida (entran a «Alumnos nuevos»). */
  reservas: number;
  /* El campo dice activo pero ya cerraron: su Follow Up dice «outboarding» (como en el Airtable de Lili) o su venta se canceló o se reembolsó. Cuentan como bajas (lib/situacion-alumno.ts) y no entran al panel. «Caso de éxito» no cuenta: puede seguir con el contrato vigente. */
  enOutboarding: number;
  /* Reservas de hace más de tres meses que nunca completaron el pago: no entran a «Para hoy»; Lili decide si siguen o se dan de baja.
     (Los ACTIVOS con el contrato vencido hace más de `DIAS_DE_GRACIA` días ya no quedan acá escondidos: van a «Se les termina el contrato»,
     porque cuentan como en servicio y siguen con acceso.) */
  desactualizados: number;
  secciones: SeccionServicio[];
  /* La revisión de CV y LinkedIn (Aldana): cuántas siguen en curso, por estado. */
  cvs: { enCurso: number; porEstado: { estado: string; n: number }[]; sinAlumno: number };
  /* Cuántas cosas están en rojo entre todas las listas, para el resumen de arriba. */
  urgentes: number;
  /* Todos los alumnos, una fila cada uno, para la cartera (la tabla de abajo). */
  cartera: FilaCartera[];
  /* Los números del servicio (como «Tus números» de Blue OS). */
  numeros: NumerosDeServicio;
}

/* ---------- La cartera: los alumnos por etapa del recorrido (como el pipeline de activación de Blue OS) ----------
   La etapa sale del Follow Up que Lili lleva en su Airtable (OUTBOARDING, RESERVA, Roadmap, Módulo 1, MAS ENTREVISTAS…):
   no se inventa otro estado, se agrupan los suyos. Un Follow Up que no se reconoce cae en «Cursando». */

export type EtapaAlumnoId = "iniciando" | "cursando" | "busqueda" | "renovacion" | "riesgo" | "exito" | "outboarding" | "sin";

export const ETAPAS_DEL_ALUMNO: { id: EtapaAlumnoId; label: string; ayuda: string; riesgo?: boolean }[] = [
  { id: "iniciando", label: "Iniciando", ayuda: "Reserva, onboarding o demora para arrancar: la primera semana define si ejecuta." },
  { id: "cursando", label: "Cursando", ayuda: "En el Roadmap o en algún módulo del programa." },
  { id: "busqueda", label: "Búsqueda laboral", ayuda: "CV y LinkedIn, entrevistas o Take Home Challenge." },
  { id: "renovacion", label: "Renovación", ayuda: "Con la llamada de resell agendada o subiendo de nivel." },
  { id: "riesgo", label: "En riesgo", ayuda: "Pausó la mentoría, no contesta, pidió devolución o se traba.", riesgo: true },
  { id: "exito", label: "Caso de éxito", ayuda: "Consiguió el trabajo o una mejora de sueldo." },
  { id: "outboarding", label: "Outboarding", ayuda: "Cerrando el programa." },
  { id: "sin", label: "Sin follow up", ayuda: "Todavía no tiene el Follow Up cargado." },
];

/** La etapa del recorrido según el Follow Up del Airtable de Lili. */
export function etapaDelFollowUp(followUp: string | null | undefined): EtapaAlumnoId {
  const f = sinTildes(followUp ?? "");
  if (!f) return "sin";
  if (f.startsWith("outboarding") || f.startsWith("outbording")) return "outboarding";
  if (f.includes("caso de exito") || f.includes("ganancia mayor")) return "exito";
  if (f.includes("resell") || f.includes("renovacion")) return "renovacion";
  if (["no contesta", "no responde", "no avanzando", "pauso", "pausa", "devolucion", "limitaciones", "excusas", "no aplica", "lento", "no tiene resultados", "sin resultados"].some((x) => f.includes(x))) return "riesgo";
  if (["edicion cv", "linkedin", "likendin", "entrevistas", "take home", "contacto de aldana"].some((x) => f.includes(x))) return "busqueda";
  if (["reserva", "onboarding", "demora"].some((x) => f.includes(x))) return "iniciando";
  return "cursando";
}

export interface FilaCartera {
  id: ID;
  nombre: string;
  programa: string;
  followUp: string;
  etapa: EtapaAlumnoId;
  estadoAlumno: string;
  /* Activo, no cerró (outboarding) y su contrato no terminó hace más de `DIAS_DE_GRACIA` días. */
  enServicio: boolean;
  inicio: string;
  egreso: string | null;
  ultimoContacto: string | null;
  /* Todos los días en que se lo contactó (lib/seguimiento.ts → diasDeContactoDe): los «Contactados el día…» cuentan de acá, no del último,
     que el contacto de hoy pisa (Liliana, 11/12). */
  diasDeContacto: string[];
  /* El estado del contrato hoy (lib/vigencia-contrato.ts). */
  vigencia: EstadoDelContrato;
  /* Cuántas compras de un programa tiene y cuántas veces renovó (lib/renovaciones.ts). */
  compras: number;
  renovaciones: number;
  /* Vacío si no le toca seguimiento (no está activo o ya cerró). */
  proximo: string;
  atraso: number;
  reporte: string;
  telefono: string;
  email: string;
  pais: string;
}

export interface NumerosDeServicio {
  enServicio: number;
  /* De los que están en servicio y tienen el dato del reporte (semanal o el del Airtable), cuántos siguen reportando (no están inactivos). */
  reportando: { si: number; de: number };
  /* De los que están en servicio, cuántos tuvieron un contacto en los últimos 30 días. */
  contactados30: { si: number; de: number };
  /* Los casos de éxito: un testimonio cargado es un alumno que consiguió el trabajo (Liliana, 11/12: «son 219», los del registro de
     testimonios; antes salía del Follow Up «Caso de éxito», que casi nadie tiene puesto, y daba 19). */
  casosDeExito: number;
  /* De cuántos alumnos son (uno puede tener dos testimonios: dos trabajos). */
  casosDeExitoAlumnos: number;
  testimoniosConVideo: number;
  /* Los que renovaron o hicieron un upgrade: más de una compra de un programa (lib/renovaciones.ts). Antes eran los resells de este mes
     con el estado «renueva», y daba 0. */
  renovaron: number;
  renovacionesMes: number;
}

const tonoPorDias = (dias: number, rojoDesde: number): TonoServicio => (dias >= rojoDesde ? "rojo" : dias >= 0 ? "ambar" : "neutro");

function seccion(
  base: Omit<SeccionServicio, "total" | "rojos" | "items">, todos: ItemServicio[], orden: (a: ItemServicio, b: ItemServicio) => number,
): SeccionServicio {
  const items = [...todos].sort(orden);
  return { ...base, total: items.length, rojos: items.filter((i) => i.tono === "rojo").length, items };
}

/** Cuántos de una lista hay de cada programa: uno que cursa dos cuenta en los dos, y el que no tiene ninguno, en «Sin programa». */
export function partesPorPrograma(items: readonly Pick<ItemServicio, "programa" | "tono">[]): { programa: string; n: number; rojos: number }[] {
  const rojos = new Map<string, number>();
  for (const i of items) if (i.tono === "rojo") for (const f of familiasParaFiltrar(i.programa)) rojos.set(f, (rojos.get(f) ?? 0) + 1);
  return opcionesDePrograma(items.map((i) => i.programa)).map((o) => ({ programa: o.programa, n: o.n, rojos: rojos.get(o.programa) ?? 0 }));
}

/** Los vencidos de una lista, por lo que se está haciendo con cada uno (sólo los que tienen alguno). */
export function partesPorVigencia(items: readonly Pick<ItemServicio, "vigencia" | "dias">[]): { id: IdEstadoContrato; texto: string; n: number }[] {
  const vencidos = items.filter((i) => (i.dias ?? 0) < 0 && i.vigencia && VENCIDOS_POR_ESTADO.includes(i.vigencia));
  return VENCIDOS_POR_ESTADO.map((id) => ({ id, texto: TEXTO_ESTADO_CONTRATO[id], n: vencidos.filter((i) => i.vigencia === id).length })).filter((x) => x.n > 0);
}

/** Lo más viejo (más días) primero, y a igual cantidad por nombre. */
const masViejoPrimero = (a: ItemServicio, b: ItemServicio) => (b.dias ?? -1e9) - (a.dias ?? -1e9) || a.nombre.localeCompare(b.nombre, "es");
/** Lo que está por venir primero (menos días), y lo ya vencido antes de todo. */
const masCercanoPrimero = (a: ItemServicio, b: ItemServicio) => (a.dias ?? 1e9) - (b.dias ?? 1e9) || a.nombre.localeCompare(b.nombre, "es");

/** «hoy», «hace 10 d» o «en 5 d»: lo corto que va a la derecha de cada fila. */
export const cuandoEs = (dias: number): string => (dias === 0 ? "hoy" : dias > 0 ? `hace ${dias} d` : `en ${-dias} d`);

/** Los datos de contacto de una fila de Clientes, para escribirle sin abrir la ficha. */
const contactoDe = (c: { telefono: string; email: string; pais: string; programas: string[] }) => ({
  telefono: c.telefono || undefined, email: c.email || undefined, pais: c.pais || undefined, programa: c.programas.join(" · ") || undefined,
});

/* Un contrato de PandaDoc, mandado y sin firmar o ya firmado (components/contratos/cliente.ts → leerContratosPendientes). Los
   contratos no están en el estado de la app: el panel los recibe aparte. */
export interface ContratoPendiente {
  alumnoId: ID | null;
  ventaId: ID | null;
  estado: string;
  enviadoEn: string | null;
  vistoEn: string | null;
  /* Los firmados: de la reserva (datos.reserva) o del programa. Sin el dato se toma como del programa. */
  reserva?: boolean | null;
}

/** Quién ya firmó lo que le toca, según los contratos de verdad y no según un texto de la ficha (Liliana, 11/12: tres alumnos
 *  firmaron el contrato de la reserva y seguían «sin firmar»: al firmarse una reserva la ficha no se toca, y el
 *  panel miraba el campo «Contrato firmado»). Un contrato firmado cubre a la persona; el de la reserva sólo mientras siga siendo una
 *  reserva: cuando paga el resto le toca el del programa. */
export function firmoLoQueLeToca(firmados: readonly Pick<ContratoPendiente, "reserva">[] | undefined, enReserva: boolean): boolean {
  return (firmados ?? []).some((f) => !f.reserva || enReserva);
}

export function panelDeServicio(e: EstadoApp, hoy: string, ahora: Date = new Date(), pendientes: readonly ContratoPendiente[] = []): PanelDeServicio {
  const clientes = filasClientes(e, hoy);
  /* Quiénes siguen en el programa sale de la regla única (lib/situacion-alumno.ts): los activos y las reservas (que reciben la
     bienvenida). El campo dice «activo» en los que ya cerraron (Follow Up en Outboarding, o la venta se canceló o se reembolsó): en toda
     la app cuentan como bajas; acá se cuentan aparte para decirlo. El campo no se toca. */
  const enOutboarding = clientes.filter((c) => c.alumno.estado === "activo" && c.situacionAlumno === "baja").length;
  const activosTodos = clientes.filter((c) => c.situacionAlumno === "activo" || c.situacionAlumno === "reserva");
  /* Los que figuran activos pero terminaron hace mucho (casi todos, histórico cargado del Airtable) no son trabajo de hoy. */
  const vencidoHaceMucho = (c: (typeof activosTodos)[number]) => {
    /* Sin fecha de fin ni duración se cuenta lo normal del programa (3 meses): así el que empezó hace un año y quedó «activo» por no tener el dato no llena el panel. */
    const fin = c.egreso ?? (c.inicio ? sumarMeses(c.inicio, DURACION_POR_DEFECTO) : null);
    return fin !== null && diasEntre(hoy, fin) < -DIAS_DE_GRACIA;
  };
  const activos = activosTodos.filter((c) => !vencidoHaceMucho(c));
  /* A quién se le hace seguimiento: TODOS los activos, tenga el contrato como lo tenga, más las reservas recientes (que reciben la
     bienvenida). Liliana, 30/12: un alumno tenía el próximo contacto vencido hacía 15 días y no estaba en «Seguimiento 20D». Las listas de
     contacto salían de `activos`, que saca a los de contrato vencido hace más de `DIAS_DE_GRACIA` días: 54 activos con el seguimiento
     vencido no aparecían, mientras «A contactar hoy» sí los mostraba. El contrato vencido decide si renueva, no si se lo contacta. */
  const enSeguimiento = activosTodos.filter((c) => c.situacionAlumno === "activo" || !vencidoHaceMucho(c));
  /* Los activos con el contrato vencido hace rato siguen en servicio (cuentan y tienen acceso): se los contacta como a todos y además están en
     «Se les termina el contrato», para renovarlos o darlos de baja. Antes quedaban en un número suelto al pie y no se veían (Liliana, 02/12). */
  const vencidosHaceRato = activosTodos.filter((c) => c.situacionAlumno === "activo" && vencidoHaceMucho(c));
  const desactualizados = activosTodos.filter((c) => c.situacionAlumno === "reserva" && vencidoHaceMucho(c)).length;
  /* El número de alumnos en servicio: la regla única, sin más vueltas. */
  const enServicio = new Set(clientes.filter((c) => c.situacionAlumno === "activo").map((c) => c.id));
  const reservas = clientes.filter((c) => c.situacionAlumno === "reserva").length;

  /* Los dos primeros contactos que faltan (más abajo): el que ya está en «Alumnos nuevos» no se repite en «Arrancan o retoman». */
  const completo = new Map(enSeguimiento.map((c) => [c.id, diaQueCompletoLaReserva(c.venta)] as const));
  const deIngreso = new Map(enSeguimiento.map((c) => [c.id, contactosDeIngreso({ ...c, completoReserva: completo.get(c.id) }, hoy)] as const));

  /* ---------- Arrancan o retoman (demora de inicio, pausas e inicio más adelante, lib/pausas.ts) ----------
     El día en que termina la demora o la pausa hay que hablarle para que arranque: aparece unos días antes y queda hasta
     que alguien lo contacta (o pasa una semana). Mientras está en pausa no le toca el contacto de seguimiento.
     También el que arranca después de haber comprado porque lo dice su contrato (Lili, 30/11: Matias Musso compró el 30/11 y
     empieza el 15/03/27): no tiene una demora cargada, la fecha es su inicio. */
  const vuelve = new Map<ID, { tipo: "demora" | "pausa" | "inicio"; hasta: string; dias?: number }>();
  const enEstosDias = (c: (typeof activos)[number], dia: string) => {
    const d = diasEntre(dia, hoy);
    return d >= -DIAS_ANTES_DE_RETOMAR && d <= 7 && !(c.ultimoContacto && c.ultimoContacto >= dia);
  };
  for (const c of enSeguimiento) {
    for (const p of c.seg.pausas ?? []) {
      if (enEstosDias(c, p.hasta)) vuelve.set(c.id, { tipo: p.tipo, hasta: p.hasta, dias: diasDe(p) });
    }
    if (vuelve.has(c.id) || c.enReserva || !c.inicio || c.inicioReal !== c.inicio || !enEstosDias(c, c.inicio)) continue;
    const compra = c.venta ? diaDeNegocio(c.venta.fecha) : "";
    /* El que entra y arranca enseguida es un alumno nuevo: su lista es la de la bienvenida. */
    const masAdelante = c.inicio > hoy || (compra !== "" && diasEntre(compra, c.inicio) > DIAS_ANTES_DE_RETOMAR && !deIngreso.get(c.id)!.inicial);
    if (masAdelante) vuelve.set(c.id, { tipo: "inicio", hasta: c.inicio });
  }
  const vuelven = enSeguimiento.filter((c) => vuelve.has(c.id)).map((c): ItemServicio => {
    const v = vuelve.get(c.id)!;
    const d = diasEntre(v.hasta, hoy);
    const cuando = d === 0 ? "hoy" : d < 0 ? `el ${formatoDia(v.hasta, hoy)}` : `desde el ${formatoDia(v.hasta, hoy)}`;
    return {
      clave: c.id, alumnoId: c.id, nombre: c.nombre, dias: d, cuando: cuandoEs(d), ...contactoDe(c),
      detalle: v.tipo === "demora" ? `Arranca ${cuando} (demora de inicio de ${v.dias} días)`
        : v.tipo === "inicio" ? `Arranca ${cuando} (su fecha de inicio)`
        : `Retoma ${cuando} después de ${v.dias} días de pausa`,
      tono: d >= 3 ? "rojo" : d >= 0 ? "ambar" : "neutro",
    };
  });

  /* ---------- Los dos primeros contactos: la bienvenida (día 1) y el semanal (día 7) ----------
     Lili, 13/11: «los dos primeros son los más importantes y necesitamos tenerlos bien identificados para no dejar pasar ningún
     ingreso ni el primer seguimiento». La bienvenida es de TODOS, también de las reservas (el 12/11 entraron cuatro reservas y la
     lista decía «1»: las reservas estaban excluidas). El semanal y el de cada 20 días sí esperan a que pague lo que falta. */
  const nuevos = enSeguimiento.filter((c) => deIngreso.get(c.id)!.inicial)
    .map((c): ItemServicio => {
      const d = deIngreso.get(c.id)!.desdeElIngreso;
      return {
        clave: c.id, alumnoId: c.id, nombre: c.nombre, dias: d, cuando: cuandoEs(d), ...contactoDe(c),
        detalle: `${completo.get(c.id) ? `Completó la reserva el ${formatoDia(completo.get(c.id)!, hoy)}` : `Entró el ${formatoDia(c.inicio, hoy)}`}${c.enReserva ? " · reserva" : ""}${c.plan ? ` · ${c.plan}` : ""} · falta la bienvenida`,
        /* El día que entra todavía está a tiempo; desde el día siguiente, tarde. */
        tono: d >= 1 ? "rojo" : "ambar",
      };
    });
  const semanal = enSeguimiento.filter((c) => !c.enReserva && deIngreso.get(c.id)!.semanal)
    .map((c): ItemServicio => {
      const d = deIngreso.get(c.id)!.desdeElInicio - DIA_CONTACTO_SEMANAL;
      return {
        clave: c.id, alumnoId: c.id, nombre: c.nombre, dias: d, cuando: cuandoEs(d), ...contactoDe(c),
        detalle: `Cumplió la semana el ${formatoDia(sumarDias(c.inicioReal || c.inicio, DIA_CONTACTO_SEMANAL), hoy)}${c.ultimoContacto ? ` · último contacto el ${formatoDia(c.ultimoContacto, hoy)}` : ""} · falta el contacto semanal`,
        tono: d >= 2 ? "rojo" : "ambar",
      };
    });
  const enIngreso = new Set([...nuevos, ...semanal].map((i) => i.clave));

  /* ---------- Seguimiento 20D (los que ya pasaron el ingreso) ---------- */
  const contactar = enSeguimiento.filter((c) => (c.situacion === "vencido" || c.situacion === "hoy") && !vuelve.has(c.id) && !enIngreso.has(c.id)).map((c): ItemServicio => ({
    clave: c.id, alumnoId: c.id, nombre: c.nombre, dias: c.atraso, cuando: cuandoEs(c.atraso), ...contactoDe(c),
    detalle: `${c.ultimoContacto ? `Último contacto el ${formatoDia(c.ultimoContacto, hoy)}` : "Sin contacto registrado"}${c.egreso && c.egreso < hoy ? ` · contrato vencido el ${formatoDia(c.egreso, hoy)}` : ""}${c.intentos > 0 ? ` · ${c.intentos} ${c.intentos === 1 ? "intento" : "intentos"} sin respuesta` : ""}`,
    tono: tonoPorDias(c.atraso, 7),
  }));

  /* ---------- Esperan la venta del closer (lib/alumnos.ts → ventaPendienteDe) ----------
     Lili los dio de alta porque compraron y el closer todavía no cargó la venta. Se van de la lista solos cuando la carga. */
  const esperanVenta = clientes.flatMap((c): ItemServicio[] => {
    const v = c.alumno.estado === "activo" ? ventaPendienteDe(c.alumno) : null;
    if (!v) return [];
    const d = diasEntre(diaDeNegocio(v.desde), hoy);
    return [{
      clave: c.id, alumnoId: c.id, nombre: c.nombre, dias: d, cuando: cuandoEs(d), ...contactoDe(c),
      detalle: `Lo diste de alta el ${formatoDia(diaDeNegocio(v.desde), hoy)} · falta que ${v.closer || "el closer"} cargue la venta`,
      tono: d >= 3 ? "rojo" : d >= 1 ? "ambar" : "neutro",
    }];
  });

  /* ---------- Bajas por falta de pago (lib/bajas-falta-de-pago.ts; Liliana, 23/11) ----------
     Un closer marcó «Pido la baja por falta de pago» en una cuota vencida. Queda acá hasta que Lili lo pasa a Outboarding (o el
     alumno paga, o el closer saca la marca): con los accesos de la app ya sacados solos, o para hacer el outboarding a mano. */
  const bajas = pedidosDeBaja(e).flatMap((b): ItemServicio[] => {
    const alumno = alumnoDeVenta(e, b.venta);
    const cliente = alumno ? clientes.find((c) => c.id === alumno.id) : undefined;
    if (alumno && bajaResuelta(cliente?.followUp, alumno.estado)) return [];
    const dia = diaDeNegocio(b.en);
    const d = diasEntre(dia, hoy);
    const producto = e.productos.find((p) => p.id === b.venta.productoId)?.nombre;
    const cuotas = b.cuotas.map((c) => (c.esReserva ? "la reserva" : `la cuota ${c.numero}`));
    const deQue = `${cuotas.length > 1 ? `${cuotas.slice(0, -1).join(", ")} y ${cuotas[cuotas.length - 1]}` : cuotas[0]}${producto ? ` de ${producto}` : ""}`;
    return [{
      clave: `baja|${b.venta.id}`, alumnoId: alumno?.id, nombre: cliente?.nombre || alumno?.nombre || b.venta.contactoNombre || "Sin nombre",
      ...(cliente ? contactoDe(cliente) : {}), dias: d, cuando: cuandoEs(d),
      /* Primero qué hay que hacer (el renglón se corta; el texto entero queda al pasar el mouse), después quién y por qué. */
      detalle: `${alumno ? queFaltaDeLaBaja(b.hecho) : "Sin ficha de alumno: outboarding a mano"} · ${b.automatica ? "baja automática por 30 días sin pagar" : `lo pidió ${b.pidio}`} el ${formatoDia(dia, hoy)} · no pagó ${deQue} (${money(b.debe, b.venta.moneda || "USD", 0)})${b.nota ? ` · «${b.nota}»` : ""}`,
      /* El día que lo piden todavía está a tiempo; desde el segundo día, tarde. */
      tono: d >= 2 ? "rojo" : "ambar",
    }];
  });

  /* ---------- Pagaron estando afuera (lib/reanudar-accesos.ts; Liliana, 27/11) ----------
     Estaba en Outboarding (o de baja), se cargó el pago de una cuota que ya estaba vencida y ya no debe nada vencido: si vuelve,
     «Reanudar accesos» en su ficha. Sale de acá cuando se lo reanuda (deja de estar afuera) o a los 30 días del pago. */
  const cuotasDeVenta = new Map<ID, Cuota[]>();
  for (const q of e.cuotas) cuotasDeVenta.set(q.ventaId, [...(cuotasDeVenta.get(q.ventaId) ?? []), q]);
  const pagosDeCuota = new Map<ID, Pago[]>();
  for (const p of e.pagos ?? []) pagosDeCuota.set(p.cuotaId, [...(pagosDeCuota.get(p.cuotaId) ?? []), p]);
  const reanudar = clientes.flatMap((c): ItemServicio[] => {
    if (!c.venta || !estaAfuera(c.followUp, c.alumno.estado)) return [];
    const cuotas = cuotasDeVenta.get(c.venta.id) ?? [];
    const pagos = cuotas.flatMap((q) => pagosDeCuota.get(q.id) ?? []);
    const p = pedidoDeReanudar({ followUp: c.followUp, estadoAlumno: c.alumno.estado, venta: c.venta, cuotas, pagos, fin: c.egreso, ahora });
    if (!p) return [];
    const d = diasEntre(p.pagoEl, hoy);
    return [{
      clave: `reanudar|${c.id}`, alumnoId: c.id, nombre: c.nombre, ...contactoDe(c), dias: d, cuando: cuandoEs(d),
      /* Primero qué hay que hacer (el renglón se corta), después por qué. */
      detalle: `Reanudale los accesos · pagó ${queCuota(p.cuota)} el ${formatoDia(p.pagoEl, hoy)} (vencía el ${formatoDia(p.vencia, hoy)}) y ya no debe nada vencido · ${esOutboarding(c.followUp) ? "está en Outboarding" : "está de baja"}`,
      tono: d >= 2 ? "rojo" : "ambar",
    }];
  });

  /* ---------- El contrato por vencer (renovar o dar de baja) ---------- */
  /* La reserva no arrancó: no hay contrato que renovar (aunque tenga un egreso cargado a mano). */
  /* Lo que se está haciendo con un vencido, en la línea de la lista (Liliana, 11/12). */
  const queSeHace = (v: EstadoDelContrato) => (v.id === "garantia" ? " · garantía extendida" : v.id === "seguimiento" ? " · en seguimiento para agendar llamada" : "");
  const renovar = activos.filter((c) => !c.enReserva && c.egreso && diasEntre(hoy, c.egreso) <= DIAS_PARA_RENOVAR).map((c): ItemServicio => {
    const quedan = diasEntre(hoy, c.egreso as string);
    return {
      clave: c.id, alumnoId: c.id, nombre: c.nombre, ...contactoDe(c),
      /* Para ordenar: lo ya vencido arriba. */
      dias: quedan, cuando: cuandoEs(-quedan), vigencia: c.vigencia.id,
      detalle: quedan < 0 ? `Terminó el ${formatoDia(c.egreso, hoy)}${queSeHace(c.vigencia) || " y sigue activo: ¿renueva o baja?"}` : `Termina el ${formatoDia(c.egreso, hoy)}: hay que hablar para renovar`,
      /* La garantía extendida y el seguimiento ya están resueltos por ahora: no son urgentes. */
      tono: quedan < 0 ? (c.vigencia.id === "vencido" ? "rojo" : "ambar") : quedan <= 7 ? "ambar" : "neutro",
    };
  });
  for (const c of vencidosHaceRato) {
    const fin = c.egreso ?? sumarMeses(c.inicio as string, DURACION_POR_DEFECTO);
    const quedan = diasEntre(hoy, fin);
    renovar.push({
      clave: c.id, alumnoId: c.id, nombre: c.nombre, ...contactoDe(c), dias: quedan, cuando: cuandoEs(-quedan),
      vigencia: c.vigencia.id === "sinFecha" ? "vencido" : c.vigencia.id, tono: c.vigencia.id === "garantia" || c.vigencia.id === "seguimiento" ? "ambar" : "rojo",
      detalle: `${c.egreso ? `Terminó el ${formatoDia(fin, hoy)}` : `Sin fecha de egreso: arrancó el ${formatoDia(c.inicio, hoy)}`}${queSeHace(c.vigencia) || " y sigue activo, con acceso: ¿renueva o baja?"}`,
    });
  }

  /* ---------- Resells ---------- */
  const resells = filasResells(e);
  const ahoraMs = ahora.getTime();
  const sinCierre: ItemServicio[] = resells
    .filter((f) => resellAbierto(f.resell, ahoraMs))
    .map((f): ItemServicio => {
      const d = diasEntre(f.dia, hoy);
      const cliente = f.alumno ? clientes.find((c) => c.id === f.alumno?.id) : undefined;
      return {
        clave: f.id, alumnoId: f.alumno?.id, nombre: f.resell.nombre || f.alumno?.nombre || f.resell.email || "Sin nombre", dias: d, cuando: cuandoEs(d),
        ...(cliente ? contactoDe(cliente) : {}),
        telefono: cliente?.telefono || f.resell.telefono || undefined, email: cliente?.email || f.resell.email || undefined,
        detalle: `${esDeTestimonio(f.resell) ? "Testimonio" : "Llamada"} del ${formatoDia(f.dia, hoy)}${f.resell.closer ? ` con ${f.resell.closer}` : ""} · falta ${faltaDeLaLlamada(f.resell).join(" y ")}`,
        tono: d >= DIAS_PARA_CERRAR_RESELL ? "rojo" : "ambar",
      };
    });

  /* ---------- Testimonios ---------- */
  const filasTes = filasTestimonios(e, clientes);
  const porAgendar: ItemServicio[] = [];
  const sinLink: ItemServicio[] = [];
  for (const f of filasTes) {
    const t = f.testimonio;
    const nombre = f.nombre || "Alumno sin ficha";
    /* Dijo que no, o la llamada no se concretó: no queda nada por agendar ni por pedirle (Lili, 19/11). */
    if (testimonioNoSeGraba(t.followUp, t.estadoVideo)) continue;
    /* Quedó sin agendar y el alumno se dio de baja: ya no se graba (Lili, 30/11). */
    if (f.deBaja) continue;
    const grabado = Boolean(t.fechaGrabacion) && String(t.fechaGrabacion) <= hoy;
    /* Grabado y sin completar (Lili, 19/11: «hasta que no esté completo, que quede como una tarea pendiente»): el link, el resultado del resell,
       su situación previa y actual y el follow-up. Lo de antes de octubre sólo se reclama por el link, como siempre. */
    const falta = faltaDelTestimonio(t, hoy);
    const queFalta = falta.length ? falta.map((x) => (x === "el link de la grabación" ? "el link del video" : x)) : grabado && !t.link.trim() ? ["el link del video"] : [];
    if (grabado && queFalta.length) {
      const d = diasEntre(String(t.fechaGrabacion), hoy);
      sinLink.push({
        clave: `${t.id}:link`, alumnoId: f.cliente?.id, nombre, dias: d, cuando: cuandoEs(d), ...(f.cliente ? contactoDe(f.cliente) : {}),
        detalle: `Grabó el ${formatoDia(String(t.fechaGrabacion), hoy)}${t.conQuien ? ` con ${t.conQuien}` : ""} · falta ${queFalta.join(", ")}${t.estadoVideo && queFalta[0] === "el link del video" ? ` (${t.estadoVideo.toLowerCase()})` : ""}`,
        tono: d >= DIAS_PARA_CERRAR_RESELL ? "rojo" : "ambar",
      });
    } else if (!t.fechaGrabacion && ["no agendada", "pendiente de agendar", ""].includes(sinTildes(t.followUp))) {
      const d = f.cliente ? diasEntre(f.cliente.inicio || hoy, hoy) : 0;
      porAgendar.push({
        clave: `${t.id}:agendar`, alumnoId: f.cliente?.id, nombre, dias: d, cuando: "sin agendar", ...(f.cliente ? contactoDe(f.cliente) : {}),
        detalle: "Falta agendar la llamada de grabación", tono: "ambar",
      });
    }
  }

  /* ---------- Reportes semanales ---------- */
  const reportes = activos.filter((c) => c.reporte.estado === "Inactivo" && !c.pausa && !c.porArrancar && !c.enReserva).map((c): ItemServicio => ({
    clave: c.id, alumnoId: c.id, nombre: c.nombre, dias: c.reporte.semanasSin, ...contactoDe(c),
    cuando: c.reporte.semanasSin ? `${c.reporte.semanasSin} sem` : "inactivo",
    detalle: c.reporte.semanasSin ? `${c.reporte.semanasSin} ${c.reporte.semanasSin === 1 ? "semana" : "semanas"} sin mandar el reporte` : "Marcado como inactivo en su reporte",
    tono: "rojo",
  }));

  /* ---------- Contratos sin firmar ----------
     El que ya recibió el contrato y no lo firmó aparece desde el día en que se mandó, para hacerle el seguimiento (Lili,
     23/10: Santiago Bancalari lo abrió el 22/10 y no estaba); a los 3 días queda en rojo. Sin contrato mandado, como
     antes: a los 3 días de empezar, salvo que ya tenga un contrato firmado (se lee de los contratos, no de la ficha). «No se
     realizaba contrato» (cargado o sugerido para las reservas y el Downsell viejos) no es un contrato pendiente. */
  const alumnoDeLaVenta = new Map(e.alumnos.filter((a) => a.ventaId).map((a) => [a.ventaId!, a.id] as const));
  const alumnoDe = (p: ContratoPendiente) => p.alumnoId ?? (p.ventaId ? alumnoDeLaVenta.get(p.ventaId) : undefined);
  /* Los firmados de cada alumno, y de cuándo es el último envío firmado: un envío abierto anterior a uno firmado quedó atrás (se
     volvió a mandar y se firmó el nuevo), ya no hay nada que firmar. */
  const firmados = new Map<ID, ContratoPendiente[]>();
  for (const p of pendientes) {
    if (p.estado !== "firmado") continue;
    const id = alumnoDe(p);
    if (id) firmados.set(id, [...(firmados.get(id) ?? []), p]);
  }
  const mandado = new Map<ID, ContratoPendiente & { enviadoEn: string }>();
  for (const p of [...pendientes].sort((x, y) => (y.enviadoEn ?? "").localeCompare(x.enviadoEn ?? ""))) {
    if (p.estado === "firmado") continue;
    const id = alumnoDe(p);
    if (!id || !p.enviadoEn || mandado.has(id)) continue;
    if ((firmados.get(id) ?? []).some((f) => (f.enviadoEn ?? "") >= p.enviadoEn!)) continue;
    mandado.set(id, { ...p, enviadoEn: p.enviadoEn });
  }
  const contratos = activos.filter((c) => c.contrato !== "Firmado" && c.contrato !== NO_SE_HACIA_CONTRATO
    && (mandado.has(c.id) || (c.inicio && diasEntre(c.inicio, hoy) >= DIAS_PARA_FIRMAR && !firmoLoQueLeToca(firmados.get(c.id), c.enReserva)))).map((c): ItemServicio => {
    const m = mandado.get(c.id);
    if (m) {
      const enviado = diaDeNegocio(m.enviadoEn);
      const d = diasEntre(enviado, hoy);
      return {
        clave: c.id, alumnoId: c.id, nombre: c.nombre, dias: d, cuando: cuandoEs(d), ...contactoDe(c),
        detalle: `Le mandamos el contrato el ${formatoDia(enviado, hoy)} · ${m.vistoEn ? `lo abrió el ${formatoDia(diaDeNegocio(m.vistoEn), hoy)} y no lo firmó` : "todavía no lo abrió"}`,
        tono: d >= DIAS_PARA_FIRMAR ? "rojo" : "ambar",
      };
    }
    const d = diasEntre(c.inicio, hoy);
    return {
      clave: c.id, alumnoId: c.id, nombre: c.nombre, dias: d, cuando: cuandoEs(d), ...contactoDe(c),
      detalle: `Empezó el ${formatoDia(c.inicio, hoy)} · falta firmar el contrato${c.estadoContrato ? ` (${c.estadoContrato.toLowerCase()})` : ""}`,
      tono: d >= 14 ? "rojo" : "ambar",
    };
  });

  const secciones: SeccionServicio[] = [
    seccion({ id: "bajas", titulo: "Bajas por falta de pago", corto: "Bajas", vacio: "Ningún closer pidió una baja por falta de pago.", regla: "Un closer marcó «Pido la baja por falta de pago» en una cuota vencida. Si tiene accesos que dio la app, se los sacamos solos en la pasada de cada hora; si no, el outboarding es a mano. Queda acá hasta que lo pases a Outboarding (o pague, o el closer saque la marca).", verTodos: { texto: "Ver Clientes del programa", href: "/alumnos?seccion=clientes" } }, bajas, masViejoPrimero),
    seccion({ id: "reanudar", titulo: "Pagaron estando afuera", corto: "Volvieron", vacio: "Nadie en Outboarding se puso al día con los pagos.", regla: "Estaba en Outboarding (o de baja), se cargó el pago de una cuota atrasada y ya no debe nada vencido. Si vuelve, en su ficha → Accesos tocá «Reanudar accesos»: vuelve a activo con las mismas fechas, le damos los accesos y te queda el mensaje para mandarle. Sale de acá cuando lo reanudás (o a los 30 días del pago).", verTodos: { texto: "Ver Clientes del programa", href: "/alumnos?seccion=clientes" } }, reanudar, masViejoPrimero),
    seccion({ id: "nuevos", titulo: "Alumnos nuevos", corto: "Nuevos", vacio: "No entró nadie nuevo sin su bienvenida.", regla: `Día 1: el día que entra se le da la bienvenida y se hace el primer contacto (también las reservas). Queda acá hasta que se lo contacta, hasta ${DIAS_NUEVO} días después de entrar.`, verTodos: { texto: "Ver Clientes del programa", href: "/alumnos?seccion=clientes" } }, nuevos, masViejoPrimero),
    seccion({ id: "semanal", titulo: "Contacto semanal", corto: "Semanal", vacio: "Nadie cumplió la primera semana sin su contacto.", regla: `Día ${DIA_CONTACTO_SEMANAL}: a los ${DIA_CONTACTO_SEMANAL} días de haber arrancado se le hace el seguimiento de la primera semana. Las reservas esperan a pagar lo que falta.`, verTodos: { texto: "Ver Clientes del programa", href: "/alumnos?seccion=clientes" } }, semanal, masViejoPrimero),
    seccion({ id: "contactar", titulo: "Seguimiento 20D", corto: "20D", regla: "Después del día 1 y del día 7, se los contacta cada 20 días desde el último contacto: su próximo seguimiento ya venció o toca hoy. Entran todos los activos, también los que tienen el contrato vencido.", vacio: "Nadie para el seguimiento de hoy. La lista se llena a medida que vencen los 20 días de cada alumno.", verTodos: { texto: "Ver la lista completa", href: "/alumnos?seccion=hoy" } }, contactar, masViejoPrimero),
    seccion({ id: "vuelven", titulo: "Arrancan o retoman", corto: "Retoman", regla: "Termina su demora de inicio o su pausa, o llega la fecha de inicio de su contrato: hablale para que arranque.", vacio: "Nadie arranca ni retoma en estos días.", verTodos: { texto: "Ver Clientes del programa", href: "/alumnos?seccion=clientes" } }, vuelven, masViejoPrimero),
    seccion({ id: "esperanVenta", titulo: "Esperan la venta del closer", corto: "Sin venta", regla: "Los diste de alta antes de que el closer cargara la venta: se unen solos cuando la carga. A los 3 días queda en rojo: avisale al closer.", vacio: "Todos los alumnos tienen su venta cargada.", verTodos: { texto: "Ver Clientes del programa", href: "/alumnos?seccion=clientes" } }, esperanVenta, masViejoPrimero),
    seccion({ id: "renovar", titulo: "Se les termina el contrato", corto: "Renovar", vacio: "Ningún contrato por vencer en los próximos 30 días.", regla: `Les quedan ${DIAS_PARA_RENOVAR} días o menos, o ya terminó y siguen activos (aunque haya sido hace meses: siguen con acceso y cuentan como en servicio): renovar o dar de baja.`, porPrograma: partesPorPrograma(renovar), porVigencia: partesPorVigencia(renovar), verTodos: { texto: "Ver Clientes del programa", href: "/alumnos?seccion=clientes" } }, renovar, masCercanoPrimero),
    seccion({ id: "resells", titulo: "Resells y testimonios sin cierre", corto: "Resells", vacio: "Todos los resells y testimonios ya tienen su resultado.", regla: `La llamada ya pasó y quien la tomó no cargó cómo salió (si grabó el testimonio y el link, si compró). Le aparece en su panel hasta que lo cargue; a los ${DIAS_PARA_CERRAR_RESELL} días queda en rojo.`, verTodos: { texto: "Ver la agenda de resells", href: "/alumnos?seccion=resells" } }, sinCierre, masViejoPrimero),
    seccion({ id: "testimonios", titulo: "Testimonios", corto: "Testimonios", vacio: "No hay testimonios pendientes.", regla: "Grabaron y les falta algo (el link del video, el resultado del resell, su situación previa y actual o el follow-up), o falta agendar la llamada de grabación. Quedan acá hasta que estén completos. El que quedó sin agendar de un alumno dado de baja no cuenta: ya no se graba.", verTodos: { texto: "Ver testimonios", href: "/alumnos?seccion=testimonios" } }, [...sinLink, ...porAgendar], masViejoPrimero),
    seccion({ id: "reportes", titulo: "Dejaron de reportar", corto: "Reportes", vacio: "Todos al día con su reporte semanal.", regla: "Tres semanas o más sin mandar el reporte semanal.", verTodos: { texto: "Ver los formularios", href: "/reportes" } }, reportes, masViejoPrimero),
    seccion({ id: "contratos", titulo: "Contrato sin firmar", corto: "Contratos", vacio: "Todos los contratos están firmados.", regla: `Les mandamos el contrato y no lo firmaron (a los ${DIAS_PARA_FIRMAR} días, en rojo), o empezaron hace ${DIAS_PARA_FIRMAR} días o más sin firmarlo.`, verTodos: { texto: "Ver Clientes del programa", href: "/alumnos?seccion=clientes" } }, contratos, masViejoPrimero),
  ];

  /* La revisión de CV y LinkedIn, para que Lili sepa en qué anda Aldana sin preguntarle. */
  const cvs = e.revisionesCv ?? [];
  const abiertos = cvs.filter((r) => ["en proceso", "esperando cliente", "segunda ronda", "con yari"].includes(sinTildes(r.estado)));
  const porEstado = new Map<string, number>();
  for (const r of abiertos) porEstado.set(r.estado, (porEstado.get(r.estado) ?? 0) + 1);

  const urgentes = secciones.reduce((n, s) => n + s.rojos, 0);
  /* ---------- La cartera y los números ---------- */
  const renov = renovacionesPorAlumno(e);
  const cartera = clientes.map((c): FilaCartera => ({
    id: c.id, nombre: c.nombre, programa: c.programas.join(" · "), followUp: c.followUp, etapa: etapaDelFollowUp(c.followUp),
    estadoAlumno: c.estadoAlumno, enServicio: enServicio.has(c.id), inicio: c.inicio, egreso: c.egreso, ultimoContacto: c.ultimoContacto,
    diasDeContacto: diasDeContactoDe(c.seg), vigencia: c.vigencia,
    compras: renov.get(c.id)?.compras.length ?? 0, renovaciones: renov.get(c.id)?.renovaciones.length ?? 0,
    proximo: c.situacion === "fuera" || c.situacion === "reserva" ? "" : c.proximo, atraso: c.atraso, reporte: c.reporte.estado, telefono: c.telefono, email: c.email, pais: c.pais,
  }));
  const conReporte = activos.filter((c) => c.reporte.estado !== "Sin datos");
  const renovadas = numerosDeRenovacion(renov, hoy);
  const numeros: NumerosDeServicio = {
    enServicio: enServicio.size,
    reportando: { si: conReporte.filter((c) => c.reporte.estado !== "Inactivo").length, de: conReporte.length },
    contactados30: { si: enSeguimiento.filter((c) => c.ultimoContacto && diasEntre(c.ultimoContacto, hoy) <= 30).length, de: enSeguimiento.length },
    casosDeExito: (e.testimonios ?? []).length,
    casosDeExitoAlumnos: new Set((e.testimonios ?? []).map((t) => t.alumnoId)).size,
    testimoniosConVideo: (e.testimonios ?? []).filter((t) => String((t as { link?: string }).link ?? "").trim()).length,
    renovaron: renovadas.alumnos,
    renovacionesMes: renovadas.esteMes,
  };

  return {
    hoy, activos: enServicio.size, reservas, enOutboarding, desactualizados, secciones, urgentes, cartera, numeros,
    cvs: { enCurso: abiertos.length, porEstado: [...porEstado].map(([estado, n]) => ({ estado, n })).sort((a, b) => b.n - a.n), sinAlumno: cvs.filter((r) => !r.alumnoId).length },
  };
}

/* ---------- La Cartera como tabla ----------
   Con el mismo armazón que Clientes, Testimonios, Resells y CVs (components/cs/TablaCs): cada título filtra como un Excel y
   ordena, la tabla corre adentro de su tarjeta con el encabezado fijo y va de a 50 por hoja, las columnas se eligen y todo viaja
   en el link (Juan Cruz, 21/10: «que tenga deslizante y hojas, igual que todas las otras tablas»). Un renglón es un alumno de la
   cartera o, con una lista de «Para hoy» elegida, una tarea de esa lista (con qué pasa y cuándo). */
export interface RenglonCartera {
  id: string;
  /* El alumno, para abrir su ficha. Un resell cuyo mail no es de un alumno no lo tiene. */
  alumnoId?: ID;
  nombre: string;
  programa: string;
  fila?: FilaCartera;
  item?: ItemServicio;
}

export type ClaveCartera =
  | "nombre" | "programa" | "detalle" | "cuando" | "followUp" | "etapa" | "estado" | "inicio" | "egreso" | "ultimoContacto" | "proximo"
  | "reporte" | "telefono" | "email" | "vigencia" | "compras";

const etapaDe = (r: RenglonCartera) => ETAPAS_DEL_ALUMNO.find((x) => x.id === r.fila?.etapa);

export const COLUMNAS_CARTERA: ColumnaCs<RenglonCartera, ClaveCartera>[] = [
  { clave: "nombre", titulo: "Alumno", grupo: "Alumno", valores: (r) => uno(r.nombre), orden: (r) => sinTildes(r.nombre), ancho: 240 },
  { clave: "programa", titulo: "Programa", grupo: "Alumno", valores: (r) => varios(r.programa.split(" · ").filter(Boolean)), ancho: 150 },
  { clave: "detalle", titulo: "Qué pasa", grupo: "Para hoy", ayuda: "Lo que lo trajo a la lista de «Para hoy»", valores: (r) => uno(r.item?.detalle), ancho: 340 },
  { clave: "cuando", titulo: "Cuándo", grupo: "Para hoy", valores: (r) => uno(r.item?.cuando), orden: (r) => r.item?.dias ?? "", numerica: true, ancho: 110 },
  { clave: "followUp", titulo: "Follow up", grupo: "Seguimiento", valores: (r) => uno(r.fila?.followUp),
    orden: (r) => `${String(ETAPAS_DEL_ALUMNO.findIndex((x) => x.id === r.fila?.etapa)).padStart(2, "0")} ${sinTildes(r.fila?.followUp || "~")}`, ancho: 170 },
  { clave: "etapa", titulo: "Etapa", grupo: "Seguimiento", ayuda: "La etapa del recorrido, según su Follow Up", valores: (r) => uno(etapaDe(r)?.label), ancho: 140 },
  { clave: "estado", titulo: "Estado del alumno", grupo: "Seguimiento", valores: (r) => uno(r.fila?.estadoAlumno), ancho: 140 },
  { clave: "inicio", titulo: "Inicio", grupo: "Fechas", valores: (r) => uno(r.fila?.inicio), fecha: true, ancho: 100 },
  { clave: "egreso", titulo: "Vence", grupo: "Fechas", valores: (r) => uno(r.fila?.egreso), fecha: true, ancho: 104 },
  { clave: "ultimoContacto", titulo: "Último contacto", grupo: "Fechas", valores: (r) => uno(r.fila?.ultimoContacto), fecha: true, ancho: 130 },
  { clave: "proximo", titulo: "Próximo", grupo: "Fechas", ayuda: "Cuándo le toca el próximo contacto de seguimiento", valores: (r) => uno(r.fila?.proximo), fecha: true, ancho: 104 },
  { clave: "reporte", titulo: "Reporte", grupo: "Seguimiento", valores: (r) => uno(r.fila?.reporte), ancho: 130 },
  { clave: "vigencia", titulo: "Estado del contrato", grupo: "Seguimiento", ayuda: "Vigente, garantía extendida, en seguimiento para agendar llamada, vencido sin definir o finalizado",
    valores: (r) => uno(r.fila?.vigencia.texto), ancho: 230 },
  { clave: "compras", titulo: "Compras", grupo: "Alumno", ayuda: "Compras de un programa: con más de una, renovó o hizo un upgrade",
    valores: (r) => uno(r.fila ? String(r.fila.compras) : ""), orden: (r) => r.fila?.compras ?? "", numerica: true, ancho: 100 },
  { clave: "telefono", titulo: "Teléfono", grupo: "Contacto", valores: (r) => uno(r.fila?.telefono || r.item?.telefono), ancho: 190 },
  { clave: "email", titulo: "Mail", grupo: "Contacto", valores: (r) => uno(r.fila?.email || r.item?.email), ancho: 220 },
];

export const MOTOR_CARTERA = crearMotor(COLUMNAS_CARTERA, "car");
export const VISIBLES_CARTERA: ClaveCartera[] = ["nombre", "programa", "followUp", "inicio", "egreso", "vigencia", "ultimoContacto", "proximo", "telefono"];
export const VISIBLES_LISTA: ClaveCartera[] = ["nombre", "programa", "detalle", "cuando", "telefono"];
/* Sin orden elegido: la cartera por fecha de ingreso, del más nuevo al más viejo (Lili, 22/10); una lista, en el suyo (lo más
   atrasado primero). */
export const ORDEN_CARTERA: OrdenCs<ClaveCartera>[] = [{ clave: "inicio", desc: true }, { clave: "nombre", desc: false }];
export const ORDEN_LISTA: OrdenCs<ClaveCartera>[] = [];
export const ORDEN_ETAPAS_CARTERA = { etapa: ETAPAS_DEL_ALUMNO.map((x) => x.label) };

export function coincideCartera(r: RenglonCartera, q: string): boolean {
  const t = sinTildes(q.trim());
  if (!t) return true;
  return [r.nombre, r.programa, r.fila?.followUp, r.fila?.telefono, r.fila?.email, r.item?.detalle, r.item?.telefono, r.item?.email]
    .some((x) => sinTildes(x ?? "").includes(t));
}

/** Los renglones de la cartera: los de la lista elegida o los alumnos de la base (en servicio o todos), de una etapa si se eligió. */
/* ---------- Follow Ups fijados ----------
   Lili (23/10): «poder fijar en mi panel alumnos con el Follow Up No contestan / Agendar para resell». Cada uno fija los
   que quiere (lib/preferencias, por usuario); de entrada, esos dos. */
export const FIJADOS_POR_DEFECTO = ["No contesta", "Agendar para resell"];

/** El mismo Follow Up sin mirar mayúsculas ni tildes («AGENDA PARA RESELL» del Airtable se pasó a «Agendar para resell»). */
export const mismoFollowUp = (a: string | null | undefined, b: string | null | undefined): boolean =>
  sinTildes(a ?? "") !== "" && sinTildes(a ?? "") === sinTildes(b ?? "");

/** Lo guardado: una lista de textos cortos, sin repetidos ni vacíos (null si no es eso). */
export function validarFijados(x: unknown): string[] | null {
  if (!Array.isArray(x)) return null;
  const limpios = x.filter((v): v is string => typeof v === "string").map((v) => v.trim().slice(0, 60)).filter(Boolean);
  return limpios.filter((v, i) => limpios.findIndex((w) => mismoFollowUp(v, w)) === i).slice(0, 12);
}

/** `contactadoEl` (aaaa-mm-dd): sólo los que se contactaron ese día (Lili, 24/10: contacta a diez, y después vuelve a cargar
    cómo fue cada charla y su Follow Up sin tener que anotarse a quién le habló). Cada día cuenta por separado: contactar hoy a alguien
    que también se contactó ayer no lo saca de ayer (Liliana, 11/12). */
export const contactadosElDia = (cartera: readonly FilaCartera[], dia: string): number => cartera.filter((f) => f.diasDeContacto.includes(dia)).length;

export function renglonesCartera(cartera: readonly FilaCartera[], lista?: SeccionServicio, etapa?: EtapaAlumnoId, followUp?: string, contactadoEl?: string, soloRenovaron = false): RenglonCartera[] {
  if (lista) {
    const porId = new Map(cartera.map((f) => [f.id, f] as const));
    return lista.items.map((i) => {
      const fila = i.alumnoId ? porId.get(i.alumnoId) : undefined;
      return { id: i.clave, alumnoId: i.alumnoId, nombre: i.nombre, programa: fila?.programa || i.programa || "", fila, item: i };
    });
  }
  return cartera.filter((f) => (!etapa || f.etapa === etapa) && (!followUp || mismoFollowUp(f.followUp, followUp))
    && (!contactadoEl || f.diasDeContacto.includes(contactadoEl)) && (!soloRenovaron || f.renovaciones > 0))
    .map((f) => ({ id: f.id, alumnoId: f.id, nombre: f.nombre, programa: f.programa, fila: f }));
}
