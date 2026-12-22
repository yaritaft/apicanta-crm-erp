import { NextResponse } from "next/server";
import { nubeServidor } from "@/lib/servidor";
import { baseDelPedido, correoDelPedido, esDuenoDelPedido, exigirArea } from "@/lib/permisos-servidor";
import { datosLimpios, problemaDeDatos, soloDuenos, variablesQueFaltan, type DatosContrato, type ModoContrato } from "@/lib/contratos";
import {
  anular, contratoPorId, corregir, crearContrato, darAccesosAhora, dejarSinEfecto, estadoDelMailDeBienvenida, mailEnviadoDeBienvenida, mandarBorrador, mandarRoadmap, nuevoEnlace, ponerPerfil, programasGuardados, reenviar, reenviarBienvenida, sincronizar,
  type MailDeBienvenida, type ResultadoBienvenida, type ResultadoRoadmap,
} from "@/lib/contratos-servidor";
import { cambiaLaPlantilla, plantillaDelContrato, programaPorId, type Programa } from "@/lib/programas";
import { frenoDelContrato } from "@/lib/contrato-de-la-venta";
import type { SupabaseClient } from "@supabase/supabase-js";
import { detallePlantilla, ErrorPandadoc } from "@/lib/pandadoc-servidor";
import { frenoPorMeses, mesesDelPrograma, mesesGuardados } from "@/lib/meses-de-la-venta";

/* ==================================================================
   POST { accion, … }: lo que se le hace a un contrato de PandaDoc.
   - "crear": { ventaId?, sesionId?, leadId?, alumnoId?, programa, datos, mandar?, prueba? } lo arma con la
     plantilla del programa y (salvo mandar:false) lo manda a firmar.
   - "sin-efecto" { id, motivo }: uno firmado que no va más (PandaDoc no deja anularlo: queda sin efecto en la app).
   - "mandar" | "reenviar" | "anular" { motivo } | "corregir" { datos } | "enlace" | "sincronizar" | "accesos": { id }; "perfil" { id, perfil } completa el perfil (roadmap) en cualquier estado.
     «accesos» da los del programa a un firmado que se quedó sin ellos (firmó antes de que se cargara la venta).
   Lo hace quien edita Ventas o Alumnos, y sólo sobre lo que ve: la venta, la persona o el contrato se leen
   antes con SU sesión (el closer, sólo lo suyo). Recién ahí se usa la clave de servicio.
   Los contratos se prenden en Ajustes: apagados no sale ninguno; en «prueba», sólo los dueños y con la
   clave sandbox; en «sólo dueños», los dueños con la de producción; encendidos, todo el equipo con la de
   producción (un dueño puede pedir uno de prueba).
   ================================================================== */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const dormir = (ms: number) => new Promise((listo) => setTimeout(listo, ms));

function mal(mensaje: string, status = 400) {
  return NextResponse.json({ error: mensaje }, { status, headers: { "Cache-Control": "no-store" } });
}

/** ¿Quien pide ve esa fila? Con reintentos: la venta recién cargada puede tardar en llegar a la base. */
async function laVe(mia: NonNullable<ReturnType<typeof baseDelPedido>>, tabla: string, id: string, intentos = 1): Promise<boolean> {
  for (let i = 0; i < intentos; i++) {
    const r = await mia.from(tabla).select("id").eq("id", id).maybeSingle();
    if (r.data) return true;
    if (i < intentos - 1) await dormir(1000);
  }
  return false;
}

/** Por qué ese contrato no puede salir para esa venta (lib/contrato-de-la-venta.ts). Al completar una reserva las cuotas nuevas pueden tardar un
    momento en llegar a la base: antes de decir «es sólo la reserva» se vuelve a mirar. */
async function frenoDeLaVenta(db: SupabaseClient, ventaId: string, p: { programas: Programa[]; programa: Programa; reserva: boolean }): Promise<string | null> {
  for (let intento = 0; ; intento++) {
    const v = await db.from("ventas").select('"productoId"').eq("id", ventaId).maybeSingle();
    const q = await db.from("cuotas").select('monto, "esReserva", estado').eq("ventaId", ventaId);
    if (v.error || q.error) return "No pudimos leer la venta para comprobar qué contrato le corresponde. Probá de nuevo en un momento.";
    const productoId = (v.data as { productoId?: string } | null)?.productoId ?? null;
    const prod = productoId ? await db.from("productos").select('"precioLista"').eq("id", productoId).maybeSingle() : null;
    const freno = frenoDelContrato({
      programas: p.programas, programa: p.programa, productoId, reserva: p.reserva,
      cuotas: (q.data ?? []) as { monto: number; esReserva: boolean; estado: "pendiente" }[],
      precioLista: Number((prod?.data as { precioLista?: number } | null)?.precioLista) || null,
    });
    if (!freno || freno.motivo === "programa" || intento >= 3) return freno?.texto ?? null;
    await dormir(1000);
  }
}

/** Los meses que lleva el contrato y si puede salir con ellos. Con venta, los de la venta; sin venta, los que se pidieron o los del programa.
    El de la reserva no lleva duración. Si no son los del programa, la plantilla tiene que tener [Venta.Meses] (si no, diría otra duración). */
async function mesesDelPedido(
  db: SupabaseClient, ventaId: string | null, programa: Programa, datos: DatosContrato, modo: ModoContrato,
): Promise<{ meses: number | null; error?: string }> {
  if (datos.reserva) return { meses: null };
  const delPrograma = mesesDelPrograma(programa);
  if (delPrograma === null) return { meses: null };
  let meses = datos.meses ?? delPrograma;
  if (ventaId) {
    const v = await db.from("ventas").select("extra").eq("id", ventaId).maybeSingle();
    if (v.error) return { meses: null, error: "No pudimos leer la venta para ver por cuántos meses es. Probá de nuevo en un momento." };
    const venta = (v.data ?? {}) as { extra?: Record<string, unknown> | null };
    meses = mesesGuardados(venta.extra) ?? delPrograma;
  }
  if (meses === delPrograma) return { meses };
  const plantilla = plantillaDelContrato(programa, false, datos.sesiones);
  const tieneVariable = await detallePlantilla(modo, plantilla.id)
    .then((d) => { const falta = variablesQueFaltan(d, ["Venta.Meses"]); return Array.isArray((d as { tokens?: unknown }).tokens) || Array.isArray((d as { fields?: unknown }).fields) ? falta.length === 0 : null; })
    .catch(() => null);
  const error = frenoPorMeses({ meses, delPrograma, programa: programa.nombre, plantilla: plantilla.nombre || programa.nombre, tieneVariable });
  return error ? { meses, error } : { meses };
}

export async function POST(peticion: Request) {
  const noPuede = await exigirArea(peticion, ["ventas", "alumnos"], 2, { cerrado: true });
  if (noPuede) return noPuede;
  const db = nubeServidor();
  const mia = baseDelPedido(peticion);
  if (!db || !mia) return mal("Sin base configurada.", 503);
  const b = (await peticion.json().catch(() => ({}))) as Record<string, unknown>;
  const accion = typeof b.accion === "string" ? b.accion : "";
  const quien = correoDelPedido(peticion);

  try {
    if (accion === "crear") {
      const { programas, config } = await programasGuardados(db);
      const dueno = await esDuenoDelPedido(peticion);
      if (config.estado === "apagado") return mal("Los contratos desde la app todavía están apagados (Ajustes → Integraciones).", 403);
      if (soloDuenos(config.estado) && !dueno) return mal("Por ahora los contratos los mandan sólo los dueños (Ajustes → Integraciones).", 403);
      const modo: ModoContrato = config.estado === "prueba" || (dueno && b.prueba === true) ? "prueba" : "produccion";

      const ventaId = typeof b.ventaId === "string" && b.ventaId ? b.ventaId : null;
      const leadId = typeof b.leadId === "string" && b.leadId ? b.leadId : null;
      const alumnoId = typeof b.alumnoId === "string" && b.alumnoId ? b.alumnoId : null;
      const sesionId = typeof b.sesionId === "string" && b.sesionId ? b.sesionId : null;
      if (!ventaId && !leadId && !alumnoId) return mal("Falta de qué venta o de qué persona es el contrato.");
      if (ventaId && !(await laVe(mia, "ventas", ventaId, 6))) return mal("No encuentro esa venta (o tu cuenta no la ve). Si recién la cargaste, probá de nuevo en un momento.", 404);
      if (!ventaId && leadId && !(await laVe(mia, "leads", leadId))) return mal("No encuentro a esa persona (o tu cuenta no la ve).", 404);
      if (!ventaId && !leadId && alumnoId && !(await laVe(mia, "alumnos", alumnoId))) return mal("No encuentro ese servicio (o tu cuenta no lo ve).", 404);

      const programa = programaPorId(programas, typeof b.programa === "string" ? b.programa : null);
      if (!programa) return mal("Elegí el programa del contrato.");
      const datos = datosLimpios(b.datos as Partial<DatosContrato>);
      const problema = problemaDeDatos(datos, modo, undefined, programa);
      if (problema) return mal(problema);
      const freno = ventaId ? await frenoDeLaVenta(db, ventaId, { programas, programa, reserva: Boolean(datos.reserva) }) : null;
      if (freno) return mal(freno, 409);
      /* Los meses del contrato son los de la venta (lib/meses-de-la-venta.ts), no los que mande la pantalla. */
      const meses = await mesesDelPedido(db, ventaId, programa, datos, modo);
      if (meses.error) return mal(meses.error, 409);
      if (meses.meses !== null) datos.meses = meses.meses; else delete datos.meses;

      const contrato = await crearContrato(db, {
        ventaId, sesionId, leadId, alumnoId, programa, datos, modo, quien, mandar: b.mandar !== false, config,
        origen: new URL(peticion.url).origin,
      });
      return NextResponse.json({ contrato }, { status: contrato.estado === "error" ? 502 : 200 });
    }

    const id = typeof b.id === "string" ? b.id : "";
    if (!id) return mal("Falta qué contrato.");
    /* Con la sesión de quien pide: si no lo ve (el closer, uno ajeno), no lo toca. */
    if (!(await laVe(mia, "contratos", id))) return mal("No encuentro ese contrato (o tu cuenta no lo ve).", 404);
    const c = await contratoPorId(db, id);
    if (!c) return mal("No encuentro ese contrato.", 404);
    const { config, programas } = await programasGuardados(db);
    /* «perfil» y «roadmap»: si le salió (o no) el mail con su roadmap (lib/contratos-servidor.ts, mandarRoadmap). */
    let roadmap: ResultadoRoadmap | null = null;
    /* «bienvenida»: si salió el reenvío del mail de bienvenida. «estado-mail»: cómo salió según el servicio de mails (Lili, 17/11). */
    let bienvenida: ResultadoBienvenida | null = null;
    let estadoMail: string | null | undefined;
    let mailEnviado: MailDeBienvenida | null | undefined;

    if (accion === "mandar") await mandarBorrador(db, c, quien, config);
    else if (accion === "reenviar") await reenviar(db, c, quien);
    else if (accion === "anular") await anular(db, c, typeof b.motivo === "string" ? b.motivo.trim() : "", quien);
    else if (accion === "sin-efecto") {
      /* Uno firmado que no va más (Manuel, 01/12): lo hace quien puede dar de baja una venta, no el closer. */
      const noBaja = await exigirArea(peticion, ["ventas"], 2, { cerrado: true, sinSoloLoSuyo: true });
      if (noBaja) return noBaja;
      const motivo = typeof b.motivo === "string" ? b.motivo.trim() : "";
      if (motivo.length < 3) return mal("Escribí por qué queda sin efecto.");
      await dejarSinEfecto(db, c, motivo.slice(0, 200), quien);
    } else if (accion === "corregir") {
      /* Corregir no cambia la plantilla: si era el de la reserva, sigue siéndolo (lo dice el contrato, no la pantalla). */
      /* Tampoco cambia los meses: son los de la venta con que salió. */
      const { reserva: _r, meses: _m, ...limpios } = datosLimpios(b.datos as Partial<DatosContrato>);
      const datos: DatosContrato = { ...limpios, ...(c.datos.reserva ? { reserva: true } : {}), ...(c.datos.meses ? { meses: c.datos.meses } : {}) };
      const problema = problemaDeDatos(datos, c.modo, undefined, programaPorId(programas, c.programa) ?? { id: c.programa });
      if (problema) return mal(problema);
      if (cambiaLaPlantilla(programaPorId(programas, c.programa), datos.reserva, c.datos.sesiones, datos.sesiones)) {
        return mal("Para cambiar si incluye sesiones 1 a 1, anulá este contrato y mandá otro: sale con otra plantilla.");
      }
      await corregir(db, c, datos, quien, config, new URL(peticion.url).origin);
    } else if (accion === "enlace") {
      const enlace = await nuevoEnlace(db, c);
      if (!enlace) return mal("PandaDoc no dio el link: el contrato tiene que estar enviado.", 409);
    } else if (accion === "sincronizar") await sincronizar(db, c, "sincronizacion");
    else if (accion === "accesos") await darAccesosAhora(db, c, quien || "Apicanta");
    else if (accion === "perfil") roadmap = await ponerPerfil(db, c, typeof b.perfil === "string" ? b.perfil : "", quien || "Apicanta");
    else if (accion === "roadmap") roadmap = await mandarRoadmap(db, c, quien || "Apicanta");
    else if (accion === "bienvenida") bienvenida = await reenviarBienvenida(db, c, quien || "Apicanta");
    else if (accion === "estado-mail") estadoMail = await estadoDelMailDeBienvenida(c);
    else if (accion === "ver-mail") mailEnviado = await mailEnviadoDeBienvenida(db, c, typeof b.envioId === "string" ? b.envioId : null);
    else return mal("No sé hacer eso.");

    return NextResponse.json({ contrato: await contratoPorId(db, id), ...(roadmap ? { roadmap } : {}), ...(bienvenida ? { bienvenida } : {}), ...(estadoMail !== undefined ? { estadoMail } : {}), ...(mailEnviado !== undefined ? { mailEnviado } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const status = e instanceof ErrorPandadoc ? (e.status >= 500 ? 502 : 409) : 500;
    if (e instanceof ErrorPandadoc) console.error("[contratos]", accion, e.status, e.detalle);
    return mal(e instanceof Error ? e.message : "No se pudo.", status);
  }
}
