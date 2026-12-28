"use client";

import type { ReactNode } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { Button, Card, Empty } from "@/components/ui/ui";
import { cargarDeLaNube, reiniciarCarga, useDatosDeLaApp } from "@/lib/store";

/* Finanzas no dice nada hasta tener los datos. Al abrir la app sin una copia guardada, la base tarda unos segundos (más con el celular) y el estado
   está vacío: la Caja decía «Todavía no hay ningún arqueo», Saldos sumaba sólo los bancos como si fuera el total y todo figuraba en cero (Yari, 28/12).
   Va acá, una sola vez para todas las pantallas de Finanzas. */
export default function LayoutDeFinanzas({ children }: { children: ReactNode }) {
  const datos = useDatosDeLaApp();
  if (datos === "si") return children;
  if (datos === "fallo") {
    return (
      <Card>
        <Empty
          icono={<CloudOff size={22} />} titulo="No se pudieron traer los datos"
          texto="La base no contestó, así que no hay números para mostrar. No se perdió nada: probá de nuevo."
          accion={<Button variante="primary" icono={<RefreshCw size={16} />} onClick={() => { reiniciarCarga(); void cargarDeLaNube(); }}>Volver a probar</Button>}
        />
      </Card>
    );
  }
  return (
    <div className="stack-5" role="status" aria-busy="true">
      <p className="t-sm t-muted" style={{ margin: 0 }}>Trayendo los datos de Finanzas…</p>
      <div className="skeleton" style={{ height: 72 }} aria-hidden />
      <div className="skeleton" style={{ height: 320 }} aria-hidden />
      <div className="skeleton" style={{ height: 180 }} aria-hidden />
    </div>
  );
}
