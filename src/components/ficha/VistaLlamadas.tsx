"use client";

import { BadgeResell } from "@/components/ui/BadgeResell";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, CalendarDays, ClipboardCheck, ExternalLink, Pencil } from "lucide-react";
import { Badge, Button, Empty } from "@/components/ui/ui";
import { Eod } from "@/components/crm-tabla/Eod";
import { textoFecha } from "@/components/crm-tabla/FiltroColumna";
import { EstadoDeLlamada, EstadoEditable } from "@/components/estados/EstadoLlamada";
import { EstadoDeResell, MentoriaEditable, PasoA } from "@/components/estados/EstadoDeResell";
import { PasarLlamadas } from "@/components/closers/PasarLlamadas";
import { sePuedePasar, usePuedePasarLlamadas, useTomarLlamada } from "@/components/closers/usePasarLlamadas";
import type { FilaTabla } from "@/lib/crm-tabla";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { EN_RESELL, estadoVisible, type EstadoVisible } from "@/lib/estados";
import { useEstado } from "@/lib/store";
import { pasadaDe } from "@/lib/pasada-closer";
import type { Sesion } from "@/lib/types";
import { contratoDeLlamada, contratosAMostrar, rotuloDeContrato, type Contrato } from "@/lib/contratos";
import type { Persona } from "@/lib/persona";
import type { Grabacion } from "@/lib/fathom";
import { GrabacionFathom, useGrabaciones } from "./GrabacionFathom";
import { PerfilPersona } from "./PerfilPersona";
import { CapturasPrecall } from "./CapturasPrecall";

/* ==================================================================
   La ficha, vista Llamadas: cada llamada de esta persona con sus dos
   estados (los mismos del CRM, la Agenda y el cierre del día: se cambian
   acá con un clic y cambian en todos lados), la objeción, si hubo oferta,
   para cuándo se estima el cierre, la grabación y las notas. La que ya
   pasó y nadie cargó se carga desde acá (el mismo EOD, para esa sola). Si
   Fathom la grabó, abajo va lo suyo: el resumen, los accionables y la
   transcripción (GrabacionFathom), y las capturas de la pre-call
   (CapturasPrecall). Quien dirige las ventas (no el closer)
   puede pasarla a otro closer desde acá (components/closers/PasarLlamadas).

   Arriba, quién es (PerfilPersona): cada dato una sola vez en la ficha.
   De dónde vino está a la izquierda (FichaPersona, Lateral).

   Están TODAS (Santi, 30/11: abría desde la Agenda la llamada de testimonio
   y la ficha decía «Llamadas (1)» con otra): las de venta, las de resell y
   testimonio, la sesión 1 a 1 y las que se reprogramaron. La que se abrió
   desde la Agenda queda marcada.
   ================================================================== */

const HORA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hour12: false });

export function VistaLlamadas({ p, filas, contratos, abierta }: {
  p: Persona; /* Sus llamadas de venta, de la más nueva a la más vieja. */ filas: FilaTabla[];
  /* Sus contratos: cada llamada dice el de su venta (el closer no se queda sin saber si salió). */
  contratos?: Contrato[] | null;
  /* El id con el que se abrió la ficha: si es el de una llamada, ésa se marca. */
  abierta?: string;
}) {
  const e = useEstado();
  const [cargar, setCargar] = useState<string | null>(null);
  const [pasando, setPasando] = useState<Sesion | null>(null);
  const puedePasar = usePuedePasarLlamadas();
  /* El closer que la atendió y figura a nombre de otro: la pone a su nombre. */
  const tomar = useTomarLlamada();
  /* Todas, de la más nueva a la más vieja: las que son una fila del CRM y las que no (el testimonio, la 1 a 1, la que se movió). */
  const todas = useMemo(() => {
    const deFila = new Map(filas.map((f) => [f.id, f] as const));
    return [...p.sesiones].sort((a, b) => b.inicia.localeCompare(a.inicia)).map((s) => ({ s, f: deFila.get(s.id), ver: estadoVisible(e, s) }));
  }, [e, filas, p.sesiones]);
  const { porSesion } = useGrabaciones(todas.map((x) => x.s.id));
  /* La que se tocó en la Agenda, a la vista. */
  const marcada = useRef<HTMLElement>(null);
  useEffect(() => { marcada.current?.scrollIntoView?.({ block: "nearest" }); }, [abierta]);
  const visibles = contratosAMostrar(contratos ?? []);

  if (p.sesiones.length === 0) {
    return (
      <div className="stack-5 ficha-ll">
        <PerfilPersona p={p} filas={filas} />
        <Empty icono={<CalendarDays size={22} />} titulo="Todavía no agendó"
          texto="Cuando agende por Calendly, acá aparece cada llamada con cómo terminó." />
      </div>
    );
  }

  return (
    <div className="stack-4 ficha-ll">
      <PerfilPersona p={p} filas={filas} />
      <span className="t-label">Llamadas ({todas.length})</span>
      {todas.map(({ s, f, ver }) => {
        const esta = todas.length > 1 && s.id === abierta;
        const ref = esta ? marcada : undefined;
        return f ? (
          <Llamada key={s.id} f={f} ver={ver} marcada={esta} refLlamada={ref} grabaciones={porSesion.get(s.id) ?? []} onCargar={() => setCargar(s.id)}
            contrato={contratoDeLlamada(visibles, f)}
            onPasar={puedePasar && sePuedePasar(s) ? () => setPasando(s) : undefined}
            onTomar={tomar.puede(s) ? () => tomar.tomar(s) : undefined} />
        ) : <OtraLlamada key={s.id} s={s} ver={ver} marcada={esta} refLlamada={ref} grabaciones={porSesion.get(s.id) ?? []} />;
      })}
      {cargar && <Eod soloSesionId={cargar} onCerrar={() => setCargar(null)} />}
      {pasando && <PasarLlamadas llamadas={[pasando]} onCerrar={() => setPasando(null)} />}
    </div>
  );
}

/* Una llamada que no es de venta o que ya no vale: el testimonio, la sesión 1 a 1, la que se reprogramó. Cuándo fue, qué era y cómo quedó. */
function OtraLlamada({ s, ver, grabaciones, marcada, refLlamada }: {
  s: Sesion; ver: EstadoVisible; grabaciones: Grabacion[]; marcada: boolean; refLlamada?: React.Ref<HTMLElement>;
}) {
  return (
    <article ref={refLlamada} className={`ficha-ll__llamada${marcada ? " ficha-ll__llamada--abierta" : ""}${ver.pasoA ? " ficha-ll__llamada--paso" : ""}`}>
      <header className="ficha-ll__cabeza">
        <span className="stack-1" style={{ minWidth: 0 }}>
          <span className="t-strong t-num row-wrap" style={{ gap: 8, alignItems: "center" }}>
            {textoFecha(diaDeNegocio(s.inicia))} · {HORA.format(new Date(s.inicia))} hs
            <BadgeResell s={s} clase={ver.clase} />
          </span>
          <span className="t-sm t-subtle truncate">{[s.anfitrion, s.tipo].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="spacer" />
        <span className="ficha-ll__estados">
          {ver.resell ? <><EstadoDeResell sesion={s} ver={ver} sinMentoria /><MentoriaEditable resell={ver.resell} /></> : <EstadoDeLlamada ver={ver} />}
        </span>
      </header>
      <PasoA ver={ver} />
      {s.notas && <p className="t-sm t-muted" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{s.notas}</p>}
      {s.grabacion && grabaciones.length === 0 && <a className="link t-sm" href={s.grabacion} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver la grabación</a>}
      {grabaciones.map((g) => <GrabacionFathom key={g.id} g={g} />)}
    </article>
  );
}

function Llamada({ f, ver, marcada, refLlamada, grabaciones, onCargar, onPasar, onTomar, contrato }: {
  f: FilaTabla; ver: EstadoVisible; grabaciones: Grabacion[]; onCargar: () => void; contrato?: Contrato;
  marcada: boolean; refLlamada?: React.Ref<HTMLElement>;
  /* Sólo para quien dirige las ventas: pasarla a otro closer. */
  onPasar?: () => void;
  /* «La atendí yo»: el closer la pone a su nombre. */
  onTomar?: () => void;
}) {
  /* Con algo cargado se puede completar o corregir lo del cierre del día. */
  /* Una de resell se carga en Resell (su pastilla la abre), no con el cierre del día. */
  const cargable = !ver.resell && ver.texto !== EN_RESELL && (f.sinCargar || Boolean(f.sesion.estadoLlamada || f.sesion.estadoPreCall));
  const pasada = pasadaDe(f.sesion);
  const detalles: [string, React.ReactNode][] = ([
    ["Objeción", f.objecion],
    ["¿Hizo la oferta?", f.oferta],
    ["Cierre estimado", f.cierre ? textoFecha(f.cierre) : ""],
    ["Venta", f.venta ? <span className="crm-t__venta">{f.venta}</span> : ""],
    /* El contrato de esa venta, con su estado a la vista (el que no salió, en rojo): el detalle está en la columna de la izquierda. */
    ["Contrato", contrato ? <Badge variante={rotuloDeContrato(contrato).tono}>{rotuloDeContrato(contrato).texto}</Badge> : ""],
    /* Se eligió a mano: Calendly no la vuelve a pisar. */
    ["Pasada a mano", pasada ? [pasada.por || "Alguien", pasada.calendly ? `en Calendly figura ${pasada.calendly}` : ""].filter(Boolean).join(" · ") : ""],
    /* Con Fathom, el link va en su bloque de abajo. */
    ["Grabación", f.grabacion && grabaciones.length === 0 ? <a className="link" href={f.grabacion} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Verla</a> : ""],
  ] as [string, React.ReactNode][]).filter(([, v]) => v);
  return (
    <article ref={refLlamada} className={`ficha-ll__llamada${marcada ? " ficha-ll__llamada--abierta" : ""}`}>
      <header className="ficha-ll__cabeza">
        <span className="stack-1" style={{ minWidth: 0 }}>
          <span className="t-strong t-num row-wrap" style={{ gap: 8, alignItems: "center" }}>
            {textoFecha(f.dia)} · {HORA.format(new Date(f.llamada))} hs
            <BadgeResell s={f.sesion} clase={ver.clase} />
          </span>
          <span className="t-sm t-subtle truncate">{[f.closer, f.via].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="spacer" />
        <span className="ficha-ll__estados">
          {ver.resell ? <><EstadoDeResell sesion={f.sesion} ver={ver} sinMentoria /><MentoriaEditable resell={ver.resell} /></> : ver.texto === EN_RESELL ? <EstadoDeLlamada ver={ver} /> : (
            <>
              <EstadoEditable sesion={f.sesion} campo="estadoPreCall" vacio="Pre-Call" />
              <EstadoEditable sesion={f.sesion} campo="estadoLlamada" conVenta={Boolean(f.venta)} />
            </>
          )}
        </span>
      </header>
      <PasoA ver={ver} />
      {detalles.length > 0 && (
        <dl className="ficha-ll__detalle">
          {detalles.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
        </dl>
      )}
      {f.notas && <p className="t-sm t-muted" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{f.notas}</p>}
      {grabaciones.map((g) => <GrabacionFathom key={g.id} g={g} />)}
      {/* El chat de antes de la llamada: para la comisión del setter y como prueba si se cancela. */}
      <CapturasPrecall sesionId={f.id} />
      {(cargable || onPasar || onTomar) && (
        <div className="row-wrap">
          {cargable && (
            <Button sm variante={f.sinCargar ? "primary" : "ghost"} icono={f.sinCargar ? <ClipboardCheck size={14} /> : <Pencil size={14} />} onClick={onCargar}>
              {f.sinCargar ? "Cargar cómo terminó" : "Completar o corregir"}
            </Button>
          )}
          {onPasar && <Button sm variante="ghost" icono={<ArrowRightLeft size={14} />} onClick={onPasar}>Pasar a otro closer</Button>}
          {onTomar && (
            <Button sm variante="ghost" icono={<ArrowRightLeft size={14} />} onClick={onTomar}
              title={f.closer ? `Figura a nombre de ${f.closer}. Si la atendiste vos, queda a tu nombre.` : "No tiene closer. Si la atendiste vos, queda a tu nombre."}>
              La atendí yo
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
