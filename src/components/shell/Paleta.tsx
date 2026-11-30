"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, CornerDownLeft } from "lucide-react";
import { navPara } from "./nav";
import { ArrowDownUp, Landmark, ListChecks } from "lucide-react";
import { useAcceso } from "@/lib/acceso";
import { nivelDeRuta } from "@/lib/permisos";
import { useEstado } from "@/lib/store";
import { fechaHora, money } from "@/lib/format";
import { buscarPersonas } from "@/lib/texto-parecido";

interface Resultado {
  id: string; grupo: string; texto: string; sub?: string;
  icono: React.ReactNode; ir: string;
}

function normal(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function Paleta({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const router = useRouter();
  const e = useEstado();
  const { acceso } = useAcceso();
  const [q, setQ] = useState("");
  const [activo, setActivo] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (abierto) { setQ(""); setActivo(0); window.setTimeout(() => input.current?.focus(), 40); }
  }, [abierto]);

  const resultados = useMemo<Resultado[]>(() => {
    const term = normal(q.trim());
    const out: Resultado[] = [];

    /* Sólo lo que su tipo de cuenta ve, y sólo lo que lleva a una pantalla
       que ve (los datos ya llegan recortados por la base). */
    const ve = (ruta: string) => nivelDeRuta(acceso, ruta) > 0;
    /* «Ir a» lleva a lo que está en su menú (el del closer es el mínimo). */
    for (const i of navPara(acceso).flatMap((g) => g.items)) {
      if (!term || normal(i.texto).includes(term) || normal(i.ayuda).includes(term)) {
        const Ico = i.icono;
        out.push({ id: `nav${i.href}`, grupo: "Ir a", texto: i.texto, sub: i.ayuda, icono: <Ico size={18} />, ir: i.href });
      }
    }

    /* Caja, Conciliación y el detalle de Finanzas se sacaron del menú (se llega por los pasos de Finanzas): acá siguen a un atajo. */
    if (ve("/finanzas")) {
      const atajos = [
        { ir: "/finanzas/caja", texto: "Caja", sub: "Arqueos, meses de vida y retiros", Ico: Landmark },
        { ir: "/conciliacion", texto: "Conciliación", sub: "Cobros de las pasarelas y a qué cuota van", Ico: ArrowDownUp },
        { ir: "/finanzas/detalle", texto: "Detalle de Finanzas", sub: "Cobros, gastos, gastos fijos y devoluciones", Ico: ListChecks },
      ];
      for (const x of atajos) {
        if (!term || normal(x.texto).includes(term) || normal(x.sub).includes(term)) out.push({ id: `nav${x.ir}`, grupo: "Ir a", texto: x.texto, sub: x.sub, icono: <x.Ico size={18} />, ir: x.ir });
      }
    }

    if (term.length >= 2) {
      /* Las personas, también si el nombre no está escrito igual (lib/texto-parecido.ts). Si lo escrito es una sección («caja»), sólo
         las que coinciden tal cual: lo parecido sería ruido. */
      const haySeccion = out.length > 0;
      const buscar = <T,>(filas: readonly T[], textos: (f: T) => (string | null | undefined)[], nombres = textos): T[] => {
        const r = buscarPersonas(filas, q, textos, nombres);
        return r.parecidos && haySeccion ? [] : r.filas;
      };
      for (const l of buscar(ve("/leads") ? e.leads : [], (x) => [x.nombre, x.email, x.telefono], (x) => [x.nombre, x.email])) {
        out.push({ id: `l${l.id}`, grupo: "Leads", texto: l.nombre, sub: [l.email, l.responsable || money(l.monto, l.moneda)].filter(Boolean).join(" · "), icono: <span className="hk-avatar" style={{ width: 22, height: 22, fontSize: 10 }}>{l.nombre.slice(0, 1)}</span>, ir: `/leads?ver=${l.id}` });
      }
      for (const a of buscar(ve("/alumnos") ? e.alumnos : [], (x) => [x.nombre, x.email])) {
        out.push({ id: `a${a.id}`, grupo: "Alumnos", texto: a.nombre, sub: [a.plan, a.cohorte].filter(Boolean).join(" · "), icono: <span className="hk-avatar" style={{ width: 22, height: 22, fontSize: 10 }}>{a.nombre.slice(0, 1)}</span>, ir: `/alumnos?ver=${a.id}` });
      }
      for (const w of ve("/webinars") ? e.webinars : []) {
        if (normal(w.titulo).includes(term)) {
          out.push({ id: `w${w.id}`, grupo: "Webinars", texto: w.titulo, sub: fechaHora(w.fecha), icono: <Search size={18} />, ir: `/webinars/${w.id}` });
        }
      }
      for (const s of buscar(ve("/agenda") ? e.sesiones : [], (x) => [x.invitado, x.titulo, x.email], (x) => [x.invitado, x.email])) {
        out.push({ id: `s${s.id}`, grupo: "Agenda", texto: `${s.titulo} — ${s.invitado}`, sub: [fechaHora(s.inicia), s.anfitrion].filter(Boolean).join(" · "), icono: <Search size={18} />, ir: s.contactoId || s.leadId ? `/agenda?ficha=${s.id}&vista=llamadas` : `/agenda?ver=${s.id}` });
      }
    }
    return out.slice(0, 24);
  }, [q, e, acceso]);

  useEffect(() => { setActivo(0); }, [q]);

  if (!abierto) return null;

  function elegir(r?: Resultado) {
    const x = r ?? resultados[activo];
    if (!x) return;
    onCerrar();
    router.push(x.ir);
  }

  function onKey(ev: React.KeyboardEvent) {
    if (ev.key === "ArrowDown") { ev.preventDefault(); setActivo((a) => Math.min(a + 1, resultados.length - 1)); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
    else if (ev.key === "Enter") { ev.preventDefault(); elegir(); }
    else if (ev.key === "Escape") { ev.preventDefault(); onCerrar(); }
  }

  let grupoActual = "";

  return (
    <div className="cmd-backdrop" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) onCerrar(); }}>
      <div className="cmd" role="dialog" aria-modal="true" aria-label="Buscar">
        <div className="cmd__input">
          <Search size={20} color="var(--ink-subtle)" />
          <input
            ref={input} value={q} onChange={(ev) => setQ(ev.target.value)} onKeyDown={onKey}
            placeholder="Buscá una persona, un webinar o una sección…"
            aria-label="Buscar en Apicanta"
          />
          <kbd>esc</kbd>
        </div>
        <div className="cmd__list">
          {resultados.length === 0 && (
            <div style={{ padding: "24px 12px", textAlign: "center" }} className="t-sm t-subtle">
              No encontramos nada con «{q}».
            </div>
          )}
          {resultados.map((r, i) => {
            const cabecera = r.grupo !== grupoActual ? ((grupoActual = r.grupo), r.grupo) : null;
            return (
              <React.Fragment key={r.id}>
                {cabecera && <div className="cmd__group">{cabecera}</div>}
                <button
                  type="button" className="cmd__item" data-active={i === activo}
                  onMouseEnter={() => setActivo(i)} onClick={() => elegir(r)}
                >
                  {r.icono}
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span className="truncate" style={{ display: "block", color: "var(--ink)", fontWeight: 500 }}>{r.texto}</span>
                    {r.sub && <span className="truncate t-sm t-subtle" style={{ display: "block" }}>{r.sub}</span>}
                  </span>
                  {i === activo && <CornerDownLeft size={15} className="cmd__item-sub" />}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
