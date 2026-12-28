"use client";

import { CloudOff, History, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/ui";
import { deCuandoSon } from "@/lib/de-cuando";
import { cargarDeLaNube, reiniciarCarga, useCopiaALaVista, useSync } from "@/lib/store";

/* Al abrir la app se ve lo último que quedó en este navegador mientras la base contesta (lib/copia-local.ts). Mientras dure, se dice de cuándo es:
   una copia nunca puede pasar por lo de ahora (Yari, 28/12: «todavía no hay ningún arqueo» y totales que no eran). Se va sola al llegar la base. */
export function AvisoCopia() {
  const copia = useCopiaALaVista();
  const sync = useSync();
  if (!copia) return null;
  const cuando = deCuandoSon(copia.traidoEn, new Date());
  if (sync.estado === "error") {
    return (
      <div className="aviso-tipo aviso-copia aviso-copia--fallo" role="alert">
        <CloudOff size={15} aria-hidden />
        <span><strong>Estos datos son de {cuando}.</strong> No se pudieron traer los últimos, y hasta que lleguen no se guardan cambios.</span>
        <Button sm variante="secondary" icono={<RefreshCw size={14} />} onClick={() => { reiniciarCarga(); void cargarDeLaNube(); }}>Volver a probar</Button>
      </div>
    );
  }
  return (
    <div className="aviso-tipo aviso-copia" role="status">
      <History size={15} aria-hidden />
      <span><strong>Datos de {cuando}.</strong> Estoy trayendo los últimos: en unos segundos se actualiza solo y vas a poder hacer cambios.</span>
    </div>
  );
}
