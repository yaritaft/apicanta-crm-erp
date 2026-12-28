"use client";

import React, { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { QueFueLaSalida } from "@/components/finanzas/QueFueLaSalida";
import { Button } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import { fechaLarga, money } from "@/lib/format";
import { cruzarConLaApp, type MovimientoDelBanco } from "@/lib/movimientos-del-banco";
import { traerMovimientosDelBanco } from "@/lib/saldos-cliente";
import { DIAS_DE_MEMORIA, esElAvisoDe, salidasParaPreguntar, type Pregunta } from "@/lib/salidas-del-banco";
import { useCopiaALaVista } from "@/lib/store";
import { nube } from "@/lib/supabase";
import type { EstadoApp } from "@/lib/types";

/* ==================================================================
   Arriba de los Saldos: las salidas de Bank of America que nadie explicó, cada una con su «Decir qué fue». La misma pregunta que llega a la
   campanita (el aviso trae ?salida=<id> y la abre directo). Si no hay ninguna, no se ve nada. Las reglas están en lib/salidas-del-banco.ts.
   ================================================================== */

const CUENTA = "proc_bofa";

export function SalidasSinExplicar({ e }: { e: EstadoApp }) {
  const toast = useToast();
  const router = useRouter();
  const ruta = usePathname();
  const params = useSearchParams();
  const pedida = params.get("salida");
  /* Con lo último que quedó en el navegador no se pregunta: puede que ya esté contestada, y hasta que llega la base no se guarda nada. */
  const conCopia = useCopiaALaVista() !== null;
  const [leido, setLeido] = useState<{ movs: MovimientoDelBanco[]; error?: boolean } | null>(null);
  const [abierta, setAbierta] = useState<Pregunta | null>(null);
  const hayCuenta = e.procesadores.some((p) => p.id === CUENTA);

  useEffect(() => {
    if (!nube || !hayCuenta) return;
    let vivo = true;
    traerMovimientosDelBanco(CUENTA, new Date(Date.now() - DIAS_DE_MEMORIA * 86_400_000).toISOString())
      .then((r) => { if (vivo) setLeido({ movs: r.movimientos }); })
      /* Que el banco no conteste ya lo dice el Control de saldos: acá sólo falta la pregunta. */
      .catch(() => { if (vivo) setLeido({ movs: [], error: true }); });
    return () => { vivo = false; };
  }, [hayCuenta]);

  const preguntas = useMemo(() => (leido && !conCopia ? salidasParaPreguntar(e, cruzarConLaApp(e, leido.movs)) : []), [e, leido, conCopia]);

  /* Se llegó desde el aviso: se abre esa. El parámetro es de un solo uso. */
  useEffect(() => {
    if (!pedida || !leido || conCopia) return;
    const p = preguntas.find((x) => esElAvisoDe(pedida, x.m, leido.movs));
    if (p) setAbierta(p);
    else toast(leido.error ? "El banco no contestó ahora: probá de nuevo en un rato." : "Esa salida ya está explicada: no hay nada que contestar.", leido.error ? "err" : undefined);
    const resto = new URLSearchParams(params.toString());
    resto.delete("salida");
    router.replace(resto.size ? `${ruta}?${resto}` : ruta, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedida, leido, conCopia]);

  if (!preguntas.length && !abierta) return null;
  const nombre = e.procesadores.find((p) => p.id === CUENTA)?.nombre ?? "Bank of America";
  const plata = (n: number) => money(Math.abs(n), "USD", Number.isInteger(n) ? 0 : 2);

  return (
    <>
      {preguntas.length > 0 && (
        <div className="alarma alarma--atencion cd-aviso" role="status" data-salidas={preguntas.length}>
          <AlertTriangle size={18} />
          <div className="cd-aviso__cuerpo">
            <div className="alarma__titulo">{preguntas.length === 1 ? `Salió plata de ${nombre}: ¿qué fue?` : `Salió plata de ${nombre} ${preguntas.length} veces: ¿qué fue?`}</div>
            <ul className="cd-lista" aria-label="Salidas sin explicar">
              {preguntas.map((p) => (
                <li className="cd-fila" key={p.m.ref}>
                  <div className="cd-fila__que">
                    <span className="cd-fila__texto">{p.destinatario ? `Transferencia a ${p.destinatario}` : "Transferencia"} · {fechaLarga(p.m.fecha)}</span>
                    <span className="cd-fila__sub">{p.m.pendiente ? "El banco todavía no la asentó. " : ""}{p.sugerencia?.porque ?? "Falta registrarla para que la caja dé."}</span>
                  </div>
                  <span className="cd-fila__monto" data-signo="sale">−{plata(p.m.monto)}</span>
                  <div className="cd-fila__acciones"><Button sm variante="primary" onClick={() => setAbierta(p)}>Decir qué fue</Button></div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {abierta && <QueFueLaSalida e={e} m={abierta.m} sugerencia={abierta.sugerencia} onCerrar={() => setAbierta(null)} onListo={(texto) => { setAbierta(null); toast(texto); }} />}
    </>
  );
}
