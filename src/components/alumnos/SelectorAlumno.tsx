"use client";

import React, { useMemo } from "react";
import { Select } from "@/components/ui/ui";
import { useEstado } from "@/lib/store";

/* Elegir un alumno de los cargados en las fichas (Aldana, 15/12: en la revisión de CVs). El desplegable propio ya trae su buscador:
   se escribe parte del nombre o del mail. Cada opción lleva el mail para distinguir a dos con el mismo nombre. Sin alumno elegido muestra `vacio`. */
export function SelectorAlumno({ value, onChange, vacio = "Sin atar", ariaLabel = "Alumno", error, disabled }: {
  value: string | null;
  onChange: (alumnoId: string | null) => void;
  vacio?: string;
  ariaLabel?: string;
  error?: boolean;
  disabled?: boolean;
}) {
  const e = useEstado();
  const opciones = useMemo(() => {
    const xs = [...e.alumnos].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
      .map((a) => ({ valor: a.id, texto: a.email ? `${a.nombre} · ${a.email}` : a.nombre }));
    /* Un alumno que ya no está (se borró) se muestra igual, para no dejar el campo en blanco sin explicación. */
    return value && !xs.some((x) => x.valor === value) ? [{ valor: value, texto: "Alumno que ya no existe" }, ...xs] : xs;
  }, [e.alumnos, value]);
  return (
    <Select value={value ?? ""} aria-label={ariaLabel} placeholder={vacio} opciones={opciones} error={error} disabled={disabled}
      onChange={(ev) => onChange(ev.target.value || null)} />
  );
}
