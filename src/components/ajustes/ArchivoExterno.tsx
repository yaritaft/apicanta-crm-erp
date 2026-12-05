"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, ArrowLeft, Download, Search } from "lucide-react";
import { Badge, Button, Card, CardHead, Empty, Input } from "@/components/ui/ui";
import { Columna, DataTable } from "@/components/ui/DataTable";
import { Drawer } from "@/components/ui/Drawer";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { nube } from "@/lib/supabase";
import { bajarCsv, csvDe } from "@/lib/csv";
import { num, fechaHora } from "@/lib/format";
import {
  abreFicha, buscarEnArchivo, columnasVisibles, filasParaCsv, nombreDeArchivo, tablaDelArchivo, textoEnApp,
  type FilaArchivo, type FilaArchivoDb, type TablaArchivo,
} from "@/lib/archivo-externo";

/* Ajustes → Datos → Archivo: la copia entera de lo que había en el Airtable (05/12/2026), para buscar y bajar aunque
   la cuenta ya no exista. Ver lib/archivo-externo.ts. Lo ven los dueños (la RLS de supabase/archivo-externo.sql). */

interface Resumen { tabla: string; filas: number; enApp: number; guardadoEn: string; fuente: string; base: string }

const PAGINA = 1000;

async function leerTodo(tabla?: string): Promise<FilaArchivoDb[] | null> {
  if (!nube) return null;
  const out: FilaArchivoDb[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    let q = nube.from("archivo_externo").select(tabla ? "*" : "id,fuente,base,tabla,fila,enApp,guardadoEn");
    if (tabla) q = q.eq("tabla", tabla);
    const r = await q.order("tabla").order("fila").range(desde, desde + PAGINA - 1);
    if (r.error) return null;
    const lote = (r.data ?? []) as unknown as FilaArchivoDb[];
    out.push(...lote);
    if (lote.length < PAGINA) return out;
  }
}

export function ArchivoExterno() {
  const [resumen, setResumen] = useState<Resumen[] | null | "error">(null);
  const [abierta, setAbierta] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void leerTodo().then((filas) => {
      if (!vivo) return;
      if (!filas) { setResumen("error"); return; }
      const por = new Map<string, Resumen>();
      for (const f of filas) {
        const r = por.get(f.tabla) ?? { tabla: f.tabla, filas: 0, enApp: 0, guardadoEn: f.guardadoEn, fuente: f.fuente, base: f.base };
        if (f.fila > 0) { r.filas++; if (f.enApp) r.enApp++; }
        por.set(f.tabla, r);
      }
      setResumen([...por.values()].sort((a, b) => b.filas - a.filas));
    });
    return () => { vivo = false; };
  }, []);

  if (resumen === null) return <Card><CardHead titulo="Archivo del Airtable" sub="Cargando…" /></Card>;
  if (resumen === "error" || resumen.length === 0) {
    return (
      <Card>
        <CardHead titulo="Archivo del Airtable" />
        <Empty icono={<Archive size={22} />} titulo="No hay nada archivado" texto={resumen === "error" ? "No se pudo leer el archivo. Probá recargar la página." : "Cuando se da de baja una herramienta, su copia completa queda acá."} />
      </Card>
    );
  }
  const r = resumen.find((x) => x.tabla === abierta);
  if (r) return <TablaAbierta resumen={r} onVolver={() => setAbierta(null)} />;

  const total = resumen.reduce((s, x) => s + x.filas, 0);
  const base = resumen[0];
  return (
    <Card style={{ padding: 0 }}>
      <div style={{ padding: "var(--space-4) var(--space-4) 0" }}>
        <CardHead
          titulo="Archivo del Airtable"
          sub={`${base.base ? `«${base.base}» · ` : ""}copia completa del ${fechaHora(base.guardadoEn)} · ${num(total)} filas en ${resumen.length} tablas, tal cual estaban. Sólo lectura.`}
        />
      </div>
      <div className="aj-filas aj-filas--borde">
        {resumen.map((x) => (
          <div key={x.tabla} className="aj-fila">
            <div className="aj-fila__textos">
              <span className="aj-fila__titulo">{x.tabla}</span>
              <span className="aj-fila__sub">
                {num(x.filas)} {x.filas === 1 ? "fila" : "filas"}
                {x.enApp > 0 && <> · {x.enApp === x.filas ? "todas están en la app" : `${num(x.enApp)} están en la app`}</>}
              </span>
            </div>
            <div className="aj-fila__control">
              <Button sm variante="secondary" icono={<Search size={15} />} onClick={() => setAbierta(x.tabla)}>Ver</Button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function TablaAbierta({ resumen, onVolver }: { resumen: Resumen; onVolver: () => void }) {
  const [t, setT] = useState<TablaArchivo | null | "error">(null);
  const [busqueda, setBusqueda] = useState("");
  const [vista, setVista] = useState<FilaArchivo | null>(null);
  const abrirFicha = useAbrirFicha();

  useEffect(() => {
    let vivo = true;
    void leerTodo(resumen.tabla).then((filas) => { if (vivo) setT(filas ? tablaDelArchivo(resumen.tabla, filas) : "error"); });
    return () => { vivo = false; };
  }, [resumen.tabla]);

  const filas = useMemo(() => (t && t !== "error" ? buscarEnArchivo(t.filas, busqueda) : []), [t, busqueda]);
  const columnas = useMemo<Columna<FilaArchivo>[]>(() => {
    if (!t || t === "error") return [];
    const cols: Columna<FilaArchivo>[] = columnasVisibles(t).map((i, k) => ({
      clave: `c${i}`, titulo: t.columnas[i], tipo: k === 0 ? "primary" : undefined,
      celda: (f) => f.valores[i] || <span className="t-subtle">—</span>, orden: (f) => f.valores[i].toLowerCase(),
    }));
    if (resumen.enApp > 0) {
      cols.push({
        clave: "enApp", titulo: "En la app",
        celda: (f) => (f.enApp ? <Badge variante="success">{textoEnApp(f.enApp)}</Badge> : <Badge variante="neutral">No está en la app</Badge>),
        orden: (f) => (f.enApp ? 1 : 0),
      });
    }
    return cols;
  }, [t, resumen.enApp]);

  const bajar = () => {
    if (!t || t === "error") return;
    const c = filasParaCsv(t, filas);
    bajarCsv(nombreDeArchivo(resumen.fuente, resumen.tabla), csvDe(c.cabecera, c.filas));
  };

  return (
    <Card style={{ padding: 0 }}>
      <div style={{ padding: "var(--space-4)", display: "grid", gap: "var(--space-3)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", flexWrap: "wrap" }}>
          <Button sm variante="ghost" icono={<ArrowLeft size={15} />} onClick={onVolver}>Archivo</Button>
          <h2 className="card-head__title" style={{ margin: 0, flex: 1, minWidth: 0 }}>{resumen.tabla}</h2>
          <Button sm variante="secondary" icono={<Download size={15} />} onClick={bajar} disabled={!t || t === "error"}>
            {busqueda.trim() ? `Descargar ${num(filas.length)}` : "Descargar CSV"}
          </Button>
        </div>
        <Input icono={<Search size={15} />} placeholder="Buscar por nombre, mail, teléfono o cualquier dato" value={busqueda} onChange={(ev) => setBusqueda(ev.target.value)} aria-label={`Buscar en ${resumen.tabla}`} />
        {t && t !== "error" && (
          <span className="t-sm t-subtle">
            {busqueda.trim() ? `${num(filas.length)} de ${num(t.filas.length)} filas` : `${num(t.filas.length)} filas`} · {t.columnas.length} columnas (tocá una fila para verlas todas)
          </span>
        )}
      </div>
      {t === "error" ? (
        <Empty icono={<Archive size={22} />} titulo="No se pudo leer esta tabla" texto="Probá recargar la página." />
      ) : !t ? (
        <p className="t-sm t-subtle" style={{ padding: "0 var(--space-4) var(--space-4)" }}>Cargando…</p>
      ) : (
        <DataTable
          filas={filas} columnas={columnas} alto={560} porPagina={50}
          onFila={setVista} etiquetaFila={(f) => `Ver todos los datos de la fila ${f.n}`}
          vacio={<Empty icono={<Search size={22} />} titulo="Nada con esa búsqueda" texto="Probá con otra palabra, un mail o un teléfono." />}
        />
      )}
      <Drawer
        abierto={vista !== null} onCerrar={() => setVista(null)}
        titulo={vista && t && t !== "error" ? (vista.valores[columnasVisibles(t, 1)[0] ?? 0] || `Fila ${vista.n}`) : ""}
        sub={`${resumen.tabla} · fila ${vista?.n ?? ""} · ${textoEnApp(vista?.enApp ?? null)}`}
        pie={vista && abreFicha(vista.enApp) ? (
          <Button variante="primary" onClick={() => { const e = vista.enApp!; setVista(null); abrirFicha(e.id, e.tipo === "alumno" ? "servicio" : e.tipo === "llamada" ? "llamadas" : "ventas"); }}>
            Abrir en la app
          </Button>
        ) : undefined}
      >
        {vista && t && t !== "error" && (
          <dl className="archivo-campos">
            {t.columnas.map((c, i) => (vista.valores[i]?.trim() ? (
              <div key={i} className="archivo-campo">
                <dt>{c}</dt>
                <dd>{vista.valores[i]}</dd>
              </div>
            ) : null))}
          </dl>
        )}
      </Drawer>
    </Card>
  );
}
