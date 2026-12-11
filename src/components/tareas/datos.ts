"use client";

/* Lo que leen todas las pantallas de tareas, sacado del store en un solo lugar:
   quién soy (mi id de Equipo), si soy dueño, el hoy del negocio, el equipo con sus
   fotos y las tareas que me toca ver (las de los demás no, salvo que participe, sea del
   proyecto o sea dueño; la base ya las filtra con RLS, esto lo repite para la app sin nube). */
import { useMemo } from "react";
import { useAcceso } from "@/lib/acceso";
import { hoyDelNegocio } from "@/lib/seguimiento";
import { useEstado, useSync } from "@/lib/store";
import type { ID } from "@/lib/types";
import { useUsuarioActual } from "@/lib/usuario";
import { veLaTarea, type Proyecto, type Tarea } from "@/lib/tareas/tipos";

export function useDatosTareas() {
  const e = useEstado();
  const { miembro, nombre } = useUsuarioActual();
  const { esDueno, cargando: cargandoAcceso } = useAcceso();
  /* Mientras llega la nube (o el tipo de cuenta) todavía no sé qué tareas hay ni cuáles me tocan:
     abrir una tarea por link en ese momento no es «no la podés ver», es «cargando» (11/12). */
  const sync = useSync();
  const cargando = sync.estado === "cargando" || cargandoAcceso;
  const yo = miembro?.id ?? null;
  const hoy = hoyDelNegocio();

  const fotos = useMemo(() => {
    const porMail = new Map((e.fotosPerfil ?? []).map((f) => [f.id.toLowerCase(), f.foto] as const));
    const fuera: Record<ID, string | undefined> = {};
    for (const m of e.equipo) if (m.email) fuera[m.id] = porMail.get(m.email.toLowerCase());
    return fuera;
  }, [e.fotosPerfil, e.equipo]);

  const tareas = useMemo(() => {
    const proy = new Map((e.proyectos ?? []).map((p) => [p.id, p] as const));
    return (e.tareas ?? []).filter((t) => veLaTarea(t, yo, esDueno, proy.get(t.proyectoId)));
  }, [e.tareas, e.proyectos, yo, esDueno]);
  const porId = useMemo(() => new Map(tareas.map((t) => [t.id, t] as const)), [tareas]);
  const proyectos = useMemo(() => [...(e.proyectos ?? [])]
    .filter((p) => p.estado !== "archivado" && (p.tipo !== "personal" || esDueno || p.duenoId === yo))
    .sort((a, b) => ordenTipo(a) - ordenTipo(b) || a.orden - b.orden || a.nombre.localeCompare(b.nombre)), [e.proyectos, esDueno, yo]);

  return {
    e, yo, nombre, esDueno, cargando, hoy, fotos, tareas, porId, proyectos,
    /* Para elegir, sólo quien sigue en el equipo. */
    equipo: e.equipo.filter((m) => m.activo !== false),
    equipoTodo: e.equipo,
    objetivos: e.objetivos ?? [],
    plantillas: e.plantillas ?? [],
    comentarios: e.tareaComentarios ?? [],
  };
}

const ordenTipo = (p: Proyecto) => (p.tipo === "departamento" ? 0 : p.tipo === "proyecto" ? 1 : 2);

/** Las raíces y sus hijas en orden de árbol, con su nivel: lo que dibuja la lista. */
export function aplanar(tareas: Tarea[], abiertas: Record<ID, boolean>, todas: Tarea[]): { t: Tarea; nivel: number; hijas: number }[] {
  const hijasDe = new Map<ID, Tarea[]>();
  for (const t of todas) if (t.madreId) hijasDe.set(t.madreId, [...(hijasDe.get(t.madreId) ?? []), t]);
  const fuera: { t: Tarea; nivel: number; hijas: number }[] = [];
  const poner = (t: Tarea, nivel: number) => {
    const hijas = (hijasDe.get(t.id) ?? []).sort((a, b) => a.orden - b.orden);
    fuera.push({ t, nivel, hijas: hijas.length });
    if (abiertas[t.id] && nivel < 3) for (const h of hijas) poner(h, nivel + 1);
  };
  for (const t of tareas) poner(t, 0);
  return fuera;
}
