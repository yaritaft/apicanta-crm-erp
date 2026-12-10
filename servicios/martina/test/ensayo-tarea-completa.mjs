// Ensayo (Juan, 10/12): con un pedido de tarea, Julieta no la crea a medias: propone responsable, inicio, fin, hora y
// recursos si aplican, y pregunta la prioridad. Sólo el primer turno (no crea nada en el ERP).
//   node test/ensayo-tarea-completa.mjs   (con el env de Julieta cargado)
process.env.MARTINA_ENSAYO = "1";
process.env.MARTINA_NIVEL = "1";
const { atender } = await import("../src/agente.mjs");
const { hoyAR } = await import("../src/config.mjs");
const { cuentaDe } = await import("../src/base.mjs");

/* Los mails reales no van en el repo (es público): salen del env del servidor. */
const MAIL_MANU = process.env.MARTINA_EDITOR || "manu@ejemplo.com";
const equipoSlack = [
  { id: "U_MANU", nombre: "Manuel Pérez", puesto: "COO", mail: MAIL_MANU },
  { id: "U_SANTI", nombre: "Santiago", puesto: "Marketing", mail: "santi@ejemplo.com" },
  { id: "U_YARI", nombre: "Yari", puesto: "CEO", mail: process.env.MARTINA_CORREO_EMPRESA || "yari@ejemplo.com" },
];
const cuenta = await cuentaDe(MAIL_MANU);
const CASOS = [
  "Juli, hay que averiguar si en Embajada tienen disponibilidad para el domingo 27/12 para grabar",
  "tengo que grabar un video el domingo 27/12 a las 15hs, anotalo",
];
for (const [i, texto] of CASOS.entries()) {
  const r = await atender({ clave: `ensayo-tc-${Date.now()}-${i}`, texto, persona: { nombre: "Manuel Pérez", mail: MAIL_MANU, cuenta },
    equipoSlack, hoy: hoyAR(), lugar: "privado", slackId: "U_MANU", esDirector: true, autonomo: true });
  console.log(`\n### ${i + 1}\n**Manu:** ${texto}\n\n**Julieta:** ${r.texto}\n(cambios: ${JSON.stringify(r.cambios)})`);
}
