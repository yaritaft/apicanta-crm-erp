"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/ui";
import { fechaLarga, money } from "@/lib/format";
import { acciones } from "@/lib/store";
import { cargadosDespuesDeContar, type CargadoDespues } from "@/lib/cargado-despues-de-contar";
import type { EstadoApp } from "@/lib/types";

/* ==================================================================
   «Se cargó después de contar»: lo que entró a una cuenta que se cuenta a mano con una fecha anterior a su último conteo, y que por eso no
   baja (ni sube) ningún saldo. Cada uno se decide con un toque: ya estaba en lo que se contó, o se descuenta hoy con un ajuste de «Sólo en
   la caja». Las reglas están en lib/cargado-despues-de-contar.ts.
   ================================================================== */

const QUE: Record<CargadoDespues["tipo"], string> = { gasto: "Gasto", cobro: "Cobro", devolucion: "Devolución" };

export function CargadosDespues({ e, ahoraIso }: { e: EstadoApp; ahoraIso: string }) {
  const lista = useMemo(() => cargadosDespuesDeContar(e, ahoraIso), [e, ahoraIso]);
  const [abierto, setAbierto] = useState(false);
  if (lista.length === 0) return null;
  const base = e.ajustes.monedaBase;
  const neto = lista.reduce((a, c) => a + c.efectoBase, 0);
  const visibles = abierto ? lista : lista.slice(0, 3);

  return (
    <div className="alarma alarma--atencion cd-aviso" role="status" data-cargados-despues={lista.length}>
      <AlertTriangle size={18} />
      <div className="cd-aviso__cuerpo">
        <div className="alarma__titulo">
          {lista.length === 1 ? "1 movimiento se cargó" : `${lista.length} movimientos se cargaron`} después de contar la cuenta, con fecha de antes
        </div>
        <div className="alarma__texto">
          Lo esperado de cada cuenta parte del último arqueo y suma lo que pasó después: {lista.length === 1 ? "este no lo cuenta" : "estos no los cuenta"} ningún saldo
          ({money(neto, base, 2)} en total). Si el arqueo se contó con el saldo real ya estaba adentro; si no, hay que descontarlo.
        </div>
        <ul className="cd-lista" aria-label="Cargados después de contar">
          {visibles.map((c) => <Fila key={c.id} c={c} ahoraIso={ahoraIso} />)}
        </ul>
        {lista.length > 3 && (
          <button type="button" className="link t-sm" onClick={() => setAbierto((v) => !v)}>
            {abierto ? "Ver menos" : `Ver los ${lista.length}`}
          </button>
        )}
      </div>
    </div>
  );
}

function Fila({ c, ahoraIso }: { c: CargadoDespues; ahoraIso: string }) {
  const [hecho, setHecho] = useState<null | "hoy" | "conteo">(null);
  const monto = money(c.efecto, c.moneda, 2);
  return (
    <li className="cd-fila" data-tipo={c.tipo}>
      <div className="cd-fila__que">
        <span className="cd-fila__texto" title={c.texto}>{QUE[c.tipo]} · {c.texto}</span>
        <span className="cd-fila__sub">
          {c.cuenta} · del {fechaLarga(c.fecha)}, cargado el {fechaLarga(c.cargado)} · el arqueo del {fechaLarga(c.arqueoFecha)} ya había contado la cuenta
        </span>
      </div>
      <span className="cd-fila__monto" data-signo={c.efecto < 0 ? "sale" : "entra"}>{c.efecto > 0 ? "+" : ""}{monto}</span>
      <div className="cd-fila__acciones">
        <Button sm variante="secondary" disabled={hecho !== null} onClick={() => { setHecho("conteo"); acciones.dejarEnElConteo(c); }}
          title="El arqueo se contó con el saldo real (el banco o el portal): este movimiento ya estaba en lo que se contó. No cambia nada.">
          Ya estaba en el conteo
        </Button>
        <Button sm variante="primary" disabled={hecho !== null} onClick={() => { setHecho("hoy"); acciones.descontarLoCargadoDespues(c, ahoraIso); }}
          title={`Se carga un ajuste de «Sólo en la caja» con la fecha de hoy en ${c.cuenta} por ${monto}: mueve la cuenta desde hoy y no toca el estado de resultados.`}>
          {c.efecto < 0 ? "Descontarlo hoy" : "Sumarlo hoy"}
        </Button>
      </div>
    </li>
  );
}
