import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { baseDelPedido, exigirArea } from "@/lib/permisos-servidor";
import { conexionDrive, tokenDrive } from "@/lib/wiki-drive-servidor";
import { buscarDocumentos, clavePandadoc, pdfDocumento } from "@/lib/pandadoc-servidor";
import { alumnosQueCoinciden, esSuContrato, mejorContrato, palabras } from "@/lib/contrato-de-cliente";
import type { Contrato } from "@/lib/contratos";

/* ==================================================================
   Julieta y el contrato de un cliente (Juan, 10/12: Mariano preguntó en
   Slack dónde ver el contrato de un cliente y alguien de Servicio le contestó con
   el PDF; que Julieta pueda contestar igual).

   Como /api/martina/metricas: la clave de servicio (sólo la tiene el
   servicio de Julieta) + la sesión de quien preguntó (X-Sesion). Con ESA
   sesión se busca al cliente: si la persona no lo ve en el ERP (un closer
   ve sólo lo suyo), no hay contrato. Después el archivo se trae con los
   permisos del servidor, de donde esté:
     1. los contratos de la app (PandaDoc, el PDF firmado guardado);
     2. el Drive de la empresa (los contratos «firmados y subidos a Drive»);
     3. PandaDoc (los que se mandaron desde afuera de la app).

   GET ?buscar=<nombre o mail>[&alumno=<id>]
     → { encontrado: true, alumno, fuente, archivo, estado, pdf (base64) }
     → { encontrado: false, motivo, candidatos? }
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TOPE_BYTES = 3_000_000;
const sinCache = { "Cache-Control": "no-store" };

function servicioOk(req: Request): boolean {
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const vino = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!clave || !vino) return false;
  const a = Buffer.from(clave), b = Buffer.from(vino);
  return a.length === b.length && timingSafeEqual(a, b);
}

function comoLaPersona(req: Request): Request | null {
  const sesion = req.headers.get("x-sesion") ?? "";
  return sesion ? new Request(req.url, { headers: { authorization: `Bearer ${sesion}` } }) : null;
}

const no = (motivo: string, extra: Record<string, unknown> = {}) => NextResponse.json({ encontrado: false, motivo, ...extra }, { headers: sinCache });
const nombreDeArchivo = (t: string) => (/\.pdf$/i.test(t) ? t : `${t}.pdf`).replace(/[\\/:*?"<>|]+/g, " ").slice(0, 150);

interface AlumnoVisto { id: string; nombre: string; email: string | null; ventaId: string | null }

export async function GET(req: Request) {
  if (!servicioOk(req)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const persona = comoLaPersona(req);
  if (!persona) return NextResponse.json({ error: "Falta la sesión de la persona (X-Sesion)." }, { status: 401 });
  const noPuede = await exigirArea(persona, ["ventas", "alumnos"], 1, { cerrado: true });
  if (noPuede) return noPuede;
  const mia = baseDelPedido(persona);
  const db = nubeServidor();
  if (!mia || !db) return NextResponse.json({ error: "Sin base." }, { status: 503 });

  const q = new URL(req.url).searchParams;
  const buscado = (q.get("buscar") ?? "").trim().slice(0, 120);
  const idPedido = (q.get("alumno") ?? "").trim();
  if (!buscado && !idPedido) return NextResponse.json({ error: "Falta a quién buscar." }, { status: 400 });

  /* 1. El cliente, con la sesión de quien pregunta: lo que no ve, no existe. */
  let vistos: AlumnoVisto[] = [];
  if (idPedido) {
    const r = await mia.from("alumnos").select('id, nombre, email, "ventaId"').eq("id", idPedido).limit(1);
    vistos = (r.data ?? []) as AlumnoVisto[];
  } else {
    const clave = buscado.includes("@") ? buscado : palabras(buscado).sort((a, b) => b.length - a.length)[0] ?? buscado;
    const r = await mia.from("alumnos").select('id, nombre, email, "ventaId"')
      .or(buscado.includes("@") ? `email.ilike.${clave}` : `nombre.ilike.%${clave.replace(/[%,()]/g, "")}%`).limit(300);
    vistos = alumnosQueCoinciden((r.data ?? []) as AlumnoVisto[], buscado);
  }
  if (!vistos.length) return no("No encuentro a ese cliente entre los alumnos que esta persona ve en el ERP.");
  if (vistos.length > 1) return no("Hay más de un alumno con ese nombre.", { candidatos: vistos.slice(0, 8).map((a) => ({ id: a.id, nombre: a.nombre, email: a.email })) });
  const al = vistos[0];
  const base = { alumno: { id: al.id, nombre: al.nombre, email: al.email } };
  const listo = (fuente: string, archivo: string, estado: string, bytes: ArrayBuffer | Buffer) => {
    const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    if (b.length > TOPE_BYTES) return no(`El contrato está (${fuente}: «${archivo}») pero pesa demasiado para mandarlo por acá.`, base);
    return NextResponse.json({ encontrado: true, ...base, fuente, archivo: nombreDeArchivo(archivo), estado, pdf: b.toString("base64") }, { headers: sinCache });
  };
  const errores: string[] = [];

  /* 2. Los contratos de la app (el firmado primero). */
  const filtros = [`alumnoId.eq.${al.id}`, al.ventaId ? `ventaId.eq.${al.ventaId}` : ""].filter(Boolean).join(",");
  const cs = ((await db.from("contratos").select("*").or(filtros).order("creadoEn", { ascending: false })).data ?? []) as Contrato[];
  const vigentes = cs.filter((c) => c.estado !== "anulado" && (c.pdfPath || c.documentoId));
  const c = vigentes.find((x) => x.estado === "firmado") ?? null;
  if (c) {
    try {
      if (c.pdfPath) {
        const d = await db.storage.from("contratos").download(c.pdfPath);
        if (d.data) return listo("app", `Contrato ${c.plantillaNombre ?? ""} - ${al.nombre}`.replace(/\s+/g, " "), "firmado", await d.data.arrayBuffer());
      }
      if (c.documentoId) return listo("app", `Contrato ${c.plantillaNombre ?? ""} - ${al.nombre}`.replace(/\s+/g, " "), "firmado", await pdfDocumento(c.modo, c.documentoId, true));
    } catch (e) { errores.push(`app: ${e instanceof Error ? e.message : "no se pudo bajar"}`); }
  }

  /* 3. El Drive de la empresa: los contratos «firmados y subidos a Drive». */
  try {
    /* Todos los PDF que dicen «contrato» (unos 500) y el nombre se compara acá, sin tildes («Martínez» = «Martinez»). */
    {
      const r = await db.from("wiki_documentos").select('titulo, "driveId", "driveMime", "actualizadoEn"')
        .eq("driveMime", "application/pdf").ilike("titulo", "%contrato%").limit(3000);
      const archivos = ((r.data ?? []) as { titulo: string; driveId: string | null; actualizadoEn: string | null }[])
        .filter((a) => a.driveId).map((a) => ({ ...a, fecha: a.actualizadoEn }));
      const elegido = mejorContrato(archivos, al.nombre);
      if (elegido?.driveId) {
        const conexion = await conexionDrive(db);
        const acceso = conexion ? await tokenDrive(conexion.refreshToken, conexion.cliente) : null;
        if (typeof acceso === "string") {
          const f = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(elegido.driveId)}?alt=media&supportsAllDrives=true`, {
            headers: { Authorization: `Bearer ${acceso}` }, cache: "no-store", signal: AbortSignal.timeout(30_000),
          });
          if (f.ok) return listo("drive", elegido.titulo, "subido a Drive", await f.arrayBuffer());
          errores.push(`drive: Google respondió ${f.status}`);
        } else errores.push("drive: el Drive de la empresa no está conectado");
      }
    }
  } catch (e) { errores.push(`drive: ${e instanceof Error ? e.message : "error"}`); }

  /* 4. PandaDoc: los que se mandaron desde afuera de la app (completados primero). */
  try {
    const clave = clavePandadoc("produccion");
    if (clave) {
      const docs = (await buscarDocumentos(clave.modo, palabras(al.nombre).slice(0, 2).join(" ") || al.nombre))
        .map((d) => ({ ...d, titulo: d.name, fecha: d.date_modified ?? null }))
        .filter((d) => esSuContrato(d.titulo, al.nombre));
      const elegido = mejorContrato(docs.filter((d) => d.status === "document.completed"), al.nombre)
        ?? mejorContrato(docs.filter((d) => d.status !== "document.voided" && d.status !== "document.declined"), al.nombre);
      if (elegido) {
        const firmado = elegido.status === "document.completed";
        return listo("pandadoc", elegido.titulo, firmado ? "firmado" : elegido.status.replace("document.", ""), await pdfDocumento(clave.modo, elegido.id, firmado));
      }
    }
  } catch (e) { errores.push(`pandadoc: ${e instanceof Error ? e.message : "error"}`); }

  /* Lo que se sabe aunque no esté el archivo: el estado que anotó Servicio en la ficha. */
  const seg = (await db.from("seguimiento_alumnos").select('"contratoFirmado", "estadoContrato"').eq("alumnoId", al.id).maybeSingle()).data as { contratoFirmado?: string; estadoContrato?: string } | null;
  const enApp = cs.length ? ` En la app hay ${cs.length} contrato(s) sin PDF firmado (último: ${cs[0].estado}).` : "";
  return no(`No encontré el PDF del contrato de ${al.nombre} en la app, en el Drive de la empresa ni en PandaDoc.${enApp}`
    + (seg?.estadoContrato || seg?.contratoFirmado ? ` En su ficha dice: «${seg.estadoContrato || seg.contratoFirmado}».` : ""), { ...base, errores });
}
