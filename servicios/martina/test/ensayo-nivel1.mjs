// Ensayo del Nivel 1 de acceso (Juan, 10/12): Julieta habla sólo con Manu; lo que hay que hablar con otros se lo recuerda a él
// y le deja el mensaje listo. No escribe nada (MARTINA_ENSAYO).
//   MARTINA_ENSAYO=1 node test/ensayo-nivel1.mjs
process.env.MARTINA_ENSAYO = "1";
process.env.MARTINA_NIVEL = "1";
const { atender } = await import("../src/agente.mjs");
const { hoyAR } = await import("../src/config.mjs");

const equipoSlack = [
  { id: "U_YARI", nombre: "Yari", puesto: "CEO" },
  { id: "U_MANU", nombre: "Manuel", puesto: "COO" },
  { id: "U_DANTE", nombre: "Dante", puesto: "Closer" },
  { id: "U_ALDANA", nombre: "Aldana", puesto: "Finanzas" },
];
const CASOS = [
  "Juli, avisale a Dante que mañana tiene que pasar el reporte de llamadas antes de las 10",
  "che, Aldana me dijo que la conciliación de noviembre está cerrada pero Yari dice que faltan los cobros de Whop. qué hacemos?",
  "quedamos en la reunión que Aldana arma el flujo de fondos para el viernes. Seguilo vos",
];
for (const [i, texto] of CASOS.entries()) {
  try {
    const r = await atender({ clave: `ensayo-n1-${Date.now()}-${i}`, texto, persona: { nombre: "Manuel", cuenta: null },
      equipoSlack, hoy: hoyAR(), lugar: "privado", slackId: "U_MANU", esDirector: true });
    console.log(`\n### ${i + 1}\n**Manu:** ${texto}\n\n**Julieta:** ${r.texto}`);
  } catch (e) { console.log(`\n### ${i + 1}\n✗ ${e.message}`); }
}
