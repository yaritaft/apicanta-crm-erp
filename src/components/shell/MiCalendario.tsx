"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarCheck2, CalendarPlus, Clock } from "lucide-react";
import { Button, IconButton } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { cabeceras } from "@/components/webinars/useYoutube";
import "./foto-perfil.css";

/* ==================================================================
   «Conectar mi calendario» (Juan, 10/12: «que cada uno conecte su
   calendario»). Cada persona da permiso de sólo lectura a su calendario
   de Google; Julieta lo usa para saber con quién se reúne cada uno y
   cuándo. Vive abajo de todo en el menú, al lado de la foto: el ícono
   cambia cuando ya está conectado.

   Obligatorio para todos (Juan, 10/12): quien entra sin el calendario
   conectado ve un cartel que no se cierra (ni tocando afuera ni con Esc):
   o lo conecta, o toca «Recordámelo en 3 horas». Va antes que el de la
   foto. Tiene que ser la cuenta de @apicanta.com (el servidor rechaza
   cualquier otra).
   ================================================================== */

const DOMINIO = "apicanta.com";
const RECORDAR_HORAS = 3;
const claveRecordar = (email: string) => `apicanta:calendario:recordar:${email.toLowerCase()}`;
function aplazadoHasta(email: string): number {
  try { return Number(localStorage.getItem(claveRecordar(email)) ?? 0) || 0; } catch { return 0; }
}

interface Estado { configurado: boolean; conectado: boolean; puedeAgendar?: boolean; cuenta?: string | null; ultimaPasada?: string | null; ultimoError?: string | null }

const RESULTADOS: Record<string, [string, "ok" | "err" | "info"]> = {
  conectado: ["Listo: tu calendario quedó conectado. En unos minutos Julieta ya lo ve.", "ok"],
  cancelado: ["No se conectó: cancelaste el permiso en Google.", "info"],
  "sin-calendario": ["No se conectó: hace falta tildar el permiso del calendario en Google.", "err"],
  "otra-cuenta": [`No se conectó: tiene que ser tu cuenta de @${DOMINIO}. Probá de nuevo eligiendo esa.`, "err"],
};

async function pedir<T>(init: RequestInit = {}): Promise<T> {
  const r = await fetch("/api/mi-calendario", { ...init, cache: "no-store", headers: { "Content-Type": "application/json", ...(await cabeceras()) } }).catch(() => null);
  if (!r) throw new Error("No hay conexión con la app.");
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !j) throw new Error(j?.error ?? `La app respondió ${r.status}.`);
  return j;
}

const cuando = (iso?: string | null) => iso
  ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : null;

/** `email`: el de la sesión (para el «recordámelo» de cada persona). `onPendiente`: si el cartel obligatorio está a la vista
    (el de la foto espera a que se cierre éste). */
export function MiCalendario({ email, onPendiente }: { email: string; onPendiente?: (pendiente: boolean) => void }) {
  const toast = useToast();
  const router = useRouter();
  const ruta = usePathname();
  const params = useSearchParams();
  const [abierto, setAbierto] = useState(false);
  const [estado, setEstado] = useState<Estado | null>(null);
  const [trabajando, setTrabajando] = useState<"conectar" | "desconectar" | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* Una sola vez por vuelta de Google (en desarrollo React corre los efectos dos veces). */
  const avisado = useRef<string | null>(null);

  /* «Recordámelo»: se lee ya montado (localStorage no existe en el servidor). null = todavía no se leyó. */
  const [hasta, setHasta] = useState<number | null>(null);
  useEffect(() => { setHasta(aplazadoHasta(email)); }, [email]);
  /* Cuando vence el «recordámelo» con la app abierta, el cartel vuelve solo. */
  useEffect(() => {
    if (!hasta || hasta <= Date.now()) return;
    const t = window.setTimeout(() => setHasta(aplazadoHasta(email)), Math.min(hasta - Date.now() + 500, 2_147_000_000));
    return () => window.clearTimeout(t);
  }, [hasta, email]);
  const cargar = useCallback(() => { pedir<Estado>().then(setEstado).catch(() => setEstado(null)); }, []);
  useEffect(() => { cargar(); }, [cargar]);

  /* Al volver de Google (?calendario=…): se avisa y se limpia el link. */
  useEffect(() => {
    const r = params.get("calendario");
    if (!r || avisado.current === r) return;
    avisado.current = r;
    const [texto, tono] = RESULTADOS[r] ?? ["No se pudo conectar tu calendario. Probá de nuevo.", "err"];
    toast(texto, tono);
    const resto = new URLSearchParams(params.toString());
    resto.delete("calendario");
    router.replace(resto.size ? `${ruta}?${resto}` : ruta);
    cargar();
  }, [params, ruta, router, toast, cargar]);

  const conectar = async () => {
    setTrabajando("conectar"); setError(null);
    try {
      const { url } = await pedir<{ url: string }>({ method: "POST", body: JSON.stringify({ volver: ruta }) });
      window.location.assign(url);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo."); setTrabajando(null); }
  };
  const desconectar = async () => {
    setTrabajando("desconectar"); setError(null);
    try {
      await pedir<{ ok: true }>({ method: "DELETE" });
      toast("Tu calendario quedó desconectado y se borró lo que se había traído.", "ok");
      cargar(); setAbierto(false);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo."); }
    setTrabajando(null);
  };

  const recordar = () => {
    const h = Date.now() + RECORDAR_HORAS * 3_600_000;
    try { localStorage.setItem(claveRecordar(email), String(h)); } catch { /* modo privado */ }
    setHasta(h);
    toast(`Listo, te lo vuelvo a pedir en ${RECORDAR_HORAS} horas. Cuando quieras, está abajo a la izquierda.`, "info");
  };

  /* Obligatorio: sin conectar (o con el permiso vencido) y sin un «recordámelo» vigente. */
  const vencido = Boolean(estado?.ultimoError && /volver a conectar/i.test(estado.ultimoError));
  /* Conectado antes del 10/12 a la tarde: sólo para leer. Para que Julieta pueda agendar, Google pide reconectarlo. */
  const sinAgendar = Boolean(estado?.conectado) && estado?.puedeAgendar === false;
  const obligatorio = Boolean(estado?.configurado) && (!estado?.conectado || vencido || sinAgendar) && hasta !== null && hasta <= Date.now();
  useEffect(() => { onPendiente?.(obligatorio); }, [obligatorio, onPendiente]);

  if (estado && !estado.configurado) return null;
  const conectado = Boolean(estado?.conectado);
  const etiqueta = conectado ? "Tu calendario está conectado" : "Conectar tu calendario";

  const cartel = obligatorio && typeof document !== "undefined" ? createPortal(
    <div className="fp-fondo" role="dialog" aria-modal="true" aria-labelledby="cal-tit" data-flotante-abierto>
      <div className="fp-caja">
        <span className="fp-foto" aria-hidden style={{ cursor: "default" }}><span className="fp-foto__vacia"><CalendarPlus size={34} /></span></span>
        <h2 id="cal-tit" className="fp-tit">{vencido || sinAgendar ? "Volvé a conectar tu calendario" : "Conectá tu calendario"}</h2>
        <p className="fp-texto">
          {vencido ? "Google dejó de darnos permiso para leerlo. " : sinAgendar ? "Ahora Julieta también te puede agendar reuniones, y para eso Google pide que lo conectes de nuevo. " : ""}Con tu cuenta de <strong>@{DOMINIO}</strong>. Así Julieta sabe con quién te reunís y cuándo,
          para avisarte antes de una reunión y no pedirte cosas a contramano.
        </p>
        {error && <p className="fp-error" role="alert">{error}</p>}
        <div className="fp-acc">
          <Button variante="primary" icono={<CalendarPlus size={16} />} onClick={() => { void conectar(); }} cargando={trabajando === "conectar"} disabled={Boolean(trabajando)}>
            Conectar mi calendario
          </Button>
          <Button variante="ghost" icono={<Clock size={16} />} onClick={recordar} disabled={Boolean(trabajando)}>Recordámelo en {RECORDAR_HORAS} horas</Button>
        </div>
        <p className="fp-ayuda">Julieta crea o mueve un evento sólo cuando vos o la dirección se lo piden. Lo ven vos, Yari, Manu y Juan.</p>
      </div>
    </div>,
    document.body,
  ) : null;

  return (
    <>
      {cartel}
      <IconButton etiqueta={etiqueta} onClick={() => setAbierto(true)}>
        {conectado ? <CalendarCheck2 size={18} /> : <CalendarPlus size={18} />}
      </IconButton>
      <Modal
        abierto={abierto}
        onCerrar={() => { if (!trabajando) setAbierto(false); }}
        titulo={conectado ? "Tu calendario" : "Conectar tu calendario"}
        sub="Julieta crea o mueve un evento sólo cuando vos o la dirección se lo piden."
        pie={conectado ? (
          <>
            <Button variante="ghost" onClick={() => setAbierto(false)} disabled={Boolean(trabajando)}>Cerrar</Button>
            <Button variante="danger" onClick={() => { void desconectar(); }} disabled={Boolean(trabajando)} cargando={trabajando === "desconectar"}>Desconectar</Button>
            {sinAgendar && <Button variante="primary" icono={<CalendarPlus size={16} />} onClick={() => { void conectar(); }} disabled={Boolean(trabajando)} cargando={trabajando === "conectar"}>Volver a conectar</Button>}
          </>
        ) : (
          <>
            <Button variante="ghost" onClick={() => setAbierto(false)} disabled={Boolean(trabajando)}>Ahora no</Button>
            <Button variante="primary" icono={<CalendarPlus size={16} />} onClick={() => { void conectar(); }} disabled={Boolean(trabajando)} cargando={trabajando === "conectar"}>Conectar con Google</Button>
          </>
        )}
      >
        <div className="stack-3">
          {conectado ? (
            <>
              <p>Conectado con <strong>{estado?.cuenta ?? "tu cuenta de Google"}</strong>.</p>
              {sinAgendar && <p className="t-sm" style={{ color: "var(--warning)", margin: 0 }}>Está conectado sólo para leer: volvé a conectarlo para que Julieta te pueda agendar reuniones.</p>}
              {estado?.ultimoError
                ? <p className="t-sm" style={{ color: "var(--danger)", margin: 0 }} role="alert">{estado.ultimoError}</p>
                : <p className="t-sm t-subtle">{cuando(estado?.ultimaPasada) ? `Última lectura: ${cuando(estado?.ultimaPasada)}. Se actualiza solo cada 15 minutos.` : "La primera lectura tarda unos minutos."}</p>}
            </>
          ) : (
            <>
              <p>Así Julieta sabe con quién te reunís y cuándo, para avisarte antes de una reunión y no pedirte cosas a contramano.</p>
              <p className="t-sm t-subtle">Con tu cuenta de @{DOMINIO}. Lo ven vos, Yari, Manu y Juan. Lo podés desconectar cuando quieras y se borra lo que se trajo.</p>
            </>
          )}
          {error && <p className="t-sm" style={{ color: "var(--danger)", margin: 0 }} role="alert">{error}</p>}
        </div>
      </Modal>
    </>
  );
}
