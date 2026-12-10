/* ==================================================================
   Carga un token nuevo de Meta en Vercel (META_SYSTEM_TOKEN), sólo si
   sirve. Se corre con scripts/meta-token.sh, que lo toma del
   portapapeles: el token nunca se escribe en pantalla ni en un archivo.

   Antes de cargarlo, le pregunta a Meta qué es (debug_token con el mismo
   token) y lo frena si:
   - es de otra app (el de WhatsApp de Yari es de «Yari Taft Asistente»),
   - no es de un usuario del sistema (los de persona vencen),
   - le falta alguno de los permisos de lib/meta-permisos.ts.
   Así no vuelve a pasar lo del 10/12: un token cargado sin los permisos
   de los formularios, y nadie se entera hasta que Manuel lo ve.
   ================================================================== */
import { spawnSync } from "node:child_process";
import { APP_APICANTA, PERMISOS_REQUERIDOS, porQueNoSirve, USUARIO_DEL_SISTEMA, type DebugToken } from "../../src/lib/meta-permisos";
import { GRAPH } from "../../src/lib/meta";

const leer = async (): Promise<string> => {
  let s = "";
  for await (const c of process.stdin) s += c;
  return s.replace(/\s+/g, "");
};

const token = await leer();
if (!/^EAA/.test(token) || token.length < 100) {
  console.error("✗ En el portapapeles no hay un token de Meta (empiezan con EAA). Copialo de nuevo y volvé a correrlo.");
  process.exit(1);
}

const u = new URL(`${GRAPH}/debug_token`);
u.searchParams.set("input_token", token);
u.searchParams.set("access_token", token);
const j = (await (await fetch(u)).json().catch(() => ({}))) as { data?: DebugToken; error?: { message?: string } };
const d: DebugToken | null = j.data ?? (j.error ? { error: j.error } : null);
const motivo = porQueNoSirve(d, APP_APICANTA);
if (motivo) {
  console.error(`✗ No lo cargué: ${motivo}`);
  process.exit(1);
}

const p = new URL(`${GRAPH}/me/accounts`);
p.searchParams.set("fields", "name");
p.searchParams.set("access_token", token);
const paginas = ((await (await fetch(p)).json().catch(() => ({}))) as { data?: { name: string }[] }).data ?? [];
if (paginas.length === 0) {
  console.error(`✗ No lo cargué: ${USUARIO_DEL_SISTEMA} no tiene ninguna página asignada. En el Business Manager → Usuarios del sistema → ${USUARIO_DEL_SISTEMA} → Asignar activos → la página de Yari Taft, con control total. Después corré esto de nuevo (el mismo token sirve).`);
  process.exit(1);
}

console.log(`✓ Token de ${USUARIO_DEL_SISTEMA}, app Apicanta, no vence, con los ${PERMISOS_REQUERIDOS.length} permisos y la página ${paginas.map((x) => x.name).join(", ")}.`);

/* A Vercel por la entrada estándar: nunca como argumento (quedaría en el historial y en la lista de procesos). */
const r = spawnSync("vercel", ["env", "update", "META_SYSTEM_TOKEN", "production", "--yes", "--scope", "apicanta"], {
  input: token, stdio: ["pipe", "inherit", "inherit"],
});
if (r.status !== 0) {
  console.error("✗ Vercel no lo aceptó (mirá el mensaje de arriba). Si dice que no estás logueado: vercel login.");
  process.exit(1);
}
console.log("✓ Cargado en Vercel. Falta publicar de nuevo para que la app lo use: avisale a Claude.");
