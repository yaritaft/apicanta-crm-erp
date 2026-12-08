"use client";

/* Los campos del detalle de una tarea, al estilo de las propiedades de Notion y ClickUp
   (pedido del 08/12: «para poner la hora aparece eso choto de las flechitas»):
   - `Propiedad`: un renglón «ícono + rótulo | valor». El valor es un botón que se resalta
     al pasar el mouse y abre su menú (los `Pop` de siempre). Lo vacío dice «Vacío» en gris.
   - `CampoEstimacion`: las horas sin el campo numérico del navegador. Se escribe como se
     dice («2h 30m», «1,5», «90m», «1d») o se toca un atajo.
   - `FilaAgregar`: el «+ Agregar …» fantasma al pie de una lista que, al tocarlo, se vuelve
     un renglón para escribir con la misma letra y el mismo alto que las filas de arriba. */
import { useState, type ReactNode } from "react";
import { OpcionPop, Pop } from "./piezas";

const ico = (d: ReactNode) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
export const IcoProp = {
  estado: ico(<><circle cx="12" cy="12" r="8.5" strokeDasharray="3 2.6" /><path d="m8.8 12.2 2.2 2.2 4.4-4.6" /></>),
  prioridad: ico(<><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></>),
  persona: ico(<><circle cx="12" cy="8" r="3.6" /><path d="M5 20a7 7 0 0 1 14 0" /></>),
  fecha: ico(<><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>),
  reloj: ico(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>),
  tipo: ico(<><rect x="4" y="4" width="7" height="7" rx="1.6" /><circle cx="16.5" cy="16.5" r="3.5" /><path d="m16.5 4 3.5 6h-7Z" /><path d="M4 15h7v5H4z" /></>),
  repite: ico(<><path d="M4 11a7 7 0 0 1 12-4.9L19 9" /><path d="M19 4v5h-5" /><path d="M20 13a7 7 0 0 1-12 4.9L5 15" /><path d="M5 20v-5h5" /></>),
  creada: ico(<><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><circle cx="12" cy="12" r="4" /></>),
  depende: ico(<><path d="M7 4v6a4 4 0 0 0 4 4h6" /><path d="m14 11 3 3-3 3" /></>),
};

export function Propiedad({ icono, etiqueta, children }: { icono: ReactNode; etiqueta: string; children: ReactNode }) {
  return (
    <div className="bt2p-fila">
      <div className="bt2p-rotulo">{icono}<span>{etiqueta}</span></div>
      <div className="bt2p-valor">{children}</div>
    </div>
  );
}

/** Lo que no tiene valor. `falta`: lo que la tarea necesita sí o sí (fecha, responsable), en ámbar. */
export function Vacio({ children = "Vacío", falta }: { children?: ReactNode; falta?: boolean }) {
  return <span className={`bt2p-vacio${falta ? " falta" : ""}`}>{children}</span>;
}

/* ── Horas ── */
/** 2.5 → «2 h 30 min»; 0.25 → «15 min»; 8 → «8 h». */
export function textoHoras(h: number | null | undefined): string {
  if (h == null || !Number.isFinite(h) || h <= 0) return "";
  const min = Math.round(h * 60);
  const hs = Math.floor(min / 60), m = min % 60;
  if (!hs) return `${m} min`;
  return m ? `${hs} h ${m} min` : `${hs} h`;
}

/** Lo que se escribe a mano → horas. «2h 30m», «2:30», «1,5», «90m», «1d» (8 h), «45 min».
    Un número solo son horas. Devuelve null si no se entiende y 0 si queda vacío. */
export function leerHoras(s: string): number | null {
  const t = s.trim().toLowerCase().replace(",", ".");
  if (!t) return 0;
  const reloj = /^(\d+):(\d{1,2})$/.exec(t);
  if (reloj) return Number(reloj[1]) + Number(reloj[2]) / 60;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  let total = 0, alguno = false;
  const re = /(\d+(?:\.\d+)?)\s*(d|días?|dias?|h|hs|horas?|m|min|minutos?)/g;
  let resto = t;
  for (let x = re.exec(t); x; x = re.exec(t)) {
    const n = Number(x[1]), u = x[2];
    total += u.startsWith("d") ? n * 8 : u.startsWith("h") ? n : n / 60;
    alguno = true;
    resto = resto.replace(x[0], "");
  }
  return alguno && !resto.trim() ? Math.round(total * 100) / 100 : null;
}

const ATAJOS: { h: number; label: string }[] = [
  { h: 0.25, label: "15 min" }, { h: 0.5, label: "30 min" }, { h: 1, label: "1 h" },
  { h: 2, label: "2 h" }, { h: 4, label: "4 h" }, { h: 8, label: "1 día (8 h)" },
];

export function CampoEstimacion({ valor, onCambiar }: { valor: number | null | undefined; onCambiar: (h: number | null) => void }) {
  const [ancla, setAncla] = useState<HTMLElement | null>(null);
  const [txt, setTxt] = useState("");
  const leido = leerHoras(txt);
  const abrir = (e: React.MouseEvent<HTMLElement>) => { setTxt(textoHoras(valor)); setAncla(e.currentTarget); };
  const cerrar = () => setAncla(null);
  const guardar = (h: number | null) => { onCambiar(h && h > 0 ? h : null); cerrar(); };
  return (
    <>
      <button type="button" className="bt2p-btn" onClick={abrir} aria-haspopup="dialog"
        aria-label={valor ? `Estimación ${textoHoras(valor)}. Cambiar` : "Sin estimación. Elegir"}>
        {valor ? <span>{textoHoras(valor)}</span> : <Vacio />}
      </button>
      {ancla && (
        <Pop ancla={ancla} ancho={260} alto={330} etiqueta="Estimación" onCerrar={cerrar}>
          <div className="bt2p-pop-campo">
            <input autoFocus className="bt2p-input" value={txt} placeholder="Ej.: 2h 30m, 1,5 o 90m" aria-label="Horas estimadas"
              aria-invalid={leido === null} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setTxt(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && leido !== null) { e.preventDefault(); guardar(leido); } }} />
            <div className={`bt2p-pop-ayuda${leido === null ? " mal" : ""}`}>
              {leido === null ? "No lo entiendo: probá «2h 30m» o «1,5»" : leido > 0 ? `= ${textoHoras(leido)} · Enter para guardar` : "Con esto se mide la carga de cada uno"}
            </div>
          </div>
          <div className="bt2-pop-tit">Atajos</div>
          {ATAJOS.map((a) => (
            <OpcionPop key={a.h} sel={valor === a.h} onClick={() => guardar(a.h)}><span style={{ flex: 1 }}>{a.label}</span></OpcionPop>
          ))}
          {!!valor && <OpcionPop onClick={() => guardar(null)}><span className="bt2-dp-rojo">Sacar la estimación</span></OpcionPop>}
        </Pop>
      )}
    </>
  );
}

/* ── Agregar al pie de una lista ── */
export function FilaAgregar({ texto, placeholder, onCrear, onClick, abierta, onAbrir, onCerrar }: {
  texto: string;
  placeholder?: string;
  /** Si está, al tocar se escribe en el lugar y Enter crea (y queda listo para la siguiente). */
  onCrear?: (nombre: string) => void;
  /** Si no se escribe en el lugar (p. ej. abre un buscador), lo que hace el toque. */
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  abierta?: boolean; onAbrir?: () => void; onCerrar?: () => void;
}) {
  const [propia, setPropia] = useState(false);
  const [v, setV] = useState("");
  const abiertaYa = abierta ?? propia;
  const cerrar = () => { setV(""); if (onCerrar) onCerrar(); else setPropia(false); };
  if (onCrear && abiertaYa) {
    return (
      <div className="bt2p-agregar escribiendo">
        <span className="bt2p-agregar-ico" aria-hidden><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="12" r="8" strokeDasharray="3 2.6" /></svg></span>
        <input autoFocus className="bt2p-agregar-input" value={v} placeholder={placeholder ?? texto} aria-label={texto}
          onChange={(e) => setV(e.target.value)} onBlur={() => { if (!v.trim()) cerrar(); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrar(); }
            if (e.key === "Enter" && v.trim()) { e.preventDefault(); onCrear(v.trim()); setV(""); }
          }} />
        <span className="bt2p-agregar-tecla" aria-hidden>Enter ↵</span>
      </div>
    );
  }
  return (
    <button type="button" className="bt2p-agregar" onClick={(e) => { if (onCrear) { if (onAbrir) onAbrir(); else setPropia(true); } else onClick?.(e); }}>
      <span className="bt2p-agregar-ico" aria-hidden><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
      {texto}
    </button>
  );
}
