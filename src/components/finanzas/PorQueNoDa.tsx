"use client";

import React from "react";
import { fechaLarga, money } from "@/lib/format";
import type { Moneda } from "@/lib/types";
import type { PartidaDeDiferencia, PistaDeDiferencia, PorQueNoDa as Partes } from "@/lib/por-que-no-da";
import "./por-que-no-da.css";

/* ==================================================================
   «De dónde sale la diferencia», dentro del arqueo (al contar y al abrir uno guardado).

   Aldana (19/12): «siempre queda diferencia y nunca entiendo de dónde viene… entender qué es lo que yo debería corregir para que siempre dé bien».
   Cada renglón es una cuenta, con lo que tendría que haber, lo que se contó y qué hacer. Sumados dan la diferencia (lib/por-que-no-da.ts).
   ================================================================== */

/** Qué puede ser y qué hacer con una partida, en una frase. */
export function queHacer(p: PartidaDeDiferencia, pista: PistaDeDiferencia | null, seguido = false): string {
  if (p.tipo === "sin-contar") return "Quedó sin contar: escribí lo que hay en esa cuenta. Si no hay nada, poné 0.";
  if (p.tipo === "sin-cuenta") return "Hay gastos que no dicen de qué cuenta salieron. Abrilos en Finanzas → Detalle y elegí la cuenta.";
  if (p.tipo === "app") return "No sale de ninguna cuenta: es un error de la app, no tuyo. Avisanos.";
  if (pista?.tipo === "corrige-anterior") return `Viene del arqueo del ${fechaLarga(pista.fecha)}: esa vez la cuenta se contó mal por lo mismo y éste lo corrige. No hay que cargar nada.`;
  if (pista?.tipo === "corrige-siguiente") return `Se contó mal esa vez: el arqueo del ${fechaLarga(pista.fecha)} ya lo corrige por lo mismo, al revés. No hay que cargar nada.`;
  if (pista?.tipo === "cuenta-cruzada") return `En ${pista.nombre} pasa lo mismo al revés: algo está cargado en una cuenta y pasó en la otra. Cambiale la cuenta a ese movimiento.`;
  if (pista?.tipo === "despues-del-corte") return `Es justo ${pista.movimiento.texto}, cargado con fecha ${fechaLarga(pista.movimiento.fecha)}: si ya había pasado al contar, corregile la fecha.`;
  if (pista?.tipo === "ya-ajustado") return `Es justo ${pista.movimiento.texto} del ${fechaLarga(pista.movimiento.fecha)}, que se cargó después de contar. Ya se descontó con un ajuste: no hay que cargar nada.`;
  if (pista?.tipo === "de-mas-en-la-app") return `Es justo ${pista.movimiento.texto} del ${fechaLarga(pista.movimiento.fecha)}: la app lo cuenta y en la cuenta no está. Fijate si está repetido, si es de otra cuenta o si todavía no se acreditó.`;
  const buscar = seguido ? "Buscalo sólo si querés que ese mes quede completo." : "Buscá en la cuenta un movimiento por ese monto.";
  return `${p.monto > 0 ? "Entró plata que no está cargada, o hay algo cargado que no salió de acá." : "Salió plata que no está cargada (un gasto, una comisión, un retiro)."} ${buscar}`;
}

export function PorQueNoDa({ porque, pistaDe, base, contando = false, seguido }: {
  porque: Partes; pistaDe: (p: PartidaDeDiferencia) => PistaDeDiferencia | null; base: Moneda;
  /* Mientras se está contando: lo que falta contar va junto, en un renglón. */
  contando?: boolean;
  /* El arqueo que vino después: partió de lo contado, así que la diferencia de éste no llega a hoy. */
  seguido?: { fecha: string };
}) {
  const faltan = contando ? porque.partidas.filter((p) => p.tipo === "sin-contar") : [];
  const partidas = contando ? porque.partidas.filter((p) => p.tipo !== "sin-contar") : porque.partidas;
  if (porque.da) {
    return Math.abs(porque.centavos) >= 0.01
      ? <p className="t-sm t-subtle porque__centavos" data-porque="centavos">{money(Math.abs(porque.centavos), base, 2)} son centavos de redondear cada cuenta: no es una diferencia.</p>
      : null;
  }
  return (
    <section className="porque" aria-label="De dónde sale la diferencia" data-porque={porque.partidas.length}>
      <h3 className="porque__titulo">{partidas.length ? "De dónde sale la diferencia" : "Todavía falta contar"}</h3>
      {seguido && (
        <p className="t-sm t-muted porque__centavos" data-porque="no-se-arrastra">
          No se arrastra: el arqueo del {fechaLarga(seguido.fecha)} partió de lo que se contó acá. Para la caja de hoy no hay que corregir nada.
        </p>
      )}
      <ul className="porque__lista">
        {partidas.map((p) => (
          <li key={p.cuentaId ?? p.tipo} className="porque__fila" data-tipo={p.tipo}>
            <div className="porque__cabeza">
              <span className="porque__cuenta">{p.nombre}</span>
              <span className="porque__monto t-num">
                {p.monto > 0 ? "Sobran" : "Faltan"} {money(Math.abs(p.monto), p.moneda, 2)}
                {p.moneda !== base && <span className="t-subtle"> · {money(Math.abs(p.montoBase), base, 2)}</span>}
              </span>
            </div>
            {p.esperado !== undefined && p.tipo === "cuenta" && (
              <span className="t-sm t-subtle t-num">Tendría que haber {money(p.esperado, p.moneda, 2)} y se contaron {money(p.contado ?? 0, p.moneda, 2)}</span>
            )}
            <span className="t-sm t-muted">{queHacer(p, pistaDe(p), Boolean(seguido))}</span>
          </li>
        ))}
        {faltan.length > 0 && (
          <li className="porque__fila" data-tipo="sin-contar">
            <div className="porque__cabeza">
              <span className="porque__cuenta">{faltan.length === 1 ? "1 cuenta sin contar" : `${faltan.length} cuentas sin contar`}</span>
              <span className="porque__monto t-num">{money(-faltan.reduce((a, p) => a + p.montoBase, 0), base, 2)}</span>
            </div>
            <span className="t-sm t-muted">
              {new Intl.ListFormat("es", { style: "long", type: "conjunction" }).format(faltan.map((p) => p.nombre))}. {faltan.length === 1 ? "Escribí lo que hay" : "Escribí lo que hay en cada una"}; si no hay nada, poné 0.
            </span>
          </li>
        )}
      </ul>
      {Math.abs(porque.centavos) >= 0.01 && <p className="t-sm t-subtle porque__centavos">Y {money(Math.abs(porque.centavos), base, 2)} de centavos, que no cuentan.</p>}
    </section>
  );
}
