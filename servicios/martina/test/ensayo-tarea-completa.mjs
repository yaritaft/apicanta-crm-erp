// Ensayo (Juan, 10/12): con un pedido de tarea, Julieta no la crea a medias: propone responsable, inicio, fin, hora y
// recursos si aplican, y pregunta la prioridad. Sólo el primer turno (no crea nada en el ERP).
//   node test/ensayo-tarea-completa.mjs   (con el env de Julieta cargado)
process.env.MARTINA_ENSAYO = "1";
process.env.MARTINA_NIVEL = "1";
const { atender } = await import("../src/agente.mjs");
const { hoyAR } = await import("../src/config.mjs");
const { cuentaDe } = await import("../src/base.mjs");

const equipoSlack = [
  { id: "U_MANU", nombre: "Manuel Pérez", puesto: "COO", mail: "manuel@apicanta.com" },
  { id: "U_SANTI", nombre: "Santiago", puesto: "Marketing", mail: "santiago@apicanta.com" },
  { id: "U_YARI", nombre: "Yari", puesto: "CEO", mail: "yari@apicanta.com" },
];
const cuenta = await cuentaDe("manuel@apicanta.com");
const CASOS = [
  "Juli, hay que averiguar si en Embajada tienen disponibilidad para el domingo 27/12 para grabar",
  "tengo que grabar un video el domingo 27/12 a las 15hs, anotalo",
];
for (const [i, texto] of CASOS.entries()) {
  const r = await atender({ clave: `ensayo-tc-${Date.now()}-${i}`, texto, persona: { nombre: "Manuel Pérez", mail: "manuel@apicanta.com", cuenta },
    equipoSlack, hoy: hoyAR(), lugar: "privado", slackId: "U_MANU", esDirector: true, autonomo: true });
  console.log(`\n### ${i + 1}\n**Manu:** ${texto}\n\n**Julieta:** ${r.texto}\n(cambios: ${JSON.stringify(r.cambios)})`);
}
