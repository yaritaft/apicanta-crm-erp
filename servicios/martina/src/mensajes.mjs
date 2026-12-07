/* Cómo se ve cada propuesta en Slack (Block Kit): la tarea, quién, para cuándo y los botones. */

const PRIORIDAD = { urgent: "🔴 Urgente", high: "🟠 Alta", normal: "🔵 Normal", low: "⚪ Baja" };

function fechaLinda(iso) {
  if (!iso) return "sin fecha";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a.slice(2)}`;
}

/** Los bloques de UNA tarea propuesta, según su estado. */
export function bloquesDeTarea(t, nombreDe) {
  const quien = t.responsable ? `<@${t.responsable}>` : "_sin responsable_";
  const linea = `*${t.titulo}*\n${t.detalle ? `${t.detalle}\n` : ""}👤 ${quien}   📅 ${fechaLinda(t.fecha)}   ${PRIORIDAD[t.prioridad] ?? ""}`;
  const bloques = [{ type: "section", text: { type: "mrkdwn", text: linea } }];

  if (t.estado === "aprobada") {
    bloques.push({ type: "context", elements: [{ type: "mrkdwn", text: `✅ Aprobada por <@${t.aprobadaPor}>` }] });
    return bloques;
  }
  if (t.estado === "descartada") {
    bloques[0].text.text = `~${t.titulo}~`;
    bloques.push({ type: "context", elements: [{ type: "mrkdwn", text: `Descartada por <@${t.descartadaPor}>` }] });
    return bloques;
  }

  const botones = [
    { type: "button", text: { type: "plain_text", text: "Aprobar" }, style: "primary", action_id: "aprobar", value: t.id },
  ];
  for (const alt of t.alternativas ?? []) {
    botones.push({ type: "button", text: { type: "plain_text", text: `Mejor ${nombreDe(alt).split(" ")[0]}` }, action_id: "cambiar_responsable", value: `${t.id}|${alt}` });
  }
  botones.push({ type: "button", text: { type: "plain_text", text: "Descartar" }, action_id: "descartar", value: t.id,
    confirm: { title: { type: "plain_text", text: "¿Descartar?" }, text: { type: "plain_text", text: t.titulo.slice(0, 280) },
      confirm: { type: "plain_text", text: "Descartar" }, deny: { type: "plain_text", text: "No" } } });
  if (t.alternativas?.length) {
    bloques.push({ type: "context", elements: [{ type: "mrkdwn", text: `¿${nombreDe(t.responsable).split(" ")[0] || "Quién"} o ${t.alternativas.map((a) => nombreDe(a).split(" ")[0]).join(" o ")}? ${t.porque ?? ""}` }] });
  }
  botones.push({ type: "users_select", action_id: "elegir_responsable", placeholder: { type: "plain_text", text: t.responsable ? "Otra persona" : "Elegir responsable" } });
  bloques.push({ type: "actions", block_id: `t:${t.id}`, elements: botones });
  return bloques;
}

export function textoPlano(t) {
  return `Tarea propuesta: ${t.titulo}`;
}
