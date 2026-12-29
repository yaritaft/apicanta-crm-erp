"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus } from "lucide-react";
import { PageHead } from "@/components/shell/PageHead";
import { Button, Empty } from "@/components/ui/ui";
import { DateRangePicker, rangoStr } from "@/components/ui/DateRangePicker";
import { useEstado } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { useUsuarioActual } from "@/lib/usuario";
import { useParamsURL } from "@/lib/useParamsURL";
import { useRangoURL } from "@/lib/useRango";
import { nivelDeRuta } from "@/lib/permisos";
import { money } from "@/lib/format";
import { conPanel, miPanelDe, rangoDelPanel, sesionesUnoAUnoQueVienen, vistaDePanel } from "@/lib/mi-panel";
import { Eye } from "lucide-react";
import { BarraVerComo } from "./BarraVerComo";
import { DetalleComisiones, DetalleMesa, type TramoMesa } from "./Detalles";
import { CobrosCargados, LlamadasDeHoy, ParaVos } from "./Listas";
import { PanelServicio } from "./PanelServicio";
import { TarjetaSimulacro } from "@/components/simulacros/Simulacros";
import { TarjetaConsultas } from "@/components/consultas/Consultas";
import { LlamadasParaCerrar } from "./LlamadasParaCerrar";
import { SesionesUnoAUno } from "./SesionesUnoAUno";
import { CuotasVencidas } from "./CuotasVencidas";
import { CuotasDelEquipo } from "./CuotasDelEquipo";
import { VentasSinFormulario } from "./VentasSinFormulario";
import { PendientesDeConciliar } from "@/components/conciliacion/PendientesDeConciliar";
import { TarjetaOrigen } from "@/components/conciliacion/TarjetaOrigen";
import { TOMAN_SIMULACROS } from "@/lib/simulacros";
import { PanelSetter } from "./PanelSetter";
import { PanelSocio } from "./PanelSocio";
import { Rendimiento } from "./Rendimiento";
import { EscalaDeResell } from "./EscalaDeResell";
import { TarjetaComisiones, TarjetaMesa } from "./Tarjetas";
import { plural, saludoDe } from "./util";
import "./mi-panel.css";

/* ==================================================================
   «Mi panel» (reunión del 15/10), con la estructura del Mi Panel de Blue OS:

     · barra «Ver el panel de…» (sólo dueños)
     · saludo, el resumen del día, el rango y «Cargar venta»
     · plata (comisiones y sobre la mesa)
     · cómo te va (agendas, show ups, ventas, tasas, cash)
     · llamadas de hoy y lo que pide acción
     · los cobros que cargaste y si ya los validaron

   Lo que Blue OS tiene y acá todavía no: el ranking del equipo (un closer
   sólo ve lo suyo, por la base), las tasks personales y los feedbacks del
   director, que necesitan sus propias tablas.
   ================================================================== */

export function MiPanel() {
  const e = useEstado();
  const yo = useUsuarioActual();
  const { acceso, esDueno } = useAcceso();
  const [v, cambiar] = useParamsURL({ persona: "", origen: "", sumar: "" });
  const [rangoSel, setRango] = useRangoURL("mes");

  /* A quién se mira: la persona elegida (sólo un dueño elige) o uno mismo. */
  const candidatos = useMemo(() => e.equipo.filter(conPanel).sort((a, b) => a.nombre.localeCompare(b.nombre, "es")), [e.equipo]);
  const elegida = esDueno && v.persona ? e.equipo.find((x) => x.id === v.persona) : undefined;
  const miembro = elegida ?? yo.miembro ?? (esDueno ? candidatos[0] : undefined);
  const viendoOtro = Boolean(miembro && yo.miembro?.id !== miembro.id);

  /* El reloj corre cada minuto: «por venir» y las cuotas vencidas no se quedan en el pasado. */
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setAhora(Date.now()), 60000); return () => window.clearInterval(t); }, []);

  const rangoTxt = rangoStr(rangoSel);
  const rango = useMemo(() => rangoDelPanel(rangoSel.desde, rangoSel.hasta, rangoTxt), [rangoSel.desde, rangoSel.hasta, rangoTxt]);
  /* Quien lleva el servicio (Lili) tiene su propio panel, que no es el de las ventas: no se calcula el de las comisiones. */
  const deServicio = Boolean(miembro && vistaDePanel(miembro) === "servicio");
  const datos = useMemo(() => (miembro && !deServicio ? miPanelDe(e, miembro, rango, ahora) : null), [e, miembro, deServicio, rango, ahora]);

  const [verComisiones, setVerComisiones] = useState(false);
  const [tramo, setTramo] = useState<TramoMesa | null>(null);

  if (miembro && deServicio) {
    return (
      <div className="mp">
        {esDueno && candidatos.length > 0 && (
          <BarraVerComo candidatos={candidatos} elegido={miembro} yoId={yo.miembro?.id} viendoOtro={viendoOtro} onElegir={(id) => cambiar({ persona: id })} />
        )}
        <PanelServicio miembro={miembro} viendoOtro={viendoOtro} />
      </div>
    );
  }

  if (!miembro || !datos) {
    return (
      <>
        <PageHead titulo="Mi panel" sub="Tus comisiones, tus cuotas por cobrar y tus llamadas, en un solo lugar." />
        <Empty
          icono={<Eye size={22} />}
          titulo="No encontramos tu usuario en Equipo"
          texto={`Entraste con ${yo.email ?? "otro correo"}, pero ese correo no está cargado en una ficha de Equipo. Pedile a un dueño que lo cargue (Equipo → Accesos).`}
        />
      </>
    );
  }

  const esSetter = datos.vista === "setter";
  const esDirector = datos.vista === "director";
  /* Quien no vende (un socio, un mentor): no lleva llamadas ni cierre del día. Se le muestra lo que le corresponde, no el panel del closer (Nahuel, 17/11). */
  const noVende = datos.vista === "otro";
  /* Lo suyo se liquida por mes: el del final del rango elegido. */
  const periodo = rangoSel.hasta.slice(0, 7);
  const primerNombre = miembro.nombre.split(" ")[0];
  const sinCargar = datos.dia.sinCargarHoy + datos.dia.sinCargarAntes;
  const puedeCargarVenta = !viendoOtro && !esSetter && nivelDeRuta(acceso, "/cargar-venta") >= 2;

  const resumen = noVende
    ? miembro.puesto?.trim() || "Lo que te corresponde este mes y de dónde sale."
    : esSetter
    ? `${plural(datos.agendasDeSetter.length, "agenda", "agendas")} entre el rango y las que vienen`
    : esDirector
      ? "Tu comisión sale de las ventas de todos los closers."
      : `Hoy: ${plural(datos.dia.hoy, "llamada", "llamadas")} · ${datos.porVenirHoy} por venir`;

  const totalComision = esDirector ? datos.comisionCloser + datos.comisionDirector : datos.comisionCloser;

  /* Las ventas y agendas sin origen: el director las resuelve acá, sin necesitar Marketing ni Finanzas (Aldana, 31/10). */
  if (esDirector && /^\d{4}-\d{2}$/.test(v.origen)) {
    return (
      <div className="mp">
        {esDueno && candidatos.length > 0 && (
          <BarraVerComo candidatos={candidatos} elegido={miembro} yoId={yo.miembro?.id} viendoOtro={viendoOtro} onElegir={(id) => cambiar({ persona: id })} />
        )}
        <div><Button sm variante="ghost" icono={<ArrowLeft size={15} />} onClick={() => cambiar({ origen: "" })}>Volver al panel</Button></div>
        <PendientesDeConciliar mes={v.origen} onMes={(m) => cambiar({ origen: m })} soloMirar={viendoOtro} />
      </div>
    );
  }

  return (
    <div className="mp">
      {esDueno && candidatos.length > 0 && (
        <BarraVerComo candidatos={candidatos} elegido={miembro} yoId={yo.miembro?.id} viendoOtro={viendoOtro} onElegir={(id) => cambiar({ persona: id })} />
      )}

      <header className="mp-cabecera">
        <div className="mp-cabecera__texto">
          <h1 className="mp-saludo">{viendoOtro ? `Panel de ${miembro.nombre}` : `${saludoDe(ahora)}, ${primerNombre}`}</h1>
          <p className="mp-resumen">{resumen}</p>
        </div>
        <div className="mp-acciones">
          {!esSetter && !esDirector && !noVende && sinCargar > 0 && <span className="mp-pildora">Cierre del día pendiente</span>}
          <DateRangePicker
            value={rangoSel} minDate={null} onApply={(r) => setRango(r)}
            footerNota={noVende ? "Lo tuyo se liquida por mes: se muestra el mes en que termina el rango" : "Comisiones por fecha de cobro · el resto por fecha de la llamada"}
          />
          {puedeCargarVenta && (
            <Link href="/cargar-venta" className="hk-btn hk-btn--primary"><Plus size={16} aria-hidden />Cargar venta</Link>
          )}
        </div>
      </header>

      {esDirector && <TarjetaOrigen ahora={ahora} onAbrir={(m) => cambiar({ origen: m })} />}

      {/* Yari y Nahuel toman los simulacros de entrevista de los martes (Lili, 23/10) y responden las consultas de los jueves (24/10). */}
      {TOMAN_SIMULACROS.includes(miembro.id) && <TarjetaSimulacro />}
      {TOMAN_SIMULACROS.includes(miembro.id) && <TarjetaConsultas />}
      {/* Las sesiones 1 a 1 que da como mentor (Lili, 04/11): entran solas por Calendly. */}
      <SesionesUnoAUno sesiones={sesionesUnoAUnoQueVienen(e, miembro, ahora)} ahora={ahora} />
      {/* Resells y testimonios que ya pasaron y no dicen cómo salieron (Lili, 24/10). */}
      <LlamadasParaCerrar e={e} miembro={miembro} llamadas={datos.llamadasParaCerrar} viendoOtro={viendoOtro} />

      {noVende ? (
        <PanelSocio miembro={miembro} periodo={periodo} viendoOtro={viendoOtro} />
      ) : esSetter ? (
        <PanelSetter datos={datos} rangoTxt={rangoTxt} ahora={ahora} puedeMarcar={!viendoOtro}
          sumarDeEntrada={v.sumar === "1"} onSumarCerrado={() => { if (v.sumar) cambiar({ sumar: "" }); }} />
      ) : (
        <>
          <div className="mp-arriba">
            <div className="mp-columna">
              <TarjetaComisiones
                titulo="Comisiones"
                monto={totalComision}
                notas={[
                  { texto: esDirector ? `Como director: ${money(datos.comisionDirector, "USD", 2)}` : `Sobre ${money(datos.cobradoRango, "USD", 0)} cobrados` },
                  ...(datos.descuentoCierre > 0 ? [{ texto: `Sin ${money(datos.descuentoCierre, "USD", 2)} por días sin cierre`, tono: "aviso" as const }] : []),
                  ...(datos.porRechazo > 0 ? [{ texto: `Sin ${money(datos.porRechazo, "USD", 2)} de cobros con el comprobante rechazado: vuelven al corregirlos`, tono: "aviso" as const }] : []),
                ]}
                aparte={datos.strikes.total > 0 ? `${plural(datos.strikes.total, "día", "días")} sin cierre cargado` : undefined}
                onAbrir={() => setVerComisiones(true)}
              />
              {!esDirector && <TarjetaMesa titulo="Sobre la mesa · por cobrar" mesa={datos.mesa} onAbrir={setTramo} />}
            </div>
            {!esDirector && (
              <ParaVos titulo="Pendientes" avisos={datos.avisos} total={datos.totalAvisos} puedeCerrarElDia={!viendoOtro} />
            )}
          </div>

          {/* Las cuotas atrasadas de sus clientes, con el teléfono y cómo va el cobro (Aldana, 28/10). */}
          {!esDirector && <CuotasVencidas e={e} miembro={miembro} viendoOtro={viendoOtro} ahora={ahora} />}

          {/* El director no tiene cuotas propias: ve las de todo el equipo, por vencer y por cobrar, y las atrasadas con el teléfono (Santiago, 20/11). */}
          {esDirector && (
            <>
              <CuotasDelEquipo e={e} />
              <CuotasVencidas e={e} miembro={null} viendoOtro={viendoOtro} ahora={ahora} />
            </>
          )}

          {/* Sus ventas sin formulario atado, sólo para mirar (Aldana, 20/11). */}
          {!esDirector && <VentasSinFormulario e={e} miembro={miembro} ahora={ahora} />}

          {!esDirector && <Rendimiento datos={datos} e={e} rangoTxt={rangoTxt} />}

          {/* Su comisión de resell sube con su % de cierre del mes: cómo viene (Yari, 25/11). */}
          {!esDirector && <EscalaDeResell e={e} miembro={miembro} ahora={ahora} />}

          {!esDirector && (
            <div className="mp-abajo">
              <LlamadasDeHoy
                titulo="Tus llamadas de hoy" llamadas={datos.llamadasDeHoy} resells={datos.resellsDeHoy}
                hoyVacio={viendoOtro ? "No tiene llamadas agendadas para hoy." : "No tenés llamadas agendadas para hoy."}
              />
              <CobrosCargados titulo="Los cobros que cargaste" cobros={datos.cobros} e={e} resumen={datos.controlDeCobros} />
            </div>
          )}
        </>
      )}

      {verComisiones && <DetalleComisiones datos={datos} e={e} comoOtro={viendoOtro} esDueno={esDueno} onCerrar={() => setVerComisiones(false)} />}
      {tramo && <DetalleMesa tramo={tramo} datos={datos} e={e} onCerrar={() => setTramo(null)} />}
    </div>
  );
}
