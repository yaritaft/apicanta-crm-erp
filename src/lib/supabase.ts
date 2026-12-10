"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/* Si las dos variables estan, la app usa la nube y pide login.
   Si no, sigue andando contra el navegador, sin login. */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const clave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const hayNube: boolean = Boolean(url && clave);

export const nube: SupabaseClient | null = hayNube
  ? createClient(url as string, clave as string, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        /* El magic link vuelve con la sesion en el hash de la URL. */
        detectSessionInUrl: true,
        flowType: "pkce",
      },
    })
  : null;

/* Las tablas se llaman igual que las colecciones del estado y sus columnas
   igual que los campos de types.ts, asi que no hace falta mapear nada. */
export const TABLAS = [
  "etapas", "webinars", "contactos", "leads", "alumnos", "sesiones", "reportes",
  "campanias",
  "metas", "campos", "actividad",
  "productos", "procesadores", "embudos", "equipo",
  "ventas", "cuotas", "pagos", "gastos", "movimientos",
  /* El chat del equipo en la ficha de cada persona, y hasta dónde lo leyó cada uno (los tildes) */
  "comentarios", "chat_lecturas",
  /* La foto de perfil de cada uno (la piden al entrar). */
  "fotos_perfil",
  /* Los arqueos de caja (Finanzas → Caja) */
  "arqueos",
  /* Los movimientos entre cuentas propias (Finanzas → Caja) */
  "traspasos",
  /* La plata que se devolvió a clientes (supabase/devoluciones.sql) */
  "devoluciones",
  /* Los gastos que se repiten todos los meses (Finanzas → Gastos fijos) */
  "gastos_recurrentes",
  /* Jerarquia de Meta. `ad_insights` es la unica cuyo nombre no coincide con
     su coleccion (`adInsights`): Postgres va en snake_case y la app en
     camelCase, asi que store.ts la mapea a mano. */
  "campaigns", "adsets", "ads", "ad_insights",
  /* Las columnas del pipeline de servicio de alumnos. Tampoco coincide con su
     coleccion (`etapasServicio`): la escriben acciones propias del store. */
  "etapas_servicio",
  /* Lo que cobra cada uno y las liquidaciones. Sólo las leen los dueños: para
     el resto el SELECT vuelve vacío (RLS), sin error. */
  "honorarios", "liquidaciones",
  /* Los tipos de cuenta (supabase/tipos-cuenta.sql): qué ve y edita cada uno.
     Tampoco se llama como su colección (`tiposCuenta`). */
  "tipos_cuenta",
  /* Customer Success (supabase/customer-success.sql): el seguimiento de cada
     alumno y sus testimonios. */
  "seguimiento_alumnos", "testimonios",
  /* La agenda de resells de Customer Success (supabase/customer-success-lili.sql). */
  "resells",
  /* La revisión de CVs de Customer Success (supabase/revision-cv.sql). No se llama como su colección (`revisionesCv`). */
  "revisiones_cv",
  /* Proyectos y tareas (supabase/proyectos.sql, Julieta). tarea_comentarios no se llama como su colección (`tareaComentarios`). */
  "proyectos", "tareas", "tarea_comentarios", "objetivos", "plantillas",
] as const;

export type Tabla = (typeof TABLAS)[number];

/* Tablas que pueden no existir todavia en una base creada con una version
   anterior del modelo. Si faltan, la app sigue andando con esa coleccion
   vacia en vez de caerse entera: el SQL se corre cuando se pueda. */
export const TABLAS_OPCIONALES = new Set<string>([
  "movimientos",
  /* `campanias` quedo huerfana: Marketing lee de la jerarquia de Meta y ya
     nadie le escribe. Se pasa a opcional ANTES de tirarla, no despues: si se
     borrara de la base estando en TABLAS a secas, el SELECT de cargarDeLaNube
     devolveria PGRST205 y no se romperia Marketing — se romperia la app
     entera al entrar. Asi el dia que se tire, no pasa nada. */
  "campanias",
  /* `contactos` es nueva: hasta que el SQL corra, la app sigue leyendo la
     identidad de `leads` como siempre. */
  "contactos",
  /* El chat de la ficha: hasta que corra supabase/comentarios.sql, la app
     anda igual y el chat queda sólo en este navegador. */
  "comentarios",
  /* Los tildes del chat: hasta que corra supabase/chat-adjuntos.sql, el chat anda sin «leído». */
  "chat_lecturas",
  /* Las fotos de perfil: hasta que corra supabase/fotos-perfil.sql, nadie la pide y se ven las iniciales. */
  "fotos_perfil",
  /* Los arqueos: hasta que corra supabase/arqueos.sql, quedan en este navegador. */
  "arqueos",
  /* Los movimientos entre cuentas: hasta que corra supabase/traspasos.sql,
     quedan en este navegador y la sincronización no guarda los que detecta. */
  "traspasos",
  /* Las devoluciones: hasta que corra supabase/devoluciones.sql no hay dónde
     guardarlas (la app lo avisa al cargar una). */
  "devoluciones",
  /* Los gastos fijos: hasta que corra supabase/gastos-recurrentes.sql, quedan
     en este navegador y el aviso del menú anda igual. */
  "gastos_recurrentes",
  /* Las cuatro de Meta entran como opcionales hasta que el ALTER este corrido
     en todas las bases. Mientras tanto la app sigue con esas colecciones
     vacias en vez de caerse entera. */
  "campaigns", "adsets", "ads", "ad_insights",
  /* Nueva (supabase/alumnos-servicio.sql). Hasta que corra, el pipeline de
     alumnos anda con las etapas de siempre y no guarda los cambios de etapas. */
  "etapas_servicio",
  /* Nuevas (supabase/honorarios.sql). Hasta que corra, Equipo y honorarios no
     aparece para nadie y el resto de la app sigue igual. */
  "honorarios", "liquidaciones",
  /* Nueva (supabase/tipos-cuenta.sql). Hasta que corra, los tipos de siempre. */
  "tipos_cuenta",
  /* Nuevas (supabase/customer-success.sql). Hasta que corra, el seguimiento
     y los testimonios quedan sólo en este navegador. */
  "seguimiento_alumnos", "testimonios",
  /* Nueva (supabase/customer-success-lili.sql): hasta que corra, la agenda de resells queda sólo en este navegador. */
  "resells",
  /* Nueva (supabase/revision-cv.sql): hasta que corra, la revisión de CVs queda sólo en este navegador. */
  "revisiones_cv",
  /* Nuevas (supabase/proyectos.sql): hasta que corra, los proyectos y las tareas quedan sólo en este navegador. */
  "proyectos", "tareas", "tarea_comentarios", "objetivos", "plantillas",
]);

/* Las tablas que sólo leen y escriben los dueños. Para cualquier otro, la
   base rechaza la escritura (42501): restaurar un respaldo o volver a la
   demo las saltea en vez de cortarse a la mitad. */
export const TABLAS_DE_DUENOS = new Set<string>(["honorarios", "liquidaciones", "tipos_cuenta"]);

/* PostgREST avisa que la tabla no esta en el esquema con PGRST205 (y con
   42P01 si la consulta llego a Postgres). Cualquier otro error es real. */
export function tablaFaltante(e: { code?: string; message?: string } | null): boolean {
  if (!e) return false;
  if (e.code === "PGRST205" || e.code === "42P01") return true;
  return /schema cache|does not exist/i.test(e.message ?? "");
}
