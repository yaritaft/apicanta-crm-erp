"use client";

import React, { useState } from "react";
import { EyeOff, Link2, Undo2, UserCheck, Video } from "lucide-react";
import { Badge, Button, Empty } from "@/components/ui/ui";
import { Columna, DataTable } from "@/components/ui/DataTable";
import { Confirmar, ModalForm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { cabeceras } from "@/components/webinars/useYoutube";
import { acciones } from "@/lib/store";
import { num } from "@/lib/format";
import { formatoDia, hoyDelNegocio } from "@/lib/seguimiento";
import { SelectorAlumno } from "./SelectorAlumno";
import type { MailDeZoomSinAtar } from "@/lib/zoom-sin-atar";
import type { SinAtar } from "@/lib/zoom-sin-atar-servidor";

/* ==================================================================
   Alumnos → Sesiones Zoom → Sin atar (Liliana, 10/12: una alumna entra a Zoom con un mail que la app no conoce y figuraba sin una sola clase).

   Cada mail con el que alguien entró a Zoom y que no es de ningún alumno, con las clases a las que fue. Si hay un alumno que se llama parecido
   se ofrece («Es de…»); si no, se elige uno de las fichas; y si es del equipo o un invitado, se marca «No es alumno» y deja de aparecer.
   Atar un mail lo suma a los «Otros mails» de la ficha: desde ese momento sus clases cuentan, también para la garantía extendida.
   Nada se ata solo por el nombre: lo confirma una persona.
   ================================================================== */

type Fila = MailDeZoomSinAtar & { id: string };

async function pedir(cuerpo: Record<string, string>): Promise<{ ok: true; datos: SinAtar & { nombre?: string } } | { ok: false; error: string }> {
  try {
    const r = await fetch("/api/zoom/sin-atar", {
      method: "POST", cache: "no-store", headers: { ...(await cabeceras()), "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
    });
    const j = (await r.json().catch(() => ({}))) as SinAtar & { nombre?: string; error?: string };
    return r.ok ? { ok: true, datos: j } : { ok: false, error: j.error ?? `No se pudo (error ${r.status}).` };
  } catch { return { ok: false, error: "No se pudo hablar con el servidor." }; }
}

export function ZoomSinAtar({ datos, onDatos, puede, alAtar }: {
  datos: SinAtar; onDatos: (d: SinAtar) => void; puede: boolean; alAtar: () => void;
}) {
  const toast = useToast();
  const hoy = hoyDelNegocio();
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState<{ fila: Fila; alumnoId: string; nombre: string } | null>(null);
  const [eligiendo, setEligiendo] = useState<{ fila: Fila; alumnoId: string | null } | null>(null);
  const [ignorando, setIgnorando] = useState<Fila | null>(null);
  const [verIgnorados, setVerIgnorados] = useState(false);

  async function atar(fila: Fila, alumnoId: string) {
    setOcupado(true);
    const r = await pedir({ accion: "atar", email: fila.email, alumnoId });
    setOcupado(false);
    if (!r.ok) { toast(r.error, "err"); return; }
    onDatos({ filas: r.datos.filas, ignorados: r.datos.ignorados });
    toast(`${fila.email} quedó atado a ${r.datos.nombre ?? "su alumno"}: sus ${fila.clases === 1 ? "1 clase cuenta" : `${fila.clases} clases cuentan`} ahora.`);
    /* Que la ficha de ese alumno (sus «Otros mails») se vea al día sin recargar. */
    await acciones.traerFichaDe(alumnoId).catch(() => undefined);
    alAtar();
  }

  async function marcar(fila: { email: string }, accion: "ignorar" | "volver") {
    setOcupado(true);
    const r = await pedir({ accion, email: fila.email });
    setOcupado(false);
    if (!r.ok) { toast(r.error, "err"); return; }
    onDatos({ filas: r.datos.filas, ignorados: r.datos.ignorados });
    toast(accion === "ignorar" ? `${fila.email} ya no aparece acá (no es un alumno).` : `${fila.email} volvió a la lista.`);
  }

  const filas: Fila[] = datos.filas.map((f) => ({ ...f, id: f.email }));
  const columnas: Columna<Fila>[] = [
    { clave: "nombre", titulo: "Nombre en Zoom", tipo: "primary", celda: (f) => f.nombre || "Sin nombre", orden: (f) => f.nombre.toLowerCase() },
    {
      clave: "email", titulo: "Mail con el que entró", ancho: 260, orden: (f) => f.email,
      celda: (f) => <span className="t-num" title={f.email} style={{ display: "block", maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.email}</span>,
    },
    { clave: "clases", titulo: "Clases", tipo: "num", celda: (f) => num(f.clases), orden: (f) => f.clases },
    { clave: "ultima", titulo: "Última vez", tipo: "secondary", celda: (f) => (f.ultima ? formatoDia(f.ultima, hoy) : "—"), orden: (f) => f.ultima },
    {
      clave: "es", titulo: "¿De quién es?",
      celda: (f) => !puede ? (f.sugeridos.length ? f.sugeridos.map((s) => s.nombre).join(", ") : <span className="t-subtle">No se sabe</span>) : (
        <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {f.sugeridos.map((s) => (
            <Button key={s.alumnoId} sm variante="secondary" icono={<UserCheck size={14} />} disabled={ocupado}
              onClick={() => setConfirmar({ fila: f, alumnoId: s.alumnoId, nombre: s.nombre })} title={`Atar este mail a ${s.nombre}`}>
              Es de {s.nombre}
            </Button>
          ))}
          <Button sm variante="ghost" icono={<Link2 size={14} />} disabled={ocupado} onClick={() => setEligiendo({ fila: f, alumnoId: null })}>
            {f.sugeridos.length ? "Es de otro" : "Elegir alumno"}
          </Button>
        </span>
      ),
    },
    ...(puede ? [{
      clave: "ignorar", titulo: "", ancho: 130,
      celda: (f: Fila) => <Button sm variante="ghost" icono={<EyeOff size={14} />} disabled={ocupado} onClick={() => setIgnorando(f)} title="Es del equipo o un invitado: deja de aparecer">No es alumno</Button>,
    } satisfies Columna<Fila>] : []),
  ];

  return (
    <div className="stack-3" style={{ padding: "var(--space-3) 0 0" }}>
      <p className="t-subtle" style={{ margin: "0 var(--space-4)" }}>
        Mails con los que entraron a Zoom y que no son de ningún alumno: sus clases no cuentan para nadie. Atalos a su ficha y quedan en «Otros mails».
      </p>
      <DataTable
        filas={filas} columnas={columnas} alto={560} porPagina={50} ordenInicial={{ clave: "clases", desc: true }}
        vacio={<Empty icono={<Video size={22} />} titulo="No queda ningún mail sin atar" texto="Todas las personas que entraron a Zoom están en la ficha de un alumno, o marcadas como que no son alumnos." />}
      />
      {datos.ignorados.length > 0 && (
        <div style={{ padding: "0 var(--space-4) var(--space-4)" }}>
          <Button sm variante="ghost" onClick={() => setVerIgnorados((v) => !v)} aria-expanded={verIgnorados}>
            {verIgnorados ? "Ocultar" : "Ver"} los que no son alumnos ({datos.ignorados.length})
          </Button>
          {verIgnorados && (
            <ul className="stack-2" style={{ listStyle: "none", padding: 0, margin: "var(--space-3) 0 0" }}>
              {datos.ignorados.map((x) => (
                <li key={x.email} className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ overflowWrap: "anywhere" }}>{x.nombre || "Sin nombre"} · <span className="t-num">{x.email}</span></span>
                  <Badge variante="neutral">{x.clases === 1 ? "1 clase" : `${x.clases} clases`}</Badge>
                  {puede && <Button sm variante="ghost" icono={<Undo2 size={14} />} disabled={ocupado} onClick={() => void marcar(x, "volver")}>Volver a la lista</Button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Confirmar
        abierto={confirmar !== null} onCerrar={() => setConfirmar(null)} variante="primary" confirmarTexto="Sí, es suyo"
        titulo={`¿${confirmar?.fila.email ?? "Este mail"} es de ${confirmar?.nombre ?? "este alumno"}?`}
        texto={`Sus ${confirmar?.fila.clases ?? 0} clases de Zoom van a contar como de ${confirmar?.nombre ?? "ese alumno"} (también para la garantía extendida). Si dos personas se llaman parecido, fijate que sea la correcta.`}
        onConfirmar={() => { if (confirmar) void atar(confirmar.fila, confirmar.alumnoId); }}
      />
      <Confirmar
        abierto={ignorando !== null} onCerrar={() => setIgnorando(null)} variante="primary" confirmarTexto="No es alumno"
        titulo={`¿${ignorando?.email ?? "Este mail"} no es de un alumno?`}
        texto="Es del equipo o un invitado: deja de aparecer en esta lista. Se puede volver a traer cuando quieras."
        onConfirmar={() => { if (ignorando) void marcar(ignorando, "ignorar"); }}
      />
      {eligiendo && (
        <ModalForm
          abierto onCerrar={() => setEligiendo(null)} titulo="¿De qué alumno es este mail?" guardarTexto="Atar al alumno" puedeGuardar={Boolean(eligiendo.alumnoId) && !ocupado}
          sub={`${eligiendo.fila.nombre || "Sin nombre"} · ${eligiendo.fila.email} · ${eligiendo.fila.clases === 1 ? "1 clase" : `${eligiendo.fila.clases} clases`}`}
          onGuardar={() => { const x = eligiendo; setEligiendo(null); if (x.alumnoId) void atar(x.fila, x.alumnoId); }}
        >
          <SelectorAlumno value={eligiendo.alumnoId} onChange={(id) => setEligiendo((x) => (x ? { ...x, alumnoId: id } : x))} vacio="Elegí un alumno" ariaLabel="Alumno de este mail" />
        </ModalForm>
      )}
    </div>
  );
}
