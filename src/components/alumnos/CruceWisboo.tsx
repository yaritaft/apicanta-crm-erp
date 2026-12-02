"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Download, RefreshCw, Search, UserPlus, Users } from "lucide-react";
import { Badge, Button, Card, Chip, Empty, Input } from "@/components/ui/ui";
import { Confirmar } from "@/components/ui/Modal";
import { Columna, DataTable } from "@/components/ui/DataTable";
import { Correo, Telefono } from "@/components/ui/Telefono";
import { useToast } from "@/components/ui/Toast";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { cabeceras } from "@/components/webinars/useYoutube";
import { refrescarSiHaceRato } from "@/lib/store";
import { useAcceso } from "@/lib/acceso";
import { puedeEditar } from "@/lib/permisos";
import { bajarCSV } from "@/lib/agendas-descarga";
import { buscarPersonas } from "@/lib/texto-parecido";
import { csvDeWisboo, type CuadreWisboo, type DiagnosticoWisboo, type FilaWisboo, type GrupoWisboo, type PersonaDelCuadre, type ResultadoCruce } from "@/lib/wisboo-cruce";
import { SITUACION_ALUMNO } from "@/lib/situacion-alumno";
import { formatoDia, hoyDelNegocio } from "@/lib/seguimiento";
import { diaDeNegocio } from "@/lib/dia-negocio";
import { fechaHora, num } from "@/lib/format";
import "@/components/cs/cs.css";

/* ==================================================================
   Alumnos → Wisboo (Liliana, 30/11): «434 activos en la app y 540 en Wisboo».
   Quién tiene acceso en Wisboo y cómo está acá, persona por persona
   (lib/wisboo-cruce.ts). Los que no están se suman con un clic (entran como
   egresados, con el Follow Up «Revisar acceso Wisboo»: no inflan los activos)
   y la lista se baja para buscarlos en la planilla vieja o escribirles.
   Se vuelve a leer sola una vez por día y avisa si aparece alguien nuevo.
   ================================================================== */

type Cruce = ResultadoCruce & { hechoEn: string | null; hechoPor?: string; incompleta?: string | null; diagnostico?: DiagnosticoWisboo | null };
type Vista = "no-esta" | "parecido" | "revisar" | "afuera" | "sin-wisboo" | "todos" | "no-es-alumno";

const GRUPO: Record<GrupoWisboo, { texto: string; variante: "danger" | "warning" | "success" | "info" | "neutral" }> = {
  "no-esta": { texto: "No está en la app", variante: "danger" },
  parecido: { texto: "Mismo nombre, otro mail", variante: "warning" },
  revisar: { texto: "Por revisar", variante: "info" },
  afuera: { texto: "De baja, con acceso", variante: "warning" },
  reserva: { texto: "Reserva", variante: "info" },
  ok: { texto: "Está en la app", variante: "success" },
  "no-es-alumno": { texto: "No es alumno", variante: "neutral" },
};
const AYUDA: Record<Vista, string> = {
  "no-esta": "Tienen acceso vigente en Wisboo y ninguna ficha en la app, ni por el mail, ni por el teléfono, ni por el nombre.",
  parecido: "Hay una ficha con el mismo nombre (o casi) y otro mail. Si es la misma persona, queda unida; si no, sumala.",
  revisar: "Se sumaron desde acá y falta definir si siguen. Cuando cambies su Follow Up salen solos de la lista: a Outboarding, la app les saca el acceso (lo que dice «a mano» se saca desde el panel de Wisboo).",
  afuera: "Su ficha es baja o egresado y siguen con acceso en Wisboo: nunca se les sacó. Lo que dice «a mano» es un acceso viejo: se saca desde el panel de Wisboo.",
  "sin-wisboo": "Alumnos activos en la app que no tienen ningún curso vigente en Wisboo con sus mails.",
  todos: "Todas las cuentas de Wisboo con algún curso vigente.",
  "no-es-alumno": "Cuentas del equipo o de prueba: no cuentan.",
};

const corto = (curso: string) => curso.replace(/^Mentor[ií]a \((.+)\)$/, "$1");

export function CruceWisboo() {
  const toast = useToast();
  const abrirFicha = useAbrirFicha();
  const { acceso } = useAcceso();
  const edita = puedeEditar(acceso, "alumnos");
  const [c, setC] = useState<Cruce | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);
  /* De entrada, lo que hay para hacer: los que no están o, si ya están todos, los que faltan definir. */
  const [elegida, setVista] = useState<Vista | null>(null);
  const vista: Vista = elegida ?? (c?.porGrupo && c.porGrupo["no-esta"] === 0 && c.porGrupo.revisar > 0 ? "revisar" : "no-esta");
  const [q, setQ] = useState("");
  const [confirmar, setConfirmar] = useState<FilaWisboo[] | null>(null);
  const [sacar, setSacar] = useState<FilaWisboo | null>(null);
  const hoy = hoyDelNegocio();

  const leer = useCallback(async () => {
    try {
      const r = await fetch("/api/wisboo/cruce", { cache: "no-store", headers: await cabeceras() });
      const j = (await r.json().catch(() => ({}))) as Cruce & { error?: string };
      if (!r.ok) { setError(j.error ?? `No se pudo leer (error ${r.status}).`); return; }
      setError(""); setC(j);
      /* El número de activos sale de la base recién leída: que el menú y Alumnos (lo cargado al entrar) digan lo mismo (Liliana, 02/12:
         la solapa decía 429 y el menú 426 porque la pestaña tenía los datos de la mañana). */
      refrescarSiHaceRato(60_000);
    } catch { setError("No se pudo hablar con el servidor."); }
  }, []);
  useEffect(() => { void leer(); }, [leer]);

  async function pedir(cual: string, cuerpo: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    setOcupado(cual);
    try {
      const r = await fetch("/api/wisboo/cruce", { method: "POST", cache: "no-store", headers: { ...(await cabeceras()), "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown> & { error?: string; cruce?: Cruce };
      if (!r.ok) { toast(j.error ?? `No se pudo (error ${r.status}).`, "err"); return null; }
      setC((j.cruce ?? j) as Cruce);
      return j;
    } catch { toast("No se pudo hablar con el servidor.", "err"); return null; } finally { setOcupado(null); }
  }

  async function actualizar() {
    const j = await pedir("actualizar", { accion: "actualizar" });
    if (j) toast("Listo: Wisboo está al día.");
  }
  async function sumar(filas: FilaWisboo[]) {
    const j = await pedir("sumar", { accion: "sumar", usuarioIds: filas.map((f) => f.usuarioId) });
    if (!j) return;
    const s = (j.sumados ?? []) as { id: string; nombre: string }[], no = (j.noSumados ?? []) as { nombre: string; motivo: string }[];
    toast(`${s.length === 1 ? `${s[0].nombre} ya tiene su ficha` : `${num(s.length)} personas ya tienen su ficha`} en la app.${no.length ? ` ${no.length} no: ${no[0].nombre} (${no[0].motivo}).` : ""}`, no.length ? "info" : "ok");
    refrescarSiHaceRato();
  }

  async function sacarAcceso(f: FilaWisboo) {
    const j = await pedir("sacar", { accion: "sacar-acceso", usuarioId: f.usuarioId });
    if (!j) return;
    const aMano = (j.aMano ?? []) as string[];
    if (aMano.length && !Number(j.fallaron)) { toast(`Se sacó lo que se puede desde acá. ${aMano.join(" y ")} hay que sacarlo desde el panel de Wisboo (es un acceso viejo).`, "info"); return; }
    toast(Number(j.fallaron) > 0 ? `No se pudo sacar todo: ${String(j.error ?? "probá de nuevo")}.` : `${f.nombre} ya no tiene acceso en Wisboo.`, Number(j.fallaron) > 0 ? "err" : "ok");
  }

  const filas = useMemo(() => {
    if (!c?.filas) return [];
    const suyas = c.filas.filter((f) => (vista === "todos" ? f.grupo !== "no-es-alumno" : f.grupo === vista));
    return buscarPersonas(suyas, q, (f) => [f.nombre, f.email, f.telefono, f.alumno?.nombre, f.alumno?.email], (f) => [f.nombre, f.email]).filas.map((f) => ({ ...f, id: f.usuarioId }));
  }, [c, vista, q]);
  const sinWisboo = useMemo(() => buscarPersonas(c?.sinWisboo ?? [], q, (f) => [f.nombre, f.email]).filas, [c, q]);

  if (error && !c) return <Card><Empty icono={<Users size={22} />} titulo="No se pudo traer el cruce con Wisboo" texto={error} accion={<Button variante="secondary" onClick={() => void leer()}>Probar de nuevo</Button>} /></Card>;
  if (!c) return <div className="skeleton" style={{ height: 240, borderRadius: 12 }} />;
  const botonActualizar = edita && <Button sm variante="ghost" icono={<RefreshCw size={14} />} cargando={ocupado === "actualizar"} title="Vuelve a leer Wisboo entero: tarda un par de minutos" onClick={() => void actualizar()}>Actualizar</Button>;
  if (!c.hechoEn) return <Card><Empty icono={<Users size={22} />} titulo="Todavía no se leyó Wisboo" texto="Se lee solo una vez por día. Si querés verlo ahora, tocá «Actualizar» (tarda un par de minutos)." accion={botonActualizar || undefined} /></Card>;

  type F = FilaWisboo & { id: string };
  const botonesDe = (f: F) => (
              f.grupo === "no-esta" ? (
                <span className="row-wrap" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <Button sm variante="secondary" disabled={ocupado !== null} onClick={() => setConfirmar([f])}>Sumar</Button>
                  <Button sm variante="ghost" disabled={ocupado !== null} title="Una cuenta del equipo o de prueba: no vuelve a aparecer" onClick={() => void pedir("no", { accion: "no-es-alumno", usuarioId: f.usuarioId })}>No es alumno</Button>
                </span>
              ) : f.grupo === "parecido" ? (
                <span className="row-wrap" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <Button sm variante="secondary" disabled={ocupado !== null} onClick={() => { void pedir("mismo", { accion: "es-el-mismo", usuarioId: f.usuarioId, alumnoId: f.alumno!.id }).then((j) => { if (j) { toast(`${f.email} quedó en la ficha de ${f.alumno!.nombre}.`); refrescarSiHaceRato(); } }); }}>Es el mismo</Button>
                  <Button sm variante="ghost" disabled={ocupado !== null} onClick={() => setConfirmar([f])} title="No es esa persona: se le crea su ficha">Es otro</Button>
                </span>
              ) : (f.grupo === "afuera" || f.grupo === "revisar") && f.aMano.length < f.productos.length ? (
                <Button sm variante="ghost" disabled={ocupado !== null} title="Le saca los cursos que le quedan en Wisboo" onClick={() => setSacar(f)}>Sacar el acceso</Button>
              ) : f.grupo === "no-es-alumno" && !/@apicanta\.com$/.test(f.email) ? (
                <Button sm variante="ghost" disabled={ocupado !== null} onClick={() => void pedir("volver", { accion: "volver", usuarioId: f.usuarioId })}>Sí es alumno</Button>
              ) : null
            );
  /* Donde hay que decidir caso por caso, menos columnas: que los botones se vean sin correr la tabla. */
  const corta = vista === "parecido" || vista === "afuera";
  const todas: Columna<F>[] = [
    { clave: "nombre", titulo: "Persona", tipo: "primary", orden: (f) => f.nombre.toLowerCase(), celda: (f) => (
      <span className="stack-1" style={{ minWidth: 0 }}>
        <span className="truncate">{f.nombre}</span>
        {f.alumno && (f.grupo === "parecido" || (f.grupo !== "ok" && f.grupo !== "revisar" && f.alumno.nombre !== f.nombre)) && <span className="t-sm t-subtle truncate">Ficha: {f.alumno.nombre}{f.alumno.email && f.alumno.email !== f.email ? ` · ${f.alumno.email}` : ""}</span>}
        {f.comoDelEquipo && (f.grupo === "no-esta" || f.grupo === "parecido") && <span className="t-sm truncate" style={{ color: "var(--warning)" }} title={`Se llama como ${f.comoDelEquipo}, que es del equipo`}>¿Es del equipo?</span>}
        {!f.alumno && f.personaId && <span className="t-sm t-subtle">{f.compro ? "Compró, sin ficha de alumno" : "Está como lead, sin ficha de alumno"}</span>}
      </span>
    ) },
    { clave: "email", titulo: "Mail", celda: (f) => (f.email ? <Correo valor={f.email} compacto /> : "—"), orden: (f) => f.email },
    { clave: "telefono", titulo: "Teléfono", orden: (f) => f.telefono, celda: (f) => (f.telefono ? <span title={`Sale de: ${f.telefonoDe}`}><Telefono valor={f.telefono} pais={f.pais} compacto /></span> : <span className="t-subtle">No lo tenemos</span>) },
    { clave: "productos", titulo: "Cursos", orden: (f) => f.productos.join(), celda: (f) => (
      <span className="stack-1" style={{ maxWidth: 220 }}>
        <span className="truncate" title={f.productos.join(", ")}>{f.productos.map(corto).join(" · ")}</span>
        {f.aMano.length > 0 && <span className="t-sm" style={{ color: "var(--warning)" }} title="Es un acceso viejo: Wisboo no lo deja sacar desde la app, hay que sacarlo desde su panel">{f.aMano.length === f.productos.length ? "Se saca a mano" : `A mano: ${f.aMano.map(corto).join(" · ")}`}</span>}
      </span>
    ) },
    { clave: "desde", titulo: "Con acceso desde", tipo: "secondary", orden: (f) => f.desde, celda: (f) => (f.desde ? formatoDia(diaDeNegocio(f.desde) || f.desde.slice(0, 10), hoy) : "—") },
    { clave: "progreso", titulo: "Avance", tipo: "num", orden: (f) => f.progreso ?? -1, celda: (f) => (f.progreso === null ? "—" : `${f.progreso}%`) },
    { clave: "ultimaClase", titulo: "Última clase", tipo: "secondary", orden: (f) => f.ultimaClase ?? "", celda: (f) => (f.ultimaClase ? <span title={`Entró a ${f.clases} ${f.clases === 1 ? "clase" : "clases"} de Zoom con ese mail`}>{formatoDia(f.ultimaClase, hoy)}</span> : <span className="t-subtle">—</span>) },
    ...(vista === "todos" || vista === "afuera" ? [{
      clave: "grupo", titulo: "En la app", orden: (f: F) => f.grupo, celda: (f: F) => (f.grupo === "afuera" && f.alumno
        ? <Badge variante={SITUACION_ALUMNO[f.alumno.situacion].variante}>{SITUACION_ALUMNO[f.alumno.situacion].texto}{f.alumno.followUp ? ` · ${f.alumno.followUp}` : ""}</Badge>
        : <Badge variante={GRUPO[f.grupo].variante}>{GRUPO[f.grupo].texto}</Badge>),
    }] : []),
  ];
  const conBotones = edita && (vista === "no-esta" || vista === "parecido" || vista === "afuera" || vista === "no-es-alumno");
  const columnas: Columna<F>[] = [...(corta ? todas.filter((x) => x.clave !== "progreso" && x.clave !== "ultimaClase" && x.clave !== "desde") : vista === "no-esta" ? todas.filter((x) => x.clave !== "ultimaClase") : todas),
    /* A la vista, no al pasar el mouse: es lo que hay que hacer en esa lista. */
    ...(conBotones ? [{ clave: "hacer", titulo: "", celda: (f: F) => <span onClick={(ev) => ev.stopPropagation()} onKeyDown={(ev) => ev.stopPropagation()} style={{ display: "inline-flex" }}>{botonesDe(f)}</span> }] : [])];
  const cuenta = (v: Vista) => (v === "sin-wisboo" ? c.sinWisboo.length : v === "todos" ? c.conAcceso - c.porGrupo["no-es-alumno"] : c.porGrupo[v as GrupoWisboo]);
  const porSumar = (filas as F[]).filter((f) => f.grupo === "no-esta" && !f.comoDelEquipo);
  const CHIPS: [Vista, string][] = [["no-esta", "No están en la app"], ["parecido", "Mismo nombre, otro mail"], ["revisar", "Por revisar"], ["afuera", "De baja, con acceso"], ["sin-wisboo", "Activos sin Wisboo"], ["todos", "Todos"], ["no-es-alumno", "No son alumnos"]];

  return (
    <div className="stack-4">
      <section className="fz-hero fz-hero--bajo cs-resumen" aria-label="Wisboo y la app">
        <div>
          {/* El número grande es el mismo que Alumnos, el menú y Mi panel; el de Wisboo, al lado, y la diferencia abajo con nombre (Liliana, 02/12). */}
          <span className="fz-hero__etiqueta">Alumnos activos</span>
          <div className="cs-resumen__cifra">
            <span className="fz-semana__valor">{num(c.activosApp)}</span>
            <span className="fz-hero__sub">{c.cuadre ? `${num(c.cuadre.inscriptos)} inscriptos en Wisboo` : `${num(c.conAcceso - c.porGrupo["no-es-alumno"])} con acceso en Wisboo`}</span>
          </div>
        </div>
        <div className="fz-hero__der cs-resumen__fila">
          <span className="rep-chico"><b className="t-num" style={c.porGrupo["no-esta"] ? { color: "var(--danger)" } : undefined}>{num(c.porGrupo["no-esta"])}</b>No están en la app</span>
          <span className="rep-chico"><b className="t-num">{num(c.porGrupo.parecido)}</b>A confirmar</span>
          <span className="rep-chico"><b className="t-num">{num(c.porGrupo.revisar)}</b>Por revisar</span>
          <span className="rep-chico"><b className="t-num" style={c.porGrupo.afuera ? { color: "var(--warning)" } : undefined}>{num(c.porGrupo.afuera)}</b>De baja, con acceso</span>
          <span className="rep-chico"><b className="t-num">{num(c.sinWisboo.length)}</b>Activos sin Wisboo</span>
        </div>
      </section>
      {/* Curso por curso: los mismos números que el panel de Wisboo (Lili, 30/11: 541 en Hackear IT). Si no coinciden, la lectura está mal. */}
      {c.diagnostico && c.diagnostico.productos.some((p) => p.leidos) && (
        <p className="t-sm t-subtle" style={{ margin: 0 }}>
          Por curso, como en Wisboo: {c.diagnostico.productos.filter((p) => p.leidos).sort((a, b) => b.leidos - a.leidos).map((p) => `${corto(p.nombre)} ${num(p.leidos)}`).join(" · ")}. Una persona puede tener más de uno.
        </p>
      )}
      {c.cuadre && <Cuadre q={c.cuadre} activosApp={c.activosApp} sinWisboo={c.sinWisboo} abrir={(id) => abrirFicha(id, "servicio", { hoja: "accesos" })} />}
      {c.incompleta && <div className="aviso-tipo" role="status"><span>{c.incompleta}: los números pueden estar incompletos. Tocá «Actualizar» más tarde.</span></div>}

      <Card className="cs-t" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "var(--space-4) var(--space-4) 0" }}>
          <div className="toolbar" style={{ flexWrap: "wrap" }}>
            <Input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Buscar por nombre o mail" aria-label="Buscar en Wisboo" icono={<Search size={15} />} />
            {CHIPS.filter(([v]) => v !== "no-es-alumno" || c.porGrupo["no-es-alumno"] > 0).map(([v, texto]) => (
              <Chip key={v} activo={vista === v} count={cuenta(v)} onClick={() => setVista(v)}>{texto}</Chip>
            ))}
            <span className="toolbar__fin">
              {botonActualizar}
              {vista !== "sin-wisboo" && filas.length > 0 && (
                <Button sm variante="secondary" icono={<Download size={15} />} onClick={() => { bajarCSV(`wisboo-${vista}-${hoy}.csv`, csvDeWisboo(filas)); toast(`Se bajó la lista: ${num(filas.length)} personas.`); }}>Descargar</Button>
              )}
              {vista === "no-esta" && edita && porSumar.length > 0 && (
                <Button sm variante="primary" icono={<UserPlus size={15} />} cargando={ocupado === "sumar"} onClick={() => setConfirmar(porSumar)}>
                  Sumar {porSumar.length === 1 ? "a la app" : `${num(porSumar.length)} a la app`}
                </Button>
              )}
            </span>
          </div>
          <p className="t-sm t-subtle" style={{ margin: "var(--space-2) 0 var(--space-3)" }}>{AYUDA[vista]} Última lectura: {fechaHora(c.hechoEn)}.</p>
        </div>
        {vista === "sin-wisboo" ? (
          <DataTable
            filas={sinWisboo} alto={560} porPagina={50} ordenInicial={{ clave: "nombre", desc: false }}
            columnas={[
              { clave: "nombre", titulo: "Alumno", tipo: "primary", celda: (f) => f.nombre, orden: (f) => f.nombre.toLowerCase() },
              { clave: "email", titulo: "Mail", celda: (f) => (f.email ? <Correo valor={f.email} compacto /> : <span className="t-subtle">Sin mail</span>), orden: (f) => f.email },
              { clave: "plan", titulo: "Programa", celda: (f) => f.plan || "—", orden: (f) => f.plan },
              { clave: "followUp", titulo: "Follow Up", celda: (f) => f.followUp || "—", orden: (f) => f.followUp },
              { clave: "inicio", titulo: "Inicio", tipo: "secondary", celda: (f) => (f.inicio ? formatoDia(diaDeNegocio(f.inicio) || "", hoy) : "—"), orden: (f) => f.inicio },
            ]}
            onFila={(f) => abrirFicha(f.id, "servicio", { hoja: "accesos" })} etiquetaFila={(f) => `Ver los accesos de ${f.nombre}`}
            vacio={<Empty icono={<Users size={22} />} titulo="Nadie en esta lista" texto="Todos los activos tienen su curso en Wisboo." />}
          />
        ) : (
          <DataTable
            filas={filas as F[]} columnas={columnas} alto={560} porPagina={50} ordenInicial={{ clave: vista === "no-esta" ? "desde" : "nombre", desc: vista === "no-esta" }}
            onFila={(f) => { if (f.alumno) abrirFicha(f.alumno.id, "servicio", { hoja: "accesos" }); else if (f.personaId) abrirFicha(f.personaId, "ventas"); }}
            etiquetaFila={(f) => `Ver la ficha de ${f.nombre}`}
            acciones={edita && vista === "revisar" ? botonesDe : undefined}
            vacio={<Empty icono={<Users size={22} />} titulo="Nadie en esta lista" texto={vista === "no-esta" ? "Todas las personas con acceso en Wisboo tienen su ficha en la app." : "Probá con otro filtro o búsqueda."} />}
          />
        )}
      </Card>
      <Confirmar
        abierto={confirmar !== null} onCerrar={() => setConfirmar(null)} confirmarTexto="Sumar" variante="primary"
        titulo={confirmar?.length === 1 ? `¿Sumar a ${confirmar[0].nombre}?` : `¿Sumar ${num(confirmar?.length ?? 0)} personas a la app?`}
        texto="Se les crea su ficha con el mail, el teléfono, los cursos y la fecha de Wisboo. Entran como egresados con el Follow Up «Revisar acceso Wisboo»: no cuentan como activos ni reciben el formulario semanal. En Wisboo no cambia nada."
        onConfirmar={() => { if (confirmar) void sumar(confirmar); }}
      />
      <Confirmar
        abierto={sacar !== null} onCerrar={() => setSacar(null)} confirmarTexto="Sacar el acceso"
        titulo={`¿Sacarle el acceso a ${sacar?.nombre ?? ""}?`}
        texto={`Deja de poder entrar a ${sacar?.productos.join(", ") ?? ""} en Wisboo. Queda anotado en los accesos de su ficha. Si vuelve, se le dan de nuevo desde ahí.`}
        onConfirmar={() => { if (sacar) void sacarAcceso(sacar); }}
      />
    </div>
  );
}

/* ---------- De Wisboo a la app, renglón por renglón (Liliana, 02/12) ----------
   «Wisboo 442, la app 429, Alumnos 426 y Mi panel 395»: cada uno contaba otra cosa. Acá está la cuenta entera, con los nombres de cada
   diferencia; el último renglón es el número de Alumnos, del menú y de Mi panel. Las igualdades las fija pruebas/numeros-alumnos-02-12.test.ts. */
function Cuadre({ q, activosApp, sinWisboo, abrir }: { q: CuadreWisboo; activosApp: number; sinWisboo: ResultadoCruce["sinWisboo"]; abrir: (id: string) => void }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const sin: PersonaDelCuadre[] = sinWisboo.map((a) => ({ nombre: a.nombre, email: a.email, alumnoId: a.id, detalle: `${a.plan || "Sin programa"}${a.followUp ? ` · ${a.followUp}` : ""}: darle el acceso o revisar` }));
  const renglones: { clave: string; signo: "" | "−" | "+" | "="; texto: string; n: number; personas?: PersonaDelCuadre[]; total?: boolean }[] = [
    { clave: "inscriptos", signo: "", texto: "Inscriptos en Wisboo (lo que dice su panel)", n: q.inscriptos },
    { clave: "sinAcceso", signo: "−", texto: "Inscriptos con el acceso cortado", n: q.sinAcceso.length, personas: q.sinAcceso },
    { clave: "equipo", signo: "−", texto: "Cuentas del equipo o de prueba", n: q.equipo.length, personas: q.equipo },
    { clave: "segundas", signo: "−", texto: "Segunda cuenta de un alumno (otro mail): se cuenta una vez", n: q.segundas.length, personas: q.segundas },
    { clave: "reservas", signo: "−", texto: "Reservas con acceso (no son activos)", n: q.reservas.length, personas: q.reservas },
    { clave: "bajas", signo: "−", texto: "De baja o egresados que siguen con acceso", n: q.bajas.length, personas: q.bajas },
    { clave: "pausados", signo: "−", texto: "Pausados", n: q.pausados.length, personas: q.pausados },
    { clave: "sinFicha", signo: "−", texto: "Sin ficha en la app (o a confirmar)", n: q.sinFicha.length, personas: q.sinFicha },
    { clave: "conWisboo", signo: "=", texto: "Alumnos activos con Wisboo", n: q.activosConWisboo, total: true },
    { clave: "sinWisboo", signo: "+", texto: "Activos sin cuenta en Wisboo", n: sin.length, personas: sin },
    { clave: "app", signo: "=", texto: "Alumnos activos en la app: el número de Alumnos, del menú y de Mi panel", n: activosApp, total: true },
  ];
  return (
    <Card className="wis-cuadre" style={{ padding: "var(--space-3) var(--space-4)" }} aria-label="De Wisboo a la app">
      <div className="wis-cuadre__tit"><b>De Wisboo a la app</b><span className="t-sm t-subtle">Cada diferencia, con nombre. Tocá un renglón para ver quiénes son.</span></div>
      <ol className="wis-cuadre__lista">
        {renglones.filter((r) => r.total || r.clave === "inscriptos" || r.n > 0).map((r) => {
          const abre = Boolean(r.personas?.length);
          const on = abierto === r.clave;
          return (
            <li key={r.clave} className={r.total ? "wis-cuadre__total" : undefined}>
              <button type="button" className="wis-cuadre__fila" disabled={!abre} aria-expanded={abre ? on : undefined} onClick={() => setAbierto(on ? null : r.clave)}>
                <span className="wis-cuadre__signo" aria-hidden>{r.signo}</span>
                <span className="wis-cuadre__n t-num">{num(r.n)}</span>
                <span className="wis-cuadre__txt">{r.texto}</span>
                {abre && <span className="wis-cuadre__ver t-sm">{on ? "Ocultar" : "Ver quiénes"}</span>}
              </button>
              {on && r.personas && (
                <ul className="wis-cuadre__personas">
                  {r.personas.map((x, i) => (
                    <li key={`${x.email}-${i}`}>
                      {x.alumnoId ? <button type="button" className="wis-cuadre__nombre" onClick={() => abrir(x.alumnoId!)}>{x.nombre}</button> : <b className="wis-cuadre__nombre">{x.nombre}</b>}
                      <span className="t-sm t-subtle truncate">{x.email ? `${x.email} · ` : ""}{x.detalle}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
