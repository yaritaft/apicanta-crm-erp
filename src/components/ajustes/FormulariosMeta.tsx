"use client";

import { Conexion, type EstadoConexion } from "./Conexion";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Download, Plug, RefreshCw, TriangleAlert, X, Zap } from "lucide-react";
import { Badge, Button, Card, CardHead } from "@/components/ui/ui";
import { useToast } from "@/components/ui/Toast";
import { cargarDeLaNube, useEstado } from "@/lib/store";
import { nube } from "@/lib/supabase";
import { fechaHora, num } from "@/lib/format";
import type { EstadoWebhook } from "@/lib/meta-leads";
import { PERMISOS_REQUERIDOS, queSeRompe, USUARIO_DEL_SISTEMA, type DiagnosticoMeta } from "@/lib/meta-permisos";
import type { InscripcionMeta, ResultadoLeadsMeta } from "@/lib/meta-leads-sync";

/* ==================================================================
   Ajustes → Integraciones → Formularios de Meta.

   Los leads entran por webhook: Meta avisa al instante cada vez que
   alguien se anota, sin consultas cada tanto que se coman el límite de
   Meta. Acá se ve si los avisos están activos (la app escucha y cada
   página avisa), se activan con un botón, y se trae una sola vez lo
   anterior a los avisos (los últimos 90 días, lo que guarda Meta). Si al
   token le falta un permiso, se ve la lista con ✓ y ✗ y los pasos para
   arreglarlo (lib/meta-permisos.ts), no el error de Meta en inglés.
   ================================================================== */

async function cabeceras(): Promise<Record<string, string>> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (nube) {
    const { data } = await nube.auth.getSession();
    if (data.session?.access_token) h.Authorization = `Bearer ${data.session.access_token}`;
  }
  return h;
}

export function FormulariosMeta() {
  const e = useEstado();
  const toast = useToast();
  const [estado, setEstado] = useState<EstadoWebhook | null>(null);
  const [dx, setDx] = useState<DiagnosticoMeta | null>(null);
  const [revisando, setRevisando] = useState(false);
  const [errorEstado, setErrorEstado] = useState("");
  const [activando, setActivando] = useState(false);
  const [trayendo, setTrayendo] = useState(false);
  const [r, setR] = useState<ResultadoLeadsMeta | null>(null);
  const [error, setError] = useState("");

  const { total, ultima } = useMemo(() => {
    let n = 0;
    let max = "";
    for (const c of e.contactos) {
      const xs = Array.isArray(c.extra?.formulariosMeta) ? (c.extra.formulariosMeta as InscripcionMeta[]) : [];
      n += xs.length;
      for (const i of xs) if (i.creado > max) max = i.creado;
    }
    return { total: n, ultima: max };
  }, [e.contactos]);

  const revisar = useCallback(async () => {
    setRevisando(true);
    try {
      const resp = await fetch("/api/meta/leads", { headers: await cabeceras(), cache: "no-store" });
      const j = (await resp.json().catch(() => ({}))) as EstadoWebhook & { error?: string; diagnostico?: DiagnosticoMeta };
      if (j.error) { setErrorEstado(j.error); setEstado(null); setDx(null); return; }
      const { diagnostico, ...resto } = j;
      setErrorEstado(""); setEstado(resto); setDx(diagnostico ?? null);
    } catch {
      setErrorEstado("No pude preguntarle a Meta. Probá de nuevo en un rato.");
    } finally {
      setRevisando(false);
    }
  }, []);
  useEffect(() => { void revisar(); }, [revisar]);

  const paginas = estado?.paginas.filter((p) => p.id) ?? [];
  const activos = Boolean(estado?.app.activo) && paginas.length > 0 && paginas.every((p) => p.suscripta);
  /* Lo que falta en el token explica los errores de abajo: con eso a la vista, el error de Meta en inglés sobra. */
  const faltaAlgo = Boolean(dx && !dx.ok);
  const sinFormularios = Boolean(dx && queSeRompe(dx).includes("formularios"));
  const problemas = faltaAlgo ? [] : [
    estado?.app.error,
    ...(estado?.paginas.map((p) => p.error && `${p.nombre}: ${p.error}`) ?? []),
  ].filter(Boolean) as string[];

  async function activar() {
    setActivando(true); setError("");
    try {
      const resp = await fetch("/api/meta/leads", { method: "POST", headers: await cabeceras(), body: JSON.stringify({ accion: "activar" }) });
      const j = (await resp.json().catch(() => ({}))) as EstadoWebhook & { error?: string };
      if (j.error) throw new Error(j.error);
      setEstado(j);
      toast("Avisos de Meta activados: cada lead nuevo entra al instante.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron activar los avisos.");
    } finally {
      setActivando(false);
    }
  }

  async function traer() {
    setTrayendo(true); setError(""); setR(null);
    try {
      const resp = await fetch("/api/meta/leads", { method: "POST", headers: await cabeceras(), body: JSON.stringify({ accion: "traer", dias: 90 }) });
      const j = (await resp.json().catch(() => ({}))) as ResultadoLeadsMeta & { error?: string };
      if (j.error) throw new Error(j.error);
      setR(j);
      if (j.inscripcionesNuevas > 0) {
        await cargarDeLaNube();
        toast(`Entraron ${num(j.inscripcionesNuevas)} inscripciones de los formularios de Meta.`);
      } else if (!j.errores?.length) {
        toast("No había inscripciones nuevas en los formularios de Meta.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron traer los formularios.");
    } finally {
      setTrayendo(false);
    }
  }

  const tono: EstadoConexion = estado === null && !errorEstado
    ? { tono: "revisando", texto: "Revisando…" }
    : activos
      ? { tono: "bien", texto: "Avisos activos" }
      : faltaAlgo && dx
        ? {
            tono: "atencion",
            texto: !dx.token.valido || dx.token.deOtraApp ? "Token inválido" : dx.faltan.length === 1 ? "Falta 1 permiso" : dx.faltan.length ? `Faltan ${dx.faltan.length} permisos` : "Falta la página",
            detalle: !dx.token.valido || dx.token.deOtraApp
              ? "El token de Meta no sirve: hay que generar uno nuevo. Abajo están los pasos."
              : `Al token de Meta le ${dx.faltan.length === 1 ? "falta un permiso" : "faltan permisos"} para leer los formularios. Abajo están los pasos.`,
          }
      : problemas.length
        ? { tono: "atencion", texto: "Falta un permiso", detalle: "Meta no deja leer los formularios: al usuario del sistema le falta un permiso." }
        : { tono: "atencion", texto: "Sin activar", detalle: "Falta activar los avisos: hoy las inscripciones no entran solas." };
  return (
    <Conexion
      id="formularios-meta" titulo="Formularios de Meta" que="Las inscripciones de los formularios instantáneos entran solas a Leads." estado={tono}
      acciones={(
        <Button variante="ghost" sm icono={<RefreshCw size={14} />} onClick={() => void revisar()} disabled={revisando}>
          {revisando ? "Revisando…" : "Revisar de nuevo"}
        </Button>
      )}
    >
      {faltaAlgo && dx && <QueNecesitaMeta dx={dx} avisosActivos={activos} />}

      <div className="stack-2">
        <p className="t-sm t-muted">
          {errorEstado
            ? errorEstado
            : estado === null
              ? "Preguntándole a Meta…"
              : activos
                ? `Meta avisa a ${estado.app.callback ?? "esta app"} por ${paginas.map((p) => p.nombre).join(", ")}.`
                : `Falta activar los avisos${paginas.length ? `: ${paginas.map((p) => `${p.nombre} ${p.suscripta ? "avisa" : "no avisa"}`).join(", ")}` : ""}${estado.app.activo ? "" : "; la app todavía no escucha los formularios"}.`}
        </p>
        <div className="row-wrap" style={{ alignItems: "center" }}>
          {!activos && (
            <Button variante="primary" icono={<Zap size={16} />} onClick={activar} disabled={activando || Boolean(errorEstado) || sinFormularios} title={sinFormularios ? "Primero hay que cargar el token con todos los permisos" : undefined}>
              {activando ? "Activando…" : "Activar los avisos de Meta"}
            </Button>
          )}
          <Button variante="secondary" icono={<Download size={16} />} onClick={traer} disabled={trayendo || sinFormularios} title={sinFormularios ? "Primero hay que cargar el token con todos los permisos" : undefined}>
            {trayendo ? "Trayendo de Meta…" : "Traer los últimos 90 días"}
          </Button>
          <span className="t-sm t-subtle">
            {total ? `${num(total)} inscripciones · la última, el ${fechaHora(ultima)}.` : "Todavía no entró ninguna."}
          </span>
        </div>
      </div>

      {[...problemas, ...(error ? [error] : [])].map((x) => (
        <div key={x} className="row t-sm" style={{ gap: 8, alignItems: "flex-start", marginTop: 10 }}>
          <TriangleAlert size={15} style={{ flex: "none", marginTop: 2, color: "var(--warning)" }} />
          <span>{x}</span>
        </div>
      ))}

      {r && (
        <div className="stack-2" style={{ marginTop: 12 }}>
          <dl className="dl dl--compacta">
            <dt>Formularios</dt>
            <dd>{r.formularios.length ? r.formularios.map((f) => `${f.nombre} (${num(f.leads)})`).join(" · ") : "Ninguno"}</dd>
            <dt>Nuevas</dt>
            <dd>
              {num(r.inscripcionesNuevas)} inscripciones · {num(r.contactosNuevos)} contactos nuevos · {num(r.leadsNuevos)} leads nuevos
              {r.webinarsActualizados ? ` · ${num(r.webinarsActualizados)} webinars con Formularios al día` : ""}
            </dd>
          </dl>
          {r.errores.slice(0, 6).map((x) => (
            <div key={x} className="row t-sm" style={{ gap: 8, alignItems: "flex-start" }}>
              <TriangleAlert size={15} style={{ flex: "none", marginTop: 2, color: "var(--warning)" }} />
              <span>{x}</span>
            </div>
          ))}
        </div>
      )}
    </Conexion>
  );
}

/* ---------- Lo que necesita Meta, con ✓ y ✗, y cómo arreglarlo ---------- */

function Fila({ bien, children }: { bien: boolean; children: React.ReactNode }) {
  return (
    <li className="aj-req__fila" data-bien={bien || undefined}>
      <span className="aj-req__marca" aria-label={bien ? "Listo" : "Falta"}>{bien ? <Check size={12} strokeWidth={3} /> : <X size={12} strokeWidth={3} />}</span>
      <span className="aj-req__texto">{children}</span>
    </li>
  );
}

function QueNecesitaMeta({ dx, avisosActivos }: { dx: DiagnosticoMeta; avisosActivos: boolean }) {
  const tokenBien = dx.token.valido && !dx.token.deOtraApp;
  const n = PERMISOS_REQUERIDOS.length;
  return (
    <div className="aj-req">
      <p className="aj-req__titulo">Lo que necesita Meta</p>
      <ul className="aj-req__lista">
        <Fila bien={tokenBien}>
          <strong>Token de {USUARIO_DEL_SISTEMA}</strong>
          <span className="aj-req__que">
            {tokenBien ? "de la app Apicanta, no vence" : dx.token.deOtraApp ? `es de la app «${dx.token.app ?? dx.token.appId}», no de Apicanta` : dx.token.error ?? "Meta no lo reconoce"}
          </span>
        </Fila>
        {dx.permisos.map((p) => (
          <Fila key={p.permiso} bien={p.tiene}>
            <code>{p.permiso}</code>
            <span className="aj-req__que">{p.que}</span>
          </Fila>
        ))}
        <Fila bien={dx.paginas.length > 0}>
          <strong>Página asignada</strong>
          <span className="aj-req__que">{dx.paginas.length ? dx.paginas.join(", ") : `${USUARIO_DEL_SISTEMA} no tiene ninguna`}</span>
        </Fila>
        <Fila bien={avisosActivos}>
          <strong>Avisos de cada inscripción</strong>
          <span className="aj-req__que">{avisosActivos ? "activos" : "se activan cuando esté todo lo de arriba"}</span>
        </Fila>
      </ul>

      <p className="aj-req__titulo">Cómo arreglarlo</p>
      <ol className="aj-req__pasos">
        {dx.faltan.some((x) => x === "leads_retrieval" || x === "pages_manage_metadata") && (
          <li>
            En <strong>developers.facebook.com</strong> → app <strong>Apicanta</strong> → Casos de uso → «Agregar casos de uso» →
            <strong> Captar y administrar clientes potenciales de anuncios con la API de marketing</strong>. Sin eso, leads_retrieval y
            pages_manage_metadata no aparecen para marcar en el token.
          </li>
        )}
        <li>
          En <strong>business.facebook.com</strong> → Configuración del negocio → Usuarios del sistema → <strong>{USUARIO_DEL_SISTEMA}</strong> →
          «Generar nuevo token». App: <strong>Apicanta</strong>. Caducidad: <strong>Nunca</strong>. Marcá los {n} permisos de esta lista.
        </li>
        <li>Otro administrador del negocio lo tiene que aprobar (Meta lo pide). El token viejo sigue andando hasta que se cargue el nuevo.</li>
        {dx.paginas.length === 0 && <li>En «Activos asignados» de {USUARIO_DEL_SISTEMA}, asignale la página de Yari Taft con control total.</li>}
        <li>Copiá el token y corré <code>scripts/meta-token.sh</code> en la Mac: lo revisa y lo carga en Vercel. Si le falta algo o es de otra app, no lo carga y dice qué.</li>
        <li>Después de publicar, tocá «Activar los avisos de Meta» y «Traer los últimos 90 días».</li>
      </ol>
    </div>
  );
}
