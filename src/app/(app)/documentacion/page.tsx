"use client";

import { Suspense } from "react";
import { Wiki } from "@/components/wiki/Wiki";

/* Documentación: la wiki del equipo (07/12). El documento abierto va en el link (?doc=). */
export default function PaginaDocumentacion() {
  return (
    <Suspense fallback={null}>
      <Wiki />
    </Suspense>
  );
}
