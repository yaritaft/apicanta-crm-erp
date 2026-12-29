/* Las tareas que propone Julieta, guardadas en la Mac (datos/propuestas.json) mientras se prueba.
   Todavía NO se escriben en la base: aprobar una tarea en la base le manda un aviso de verdad
   al responsable, y /tareas todavía no está publicada. Cuando Juan Cruz diga, este archivo se
   reemplaza por la tabla `tareas` (porAprobar = true, origen audio/slack). */
import fs from "node:fs";
import path from "node:path";
import { DATOS } from "./config.mjs";

const ARCHIVO = path.join(DATOS, "propuestas.json");

export function leer() {
  try { return JSON.parse(fs.readFileSync(ARCHIVO, "utf8")); } catch { return []; }
}
function guardar(lista) {
  fs.mkdirSync(DATOS, { recursive: true });
  const tmp = `${ARCHIVO}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(lista, null, 2));
  fs.renameSync(tmp, ARCHIVO);
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Inicio y fin de una tarjeta, siempre válidos: el inicio nunca queda después del fin (si adelantan la entrega, arranca ese día). */
export function fechasDeTarjeta({ inicio, fecha } = {}) {
  const fin = DIA.test(fecha ?? "") ? fecha : "";
  const desde = DIA.test(inicio ?? "") ? inicio : "";
  return { inicio: desde && fin && desde > fin ? fin : desde, fecha: fin };
}

/** La fila de `tareas` que se guarda en el ERP al aprobar una tarjeta. */
export function filaDeTarjeta(t, { creadoPor, responsable, proyectoPorDefecto }) {
  const { inicio, fecha } = fechasDeTarjeta(t);
  return { id: t.id, creadoPor, proyectoId: t.proyectoId || proyectoPorDefecto, nombre: t.titulo, descripcion: t.detalle ?? "",
    responsables: responsable ? [responsable] : [], inicio: inicio || null, fecha: fecha || null, prioridad: t.prioridad ?? "normal",
    origen: t.origen === "audio" || t.origen === "reunion" ? t.origen : "martina", propuestaDe: t.propuestaDe ?? null, adjuntos: t.adjuntos ?? [] };
}

export function nuevoId() {
  return `tar_mt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function agregar(tareas) {
  const lista = leer();
  lista.push(...tareas);
  guardar(lista);
  return tareas;
}

export function buscar(id) {
  return leer().find((t) => t.id === id);
}

/** Cambia una propuesta y devuelve cómo quedó (o undefined si no existe). */
export function cambiar(id, cambios) {
  const lista = leer();
  const t = lista.find((x) => x.id === id);
  if (!t) return undefined;
  Object.assign(t, cambios, { actualizadoEn: new Date().toISOString() });
  guardar(lista);
  return t;
}
