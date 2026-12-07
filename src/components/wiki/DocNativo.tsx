"use client";

import { memo, type MouseEvent, type ReactNode } from "react";
import type { Bloque, DocNativo as Doc, Tramo } from "@/lib/wiki-doc";

/* ==================================================================
   Un Google Doc dibujado con la tipografía y los colores de la app.
   Cada bloque se arma con elementos de React (nunca HTML de afuera):
   ver src/lib/wiki-doc.ts.
   ================================================================== */

const prefijo = (id: string) => `wd-${id}`;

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
        if (t.b) el = <strong>{el}</strong>;
        if (t.href) {
          const interno = t.href.startsWith("#");
          el = interno
            ? <a href={`#${prefijo(t.href.slice(1))}`} data-interno="1">{el}</a>
            : <a href={t.href} target="_blank" rel="noopener noreferrer">{el}</a>;
        }
        return <span key={i}>{el}</span>;
      })}
    </>
  );
}

function Lista({ b }: { b: Extract<Bloque, { t: "lista" }> }) {
  const Etiqueta = b.ord ? "ol" : "ul";
  return (
    <Etiqueta className="wiki-lectura__lista">
      {b.items.map((it, i) => (
        <li key={i} style={it.n ? { marginInlineStart: `${it.n * 1.5}em` } : undefined} data-nivel={it.n}><Texto c={it.c} /></li>
      ))}
    </Etiqueta>
  );
}

function Tabla({ b }: { b: Extract<Bloque, { t: "tabla" }> }) {
  const [primera, ...resto] = b.filas;
  /* Si la primera fila es toda negrita (como suele armarse en Docs), va como encabezado. */
  const esCabecera = b.filas.length > 1 && primera.every((celda) =>
    celda.every((x) => x.t !== "p" || x.c.every((t) => t.b || !t.x.trim())));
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
          case "img":
            /* eslint-disable-next-line @next/next/no-img-element */
            return <img key={i} src={b.src} alt={b.alt ?? ""} loading="lazy" referrerPolicy="no-referrer" className="wiki-lectura__img" />;
        }
      })}
    </>
  );
}

/** Los saltos a una parte del mismo documento (los minutos de Gemini) se mueven adentro del lector, sin tocar la URL. */
function alClic(e: MouseEvent<HTMLElement>) {
  const a = (e.target as HTMLElement).closest("a[data-interno]");
  if (!a) return;
  e.preventDefault();
  const id = a.getAttribute("href")?.slice(1);
  const destino = id ? document.getElementById(id) : null;
  if (destino) destino.scrollIntoView({ behavior: "smooth", block: "start" });
}

export const DocumentoNativo = memo(function DocumentoNativo({ doc }: { doc: Doc }) {
  if (!doc.bloques.length) {
    return <div className="wiki-lectura"><p className="wiki-lectura__vacio">El documento está vacío en Google Docs.</p></div>;
  }
  return (
    <article className="wiki-lectura" onClick={alClic}>
      <Bloques bloques={doc.bloques} />
      {doc.truncado && <p className="wiki-lectura__vacio">El documento sigue: es muy largo para verlo entero acá. Abrilo en Google para leer el resto.</p>}
    </article>
  );
});
