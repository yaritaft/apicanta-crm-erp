import { NextResponse } from "next/server";
import { exigirArea } from "@/lib/permisos-servidor";
import { hayServidor, nubeServidor } from "@/lib/servidor";
import { crearEstado } from "@/lib/youtube-analytics";
import { clienteParaConectar, esSoloLectura, permisosPara, PERMISOS_RESPALDO, puedeAgendar, urlDePermiso, permiteEditar } from "@/lib/google-empresa";
import { conexionDrive, driveConfigurado, PERMISO_DRIVE } from "@/lib/wiki-drive-servidor";
import type { CarpetaWiki } from "@/lib/wiki";

/* Documentación → Drive: cómo está la conexión, conectarlo y desconectarlo.
   Lo usa quien edita la wiki (un dueño o quien edita Ajustes). Nunca devuelve el token. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ configurado: driveConfigurado(), clienteEmpresa: clienteParaConectar()?.cual === "empresa", conectado: false, cuenta: null, conectadoPor: null, conectadoEn: null, carpetas: [], ultimaPasada: null });
  const [c, carpetas, respaldo, copias] = await Promise.all([
    conexionDrive(db),
    db.from("wiki_carpetas").select('id, nombre, "seccionId", activa, "ultimaPasada", "ultimoError", documentos').order("creadoEn"),
    db.from("drive_conexion").select('cuenta, "conectadoEn", permisos').eq("id", "respaldo").maybeSingle(),
    db.from("respaldos").select('tipo, "terminoEn", ok, resumen').order("terminoEn", { ascending: false }).limit(10),
  ]);
  const r = respaldo.data as { cuenta: string | null; conectadoEn: string | null; permisos: string | null } | null;
  const ultimas = (copias.data ?? []) as { tipo: "base" | "drive"; terminoEn: string; ok: boolean; resumen: string }[];
  const lista = (carpetas.data ?? []) as CarpetaWiki[];
  const ultimaPasada = lista.map((x) => x.ultimaPasada).filter(Boolean).sort().at(-1) ?? null;
  return NextResponse.json({
    configurado: driveConfigurado(),
    /* Con el cliente propio de la empresa (Drive, Docs, Sheets, Calendar, Gmail…) o con el de YouTube (sólo el Drive). */
    clienteEmpresa: clienteParaConectar()?.cual === "empresa",
    conectadoCon: c?.cliente === "empresa" ? "empresa" : c ? "youtube" : null,
    /* Si el permiso guardado deja editar (para los cambios que propone Julieta). */
    puedeEditar: c?.cliente === "empresa" && permiteEditar(c.permisos),
    /* Si Julieta puede crear eventos en ese calendario (los de antes del 10/12 son sólo para leerlo). */
    puedeAgendar: c?.cliente === "empresa" && puedeAgendar(c.permisos),
    conectado: Boolean(c),
    cuenta: c?.cuenta ?? null,
    conectadoPor: c?.conectadoPor ?? null,
    conectadoEn: c?.conectadoEn ?? null,
    carpetas: lista,
    ultimaPasada,
    /* La copia semanal (servicios/respaldo): su permiso de sólo lectura y lo último de cada copia. */
    respaldo: {
      conectado: Boolean(r),
      soloLectura: r ? esSoloLectura(r.permisos) : null,
      cuenta: r?.cuenta ?? null,
      conectadoEn: r?.conectadoEn ?? null,
      base: ultimas.find((x) => x.tipo === "base") ?? null,
      drive: ultimas.find((x) => x.tipo === "drive") ?? null,
    },
  });
}

/* Arranca la conexión: devuelve la URL de Google. Es un POST con la sesión (y no un link directo) para que sólo
   quien edita la wiki pueda iniciarla: el state sale firmado de acá. */
export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true, cerrado: true });
  if (noPuede) return noPuede;
  const cliente = clienteParaConectar();
  if (!cliente) return NextResponse.json({ error: "Falta configurar el cliente de Google (GOOGLE_EMPRESA_CLIENT_ID y GOOGLE_EMPRESA_CLIENT_SECRET) en el proyecto." }, { status: 503 });
  if (!hayServidor) return NextResponse.json({ error: "Falta SUPABASE_SERVICE_ROLE_KEY: no hay dónde guardar el permiso." }, { status: 503 });
  const leido: unknown = await peticion.json().catch(() => null);
  const cuerpo = (leido && typeof leido === "object" ? leido : {}) as { volver?: string; quien?: string; para?: string };
  const volver = typeof cuerpo.volver === "string" && cuerpo.volver.startsWith("/") && !cuerpo.volver.startsWith("//") ? cuerpo.volver : "/documentacion";
  const origen = new URL(peticion.url).origin;
  if (cuerpo.para === "respaldo") {
    if (cliente.cual !== "empresa") return NextResponse.json({ error: "La copia necesita el cliente de Google de la empresa." }, { status: 503 });
    return NextResponse.json({ url: urlDePermiso(cliente, origen, PERMISOS_RESPALDO.join(" "), crearEstado(volver, cuerpo.quien?.slice(0, 120), "respaldo"), false) });
  }
  const db = nubeServidor();
  const antes = db ? await conexionDrive(db) : null;
  const url = urlDePermiso(cliente, origen, permisosPara(cliente, PERMISO_DRIVE), crearEstado(volver, cuerpo.quien?.slice(0, 120), "drive"), true, antes?.cliente === "empresa" ? antes.cuenta : null);
  return NextResponse.json({ url });
}

/* Desconectar: se borra el permiso. Los documentos que ya están en la wiki se quedan (y el visor los sigue mostrando). */
export async function DELETE(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ajustes"], 2, { sinSoloLoSuyo: true, cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No hay base configurada." }, { status: 503 });
  const r = await db.from("drive_conexion").delete().eq("id", "drive");
  if (r.error) return NextResponse.json({ error: "No pude desconectar el Drive." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
