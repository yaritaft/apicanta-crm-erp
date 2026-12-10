/* Julieta le cuenta a Manu lo nuevo que aprendió (Juan, 10/12: «cada cambio nuevo, cada mejora nueva, que Julieta se lo
   cuente a Manu por Slack. Tipo: che Manu, ya puedo leer y editar calendarios; necesito que le digas a cada persona que
   lo reconecte»).

   Cada vez que se le suma algo, se agrega una entrada acá (id nuevo). Al arrancar, las que todavía no le contó se las
   cuenta todas juntas, en un solo mensaje y con su tono, una única vez (datos/novedades.json guarda cuáles ya contó).
   Si una novedad necesita algo de Manu (que la gente reconecte el calendario), lo pide con los datos reales del momento. */
import fs from "node:fs";
import path from "node:path";
import { DATOS } from "./config.mjs";

export const NOVEDADES = [
  { id: "2026-12-10-manual", que: "Aprendés tareas nuevas: Manu te puede enseñar algo («todos los viernes a las 18 mandame…», «cuando alguien escriba en #tal avisame») y vos te lo programás sola; si te corrige, guardás la corrección. Ya tenés cargado tu objetivo, cómo trabajan Yari y Manu y quién lleva qué, y dos habilidades: el reporte diario para Yari (dom a jue 19:00, primero como borrador para Manu) y el aviso de #reporte-vacaciones." },
  { id: "2026-12-10-pandadoc", que: "Plantillas de contratos de PandaDoc: ves cuáles hay y qué programa usa cada una, cambiás valores de variables, hacés copias para una versión nueva y asignás qué plantilla usa un programa (siempre con su ok). El texto de una cláusula no lo podés editar vos: dejás la redacción lista y el link del editor." },
  { id: "2026-12-10-slack", que: "Guardás todo lo que se escribe en los canales de Slack (la historia entera, con hilos) y lo podés buscar. Y cruzás #llamadas-de-venta con el ERP: si un closer pasó una venta al canal y no la cargó, lo sabés y lo decís con nombre." },
  { id: "2026-12-10-calendario", que: "Calendarios: además de leerlos, ahora agendás: creás, movés o borrás eventos, con Meet e invitados, en el de quien te lo pide y (si es la dirección) en el de la empresa o en el de cualquiera. Para eso cada persona tiene que volver a conectar su calendario en el ERP (le aparece el cartel), y el Google de la empresa se reconecta en Ajustes → Integraciones.",
    pedido: "Usá estado_calendarios y pedile a Manu que les avise a los que tienen que conectarlo o reconectarlo, con sus nombres (y si el de la empresa está sólo para leer, que alguien lo reconecte en Ajustes → Integraciones)." },
  { id: "2026-12-10-erp-lili", que: "En el ERP salieron dos cosas que pidió Lili en su entrevista con Manu: (1) Sesiones Zoom de la ficha (y la vista general) ahora cuenta los ingresos con el mail principal del alumno Y con los «Otros mails» de su ficha; antes sólo el principal, por eso un alumno que va a todas figuraba sin ingresos. Se corrigieron así 4 alumnos: Agustín Farías, Romina Aresu, Ignacio Lorenzo Fernández y Leandro Borgnia. Si ve otro caso, alcanza con cargar el otro mail en «Otros mails». (2) En la ficha → solapa Seguimiento hay «Comentarios de cada seguimiento»: con «Comentar el de hoy» deja lo que hablaron ese día (con fotos si hace falta, a quién avisar y si lo marca como contactado) y queda con fecha y autor, también en el Historial, para que quien la cubra tenga el contexto.",
    pedido: "Pedile a Manu que se lo cuente a Lili (las dos cosas, con dónde están en la ficha)." },
  { id: "2026-12-10-reuniones-propuestas", que: "Cuando leés una reunión interna de Fathom ya no cargás las tareas sola: apenas la ves, le escribís a Manu «acabo de ver la reunión tal, salieron estas posibles tareas, las agrego?» y abajo van las tarjetas para aprobar, editar o descartar; al aprobarlas se crean en el ERP." },
];

const ARCHIVO = path.join(DATOS, "novedades.json");
const leer = () => { try { return new Set(JSON.parse(fs.readFileSync(ARCHIVO, "utf8"))); } catch { return new Set(); } };

export function pendientes(lista = NOVEDADES, contadas = leer()) { return lista.filter((n) => !contadas.has(n.id)); }

/** El pedido para que ella arme el mensaje (atender con la sesión de Manu). */
export function textoParaContar(nuevas) {
  return `[Novedades: nadie te está escribiendo ahora] Te sumaron estas capacidades nuevas:
${nuevas.map((n) => `- ${n.que}${n.pedido ? `\n  Para esto: ${n.pedido}` : ""}`).join("\n")}
Contáselas a Manu como un mensaje tuyo de Slack, con tu tono y corto: qué podés hacer ahora, un ejemplo de cómo pedírtelo, y lo que necesitás de él. Tu respuesta final es EXACTAMENTE el mensaje que le va a llegar (sin «avisale a», sin contar qué herramientas usaste).`;
}

/** Al arrancar: cuenta lo que falte (una vez). `contar(texto)` arma el mensaje y `mandar(msg)` se lo manda a Manu. */
export async function contarNovedades({ contar, mandar, log = () => {} }) {
  const nuevas = pendientes();
  if (!nuevas.length) return;
  const msg = await contar(textoParaContar(nuevas));
  if (!msg || /^\s*NADA\s*$/.test(msg)) return;
  await mandar(msg);
  const contadas = leer();
  for (const n of nuevas) contadas.add(n.id);
  fs.writeFileSync(ARCHIVO, JSON.stringify([...contadas]));
  log(`Novedades: le conté a Manu ${nuevas.length} (${nuevas.map((n) => n.id).join(", ")}).`);
}
