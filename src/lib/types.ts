/* Apicanta ERP — modelo de dominio.
   Todo lo que el negocio necesita seguir: leads, pipeline, agenda, webinars,
   alumnos, marketing, finanzas y metas. Cada entidad es editable y extensible. */

import type { Programa } from "./programas";
import type { ConfigBienvenida } from "./bienvenida-alumno";

export type ID = string;

export type Moneda = "USD" | "ARS";

/* ---------- Config editable ---------- */

export type TipoCampo =
  | "texto"
  | "texto-largo"
  | "numero"
  | "moneda"
  | "fecha"
  | "seleccion"
  | "booleano"
  | "email"
  | "telefono"
  | "url";

export interface CampoPersonalizado {
  id: ID;
  entidad: EntidadNombre;
  nombre: string;
  clave: string;
  tipo: TipoCampo;
  opciones?: string[];
  requerido: boolean;
  ayuda?: string;
}

export type EntidadNombre =
  | "contacto"
  | "lead"
  | "alumno"
  | "sesion"
  | "webinar"
  | "campania"
  | "transaccion";

export interface Etapa {
  id: ID;
  nombre: string;
  /* Variante visual del Badge del design system */
  variante: "info" | "brand" | "accent" | "warning" | "success" | "danger" | "neutral";
  /* Probabilidad de cierre, para el forecast ponderado */
  probabilidad: number;
  esGanada?: boolean;
  esPerdida?: boolean;
  orden: number;
}

/* El pipeline de SERVICIO: por dónde pasa un alumno desde que compra hasta
   que termina (venta nueva, onboarding, en servicio...). Es otro tablero que
   el de ventas: acá no hay probabilidad de cierre, la venta ya se cerró.
   Tabla `etapas_servicio`. */
export interface EtapaServicio {
  id: ID;
  nombre: string;
  /* La misma paleta de variantes que el Badge, para pintar igual que las
     etapas de ventas. */
  color: Etapa["variante"];
  orden: number;
  creadoEn: string;
}

/* ---------- Leads ---------- */

/* Conversacional es el corte que importa: abajo de eso no puede dar una
   entrevista en USA, y esa es toda la propuesta del programa. */
export type NivelIngles = "ninguno" | "basico" | "intermedio" | "conversacional" | "nativo";

export interface Lead {
  id: ID;
  /* La persona. Por ahora el lead conserva ademas su copia de nombre, email,
     telefono, pais e ingles: sacarlos de una rompe ocho pantallas. El contacto
     es la fuente de verdad desde ahora; la copia se limpia despues. */
  contactoId?: ID;
  nombre: string;
  email: string;
  telefono?: string;
  pais?: string;
  fuente: string;
  campania?: string;
  /* Lo que Yari mira para calificar a alguien de Hackear IT: si puede
     sostener una entrevista en ingles y cuanto lleva programando. El backend
     real ya los tiene como `english_level` y `years_experience`; se usan los
     mismos conceptos para no divergir el dia que se unifiquen. */
  inglesNivel?: NivelIngles;
  aniosExperiencia?: number;
  etapaId: ID;
  monto: number;
  moneda: Moneda;
  responsable: string;
  notas?: string;
  etiquetas: string[];
  webinarId?: ID;
  creadoEn: string;
  actualizadoEn: string;
  extra: Record<string, unknown>;
}

/* ---------- Contactos ----------

   La PERSONA. Un lead es una oportunidad sobre un contacto: "un contacto
   pudo no haber sido lead, pero un lead es contacto".

   Separarlos permite lo que hoy no se puede: saber de que anuncio vino
   alguien. El origen es de la persona, no de la oportunidad — si vuelve seis
   meses despues y se abre un lead nuevo, sigue habiendo venido de aquel
   anuncio.

   Los canales son los cuatro que ya existen en el backend real
   (`contacts.origin_channel`, lleno al 100%): webinar, vsl, setter y otro. No
   se inventa una taxonomia nueva ni se deduce de los UTMs — el dato ya viene
   clasificado. */

export type CanalOrigen = "webinar" | "vsl" | "setter" | "otro";

export interface Contacto {
  id: ID;
  nombre: string;
  email: string;
  telefono?: string;
  pais?: string;
  /* La calificacion es de la persona, no de la oportunidad. */
  inglesNivel?: NivelIngles;
  aniosExperiencia?: number;
  /* De donde vino. `origenAdId` apunta al anuncio de la jerarquia de Meta y
     es el vinculo fuerte: un id real, no un texto que alguien escribio. Los
     UTMs son el respaldo y el detalle — de las agendas de Calendly llegan
     `utm_source`, `utm_medium` y `utm_content` al 100%, pero `utm_campaign`
     solo en la mitad. */
  origenCanal?: CanalOrigen;
  origenAdId?: ID;
  origenWebinarId?: ID;
  utm?: Record<string, string>;
  /* Del formulario de Calendly, tal cual lo escribió la persona: son texto
     libre ("React y Node", "Universitario", "1200"), no categorías. */
  tecnologias?: string;
  formacion?: string;
  sueldoUsd?: string;
  instagram?: string;
  notas?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
}

/* ---------- Agenda ---------- */

export type EstadoSesion = "agendada" | "hecha" | "no-show" | "cancelada";

export interface Sesion {
  id: ID;
  titulo: string;
  leadId?: ID;
  alumnoId?: ID;
  invitado: string;
  email?: string;
  inicia: string;
  duracionMin: number;
  estado: EstadoSesion;
  tipo: string;
  enlace?: string;
  /* google: la agendó el setter por Google Calendar y entró sola (supabase/agendas-del-setter-de-google.sql). */
  origen: "manual" | "calendly" | "google";
  notas?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
  /* Lo que trae Calendly. `contactoId` es la persona: una llamada es de un
     contacto aunque todavía no tenga una oportunidad abierta. */
  contactoId?: ID;
  canal?: CanalOrigen;
  /* Los UTMs con los que agendó: identifican el embudo (Webinar + fecha,
     Resell, setter, orgánico), no el anuncio. */
  utm?: Record<string, string>;
  /* Las preguntas del formulario de Calendly, tal cual se contestaron. */
  respuestas?: { pregunta: string; respuesta: string }[];
  /* Quién la atiende: el anfitrión del evento en Calendly (el closer). */
  anfitrion?: string;
  calendlyEventoUri?: string;
  calendlyInvitadoUri?: string;
  /* Si la reprogramaron, la llamada de antes. */
  reprogramadaDe?: ID;
  canceladaEn?: string;
  motivoCancelacion?: string;
  /* Lo que carga el equipo en el CRM (Booking Calls), como en el Airtable
     de ventas. El resto de la fila sale de la agenda misma. Se guardan con
     el nombre de la opción, igual que un campo de selección de Airtable. */
  preCall?: string;          // 1° Mje Enviado, 1° Llamada, 2° Mje Enviado…
  estadoPreCall?: string;    // Confirmado, Reagendar, Sin Respuesta
  estadoLlamada?: string;    // Compra Full, Seguimiento Nutrición, Inasistió…
  /* Estado follow-up: a quién se recontactó después de que no vino (o no cerró) y a quién todavía no. Lo carga el setter o el closer
     en el CRM, con las opciones de ajustes.crm (supabase/follow-up.sql). Sin nada cargado, en un no-show dice «Sin recontactar». */
  followUp?: string;         // 1° Mje Enviado, Respondió, Reagendó, Sin respuesta…
  grabacion?: string;        // El link de Fathom
  /* El cierre del día del closer (EOD, lib/eod.ts): si no cerró, por qué,
     si hizo la oferta y para cuándo estima cerrarlo. Cómo terminó lo dice
     el Estado de Llamada (lib/estados.ts). `resultado` es lo que cargaba
     el cierre del día antes de que los estados fueran uno solo: ya no se
     escribe, y se borra cuando la llamada recibe su Estado de Llamada. */
  resultado?: ResultadoLlamada;
  objecion?: string;
  hizoOferta?: boolean;
  cierreEstimado?: string;   // aaaa-mm-dd
  eodEn?: string;            // cuándo se guardó por última vez desde el cierre del día
  eodPor?: string;           // quién
  /* La primera vez que se cargó cada estado, venga de donde venga (el cierre
     del día, la tabla del CRM, la Agenda, la ficha o una venta): es la marca
     confiable con la que se cuentan los strikes (lib/cierre-del-dia.ts). Se
     escribe sola al pasar el estado de vacío a cargado y después no se corre
     ni se borra: cambiar el estado, vaciarlo o borrar la opción no la tocan
     (sólo deshacer la primera carga la saca). Sin la columna
     (supabase/cierre-del-dia.sql) sólo dura lo que la pantalla esté abierta. */
  estadoLlamadaEn?: string;
  estadoPreCallEn?: string;
  /* La puerta del cierre del día: si el estado es de compra, la venta tiene
     que estar cargada para terminar el día; la única salida es avisar que la
     carga otra persona, y eso queda anotado acá (quién lo dijo y cuándo). */
  ventaPorOtro?: { por: string; en: string };
  /* El setter que marcó la agenda como suya desde Mi panel (Daniel, 24/10): la
     venta de esa persona lo toma solo (lib/setter-agendas.ts). La escribe sólo
     marcar_agenda_de_setter() en la base. */
  setterId?: ID;
  setterMarcadoEn?: string;
}

/* Cómo terminó una llamada según el cierre del día de antes: con cierre
   (compró), sin cierre, no se presentó o se reprogramó. */
export type ResultadoLlamada = "compro" | "no-compro" | "no-vino" | "reprogramo";

/* ---------- Webinars ---------- */

export type EstadoWebinar = "borrador" | "programado" | "en-vivo" | "finalizado";

export interface Webinar {
  id: ID;
  titulo: string;
  fecha: string;
  duracionMin: number;
  estado: EstadoWebinar;
  registrados: number;
  asistentes: number;
  /* Pauta de captación. DM Ads y WhatsApp API van aparte. */
  inversion: number;
  /* El tracker de Yari */
  formularios: number;
  grupoWpp: number;
  llamadasVivo: number;
  llamadasPosterior: number;
  llamadasCanceladas: number;
  llamadasInasistidas: number;
  llamadasNoCalificadas: number;
  llamadasCalificadas: number;
  inversionDmAds: number;
  costoWhatsappApi: number;
  enlaceRegistro?: string;
  enlaceReplay?: string;
  /* El vivo o la grabación en YouTube: la ficha del webinar lo embebe y trae
     sus vistas, comentarios y los suscriptores del canal. */
  youtubeUrl?: string;
  /* Cuándo arrancó el pitch de ventas en el vivo: la curva de espectadores
     marca ahí la línea, y se mide cuánta gente se fue desde ese minuto. */
  pitchEn?: string | null;
  notas?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
}

/* ---------- Alumnos ---------- */

/* «equipo»: fue alumno y pasó a trabajar en Apicanta (Liliana, 30/12). Sale del seguimiento y conserva los accesos. */
export type EstadoAlumno = "activo" | "pausado" | "graduado" | "baja" | "equipo";

export interface Alumno {
  id: ID;
  nombre: string;
  email: string;
  pais?: string;
  cohorte: string;
  plan: string;
  cuotaMensual: number;
  moneda: Moneda;
  estado: EstadoAlumno;
  inicio: string;
  progreso: number;
  leadId?: ID;
  notas?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
  /* En qué columna del pipeline de servicio está. Sin etapa, o con una que
     ya se borró, se dibuja en la primera: nunca queda fuera del tablero. */
  etapaServicioId?: ID;
  /* La venta que lo trajo. Se enlaza sola al registrar la venta. */
  ventaId?: ID;
}

export type EstadoReporte = "completado" | "pendiente" | "vencido" | "no-enviado";

export interface Reporte {
  id: ID;
  alumnoId: ID;
  semanaDel: string;
  estado: EstadoReporte;
  completadoEn?: string;
  horasEstudio?: number;
  entrevistas?: number;
  postulaciones?: number;
  bloqueo?: string;
  /* Lo que contestó el alumno en el formulario de su programa (lib/reporte-formularios.ts):
     el programa, qué formulario era y cada respuesta por la clave de su pregunta. Los reportes
     de antes (y los que llegan por el webhook) no lo traen. */
  programa?: string;
  formulario?: string;
  respuestas?: Record<string, string | number>;
}

/* ---------- Customer Success: seguimiento de alumnos y testimonios ----------
   Lo que lleva el equipo de Customer Success (lib/seguimiento.ts): a quién
   le toca el próximo contacto, si dejó de contestar y si ya se le corrigió
   el CV y el LinkedIn. Una fila por alumno en `seguimiento_alumnos` y, en
   `testimonios`, lo que se le pidió y se publicó. Van en tablas aparte (no
   en `alumnos`) para que un cambio de etapa del pipeline, que guarda la fila
   entera del alumno, no pise lo que cargó Customer Success. */

/** Una sesión 1 a 1 que tomó un alumno, con quién, qué se habló y dónde quedó la grabación. */
/* Una demora de inicio (arranca más tarde: hasta 60 días) o una pausa del programa (hasta 45 días). Días del negocio. En la
   demora, `desde` es el ingreso y `hasta` el día en que arranca; en la pausa, `hasta` es el día en que retoma (lib/pausas.ts). */
export interface PausaServicio {
  id: ID;
  tipo: "demora" | "pausa";
  desde: string;
  hasta: string;
  motivo: string;
  creadoEn: string;
  creadoPor: string;
  /* Quién del equipo la autorizó (Lili, 23/10: «se lo da Mariano, el closer»). Hace falta para pasar del tope. */
  autorizadoPor?: string;
}

export interface SesionUnoAUno {
  id: ID;
  /* El día (aaaa-mm-dd). */
  fecha: string;
  /* «Yari» o «Lili» (o quien sea). */
  con: string;
  notas: string;
  grabacion: string;
  creadoEn: string;
  creadoPor: string;
  /* La llamada de Calendly de la que salió (supabase/sesiones-1a1-y-avisos-de-resell.sql la anota sola); sin esto, se anotó a mano. */
  sesionId?: string;
}

export interface SeguimientoAlumno {
  /* "seg_<alumnoId>": un solo seguimiento por alumno, con un id que sale del
     alumno, así dos personas que lo abren a la vez escriben la misma fila. */
  id: ID;
  alumnoId: ID;
  /* Cada cuántos días se lo contacta: 7, 15 o 20 (configurable en Ajustes). */
  cadenciaDias: number;
  /* Los días se guardan como «2026-10-07» (el día del negocio). */
  ultimoContacto: string | null;
  /* Cuándo toca el próximo. Sin dato, es el último contacto (o el ingreso)
     más la cadencia. */
  proximoContacto: string | null;
  /* Cuántas veces seguidas no contestó desde el último contacto logrado. */
  intentosSinRespuesta: number;
  ultimoIntento: string | null;
  dejoDeContestar: boolean;
  cvCorregido: boolean;
  cvCorregidoEn: string | null;
  linkedinCorregido: boolean;
  linkedinCorregidoEn: string | null;
  /* Los «Comentarios» de la planilla de Lili: notas internas de seguimiento. */
  notas: string;
  actualizadoEn: string;
  actualizadoPor: string;

  /* ---- La ficha del cliente, como la lleva Lili (respuesta del 09/10; lib/clientes-cs.ts) ----
     Lo que ya sabe el alumno (nombre, mail, país, inicio, plan) o su venta (closer, programa) no se repite
     acá: la tabla lo lee de donde está. Estos son los datos que sólo Customer Success lleva. Nunca vienen
     `undefined`: un campo vaciado va como vacío o null, así llega a la base (que ignora lo que falta). */
  /* El N.º de alumno: correlativo, para nombrarlo igual en todos lados. */
  numero: number | null;
  /* Si la persona no tiene contacto en la app (un alumno importado): su teléfono. */
  telefono: string;
  edad: number | null;
  /* La fecha de nacimiento (aaaa-mm-dd): con ella la edad se calcula sola (Juan Cruz, 24/10). La carga el closer en el contrato. */
  nacimiento: string | null;
  /* Otros mails con los que entra a las plataformas (Lili, 28/10: los alumnos viejos tienen Wisboo con uno y Zoom con otro). Sirve al
     outboarding: hay que sacarlo con cada uno. El principal es el de `alumnos.email`. */
  otrosMails: string[];
  /* Frontend, Backend, Full Stack, Data Engineer o Mobile Developer (la lista se ajusta). */
  stack: string;
  dni: string;
  domicilio: string;
  /* Hackear IT, Hackear Biz, Principals o Principal Mastermind: puede estar en más de uno. */
  programas: string[];
  /* Cómo paga, lo acordado con el closer («Pago único», «3 cuotas»…). Sin dato, sale de las cuotas de su venta. */
  planDePago: string;
  /* Meses de programa: normalmente 3; Hackear Biz 6 y Principals 12. */
  duracionMeses: number | null;
  /* El día en que egresa. Sin dato, es el inicio más la duración. */
  fechaEgreso: string | null;
  /* Para qué inicio se escribió `fechaEgreso` (día de Argentina). Si el alumno renovó y su inicio cambió, ese fin es del ciclo anterior y
     no cuenta (Juan Ignacio Ledesma, 24/11: renovó a Principals y le quedó el fin del Upgrade AI). Sin marca: las filas de antes. */
  egresoDelInicio?: string | null;
  /* De qué compra (venta) son `programas`, `duracionMeses`, `planDePago`, `contratoFirmado` y `estadoContrato`. Lo escribe la base cuando una compra nueva pasa a ser el servicio del alumno
     (Liliana, 26/11: los que renovaron a Principals seguían con «Hackear IA, 3 meses»; supabase/renovacion-deja-la-ficha-26-11.sql) y la app
     sólo lo devuelve tal cual: una pestaña que trae la marca de la compra anterior no pisa el programa, la duración, el plan de pago ni el contrato de la nueva. */
  cicloDeVenta?: string | null;
  /* 0, 1, 2 o 3 sesiones con el mentor, según lo acordado con el closer. */
  sesionesMentor: number | null;
  /* Las sesiones 1 a 1 que tomó: las del contrato con Yari (los «bonos») y las de acompañamiento con Lili (reunión del 21/10). */
  sesionesUnoAUno?: SesionUnoAUno[];
  /* La demora de inicio y las pausas del programa (Lili, 22/10; lib/pausas.ts): corren el fin. Columna `pausas` (jsonb), supabase/pausas.sql. */
  pausas?: PausaServicio[];
  /* Cada día en que se lo contactó, sin repetir y de más viejo a más nuevo (aaaa-mm-dd). `ultimoContacto` guarda sólo el último y cada
     contacto nuevo lo pisaba: los «Contactados ayer» de Lili se vaciaban si hoy los volvía a contactar (Liliana, 11/12). Esta lista no se
     pisa nunca: cada contacto suma su día (lib/seguimiento.ts → conDiasDeContacto). Columna `diasDeContacto` (jsonb),
     supabase/contactos-y-vigencia-11-12.sql. */
  diasDeContacto?: string[];
  /* Qué pasa con un contrato ya vencido (Liliana, 11/12): «Garantía extendida» o «En seguimiento para agendar llamada». «Vigente» y
     «Finalizado» no se guardan: salen de las fechas y del outboarding (lib/vigencia-contrato.ts). Vale sólo para el fin de contrato en que
     se eligió (`vigenciaDelEgreso`): si renueva y vuelve a vencer, arranca sin definir. Columnas `vigenciaContrato` y `vigenciaDelEgreso`. */
  vigenciaContrato?: string;
  vigenciaDelEgreso?: string | null;
  contactoInicial: string | null;
  contactoSemana: string | null;
  /* completos, downsell o sin acceso. */
  acceso: string;
  /* Dónde va: onboarding, módulo 0 a 12, módulo IA, Take Home Challenge, avanzando, no avanzando, no contesta… */
  followUp: string;
  garantia: string;
  accesoWhatsapp: boolean;
  accesoZoom: boolean;
  accesoWibo: boolean;
  /* Firmado o Pendiente (vacío: sin dato). */
  contratoFirmado: string;
  /* Enviado, falta firma, firmado y subido a Drive… */
  estadoContrato: string;
  /* Quién lo cerró, si el alumno no viene de una venta de la app (un alumno importado). */
  closerNombre: string;
  /* Quién corrige su CV y su LinkedIn (hoy, Aldana). */
  responsableCv: string;
  /* El reporte semanal marcado a mano, mientras los reportes no llegan solos: se usa sólo si el alumno no tiene reportes cargados. */
  reporteManual: ReporteManual | null;
}

export interface ReporteManual {
  /* ¿Completó el de esta semana? */
  completo: boolean;
  /* ¿Sigue activo, o dejó de reportar? */
  activo: boolean;
  /* Cuántas semanas lleva sin completarlo. */
  semanasSin: number;
  /* El día en que se marcó («2026-10-07»). */
  en: string;
}

/* El testimonio de un alumno, con las columnas de la pestaña «Testimonios» de Lili. Los datos de la persona
   (edad, inicio, teléfono, stack, país) se leen de su ficha de cliente: no se cargan de nuevo acá. */
export interface Testimonio {
  id: ID;
  alumnoId: ID;
  /* ¿Se agendó la llamada de grabación? agendada, no agendada, pendiente de agendar o no quiere grabar. */
  followUp: string;
  /* El día en que se grabó. */
  fechaGrabacion: string | null;
  /* Con quién grabó: Yari o Mariano. */
  conQuien: string;
  /* Cómo salió el pitch de renovación que se hace después de la llamada del testimonio. */
  resell: string;
  /* pendiente de subir, subido a Drive, no quiso grabar o subido a YouTube. */
  estadoVideo: string;
  /* Dónde está el video: Drive, YouTube. */
  link: string;
  tecnologias: string;
  situacionPrevia: string;
  situacionActual: string;
  notas: string;
  creadoEn: string;
  /* Del primer modelo (pedido / grabado / publicado). Ya no se escriben: se leen para no perder lo que se cargó (lib/clientes-cs.ts, testimonioNormal). */
  estado?: "pedido" | "grabado" | "publicado";
  fecha?: string | null;
}

/* La agenda de resells de Customer Success: la llamada con el alumno para renovar (en Calendly, el evento de «auditoría»
   o «resell»). Las que agenda Calendly entran solas (lib/calendly-sync.ts) y sus datos de contacto no se editan acá;
   «Estado», «Cash Collect», «Caso de éxito» y «Notas» los carga Customer Success. */
export interface Resell {
  /* «rs_<id de la llamada>» si la trajo Calendly; propio si se cargó a mano o se importó. */
  id: ID;
  sesionId: ID | null;
  fechaHora: string;
  nombre: string;
  email: string;
  telefono: string;
  closer: string;
  /* Renueva, no renueva… Vacío: sin definir (se muestra «Agendada» o «Cancelada»). */
  estado: string;
  /* Lo cobrado de la renovación, en USD. */
  cashCollect: number | null;
  casoDeExito: boolean;
  notas: string;
  /* El link de la grabación de la llamada (Fathom); si está vacío y la llamada vino de Calendly, se muestra la de la llamada. */
  grabacion?: string;
  /* La llamada de testimonio de un caso de éxito (Lili, 24/10): si grabó, el link del testimonio y el del pitch (la venta). */
  testimonio?: "" | "Grabó" | "Se reagenda" | "No quiso grabar";
  linkTestimonio?: string;
  linkPitch?: string;
  /* Cómo le fue al alumno en la mentoría (Santi, 04/12: «para analizar»): caso de éxito, no logró resultado o no hizo la mentoría.
     Vacío: sin cargar (una de testimonio se lee como caso de éxito: lib/clientes-cs.ts, resultadoDelAlumno). */
  resultadoAlumno?: "" | "Caso de éxito" | "No logró resultado" | "No hizo la mentoría";
  cancelada: boolean;
  origen: "calendly" | "manual" | "importado";
  /* Cuándo se reservó (la reserva original si después se reprogramó): lo pone la base (supabase/resells-agendado-en.sql).
     Vacío en los importados del Airtable. Con esto se cuentan los resells agendados del mes (lib/resells-agendados.ts). */
  agendadoEn?: string | null;
  /* De quién es la llamada: lo guarda la base (supabase/resells-vinculo-alumno.sql) con todos los caminos, también los que esta cuenta
     no puede leer. El alumno (si lo es) y la persona. La app los lee de acá y, sin ellos, los calcula (lib/resell-alumno.ts). */
  alumnoId?: ID | null;
  contactoId?: ID | null;
  creadoEn: string;
  actualizadoEn: string;
  actualizadoPor: string;
}

/* La revisión del CV y del LinkedIn de un alumno (supabase/revision-cv.sql): lo que Aldana llevaba en su base de Notion «REVISION DE CVS».
   El estado es la etapa del proceso (En proceso, Esperando cliente, Segunda ronda, Con Yari, Cerrado, Outboarding): sale de la lista
   que ajusta Customer Success y cambiarle el nombre a una opción no reescribe lo ya cargado. */
export interface RevisionCv {
  /* «cv_<…>» si se cargó o se importó. */
  id: ID;
  nombre: string;
  telefono: string;
  /* El alumno de la app, si se pudo saber de quién es (en su Notion sólo había nombre y teléfono). */
  alumnoId: ID | null;
  /* Vacío: sin definir. */
  estado: string;
  cvRecibido: boolean;
  correccion1: boolean;
  correccion2: boolean;
  /* «aaaa-mm-dd». */
  fechaInicio: string | null;
  /* El CV en la carpeta «Curriculums», el perfil de LinkedIn, el documento de corrección que se le manda al alumno y el Loom de Yari. */
  linkCv: string;
  linkLinkedin: string;
  linkCorreccion: string;
  linkLoom: string;
  notas: string;
  /* «msj 9/9», «pedido a lili»: lo que se le avisó al alumno o se le pidió a otro. */
  mensajes: string;
  origen: "manual" | "importado";
  creadoEn: string;
  actualizadoEn: string;
  actualizadoPor: string;
}

/* Las listas de opciones de Customer Success: se ajustan en Alumnos → Clientes → Ajustar. Sin ajustar, las de Lili
   (lib/clientes-cs.ts, LISTAS_POR_DEFECTO). */
export interface ListasCs {
  stacks: string[];
  programas: string[];
  accesos: string[];
  followUps: string[];
  estadosContrato: string[];
  garantias: string[];
  /* Testimonios. */
  followUpsTestimonio: string[];
  estadosVideo: string[];
  quienGraba: string[];
  resellsTestimonio: string[];
  /* Agenda de resells. */
  estadosResell: string[];
  /* Revisión de CVs: la etapa en que va cada una (lib/revision-cv.ts). */
  estadosCv: string[];
  /* Lo que se le recomienda al alumno en un seguimiento (Liliana, 21/12): queda en el historial del seguimiento. */
  recomendaciones: string[];
}

/* Un paso del seguimiento de un alumno (supabase/historial-follow-up.sql, lib/historial-seguimiento.ts). Liliana, 21/12: «cada vez que
   modifico el Follow Up se genere un registro histórico… sin perder los estados anteriores». Lo escribe la app al registrar un
   seguimiento (con las recomendaciones y el comentario) y, si el Follow Up cambia por otro lado (la tabla, un botón, el servidor), un
   disparador de la base: ningún cambio queda sin anotar. */
export interface PasoSeguimiento {
  id: ID;
  alumnoId: ID;
  en: string;
  autor: string;
  /* Cómo estaba y cómo quedó. Iguales (o los dos vacíos): no cambió, sólo se anotaron recomendaciones o un comentario. */
  followUpAntes: string | null;
  followUp: string | null;
  recomendaciones: string[];
  comentario: string;
  /* El mensaje del chat de la ficha con el comentario y sus archivos, si se escribió ahí. */
  comentarioId: ID | null;
  /* app: lo registró alguien en la app · base: lo anotó el disparador · actividad: recuperado del historial de actividad. */
  origen: "app" | "base" | "actividad";
}

/* Lo que se ajusta del seguimiento (Alumnos → Clientes → Ajustar). Sin
   esto, los valores de siempre (lib/seguimiento.ts). */
export interface ConfigSeguimiento {
  /* Las cadencias que se pueden elegir por alumno, en días. */
  cadencias: number[];
  cadenciaPorDefecto: number;
  /* Si no contestó, se vuelve a intentar a los tantos días. */
  reintentoDias: number;
  /* Con tantos intentos seguidos sin respuesta, se sugiere marcarlo como «dejó de contestar». */
  intentosHastaDejar: number;
  /* Las listas de opciones de las columnas de Customer Success (las que falten, las de siempre). */
  listas?: Partial<ListasCs>;
  /* «2026-10-20»: el seguimiento se cuenta desde este día. Un contacto (o el ingreso) anterior no hace que alguien figure vencido:
     le toca a esta fecha más su cadencia. Sirve para arrancar de cero cuando se carga un histórico (el Airtable de Lili) sin las
     fechas de contacto de verdad. Un contacto de este día en adelante cuenta como siempre. */
  contarDesde?: string;
}

/* ---------- Marketing (Meta) ---------- */

export type EstadoCampania = "activa" | "pausada" | "finalizada";

export interface Campania {
  id: ID;
  nombre: string;
  plataforma: string;
  objetivo: string;
  estado: EstadoCampania;
  inversion: number;
  impresiones: number;
  /* Todos los clicks: incluye likes, comentarios y "ver más". */
  clicks: number;
  leads: number;
  /* Las que calcula Meta. Se guardan en vez de derivarlas para que la tabla
     cierre contra el Ads Manager fila por fila. */
  ctr?: number;
  cpm?: number;
  cpc?: number;
  /* Los clicks que se fueron a la landing, que es lo que importa para el
     embudo. Meta los separa de los clicks totales a proposito. */
  clicksEnlace?: number;
  ctrEnlace?: number;
  costoPorClickEnlace?: number;
  /* Personas distintas, y cuantas veces vio el anuncio cada una. Frecuencia
     alta con CTR cayendo es fatiga de creativo. */
  alcance?: number;
  frecuencia?: number;
  desde: string;
  hasta?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
}

/* ---------- Finanzas ---------- */

export type TipoMovimiento = "ingreso" | "egreso";
export type EstadoMovimiento = "pagado" | "pendiente" | "vencido";

export interface Transaccion {
  id: ID;
  tipo: TipoMovimiento;
  categoria: string;
  concepto: string;
  monto: number;
  moneda: Moneda;
  fecha: string;
  estado: EstadoMovimiento;
  metodo: string;
  alumnoId?: ID;
  leadId?: ID;
  recurrente: boolean;
  creadoEn: string;
  extra: Record<string, unknown>;
}

/* ---------- Metas ---------- */

export type UnidadMeta = "moneda" | "cantidad" | "porcentaje";

export interface Meta {
  id: ID;
  nombre: string;
  metrica: MetricaClave;
  objetivo: number;
  unidad: UnidadMeta;
  periodo: string;
  creadoEn: string;
}

export type MetricaClave =
  | "ingresos"
  | "leads-nuevos"
  | "inscriptos"
  | "sesiones-hechas"
  | "alumnos-activos"
  | "margen"
  | "registrados-webinar";

/* ---------- Trazabilidad ---------- */

export type AccionActividad = "creo" | "actualizo" | "elimino" | "movio" | "importo";

export interface Actividad {
  id: ID;
  entidad: EntidadNombre | "meta" | "config";
  entidadId: ID;
  titulo: string;
  accion: AccionActividad;
  detalle: string;
  actor: string;
  fecha: string;
}

/* ---------- Ajustes ---------- */

export interface Ajustes {
  negocio: string;
  responsable: string;
  monedaBase: Moneda;
  tipoCambio: number;
  fuentes: string[];
  categoriasIngreso: string[];
  categoriasEgreso: string[];
  planes: string[];
  tiposSesion: string[];
  metodosPago: string[];
  metaAccountId: string;
  metaToken: string;
  calendlyUser: string;
  calendlyToken: string;
  tema: "dark" | "light";
  tourVisto: boolean;
  /* Un dueño pidió que todos actualicen la app (components/shell/AvisoVersion; supabase/aviso-version.sql). */
  recargaPedida?: string | null;
  /* Los "Proyectos" de la planilla de Angelo: MENT, DOWN, WEB-13/04/26… */
  proyectos: string[];
  /* Lo que cobra quien refiere una venta, sobre lo que entra post pasarelas (0,1 = 10%). */
  comisionReferidor: number;
  /* De qué estrategia, proyecto y webinar es cada UTM. La venta toma su
     origen de acá, con los UTMs de quien compró. */
  reglasUtm: ReglaUtm[];
  /* El CRM: las opciones de los campos que carga el equipo y qué agendas
     entran en cada tabla. Sin esto, los valores de siempre (lib/crm.ts). */
  crm?: ConfigCrm;
  /* Customer Success: cadencias y reintentos del seguimiento de alumnos. */
  seguimiento?: ConfigSeguimiento;
  /* Los programas (lib/programas.ts): qué productos de la venta son cada uno, su
     plantilla de PandaDoc y los accesos que se dan al firmar. Sin nada, los de siempre. */
  programas?: Programa[];
  /* Los contratos de PandaDoc desde la venta (lib/contratos.ts). */
  contratos?: ConfigContratos;
  /* La bienvenida del alumno (lib/bienvenida-alumno.ts): los links de los roadmaps por perfil y los WhatsApp de
     soporte. Acá y no en el código, porque el repositorio es público. */
  bienvenida?: ConfigBienvenida | null;
}

/* Cómo están los contratos desde la carga de la venta:
   - apagado: no aparece el paso ni el botón (como hasta el 20/10).
   - prueba: sólo los dueños los ven, y cada contrato sale con la clave sandbox de
     PandaDoc (sólo a mails del dominio de la cuenta): para probar de punta a punta.
   - duenos: contratos de verdad (clave de producción, a cualquier mail, con accesos al
     firmar) pero sólo los mandan los dueños: el piloto antes de dárselo al equipo.
   - encendido: todo el equipo, con la clave de producción. */
export interface ConfigContratos {
  estado: "apagado" | "prueba" | "duenos" | "encendido";
  /* El asunto y el mensaje del mail de PandaDoc. {nombre} y {programa} se reemplazan. */
  asunto?: string;
  mensaje?: string;
}

/* ---------- CRM (Booking Calls) ---------- */

/* La paleta de las etiquetas, la de Airtable: cada color en cinco tonos,
   del más claro (1) al más oscuro (5). */
export type ColorCrm = `${"azul" | "cian" | "turquesa" | "verde" | "amarillo" | "naranja" | "rojo" | "rosa" | "violeta" | "gris"}${1 | 2 | 3 | 4 | 5}`;

export interface OpcionCrm {
  nombre: string;
  color: ColorCrm;
  /* Con muchas opciones (el Follow Up de Servicio), el título del grupo en el selector (components/crm/Editores.tsx). No se guarda. */
  grupo?: string;
  /* Qué dice de la llamada: "hecha" la cuenta como hecha en la Agenda y el
     Dashboard; "no-show", como que no vino. Sin esto no la toca. */
  llamada?: "hecha" | "no-show";
  /* La pone el CRM solo, mientras nadie cargue otra: "no-show" cuando la
     llamada quedó como que no vino, "cancelada" si canceló y no volvió a
     agendar, "segunda" si ya había agendado antes. */
  auto?: "no-show" | "cancelada" | "segunda";
  /* Qué dice de la oportunidad. Una compra ofrece cargar la venta (y una
     venta cargada elige sola la que corresponde: al contado, en cuotas, con
     reserva o de downsell); "perdida" pasa el lead a Perdido, salvo que ya
     haya comprado; "devolucion", aunque haya comprado. */
  oportunidad?: OportunidadCrm;
  /* Oculta: ya no se ofrece al cargar un estado, pero las llamadas que la
     tienen la siguen mostrando y no se borra nada (hay historia). Se revisa
     antes qué mueve (lib/estados.ts: revisarOcultar). */
  oculta?: boolean;
}

export type OportunidadCrm = "compra-full" | "compra-cuotas" | "reserva" | "downsell" | "perdida" | "devolucion";

/* Los campos de la llamada que el equipo elige de una lista. Para sumar uno: acá, sus opciones en OPCIONES_POR_DEFECTO (lib/crm.ts, el
   compilador lo exige) y su columna en CAMPOS y en COLUMNAS; el resto de las pantallas recorre CAMPOS_DE_OPCIONES. */
export type CampoOpcionesCrm = "preCall" | "estadoLlamada" | "estadoPreCall" | "followUp";

/* Una tabla del CRM (Booking Calls, Agendas Resells): qué tipos de evento
   de Calendly entran. Cada tabla tiene su regla (asesoramiento, auditoría) y
   se le suman o se le sacan tipos a mano: así un tipo de evento nuevo de
   Calendly sigue cayendo solo en la tabla que le corresponde. */
export interface TablaCrm {
  id: string;
  nombre: string;
  incluir?: string[];
  excluir?: string[];
}

export interface ConfigCrm {
  opciones?: Partial<Record<CampoOpcionesCrm, OpcionCrm[]>>;
  tablas?: TablaCrm[];
  /* Las objeciones que elige el closer en el EOD (lib/eod.ts). */
  objeciones?: string[];
  /* El cierre del día: desde cuándo se cuentan los strikes y el interruptor
     que, prendido, descuenta la comisión (lib/cierre-del-dia.ts). */
  cierreDelDia?: ConfigCierreDelDia;
}

export interface ConfigCierreDelDia {
  /* Desde qué día de llamada (aaaa-mm-dd) se cuentan los strikes: la fecha
     de arranque del CRM para los closers. Sin fecha, todavía no se cuentan. */
  cuentaDesde?: string;
  /* Apagado (de entrada): los strikes sólo se cuentan y se muestran. Prendido:
     no se comisiona lo de un día cuyo cierre no se cargó el mismo día. */
  descuenta?: boolean;
  /* Desde qué día de llamada rige el descuento: el día en que se prendió, así
     prender el interruptor no cambia lo que ya se liquidó. */
  descuentaDesde?: string;
}

/* Una UTM armada para un lanzamiento o una campaña: los valores que tienen
   que coincidir (vacío = cualquiera) y a qué se asigna lo que llega con
   ella. La del webinar del 23/09 es source "Webinar" + medium "23-09". */
export interface ReglaUtm {
  id: ID;
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  embudoId?: ID;             // Estrategia utilizada
  proyecto?: string;         // WEB-23/09/26
  webinarId?: ID;
  creadoEn: string;
}

/* ---------- Estado completo ---------- */

/* ---------- Jerarquía de Meta ----------

   campaigns → adsets → ads → ad_insights, igual que el Ads Manager.

   Reemplaza a `Campania`, que era plana y guardaba UN número de inversión por
   campaña. Ese era el techo del filtro de fechas: se podía elegir qué campañas
   ver, pero no recortar el gasto a los días elegidos, porque el gasto no tenía
   días. */

export interface Campaign {
  id: ID;
  /* El id del lado de Meta. Separado del nuestro porque una campaña cargada a
     mano no tiene, y porque el nuestro no puede depender de un tercero. */
  metaId?: string;
  nombre: string;
  objetivo: string;
  estado: string;
  cuentaId?: string;
  desde?: string;
  hasta?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
}

export interface Adset {
  id: ID;
  metaId?: string;
  campaignId: ID;
  nombre: string;
  estado: string;
  desde?: string;
  hasta?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
}

export interface Ad {
  id: ID;
  metaId?: string;
  adsetId: ID;
  /* Repetido a propósito aunque se llegue por el adset: la pantalla agrupa por
     campaña, y sin esto la pregunta más común de la app pide un join de más. */
  campaignId: ID;
  nombre: string;
  estado: string;
  creadoEn: string;
  extra: Record<string, unknown>;
}

/* Una fila por anuncio y por DÍA. Es lo que hace que el selector de fechas
   diga la verdad: sumando estas filas sale el gasto de cualquier rango, y
   hacia arriba, el de cualquier adset o campaña.

   Lo opcional es opcional de verdad: Meta omite la métrica cuando no hubo ese
   evento, y un 0 mentiría — "gastó y no convirtió" no es "no corrió". */
export interface AdInsight {
  /* `<adId>_<dia>`: así volver a sincronizar un día ya traído lo pisa en vez
     de duplicarlo, sin lógica extra en el store. */
  id: ID;
  adId: ID;
  dia: string;
  inversion: number;
  impresiones: number;
  clicks: number;
  leads: number;
  alcance?: number;
  frecuencia?: number;
  ctr?: number;
  cpm?: number;
  cpc?: number;
  clicksEnlace?: number;
  ctrEnlace?: number;
  costoPorClickEnlace?: number;
  /* Qué conversiones reportó Meta ese día y cuál se contó como lead. Sirve
     para entender de dónde sale el número sin adivinar. */
  acciones: Record<string, number>;
  tipoDeLead?: string;
  creadoEn: string;
}

/* ---------- Chat del equipo ----------
   Lo que el equipo habla de una persona, dentro de su ficha. Va por
   contacto, no por venta ni por alumno: la conversación sigue a la
   persona aunque compre dos veces o pase a servicio. */
export interface Comentario {
  id: ID;
  contactoId: ID;
  autor: string;
  autorEmail?: string;
  /* Puede venir vacío si el mensaje es sólo un archivo o una nota de voz. */
  texto: string;
  creadoEn: string;
  /* Fotos, videos, notas de voz y archivos del mensaje (lib/adjuntos-chat.ts). Columna `adjuntos` (jsonb), supabase/chat-adjuntos.sql. */
  adjuntos?: Adjunto[];
  /* Si es una respuesta en el hilo de otro mensaje: el id de ese mensaje (como en Blue OS y Slack). Columna `respondeA`. */
  respondeA?: ID;
  /* Las reacciones con emoji: una por persona y emoji. Columna `reacciones` (jsonb). */
  reacciones?: Reaccion[];
  /* El mensaje que cita, como «Responder» de WhatsApp: arriba va un recuadro con ese mensaje, que lleva hasta él. Columna `citaA`. */
  citaA?: ID;
}

/* La foto de perfil de alguien del equipo: cuadrada, chica (192 px) y guardada como data URL, así se dibuja al toque en
   cualquier lado sin pedir nada más (lib/fotos-perfil.ts). Tabla `fotos_perfil`. */
export interface FotoPerfil {
  /* Su mail en minúsculas (sin nube, su nombre): lib/chat-equipo.ts → claveDe. */
  id: ID;
  nombre: string;
  foto: string;
  actualizadoEn: string;
}

/* Hasta dónde le llegó y hasta dónde leyó una persona el chat de una ficha (los tildes de WhatsApp, lib/chat-equipo.ts).
   Una fila por persona y ficha, con la fecha del último mensaje de otro que le llegó y que leyó. Tabla `chat_lecturas`. */
export interface ChatLectura {
  /* `${contactoId}:${quien}` */
  id: ID;
  contactoId: ID;
  /* Su mail en minúsculas (sin nube, su nombre): lib/chat-equipo.ts → claveDe. */
  quien: string;
  nombre: string;
  recibidoHasta?: string;
  leidoHasta?: string;
}

export interface Reaccion {
  emoji: string;
  /* El nombre de quien reaccionó, para el cartelito «Lili y Yari reaccionaron con 👍». */
  quien: string;
  /* Su mail, si lo hay: es lo que dice si la reacción es mía (dos personas pueden llamarse igual). */
  email?: string;
}

/* Un archivo del chat del equipo. En la nube, `ruta` es su lugar en el bucket privado `chat-equipo` (se ve con una URL
   firmada); sin nube (la app local), el archivo mismo como data URL. */
export interface Adjunto {
  id: ID;
  tipo: "imagen" | "video" | "audio" | "archivo";
  nombre: string;
  mime: string;
  bytes: number;
  ruta: string;
  /* Las notas de voz y los videos: cuánto duran, en segundos. */
  duracion?: number;
  /* La forma de la onda de una nota de voz (40 valores de 0 a 1), para dibujarla sin bajar el audio. */
  picos?: number[];
  /* Las fotos y los videos, para reservar el lugar antes de que carguen. */
  ancho?: number;
  alto?: number;
  /* Si es una nota de voz grabada en el chat (y no un audio adjuntado). */
  notaDeVoz?: boolean;
  /* El bucket donde está, si no es el del chat (`chat-equipo`): los de las tareas van a `tareas`. */
  bucket?: string;
  /* Lo que dice un audio, en texto: lo completa Julieta (Whisper local) para que se lea y se busque. */
  transcripcion?: string;
  /* Quién lo subió y cuándo (los «Archivos» de una tarea, que no van dentro de un mensaje). */
  subidoPor?: string;
  subidoEn?: string;
}

/* ---------- Tipos de cuenta ----------
   Qué áreas de la app ve y edita cada tipo, y si ve sólo lo suyo (el
   closer). Tabla `tipos_cuenta`; las reglas, en lib/permisos.ts y en la
   base (supabase/tipos-cuenta.sql). */

export type AreaId = "panel" | "leads" | "crm" | "ventas" | "clientes" | "webinars" | "marketing" | "alumnos" | "finanzas" | "cash" | "ajustes" | "liquidacion";
export type NivelArea = "ver" | "editar";
export type AreasDeTipo = Partial<Record<AreaId, NivelArea>>;

export interface TipoCuenta {
  id: ID;
  nombre: string;
  descripcion: string;
  areas: AreasDeTipo;
  /* Llamadas, ventas y personas: sólo las suyas. */
  soloLoSuyo: boolean;
  /* Con «sólo lo suyo», además ve los leads, las personas, las llamadas y el chat de TODOS (no sus ventas ni sus cobros): para quien retoma
     leads de otros closers. Lo recorta la base (supabase/tipos-cuenta.sql, solo_lo_suyo_en). Sin definir = no. */
  veTodosLosLeads?: boolean;
  orden: number;
  actualizadoEn?: string;
}

export interface EstadoApp {
  version: number;
  ajustes: Ajustes;
  etapas: Etapa[];
  etapasServicio: EtapaServicio[];
  /* Los tipos de cuenta (Equipo → Tipos de cuenta). */
  tiposCuenta: TipoCuenta[];
  leads: Lead[];
  sesiones: Sesion[];
  webinars: Webinar[];
  alumnos: Alumno[];
  reportes: Reporte[];
  /* `campanias` sigue viva hasta que Marketing lea de las tablas nuevas y los
     datos esten migrados. Tirarla antes deja la pantalla en blanco. */
  contactos: Contacto[];
  campanias: Campania[];
  campaigns: Campaign[];
  adsets: Adset[];
  ads: Ad[];
  adInsights: AdInsight[];
  metas: Meta[];
  campos: CampoPersonalizado[];
  actividad: Actividad[];
  /* Modelo financiero */
  productos: Producto[];
  procesadores: Procesador[];
  embudos: Embudo[];
  equipo: MiembroEquipo[];
  ventas: Venta[];
  cuotas: Cuota[];
  pagos: Pago[];
  gastos: Gasto[];
  movimientos: Movimiento[];
  comentarios: Comentario[];
  /* Lo que cobra cada uno y las liquidaciones. Sólo las leen los dueños:
     para el resto del equipo llegan vacías. */
  honorarios: EsquemaPago[];
  liquidaciones: Liquidacion[];
  /* Los arqueos de caja: cuánto había de verdad en cada cuenta. */
  arqueos: Arqueo[];
  /* Los movimientos entre cuentas propias (lib/traspasos.ts). */
  traspasos: Traspaso[];
  /* La plata que se devolvió a clientes (lib/devoluciones.ts). */
  devoluciones: Devolucion[];
  /* Customer Success (lib/seguimiento.ts). Opcionales: sin
     supabase/customer-success.sql, ninguno. */
  seguimientos?: SeguimientoAlumno[];
  testimonios?: Testimonio[];
  /* La agenda de resells de Customer Success (supabase/customer-success-lili.sql). */
  resells?: Resell[];
  /* La revisión de CVs de Customer Success (supabase/revision-cv.sql). */
  revisionesCv?: RevisionCv[];
  /* El historial del Follow Up de cada alumno (supabase/historial-follow-up.sql). */
  historialSeguimiento?: PasoSeguimiento[];
  /* Proyectos y tareas (supabase/proyectos.sql, lib/tareas/tipos.ts). */
  proyectos?: import("./tareas/tipos").Proyecto[];
  tareas?: import("./tareas/tipos").Tarea[];
  tareaComentarios?: import("./tareas/tipos").ComentarioTarea[];
  objetivos?: import("./tareas/tipos").Objetivo[];
  plantillas?: import("./tareas/tipos").Plantilla[];
  /* Hasta dónde le llegó y leyó cada uno el chat de cada ficha (supabase/chat-adjuntos.sql). */
  chatLecturas?: ChatLectura[];
  /* La foto de perfil de cada uno (supabase/fotos-perfil.sql): la piden al entrar y se ve en el chat. */
  fotosPerfil?: FotoPerfil[];
  /* Los gastos que se repiten todos los meses (software, abonos): cada mes se
     proponen con el monto del anterior y alguien los aprueba (lib/gastos-recurrentes.ts).
     Opcional: sin supabase/gastos-recurrentes.sql, ninguno. */
  gastosRecurrentes?: GastoRecurrente[];
  /* Las herramientas de software que se dieron de baja (lib/software.ts): si vuelven a cobrar después, la app avisa.
     Opcional: sin supabase/bajas-software.sql, ninguna. */
  bajasSoftware?: BajaSoftware[];
  /* Lo que el lector de WhatsApp ve de los grupos de cada webinar, ya sumado (vista `whatsapp_resumen_webinar`,
     supabase/whatsapp-resumen-webinar.sql). Sólo se lee: lo trae la carga y se refresca solo; no es una tabla. */
  gruposWpp?: GrupoWppResumen[];
  /* Cuántos se registraron en la landing para cada webinar (vista `registros_webinar_resumen`, supabase/registros-webinar.sql): de ahí sale
     «Formularios» de un webinar que no tiene pauta de Meta. Sólo se lee; lo traen quienes ven los Webinars. */
  registrosPorWebinar?: { webinarId: ID; registros: number }[];
  /* Lo que cobró WhatsApp por los mensajes de la API, día por día y en USD (tabla `whatsapp_costos`, supabase/whatsapp-costos.sql; la llena el
     cron de Meta). De ahí sale el «WhatsApp API» de un webinar que no lo tiene cargado a mano. Sólo se lee. */
  costosWpp?: { dia: string; costo: number }[];
}

/* Los grupos de WhatsApp de un webinar, sumados (todos sus grupos, cada persona una vez). */
export interface GrupoWppResumen {
  webinarId: ID;
  grupos: number;
  /* Los que pasaron por los grupos: los que están más los que salieron (con teléfono). */
  entraron: number;
  dentro: number;
  salieron: number;
  /* Integrantes que WhatsApp muestra sin teléfono (están adentro). */
  sinTelefono: number;
  /* La última vez que el lector miró alguno de los grupos. */
  ultimaFoto?: string;
}

/* Una herramienta de software que se dio de baja (Finanzas → Software). La herramienta no se guarda: sale de los gastos
   de Software agrupados por su nombre limpio (lib/software.ts → claveSoftware); esto es sólo la decisión de la baja. */
export interface BajaSoftware {
  id: ID;
  /* El nombre limpio de la herramienta (claveSoftware): «zapier». Uno por herramienta. */
  clave: string;
  /* Cómo se llamaba cuando se dio de baja («Zapier»), para mostrarla aunque ya no cobre. */
  nombre: string;
  /* El día de la baja (aaaa-mm-dd): un cobro de un día posterior es una alarma. */
  fecha: string;
  /* Quién la registró. */
  por?: string;
  nota?: string;
  /* Los cobros posteriores a la baja que alguien ya revisó («era el último», «fue un reintegro»): dejan de avisar. */
  cobrosVistos: ID[];
  creadoEn: string;
}

/* Un gasto que se paga todos los meses: la plantilla de la que salen las
   propuestas «Para aprobar». Nunca carga un gasto sola. */
export interface GastoRecurrente {
  id: ID;
  concepto: string;
  categoria: string;
  grupo: GrupoGasto;
  proveedor?: string;
  /* Lo que se paga habitualmente, en la moneda base. */
  monto: number;
  moneda: Moneda;
  /* Qué día del mes se paga (1 a 28). */
  diaDelMes: number;
  /* De qué cuenta recaudadora sale, si se sabe (procesadores). */
  cuentaId?: ID;
  webinarId?: ID;
  notas?: string;
  activo: boolean;
  /* El primer mes ("2026-10") para el que se propone. */
  desde: string;
  /* Los meses que se decidió saltear ("2026-10"). */
  salteados: string[];
  creadoEn: string;
}

/* ==================================================================
   Arqueo de caja: lo que hay de verdad en cada cuenta en un momento
   ("¿cuánta plata tenés en Trust?"). Contra lo que la app esperaba,
   dice si las cuentas dan (lib/caja.ts).
   ================================================================== */

export interface SaldoCuenta {
  procesadorId: ID;
  /* En la moneda de la cuenta. */
  monto: number;
  moneda: Moneda;
  /* Lo mismo en la moneda base, con el tipo de cambio del arqueo. */
  montoBase: number;
  nota?: string;
  /* Una cuenta con saldo en varias monedas (dLocal: pesos argentinos, mexicanos, soles, pesos colombianos) se cuenta moneda por moneda: cada línea
     lleva su monto, el tipo de cambio con el que se pasó a dólares (unidades por dólar) y lo que dio. El saldo de la cuenta es la suma. */
  detalle?: DetalleDeSaldo[];
}

export interface DetalleDeSaldo {
  moneda: string;
  monto: number;
  /* Unidades de esa moneda por dólar. */
  tipoCambio: number;
  montoBase: number;
}

export interface Arqueo {
  id: ID;
  /* Cuándo se contó. */
  fecha: string;
  saldos: SaldoCuenta[];
  /* Pesos por dólar para las cuentas en ARS. */
  tipoCambio?: number;
  /* Todo junto en la moneda base. */
  total: number;
  /* Lo que la app esperaba al guardarlo y la diferencia: la foto de ese día. */
  esperado?: number | null;
  diferencia?: number | null;
  notas?: string;
  por?: string;
  creadoEn: string;
  /* Lo que se decidió de cada movimiento cargado después de este conteo con fecha de antes («ya estaba en el conteo»): lib/cargado-despues-de-contar.ts.
     Por id del gasto, cobro o devolución (supabase/arqueos-revisados.sql). */
  revisados?: Record<ID, { decision: "en-el-conteo"; por?: string; en: string }>;
}

/* ==================================================================
   Movimiento entre cuentas propias: plata que pasa de una cuenta a otra
   (Stripe deposita en Mercury, de Mercury a la Financiera). No es un
   ingreso ni un gasto. Se carga a mano o lo detecta la sincronización de
   las cuentas (lib/traspasos.ts).
   ================================================================== */

/* "propuesto": lo detectó la sincronización pero no está segura de que sea
   un pase, hay que confirmarlo. "ignorado": alguien dijo que no lo es. */
export type EstadoTraspaso = "confirmado" | "propuesto" | "ignorado";

export interface Traspaso {
  id: ID;
  /* Cuándo salió (o cuándo llegó, si sólo se sabe eso). */
  fecha: string;
  /* De qué cuenta salió y a cuál llegó (procesadores). */
  origenId?: ID;
  destinoId?: ID;
  /* Lo que salió, en la moneda de la cuenta de origen, y lo que llegó, en
     la de destino. En la misma moneda, la diferencia es lo que costó. */
  montoSale: number;
  monedaSale: Moneda;
  montoLlega: number;
  monedaLlega: Moneda;
  /* Cuándo llegó, si fue otro día. */
  fechaLlega?: string;
  /* Alguien dijo que todavía no llegó a la cuenta de destino (el banco no lo acreditó): mientras tanto no se espera ahí, está en camino. Se apaga
     cuando una cuenta lo ve llegar o alguien lo confirma (Aldana, 11/11: el arqueo marcaba la falta de una plata que ya había salido). */
  todaviaNoLlego?: boolean;
  estado: EstadoTraspaso;
  /* Las dos puntas, como las vio la sincronización: la salida
     ("stripe:po_1Q…") y la llegada ("mercury:6f1c…"). Con las dos, el pase
     está conciliado; con una sola, falta ver la otra. */
  salidaRef?: string;
  llegadaRef?: string;
  /* Lo que dice el banco de la otra parte: "STRIPE", "Hotmart BV". */
  contraparte?: string;
  /* El gasto con lo que costó el pase (Comisiones bancarias). */
  gastoId?: ID;
  notas?: string;
  /* "manual" o "api". */
  origen: string;
  por?: string;
  creadoEn: string;
}

/* ==================================================================
   Modelo financiero real de Apicanta
   Una venta tiene cuotas; cada cuota puede cobrarse con varios
   métodos de pago. Todo se atribuye a un webinar, un embudo, un
   closer y un director para poder calcular comisiones y profit.
   ================================================================== */

export interface Producto {
  id: ID;
  nombre: string;
  precioLista: number;
  tipo: "principal" | "downsell" | "upsell" | "evento" | "suscripcion";
  activo: boolean;
  orden: number;
}

export interface Procesador {
  id: ID;
  nombre: string;
  /* Fracción: 0.029 = 2,9% */
  feeRate: number;
  activo: boolean;
  /* Trust y la Financiera se concilian a mano */
  automatico: boolean;
  /* Contra qué pasarela se concilian sus cobros. Sin proveedor, el
     procesador existe igual pero nunca recibe movimientos solo. */
  proveedor?: ProveedorPasarela;
  /* En qué moneda recibe. Las de pesos piden el tipo de cambio del cobro. */
  moneda?: Moneda;
  /* Las cuentas a las que transfiere el cliente (las de la Financiera):
     salen en la tabla de la derecha del reporte para la Financiera. */
  cuentasBancarias?: CuentaBancaria[];
  /* Si va en «Otros», al final del arqueo de la Caja: las cuentas que no se
     usan seguido. Sin decirlo, lo deciden los nombres (lib/caja: enOtros). */
  cajaOtros?: boolean;
  /* Días que la cuenta retiene lo que cobra antes de acreditarlo (Hotmart, 28/10: «los pagos entran 15 días más tarde»). Mientras tanto
     el cobro no cuenta en la caja ni en las comisiones: cuenta el día que se acredita (lib/acreditacion.ts). Sin esto, al instante. */
  diasDeRetencion?: number;
  /* Desde qué día de pago (aaaa-mm-dd) rige esa retención: los cobros anteriores ya se acreditaron como siempre. */
  retencionDesde?: string;
}

export interface CuentaBancaria {
  titular: string;
  banco: string;
  numero: string;            // N° de cuenta
  alias: string;
  cbu: string;               // CBU/CVU
  cuit: string;
}

/* ---------- Pasarelas de cobro ----------
   Un movimiento es plata que entró de verdad a una pasarela. Vive suelto
   hasta que alguien lo concilia contra una cuota: recién ahí nace el Pago.
   La referencia es la clave de deduplicación: el mismo cobro importado dos
   veces es un solo movimiento.                                            */

export type ProveedorPasarela =
  /* Cobran online y avisan al instante */
  | "stripe"
  | "mercadopago"
  | "hotmart"
  | "whop"
  | "dlocal"
  /* Se consultan cada tanto: no avisan, hay que preguntarles */
  | "mercury"
  | "binance"
  | "trust"
  /* Lo que sólo entra a mano o por planilla */
  | "manual";

export type EstadoMovimiento2 = "pendiente" | "conciliado" | "ignorado";

export interface Movimiento {
  id: ID;
  proveedor: ProveedorPasarela;
  /* Procesador de Apicanta con el que se registra el pago */
  procesadorId?: ID;
  /* El id del cobro en la pasarela: pi_3Q…, 8XJ…, etc. */
  referencia: string;
  /* Bruto, lo que pagó el cliente */
  monto: number;
  moneda: Moneda;
  /* Lo que se quedó la pasarela, tal como vino. No es una estimación. */
  fee: number;
  neto: number;
  /* Si el cliente pagó en otra moneda y la pasarela no dice cuánto es en dólares (Hotmart cobra en la moneda de cada país): lo que pagó,
     tal cual («3.320.400 COP»). Entonces `monto` y `neto` son lo que llegó en dólares, `fee` queda en 0 (no se sabe) y al atarlo a un pago
     ya cargado la comisión real es ese pago menos lo que llegó (completar-cobros.ts → feeConBrutoEnOtraMoneda). */
  brutoOriginal?: string;
  fecha: string;
  /* Quién pagó, según la pasarela. Si no lo manda (una billetera de USDT,
     una transferencia), la conciliación lo busca entre los contactos. */
  clienteNombre?: string;
  clienteEmail?: string;
  clienteTelefono?: string;
  /* Cómo pagó dentro de la pasarela: "Tarjeta Visa ···4242", "Wire",
     "USDT (TRC20)". La cuenta sola ("Stripe") no dice de dónde vino. */
  metodo?: string;
  descripcion?: string;
  estado: EstadoMovimiento2;
  /* Por qué no corresponde a una venta («Sin venta», estado «ignorado»): se reembolsó, nunca se cobró, está repetido…
     Ningún cobro se deja de lado sin decir por qué (lib/motivos.ts). */
  motivo?: string;
  /* Finanzas le pidió a un closer que cargue la venta de este cobro (lib/pedidos-de-venta.ts): a quién, cuándo y quién lo pidió.
     El pedido se cierra solo cuando el cobro deja de estar pendiente. */
  pedidoACloserId?: ID;
  pedidoEn?: string;
  pedidoPor?: string;
  /* Resultado de la conciliación */
  pagoId?: ID;
  cuotaId?: ID;
  ventaId?: ID;
  conciliadoEn?: string;
  conciliadoPor?: string;
  /* Se concilió atándolo a un pago que ya estaba cargado (de la planilla o
     a mano), no creando uno: deshacer lo desata, no borra el pago. */
  vinculado?: boolean;
  /* De dónde salió: "csv", "api", "webhook", "demo" */
  origen: string;
  creadoEn: string;
}

/* Las "Estrategias utilizadas" de la planilla de Angelo. */
export interface Embudo {
  id: ID;
  nombre: string;
  activo: boolean;
  orden: number;
  /* El embudo de los webinars. En la planilla se llamaba "Lanzamiento", así
     que no se puede deducir del nombre: con esto el Dashboard sabe a qué
     embudo pertenecen los números de la planilla de webinars, y la
     importación de la planilla le sigue mandando lo que dice
     "Lanzamiento". */
  esWebinar?: boolean;
}

/* El rol en las ventas: dice en qué lista aparece cada uno (vendedor,
   setter, director) y quién entra al reparto del profit. "otro" es el que
   no vende: operaciones, contenido, edición. */
export type RolEquipo = "closer" | "director" | "growth" | "socio" | "ceo" | "setter" | "otro";

/* Un tramo de la historia de los % de alguien en Finanzas: del `desde` al `hasta` (YYYY-MM-DD, los dos incluidos; sin uno, abierto),
   el general y el de cada servicio que comisiona distinto. */
export interface TasaVigente {
  desde?: string;
  hasta?: string;
  general: number;
  servicios?: Record<ID, number>;
  /* Los servicios cuyo % sube según el % de cierre del mes (servicio → escala): `servicios[id]` es el % de base y el que vale en un mes
     sale de la escala y del cierre de ese mes (lib/escala-cierre.ts). */
  escalas?: Record<ID, EscalaCierre>;
}

export interface MiembroEquipo {
  id: ID;
  nombre: string;
  rol: RolEquipo;
  comisionRate: number;
  /* El % de los servicios que comisionan distinto (servicio → fracción):
     en esas ventas vale éste en vez de `comisionRate`. Como `comisionRate`,
     se escribe solo desde lo que cobra la persona (lib/honorarios.ts). */
  comisionServicios?: Record<ID, number>;
  /* Los % de antes, con sus fechas: Finanzas calcula cada cobro con el % que valía ese día (no con el de hoy). Se escribe solo desde lo
     que cobra la persona, como `comisionRate` (lib/honorarios.ts, historialParaFinanzas). Sin esto, `comisionRate` para todos los días. */
  comisionHistorial?: TasaVigente[];
  /* El % del setter cuando la venta sale de una agenda que ÉL marcó (por mensaje), como fracción (0,02 = 2%). Sin dato, comisiona lo de siempre.
     La base lo escribe en `Venta.comisionSetter` cuando la venta toma a ese setter (supabase/comision-setter-marcada.sql). null borra el dato. */
  comisionSetterMarcada?: number | null;
  activo: boolean;
  desde?: string;
  /* Yari: si figura como closer, no comisiona nadie */
  sinComision: boolean;
  /* Si aparece como vendedor al cargar una venta. Sin dato lo dice el rol (Closer y CEO sí; los demás no); con dato manda esto, sin
     cambiarle el rol: así se apaga a quien vende (Yari, cuando deje de cerrar) o se suma a alguien de otro rol. Se prende y apaga en su
     ficha de Equipo (lib/vendedores.ts). null vuelve a lo del rol. */
  apareceComoVendedor?: boolean | null;
  notas?: string;
  /* El email con el que entra a la app: así se sabe quién está usándola
     (el closer que carga una venta queda elegido solo). */
  email?: string;
  /* Lo que hace, como se dice en el equipo: COO, Trafficker, Customer
     Success Manager. El rol de arriba es sólo para las ventas. */
  puesto?: string;
  /* Hasta cuándo estuvo (YYYY-MM-DD). Un director cobra sólo lo que entra
     hasta ese día: "si el director de la venta no es el que está ahora, no
     comisiona" (Yari). Las cuotas que entran después no le dejan nada. */
  hasta?: string;
}

export type EstadoVenta = "activa" | "cancelada" | "reembolsada";

/* "Ingreso a la comunidad" de la planilla de Angelo. */
export type IngresoComunidad = "Si" | "No" | "En espera" | "N/A";

/* Una venta. Los nombres de la planilla de Angelo van al lado de cada
   campo: "Servicio adquirido" es el producto, "Estrategia utilizada" el
   embudo, "Vendedor" el closer y "Valor total de la venta" el precio. */
export interface Venta {
  id: ID;
  contactoId?: ID;
  contactoNombre: string;
  productoId?: ID;           // Servicio adquirido
  webinarId?: ID;
  embudoId?: ID;             // Estrategia utilizada
  precioAcordado: number;    // Valor total de la venta
  moneda: Moneda;
  closerId?: ID;             // Vendedor
  directorId?: ID;
  /* Eventos y conocidos: el growth partner no comisiona */
  excluidoMarketing: boolean;
  estado: EstadoVenta;
  fecha: string;
  notas?: string;            // Observaciones / Plan de pagos
  creadoEn: string;
  extra: Record<string, unknown>;
  /* Proyecto: MENT, DOWN, WEB-13/04/26… (lista en Ajustes → Ventas). */
  proyecto?: string;
  /* Nombre del setter: un miembro del equipo con rol setter. */
  setterId?: ID;
  /* El % que cobra el setter de ESTA venta, como fracción (0,05 = 5%). Sin dato, el de siempre de esa persona (su comisionRate o el de
     ese servicio); 0, no comisiona. Lo fija quien liquida (dueños y «Liquidación: editar»): Aldana, 31/10, por las ventas que un setter
     se queda con sólo marcar la agenda. */
  comisionSetter?: number | null;
  /* Nombre del referidor y su número de teléfono: quien refiere no es del
     equipo, por eso va escrito y no elegido. */
  referidorNombre?: string;
  referidorTelefono?: string;
  ingresoComunidad?: IngresoComunidad;
  /* La llamada (sesión) de la que salió la venta: se guarda al cargarla, desde
     el cierre del día, la tabla del CRM o Ventas. Antes se inferían por
     persona y una ventana de -1/+60 días, y daba falsos «sin venta». Sin ella
     (las ventas de antes), se sigue infiriendo para mostrarla, pero no entra en
     el descuento por cierre del día. */
  sesionId?: ID;
}

export type EstadoCuota = "pendiente" | "pagada" | "cancelada";

export interface Cuota {
  id: ID;
  ventaId: ID;
  numero: number;
  monto: number;
  vence?: string;
  estado: EstadoCuota;
  esReserva: boolean;
  notas?: string;
  /* Quién comisiona los cobros de esta cuota, si no es el closer de la
     venta: el que la heredó cuando el suyo se fue ("lo que hacemos es
     pasarle las cuotas a otro closer", Yari 29/09). */
  closerId?: ID;
  /* Cómo va el cobro de una cuota vencida: lo marca quien la va a cobrar (el closer) y lo ve Finanzas
     (Aldana, 28/10: «un estado de contactado / no responde / dar de baja por falta de pago»). */
  seguimientoCobro?: SeguimientoCobro;
  /* La bitácora del cobro (Aldana, 15/12: «dejar notas en la lista de cuotas vencidas, así voy dejando asentado en qué estado
     está cada uno»). Se suman, no se pisan: cada nota con quién y cuándo. La escriben Finanzas y el closer. */
  notasCobro?: NotaCobro[];
}

export interface NotaCobro {
  id: ID;
  texto: string;
  /* Quién la escribió y cuándo (ISO). */
  por: string;
  en: string;
}

export type EstadoSeguimientoCobro = "contactado" | "no-responde" | "baja";
export interface SeguimientoCobro {
  estado: EstadoSeguimientoCobro;
  nota?: string;
  /* Quién lo marcó y cuándo (ISO). */
  por: string;
  en: string;
  /* La marcó la app sola porque pasaron los 30 días de tolerancia (lib/tolerancia-de-pago.ts; Liliana, 16/12). */
  automatica?: boolean;
}

/* El archivo que prueba un pago: foto de la transferencia, PDF del recibo.
   Vive en el bucket privado `comprobantes` de Supabase; acá sólo la ruta.
   Sin nube (modo local) la ruta es el archivo mismo como data URL. */
export interface Comprobante {
  ruta: string;
  nombre: string;
  tipo: string;
  tamanio: number;
  subidoEn: string;
}

/* "Característica de pago" y "Ventas Nuevas vs Cuotas" de la planilla. */
export type TipoVentaPago = "Venta Nueva" | "Cuota" | "Solo Reserva";

/* El control cruzado de un cobro: quién lo mira y qué dice (lib/control-cobros.ts). */
export type CasilleroChequeo = "director" | "finanzas";
export type VeredictoChequeo = "chequeado" | "rechazado";

/* Un cobro: una fila de la hoja "Ventas" de la planilla de Angelo. "Fecha
   del pago", "Cuenta recaudadora" (el procesador), "Monto abonado USD" y
   "Costo total de procesamiento" (feeMonto) son los campos de siempre. */
export interface Pago {
  id: ID;
  cuotaId: ID;
  procesadorId?: ID;         // Cuenta recaudadora
  /* Si el pago salió de conciliar un cobro de pasarela */
  movimientoId?: ID;
  /* Obligatorio si el pago NO se concilió: es la única prueba de que entró. */
  comprobante?: Comprobante;
  monto: number;             // Monto abonado USD
  moneda: Moneda;
  feeRate: number;
  feeMonto: number;          // Costo total de procesamiento
  fecha: string;             // Fecha del pago
  referencia?: string;
  notas?: string;
  creadoEn: string;
  /* Reserva, Cuota #1…#6, Paid in full, Pago completado o Reembolso. */
  caracteristica?: string;
  tipoVenta?: TipoVentaPago;
  /* Si se pagó en pesos: el tipo de cambio y lo que entró en ARS. */
  tipoCambio?: number;
  montoArs?: number;
  /* dLocal cobra en la moneda del cliente: cuál fue ("ARS", "MXN", "COP"…) y
     cuánto pagó en ella, como dice el comprobante. El tipo de cambio de
     arriba es entonces el de esa moneda (lib/moneda-local.ts). */
  monedaLocal?: string;
  montoLocal?: number;
  pagador?: string;          // Nombre de quien transfirió
  cuit?: string;             // Cuit (Si pagó a financiera)
  /* El CBU/CVU desde el que transfirió el cliente. Ya no se pide (Angelo,
     02/10: la Financiera encuentra la transferencia con el nombre y el CUIT);
     sólo lo tienen los cobros cargados antes. */
  cvu?: string;
  /* El tipo de cambio que propuso la app cuando se cargó el cobro (el promedio
     del blue venta y el cripto venta) y de dónde salió ("Promedio blue … y
     cripto … · DolarHoy …"). Si el closer lo cambió, acá queda el original para
     compararlo. Antes era el blue venta solo. */
  tipoCambioBlue?: number;
  tipoCambioFuente?: string;
  /* El sí/no de antes: «Pasado Financiera / Chequeado en plataforma» de la
     planilla, y lo que tilda solo un cobro conciliado con la pasarela. Sigue
     valiendo (lo marcado no se pierde) pero ya no lo pone el closer al cargar:
     el control de ahora son los dos casilleros de abajo. Ver lib/control-cobros.ts. */
  chequeado?: boolean;
  /* Control cruzado (reunión del 02/10): el closer carga el cobro y después otra
     persona mira el comprobante y confirma que coincide con lo cargado. Hay dos
     casilleros separados, el del director comercial y el de finanzas, y con uno
     alcanza para que el cobro no quede pendiente. Cada uno guarda quién lo hizo
     (el correo de su sesión), cuándo y, si lo rechazó, por qué. Los completa la
     base y el closer no los toca: supabase/control-cruzado.sql. */
  chequeoDirector?: VeredictoChequeo;
  chequeoDirectorPor?: string;
  chequeoDirectorEn?: string;
  chequeoDirectorNota?: string;
  chequeoFinanzas?: VeredictoChequeo;
  chequeoFinanzasPor?: string;
  chequeoFinanzasEn?: string;
  chequeoFinanzasNota?: string;
  /* Quién cargó el cobro (el correo de su sesión: lo completa la base). */
  cargadoPor?: string;
  /* El "Comprobante" de la planilla: un link o lo que se escribió. Los
     cobros nuevos suben el archivo (comprobante). */
  comprobanteLink?: string;
  /* La comisión del procesador la puso alguien a mano en Finanzas: no se
     recalcula con la tasa de la cuenta. */
  feeManual?: boolean;
}

/* ==================================================================
   Devolución: plata que se le devolvió a un cliente.

   Es una transacción aparte de la venta y de sus cobros (Yari y Juan Cruz,
   02/10): la venta sigue contando en su mes, lo cobrado sigue en el mes en
   que entró, y la devolución resta en el mes en que se devuelve la plata:
   en el Cash Collected, en el estado de resultados y en la caja de la
   cuenta de la que salió. La comisión de la pasarela no se toca (Stripe
   se la queda aunque se devuelva). Al closer y al director se les revierte
   exactamente lo que se les había comisionado, como una línea negativa de
   la liquidación del mes de la devolución (lib/devoluciones.ts).
   ================================================================== */

/* "confirmada": cuenta en Finanzas. "propuesta": la informó una pasarela y
   todavía nadie la confirmó (no cuenta). "ignorada": alguien dijo que no es
   una devolución. */
export type EstadoDevolucion = "confirmada" | "propuesta" | "ignorada";

export interface Devolucion {
  id: ID;
  /* La venta que se devuelve. Sólo una propuesta de la pasarela puede no
     saber todavía de qué venta es. */
  ventaId?: ID;
  /* Lo devuelto, en la moneda base (la de los cobros). */
  monto: number;
  moneda: Moneda;
  /* El día que se devolvió la plata: ahí resta Finanzas. */
  fecha: string;
  /* Por qué cuenta salió la plata: el mismo medio con el que se pagó (tarjeta
     con tarjeta, cripto con una transferencia cripto). */
  procesadorId?: ID;
  /* Si salió de una cuenta en pesos: lo que fue en ARS y a qué cambio. */
  montoArs?: number;
  tipoCambio?: number;
  /* La prueba de que la plata salió. Obligatoria, salvo que la pasarela la
     informe (`referencia`). */
  comprobante?: Comprobante;
  /* «No descontar al closer»: se devuelve por decisión de la empresa (el
     perfil no encajaba) y el closer cobra igual. Por defecto se descuenta. */
  noDescontarAlCloser: boolean;
  estado: EstadoDevolucion;
  motivo?: string;
  notas?: string;
  /* La llamada que quedó en «Devolución». */
  sesionId?: ID;
  /* Lo que informa la pasarela ("stripe:re_3Q…"): con esto está atada a lo que
     vio la pasarela y la misma no entra dos veces. */
  referencia?: string;
  proveedor?: ProveedorPasarela;
  conciliadaEn?: string;
  cargadaPor?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
}

/* "retiro": plata que el dueño saca de la caja (el retiro de fin de año).
   No es un gasto del negocio: no resta del profit, sí de la caja.
   "caja": plata que entra o sale de una cuenta y no es ni un ingreso ni un gasto (Stripe devolvió lo que había retenido por una disputa). */
export type GrupoGasto = "directo" | "operativo" | "dueno" | "retiro" | "caja";

export interface Gasto {
  id: ID;
  categoria: string;
  grupo: GrupoGasto;
  concepto: string;
  monto: number;
  moneda: Moneda;
  /* El mes al que corresponde el gasto (el devengo): ahí cae en el estado de
     resultados. Un gasto de septiembre que se paga el 2 de octubre va a
     septiembre. */
  fecha: string;
  /* El día que se pagó (la caja y el arqueo). Sin esto, es el mismo `fecha`:
     así están todos los gastos que ya había. */
  fechaPago?: string;
  webinarId?: ID;
  recurrente: boolean;
  proveedor?: string;
  notas?: string;
  creadoEn: string;
  extra: Record<string, unknown>;
}

/* ==================================================================
   Honorarios del equipo: lo que cobra cada persona y la liquidación de
   cada mes. Viven en `honorarios` y `liquidaciones`, dos tablas que sólo
   leen y escriben los dueños (RLS con es_dueno()): el resto del equipo
   no las ve ni pidiéndolas por la API.
   ================================================================== */

/* Cómo se arma una parte de lo que cobra alguien. */
export type TipoConcepto =
  | "fijo"        // un monto por mes: sueldo, abono, honorario
  | "bono"        // un monto que se decide al liquidar: se ganó o no
  | "porcentaje"  // un % de algo que se mide
  | "tramo"       // un monto por cada X de algo que se mide
  | "unidad";     // una tarifa por pieza; cuántas, se carga al liquidar

/* Sobre qué se mide un variable. */
export type BaseMedicion =
  | "cash"             // Cash collected: todo lo que entró
  | "cash-neto"        // Cash collected post pasarelas: menos la comisión del procesador
  | "facturado"        // El valor total de las ventas cerradas en el mes
  | "profit"           // El resultado operativo sobre lo cobrado
  | "ventas"           // Cuántas ventas se cerraron
  | "llamadas"         // Llamadas agendadas (Agenda)
  | "llamadas-hechas"  // Llamadas que se hicieron
  | "resells"          // Resells agendados en el mes (la agenda de Customer Success)
  | "manual";          // Una cantidad que se carga al liquidar

/* De qué ventas sale lo medido, cuando sale de las ventas. */
export type AlcanceVentas = "todas" | "closer" | "setter" | "director";

/* Un escalón de una escala: desde ese % de cierre (fracción: 0.25 = 25%), se cobra `tasa`. `estricto`: recién al PASARLO («más del 30%»);
   sin eso, desde ese % inclusive («entre 25% y 30%» arranca en 25 justo). */
export interface EscalonDeCierre {
  desde: number;
  estricto?: boolean;
  tasa: number;
}

/* Un % que depende del % de cierre del mes de quien lo cobra. Hoy se mira un solo cierre: el de sus llamadas de resell. */
export interface EscalaCierre {
  de: "resell";
  /* De menor a mayor. Por debajo del primero vale la `tasa` del concepto. */
  escalones: EscalonDeCierre[];
}

export interface ConceptoPago {
  id: ID;
  tipo: TipoConcepto;
  nombre: string;
  moneda: Moneda;
  /* fijo, bono y tramo: el monto. unidad: la tarifa por pieza. */
  monto?: number;
  /* porcentaje: fracción, 0.15 = 15%. */
  tasa?: number;
  /* porcentaje de una comisión de closer: el % sube según su % de cierre del mes (Yari, 25/11: resell con menos de 25% de cierre 5%,
     entre 25% y 30% 10%, más de 30% 12%). `tasa` es el % de base (lo que cobra si no llega al primer escalón). Ver lib/escala-cierre.ts. */
  escala?: EscalaCierre;
  /* porcentaje y tramo: qué se mide. */
  base?: BaseMedicion;
  /* tramo: cada cuánto de la base se paga el monto (100.000 USD, 15 llamadas). */
  cada?: number;
  /* tramo de cantidades: lo que sobra de un mes (18 resells con tramos de 15: 3) pasa al que sigue. El primer mes («2026-10») cuyo
     sobrante pasa: ese mes arranca de cero (Aldana, 30/11: «se le pagan 15 y esos 3 quedan para el mes siguiente»). */
  acumulaDesde?: string;
  /* Cuando la base sale de las ventas: de cuáles. */
  alcance?: AlcanceVentas;
  /* Sólo las ventas de estos servicios (Hackear AI). Vacío: todos. En la
     comisión de las ventas que alguien cerró, agendó o dirige, la que
     nombra servicios vale para ésos EN VEZ de la general, no además. */
  productoIds?: ID[];
  /* Sin las ventas que cerró alguien que no comisiona (Yari). */
  sinVentasSinComision?: boolean;
  /* Sin las ventas marcadas "Excluida de marketing". En el profit se
     descuenta la parte de esas ventas, como el reparto de Finanzas. */
  sinExcluidasMarketing?: boolean;
  /* Sin las ventas de estas estrategias (embudos): por ejemplo VSL YouTube, que no comisiona, o una Venta interna que no es un
     lanzamiento. Vacío: cuentan todas. Finanzas no sabe filtrar por estrategia: con esto la comisión es un costo de la
     liquidación (entra a Finanzas al cerrarla). */
  sinEmbudoIds?: ID[];
  /* Las ventas de estas estrategias cuentan SIEMPRE, aunque su servicio no esté entre los de `productoIds` (Aldana, 19/11: el lanzamiento
     interno vende Upgrade AI y Principals y Agustín las comisiona; el Upgrade AI «natural» no). Se mira la estrategia con la que quedó la venta:
     por eso el asistente de venta tiene la opción «Lanzamiento interno». Sigue valiendo `sinEmbudoIds` y el resto de las reglas. */
  siempreEmbudoIds?: ID[];
  /* profit: sacarlo sobre lo suyo y no sobre el profit de toda la empresa (como
     lo calculan las hojas de comisión). Ingresos = lo cobrado de las
     ventas que le tocan (los servicios elegidos), en los días en que vale la
     regla; costos = los costos del mes de la empresa por la parte de días en
     que vale; y menos la comisión de quienes diga `descuentaComisionDe`.
     Apagado por defecto: el profit de siempre. */
  profitPropio?: boolean;
  /* profitPropio: el reembolso de una venta que no le suma (un resell, otra estrategia) no le resta. De ese cobro sólo le cuenta lo que se
     quedó el procesador, que ya está en los costos: igual que en las suyas, donde lo cobrado y lo devuelto se compensan (Aldana, 22/12:
     «lo que se le tendría que descontar es el % de costo de procesamiento que la plataforma nos cobra igual»). Sin esto, restan todos. */
  reembolsosSoloDeLoSuyo?: boolean;
  /* Sólo cuentan las ventas cerradas desde la fecha de inicio (`desde`): las
     cuotas que se cobran después de ventas anteriores no: quien empezó en agosto
     no cuenta lo que entra en septiembre de ventas de antes de agosto.
     Sin `desde`, no hace nada. */
  soloVentasDesdeInicio?: boolean;
  /* cash-neto: en vez de restar el procesador de cada cobro que le toca, se restan los procesadores de TODAS las ventas del mes (los
     de las de otros y los de las que no comisionan también): así lo cuenta Aldana para el director (Manuel, 28/10). Sin esto, los
     de sus cobros. */
  procesadoresDeTodas?: boolean;
  /* profitPropio: ids de miembros del equipo cuya comisión sobre el profit se
     resta del profit antes de sacar el porcentaje (por ejemplo, al socio se le
     descuenta la del director de tráfico). Se mira un solo nivel: la de ellos
     no puede depender de otra. */
  descuentaComisionDe?: ID[];
  /* llamadas: sólo las que llegaron con este utm_source ("Resell"). */
  utmSource?: string;
  /* Quién confirmó esta regla y cuándo (YYYY-MM-DD): «Yari», 2026-10-26. Sin esto la regla figura «sin confirmar» y la liquidación lo
     avisa antes de cerrar. Lo acordado, con sus palabras, va en `notas`. Si se cambia la regla en el asistente, la confirmación se borra. */
  confirmadaPor?: string;
  confirmadaEl?: string;
  /* unidad: cómo se llama la pieza, en singular ("reel complejo"). */
  unidad?: string;
  /* bono: qué tiene que pasar para ganarlo. Se lee al liquidar. */
  condicion?: string;
  /* Vigencia, YYYY-MM-DD. Un fijo que empieza o termina a mitad de mes
     se prorratea por días; un variable mide sólo esos días. */
  desde?: string;
  hasta?: string;
  notas?: string;
  /* Las versiones de una misma regla (Yari, 20/11: «que en cada momento te calcule las cosas como se calculaban en ese momento»).
     Cambiar cómo se calcula no pisa la regla: la de antes queda con `hasta` y la nueva arranca con `desde`, y todas llevan acá el
     id de la primera. Sin esto, es la primera (o la única). Ver lib/versiones-regla.ts. */
  versionDe?: ID;
  /* soloVentasDesdeInicio en una versión que no es la primera: el inicio de la regla de verdad (el `desde` de la primera). Sin esto,
     las ventas cuentan desde el `desde` de esta versión, que es el día del cambio y no el del inicio. */
  inicioVentas?: string;
}

/* Lo que cobra una persona: uno por persona, id `hon_<miembroId>`. */
export interface EsquemaPago {
  id: ID;
  miembroId: ID;
  conceptos: ConceptoPago[];
  /* En qué renglón de Finanzas cae lo que se le paga (una categoría de gasto). */
  categoriaGasto: string;
  /* Lo que todavía no se sabe ("consultar con Yari"): la liquidación lo avisa. */
  pendiente?: string;
  notas?: string;
  actualizadoEn: string;
  actualizadoPor?: string;
}

export type EstadoLiquidacion = "abierta" | "cerrada";

/* Lo que se carga a mano al liquidar, por persona y concepto
   (clave `miembroId:conceptoId`). */
export interface EntradaLiquidacion {
  /* unidad: cuántas piezas. porcentaje y tramo: lo medido, corregido a mano. */
  cantidad?: number;
  /* tramo que acumula: cuántos vienen del mes anterior, corregido a mano. Sin dato, los que sobraron (los calcula la app). */
  vienen?: number;
  /* bono: si lo ganó. Sin dato, lo ganó. */
  cumplido?: boolean;
  /* El monto del renglón corregido a mano: pisa la cuenta. */
  monto?: number;
  nota?: string;
}

/* Un monto que no sale de ningún concepto: un adelanto, un reintegro,
   una diferencia del mes anterior. Negativo, descuenta.

   Vive en la liquidación del mes al que corresponde (`liquidaciones.extras`,
   jsonb): se puede cargar mirando otro mes, y queda ahí esperando a que se
   abra esa liquidación. */
export interface ExtraLiquidacion {
  id: ID;
  miembroId: ID;
  concepto: string;
  monto: number;
  moneda: Moneda;
  /* Una nota para quien ejecuta el pago: "cobró US$ 500 en su cuenta
     personal: descontárselos". Sale en la persona, en «Copiar para
     mandarle» y en el resumen al cerrar. */
  nota?: string;
  /* Cuándo y quién lo cargó. */
  creadoEn?: string;
  creadoPor?: string;
  /* Si se cargó mirando la liquidación de otro mes: cuál ("2026-09"). */
  desdePeriodo?: string;
  /* Si es un adelanto de un renglón que se calcula solo (el bono por cada US$ 100.000 de cash que se pagó antes de llegar): cuál. Cuando ese
     renglón da, lo ya adelantado se resta y no se paga dos veces (Aldana, 01/11: «a Manu se le cuenta el bono otra vez»). */
  adelantoDe?: ID;
}

/* ---------- Cómo se llegó al monto de un renglón ----------
   Al calcular cada renglón, el motor (lib/honorarios.ts) deja escrita la
   cuenta con los números del mes. Al cerrar la liquidación queda en la foto
   (`resultado`), así un mes cerrado muestra lo que se calculó entonces y no
   lo que daría hoy. */

/* Un paso de la cuenta, de arriba hacia abajo: "base" arranca, "mas" y
   "menos" suman y restan, "por" multiplica, "tramos" divide en tramos
   completos y "igual" es un subtotal que lo anterior tiene que dar. */
export interface PasoDesglose {
  op: "base" | "mas" | "menos" | "por" | "tramos" | "igual";
  texto: string;
  valor: number;
  /* Cómo se escribe el valor: plata (en `moneda`), una cantidad, un % (el
     valor es la fracción: 0.05) o una fracción de `de` (15 días de 30). */
  formato: "plata" | "cantidad" | "tasa" | "fraccion";
  moneda?: Moneda;
  de?: number;
  /* Una aclaración corta. */
  nota?: string;
  /* De qué se compone el valor, para leerlo (no entra en la cuenta). `grupo` marca un subtotal. */
  partes?: { texto: string; valor: number; grupo?: boolean; nota?: string; aparte?: boolean }[];
}

/* Un cobro o una venta de los que entraron en lo medido. */
export interface ItemDesglose {
  fecha: string;
  cliente: string;
  servicio?: string;
  /* Cobros: la cuenta por la que entró (Stripe, Hotmart…). */
  procesador?: string;
  /* Lo cobrado, o el precio de la venta. */
  monto: number;
  /* Cobros: lo que se quedó el procesador y lo que quedó neto. */
  fee?: number;
  neto?: number;
  /* Cobros: quién cerró la venta (el closer de esa cuota) y por qué estrategia entró («Webinar», «Sin estrategia»): para
     chequear que no haya ventas de Yari ni lanzamientos internos en lo que se mide. Lo guardado antes no lo trae. */
  closer?: string;
  estrategia?: string;
  /* Sólo en la lista completa (`todos`): a qué cuota de la venta corresponde («Cuota 2 de 3») y cuándo se vendió. */
  cuota?: string;
  ventaFecha?: string;
  /* Sólo en los que no cuentan (`excluidos`): por qué una regla lo dejó afuera. */
  motivo?: string;
  /* Agendas (resells, llamadas): el día en que se reservó (la `fecha` es el de la llamada) y una aclaración corta («Testimonio»). */
  agendado?: string;
  nota?: string;
}

/* La lista corta: los más grandes, y cuántos faltan ver y cuánto suman. */
export interface ListaDesglose {
  /* «agendas»: lo que se cuenta por cantidad (resells agendados, llamadas), con el nombre de cada uno y sin montos (Aldana,
     21/12: la liquidación decía «36» y Lili contaba 37, y sin los nombres no había cómo encontrar cuál faltaba). */
  tipo: "cobros" | "ventas" | "agendas";
  titulo: string;
  /* La moneda de los montos de la lista: la del negocio. */
  moneda: Moneda;
  /* Cuántos entraron en total (los de `items` más los de `resto`). */
  total: number;
  items: ItemDesglose[];
  resto?: { cantidad: number; monto: number; fee?: number; neto?: number };
  /* Todos los cobros que entraron (por fecha), para verlos de a uno y copiarlos: sólo cuando `items` es un
     recorte. Lo guardado antes de que existiera no lo trae. */
  todos?: ItemDesglose[];
  /* Los cobros que parecen de esta persona (la venta que cerró, agendó o dirige) y una regla dejó afuera, con el motivo; por
     fecha. `totalExcluidos` es cuántos son en total (se guardan hasta 150). Sirve para comparar dos listas (los closers contra el director). */
  excluidos?: ItemDesglose[];
  totalExcluidos?: number;
  /* Agendas de un tramo que acumula: los que se suman del mes anterior (lo que sobró de su tramo; no tienen nombre acá). */
  vienen?: { cantidad: number; de: string };
}

/* Los reembolsos que le bajan la comisión a quien cobra del profit, uno por uno (Aldana, 22/12: «¿a quien cobra del profit se le descuenta cuando una
   venta se reembolsa?»: sí, pero estaba adentro de los costos del mes, en un solo número y sin decir de quién era). */
export interface ReembolsosDesglose {
  moneda: Moneda;
  /* Por fecha. `nota`: por qué esa venta no le suma en lo cobrado (es de otro servicio, de antes de su regla), aunque el reembolso igual sea un costo. */
  items: ItemDesglose[];
  total: number;
  /* Los que no le restan (ConceptoPago.reembolsosSoloDeLoSuyo): se nombran igual, con el motivo en `nota`, y no están en `total`. */
  noRestan?: ItemDesglose[];
  /* La parte de los costos que se le imputa (0 a 1); sin dato, entera. */
  imputado?: number;
  /* Su porcentaje y lo que baja la comisión por estos reembolsos. Sin dato cuando no baja nada (el mes dio pérdida) o cobra por tramos. */
  tasa?: number;
  baja?: number;
}

export interface DesgloseLinea {
  /* La regla, dicha en castellano: "5% del cash collected post pasarelas de las ventas que dirige". */
  regla: string;
  /* La cuenta, paso a paso: el último "igual" es el monto del renglón. */
  pasos: PasoDesglose[];
  moneda: Moneda;
  lista?: ListaDesglose;
  /* Sólo en lo que se cobra del profit, los meses con reembolsos. */
  reembolsos?: ReembolsosDesglose;
  /* Lo que conviene saber: se cargó a mano, se prorrateó, no hay profit. */
  avisos?: string[];
  /* Si se corrigió a mano: lo que daba la cuenta. El monto del renglón es el corregido. */
  correccion?: { cuentaDaba: number; nota?: string };
  /* Lo acordado con sus palabras (las notas de la regla) y quién la confirmó: null, sin confirmar; ausente, lo guardado antes de que
     existiera. Sólo en las comisiones (porcentaje y tramo). */
  criterio?: string;
  confirmada?: { por: string; el: string } | null;
}

export interface LineaLiquidada {
  /* conceptoId, `extra:<id>`, `devolucion:<id>:<rol>` o `arrastre:<mes>:<moneda>` */
  clave: string;
  conceptoId?: ID;
  extraId?: ID;
  /* La devolución que revierte esta comisión («Devolución de …», en rojo). */
  devolucionId?: ID;
  /* «devolucion»: lo que se le comisionó y se revierte. «arrastre»: lo que
     queda debiendo (en el mes que lo genera pasa al siguiente; en el que
     sigue se descuenta). «descuento»: el descuento por cierre del día.
     «pagado»: la diferencia entre la cuenta de la app y lo que se le pagó por fuera (Liquidacion.porFuera). */
  tipo: TipoConcepto | "extra" | "descuento" | "devolucion" | "arrastre" | "pagado";
  nombre: string;
  /* Cómo se llegó al monto, dicho en castellano. */
  detalle: string;
  moneda: Moneda;
  monto: number;
  /* El monto en la moneda base, con el tipo de cambio de la liquidación. */
  montoBase: number;
  variable: boolean;
  /* Sobre qué se midió y la pieza que se cuenta: con esto la pantalla sabe
     qué se carga en el renglón (cuántas piezas, cuántas llamadas). */
  base?: BaseMedicion;
  unidad?: string;
  /* Lo medido (cash, llamadas, piezas), si hay. */
  medido?: number;
  /* tramo que acumula: cuántos vinieron del mes anterior (los que se usaron en la cuenta) y cuántos pasan al que sigue. */
  vienen?: number;
  sobran?: number;
  /* Las comisiones de closers y del director y el reparto del profit:
     Finanzas ya las calcula de las ventas, así que al cerrar no se cargan
     como gasto (se contarían dos veces). */
  enFinanzas: boolean;
  /* Lo que falta cargar para que el renglón esté completo. */
  falta?: string;
  corregido?: boolean;
  /* Cómo se llegó al monto, con los números del mes. Las liquidaciones que
     se cerraron antes de que se guardara no lo tienen. */
  desglose?: DesgloseLinea;
  /* Sólo en los montos a mano: la nota para quien paga, y quién lo cargó
     y cuándo. */
  nota?: string;
  cargado?: string;
}

export interface PersonaLiquidada {
  miembroId: ID;
  nombre: string;
  puesto?: string;
  categoriaGasto: string;
  lineas: LineaLiquidada[];
  /* Lo que se le transfiere en cada moneda. */
  aPagar: Partial<Record<Moneda, number>>;
  /* Lo que el mes dejó en negativo (una devolución que se descontó de más):
     no se le paga nada y queda debiendo esto, que se descuenta del mes
     siguiente. Sólo si hay. */
  deuda?: Partial<Record<Moneda, number>>;
  /* Todo junto en la moneda base: el total, y cuánto es fijo y cuánto variable. */
  total: number;
  fijo: number;
  variable: number;
  /* Lo que falta definir de su arreglo (el aviso del esquema). */
  pendiente?: string;
  /* No tiene nada cargado en lo que cobra: no se le liquida nada (salvo la
     comisión que Finanzas le calcula con su tasa, si vende). */
  sinCargar?: boolean;
  /* Ya no está en el equipo, pero Finanzas le calcula comisión por cuotas de
     ventas suyas que entraron en el mes. */
  inactivo?: boolean;
  /* Se le pagó por fuera de la app (Liquidacion.porFuera): lo que se pagó manda sobre la cuenta. `cuentaDaba` es lo que daba la cuenta
     de la app sin eso, para compararlo. */
  pagadoPorFuera?: PagadoPorFuera & { cuentaDaba: number };
}

export interface ResultadoLiquidacion {
  personas: PersonaLiquidada[];
  total: number;
  fijo: number;
  variable: number;
  aPagar: Partial<Record<Moneda, number>>;
  tipoCambio: number;
  /* El profit del mes con esta liquidación adentro: la base de los % del profit. */
  profit: number;
  calculadoEn: string;
  /* Si cuenta sólo hasta un día del mes ("2026-10-25"): lo cobrado, vendido y medido de los días siguientes no entra. */
  corte?: string;
}

export interface PagoLiquidacion {
  pagadoEn: string;
  por?: string;
  /* De qué cuenta salió la plata (la última que se registró). Sin esto, el pago es sólo una marca: la caja no sabe de dónde salió (Aldana, 11/11). */
  cuentaId?: ID;
  /* Los gastos de la caja que son este pago: los que ya estaban cargados (del banco o a mano) y los que se crearon al registrarlo. */
  gastoIds?: ID[];
  /* De esos, los que creó el registro (se borran si se desmarca) y los que ya existían y el registro marcó como pago al equipo (se desmarcan). */
  creados?: ID[];
  marcados?: ID[];
  /* Se le pagó por fuera de la app (la planilla de Angelo, otro banco): ya está pagado y la caja no tiene nada que registrar. */
  fuera?: boolean;
}

/* Lo que se le pagó a una persona por fuera de la app, en la moneda base (Aldana, 23/11: la liquidación de agosto no daba lo que se le
   pagó a cada uno). Julio, agosto y septiembre de 2026 se liquidaron y pagaron con la planilla de Angelo; la app los recalcula con las
   reglas y los datos de hoy y no da lo mismo. Cargado esto, la persona cobra lo que se pagó: la cuenta queda al lado, para comparar. */
export interface PagadoPorFuera {
  monto: number;
  /* El día que salió la plata ("2026-09-04"). */
  fecha?: string;
  /* De dónde sale el dato: «Transacciones del Finance CFO, por Mercury». */
  nota?: string;
  /* Quién lo cargó y cuándo. */
  cargadoPor?: string;
  cargadoEn?: string;
}

export interface PorFueraDeLaApp {
  /* De dónde salen los montos, para todo el mes: «Planilla Finance CFO de Angelo (Payroll y Transacciones)». */
  fuente?: string;
  /* Por miembroId. */
  personas: Record<ID, PagadoPorFuera>;
  /* Los gastos de la planilla vieja que eran estos mismos pagos y se marcaron al cerrar (pagoDeEquipo), para desmarcarlos si se reabre. */
  marcados?: ID[];
}

export interface Liquidacion {
  /* `liq_<periodo>` */
  id: ID;
  /* El mes: "2026-09". */
  periodo: string;
  estado: EstadoLiquidacion;
  entradas: Record<string, EntradaLiquidacion>;
  extras: ExtraLiquidacion[];
  /* Pesos por dólar para lo que se paga en ARS. */
  tipoCambio?: number;
  /* Hasta qué día cuenta lo que se mide ("2026-10-25"): para pagar a mitad de mes o sin un día que todavía no cerró.
     Sin esto (o un día de fin de mes), cuenta el mes entero. Lo fijo no se recorta. */
  corte?: string | null;
  /* Lo que se le pagó a cada uno por fuera de la app (los meses que se pagaron con la planilla de Angelo). Quien está acá cobra eso. */
  porFuera?: PorFueraDeLaApp | null;
  /* Al cerrar, la foto de lo que se paga: cerrada no se recalcula aunque
     después entre un cobro atrasado. */
  resultado?: ResultadoLiquidacion | null;
  /* A quién ya se le pagó, por miembroId. */
  pagos: Record<ID, PagoLiquidacion>;
  /* Los gastos que se cargaron en Finanzas al cerrar. */
  gastoIds: ID[];
  cerradaEn?: string | null;
  cerradaPor?: string | null;
  creadoEn: string;
  actualizadoEn?: string;
}
