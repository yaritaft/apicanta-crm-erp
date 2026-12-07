import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { accesosAlFirmar, armarBienvenida, esCodigoBienvenida, type AccesoParaBienvenida, type Contrato } from "@/lib/contratos";
import { accesosParaBienvenida, anotarVistaDeBienvenida, configBienvenida, perfilDelContrato, programasGuardados, sincronizar } from "@/lib/contratos-servidor";
import { hayTelegram, linkMagicoWisboo, telegram } from "@/lib/accesos-servidor";
import { linksAlDiaSiCorresponde } from "@/lib/telegram-identidades-servidor";
import { programaPorId } from "@/lib/programas";
import { conCodigoDelAlumno, guiaDeBienvenida } from "@/lib/bienvenida-alumno";
import { codigoDeAlumno } from "@/lib/reporte-servidor";
import { origenDeLaApp } from "@/lib/reporte-enlace";
import { bajaQueFrena } from "@/lib/ventas-de-baja-servidor";

/* ==================================================================
   GET /api/bienvenida/<código> — lo que ve el alumno apenas firma (PandaDoc lo manda a /bienvenida/<código>).
   Pública: lo único que la abre es el código, largo y al azar. Devuelve sólo su nombre de pila, el programa y sus
   links (Telegram de un solo uso, entrar a Wisboo, Zoom): nunca su mail, documento ni nada del contrato.
   Si la firma todavía no llegó por el aviso, se le pregunta a PandaDoc acá mismo (como mucho cada 5 segundos), y al
   firmar se dan los accesos: así el alumno no espera al aviso. La página vuelve a preguntar sola mientras tanto.
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ESPERA_ENTRE_CONSULTAS_MS = 5_000;
const sinCache = { "Cache-Control": "no-store" };
const UN_MINUTO = 60_000;
/* Cuándo se revisaron por última vez los links de Telegram de cada alumno (en esta instancia). */
const revisadosHace = new Map<string, number>();

export async function GET(peticion: Request, ctx: { params: Promise<{ token?: string }> }) {
  const { token } = await ctx.params;
  if (!esCodigoBienvenida(token)) return NextResponse.json({ error: "No encontramos esta página." }, { status: 404, headers: sinCache });
  const db = nubeServidor();
  if (!db) return NextResponse.json({ error: "No disponible." }, { status: 503, headers: sinCache });

  let c = (await db.from("contratos").select("*").eq("bienvenida", token).maybeSingle()).data as Contrato | null;
  if (!c) return NextResponse.json({ error: "No encontramos esta página." }, { status: 404, headers: sinCache });

  /* Recién firmó y el aviso todavía no llegó (o los accesos se están dando): se le pregunta a PandaDoc. */
  const viejo = !c.sincronizadoEn || Date.now() - new Date(c.sincronizadoEn).getTime() > ESPERA_ENTRE_CONSULTAS_MS;
  if ((c.estado !== "firmado" || !c.accesosEn) && c.documentoId && viejo && c.estado !== "anulado") {
    try { c = await sincronizar(db, c, "sincronizacion"); }
    catch (e) { console.error("[bienvenida] no se pudo consultar a PandaDoc", c.id, e instanceof Error ? e.message : String(e)); }
  }

  /* Que el alumno la abrió (Lili, 17/11): se ve en su ficha, en Contrato → Bienvenida. Nunca frena la página. */
  if (c.estado === "firmado") await anotarVistaDeBienvenida(db, c).catch((e) => console.error("[bienvenida] no se pudo anotar la vista", c.id, e instanceof Error ? e.message : String(e)));

  const { programas, config } = await programasGuardados(db);
  const accesosAutomaticos = accesosAlFirmar(config.estado, c.modo);
  const programa = programaPorId(programas, c.programa)?.nombre ?? c.plantillaNombre;
  /* Firmó, pero su venta se canceló o se reembolsó (Liliana, 27/11): no se le muestran links, guía ni soporte. */
  if (c.estado === "firmado" && !c.datos.reserva && (await bajaQueFrena(db, c, c.alumnoId ?? null))) {
    return NextResponse.json(armarBienvenida({ contrato: c, programa, accesos: [], linkWisboo: null, accesosAutomaticos, deBaja: true }), { headers: sinCache });
  }
  let accesos: AccesoParaBienvenida[] = [];
  let linkWisboo: string | null = null;
  if (c.estado === "firmado" && c.accesosEn && c.alumnoId) {
    /* Que los links de Telegram le sirvan (Lili, 07/12): el de un uso que ya usó si salió del grupo, el que venció a los 30 días, o con la
       entrada prohibida porque lo sacaron a mano, le decían «expiró». Como mucho una vez por minuto por alumno; nunca frena la página. */
    if (hayTelegram() && Date.now() - (revisadosHace.get(c.alumnoId) ?? 0) > UN_MINUTO) {
      revisadosHace.set(c.alumnoId, Date.now());
      await linksAlDiaSiCorresponde(db, telegram, c.alumnoId).catch((e) =>
        console.error("[bienvenida] no se pusieron al día los links de Telegram", c?.id, e instanceof Error ? e.message : String(e)));
    }
    const r = await db.from("accesos_alumno").select("plataforma, recurso, estado, recursoNombre, externo").eq("alumnoId", c.alumnoId);
    accesos = (r.data ?? []) as AccesoParaBienvenida[];
    /* El link para entrar a Wisboo se pide en el momento (vence): uno por visita. */
    const usuario = accesos.find((x) => x.plataforma === "wisboo" && x.estado === "dado" && typeof x.externo.usuarioId === "string");
    if (usuario) linkWisboo = (await linkMagicoWisboo(String(usuario.externo.usuarioId)))?.link ?? null;
  }
  /* Su roadmap (según el perfil que cargó el closer), su formulario semanal y el WhatsApp de soporte. */
  let guia = null;
  if (c.estado === "firmado") {
    const { delPrograma, nombres } = await accesosParaBienvenida(db, c.programa, c.alumnoId ?? null);
    guia = guiaDeBienvenida({ reserva: c.datos.reserva, programa: c.programa, perfil: await perfilDelContrato(db, c), config: await configBienvenida(db), delPrograma, nombres });
    if (guia?.modelo === "completo" && c.alumnoId) {
      const codigo = await codigoDeAlumno(db, c.alumnoId).catch(() => null);
      guia = conCodigoDelAlumno(guia, origenDeLaApp(peticion), codigo);
    }
  }
  return NextResponse.json(armarBienvenida({ contrato: c, programa, accesos, linkWisboo, accesosAutomaticos, guia }), { headers: sinCache });
}
