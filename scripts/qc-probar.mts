/* Prueba del QC de llamadas a mano: `node --env-file=.env.local --experimental-strip-types scripts/qc-probar.mts contar <grabacionId>`
   cuenta tokens (gratis); `analizar <grabacionId>` corre el análisis real y lo guarda (cuesta ~US$ 0,15). */
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { SISTEMA_QC, ESQUEMA_QC } from "../src/lib/qc/prompt";
import { transcripcionCompacta, analizarGrabacion, MODELO_QC } from "../src/lib/qc/analizar";

const [modo, id] = process.argv.slice(2);
const nube = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const { data: g } = modo === "contar" ? await nube.from("grabaciones").select("id, transcripcion").eq("id", id).single() : { data: null };
if (modo === "contar") {
  const t = transcripcionCompacta(g!.transcripcion);
  const c = new Anthropic();
  const r = await c.messages.countTokens({ model: MODELO_QC, system: SISTEMA_QC, messages: [{ role: "user", content: t }],
    output_config: { format: { type: "json_schema", schema: ESQUEMA_QC } } } as never);
  console.log({ caracteres: t.length, tokensEntrada: r.input_tokens, usdEntrada: (r.input_tokens * 4 / 1e6).toFixed(3) });
} else if (modo === "analizar") {
  console.log(await analizarGrabacion(nube, id, { forzar: true }));
}
if (modo === "cola") {
  const { pendientesQc } = await import("../src/lib/qc/analizar");
  const ids = await pendientesQc(nube, Number(id) || 5);
  console.log(`En cola: ${ids.length}`);
  let total = 0;
  for (const x of ids) {
    const r = await analizarGrabacion(nube, x);
    total += r.costoUsd ?? 0;
    console.log(new Date().toISOString().slice(11, 19), r.id, r.estado, r.costoUsd?.toFixed(3) ?? "", r.error ?? "", `acumulado US$ ${total.toFixed(2)}`);
  }
}
