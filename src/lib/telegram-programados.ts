/* ==================================================================
   Mensajes automáticos a los grupos de Telegram (Lili, 03/12).

   Lili mandaba a mano, cada semana y a horario, los recordatorios a los
   grupos de alumnos y un día se le pasó uno. LA RAÍZ: dependía de que una
   persona se acordara, y si no salía nadie se enteraba. Ahora cada
   recordatorio es una fila (supabase/telegram-programados.sql) con su
   texto, sus grupos, sus días y su hora de Argentina; una pasada cada
   minuto lo manda (lib/telegram-programados-servidor.ts) y, si no sale,
   avisa en la campanita.

   Acá lo puro: cuándo le toca a cada uno, qué falta mandar, los links que
   se completan solos en el texto y los textos de la pantalla.
   ================================================================== */

export interface MensajeProgramado {
  id: string;
  nombre: string;
  texto: string;
  /* chatId de telegram_grupos. */
  grupos: string[];
  /* 0 = domingo … 6 = sábado. */
  dias: number[];
  /* Hora de Argentina, «HH:MM»: la primera de `horas` (la base la exige; los mensajes de antes de las horas múltiples sólo tienen ésta). */
  hora: string;
  /* Todas las horas a las que sale (Argentina, «HH:MM»), de menor a mayor. Juan Cruz (04/12): un mensaje puede salir a varias horas. */
  horas?: string[];
  activo: boolean;
  /* Días en que no sale (un feriado, una clase que se mueve), «aaaa-mm-dd». */
  saltear: string[];
  /* Sólo esos días, «aaaa-mm-dd» (Lili, 07/12: las salas de Hackear AI del 9 y el 16/12 pasan al viernes). Con fechas, `dias` no
     cuenta: sale esos días y nunca más. Vacío: sale todas las semanas los `dias`. */
  fechas?: string[];
  orden: number;
  creadoEn?: string;
  creadoPor?: string | null;
  actualizadoEn?: string;
  actualizadoPor?: string | null;
}

export type EstadoEnvio = "enviando" | "enviado" | "error" | "no_salio";

export interface EnvioProgramado {
  id: string;
  programadoId: string;
  fecha: string;
  chatId: string;
  debiaSalir: string;
  estado: EstadoEnvio;
  intentos: number;
  error: string | null;
  enviadoEn: string | null;
  mensajeId: number | null;
  texto: string | null;
  actualizadoEn?: string;
}

/* Argentina está siempre 3 horas detrás de UTC (sin horario de verano desde 2009). Se calcula con milisegundos y getUTC*:
   no depende del huso de la máquina ni del ajuste de lib/hora-argentina.ts. */
const DESFASE_MS = 3 * 3600_000;
const MIN_MS = 60_000;

/** Hasta cuántos minutos después de su hora todavía se manda (si la pasada se atrasó o Telegram falló): más tarde ya no sirve
    («en 15 minutos empieza» a la media hora confunde) y queda como «no salió», con aviso. */
export const VENTANA_MIN = 15;
/** Cuántas veces se intenta en la ventana antes de avisar que falla (una por minuto). */
export const INTENTOS_ANTES_DE_AVISAR = 3;
/** Tope de intentos de un mismo envío. */
export const MAX_INTENTOS = 10;
/** Cuántos días para atrás mira la pasada para avisar de los que no salieron. */
export const DIAS_DE_VIGIA = 2;

export const NOMBRE_DIA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"] as const;
export const NOMBRE_DIA_CORTO = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"] as const;
/* El orden en que se muestran: la semana de trabajo primero. */
export const DIAS_EN_ORDEN = [1, 2, 3, 4, 5, 6, 0] as const;

export const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const FECHA_VALIDA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** El día (aaaa-mm-dd), el día de la semana y los minutos desde las 0 h, en Argentina, de un instante. */
export function enArgentina(ms: number): { fecha: string; dia: number; minutos: number } {
  const d = new Date(ms - DESFASE_MS);
  return {
    fecha: d.toISOString().slice(0, 10),
    dia: d.getUTCDay(),
    minutos: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

/** El instante (ms) de una fecha y hora de Argentina. */
export function instanteDe(fecha: string, hora: string): number {
  return Date.parse(`${fecha}T${hora}:00.000Z`) + DESFASE_MS;
}

const diaDeFecha = (fecha: string): number => new Date(`${fecha}T12:00:00.000Z`).getUTCDay();
const sumarDias = (fecha: string, n: number): string => new Date(Date.parse(`${fecha}T12:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** La clave de un envío: el mismo mensaje, el mismo día, a la misma hora y al mismo grupo es uno solo (también si dos pasadas corren
    a la vez). */
export const idDeEnvio = (programadoId: string, fecha: string, hora: string, chatId: string): string => `${programadoId}|${fecha}|${hora}|${chatId}`;

/** Las horas a las que sale, válidas, sin repetir y en orden (si no tiene `horas`, la única `hora` de antes). */
export function horasDe(p: Pick<MensajeProgramado, "hora" | "horas">): string[] {
  const l = p.horas?.length ? p.horas : [p.hora];
  return [...new Set(l.filter((h) => HORA_VALIDA.test(h)))].sort();
}

type ParaCalendario = Pick<MensajeProgramado, "activo" | "dias" | "saltear" | "grupos" | "hora" | "horas" | "fechas">;

/** Las fechas puntuales en que sale, válidas, sin repetir y en orden (vacío: es de todas las semanas). */
export function fechasDe(p: Pick<MensajeProgramado, "fechas">): string[] {
  return [...new Set((p.fechas ?? []).filter((f) => FECHA_VALIDA.test(f)))].sort();
}

/** Si sale sólo en fechas puntuales (y no todas las semanas). */
export const esPorFechas = (p: Pick<MensajeProgramado, "fechas">): boolean => fechasDe(p).length > 0;

/** Si ese día está en su calendario, sin mirar si está prendido ni salteado: ese día de la semana o una de sus fechas. */
const estaEnElCalendario = (p: Pick<MensajeProgramado, "dias" | "fechas">, fecha: string): boolean =>
  esPorFechas(p) ? fechasDe(p).includes(fecha) : p.dias.includes(diaDeFecha(fecha));

/** Si le toca salir ese día (activo, en su calendario, no salteado, con grupos y alguna hora). */
export function leTocaElDia(p: ParaCalendario, fecha: string): boolean {
  return p.activo && horasDe(p).length > 0 && p.grupos.length > 0 && estaEnElCalendario(p, fecha) && !p.saltear.includes(fecha);
}

/** Si es de fechas puntuales y ya pasaron todas (con su ventana): no va a salir más. */
export function yaTermino(p: Pick<MensajeProgramado, "fechas" | "hora" | "horas">, ahora: number): boolean {
  const f = fechasDe(p), h = horasDe(p);
  return f.length > 0 && h.length > 0 && ahora >= instanteDe(f[f.length - 1], h[h.length - 1]) + VENTANA_MIN * MIN_MS;
}

export interface Pendiente { programado: MensajeProgramado; fecha: string; hora: string; chatId: string; debiaSalir: number; id: string }

/** Lo que hay que mandar ahora: le toca hoy, ya pasó su hora y no hace más de VENTANA_MIN, y para ese grupo todavía no salió
    (ni se está mandando, ni se agotaron los intentos). `envios`: los de hoy, por id. */
export function pendientesAhora(programados: readonly MensajeProgramado[], envios: ReadonlyMap<string, Pick<EnvioProgramado, "estado" | "intentos">>, ahora: number): Pendiente[] {
  const { fecha } = enArgentina(ahora);
  const salida: Pendiente[] = [];
  for (const p of programados) {
    if (!leTocaElDia(p, fecha)) continue;
    for (const hora of horasDe(p)) {
      const debiaSalir = instanteDe(fecha, hora);
      if (ahora < debiaSalir || ahora >= debiaSalir + VENTANA_MIN * MIN_MS) continue;
      for (const chatId of p.grupos) {
        const id = idDeEnvio(p.id, fecha, hora, chatId);
        const e = envios.get(id);
        if (e && (e.estado !== "error" || e.intentos >= MAX_INTENTOS)) continue;
        salida.push({ programado: p, fecha, hora, chatId, debiaSalir, id });
      }
    }
  }
  return salida;
}

/** Los que tenían que salir en los últimos DIAS_DE_VIGIA días, ya se les pasó la ventana y no salieron: para avisar y anotarlos
    como «no salió» (si la pasada no corrió, Telegram los rechazó todas las veces o se cortó a mitad de camino). */
export function noSalieron(programados: readonly MensajeProgramado[], envios: ReadonlyMap<string, Pick<EnvioProgramado, "estado">>, ahora: number): Pendiente[] {
  const hoy = enArgentina(ahora).fecha;
  const salida: Pendiente[] = [];
  for (let n = DIAS_DE_VIGIA; n >= 0; n--) {
    const fecha = sumarDias(hoy, -n);
    for (const p of programados) {
      if (!leTocaElDia(p, fecha)) continue;
      /* Sólo lo que se programó antes de su hora: uno creado o activado a las 10:30 no «faltó» a las 10. */
      const desde = Date.parse(p.actualizadoEn ?? p.creadoEn ?? "") || 0;
      for (const hora of horasDe(p)) {
        const debiaSalir = instanteDe(fecha, hora);
        if (ahora < debiaSalir + VENTANA_MIN * MIN_MS || debiaSalir < desde) continue;
        for (const chatId of p.grupos) {
          const id = idDeEnvio(p.id, fecha, hora, chatId);
          const e = envios.get(id);
          if (e && (e.estado === "enviado" || e.estado === "no_salio")) continue;
          salida.push({ programado: p, fecha, hora, chatId, debiaSalir, id });
        }
      }
    }
  }
  return salida;
}

/** El próximo momento en que sale (ms), o null si no tiene días, grupos o está pausado. */
export function proximoEnvio(p: ParaCalendario, ahora: number): number | null {
  if (!p.activo || !p.grupos.length || !horasDe(p).length) return null;
  const hoy = enArgentina(ahora).fecha;
  const porFechas = esPorFechas(p);
  if (!porFechas && !p.dias.length) return null;
  const candidatas = porFechas ? fechasDe(p).filter((f) => f >= hoy) : Array.from({ length: 371 }, (_, n) => sumarDias(hoy, n));
  for (const fecha of candidatas) {
    if (!leTocaElDia(p, fecha)) continue;
    for (const hora of horasDe(p)) {
      const t = instanteDe(fecha, hora);
      if (t > ahora) return t;
    }
  }
  return null;
}

/* ---------- Los links que se completan solos ---------- */

export interface Variables {
  link_reporte: string;
  link_simulacro: string;
  link_consultas: string;
  zoom_martes: string;
  zoom_miercoles: string;
  zoom_jueves: string;
}

export const VARIABLES: { clave: keyof Variables; que: string }[] = [
  { clave: "link_reporte", que: "el link del reporte semanal" },
  { clave: "link_simulacro", que: "el link para anotarse al simulacro" },
  { clave: "link_consultas", que: "el link para dejar consultas" },
  { clave: "zoom_martes", que: "la sala de Zoom del martes" },
  { clave: "zoom_miercoles", que: "la sala de Zoom del miércoles" },
  { clave: "zoom_jueves", que: "la sala de Zoom del jueves" },
];

/** Las variables del texto que no existen o que no tienen valor (para no mandar «{zoom_martes}» al grupo). */
export function variablesSinValor(texto: string, v: Partial<Variables>): string[] {
  const faltan = new Set<string>();
  for (const m of texto.matchAll(/\{([a-z_]+)\}/g)) {
    const val = (v as Record<string, string | undefined>)[m[1]];
    if (!val?.trim()) faltan.add(m[1]);
  }
  return [...faltan];
}

/** El texto con los links puestos. Las variables sin valor quedan como están (variablesSinValor las avisa antes). */
export function completarTexto(texto: string, v: Partial<Variables>): string {
  return texto.replace(/\{([a-z_]+)\}/g, (todo, clave: string) => (v as Record<string, string | undefined>)[clave]?.trim() || todo).trim();
}

/* ---------- Textos de la pantalla ---------- */

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

const yLista = (l: string[]) => l.join(", ").replace(/, ([^,]+)$/, " y $1");

/** «miércoles 09/12». */
export function fechaCorta(fecha: string): string {
  return `${NOMBRE_DIA[diaDeFecha(fecha)].toLowerCase()} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/** «Lunes a las 10:00», «Martes, miércoles y jueves a las 17:45 y 18:00», «Todos los días a las 9:00»,
    «Sólo el viernes 11/12 y el viernes 18/12 a las 10:00». */
export function cuandoSale(p: Pick<MensajeProgramado, "dias" | "hora" | "horas" | "fechas">): string {
  const fechas = fechasDe(p);
  if (fechas.length) return `Sólo ${yLista(fechas.map((f) => `el ${fechaCorta(f)}`))} a las ${yLista(horasDe(p))}`;
  const dias = DIAS_EN_ORDEN.filter((d) => p.dias.includes(d));
  if (!dias.length) return "Sin días elegidos";
  const nombres = dias.length === 7 ? "Todos los días"
    : dias.length === 5 && dias.every((d) => d >= 1 && d <= 5) ? "De lunes a viernes"
      : dias.map((d, i) => (i === 0 ? NOMBRE_DIA[d] : NOMBRE_DIA[d].toLowerCase())).join(", ").replace(/, ([^,]+)$/, " y $1");
  return `${nombres} a las ${yLista(horasDe(p))}`;
}

/** «hoy a las 17:45», «mañana a las 10:00», «el lunes 07/12 a las 10:00». */
export function cuandoEs(t: number, ahora: number): string {
  const a = enArgentina(t), h = enArgentina(ahora);
  const hora = hhmm(a.minutos);
  if (a.fecha === h.fecha) return `hoy a las ${hora}`;
  if (a.fecha === sumarDias(h.fecha, 1)) return `mañana a las ${hora}`;
  return `el ${NOMBRE_DIA[a.dia].toLowerCase()} ${a.fecha.slice(8, 10)}/${a.fecha.slice(5, 7)} a las ${hora}`;
}

/** Lo que hay que corregir antes de guardar, o null. */
export function problemaDe(p: Pick<MensajeProgramado, "texto" | "grupos" | "dias" | "hora" | "horas" | "fechas">, v?: Partial<Variables>): string | null {
  if (!p.texto.trim()) return "Escribí el mensaje.";
  if (p.texto.length > 4000) return "El mensaje es muy largo para Telegram (hasta 4.000 letras).";
  if (!p.grupos.length) return "Elegí al menos un grupo.";
  if ((p.fechas ?? []).some((f) => !FECHA_VALIDA.test(f))) return "Hay una fecha mal escrita.";
  if (!p.dias.length && !esPorFechas(p)) return "Elegí al menos un día o una fecha.";
  if ((p.horas ?? []).some((h) => !HORA_VALIDA.test(h)) || !horasDe(p).length) return "Elegí al menos una hora (como 10:00).";
  const conocidas = new Set(VARIABLES.map((x) => x.clave as string));
  const raras = [...p.texto.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).filter((c) => !conocidas.has(c));
  if (raras.length) return `No conozco {${raras[0]}}: usá uno de los links de la lista.`;
  if (v) {
    const sin = variablesSinValor(p.texto, v);
    if (sin.length) return `Falta cargar {${sin[0]}} (Ajustes → Contratos y accesos → mail de bienvenida, salas de Zoom).`;
  }
  return null;
}

/** Un id nuevo para un mensaje creado desde la pantalla. */
export const idNuevoProgramado = (): string => `tgp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Lo que dice el aviso a la campanita cuando uno no salió. */
export function textoDelAviso(p: Pick<MensajeProgramado, "nombre">, hora: string, grupo: string, fecha: string, error: string | null): { titulo: string; cuerpo: string } {
  const dia = `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
  return {
    titulo: `No salió el mensaje automático «${p.nombre || "sin nombre"}»`,
    cuerpo: `Tenía que salir el ${dia} a las ${hora} en «${grupo}»${error ? ` y Telegram contestó: ${error}` : ""}. Mandalo a mano y fijate en Servicio → Mensajes automáticos qué pasó.`,
  };
}
