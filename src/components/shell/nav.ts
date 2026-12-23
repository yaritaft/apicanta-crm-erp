import {
  LayoutDashboard, Users, Sheet, CalendarDays, Video, Megaphone,
  GraduationCap, ClipboardList, Wallet, Settings, HandCoins, ArrowDownUp, Banknote, Landmark, UserCheck,
  ClipboardCheck, PhoneCall, ListChecks, FileInput, UserRound, CalendarCheck, TrendingUp, ArrowLeftRight, GitMerge, MessagesSquare, ChartLine,
  CircleDollarSign, MessageCircleReply,
} from "lucide-react";
import { BookOpen, ListTodo, MessageCircleQuestion, Mic, ScanSearch, Send, SquareKanban } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { areaDeRuta, esCuentaDeCloser, nivelDeRuta, nivelEn, type MiAcceso } from "@/lib/permisos";

/* Quién ve cada item lo dice su ruta (lib/permisos: areaDeRuta): Equipo y
   honorarios, sólo los dueños; el resto, según el tipo de cuenta. */
export interface ItemNav {
  href: string; texto: string; icono: LucideIcon; ayuda: string;
  /* Abre un asistente que guarda (cargar una venta, cerrar el día): sólo se
     ofrece a quien EDITA el área de esa pantalla. Quien sólo la ve la
     abriría para que la base le rechace lo que cargue. */
  edita?: boolean;
}
export interface GrupoNav { titulo: string; items: ItemNav[] }

/* La wiki (07/12, traída de Blue OS): los documentos del Drive de la empresa, leídos adentro de la app y al día. La ve todo el que entra
   (la base esconde las secciones que no le tocan), así que va al final de cada menú en su propio grupo y nunca es la pantalla de inicio. */
export const RUTA_DOCUMENTACION = "/documentacion";
const GRUPO_EMPRESA: GrupoNav = {
  titulo: "Empresa",
  items: [{ href: RUTA_DOCUMENTACION, texto: "Documentación", icono: BookOpen, ayuda: "Los documentos de la empresa (la oferta vigente, los guiones, los manuales): se leen acá, al día con el Drive, y se busca adentro de todos" }],
};

export const NAV: GrupoNav[] = [
  {
    titulo: "Negocio",
    items: [
      { href: "/panel", texto: "Dashboard & KPIs", icono: LayoutDashboard, ayuda: "Todas las métricas del negocio, en una tabla o en gráficos" },
      /* Cada uno ve el suyo; un dueño elige de quién mirarlo, tal cual lo ve esa persona. */
      { href: "/mi-panel", texto: "Mi panel", icono: UserRound, ayuda: "Lo tuyo en una pantalla: comisiones y cobros si vendés, a quién escribirle y a quién renovar si llevás el servicio. Los dueños pueden mirar el de cualquiera" },
    ],
  },
  {
    titulo: "Ventas",
    items: [
      { href: "/leads", texto: "Leads", icono: Users, ayuda: "Toda la gente interesada" },
      { href: "/crm", texto: "CRM", icono: Sheet, ayuda: "Cada llamada con todo lo de la persona: se filtra y se corrige como un Excel" },
      { href: "/follow-ups", texto: "Follow ups", icono: MessageCircleReply, ayuda: "A quién seguir hoy después de una llamada que no cerró, con el mensaje listo" },
      { href: "/qc-llamadas", texto: "QC de llamadas", icono: ScanSearch, ayuda: "Cada llamada de venta analizada contra el guion" },
      { href: "/agenda", texto: "Agenda", icono: CalendarDays, ayuda: "Las llamadas por día: entran solas desde Calendly" },
      { href: "/ventas", texto: "Ventas", icono: HandCoins, ayuda: "Cada venta con sus cuotas y cobros" },
      { href: "/clientes", texto: "Clientes", icono: UserCheck, ayuda: "La gente que compró: qué compró, cuánto pagó y si está al día" },
    ],
  },
  {
    titulo: "Crecimiento",
    items: [
      { href: "/webinars", texto: "Webinars", icono: Video, ayuda: "Registrados, asistencia y conversión" },
      { href: "/formularios", texto: "Formularios", icono: FileInput, ayuda: "Quién se anotó a cada webinar: unidos al grupo, contactados y teléfono para escribirles" },
      { href: "/grupos-whatsapp", texto: "Grupos de WhatsApp", icono: MessagesSquare, ayuda: "Cada grupo con cuánta gente hay, cuántos entraron, cuántos salieron y la retención, y todos sus integrantes" },
      { href: "/marketing", texto: "Marketing", icono: Megaphone, ayuda: "Campañas de Meta y costo por lead" },
      /* Es una pestaña de Marketing, no otra pantalla: el Shell marca el item más específico. */
      { href: "/marketing?nivel=conciliacion", texto: "Conciliación", icono: GitMerge, ayuda: "Quién agendó o compró y todavía no tiene su formulario atado, mes por mes" },
    ],
  },
  {
    titulo: "Programa",
    items: [
      { href: "/alumnos", texto: "Alumnos", icono: GraduationCap, ayuda: "Quién está cursando y cómo va" },
      /* Es una vista de Alumnos, no otra pantalla: el Shell marca el item más
         específico, así que acá se prende éste y no los dos. */
      { href: "/alumnos?seccion=pipeline", texto: "Pipeline de servicio", icono: SquareKanban, ayuda: "Cada alumno en la etapa que dice su Follow Up" },
      /* «Formularios» (reunión del 21/10), «de alumnos» para no confundirlo con Formularios de Crecimiento (los registros de la landing). */
      { href: "/reportes", texto: "Formularios de alumnos", icono: ClipboardList, ayuda: "El formulario semanal de cada alumno: respuestas, quién lo completa y su link" },
      /* Lili (23/10): la clase de entrevistas de los martes, con la inscripción en la app en vez del Google Form. */
      { href: "/simulacros", texto: "Simulacros", icono: Mic, ayuda: "La clase de entrevistas de los martes: quién se anotó y cómo le fue a cada uno" },
      /* Lili (24/10): las consultas de los jueves de quienes no pueden ir, con el formulario en la app en vez del Google Form. */
      { href: "/consultas", texto: "Consultas", icono: MessageCircleQuestion, ayuda: "Las consultas de los jueves de quienes no pueden ir a la clase, y si se respondieron" },
      /* Lili (03/12): los recordatorios de cada semana a los grupos de Telegram salen solos, a su hora. */
      { href: "/mensajes-automaticos", texto: "Mensajes automáticos", icono: Send, ayuda: "Los recordatorios que salen solos a los grupos de Telegram: qué dicen, a qué grupos van, qué días y a qué hora" },
      /* Customer Success (F2-09): la lista de a quién contactar hoy y la de Clientes del programa, con todo lo que lleva
         Lili. Son vistas de Alumnos; el nombre es «del programa» para no confundirla con Clientes, la de lo que pagaron. */
      { href: "/alumnos?seccion=hoy", texto: "A contactar hoy", icono: PhoneCall, ayuda: "Los alumnos a los que les toca el contacto de seguimiento, lo más vencido arriba" },
      { href: "/alumnos?seccion=clientes", texto: "Clientes del programa", icono: ListChecks, ayuda: "Cada alumno con todo lo de Customer Success: seguimiento, CV y LinkedIn, accesos y contrato" },
    ],
  },
  {
    titulo: "Administración",
    items: [
      /* Finanzas en seis: los pasos del mes (conciliar, validar cobros, caja, gastos y liquidación adentro de cada paso), los
         Saldos (cuánta plata hay en cada cuenta: lo de arriba de la Caja), el Flujo de fondos (cómo sigue), el End of Day (el cierre del día, como el de los closers),
         el P&L y Transacciones (todo lo que entró y salió, de todas las cuentas). Caja y Conciliación siguen andando por su link. */
      { href: "/finanzas", texto: "Finanzas", icono: Wallet, ayuda: "Los pasos del mes: conciliar, validar cobros, caja, gastos y liquidación" },
      { href: "/finanzas/saldos", texto: "Saldos", icono: Landmark, ayuda: "Cuánta plata hay en cada cuenta y cuánta entró y salió en el mes" },
      { href: "/finanzas/flujo", texto: "Flujo de fondos", icono: ChartLine, ayuda: "Cuánta plata hay para operar y cómo sigue, día por día, con las cuotas que vencen y los gastos que vienen" },
      { href: "/finanzas/end-of-day", texto: "End of Day", icono: CalendarCheck, ayuda: "El cierre del día de Finanzas: contá tarea por tarea cómo te fue" },
      { href: "/finanzas/resultados", texto: "P&L", icono: TrendingUp, ayuda: "El estado de resultados: lo facturado y lo realmente cobrado, lado a lado" },
      { href: "/finanzas/transacciones", texto: "Transacciones", icono: ArrowLeftRight, ayuda: "Todo lo que entró y salió, de todas las cuentas: cobros, gastos, devoluciones y pases" },
      /* Lo único de Finanzas para quien tiene el permiso «Ventas y cash» (Santiago, 12/11): sin gastos, cuentas, caja ni honorarios. */
      { href: "/finanzas/ventas-y-cash", texto: "Ventas y cash", icono: CircleDollarSign, ayuda: "Lo vendido y lo cobrado (Cash Collected) del período, por servicio, por vendedor y día por día" },
      { href: "/equipo", texto: "Equipo y honorarios", icono: Banknote, ayuda: "Quién es quién, con qué entra a la app y cuánto cobra" },
      { href: "/ajustes", texto: "Ajustes", icono: Settings, ayuda: "Cómo funciona la app: el catálogo, el CRM, las conexiones y los datos" },
    ],
  },
  {
    /* Proyectos y tareas (Julieta, 12/2026): el Blue Tasks de Blue OS. Es de todo el equipo (área "comun" en lib/permisos), así que va
       al final (antes de Documentación): no es el inicio de nadie. El menú mínimo del closer no lo trae (por link se abre igual). */
    titulo: "Equipo",
    items: [
      { href: "/tareas", texto: "Proyectos y tareas", icono: ListTodo, ayuda: "Tus tareas, cada proyecto en lista, tablero o Gantt, los objetivos atados a los KPIs y lo que propone Julieta" },
    ],
  },  GRUPO_EMPRESA,
];

/* El menú del closer (una cuenta que ve sólo lo suyo): pocas entradas y nada
   más. «Mis llamadas» es el CRM de hoy, «Cerrar el día» es el cierre del día
   y «Cargar venta» abre el asistente de venta. Leads, Clientes y el
   resto siguen abiertos por link, filtrados a lo suyo por la base: sólo se
   esconden del menú. «Cerrar el día» y «Cargar venta» guardan, así que piden
   editar el CRM y Ventas (`edita`); «Mis llamadas» alcanza con verla. */
export const NAV_CLOSER: GrupoNav[] = [
  {
    titulo: "Tu día",
    items: [
      { href: "/mis-llamadas", texto: "Mis llamadas", icono: PhoneCall, ayuda: "Tus llamadas de hoy: cargá cómo terminó cada una" },
      { href: "/follow-ups", texto: "Follow ups", icono: MessageCircleReply, ayuda: "A quién seguir hoy después de una llamada que no cerró, con el mensaje listo" },
      { href: "/mi-panel", texto: "Mi panel", icono: UserRound, ayuda: "Tus comisiones, tus cuotas por cobrar y tus próximas llamadas" },
      { href: "/crm", texto: "CRM", icono: Sheet, ayuda: "Todas tus llamadas, de cualquier día: se filtran y se corrigen como un Excel" },
      /* Dante (20/11): «los closers podemos tener acceso al panel de agenda? Es más práctico para ver a los leads que tuvimos». Ya se abría por
         link; ahora está en el menú. Cada closer ve sus llamadas (la base lo filtra); con «Leads de todos», las de todos. */
      { href: "/agenda", texto: "Agenda", icono: CalendarDays, ayuda: "Tus llamadas por día, con los leads que tuviste: entran solas desde Calendly" },
      { href: "/ventas", texto: "Ventas", icono: HandCoins, ayuda: "Tus ventas con sus cuotas y cobros: lo que falta cobrar, registrar un pago o corregirlo" },
      { href: "/cerrar-el-dia", texto: "Cerrar el día", icono: ClipboardCheck, ayuda: "Pasá por tus llamadas y contá cómo terminó cada una", edita: true },
      { href: "/cargar-venta", texto: "Cargar venta", icono: HandCoins, ayuda: "Cargá una venta nueva: pasa a cliente", edita: true },
    ],
  },  GRUPO_EMPRESA,
];

export const TODOS_LOS_ITEMS = [...NAV, ...NAV_CLOSER].flatMap((g) => g.items);

/* Las pantallas que no están en el menú (se llega desde un paso o con ⌘K): sólo para que la barra de arriba diga dónde estás. */
export const PANTALLAS_SIN_MENU: { href: string; texto: string; ayuda: string }[] = [
  { href: "/finanzas/caja", texto: "Caja", ayuda: "Cuánta plata hay en las cuentas y cuántos meses de vida le da al negocio" },
  { href: "/finanzas/detalle", texto: "Detalle de finanzas", ayuda: "Fila por fila: qué se debe, en qué se fue la plata y cuánto comisiona cada uno" },
  { href: "/alumnos?seccion=testimonios", texto: "Testimonios", ayuda: "Quién grabó, con quién y en qué quedó cada video" },
  { href: "/alumnos?seccion=resells", texto: "Resells", ayuda: "Cada llamada de renovación y en qué quedó" },
  { href: "/alumnos?seccion=cvs", texto: "Revisión de CVs", ayuda: "En qué etapa está el CV de cada alumno" },
  { href: "/alumnos?seccion=wisboo", texto: "Wisboo y la app", ayuda: "Quién tiene acceso en Wisboo y cómo está en la app" },
  { href: "/alumnos?seccion=zoom", texto: "Sesiones de Zoom", ayuda: "Las clases por Zoom y quién estuvo" },
  { href: "/conciliacion", texto: "Conciliación de cobros", ayuda: "La plata que entró a una pasarela y hay que asignar a su cuota para que cuente como cobrada" },
];

/* De un menú, lo que esa cuenta puede usar: lo que ve y, si el item guarda
   algo (`edita`), sólo si edita su área. */
function alAlcance(menu: GrupoNav[], a: MiAcceso | null): GrupoNav[] {
  return menu
    .map((g) => ({ ...g, items: g.items.filter((i) => nivelDeRuta(a, i.href) >= (i.edita ? 2 : 1)) }))
    .filter((g) => g.items.length > 0);
}

/* El closer con «Leads de todos» no tiene sólo lo suyo: el CRM y la Agenda le muestran a toda la empresa, y el menú lo dice (Mariano, 30/11:
   «¿cómo hago para buscar un lead en el CRM macro de la empresa?»; la pantalla decía «Todas tus llamadas»). */
const DE_TODA_LA_EMPRESA: Record<string, string> = {
  "/crm": "Las llamadas de toda la empresa: buscá a cualquier lead, aunque lo haya atendido otro",
  "/agenda": "Las llamadas de toda la empresa, por día: entran solas desde Calendly",
};

/* El menú de quien está usando la app: lo que su tipo de cuenta ve; el
   closer, el mínimo. Un tipo de «sólo lo suyo» que no tiene CRM ni Ventas
   (Customer Success, Marketing…, porque el interruptor se puede marcar en
   cualquier tipo) se quedaría sin ninguna de las tres entradas y sin forma de
   moverse: ése usa el menú de siempre, con lo que ve. */
export function navPara(a: MiAcceso | null): GrupoNav[] {
  /* El menú del closer es para quien tiene el CRM o Ventas: que Customer Success vea «Mi panel» (por Alumnos) no lo hace closer. */
  const delCloser = esCuentaDeCloser(a) && (nivelEn(a, "crm") >= 1 || nivelEn(a, "ventas") >= 1) ? alAlcance(NAV_CLOSER, a) : [];
  if (delCloser.length === 0) return alAlcance(NAV, a);
  if (!a?.veTodosLosLeads) return delCloser;
  return delCloser.map((g) => ({ ...g, items: g.items.map((i) => (DE_TODA_LA_EMPRESA[i.href] ? { ...i, ayuda: DE_TODA_LA_EMPRESA[i.href] } : i)) }));
}

/* A dónde va el inicio: el Dashboard, o la primera pantalla que ve (el
   closer, al CRM). Siempre una ruta de su menú; sólo un tipo que no ve nada
   cae en el Dashboard, que tampoco ve. */
export function inicioPara(a: MiAcceso | null): string {
  /* Customer Success (Alumnos y Clientes, sin Dashboard, CRM ni Ventas)
     arranca en Mi panel (lo que le toca hoy), no en Clientes. */
  if (nivelDeRuta(a, "/alumnos") > 0 && ["/panel", "/crm", "/leads", "/ventas"].every((r) => nivelDeRuta(a, r) === 0)) return "/mi-panel";
  /* Ni Documentación ni lo común a todos (Proyectos y tareas) son el inicio: el inicio es la primera pantalla de su trabajo. */
  return navPara(a).flatMap((g) => g.items).find((i) => i.href !== RUTA_DOCUMENTACION && areaDeRuta(i.href) !== "comun")?.href ?? "/panel";
}
