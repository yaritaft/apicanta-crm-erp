import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { leerEstado } from "@/lib/youtube-analytics";
import { canjearConCliente, clienteDe, esSoloLectura } from "@/lib/google-empresa";
import { cuentaDeDrive } from "@/lib/wiki-drive-servidor";

/* Vuelta de Google con el permiso de la cuenta de la empresa (cliente propio, lib/google-empresa.ts).
   Se canjea por un refresh token y se guarda en drive_conexion (sólo la lee el servidor). El state
   sale firmado de /api/wiki/drive, que sólo le contesta a quien edita la wiki. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origen = url.origin;
  const estado = leerEstado(url.searchParams.get("state"));
  const volver = (resultado: string) => {
    const destino = new URL(estado?.volver ?? "/documentacion", origen);
    destino.searchParams.set("drive", resultado);
    return NextResponse.redirect(destino.toString());
  };

  const cliente = clienteDe("empresa");
  if (!cliente || cliente.cual !== "empresa") return volver("sin-configurar");
  if (!estado || (estado.para !== "drive" && estado.para !== "respaldo")) return volver("state-invalido");
  if (url.searchParams.get("error")) return volver("cancelado");
  const code = url.searchParams.get("code");
  if (!code) return volver("sin-codigo");

  const t = await canjearConCliente(cliente, code, origen);
  if (t.error || !t.acceso) return volver("error-token");
  /* Sin refresh token no sirve: el acceso dura una hora. */
  if (!t.refresh) return volver("sin-permiso-largo");

  const db = nubeServidor();
  if (!db) return volver("sin-base");
  const cuenta = await cuentaDeDrive(t.acceso);
  /* La copia semanal: sólo se guarda si Google dio nada más que lectura (si vino con edición, no sirve). */
  if (estado.para === "respaldo") {
    if (!esSoloLectura(t.permisos)) return volver("respaldo-con-edicion");
    const g = await db.from("drive_conexion").upsert({
      id: "respaldo", refreshToken: t.refresh, cuenta, cliente: "empresa", permisos: t.permisos ?? null,
      conectadoPor: estado.quien ?? null, conectadoEn: new Date().toISOString(),
    });
    return volver(g.error ? "error-base" : "respaldo-conectado");
  }
  const r = await db.from("drive_conexion").upsert({
    id: "drive", refreshToken: t.refresh, cuenta, cliente: "empresa", permisos: t.permisos ?? null,
    conectadoPor: estado.quien ?? null, conectadoEn: new Date().toISOString(),
  });
  return volver(r.error ? "error-base" : "conectado");
}
