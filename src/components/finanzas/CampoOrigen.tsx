"use client";

import React, { useMemo } from "react";
import { InputMonto } from "@/components/ui/InputMonto";
import { Opcion } from "@/components/ui/Asistente";
import { Chip, Select } from "@/components/ui/ui";
import { cuentasConSaldo } from "@/lib/cuenta-unificada";
import { money, num } from "@/lib/format";
import { alElegirPersona, alPagarloAlguien, costoDelGasto, detalleDeMiembro, pideLoDevuelto, seUsaLaCuenta, type BorradorGasto, type ProblemasGasto } from "@/lib/carga-gasto";
import { manerasDeDevolver, type ComoSeDevuelve } from "@/lib/bolsillo";
import type { EstadoApp, Moneda } from "@/lib/types";

/* ==================================================================
   De dónde salió la plata de un gasto: de una cuenta de la empresa o del
   bolsillo de alguien (lib/bolsillo.ts). El mismo campo en el paso del
   asistente y en la revisión.

   Aldana (29/12): Yari pagó un gasto de la empresa con su plata, ella pagó
   otro y se lo devolvieron por Mercury, y no había cómo decirlo: la app pedía
   sí o sí una cuenta de la empresa.
   ================================================================== */

type Poner = (cambios: Partial<BorradorGasto>) => void;

export function CampoOrigen({ b, set, e, base, problemas, yaSalioDelBanco = false, enPaso = false, sinCuentaSePuede = false }: {
  b: BorradorGasto; set: Poner; e: EstadoApp; base: Moneda; problemas: ProblemasGasto;
  /* La plata ya salió de una cuenta (lo dice el banco): si lo pagó alguien, es porque se le devolvió. */
  yaSalioDelBanco?: boolean;
  /* En su propio paso las dos opciones van grandes; en la revisión, chicas. */
  enPaso?: boolean;
  sinCuentaSePuede?: boolean;
}) {
  const id = enPaso ? "paso" : "gasto";
  /* Las cuentas de la app; si el gasto trae otra (una de la planilla de Transacciones), también se ve. */
  const cuentas = useMemo(() => {
    const nombres = cuentasConSaldo(e.procesadores).filter((p) => p.activo).map((p) => p.nombre);
    if (b.cuenta && !nombres.includes(b.cuenta)) nombres.push(b.cuenta);
    return nombres.map((n) => ({ valor: n, texto: n }));
  }, [e.procesadores, b.cuenta]);
  /* El CEO primero: es el que más pone. Quien ya no está sólo aparece si es el que quedó guardado. */
  const personas = useMemo(
    () => e.equipo.filter((m) => m.activo || m.id === b.persona)
      .sort((x, y) => Number(y.rol === "ceo") - Number(x.rol === "ceo") || x.nombre.localeCompare(y.nombre, "es"))
      .map((m) => ({ valor: m.id, texto: `${m.nombre} · ${detalleDeMiembro(m)}` })),
    [e.equipo, b.persona],
  );
  const persona = e.equipo.find((m) => m.id === b.persona);
  const quien = persona?.nombre.split(" ")[0] ?? "esa persona";
  const conDevuelto = pideLoDevuelto(b, base, e.procesadores);
  const costo = costoDelGasto(b, base, e.procesadores);

  const deLaEmpresa = () => { if (b.bolsillo) set({ bolsillo: false, persona: "", como: "", devuelto: "" }); };
  const deAlguien = () => { if (!b.bolsillo) set(alPagarloAlguien(b, e.equipo, yaSalioDelBanco)); };
  const elegirComo = (como: ComoSeDevuelve) => set({ como, ...(seUsaLaCuenta({ bolsillo: true, como }) ? {} : { fechaPago: "" }) });

  const TEXTO: Record<ComoSeDevuelve, { nombre: string; sub: string }> = {
    honorarios: { nombre: "Se descuenta de sus honorarios", sub: `No se le transfiere nada: baja lo que ya gastó ${quien} en Honorarios del CEO` },
    devuelto: { nombre: "Ya se le devolvió", sub: `Se le transfirió la plata a ${quien} desde una cuenta de la empresa` },
    "a-devolver": { nombre: "Se le va a devolver", sub: "Queda anotado que se le debe. De la caja no sale nada hasta que se le pague" },
  };

  const error = (campo: keyof ProblemasGasto) => (!enPaso && problemas[campo]
    ? <span className="hk-help" role="alert" data-error={campo} style={{ color: "var(--danger, #e5484d)" }}>{problemas[campo]}</span> : null);

  const campoCuenta = (etiqueta: string, ayuda: string) => (
    <div className="hk-field">
      <label className="hk-label" htmlFor={`${id}-cuenta`}>{etiqueta}</label>
      <Select
        id={`${id}-cuenta`} value={b.cuenta} placeholder="Elegí la cuenta" error={!enPaso && Boolean(problemas.cuenta)}
        onChange={(ev) => set({ cuenta: ev.target.value })} opciones={cuentas}
      />
      {error("cuenta") ?? (ayuda ? <span className="hk-help">{ayuda}</span> : null)}
    </div>
  );

  return (
    <div className="gasto-origen">
      {!b.ingreso && (enPaso ? (
        <div className="opciones">
          <Opcion tecla="1" nombre="De una cuenta de la empresa" sub="Mercury, la Financiera, Bank of America…" activo={!b.bolsillo} onClick={deLaEmpresa} />
          <Opcion tecla="2" nombre="Lo pagó alguien de su bolsillo" sub="Yari, vos o alguien del equipo puso la plata" activo={b.bolsillo} onClick={deAlguien} />
        </div>
      ) : (
        <div className="row-wrap" role="group" aria-label="De dónde salió la plata">
          <Chip activo={!b.bolsillo} onClick={deLaEmpresa}>De una cuenta de la empresa</Chip>
          <Chip activo={b.bolsillo} onClick={deAlguien}>Lo pagó alguien de su bolsillo</Chip>
        </div>
      ))}

      {!b.bolsillo && campoCuenta(
        b.ingreso ? "A qué cuenta volvió" : "De qué cuenta salió",
        b.cuenta ? `${b.ingreso ? "Entra en" : "Sale de"} esta cuenta en la Caja y en el arqueo.` : sinCuentaSePuede ? "Un gasto de antes: puede quedar sin cuenta." : "",
      )}

      {b.bolsillo && (
        <>
          <div className="hk-field">
            <label className="hk-label" htmlFor={`${id}-persona`}>Quién lo pagó</label>
            <Select
              id={`${id}-persona`} value={b.persona} placeholder="Elegí a la persona" error={!enPaso && Boolean(problemas.persona)}
              onChange={(ev) => set(alElegirPersona(b, e.equipo.find((m) => m.id === ev.target.value), yaSalioDelBanco))} opciones={personas}
            />
            {error("persona")}
          </div>
          {b.persona && (
            <div className="hk-field">
              <span className="hk-label">Cómo se le devuelve a {quien}</span>
              <div className="opciones opciones--lista" role="group" aria-label={`Cómo se le devuelve a ${quien}`}>
                {manerasDeDevolver(persona, yaSalioDelBanco).map((c) => (
                  <Opcion key={c} nombre={TEXTO[c].nombre} sub={TEXTO[c].sub} activo={b.como === c} onClick={() => elegirComo(c)} />
                ))}
              </div>
              {error("como")}
            </div>
          )}
          {b.persona && b.como === "devuelto" && (
            <div className="gasto-origen__dos">
              {campoCuenta("De qué cuenta se le devolvió", b.cuenta && !conDevuelto ? "La plata sale de esta cuenta en la Caja y en el arqueo." : "")}
              {conDevuelto && (
                <div className="hk-field">
                  <label className="hk-label" htmlFor={`${id}-devuelto`}>Cuánto se le devolvió</label>
                  <InputMonto
                    id={`${id}-devuelto`} value={b.devuelto} onChange={(ev) => set({ devuelto: ev.target.value })} placeholder="0"
                    icono={<span className="gasto-signo">{base === "USD" ? "US$" : "$"}</span>} error={!enPaso && Boolean(problemas.devuelto)}
                  />
                  {error("devuelto") ?? <span className="hk-help">{costo.monto > 0
                    ? `Es lo que le costó a la empresa: ${money(costo.monto, base, 2)}, a ${num(costo.tipoCambio, 2)} por dólar.`
                    : "Lo que salió de la cuenta: es lo que le costó a la empresa."}</span>}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
