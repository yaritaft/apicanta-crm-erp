"use client";

import React, { useMemo, useState } from "react";
import { acciones, useEstado } from "@/lib/store";
import { useToast } from "@/components/ui/Toast";
import { SelectorOpciones } from "@/components/crm/Editores";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { faltaDeLaLlamada, filasResells, RESULTADOS_ALUMNO, resellAbierto, resultadoDelAlumno, tonoDelResultadoAlumno, type FilaResell, type ResultadoAlumno } from "@/lib/clientes-cs";
import { colorDeResell, estadoVisible, POR_VENIR, type EstadoVisible } from "@/lib/estados";
import { CerrarLlamada } from "@/components/mi-panel/CerrarLlamada";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { fechaHora } from "@/lib/format";
import type { OpcionCrm, Resell, Sesion } from "@/lib/types";
import { EstadoDeLlamada, PastillaEstado } from "./EstadoLlamada";

/* ==================================================================
   El estado de una llamada que no se carga acá (Santi, 30/11: «hay llamadas
   que el closer carga bien, pero aparecen sin cargar o en el estado anterior»):

   - EstadoDeResell: la de resell o de testimonio. Muestra lo que se cargó en
     Resell y, con un clic, abre el mismo «Cerrar la llamada» de Mi panel: se
     carga una sola vez y se ve igual en todos lados.
   - PasoA: la que se reprogramó. Dice a cuándo pasó y cómo terminó esa, y la
     abre.
   ================================================================== */

export function EstadoDeResell({ sesion, ver, grande, sinMentoria }: {
  sesion: Sesion; ver: EstadoVisible; grande?: boolean;
  /* La mentoría va en su propio casillero al lado (MentoriaEditable, la ficha): acá no se repite. */
  sinMentoria?: boolean;
}) {
  const e = useEstado();
  const { acceso } = useAcceso();
  const [cerrando, setCerrando] = useState<FilaResell | null>(null);
  const r = ver.resell;
  const ahora = Date.now();
  const abierto = Boolean(r && resellAbierto(r, ahora));
  const falta = r && abierto ? faltaDeLaLlamada(r).join(", ") : "";
  const puede = Boolean(r) && puedeEditar(acceso, "resells") && Date.parse(sesion.inicia) <= ahora && !r?.cancelada;
  const pastilla = <PastillasDeResell ver={ver} grande={grande} sinMentoria={sinMentoria} />;
  const titulo = falta ? `Falta: ${falta}. Se carga acá o en la solapa Resell.` : "Lo que se cargó en la solapa Resell";
  if (!puede) return <span className="estado-fijo" title={titulo}>{pastilla}</span>;
  return (
    <>
      <button type="button" className="estado-boton" aria-label={`Resell: ${ver.texto}. Cambiar`} title={titulo}
        onClick={(ev) => { ev.stopPropagation(); setCerrando(filasResells(e).find((f) => f.id === r!.id) ?? null); }}
        onKeyDown={(ev) => ev.stopPropagation()}>
        {pastilla}
      </button>
      {cerrando && <CerrarLlamada fila={cerrando} onCerrar={() => setCerrando(null)} onListo={() => setCerrando(null)} />}
    </>
  );
}

/** Lo que se cargó en Resell, cada cosa en su casillero (Santi, 04/12): en la de testimonio, si grabó y, aparte, el estado de la llamada,
    porque siempre se le ofrece renovar. Antes iban juntos («Grabó · Alumno vige…») y en la ficha el estado quedaba cortado. Mientras no se
    cargó nada, una sola pastilla (Por venir / Sin cargar). */
export function PastillasDeResell({ ver, grande, sinMentoria }: { ver: EstadoVisible; grande?: boolean; sinMentoria?: boolean }) {
  const r = ver.resell;
  const testimonio = ver.clase === "testimonio" || Boolean(ver.testimonio);
  /* Cómo le fue en la mentoría (Santi, 04/12), si se cargó: en la de testimonio no se repite el «Caso de éxito» que ya dice la marca. */
  const mentoria = sinMentoria ? "" : r?.resultadoAlumno || "";
  if (!r || (!ver.testimonio && !ver.estadoResell && !mentoria) || (!testimonio && !mentoria)) return <EstadoDeLlamada ver={ver} grande={grande} />;
  const futura = Date.parse(r.fechaHora) > Date.now();
  return (
    <span className="estados-resell">
      {testimonio && (
        <span title={ver.testimonio ? `Testimonio: ${ver.testimonio}` : "Falta cargar si grabó el testimonio"}>
          {ver.testimonio
            ? <PastillaEstado texto={ver.testimonio} color={colorDeResell([ver.testimonio])} grande={grande} />
            : <PastillaEstado texto={futura ? POR_VENIR : "¿Grabó?"} color={futura ? "azul1" : "amarillo1"} tenue={futura} grande={grande} />}
        </span>
      )}
      <span title={ver.estadoResell ? `Estado de la llamada: ${ver.estadoResell}` : "Falta cargar el estado de la llamada (si renueva)"}>
        {ver.estadoResell
          ? <PastillaEstado texto={ver.estadoResell} color={colorDeResell(ver.estadoResell.split(" · "))} grande={grande} />
          : <PastillaEstado texto={futura ? POR_VENIR : "Estado sin cargar"} color={futura ? "azul1" : "amarillo1"} tenue={futura} grande={grande} />}
      </span>
      {mentoria && (
        <span title={`Cómo le fue en la mentoría: ${mentoria}`}>
          <PastillaEstado texto={mentoria} color={COLOR_MENTORIA[tonoDelResultadoAlumno(mentoria)]} grande={grande} />
        </span>
      )}
    </span>
  );
}

export const COLOR_MENTORIA = { ok: "verde1", malo: "rojo1", aviso: "naranja1" } as const;

const VACIAR = "Vaciar";

/** Cómo le fue al alumno en la mentoría, en su casillero y con las tres opciones a un clic (Santi, 07/12: «no están esos estados,
    sobre todo en llamada necesitaba que estén, ya que veo todo de ahí»). Antes sólo se veía si ya estaba cargada y se cambiaba
    en la tabla de Resells o en «Cerrar la llamada». Se guarda en el mismo resell: se ve igual en la tabla, la Agenda y Mi panel.
    Una de testimonio sin cargar se lee «Caso de éxito» (resultadoDelAlumno). */
export function MentoriaEditable({ resell, grande }: { resell: Resell; grande?: boolean }) {
  const { acceso } = useAcceso();
  const toast = useToast();
  const [ancla, setAncla] = useState<HTMLButtonElement | null>(null);
  const [abierto, setAbierto] = useState(false);
  const valor = resultadoDelAlumno(resell);
  const pastilla = valor
    ? <PastillaEstado texto={valor} color={COLOR_MENTORIA[tonoDelResultadoAlumno(valor)]} tenue={!resell.resultadoAlumno} grande={grande} />
    : <span className="estado__vacio">Mentoría</span>;
  const titulo = valor ? `Cómo le fue en la mentoría: ${valor}` : "Cómo le fue en la mentoría: sin cargar";
  if (!puedeEditar(acceso, "resells") || resell.cancelada) return <span className="estado-fijo" title={titulo}>{pastilla}</span>;
  const opciones: OpcionCrm[] = [
    ...RESULTADOS_ALUMNO.map((m) => ({ nombre: m, color: COLOR_MENTORIA[tonoDelResultadoAlumno(m)] as OpcionCrm["color"] })),
    ...(resell.resultadoAlumno ? [{ nombre: VACIAR, color: "gris1" as OpcionCrm["color"] }] : []),
  ];
  const elegir = (n: string) => {
    setAbierto(false);
    const nuevo: ResultadoAlumno | "" = n === VACIAR ? "" : (RESULTADOS_ALUMNO as readonly string[]).includes(n) ? (n as ResultadoAlumno) : "";
    if (nuevo === (resell.resultadoAlumno ?? "")) return;
    acciones.guardarResell({ ...resell, resultadoAlumno: nuevo });
    toast(`Mentoría de ${resell.nombre || "la llamada"}: ${nuevo || "sin cargar"}.`, "ok", { texto: "Deshacer", onClick: () => acciones.guardarResell(resell) });
  };
  return (
    <>
      <button ref={setAncla} type="button" className={`estado-boton${abierto ? " estado-boton--abierto" : ""}`}
        aria-haspopup="listbox" aria-expanded={abierto} aria-label={`Mentoría: ${valor || "sin cargar"}. Cambiar`} title={`${titulo}. Cambiar`}
        onClick={(ev) => { ev.stopPropagation(); setAbierto((v) => !v); }} onKeyDown={(ev) => ev.stopPropagation()}>
        {pastilla}
      </button>
      {abierto && (
        <SelectorOpciones ancla={ancla} opciones={opciones} valor={resell.resultadoAlumno ?? ""} ancho={Math.max(230, ancla?.offsetWidth ?? 0)}
          onElegir={elegir} onCerrar={() => setAbierto(false)} />
      )}
    </>
  );
}

export function PasoA({ ver }: { ver: EstadoVisible }) {
  const e = useEstado();
  const abrirFicha = useAbrirFicha();
  const s = ver.pasoA;
  const como = useMemo(() => (s ? estadoVisible(e, s).texto : ""), [e, s]);
  if (!s) return null;
  return (
    <button type="button" className="link t-sm estado-paso" title="Abrir la llamada que la reemplazó"
      onClick={(ev) => { ev.stopPropagation(); abrirFicha(s.id, "llamadas"); }} onKeyDown={(ev) => ev.stopPropagation()}>
      Pasó al {fechaHora(s.inicia)}{como ? ` · ${como}` : ""}
    </button>
  );
}
