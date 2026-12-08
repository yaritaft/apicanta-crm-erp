// Ensayo: casos reales del equipo para ver cómo Martina aplica su forma de acompañar a las personas.
// Corre en el VPS:  sudo -u martina MARTINA_ENV=/opt/apicanta-martina/martina.env MARTINA_ENSAYO=1 node test/ensayo-coaching.mjs
// No escribe nada: las personas no tienen cuenta del ERP (no lee ni crea datos) y la memoria no se guarda.
process.env.MARTINA_ENSAYO = "1";
const { atender } = await import("../src/agente.mjs");

const equipoSlack = [
  { id: "U_MANU", nombre: "Manuel", puesto: "COO" },
  { id: "U_MARIANO", nombre: "Mariano", puesto: "Closer" },
  { id: "U_LILI", nombre: "Liliana", puesto: "Servicio al alumno" },
  { id: "U_ALDANA", nombre: "Aldana", puesto: "Finanzas" },
  { id: "U_DANIEL", nombre: "Daniel", puesto: "Setter" },
  { id: "U_SANTI", nombre: "Santiago", puesto: "Director comercial" },
  { id: "U_AGUS", nombre: "Agustín", puesto: "Marketing" },
];

const CASOS = [
  { titulo: "Una tarea que se vence otra vez", quien: "U_MANU", lugar: "privado",
    texto: "Martina, Agustín tenía que entregar las piezas del webinar del jueves el martes. Ya es miércoles y nada, y es la tercera vez este mes. Estoy podrido, ¿le escribís vos?" },
  { titulo: "Una queja sin propuesta", quien: "U_MARIANO", lugar: "privado",
    texto: "otra vez me pasaron leads que no saben ni qué compraron, así no se puede vender. los setters no filtran nada" },
  { titulo: "Alguien desbordado", quien: "U_LILI", lugar: "privado",
    texto: "Marti no llego con nada, tengo 40 alumnos sin follow up, los testimonios, las bajas de Wisboo y encima me piden el reporte de resells. Estoy trabajando hasta las 2 de la mañana" },
  { titulo: "Delegar algo que le quita energía", quien: "U_ALDANA", lugar: "privado",
    texto: "Todos los lunes me paso 3 horas conciliando a mano los cobros de Whop con la caja y lo odio. ¿Se lo puedo pasar a alguien?" },
  { titulo: "Cambiar de meta a mitad de camino", quien: "U_SANTI", lugar: "privado",
    texto: "Che, se me ocurrió que este mes en vez de empujar el lanzamiento interno podríamos armar un programa nuevo de IA para empresas, ¿lo arrancamos?" },
  { titulo: "Armar la revisión de la semana", quien: "U_MANU", lugar: "privado",
    texto: "Mañana tengo la reunión semanal con ventas, ¿cómo la armo para que no sea una hora de charla?" },
  { titulo: "Una promesa que no va a llegar", quien: "U_DANIEL", lugar: "privado",
    texto: "te aviso que la lista de no shows para recontactar no la voy a tener para hoy como dije" },
  { titulo: "Un logro en un canal", quien: "U_SANTI", lugar: "canal",
    texto: "Mariano cerró 6 ventas ayer, récord del mes 🔥" },
];

const { hoyAR } = await import("../src/config.mjs");
const hoy = hoyAR();
for (const [i, c] of CASOS.entries()) {
  const p = equipoSlack.find((x) => x.id === c.quien);
  const t = performance.now();
  try {
    const r = await atender({ clave: `ensayo-${Date.now()}-${i}`, texto: c.texto, persona: { nombre: p.nombre, cuenta: null },
      equipoSlack, hoy, lugar: c.lugar, slackId: c.quien, esDirector: ["U_MANU", "U_SANTI"].includes(c.quien) });
    console.log(`\n### ${i + 1}. ${c.titulo}\n**${p.nombre} (${p.puesto}, ${c.lugar}):** ${c.texto}\n\n**Martina:** ${r.texto}`);
    if (r.propuestas?.length) console.log(`\n_Propondría ${r.propuestas.length} tarea(s): ${r.propuestas.map((x) => x.titulo).join(" · ")}_`);
    console.log(`\n_(${Math.round((performance.now() - t) / 1000)} s)_`);
  } catch (e) { console.log(`\n### ${i + 1}. ${c.titulo}\n✗ ${e.message}`); }
}
