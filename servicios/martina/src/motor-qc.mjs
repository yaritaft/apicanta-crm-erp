/* Con qué corre el QC de llamadas (08/12, Juan Cruz: «que lo haga en la VPS con mi sesión de Claude Sonnet 5.5»).

   src/qc-erp/ es el código del ERP sin tipos y llama a `new Anthropic().messages.stream(...).finalMessage()`. scripts/armar-qc.mjs le
   cambia ese import por este archivo, así el ERP no se toca y el prompt sigue teniendo una sola fuente:
   - motor «suscripcion» (por defecto si hay CLAUDE_CODE_OAUTH_TOKEN): el pedido va a `claude -p` con el plan Max de Juan, sin costo
     por llamada. El token sale de `claude setup-token` (dura un año) y vive en martina.env; no es el login de NEOS (usuario claude),
     que no se comparte porque al renovarse uno se le corta al otro.
   - motor «api» (QC_MOTOR=api, o sin token): la API de Anthropic, como antes.
   Si la suscripción falla (cupo agotado, token vencido), ese pedido sale por la API y queda dicho en el log: el QC no se frena.
   Con la suscripción el costo queda en 0 (no hay factura por llamada) y por eso no cuenta para el tope mensual. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import AnthropicApi from "@anthropic-ai/sdk";
import { config, DATOS } from "./config.mjs";
import { conCupo } from "./cupo.mjs";
import { avisarFalla } from "./feedback.mjs";

export const MOTOR_QC = config.qcMotor;
const BIN = process.env.QC_CLAUDE_BIN || "claude";
/* Claude Code escribe su configuración en HOME; en el VPS sólo datos/ se puede escribir. */
const HOME_CLAUDE = path.join(DATOS, "claude");
const TOPE_MS = 15 * 60_000;

let avisar = (m) => console.log(m);
export function logMotorQc(fn) { avisar = fn; }

const texto = (c) => (typeof c === "string" ? c : (c ?? []).map((b) => (b.type === "text" ? b.text : "")).join(""));

/** Un pedido de la API (model, system, messages, output_config) corrido con `claude -p`. Devuelve algo con la forma de un Message. */
export async function pedirSuscripcion(p) {
  fs.mkdirSync(HOME_CLAUDE, { recursive: true });
  const sistema = path.join(HOME_CLAUDE, `sistema-${process.pid}-${Date.now()}.md`);
  fs.writeFileSync(sistema, texto(p.system), { mode: 0o600 });
  const args = [
    "-p", "--model", p.model, "--effort", p.output_config?.effort || "medium",
    "--system-prompt-file", sistema, "--tools", "", "--output-format", "json",
    "--no-session-persistence", "--setting-sources", "project", "--strict-mcp-config",
  ];
  const fmt = p.output_config?.format;
  if (fmt?.type === "json_schema") args.push("--json-schema", JSON.stringify(fmt.schema));
  /* Sólo lo necesario: sin ANTHROPIC_API_KEY (si no, cobraría por la API) ni las demás claves de Julieta. */
  const env = { PATH: process.env.PATH, HOME: HOME_CLAUDE, LANG: "C.UTF-8", TZ: process.env.TZ ?? "", CLAUDE_CODE_OAUTH_TOKEN: config.claudeToken };
  const entrada = (p.messages ?? []).map((m) => texto(m.content)).join("\n\n");
  try {
    const salida = await conCupo("fondo", () => new Promise((ok, mal) => {
      const hijo = spawn(BIN, args, { cwd: HOME_CLAUDE, env, stdio: ["pipe", "pipe", "pipe"] });
      let out = "", err = "";
      const reloj = setTimeout(() => { hijo.kill("SIGKILL"); mal(new Error("claude -p tardó más de 15 min")); }, TOPE_MS);
      hijo.stdout.on("data", (d) => (out += d));
      hijo.stderr.on("data", (d) => (err += d));
      hijo.on("error", (e) => { clearTimeout(reloj); mal(new Error(`No pude ejecutar ${BIN}: ${e.message}`)); });
      hijo.on("close", (codigo) => {
        clearTimeout(reloj);
        if (codigo === 0) ok(out);
        else mal(new Error(`claude -p salió con ${codigo}: ${(err || out).trim().slice(-300)}`));
      });
      hijo.stdin.on("error", () => {}); // si muere antes de leer, el error llega por close; sin esto se caía el proceso
      hijo.stdin.end(entrada);
    }));
    const j = JSON.parse(salida);
    if (j.is_error) throw new Error(`claude -p: ${String(j.result ?? j.subtype ?? "error").slice(0, 300)}`);
    const t = j.structured_output != null ? JSON.stringify(j.structured_output) : String(j.result ?? "");
    return {
      role: "assistant", model: p.model, stop_reason: "end_turn",
      content: [{ type: "text", text: t }],
      usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    };
  } finally {
    fs.rmSync(sistema, { force: true });
  }
}

/** Lo que importa src/qc-erp/ en lugar de @anthropic-ai/sdk. */
export default class Anthropic {
  constructor(opciones) {
    this.opciones = opciones;
    this.messages = {
      stream: (p) => ({
        finalMessage: async () => {
          if (MOTOR_QC === "suscripcion") {
            try { return await pedirSuscripcion(p); } catch (e) {
              avisar(`QC: la suscripción falló (${e.message.slice(0, 160)}); este pedido sale por la API.`);
              avisarFalla("suscripcion", `la suscripción de Claude está fallando y estoy usando la API paga: ${e.message.slice(0, 160)}`);
            }
          }
          return new AnthropicApi(this.opciones).messages.stream(p).finalMessage();
        },
      }),
    };
  }
}
