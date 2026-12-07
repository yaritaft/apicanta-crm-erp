/* Genera y GUARDA el informe largo de una llamada que ya tiene QC listo, y deja armado su mensaje de Slack (~US$ 0,55):
   `node --env-file=.env.local --import ./pruebas/registrar.mjs --experimental-strip-types scripts/qc-informe.mts <id> [--forzar] [--md salida.md]`
   Sin <id>: la siguiente pendiente (la misma que tomaría el cron). */
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { generarInformeLargo, pendientesInforme } from "../src/lib/qc/informe-largo";

const args = process.argv.slice(2);
const forzar = args.includes("--forzar");
const iMd = args.indexOf("--md");
const salida = iMd >= 0 ? args[iMd + 1] : null;
const nube = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const id = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--md") ?? (await pendientesInforme(nube, 1))[0];
if (!id) { console.log("No hay llamadas pendientes de informe."); process.exit(0); }
const t0 = Date.now();
const r = await generarInformeLargo(nube, id, { forzar });
console.log({ ...r, segundos: Math.round((Date.now() - t0) / 1000) });
if (salida && r.estado === "listo") {
  const { data } = await nube.from("qc_llamadas").select("\"informeLargo\"").eq("id", id).single();
  writeFileSync(salida, data!.informeLargo as string);
}
