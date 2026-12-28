"use client";

import React, { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { AsistenteGasto } from "@/components/finanzas/AsistenteGasto";
import { Opcion } from "@/components/ui/Asistente";
import { InputMonto } from "@/components/ui/InputMonto";
import { Modal } from "@/components/ui/Modal";
import { Button, Field } from "@/components/ui/ui";
import { cuentasConSaldo } from "@/lib/cuenta-unificada";
import { fechaLarga, money } from "@/lib/format";
import { fechaDePago, leerMonto } from "@/lib/gastos";
import type { MovimientoDelBanco } from "@/lib/movimientos-del-banco";
import { cuentaDelRetiro } from "@/lib/retiros";
import {
  borradorDeLaSalida, destinatarioDe, llegadaSinConfirmar, paseDeLaSalida, pasesQuePuedenSer, retiroCorregido, retiroDeLaSalida, retirosQuePuedenSer, type Sugerencia,
} from "@/lib/salidas-del-banco";
import { acciones } from "@/lib/store";
import { gastoDelCosto } from "@/lib/traspasos";
import type { EstadoApp, Gasto, ID, Traspaso } from "@/lib/types";

/* ==================================================================
   «Salieron US$ 70.000 de Bank of America: ¿qué fue?»

   Una sola pregunta, con el monto, el día y la cuenta ya puestos (los dice el banco). Un retiro queda registrado con un toque; un pase pide a qué
   cuenta (y cuántos pesos llegaron, si es en pesos); un gasto abre el asistente de siempre con lo que se sabe. Si ya hay algo cargado que puede ser
   lo mismo, se pregunta antes de cargar otro. Las reglas están en lib/salidas-del-banco.ts.
   ================================================================== */

type Paso =
  | { id: "que" }
  | { id: "retiro-parecido"; retiros: Gasto[] }
  | { id: "a-donde" }
  | { id: "pase-parecido"; destinoId: ID; pases: Traspaso[] }
  | { id: "en-pesos"; destinoId: ID };

export function QueFueLaSalida({ e, m, sugerencia, onCerrar, onListo }: {
  e: EstadoApp; m: MovimientoDelBanco; sugerencia: Sugerencia | null; onCerrar: () => void; onListo: (mensaje: string) => void;
}) {
  const [paso, setPaso] = useState<Paso>({ id: "que" });
  const [gasto, setGasto] = useState(false);
  const [llego, setLlego] = useState("");
  const nombre = (id?: ID) => e.procesadores.find((p) => p.id === id)?.nombre ?? "otra cuenta";
  const plata = (n: number, moneda: "USD" | "ARS" = "USD") => money(Math.abs(n), moneda, Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2);
  const cuenta = nombre(m.cuentaId);
  const monto = plata(m.monto);
  const quien = destinatarioDe(m);

  /* ---------- Un retiro ---------- */
  const registrarRetiro = () => {
    const g = retiroDeLaSalida(e, m);
    if (!e.gastos.some((x) => x.id === g.id)) acciones.crear<Gasto>("gastos", g, g.concepto);
    onListo(`Listo: el retiro de ${monto} quedó registrado desde ${cuenta}.`);
  };
  const elegirRetiro = () => {
    const retiros = retirosQuePuedenSer(e, m);
    if (retiros.length) setPaso({ id: "retiro-parecido", retiros }); else registrarRetiro();
  };
  const esEseRetiro = (g: Gasto) => {
    acciones.actualizar<Gasto>("gastos", g.id, retiroCorregido(e, g, m), g.concepto);
    onListo(`Listo: ese retiro queda como salido de ${cuenta}, por ${monto}.`);
  };

  /* ---------- Un pase ---------- */
  const guardarPase = (t: Traspaso) => {
    acciones.guardarTraspaso(t, gastoDelCosto(e, t));
    onListo(`Listo: ${monto} pasaron de ${cuenta} a ${nombre(t.destinoId)}.${t.todaviaNoLlego ? " Queda en camino hasta que llegue." : ""}`);
  };
  const seguirConElPase = (destinoId: ID) => {
    if ((e.procesadores.find((p) => p.id === destinoId)?.moneda ?? "USD") !== "USD") { setLlego(""); setPaso({ id: "en-pesos", destinoId }); return; }
    guardarPase(paseDeLaSalida(e, m, destinoId));
  };
  const elegirDestino = (destinoId: ID) => {
    /* La otra cuenta ya la vio llegar: se confirma ese movimiento. */
    const llegada = llegadaSinConfirmar(e, m);
    if (llegada?.destinoId === destinoId) { guardarPase(paseDeLaSalida(e, m, destinoId, { ya: llegada })); return; }
    const pases = pasesQuePuedenSer(e, m, destinoId);
    if (pases.length) setPaso({ id: "pase-parecido", destinoId, pases }); else seguirConElPase(destinoId);
  };

  if (gasto) {
    return (
      <AsistenteGasto inicial={borradorDeLaSalida(m, cuenta)} onCerrar={() => setGasto(false)}
        onListo={(g) => onListo(`Gasto cargado: ${g.concepto}. La salida de ${cuenta} ya está explicada.`)} />
    );
  }

  const destinos = cuentasConSaldo(e.procesadores).filter((p) => p.activo && p.id !== m.cuentaId)
    .sort((a, b) => Number(b.id === sugerencia?.cuentaId) - Number(a.id === sugerencia?.cuentaId) || a.nombre.localeCompare(b.nombre, "es"));
  const n = leerMonto(llego);
  const deLaCuenta = [fechaLarga(m.fecha), quien ? `para ${quien}` : "", m.pendiente ? "el banco todavía no la asentó" : ""].filter(Boolean).join(" · ");
  const PREGUNTA: Record<Paso["id"], string> = {
    que: "¿Qué fue?", "retiro-parecido": "Ya hay un retiro parecido. ¿Es el mismo?", "a-donde": "¿A qué cuenta pasó?",
    "pase-parecido": "Ya hay un movimiento parecido. ¿Es el mismo?", "en-pesos": "¿Cuántos pesos llegaron?",
  };

  return (
    <Modal abierto onCerrar={onCerrar} titulo={`Salieron ${monto} de ${cuenta}`} sub={deLaCuenta}
      pie={
        <>
          {paso.id !== "que" && <Button variante="ghost" icono={<ArrowLeft size={15} />} onClick={() => setPaso(paso.id === "en-pesos" || paso.id === "pase-parecido" ? { id: "a-donde" } : { id: "que" })}>Volver</Button>}
          {paso.id === "que" && <Button variante="ghost" onClick={onCerrar}>Ahora no</Button>}
          {paso.id === "en-pesos" && (
            <Button variante="primary" disabled={!(n > 0)} onClick={() => guardarPase(paseDeLaSalida(e, m, paso.destinoId, { montoLlega: n }))}>Registrar</Button>
          )}
        </>
      }
    >
      <div className="stack-3" data-que-fue={paso.id}>
        <p className="t-strong" style={{ margin: 0 }}>{PREGUNTA[paso.id]}</p>
        {paso.id === "que" && (
          <>
            {sugerencia && <p className="t-sm t-muted" style={{ margin: 0 }}>{sugerencia.porque}</p>}
            <div className="opciones opciones--lista">
              <Opcion nombre="Un retiro" sub="Plata que se sacó del negocio. Baja la caja, no el resultado." activo={sugerencia?.que === "retiro"} onClick={elegirRetiro} />
              <Opcion nombre="Pasó a otra cuenta" sub="Sigue siendo del negocio: no es un gasto ni un ingreso." activo={sugerencia?.que === "pase"} onClick={() => setPaso({ id: "a-donde" })} />
              <Opcion nombre="Un gasto" sub="Se abre con el monto, el día y la cuenta puestos." activo={sugerencia?.que === "gasto"} onClick={() => setGasto(true)} />
            </div>
          </>
        )}
        {paso.id === "retiro-parecido" && (
          <div className="opciones opciones--lista">
            {paso.retiros.map((g) => (
              <Opcion key={g.id} nombre={`Es el del ${fechaLarga(fechaDePago(g))}`} sub={`${plata(g.monto)} · figura en ${cuentaDelRetiro(g, e.procesadores)}. Pasa a ${cuenta}, sin cargar otro.`} activo={false} onClick={() => esEseRetiro(g)} />
            ))}
            <Opcion nombre="Es otro retiro" sub={`Se registran ${monto} más.`} activo={false} onClick={registrarRetiro} />
          </div>
        )}
        {paso.id === "a-donde" && (
          <div className="opciones">
            {destinos.map((p) => <Opcion key={p.id} nombre={p.nombre} sub={p.moneda === "ARS" ? "En pesos" : undefined} activo={p.id === sugerencia?.cuentaId} onClick={() => elegirDestino(p.id)} />)}
          </div>
        )}
        {paso.id === "pase-parecido" && (
          <div className="opciones opciones--lista">
            {paso.pases.map((t) => (
              <Opcion key={t.id} nombre={`Es el del ${fechaLarga(t.fecha)}`} sub={`${plata(t.montoSale)} a ${nombre(t.destinoId)}. Se corrige por lo que salió de verdad, sin cargar otro.`} activo={false}
                onClick={() => guardarPase(paseDeLaSalida(e, m, paso.destinoId, { ya: t }))} />
            ))}
            <Opcion nombre="Es otro movimiento" sub={`Se registran ${monto} más hacia ${nombre(paso.destinoId)}.`} activo={false} onClick={() => seguirConElPase(paso.destinoId)} />
          </div>
        )}
        {paso.id === "en-pesos" && (
          <Field label={`Llegaron a ${nombre(paso.destinoId)} (en pesos)`}>
            <InputMonto autoFocus value={llego} onChange={(ev) => setLlego(ev.target.value)} placeholder="0" />
          </Field>
        )}
      </div>
    </Modal>
  );
}
