"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { ClipboardCheck, PhoneCall, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/ui";
import { useEstado, useSync } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { laBaseLeRecortaLlamadas, puedeEditar } from "@/lib/permisos";
import { useUsuarioActual } from "@/lib/usuario";
import { avisoDeCuenta, resumenDelDia } from "@/lib/cuenta-closer";
import { esDelCloser } from "@/lib/eod";
import { filasResells, resellAbierto } from "@/lib/clientes-cs";
import { resellsDelCloser, resellsParaResumen, TODOS } from "@/lib/llamadas-del-cierre";
import { useEscribirURL } from "@/lib/useParamsURL";
import type { FilaTabla } from "@/lib/crm-tabla";
import "./closers.css";

/* ==================================================================
   «Mis llamadas»: lo primero que ve un closer. Dice cuántas llamadas tiene
   hoy y cuántas faltan cargar, y lleva a «Cerrar el día». Y si entra y no
   ve nada porque su cuenta no está bien armada (su correo no está en
   Equipo, o Calendly no tiene llamadas a su nombre), lo dice con todas las
   letras en vez de dejar la pantalla vacía.
   ================================================================== */

const pl = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;

export function AvisoMisLlamadas({ filas, hoy }: {
  /* Todas las llamadas que ve (las de un closer ya vienen recortadas por la base). */
  filas: FilaTabla[];
  hoy: string;
}) {
  const e = useEstado();
  const sync = useSync();
  const yo = useUsuarioActual();
  const { acceso } = useAcceso();
  const soloLoSuyo = Boolean(acceso?.soloLoSuyo);
  /* El closer que ve los leads de todos recibe las llamadas de todos: las suyas se separan acá, como con el director. */
  const recortada = laBaseLeRecortaLlamadas(acceso);
  const escribir = useEscribirURL();

  /* Un closer ve sólo lo suyo; quien ve todo y atiende llamadas, las que le tocan. */
  const mias = recortada ? filas : yo.miembro ? filas.filter((f) => esDelCloser(f.sesion, yo.miembro!.nombre, e.equipo)) : filas;
  /* Sus resells y testimonios también son llamadas del día (Dante, 23/12): con cinco sin cerrar, acá decía «Todo al día». */
  const resells = useMemo(() => (puedeEditar(acceso, "resells") ? filasResells(e) : []), [acceso, e]);
  /* Como las de venta: quien no está en el equipo (la cuenta de un dueño) ve las de todos. */
  const deQuien = yo.miembro?.nombre ?? TODOS;
  const ahora = Date.now();
  const dia = resumenDelDia(mias, hoy, resellsParaResumen(resells, deQuien, e.equipo, hoy, ahora));
  const resellsAbiertos = resellsDelCloser(resells, deQuien, e.equipo).filter((f) => resellAbierto(f.resell, ahora)).length;

  const aviso = avisoDeCuenta({
    soloLoSuyo, email: yo.email, miembro: yo.miembro, llamadasVisibles: recortada ? e.sesiones.length : mias.length,
    cargado: sync.estado === "listo" || sync.estado === "guardando",
  });

  if (aviso) {
    return (
      <div className="mis-ll mis-ll--atencion" role="alert">
        <TriangleAlert size={20} aria-hidden className="mis-ll__ico" />
        <div className="mis-ll__texto">
          <span className="mis-ll__titulo">
            {aviso.tipo === "sin-miembro" ? "No encontramos tu usuario en Equipo" : "Todavía no hay llamadas a tu nombre"}
          </span>
          <span className="mis-ll__sub">
            {aviso.tipo === "sin-miembro"
              ? `Entraste con ${aviso.email}, pero ese correo no está cargado en tu ficha de Equipo: por eso no ves tus llamadas. Pedile a un dueño que lo cargue (Equipo → Accesos).`
              : `Si ya te agendaron en Calendly y no aparecen, avisale a Santi o a un dueño: en Calendly tenés que figurar como «${aviso.nombre}», igual que en Equipo.`}
          </span>
        </div>
      </div>
    );
  }

  const pendientes = dia.sinCargarHoy + dia.sinCargarAntes;
  const deVenta = resumenDelDia(mias, hoy);
  const ventasPendientes = deVenta.sinCargarHoy + deVenta.sinCargarAntes > 0;
  return (
    <div className="mis-ll">
      <PhoneCall size={20} aria-hidden className="mis-ll__ico" />
      <div className="mis-ll__texto">
        <span className="mis-ll__titulo">
          {dia.hoy === 0 ? "Hoy no tenés llamadas" : `Hoy tenés ${pl(dia.hoy, "llamada", "llamadas")}`}
        </span>
        <span className="mis-ll__sub">
          {pendientes === 0
            ? dia.hoy === 0 ? "Cuando te agenden una, aparece acá." : "Todo al día: cada llamada que ya pasó tiene cómo terminó."
            : [
              dia.sinCargarHoy > 0 && `${pl(dia.sinCargarHoy, "ya pasó", "ya pasaron")} y falta cargar cómo ${dia.sinCargarHoy === 1 ? "terminó" : "terminaron"}`,
              dia.sinCargarAntes > 0 && `${pl(dia.sinCargarAntes, "llamada", "llamadas")} de días anteriores sin cargar`,
            ].filter(Boolean).join(" · ")}
          {/* Mariano (21/10): «¿cómo descubro cuáles son las que faltan cargar?». Un clic: todas las fechas, sólo las sin cargar. */}
          {pendientes > 0 && ventasPendientes && (
            <>
              {" · "}
              <button type="button" className="link t-sm" onClick={() => escribir({ grupo: null, "por-cargar": null, periodo: "max", desde: null, hasta: null, pendientes: "1", pag: null })}>
                {resellsAbiertos > 0 ? "Ver las de venta" : "Ver cuáles son"}
              </button>
            </>
          )}
          {pendientes > 0 && resellsAbiertos > 0 && (
            <>
              {" · "}
              <Link href="/mis-llamadas?grupo=resell&por-cargar=1" className="link t-sm">{ventasPendientes ? `Ver las de resell (${resellsAbiertos})` : "Ver cuáles son"}</Link>
            </>
          )}
        </span>
      </div>
      <Link href="/cerrar-el-dia" className="mis-ll__accion">
        <Button variante="primary" icono={<ClipboardCheck size={16} />}>Cerrar el día</Button>
      </Link>
    </div>
  );
}
