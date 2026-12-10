// Ensayo del aprendizaje del estilo de Manu (Juan, 10/12): borrador → Manu lo edita → guía → el próximo borrador lo imita.
// Usa la base real con origen 'ensayo' y al final borra lo que creó (borradores y guía). No escribe en Slack ni en el ERP.
//   node test/ensayo-aprender.mjs   (con el env de Julieta cargado)
process.env.MARTINA_ENSAYO = "1";
process.env.MARTINA_NIVEL = "1";
const { atender } = await import("../src/agente.mjs");
const { config, hoyAR } = await import("../src/config.mjs");
const B = await import("../src/borradores.mjs");

const equipoSlack = [
  { id: "U_MANU", nombre: "Manuel", puesto: "COO" },
  { id: "U_DANTE", nombre: "Dante", puesto: "Closer" },
  { id: "U_ALDANA", nombre: "Aldana", puesto: "Finanzas" },
  { id: "U_MARIANO", nombre: "Mariano", puesto: "Closer" },
];
const pedir = (texto, i) => atender({ clave: `ensayo-ap-${Date.now()}-${i}`, texto, persona: { nombre: "Manuel", cuenta: null },
  equipoSlack, hoy: hoyAR(), lugar: "privado", slackId: "U_MANU", esDirector: true });
const rest = (ruta, method = "GET") => fetch(`${config.supabaseUrl.replace(/\/$/, "")}/rest/v1/${ruta}`, { method,
  headers: { apikey: config.supabaseServicio, Authorization: `Bearer ${config.supabaseServicio}` } });

const guiaAntes = await (await rest("martina_estilo?select=guia&quien=eq.manu")).json();
if (guiaAntes.length) { console.log("Ya hay una guía real de Manu: no ensayo para no pisarla."); process.exit(0); }
await B.iniciarBorradores({ log: (m) => console.log(`  · ${m}`) });

try {
  const r1 = await pedir("Juli, avisale a Dante que mañana tiene que pasar el reporte de llamadas antes de las 10", 1);
  console.log(`\n### 1. Primer borrador\n${r1.texto}`);
  console.log(`  → guardados: ${await B.guardarBorradores(r1.texto, { origen: "ensayo" })}`);

  const manu = "Dante buen día! Mañana antes de las 10 necesito el reporte de llamadas.\nAvisame cualquier cosa. Gracias!";
  const v = await B.versionDeManu(manu);
  console.log(`\n### 2. Manu pega su versión\n${manu}\n  → reconocida: ${JSON.stringify(v)}`);
  for (let i = 0; i < 60 && !/Lo que ya aprendiste/.test(B.estiloManu()); i++) await new Promise((ok) => setTimeout(ok, 1000));
  console.log(`\n### 3. Lo que entra en el prompt\n${B.estiloManu()}`);

  const r2 = await pedir("avisale a Mariano que el viernes es el último día para cargar las ventas de noviembre en el ERP", 2);
  console.log(`\n### 4. Borrador siguiente (debería imitar a Manu)\n${r2.texto}`);
  await B.guardarBorradores(r2.texto, { origen: "ensayo" });
  for (const t of ["y fijate cómo viene lo de Aldana con el flujo de fondos", "decile también a Mariano que las ventas de noviembre son lo más importante de esta semana, y que me confirme a mí"])
    console.log(`\n### 5. Pedido nuevo de Manu (no es una versión): «${t}»\n  → ${JSON.stringify(await B.versionDeManu(t))}`);
} finally {
  await rest("martina_borradores?origen=eq.ensayo", "DELETE");
  await rest("martina_estilo?quien=eq.manu", "DELETE");
  const quedan = await (await rest("martina_borradores?select=id&origen=eq.ensayo")).json();
  console.log(`\nLimpieza: quedan ${quedan.length} borradores de ensayo y la guía de prueba se borró.`);
}
