/* Cómo se ve cada propuesta en Slack (Block Kit): la tarea, quién, para cuándo y los controles
   para corregirla ahí mismo (responsable, fecha, prioridad, o todo junto con «Editar»). */

const PRIORIDAD = { urgent: "🔴 Urgente", high: "🟠 Alta", normal: "🔵 Normal", low: "⚪ Baja" };
const opcion = (k) => ({ text: { type: "plain_text", text: PRIORIDAD[k] }, value: k });
const OPCIONES_PRIORIDAD = Object.keys(PRIORIDAD).map(opcion);

function fechaLinda(iso) {
  if (!iso) return "sin fecha";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a.slice(2)}`;
}

/** «05/01/27 → 08/01/27»; un solo día o sin inicio, sólo la fecha de fin. */
function periodo(t) {
  if (!t.inicio || t.inicio === t.fecha) return fechaLinda(t.fecha);
  return t.fecha ? `${fechaLinda(t.inicio)} → ${fechaLinda(t.fecha)}` : `desde ${fechaLinda(t.inicio)}`;
}

/** Los bloques de UNA tarea propuesta, según su estado. */
export function bloquesDeTarea(t, nombreDe) {
  const quien = t.responsable ? `<@${t.responsable}>` : "_sin responsable_";
  const linea = `*${t.titulo}*\n${t.detalle ? `${t.detalle}\n` : ""}👤 ${quien}   📅 ${periodo(t)}   ${PRIORIDAD[t.prioridad] ?? ""}`;
  const bloques = [{ type: "section", text: { type: "mrkdwn", text: linea } }];

  if (t.estado === "aprobada") {
    const dondeQuedo = t.enERP === "ok" ? " · ya está en el ERP" : t.enERP && t.enERP !== "sin cuenta" ? " · no se pudo pasar al ERP" : "";
    bloques.push({ type: "context", elements: [{ type: "mrkdwn", text: `✅ Aprobada por <@${t.aprobadaPor}>${dondeQuedo}` }] });
    return bloques;
  }
  if (t.estado === "descartada") {
    bloques[0].text.text = `~${t.titulo}~`;
    bloques.push({ type: "context", elements: [{ type: "mrkdwn", text: `Descartada por <@${t.descartadaPor}>` }] });
    return bloques;
  }

  if (t.alternativas?.length) {
    bloques.push({ type: "context", elements: [{ type: "mrkdwn", text: `${nombreDe(t.responsable).split(" ")[0] || "quién"} o ${t.alternativas.map((a) => nombreDe(a).split(" ")[0]).join(" o ")}? ${t.porque ?? ""}` }] });
  }

  /* Fila 1: decidir. */
  const botones = [
    { type: "button", text: { type: "plain_text", text: "Aprobar" }, style: "primary", action_id: "aprobar", value: t.id },
    { type: "button", text: { type: "plain_text", text: "✏️ Editar" }, action_id: "editar", value: t.id },
  ];
  for (const alt of t.alternativas ?? []) {
    botones.push({ type: "button", text: { type: "plain_text", text: `Mejor ${nombreDe(alt).split(" ")[0]}` }, action_id: "cambiar_responsable", value: `${t.id}|${alt}` });
  }
  botones.push({ type: "button", text: { type: "plain_text", text: "Descartar" }, action_id: "descartar", value: t.id,
    confirm: { title: { type: "plain_text", text: "Descartar?" }, text: { type: "plain_text", text: t.titulo.slice(0, 280) },
      confirm: { type: "plain_text", text: "Descartar" }, deny: { type: "plain_text", text: "No" } } });
  bloques.push({ type: "actions", block_id: `t:${t.id}`, elements: botones });

  /* Fila 2: corregir rápido sin abrir nada. */
  const fecha = { type: "datepicker", action_id: "elegir_fecha", placeholder: { type: "plain_text", text: "Fecha límite" } };
  if (t.fecha) fecha.initial_date = t.fecha;
  const prioridad = { type: "static_select", action_id: "elegir_prioridad", placeholder: { type: "plain_text", text: "Prioridad" }, options: OPCIONES_PRIORIDAD };
  if (PRIORIDAD[t.prioridad]) prioridad.initial_option = opcion(t.prioridad);
  const persona = { type: "users_select", action_id: "elegir_responsable", placeholder: { type: "plain_text", text: t.responsable ? "Otra persona" : "Elegir responsable" } };
  if (t.responsable) persona.initial_user = t.responsable;
  bloques.push({ type: "actions", block_id: `r:${t.id}`, elements: [persona, fecha, prioridad] });
  return bloques;
}

/** La ventana de «Editar»: todo lo de la tarea en un formulario. */
export function vistaEditar(t) {
  const persona = { type: "users_select", action_id: "v", placeholder: { type: "plain_text", text: "Elegir" } };
  if (t.responsable) persona.initial_user = t.responsable;
  const fecha = { type: "datepicker", action_id: "v", placeholder: { type: "plain_text", text: "Sin fecha" } };
  if (t.fecha) fecha.initial_date = t.fecha;
  const inicio = { type: "datepicker", action_id: "v", placeholder: { type: "plain_text", text: "Sin inicio" } };
  if (t.inicio) inicio.initial_date = t.inicio;
  const prioridad = { type: "static_select", action_id: "v", options: OPCIONES_PRIORIDAD, initial_option: opcion(PRIORIDAD[t.prioridad] ? t.prioridad : "normal") };
  return {
    type: "modal",
    callback_id: "editar_tarea",
    private_metadata: t.id,
    title: { type: "plain_text", text: "Editar tarea" },
    submit: { type: "plain_text", text: "Guardar" },
    close: { type: "plain_text", text: "Cancelar" },
    blocks: [
      { type: "input", block_id: "titulo", label: { type: "plain_text", text: "Título" },
        element: { type: "plain_text_input", action_id: "v", initial_value: t.titulo ?? "", max_length: 200 } },
      { type: "input", block_id: "detalle", optional: true, label: { type: "plain_text", text: "Detalle" },
        element: { type: "plain_text_input", action_id: "v", multiline: true, initial_value: t.detalle ?? "", max_length: 2000 } },
      { type: "input", block_id: "responsable", optional: true, label: { type: "plain_text", text: "Responsable" }, element: persona },
      { type: "input", block_id: "inicio", optional: true, label: { type: "plain_text", text: "Fecha de inicio" }, element: inicio },
      { type: "input", block_id: "fecha", optional: true, label: { type: "plain_text", text: "Fecha límite" }, element: fecha },
      { type: "input", block_id: "prioridad", label: { type: "plain_text", text: "Prioridad" }, element: prioridad },
    ],
  };
}

/** Lo que cargaron en la ventana, listo para guardar. */
export function leerVistaEditar(view) {
  const v = view.state?.values ?? {};
  return {
    titulo: (v.titulo?.v?.value ?? "").trim(),
    detalle: (v.detalle?.v?.value ?? "").trim(),
    responsable: v.responsable?.v?.selected_user ?? "",
    inicio: v.inicio?.v?.selected_date ?? "",
    fecha: v.fecha?.v?.selected_date ?? "",
    prioridad: v.prioridad?.v?.selected_option?.value ?? "normal",
  };
}

/** Confirmación para borrar una tarea del ERP: sólo la puede tocar quien lo pidió. */
export function bloquesBorrar(tarea, pidio) {
  return [
    { type: "section", text: { type: "mrkdwn", text: `seguro que borro *${tarea.nombre}*?\nno se puede deshacer` } },
    { type: "actions", elements: [
      { type: "button", style: "danger", text: { type: "plain_text", text: "Sí, borrar" }, action_id: "borrar_tarea", value: `${tarea.id}|${pidio}` },
      { type: "button", text: { type: "plain_text", text: "No" }, action_id: "no_borrar", value: `${tarea.id}|${pidio}` },
    ] },
  ];
}

export function textoPlano(t) {
  return `Tarea propuesta: ${t.titulo}`;
}
