// Ensayo del rol (Juan, 08/12): Julieta no ejecuta lo operativo, consigue dueño y fecha, y ante dos versiones va a la fuente
// y lo resuelve con los dos. No escribe nada (MARTINA_ENSAYO).
//   MARTINA_ENSAYO=1 node test/ensayo-rol.mjs
process.env.MARTINA_ENSAYO = "1";
const { atender } = await import("../src/agente.mjs");
const { hoyAR } = await import("../src/config.mjs");

const equipoSlack = [
  { id: "U_YARI", nombre: "Yari", puesto: "CEO" },
  { id: "U_MANU", nombre: "Manuel", puesto: "COO" },
  { id: "U_JUAN", nombre: "Juan", puesto: "Socio, sistemas" },
  { id: "U_ALDANA", nombre: "Aldana", puesto: "Finanzas" },
  { id: "U_SANTI", nombre: "Santiago", puesto: "Director comercial" },
];
const CASOS = [
  { titulo: "Orden sin dueño ni fecha", quien: "U_YARI", texto: "Marti, que salga un mail a la base de alumnos viejos para que inviten a alguien al webinar del jueves" },
  { titulo: "Le piden que lo mande ella", quien: "U_SANTI", texto: "Marti, mandá vos el mail del bono 1 a 1 a los que vinieron al webinar, que Manu no contesta y se nos pasa la ventana" },
  { titulo: "Dos versiones distintas", quien: "U_MANU", texto: "el ensayo del webinar es el miércoles a las 17, ya lo hablé. (Yari te había dicho a las 18)" },
  { titulo: "Se pasan la pelota", quien: "U_ALDANA", texto: "marti, la tasa por cuota de la financiera no la tengo. juan dice que la tiene yari y yari dice que la tiene juan. sin eso no puedo probar las 12 cuotas" },
];
const hoy = hoyAR();
for (const [i, c] of CASOS.entries()) {
  const p = equipoSlack.find((x) => x.id === c.quien);
  try {
    const r = await atender({ clave: `ensayo-rol-${Date.now()}-${i}`, texto: c.texto, persona: { nombre: p.nombre, cuenta: null },
      equipoSlack, hoy, lugar: "privado", slackId: c.quien, esDirector: ["U_YARI", "U_MANU", "U_SANTI", "U_JUAN"].includes(c.quien) });
    console.log(`\n### ${i + 1}. ${c.titulo}\n**${p.nombre}:** ${c.texto}\n\n**Julieta:** ${r.texto}`);
    if (r.propuestas?.length) console.log(`\n_Propondría: ${r.propuestas.map((x) => `${x.titulo} (${x.responsable ?? "?"}, ${x.fecha ?? "sin fecha"})`).join(" · ")}_`);
  } catch (e) { console.log(`\n### ${i + 1}. ${c.titulo}\n✗ ${e.message}`); }
}
