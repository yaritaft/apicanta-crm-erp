/* Las charlas de Julieta por la suscripción de Claude, con las herramientas conectadas DE VERDAD (11/12).

   Antes (motor-charla.mjs, 10/12) a `claude -p` se le describían las herramientas en un texto y tenía que pedirlas
   escribiendo un JSON. Claude no las veía como suyas: muchas veces contestaba «las herramientas no me respondieron» o
   «no me dejó» sin haber pedido nada (Manu, 11/12: no le cerró la tarea del pony). Acá se conectan por MCP, que es como
   Claude Code usa herramientas propias: se levanta un servidor en 127.0.0.1 sólo para ese mensaje, con una clave al azar,
   y Claude las llama solo hasta terminar. Lo que ejecuta cada una sigue siendo `ejecutar` de agente.mjs, con los permisos
   de quien escribe.

   Si algo falla a mitad de camino, el error lleva en `hechas` lo que ya se ejecutó: agente.mjs sigue por la API desde ahí,
   sin repetir nada (no crea dos veces la misma tarea). */
import { spawn } from "node:child_process";
import { conCupo } from "./cupo.mjs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { config, DATOS } from "./config.mjs";
import { MODELO_SUSCRIPCION, transcribir, textoDe } from "./motor-charla.mjs";

const HOME_CLAUDE = path.join(DATOS, "claude");
const TOPE_MS = 5 * 60_000;
const MAX_USOS = 30;
const SERVIDOR = "julieta";

/** El servidor MCP de un mensaje: lista las herramientas y las ejecuta. Devuelve { url, clave, hechas, listadas(), cerrar() }. */
export async function abrirServidor({ tools, ejecutar }) {
  const clave = randomBytes(24).toString("hex");
  const esperado = Buffer.from(`Bearer ${clave}`);
  const hechas = [];
  const nombres = new Set(tools.map((t) => t.name));
  let listadas = false;
  let cerrado = false;

  async function atenderPedido(p) {
    if (p.method === "initialize") return { protocolVersion: p.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: SERVIDOR, version: "1.0.0" } };
    if (p.method === "ping") return {};
    if (p.method === "tools/list") {
      listadas = true;
      return { tools: tools.map((t) => ({ name: t.name, description: t.description ?? "", inputSchema: t.input_schema ?? { type: "object" } })) };
    }
    if (p.method === "tools/call") {
      const nombre = p.params?.name;
      const entrada = p.params?.arguments ?? {};
      let res;
      if (cerrado) res = { error: "Este mensaje ya se cerró." };
      else if (!nombres.has(nombre)) res = { error: `No existe la herramienta ${nombre}.` };
      else if (hechas.length >= MAX_USOS) res = { error: "Ya usaste demasiadas herramientas en este mensaje: contestá con lo que tenés." };
      else {
        const uso = { nombre, entrada, resultado: null };
        hechas.push(uso);
        try { res = await ejecutar(nombre, entrada); } catch (e) { res = { error: e.message }; }
        uso.resultado = res;
      }
      return { content: [{ type: "text", text: JSON.stringify(res ?? null).slice(0, 30_000) }], isError: Boolean(res?.error) };
    }
    throw Object.assign(new Error("método desconocido"), { codigo: -32601 });
  }

  const servidor = http.createServer(async (req, res) => {
    const dada = Buffer.from(String(req.headers.authorization ?? ""));
    if (dada.length !== esperado.length || !timingSafeEqual(dada, esperado)) { res.writeHead(401).end(); return; }
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    try {
      const trozos = [];
      for await (const t of req) trozos.push(t);
      const p = JSON.parse(Buffer.concat(trozos).toString("utf8"));
      if (p.id === undefined) { res.writeHead(202).end(); return; } // aviso, no espera respuesta
      let cuerpo;
      try { cuerpo = { jsonrpc: "2.0", id: p.id, result: await atenderPedido(p) }; }
      catch (e) { cuerpo = { jsonrpc: "2.0", id: p.id, error: { code: e.codigo ?? -32603, message: e.message } }; }
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(cuerpo));
    } catch { if (!res.headersSent) res.writeHead(400); res.end(); }
  });
  await new Promise((ok, mal) => { servidor.once("error", mal); servidor.listen(0, "127.0.0.1", ok); });
  return {
    url: `http://127.0.0.1:${servidor.address().port}/mcp`, clave, hechas,
    listadas: () => listadas,
    cerrar: () => { cerrado = true; servidor.closeAllConnections?.(); servidor.close(); },
  };
}

const CONECTADAS = `

## Tus herramientas
Tus herramientas están conectadas y funcionan (figuran como mcp__${SERVIDOR}__<nombre>; cuando estas instrucciones nombran una, es esa). Son la única forma de ver datos reales y de hacer algo en el ERP, la agenda o las tareas.
- Si te cuentan que algo está hecho, te piden un cambio o te preguntan un dato: usá la herramienta primero y contestá después, con lo que devolvió.
- Nunca digas que hiciste, buscaste o intentaste algo si no usaste la herramienta en este mensaje. Sólo podés decir que algo falló si el resultado trajo un error, y en ese caso contá cuál.
- Si más arriba en la conversación dijiste que no podías, que no te dejaba o que las herramientas no respondían, eso era una falla que ya se arregló: no lo repitas, hacelo ahora.
- Nunca nombres las herramientas ni su funcionamiento a la persona.`;

/** Corre `claude -p` con esas herramientas hasta la respuesta final. Devuelve { texto, hechas }. */
export async function charlarConHerramientas({ system, tools, mensajes, ejecutar, effort = "medium", bin = process.env.QC_CLAUDE_BIN || "claude", topeMs = TOPE_MS }) {
  fs.mkdirSync(HOME_CLAUDE, { recursive: true });
  const sufijo = `${process.pid}-${randomBytes(6).toString("hex")}`;
  const fSistema = path.join(HOME_CLAUDE, `sistema-${sufijo}.md`);
  const fMcp = path.join(HOME_CLAUDE, `mcp-${sufijo}.json`);
  const s = await abrirServidor({ tools, ejecutar });
  try {
    fs.writeFileSync(fSistema, `${textoDe(system)}${CONECTADAS}`, { mode: 0o600 });
    fs.writeFileSync(fMcp, JSON.stringify({ mcpServers: { [SERVIDOR]: { type: "http", url: s.url, headers: { Authorization: `Bearer ${s.clave}` } } } }), { mode: 0o600 });
    const args = ["-p", "--model", MODELO_SUSCRIPCION, "--effort", effort, "--system-prompt-file", fSistema, "--tools", "",
      "--mcp-config", fMcp, "--strict-mcp-config", "--allowedTools", `mcp__${SERVIDOR}`, "--setting-sources", "project",
      "--no-session-persistence", "--output-format", "json"];
    /* Sólo lo necesario: sin ANTHROPIC_API_KEY (cobraría por la API) ni las demás claves de Julieta. Las herramientas van
       todas a la vista (sin búsqueda) y con tiempo para las que tardan. */
    const env = { PATH: process.env.PATH, HOME: HOME_CLAUDE, LANG: "C.UTF-8", TZ: process.env.TZ ?? "", CLAUDE_CODE_OAUTH_TOKEN: config.claudeToken,
      ENABLE_TOOL_SEARCH: "false", MCP_TIMEOUT: "20000", MCP_TOOL_TIMEOUT: "180000", MAX_MCP_OUTPUT_TOKENS: "40000", NO_PROXY: "127.0.0.1" };
    const salida = await conCupo("charla", () => new Promise((ok, mal) => {
      const hijo = spawn(bin, args, { cwd: HOME_CLAUDE, env, stdio: ["pipe", "pipe", "pipe"] });
      let out = "", err = "";
      const reloj = setTimeout(() => { hijo.kill("SIGKILL"); mal(new Error("claude -p tardó demasiado")); }, topeMs);
      hijo.stdout.on("data", (d) => (out += d));
      hijo.stderr.on("data", (d) => (err += d));
      hijo.stdin.on("error", () => {});
      hijo.on("error", (e) => { clearTimeout(reloj); mal(new Error(`No pude ejecutar ${bin}: ${e.message}`)); });
      hijo.on("close", (codigo) => { clearTimeout(reloj); codigo === 0 ? ok(out) : mal(new Error(`claude -p salió con ${codigo}: ${(err || out).trim().slice(-300)}`)); });
      hijo.stdin.end(`${transcribir(mensajes)}\n\n(Seguí la conversación: usá lo que necesites y terminá con tu mensaje para la persona, tal cual lo mandarías por Slack, sin nada más.)`);
    }));
    const j = JSON.parse(salida);
    if (j.is_error) throw new Error(`claude -p: ${String(j.result ?? j.subtype ?? "error").slice(0, 300)}`);
    if (!s.listadas()) throw new Error("claude no llegó a conectarse con las herramientas");
    const texto = String(j.result ?? "").trim();
    if (!texto) throw new Error("claude no contestó nada");
    return { texto, hechas: s.hechas };
  } catch (e) {
    /* Se cierra antes de mirar lo hecho: nada se ejecuta después de que la API toma la posta. */
    s.cerrar();
    throw Object.assign(e, { hechas: s.hechas });
  } finally {
    s.cerrar();
    for (const f of [fSistema, fMcp]) fs.rmSync(f, { force: true });
  }
}

/** Lo que ya se ejecutó, como mensajes de la API: para la memoria de la charla y para seguir por la API sin repetirlo. */
export function comoMensajes(hechas) {
  return hechas.flatMap((h) => {
    const id = `toolu_mcp_${randomBytes(9).toString("hex")}`;
    const res = h.resultado ?? { error: "Se cortó antes de terminar: no se sabe si llegó a hacerse. Consultá cómo quedó antes de repetirlo." };
    return [
      { role: "assistant", content: [{ type: "tool_use", id, name: h.nombre, input: h.entrada }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: JSON.stringify(res).slice(0, 30_000), is_error: Boolean(res?.error) }] },
    ];
  });
}
