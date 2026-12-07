"use client";

/* Proyectos y tareas — las plantillas (el SOP de cada tipo de proyecto). Yari: «si vamos a
   hacer un webinar, que se cree un proyecto de webinar y se repitan todas las tareas».
   Cada tarea de la plantilla lleva su día contado desde el evento (−10 = diez días antes),
   duración, área, responsable sugerido (una persona o un puesto: «Trafficker», «closer»)
   y de qué otras depende. «Crear proyecto» pide nombre y fecha del evento y arma todo
   fechado, con dependencias y responsables. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { nuevoId } from "@/lib/store";
import { accionesTareas as A } from "@/lib/tareas/acciones";
import { PRIORIDADES, sinTildes, type Plantilla, type Prioridad, type TareaDePlantilla } from "@/lib/tareas/tipos";
import type { ID, MiembroEquipo } from "@/lib/types";
import { useDatosTareas } from "./datos";
import { Avatar } from "@/components/ui/ui";
import { IcoMas, OpcionPop, Pop, PopPersonas } from "./piezas";
import { useTareas } from "./TareasShell";

/** Un responsable de la plantilla («m_agus», «Trafficker», «closer», «Lili») → alguien del equipo. */
export function resolverResponsable(equipo: MiembroEquipo[]) {
  return (r: string): ID | undefined => {
    if (!r) return undefined;
    const x = sinTildes(r.trim().toLowerCase());
    return equipo.find((m) => m.id === r)?.id
      ?? equipo.find((m) => sinTildes((m.puesto ?? "").toLowerCase()) === x)?.id
      ?? equipo.find((m) => m.rol === x)?.id
      ?? equipo.find((m) => sinTildes(m.nombre.toLowerCase()).split(" ")[0] === x)?.id
      ?? equipo.find((m) => sinTildes((m.puesto ?? "").toLowerCase()).includes(x))?.id;
  };
}

/* Un punto de partida, para corregir con Yari: lo que se repite en cada webinar de Apicanta. */
const SOP_WEBINAR: TareaDePlantilla[] = [
  { clave: "fecha", nombre: "Definir fecha, tema y oferta del webinar", area: "webinars", dia: -21, duracion: 1, responsable: "ceo", prioridad: "high" },
  { clave: "landing", nombre: "Landing de registro y página de gracias", area: "webinars", dia: -18, duracion: 3, responsable: "growth", dependeDe: ["fecha"] },
  { clave: "wpp", nombre: "Crear el grupo de WhatsApp y atarlo al webinar en la app", area: "webinars", dia: -17, duracion: 1, responsable: "growth", dependeDe: ["fecha"] },
  { clave: "utms", nombre: "Armar los links con UTMs (creador de UTMs)", area: "ads", dia: -16, duracion: 1, responsable: "growth", dependeDe: ["landing"] },
  { clave: "creativos", nombre: "Creativos de anuncios (video e imagen)", area: "contenido", dia: -16, duracion: 4, responsable: "growth", dependeDe: ["fecha"] },
  { clave: "ads", nombre: "Lanzar la campaña de registro en Meta", area: "ads", dia: -14, duracion: 14, responsable: "Trafficker", prioridad: "high", dependeDe: ["utms", "creativos"] },
  { clave: "mails", nombre: "Secuencia de recordatorios (mail y WhatsApp)", area: "webinars", dia: -10, duracion: 2, responsable: "growth", dependeDe: ["landing"] },
  { clave: "ppt", nombre: "Presentación y guion del webinar", area: "webinars", dia: -7, duracion: 4, responsable: "ceo", dependeDe: ["fecha"] },
  { clave: "agendas", nombre: "Agendas de closers abiertas para después del webinar", area: "general", dia: -3, duracion: 1, responsable: "director", dependeDe: ["fecha"] },
  { clave: "ensayo", nombre: "Ensayo técnico (Zoom, links, oferta)", area: "webinars", dia: -1, duracion: 1, responsable: "ceo", dependeDe: ["ppt"] },
  { clave: "vivo", nombre: "Webinar en vivo", area: "webinars", dia: 0, duracion: 1, responsable: "ceo", prioridad: "urgent", dependeDe: ["ensayo", "ads", "mails"] },
  { clave: "repeticion", nombre: "Mandar la repetición a los registrados", area: "webinars", dia: 1, duracion: 1, responsable: "growth", dependeDe: ["vivo"] },
  { clave: "llamadas", nombre: "Llamadas de venta de los agendados", area: "general", dia: 1, duracion: 7, responsable: "director", dependeDe: ["vivo"] },
  { clave: "reporte", nombre: "Reporte del webinar: registros, asistencia, agendas, ventas y ROAS", area: "general", dia: 8, duracion: 1, responsable: "ceo", dependeDe: ["llamadas"] },
];

const vacia = (): Plantilla => ({ id: nuevoId("pla"), nombre: "", descripcion: "", color: "#f97316", areas: [], tareas: [] });

export function Plantillas() {
  const d = useDatosTareas();
  const [editando, setEditando] = useState<Plantilla | null>(null);
  const [creando, setCreando] = useState<Plantilla | null>(null);

  if (editando) return <EditorPlantilla p={editando} onCerrar={() => setEditando(null)} />;

  return (
    <>
      <header className="bt2-head">
        <h1>Plantillas</h1>
        <span style={{ color: "var(--text-tertiary)", fontSize: "var(--text-small)" }}>El SOP de cada tipo de proyecto: se crea y arma todas sus tareas fechadas</span>
        <span className="bt2-esp" />
        <button type="button" className="bt2-btn-primario" onClick={() => setEditando(vacia())}>{IcoMas} Nueva plantilla</button>
      </header>

      {d.plantillas.length === 0 && (
        <div className="bt2-card bt2-vacio">
          <div className="bt2-vacio-tit">Todavía no hay plantillas</div>
          <div className="bt2-vacio-sub">Empezá por la del Webinar (un borrador con las {SOP_WEBINAR.length} tareas que se repiten, para corregir) o armá una desde cero.</div>
          <span style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <button type="button" className="bt2-btn" onClick={() => setEditando(vacia())}>Desde cero</button>
            <button type="button" className="bt2-btn-primario" onClick={() => setEditando({
              ...vacia(), nombre: "Webinar", descripcion: "Todo lo que se repite en cada webinar, contado desde el día del vivo.",
              areas: d.e.proyectos?.find((p) => p.id === "pry_marketing")?.areas ?? [], tareas: SOP_WEBINAR,
            })}>Usar el borrador del Webinar</button>
          </span>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
        {d.plantillas.map((p) => {
          const dias = (p.tareas ?? []).map((t) => t.dia);
          const usos = (d.e.proyectos ?? []).filter((x) => x.plantillaId === p.id).length;
          return (
            <section key={p.id} className="bt2-card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8, borderTop: `3px solid ${p.color}` }}>
              <strong style={{ fontSize: 15 }}>{p.nombre}</strong>
              {p.descripcion && <span style={{ color: "var(--text-secondary)", fontSize: "var(--text-small)" }}>{p.descripcion}</span>}
              <span style={{ color: "var(--text-tertiary)", fontSize: "var(--text-dense)" }}>
                {(p.tareas ?? []).length} tareas{dias.length ? ` · del día ${Math.min(...dias)} al ${Math.max(...dias)}` : ""} · {usos ? `usada ${usos} ${usos === 1 ? "vez" : "veces"}` : "sin usar"}
              </span>
              <span style={{ display: "flex", gap: 8, marginTop: "auto", paddingTop: 6 }}>
                <button type="button" className="bt2-btn" onClick={() => setEditando(p)}>Editar</button>
                <span style={{ flex: 1 }} />
                <button type="button" className="bt2-btn-primario" disabled={!(p.tareas ?? []).length} onClick={() => setCreando(p)}>Crear proyecto</button>
              </span>
            </section>
          );
        })}
      </div>

      {creando && <CrearDesde p={creando} onCerrar={() => setCreando(null)} />}
    </>
  );
}

function CrearDesde({ p, onCerrar }: { p: Plantilla; onCerrar: () => void }) {
  const d = useDatosTareas();
  const { avisar } = useTareas();
  const router = useRouter();
  const [nombre, setNombre] = useState(`${p.nombre} `);
  const [fecha, setFecha] = useState("");
  const resolver = resolverResponsable(d.equipo);
  const sinDueno = [...new Set((p.tareas ?? []).map((t) => t.responsable).filter((r): r is string => !!r && !resolver(r)))];
  const crear = () => {
    if (!nombre.trim() || !fecha) { avisar("Falta el nombre o la fecha del evento"); return; }
    const pr = A.crearDesdePlantilla(p.id, nombre.trim(), fecha, resolver, d.yo ?? undefined);
    if (!pr) return;
    avisar(`«${pr.nombre}» creado con ${(p.tareas ?? []).length} tareas`);
    onCerrar();
    router.push(`/tareas?seccion=proyecto&p=${pr.slug}&modo=gantt`);
  };
  return (
    <div role="dialog" aria-modal aria-label={`Crear proyecto desde ${p.nombre}`} className="bt2-modal-fondo"
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", display: "grid", placeItems: "center", zIndex: 80 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="bt2-card" style={{ width: "min(440px, 92vw)", padding: 20, display: "flex", flexDirection: "column", gap: 12, background: "var(--bg-2)" }}>
        <strong style={{ fontSize: 16 }}>Nuevo proyecto desde «{p.nombre}»</strong>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>Nombre
          <input autoFocus className="bt2-campo" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Webinar 20/12" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "var(--text-dense)", color: "var(--text-tertiary)" }}>Fecha del evento (día 0)
          <input className="bt2-campo" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
        {sinDueno.length > 0 && (
          <span style={{ fontSize: "var(--text-small)", color: "var(--warning)" }}>
            Nadie del equipo es «{sinDueno.join("», «")}»: esas tareas quedan sin responsable.
          </span>
        )}
        <span style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="bt2-btn" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="bt2-btn-primario" onClick={crear}>Crear con {(p.tareas ?? []).length} tareas</button>
        </span>
      </div>
    </div>
  );
}

function EditorPlantilla({ p: inicial, onCerrar }: { p: Plantilla; onCerrar: () => void }) {
  const { avisar } = useTareas();
  const [p, setP] = useState(inicial);
  const [depende, setDepende] = useState<{ i: number; ancla: HTMLElement } | null>(null);
  const [quien, setQuien] = useState<{ i: number; ancla: HTMLElement } | null>(null);
  const d = useDatosTareas();
  const resolver = resolverResponsable(d.equipo);
  const poner = (i: number, c: Partial<TareaDePlantilla>) => setP((x) => ({ ...x, tareas: (x.tareas ?? []).map((t, j) => (j === i ? { ...t, ...c } : t)) }));
  const claves = new Set((p.tareas ?? []).map((t) => t.clave));
  const agregar = () => {
    let n = (p.tareas ?? []).length + 1;
    while (claves.has(`t${n}`)) n++;
    setP((x) => ({ ...x, tareas: [...(x.tareas ?? []), { clave: `t${n}`, nombre: "", dia: 0, duracion: 1 }] }));
  };
  const quitar = (i: number) => setP((x) => {
    const clave = (x.tareas ?? [])[i].clave;
    return { ...x, tareas: (x.tareas ?? []).filter((_, j) => j !== i).map((t) => ({ ...t, dependeDe: t.dependeDe?.filter((c) => c !== clave), madre: t.madre === clave ? undefined : t.madre })) };
  });
  const guardar = () => {
    if (!p.nombre.trim()) { avisar("Ponele un nombre a la plantilla"); return; }
    const tareas = (p.tareas ?? []).filter((t) => t.nombre.trim());
    A.guardarPlantilla({ ...p, nombre: p.nombre.trim(), tareas });
    avisar("Plantilla guardada");
    onCerrar();
  };
  const orden = (p.tareas ?? []).map((t, i) => ({ t, i })).sort((a, b) => a.t.dia - b.t.dia);
  const col = "70px minmax(220px, 3fr) 70px 70px 120px 130px 100px minmax(140px, 1.4fr) 28px";
  const celda = { width: "100%", minWidth: 0 };
  return (
    <>
      <header className="bt2-head">
        <button type="button" className="bt2-btn" onClick={onCerrar}>← Plantillas</button>
        <input className="bt2-campo" value={p.nombre} placeholder="Nombre de la plantilla" onChange={(e) => setP({ ...p, nombre: e.target.value })} style={{ fontSize: 18, fontWeight: 600, flex: "1 1 240px", minWidth: 0, maxWidth: 520, width: "auto" }} />
        <input type="color" aria-label="Color" value={p.color} onChange={(e) => setP({ ...p, color: e.target.value })} style={{ width: 28, height: 28, border: 0, background: "none" }} />
        <span className="bt2-esp" />
        {inicial.creadoEn && <button type="button" className="bt2-btn" onClick={() => { if (window.confirm(`¿Borrar la plantilla «${p.nombre}»? Los proyectos ya creados quedan.`)) { A.borrarPlantilla(p.id); onCerrar(); } }}><span className="bt2-dp-rojo">Borrar</span></button>}
        <button type="button" className="bt2-btn-primario" onClick={guardar}>Guardar</button>
      </header>
      <input className="bt2-campo" value={p.descripcion} placeholder="Para qué es (opcional)" onChange={(e) => setP({ ...p, descripcion: e.target.value })} />
      <section className="bt2-card" style={{ overflowX: "auto" }}>
        <div style={{ display: "grid", gridTemplateColumns: col, gap: 6, padding: "8px 12px", fontSize: "var(--text-dense)", color: "var(--text-tertiary)", borderBottom: "1px solid var(--border-1)", minWidth: 1000 }}>
          <span title="Días desde el evento: −10 es diez días antes">Día</span><span>Tarea</span><span>Días</span><span>Horas</span><span>Área</span><span title="Quién la hace. En ámbar: el puesto no es de nadie del equipo">Responsable</span><span>Prioridad</span><span>Depende de</span><span />
        </div>
        {orden.map(({ t, i }) => (
          <div key={t.clave} style={{ display: "grid", gridTemplateColumns: col, gap: 6, padding: "5px 12px", alignItems: "center", borderBottom: "1px solid var(--border-1)", minWidth: 1000 }}>
            <input className="bt2-campo num" type="number" value={t.dia} onChange={(e) => poner(i, { dia: Number(e.target.value) || 0 })} style={celda} />
            <input className="bt2-campo" value={t.nombre} placeholder="Qué hay que hacer" onChange={(e) => poner(i, { nombre: e.target.value })} style={celda} />
            <input className="bt2-campo num" type="number" min={1} value={t.duracion} onChange={(e) => poner(i, { duracion: Math.max(1, Number(e.target.value) || 1) })} style={celda} />
            <input className="bt2-campo num" type="number" min={0} value={t.estimacionHoras ?? ""} onChange={(e) => poner(i, { estimacionHoras: e.target.value === "" ? undefined : Number(e.target.value) })} style={celda} />
            <select className="bt2-campo" value={t.area ?? ""} onChange={(e) => poner(i, { area: e.target.value || undefined })} style={celda}>
              <option value="">—</option>
              {p.areas.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
              {t.area && !p.areas.some((a) => a.id === t.area) && <option value={t.area}>{t.area}</option>}
            </select>
            {(() => {
              /* Se muestra la persona, no el puesto: «growth» → Manuel. Si el puesto no es de nadie
                 («Trafficker»), queda en ámbar para elegir a alguien. */
              const id = t.responsable ? resolver(t.responsable) : undefined;
              const m = id ? d.equipo.find((x) => x.id === id) : undefined;
              const sinDueno = !!t.responsable && !m;
              return (
                <button type="button" className="bt2-campo" onClick={(e) => setQuien({ i, ancla: e.currentTarget })}
                  title={m ? `${m.nombre}${m.puesto ? ` · ${m.puesto}` : ""}` : sinDueno ? `Nadie del equipo es «${t.responsable}»: elegí a alguien` : "Elegir responsable"}
                  style={{ ...celda, display: "flex", alignItems: "center", gap: 6, textAlign: "left", cursor: "pointer", overflow: "hidden",
                    ...(sinDueno ? { background: "var(--warning-bg, rgba(245,158,11,.12))", borderColor: "var(--warning, #f59e0b)" } : {}) }}>
                  {m && <Avatar nombre={m.nombre} size={18} foto={d.fotos?.[m.id]} />}
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: m ? undefined : sinDueno ? "var(--warning, #b45309)" : "var(--text-tertiary)" }}>
                    {m ? m.nombre : sinDueno ? `${t.responsable} · sin nadie` : "—"}
                  </span>
                </button>
              );
            })()}
            <select className="bt2-campo" value={t.prioridad ?? ""} onChange={(e) => poner(i, { prioridad: (e.target.value || undefined) as Prioridad | undefined })} style={celda}>
              <option value="">—</option>
              {PRIORIDADES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
            <button type="button" className="bt2-campo" title={(t.dependeDe ?? []).map((c) => (p.tareas ?? []).find((x) => x.clave === c)?.nombre ?? c).join(", ") || undefined}
              onClick={(e) => setDepende({ i, ancla: e.currentTarget })}
              style={{ ...celda, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: "pointer", color: t.dependeDe?.length ? undefined : "var(--text-tertiary)" }}>
              {t.dependeDe?.length ? (t.dependeDe.length === 1 ? ((p.tareas ?? []).find((x) => x.clave === t.dependeDe![0])?.nombre || "1 tarea") : `${t.dependeDe.length} tareas`) : "—"}
            </button>
            <button type="button" className="bt2-btn-icono" aria-label={`Quitar ${t.nombre}`} onClick={() => quitar(i)} style={{ background: "none", border: 0, color: "var(--text-tertiary)", cursor: "pointer" }}>✕</button>
          </div>
        ))}
        {quien && (p.tareas ?? [])[quien.i] && (() => {
          const actual = (p.tareas ?? [])[quien.i];
          const id = actual.responsable ? resolver(actual.responsable) : undefined;
          return (
            <PopPersonas ancla={quien.ancla} equipo={d.equipo} fotos={d.fotos} elegidos={id ? [id] : []} yo={d.yo} uno etiqueta="Responsable"
              onCambiar={(ids) => poner(quien.i, { responsable: ids[0] || undefined })} onCerrar={() => setQuien(null)} />
          );
        })()}
        {depende && (p.tareas ?? [])[depende.i] && (() => {
          const actual = (p.tareas ?? [])[depende.i];
          const elegidas = actual.dependeDe ?? [];
          return (
            <Pop ancla={depende.ancla} ancho={300} alto={360} etiqueta="Depende de" onCerrar={() => setDepende(null)}>
              {(p.tareas ?? []).filter((x) => x.clave !== actual.clave && x.nombre.trim()).sort((a, b) => a.dia - b.dia).map((x) => (
                <OpcionPop key={x.clave} sel={elegidas.includes(x.clave)}
                  onClick={() => poner(depende.i, { dependeDe: elegidas.includes(x.clave) ? elegidas.filter((c) => c !== x.clave) : [...elegidas, x.clave] })}>
                  <span className="num" style={{ width: 34, color: "var(--text-tertiary)" }}>{x.dia > 0 ? `+${x.dia}` : x.dia}</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.nombre}</span>
                </OpcionPop>
              ))}
            </Pop>
          );
        })()}
        <button type="button" className="bt2-fila-nueva" onClick={agregar} style={{ display: "flex", gap: 6, alignItems: "center", padding: "9px 12px", background: "none", border: 0, color: "var(--text-tertiary)", cursor: "pointer", width: "100%" }}>{IcoMas} Agregar tarea</button>
      </section>
    </>
  );
}
