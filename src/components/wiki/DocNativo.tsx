"use client";

import { createContext, memo, useContext, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { Bloque, DocNativo as Doc, Tramo } from "@/lib/wiki-doc";
import { firmarImagenes } from "./wiki-nube";

/* ==================================================================
   Un Google Doc o una página de Notion dibujados con la tipografía y los colores de la app.
   Cada bloque se arma con elementos de React (nunca HTML de afuera):
   ver src/lib/wiki-doc.ts.
   ================================================================== */

const prefijo = (id: string) => `wd-${id}`;

/** Las imágenes copiadas de Notion llegan como `wiki-img:<ruta>`: se firman todas juntas al abrir el documento. */
const PREFIJO_IMG = "wiki-img:";
const Firmadas = createContext<Map<string, string> | null>(null);

function rutasDeImagenes(bloques: Bloque[], out: string[] = []): string[] {
  for (const b of bloques) {
    if (b.t === "img" && b.src.startsWith(PREFIJO_IMG)) out.push(b.src.slice(PREFIJO_IMG.length));
    else if (b.t === "tabla") for (const f of b.filas) for (const c of f) rutasDeImagenes(c, out);
    else if (b.t === "aviso" || b.t === "pliegue" || b.t === "cita") rutasDeImagenes(b.hijos, out);
  }
  return out;
}

/** Un link a otro documento de la wiki (`/documentacion?doc=…`) se abre adentro, sin recargar. */
const docDeHref = (href: string) => (href.startsWith("/documentacion?") ? new URLSearchParams(href.split("?")[1]).get("doc") : null);

function Texto({ c }: { c: Tramo[] }) {
  return (
    <>
      {c.map((t, i) => {
        let el: ReactNode = t.x.includes("\n")
          ? t.x.split("\n").flatMap((parte, k) => (k ? [<br key={`b${k}`} />, parte] : [parte]))
          : t.x;
        if (t.s) el = <s>{el}</s>;
        if (t.u) el = <u>{el}</u>;
        if (t.i) el = <em>{el}</em>;
        if (t.k) el = <code className="wiki-lectura__code">{el}</code>;
        if (t.b) el = <strong>{el}</strong>;
        if (t.href) {
          const interno = t.href.startsWith("#");
          const otroDoc = docDeHref(t.href);
          el = interno
            ? <a href={`#${prefijo(t.href.slice(1))}`} data-interno="1">{el}</a>
            : otroDoc
              ? <a href={t.href} data-doc={otroDoc}>{el}</a>
              : <a href={t.href} target="_blank" rel="noopener noreferrer">{el}</a>;
        }
        return <span key={i}>{el}</span>;
      })}
    </>
  );
}

function Lista({ b }: { b: Extract<Bloque, { t: "lista" }> }) {
  const Etiqueta = b.ord ? "ol" : "ul";
  const tareas = b.items.some((it) => it.chk !== undefined);
  return (
    <Etiqueta className={`wiki-lectura__lista${tareas ? " wiki-lectura__lista--tareas" : ""}`}>
      {b.items.map((it, i) => (
        <li key={i} style={it.n ? { marginInlineStart: `${it.n * 1.5}em` } : undefined} data-nivel={it.n}>
          {it.chk !== undefined && (
            <span className={`wiki-lectura__tilde${it.chk ? " is-hecho" : ""}`} role="img" aria-label={it.chk ? "Hecho" : "Sin hacer"}>
              {it.chk ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg> : null}
            </span>
          )}
          <span className={it.chk ? "wiki-lectura__hecho" : undefined}><Texto c={it.c} /></span>
        </li>
      ))}
    </Etiqueta>
  );
}

function Imagen({ b }: { b: Extract<Bloque, { t: "img" }> }) {
  const firmadas = useContext(Firmadas);
  const deNotion = b.src.startsWith(PREFIJO_IMG);
  const src = deNotion ? firmadas?.get(b.src.slice(PREFIJO_IMG.length)) : b.src;
  if (!src) {
    return <div className="wiki-lectura__img wiki-lectura__img--falta" role="img" aria-label={b.alt || "Imagen"}>{firmadas ? "No se pudo cargar la imagen." : ""}</div>;
  }
  /* eslint-disable-next-line @next/next/no-img-element */
  return <img src={src} alt={b.alt ?? ""} loading="lazy" referrerPolicy="no-referrer" className="wiki-lectura__img" />;
}

const ICONO_ENLACE: Record<string, ReactNode> = {
  video: <path d="M4 3.5v9l8-4.5z" fill="currentColor" />,
  archivo: <path d="M5 2h4l3 3v9H5zM9 2v3h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />,
  pagina: <path d="M4 2.5h8v11H4zM6 6h4M6 8.5h4M6 11h2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />,
  web: <path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />,
};

function Enlace({ b }: { b: Extract<Bloque, { t: "enlace" }> }) {
  const otroDoc = docDeHref(b.href);
  let dominio = "";
  if (!otroDoc) { try { dominio = new URL(b.href).hostname.replace(/^www\./, ""); } catch { /* queda sin dominio */ } }
  const icono = <svg viewBox="0 0 16 16" aria-hidden="true">{ICONO_ENLACE[b.tipo ?? "web"]}</svg>;
  const cuerpo = (
    <>
      <span className="wiki-lectura__enlace-ico">{icono}</span>
      <span className="wiki-lectura__enlace-txt">
        <span className="wiki-lectura__enlace-titulo">{b.x || b.href}</span>
        {dominio && <span className="wiki-lectura__enlace-dom">{dominio}</span>}
      </span>
    </>
  );
  return otroDoc
    ? <a className="wiki-lectura__enlace" href={b.href} data-doc={otroDoc}>{cuerpo}</a>
    : <a className="wiki-lectura__enlace" href={b.href} target="_blank" rel="noopener noreferrer">{cuerpo}</a>;
}

function Tabla({ b }: { b: Extract<Bloque, { t: "tabla" }> }) {
  const [primera, ...resto] = b.filas;
  /* Si la primera fila es toda negrita (como suele armarse en Docs), va como encabezado. */
  const esCabecera = b.cab === 1 || (b.filas.length > 1 && primera.every((celda) =>
    celda.every((x) => x.t !== "p" || x.c.every((t) => t.b || !t.x.trim()))));
  const fila = (f: Bloque[][], th: boolean, key: number) => (
    <tr key={key}>{f.map((celda, k) => th ? <th key={k}><Bloques bloques={celda} /></th> : <td key={k}><Bloques bloques={celda} /></td>)}</tr>
  );
  return (
    <div className="wiki-lectura__tabla">
      <table>
        {esCabecera && <thead>{fila(primera, true, 0)}</thead>}
        <tbody>{(esCabecera ? resto : b.filas).map((f, i) => fila(f, false, i))}</tbody>
      </table>
    </div>
  );
}

function Bloques({ bloques }: { bloques: Bloque[] }) {
  return (
    <>
      {bloques.map((b, i) => {
        switch (b.t) {
          case "h": {
            const H = (`h${b.n + 1}` as "h2" | "h3" | "h4" | "h5");
            return <H key={i} id={b.id ? prefijo(b.id) : undefined} className={`wiki-lectura__h wiki-lectura__h${b.n}`}><Texto c={b.c} /></H>;
          }
          case "p":
            return <p key={i} id={b.id ? prefijo(b.id) : undefined} className={b.sub ? "wiki-lectura__sub" : undefined}><Texto c={b.c} /></p>;
          case "lista": return <Lista key={i} b={b} />;
          case "tabla": return <Tabla key={i} b={b} />;
          case "hr": return <hr key={i} />;
          case "img": return <Imagen key={i} b={b} />;
          case "aviso":
            return (
              <div key={i} className={`wiki-lectura__aviso wiki-lectura__aviso--${b.tono ?? "gris"}`}>
                {b.ico && <span className="wiki-lectura__aviso-ico" aria-hidden="true">{b.ico}</span>}
                <div className="wiki-lectura__aviso-cuerpo"><Bloques bloques={b.hijos} /></div>
              </div>
            );
          case "pliegue":
            return (
              <details key={i} className={`wiki-lectura__pliegue${b.n ? ` wiki-lectura__pliegue--h${b.n}` : ""}`}>
                <summary>
                  <svg className="wiki-lectura__pliegue-flecha" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  <span><Texto c={b.c} /></span>
                </summary>
                <div className="wiki-lectura__pliegue-cuerpo"><Bloques bloques={b.hijos} /></div>
              </details>
            );
          case "cita": return <blockquote key={i} className="wiki-lectura__cita"><Bloques bloques={b.hijos} /></blockquote>;
          case "codigo": return <pre key={i} className="wiki-lectura__pre" data-lang={b.lang || undefined}><code>{b.x}</code></pre>;
          case "enlace": return <Enlace key={i} b={b} />;
        }
      })}
    </>
  );
}

export const DocumentoNativo = memo(function DocumentoNativo({ doc, origen = "Google Docs", onAbrirDoc }: {
  doc: Doc;
  /** De dónde viene, para los avisos de vacío o cortado. */
  origen?: "Google Docs" | "Notion";
  /** Abre otro documento de la wiki (los links entre páginas de Notion). */
  onAbrirDoc?: (id: string) => void;
}) {
  const rutas = useMemo(() => rutasDeImagenes(doc.bloques), [doc.bloques]);
  const claveRutas = rutas.join("|");
  const [firmadas, setFirmadas] = useState<{ clave: string; mapa: Map<string, string> } | null>(null);
  useEffect(() => {
    if (!claveRutas) return;
    let vivo = true;
    firmarImagenes(claveRutas.split("|"))
      .then((mapa) => { if (vivo) setFirmadas({ clave: claveRutas, mapa }); })
      .catch(() => { if (vivo) setFirmadas({ clave: claveRutas, mapa: new Map() }); });
    return () => { vivo = false; };
  }, [claveRutas]);
  const mapa = firmadas?.clave === claveRutas ? firmadas.mapa : null;

  /* Los saltos a una parte del mismo documento (los minutos de Gemini) se mueven adentro del lector, sin tocar la URL;
     los links a otro documento de la wiki lo abren ahí mismo. */
  const alClic = (e: MouseEvent<HTMLElement>) => {
    const a = (e.target as HTMLElement).closest("a[data-interno], a[data-doc]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const otroDoc = a.getAttribute("data-doc");
    if (otroDoc) {
      if (!onAbrirDoc) return;
      e.preventDefault();
      onAbrirDoc(otroDoc);
      return;
    }
    e.preventDefault();
    const id = a.getAttribute("href")?.slice(1);
    const destino = id ? document.getElementById(id) : null;
    if (destino) destino.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (!doc.bloques.length) {
    return <div className="wiki-lectura"><p className="wiki-lectura__vacio">El documento está vacío en {origen}.</p></div>;
  }
  return (
    <Firmadas.Provider value={mapa}>
      <article className="wiki-lectura" onClick={alClic}>
        <Bloques bloques={doc.bloques} />
        {doc.truncado && <p className="wiki-lectura__vacio">El documento sigue: es muy largo para verlo entero acá. Abrilo en {origen === "Notion" ? "Notion" : "Google"} para leer el resto.</p>}
      </article>
    </Firmadas.Provider>
  );
});
